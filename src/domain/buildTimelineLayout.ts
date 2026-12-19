/** 开局时间线的坐标、刻度、防撞标签与卡点排布；只整理已有模拟结果，不计算游戏机制。 */
export function timelineAxis(end: number) {
  const minutes = Math.ceil(end / 60), span = minutes * 60, every = minutes > 30 ? 5 : minutes > 10 ? 2 : 1;
  return {
    minutes, span, every,
    ticks: Array.from({ length: minutes + 1 }, (_, i) => i).filter((m) => m % every === 0),
    pct: (t: number) => `${span ? (Math.min(span, Math.max(0, t)) / span) * 100 : 0}%`,
    width: (from: number, to: number) => `${span ? (Math.max(0, Math.min(span, to) - Math.max(0, from)) / span) * 100 : 0}%`,
  };
}

interface LayoutBottleneck { from: number; to: number; sec: number; type: string; step: number; }

export function timelineBottleneckLayout<T extends LayoutBottleneck>(list: readonly T[], top: T | null) {
  const ranged = list.filter((b) => b.to > b.from);
  const tagged = top && top.to > top.from
    ? (ranged.find((b) => b.from === top.from && b.type === top.type && b.step === top.step) ?? top)
    : [...ranged].sort((a, b) => b.sec - a.sec)[0];
  const merged: { from: number; to: number; types: Set<string> }[] = [];
  for (const b of ranged.filter((x) => x !== tagged).sort((a, b) => a.from - b.from)) {
    const last = merged.at(-1);
    if (last && b.from <= last.to + 1) { last.to = Math.max(last.to, b.to); last.types.add(b.type); }
    else merged.push({ from: b.from, to: b.to, types: new Set([b.type]) });
  }
  return { tagged, merged };
}

export function formatCurveYAxisTick(val: number, isResource: boolean): string {
  if (!isResource) return String(Math.round(val));
  const abs = Math.abs(val);
  if (abs >= 10000) return `${Math.round(val / 1000)}k`;
  if (abs >= 1000) return `${(val / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(Math.round(val));
}

const COUNT_Y_STEPS = [1, 2, 5, 10, 15, 20, 25, 30, 40, 50, 75, 100] as const;

export function pickNiceYMax(rawMax: number, isResource: boolean): { readonly yMax: number; readonly step: number; readonly ticks: readonly number[] } {
  const safeRaw = Number.isFinite(rawMax) && rawMax > 0 ? rawMax : 0;
  let step: number;
  if (!isResource) {
    const minStep = Math.max(4, safeRaw * 1.08) / 4;
    step = COUNT_Y_STEPS.find((s) => s >= minStep) ?? Math.ceil(minStep / 50) * 50;
  } else {
    const rawStep = Math.max(100, safeRaw * 1.08) / 4, pow = 10 ** Math.floor(Math.log10(rawStep)), norm = rawStep / pow;
    step = Math.max(25, Math.round((norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * pow));
  }
  const yMax = step * 4;
  return { yMax, step, ticks: [0, step, step * 2, step * 3, yMax] };
}

const MINUTE_STEPS = [1, 2, 3, 4, 5, 6, 8, 10, 15, 20] as const;
const END_TICK_GUARD_PX = 74;

export function chooseCurveXAxisTicks(endSec: number, plotW: number, isNarrow: boolean): readonly number[] {
  const safeEnd = Number.isFinite(endSec) && endSec > 0 ? endSec : 60;
  const safeW = Number.isFinite(plotW) && plotW > 0 ? plotW : 240;
  const minStepPx = isNarrow ? 58 : 66;
  const stepSec = (MINUTE_STEPS.find((m) => ((m * 60) / safeEnd) * safeW >= minStepPx) ?? MINUTE_STEPS.at(-1)!) * 60;
  const ticks: number[] = [0];
  for (let s = stepSec; s < safeEnd - 1e-6; s += stepSec) if (((safeEnd - s) / safeEnd) * safeW >= END_TICK_GUARD_PX) ticks.push(s);
  ticks.push(safeEnd);
  return ticks;
}

export interface LabelCandidate { readonly id: string; readonly anchorX: number; readonly width: number; readonly priority: number; }
interface PlacedLabel { readonly id: string; readonly left: number; readonly right: number; readonly width: number; readonly anchorX: number; }

const SHIFT_OFFSETS = [0, -14, 14, -28, 28, -42, 42] as const;

export function layoutNonOverlappingLabels(
  candidates: readonly LabelCandidate[], opts: { readonly minX: number; readonly maxX: number; readonly minGap?: number },
): readonly PlacedLabel[] {
  const minGap = opts.minGap ?? 6, availW = opts.maxX - opts.minX;
  if (!(availW > 0) || !candidates.length) return [];
  const sorted = [...candidates].sort((a, b) => b.priority - a.priority || a.anchorX - b.anchorX || a.id.localeCompare(b.id));
  const placed: PlacedLabel[] = [];
  for (const c of sorted) {
    if (!(c.width > 0) || c.width > availW) continue;
    const maxLeft = opts.maxX - c.width, baseLeft = Math.max(opts.minX, Math.min(maxLeft, c.anchorX - c.width / 2));
    for (const off of SHIFT_OFFSETS) {
      const left = Math.max(opts.minX, Math.min(maxLeft, baseLeft + off)), right = left + c.width;
      if (!placed.some((p) => !(left >= p.right + minGap || right + minGap <= p.left))) {
        placed.push({ id: c.id, left, right, width: c.width, anchorX: c.anchorX }); break;
      }
    }
  }
  return placed.sort((a, b) => a.left - b.left);
}
