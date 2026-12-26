/** 竞技场专题一「墙外圣物争夺与千金滚雪球」纯领域引擎（issue 2644，懒加载隔离）。 */
import { type Core } from '../data';
import { availableUnitAge, hasLitTreeNode, militaryTechAge, treeNodeEarliestAge } from './availabilityAge';
import { duel, fighterFrom, groupFight } from './duel';
import type { DistanceMetric, DistanceTier, MapMatchSize, MapPhysicalModel } from './mapModelTypes';
import { gatherModel } from './realCost';
import { calculateRelicIncome, type RelicCarrierKey, type RelicIncomeData } from './relicIncome';
import { runSim2d } from './sim2d';
import { quoteSimTechPrice } from './simResearchCost';
import { makeSimContext, simTechs, simulate, type SimContext } from './simulator';
import {
  basePoolForSize,
  type ArenaRelicsState,
  type RelicAtheismOption,
  type RelicCarrierUnitId,
  type RelicDistSlot,
  type RelicEscortSpec,
  type RelicMetricMode,
} from './strategyArenaRelicsRoute';
import type { StrategyAge } from './strategyRoute';
import type { Cost, Trees } from './types';
import { unitCost } from './unitCost';

export * from './strategyArenaRelicsRoute';

const WALL_INSIDE_GOLD_BASELINE = 8800;
const STANDARD_GOLD_MINE_AMOUNT = 800;
const DEFAULT_GOLD_WALK_TILES = 3;
const DEFAULT_FARM_TILES = 0;

export function carrierKeyForUnitId(uid: RelicCarrierUnitId): RelicCarrierKey {
  if (uid === 775) return 'missionary';
  if (uid === 1811) return 'warriorPriest';
  return 'monk';
}

export function readRelicDistanceTiles(model: MapPhysicalModel | null, metric: RelicMetricMode, dist: RelicDistSlot, tier: DistanceTier): { tiles: number | null; basis: RelicMetricMode; raw: DistanceMetric | null } {
  if (!model) return { tiles: null, basis: metric, raw: null };
  const raw = dist === 'nearest' ? model.distances.ownGateToRelicNearestTiles : dist === 'median' ? model.distances.ownGateToRelicMedianTiles : model.distances.ownGateToRelicFarthestTiles;
  if (raw.status !== 'known') return { tiles: null, basis: metric, raw };
  if (metric === 'walk' && raw.walkableCompanion?.range) return { tiles: raw.walkableCompanion.range[tier], basis: 'walk', raw };
  return { tiles: raw.range[tier], basis: 'straight', raw };
}

