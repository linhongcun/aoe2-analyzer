#!/usr/bin/env python3
"""百科更新日志时代发售年月与补丁版本元数据离线校验及手动同步脚本（Issue 1930）。

更新日志版本元数据表仅由维护者手动运行 --sync 刷新，CI 仅执行纯离线 --check。

用法：
  python3 scripts/timeline_versions_sync.py --check [--root <path>]
  python3 scripts/timeline_versions_sync.py --sync [--dry-run] [--only-missing | --refresh]
      [--delay 0.25] [--retries 3] [--timeout 20] [--root <path>]
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable
from urllib.parse import urlencode, urlsplit

ROOT = Path(__file__).resolve().parent.parent
TIMELINES_DIR = Path('data/content/timelines')
VERSIONS_REL_PATH = TIMELINES_DIR / 'versions.json'
SHARD_FILES = (
    ('civs', TIMELINES_DIR / 'civs.json'),
    ('units', TIMELINES_DIR / 'units.json'),
    ('buildings', TIMELINES_DIR / 'buildings.json'),
)

OFFICIAL_API_URL = 'https://www.ageofempires.com/wp-json/wp/v2/posts'
USER_AGENT = 'aoe2-analyzer-timeline-versions/1.0 (+https://github.com/linhongcun/aoe2-analyzer)'
RETRYABLE_HTTP_CODES = frozenset({429, 500, 502, 503, 504})

VERSION_KEY_RE = re.compile(r'^(?:[0-9]{5,6}|[0-9]+\.[0-9]+[a-z]?)$')
DE_VERSION_RE = re.compile(r'^[0-9]{5,6}$')
DOTTED_VERSION_RE = re.compile(r'^([0-9]+)\.([0-9]+)([a-z])?$')
RELEASE_DATE_RE = re.compile(r'^(?:1999|20[0-9]{2})-(?:0[1-9]|1[0-2])$')
VERSION_DATE_RE = re.compile(r'^(?:1999|20[0-9]{2})-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12][0-9]|3[01]))?$')
SYNCED_AT_RE = re.compile(r'^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$')
# 与 data/schemas/content-timeline-versions.json 及 src/data/entityTimelines.ts 1:1 全串严格对等
OFFICIAL_PATCH_URL_RE = re.compile(r'^https://www\.ageofempires\.com/news/[A-Za-z0-9_-]+(?:/[A-Za-z0-9_-]+)*/?$')
OFFICIAL_URL_PATH_RE = re.compile(r'^/news/[A-Za-z0-9_-]+(?:/[A-Za-z0-9_-]+)*/?$')

ALLOWED_TOP_FIELDS = frozenset({'meta', 'releases', 'versions'})
ALLOWED_META_FIELDS = frozenset({'schemaVersion', 'source', 'officialApiUrl', 'syncedAt'})
ALLOWED_RELEASE_FIELDS = frozenset({'label', 'date'})
ALLOWED_VERSION_FIELDS = frozenset({'date', 'officialUrl', 'resolvedVersion', 'note', 'source'})

# 显式 PUP / 上游笔误白名单映射：保持分片原文版本号不变，透明指向正式公告
VERSION_ALIAS_MAP: dict[str, tuple[str, str]] = {
    '151401': ('153015', '公开测试预览（PUP）构建号，正式发布对应 153015'),
    '47725': ('44725', '上游整理页版本号笔误，正式发布对应 44725'),
    '36909': ('36906', '上游整理页版本号笔误，正式发布对应 36906'),
    '39606': ('36906', '上游整理页版本号笔误，正式发布对应 36906'),
}

# 经实证无独立 ageofempires.com 官方发布公告的版本（禁止伪造链接）
NO_OFFICIAL_PAGE_VERSIONS: frozenset[str] = frozenset({'158894', '4.8', '4.8b', '1.0', '1.0b', '1.0c'})

# HD 5.2–5.8 官方规范 slug 锁定（防止 WP 搜索被 AoE3/AoE4/AoM 或 Open Beta 误抢占）
HD_OFFICIAL_SLUGS: dict[str, str] = {
    '5.8': 'age-of-empires-ii-hd-patch-5-8-is-live',
    '5.7': 'aoe-ii-hd-patch-5-7-now-live',
    '5.5': 'age-empires-ii-hd-patch-5-5-now-live',
    '5.4': 'age-empires-ii-hd-patch-5-4-now-live',
    '5.3': 'age-of-empires-ii-hd-patch-5-3-now-live',
    '5.2': 'age-of-empires-ii-hd-patch-5-2-open-beta',
}

OTHER_GAME_NOISE_RE = re.compile(
    r'(?:age\s+of\s+empires\s+(?:iii|iv|mobile)|aoe\s*(?:iii|iv|3|4)|age-of-empires-(?:iii|iv|mobile)|aoe(?:3|4|iii|iv)|age\s+of\s+mythology|age-of-mythology|\baom\b)',
    re.IGNORECASE,
)
AOE2_SIGNAL_RE = re.compile(
    r'(?:age\s+of\s+empires\s+ii|age-of-empires-ii|aoe\s*ii|aoe2de|aoeiide|aoeii|aoe-ii|definitive[\s-]edition)',
    re.IGNORECASE,
)


def version_sort_key(ver: str) -> tuple[int, int, int, int]:
    """唯一版本号排序键：DE 数字降序，其后点分版本按主/次/后缀降序（5.8 -> 4.8b -> 4.8 -> 1.0c -> 1.0b -> 1.0）。"""
    if DE_VERSION_RE.fullmatch(ver):
        return (0, -int(ver), 0, 0)
    match = DOTTED_VERSION_RE.fullmatch(ver)
    if match is None:
        raise ValueError(f'非法版本号键：{ver!r}')
    major, minor, suffix = int(match.group(1)), int(match.group(2)), match.group(3)
    return (1, -major, -minor, -(ord(suffix) if suffix else 0))


def _no_duplicate_pairs_hook(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    obj: dict[str, Any] = {}
    for key, value in pairs:
        if key in obj:
            raise ValueError(f'重复 JSON 键：{key!r}')
        obj[key] = value
    return obj


def load_json_strict(path: Path) -> Any:
    text = path.read_text(encoding='utf-8')
    return json.loads(text, object_pairs_hook=_no_duplicate_pairs_hook)


def validate_official_url(url: Any) -> str | None:
    """三端 1:1 严格白名单复核：全串正则 + 裸 ?/# 拦截 + urlsplit 字段逐项核验。"""
    if not isinstance(url, str):
        return 'officialUrl 必须为字符串或 null'
    if not OFFICIAL_PATCH_URL_RE.fullmatch(url):
        return f'officialUrl 不符合严格白名单格式：{url!r}'
    if '?' in url or '#' in url:
        return f'officialUrl 不允许包含查询串或锚点：{url!r}'
    parts = urlsplit(url)
    if parts.scheme != 'https':
        return f'officialUrl 协议必须为 https：{url!r}'
    if parts.netloc != 'www.ageofempires.com':
        return f'officialUrl 主机必须严格为 www.ageofempires.com（无端口与大小写变体）：{url!r}'
    if parts.hostname != 'www.ageofempires.com':
        return f'officialUrl 主机名非法：{url!r}'
    if parts.port is not None or parts.username is not None or parts.password is not None:
        return f'officialUrl 不允许包含端口或凭据：{url!r}'
    if parts.query != '' or parts.fragment != '':
        return f'officialUrl 不允许包含查询参数或片段：{url!r}'
    if not OFFICIAL_URL_PATH_RE.fullmatch(parts.path):
        return f'officialUrl 路径必须位于 /news/ 下：{url!r}'
    return None


