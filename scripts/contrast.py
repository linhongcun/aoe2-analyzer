#!/usr/bin/env python3
"""WCAG 2.1 contrast checks sourced directly from src/shared/styles/tokens.css.

The parser intentionally reads only top-level :root and :root[data-theme='dark']
blocks. Nested @media/:root blocks (for example --nav-h overrides) must not
pollute the semantic color tables. Exit status is non-zero for missing tokens,
unsupported color syntax, or any failing pair.
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

TEXT, UI = 4.5, 3.0
DEFAULT_TOKENS = Path(__file__).resolve().parent.parent / 'src/shared/styles/tokens.css'
TOKEN_RE = re.compile(r'(--[A-Za-z0-9-]+)\s*:\s*([^;]+);')
VAR_RE = re.compile(r'var\(\s*(--[A-Za-z0-9-]+)\s*(?:,\s*([^)]*))?\)')


def norm_key(name: str) -> str:
    bare = name[2:] if name.startswith('--') else name
    return bare[len('color-'):] if bare.startswith('color-') else bare


def strip_comments(text: str) -> str:
    return re.sub(r'/\*.*?\*/', '', text, flags=re.S)


def parse_blocks(text: str) -> dict[str, dict[str, str]]:
    """Parse only declarations directly inside top-level :root blocks."""
    clean = strip_comments(text)
    scopes: dict[str, dict[str, str]] = {'light': {}, 'dark': {}}
    depth = 0
    i = 0
    n = len(clean)
    while i < n:
        m = re.compile(r'[{}]|:root(?:\[data-theme=[\'"]dark[\'"]\])?\s*\{', re.S).search(clean, i)
        if not m:
            break
        token = m.group(0)
        if token.endswith('{'):
            is_root = token.startswith(':root')
            entering_depth = depth
            if is_root and entering_depth == 0:
                theme = 'dark' if 'data-theme' in token else 'light'
                end = clean.find('}', m.end())
                if end == -1:
                    raise ValueError(f'unclosed {theme} root block')
                # This simple top-level grammar is sufficient for tokens.css: nested
                # braces inside the root are not valid declarations and are ignored
                # by the depth-aware outer scan in future edits; @media blocks are
                # never entered here because their opening token is just '@media...'.
                body_start = m.end()
                body_depth = 1
                pos = body_start
                body_end = -1
                while pos < n:
                    ch = clean[pos]
                    if ch == '{':
                        body_depth += 1
                    elif ch == '}':
                        body_depth -= 1
                        if body_depth == 0:
                            body_end = pos
                            break
                    pos += 1
                if body_end == -1:
                    raise ValueError(f'unclosed {theme} root block')
                body = clean[body_start:body_end]
                # Only declarations at direct depth 1 count. Nested future blocks are skipped.
                local_depth = 0
                for dm in TOKEN_RE.finditer(body):
                    prefix = body[:dm.start()]
                    local_depth = prefix.count('{') - prefix.count('}')
                    if local_depth == 0:
                        scopes[theme][norm_key(dm.group(1))] = dm.group(2).strip()
                i = body_end + 1
                depth = 0
                continue
            depth += 1
        elif token == '}':
            depth = max(0, depth - 1)
        i = m.end()
    if not scopes['light']:
        raise ValueError('missing top-level :root block')
    if not scopes['dark']:
        raise ValueError("missing top-level :root[data-theme='dark'] block")
    dark = dict(scopes['light'])
    dark.update(scopes['dark'])
    return {'light': scopes['light'], 'dark': dark}


def resolve_var(value: str, scope: dict[str, str], seen: tuple[str, ...] = ()) -> str:
    def repl(match: re.Match[str]) -> str:
        name = match.group(1)
        key = norm_key(name)
        if key in seen:
            raise ValueError(f'cyclic var() reference: {name}')
        if key not in scope:
            fallback = match.group(2)
            if fallback is not None:
                return fallback.strip()
            raise ValueError(f'missing token {name}')
        return resolve_var(scope[key], scope, seen + (key,))
    previous = None
    current = value.strip()
    while previous != current:
        previous = current
        current = VAR_RE.sub(repl, current)
    return current


def parse_color(value: str) -> tuple[int, int, int, float]:
    value = value.strip().lower()
    if value.startswith('#'):
        h = value[1:]
        if len(h) in (3, 4) and re.fullmatch(r'[0-9a-f]+', h):
            r, g, b = (int(ch * 2, 16) for ch in h[:3])
            a = int(h[3] * 2, 16) / 255 if len(h) == 4 else 1.0
            return r, g, b, a
        if len(h) in (6, 8) and re.fullmatch(r'[0-9a-f]+', h):
            r, g, b = (int(h[i:i + 2], 16) for i in (0, 2, 4))
            a = int(h[6:8], 16) / 255 if len(h) == 8 else 1.0
            return r, g, b, a
        raise ValueError(f'unsupported hex color {value}')
    m = re.fullmatch(r'rgba?\(([^)]*)\)', value)
    if not m:
        raise ValueError(f'unsupported color syntax {value}')
    parts = [p.strip() for p in m.group(1).split(',')]
    if len(parts) not in (3, 4):
        raise ValueError(f'unsupported rgb/rgba color {value}')
    channels = []
    for part in parts[:3]:
        if part.endswith('%'):
            channels.append(round(float(part[:-1]) * 2.55))
        else:
            channels.append(round(float(part)))
    if len(parts) == 4:
        raw = parts[3]
        alpha = float(raw[:-1]) / 100 if raw.endswith('%') else float(raw)
    else:
        alpha = 1.0
    if any(not 0 <= c <= 255 for c in channels) or not 0 <= alpha <= 1:
        raise ValueError(f'color channel out of range {value}')
    return channels[0], channels[1], channels[2], alpha


def rgb_hex(color: tuple[int, int, int, float] | tuple[int, int, int]) -> str:
    return '#%02x%02x%02x' % tuple(int(round(c)) for c in color[:3])


def composite(fg: tuple[int, int, int, float], bg: tuple[int, int, int, float]) -> tuple[int, int, int]:
    a = fg[3]
    return tuple(round(fg[i] * a + bg[i] * (1 - a)) for i in range(3))  # type: ignore[return-value]


def color(scope: dict[str, str], key: str) -> tuple[int, int, int, float]:
    if key not in scope:
        raise ValueError(f'missing token --color-{key}')
    return parse_color(resolve_var(scope[key], scope))


def lum_rgb(rgb: tuple[int, int, int] | tuple[int, int, int, float]) -> float:
    c = [v / 255 for v in rgb[:3]]
    c = [v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4 for v in c]
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]


def contrast_rgb(a: tuple[int, int, int] | tuple[int, int, int, float], b: tuple[int, int, int] | tuple[int, int, int, float]) -> float:
    x, y = sorted([lum_rgb(a), lum_rgb(b)], reverse=True)
    return (x + 0.05) / (y + 0.05)


def add(rows: list[tuple[str, str, tuple[int, int, int, float], tuple[int, int, int, float], float, str]], scope: dict[str, str], fg: str, bgs: list[str], need: float, note: str) -> None:
    for bg in bgs:
        rows.append((fg, bg, color(scope, fg), color(scope, bg), need, note))


def checks_for_theme(scope: dict[str, str]) -> list[tuple[str, str, tuple[int, int, int, float], tuple[int, int, int, float], float, str]]:
    rows: list[tuple[str, str, tuple[int, int, int, float], tuple[int, int, int, float], float, str]] = []
    add(rows, scope, 'text', ['bg', 'surface', 'surface-2', 'control', 'tag'], TEXT, '正文')
    add(rows, scope, 'text-2', ['bg', 'surface', 'surface-2', 'control', 'route-current'], TEXT, '次级正文')
    add(rows, scope, 'muted', ['bg', 'surface', 'surface-2', 'control', 'tag', 'route-current'], TEXT, '说明文字')
    add(rows, scope, 'placeholder', ['bg', 'surface', 'surface-2', 'control', 'bad-soft'], TEXT, '输入框提示')
    add(rows, scope, 'accent', ['bg', 'surface', 'surface-2', 'control', 'tag'], TEXT, '轨 A 强调文字')
    add(rows, scope, 'link', ['bg', 'surface', 'surface-2', 'tag', 'link-soft'], TEXT, '链接')
    add(rows, scope, 'good', ['bg', 'surface', 'surface-2', 'tag', 'good-soft'], TEXT, '增益')
    add(rows, scope, 'bad', ['bg', 'surface', 'surface-2', 'bad-soft'], TEXT, '减益/错误')
    add(rows, scope, 'warn', ['bg', 'surface', 'surface-2', 'warn-soft'], TEXT, '提醒')
    add(rows, scope, 'text', ['bad-soft', 'good-soft', 'warn-soft', 'link-soft'], TEXT, '软底正文')
    add(rows, scope, 'on-accent', ['accent', 'accent-hover'], TEXT, '主按钮反白')
    add(rows, scope, 'on-bad', ['bad'], TEXT, '错误反白')
    add(rows, scope, 'on-warn', ['warn'], TEXT, '提醒反白')
    add(rows, scope, 'on-selected', ['selected'], TEXT, '中性选中反白')
    add(rows, scope, 'selected', ['bg', 'surface'], UI, '选中胶囊填充')
    add(rows, scope, 'on-route-current', ['route-current'], TEXT, '当前路线反白')
    add(rows, scope, 'accent', ['surface-2'], UI, '评分条/时间轴图形')
    add(rows, scope, 'muted', ['surface'], UI, '问号图标描边')
    add(rows, scope, 'decorative', ['bg', 'surface'], UI, '装饰图形')
    add(rows, scope, 'accent-border', ['bg', 'surface', 'surface-2'], UI, '轨 B 装饰边框')
    add(rows, scope, 'accent-graphic', ['bg', 'surface', 'surface-2'], UI, '轨 B 图形')
    add(rows, scope, 'focus', ['bg', 'surface', 'surface-2', 'control'], UI, '焦点轮廓')
    add(rows, scope, 'control-border', ['surface', 'surface-2'], UI, '可用控件边框')
    add(rows, scope, 'accent', ['route-current'], UI, '当前芯片内描边')
    for fg in ('distribution-1', 'distribution-2', 'distribution-3'):
        add(rows, scope, fg, ['control', 'surface', 'surface-2'], UI, '分布图形阶梯')
    for fg in ('tree-unit-uq', 'tree-unit-rg', 'tree-tech-rg'):
        add(rows, scope, fg, ['bg', 'surface', 'surface-2', 'control'], UI, '科技树身份边框')
    add(rows, scope, 'tree-unit-uq', ['tree-unit-uq-bg'], TEXT, '独特单位软底')
    add(rows, scope, 'tree-unit-rg', ['tree-unit-rg-bg'], TEXT, '区域单位软底')
    add(rows, scope, 'on-timeline-villager', ['timeline-villager'], TEXT, '时间轴村民')
    add(rows, scope, 'on-timeline-ageup', ['timeline-ageup'], TEXT, '时间轴升时代')
    add(rows, scope, 'on-timeline-bad', ['timeline-bad'], TEXT, '时间轴错误')
    add(rows, scope, 'on-resource-light', ['res-food', 'res-gold'], TEXT, '时间轴食物/黄金资源条')
    add(rows, scope, 'on-resource-dark', ['res-wood'], TEXT, '时间轴木材资源条')
    add(rows, scope, 'text', ['timeline-band'], TEXT, '时间轴误差带文字')

    # Alpha composition checks: foreground is always the opaque text token; the
    # background is accent-soft composited over each real parent surface.
    soft = color(scope, 'accent-soft')
    for parent in ('bg', 'surface', 'surface-2'):
        mixed = composite(soft, color(scope, parent)) + (1.0,)
        for fg in ('text', 'text-2', 'accent', 'muted'):
            rows.append((fg, f'accent-soft/{parent}', color(scope, fg), mixed, TEXT, 'accent-soft Alpha 合成'))

    hero_surface = color(scope, 'hero-surface')
    for bg_name, bg_color in [('hero-surface', hero_surface)]:
        for fg in ('text', 'text-2', 'accent'):
            rows.append((fg, bg_name, color(scope, fg), bg_color, TEXT, 'Hero 底面'))
    for scrim in ('hero-scrim-strong', 'hero-scrim-mid'):
        mixed = composite(color(scope, scrim), hero_surface) + (1.0,)
        for fg in ('text', 'text-2', 'accent'):
            rows.append((fg, f'{scrim}/hero-surface', color(scope, fg), mixed, TEXT, 'Hero 遮罩合成'))

    white = (255, 255, 255, 1.0)
    home_surface = color(scope, 'home-hero-surface')
    home_fg4 = ('home-hero-text', 'home-hero-text-2', 'home-hero-muted', 'home-hero-accent')

    def home_alpha_bg(token: str) -> tuple[int, int, int, float]:
        return composite(color(scope, token), white) + (1.0,)

    for fg in home_fg4:
        rows.append((fg, 'home-hero-surface', color(scope, fg), home_surface, TEXT, '首页深幕底面'))
    for layer in ('home-hero-scrim-strong', 'home-hero-scrim-mid'):
        mixed = home_alpha_bg(layer)
        for fg in home_fg4:
            rows.append((fg, f'{layer}/white', color(scope, fg), mixed, TEXT, '首页深幕亮图压力'))
    stats_bg = home_alpha_bg('home-hero-stats-bg')
    for fg in ('home-hero-text', 'home-hero-muted', 'home-hero-accent'):
        rows.append((fg, 'home-hero-stats-bg/white', color(scope, fg), stats_bg, TEXT, '首页深幕统计条'))
    for bg in ('home-hero-accent', 'home-hero-accent-hover'):
        rows.append(('home-hero-on-accent', bg, color(scope, 'home-hero-on-accent'), color(scope, bg), TEXT, '首页深幕主按钮'))
    for layer in ('home-hero-btn-bg', 'home-hero-btn-bg-hover'):
        rows.append(('home-hero-text', f'{layer}/white', color(scope, 'home-hero-text'), home_alpha_bg(layer), TEXT, '首页深幕次按钮'))
    rows.append(('home-hero-btn-border', 'home-hero-surface', color(scope, 'home-hero-btn-border'), home_surface, UI, '首页深幕次按钮边框'))
    for bg_name, bg_color in [('home-hero-surface', home_surface), ('home-hero-stats-bg/white', stats_bg)]:
        rows.append(('home-hero-focus', bg_name, color(scope, 'home-hero-focus'), bg_color, UI, '首页深幕焦点'))

    add(rows, scope, 'bento-dark-text', ['bento-dark'], TEXT, 'Bento 深蓝卡主标题')
    add(rows, scope, 'bento-dark-sub', ['bento-dark'], TEXT, 'Bento 深蓝卡说明')
    add(rows, scope, 'bento-dark-muted', ['bento-dark'], TEXT, 'Bento 深蓝卡弱化字')
    add(rows, scope, 'bento-dark-accent', ['bento-dark'], TEXT, 'Bento 深蓝卡亮青强调')
    add(rows, scope, 'bento-dark-gold', ['bento-dark'], UI, 'Bento 品牌皇冠金色标')
    add(rows, scope, 'bento-dark-text', ['bento-dark-surface'], TEXT, 'Bento 深蓝数块数字')
    add(rows, scope, 'bento-dark-muted', ['bento-dark-surface'], TEXT, 'Bento 深蓝数块标签')
    add(rows, scope, 'bento-teal-text', ['bento-teal', 'bento-teal-hover'], TEXT, 'Bento 翡翠青卡主标题')
    add(rows, scope, 'bento-teal-sub', ['bento-teal', 'bento-teal-hover'], TEXT, 'Bento 翡翠青卡说明')
    add(rows, scope, 'bento-teal-icon', ['bento-teal'], UI, 'Bento 翡翠青卡装饰标')
    add(rows, scope, 'bento-gold-text', ['bento-gold', 'bento-gold-hover'], TEXT, 'Bento 暖金卡主标题')
    add(rows, scope, 'bento-gold-sub', ['bento-gold', 'bento-gold-hover'], TEXT, 'Bento 暖金卡说明')

    if len(rows) != 162:
        raise AssertionError(f'contrast matrix drifted: expected 162 checks per theme, got {len(rows)}')
    return rows


def run(tokens_path: Path, out=sys.stdout) -> int:
    themes = parse_blocks(tokens_path.read_text())
    fail = 0
    total = 0
    for name, scope in themes.items():
        rows = checks_for_theme(scope)
        if name == 'dark':
            add(rows, scope, 'text-2', ['selected'], UI, '深色次级卡选中实边对填充')
        total += len(rows)
        for fg, bg, fc, bc, need, note in rows:
            ratio = contrast_rgb(fc, bc)
            ok = ratio >= need
            fail += not ok
            print(f"{'OK  ' if ok else 'FAIL'} {name:5} {fg:18} {rgb_hex(fc)} on {bg:24} {rgb_hex(bc)}  {ratio:5.2f} (>= {need})  {note}", file=out)
    print(f"\n{total - fail}/{total} 组达标" if fail else f"\n全部 {total} 组达标", file=out)
    return fail


def main(argv: list[str]) -> int:
    tokens = DEFAULT_TOKENS
    if '--tokens' in argv:
        index = argv.index('--tokens')
        if index + 1 >= len(argv):
            print('missing value for --tokens', file=sys.stderr)
            return 2
        tokens = Path(argv[index + 1])
    try:
        failures = run(tokens)
    except (OSError, ValueError, AssertionError) as exc:
        print(f'FAIL contrast.py: {exc}', file=sys.stderr)
        return 2
    return 1 if failures else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
