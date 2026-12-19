"""Shared thin scaffold for Python data builders, source checks, and cached fetchers."""
from __future__ import annotations

import argparse
import hashlib
import http.client
import json
import os
import ssl
import subprocess
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
RETRYABLE_HTTP_CODES = frozenset({429, 500, 502, 503, 504})


def polite_urlopen(
    url: str,
    *,
    headers: dict[str, str],
    ssl_ctx: ssl.SSLContext,
    retries: int = 3,
    timeout: float = 20.0,
    delay: float = 0.0,
    last_request_at: list[float | None] | None = None,
) -> bytes:
    """Rate-limited HTTPS GET with exponential backoff on transient errors."""
    last_err: Exception | None = None
    for attempt in range(retries + 1):
        if last_request_at is not None and last_request_at[0] is not None and delay > 0:
            wait = delay - (time.monotonic() - last_request_at[0])
            if wait > 0:
                time.sleep(wait)
        req = urllib.request.Request(url, headers=headers)
        try:
            if last_request_at is not None:
                last_request_at[0] = time.monotonic()
            with urllib.request.urlopen(req, timeout=timeout, context=ssl_ctx) as resp:
                if resp.status != 200:
                    raise RuntimeError(f'Unexpected HTTP {resp.status} for {url}')
                return resp.read()
        except urllib.error.HTTPError as exc:
            last_err = exc
            if exc.code not in RETRYABLE_HTTP_CODES or attempt >= retries:
                raise RuntimeError(f'HTTP {exc.code} fetching {url}') from exc
            time.sleep(2**attempt)
        except (urllib.error.URLError, http.client.HTTPException, TimeoutError, OSError) as exc:
            last_err = exc
            if attempt >= retries:
                raise RuntimeError(f'Network error fetching {url}: {exc}') from exc
            time.sleep(2**attempt)
    raise RuntimeError(f'Failed to fetch {url}: {last_err}')


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_text(text: str) -> str:
    return sha256_bytes(text.encode('utf-8'))


def sha256_file(path: Path) -> str:
    return sha256_bytes(path.read_bytes())


def verify_sha256(data: bytes, expected: str, label: str, *, message: str | None = None) -> bytes:
    actual = sha256_bytes(data)
    if actual != expected:
        raise ValueError(message or f'{label}: sha256 不符（期望 {expected}，实际 {actual}）')
    return data


def read_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding='utf-8'))


def make_ssl_context() -> ssl.SSLContext:
    """Create a TLS context preferring certifi, falling back to system CA bundles."""
    try:
        import certifi  # type: ignore[import-not-found]

        return ssl.create_default_context(cafile=certifi.where())
    except Exception:
        pass
    ctx = ssl.create_default_context()
    for ca in (
        '/etc/ssl/cert.pem',
        '/opt/homebrew/etc/openssl@3/cert.pem',
        '/usr/local/etc/openssl@3/cert.pem',
    ):
        if os.path.exists(ca):
            try:
                ctx.load_verify_locations(cafile=ca)
                break
            except Exception:
                continue
    return ctx


def fetch_cached_bytes(
    url: Any,
    cache_path: Path,
    *,
    expected_sha256: str | None = None,
    label: str = '',
    timeout: int = 30,
    user_agent: str = 'aoe2-analyzer',
    verify_message: str | None = None,
) -> bytes:
    """Fetch bytes from cache or URL (or lazy URL callable) with optional SHA-256 verification."""
    if cache_path.exists():
        data = cache_path.read_bytes()
        lbl = label or str(cache_path)
        return verify_sha256(data, expected_sha256, lbl, message=verify_message) if expected_sha256 else data
    resolved_url = url() if callable(url) else url
    lbl = label or resolved_url
    req = urllib.request.Request(resolved_url, headers={'User-Agent': user_agent})
    ctx = make_ssl_context()
    data = b''
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
                data = resp.read()
            break
        except (urllib.error.URLError, http.client.HTTPException, TimeoutError, OSError):
            if attempt >= 2:
                raise
            time.sleep(0.5 * (attempt + 1))
    if expected_sha256:
        verify_sha256(data, expected_sha256, lbl, message=verify_message)
    cache_path.parent.mkdir(parents=True, exist_ok=True)
    cache_path.write_bytes(data)
    return data