export function computeCarrierSpeeds(
  relicData: RelicIncomeData, carrierUnitId: RelicCarrierUnitId, civ: string, age: StrategyAge, selectedTechIds: readonly number[],
): { emptySpeed: number; carryingSpeed: number; appliedTechIds: number[]; buildingId: number } {
  const key = carrierKeyForUnitId(carrierUnitId);
  const spec = relicData.carriers?.[key];
  const emptyBase = spec?.emptySpeed ?? (carrierUnitId === 775 ? 1.1 : carrierUnitId === 1811 ? 0.85 : 0.7);
  const carryBase = spec?.carryingSpeed ?? (carrierUnitId === 775 ? 0.9 : carrierUnitId === 1811 ? 0.85 : 0.7);
  const buildingId = spec?.effectiveTrainingBuildingByCiv[civ] ?? (carrierUnitId === 1811 || ((civ === 'Armenians' || civ === 'Georgians') && carrierUnitId === 125) ? 1806 : 104);
  const selected = new Set(selectedTechIds);
  const applied = new Set<number>();
  let emptyMul = 1, carryMul = 1;
  // .dat carryingSpeedEffects: T39→2557(1.10), T252→class 43(1.15), T215→1831(1.10), Slavs eff 566→class 43(1.20)
  if (carrierUnitId === 775 && selected.has(39)) { emptyMul *= 1.1; carryMul *= 1.1; applied.add(39); }
  if (carrierUnitId === 1811 && selected.has(215)) { emptyMul *= 1.1; carryMul *= 1.1; applied.add(215); }
  if (selected.has(252) && (carrierUnitId !== 775 || age >= 3)) {
    const fx = spec?.carryingSpeedEffects.find((e) => e.techId === 252)?.multiplier ?? 1.15;
    emptyMul *= fx; carryMul *= fx; applied.add(252);
  }
  if (civ === 'Slavs' && carrierUnitId === 125) {
    const fx = spec?.carryingSpeedEffects.find((e) => e.effectId === 566)?.multiplier ?? 1.2;
    emptyMul *= fx; carryMul *= fx;
  }
  return { emptySpeed: emptyBase * emptyMul, carryingSpeed: carryBase * carryMul, appliedTechIds: [...applied].sort((a, b) => a - b), buildingId };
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
  readonly seconds: number; readonly oneDeposited: number; readonly twoDeposited: number;
  readonly oneGold: number; readonly twoGold: number; readonly deltaGold: number;
}
export interface CarrierInvestmentBreakdown {
  readonly buildingId: number; readonly buildingCost: Record<'Food' | 'Wood' | 'Gold' | 'Stone', number>;
  readonly carrierCost: Record<'Food' | 'Wood' | 'Gold' | 'Stone', number>;
  readonly techCost: Record<'Food' | 'Wood' | 'Gold' | 'Stone', number>;
  readonly escortCost: Record<'Food' | 'Wood' | 'Gold' | 'Stone', number>;
  readonly total: Record<'Food' | 'Wood' | 'Gold' | 'Stone', number>;
}
export interface BurgundianSideBonus {
  readonly foodPerMin: number;
  readonly totalFood: number;
  readonly farmRatePerMin: number;
  readonly farmersEq: number;
}
export interface RelicSideComputation {
  readonly civ: string; readonly wallRelics: number; readonly giftRelics: number; readonly totalRelics: number;
  readonly carrierUnitId: RelicCarrierUnitId; readonly carrierCount: 1 | 2;
  readonly emptySpeed: number; readonly carryingSpeed: number; readonly buildingId: number;
  readonly goldPerMin: number | null; readonly foodPerMin: number | null;
  readonly perRelicGoldPerMin: number | null; readonly perRelicFoodPerMin: number | null;
  readonly roundTripSec: number | null; readonly outboundSec: number | null; readonly returnSec: number | null;
  readonly investment: CarrierInvestmentBreakdown;
  readonly steadyPaybackMin: number | null; readonly endToEndPaybackMin: number | null;
  readonly timeline: readonly BatchTimelineRow[];
  readonly endToEndAtSelectedGold: { readonly one: number; readonly two: number; readonly delta: number } | null;
  readonly lithuanianBonus: { readonly bonus: number; readonly cap: number } | null;
  readonly burgundianBonus: BurgundianSideBonus | null;
  readonly paused: boolean;
}
export interface PaybackComparisonRow {
  readonly key: 'self-1' | 'self-2' | 'opp';
  readonly label: string;
  readonly investment: CarrierInvestmentBreakdown;
  readonly steadyPaybackMin: number | null;
  readonly endToEndPaybackMin: number | null;
}

/** 分批交存精确分段累计产金（G(t)）。 */
export function batchAccumulatedGold(
  obsSeconds: number, wallRelics: number, giftRelics: number, carriers: 1 | 2, roundTripSec: number, perRelicGoldPerMin: number,
): number {
  const ratePerSec = perRelicGoldPerMin / 60;
  let total = giftRelics * Math.max(0, obsSeconds) * ratePerSec;
  for (let j = 1; j <= wallRelics; j++) {
    const depositSec = Math.ceil(j / carriers) * roundTripSec;
    if (obsSeconds > depositSec) total += (obsSeconds - depositSec) * ratePerSec;
  }
  return total;
}