def validate_calendar_date(value: Any, *, allow_month_only: bool) -> str | None:
    if not isinstance(value, str):
        return f'日期必须为字符串，收到 {type(value).__name__}'
    pattern = VERSION_DATE_RE if allow_month_only else RELEASE_DATE_RE
    if not pattern.fullmatch(value):
        return f'日期格式非法：{value!r}'
    fmt = '%Y-%m' if len(value) == 7 else '%Y-%m-%d'
    try:
        datetime.strptime(value, fmt)
    except ValueError:
        return f'日期不是有效日历日期：{value!r}'
    return None


def collect_shard_context(root: Path) -> tuple[list[str], set[str], list[str]]:
    errors: list[str] = []
    release_lists: dict[str, list[str]] = {}
    shard_versions: set[str] = set()

    for kind, rel in SHARD_FILES:
        path = root / rel
        if not path.is_file():
            errors.append(f'缺少实体分片：{rel}')
            continue
        try:
            data = load_json_strict(path)
        except (OSError, json.JSONDecodeError, ValueError) as exc:
            errors.append(f'无法读取分片 {rel}：{exc}')
            continue
        meta = data.get('meta') if isinstance(data, dict) else None
        releases = meta.get('releases') if isinstance(meta, dict) else None
        if not isinstance(releases, list) or len(releases) != 15 or not all(isinstance(r, str) and r.strip() for r in releases):
            errors.append(f'分片 {rel} 的 meta.releases 必须为 15 项非空字符串数组')
            continue
        release_lists[kind] = releases

        records = data.get('pages') if kind == 'units' else data.get('entities')
        if not isinstance(records, dict):
            errors.append(f'分片 {rel} 缺少有效记录映射')
            continue
        for record in records.values():
            if not isinstance(record, dict):
                continue
            for group in record.get('groups') or []:
                if not isinstance(group, dict):
                    continue
                for entry in group.get('entries') or []:
                    if not isinstance(entry, dict):
                        continue
                    for ver in entry.get('versions') or []:
                        if isinstance(ver, str):
                            shard_versions.add(ver)

    if len(release_lists) == len(SHARD_FILES):
        first_kind, first_releases = next(iter(release_lists.items()))
        for kind, releases in release_lists.items():
            if releases != first_releases:
                errors.append(f'分片 {kind} 与 {first_kind} 的 meta.releases 不一致')
        return first_releases, shard_versions, errors
    return [], shard_versions, errors


