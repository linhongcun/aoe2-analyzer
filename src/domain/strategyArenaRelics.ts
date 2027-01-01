/** 竞技场专题一「墙外圣物争夺」纯单方领域引擎（issue 2665 / issue 2681 统一出发时间线）。 */
import { type Core } from '../data';
import { availableUnitAge, hasLitTreeNode, treeNodeEarliestAge } from './availabilityAge';
import type { DistanceMetric, DistanceTier, MapMatchSize, MapPhysicalModel } from './mapModelTypes';
import { gatherModel } from './realCost';
import { calculateRelicIncome, type RelicCarrierKey, type RelicIncomeData } from './relicIncome';
import { quoteSimTechPrice } from './simResearchCost';
import {
  basePoolForSize,
  type ArenaRelicsState,
  type RelicCarrierUnitId,
  type RelicDistSlot,
  type RelicEscortSpec,
  type RelicMetricMode,
} from './strategyArenaRelicsRoute';
import {
  batchAccumulatedResource,
  buildRelicCarrierTrips,
  buildRelicPaybackResult,
  depositedCountAtTime,
  exactRelicPaybackSeconds,
  type RelicCarrierTripRow,
  type RelicPaybackResult,
} from './strategyArenaRelicsTimeline';
import type { StrategyAge } from './strategyRoute';
import type { Cost, Trees } from './types';
import { unitCost } from './unitCost';

export * from './strategyArenaRelicsRoute';
export * from './strategyArenaRelicsPatch';
export * from './strategyArenaRelicsTimeline';
export * from './strategyArenaRelicsBenchmarks';

export const WALL_INSIDE_GOLD_BASELINE = 8800;
export const STANDARD_GOLD_MINE_AMOUNT = 800;
const DEFAULT_GOLD_WALK_TILES = 3;
const DEFAULT_FARM_TILES = 0;

export function carrierKeyForUnitId(uid: RelicCarrierUnitId): RelicCarrierKey {
  if (uid === 775) return 'missionary';
  if (uid === 1811) return 'warriorPriest';
  return 'monk';
}

export function readRelicDistanceTiles(
  model: MapPhysicalModel | null,
  metric: RelicMetricMode,
  dist: RelicDistSlot,
  tier: DistanceTier,
): { tiles: number | null; basis: RelicMetricMode; raw: DistanceMetric | null } {
  if (!model) return { tiles: null, basis: metric, raw: null };
  const raw = dist === 'nearest'
    ? model.distances.ownGateToRelicNearestTiles
    : dist === 'median'
      ? model.distances.ownGateToRelicMedianTiles
      : model.distances.ownGateToRelicFarthestTiles;
  if (raw.status !== 'known') return { tiles: null, basis: metric, raw };
  if (metric === 'walk' && raw.walkableCompanion?.range) {
    return { tiles: raw.walkableCompanion.range[tier], basis: 'walk', raw };
  }
  return { tiles: raw.range[tier], basis: 'straight', raw };
}

export function computeCarrierSpeeds(
  relicData: RelicIncomeData,
  carrierUnitId: RelicCarrierUnitId,
  civ: string,
  age: StrategyAge,
  selectedTechIds: readonly number[],
): { emptySpeed: number; carryingSpeed: number; appliedTechIds: number[]; buildingId: number } {
  const key = carrierKeyForUnitId(carrierUnitId);
  const spec = relicData.carriers?.[key];
  const emptyBase = spec?.emptySpeed ?? (carrierUnitId === 775 ? 1.1 : carrierUnitId === 1811 ? 0.85 : 0.7);
  const carryBase = spec?.carryingSpeed ?? (carrierUnitId === 775 ? 0.9 : carrierUnitId === 1811 ? 0.85 : 0.7);
  const buildingId = spec?.effectiveTrainingBuildingByCiv[civ]
    ?? (carrierUnitId === 1811 || ((civ === 'Armenians' || civ === 'Georgians') && carrierUnitId === 125) ? 1806 : 104);
  const selected = new Set(selectedTechIds);
  const applied = new Set<number>();
  let emptyMul = 1;
  let carryMul = 1;
  if (carrierUnitId === 775 && selected.has(39)) { emptyMul *= 1.1; carryMul *= 1.1; applied.add(39); }
  if (carrierUnitId === 1811 && selected.has(215)) { emptyMul *= 1.1; carryMul *= 1.1; applied.add(215); }
  if (selected.has(252) && (carrierUnitId !== 775 || age >= 3)) {
    const fx = spec?.carryingSpeedEffects.find((e) => e.techId === 252)?.multiplier ?? 1.15;
    emptyMul *= fx;
    carryMul *= fx;
    applied.add(252);
  }
  if (civ === 'Slavs' && carrierUnitId === 125) {
    const fx = spec?.carryingSpeedEffects.find((e) => e.effectId === 566)?.multiplier ?? 1.2;
    emptyMul *= fx;
    carryMul *= fx;
  }
  return {
    emptySpeed: emptyBase * emptyMul,
    carryingSpeed: carryBase * carryMul,
    appliedTechIds: [...applied].sort((a, b) => a - b),
    buildingId,
  };
}

