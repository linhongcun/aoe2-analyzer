/**
 * Issue 1804: Pure land-radar projection and no-gold empty-axis geometry.
 * Zero React / DOM / JSON imports so every dynamic-axis and bridge rule is unit-testable.
 */
import { EVAL_AGE_ZH, EVAL_GOLD_ZH } from './civEvaluationMeta';
import type { AxisStatus, CivEvaluationData, LandAxisKey } from './civEvaluationTypes';
import type { Civ } from './types';

export interface RadarEmptySideBadge {
  /** 0 = civilization A empty, 1 = civilization B empty, -1 = both empty (fallback-only). */
  side: 0 | 1 | -1;
  text: string;
}

export interface LandRadarModel {
  isDynamic: boolean;
  isFallback7: boolean;
  axisCount: number;
  axes: readonly string[];
  series: readonly [{ label: string; values: readonly (number | null)[] }, { label: string; values: readonly (number | null)[] }];
  showVertexDots: boolean;
  emptySideBadges: readonly (RadarEmptySideBadge | null)[];
  hiddenAxes: readonly { key: LandAxisKey; zh: string }[];
  hiddenHasLocked: boolean;
  singleEmptyA: readonly string[];
  singleEmptyB: readonly string[];
  hasEmptyLegend: boolean;
  ariaLabel: string;
}

export interface RadarPoint {
  axisIndex: number;
  value: number;
  x: number;
  y: number;
}

export interface RadarSeriesGeometry {
  fillPoints: readonly RadarPoint[];
  solidEdges: readonly [RadarPoint, RadarPoint][];
  dashedBridges: readonly [RadarPoint, RadarPoint][];
  dots: readonly RadarPoint[];
}

export function radarAxisAngle(index: number, axisCount: number): number {
  return (index / axisCount) * 2 * Math.PI - Math.PI / 2;
}

export function buildRadarSeriesGeometry(values: readonly (number | null)[], axisCount: number, cx: number, cy: number, radius: number): RadarSeriesGeometry {
  const valid: RadarPoint[] = [];
  for (let i = 0; i < axisCount; i++) {
    const raw = values[i];
    if (raw === null || raw === undefined || !Number.isFinite(raw)) continue;
    const value = Math.max(0, Math.min(10, raw));
    const a = radarAxisAngle(i, axisCount);
    const dist = (radius * value) / 10;
    valid.push({ axisIndex: i, value, x: cx + dist * Math.cos(a), y: cy + dist * Math.sin(a) });
  }
  if (valid.length === 0) return { fillPoints: [], solidEdges: [], dashedBridges: [], dots: [] };
  if (valid.length === 1) return { fillPoints: [], solidEdges: [], dashedBridges: [], dots: valid };
  if (valid.length === 2) {
    const [p0, p1] = [valid[0]!, valid[1]!];
    const dFwd = (p1.axisIndex - p0.axisIndex + axisCount) % axisCount;
    const minDist = Math.min(dFwd, axisCount - dFwd);
    return {
      fillPoints: [],
      solidEdges: minDist === 1 ? [[p0, p1]] : [],
      dashedBridges: minDist > 1 ? [[p0, p1]] : [],
      dots: valid,
    };
  }
  const solidEdges: [RadarPoint, RadarPoint][] = [];
  const dashedBridges: [RadarPoint, RadarPoint][] = [];
  for (let k = 0; k < valid.length; k++) {
    const cur = valid[k]!;
    const next = valid[(k + 1) % valid.length]!;
    const step = (next.axisIndex - cur.axisIndex + axisCount) % axisCount;
    if (step === 1) solidEdges.push([cur, next]);
    else dashedBridges.push([cur, next]);
  }
  return { fillPoints: valid, solidEdges, dashedBridges, dots: valid };
}

interface AxisProjection {
  key: LandAxisKey;
  zh: string;
  index: number;
  statusA: AxisStatus;
  statusB: AxisStatus;
  scoreA: number;
  scoreB: number;
  active: boolean;
}

function emptyBadge(side: 0 | 1 | -1): RadarEmptySideBadge {
  return { side, text: side === 0 ? 'A 无免金' : side === 1 ? 'B 无免金' : '双方无免金' };
}

function joinZh(items: readonly string[]): string {
  return items.join('、');
}

