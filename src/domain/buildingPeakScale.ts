/** 建筑详情七轴帝王满科技峰值聚合纯引擎（零 React / core.ts / garrisonGeneral 依赖）。 */
import { civByEn } from '../data';
import { buildBuildingCivRankBase, buildingRankCategory, type BuildingCivRankContext, type BuildingCivRankRow, type BuildingRankBase } from './buildingCivRank';
import { GARRISON_HOST_SET, quantizeBuildingRankMetric } from './buildingCivRankMeta';
import { fmtTrim } from './civRankShared';
import { formatHp } from './hpFormat';
import type { Building, Trees } from './types';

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

export function normalizeZero(value: number): number {
  return Object.is(value, -0) || value === 0 ? 0 : value;
}

export function quantizeBuildingPeakAxis(key: BuildingPeakAxisKey, value: number): number | null {
  if (!Number.isFinite(value)) return null;
  if (key === 'hp') {
    const abs = Math.abs(value);
    const parsed = Number(formatHp(abs));
    if (!Number.isFinite(parsed)) return null;
    return normalizeZero(value < 0 ? -parsed : parsed);
  }
  if (key === 'ma' || key === 'pa' || key === 'gar') {
    return normalizeZero(Math.round(value));
  }
  const abs = Math.abs(value);
  const parsed = Number(fmtTrim(abs, 2));
  if (!Number.isFinite(parsed)) return null;
  return normalizeZero(value < 0 ? -parsed : parsed);
}

export function formatBuildingPeakAxis(key: BuildingPeakAxisKey, value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  const quantized = quantizeBuildingPeakAxis(key, value);
  if (quantized === null) return '—';
  const sign = quantized < 0 ? '\u2212' : '';
  const abs = Math.abs(quantized);
  if (key === 'hp') return `${sign}${formatHp(abs)}`;
  if (key === 'ma' || key === 'pa' || key === 'gar') return `${sign}${Math.round(abs)}`;
  return `${sign}${fmtTrim(abs, 2)}`;
}

function stableRowComparator(a: BuildingCivRankRow, b: BuildingCivRankRow): number {
  const hpDiff = quantizeBuildingRankMetric('hp', b.hp) - quantizeBuildingRankMetric('hp', a.hp);
  if (hpDiff !== 0) return hpDiff;
  const costDiff = quantizeBuildingRankMetric('totalCost', a.totalCost) - quantizeBuildingRankMetric('totalCost', b.totalCost);
  if (costDiff !== 0) return costDiff;
  return a.civ.localeCompare(b.civ);
}

function emptyAxisRef(key: BuildingPeakAxisKey, expectedCount: number): BuildingPeakAxisRef {
  return {
    key,
    applicable: false,
    status: 'not-applicable',
    expectedCount,
    validCount: 0,
    peak: null,
    peakText: null,
    minRaw: null,
    holders: [],
    allTied: false,
  };
}