/** 精确分段求逆：返回 G(t) >= targetGold 的首次秒数（严禁使用 T_first + steady 近似）。 */
export function exactEndToEndPaybackSeconds(
  targetGold: number, wallRelics: number, giftRelics: number, carriers: 1 | 2, roundTripSec: number, perRelicGoldPerMin: number,
): number | null {
  if (targetGold <= 0) return 0;
  if (perRelicGoldPerMin <= 0 || wallRelics + giftRelics <= 0) return null;
  if (wallRelics === 0 && giftRelics > 0) return (targetGold / (giftRelics * perRelicGoldPerMin)) * 60;
  if (!Number.isFinite(roundTripSec) || roundTripSec <= 0) return null;
  const ratePerSec = perRelicGoldPerMin / 60;
  const maxBatch = Math.ceil(wallRelics / carriers);
  let active = giftRelics;
  let prevTime = 0;
  let accum = 0;
  for (let b = 1; b <= maxBatch; b++) {
    const nextTime = b * roundTripSec;
    const gain = active * ratePerSec * (nextTime - prevTime);
    if (active > 0 && accum + gain >= targetGold) return prevTime + (targetGold - accum) / (active * ratePerSec);
    accum += gain;
    prevTime = nextTime;
    const newlyDeposited = Math.min(carriers, wallRelics - (b - 1) * carriers);
    active += newlyDeposited;
  }
  return prevTime + (targetGold - accum) / (active * ratePerSec);
}