function addCost(target: Record<'Food' | 'Wood' | 'Gold' | 'Stone', number>, cost: Cost | null | undefined, qty = 1): void {
  if (!cost) return;
  for (const r of ['Food', 'Wood', 'Gold', 'Stone'] as const) {
    const v = cost[r];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) target[r] += v * qty;
  }
}

export function maxEcoTechsForGather(core: Core, trees: Trees, civ: string, kind: 'gold' | 'farm'): Set<number> {
  const candidates = kind === 'gold' ? [55, 182, 213, 249] : [14, 13, 12, 213, 249];
  return new Set(candidates.filter((id) => core.techById[id]?.civs.includes(civ) && hasLitTreeNode(trees, civ, 't', id)));
}

export interface BatchTimelineRow {
  readonly seconds: number;
  readonly oneDeposited: number;
  readonly twoDeposited: number;
  readonly oneGold: number;
  readonly twoGold: number;
  readonly deltaGold: number;
}

export interface CarrierInvestmentBreakdown {
  readonly buildingId: number;
  readonly buildingCost: Record<'Food' | 'Wood' | 'Gold' | 'Stone', number>;
  readonly carrierCost: Record<'Food' | 'Wood' | 'Gold' | 'Stone', number>;
  readonly techCost: Record<'Food' | 'Wood' | 'Gold' | 'Stone', number>;
  readonly escortCost: Record<'Food' | 'Wood' | 'Gold' | 'Stone', number>;
  readonly total: Record<'Food' | 'Wood' | 'Gold' | 'Stone', number>;
}

export interface BurgundianSideBonus {
  readonly foodPerMin: number;
  readonly totalFood: number | null;
  readonly farmRatePerMin: number;
  readonly farmersEq: number;
}

export interface RelicUnitCostEq {
  readonly unitId: number;
  readonly unitZh: string;
  readonly goldCost: number;
  readonly count: number;
}

export interface PaybackComparisonRow {
  readonly key: 'self-1' | 'self-2';
  readonly label: string;
  readonly investment: CarrierInvestmentBreakdown;
  readonly steadyPaybackMin: number | null;
  readonly endToEndPaybackMin: number | null;
  readonly payback: RelicPaybackResult;
}

export interface RelicSoloControlRef {
  readonly remainingRelics: number;
  readonly refGoldAtSelected: number;
  readonly netGoldDelta: number;
  readonly refRoundTripSec: number;
}

export interface RelicAtheismRefCard {
  readonly foodCost: number;
  readonly woodCost: number;
  readonly standardBeforePerMin: number;
  readonly standardAfterPerMin: number;
}

export interface RelicSideComputation {
  readonly civ: string;
  readonly wallRelics: number;
  readonly giftRelics: number;
  readonly totalRelics: number;
  readonly carrierUnitId: RelicCarrierUnitId;
  readonly carrierCount: 1 | 2;
  readonly emptySpeed: number;
  readonly carryingSpeed: number;
  readonly buildingId: number;
  readonly goldPerMin: number | null;
  readonly foodPerMin: number | null;
  readonly perRelicGoldPerMin: number | null;
  readonly perRelicFoodPerMin: number | null;
  readonly roundTripSec: number | null;
  readonly outboundSec: number | null;
  readonly returnSec: number | null;
  readonly lastDepositSec: number | null;
  readonly depositedCountAtSelected: number;
  readonly instantGoldPerMinAtSelected: number | null;
  readonly investment: CarrierInvestmentBreakdown;
  readonly payback: RelicPaybackResult;
  readonly steadyPaybackMin: number | null;
  readonly endToEndPaybackMin: number | null;
  readonly trips: readonly RelicCarrierTripRow[];
  readonly timeline: readonly BatchTimelineRow[];
  readonly endToEndAtSelectedGold: { readonly one: number; readonly two: number; readonly delta: number } | null;
  readonly lithuanianBonus: { readonly bonus: number; readonly cap: number } | null;
  readonly burgundianBonus: BurgundianSideBonus | null;
  readonly paused: boolean;
}

