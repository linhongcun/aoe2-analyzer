/** 共享数值、符号、资源费用与文明中文名纯领域格式化原语（100% CORE-free / relicIncome-free / 零 React）。 */
import { civByEn } from '../../data';

/** Unicode 真实减号（U+2212）。 */
export const MINUS = '\u2212';

export const RESOURCE_KEYS = ['Food', 'Wood', 'Gold', 'Stone'] as const;
export type ResourceKey = (typeof RESOURCE_KEYS)[number];
export type ResourceCost = Record<ResourceKey, number>;

/** 将负零归一化为正零，非负零原样返回。 */
export function normalizeZero(value: number): number {
  return Object.is(value, -0) || value === 0 ? 0 : value;
}

/** 有限数透传，非有限数回退到 fallback（默认 0）。 */
export function finiteOr(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

/** 将数值按小数位数四舍五入并消除负零；非有限数返回 0。 */
export function roundTo(value: number, digits = 0): number {
  if (!Number.isFinite(value)) return 0;
  const d = Math.max(0, Math.min(12, Math.trunc(digits)));
  const factor = 10 ** d;
  const scaled = value * factor;
  if (!Number.isFinite(scaled)) return normalizeZero(value);
  return normalizeZero(Math.round(scaled) / factor);
}

/** 固定保留两位小数的数值四舍五入（消除负零）。 */
export function round2(value: number): number {
  return roundTo(value, 2);
}

/** 闭区间钳位；自动兼容上下界顺序，NaN 失败关闭回退至下界。 */
export function clamp(value: number, min: number, max: number): number {
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  if (Number.isNaN(value)) return lo;
  return Math.min(hi, Math.max(lo, value));
}

/** 最多保留 maxDecimals 位小数并去掉多余尾零；非有限数返回 '—'。 */
export function fmtTrim(value: number, maxDecimals = 2): string {
  if (!Number.isFinite(value)) return '—';
  const d = Math.max(0, Math.min(12, Math.trunc(maxDecimals)));
  const rounded = roundTo(value, d);
  const abs = Math.abs(rounded);
  if (abs === 0) return '0';
  return abs >= 1e-6 && abs < 1e21 ? String(rounded) : rounded.toFixed(d).replace(/\.?0+$/, '');
}

/** 固定保留 digits 位小数（不输出 -0.00）；非有限数返回 '—'。 */
export function fmtFixed(value: number, digits = 2): string {
  if (!Number.isFinite(value)) return '—';
  const d = Math.max(0, Math.min(12, Math.trunc(digits)));
  return roundTo(value, d).toFixed(d);
}

/** 带显式正负号（负号用 U+2212）且去尾零格式化；零输出 '0'，非有限数返回 '—'。 */
export function fmtSignedTrim(value: number, maxDecimals = 2): string {
  if (!Number.isFinite(value)) return '—';
  const d = Math.max(0, Math.min(12, Math.trunc(maxDecimals)));
  const rounded = roundTo(value, d);
  if (rounded > 0) return `+${fmtTrim(rounded, d)}`;
  if (rounded < 0) return `${MINUS}${fmtTrim(Math.abs(rounded), d)}`;
  return '0';
}

/** 带显式正负号（负号用 U+2212）且固定小数位格式化；零无符号，非有限数返回 '—'。 */
export function fmtSignedFixed(value: number, digits = 2): string {
  if (!Number.isFinite(value)) return '—';
  const d = Math.max(0, Math.min(12, Math.trunc(digits)));
  const rounded = roundTo(value, d);
  if (rounded > 0) return `+${rounded.toFixed(d)}`;
  if (rounded < 0) return `${MINUS}${Math.abs(rounded).toFixed(d)}`;
  return (0).toFixed(d);
}

/** 将 ASCII 连字符负号替换为真实减号并清理负零显示。 */
export function toDisplayMinus(text: string): string {
  const normalized = text.replace(/-/g, MINUS);
  if (normalized === `${MINUS}0` || /^−0\.0+%?$/.test(normalized)) {
    return normalized.slice(1);
  }
  return normalized;
}

/** 按文明英文键查中文名；未命中时安全回退原文。 */
export function civZhOf(en: string): string {
  return civByEn(en)?.zh ?? en;
}

/** 返回全新四资源全零对象。 */
export function emptyCost(): ResourceCost {
  return { Food: 0, Wood: 0, Gold: 0, Stone: 0 };
}

/** 将稀疏或部分资源费用规整为完整四资源对象（非有限值归零）。 */
export function normalizeCost(cost: Partial<Record<string, number>> | null | undefined): ResourceCost {
  const out = emptyCost();
  if (!cost) return out;
  for (const key of RESOURCE_KEYS) {
    const num = Number(cost[key] ?? 0);
    out[key] = Number.isFinite(num) ? normalizeZero(num) : 0;
  }
  return out;
}

/** 计算四资源总价（仅累加 Food/Wood/Gold/Stone 有限数值）。 */
export function costTotal(cost: Partial<Record<string, number>> | null | undefined): number {
  if (!cost) return 0;
  let total = 0;
  for (const key of RESOURCE_KEYS) {
    const num = Number(cost[key] ?? 0);
    if (Number.isFinite(num)) total += num;
  }
  return normalizeZero(total);
}