export function buildBuildingImperialPeakModel(
  building: Building,
  imperialBase: BuildingRankBase,
  overrides?: BuildingPeakOverrides,
): BuildingImperialPeakModel {
  const uniqueCivs = [...new Set(building.civs)];
  if (uniqueCivs.length < 2) {
    const axes = Object.fromEntries(BUILDING_PEAK_AXIS_ORDER.map((key) => [key, emptyAxisRef(key, uniqueCivs.length)])) as Record<
      BuildingPeakAxisKey,
      BuildingPeakAxisRef
    >;
    return {
      buildingId: building.id,
      mode: 'single-civ',
      expectedCount: uniqueCivs.length,
      axes,
    };
  }

  const orderedRows = imperialBase.entries.map((entry) => entry.row).sort(stableRowComparator);
  const expectedCount = orderedRows.length;
  const category = buildingRankCategory(building);

  const readRaw = (row: BuildingCivRankRow, key: BuildingPeakAxisKey): number | null => {
    const overrideMap = overrides?.[key];
    if (overrideMap && overrideMap.has(row.civ)) {
      const value = overrideMap.get(row.civ);
      return value !== null && value !== undefined && Number.isFinite(value) ? value : null;
    }
    const raw = row.rawMetrics[key];
    return raw !== null && raw !== undefined && Number.isFinite(raw) ? raw : null;
  };

  const anyValidGarPositive = orderedRows.some((row) => {
    const raw = readRaw(row, 'gar');
    return raw !== null && raw > 0;
  });

  const isAxisApplicable = (key: BuildingPeakAxisKey): boolean => {
    if (key === 'atk' || key === 'rng') return category === 'A' || category === 'B';
    if (key === 'gar') return building.gar > 0 || GARRISON_HOST_SET.has(building.id) || anyValidGarPositive;
    return true;
  };

  const axes = {} as Record<BuildingPeakAxisKey, BuildingPeakAxisRef>;

  for (const key of BUILDING_PEAK_AXIS_ORDER) {
    const applicable = isAxisApplicable(key);
    if (!applicable) {
      axes[key] = emptyAxisRef(key, expectedCount);
      continue;
    }

    const samples: { civ: string; civZh: string; raw: number; quantized: number }[] = [];
    for (const row of orderedRows) {
      const raw = readRaw(row, key);
      if (raw === null) continue;
      const quantized = quantizeBuildingPeakAxis(key, raw);
      if (quantized === null) continue;
      samples.push({
        civ: row.civ,
        civZh: row.civZh || civByEn(row.civ)?.zh || row.civ,
        raw,
        quantized,
      });
    }

    const validCount = samples.length;
    if (validCount === 0) {
      axes[key] = {
        key,
        applicable: true,
        status: 'missing-data',
        expectedCount,
        validCount: 0,
        peak: null,
        peakText: null,
        minRaw: null,
        holders: [],
        allTied: false,
      };
      continue;
    }

    let minRaw = samples[0]!.raw;
    let peak = samples[0]!.quantized;
    for (const sample of samples) {
      if (sample.raw < minRaw) minRaw = sample.raw;
      if (sample.quantized > peak) peak = sample.quantized;
    }

    const holders: BuildingPeakHolder[] = samples
      .filter((sample) => sample.quantized === peak)
      .map((sample) => ({
        civ: sample.civ,
        civZh: sample.civZh,
        value: sample.raw,
        quantized: sample.quantized,
      }));

    let status: BuildingPeakAxisRefStatus;
    if (validCount === 1) status = 'single-sample';
    else if (validCount < expectedCount) status = 'partial';
    else if (minRaw < 0) status = 'signed-only';
    else if (peak <= 0) status = 'zero-peak';
    else status = 'ready';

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

  return {
    buildingId: building.id,
    mode: 'multi-civ',
    expectedCount,
    axes,
  };
}

export interface BuildingImperialPeakCacheEntry {
  readonly imperialBase: BuildingRankBase;
  readonly peakModel: BuildingImperialPeakModel;
}

const imperialPeakCache = new WeakMap<Trees, WeakMap<Building, BuildingImperialPeakCacheEntry>>();

export function getCachedBuildingImperialPeak(ctx: BuildingCivRankContext, building: Building): BuildingImperialPeakCacheEntry {
  if (Object.isFrozen(ctx.core.techs)) {
    let byBuilding = imperialPeakCache.get(ctx.trees);
    if (!byBuilding) {
      byBuilding = new WeakMap();
      imperialPeakCache.set(ctx.trees, byBuilding);
    }
    const cached = byBuilding.get(building);
    if (cached) return cached;
    const imperialBase = buildBuildingCivRankBase(ctx, building, 4, {});
    const peakModel = buildBuildingImperialPeakModel(building, imperialBase);
    const entry: BuildingImperialPeakCacheEntry = { imperialBase, peakModel };
    byBuilding.set(building, entry);
    return entry;
  }
  const imperialBase = buildBuildingCivRankBase(ctx, building, 4, {});
  const peakModel = buildBuildingImperialPeakModel(building, imperialBase);
  return { imperialBase, peakModel };
}
