/** 建筑详情七轴属性画像渲染视图与环形雷达几何生成纯函数（零 React / garrisonGeneral 依赖）。 */
import { buildingHasAttack } from './buildingDetailView';
import {
  BUILDING_PEAK_AXIS_META,
  BUILDING_PEAK_AXIS_ORDER,
  formatBuildingPeakAxis,
  quantizeBuildingPeakAxis,
  type BuildingImperialPeakModel,
  type BuildingPeakAxisKey,
  type BuildingPeakAxisRefStatus,
  type BuildingPeakHolder,
} from './buildingPeakScale';
import { GARRISON_HOST_SET } from './buildingCivRankMeta';
import { fmtTrim, normalizeZero } from './shared/formatNumbers';
import { buildGridRingPaths, buildRadarSegments, buildRegularPolygonPath, polarPoint } from './shared/radarGeometry';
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

export interface BuildBuildingPeakPortraitInput {
  readonly building: Building;
  readonly baseStats: StatSet;
  readonly currentStats: StatSet;
  readonly singleOwnerZh: string | null;
  readonly peakModel: BuildingImperialPeakModel | null;
  readonly treesPending: boolean;
  readonly treesError: boolean;
}

const CX = 130;
const CY = 120;
const RADIUS = 82;
const LABEL_RADIUS = 104;
const ORDINARY_DOCK_ID = 45;

/** 七轴环形扫描生成连续折线段：全 7 轴闭合带 Z；有缺口时自首缺口后顺时针扫 7 步，自然闭合 6→0 边，跳过长度 1 的孤立单顶点。 */
export function buildBuildingRingRadarSegments(coords: readonly (readonly [number, number] | null)[]): readonly BuildingPeakRadarSegment[] {
  return coords.length === 7 ? buildRadarSegments(coords) : [];
}

const readStatAxis = (stats: StatSet, key: BuildingPeakAxisKey): number | null => (Number.isFinite(stats[key]) ? stats[key] : null);

function formatDeltaText(key: BuildingPeakAxisKey, deltaValue: number | null): string | null {
  if (deltaValue === null || !Number.isFinite(deltaValue)) return null;
  const clean = normalizeZero(deltaValue);
  if (clean === 0) return '±0';
  return clean > 0 ? `+${formatBuildingPeakAxis(key, clean)}` : formatBuildingPeakAxis(key, clean);
}

function buildPeakSummaryText(
  status: BuildingPeakAxisRefStatus,
  peakText: string | null,
  holders: readonly BuildingPeakHolder[],
  allTied: boolean,
): string | null {
  if (status === 'not-applicable') return null;
  if (status === 'missing-data' || peakText === null) return '数据待核';
  if (status === 'single-sample') return holders[0] ? `仅 ${holders[0].civZh} ${peakText} · 不排名` : '数据待核';
  if (status === 'partial') return holders.length === 1 ? `已知最高 ${peakText} · ${holders[0]!.civZh}` : `已知最高 ${peakText} · ${holders.length} 家并列`;
  if (allTied) return `峰值 ${peakText} · 全部并列`;
  return holders.length === 1 ? `峰值 ${peakText} · ${holders[0]!.civZh}` : `峰值 ${peakText} · ${holders.length} 家并列`;
}

