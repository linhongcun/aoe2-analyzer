/**
 * 全站地图与沙盘共享的数值精度格式器、双口径距离解析与角色分层切片工具（Issue 1995）。
 * 100% 纯领域模块：零 React、零 CORE、零 ECO、零运行时数据导入。
 */
import type { MapCalibrationState } from './mapCalibrationSummary';
import type {
  DistanceMetric,
  DistanceQuantileSummary,
  DistanceTier,
  KnownDistanceMetric,
  MapBaseSiteDistanceKey,
  MapPhysicalModel,
  MapPlayerRole,
  Provenance,
  TileRange,
} from './mapModelTypes';

function normalizeZero(value: number): number {
  return Object.is(value, -0) ? 0 : value;
}

/** 固定 1 位小数（主卡、2D 拓扑标尺/KPI、基地实测表、Layer 1 口径表统一使用）。 */
export function formatMapTiles1(value: number): string {
  const rounded = normalizeZero(Math.round(value * 10) / 10);
  return rounded.toFixed(1);
}

/** 固定 2 位小数（Layer 2 单局原始录像明细专用）。 */
export function formatMapTiles2(value: number): string {
  const rounded = normalizeZero(Math.round(value * 100) / 100);
  return rounded.toFixed(2);
}

/** 固定整数（墙半径、墙厚、树格数、局数等脚本或计数项）。 */
export function formatMapInt(value: number): string {
  const rounded = normalizeZero(Math.round(value));
  return rounded.toLocaleString('zh-CN', { maximumFractionDigits: 0 });
}

/** 钳制 [0, 1]，输出 1 位小数百分比（如 38.9%）。 */
export function formatMapPercent(ratio: number): string {
  const clamped = Math.min(1, Math.max(0, Number.isFinite(ratio) ? ratio : 0));
  const pct = normalizeZero(Math.round(clamped * 1000) / 10);
  return `${pct.toFixed(1)}%`;
}

/** 绕行增量格式化：+3.9 格。 */
export function formatDetourDelta(walkableTiles: number, straightTiles: number): string {
  const delta = Math.max(0, walkableTiles - straightTiles);
  return `+${formatMapTiles1(delta)} 格`;
}

/** 绕行倍率格式化：×1.10（直线下界非正时返回 null）。 */
export function formatDetourRatio(walkableTiles: number, straightTiles: number): string | null {
  if (!Number.isFinite(straightTiles) || straightTiles <= 0) return null;
  const ratio = Math.max(1, walkableTiles / straightTiles);
  return `×${ratio.toFixed(2)}`;
}

export interface QuantileTierLabels {
  /** '多局分位档位' | '小样本实测档位（非 30+ 局分位）' | 'RMS 脚本区间档位（0 局实测）' */
  readonly groupLabel: string;
  readonly minShort: string;
  readonly typicalShort: string;
  readonly maxShort: string;
  readonly spanPrefix: string;
  readonly tierCode: Readonly<Record<DistanceTier, string>>;
}

const TIER_LABELS_BY_STATE: Readonly<Record<MapCalibrationState, QuantileTierLabels>> = {
  calibrated: {
    groupLabel: '多局分位档位',
    minShort: 'P10',
    typicalShort: 'P50',
    maxShort: 'P90',
    spanPrefix: 'P10–P90',
    tierCode: { min: 'P10', typical: 'P50', max: 'P90' },
  },
  small_sample: {
    groupLabel: '小样本实测档位（非 30+ 局分位）',
    minShort: '最小',
    typicalShort: '中位',
    maxShort: '最大',
    spanPrefix: '最小–最大',
    tierCode: { min: '最小', typical: '中位', max: '最大' },
  },
  rms_only: {
    groupLabel: 'RMS 脚本区间档位（0 局实测）',
    minShort: '下限',
    typicalShort: '中位',
    maxShort: '上限',
    spanPrefix: '下限–上限',
    tierCode: { min: '下限', typical: '中位', max: '上限' },
  },
};

export function getQuantileTierLabels(state: MapCalibrationState): QuantileTierLabels {
  return TIER_LABELS_BY_STATE[state];
}

