/**
 * 2D 战场 Canvas 双主题纯语义令牌调色板解析器。
 * 保持 SIM2D_PALETTE_TOKENS 20 个根令牌键与值不变；暗色 B 方优先从 #duel 作用域读 --duel-side-b。
 */
export const SIM2D_PALETTE_TOKENS = {
  bg: '--color-surface-2',
  surface: '--color-surface',
  grid: '--color-line',
  border: '--color-border',
  text: '--color-text',
  text2: '--color-text-2',
  muted: '--color-muted',
  sideA: '--color-accent',
  sideASoft: '--color-accent-soft',
  accentBorder: '--color-accent-border',
  sideB: '--color-link',
  sideBSoft: '--color-link-soft',
  hpGood: '--color-good',
  goodSoft: '--color-good-soft',
  hpWarn: '--color-warn',
  warnSoft: '--color-warn-soft',
  hpBad: '--color-bad',
  control: '--color-control',
  shield: '--color-tree-tech-rg',
  killStack: '--color-tree-unit-uq',
} as const;

export type Sim2dPaletteKey = keyof typeof SIM2D_PALETTE_TOKENS;
export type Sim2dPalette = Readonly<Record<Sim2dPaletteKey, string>> & {
  readonly fontSans: string;
  readonly fontNum: string;
  readonly hpCasing: string;
  readonly isDark: boolean;
};

let cachedKey: string | null = null;
let cachedPalette: Sim2dPalette | null = null;

/** 从根元素与可选 #duel 作用域元素读取双主题语义调色板（按主题与作用域缓存）。 */
export function readSim2dPalette(root?: Element | null, scopeEl?: Element | null): Sim2dPalette {
  const el = root ?? (typeof document !== 'undefined' ? document.documentElement : null);
  const theme = el?.getAttribute('data-theme') ?? 'light';
  const isDark = theme === 'dark';
  const cacheable = !root && !scopeEl;
  const key = theme;
  if (cacheable && cachedPalette && cachedKey === key) return cachedPalette;

  const style = el && typeof getComputedStyle === 'function' ? getComputedStyle(el) : null;
  const scopeStyle = scopeEl && typeof getComputedStyle === 'function' ? getComputedStyle(scopeEl) : null;
  const read = (cssVar: string) => style?.getPropertyValue(cssVar).trim() || '';
  const readScoped = (cssVar: string) => scopeStyle?.getPropertyValue(cssVar).trim() || '';

  const sideBFromScope = readScoped('--duel-side-b');
  const sideB = sideBFromScope || (isDark ? read('--color-tree-unit-rg') || read(SIM2D_PALETTE_TOKENS.sideB) : read(SIM2D_PALETTE_TOKENS.sideB));
  const hpGood = isDark ? read('--color-text') || read(SIM2D_PALETTE_TOKENS.hpGood) : read(SIM2D_PALETTE_TOKENS.hpGood);
  const hpCasing = isDark ? read('--color-bg') : '';

  const palette: Sim2dPalette = {
    bg: read(SIM2D_PALETTE_TOKENS.bg),
    surface: read(SIM2D_PALETTE_TOKENS.surface),
    grid: read(SIM2D_PALETTE_TOKENS.grid),
    border: read(SIM2D_PALETTE_TOKENS.border),
    text: read(SIM2D_PALETTE_TOKENS.text),
    text2: read(SIM2D_PALETTE_TOKENS.text2),
    muted: read(SIM2D_PALETTE_TOKENS.muted),
    sideA: read(SIM2D_PALETTE_TOKENS.sideA),
    sideASoft: read(SIM2D_PALETTE_TOKENS.sideASoft),
    accentBorder: read(SIM2D_PALETTE_TOKENS.accentBorder),
    sideB,
    sideBSoft: readScoped('--duel-side-b-soft') || read(SIM2D_PALETTE_TOKENS.sideBSoft),
    hpGood,
    goodSoft: read(SIM2D_PALETTE_TOKENS.goodSoft),
    hpWarn: read(SIM2D_PALETTE_TOKENS.hpWarn),
    warnSoft: read(SIM2D_PALETTE_TOKENS.warnSoft),
    hpBad: read(SIM2D_PALETTE_TOKENS.hpBad),
    control: read(SIM2D_PALETTE_TOKENS.control),
    shield: read(SIM2D_PALETTE_TOKENS.shield),
    killStack: read(SIM2D_PALETTE_TOKENS.killStack),
    fontSans: read('--font-sans') || 'sans-serif',
    fontNum: read('--font-num') || 'sans-serif',
    hpCasing,
    isDark,
  };

  if (cacheable) {
    cachedKey = key;
    cachedPalette = palette;
  }
  return palette;
}

/** 监听 data-theme 切换并触发回调（返回清理函数）。 */
export function observeSim2dTheme(onThemeChange: () => void): () => void {
  if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return () => undefined;
  const observer = new MutationObserver(() => {
    cachedKey = null;
    cachedPalette = null;
    onThemeChange();
  });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
}