def parse_check_flag(description: str | None = None, check_help: str | None = None) -> bool:
    parser = argparse.ArgumentParser(description=description)
    kwargs: dict[str, Any] = {'action': 'store_true'}
    if check_help:
        kwargs['help'] = check_help
    parser.add_argument('--check', **kwargs)
    return bool(parser.parse_args().check)


def _is_json_scalar(value: Any) -> bool:
    return value is None or isinstance(value, (bool, int, float, str))


def dumps_hybrid_json(
    data: Any,
    *,
    sort_keys: bool = False,
    allow_nan: bool = True,
    max_width: int = 100,
    max_leaf_keys: int = 6,
    trailing_newline: bool = True,
) -> str:
    """Serialize JSON with indent=2 object hierarchy while folding short scalar arrays and flat leaf objects."""

    def enc(value: Any) -> str:
        return json.dumps(value, ensure_ascii=False, allow_nan=allow_nan)

    def fmt(node: Any, level: int) -> str:
        if _is_json_scalar(node):
            return enc(node)
        if isinstance(node, list):
            if not node:
                return '[]'
            if all(_is_json_scalar(item) for item in node):
                items = [enc(item) for item in node]
                single = '[' + ', '.join(items) + ']'
                if len(single) <= max_width:
                    return single
                pad = ' ' * (level + 2)
                lines: list[str] = []
                cur = pad + items[0]
                for item in items[1:]:
                    if len(cur) + 2 + len(item) <= max_width:
                        cur += ', ' + item
                    else:
                        lines.append(cur + ',')
                        cur = pad + item
                lines.append(cur)
                return '[\n' + '\n'.join(lines) + '\n' + (' ' * level) + ']'
            pad = ' ' * (level + 2)
            parts = [pad + fmt(item, level + 2) for item in node]
            return '[\n' + ',\n'.join(parts) + '\n' + (' ' * level) + ']'
        if isinstance(node, dict):
            if not node:
                return '{}'
            items = sorted(node.items()) if sort_keys else list(node.items())
            if level > 0 and len(items) <= max_leaf_keys and all(_is_json_scalar(val) for _, val in items):
                single = '{' + ', '.join(f'{enc(k)}: {enc(val)}' for k, val in items) + '}'
                if len(single) <= max_width:
                    return single
            pad = ' ' * (level + 2)
            parts = [f'{pad}{enc(k)}: {fmt(val, level + 2)}' for k, val in items]
            return '{\n' + ',\n'.join(parts) + '\n' + (' ' * level) + '}'
        raise TypeError(f'Object of type {type(node).__name__} is not JSON serializable')

    text = fmt(data, 0)
    return text + ('\n' if trailing_newline else '')


def format_json(
    data: Any,
    *,
    indent: int | None = 2,
    sort_keys: bool = True,
    compact: bool = False,
    hybrid: bool = False,
    allow_nan: bool = True,
    trailing_newline: bool = True,
) -> str:
    if compact and hybrid:
        raise ValueError('compact and hybrid JSON formatting are mutually exclusive')
    if compact:
        text = json.dumps(data, ensure_ascii=False, separators=(',', ':'), sort_keys=sort_keys, allow_nan=allow_nan)
        return text + ('\n' if trailing_newline else '')
    if hybrid:
        return dumps_hybrid_json(data, sort_keys=sort_keys, allow_nan=allow_nan, trailing_newline=trailing_newline)
    text = json.dumps(data, ensure_ascii=False, indent=indent, sort_keys=sort_keys, allow_nan=allow_nan)
    return text + ('\n' if trailing_newline else '')


