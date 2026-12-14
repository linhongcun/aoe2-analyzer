/** 建筑详情七轴属性画像渲染视图与环形雷达几何生成纯函数（零 React / garrisonGeneral 依赖）。 */
import { buildingHasAttack } from './buildingDetailView';
import {
  BUILDING_PEAK_AXIS_META,
  BUILDING_PEAK_AXIS_ORDER,
  formatBuildingPeakAxis,
  normalizeZero,
  quantizeBuildingPeakAxis,
  type BuildingImperialPeakModel,
  type BuildingPeakAxisKey,
  type BuildingPeakAxisRefStatus,
  type BuildingPeakHolder,
} from './buildingPeakScale';
import { GARRISON_HOST_SET } from './buildingCivRankMeta';
import { fmtTrim } from './civRankShared';
import type { Building, StatSet } from './types';

export interface BuildingPeakRadarSegment {
  readonly axisIndices: readonly number[];
  readonly d: string;
  readonly closed: boolean;
}

export interface BuildingPeakCellView {
  readonly key: BuildingPeakAxisKey;
  readonly label: string;
  readonly shortLabel: string;
  readonly applicable: boolean;
  readonly currentValue: number | null;
  readonly currentText: string;
  readonly baseValue: number | null;
  readonly baseText: string | null;
  readonly deltaValue: number | null;
  readonly deltaText: string | null;
  readonly refStatus: BuildingPeakAxisRefStatus | 'single-civ' | 'loading' | 'error';
  readonly validCount: number;
  readonly expectedCount: number;
  readonly peak: number | null;
  readonly peakText: string | null;
  readonly peakSummaryText: string | null;
  readonly holders: readonly BuildingPeakHolder[];
  readonly allTied: boolean;
  readonly canOpenHolders: boolean;
  readonly ratio: number | null;
  readonly exceedsPeak: boolean;
}

export interface BuildingPeakRadarVertex {
  readonly key: BuildingPeakAxisKey;
  readonly label: string;
  readonly shortLabel: string;
  readonly index: number;
  readonly x: number;
  readonly y: number;
  readonly axisX: number;
  readonly axisY: number;
  readonly labelX: number;
  readonly labelY: number;
  readonly plottable: boolean;
  readonly ratio: number | null;
}

export interface BuildingPeakRadarGeometry {
  readonly viewBox: '0 0 260 240';
  readonly cx: 130;
  readonly cy: 120;
  readonly radius: 82;
  readonly plottableCount: number;
  readonly canRenderPolygon: boolean;
  readonly allSevenPlottable: boolean;
  readonly shouldFillArea: boolean;
  readonly currentSegments: readonly BuildingPeakRadarSegment[];
  readonly referenceOuterPath: string;
  readonly gridRingPaths: readonly string[];
  readonly vertices: readonly BuildingPeakRadarVertex[];
}

export interface BuildingPeakExtraStat {
  readonly key: 'pop' | 'rof' | 'minr';
  readonly label: string;
  readonly valueText: string;
  readonly anchorId?: 'pop';
}

export interface BuildingPeakPortraitViewModel {
  readonly mode: 'multi-civ' | 'single-civ';
  readonly cells: readonly BuildingPeakCellView[];
  readonly geometry: BuildingPeakRadarGeometry;
  readonly extraStats: readonly BuildingPeakExtraStat[];
  readonly dockNote: string | null;
  readonly singleCivNote: string | null;
  readonly losNotice: string | null;
  readonly hasGap: boolean;
  readonly defaultCheckAxis: BuildingPeakAxisKey | null;
}

const CX = 130;
const CY = 120;
const RADIUS = 82;
const LABEL_RADIUS = 104;
const ORDINARY_DOCK_ID = 45;

function round2(n: number): number {
  const v = Math.round(n * 100) / 100;
  return normalizeZero(v);
}

function axisAngle(index: number): number {
  return -Math.PI / 2 + (index * 2 * Math.PI) / 7;
}

function pointOnAxis(index: number, r: number): readonly [number, number] {
  if (r === 0) return [CX, CY];
  const angle = axisAngle(index);
  return [round2(CX + r * Math.cos(angle)), round2(CY + r * Math.sin(angle))];
}

function polygonPath(r: number): string {
  const pts = BUILDING_PEAK_AXIS_ORDER.map((_, i) => pointOnAxis(i, r));
  return `${pts.map(([x, y], idx) => `${idx === 0 ? 'M' : 'L'} ${x} ${y}`).join(' ')} Z`;
}

