#!/usr/bin/env python3
"""手动在线同步 seicing.com 文明、单位、建筑更新日志源快照（Issue 1642）。

不进入 CI：单线程礼貌限速抓取三份目录页、techaoe2.js 与 267 实体页，
完整原始 HTML 仅缓存于 gitignored 的 scripts/.cache/entity_timelines/，
经严格目录恒等式校验与 #change 区块切片后落盘至 data/sources/entity_timelines/，
并立即调用纯离线脚本 entity_timelines_build.build_all() 生成分片与报告。
"""

from __future__ import annotations

import argparse
import json
import os
import re
import ssl
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path
from typing import Any
from urllib.parse import quote, unquote, urljoin, urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parent))
import entity_timelines_build as builder  # noqa: E402

TECHAOE2_JS_URL = 'https://seicing.com/js/techaoe2.js'
USER_AGENT = 'aoe2-analyzer-timelines-sync/1.0 (+https://github.com/linhongcun/aoe2-analyzer)'
RETRYABLE_HTTP_CODES = frozenset({429, 500, 502, 503, 504})


def make_ssl_context() -> ssl.SSLContext:
    try:
        import certifi  # type: ignore[import-not-found]

        return ssl.create_default_context(cafile=certifi.where())
    except ImportError:
        pass
    ctx = ssl.create_default_context()
    if ctx.cert_store_stats().get('x509_ca', 0) == 0:
        for candidate in (
            '/etc/ssl/cert.pem',
            '/opt/homebrew/etc/openssl@3/cert.pem',
            '/usr/local/etc/openssl@3/cert.pem',
        ):
            if os.path.exists(candidate):
                ctx.load_verify_locations(cafile=candidate)
                return ctx
        raise RuntimeError('No usable CA certificate bundle found for HTTPS requests')
    return ctx


def encode_request_url(iri: str) -> str:
    parts = urlsplit(iri)
    encoded_path = quote(unquote(parts.path), safe='/@:')
    return f'{parts.scheme}://{parts.netloc}{encoded_path}'


class PoliteFetcher:
    def __init__(
        self,
        *,
        cache_dir: Path,
        delay: float = 0.35,
        retries: int = 3,
        timeout: float = 20.0,
        refresh: bool = False,
    ) -> None:
        self.cache_dir = cache_dir
        self.delay = delay
        self.retries = retries
        self.timeout = timeout
        self.refresh = refresh
        self.ssl_ctx = make_ssl_context()
        self._last_network_at: float | None = None
        self.network_requests = 0
        self.cache_hits = 0

    def fetch(self, url: str, cache_rel: str) -> bytes:
        cache_path = self.cache_dir / cache_rel
        if not self.refresh and cache_path.is_file():
            self.cache_hits += 1
            return cache_path.read_bytes()

        req_url = encode_request_url(url)
        last_err: Exception | None = None
        for attempt in range(self.retries + 1):
            if self._last_network_at is not None and self.delay > 0:
                wait = self.delay - (time.monotonic() - self._last_network_at)
                if wait > 0:
                    time.sleep(wait)
            req = urllib.request.Request(req_url, headers={'User-Agent': USER_AGENT})
            try:
                self._last_network_at = time.monotonic()
                with urllib.request.urlopen(req, timeout=self.timeout, context=self.ssl_ctx) as resp:
                    if resp.status != 200:
                        raise RuntimeError(f'Unexpected HTTP {resp.status} for {url}')
                    data = resp.read()
                self.network_requests += 1
                cache_path.parent.mkdir(parents=True, exist_ok=True)
                cache_path.write_bytes(data)
                return data
            except urllib.error.HTTPError as exc:
                last_err = exc
                if exc.code not in RETRYABLE_HTTP_CODES or attempt >= self.retries:
                    raise RuntimeError(f'HTTP {exc.code} fetching {url}') from exc
                time.sleep(2**attempt)
            except (urllib.error.URLError, TimeoutError, OSError) as exc:
                last_err = exc
                if attempt >= self.retries:
                    raise RuntimeError(f'Network error fetching {url}: {exc}') from exc
                time.sleep(2**attempt)
        raise RuntimeError(f'Failed to fetch {url}: {last_err}')


