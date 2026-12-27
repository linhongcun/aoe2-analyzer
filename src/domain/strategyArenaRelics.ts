/** 竞技场专题一「墙外圣物争夺」纯单方领域引擎（issue 2665，零 sim2d / duel 运行时依赖）。 */
import dataSources from '../../data/sources/data_sources.json';
import { type Core } from '../data';
import { availableUnitAge, hasLitTreeNode, treeNodeEarliestAge } from './availabilityAge';
import type { DistanceMetric, DistanceTier, MapMatchSize, MapPhysicalModel } from './mapModelTypes';
import { MIXED_RULE } from './mixedFight';
import { gatherModel } from './realCost';
import { calculateRelicIncome, type RelicCarrierKey, type RelicIncomeData } from './relicIncome';
import { quoteSimTechPrice } from './simResearchCost';
import {
  basePoolForSize,
  getRelicAllowedTechIds,
  type ArenaRelicsState,
  type RelicCarrierUnitId,
  type RelicDistSlot,
  type RelicEscortSpec,
  type RelicMetricMode,
} from './strategyArenaRelicsRoute';
import { buildStrategyMixedDuelHref } from './strategyMixLink';
import type { StrategyAge } from './strategyRoute';
import type { Cost, Trees } from './types';
import { unitCost } from './unitCost';

export * from './strategyArenaRelicsRoute';

export const WALL_INSIDE_GOLD_BASELINE = 8800;
export const STANDARD_GOLD_MINE_AMOUNT = 800;
const DEFAULT_GOLD_WALK_TILES = 3;
const DEFAULT_FARM_TILES = 0;

export const NEUTRAL_TARGET_NOTE = '通用标靶（以中国代入，该兵种与时代科技下 100% 无文明战斗与造价加成）';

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
  // .dat carryingSpeedEffects: T39→2557(1.10), T252→class 43(1.15), T215→1831(1.10), Slavs eff 566→class 43(1.20)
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
  readonly totalFood: number;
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
}

export interface RelicSoloControlRef {
  readonly remainingRelics: number;
  readonly netGoldDelta: number;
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
  readonly investment: CarrierInvestmentBreakdown;
  readonly steadyPaybackMin: number | null;
  readonly endToEndPaybackMin: number | null;
  readonly timeline: readonly BatchTimelineRow[];
  readonly endToEndAtSelectedGold: { readonly one: number; readonly two: number; readonly delta: number } | null;
  readonly lithuanianBonus: { readonly bonus: number; readonly cap: number } | null;
  readonly burgundianBonus: BurgundianSideBonus | null;
  readonly paused: boolean;
}

/** 分批交存精确分段累计产金 G(t)。 */
export function batchAccumulatedGold(
  obsSeconds: number,
  wallRelics: number,
  giftRelics: number,
  carriers: 1 | 2,
  roundTripSec: number,
  perRelicGoldPerMin: number,
): number {
  const ratePerSec = perRelicGoldPerMin / 60;
  let total = giftRelics * Math.max(0, obsSeconds) * ratePerSec;
  for (let j = 1; j <= wallRelics; j++) {
    const depositSec = Math.ceil(j / carriers) * roundTripSec;
    if (obsSeconds > depositSec) total += (obsSeconds - depositSec) * ratePerSec;
  }
  return total;
}

/** 精确分段求逆：返回 G(t) >= targetGold 的首次秒数。 */
export function exactEndToEndPaybackSeconds(
  targetGold: number,
  wallRelics: number,
  giftRelics: number,
  carriers: 1 | 2,
  roundTripSec: number,
  perRelicGoldPerMin: number,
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
    active += Math.min(carriers, wallRelics - (b - 1) * carriers);
  }
  return prevTime + (targetGold - accum) / (active * ratePerSec);
}

