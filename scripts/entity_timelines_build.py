#!/usr/bin/env python3
"""纯离线构建与校验文明、单位、建筑轻量更新日志分片（Issue 1642）。

单一事实源：从 data/sources/entity_timelines/ 有界 #change 区块快照与清单、
data/game/{civs,units,buildings}.json 及 data/sources/catalog_introductions.json
纯离线构建三份紧凑运行时分片与纯 JSON 统计报告。严禁执行任何网络请求。
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import re
import sys
from html.parser import HTMLParser
from pathlib import Path
from typing import Any
from urllib.parse import unquote, urlsplit

_SCRIPTS_DIR = str(Path(__file__).resolve().parent)
if _SCRIPTS_DIR not in sys.path:
    sys.path.insert(0, _SCRIPTS_DIR)

from entity_timelines_classifier import (  # noqa: E402
    CIV_DEBUT_BY_RELEASE as CIV_DEBUT_BY_RELEASE,
    CIV_EN_DEBUT as CIV_EN_DEBUT,
    IMPACT_OVERRIDES,
    VALID_IMPACTS as VALID_IMPACTS,
    apply_semantic_classification,
    build_civ_zh_debut_map,
    build_impact_override_index,
    build_semantic_classification_report,
    classify_timeline_entry as classify_timeline_entry,
    verify_cross_entity_impact_consistency,
    verify_impact_overrides,
)
from py_build_common import dumps_hybrid_json  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
SCHEMA_VERSION = 1
SOURCE_LABEL = 'Seicing（seicing.com）'
MAX_TOTAL_GZIP_BYTES = 150 * 1024

INDEX_URLS: dict[str, str] = {
    'civs': 'https://seicing.com/html/aoe2/index-aoe2.html',
    'units': 'https://seicing.com/html/aoe2/index-aoe2units.html',
    'buildings': 'https://seicing.com/html/aoe2/index-aoe2buildings.html',
}

URL_PREFIXES: dict[str, str] = {
    'civs': 'https://seicing.com/html/aoe2/2/',
    'units': 'https://seicing.com/html/aoe2/unit/',
    'buildings': 'https://seicing.com/html/aoe2/buildings/',
}

TIMELINE_RELEASES: tuple[str, ...] = (
    '国王时代',
    '征服者',
    '失落帝国',
    '非洲王国',
    '蛮王崛起',
    '最后的可汗',
    '西方霸主',
    '公爵的崛起',
    '印度王朝',
    '罗马归来',
    '皇家山脉',
    '成王败寇',
    '三国',
    '最后的酋长',
    '维京传奇',
)

RELEASE_TO_IDX: dict[str, int] = {label: idx for idx, label in enumerate(TIMELINE_RELEASES)}

EXCLUDED_UNLISTED_RULES: dict[str, dict[str, dict[str, str]]] = {
    'civs': {},
    'units': {
        'https://seicing.com/html/aoe2/unit/索洛托勇士.html': {
            'pageKey': '索洛托勇士',
            'reason': '站内 data/game/units.json（固定 DE 188329 .dat）未收录该单位，按 #1642 规则显式排除，不扩增站内单位目录',
        },
    },
    'buildings': {},
}

RESOURCE_ICON_MAP: dict[str, tuple[str, str]] = {
    '/aoe4/tech/肉.png': ('食物', 'food'),
    '/aoe4/tech/木.png': ('木材', 'wood'),
    '/aoe4/tech/金.png': ('黄金', 'gold'),
    '/aoe4/tech/石.png': ('石头', 'stone'),
    '/aoe4/tech/时间.png': ('时间', 'time'),
}

_CIV_ICON_RE = re.compile(r'/aoe2/CivIcon-[A-Za-z0-9_-]+\.(?:png|webp)$', re.I)
# 源站 techaoe2.js 中经人工核验的后写覆盖重复键（JS 对象字面量以后声明为准）：
# L70 旧版描述被 L881 新版描述覆盖；其余任何异值重复键仍严格报错阻断。
AYANAMI_LAST_WRITE_WINS_KEYS: frozenset[str] = frozenset({'箭船'})
# 源站经人工核验的无更新日志措辞白名单（其余非空文本仍严格阻断，防止穿透 #oth）：
NO_LOG_MARKERS: frozenset[str] = frozenset({'暂无', '暂无。', '暂时还没有任何更新', '暂时还没有任何更新。'})
# 源站单页资料片标题笔误显式映射表：(page_url, raw_label, occurrence_index) -> canonical_label。
# occurrence_index 为该 raw_label 在该页内 0-based 出现序号，严禁跨页宽泛兜底。
PAGE_RELEASE_HEADING_OVERRIDES: dict[tuple[str, str, int], str] = {
    # 贸易马车：56005 版本属于《公爵的崛起》，源站漏写“的”字
    ('https://seicing.com/html/aoe2/unit/贸易马车.html', '公爵崛起', 0): '公爵的崛起',
    # 世界奇观：第 2 个“蛮王崛起”实为《印度王朝》（2022 印度更名印度斯坦并改为胡马雍陵），位于《最后的可汗》之后
    ('https://seicing.com/html/aoe2/buildings/世界奇观.html', '蛮王崛起', 1): '印度王朝',
}

UNRELEASED_PLACEHOLDER_RE = re.compile(r'待补充|待定|TBD|PUP|预览|测试服|未实装|敬请期待')
_DE_PLAIN_VERSION_RE = re.compile(r'[0-9]{5,6}')
# 上游快照锁定不变，解析条目时统一已定正式译名（issue 2745）。
ENTRY_TERM_NORMALIZATIONS: tuple[tuple[str, str], ...] = (
    ('文德尔之遗', '文德尔传承'),
)
ENTRY_VERSION_CALIBRATIONS: tuple[dict[str, str], ...] = (
    {
        'sourceUrl': 'https://seicing.com/html/aoe2/unit/骑象射手.html',
        'matchText': '185872版本补丁后，骑象射手的成本从60食物80黄金调整为70食物80黄金',
        'fixedText': '188329版本补丁后，骑象射手的成本从60食物80黄金调整为70食物80黄金',
    },
    {
        'sourceUrl': 'https://seicing.com/html/aoe2/unit/骑象射手.html',
        'matchText': '185872版本补丁后，骑象射手的生命值从230下调到220',
        'fixedText': '188329版本补丁后，骑象射手的生命值从230下调到220',
    },
    {
        'sourceUrl': 'https://seicing.com/html/aoe2/unit/精锐骑象射手.html',
        'matchText': '185872版本补丁后，骑象射手的成本从60食物80黄金调整为70食物80黄金',
        'fixedText': '188329版本补丁后，骑象射手的成本从60食物80黄金调整为70食物80黄金',
    },
    {
        'sourceUrl': 'https://seicing.com/html/aoe2/unit/精锐骑象射手.html',
        'matchText': '185872版本补丁后，精锐骑象射手的生命值从280下调到270',
        'fixedText': '188329版本补丁后，精锐骑象射手的生命值从280下调到270',
    },
    {
        'sourceUrl': 'https://seicing.com/html/aoe2/unit/蔷琵斥候.html',
        'matchText': '185872版本补丁后，蔷琵斥候对骑兵和骆驼兵的额外伤害从+1上调到+2',
        'fixedText': '188329版本补丁后，蔷琵斥候对骑兵和骆驼兵的额外伤害从+1上调到+2',
    },
)
CALIBRATION_EVIDENCE = 'DE Update 188329 官方平衡说明（https://www.ageofempires.com/news/age-of-empires-ii-de-update-188329/）；data/patch-notes/188329.json；docs/patch-notes/188329.md'

_FORBIDDEN_ANCHORS = frozenset({'oth', 'relk', 'his'})
_SYNCED_AT_RE = re.compile(r'^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$')
_CJK_SPACE_RE = re.compile(r'(?<=[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]) (?=[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef])')

_SEP = r'\s*(?:[、/]|和|与|及)\s*'
_VER_SUFFIX = r'(?:版本(?:更新|补丁)?|补丁|更新|热修(?:复)?|小补丁|中(?:的)?更新)'
_VER_PREFIX = r'(?:DE\s+(?:(?:Update|Build|Patch|版本|补丁|更新|热修(?:复)?)\s*)?|(?:版本|补丁|更新|热修(?:复)?|Update|Build|Patch))\s*[:：]?\s*'
_DOT_PREFIX = r'(?:版本|补丁|更新|热修(?:复)?|Patch)\s*[:：]?\s*'

_DE_AFTER_RE = re.compile(rf'(?<![\d.])\d{{5,6}}(?:{_SEP}\d{{5,6}})*(?![\d.])\s*{_VER_SUFFIX}')
_DE_BEFORE_RE = re.compile(rf'{_VER_PREFIX}\d{{5,6}}(?:{_SEP}\d{{5,6}})*(?![\d.])', re.I)
_DE_PAREN_RE = re.compile(rf'[（(]\s*(\d{{5,6}}(?:{_SEP}\d{{5,6}})*)\s*[）)]')
_DOT_AFTER_RE = re.compile(rf'(?<![\d.])\d+\.\d+[a-z]?(?:{_SEP}\d+\.\d+[a-z]?)*(?![\d.a-zA-Z])\s*{_VER_SUFFIX}', re.I)
_DOT_BEFORE_RE = re.compile(rf'{_DOT_PREFIX}(?<![\d.])\d+\.\d+[a-z]?(?:{_SEP}\d+\.\d+[a-z]?)*(?![\d.a-zA-Z])', re.I)

_DE_TOKEN_RE = re.compile(r'(?<![\d.])\d{5,6}(?![\d.])')
_DOT_TOKEN_RE = re.compile(r'(?<![\d.])\d+\.\d+[a-z]?(?![\d.a-zA-Z])', re.I)


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_text(text: str) -> str:
    return sha256_bytes(text.encode('utf-8'))


def normalize_url(url: str) -> str:
    parts = urlsplit(url.strip())
    if parts.scheme != 'https' or parts.netloc != 'seicing.com' or parts.query or parts.fragment:
        raise ValueError(f'Invalid seicing URL: {url!r}')
    decoded_path = unquote(parts.path)
    if any(ch.isspace() for ch in decoded_path):
        raise ValueError(f'Whitespace in decoded URL path: {url!r}')
    return f'https://seicing.com{decoded_path}'


def page_key_from_unit_url(url: str) -> str:
    norm = normalize_url(url)
    prefix = URL_PREFIXES['units']
    if not norm.startswith(prefix) or not norm.endswith('.html'):
        raise ValueError(f'Invalid unit URL: {url!r}')
    key = norm[len(prefix) : -len('.html')]
    if not key or '/' in key:
        raise ValueError(f'Invalid unit pageKey derived from {url!r}')
    return key


def _skip_js_ws_and_comments(text: str, pos: int) -> int:
    n = len(text)
    while pos < n:
        ch = text[pos]
        if ch in ' \t\r\n':
            pos += 1
            continue
        if text.startswith('//', pos):
            nl = text.find('\n', pos + 2)
            pos = n if nl < 0 else nl + 1
            continue
        if text.startswith('/*', pos):
            end = text.find('*/', pos + 2)
            if end < 0:
                raise ValueError('Unterminated block comment in JS')
            pos = end + 2
            continue
        break
    return pos


def _read_js_string(text: str, pos: int) -> tuple[str, int]:
    quote = text[pos]
    pos += 1
    out: list[str] = []
    n = len(text)
    while pos < n:
        ch = text[pos]
        if ch == '\\':
            pos += 1
            if pos >= n:
                raise ValueError('Unterminated escape in JS string')
            esc = text[pos]
            if esc == 'n':
                out.append('\n')
            elif esc == 'r':
                out.append('\r')
            elif esc == 't':
                out.append('\t')
            elif esc == 'u' and pos + 4 < n:
                hex_code = text[pos + 1 : pos + 5]
                out.append(chr(int(hex_code, 16)))
                pos += 4
            elif esc == '\n':
                pass
            elif esc == '\r':
                if pos + 1 < n and text[pos + 1] == '\n':
                    pos += 1
            else:
                out.append(esc)
            pos += 1
            continue
        if quote == '`' and ch == '$' and pos + 1 < n and text[pos + 1] == '{':
            raise ValueError('Unexpected template interpolation ${...} inside ayanami entry')
        if ch == quote:
            return ''.join(out), pos + 1
        out.append(ch)
        pos += 1
    raise ValueError(f'Unterminated JS string starting with {quote!r}')


def parse_ayanami_dict(js_text: str) -> dict[str, str]:
    match = re.search(r'\b(?:let|const|var)\s+ayanami\s*=\s*\{', js_text)
    if not match:
        raise ValueError('Could not locate ayanami object literal in techaoe2.js')
    brace_start = match.end() - 1
    pos = brace_start + 1
    depth = 1
    n = len(js_text)
    while pos < n and depth > 0:
        pos = _skip_js_ws_and_comments(js_text, pos)
        if pos >= n:
            break
        ch = js_text[pos]
        if ch in ('"', "'", '`'):
            _, pos = _read_js_string(js_text, pos)
        elif ch == '{':
            depth += 1
            pos += 1
        elif ch == '}':
            depth -= 1
            if depth == 0:
                break
            pos += 1
        else:
            pos += 1
    if depth != 0:
        raise ValueError('Unterminated ayanami object literal')

    body = js_text[brace_start + 1 : pos]
    result: dict[str, str] = {}
    cursor = 0
    end = len(body)
    while cursor < end:
        cursor = _skip_js_ws_and_comments(body, cursor)
        if cursor >= end:
            break
        if body[cursor] == ',':
            cursor += 1
            continue
        if body[cursor] in ('"', "'"):
            key, cursor = _read_js_string(body, cursor)
        else:
            id_match = re.match(r'[A-Za-z_$][\w$]*', body[cursor:])
            if not id_match:
                raise ValueError(f'Unexpected token in ayanami key at offset {cursor}: {body[cursor : cursor + 30]!r}')
            key = id_match.group(0)
            cursor += len(key)
        cursor = _skip_js_ws_and_comments(body, cursor)
        if cursor >= end or body[cursor] != ':':
            raise ValueError(f'Expected ":" after ayanami key {key!r}')
        cursor += 1
        cursor = _skip_js_ws_and_comments(body, cursor)
        if cursor >= end or body[cursor] not in ('"', "'", '`'):
            raise ValueError(f'Expected string/template value for ayanami key {key!r}')
        val, cursor = _read_js_string(body, cursor)
        if key in result:
            if result[key] == val:
                pass
            elif key in AYANAMI_LAST_WRITE_WINS_KEYS:
                result[key] = val
            else:
                raise ValueError(f'Conflicting duplicate ayanami key: {key!r}')
        else:
            result[key] = val
        cursor = _skip_js_ws_and_comments(body, cursor)
        if cursor < end:
            if body[cursor] == ',':
                cursor += 1
            else:
                raise ValueError(f'Expected "," after ayanami entry {key!r}, got {body[cursor : cursor + 20]!r}')
    if not result:
        raise ValueError('Parsed empty ayanami dictionary')
    return result


def ayanami_injected_html(raw_value: str) -> str:
    idx = raw_value.lower().rfind('<br>')
    tail = raw_value[idx + 4 :] if idx >= 0 else raw_value
    return tail.strip()


def _check_forbidden_anchors(section_html: str) -> None:
    class AnchorScanner(HTMLParser):
        def __init__(self) -> None:
            super().__init__(convert_charrefs=True)
            self.found: list[str] = []

        def _inspect(self, attrs: list[tuple[str, str | None]]) -> None:
            for k, v in attrs:
                if k.lower() == 'id' and v and v.strip().lower() in _FORBIDDEN_ANCHORS:
                    self.found.append(v.strip())

        def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
            self._inspect(attrs)

        def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
            self._inspect(attrs)

    scanner = AnchorScanner()
    scanner.feed(section_html)
    scanner.close()
    if scanner.found:
        raise ValueError(f'Section penetrated into forbidden anchor(s): {scanner.found}')


def extract_change_section_html(full_html: str) -> str:
    line_offsets = [0]
    for line in full_html.splitlines(keepends=True):
        line_offsets.append(line_offsets[-1] + len(line))

    def abs_pos(line: int, col: int) -> int:
        return line_offsets[line - 1] + col

    class SectionSlicer(HTMLParser):
        def __init__(self) -> None:
            super().__init__(convert_charrefs=False)
            self.div_stack: list[int] = []
            self.change_count = 0
            self.target_start: int | None = None
            self.target_depth: int | None = None
            self.target_end: int | None = None

        def _check_change_anchor(self, attrs: list[tuple[str, str | None]]) -> None:
            for k, v in attrs:
                if k.lower() == 'id' and v and v.strip().lower() == 'change':
                    self.change_count += 1
                    if self.change_count > 1:
                        raise ValueError('Duplicate id="change" anchor found in page')
                    if not self.div_stack:
                        raise ValueError('id="change" anchor found outside any <div>')
                    self.target_start = self.div_stack[-1]
                    self.target_depth = len(self.div_stack)

        def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
            t = tag.lower()
            if t == 'div':
                self.div_stack.append(abs_pos(*self.getpos()))
            self._check_change_anchor(attrs)

        def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
            self._check_change_anchor(attrs)

        def handle_endtag(self, tag: str) -> None:
            if tag.lower() == 'div' and self.div_stack:
                cur_depth = len(self.div_stack)
                self.div_stack.pop()
                if self.target_depth is not None and self.target_end is None and cur_depth == self.target_depth:
                    pos = abs_pos(*self.getpos())
                    gt = full_html.find('>', pos)
                    if gt < 0:
                        raise ValueError('Malformed closing </div> tag for #change section')
                    self.target_end = gt + 1

    slicer = SectionSlicer()
    slicer.feed(full_html)
    slicer.close()

    if slicer.change_count == 0:
        raise ValueError('Missing id="change" anchor in page')
    if slicer.target_start is None or slicer.target_end is None:
        raise ValueError('Unclosed target <div> for id="change" section')

    section = full_html[slicer.target_start : slicer.target_end]
    _check_forbidden_anchors(section)
    return section


def normalize_text(raw: str) -> str:
    text = raw.replace('\u00a0', ' ').replace('\u200b', '')
    text = re.sub(r'[\r\n\t]+', ' ', text)
    text = re.sub(r' {2,}', ' ', text)
    text = _CJK_SPACE_RE.sub('', text)
    return text.strip()


def extract_versions(text: str) -> list[str]:
    hits: list[tuple[int, str]] = []
    for regex in (_DE_AFTER_RE, _DE_BEFORE_RE):
        for match in regex.finditer(text):
            span_start = match.start()
            for tok in _DE_TOKEN_RE.finditer(match.group(0)):
                hits.append((span_start + tok.start(), tok.group(0)))
    for match in _DE_PAREN_RE.finditer(text):
        group_start = match.start(1)
        for tok in _DE_TOKEN_RE.finditer(match.group(1)):
            num = int(tok.group(0))
            if 30000 <= num <= 999999:
                hits.append((group_start + tok.start(), tok.group(0)))
    for regex in (_DOT_AFTER_RE, _DOT_BEFORE_RE):
        for match in regex.finditer(text):
            span_start = match.start()
            for tok in _DOT_TOKEN_RE.finditer(match.group(0)):
                hits.append((span_start + tok.start(), tok.group(0).lower()))
    hits.sort(key=lambda item: item[0])
    versions: list[str] = []
    seen: set[str] = set()
    for _, ver in hits:
        if ver not in seen:
            seen.add(ver)
            versions.append(ver)
    return versions


def find_unmatched_five_six_digit_tokens(text: str, versions: list[str]) -> list[str]:
    ver_set = set(versions)
    return [tok for tok in _DE_TOKEN_RE.findall(text) if tok not in ver_set]


def _classify_img(src: str, page_url: str, metrics: dict[str, Any]) -> tuple[str, bool]:
    if not src:
        raise ValueError(f'Empty <img src> in #change ({page_url})')
    decoded_path = unquote(urlsplit(src).path)
    for suffix, (zh_word, metric_key) in RESOURCE_ICON_MAP.items():
        if decoded_path.endswith(suffix):
            metrics['resourceIconHits'][metric_key] += 1
            metrics['resourceIconHits']['total'] += 1
            return zh_word, False
    if _CIV_ICON_RE.search(decoded_path):
        metrics['civIconStripped'] += 1
        return '', True
    raise ValueError(f'Unregistered <img> in #change ({page_url}): {src}')


def _parse_inline_fragment(
    fragment_html: str,
    page_url: str,
    ayanami_snippets: dict[str, str],
    metrics: dict[str, Any],
    parts: list[str],
    depth: int = 0,
) -> bool:
    if depth > 4:
        raise ValueError(f'Recursive ayanami expansion exceeded max depth in {page_url}')
    had_civ_icon = False

    class InlineParser(HTMLParser):
        def __init__(self) -> None:
            super().__init__(convert_charrefs=True)
            self.span_stack: list[dict[str, Any]] = []

        def _mark_child(self) -> None:
            if self.span_stack:
                self.span_stack[-1]['has_child'] = True

        def _handle_img(self, attrs: list[tuple[str, str | None]]) -> None:
            nonlocal had_civ_icon
            attr_map = {k.lower(): (v or '') for k, v in attrs}
            replacement, is_civ = _classify_img(attr_map.get('src', ''), page_url, metrics)
            if replacement:
                parts.append(replacement)
            if is_civ:
                had_civ_icon = True

        def _inject_classes(self, classes: list[str]) -> None:
            nonlocal had_civ_icon
            for cls in classes:
                if cls not in ayanami_snippets:
                    raise ValueError(f'Unmatched empty <span class="{cls}"> in {page_url}')
                metrics['ayanamiHits'] += 1
                metrics['ayanamiKeysUsed'].add(cls)
                nested_civ = _parse_inline_fragment(
                    ayanami_snippets[cls],
                    page_url,
                    ayanami_snippets,
                    metrics,
                    parts,
                    depth + 1,
                )
                if nested_civ:
                    had_civ_icon = True

        def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
            t = tag.lower()
            self._mark_child()
            if t == 'span':
                attr_map = {k.lower(): (v or '') for k, v in attrs}
                classes = [c for c in attr_map.get('class', '').split() if c]
                self.span_stack.append({'classes': classes, 'has_text': False, 'has_child': False})
            elif t == 'img':
                self._handle_img(attrs)
            elif t == 'br':
                parts.append(' ')

        def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
            t = tag.lower()
            self._mark_child()
            if t == 'span':
                attr_map = {k.lower(): (v or '') for k, v in attrs}
                classes = [c for c in attr_map.get('class', '').split() if c]
                if classes:
                    self._inject_classes(classes)
            elif t == 'img':
                self._handle_img(attrs)
            elif t == 'br':
                parts.append(' ')

        def handle_endtag(self, tag: str) -> None:
            if tag.lower() == 'span' and self.span_stack:
                sp = self.span_stack.pop()
                if not sp['has_text'] and not sp['has_child'] and sp['classes']:
                    self._inject_classes(sp['classes'])

        def handle_data(self, data: str) -> None:
            if data.strip() and self.span_stack:
                self.span_stack[-1]['has_text'] = True
            parts.append(data)

    parser = InlineParser()
    parser.feed(fragment_html)
    parser.close()
    return had_civ_icon


def find_referenced_ayanami_keys(section_html: str) -> set[str]:
    keys: set[str] = set()

    class SpanFinder(HTMLParser):
        def __init__(self) -> None:
            super().__init__(convert_charrefs=True)
            self.in_h1 = 0
            self.in_li = False
            self.span_stack: list[dict[str, Any]] = []

        def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
            t = tag.lower()
            if t == 'h1':
                self.in_h1 += 1
                return
            if self.in_h1 > 0:
                return
            if t == 'li':
                self.in_li = True
                return
            if self.in_li:
                if self.span_stack:
                    self.span_stack[-1]['has_child'] = True
                if t == 'span':
                    attr_map = {k.lower(): (v or '') for k, v in attrs}
                    classes = [c for c in attr_map.get('class', '').split() if c]
                    self.span_stack.append({'classes': classes, 'has_text': False, 'has_child': False})

        def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
            if self.in_h1 > 0 or not self.in_li:
                return
            if self.span_stack:
                self.span_stack[-1]['has_child'] = True
            if tag.lower() == 'span':
                attr_map = {k.lower(): (v or '') for k, v in attrs}
                for c in attr_map.get('class', '').split():
                    if c:
                        keys.add(c)

        def handle_endtag(self, tag: str) -> None:
            t = tag.lower()
            if t == 'h1' and self.in_h1 > 0:
                self.in_h1 -= 1
                return
            if self.in_h1 > 0:
                return
            if t == 'li':
                self.in_li = False
                self.span_stack.clear()
                return
            if self.in_li and t == 'span' and self.span_stack:
                sp = self.span_stack.pop()
                if not sp['has_text'] and not sp['has_child']:
                    for c in sp['classes']:
                        keys.add(c)

        def handle_data(self, data: str) -> None:
            if self.in_li and data.strip() and self.span_stack:
                self.span_stack[-1]['has_text'] = True

    finder = SpanFinder()
    finder.feed(section_html)
    finder.close()
    return keys


def parse_change_section(
    section_html: str,
    page_url: str,
    ayanami_snippets: dict[str, str],
    release_to_idx: dict[str, int] | None = None,
) -> dict[str, Any]:
    _check_forbidden_anchors(section_html)
    rel_map = release_to_idx if release_to_idx is not None else RELEASE_TO_IDX
    metrics: dict[str, Any] = {
        'ayanamiHits': 0,
        'ayanamiKeysUsed': set(),
        'resourceIconHits': {'food': 0, 'wood': 0, 'gold': 0, 'stone': 0, 'time': 0, 'total': 0},
        'civIconStripped': 0,
        'unmatchedFiveSixDigitTokens': [],
    }
    groups: list[dict[str, Any]] = []

    class ChangeParser(HTMLParser):
        def __init__(self) -> None:
            super().__init__(convert_charrefs=True)
            self.in_h1 = 0
            self.after_h1 = False
            self.seen_change_anchor = False
            self.ul_depth = 0
            self.in_heading_b = 0
            self.heading_buf: list[str] = []
            self.raw_heading_counts: dict[str, int] = {}
            self.current_group: dict[str, Any] | None = None
            self.in_li = False
            self.li_parts: list[str] = []
            self.li_had_civ_icon = False
            self.span_stack: list[dict[str, Any]] = []
            self.outside_text: list[str] = []

        def _mark_span_child(self) -> None:
            if self.span_stack:
                self.span_stack[-1]['has_child'] = True

        def _inject_ayanami(self, classes: list[str]) -> None:
            for cls in classes:
                if cls not in ayanami_snippets:
                    raise ValueError(f'Unmatched empty <span class="{cls}"> in {page_url}')
                metrics['ayanamiHits'] += 1
                metrics['ayanamiKeysUsed'].add(cls)
                nested_civ = _parse_inline_fragment(
                    ayanami_snippets[cls],
                    page_url,
                    ayanami_snippets,
                    metrics,
                    self.li_parts,
                    depth=1,
                )
                if nested_civ:
                    self.li_had_civ_icon = True

        def _handle_img_in_li(self, attrs: list[tuple[str, str | None]]) -> None:
            attr_map = {k.lower(): (v or '') for k, v in attrs}
            replacement, is_civ = _classify_img(attr_map.get('src', ''), page_url, metrics)
            if replacement:
                self.li_parts.append(replacement)
            if is_civ:
                self.li_had_civ_icon = True

        def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
            t = tag.lower()
            attr_map = {k.lower(): (v or '') for k, v in attrs}
            if attr_map.get('id', '').strip().lower() == 'change':
                self.seen_change_anchor = True
            if t == 'h1':
                self.in_h1 += 1
                return
            if self.in_h1 > 0:
                return
            if not self.after_h1:
                return
            if t == 'ul':
                if self.ul_depth >= 1:
                    raise ValueError(f'Nested <ul> inside #change in {page_url}')
                if self.current_group is None:
                    raise ValueError(f'Orphan <ul> before any release heading in {page_url}')
                self.ul_depth += 1
                return
            if t == 'li':
                if self.ul_depth == 0:
                    raise ValueError(f'Orphan <li> outside <ul> in {page_url}')
                if self.current_group is None:
                    raise ValueError(f'Orphan <li> before any release heading in {page_url}')
                if self.in_li:
                    raise ValueError(f'Nested or unclosed <li> in {page_url}')
                self.in_li = True
                self.li_parts = []
                self.li_had_civ_icon = False
                self.span_stack = []
                return
            if self.in_li:
                self._mark_span_child()
                if t == 'span':
                    classes = [c for c in attr_map.get('class', '').split() if c]
                    self.span_stack.append({'classes': classes, 'has_text': False, 'has_child': False})
                elif t == 'img':
                    self._handle_img_in_li(attrs)
                elif t == 'br':
                    self.li_parts.append(' ')
                return
            if self.ul_depth == 0 and t == 'b':
                self.in_heading_b += 1
                if self.in_heading_b == 1:
                    self.heading_buf = []
                return
            if t == 'img':
                raise ValueError(f'Unexpected <img> outside <li> in #change ({page_url}): {attr_map.get("src", "")}')

        def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
            t = tag.lower()
            attr_map = {k.lower(): (v or '') for k, v in attrs}
            if attr_map.get('id', '').strip().lower() == 'change':
                self.seen_change_anchor = True
            if self.in_h1 > 0 or not self.after_h1:
                return
            if self.in_li:
                self._mark_span_child()
                if t == 'span':
                    classes = [c for c in attr_map.get('class', '').split() if c]
                    if classes:
                        self._inject_ayanami(classes)
                elif t == 'img':
                    self._handle_img_in_li(attrs)
                elif t == 'br':
                    self.li_parts.append(' ')
                return
            if t == 'img':
                raise ValueError(f'Unexpected <img> outside <li> in #change ({page_url}): {attr_map.get("src", "")}')

        def handle_endtag(self, tag: str) -> None:
            t = tag.lower()
            if t == 'h1':
                if self.in_h1 > 0:
                    self.in_h1 -= 1
                    if self.in_h1 == 0:
                        self.after_h1 = True
                return
            if self.in_h1 > 0 or not self.after_h1:
                return
            if self.in_li:
                if t == 'span' and self.span_stack:
                    sp = self.span_stack.pop()
                    if not sp['has_text'] and not sp['has_child'] and sp['classes']:
                        self._inject_ayanami(sp['classes'])
                    return
                if t == 'li':
                    cleaned = normalize_text(''.join(self.li_parts))
                    for old_term, new_term in ENTRY_TERM_NORMALIZATIONS:
                        cleaned = cleaned.replace(old_term, new_term)
                    if not cleaned:
                        raise ValueError(f'Empty <li> entry in {page_url}')
                    if cleaned.endswith(':') or cleaned.endswith('：'):
                        raise ValueError(f'Truncated colon-ending entry in {page_url}: {cleaned!r}')
                    if self.li_had_civ_icon and (cleaned.startswith(':') or cleaned.startswith('：')):
                        raise ValueError(f'Missing civ name after CivIcon in {page_url}: {cleaned!r}')
                    versions = extract_versions(cleaned)
                    unmatched = find_unmatched_five_six_digit_tokens(cleaned, versions)
                    if unmatched:
                        metrics['unmatchedFiveSixDigitTokens'].append(
                            {'pageUrl': page_url, 'tokens': unmatched, 'text': cleaned}
                        )
                    assert self.current_group is not None
                    self.current_group['entries'].append({'versions': versions, 'text': cleaned})
                    self.in_li = False
                    self.li_parts = []
                    self.li_had_civ_icon = False
                    self.span_stack = []
                    return
                return
            if t == 'ul':
                if self.ul_depth > 0:
                    self.ul_depth -= 1
                return
            if self.ul_depth == 0 and t == 'b' and self.in_heading_b > 0:
                self.in_heading_b -= 1
                if self.in_heading_b == 0:
                    raw_label = normalize_text(''.join(self.heading_buf))
                    occ = self.raw_heading_counts.get(raw_label, 0)
                    self.raw_heading_counts[raw_label] = occ + 1
                    label = PAGE_RELEASE_HEADING_OVERRIDES.get((page_url, raw_label, occ), raw_label)
                    if label not in rel_map:
                        raise ValueError(f'Unknown release heading: {raw_label!r} in {page_url}')
                    rel_idx = rel_map[label]
                    if groups and rel_idx <= groups[-1]['release']:
                        raise ValueError(
                            f'Non-ascending or duplicate release heading {label!r} (index {rel_idx}) '
                            f'after {groups[-1]["label"]!r} (index {groups[-1]["release"]}) in {page_url}'
                        )
                    group = {'release': rel_idx, 'label': label, 'entries': []}
                    groups.append(group)
                    self.current_group = group
                return

        def handle_data(self, data: str) -> None:
            if self.in_h1 > 0 or not self.after_h1:
                return
            if self.in_li:
                if data.strip() and self.span_stack:
                    self.span_stack[-1]['has_text'] = True
                self.li_parts.append(data)
                return
            if self.in_heading_b > 0:
                self.heading_buf.append(data)
                return
            if data.strip():
                self.outside_text.append(data)

    parser = ChangeParser()
    parser.feed(section_html)
    parser.close()

    if not parser.seen_change_anchor:
        raise ValueError(f'Missing id="change" anchor inside sectionHtml for {page_url}')

    if groups:
        for group in groups:
            if not group['entries']:
                raise ValueError(f'Empty release group {group["label"]!r} in {page_url}')
        outside = normalize_text(''.join(parser.outside_text))
        if outside:
            raise ValueError(f'Unexpected stray text outside release lists in {page_url}: {outside!r}')
        return {
            'record': {'sourceUrl': page_url, 'status': 'ok', 'groups': groups},
            'metrics': metrics,
        }

    outside = normalize_text(''.join(parser.outside_text))
    if outside in NO_LOG_MARKERS:
        return {
            'record': {'sourceUrl': page_url, 'status': 'no-log', 'groups': []},
            'metrics': metrics,
        }
    raise ValueError(f'Unexpected no-group #change content in {page_url}: {outside!r}')


def _entry_release_signals(entry: dict[str, Any], patch_build: int) -> tuple[bool, list[str]]:
    def is_ahead(version: str) -> bool:
        return _DE_PLAIN_VERSION_RE.fullmatch(version) is not None and int(version) > patch_build

    reasons: list[str] = []
    if UNRELEASED_PLACEHOLDER_RE.search(entry['text']):
        reasons.append('unreleased-placeholder')
    versions = entry['versions']
    if any(is_ahead(version) for version in versions):
        reasons.append('future-de-patch')
    has_released = any(not is_ahead(version) for version in versions)
    return has_released, reasons


def apply_release_publication_rules(
    record: dict[str, Any],
    *,
    entity_type: str,
    record_key: str,
    patch_build: int,
    audit: dict[str, Any],
) -> dict[str, Any]:
    if record.get('status') != 'ok':
        return record

    source_url = record['sourceUrl']
    groups: list[dict[str, Any]] = []
    for group in record['groups']:
        kept_entries: list[dict[str, Any]] = []
        removed_count = 0
        for entry in group['entries']:
            has_released, reasons = _entry_release_signals(entry, patch_build)
            if reasons and has_released:
                raise ValueError(
                    f'Mixed released and unreleased release signals in {entity_type}/{record_key} '
                    f'({source_url}): {entry["text"]!r}'
                )
            if reasons:
                removed_count += 1
                audit['filteredEntries'].append(
                    {
                        'entityType': entity_type,
                        'recordKey': record_key,
                        'sourceUrl': source_url,
                        'release': group['release'],
                        'releaseLabel': group['label'],
                        'versions': list(entry['versions']),
                        'text': entry['text'],
                        'reasons': reasons,
                    }
                )
            else:
                kept_entries.append({**entry, 'versions': list(entry['versions'])})

        if kept_entries:
            groups.append({**group, 'entries': kept_entries})
        elif removed_count:
            audit['emptiedGroupsRemoved'].append(
                {
                    'entityType': entity_type,
                    'recordKey': record_key,
                    'sourceUrl': source_url,
                    'release': group['release'],
                    'releaseLabel': group['label'],
                    'removedEntries': removed_count,
                }
            )

    if not groups and record['groups']:
        audit['noLogConverged'].append({'entityType': entity_type, 'recordKey': record_key, 'sourceUrl': source_url})
        return {'sourceUrl': source_url, 'status': 'no-log', 'groups': []}
    return {'sourceUrl': source_url, 'status': 'ok', 'groups': groups}


def apply_entry_version_calibrations(
    record: dict[str, Any],
    *,
    entity_type: str,
    record_key: str,
    calibration_index: dict[tuple[str, str], int],
    calibration_hits: list[int],
    audit: dict[str, Any],
) -> dict[str, Any]:
    if record.get('status') != 'ok':
        return record

    source_url = record['sourceUrl']
    groups: list[dict[str, Any]] = []
    for group in record['groups']:
        entries: list[dict[str, Any]] = []
        for entry in group['entries']:
            rule_idx = calibration_index.get((source_url, entry['text']))
            if rule_idx is None:
                entries.append(entry)
                continue

            calibration_hits[rule_idx] += 1
            rule = ENTRY_VERSION_CALIBRATIONS[rule_idx]
            fixed_versions = extract_versions(rule['fixedText'])
            original_versions = list(entry['versions'])
            corrected_text = rule['fixedText']
            audit['calibrations'].append(
                {
                    'entityType': entity_type,
                    'recordKey': record_key,
                    'sourceUrl': source_url,
                    'release': group['release'],
                    'releaseLabel': group['label'],
                    'originalText': entry['text'],
                    'correctedText': corrected_text,
                    'fromVersion': original_versions[0] if len(original_versions) == 1 else '',
                    'toVersion': fixed_versions[0] if len(fixed_versions) == 1 else '',
                    'evidence': CALIBRATION_EVIDENCE,
                }
            )
            entries.append({**entry, 'versions': fixed_versions, 'text': corrected_text})
        groups.append({**group, 'entries': entries})
    return {'sourceUrl': source_url, 'status': 'ok', 'groups': groups}


def verify_entry_version_calibrations(hits: list[int]) -> None:
    if len(hits) != len(ENTRY_VERSION_CALIBRATIONS):
        raise ValueError(f'Calibration hit count length mismatch: {len(hits)} != {len(ENTRY_VERSION_CALIBRATIONS)}')
    bad = [(idx + 1, count) for idx, count in enumerate(hits) if count != 1]
    if bad:
        raise ValueError(f'Calibration rules must hit exactly once: {bad}')


def validate_releases_alignment(intro_releases: list[str]) -> None:
    expected_14 = [r for r in TIMELINE_RELEASES if r != '成王败寇']
    if intro_releases != expected_14:
        raise ValueError(
            f'TIMELINE_RELEASES drifted from catalog_introductions.json releases: {expected_14!r} != {intro_releases!r}'
        )


def validate_index_identity(
    entity_type: str,
    index_urls: set[str],
    mapped_unique_urls: set[str],
) -> list[dict[str, str]]:
    missing_from_index = sorted(mapped_unique_urls - index_urls)
    if missing_from_index:
        raise ValueError(f'{entity_type}: mapped page(s) missing from seicing index: {missing_from_index}')
    unlisted = sorted(index_urls - mapped_unique_urls)
    rules = EXCLUDED_UNLISTED_RULES[entity_type]
    excluded: list[dict[str, str]] = []
    for url in unlisted:
        if url not in rules:
            raise ValueError(f'{entity_type}: unexpected unlisted page in seicing index (not in rules): {url}')
        rule = rules[url]
        excluded.append({'url': url, 'pageKey': rule['pageKey'], 'reason': rule['reason']})
    if len(index_urls) != len(mapped_unique_urls) + len(excluded):
        raise ValueError(
            f'{entity_type}: index count identity failed: '
            f'{len(index_urls)} != {len(mapped_unique_urls)} + {len(excluded)}'
        )
    return excluded


def load_catalog_mappings(root: Path = ROOT) -> dict[str, Any]:
    civs = json.loads((root / 'data/game/civs.json').read_text(encoding='utf-8'))
    units = json.loads((root / 'data/game/units.json').read_text(encoding='utf-8'))
    buildings = json.loads((root / 'data/game/buildings.json').read_text(encoding='utf-8'))
    intro = json.loads((root / 'data/sources/catalog_introductions.json').read_text(encoding='utf-8'))
    manifest_path = root / 'data/sources/entity_timelines/manifest.json'
    manifest = json.loads(manifest_path.read_text(encoding='utf-8'))

    validate_releases_alignment(intro['releases'])

    civ_ens = sorted(c['en'] for c in civs)
    raw_civ_catalog = manifest.get('civCatalog')
    if not isinstance(raw_civ_catalog, dict):
        raise ValueError('manifest.json missing civCatalog mapping')
    civ_catalog = {k: normalize_url(v) for k, v in sorted(raw_civ_catalog.items())}
    if sorted(civ_catalog.keys()) != civ_ens:
        missing = sorted(set(civ_ens) - set(civ_catalog.keys()))
        extra = sorted(set(civ_catalog.keys()) - set(civ_ens))
        raise ValueError(f'civCatalog keys mismatch data/game/civs.json: missing={missing}, extra={extra}')
    for en, url in civ_catalog.items():
        if not url.startswith(URL_PREFIXES['civs']) or not url.endswith('.html'):
            raise ValueError(f'Invalid civCatalog URL for {en}: {url}')

    intro_units = {str(item['id']): normalize_url(item['sourceURL']) for item in intro['units']}
    top_unit_ids = [str(u['id']) for u in units]
    if set(intro_units.keys()) != set(top_unit_ids):
        raise ValueError('catalog_introductions.json units mismatch data/game/units.json')

    top_id_to_page: dict[str, str] = {}
    page_key_to_url: dict[str, str] = {}
    top_level_page_counts: dict[str, int] = {}
    for uid in top_unit_ids:
        url = intro_units[uid]
        pkey = page_key_from_unit_url(url)
        if pkey in page_key_to_url and page_key_to_url[pkey] != url:
            raise ValueError(f'Unit pageKey collision for {pkey!r}')
        page_key_to_url[pkey] = url
        top_id_to_page[uid] = pkey
        top_level_page_counts[pkey] = top_level_page_counts.get(pkey, 0) + 1

    form_id_to_page: dict[str, str] = {}
    for u in units:
        form = u.get('form')
        if not form:
            continue
        fid = str(form['id'])
        if fid in top_id_to_page:
            raise ValueError(f'.form ID {fid} collides with top-level unit ID')
        parent_page = top_id_to_page[str(u['id'])]
        if fid in form_id_to_page and form_id_to_page[fid] != parent_page:
            raise ValueError(
                f'Conflicting parent pages for .form unit {fid}: {form_id_to_page[fid]!r} vs {parent_page!r}'
            )
        form_id_to_page[fid] = parent_page

    merged_id_to_page = {
        uid: (top_id_to_page[uid] if uid in top_id_to_page else form_id_to_page[uid])
        for uid in sorted([*top_id_to_page.keys(), *form_id_to_page.keys()], key=int)
    }

    intro_buildings = {str(item['id']): normalize_url(item['sourceURL']) for item in intro['buildings']}
    building_ids = [str(b['id']) for b in buildings]
    if set(intro_buildings.keys()) != set(building_ids):
        raise ValueError('catalog_introductions.json buildings mismatch data/game/buildings.json')
    building_catalog = {bid: intro_buildings[bid] for bid in sorted(building_ids, key=int)}
    for bid, url in building_catalog.items():
        if not url.startswith(URL_PREFIXES['buildings']) or not url.endswith('.html'):
            raise ValueError(f'Invalid building URL for {bid}: {url}')

    return {
        'civCatalog': civ_catalog,
        'unitIdToPage': merged_id_to_page,
        'unitPages': dict(sorted(page_key_to_url.items())),
        'unitStats': {
            'catalogTopLevelCount': len(top_unit_ids),
            'catalogFormCount': len(form_id_to_page),
            'idToPageCount': len(merged_id_to_page),
            'oneToOnePages': sum(1 for count in top_level_page_counts.values() if count == 1),
            'manyToOnePages': sum(1 for count in top_level_page_counts.values() if count > 1),
        },
        'buildingCatalog': building_catalog,
    }


def _compact_json_bytes(obj: Any) -> bytes:
    return (json.dumps(obj, ensure_ascii=False, separators=(',', ':')) + '\n').encode('utf-8')


def _pretty_json_bytes(obj: Any) -> bytes:
    return dumps_hybrid_json(obj).encode('utf-8')


def _verify_source_snapshot(
    entity_type: str,
    manifest: dict[str, Any],
    snapshot: dict[str, Any],
    expected_pages: dict[str, str],
) -> dict[str, dict[str, str]]:
    idx_meta = manifest.get('indexes', {}).get(entity_type)
    if not isinstance(idx_meta, dict):
        raise ValueError(f'manifest.json missing indexes.{entity_type}')
    excluded = idx_meta.get('excludedUnlistedPages', [])
    if idx_meta.get('mappedUniquePageCount') != len(expected_pages):
        raise ValueError(
            f'{entity_type}: manifest mappedUniquePageCount={idx_meta.get("mappedUniquePageCount")} '
            f'!= expected {len(expected_pages)}'
        )
    if idx_meta.get('indexPageCount') != idx_meta.get('mappedUniquePageCount') + len(excluded):
        raise ValueError(f'{entity_type}: manifest index count identity broken')
    expected_rules = EXCLUDED_UNLISTED_RULES[entity_type]
    if len(excluded) != len(expected_rules):
        raise ValueError(f'{entity_type}: excludedUnlistedPages count mismatch rules')
    for item in excluded:
        url = item.get('url')
        if url not in expected_rules:
            raise ValueError(f'{entity_type}: unregistered excludedUnlistedPage in manifest: {url}')
        rule = expected_rules[url]
        if item.get('pageKey') != rule['pageKey'] or item.get('reason') != rule['reason']:
            raise ValueError(f'{entity_type}: excludedUnlistedPage rule mismatch for {url}')

    manifest_pages_list = manifest.get('pages', {}).get(entity_type)
    if not isinstance(manifest_pages_list, list):
        raise ValueError(f'manifest.json missing pages.{entity_type}')
    manifest_pages: dict[str, dict[str, Any]] = {}
    for entry in manifest_pages_list:
        key = entry['key']
        if key in manifest_pages:
            raise ValueError(f'{entity_type}: duplicate key in manifest pages: {key}')
        manifest_pages[key] = entry

    snap_pages = snapshot.get('pages')
    if snapshot.get('schemaVersion') != SCHEMA_VERSION or snapshot.get('entityType') != entity_type or not isinstance(snap_pages, dict):
        raise ValueError(f'Invalid source snapshot header for {entity_type}')

    expected_keys = set(expected_pages.keys())
    if set(manifest_pages.keys()) != expected_keys:
        raise ValueError(f'{entity_type}: manifest page keys mismatch catalog')
    if set(snap_pages.keys()) != expected_keys:
        raise ValueError(f'{entity_type}: snapshot page keys mismatch catalog')

    verified: dict[str, dict[str, str]] = {}
    ordered_keys = sorted(expected_keys, key=int) if entity_type == 'buildings' else sorted(expected_keys)
    for key in ordered_keys:
        expected_url = expected_pages[key]
        mp = manifest_pages[key]
        sp = snap_pages[key]
        if mp.get('sourceUrl') != expected_url or sp.get('sourceUrl') != expected_url:
            raise ValueError(f'{entity_type}/{key}: sourceUrl mismatch catalog ({expected_url})')
        section_html = sp.get('sectionHtml')
        if not isinstance(section_html, str) or not section_html:
            raise ValueError(f'{entity_type}/{key}: empty sectionHtml')
        actual_sha = sha256_text(section_html)
        if actual_sha != mp.get('sectionHtmlSha256'):
            raise ValueError(
                f'{entity_type}/{key}: sectionHtml SHA-256 mismatch '
                f'(actual={actual_sha}, manifest={mp.get("sectionHtmlSha256")})'
            )
        verified[key] = {'sourceUrl': expected_url, 'sectionHtml': section_html}
    return verified


def build_artifacts(root: Path = ROOT) -> tuple[dict[str, bytes], dict[str, Any]]:
    source_dir = root / 'data/sources/entity_timelines'
    manifest = json.loads((source_dir / 'manifest.json').read_text(encoding='utf-8'))
    if manifest.get('schemaVersion') != SCHEMA_VERSION:
        raise ValueError(f'Unsupported manifest schemaVersion: {manifest.get("schemaVersion")}')
    synced_at = manifest.get('syncedAt', '')
    if not isinstance(synced_at, str) or not _SYNCED_AT_RE.match(synced_at):
        raise ValueError(f'Invalid syncedAt timestamp in manifest.json: {synced_at!r}')

    data_sources = json.loads((root / 'data/sources/data_sources.json').read_text(encoding='utf-8'))
    patch_build = data_sources.get('patch', {}).get('build')
    if not isinstance(patch_build, int) or isinstance(patch_build, bool) or patch_build <= 0:
        raise ValueError('data/sources/data_sources.json missing positive integer patch.build')

    for rule in ENTRY_VERSION_CALIBRATIONS:
        if extract_versions(rule['fixedText']) != ['188329']:
            raise ValueError(f'Calibration fixedText does not yield [\'188329\']: {rule["fixedText"]!r}')
    calibration_index: dict[tuple[str, str], int] = {}
    for idx, rule in enumerate(ENTRY_VERSION_CALIBRATIONS):
        calibration_key = (rule['sourceUrl'], rule['matchText'])
        if calibration_key in calibration_index:
            raise ValueError(f'Duplicate calibration key: {calibration_key!r}')
        calibration_index[calibration_key] = idx
    calibration_hits = [0] * len(ENTRY_VERSION_CALIBRATIONS)

    ayanami_snippets = manifest.get('ayanamiSnippets')
    if not isinstance(ayanami_snippets, dict):
        raise ValueError('manifest.json missing ayanamiSnippets')

    catalog = load_catalog_mappings(root)
    civs_data = json.loads((root / 'data/game/civs.json').read_text(encoding='utf-8'))
    civ_zh_debut = build_civ_zh_debut_map(civs_data, len(TIMELINE_RELEASES))
    impact_override_index = build_impact_override_index(IMPACT_OVERRIDES, release_count=len(TIMELINE_RELEASES))
    impact_override_hits = [0] * len(IMPACT_OVERRIDES)
    semantic_trace: list[dict[str, Any]] = []

    expected_by_type = {
        'civs': catalog['civCatalog'],
        'units': catalog['unitPages'],
        'buildings': catalog['buildingCatalog'],
    }

    agg_metrics: dict[str, Any] = {
        'ayanamiHits': 0,
        'ayanamiKeysUsed': set(),
        'resourceIconHits': {'food': 0, 'wood': 0, 'gold': 0, 'stone': 0, 'time': 0, 'total': 0},
        'civIconStripped': 0,
        'unmatchedFiveSixDigitTokens': [],
    }
    release_audit: dict[str, Any] = {
        'baselinePatchBuild': patch_build,
        'patchBuildSource': 'data/sources/data_sources.json',
        'filteredEntries': [],
        'emptiedGroupsRemoved': [],
        'noLogConverged': [],
        'calibrations': [],
    }

    parsed_records: dict[str, dict[str, Any]] = {}
    type_stats: dict[str, dict[str, Any]] = {}
    no_log_entities: dict[str, list[str]] = {'civs': [], 'units': [], 'buildings': []}

    for entity_type in ('civs', 'units', 'buildings'):
        snapshot = json.loads((source_dir / f'{entity_type}.json').read_text(encoding='utf-8'))
        verified_pages = _verify_source_snapshot(entity_type, manifest, snapshot, expected_by_type[entity_type])

        records: dict[str, Any] = {}
        ok_pages = 0
        no_log_pages = 0
        total_entries = 0
        entries_without_version = 0
        entries_with_multiple_versions = 0

        for key, page_data in verified_pages.items():
            parsed = parse_change_section(page_data['sectionHtml'], page_data['sourceUrl'], ayanami_snippets)
            rec = parsed['record']
            rec = apply_release_publication_rules(
                rec,
                entity_type=entity_type,
                record_key=key,
                patch_build=patch_build,
                audit=release_audit,
            )
            rec = apply_entry_version_calibrations(
                rec,
                entity_type=entity_type,
                record_key=key,
                calibration_index=calibration_index,
                calibration_hits=calibration_hits,
                audit=release_audit,
            )
            rec = apply_semantic_classification(
                rec,
                entity_type=entity_type,
                record_key=key,
                civ_zh_debut=civ_zh_debut,
                override_index=impact_override_index,
                override_hits=impact_override_hits,
                trace=semantic_trace,
            )
            m = parsed['metrics']
            records[key] = rec

            if rec['status'] == 'ok':
                ok_pages += 1
            else:
                no_log_pages += 1
                no_log_entities[entity_type].append(key)

            for group in rec['groups']:
                for entry in group['entries']:
                    total_entries += 1
                    vcount = len(entry['versions'])
                    if vcount == 0:
                        entries_without_version += 1
                    elif vcount > 1:
                        entries_with_multiple_versions += 1

            agg_metrics['ayanamiHits'] += m['ayanamiHits']
            agg_metrics['ayanamiKeysUsed'].update(m['ayanamiKeysUsed'])
            for rkey in ('food', 'wood', 'gold', 'stone', 'time', 'total'):
                agg_metrics['resourceIconHits'][rkey] += m['resourceIconHits'][rkey]
            agg_metrics['civIconStripped'] += m['civIconStripped']
            agg_metrics['unmatchedFiveSixDigitTokens'].extend(m['unmatchedFiveSixDigitTokens'])

        parsed_records[entity_type] = records
        type_stats[entity_type] = {
            'okPages': ok_pages,
            'noLogPages': no_log_pages,
            'totalEntries': total_entries,
            'entriesWithoutVersion': entries_without_version,
            'entriesWithMultipleVersions': entries_with_multiple_versions,
        }

    verify_entry_version_calibrations(calibration_hits)
    verify_impact_overrides(impact_override_hits)
    cross_entity_consistency = verify_cross_entity_impact_consistency(semantic_trace, impact_override_index)
    semantic_report = build_semantic_classification_report(
        semantic_trace,
        cross_entity_consistency,
        impact_override_index,
    )

    # Verify unit idToPage references and page coverage
    id_to_page = catalog['unitIdToPage']
    unit_pages = parsed_records['units']
    referenced_pages = set(id_to_page.values())
    if referenced_pages != set(unit_pages.keys()):
        raise ValueError('units idToPage values do not cover unit pages 1:1')

    def make_meta(entity_type: str) -> dict[str, Any]:
        return {
            'schemaVersion': SCHEMA_VERSION,
            'entityType': entity_type,
            'source': SOURCE_LABEL,
            'indexUrl': INDEX_URLS[entity_type],
            'syncedAt': synced_at,
            'releases': list(TIMELINE_RELEASES),
        }

    civs_shard = {'meta': make_meta('civs'), 'entities': parsed_records['civs']}
    units_shard = {'meta': make_meta('units'), 'idToPage': id_to_page, 'pages': parsed_records['units']}
    buildings_shard = {'meta': make_meta('buildings'), 'entities': parsed_records['buildings']}

    shard_bytes = {
        'civs': _compact_json_bytes(civs_shard),
        'units': _compact_json_bytes(units_shard),
        'buildings': _compact_json_bytes(buildings_shard),
    }

    shard_gzip_bytes = {
        kind: len(gzip.compress(raw, compresslevel=9, mtime=0)) for kind, raw in shard_bytes.items()
    }
    total_gzip_bytes = sum(shard_gzip_bytes.values())
    if total_gzip_bytes > MAX_TOTAL_GZIP_BYTES:
        raise ValueError(
            f'Total timeline shards gzip size {total_gzip_bytes} B exceeds budget {MAX_TOTAL_GZIP_BYTES} B'
        )

    excluded_report: list[dict[str, str]] = []
    for entity_type in ('civs', 'units', 'buildings'):
        for item in manifest['indexes'][entity_type].get('excludedUnlistedPages', []):
            excluded_report.append(
                {
                    'entityType': entity_type,
                    'pageKey': item['pageKey'],
                    'url': item['url'],
                    'reason': item['reason'],
                }
            )

    civ_idx = manifest['indexes']['civs']
    unit_idx = manifest['indexes']['units']
    bld_idx = manifest['indexes']['buildings']
    unit_stats = catalog['unitStats']

    report = {
        'schemaVersion': SCHEMA_VERSION,
        'generatedBy': 'scripts/entity_timelines_build.py',
        'syncedAt': synced_at,
        'releases': list(TIMELINE_RELEASES),
        'summary': {
            'civs': {
                'catalogCount': len(catalog['civCatalog']),
                'indexPageCount': civ_idx['indexPageCount'],
                'mappedUniquePageCount': civ_idx['mappedUniquePageCount'],
                'excludedUnlistedCount': len(civ_idx.get('excludedUnlistedPages', [])),
                **type_stats['civs'],
            },
            'units': {
                'catalogTopLevelCount': unit_stats['catalogTopLevelCount'],
                'catalogFormCount': unit_stats['catalogFormCount'],
                'idToPageCount': unit_stats['idToPageCount'],
                'indexPageCount': unit_idx['indexPageCount'],
                'mappedUniquePageCount': unit_idx['mappedUniquePageCount'],
                'oneToOnePages': unit_stats['oneToOnePages'],
                'manyToOnePages': unit_stats['manyToOnePages'],
                'excludedUnlistedCount': len(unit_idx.get('excludedUnlistedPages', [])),
                **type_stats['units'],
            },
            'buildings': {
                'catalogCount': len(catalog['buildingCatalog']),
                'indexPageCount': bld_idx['indexPageCount'],
                'mappedUniquePageCount': bld_idx['mappedUniquePageCount'],
                'excludedUnlistedCount': len(bld_idx.get('excludedUnlistedPages', [])),
                **type_stats['buildings'],
            },
        },
        'parserMetrics': {
            'ayanamiHits': agg_metrics['ayanamiHits'],
            'ayanamiKeysUsed': sorted(agg_metrics['ayanamiKeysUsed']),
            'resourceIconHits': agg_metrics['resourceIconHits'],
            'civIconStripped': agg_metrics['civIconStripped'],
            'unmatchedFiveSixDigitTokens': agg_metrics['unmatchedFiveSixDigitTokens'],
        },
        'releaseBoundary': release_audit,
        'noLogEntities': no_log_entities,
        'excludedUnlistedPages': excluded_report,
        'shardSizes': {
            'civs': {
                'rawBytes': len(shard_bytes['civs']),
                'gzipBytes': shard_gzip_bytes['civs'],
                'sha256': sha256_bytes(shard_bytes['civs']),
            },
            'units': {
                'rawBytes': len(shard_bytes['units']),
                'gzipBytes': shard_gzip_bytes['units'],
                'sha256': sha256_bytes(shard_bytes['units']),
            },
            'buildings': {
                'rawBytes': len(shard_bytes['buildings']),
                'gzipBytes': shard_gzip_bytes['buildings'],
                'sha256': sha256_bytes(shard_bytes['buildings']),
            },
            'totalRawBytes': sum(len(raw) for raw in shard_bytes.values()),
            'totalGzipBytes': total_gzip_bytes,
            'maxTotalGzipBytes': MAX_TOTAL_GZIP_BYTES,
        },
        'semanticClassification': semantic_report,
    }

    outputs = {
        'data/content/timelines/civs.json': shard_bytes['civs'],
        'data/content/timelines/units.json': shard_bytes['units'],
        'data/content/timelines/buildings.json': shard_bytes['buildings'],
        'data/reports/entity-timelines-report.json': _pretty_json_bytes(report),
    }
    return outputs, report


def build_all(root: Path = ROOT, *, check: bool = False) -> dict[str, Any]:
    outputs, report = build_artifacts(root)
    if check:
        mismatches: list[str] = []
        for rel, expected in outputs.items():
            target = root / rel
            if not target.is_file():
                mismatches.append(f'missing: {rel}')
                continue
            actual = target.read_bytes()
            if actual != expected:
                mismatches.append(f'differs: {rel}')
        if mismatches:
            raise ValueError('Offline check failed: ' + '; '.join(mismatches))
        return report

    for rel, content in outputs.items():
        target = root / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(content)
    return report


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description='Offline build/check for entity timeline shards.')
    parser.add_argument('--check', action='store_true', help='Verify committed outputs match offline rebuild byte-for-byte.')
    parser.add_argument('--root', type=Path, default=ROOT, help='Repository root directory.')
    args = parser.parse_args(argv)
    try:
        report = build_all(root=args.root, check=args.check)
    except Exception as exc:  # noqa: BLE001
        print(f'[error] entity_timelines_build: {exc}', file=sys.stderr)
        return 1
    sizes = report['shardSizes']
    mode = 'CHECK OK' if args.check else 'BUILT'
    print(
        f'[{mode}] civs={report["summary"]["civs"]["mappedUniquePageCount"]} '
        f'units={report["summary"]["units"]["mappedUniquePageCount"]} '
        f'buildings={report["summary"]["buildings"]["mappedUniquePageCount"]} '
        f'totalRaw={sizes["totalRawBytes"]}B '
        f'totalGzip={sizes["totalGzipBytes"]}B'
    )
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
