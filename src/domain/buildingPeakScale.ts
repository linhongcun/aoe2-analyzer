/** 建筑详情七轴帝王满科技峰值聚合纯引擎（零 React / core.ts / garrisonGeneral 依赖）。 */
import { buildBuildingCivRankBase, buildingRankCategory, type BuildingCivRankContext, type BuildingCivRankRow, type BuildingRankBase } from './buildingCivRank';
import { GARRISON_HOST_SET, quantizeBuildingRankMetric } from './buildingCivRankMeta';
import { formatHp } from './hpFormat';
import { civZhOf, fmtTrim, MINUS, normalizeZero } from './shared/formatNumbers';
import type { Building, Trees } from './types';

export { normalizeZero };
export type BuildingPeakAxisKey = 'hp' | 'ma' | 'pa' | 'atk' | 'rng' | 'gar' | 'los';
export const BUILDING_PEAK_AXIS_ORDER: readonly BuildingPeakAxisKey[] = ['hp', 'ma', 'pa', 'atk', 'rng', 'gar', 'los'] as const;

export interface BuildingPeakAxisMeta {
  readonly key: BuildingPeakAxisKey;
  readonly label: string;
  readonly shortLabel: string;
}

export const BUILDING_PEAK_AXIS_META: Readonly<Record<BuildingPeakAxisKey, BuildingPeakAxisMeta>> = {
  hp: { key: 'hp', label: '生命值', shortLabel: '生命' },
  ma: { key: 'ma', label: '近战护甲', shortLabel: '近甲' },
  pa: { key: 'pa', label: '穿刺护甲', shortLabel: '穿甲' },
  atk: { key: 'atk', label: '攻击力', shortLabel: '攻击' },
  rng: { key: 'rng', label: '射程', shortLabel: '射程' },
  gar: { key: 'gar', label: '驻扎容量', shortLabel: '驻扎' },
  los: { key: 'los', label: '视野', shortLabel: '视野' },
};

export interface BuildingPeakHolder {
  readonly civ: string;
  readonly civZh: string;
  readonly value: number;
  readonly quantized: number;
}
export type BuildingPeakAxisRefStatus = 'ready' | 'signed-only' | 'zero-peak' | 'partial' | 'single-sample' | 'missing-data' | 'not-applicable';

export interface BuildingPeakAxisRef {
  readonly key: BuildingPeakAxisKey;
  readonly applicable: boolean;
  readonly status: BuildingPeakAxisRefStatus;
  readonly expectedCount: number;
  readonly validCount: number;
  readonly peak: number | null;
  readonly peakText: string | null;
  readonly minRaw: number | null;
  readonly holders: readonly BuildingPeakHolder[];
  readonly allTied: boolean;
}

export interface BuildingImperialPeakModel {
  readonly buildingId: number;
  readonly mode: 'multi-civ' | 'single-civ';
  readonly expectedCount: number;
  readonly axes: Readonly<Record<BuildingPeakAxisKey, BuildingPeakAxisRef>>;
}

export type BuildingPeakOverrides = Partial<Record<BuildingPeakAxisKey, ReadonlyMap<string, number | null>>>;

export function quantizeBuildingPeakAxis(key: BuildingPeakAxisKey, value: number): number | null {
  if (!Number.isFinite(value)) return null;
  if (key === 'ma' || key === 'pa' || key === 'gar') return normalizeZero(Math.round(value));
  const abs = Math.abs(value);
  const parsed = Number(key === 'hp' ? formatHp(abs) : fmtTrim(abs, 2));
  return Number.isFinite(parsed) ? normalizeZero(value < 0 ? -parsed : parsed) : null;
}

export function formatBuildingPeakAxis(key: BuildingPeakAxisKey, value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  const quantized = quantizeBuildingPeakAxis(key, value);
  if (quantized === null) return '—';
  const sign = quantized < 0 ? MINUS : '';
  const abs = Math.abs(quantized);
  if (key === 'hp') return `${sign}${formatHp(abs)}`;
  if (key === 'ma' || key === 'pa' || key === 'gar') return `${sign}${Math.round(abs)}`;
  return `${sign}${fmtTrim(abs, 2)}`;
}

const stableRowComparator = (a: BuildingCivRankRow, b: BuildingCivRankRow): number =>
  quantizeBuildingRankMetric('hp', b.hp) - quantizeBuildingRankMetric('hp', a.hp) ||
  quantizeBuildingRankMetric('totalCost', a.totalCost) - quantizeBuildingRankMetric('totalCost', b.totalCost) ||
  a.civ.localeCompare(b.civ);

