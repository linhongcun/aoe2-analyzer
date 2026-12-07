/** 开局时间线的坐标、刻度、防撞标签与卡点排布；只整理已有模拟结果，不计算游戏机制。 */
export function timelineAxis(end: number) {
  const minutes = Math.ceil(end / 60);
  const span = minutes * 60;
  const every = minutes > 30 ? 5 : minutes > 10 ? 2 : 1;
  return {
    minutes,
    span,
    every,
    ticks: Array.from({ length: minutes + 1 }, (_, i) => i).filter((m) => m % every === 0),
    pct: (t: number) => `${span ? (Math.min(span, Math.max(0, t)) / span) * 100 : 0}%`,
    width: (from: number, to: number) => `${span ? (Math.max(0, Math.min(span, to) - Math.max(0, from)) / span) * 100 : 0}%`,
  };
}

interface LayoutBottleneck {
  from: number;
  to: number;
  sec: number;
  type: string;
  step: number;
}

/** 主卡点沿用原区间对象；其它相接（间隙至多1秒）卡点合为浅色条。 */
export function timelineBottleneckLayout<T extends LayoutBottleneck>(list: readonly T[], top: T | null) {
  const ranged = list.filter((b) => b.to > b.from);
  const tagged =
    top && top.to > top.from
      ? (ranged.find((b) => b.from === top.from && b.type === top.type && b.step === top.step) ?? top)
      : [...ranged].sort((a, b) => b.sec - a.sec)[0];
  const merged: { from: number; to: number; types: Set<string> }[] = [];
  for (const b of [...ranged].filter((x) => x !== tagged).sort((a, b) => a.from - b.from)) {
    const last = merged[merged.length - 1];
    if (last && b.from <= last.to + 1) {
      last.to = Math.max(last.to, b.to);
      last.types.add(b.type);
    } else merged.push({ from: b.from, to: b.to, types: new Set([b.type]) });
  }
  return { tagged, merged };
}

/** 曲线 Y 轴刻度格式化（与 SandboxMacroTrendSvg 同源，千位去 .0）。 */
export function formatCurveYAxisTick(val: number, isResource: boolean): string {
  if (!isResource) return String(Math.round(val));
  const abs = Math.abs(val);
  if (abs >= 10000) return `${Math.round(val / 1000)}k`;
  if (abs >= 1000) return `${(val / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(Math.round(val));
}

const COUNT_Y_STEPS = [1, 2, 5, 10, 15, 20, 25, 30, 40, 50, 75, 100] as const;

/** 选择整洁的 Y 轴上限与 4 段整数刻度步长（0, step, 2*step, 3*step, 4*step）。 */
export function pickNiceYMax(rawMax: number, isResource: boolean): { readonly yMax: number; readonly step: number; readonly ticks: readonly number[] } {
  const safeRaw = Number.isFinite(rawMax) && rawMax > 0 ? rawMax : 0;
  if (!isResource) {
    const target = Math.max(4, safeRaw * 1.08);
    const minStep = target / 4;
    let step: number = COUNT_Y_STEPS[COUNT_Y_STEPS.length - 1]!;
    for (let i = 0; i < COUNT_Y_STEPS.length; i++) {
      if (COUNT_Y_STEPS[i]! >= minStep) {
        step = COUNT_Y_STEPS[i]!;
        break;
      }
    }
    if (minStep > step) step = Math.ceil(minStep / 50) * 50;
    const yMax = step * 4;
    return { yMax, step, ticks: [0, step, step * 2, step * 3, yMax] };
  }
  const target = Math.max(100, safeRaw * 1.08);
  const rawStep = target / 4;
  const pow = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / pow;
  const mult = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  const step = Math.max(25, Math.round(mult * pow));
  const yMax = step * 4;
  return { yMax, step, ticks: [0, step, step * 2, step * 3, yMax] };
}

const MINUTE_STEPS = [1, 2, 3, 4, 5, 6, 8, 10, 15, 20] as const;
const END_TICK_GUARD_PX = 74;

/**
 * 曲线 X 轴防撞刻度选择（issue 1991）：
 * 依据实时 plotW 选取最小整分钟步长，并对末刻度前施加 74px 互斥保护，杜绝 360px/1280px 撞字。
 */
export function chooseCurveXAxisTicks(endSec: number, plotW: number, isNarrow: boolean): readonly number[] {
  const safeEnd = Number.isFinite(endSec) && endSec > 0 ? endSec : 60;
  const safeW = Number.isFinite(plotW) && plotW > 0 ? plotW : 240;
  const minStepPx = isNarrow ? 58 : 66;
  let stepMin: number = MINUTE_STEPS[MINUTE_STEPS.length - 1]!;
  for (let i = 0; i < MINUTE_STEPS.length; i++) {
    const m = MINUTE_STEPS[i]!;
    if (((m * 60) / safeEnd) * safeW >= minStepPx) {
      stepMin = m;
      break;
    }
  }
  const stepSec = stepMin * 60;
  const ticks: number[] = [0];
  for (let s = stepSec; s < safeEnd - 1e-6; s += stepSec) {
    const distToEndPx = ((safeEnd - s) / safeEnd) * safeW;
    if (distToEndPx >= END_TICK_GUARD_PX) ticks.push(s);
  }
  ticks.push(safeEnd);
  return ticks;
}

export interface LabelCandidate {
  readonly id: string;
  readonly anchorX: number;
  readonly width: number;
  readonly priority: number;
}

interface PlacedLabel {
  readonly id: string;
  readonly left: number;
  readonly right: number;
  readonly width: number;
  readonly anchorX: number;
}

const SHIFT_OFFSETS = [0, -14, 14, -28, 28, -42, 42] as const;

/** 1D 优先级贪心标签防撞排布：先放高优先级，支持水平微移避让，放不下时隐藏该文本胶囊。 */
export function layoutNonOverlappingLabels(
  candidates: readonly LabelCandidate[],
  opts: { readonly minX: number; readonly maxX: number; readonly minGap?: number },
): readonly PlacedLabel[] {
  const minGap = opts.minGap ?? 6;
  const availW = opts.maxX - opts.minX;
  if (!(availW > 0) || candidates.length === 0) return [];
  const sorted = [...candidates].sort((a, b) => b.priority - a.priority || a.anchorX - b.anchorX || a.id.localeCompare(b.id));
  const placed: PlacedLabel[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const c = sorted[i]!;
    if (!(c.width > 0) || c.width > availW) continue;
    const maxLeft = opts.maxX - c.width;
    const baseLeft = Math.max(opts.minX, Math.min(maxLeft, c.anchorX - c.width / 2));
    for (let oi = 0; oi < SHIFT_OFFSETS.length; oi++) {
      const left = Math.max(opts.minX, Math.min(maxLeft, baseLeft + SHIFT_OFFSETS[oi]!));
      const right = left + c.width;
      let hit = false;
      for (let pi = 0; pi < placed.length; pi++) {
        const p = placed[pi]!;
        if (!(left >= p.right + minGap || right + minGap <= p.left)) {
          hit = true;
          break;
        }
      }
      if (!hit) {
        placed.push({ id: c.id, left, right, width: c.width, anchorX: c.anchorX });
        break;
      }
    }
  }
  return placed.sort((a, b) => a.left - b.left);
}