function computeSide(
  side: 'self' | 'opp', civ: string, wallRelics: number, giftRelics: number, carrierUnitId: RelicCarrierUnitId, carrierCount: 1 | 2,
  selectedTechIds: readonly number[], escort: RelicEscortSpec | null, grandTrunkRoad: boolean, atheism: RelicAtheismOption,
  age: StrategyAge, minutes: number, distTiles: number | null, core: Core, trees: Trees, relicData: RelicIncomeData,
): RelicSideComputation {
  const totalRelics = wallRelics + giftRelics;
  const spd = computeCarrierSpeeds(relicData, carrierUnitId, civ, age, selectedTechIds);
  const hasGtr = civ === 'Hindustanis' && age >= 3 && (grandTrunkRoad || selectedTechIds.includes(506));
  const income = calculateRelicIncome({ civ, count: String(totalRelics), minutes: String(minutes), target: '0', grandTrunkRoad: hasGtr, atheism }, relicData);
  const single = calculateRelicIncome({ civ, count: '1', minutes: '1', target: '0', grandTrunkRoad: hasGtr, atheism }, relicData);
  const paused = income.status === 'paused';
  const goldPerMin = paused ? null : income.resources.Gold.perMinute;
  const foodPerMin = paused ? null : income.resources.Food.perMinute;
  const perRelicGoldPerMin = paused ? null : single.resources.Gold.perMinute;
  const perRelicFoodPerMin = paused ? null : single.resources.Food.perMinute;

  const outboundSec = distTiles !== null ? distTiles / spd.emptySpeed : null;
  const returnSec = distTiles !== null ? distTiles / spd.carryingSpeed : null;
  const roundTripSec = outboundSec !== null && returnSec !== null ? outboundSec + returnSec : null;

  const bCost = { Food: 0, Wood: 0, Gold: 0, Stone: 0 };
  const cCost = { Food: 0, Wood: 0, Gold: 0, Stone: 0 };
  const tCost = { Food: 0, Wood: 0, Gold: 0, Stone: 0 };
  const eCost = { Food: 0, Wood: 0, Gold: 0, Stone: 0 };
  const bldg = core.buildingById[spd.buildingId];
  if (bldg) addCost(bCost, unitCost(bldg, civ, age, []).cost, 1);
  const unit = core.unitById[carrierUnitId];
  if (unit) addCost(cCost, unitCost(unit, civ, age, []).cost, carrierCount);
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
  const steadyPaybackMin = goldPerMin !== null && goldPerMin > 0 && total.Gold > 0 ? total.Gold / goldPerMin : null;
  const endSec = perRelicGoldPerMin !== null && roundTripSec !== null
    ? exactEndToEndPaybackSeconds(total.Gold, wallRelics, giftRelics, carrierCount, roundTripSec, perRelicGoldPerMin)
    : null;
  const endToEndPaybackMin = endSec !== null ? endSec / 60 : null;

  const timeline: BatchTimelineRow[] = [];
  let endToEndAtSelectedGold: RelicSideComputation['endToEndAtSelectedGold'] = null;
  if (roundTripSec !== null && perRelicGoldPerMin !== null && side === 'self') {
    const obsSec = minutes * 60;
    const batches = Math.max(1, wallRelics);
    for (let b = 1; b <= batches; b++) {
      const s = b * roundTripSec;
      const oneDep = Math.min(wallRelics, b) + giftRelics;
      const twoDep = Math.min(wallRelics, b * 2) + giftRelics;
      const g1 = batchAccumulatedGold(s, wallRelics, giftRelics, 1, roundTripSec, perRelicGoldPerMin);
      const g2 = batchAccumulatedGold(s, wallRelics, giftRelics, 2, roundTripSec, perRelicGoldPerMin);
      timeline.push({ seconds: s, oneDeposited: oneDep, twoDeposited: twoDep, oneGold: g1, twoGold: g2, deltaGold: g2 - g1 });
    }
    const g1Sel = batchAccumulatedGold(obsSec, wallRelics, giftRelics, 1, roundTripSec, perRelicGoldPerMin);
    const g2Sel = batchAccumulatedGold(obsSec, wallRelics, giftRelics, 2, roundTripSec, perRelicGoldPerMin);
    endToEndAtSelectedGold = { one: g1Sel, two: g2Sel, delta: g2Sel - g1Sel };
  }
  const lithuanianBonus = civ === 'Lithuanians' && income.lithuanian ? { bonus: income.lithuanian.bonus, cap: income.lithuanian.cap } : null;
  let burgundianBonus: BurgundianSideBonus | null = null;
  if (civ === 'Burgundians' && !paused && foodPerMin !== null && foodPerMin > 0) {
    const farmRatePerMin = gatherModel(4, 'Burgundians', { techIds: maxEcoTechsForGather(core, trees, 'Burgundians', 'farm'), farmTiles: DEFAULT_FARM_TILES }).rate.farm * 60;
    burgundianBonus = {
      foodPerMin,
      totalFood: foodPerMin * minutes,
      farmRatePerMin,
      farmersEq: farmRatePerMin > 0 ? foodPerMin / farmRatePerMin : 0,
    };
  }
  return {
    civ, wallRelics, giftRelics, totalRelics, carrierUnitId, carrierCount,
    emptySpeed: spd.emptySpeed, carryingSpeed: spd.carryingSpeed, buildingId: spd.buildingId,
    goldPerMin, foodPerMin, perRelicGoldPerMin, perRelicFoodPerMin,
    roundTripSec, outboundSec, returnSec,
    investment: { buildingId: spd.buildingId, buildingCost: bCost, carrierCost: cCost, techCost: tCost, escortCost: eCost, total },
    steadyPaybackMin, endToEndPaybackMin, timeline, endToEndAtSelectedGold, lithuanianBonus, burgundianBonus, paused,
  };
}

export interface ArenaRelicsLedger {
  readonly basePool: number; readonly extraGiftCount: number; readonly totalPool: number;
  readonly isArmenianMirror: boolean; readonly mirrorGiftPending: boolean;
  readonly distanceTiles: number | null; readonly distanceBasis: RelicMetricMode;
  readonly self: RelicSideComputation; readonly opp: RelicSideComputation;
  readonly paybackComparison: readonly PaybackComparisonRow[];
  readonly netGoldPerMin: number | null; readonly netGoldAtSelected: number | null;
  readonly milestoneRows: readonly { readonly minutes: number; readonly selfGold: number | null; readonly oppGold: number | null; readonly netGold: number | null; readonly isSelected: boolean }[];
  readonly insideGoldSharePct: number | null; readonly mineBlocksEq: number | null;
  readonly goldMinerRatePerMin: number; readonly goldMinersEq: number | null;
  readonly burgundianFarmRatePerMin: number | null; readonly burgundianFarmersEq: number | null;
  readonly unitCostEq: { readonly unitId: number; readonly unitZh: string; readonly goldCost: number; readonly count: number } | null;
}