def write_or_check_text(
    path: Path,
    text: str,
    *,
    check: bool,
    stale_message: str,
    max_bytes: int | None = None,
    max_bytes_message: str | None = None,
) -> str:
    if max_bytes is not None and len(text.encode('utf-8')) > max_bytes:
        raise SystemExit(max_bytes_message or f'{path.name} exceeds {max_bytes} bytes')
    if check:
        if not path.exists() or path.read_text(encoding='utf-8') != text:
            raise SystemExit(stale_message)
    else:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding='utf-8')
    return text


def write_or_check_json(
    path: Path,
    data: Any,
    *,
    check: bool,
    stale_message: str,
    max_bytes: int | None = None,
    max_bytes_message: str | None = None,
    indent: int | None = 2,
    sort_keys: bool = True,
    compact: bool = False,
    hybrid: bool = False,
    allow_nan: bool = True,
    trailing_newline: bool = True,
) -> str:
    text = format_json(
        data,
        indent=indent,
        sort_keys=sort_keys,
        compact=compact,
        hybrid=hybrid,
        allow_nan=allow_nan,
        trailing_newline=trailing_newline,
    )
    return write_or_check_text(
        path,
        text,
        check=check,
        stale_message=stale_message,
        max_bytes=max_bytes,
        max_bytes_message=max_bytes_message,
    )


def write_or_check_bytes(
    path: Path,
    data: bytes,
    *,
    check: bool,
    stale_message: str,
    error_cls: type[BaseException] = ValueError,
) -> None:
    if check:
        if not path.exists() or path.read_bytes() != data:
            raise error_cls(stale_message)
    else:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)


def run_dat_dump(
    dump_code: str,
    cache_prefix: str,
    *,
    manifest: Any = None,
    key_len: int = 16,
    use_stdout: bool = False,
    hash_dat_bytes: bool = False,
) -> Any:
    """Run a small genieutils DAT extraction script in the isolated venv with SHA-256 caching."""
    from dat_source import CACHE, DAT, _venv_python, fetch_dat

    dat_path = fetch_dat()
    dat_hash = sha256_file(dat_path) if hash_dat_bytes else DAT['sha256']
    if manifest is not None:
        manifest_text = json.dumps(manifest, sort_keys=True)
        key = sha256_text(dump_code + manifest_text + dat_hash)[:key_len]
        cache = CACHE / f'{cache_prefix}.{dat_hash[:12]}.{key}.json'
        if not cache.exists():
            manifest_path = CACHE / f'{cache_prefix}.{dat_hash[:12]}.{key}.ids.json'
            manifest_path.write_text(manifest_text, encoding='utf-8')
            subprocess.check_call([str(_venv_python()), '-c', dump_code, str(dat_path), str(manifest_path), str(cache)])
        return read_json(cache)

    key = sha256_text(dat_hash + dump_code)[:key_len]
    cache = CACHE / f'{cache_prefix}.{key}.json'
    if not cache.exists():
        if use_stdout:
            raw = subprocess.check_output([str(_venv_python()), '-c', dump_code, str(dat_path)], text=True)
            json.loads(raw)
            cache.write_text(raw, encoding='utf-8')
        else:
            subprocess.check_call([str(_venv_python()), '-c', dump_code, str(dat_path), str(cache)])
    return read_json(cache)


def run_source197_cli(
    output_path: Path,
    payload: Any,
    *,
    label: str,
    check: bool,
    max_bytes: int = 64 * 1024,
) -> None:
    """Shared CLI check/write with 64 KiB cap for bounded physical source evidence scripts."""
    write_or_check_json(
        output_path,
        payload,
        check=check,
        stale_message=f'{label} is not reproducible',
        max_bytes=max_bytes,
        max_bytes_message=f'{label} exceeds 64 KiB',
        hybrid=True,
        sort_keys=True,
    )
    print(f'{label} reproducible' if check else f'generated {output_path}')
