/**
 * issue 2016 / issue 2047：2D 战场 Canvas 双主题纯语义令牌调色板解析器。
 * 严禁出现任何硬编码色值（#hex / rgb / rgba / hsl / hsla），全部读取 tokens.css 的 20 个设计令牌。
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
export type Sim2dPalette = Readonly<Record<Sim2dPaletteKey, string>> & { readonly fontSans: string; readonly fontNum: string };

let cachedTheme: string | null = null;
let cachedPalette: Sim2dPalette | null = null;

/** 从根元素计算样式读取全部 20 个设计令牌（自动按 data-theme 缓存）。 */
export function readSim2dPalette(root?: Element | null): Sim2dPalette {
  const el = root ?? (typeof document !== 'undefined' ? document.documentElement : null);
  const theme = el?.getAttribute('data-theme') ?? 'light';
  if (cachedPalette && cachedTheme === theme && !root) return cachedPalette;

  const style = el && typeof getComputedStyle === 'function' ? getComputedStyle(el) : null;
  const read = (cssVar: string) => style?.getPropertyValue(cssVar).trim() || '';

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
    sideB: read(SIM2D_PALETTE_TOKENS.sideB),
    sideBSoft: read(SIM2D_PALETTE_TOKENS.sideBSoft),
    hpGood: read(SIM2D_PALETTE_TOKENS.hpGood),
    goodSoft: read(SIM2D_PALETTE_TOKENS.goodSoft),
    hpWarn: read(SIM2D_PALETTE_TOKENS.hpWarn),
    warnSoft: read(SIM2D_PALETTE_TOKENS.warnSoft),
    hpBad: read(SIM2D_PALETTE_TOKENS.hpBad),
    control: read(SIM2D_PALETTE_TOKENS.control),
    shield: read(SIM2D_PALETTE_TOKENS.shield),
    killStack: read(SIM2D_PALETTE_TOKENS.killStack),
    fontSans: read('--font-sans') || 'sans-serif',
    fontNum: read('--font-num') || 'sans-serif',
  };

  if (!root) {
    cachedTheme = theme;
    cachedPalette = palette;
  }
  return palette;
}

/** 监听 data-theme 切换并触发回调（返回清理函数）。 */
export function observeSim2dTheme(onThemeChange: () => void): () => void {
  if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return () => undefined;
  const observer = new MutationObserver(() => {
    cachedTheme = null;
    cachedPalette = null;
    onThemeChange();
  });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
}