def parse_index_links(index_html: str, index_url: str, entity_type: str) -> set[str]:
    prefix = builder.URL_PREFIXES[entity_type]
    pattern = re.compile(rf'^{re.escape(prefix)}[^/?#]+\.html$')
    found: set[str] = set()

    class LinkParser(HTMLParser):
        def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
            if tag.lower() != 'a':
                return
            for k, v in attrs:
                if k.lower() == 'href' and v:
                    joined = urljoin(index_url, v.strip())
                    parts = urlsplit(joined)
                    decoded = f'{parts.scheme}://{parts.netloc}{unquote(parts.path)}'
                    if decoded.startswith(prefix) and decoded.endswith('.html'):
                        if parts.query or parts.fragment or not pattern.match(decoded):
                            raise ValueError(f'Abnormal index link in {index_url}: {v!r}')
                        found.add(builder.normalize_url(decoded))

    parser = LinkParser()
    parser.feed(index_html)
    parser.close()
    return found


def sync_all(
    *,
    root: Path = builder.ROOT,
    cache_dir: Path | None = None,
    delay: float = 0.35,
    retries: int = 3,
    timeout: float = 20.0,
    refresh: bool = False,
) -> dict[str, Any]:
    resolved_cache = cache_dir if cache_dir is not None else root / 'scripts/.cache/entity_timelines'
    catalog = builder.load_catalog_mappings(root)
    fetcher = PoliteFetcher(
        cache_dir=resolved_cache,
        delay=delay,
        retries=retries,
        timeout=timeout,
        refresh=refresh,
    )

    js_bytes = fetcher.fetch(TECHAOE2_JS_URL, 'js/techaoe2.js')
    js_text = js_bytes.decode('utf-8')
    ayanami_dict = builder.parse_ayanami_dict(js_text)
    print(f'[sync] techaoe2.js: {len(js_bytes)}B, unique ayanami keys={len(ayanami_dict)}', flush=True)

    expected_by_type: dict[str, dict[str, str]] = {
        'civs': catalog['civCatalog'],
        'units': catalog['unitPages'],
        'buildings': catalog['buildingCatalog'],
    }

    indexes_meta: dict[str, Any] = {}
    pages_manifest: dict[str, list[dict[str, str]]] = {}
    snapshots_by_type: dict[str, dict[str, Any]] = {}
    used_ayanami_keys: set[str] = set()

    for entity_type in ('civs', 'units', 'buildings'):
        index_url = builder.INDEX_URLS[entity_type]
        index_name = urlsplit(index_url).path.rsplit('/', 1)[-1]
        index_bytes = fetcher.fetch(index_url, f'indexes/{index_name}')
        index_html = index_bytes.decode('utf-8')
        index_urls = parse_index_links(index_html, index_url, entity_type)
        mapped_pages = expected_by_type[entity_type]
        excluded = builder.validate_index_identity(entity_type, index_urls, set(mapped_pages.values()))
        indexes_meta[entity_type] = {
            'url': index_url,
            'documentSha256': builder.sha256_bytes(index_bytes),
            'indexPageCount': len(index_urls),
            'mappedUniquePageCount': len(mapped_pages),
            'excludedUnlistedPages': excluded,
        }
        print(
            f'[sync] index {entity_type}: {len(index_urls)} = {len(mapped_pages)} + {len(excluded)} excluded',
            flush=True,
        )

        ordered_keys = sorted(mapped_pages.keys(), key=int) if entity_type == 'buildings' else sorted(mapped_pages.keys())
        type_manifest_pages: list[dict[str, str]] = []
        type_snapshot_pages: dict[str, dict[str, str]] = {}
        total = len(ordered_keys)

        for idx, key in enumerate(ordered_keys, start=1):
            url = mapped_pages[key]
            page_bytes = fetcher.fetch(url, f'pages/{entity_type}/{key}.html')
            page_html = page_bytes.decode('utf-8')
            section_html = builder.extract_change_section_html(page_html)
            used_ayanami_keys.update(builder.find_referenced_ayanami_keys(section_html))
            type_manifest_pages.append(
                {
                    'key': key,
                    'sourceUrl': url,
                    'documentSha256': builder.sha256_bytes(page_bytes),
                    'sectionHtmlSha256': builder.sha256_text(section_html),
                }
            )
            type_snapshot_pages[key] = {
                'sourceUrl': url,
                'sectionHtml': section_html,
            }
            if idx % 25 == 0 or idx == total:
                print(
                    f'[sync] {entity_type}: {idx}/{total} (net={fetcher.network_requests}, cache={fetcher.cache_hits})',
                    flush=True,
                )

        pages_manifest[entity_type] = type_manifest_pages
        snapshots_by_type[entity_type] = {
            'schemaVersion': builder.SCHEMA_VERSION,
            'entityType': entity_type,
            'pages': type_snapshot_pages,
        }

    missing_keys = sorted(k for k in used_ayanami_keys if k not in ayanami_dict)
    if missing_keys:
        raise ValueError(f'Referenced empty <span> class(es) missing from ayanami: {missing_keys}')

    ayanami_snippets = {k: builder.ayanami_injected_html(ayanami_dict[k]) for k in sorted(used_ayanami_keys)}
    synced_at = datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')

    manifest = {
        'schemaVersion': builder.SCHEMA_VERSION,
        'syncedAt': synced_at,
        'civCatalog': catalog['civCatalog'],
        'techaoe2Js': {
            'url': TECHAOE2_JS_URL,
            'sha256': builder.sha256_bytes(js_bytes),
            'entryCount': len(ayanami_dict),
        },
        'ayanamiSnippets': ayanami_snippets,
        'indexes': indexes_meta,
        'pages': pages_manifest,
    }

    source_dir = root / 'data/sources/entity_timelines'
    source_dir.mkdir(parents=True, exist_ok=True)
    (source_dir / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    for entity_type in ('civs', 'units', 'buildings'):
        (source_dir / f'{entity_type}.json').write_text(
            json.dumps(snapshots_by_type[entity_type], ensure_ascii=False, indent=2) + '\n',
            encoding='utf-8',
        )

    print(
        f'[sync] snapshots written (ayanamiSnippets={len(ayanami_snippets)}, '
        f'net={fetcher.network_requests}, cache={fetcher.cache_hits}); running offline build...',
        flush=True,
    )
    return builder.build_all(root=root, check=False)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description='Polite online sync for seicing.com entity timelines.')
    parser.add_argument('--delay', type=float, default=0.35, help='Delay in seconds between real HTTP requests.')
    parser.add_argument('--retries', type=int, default=3, help='Retry count on transient errors.')
    parser.add_argument('--timeout', type=float, default=20.0, help='HTTP request timeout in seconds.')
    parser.add_argument('--refresh', action='store_true', help='Ignore local cache and re-fetch from seicing.com.')
    parser.add_argument('--cache-dir', type=Path, default=None, help='Local cache directory for raw HTML/JS.')
    parser.add_argument('--root', type=Path, default=builder.ROOT, help='Repository root directory.')
    args = parser.parse_args(argv)
    try:
        report = sync_all(
            root=args.root,
            cache_dir=args.cache_dir,
            delay=args.delay,
            retries=args.retries,
            timeout=args.timeout,
            refresh=args.refresh,
        )
    except Exception as exc:  # noqa: BLE001
        print(f'[error] entity_timelines_sync: {exc}', file=sys.stderr)
        return 1
    print(f'[sync] DONE totalRawBytes={report["shardSizes"]["totalRawBytes"]}')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