def validate_versions_document(
    doc: Any,
    *,
    shard_releases: list[str],
    shard_versions: set[str],
) -> list[str]:
    errors: list[str] = []
    if not isinstance(doc, dict):
        return ['versions.json 顶层必须是 JSON 对象']

    top_keys = set(doc.keys())
    if top_keys != ALLOWED_TOP_FIELDS:
        missing_top = sorted(ALLOWED_TOP_FIELDS - top_keys)
        extra_top = sorted(top_keys - ALLOWED_TOP_FIELDS)
        if missing_top:
            errors.append(f'顶层缺少必填键：{missing_top}')
        if extra_top:
            errors.append(f'顶层存在非法多余键：{extra_top}')

    # 2. meta 契约与防布尔真值（P2-2）
    meta = doc.get('meta')
    if not isinstance(meta, dict):
        errors.append('meta 必须是 JSON 对象')
    else:
        for forbidden in ('generatedBy', 'generated_by'):
            if forbidden in meta:
                errors.append(f'manual 数据族 meta 禁止包含 {forbidden}')
        meta_keys = set(meta.keys())
        missing_meta = sorted(ALLOWED_META_FIELDS - meta_keys)
        extra_meta = sorted(meta_keys - ALLOWED_META_FIELDS - {'generatedBy', 'generated_by'})
        if missing_meta:
            errors.append(f'meta 缺少必填键：{missing_meta}')
        if extra_meta:
            errors.append(f'meta 存在非法多余键：{extra_meta}')
        schema_ver = meta.get('schemaVersion')
        if type(schema_ver) is not int or schema_ver != 1:
            errors.append(f'meta.schemaVersion 必须严格为整数 1，收到 {schema_ver!r}（{type(schema_ver).__name__}）')
        source = meta.get('source')
        if not isinstance(source, str) or not source.strip():
            errors.append('meta.source 必须为非空字符串')
        if meta.get('officialApiUrl') != OFFICIAL_API_URL:
            errors.append(f'meta.officialApiUrl 必须等于 {OFFICIAL_API_URL!r}')
        synced_at = meta.get('syncedAt')
        if not isinstance(synced_at, str) or not SYNCED_AT_RE.fullmatch(synced_at):
            errors.append(f'meta.syncedAt 必须为 UTC ISO-8601 时间戳：{synced_at!r}')
        else:
            try:
                datetime.strptime(synced_at, '%Y-%m-%dT%H:%M:%SZ')
            except ValueError:
                errors.append(f'meta.syncedAt 不是有效日期时间：{synced_at!r}')

    # 3. 15 时代与三份分片 1:1 对齐及单调非递减
    releases = doc.get('releases')
    if not isinstance(releases, list):
        errors.append('releases 必须是数组')
    else:
        if shard_releases and len(releases) != len(shard_releases):
            errors.append(f'releases 长度必须为 {len(shard_releases)}，实际为 {len(releases)}')
        prev_date: str | None = None
        for idx, item in enumerate(releases):
            if not isinstance(item, dict):
                errors.append(f'releases[{idx}] 必须是对象')
                continue
            item_keys = set(item.keys())
            if item_keys != ALLOWED_RELEASE_FIELDS:
                errors.append(f'releases[{idx}] 键集必须为 {sorted(ALLOWED_RELEASE_FIELDS)}，实际为 {sorted(item_keys)}')
            label = item.get('label')
            if shard_releases and idx < len(shard_releases) and label != shard_releases[idx]:
                errors.append(f'releases[{idx}].label 应为 {shard_releases[idx]!r}，实际为 {label!r}')
            date_val = item.get('date')
            date_err = validate_calendar_date(date_val, allow_month_only=False)
            if date_err:
                errors.append(f'releases[{idx}].date {date_err}')
            elif isinstance(date_val, str):
                if prev_date is not None and date_val < prev_date:
                    errors.append(f'releases[{idx}].date ({date_val}) 早于前一项 ({prev_date})，违反单调非递减')
                prev_date = date_val

    # 4–11. versions 覆盖、死键、字段白名单、日期、URL、别名一致性、DE 底线与无官方页守卫
    versions = doc.get('versions')
    if not isinstance(versions, dict) or not versions:
        errors.append('versions 必须是非空对象')
        return errors

    version_keys = set(versions.keys())
    missing_vers = sorted(shard_versions - version_keys)
    if missing_vers:
        errors.append(f'三份分片中存在未登记版本号：{missing_vers}')

    alias_targets: set[str] = set()
    for entry in versions.values():
        if isinstance(entry, dict) and isinstance(entry.get('resolvedVersion'), str):
            alias_targets.add(entry['resolvedVersion'])

    extra_vers = sorted(version_keys - shard_versions - alias_targets)
    if extra_vers:
        errors.append(f'versions 中存在孤立冗余版本号：{extra_vers}')

    for ver, entry in versions.items():
        if not isinstance(ver, str) or not VERSION_KEY_RE.fullmatch(ver):
            errors.append(f'非法版本号键：{ver!r}')
        if not isinstance(entry, dict):
            errors.append(f'versions[{ver!r}] 必须是对象')
            continue

        entry_keys = set(entry.keys())
        if 'date' not in entry or 'officialUrl' not in entry:
            errors.append(f'versions[{ver!r}] 缺少必填字段 date 或 officialUrl')
        unknown_keys = sorted(entry_keys - ALLOWED_VERSION_FIELDS)
        if unknown_keys:
            errors.append(f'versions[{ver!r}] 包含未允许字段：{unknown_keys}')

        date_val = entry.get('date')
        if date_val is not None:
            date_err = validate_calendar_date(date_val, allow_month_only=True)
            if date_err:
                errors.append(f'versions[{ver!r}].date {date_err}')

        url_val = entry.get('officialUrl')
        if url_val is not None:
            url_err = validate_official_url(url_val)
            if url_err:
                errors.append(f'versions[{ver!r}] {url_err}')

        if 'note' in entry and (not isinstance(entry['note'], str) or not entry['note'].strip()):
            errors.append(f'versions[{ver!r}].note 必须为非空字符串')
        if 'source' in entry and (not isinstance(entry['source'], str) or not entry['source'].strip()):
            errors.append(f'versions[{ver!r}].source 必须为非空字符串')

        # 9. resolvedVersion 别名一致性
        if 'resolvedVersion' in entry:
            target_ver = entry['resolvedVersion']
            if not isinstance(target_ver, str) or not VERSION_KEY_RE.fullmatch(target_ver):
                errors.append(f'versions[{ver!r}].resolvedVersion 格式非法：{target_ver!r}')
            elif target_ver == ver:
                errors.append(f'versions[{ver!r}].resolvedVersion 禁止自指')
            elif target_ver not in versions:
                errors.append(f'versions[{ver!r}].resolvedVersion 指向不存在的版本 {target_ver!r}')
            else:
                target_entry = versions[target_ver]
                if isinstance(target_entry, dict):
                    if 'resolvedVersion' in target_entry:
                        errors.append(f'versions[{ver!r}].resolvedVersion 禁止链式映射至别名 {target_ver!r}')
                    if not isinstance(entry.get('note'), str) or not entry['note'].strip():
                        errors.append(f'versions[{ver!r}] 带 resolvedVersion 时必须提供非空 note')
                    if date_val is None or date_val != target_entry.get('date'):
                        errors.append(f'versions[{ver!r}].date 必须非空且与目标 {target_ver!r} 一致')
                    if url_val is None or url_val != target_entry.get('officialUrl'):
                        errors.append(f'versions[{ver!r}].officialUrl 必须非空且与目标 {target_ver!r} 一致')

        # 10. DE 官方覆盖底线
        if isinstance(ver, str) and DE_VERSION_RE.fullmatch(ver) and ver not in NO_OFFICIAL_PAGE_VERSIONS:
            if not isinstance(date_val, str) or len(date_val) != 10:
                errors.append(f'DE 版本 {ver} 必须具备完整 YYYY-MM-DD 日期')
            if not isinstance(url_val, str):
                errors.append(f'DE 版本 {ver} 必须具备官方公告链接 officialUrl')

        # 11. 无官方页版本诚实守卫
        if ver in NO_OFFICIAL_PAGE_VERSIONS and url_val is not None:
            errors.append(f'无官方公告版本 {ver} 的 officialUrl 必须为 null，禁止伪造链接')

    # 白名单别名凡出现在分片中必登记对应 resolvedVersion
    for alias_ver, (expected_target, _alias_note) in VERSION_ALIAS_MAP.items():
        if alias_ver in shard_versions:
            entry = versions.get(alias_ver)
            if not isinstance(entry, dict) or entry.get('resolvedVersion') != expected_target:
                errors.append(f'白名单别名 {alias_ver} 必须登记 resolvedVersion={expected_target!r}')

    return errors


