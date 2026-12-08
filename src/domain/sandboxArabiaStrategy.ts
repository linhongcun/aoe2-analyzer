/**
 * 沙盘阿拉伯半岛 1v1 策略纯领域聚合（issue 1989，零 React 依赖）。
 * 严禁导入 mapAnalysis.ts barrel、relicIncome、mapArenaTactics、construction 或 siege，
 * 保证阿拉伯策略懒包与折叠摘要对圣物/竞技场分包零静态依赖。
 */
import { civByEn, type Core } from '../data';
import { availableUnitAge, hasLitTreeNode, treeNodeEarliestAge } from './availabilityAge';
import { extractMapGoldRelocateDefaults } from './buildHarassment';
import type { HarassmentMapGoldDefaults } from './buildHarassmentTypes';
import { buildPureMapModelHref } from './buildMapEnv';
import { calculateTravelTime, createMapAnalysisContext } from './mapAnalysisTravel';
import type { MapAnalysisContext, TravelTimeResult } from './mapAnalysisTypes';
import { resolveMapCalibrationSummary, type MapCalibrationSummary } from './mapCalibrationSummary';
import { formatMapTiles1 } from './mapMetricFormat';
import { resolveStartingScoutUnitId } from './mapModel';
import type { DistanceMetric, DistanceTier, MapPhysicalModel, TileRange, UnknownDistanceMetric } from './mapModelTypes';
import type { Trees, Unit } from './types';

export type SandboxStrategyAge = 2 | 3 | 4;

interface ArabiaTravelUnitRow {
  readonly kind: 'scout' | 'archer' | 'knight' | 'villager';
  readonly unitId: number;
  readonly unit: Unit | null;
  readonly unitName: string;
  readonly speed: number | null;
  readonly travel: TravelTimeResult;
}

interface ArabiaHiddenUnitNote {
  readonly kind: 'archer' | 'knight';
  readonly unitId: number;
  readonly reasonZh: string;
}

interface ArabiaGoldRelocateSummary {
  readonly defaults: HarassmentMapGoldDefaults | undefined;
  readonly mainToSecondaryRange: TileRange | null;
  readonly mainToSecondaryTiles: number | null;
  readonly secondaryToTcTiles: number | null;
  readonly villagerTravel: TravelTimeResult;
}

interface SandboxArabiaStrategyModel {
  readonly civ: string;
  readonly civZh: string;
  readonly isGeneric: boolean;
  readonly tier: DistanceTier;
  readonly age: SandboxStrategyAge;
  readonly calibration: MapCalibrationSummary;
  readonly physicalHref: string;
  readonly tcDistanceRange: TileRange | null;
  readonly tcDistanceTiles: number | null;
  readonly scoutUnitId: number;
  readonly scoutUnit: Unit | null;
  readonly scoutUnitName: string;
  readonly scoutHero: ArabiaTravelUnitRow;
  readonly unitRows: readonly ArabiaTravelUnitRow[];
  readonly hiddenUnits: readonly ArabiaHiddenUnitNote[];
  readonly darkScoutSpeed: number | null;
  readonly darkScoutTravel: TravelTimeResult;
  readonly goldRelocate: ArabiaGoldRelocateSummary;
  readonly straightLineNoticeZh: string;
}

interface SandboxArabiaStrategyInput {
  readonly model: MapPhysicalModel;
  readonly core: Core;
  readonly trees: Trees;
  readonly civ: string;
  readonly tier: DistanceTier;
  readonly age: SandboxStrategyAge;
  readonly analysisCtx?: Readonly<Required<MapAnalysisContext>>;
}

const UNKNOWN_DISTANCE_FALLBACK: UnknownDistanceMetric = {
  status: 'unknown',
  range: null,
  unit: 'tiles',
  reason: '当前地图缺少该直线下界测距。',
  provenance: {
    kind: 'unknown',
    version: 'DE Update 188329',
    sourceRef: 'unmeasured:arabia:missing',
    unit: 'tiles',
    conditions: '1v1 开放图直线下界',
    summary: '当前地图缺少该直线下界测距。',
  },
};

function resolveUnitAvailability(
  unit: Unit | undefined,
  civ: string,
  civZh: string,
  isGeneric: boolean,
  age: SandboxStrategyAge,
  trees: Trees,
): { available: boolean; reasonZh: string | null } {
  if (!unit) return { available: false, reasonZh: '单位目录中未找到该兵种。' };
  if (isGeneric) {
    if (unit.age > age) {
      return {
        available: false,
        reasonZh: `当前参照封建时代，${unit.zh}须城堡时代解锁，暂不列示。`,
      };
    }
    return { available: true, reasonZh: null };
  }
  const hasTree = unit.civs.includes(civ) && hasLitTreeNode(trees, civ, 'u', unit.id);
  if (!hasTree) {
    return {
      available: false,
      reasonZh: `${civZh}科技树无${unit.zh}，已按本文明可用兵种过滤。`,
    };
  }
  const unlockAge = availableUnitAge(civ, unit.id, unit.age, treeNodeEarliestAge(trees, civ, 'u', unit.id));
  if (unlockAge > age) {
    return {
      available: false,
      reasonZh: `当前参照封建时代，${unit.zh}须城堡时代解锁，暂不列示。`,
    };
  }
  return { available: true, reasonZh: null };
}