/** Builds the complete fixed-7 / dynamic-effective-axis land radar projection for one civilization pair. */
export function buildLandRadarModel({ a, b, data }: { a: Civ; b: Civ; data: CivEvaluationData }): LandRadarModel {
  const entryA = data.civs[a.en]!;
  const entryB = data.civs[b.en]!;
  const { age, goldState } = data.meta.slice;
  const ageZh = EVAL_AGE_ZH[age];
  const goldZh = EVAL_GOLD_ZH[goldState];
  const allRows: AxisProjection[] = data.axes.map((axis, index) => {
    const statusA = entryA.axes[axis.key].status;
    const statusB = entryB.axes[axis.key].status;
    return {
      key: axis.key,
      zh: axis.zh,
      index,
      statusA,
      statusB,
      scoreA: entryA.scores[index] ?? 0,
      scoreB: entryB.scores[index] ?? 0,
      active: statusA === 'ok' || statusB === 'ok',
    };
  });

  if (goldState !== 'none') {
    return {
      isDynamic: false,
      isFallback7: false,
      axisCount: 7,
      axes: data.axes.map((axis) => axis.zh),
      series: [
        { label: a.zh, values: entryA.scores },
        { label: b.zh, values: entryB.scores },
      ],
      showVertexDots: false,
      emptySideBadges: data.axes.map(() => null),
      hiddenAxes: [],
      hiddenHasLocked: false,
      singleEmptyA: [],
      singleEmptyB: [],
      hasEmptyLegend: false,
      ariaLabel: `${ageZh} · ${goldZh} 陆战 7 轴客观能力模型指数雷达，不是胜率或精确战力`,
    };
  }

  const activeRows = allRows.filter((row) => row.active);
  const isFallback7 = activeRows.length < 3;
  const rows = isFallback7 ? allRows : activeRows;
  const hiddenRows = isFallback7 ? [] : allRows.filter((row) => !row.active);
  const badges = rows.map((row) => {
    const aEmpty = row.statusA !== 'ok';
    const bEmpty = row.statusB !== 'ok';
    if (aEmpty && bEmpty) return isFallback7 ? emptyBadge(-1) : null;
    if (aEmpty) return emptyBadge(0);
    if (bEmpty) return emptyBadge(1);
    return null;
  });
  const singleEmptyA = rows.filter((row) => row.statusA !== 'ok' && row.statusB === 'ok').map((row) => row.zh);
  const singleEmptyB = rows.filter((row) => row.statusB !== 'ok' && row.statusA === 'ok').map((row) => row.zh);
  const hasSingleEmpty = singleEmptyA.length > 0 || singleEmptyB.length > 0;
  const hiddenAxes = hiddenRows.map((row) => ({ key: row.key, zh: row.zh }));
  const hiddenHasLocked = hiddenRows.some((row) => row.statusA === 'locked' || row.statusB === 'locked');
  const axisCount = rows.length;
  const axisNames = rows.map((row) => row.zh);
  const valuesA = rows.map((row) => (row.statusA === 'ok' ? row.scoreA : null));
  const valuesB = rows.map((row) => (row.statusB === 'ok' ? row.scoreB : null));

  let ariaLabel: string;
  if (isFallback7) {
    ariaLabel = `${ageZh} · ${goldZh} 陆战 7 轴客观能力模型指数雷达（有效轴不足 3 维回退固定 7 轴，无免金单位轴标为空态而非 0.0 分），不是胜率或精确战力`;
  } else {
    const drawn = joinZh(axisNames);
    const hiddenText = hiddenAxes.length ? `；暂隐双方同空：${joinZh(hiddenAxes.map((row) => row.zh))}` : '';
    const base = `${ageZh} · ${goldZh} 陆战 ${axisCount} 轴有效客观能力模型指数雷达（绘制：${drawn}${hiddenText}）`;
    if (hasSingleEmpty) {
      const parts: string[] = [];
      if (singleEmptyA.length) parts.push(`${a.zh}${joinZh(singleEmptyA)}`);
      if (singleEmptyB.length) parts.push(`${b.zh}${joinZh(singleEmptyB)}`);
      ariaLabel = `${base}；单边无免金单位（非 0.0 分）：${parts.join('、')}，不是胜率或精确战力`;
    } else {
      ariaLabel = `${base}，不是胜率或精确战力`;
    }
  }

  return {
    isDynamic: true,
    isFallback7,
    axisCount,
    axes: axisNames,
    series: [
      { label: a.zh, values: valuesA },
      { label: b.zh, values: valuesB },
    ],
    showVertexDots: true,
    emptySideBadges: badges,
    hiddenAxes,
    hiddenHasLocked,
    singleEmptyA,
    singleEmptyB,
    hasEmptyLegend: isFallback7 || hasSingleEmpty,
    ariaLabel,
  };
}
