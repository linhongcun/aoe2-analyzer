/** StrategyTimelineChart 纯 SVG 几何与索引计算辅助函数（issue 2681）。 */
import type { StrategyTimelineInterpolation, StrategyTimelinePoint } from '../strategyWorkbenchContract';

export function resolveDefaultActiveIndex(
  points: readonly StrategyTimelinePoint[],
  selectedX: number,
  selectedPointId?: string,
): number {
  if (points.length === 0) return -1;
  if (selectedPointId) {
    const byId = points.findIndex((p) => p.id === selectedPointId);
    if (byId >= 0) return byId;
  }
  const byKind = points.findIndex((p) => p.kind === 'selected');
  if (byKind >= 0) return byKind;
  let lastExact = -1;
  for (let i = 0; i < points.length; i += 1) {
    if (Math.abs(points[i]!.x - selectedX) <= Number.EPSILON * Math.max(1, Math.abs(selectedX))) {
      lastExact = i;
    }
  }
  if (lastExact >= 0) return lastExact;
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < points.length; i += 1) {
    const d = Math.abs(points[i]!.x - selectedX);
    if (d <= bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function nearestXGroupLastIndex(points: readonly StrategyTimelinePoint[], targetX: number): number {
  if (points.length === 0) return -1;
  let bestDist = Infinity;
  let bestX = points[0]!.x;
  for (const pt of points) {
    const d = Math.abs(pt.x - targetX);
    if (d < bestDist) {
      bestDist = d;
      bestX = pt.x;
    }
  }
  const eps = Number.EPSILON * Math.max(1, Math.abs(bestX));
  let lastIdx = 0;
  for (let i = 0; i < points.length; i += 1) {
    if (Math.abs(points[i]!.x - bestX) <= eps) lastIdx = i;
  }
  return lastIdx;
}

export function computeYDomain(
  points: readonly StrategyTimelinePoint[],
  thresholdsY: readonly number[],
  markersY: readonly number[],
): readonly [number, number] {
  const vals: number[] = [...thresholdsY, ...markersY];
  for (const p of points) {
    vals.push(p.y);
    if (p.yBefore !== undefined && Number.isFinite(p.yBefore)) vals.push(p.yBefore);
  }
  let minVal = Math.min(0, ...vals);
  let maxVal = Math.max(0, ...vals);
  if (maxVal === minVal) {
    if (minVal < 0) return [minVal * 1.15, 0];
    if (maxVal > 0) return [0, maxVal * 1.15];
    return [0, 100];
  }
  const span = maxVal - minVal;
  if (minVal < 0) minVal -= span * 0.08;
  maxVal += span * 0.1;
  return [minVal, maxVal];
}

export function formatAxisNum(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1000) return Math.round(n).toLocaleString('zh-CN');
  if (Number.isInteger(n)) return String(n);
  return n.toLocaleString('zh-CN', { maximumFractionDigits: 1 });
}

export function buildTimelinePathD(
  points: readonly StrategyTimelinePoint[],
  interpolation: StrategyTimelineInterpolation,
  mapX: (x: number) => number,
  mapY: (y: number) => number,
): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    return `M ${mapX(points[0]!.x).toFixed(1)} ${mapY(points[0]!.y).toFixed(1)}`;
  }
  const parts: string[] = [];
  for (let i = 0; i < points.length; i += 1) {
    const p = points[i]!;
    const px = mapX(p.x);
    const py = mapY(p.y);
    if (i === 0) {
      if (interpolation === 'step-after' && p.yBefore !== undefined) {
        parts.push(`M ${px.toFixed(1)} ${mapY(p.yBefore).toFixed(1)}`);
        parts.push(`L ${px.toFixed(1)} ${py.toFixed(1)}`);
      } else {
        parts.push(`M ${px.toFixed(1)} ${py.toFixed(1)}`);
      }
      continue;
    }
    const prev = points[i - 1]!;
    if (interpolation === 'step-after') {
      const yHold = p.yBefore !== undefined ? p.yBefore : prev.y;
      parts.push(`L ${px.toFixed(1)} ${mapY(yHold).toFixed(1)}`);
      parts.push(`L ${px.toFixed(1)} ${py.toFixed(1)}`);
    } else {
      parts.push(`L ${px.toFixed(1)} ${py.toFixed(1)}`);
    }
  }
  return parts.join(' ');
}

export function buildVisibleXTicks(
  points: readonly StrategyTimelinePoint[],
  xTicks: readonly { readonly x: number; readonly label: string }[] | undefined,
  isNarrow: boolean,
  mapX: (x: number) => number,
): readonly { readonly x: number; readonly label: string }[] {
  const rawTicks: readonly { readonly x: number; readonly label: string }[] = xTicks && xTicks.length > 0
    ? xTicks
    : points
        .filter((p) => p.kind === 'origin' || p.kind === 'regular' || p.kind === 'selected')
        .map((p) => ({ x: p.x, label: p.xLabel }));
  const dedup = new Map<string, { x: number; label: string }>();
  for (const t of rawTicks) {
    const k = t.x.toFixed(4);
    if (!dedup.has(k)) dedup.set(k, t);
  }
  const sorted = [...dedup.values()].sort((a, b) => a.x - b.x);
  if (sorted.length <= 2) return sorted;
  const minGap = isNarrow ? 54 : 46;
  const out: { x: number; label: string }[] = [];
  for (let i = 0; i < sorted.length; i += 1) {
    const cur = sorted[i]!;
    const isEnd = i === 0 || i === sorted.length - 1;
    const cx = mapX(cur.x);
    if (isEnd) {
      if (out.length > 0 && i === sorted.length - 1 && cx - mapX(out[out.length - 1]!.x) < minGap && out.length > 1) {
        out.pop();
      }
      out.push(cur);
    } else if (cx - mapX(out[out.length - 1]!.x) >= minGap && mapX(sorted[sorted.length - 1]!.x) - cx >= minGap * 0.7) {
      out.push(cur);
    }
  }
  return out;
}