export interface ResolvedDualDistance {
  readonly known: boolean;
  readonly metric: KnownDistanceMetric | null;
  readonly mode: 'walkable' | 'straight_only' | 'unknown';
  readonly primaryRange: TileRange | null;
  readonly primaryQuantiles: DistanceQuantileSummary | null;
  readonly straightRange: TileRange | null;
  readonly straightQuantiles: DistanceQuantileSummary | null;
  readonly detourQuantiles: DistanceQuantileSummary | null;
  readonly extremeMinMax: readonly [number, number] | null;
}

const UNKNOWN_DUAL_DISTANCE: ResolvedDualDistance = Object.freeze({
  known: false,
  metric: null,
  mode: 'unknown',
  primaryRange: null,
  primaryQuantiles: null,
  straightRange: null,
  straightQuantiles: null,
  detourQuantiles: null,
  extremeMinMax: null,
});

export function resolveDualDistance(metric: DistanceMetric | undefined): ResolvedDualDistance {
  if (!metric || metric.status !== 'known') return UNKNOWN_DUAL_DISTANCE;
  const straightRange = metric.range;
  const straightQuantiles = metric.samples?.quantiles ?? null;
  const wc = metric.walkableCompanion;
  if (wc) {
    const primaryQuantiles = wc.quantiles ?? null;
    const extremeMinMax: readonly [number, number] | null = primaryQuantiles ? [primaryQuantiles.min, primaryQuantiles.max] : null;
    return {
      known: true,
      metric,
      mode: 'walkable',
      primaryRange: wc.range,
      primaryQuantiles,
      straightRange,
      straightQuantiles,
      detourQuantiles: wc.detourRatio ?? metric.detourRatio ?? null,
      extremeMinMax,
    };
  }
  const extremeMinMax: readonly [number, number] | null = straightQuantiles ? [straightQuantiles.min, straightQuantiles.max] : null;
  return {
    known: true,
    metric,
    mode: 'straight_only',
    primaryRange: straightRange,
    primaryQuantiles: straightQuantiles,
    straightRange,
    straightQuantiles,
    detourQuantiles: metric.detourRatio ?? null,
    extremeMinMax,
  };
}

/** 将 enclosureProfile 的 WallExt 分位无损转为内缘净距 KnownDistanceMetric，供 1v1 面板复用 MapDualMetricReadout。 */
export function wallExtQuantilesToClearanceMetric(
  wallExt: DistanceQuantileSummary,
  wallThicknessTiles: number,
  provenance: Provenance,
): KnownDistanceMetric {
  const clampInner = (val: number): number => {
    const inner = Math.max(0, val - wallThicknessTiles);
    return normalizeZero(Math.round(inner * 100) / 100);
  };
  const quantiles: DistanceQuantileSummary = {
    min: clampInner(wallExt.min),
    p10: clampInner(wallExt.p10),
    p50: clampInner(wallExt.p50),
    p90: clampInner(wallExt.p90),
    max: clampInner(wallExt.max),
  };
  return {
    status: 'known',
    range: { min: quantiles.p10, typical: quantiles.p50, max: quantiles.p90 },
    unit: 'tiles',
    measurementBasis: 'straight_line_lower_bound',
    provenance,
  };
}

/** 优先读 model.roleSiteDistances?.[role]?.[key]，缺失时回退 model.distances[key]。 */
export function resolveRoleSiteMetric(
  model: MapPhysicalModel,
  role: MapPlayerRole,
  key: MapBaseSiteDistanceKey,
): DistanceMetric | undefined {
  const roleSlice = model.roleSiteDistances?.[role];
  if (roleSlice && roleSlice[key] !== undefined) return roleSlice[key];
  return model.distances[key];
}

/** 优先读 profile.roleBreakdown?.[role]，无角色切片时返回 null。 */
export function resolveRoleProfileSlice<TBase, TSlice>(
  profile: (TBase & { readonly roleBreakdown?: Partial<Record<MapPlayerRole, TSlice>> }) | undefined,
  role: MapPlayerRole,
): TSlice | null {
  return profile?.roleBreakdown?.[role] ?? null;
}