def check_versions(root: Path = ROOT) -> list[str]:
    """纯离线 fail-closed 校验入口（零网络导入、零外网请求）。"""
    shard_releases, shard_versions, shard_errors = collect_shard_context(root)
    if shard_errors:
        return shard_errors
    versions_path = root / VERSIONS_REL_PATH
    if not versions_path.is_file():
        return [f'缺少版本元数据表：{VERSIONS_REL_PATH}']
    try:
        doc = load_json_strict(versions_path)
    except (OSError, json.JSONDecodeError, ValueError) as exc:
        return [f'无法解析 {VERSIONS_REL_PATH}：{exc}']
    return validate_versions_document(doc, shard_releases=shard_releases, shard_versions=shard_versions)


def _strip_html(raw: str) -> str:
    return re.sub(r'<[^>]+>', '', raw).strip()


def select_best_de_post(ver: str, posts: list[dict[str, Any]]) -> dict[str, Any] | None:
    """确定性筛选 AoE2 DE 补丁贴文：独立数字边界、排除 AoE3/AoE4/AoM 噪声、正式贴优先于预览贴。"""
    num_re = re.compile(rf'(?<!\d){re.escape(ver)}(?!\d)')
    candidates: list[tuple[tuple[int, int, int, str, int], dict[str, Any]]] = []
    for post in posts:
        if not isinstance(post, dict):
            continue
        link = post.get('link')
        date_raw = post.get('date')
        if not isinstance(link, str) or validate_official_url(link) is not None:
            continue
        if not isinstance(date_raw, str) or len(date_raw) < 10:
            continue
        date_str = date_raw[:10]
        if validate_calendar_date(date_str, allow_month_only=True) is not None or len(date_str) != 10:
            continue

        title_obj = post.get('title')
        title_raw = title_obj.get('rendered', '') if isinstance(title_obj, dict) else str(title_obj or '')
        title = _strip_html(title_raw)
        slug = str(post.get('slug') or urlsplit(link).path.strip('/').split('/')[-1])
        combined = f'{title} {slug}'

        if not num_re.search(combined):
            continue
        if OTHER_GAME_NOISE_RE.search(combined):
            continue
        if not AOE2_SIGNAL_RE.search(combined):
            continue

        lower_combined = combined.lower()
        is_preview = int('preview' in lower_combined or 'pup' in lower_combined or 'beta' in lower_combined)
        has_update_word = int(bool(re.search(r'\b(?:update|hotfix|patch)\b', lower_combined)))
        slug_has_num = int(bool(num_re.search(slug)))
        post_id = int(post.get('id', 0)) if isinstance(post.get('id'), int) else 0
        # 元组越大越优：正式贴 > 预览贴，带 update/hotfix > 其他，slug 含版本号 > 仅标题含
        score = (1 - is_preview, has_update_word, slug_has_num, date_str, -post_id)
        candidates.append((score, post))

    if not candidates:
        return None
    candidates.sort(key=lambda item: item[0], reverse=True)
    return candidates[0][1]