/** 七轴环形扫描生成连续折线段：全 7 轴闭合带 Z；有缺口时自首缺口后顺时针扫 7 步，自然闭合 6→0 边，跳过长度 1 的孤立单顶点。 */
export function buildBuildingRingRadarSegments(coords: readonly (readonly [number, number] | null)[]): readonly BuildingPeakRadarSegment[] {
  if (coords.length !== 7) return [];
  if (coords.every((pt): pt is readonly [number, number] => pt !== null)) {
    const d = `${coords.map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x} ${y}`).join(' ')} Z`;
    return [{ axisIndices: [0, 1, 2, 3, 4, 5, 6], d, closed: true }];
  }

  const firstGap = coords.findIndex((pt) => pt === null);
  const segments: BuildingPeakRadarSegment[] = [];
  let run: number[] = [];

  const flush = () => {
    if (run.length >= 2) {
      const d = run
        .map((axisIndex, idx) => {
          const [x, y] = coords[axisIndex]!;
          return `${idx === 0 ? 'M' : 'L'} ${x} ${y}`;
        })
        .join(' ');
      segments.push({ axisIndices: [...run], d, closed: false });
    }
    run = [];
  };

  for (let step = 0; step < 7; step++) {
    const idx = (firstGap + 1 + step) % 7;
    if (coords[idx] !== null) run.push(idx);
    else flush();
  }
  flush();

  return segments;
}

function readStatAxis(stats: StatSet, key: BuildingPeakAxisKey): number | null {
  const raw = stats[key];
  return Number.isFinite(raw) ? raw : null;
}

function formatDeltaText(key: BuildingPeakAxisKey, deltaValue: number | null): string | null {
  if (deltaValue === null || !Number.isFinite(deltaValue)) return null;
  const clean = normalizeZero(deltaValue);
  if (clean === 0) return '±0';
  if (clean > 0) return `+${formatBuildingPeakAxis(key, clean)}`;
  return formatBuildingPeakAxis(key, clean);
}

function buildPeakSummaryText(
  status: BuildingPeakAxisRefStatus,
  peakText: string | null,
  holders: readonly BuildingPeakHolder[],
  allTied: boolean,
): string | null {
  if (status === 'not-applicable') return null;
  if (status === 'missing-data' || peakText === null) return '数据待核';
  if (status === 'single-sample') {
    const only = holders[0];
    return only ? `仅 ${only.civZh} ${peakText} · 不排名` : '数据待核';
  }
  if (status === 'partial') {
    if (holders.length === 1) return `已知最高 ${peakText} · ${holders[0]!.civZh}`;
    return `已知最高 ${peakText} · ${holders.length} 家并列`;
  }
  if (allTied) return `峰值 ${peakText} · 全部并列`;
  if (holders.length === 1) return `峰值 ${peakText} · ${holders[0]!.civZh}`;
  return `峰值 ${peakText} · ${holders.length} 家并列`;
}

export interface BuildBuildingPeakPortraitInput {
  readonly building: Building;
  readonly baseStats: StatSet;
  readonly currentStats: StatSet;
  readonly singleOwnerZh: string | null;
  readonly peakModel: BuildingImperialPeakModel | null;
  readonly treesPending: boolean;
  readonly treesError: boolean;
}

export function buildBuildingPeakPortraitView({
  building,
  baseStats,
  currentStats,
  singleOwnerZh,
  peakModel,
  treesPending,
  treesError,
}: BuildBuildingPeakPortraitInput): BuildingPeakPortraitViewModel {
  const uniqueCivCount = new Set(building.civs).size;
  const isSingleCiv = uniqueCivCount < 2 || peakModel?.mode === 'single-civ';
  const hasAtk = buildingHasAttack(building);
  const singleHasGar = building.gar > 0 || GARRISON_HOST_SET.has(building.id);

  const cells: BuildingPeakCellView[] = BUILDING_PEAK_AXIS_ORDER.map((key) => {
    const meta = BUILDING_PEAK_AXIS_META[key];
    const baseRaw = readStatAxis(baseStats, key);
    const currentRaw = readStatAxis(currentStats, key);
    const baseQ = baseRaw === null ? null : quantizeBuildingPeakAxis(key, baseRaw);
    const currentQ = currentRaw === null ? null : quantizeBuildingPeakAxis(key, currentRaw);

    if (isSingleCiv) {
      const applicable = key === 'atk' || key === 'rng' ? hasAtk : key === 'gar' ? singleHasGar : true;
      if (!applicable) {
        return {
          key,
          label: meta.label,
          shortLabel: meta.shortLabel,
          applicable: false,
          currentValue: null,
          currentText: '不适用',
          baseValue: null,
          baseText: null,
          deltaValue: null,
          deltaText: null,
          refStatus: 'not-applicable',
          validCount: 0,
          expectedCount: uniqueCivCount,
          peak: null,
          peakText: null,
          peakSummaryText: null,
          holders: [],
          allTied: false,
          canOpenHolders: false,
          ratio: null,
          exceedsPeak: false,
        };
      }
      const deltaValue = currentQ !== null && baseQ !== null ? normalizeZero(currentQ - baseQ) : null;
      return {
        key,
        label: meta.label,
        shortLabel: meta.shortLabel,
        applicable: true,
        currentValue: currentQ,
        currentText: currentQ === null ? '数据待核' : formatBuildingPeakAxis(key, currentQ),
        baseValue: baseQ,
        baseText: baseQ === null ? null : formatBuildingPeakAxis(key, baseQ),
        deltaValue,
        deltaText: formatDeltaText(key, deltaValue),
        refStatus: 'single-civ',
        validCount: uniqueCivCount,
        expectedCount: uniqueCivCount,
        peak: null,
        peakText: null,
        peakSummaryText: null,
        holders: [],
        allTied: false,
        canOpenHolders: false,
        ratio: null,
        exceedsPeak: false,
      };
    }

    const ref = peakModel?.axes[key] ?? null;
    if (!ref) {
      const fallbackApplicable = key === 'atk' || key === 'rng' ? hasAtk && building.id !== ORDINARY_DOCK_ID : key === 'gar' ? singleHasGar : true;
      const deltaValue = fallbackApplicable && currentQ !== null && baseQ !== null ? normalizeZero(currentQ - baseQ) : null;
      return {
        key,
        label: meta.label,
        shortLabel: meta.shortLabel,
        applicable: fallbackApplicable,
        currentValue: fallbackApplicable ? currentQ : null,
        currentText: !fallbackApplicable ? '不适用' : currentQ === null ? '数据待核' : formatBuildingPeakAxis(key, currentQ),
        baseValue: fallbackApplicable ? baseQ : null,
        baseText: fallbackApplicable && baseQ !== null ? formatBuildingPeakAxis(key, baseQ) : null,
        deltaValue,
        deltaText: fallbackApplicable ? formatDeltaText(key, deltaValue) : null,
        refStatus: !fallbackApplicable ? 'not-applicable' : treesError ? 'error' : 'loading',
        validCount: 0,
        expectedCount: uniqueCivCount,
        peak: null,
        peakText: null,
        peakSummaryText: !fallbackApplicable ? null : treesError ? '未能读取' : '读取中…',
        holders: [],
        allTied: false,
        canOpenHolders: false,
        ratio: null,
        exceedsPeak: false,
      };
    }

    if (!ref.applicable) {
      return {
        key,
        label: meta.label,
        shortLabel: meta.shortLabel,
        applicable: false,
        currentValue: null,
        currentText: '不适用',
        baseValue: null,
        baseText: null,
        deltaValue: null,
        deltaText: null,
        refStatus: 'not-applicable',
        validCount: 0,
        expectedCount: ref.expectedCount,
        peak: null,
        peakText: null,
        peakSummaryText: null,
        holders: [],
        allTied: false,
        canOpenHolders: false,
        ratio: null,
        exceedsPeak: false,
      };
    }

    const deltaValue = currentQ !== null && baseQ !== null ? normalizeZero(currentQ - baseQ) : null;
    const exceedsPeak = ref.status === 'ready' && ref.peak !== null && currentQ !== null && currentQ > ref.peak;
    let ratio: number | null = null;
    if (ref.status === 'ready' && ref.peak !== null && ref.peak > 0 && currentRaw !== null && currentRaw >= 0 && currentQ !== null && !exceedsPeak) {
      ratio = currentQ === 0 ? 0 : currentQ / ref.peak;
    }

    const canOpenHolders =
      (ref.status === 'ready' || ref.status === 'signed-only' || ref.status === 'zero-peak' || ref.status === 'partial') && ref.holders.length > 0;

    return {
      key,
      label: meta.label,
      shortLabel: meta.shortLabel,
      applicable: true,
      currentValue: currentQ,
      currentText: currentQ === null ? '数据待核' : formatBuildingPeakAxis(key, currentQ),
      baseValue: baseQ,
      baseText: baseQ === null ? null : formatBuildingPeakAxis(key, baseQ),
      deltaValue,
      deltaText: formatDeltaText(key, deltaValue),
      refStatus: ref.status,
      validCount: ref.validCount,
      expectedCount: ref.expectedCount,
      peak: ref.peak,
      peakText: ref.peakText,
      peakSummaryText: buildPeakSummaryText(ref.status, ref.peakText, ref.holders, ref.allTied),
      holders: ref.holders,
      allTied: ref.allTied,
      canOpenHolders,
      ratio,
      exceedsPeak,
    };
  });

  const coords: (readonly [number, number] | null)[] = cells.map((cell, index) => {
    if (cell.ratio === null) return null;
    return pointOnAxis(index, cell.ratio * RADIUS);
  });

  const vertices: BuildingPeakRadarVertex[] = cells.map((cell, index) => {
    const [axisX, axisY] = pointOnAxis(index, RADIUS);
    const [labelX, labelY] = pointOnAxis(index, LABEL_RADIUS);
    const pt = coords[index];
    return {
      key: cell.key,
      label: cell.label,
      shortLabel: cell.shortLabel,
      index,
      x: pt ? pt[0] : CX,
      y: pt ? pt[1] : CY,
      axisX,
      axisY,
      labelX,
      labelY,
      plottable: pt !== null,
      ratio: cell.ratio,
    };
  });

  const plottableCount = vertices.filter((v) => v.plottable).length;
  const canRenderPolygon = !isSingleCiv && !treesPending && !treesError && !!peakModel && plottableCount >= 3;
  const allSevenPlottable = canRenderPolygon && plottableCount === 7;
  const shouldFillArea = allSevenPlottable && vertices.some((v) => v.ratio !== null && v.ratio > 0);
  const currentSegments = canRenderPolygon ? buildBuildingRingRadarSegments(coords) : [];

  const geometry: BuildingPeakRadarGeometry = {
    viewBox: '0 0 260 240',
    cx: CX,
    cy: CY,
    radius: RADIUS,
    plottableCount,
    canRenderPolygon,
    allSevenPlottable,
    shouldFillArea,
    currentSegments,
    referenceOuterPath: polygonPath(RADIUS),
    gridRingPaths: [polygonPath(RADIUS * 0.25), polygonPath(RADIUS * 0.5), polygonPath(RADIUS * 0.75)],
    vertices,
  };

  const extraStats: BuildingPeakExtraStat[] = [];
  if (building.pop > 0) {
    extraStats.push({
      key: 'pop',
      label: '提供人口 · 基础',
      valueText: String(building.pop),
      anchorId: 'pop',
    });
  }
  if (hasAtk) {
    const isDock = building.id === ORDINARY_DOCK_ID;
    extraStats.push({
      key: 'rof',
      label: isDock ? '攻击间隔 · 目录' : '攻击间隔 · 当前',
      valueText: Number.isFinite(currentStats.rof) ? `${fmtTrim(currentStats.rof, 2)} 秒` : '—',
    });
    extraStats.push({
      key: 'minr',
      label: isDock ? '最小射程 · 目录' : '最小射程 · 当前',
      valueText: Number.isFinite(currentStats.minr) ? fmtTrim(currentStats.minr, 2) : '—',
    });
  }

  const losCell = cells.find((c) => c.key === 'los');
  let losNotice: string | null = null;
  if (!isSingleCiv && peakModel && losCell) {
    if (losCell.refStatus === 'partial') losNotice = '部分视野数据待核，暂不绘制该轴。';
    else if (losCell.refStatus === 'single-sample') losNotice = '视野仅 1 家有记录，不作排名。';
    else if (losCell.refStatus === 'missing-data') losNotice = '帝王视野数据待核，暂不绘制该轴。';
  }

  const defaultCheckAxis = cells.find((c) => c.key === 'hp' && c.canOpenHolders)?.key ?? cells.find((c) => c.canOpenHolders)?.key ?? null;

  return {
    mode: isSingleCiv ? 'single-civ' : 'multi-civ',
    cells,
    geometry,
    extraStats,
    dockNote: building.id === ORDINARY_DOCK_ID ? '普通船坞的目录记录为攻击 3、射程 6，不代表能够开火。' : null,
    singleCivNote: isSingleCiv ? `仅${singleOwnerZh ?? '单一文明'}可建，不作跨文明对照` : null,
    losNotice,
    hasGap: !isSingleCiv && plottableCount < 7,
    defaultCheckAxis,
  };
}
