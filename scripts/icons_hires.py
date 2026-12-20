"""高清图标：从 denniske/aoe2companion 的 256px DE 图标生成 128px webp（覆盖 aoe2techtree 的 48px 版本）。
按英文名匹配（去掉 Elite / 括号）；独特科技使用通用城堡/帝王独特科技图标；未匹配的保留 aoe2techtree 48px。"""
from __future__ import annotations

import gzip
import hashlib
import io
import json
import os
import re
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Mapping

from PIL import Image

from py_build_common import make_ssl_context

TREE_URL = 'https://api.github.com/repos/denniske/aoe2companion/git/trees/main?recursive=1'
RAW_BASE = 'https://raw.githubusercontent.com/denniske/aoe2companion'
USER_AGENT = 'aoe2-analyzer'
TIMEOUT_SEC = 20.0
SHA40_RE = re.compile(r'[0-9a-f]{40}')
ASSET_RE = re.compile(r'assets/(units|techs|buildings)/(.+)\.png$')
ALLOWED_UNMATCHED: dict[str, frozenset[int]] = {
    'units': frozenset(),
    'techs': frozenset({147}),  # Warships / 中型战船：aoe2companion 暂无对应高清 PNG，保留 aoe2techtree 48px
    'buildings': frozenset(),
}

norm = lambda s: re.sub(r'[^a-z0-9]', '', s.lower())
EXTRA = {'techs': {33: 'assets/techs/UniqueTechCastle.png', 107: 'assets/techs/UniqueTechImperial.png'}}


class _NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise RuntimeError(f'Unexpected HTTP {code} redirect blocked')


def resolve_github_token(env: Mapping[str, str] | None = None) -> str | None:
    env = os.environ if env is None else env
    for key in ('GITHUB_TOKEN', 'GH_TOKEN'):
        val = (env.get(key) or '').strip()
        if val:
            return val
    return None


def make_no_redirect_opener():
    return urllib.request.build_opener(_NoRedirectHandler(), urllib.request.HTTPSHandler(context=make_ssl_context()))


def _response_status(resp) -> int | None:
    status = getattr(resp, 'status', None)
    if status is not None:
        return status
    getcode = getattr(resp, 'getcode', None)
    return getcode() if callable(getcode) else None


def _read_response_parts(req, opener, *, timeout: float, label: str) -> tuple[bytes, object]:
    resp = opener.open(req, timeout=timeout)
    try:
        status = _response_status(resp)
        if status != 200:
            raise RuntimeError(f'{label}: unexpected HTTP {status}')
        return resp.read(), getattr(resp, 'headers', {}) or {}
    finally:
        close = getattr(resp, 'close', None)
        if callable(close):
            close()


def _read_response(req, opener, *, timeout: float, label: str) -> bytes:
    return _read_response_parts(req, opener, timeout=timeout, label=label)[0]


def _valid_sha40(value) -> bool:
    return isinstance(value, str) and SHA40_RE.fullmatch(value) is not None


def git_blob_sha1(raw: bytes) -> str:
    return hashlib.sha1(f'blob {len(raw)}\0'.encode('ascii') + raw).hexdigest()


def fetch_tree(opener=None, env: Mapping[str, str] | None = None, *, timeout: float = TIMEOUT_SEC) -> dict:
    opener = opener or make_no_redirect_opener()
    req = urllib.request.Request(TREE_URL, headers={'User-Agent': USER_AGENT, 'Accept-Encoding': 'gzip'})
    token = resolve_github_token(env)
    if token:
        req.add_unredirected_header('Authorization', f'Bearer {token}')
    payload, headers = _read_response_parts(req, opener, timeout=timeout, label='icon tree')
    encoding = str(headers.get('Content-Encoding', '')).lower()
    if 'gzip' in [part.strip() for part in encoding.split(',')]:
        payload = gzip.decompress(payload)
    tree = json.loads(payload.decode('utf-8'))
    if not isinstance(tree, dict):
        raise RuntimeError('icon tree: top-level JSON is not an object')
    if tree.get('truncated') is True:
        raise RuntimeError('icon tree: truncated upstream response')
    if not _valid_sha40(tree.get('sha')):
        raise RuntimeError('icon tree: missing or invalid sha')
    if not isinstance(tree.get('tree'), list) or not tree['tree']:
        raise RuntimeError('icon tree: missing or empty tree list')
    return tree