def _make_ssl_context() -> Any:
    import ssl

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


def _create_wp_fetcher(*, delay: float, retries: int, timeout: float) -> Callable[[dict[str, str]], list[dict[str, Any]]]:
    import urllib.error
    import urllib.request

    ssl_ctx = _make_ssl_context()
    last_request_at: list[float | None] = [None]

    def _fetch_wp_posts(params: dict[str, str]) -> list[dict[str, Any]]:
        query = urlencode(params)
        url = f'{OFFICIAL_API_URL}?{query}'
        last_err: Exception | None = None
        for attempt in range(retries + 1):
            if last_request_at[0] is not None and delay > 0:
                wait = delay - (time.monotonic() - last_request_at[0])
                if wait > 0:
                    time.sleep(wait)
            req = urllib.request.Request(url, headers={'User-Agent': USER_AGENT, 'Accept': 'application/json'})
            try:
                last_request_at[0] = time.monotonic()
                with urllib.request.urlopen(req, timeout=timeout, context=ssl_ctx) as resp:
                    if resp.status != 200:
                        raise RuntimeError(f'Unexpected HTTP {resp.status} for {url}')
                    payload = json.loads(resp.read().decode('utf-8'))
                return payload if isinstance(payload, list) else []
            except urllib.error.HTTPError as exc:
                last_err = exc
                if exc.code not in RETRYABLE_HTTP_CODES or attempt >= retries:
                    raise RuntimeError(f'HTTP {exc.code} fetching {url}') from exc
                time.sleep(2**attempt)
            except (urllib.error.URLError, TimeoutError, OSError) as exc:
                last_err = exc
                if attempt >= retries:
                    raise RuntimeError(f'Network error fetching {url}: {exc}') from exc
                time.sleep(2**attempt)
        raise RuntimeError(f'Failed to fetch {url}: {last_err}')

    return _fetch_wp_posts