function makeCell(key: BuildingPeakAxisKey, expectedCount: number, overrides: Partial<BuildingPeakCellView> = {}): BuildingPeakCellView {
  const { label, shortLabel } = BUILDING_PEAK_AXIS_META[key];
  return {
    key,
    label,
    shortLabel,
    applicable: false,
    currentValue: null,
    currentText: '不适用',
    baseValue: null,
    baseText: null,
    deltaValue: null,
    deltaText: null,
    refStatus: 'not-applicable',
    validCount: 0,
    expectedCount,
    peak: null,
    peakText: null,
    peakSummaryText: null,
    holders: [],
    allTied: false,
    canOpenHolders: false,
    ratio: null,
    exceedsPeak: false,
    ...overrides,
  };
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
    const baseRaw = readStatAxis(baseStats, key);
    const currentRaw = readStatAxis(currentStats, key);
    const baseQ = baseRaw === null ? null : quantizeBuildingPeakAxis(key, baseRaw);
    const currentQ = currentRaw === null ? null : quantizeBuildingPeakAxis(key, currentRaw);
    const makeValueFields = () => {
      const deltaValue = currentQ !== null && baseQ !== null ? normalizeZero(currentQ - baseQ) : null;
      return {
        applicable: true,
        currentValue: currentQ,
        currentText: currentQ === null ? '数据待核' : formatBuildingPeakAxis(key, currentQ),
        baseValue: baseQ,
        baseText: baseQ === null ? null : formatBuildingPeakAxis(key, baseQ),
        deltaValue,
        deltaText: formatDeltaText(key, deltaValue),
      };
    };

    if (isSingleCiv) {
      const applicable = key === 'atk' || key === 'rng' ? hasAtk : key === 'gar' ? singleHasGar : true;
      return applicable
        ? makeCell(key, uniqueCivCount, { ...makeValueFields(), refStatus: 'single-civ', validCount: uniqueCivCount })
        : makeCell(key, uniqueCivCount);
    }

    const ref = peakModel?.axes[key] ?? null;
    if (!ref) {
      const applicable = key === 'atk' || key === 'rng' ? hasAtk && building.id !== ORDINARY_DOCK_ID : key === 'gar' ? singleHasGar : true;
      return applicable
        ? makeCell(key, uniqueCivCount, {
            ...makeValueFields(),
            refStatus: treesError ? 'error' : 'loading',
            peakSummaryText: treesError ? '未能读取' : '读取中…',
          })
        : makeCell(key, uniqueCivCount);
    }
    if (!ref.applicable) return makeCell(key, ref.expectedCount);

    const exceedsPeak = ref.status === 'ready' && ref.peak !== null && currentQ !== null && currentQ > ref.peak;
    const ratio =
      ref.status === 'ready' && ref.peak !== null && ref.peak > 0 && currentRaw !== null && currentRaw >= 0 && currentQ !== null && !exceedsPeak
        ? currentQ === 0
          ? 0
          : currentQ / ref.peak
        : null;
    const canOpenHolders =
      (ref.status === 'ready' || ref.status === 'signed-only' || ref.status === 'zero-peak' || ref.status === 'partial') && ref.holders.length > 0;

    return makeCell(key, ref.expectedCount, {
      ...makeValueFields(),
      refStatus: ref.status,
      validCount: ref.validCount,
      peak: ref.peak,
      peakText: ref.peakText,
      peakSummaryText: buildPeakSummaryText(ref.status, ref.peakText, ref.holders, ref.allTied),
      holders: ref.holders,
      allTied: ref.allTied,
      canOpenHolders,
      ratio,
      exceedsPeak,
    });
  });

  const coords = cells.map((cell, index) => (cell.ratio === null ? null : polarPoint(CX, CY, cell.ratio * RADIUS, index, 7)));
  const vertices: BuildingPeakRadarVertex[] = cells.map((cell, index) => {
    const [axisX, axisY] = polarPoint(CX, CY, RADIUS, index, 7);
    const [labelX, labelY] = polarPoint(CX, CY, LABEL_RADIUS, index, 7);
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
  const geometry: BuildingPeakRadarGeometry = {
    viewBox: '0 0 260 240',
    cx: CX,
    cy: CY,
    radius: RADIUS,
    plottableCount,
    canRenderPolygon,
    allSevenPlottable,
    shouldFillArea: allSevenPlottable && vertices.some((v) => v.ratio !== null && v.ratio > 0),
    currentSegments: canRenderPolygon ? buildBuildingRingRadarSegments(coords) : [],
    referenceOuterPath: buildRegularPolygonPath(CX, CY, RADIUS, 7),
    gridRingPaths: buildGridRingPaths(CX, CY, RADIUS, 7, [0.25, 0.5, 0.75]),
    vertices,
  };

  const extraStats: BuildingPeakExtraStat[] = [];
  if (building.pop > 0) extraStats.push({ key: 'pop', label: '提供人口 · 基础', valueText: String(building.pop), anchorId: 'pop' });
  if (hasAtk) {
    const scope = building.id === ORDINARY_DOCK_ID ? '目录' : '当前';
    extraStats.push(
      { key: 'rof', label: `攻击间隔 · ${scope}`, valueText: Number.isFinite(currentStats.rof) ? `${fmtTrim(currentStats.rof, 2)} 秒` : '—' },
      { key: 'minr', label: `最小射程 · ${scope}`, valueText: Number.isFinite(currentStats.minr) ? fmtTrim(currentStats.minr, 2) : '—' },
    );
  }

  const losStatus = !isSingleCiv && peakModel ? cells.find((c) => c.key === 'los')?.refStatus : undefined;
  const losNotice =
    losStatus === 'partial'
      ? '部分视野数据待核，暂不绘制该轴。'
      : losStatus === 'single-sample'
        ? '视野仅 1 家有记录，不作排名。'
        : losStatus === 'missing-data'
          ? '帝王视野数据待核，暂不绘制该轴。'
          : null;

  return {
    mode: isSingleCiv ? 'single-civ' : 'multi-civ',
    cells,
    geometry,
    extraStats,
    dockNote: building.id === ORDINARY_DOCK_ID ? '普通船坞的目录记录为攻击 3、射程 6，不代表能够开火。' : null,
    singleCivNote: isSingleCiv ? `仅${singleOwnerZh ?? '单一文明'}可建，不作跨文明对照` : null,
    losNotice,
    hasGap: !isSingleCiv && plottableCount < 7,
    defaultCheckAxis: cells.find((c) => c.key === 'hp' && c.canOpenHolders)?.key ?? cells.find((c) => c.canOpenHolders)?.key ?? null,
  };
}