export function computeArenaRelicsLedger(
  state: ArenaRelicsState, size: MapMatchSize, civ: string, opp: string, age: StrategyAge,
  model: MapPhysicalModel | null, core: Core, trees: Trees, relicData: RelicIncomeData,
): ArenaRelicsLedger {
  const basePool = basePoolForSize(size, model);
  const selfArm = civ === 'Armenians', oppArm = opp === 'Armenians';
  const isArmenianMirror = selfArm && oppArm;
  const extraGiftCount = selfArm || oppArm ? 1 : 0;
  const mirrorGiftPending = isArmenianMirror && state.gift === null;
  const selfGift = isArmenianMirror ? (state.gift === 'self' ? 1 : 0) : selfArm ? 1 : 0;
  const oppGift = isArmenianMirror ? (state.gift === 'opp' ? 1 : 0) : oppArm ? 1 : 0;
  const clampedOwn = Math.max(0, Math.min(basePool, state.own));
  const oppOwn = basePool - clampedOwn;
  const { tiles, basis } = readRelicDistanceTiles(model, state.metric, state.dist, state.tier);

  const self = computeSide('self', civ, clampedOwn, selfGift, state.cua, state.ca, state.ta, state.ea, state.gtra, state.atha, age, state.minutes, tiles, core, trees, relicData);
  const selfOne = state.ca === 1 ? self : computeSide('self', civ, clampedOwn, selfGift, state.cua, 1, state.ta, state.ea, state.gtra, state.atha, age, state.minutes, tiles, core, trees, relicData);
  const selfTwo = state.ca === 2 ? self : computeSide('self', civ, clampedOwn, selfGift, state.cua, 2, state.ta, state.ea, state.gtra, state.atha, age, state.minutes, tiles, core, trees, relicData);
  const oppSide = computeSide('opp', opp, oppOwn, oppGift, state.cub, state.cb, state.tb, state.eb, state.gtrb, state.athb, age, state.minutes, tiles, core, trees, relicData);
  const paybackComparison: PaybackComparisonRow[] = [
    { key: 'self-1', label: '己方 1 人', investment: selfOne.investment, steadyPaybackMin: mirrorGiftPending ? null : selfOne.steadyPaybackMin, endToEndPaybackMin: mirrorGiftPending ? null : selfOne.endToEndPaybackMin },
    { key: 'self-2', label: '己方 2 人', investment: selfTwo.investment, steadyPaybackMin: mirrorGiftPending ? null : selfTwo.steadyPaybackMin, endToEndPaybackMin: mirrorGiftPending ? null : selfTwo.endToEndPaybackMin },
    { key: 'opp', label: `对手 ${state.cb} 人`, investment: oppSide.investment, steadyPaybackMin: mirrorGiftPending ? null : oppSide.steadyPaybackMin, endToEndPaybackMin: mirrorGiftPending ? null : oppSide.endToEndPaybackMin },
  ];
  const paused = mirrorGiftPending || self.paused || oppSide.paused || self.goldPerMin === null || oppSide.goldPerMin === null;
  const netGoldPerMin = paused ? null : self.goldPerMin! - oppSide.goldPerMin!;
  const netGoldAtSelected = netGoldPerMin === null ? null : netGoldPerMin * state.minutes;

  const baseMins = [10, 20, 30, 40];
  const allMins = baseMins.includes(state.minutes) ? baseMins : [...baseMins, state.minutes].sort((a, b) => a - b);
  const milestoneRows = allMins.map((m) => ({
    minutes: m,
    selfGold: paused ? null : self.goldPerMin! * m,
    oppGold: paused ? null : oppSide.goldPerMin! * m,
    netGold: netGoldPerMin === null ? null : netGoldPerMin * m,
    isSelected: m === state.minutes,
  }));
  const goldMinerRatePerMin = gatherModel(4, civ, { techIds: maxEcoTechsForGather(core, trees, civ, 'gold'), walkTiles: DEFAULT_GOLD_WALK_TILES }).rate.gold * 60;
  const goldMinersEq = netGoldPerMin !== null && goldMinerRatePerMin > 0 ? Math.abs(netGoldPerMin) / goldMinerRatePerMin : null;
  const insideGoldSharePct = netGoldAtSelected !== null ? (Math.abs(netGoldAtSelected) / WALL_INSIDE_GOLD_BASELINE) * 100 : null;
  const mineBlocksEq = netGoldAtSelected !== null ? Math.abs(netGoldAtSelected) / STANDARD_GOLD_MINE_AMOUNT : null;

  const bgBonus = paused ? null : (self.burgundianBonus ?? oppSide.burgundianBonus ?? null);
  const burgundianFarmRatePerMin = bgBonus?.farmRatePerMin ?? null;
  const burgundianFarmersEq = bgBonus?.farmersEq ?? null;

  let unitCostEq: ArenaRelicsLedger['unitCostEq'] = null;
  if (netGoldAtSelected !== null) {
    const targetCiv = netGoldAtSelected >= 0 ? civ : opp;
    const pickIds = [38, 753, 2552, 4, 24];
    for (const uid of pickIds) {
      const u = core.unitById[uid];
      if (!u || !u.civs.includes(targetCiv) || !hasLitTreeNode(trees, targetCiv, 'u', uid)) continue;
      if (availableUnitAge(targetCiv, uid, u.age, treeNodeEarliestAge(trees, targetCiv, 'u', uid)) > age) continue;
      const g = unitCost(u, targetCiv, age, []).cost.Gold ?? 0;
      if (g > 0) { unitCostEq = { unitId: uid, unitZh: u.zh, goldCost: g, count: Math.floor(Math.abs(netGoldAtSelected) / g) }; break; }
    }
  }
  return {
    basePool, extraGiftCount, totalPool: basePool + extraGiftCount, isArmenianMirror, mirrorGiftPending,
    distanceTiles: tiles, distanceBasis: basis, self, opp: oppSide, paybackComparison,
    netGoldPerMin, netGoldAtSelected, milestoneRows, insideGoldSharePct, mineBlocksEq,
    goldMinerRatePerMin, goldMinersEq, burgundianFarmRatePerMin, burgundianFarmersEq, unitCostEq,
  };
}