def fetch_raw_image(opener, tree_sha: str, path: str, *, timeout: float = TIMEOUT_SEC) -> bytes:
    if not _valid_sha40(tree_sha) or ASSET_RE.fullmatch(path) is None:
        raise RuntimeError('icon raw: invalid immutable source coordinate')
    req = urllib.request.Request(f'{RAW_BASE}/{tree_sha}/{path}', headers={'User-Agent': USER_AGENT})
    return _read_response(req, opener, timeout=timeout, label=f'icon raw {path}')


def index_tree(tree: dict) -> tuple[dict[str, dict[str, dict]], dict[str, dict]]:
    idx: dict[str, dict[str, dict]] = {}
    by_path: dict[str, dict] = {}
    for entry in tree['tree']:
        if not isinstance(entry, dict) or not isinstance(entry.get('path'), str):
            raise RuntimeError('icon tree: malformed entry')
        path = entry['path']
        m = ASSET_RE.fullmatch(path)
        if not m:
            continue
        if entry.get('type') != 'blob' or not _valid_sha40(entry.get('sha')):
            raise RuntimeError(f'icon tree: invalid blob metadata for {path}')
        idx.setdefault(m[1], {})[norm(m[2])] = entry
        by_path[path] = entry
    return idx, by_path


def _expected_pics(root: Path, kind: str) -> dict[int, list[str]]:
    pics: dict[int, list[str]] = {}
    with open(root / f'data/game/{kind}.json', encoding='utf-8') as f:
        rows = json.load(f)
    for row in rows:
        pic = row['pic']
        if not isinstance(pic, int):
            raise RuntimeError(f'{kind}: non-integer pic {pic!r}')
        pics.setdefault(pic, []).append(row['en'])
    return pics


def plan_icon_jobs(tree: dict, root: Path) -> tuple[list[tuple[str, int, str, str]], dict[str, list[tuple[int, list[str]]]], dict[str, int]]:
    idx, by_path = index_tree(tree)
    jobs: list[tuple[str, int, str, str]] = []
    unmatched: dict[str, list[tuple[int, list[str]]]] = {}
    expected: dict[str, int] = {}
    for kind in ('units', 'techs', 'buildings'):
        pics = _expected_pics(root, kind)
        expected[kind] = len(pics)
        unmatched[kind] = []
        for pic, names in pics.items():
            path = EXTRA.get(kind, {}).get(pic)
            entry = by_path.get(path) if path else None
            if path and entry is None:
                raise RuntimeError(f'icon tree: required EXTRA source missing: {path}')
            if not entry:
                for name in names:
                    hit = idx.get(kind, {}).get(norm(name)) or idx.get(kind, {}).get(norm(re.sub(r'\(.*?\)|^Elite ', '', name)))
                    if hit:
                        path = hit['path']
                        entry = hit
                        break
            if entry:
                jobs.append((kind, pic, entry['path'], entry['sha']))
            else:
                unmatched[kind].append((pic, list(names)))
    if not jobs:
        raise RuntimeError('icon tree: no matching high-res icon jobs')
    return jobs, unmatched, expected


def check_unmatched_whitelist(unmatched: dict[str, list[tuple[int, list[str]]]]) -> None:
    unexpected: list[str] = []
    for kind in ('units', 'techs', 'buildings'):
        for pic, _names in unmatched.get(kind, []):
            if pic not in ALLOWED_UNMATCHED[kind]:
                unexpected.append(f'{kind}/{pic}')
    if unexpected:
        raise RuntimeError('unmatched high-res icons outside whitelist: ' + ', '.join(unexpected))