def sync_versions(
    root: Path = ROOT,
    *,
    dry_run: bool = False,
    only_missing: bool = False,
    refresh: bool = False,
    delay: float = 0.25,
    retries: int = 3,
    timeout: float = 20.0,
    fetcher: Callable[[dict[str, str]], list[dict[str, Any]]] | None = None,
    synced_at: str | None = None,
) -> tuple[dict[str, Any], list[str]]:
    """手动按需同步官方公告元数据表，落盘前必经全量离线校验。"""
    shard_releases, shard_versions, shard_errors = collect_shard_context(root)
    if shard_errors:
        raise RuntimeError('；'.join(shard_errors))

    versions_path = root / VERSIONS_REL_PATH
    existing: dict[str, Any] = load_json_strict(versions_path) if versions_path.is_file() else {}
    existing_versions: dict[str, dict[str, Any]] = dict(existing.get('versions') or {})
    existing_releases: list[dict[str, str]] = list(existing.get('releases') or [])

    fetch_posts = fetcher or _create_wp_fetcher(delay=delay, retries=retries, timeout=timeout)

    needed_versions = set(shard_versions)
    for alias_ver, (target_ver, _note) in VERSION_ALIAS_MAP.items():
        if alias_ver in shard_versions:
            needed_versions.add(target_ver)

    updated: dict[str, dict[str, Any]] = {}
    changes: list[str] = []

    def should_query(ver: str) -> bool:
        if refresh:
            return True
        cur = existing_versions.get(ver)
        if cur is None:
            return True
        if only_missing:
            return cur.get('officialUrl') is None or cur.get('date') is None
        return False

    # 先处理非别名版本
    for ver in sorted(needed_versions, key=version_sort_key):
        if ver in VERSION_ALIAS_MAP:
            continue
        cur = existing_versions.get(ver)
        if ver in NO_OFFICIAL_PAGE_VERSIONS:
            if cur is not None:
                entry = dict(cur)
                entry['officialUrl'] = None
                updated[ver] = entry
            else:
                updated[ver] = {
                    'date': None,
                    'officialUrl': None,
                    'note': '无独立 ageofempires.com 官方发布公告',
                }
                changes.append(f'+ {ver}（无官方公告页）')
            continue

        if ver in HD_OFFICIAL_SLUGS:
            if not should_query(ver) and cur is not None:
                updated[ver] = dict(cur)
                continue
            slug = HD_OFFICIAL_SLUGS[ver]
            posts = fetch_posts({'slug': slug, 'per_page': '5'})
            matched = next((p for p in posts if isinstance(p, dict) and p.get('slug') == slug), None)
            if matched is None:
                if cur is not None:
                    updated[ver] = dict(cur)
                    continue
                raise RuntimeError(f'未能从官方 API 命中 HD 版本 {ver}（slug={slug}）')
            entry = {
                'date': str(matched['date'])[:10],
                'officialUrl': str(matched['link']),
                'source': 'ageofempires.com',
            }
            if cur and isinstance(cur.get('note'), str) and cur['note'].strip():
                entry['note'] = cur['note']
            if cur != entry:
                changes.append(f'~ {ver} -> {entry["date"]} {entry["officialUrl"]}')
            updated[ver] = entry
            continue

        if DE_VERSION_RE.fullmatch(ver):
            if not should_query(ver) and cur is not None:
                updated[ver] = dict(cur)
                continue
            posts = fetch_posts({'search': ver, 'per_page': '20'})
            matched = select_best_de_post(ver, posts)
            if matched is None:
                raise RuntimeError(f'未能从官方 API 命中 DE 版本 {ver}，请核实是否需加入别名或无公告名单')
            entry = {
                'date': str(matched['date'])[:10],
                'officialUrl': str(matched['link']),
                'source': 'ageofempires.com',
            }
            if 'preview' in entry['officialUrl'].lower():
                entry['note'] = '官方公告沿用预览期链接地址'
            if cur != entry:
                changes.append(f'{"+" if cur is None else "~"} {ver} -> {entry["date"]} {entry["officialUrl"]}')
            updated[ver] = entry
            continue

        if cur is not None:
            updated[ver] = dict(cur)
        else:
            updated[ver] = {'date': None, 'officialUrl': None}
            changes.append(f'+ {ver}（待人工补充历史日期）')

    # 再处理显式白名单别名
    for alias_ver in sorted(needed_versions, key=version_sort_key):
        if alias_ver not in VERSION_ALIAS_MAP:
            continue
        target_ver, alias_note = VERSION_ALIAS_MAP[alias_ver]
        target_entry = updated.get(target_ver)
        if not target_entry or not target_entry.get('date') or not target_entry.get('officialUrl'):
            raise RuntimeError(f'别名 {alias_ver} 的目标版本 {target_ver} 缺少有效日期或官方链接')
        entry = {
            'date': target_entry['date'],
            'officialUrl': target_entry['officialUrl'],
            'resolvedVersion': target_ver,
            'note': alias_note,
            'source': 'ageofempires.com',
        }
        cur = existing_versions.get(alias_ver)
        if cur != entry:
            changes.append(f'{"+" if cur is None else "~"} {alias_ver} -> alias {target_ver} ({entry["date"]})')
        updated[alias_ver] = entry

    sorted_versions = {ver: updated[ver] for ver in sorted(updated.keys(), key=version_sort_key)}
    timestamp = synced_at or datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    existing_meta = existing.get('meta') if isinstance(existing.get('meta'), dict) else {}
    doc: dict[str, Any] = {
        'meta': {
            'schemaVersion': 1,
            'source': existing_meta.get('source') or 'Age of Empires 官方公告（ageofempires.com）与历史版本记录',
            'officialApiUrl': OFFICIAL_API_URL,
            'syncedAt': timestamp,
        },
        'releases': existing_releases,
        'versions': sorted_versions,
    }

    validation_errors = validate_versions_document(doc, shard_releases=shard_releases, shard_versions=shard_versions)
    if validation_errors:
        raise RuntimeError('同步结果未通过离线校验：\n' + '\n'.join(f'  - {err}' for err in validation_errors))

    if not dry_run:
        versions_path.parent.mkdir(parents=True, exist_ok=True)
        versions_path.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    return doc, changes