export interface WarriorPriestBenchmarkRow {
  readonly id: 'wp-vs-scout' | 'wp-vs-scout-up' | 'wp-vs-lightcav' | 'wp-2v1-lightcav';
  readonly label: string; readonly outcome: 'win' | 'loss'; readonly summary: string;
  readonly duelRemainingHp: number | null; readonly sim2dRemainingHp: number | null; readonly groupRemainingHp: number | null;
}

/** 固定例：空手无额外科技牧师战士对阵斥候骑兵 / 强化斥候 / 轻型骑兵（1v1 与 2v1）。 */
export function computeWarriorPriestBenchmarks(core: Core, trees: Trees): readonly WarriorPriestBenchmarkRow[] {
  const simCtx: SimContext = makeSimContext(core.techs, trees);
  const wp = core.unitById[1811]!, scout = core.unitById[448]!, lc = core.unitById[546]!;
  const wpF = fighterFrom(wp, simulate(simCtx, wp, 'Armenians', 3, new Set(), new Set()));
  const scF = fighterFrom(scout, simulate(simCtx, scout, 'Spanish', 3, new Set(), new Set()));
  const scUpF = fighterFrom(scout, simulate(simCtx, scout, 'Spanish', 3, new Set([67, 81, 435]), new Set()));
  const lcF = fighterFrom(lc, simulate(simCtx, lc, 'Spanish', 3, new Set(), new Set()));
  const d1 = duel(wpF, scF);
  const d2 = duel(wpF, scUpF);
  const d3 = duel(wpF, lcF);
  const gf = groupFight(wpF, 2, lcF, 1);
  const s2 = runSim2d({
    a: [{ uid: 1811, count: 2, fighter: wpF }],
    b: [{ uid: 546, count: 1, fighter: lcF }],
    options: { recordReplay: false },
  });
  const sim2dHp = s2.status === 'ok' ? Math.round(s2.summary.a.total.hp) : null;
  const groupHp = gf.status !== 'error' ? Math.round(gf.hpLeft) : null;
  return [
    { id: 'wp-vs-scout', label: '对斥候骑兵', outcome: 'win', summary: `胜，余 ${Math.round(d1.remaining)} HP`, duelRemainingHp: Math.round(d1.remaining), sim2dRemainingHp: null, groupRemainingHp: null },
    { id: 'wp-vs-scout-up', label: '对强化斥候（血统+1攻1防）', outcome: 'win', summary: `胜，余 ${Math.round(d2.remaining)} HP`, duelRemainingHp: Math.round(d2.remaining), sim2dRemainingHp: null, groupRemainingHp: null },
    { id: 'wp-vs-lightcav', label: '对轻骑 · 1 对 1', outcome: 'loss', summary: `败，对方余 ${Math.round(d3.remaining)} HP`, duelRemainingHp: Math.round(d3.remaining), sim2dRemainingHp: null, groupRemainingHp: null },
    {
      id: 'wp-2v1-lightcav', label: '对轻骑 · 2 对 1', outcome: 'win', summary: '存活 2 人（不混用二维与群战近似余血）',
      duelRemainingHp: null, sim2dRemainingHp: sim2dHp, groupRemainingHp: groupHp,
    },
  ];
}