export function buildSandboxArabiaStrategyModel(input: SandboxArabiaStrategyInput): SandboxArabiaStrategyModel {
  const { model, core, trees, tier, age } = input;
  const isGeneric = input.civ === 'Generic' || input.civ === '';
  const civ = isGeneric ? 'Generic' : input.civ;
  const civZh = isGeneric ? '通用文明' : (civByEn(civ)?.zh ?? civ);
  const analysisCtx = input.analysisCtx ?? createMapAnalysisContext(core, trees);

  const tcMetric: DistanceMetric = model.distances.ownTcToEnemyTcTiles ?? UNKNOWN_DISTANCE_FALLBACK;
  const tcDistanceRange = tcMetric.status === 'known' ? tcMetric.range : null;
  const tcDistanceTiles = tcDistanceRange ? tcDistanceRange[tier] : null;

  const scoutUnitId = resolveStartingScoutUnitId(civ, core) ?? 448;
  const scoutUnit = core.unitById[scoutUnitId] ?? null;
  const scoutUnitName = scoutUnit?.zh ?? '斥候骑兵';

  const makeRow = (kind: ArabiaTravelUnitRow['kind'], unitId: number): ArabiaTravelUnitRow => {
    const unit = core.unitById[unitId] ?? null;
    const travel = calculateTravelTime(analysisCtx, {
      mode: 'one_way',
      outbound: { unitId, civ, age, distance: tcMetric },
    });
    return {
      kind,
      unitId,
      unit,
      unitName: unit?.zh ?? `单位 ${unitId}`,
      speed: travel.outbound.effectiveSpeed,
      travel,
    };
  };

  const scoutHero = makeRow('scout', scoutUnitId);
  const unitRows: ArabiaTravelUnitRow[] = [scoutHero];
  const hiddenUnits: ArabiaHiddenUnitNote[] = [];

  for (const [kind, unitId] of [
    ['archer', 4],
    ['knight', 38],
  ] as const) {
    const check = resolveUnitAvailability(core.unitById[unitId], civ, civZh, isGeneric, age, trees);
    if (check.available) {
      unitRows.push(makeRow(kind, unitId));
    } else if (check.reasonZh) {
      hiddenUnits.push({ kind, unitId, reasonZh: check.reasonZh });
    }
  }
  unitRows.push(makeRow('villager', 83));

  const darkScoutTravel = calculateTravelTime(analysisCtx, {
    mode: 'one_way',
    outbound: { unitId: scoutUnitId, civ, age: 1, distance: tcMetric },
  });

  const relocMetric: DistanceMetric = model.distances.mainGoldToSecondaryGoldTiles ?? UNKNOWN_DISTANCE_FALLBACK;
  const secMetric: DistanceMetric = model.distances.secondaryGoldFromTcTiles ?? UNKNOWN_DISTANCE_FALLBACK;
  const defaults = extractMapGoldRelocateDefaults(model, tier);
  const mainToSecondaryRange = relocMetric.status === 'known' ? relocMetric.range : null;
  const mainToSecondaryTiles = defaults?.relocateWalkTiles ?? (mainToSecondaryRange ? mainToSecondaryRange[tier] : null);
  const secondaryToTcTiles = defaults?.secondaryGoldToTcTiles ?? (secMetric.status === 'known' ? secMetric.range[tier] : null);
  const villagerTravel = calculateTravelTime(analysisCtx, {
    mode: 'one_way',
    outbound: { unitId: 83, civ, age, distance: relocMetric },
  });

  const calibration = resolveMapCalibrationSummary(model);
  const straightLineNoticeZh = tcDistanceRange
    ? calibration.state === 'calibrated'
      ? `直线下界（${calibration.sampleMatchCount} 局 DE ${calibration.dataBuild} 排位实测 P10 / P50 / P90：${formatMapTiles1(tcDistanceRange.min)} / ${formatMapTiles1(tcDistanceRange.typical)} / ${formatMapTiles1(tcDistanceRange.max)} 格），不含树林、建筑、坡地与微操绕行；含绕行的 8 邻接可通行路径详见阿拉伯半岛物理模型页。`
      : calibration.sampleMatchCount > 0
        ? `直线下界（${calibration.sampleMatchCount} 局同版实测最小 / 中位 / 最大：${formatMapTiles1(tcDistanceRange.min)} / ${formatMapTiles1(tcDistanceRange.typical)} / ${formatMapTiles1(tcDistanceRange.max)} 格，未满 30 局校准门槛），不含树林、建筑、坡地与微操绕行。`
        : `直线下界（脚本参考区间：${formatMapTiles1(tcDistanceRange.min)} / ${formatMapTiles1(tcDistanceRange.typical)} / ${formatMapTiles1(tcDistanceRange.max)} 格），不含树林、建筑、坡地与微操绕行。`
    : '直线下界理论最快参考，不含树林、建筑、坡地与微操绕行。';

  return {
    civ,
    civZh,
    isGeneric,
    tier,
    age,
    calibration,
    physicalHref: buildPureMapModelHref(model.mapId, tier),
    tcDistanceRange,
    tcDistanceTiles,
    scoutUnitId,
    scoutUnit,
    scoutUnitName,
    scoutHero,
    unitRows,
    hiddenUnits,
    darkScoutSpeed: darkScoutTravel.outbound.effectiveSpeed,
    darkScoutTravel,
    goldRelocate: {
      defaults,
      mainToSecondaryRange,
      mainToSecondaryTiles,
      secondaryToTcTiles,
      villagerTravel,
    },
    straightLineNoticeZh,
  };
}