/** 分批交存精确分段累计产金 G(t)。 */
export function batchAccumulatedGold(
  obsSeconds: number, wallRelics: number, giftRelics: number, carriers: 1 | 2, roundTripSec: number, perRelicGoldPerMin: number,
): number {
  return batchAccumulatedResource(obsSeconds, wallRelics, giftRelics, carriers, roundTripSec, perRelicGoldPerMin);
}

/** 精确分段求逆：返回 G(t) >= targetGold 的首次秒数。 */
export function exactEndToEndPaybackSeconds(
  targetGold: number, wallRelics: number, giftRelics: number, carriers: 1 | 2, roundTripSec: number, perRelicGoldPerMin: number,
): number | null {
  return exactRelicPaybackSeconds(targetGold, wallRelics, giftRelics, carriers, roundTripSec, perRelicGoldPerMin);
}

function computeSelfSide(
  civ: string, wallRelics: number, giftRelics: number, carrierUnitId: RelicCarrierUnitId, carrierCount: 1 | 2,
  selectedTechIds: readonly number[], escort: RelicEscortSpec | null, grandTrunkRoad: boolean,
  age: StrategyAge, minutes: number, distTiles: number | null, core: Core, trees: Trees, relicData: RelicIncomeData,
): RelicSideComputation {
  const totalRelics = wallRelics + giftRelics;
  const spd = computeCarrierSpeeds(relicData, carrierUnitId, civ, age, selectedTechIds);
  const hasGtr = civ === 'Hindustanis' && age >= 3 && (grandTrunkRoad || selectedTechIds.includes(506));
  const rateRes = calculateRelicIncome(
    { civ, count: String(totalRelics), minutes: '1', target: '0', grandTrunkRoad: hasGtr, atheism: 'none' },
    relicData,
  );
  const single = calculateRelicIncome(
    { civ, count: '1', minutes: '1', target: '0', grandTrunkRoad: hasGtr, atheism: 'none' },
    relicData,
  );
  const paused = rateRes.status === 'paused';
  const goldPerMin = paused ? null : rateRes.resources.Gold.perMinute;
  const foodPerMin = paused ? null : rateRes.resources.Food.perMinute;
  const perRelicGoldPerMin = paused ? null : single.resources.Gold.perMinute;
  const perRelicFoodPerMin = paused ? null : single.resources.Food.perMinute;

  const outboundSec = distTiles !== null ? distTiles / spd.emptySpeed : null;
  const returnSec = distTiles !== null ? distTiles / spd.carryingSpeed : null;
  const roundTripSec = outboundSec !== null && returnSec !== null ? outboundSec + returnSec : null;
  const obsSec = minutes * 60;

  const bCost = { Food: 0, Wood: 0, Gold: 0, Stone: 0 };
  const cCost = { Food: 0, Wood: 0, Gold: 0, Stone: 0 };
  const tCost = { Food: 0, Wood: 0, Gold: 0, Stone: 0 };
  const eCost = { Food: 0, Wood: 0, Gold: 0, Stone: 0 };
  const bldg = core.buildingById[spd.buildingId];
  if (bldg) addCost(bCost, unitCost(bldg, civ, age, []).cost, 1);
  const selectedTechs = selectedTechIds
    .map((tid) => core.techById[tid])
    .filter((t): t is NonNullable<typeof t> => Boolean(t && t.civs.includes(civ) && hasLitTreeNode(trees, civ, 't', t.id)));
  const unit = core.unitById[carrierUnitId];
  if (unit) addCost(cCost, unitCost(unit, civ, age, selectedTechs).cost, carrierCount);

  const techIdsToPay = new Set(selectedTechIds);
  if (hasGtr) techIdsToPay.add(506);
  else techIdsToPay.delete(506);
  for (const tid of techIdsToPay) {
    const t = core.techById[tid];
    if (t && t.civs.includes(civ) && hasLitTreeNode(trees, civ, 't', tid)) {
      const q = quoteSimTechPrice(t, civ, age);
      if (q.cost !== null) addCost(tCost, q.cost, 1);
    }
  }
  if (escort) {
    const eu = core.unitById[escort.unitId];
    if (eu && eu.civs.includes(civ)) addCost(eCost, unitCost(eu, civ, age, []).cost, escort.qty);
  }
  const total = {
    Food: bCost.Food + cCost.Food + tCost.Food + eCost.Food,
    Wood: bCost.Wood + cCost.Wood + tCost.Wood + eCost.Wood,
    Gold: bCost.Gold + cCost.Gold + tCost.Gold + eCost.Gold,
    Stone: bCost.Stone + cCost.Stone + tCost.Stone + eCost.Stone,
  };

  const payback = buildRelicPaybackResult({
    obsSec, wallRelics, giftRelics, carriers: carrierCount, roundTripSec, perRelicGoldPerMin, investGold: total.Gold,
  });
  const steadyPaybackMin = totalRelics > 0 && goldPerMin !== null && goldPerMin > 0 && total.Gold > 0 ? total.Gold / goldPerMin : null;
  const endToEndPaybackMin = payback.paybackMin;

  const trips = buildRelicCarrierTrips(wallRelics, giftRelics, carrierCount, outboundSec, returnSec);
  const lastDepositSec = wallRelics > 0 && roundTripSec !== null ? Math.ceil(wallRelics / carrierCount) * roundTripSec : (giftRelics > 0 ? 0 : null);
  const depositedCountAtSelected = totalRelics <= 0 ? 0 : depositedCountAtTime(obsSec, wallRelics, giftRelics, carrierCount, roundTripSec);
  const instantGoldPerMinAtSelected = paused || perRelicGoldPerMin === null
    ? null
    : wallRelics > 0 && roundTripSec === null
      ? null
      : depositedCountAtSelected * perRelicGoldPerMin;

  const timeline: BatchTimelineRow[] = [];
  let endToEndAtSelectedGold: RelicSideComputation['endToEndAtSelectedGold'] = null;
  if (perRelicGoldPerMin !== null && (wallRelics === 0 || roundTripSec !== null)) {
    const rtSafe = roundTripSec ?? 0;
    if (roundTripSec !== null && wallRelics > 0) {
      for (let b = 1; b <= wallRelics; b += 1) {
        const s = b * roundTripSec;
        const oneDep = Math.min(wallRelics, b) + giftRelics;
        const twoDep = Math.min(wallRelics, b * 2) + giftRelics;
        const g1 = batchAccumulatedResource(s, wallRelics, giftRelics, 1, roundTripSec, perRelicGoldPerMin);
        const g2 = batchAccumulatedResource(s, wallRelics, giftRelics, 2, roundTripSec, perRelicGoldPerMin);
        timeline.push({ seconds: s, oneDeposited: oneDep, twoDeposited: twoDep, oneGold: g1, twoGold: g2, deltaGold: g2 - g1 });
      }
    }
    const g1Sel = batchAccumulatedResource(obsSec, wallRelics, giftRelics, 1, rtSafe, perRelicGoldPerMin);
    const g2Sel = batchAccumulatedResource(obsSec, wallRelics, giftRelics, 2, rtSafe, perRelicGoldPerMin);
    endToEndAtSelectedGold = { one: g1Sel, two: g2Sel, delta: g2Sel - g1Sel };
  }

  const lithuanianBonus = civ === 'Lithuanians' && rateRes.lithuanian
    ? { bonus: Math.min(4, totalRelics), cap: rateRes.lithuanian.cap }
    : null;

  // 修复勃艮第附产食物未走统一出发轴分段累计 Bug（issue 2681）。
  let burgundianBonus: BurgundianSideBonus | null = null;
  if (civ === 'Burgundians' && !paused && foodPerMin !== null && foodPerMin > 0 && perRelicFoodPerMin !== null) {
    const farmRatePerMin = gatherModel(4, 'Burgundians', {
      techIds: maxEcoTechsForGather(core, trees, 'Burgundians', 'farm'),
      farmTiles: DEFAULT_FARM_TILES,
    }).rate.farm * 60;
    const totalFood = wallRelics === 0 || roundTripSec !== null
      ? batchAccumulatedResource(obsSec, wallRelics, giftRelics, carrierCount, roundTripSec ?? 0, perRelicFoodPerMin)
      : null;
    burgundianBonus = {
      foodPerMin,
      totalFood,
      farmRatePerMin,
      farmersEq: farmRatePerMin > 0 ? foodPerMin / farmRatePerMin : 0,
    };
  }

  return {
    civ, wallRelics, giftRelics, totalRelics, carrierUnitId, carrierCount,
    emptySpeed: spd.emptySpeed, carryingSpeed: spd.carryingSpeed, buildingId: spd.buildingId,
    goldPerMin, foodPerMin, perRelicGoldPerMin, perRelicFoodPerMin,
    roundTripSec, outboundSec, returnSec, lastDepositSec, depositedCountAtSelected, instantGoldPerMinAtSelected,
    investment: { buildingId: spd.buildingId, buildingCost: bCost, carrierCost: cCost, techCost: tCost, escortCost: eCost, total },
    payback, steadyPaybackMin, endToEndPaybackMin, trips, timeline, endToEndAtSelectedGold,
    lithuanianBonus, burgundianBonus, paused,
  };
}