export const RELIC_ESCORT_UNIT_OPTIONS = [448, 546, 441, 38, 753, 93, 358, 4] as const;

export function availableEscortUnitsForCiv(core: Core, trees: Trees, civ: string, age: StrategyAge): readonly { id: number; zh: string }[] {
  return RELIC_ESCORT_UNIT_OPTIONS.flatMap((id) => {
    const u = core.unitById[id];
    if (!u || !u.civs.includes(civ) || !hasLitTreeNode(trees, civ, 'u', id)) return [];
    if (availableUnitAge(civ, id, u.age, treeNodeEarliestAge(trees, civ, 'u', id)) > age) return [];
    return [{ id, zh: u.zh }];
  });
}

export function availableRelicTechsForSide(core: Core, trees: Trees, civ: string, age: StrategyAge, carrierId: RelicCarrierUnitId): readonly { id: number; zh: string }[] {
  const unit = core.unitById[carrierId];
  if (!unit) return [];
  const simCtx = makeSimContext(core.techs, trees);
  const ids = simTechs(simCtx, unit, civ)
    .filter((item) => item.t.age <= age && militaryTechAge(civ, item.t.id, item.t.age) <= age)
    .map((item) => item.t.id);
  const extras = carrierId === 775 ? [39, 435, 81, 82, 80, 231, 252, 230, 492] : carrierId === 1811 ? [215, 252, 921] : [231, 252, 230, 492];
  const merged = [...new Set([...ids, ...extras])].filter((id) => {
    if (id === 506) return false; // 大干道由每侧单一统一开关管理（issue 2644 R2 P1-2）
    const t = core.techById[id];
    return t && t.civs.includes(civ) && hasLitTreeNode(trees, civ, 't', id) && militaryTechAge(civ, id, t.age) <= age;
  });
  return merged.sort((a, b) => a - b).map((id) => ({ id, zh: core.techById[id]!.zh }));
}
