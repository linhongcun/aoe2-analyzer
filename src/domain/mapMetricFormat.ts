/** 全站地图与沙盘共享的数值精度格式器、双口径距离解析与角色分层切片工具（零 React / CORE / ECO）。 */
import type { MapCalibrationState } from './mapCalibrationSummary';
import type { DistanceMetric, DistanceQuantileSummary, DistanceTier, KnownDistanceMetric, MapBaseSiteDistanceKey, MapPhysicalModel, MapPlayerRole, Provenance, TileRange } from './mapModelTypes';
import { clamp, fmtFixed, normalizeZero, round2, roundTo } from './shared/formatNumbers';

export const formatMapTiles1 = (value: number): string => fmtFixed(value, 1);
export const formatMapTiles2 = (value: number): string => fmtFixed(value, 2);
export const formatMapInt = (value: number): string => normalizeZero(Math.round(value)).toLocaleString('zh-CN', { maximumFractionDigits: 0 });

/** 钳制 [0, 1]，输出 1 位小数百分比（如 38.9%）。 */
export const formatMapPercent = (ratio: number): string => `${roundTo(clamp(Number.isFinite(ratio) ? ratio : 0, 0, 1) * 100, 1).toFixed(1)}%`;

export const formatDetourDelta = (walkableTiles: number, straightTiles: number): string => `+${formatMapTiles1(Math.max(0, walkableTiles - straightTiles))} 格`;

export function formatDetourRatio(walkableTiles: number, straightTiles: number): string | null {
  if (!Number.isFinite(straightTiles) || straightTiles <= 0) return null;
  return `×${Math.max(1, walkableTiles / straightTiles).toFixed(2)}`;
}

export interface QuantileTierLabels {
  readonly groupLabel: string; readonly minShort: string; readonly typicalShort: string;
  readonly maxShort: string; readonly spanPrefix: string; readonly tierCode: Readonly<Record<DistanceTier, string>>;
}

const TIER_LABELS_BY_STATE: Readonly<Record<MapCalibrationState, QuantileTierLabels>> = {
  calibrated: { groupLabel: '多局分位档位', minShort: 'P10', typicalShort: 'P50', maxShort: 'P90', spanPrefix: 'P10–P90', tierCode: { min: 'P10', typical: 'P50', max: 'P90' } },
  small_sample: { groupLabel: '小样本实测档位（非 30+ 局分位）', minShort: '最小', typicalShort: '中位', maxShort: '最大', spanPrefix: '最小–最大', tierCode: { min: '最小', typical: '中位', max: '最大' } },
  rms_only: { groupLabel: 'RMS 脚本区间档位（0 局实测）', minShort: '下限', typicalShort: '中位', maxShort: '上限', spanPrefix: '下限–上限', tierCode: { min: '下限', typical: '中位', max: '上限' } },
};

export const getQuantileTierLabels = (state: MapCalibrationState): QuantileTierLabels => TIER_LABELS_BY_STATE[state];

export interface ResolvedDualDistance {
  readonly known: boolean; readonly metric: KnownDistanceMetric | null; readonly mode: 'walkable' | 'straight_only' | 'unknown';
  readonly primaryRange: TileRange | null; readonly primaryQuantiles: DistanceQuantileSummary | null;
  readonly straightRange: TileRange | null; readonly straightQuantiles: DistanceQuantileSummary | null;
  readonly detourQuantiles: DistanceQuantileSummary | null; readonly extremeMinMax: readonly [number, number] | null;
}

const UNKNOWN_DUAL_DISTANCE: ResolvedDualDistance = Object.freeze({
  known: false, metric: null, mode: 'unknown', primaryRange: null, primaryQuantiles: null,
  straightRange: null, straightQuantiles: null, detourQuantiles: null, extremeMinMax: null,
});

export function resolveDualDistance(metric: DistanceMetric | undefined): ResolvedDualDistance {
  if (!metric || metric.status !== 'known') return UNKNOWN_DUAL_DISTANCE;
  const straightRange = metric.range, straightQuantiles = metric.samples?.quantiles ?? null, wc = metric.walkableCompanion;
  const primaryRange = wc ? wc.range : straightRange;
  const primaryQuantiles = wc ? (wc.quantiles ?? null) : straightQuantiles;
  return {
    known: true, metric, mode: wc ? 'walkable' : 'straight_only', primaryRange, primaryQuantiles,
    straightRange, straightQuantiles, detourQuantiles: wc?.detourRatio ?? metric.detourRatio ?? null,
    extremeMinMax: primaryQuantiles ? [primaryQuantiles.min, primaryQuantiles.max] : null,
  };
}

/** 将 enclosureProfile 的 WallExt 分位无损转为内缘净距 KnownDistanceMetric。 */
export function wallExtQuantilesToClearanceMetric(wallExt: DistanceQuantileSummary, wallThicknessTiles: number, provenance: Provenance): KnownDistanceMetric {
  const clampInner = (val: number) => round2(Math.max(0, val - wallThicknessTiles));
  const quantiles: DistanceQuantileSummary = {
    min: clampInner(wallExt.min), p10: clampInner(wallExt.p10), p50: clampInner(wallExt.p50),
    p90: clampInner(wallExt.p90), max: clampInner(wallExt.max),
  };
  return { status: 'known', range: { min: quantiles.p10, typical: quantiles.p50, max: quantiles.p90 }, unit: 'tiles', measurementBasis: 'straight_line_lower_bound', provenance };
}

export const resolveRoleSiteMetric = (model: MapPhysicalModel, role: MapPlayerRole, key: MapBaseSiteDistanceKey): DistanceMetric | undefined =>
  model.roleSiteDistances?.[role]?.[key] ?? model.distances[key];

export const resolveRoleProfileSlice = <TBase, TSlice>(
  profile: (TBase & { readonly roleBreakdown?: Partial<Record<MapPlayerRole, TSlice>> }) | undefined, role: MapPlayerRole,
): TSlice | null => profile?.roleBreakdown?.[role] ?? null;