const emptyAxisRef = (key: BuildingPeakAxisKey, expectedCount: number, applicable = false): BuildingPeakAxisRef => ({
  key,
  applicable,
  status: applicable ? 'missing-data' : 'not-applicable',
  expectedCount,
  validCount: 0,
  peak: null,
  peakText: null,
  minRaw: null,
  holders: [],
  allTied: false,
});

export function buildBuildingImperialPeakModel(
  building: Building,
  imperialBase: BuildingRankBase,
  overrides?: BuildingPeakOverrides,
): BuildingImperialPeakModel {
  const uniqueCivs = [...new Set(building.civs)];
  if (uniqueCivs.length < 2) {
    const axes = Object.fromEntries(BUILDING_PEAK_AXIS_ORDER.map((k) => [k, emptyAxisRef(k, uniqueCivs.length)])) as Record<
      BuildingPeakAxisKey,
      BuildingPeakAxisRef
    >;
    return { buildingId: building.id, mode: 'single-civ', expectedCount: uniqueCivs.length, axes };
  }

  const orderedRows = imperialBase.entries.map((entry) => entry.row).sort(stableRowComparator);
  const expectedCount = orderedRows.length;
  const category = buildingRankCategory(building);

  const readRaw = (row: BuildingCivRankRow, key: BuildingPeakAxisKey): number | null => {
    const overrideMap = overrides?.[key];
    const value = overrideMap?.has(row.civ) ? overrideMap.get(row.civ) : row.rawMetrics[key];
    return value !== null && value !== undefined && Number.isFinite(value) ? value : null;
  };

  const anyValidGarPositive = orderedRows.some((row) => (readRaw(row, 'gar') ?? 0) > 0);
  const isAxisApplicable = (key: BuildingPeakAxisKey): boolean =>
    key === 'atk' || key === 'rng'
      ? category === 'A' || category === 'B'
      : key === 'gar'
        ? building.gar > 0 || GARRISON_HOST_SET.has(building.id) || anyValidGarPositive
        : true;

  const axes = {} as Record<BuildingPeakAxisKey, BuildingPeakAxisRef>;
  for (const key of BUILDING_PEAK_AXIS_ORDER) {
    if (!isAxisApplicable(key)) {
      axes[key] = emptyAxisRef(key, expectedCount);
      continue;
    }

    const samples: BuildingPeakHolder[] = [];
    for (const row of orderedRows) {
      const value = readRaw(row, key);
      const quantized = value === null ? null : quantizeBuildingPeakAxis(key, value);
      if (value === null || quantized === null) continue;
      samples.push({ civ: row.civ, civZh: row.civZh || civZhOf(row.civ), value, quantized });
    }
    if (!samples.length) {
      axes[key] = emptyAxisRef(key, expectedCount, true);
      continue;
    }

    let minRaw = samples[0]!.value;
    let peak = samples[0]!.quantized;
    for (const s of samples) {
      if (s.value < minRaw) minRaw = s.value;
      if (s.quantized > peak) peak = s.quantized;
    }

    const holders = samples.filter((s) => s.quantized === peak);
    const validCount = samples.length;
    const status: BuildingPeakAxisRefStatus =
      validCount === 1 ? 'single-sample' : validCount < expectedCount ? 'partial' : minRaw < 0 ? 'signed-only' : peak <= 0 ? 'zero-peak' : 'ready';

    axes[key] = {
      key,
      applicable: true,
      status,
      expectedCount,
      validCount,
      peak,
      peakText: formatBuildingPeakAxis(key, peak),
      minRaw,
      holders,
      allTied: validCount >= 2 && holders.length === validCount,
    };
  }

  return { buildingId: building.id, mode: 'multi-civ', expectedCount, axes };
}

export interface BuildingImperialPeakCacheEntry {
  readonly imperialBase: BuildingRankBase;
  readonly peakModel: BuildingImperialPeakModel;
}

const imperialPeakCache = new WeakMap<Trees, WeakMap<Building, BuildingImperialPeakCacheEntry>>();

export function getCachedBuildingImperialPeak(ctx: BuildingCivRankContext, building: Building): BuildingImperialPeakCacheEntry {
  const compute = (): BuildingImperialPeakCacheEntry => {
    const imperialBase = buildBuildingCivRankBase(ctx, building, 4, {});
    return { imperialBase, peakModel: buildBuildingImperialPeakModel(building, imperialBase) };
  };
  if (!Object.isFrozen(ctx.core.techs)) return compute();
  let byBuilding = imperialPeakCache.get(ctx.trees);
  if (!byBuilding) {
    byBuilding = new WeakMap();
    imperialPeakCache.set(ctx.trees, byBuilding);
  }
  const cached = byBuilding.get(building);
  if (cached) return cached;
  const entry = compute();
  byBuilding.set(building, entry);
  return entry;
}