def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description='百科更新日志版本元数据表离线校验与手动同步工具')
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--check', action='store_true', help='纯离线校验 versions.json（零外网请求）')
    mode.add_argument('--sync', action='store_true', help='手动联网查询 ageofempires.com WP REST API 刷新 versions.json')
    parser.add_argument('--dry-run', action='store_true', help='仅配合 --sync：打印变更预览但不写盘')
    sync_scope = parser.add_mutually_exclusive_group()
    sync_scope.add_argument('--only-missing', action='store_true', help='仅配合 --sync：只补齐缺失或无外链的版本')
    sync_scope.add_argument('--refresh', action='store_true', help='仅配合 --sync：全量刷新 DE 与 HD 官方公告')
    parser.add_argument('--delay', type=float, default=0.25, help='两次外网请求最小间隔秒数（默认 0.25）')
    parser.add_argument('--retries', type=int, default=3, help='可重试 HTTP/网络错误最大重试次数（默认 3）')
    parser.add_argument('--timeout', type=float, default=20.0, help='单次请求超时秒数（默认 20）')
    parser.add_argument('--root', type=Path, default=ROOT, help='仓库根目录（默认自动定位）')
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_arg_parser()
    args = parser.parse_args(argv)
    if args.check and (args.dry_run or args.only_missing or args.refresh):
        parser.error('--dry-run / --only-missing / --refresh 禁止与 --check 混用')

    root = args.root.resolve()
    if args.check:
        errors = check_versions(root)
        if errors:
            for err in errors:
                print(f'[error] {err}', file=sys.stderr)
            return 1
        doc = load_json_strict(root / VERSIONS_REL_PATH)
        print(
            f'timeline-versions check OK: {len(doc["releases"])} releases, '
            f'{len(doc["versions"])} versions (offline)',
        )
        return 0

    try:
        doc, changes = sync_versions(
            root,
            dry_run=args.dry_run,
            only_missing=args.only_missing,
            refresh=args.refresh,
            delay=args.delay,
            retries=args.retries,
            timeout=args.timeout,
        )
    except RuntimeError as exc:
        print(f'[error] {exc}', file=sys.stderr)
        return 1

    action = 'dry-run' if args.dry_run else 'written'
    print(f'timeline-versions sync ({action}): {len(doc["versions"])} versions, {len(changes)} change(s)')
    for line in changes:
        print(f'  {line}')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