function computeSelfSide(
  civ: string,
  wallRelics: number,
  giftRelics: number,
  carrierUnitId: RelicCarrierUnitId,
  carrierCount: 1 | 2,
  selectedTechIds: readonly number[],
  escort: RelicEscortSpec | null,
  grandTrunkRoad: boolean,
  age: StrategyAge,
  minutes: number,
  distTiles: number | null,
  core: Core,
  trees: Trees,
  relicData: RelicIncomeData,
): RelicSideComputation {
  const totalRelics = wallRelics + giftRelics;
  const spd = computeCarrierSpeeds(relicData, carrierUnitId, civ, age, selectedTechIds);
  const hasGtr = civ === 'Hindustanis' && age >= 3 && (grandTrunkRoad || selectedTechIds.includes(506));
  // 固定 minutes: '1' 求单位速率再乘数值 minutes，避免 1e-7 科学计数法导致计算器拒收。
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
  if (roundTripSec !== null && perRelicGoldPerMin !== null) {
    const obsSec = minutes * 60;
    for (let b = 1; b <= wallRelics; b++) {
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

  const lithuanianBonus = civ === 'Lithuanians' && rateRes.lithuanian
    ? { bonus: Math.min(4, totalRelics), cap: rateRes.lithuanian.cap }
    : null;

  let burgundianBonus: BurgundianSideBonus | null = null;
  if (civ === 'Burgundians' && !paused && foodPerMin !== null && foodPerMin > 0) {
    const farmRatePerMin = gatherModel(4, 'Burgundians', {
      techIds: maxEcoTechsForGather(core, trees, 'Burgundians', 'farm'),
      farmTiles: DEFAULT_FARM_TILES,
    }).rate.farm * 60;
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
  readonly basePool: number;
  readonly extraGiftCount: number;
  readonly totalPool: number;
  readonly distanceTiles: number | null;
  readonly distanceBasis: RelicMetricMode;
  readonly self: RelicSideComputation;
  readonly paybackComparison: readonly PaybackComparisonRow[];
  readonly totalGoldAtSelected: number | null;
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
  totalGold: number,
  civ: string,
  age: StrategyAge,
  core: Core,
  trees: Trees,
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
  state: ArenaRelicsState,
  size: MapMatchSize,
  civ: string,
  age: StrategyAge,
  model: MapPhysicalModel | null,
  core: Core,
  trees: Trees,
  relicData: RelicIncomeData,
): ArenaRelicsLedger {
  const basePool = basePoolForSize(size, model);
  const selfGift = civ === 'Armenians' ? 1 : 0;
  const clampedOwn = Math.max(0, Math.min(basePool, state.own));
  const { tiles, basis } = readRelicDistanceTiles(model, state.metric, state.dist, state.tier);

  const self = computeSelfSide(civ, clampedOwn, selfGift, state.cu, state.c, state.t, state.e, state.gtr, age, state.minutes, tiles, core, trees, relicData);
  const selfOne = state.c === 1 ? self : computeSelfSide(civ, clampedOwn, selfGift, state.cu, 1, state.t, state.e, state.gtr, age, state.minutes, tiles, core, trees, relicData);
  const selfTwo = state.c === 2 ? self : computeSelfSide(civ, clampedOwn, selfGift, state.cu, 2, state.t, state.e, state.gtr, age, state.minutes, tiles, core, trees, relicData);
  const paybackComparison: PaybackComparisonRow[] = [
    { key: 'self-1', label: '1 名载体', investment: selfOne.investment, steadyPaybackMin: selfOne.steadyPaybackMin, endToEndPaybackMin: selfOne.endToEndPaybackMin },
    { key: 'self-2', label: '2 名载体', investment: selfTwo.investment, steadyPaybackMin: selfTwo.steadyPaybackMin, endToEndPaybackMin: selfTwo.endToEndPaybackMin },
  ];

  const goldPerMin = self.paused ? null : self.goldPerMin;
  const totalGoldAtSelected = goldPerMin === null ? null : goldPerMin * state.minutes;
  // 固定 4 格里程碑（10/20/30/40），非命中不追加第 5 格。
  const milestoneRows = [10, 20, 30, 40].map((m) => ({
    minutes: m,
    selfGold: goldPerMin === null ? null : goldPerMin * m,
    isSelected: m === state.minutes,
  }));

  const remainingRelics = basePool - clampedOwn;
  const soloControlRef: RelicSoloControlRef | null = size === '1v1' && goldPerMin !== null
    ? { remainingRelics, netGoldDelta: (goldPerMin - remainingRelics * 30) * state.minutes }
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
  const goldMinersEq = goldPerMin !== null && goldMinerRatePerMin > 0 ? goldPerMin / goldMinerRatePerMin : null;
  const insideGoldSharePct = totalGoldAtSelected !== null ? (totalGoldAtSelected / WALL_INSIDE_GOLD_BASELINE) * 100 : null;
  const mineBlocksEq = totalGoldAtSelected !== null ? totalGoldAtSelected / STANDARD_GOLD_MINE_AMOUNT : null;
  const unitCostEqs = totalGoldAtSelected !== null ? pickUnitCostEqs(totalGoldAtSelected, civ, age, core, trees) : [];

  return {
    basePool,
    extraGiftCount: selfGift,
    totalPool: basePool + selfGift,
    distanceTiles: tiles,
    distanceBasis: basis,
    self,
    paybackComparison,
    totalGoldAtSelected,
    milestoneRows,
    soloControlRef,
    atheismRef,
    insideGoldSharePct,
    mineBlocksEq,
    goldMinerRatePerMin,
    goldMinersEq,
    burgundianFarmRatePerMin: self.burgundianBonus?.farmRatePerMin ?? null,
    burgundianFarmersEq: self.burgundianBonus?.farmersEq ?? null,
    unitCostEqs,
  };
}

export interface WarriorPriestBenchmarkRow {
  readonly id: 'wp-vs-scout' | 'wp-vs-scout-up' | 'wp-vs-lightcav' | 'wp-2v1-lightcav-bare' | 'wp-2v1-lightcav-full';
  readonly label: string;
  readonly outcome: 'win' | 'loss';
  readonly summary: string;
  readonly wpQty: 1 | 2;
  readonly targetUid: 448 | 546;
  readonly targetTechs: readonly string[];
  readonly href: string | null;
}

function safeWpMixHref(wpQty: 1 | 2, targetUid: 448 | 546, targetTechs: readonly string[]): string | null {
  try {
    return buildStrategyMixedDuelHref(
      {
        rule: MIXED_RULE,
        a: { civ: 'Armenians', age: '3', techs: [], rows: [{ uid: '1811', qty: String(wpQty) }] },
        b: { civ: 'Chinese', age: '3', techs: [...targetTechs], rows: [{ uid: String(targetUid), qty: '1' }] },
      },
      dataSources,
    );
  } catch {
    return null;
  }
}

/** 预校验 5 组 Chinese 中性标靶牧师战士 2D 对照常量（零 sim2d 运行时依赖，由单测直调 runSim2d 锁定）。 */
export const WARRIOR_PRIEST_BENCHMARKS: readonly WarriorPriestBenchmarkRow[] = [
  { id: 'wp-vs-scout', label: '1 对 1 · 裸斥候', outcome: 'win', summary: '己方胜 · 8.50 秒 · 余 30.0 HP', wpQty: 1, targetUid: 448, targetTechs: [], href: safeWpMixHref(1, 448, []) },
  { id: 'wp-vs-scout-up', label: '1 对 1 · 强化斥候', outcome: 'win', summary: '己方胜 · 12.50 秒 · 余 3.0 HP', wpQty: 1, targetUid: 448, targetTechs: ['67', '81', '435'], href: safeWpMixHref(1, 448, ['67', '81', '435']) },
  { id: 'wp-vs-lightcav', label: '1 对 1 · 裸轻骑', outcome: 'loss', summary: '标靶胜 · 8.55 秒 · 余 5.0 HP', wpQty: 1, targetUid: 546, targetTechs: [], href: safeWpMixHref(1, 546, []) },
  { id: 'wp-2v1-lightcav-bare', label: '2 对 1 · 裸轻骑', outcome: 'win', summary: '己方胜 · 4.60 秒 · 存活 2/2 · 余 112.0 HP', wpQty: 2, targetUid: 546, targetTechs: [], href: safeWpMixHref(2, 546, []) },
  { id: 'wp-2v1-lightcav-full', label: '2 对 1 · 满科技轻骑', outcome: 'win', summary: '己方胜 · 8.55 秒 · 存活 1/2 · 余 80.0 HP', wpQty: 2, targetUid: 546, targetTechs: ['39', '67', '68', '81', '82', '435'], href: safeWpMixHref(2, 546, ['39', '67', '68', '81', '82', '435']) },
];

export const RELIC_ESCORT_UNIT_OPTIONS = [448, 546, 441, 38, 753, 93, 358, 4] as const;

export function availableEscortUnitsForCiv(
  core: Core,
  trees: Trees,
  civ: string,
  age: StrategyAge,
  extraUnitId?: number | null,
): readonly { id: number; zh: string }[] {
  const seen = new Set<number>();
  const out: { id: number; zh: string }[] = [];
  const pushIfUsable = (id: number) => {
    if (seen.has(id)) return;
    const u = core.unitById[id];
    if (!u || !u.civs.includes(civ) || !hasLitTreeNode(trees, civ, 'u', id)) return;
    if (availableUnitAge(civ, id, u.age, treeNodeEarliestAge(trees, civ, 'u', id)) > age) return;
    seen.add(id);
    out.push({ id, zh: u.zh });
  };
  for (const id of RELIC_ESCORT_UNIT_OPTIONS) pushIfUsable(id);
  if (extraUnitId !== undefined && extraUnitId !== null) pushIfUsable(extraUnitId);
  return out;
}

export function availableRelicTechsForSide(
  core: Core,
  trees: Trees,
  civ: string,
  age: StrategyAge,
  carrierId: RelicCarrierUnitId,
): readonly { id: number; zh: string }[] {
  const allowed = getRelicAllowedTechIds(core, trees, civ, age, carrierId, { includeGtr: false });
  return [...allowed].sort((a, b) => a - b).map((id) => ({ id, zh: core.techById[id]!.zh }));
}