export interface ArenaRelicsLedger {
  readonly basePool: number;
  readonly extraGiftCount: number;
  readonly totalPool: number;
  readonly distanceTiles: number | null;
  readonly distanceBasis: RelicMetricMode;
  readonly noDistanceDegraded: boolean;
  readonly self: RelicSideComputation;
  readonly paybackComparison: readonly PaybackComparisonRow[];
  /** 统一 t=0 出发轴在所选观察期内的累计产金（缺距离样本时为 null）。 */
  readonly totalGoldAtSelected: number | null;
  /** 仅用于 legacy-min 兼容提示条展示的旧稳态口径参考值（不含路途空窗）。 */
  readonly legacySteadyGoldEstimate: number | null;
  readonly milestoneRows: readonly { readonly minutes: number; readonly selfGold: number | null; readonly isSelected: boolean }[];
  readonly soloControlRef: RelicSoloControlRef | null;
  readonly atheismRef: RelicAtheismRefCard | null;
  readonly insideGoldSharePct: number | null;
  readonly mineBlocksEq: number | null;
  readonly goldMinerRatePerMin: number;
  readonly goldMinersEq: number | null;
  readonly burgundianFarmRatePerMin: number | null;
  readonly burgundianFarmersEq: number | null;
  readonly unitCostEqs: readonly RelicUnitCostEq[];
}