def download_and_encode(job: tuple[str, int, str, str], *, tree_sha: str, opener, root: Path, timeout: float = TIMEOUT_SEC) -> tuple[str, int, str]:
    kind, pic, path, expected_sha = job
    raw = fetch_raw_image(opener, tree_sha, path, timeout=timeout)
    actual_sha = git_blob_sha1(raw)
    if actual_sha != expected_sha:
        raise RuntimeError(f'icon raw {path}: blob sha mismatch')
    im = Image.open(io.BytesIO(raw)).convert('RGBA')
    if im.width < 128:
        return (kind, pic, 'low_res_skipped')
    out = root / f'public/img/{kind}/{pic}.webp'
    out.parent.mkdir(parents=True, exist_ok=True)
    im.resize((128, 128), Image.LANCZOS).save(out, 'WEBP', quality=90, method=6)
    return (kind, pic, 'generated')


def verify_icon_file(path: Path, *, expect_128: bool) -> None:
    if not path.exists():
        raise RuntimeError(f'icon output missing: {path}')
    try:
        with Image.open(path) as img:
            img.load()
            size = img.size
    except Exception as exc:
        raise RuntimeError(f'icon output undecodable: {path}') from exc
    if expect_128 and size != (128, 128):
        raise RuntimeError(f'icon output size mismatch: {path} ({size[0]}x{size[1]})')


def reconcile_counts(expected: dict[str, int], generated: list[tuple[str, int, str]], low_res: list[tuple[str, int, str]], unmatched: dict[str, list[tuple[int, list[str]]]]) -> None:
    for kind in ('units', 'techs', 'buildings'):
        gen = sum(1 for item in generated if item[0] == kind)
        low = sum(1 for item in low_res if item[0] == kind)
        un = len(unmatched.get(kind, []))
        if gen + low + un != expected.get(kind, 0):
            raise RuntimeError(f'{kind}: icon accounting mismatch (generated + low_res_skipped + unmatched != expected)')


def main(root: str | Path = Path.cwd(), *, opener_factory=None, env: Mapping[str, str] | None = None, timeout: float = TIMEOUT_SEC) -> int:
    root = Path(root)
    opener_factory = opener_factory or make_no_redirect_opener
    tree_opener = opener_factory()
    tree = fetch_tree(tree_opener, env=env, timeout=timeout)
    tree_sha = tree['sha']
    jobs, unmatched, expected = plan_icon_jobs(tree, root)
    check_unmatched_whitelist(unmatched)

    raw_opener = opener_factory()
    with ThreadPoolExecutor(16) as executor:
        futures = [executor.submit(download_and_encode, job, tree_sha=tree_sha, opener=raw_opener, root=root, timeout=timeout) for job in jobs]
        outcomes = [future.result() for future in futures]

    generated = [item for item in outcomes if item[2] == 'generated']
    low_res = [item for item in outcomes if item[2] == 'low_res_skipped']
    unknown = [item for item in outcomes if item[2] not in ('generated', 'low_res_skipped')]
    if unknown:
        raise RuntimeError('icon pipeline: unknown worker outcome')
    reconcile_counts(expected, generated, low_res, unmatched)

    for kind, pic, _outcome in generated:
        verify_icon_file(root / f'public/img/{kind}/{pic}.webp', expect_128=True)
    retained: list[tuple[str, int, str]] = list(low_res)
    for kind, rows in unmatched.items():
        for pic, _names in rows:
            if pic in ALLOWED_UNMATCHED[kind]:
                retained.append((kind, pic, 'allowed_unmatched'))
    for kind, pic, _why in retained:
        verify_icon_file(root / f'public/img/{kind}/{pic}.webp', expect_128=False)

    for kind in ('units', 'techs', 'buildings'):
        matched = sum(1 for job in jobs if job[0] == kind)
        gen = sum(1 for item in generated if item[0] == kind)
        low = sum(1 for item in low_res if item[0] == kind)
        un = unmatched.get(kind, [])
        print(
            f'hires icons {kind}: tree_sha={tree_sha} expected={expected[kind]} matched={matched} '
            f'generated={gen} low_res_skipped={low} unmatched={len(un)} errors=0'
        )
        if un:
            print(f'hires icons {kind}: unmatched detail {[(pic, names) for pic, names in un]}')
    print(f'hires icons generated {len(generated)} skipped(low-res) {len(low_res)} unmatched {sum(len(v) for v in unmatched.values())}')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