function pickUnitCostEqs(
  totalGold: number, civ: string, age: StrategyAge, core: Core, trees: Trees,
): readonly RelicUnitCostEq[] {
  const usable = (uid: number): RelicUnitCostEq | null => {
    const u = core.unitById[uid];
    if (!u || !u.civs.includes(civ) || !hasLitTreeNode(trees, civ, 'u', uid)) return null;
    if (availableUnitAge(civ, uid, u.age, treeNodeEarliestAge(trees, civ, 'u', uid)) > age) return null;
    const g = unitCost(u, civ, age, []).cost.Gold ?? 0;
    if (g <= 0) return null;
    return { unitId: uid, unitZh: u.zh, goldCost: g, count: Math.floor(totalGold / g) };
  };
  const out: RelicUnitCostEq[] = [];
  for (const uid of [38, 1944, 1370, 753, 2552, 329, 1132, 77]) {
    const hit = usable(uid);
    if (hit) { out.push(hit); break; }
  }
  for (const uid of [24, 4]) {
    const hit = usable(uid);
    if (hit) { out.push(hit); break; }
  }
  return out;
}

export function computeArenaRelicsLedger(
  state: ArenaRelicsState, size: MapMatchSize, civ: string, age: StrategyAge,
  model: MapPhysicalModel | null, core: Core, trees: Trees, relicData: RelicIncomeData,
): ArenaRelicsLedger {
  const basePool = basePoolForSize(size, model);
  const selfGift = civ === 'Armenians' ? 1 : 0;
  const clampedOwn = Math.max(0, Math.min(basePool, state.own));
  const { tiles, basis } = readRelicDistanceTiles(model, state.metric, state.dist, state.tier);
  const noDistanceDegraded = clampedOwn > 0 && tiles === null;

  const self = computeSelfSide(civ, clampedOwn, selfGift, state.cu, state.c, state.t, state.e, state.gtr, age, state.minutes, tiles, core, trees, relicData);
  const selfOne = state.c === 1 ? self : computeSelfSide(civ, clampedOwn, selfGift, state.cu, 1, state.t, state.e, state.gtr, age, state.minutes, tiles, core, trees, relicData);
  const selfTwo = state.c === 2 ? self : computeSelfSide(civ, clampedOwn, selfGift, state.cu, 2, state.t, state.e, state.gtr, age, state.minutes, tiles, core, trees, relicData);
  const paybackComparison: PaybackComparisonRow[] = [
    { key: 'self-1', label: '1 名载体', investment: selfOne.investment, steadyPaybackMin: selfOne.steadyPaybackMin, endToEndPaybackMin: selfOne.endToEndPaybackMin, payback: selfOne.payback },
    { key: 'self-2', label: '2 名载体', investment: selfTwo.investment, steadyPaybackMin: selfTwo.steadyPaybackMin, endToEndPaybackMin: selfTwo.endToEndPaybackMin, payback: selfTwo.payback },
  ];

  const goldPerMin = self.paused ? null : self.goldPerMin;
  const obsSec = state.minutes * 60;
  const totalGoldAtSelected = noDistanceDegraded || self.paused || self.perRelicGoldPerMin === null
    ? null
    : self.totalRelics <= 0
      ? 0
      : batchAccumulatedResource(obsSec, clampedOwn, selfGift, state.c, self.roundTripSec ?? 0, self.perRelicGoldPerMin);

  const legacySteadyGoldEstimate = goldPerMin === null ? null : goldPerMin * state.minutes;

  const milestoneRows = [10, 20, 30, 40].map((m) => ({
    minutes: m,
    selfGold: noDistanceDegraded || self.paused || self.perRelicGoldPerMin === null
      ? null
      : self.totalRelics <= 0
        ? 0
        : batchAccumulatedResource(m * 60, clampedOwn, selfGift, state.c, self.roundTripSec ?? 0, self.perRelicGoldPerMin),
    isSelected: m === state.minutes,
  }));

  // 1v1 余池参考冻结公式：同人数、白板无科技僧侣、同距离、标准 30 金/分、同起点分批交存。
  const remainingRelics = basePool - clampedOwn;
  const monkSpec = relicData.carriers?.monk;
  const vanillaMonkEmpty = monkSpec?.emptySpeed ?? 0.7;
  const vanillaMonkCarry = monkSpec?.carryingSpeed ?? 0.7;
  const refRoundTripSec = tiles !== null ? tiles / vanillaMonkEmpty + tiles / vanillaMonkCarry : null;
  const soloControlRef: RelicSoloControlRef | null =
    size === '1v1' && totalGoldAtSelected !== null && refRoundTripSec !== null
      ? (() => {
          const refGold = batchAccumulatedResource(obsSec, remainingRelics, 0, state.c, refRoundTripSec, 30);
          return {
            remainingRelics,
            refGoldAtSelected: refGold,
            netGoldDelta: totalGoldAtSelected - refGold,
            refRoundTripSec,
          };
        })()
      : null;

  const atheismTech = core.techById[21];
  const atheismRef: RelicAtheismRefCard | null = civ === 'Huns' && age === 4
    ? {
        foodCost: atheismTech?.cost.Food ?? 500,
        woodCost: atheismTech?.cost.Wood ?? 300,
        standardBeforePerMin: 30,
        standardAfterPerMin: 15,
      }
    : null;

  const goldMinerRatePerMin = gatherModel(4, civ, {
    techIds: maxEcoTechsForGather(core, trees, civ, 'gold'),
    walkTiles: DEFAULT_GOLD_WALK_TILES,
  }).rate.gold * 60;
  const rateForEq = self.instantGoldPerMinAtSelected ?? goldPerMin;
  const goldMinersEq = rateForEq !== null && goldMinerRatePerMin > 0 ? rateForEq / goldMinerRatePerMin : null;
  const insideGoldSharePct = totalGoldAtSelected !== null ? (totalGoldAtSelected / WALL_INSIDE_GOLD_BASELINE) * 100 : null;
  const mineBlocksEq = totalGoldAtSelected !== null ? totalGoldAtSelected / STANDARD_GOLD_MINE_AMOUNT : null;
  const unitCostEqs = totalGoldAtSelected !== null && totalGoldAtSelected > 0 ? pickUnitCostEqs(totalGoldAtSelected, civ, age, core, trees) : [];

  return {
    basePool, extraGiftCount: selfGift, totalPool: basePool + selfGift, distanceTiles: tiles, distanceBasis: basis,
    noDistanceDegraded, self, paybackComparison, totalGoldAtSelected, legacySteadyGoldEstimate,
    milestoneRows, soloControlRef, atheismRef, insideGoldSharePct, mineBlocksEq,
    goldMinerRatePerMin, goldMinersEq,
    burgundianFarmRatePerMin: self.burgundianBonus?.farmRatePerMin ?? null,
    burgundianFarmersEq: self.burgundianBonus?.farmersEq ?? null,
    unitCostEqs,
  };
}
