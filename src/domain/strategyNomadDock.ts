/**
 * 游牧专题一「抢海渔业账」纯单方领域引擎（issue 2666，懒加载隔离）。
 * 主 KPI、出海时间线与省木回本均按所选己方文明实时结算；严禁导入 buildSimPhysics。
 */
import { civByEn, civs, type Core } from '../data';
import { ECO } from '../data/eco';
import { DAT } from './datEffects';
import { FARM_PHYSICS } from './farmPhysicsConstants';
import { evaluateFarmFoodForKnown } from './foodAmountFacts';
import { effectiveGatherRate } from './gatherRate';
import type { MapPhysicalModel } from './mapModelTypes';
import {
  parseStrictIntParam,
  parseSourcedNumberParam,
  rejectUnknownQueryParams,
  techUsableInAge,
  unitUsableInAge,
  type StrategySourcedValue,
} from './strategyMatrixHelpers';
import type { ResolvedEvidenceDetail } from './strategyEvidence';
import type { StrategyInvalidField } from './strategyRoute';
import type { Trees } from './types';
import { isUnitCostAttribute, unitCost } from './unitCost';

export type FishDistanceTier = 'nearest1' | 'nearest2' | 'nearest3';
export const NOMAD_DOCK_OWN_QUERY_KEYS = ['boats', 'ftier', 'fdist', 'fsrc', 'min'] as const;
const NOMAD_DOCK_OWN_KEY_SET: ReadonlySet<string> = new Set(NOMAD_DOCK_OWN_QUERY_KEYS);
const EPS = 1e-9;

export interface NomadDockState {
  readonly boats: number;
  readonly fishTier: FishDistanceTier;
  readonly fishDist: StrategySourcedValue<number | null>;
  readonly minutes: number;
}

export interface NomadDockTimelinePoint {
  readonly minute: number;
  readonly shipSeconds: number;
  readonly extraFishFood: number;
  readonly woodSavedEq: number;
}

export interface NomadDockCivCompareRow {
  readonly civEn: string;
  readonly civZh: string;
  readonly dockWood: number;
  readonly boatWood: number;
  readonly totalWood: number;
  readonly trainTimeSec: number;
  readonly foodPerShipPerMin: number | null;
  readonly goldPerShipPerMin: number | null;
  readonly paybackMinutes: number | null;
}

export interface NomadDockComputation {
  readonly fishDistReady: boolean;
  readonly effectiveFishDist: number | null;
  readonly distIsSampleDefault: boolean;
  readonly dockWood: number;
  readonly boatWood: number;
  readonly totalWoodInvest: number;
  readonly trainTimeSec: number;
  readonly baselineDockWood: number;
  readonly baselineBoatWood: number;
  readonly baselineTotalWood: number;
  readonly baselineShipFoodPerMin: number | null;
  readonly baselinePaybackMinutes: number | null;
  readonly farmFood: number;
  readonly farmWood: number;
  readonly firstRingFarmRatePerMin: number;
  readonly selfShipFoodPerMin: number | null;
  readonly selfShipGoldPerMin: number;
  readonly fullFleetFoodPerMin: number | null;
  readonly farmersEq: number | null;
  readonly woodSavedPerMin: number | null;
  readonly paybackMinutes: number | null;
  readonly timeline: readonly NomadDockTimelinePoint[];
  readonly selectedMinutePoint: NomadDockTimelinePoint | null;
  readonly compareCivRows: readonly NomadDockCivCompareRow[];
  readonly teamDockDiscountApplied: boolean;
  readonly isMalayFishTrapNote: boolean;
}

export interface NomadDockMatrixRow {
  readonly civEn: string;
  readonly civZh: string;
  readonly cols: readonly [string, string, string];
  readonly dockWood: number;
  readonly boatWood: number;
  readonly totalWood4: number;
  readonly trainTimeSec: number;
  readonly foodPerShipPerMin: number | null;
  readonly goldPerShipPerMin: number;
  readonly payback4Min: number | null;
  readonly teamDockDiscountApplied: boolean;
  readonly hasDemoRaft: boolean;
  readonly hasFireGalley: boolean;
  readonly uniqueWarships: readonly string[];
  readonly uniqueWarshipsFull: readonly string[];
  readonly hasGalleon: boolean;
  readonly hasCarrack: boolean;
  readonly hasFastFireShip: boolean;
  readonly hasDragonShip: boolean;
  readonly hasHeavyDemoShip: boolean;
  readonly hasShipwright: boolean;
  readonly hasDryDock: boolean;
  readonly hasCarvelHull: boolean;
  readonly hasClinkerConstruction: boolean;
  readonly warshipBonusNote: string | null;
}

/** 独立首圈标准农田有效采集速率（food/min），零导入 buildSimPhysics。 */
export function computeFirstRingFarmRatePerMin(opts?: {
  readonly workRate?: number;
  readonly carry?: number;
  readonly speed?: number;
  readonly nearTiles?: number;
  readonly farmNoWalk?: boolean;
  readonly supplyCap?: number;
}): number {
  const farmBase = ECO.villager.tasks.farm;
  const workRate = opts?.workRate ?? farmBase?.workRate ?? 0.53;
  const carry = opts?.carry ?? ECO.villager.carry;
  const speed = opts?.speed ?? ECO.villager.speed;
  const near = Math.max(0, opts?.nearTiles ?? 1);
  const supplyCap = opts?.supplyCap ?? FARM_PHYSICS.baseSupplyCap;
  if (!(workRate > 0) || !(carry > 0) || !(speed > 0)) return 0;
  const workSec = carry / workRate;
  const inFarmWalkSec = (FARM_PHYSICS.inPlotWalkTilesPerFood * carry) / speed;
  const dropWalkTiles = opts?.farmNoWalk ? 0 : near + FARM_PHYSICS.edgeOffsetTiles;
  const dropSec = dropWalkTiles / speed;
  const rawRate = carry / (workSec + inFarmWalkSec + 2 * dropSec);
  const effectiveRate = Number.isFinite(supplyCap) ? Math.min(rawRate, supplyCap) : rawRate;
  return effectiveRate * 60;
}

export function resolveDockWorkRateMulDark(civEn: string): number {
  let mul = 1;
  for (const b of DAT.civs[civEn]?.bonus ?? []) {
    if (b.age > 1) continue;
    for (const e of b.eco ?? []) {
      if (e.a === 13 && e.op === 'mul' && typeof e.v === 'number' && e.v > 0 && ((Array.isArray(e.t) && e.t.includes(45)) || e.unit === 45)) {
        mul *= e.v;
      }
    }
  }
  return mul;
}

export function resolveNomadFishSampleDist(model: MapPhysicalModel | null, tier: FishDistanceTier): number | null {
  const raw = model?.nomadProfile?.dockToDeepFishWaterTiles?.[tier]?.p50;
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
}

export function createDefaultNomadDockState(model: MapPhysicalModel | null): NomadDockState {
  return {
    boats: 4,
    fishTier: 'nearest1',
    fishDist: { value: resolveNomadFishSampleDist(model, 'nearest1'), source: 'sample_default' },
    minutes: 10,
  };
}

export function parseNomadDockQuery(
  sp: URLSearchParams,
  model: MapPhysicalModel | null,
): { readonly state: NomadDockState; readonly invalidFields: readonly StrategyInvalidField[]; readonly droppedNotices: readonly string[] } {
  const invalid: StrategyInvalidField[] = [];
  rejectUnknownQueryParams(sp, NOMAD_DOCK_OWN_KEY_SET, invalid);
  const boats = parseStrictIntParam(sp, 'boats', '渔船数量', 1, 12, 4, invalid, 'st-dock-boats');
  const minutes = parseStrictIntParam(sp, 'min', '观察时长', 1, 60, 10, invalid, 'st-dock-min');

  let fishTier: FishDistanceTier = 'nearest1';
  const tierVals = sp.getAll('ftier');
  if (tierVals.length > 1) {
    invalid.push({ param: 'ftier', fieldId: 'st-dock-ftier', label: '鱼距档位', reason: '鱼距档位重复出现，请只保留一个值。' });
  } else if (tierVals.length === 1) {
    const v = (tierVals[0] ?? '').trim();
    if (v === 'nearest1' || v === 'nearest2' || v === 'nearest3') fishTier = v;
    else invalid.push({ param: 'ftier', fieldId: 'st-dock-ftier', label: '鱼距档位', reason: '鱼距档位超出可用范围，请重新选择。' });
  }

  const sampleDefault = resolveNomadFishSampleDist(model, fishTier);
  const hasDistInput = sp.has('fdist') || sp.has('fsrc');
  const distParsed = hasDistInput
    ? parseSourcedNumberParam(sp, 'fdist', 'fsrc', '深海鱼水路距离', {
        min: 0, max: 100, maxDecimals: 2, sampleDefault: sampleDefault ?? 3.71, fieldId: 'st-dock-fdist',
      }, invalid)
    : { value: sampleDefault, source: 'sample_default' as const };
  const fishDist: StrategySourcedValue<number | null> = distParsed.source === 'custom'
    ? { value: distParsed.value, source: 'custom' }
    : { value: sampleDefault, source: 'sample_default' };

  return { state: { boats, fishTier, fishDist, minutes }, invalidFields: invalid, droppedNotices: [] };
}

export function encodeNomadDockQuery(state: NomadDockState): Readonly<Record<string, string | undefined>> {
  const isCustomDist = state.fishDist.source === 'custom' && state.fishDist.value !== null;
  return {
    boats: state.boats !== 4 ? String(state.boats) : undefined,
    ftier: state.fishTier !== 'nearest1' ? state.fishTier : undefined,
    fdist: isCustomDist ? String(state.fishDist.value) : undefined,
    fsrc: isCustomDist ? 'custom' : undefined,
    min: state.minutes !== 10 ? String(state.minutes) : undefined,
  };
}

/** 精确分段线性计算累计船秒：船坞完工起算，第 i 艘船在 trainTime * i 秒后出海。 */
export function cumulativeShipSeconds(boats: number, trainTimeSec: number, elapsedSec: number): number {
  let sum = 0;
  for (let i = 1; i <= boats; i += 1) {
    sum += Math.max(0, elapsedSec - trainTimeSec * i);
  }
  return sum;
}

/** 精确分段线性求解等价农田省木回本分钟数（无有效鱼食或无正向节木时返回 null）。 */
export function solveDockWoodPaybackMinutes(
  boats: number,
  trainTimeSec: number,
  foodPerShipPerMin: number,
  farmWood: number,
  farmFood: number,
  woodInvest: number,
): number | null {
  if (!(boats > 0) || !(foodPerShipPerMin > EPS) || !(farmWood > 0) || !(farmFood > 0) || !(woodInvest > 0)) return null;
  const targetShipSeconds = (woodInvest / (farmWood / farmFood)) / (foodPerShipPerMin / 60);
  if (!Number.isFinite(targetShipSeconds) || targetShipSeconds <= 0) return null;
  let prevT = 0;
  let prevS = 0;
  for (let k = 1; k <= boats; k += 1) {
    const t = k * trainTimeSec;
    const s = cumulativeShipSeconds(boats, trainTimeSec, t);
    if (s >= targetShipSeconds && k > 1) {
      const rate = k - 1;
      return (prevT + (targetShipSeconds - prevS) / rate) / 60;
    }
    prevT = t;
    prevS = s;
  }
  return (prevT + (targetShipSeconds - prevS) / boats) / 60;
}

/** 黑暗时代深海鱼单船产食/副产金（零引入 productionSupplyGather）。 */
export function computeDarkAgeDeepFishRates(
  civEn: string,
  fishWalk: number,
): { readonly foodPerShipPerMin: number; readonly goldPerShipPerMin: number; readonly ratioGold: number } {
  const fish = ECO.fishingShip;
  if (!fish) return { foodPerShipPerMin: 0, goldPerShipPerMin: 0, ratioGold: 0 };
  const shipClass = ECO.units[fish.unit]?.class;
  const shipWork: Record<string, number> = {};
  const shipCarryMul: Record<string, number> = {};
  const shipCarryAdd: Record<string, number> = {};
  const shipSpeed: Record<string, number> = {};
  let shipFoodDeposit = 0;
  let varangianGold = 0;
  const mul = (rec: Record<string, number>, k: string, v: number) => { rec[k] = (rec[k] ?? 1) * v; };
  for (const row of ECO.civEco[civEn] ?? []) {
    if (row.source === 'team' || row.age > 1) continue;
    for (const ef of row.effects) {
      if (ef.kind === 'res' && Number.isFinite(ef.v)) {
        if (ef.res === 299 && ef.op === 'add') shipFoodDeposit += ef.v! / 100;
        else if (ef.res === 298 && ef.op === 'set') varangianGold = ef.v! / 100;
        else if (ef.res === 219 && ef.op === 'mul' && ef.v! > 0) mul(shipWork, 'mayan-fish', ef.v!);
        continue;
      }
      if (ef.kind !== 'attr' || !ef.attr || !Number.isFinite(ef.v)) continue;
      const hit = ef.target === `unit:${fish.unit}` || (shipClass !== undefined && ef.target === `class:${shipClass}`);
      if (!hit) continue;
      const k = ef.target!;
      if (ef.attr === 'workRate' && ef.op === 'mul' && ef.v! > 0) mul(shipWork, k, ef.v!);
      else if (ef.attr === 'carry') {
        if (ef.op === 'mul' && ef.v! > 0) mul(shipCarryMul, k, ef.v!);
        else if (ef.op === 'add') shipCarryAdd[k] = (shipCarryAdd[k] ?? 0) + ef.v!;
      } else if (ef.attr === 'speed' && ef.op === 'mul' && ef.v! > 0) mul(shipSpeed, k, ef.v!);
    }
  }
  const uKey = `unit:${fish.unit}`;
  const cKey = shipClass === undefined ? '' : `class:${shipClass}`;
  const workRate = fish.workRate * (fish.deepFishMultiplier ?? 1) * (shipWork[uKey] ?? 1) * (cKey ? (shipWork[cKey] ?? 1) : 1) * (shipWork['mayan-fish'] ?? 1);
  const carry = fish.carry * (shipCarryMul[uKey] ?? 1) * (cKey ? (shipCarryMul[cKey] ?? 1) : 1) + (shipCarryAdd[uKey] ?? 0) + (cKey ? (shipCarryAdd[cKey] ?? 0) : 0);
  const speed = fish.speed * (shipSpeed[uKey] ?? 1) * (cKey ? (shipSpeed[cKey] ?? 1) : 1);
  const perSecond = effectiveGatherRate({ workRate, carry, speed, walkTiles: fishWalk });
  const foodPerShipPerMin = perSecond * 60 * (1 + shipFoodDeposit);
  return { foodPerShipPerMin, goldPerShipPerMin: foodPerShipPerMin * varangianGold, ratioGold: varangianGold };
}

/** 读取己方团队船坞费用效果（issue 2752：对齐 civEvaluationNavalEco / construction / strategyBlackForestChoke）。 */
function resolveTeamDockWoodQuote(core: Core, civEn: string): { readonly cost: number; readonly teamDiscountApplied: boolean } {
  const dock = core.buildingById[45]!;
  const teamCostEco = (DAT.civs[civEn]?.team?.eco ?? []).filter((e) => isUnitCostAttribute(e.a));
  const teamTechs = teamCostEco.length
    ? [{ id: 0, en: `${civEn}-team`, zh: '团队加成', effects: teamCostEco }]
    : [];
  const baseCost = unitCost(dock, civEn, 1, []).cost.Wood ?? 150;
  const effCost = unitCost(dock, civEn, 1, teamTechs).cost.Wood ?? baseCost;
  return { cost: effCost, teamDiscountApplied: effCost < baseCost - EPS };
}

function buildCivRow(core: Core, civEn: string, fishDist: number | null, boats: number, farmWood: number, farmFood: number): NomadDockCivCompareRow {
  const civZh = civByEn(civEn)?.zh ?? civEn;
  const dockWood = resolveTeamDockWoodQuote(core, civEn).cost;
  const boatWood = unitCost(core.unitById[13]!, civEn, 1, []).cost.Wood ?? 75;
  const totalWood = dockWood + boats * boatWood;
  const baseTt = core.unitById[13]?.tt ?? 40;
  const trainTimeSec = baseTt / resolveDockWorkRateMulDark(civEn);
  if (fishDist === null) {
    return { civEn, civZh, dockWood, boatWood, totalWood, trainTimeSec, foodPerShipPerMin: null, goldPerShipPerMin: null, paybackMinutes: null };
  }
  const r = computeDarkAgeDeepFishRates(civEn, fishDist);
  const paybackMinutes = solveDockWoodPaybackMinutes(boats, trainTimeSec, r.foodPerShipPerMin, farmWood, farmFood, totalWood);
  return { civEn, civZh, dockWood, boatWood, totalWood, trainTimeSec, foodPerShipPerMin: r.foodPerShipPerMin, goldPerShipPerMin: r.goldPerShipPerMin, paybackMinutes };
}

const SPOTLIGHT_CIVS = ['Italians', 'Dravidians', 'Malians', 'Danes', 'Japanese', 'Berbers', 'Persians', 'Varangians', 'Vikings'] as const;

export function computeNomadDock(
  state: NomadDockState,
  civ: string,
  model: MapPhysicalModel | null,
  core: Core,
  trees: Trees,
): NomadDockComputation {
  const effectiveFishDist = state.fishDist.source === 'custom'
    ? state.fishDist.value
    : resolveNomadFishSampleDist(model, state.fishTier);
  const baselineDockWood = core.buildingById[45]?.cost.Wood ?? 150;
  const baselineBoatWood = core.unitById[13]?.cost.Wood ?? 75;
  const baselineTotalWood = baselineDockWood + state.boats * baselineBoatWood;
  const baseTrainTimeSec = core.unitById[13]?.tt ?? 40;

  const dockQuote = resolveTeamDockWoodQuote(core, civ);
  const dockWood = dockQuote.cost;
  const boatWood = unitCost(core.unitById[13]!, civ, 1, []).cost.Wood ?? baselineBoatWood;
  const totalWoodInvest = dockWood + state.boats * boatWood;
  const trainTimeSec = baseTrainTimeSec / resolveDockWorkRateMulDark(civ);

  const farmFoodRes = evaluateFarmFoodForKnown({ core, trees }, '', new Set());
  const farmFood = farmFoodRes.value !== null && farmFoodRes.value > 0 ? farmFoodRes.value : 175;
  const farmWood = core.buildingById[50]?.cost.Wood ?? 60;
  const firstRingFarmRatePerMin = computeFirstRingFarmRatePerMin();

  if (effectiveFishDist === null) {
    return {
      fishDistReady: false, effectiveFishDist: null,
      distIsSampleDefault: state.fishDist.source === 'sample_default',
      dockWood, boatWood, totalWoodInvest, trainTimeSec,
      baselineDockWood, baselineBoatWood, baselineTotalWood,
      baselineShipFoodPerMin: null, baselinePaybackMinutes: null,
      farmFood, farmWood, firstRingFarmRatePerMin,
      selfShipFoodPerMin: null, selfShipGoldPerMin: 0,
      fullFleetFoodPerMin: null, farmersEq: null, woodSavedPerMin: null, paybackMinutes: null,
      timeline: [], selectedMinutePoint: null,
      compareCivRows: SPOTLIGHT_CIVS.map((en) => buildCivRow(core, en, null, state.boats, farmWood, farmFood)),
      teamDockDiscountApplied: dockQuote.teamDiscountApplied,
      isMalayFishTrapNote: civ === 'Malay',
    };
  }

  const fishWalk = effectiveFishDist;
  const baselineRates = computeDarkAgeDeepFishRates('', fishWalk);
  const baselineShipFoodPerMin = baselineRates.foodPerShipPerMin;
  const baselinePaybackMinutes = solveDockWoodPaybackMinutes(state.boats, baseTrainTimeSec, baselineShipFoodPerMin, farmWood, farmFood, baselineTotalWood);

  const selfRates = computeDarkAgeDeepFishRates(civ, fishWalk);
  const selfShipFoodPerMin = selfRates.foodPerShipPerMin;
  const selfShipGoldPerMin = selfRates.goldPerShipPerMin;
  const fullFleetFoodPerMin = selfShipFoodPerMin * state.boats;
  const farmersEq = firstRingFarmRatePerMin > EPS ? fullFleetFoodPerMin / firstRingFarmRatePerMin : 0;
  const woodSavedPerMin = fullFleetFoodPerMin * (farmWood / farmFood);
  const paybackMinutes = solveDockWoodPaybackMinutes(state.boats, trainTimeSec, selfShipFoodPerMin, farmWood, farmFood, totalWoodInvest);

  const makePoint = (minute: number): NomadDockTimelinePoint => {
    const shipSeconds = cumulativeShipSeconds(state.boats, trainTimeSec, minute * 60);
    const extraFishFood = shipSeconds * (selfShipFoodPerMin / 60);
    const woodSavedEq = extraFishFood * (farmWood / farmFood);
    return { minute, shipSeconds, extraFishFood, woodSavedEq };
  };
  const timelineMinutes = [...new Set([5, 10, 15, state.minutes])].sort((a, b) => a - b);
  const timeline = timelineMinutes.map(makePoint);
  const selectedMinutePoint = makePoint(state.minutes);
  const compareCivRows = SPOTLIGHT_CIVS.map((en) => buildCivRow(core, en, fishWalk, state.boats, farmWood, farmFood));

  return {
    fishDistReady: true, effectiveFishDist,
    distIsSampleDefault: state.fishDist.source === 'sample_default',
    dockWood, boatWood, totalWoodInvest, trainTimeSec,
    baselineDockWood, baselineBoatWood, baselineTotalWood,
    baselineShipFoodPerMin, baselinePaybackMinutes,
    farmFood, farmWood, firstRingFarmRatePerMin,
    selfShipFoodPerMin, selfShipGoldPerMin,
    fullFleetFoodPerMin, farmersEq, woodSavedPerMin, paybackMinutes,
    timeline, selectedMinutePoint, compareCivRows,
    teamDockDiscountApplied: dockQuote.teamDiscountApplied,
    isMalayFishTrapNote: civ === 'Malay',
  };
}

const DOCK_UNIQUE_LABEL_OVERRIDE: Readonly<Record<number, string>> = {
  1750: '楼船（达罗毗荼，帝王）',
  1948: '楼船（东亚攻城舰，帝王）',
};

function deriveDockUniqueWarships(
  core: Core,
  trees: Trees,
  civEn: string,
): { readonly base: readonly string[]; readonly full: readonly string[] } {
  const dock = (Object.hasOwn(trees.t, civEn) ? trees.t[civEn] : undefined)?.find((b) => b[0] === 45);
  if (!dock) return { base: [], full: [] };
  const base: string[] = [];
  const full: string[] = [];
  const seen = new Set<number>();
  for (const cell of dock[3]) {
    if (cell[2] !== 'u' || cell[4] !== 1) continue;
    const uid = cell[3];
    if (seen.has(uid)) continue;
    const u = core.unitById[uid];
    if (!u || (u.type !== 'UniqueUnit' && u.type !== 'RegionalUnit')) continue;
    seen.add(uid);
    const ageZh = u.age === 2 ? '封建' : u.age === 3 ? '城堡' : '帝王';
    const label = DOCK_UNIQUE_LABEL_OVERRIDE[uid] ?? `${u.zh}（${ageZh}）`;
    full.push(label);
    if (u.age <= 3 || uid === 1750) base.push(label);
  }
  return { base, full };
}

export const NOMAD_WARSHIP_BONUS_RULES = {
  includeKeywords: ['战船', '船只', '船舰', '喷火船', '德罗蒙战舰', '楼船', '长船', '箭船', '炮舰', '投石战舰', '修船厂', '干船坞', '修船', '码头', '船坞'],
  excludeKeywords: ['捕鱼船', '渔船', '运输船', '贸易船', '养鱼场', '提供的人口空间', '提供的食物'],
} as const;

export function matchesNomadWarshipBonus(line: string): boolean {
  return NOMAD_WARSHIP_BONUS_RULES.includeKeywords.some((k) => line.includes(k))
    && !NOMAD_WARSHIP_BONUS_RULES.excludeKeywords.some((k) => line.includes(k));
}

function resolveWarshipBonusNote(civEn: string): string | null {
  const c = civByEn(civEn);
  if (!c) return null;
  const hit = [...c.bon, c.tb].filter(matchesNomadWarshipBonus);
  return hit.length > 0 ? hit.join('；') : null;
}

export function buildNomadDockMatrix56(core: Core, trees: Trees, fishDist: number | null = 3.71): readonly NomadDockMatrixRow[] {
  const farmFoodRes = evaluateFarmFoodForKnown({ core, trees }, '', new Set());
  const farmFood = farmFoodRes.value !== null && farmFoodRes.value > 0 ? farmFoodRes.value : 175;
  const farmWood = core.buildingById[50]?.cost.Wood ?? 60;
  const baseTt = core.unitById[13]?.tt ?? 40;

  return civs.map((c) => {
    const dockQuote = resolveTeamDockWoodQuote(core, c.en);
    const dockWood = dockQuote.cost;
    const boatWood = unitCost(core.unitById[13]!, c.en, 1, []).cost.Wood ?? 75;
    const totalWood4 = dockWood + 4 * boatWood;
    const trainTimeSec = baseTt / resolveDockWorkRateMulDark(c.en);
    const rates = fishDist !== null ? computeDarkAgeDeepFishRates(c.en, fishDist) : null;
    const payback4Min = rates ? solveDockWoodPaybackMinutes(4, trainTimeSec, rates.foodPerShipPerMin, farmWood, farmFood, totalWood4) : null;
    const hasDemoRaft = unitUsableInAge(core, trees, c.en, 1104, 2);
    const hasFireGalley = unitUsableInAge(core, trees, c.en, 1103, 2);
    const unique = deriveDockUniqueWarships(core, trees, c.en);
    const hasGalleon = unitUsableInAge(core, trees, c.en, 442, 4);
    const hasCarrack = unitUsableInAge(core, trees, c.en, 2628, 4);
    const hasFastFireShip = unitUsableInAge(core, trees, c.en, 532, 4);
    const hasDragonShip = unitUsableInAge(core, trees, c.en, 1302, 4);
    const hasHeavyDemoShip = unitUsableInAge(core, trees, c.en, 528, 4);
    const hasShipwright = techUsableInAge(core, trees, c.en, 373, 4);
    const hasDryDock = techUsableInAge(core, trees, c.en, 375, 4);
    const hasCarvelHull = techUsableInAge(core, trees, c.en, 907, 4);
    const hasClinkerConstruction = techUsableInAge(core, trees, c.en, 908, 3);
    const warshipBonusNote = resolveWarshipBonusNote(c.en);

    const colA = `坞 ${dockWood} / 船 ${boatWood} · 4 船 ${totalWood4} 木`;
    const colB = rates
      ? `${rates.foodPerShipPerMin.toFixed(2)} 食/分${payback4Min !== null ? ` · 回本 ${payback4Min.toFixed(2)} 分` : ''}${rates.goldPerShipPerMin > 0 ? ` · 副产 ${rates.goldPerShipPerMin.toFixed(2)} 金/分` : ''}`
      : '待加载水路距离';
    const fireTxt = hasDragonShip ? '龙舟（替代快速喷火船）' : `快速喷火船${hasFastFireShip ? '有' : '无'}`;
    const colC = !hasDemoRaft && unique.base.length > 0
      ? `爆破筏无 · ${unique.base.join('、')} · 大型战舰${hasGalleon ? '有' : '无'} · 大帆船${hasCarrack ? '有' : '无'} · ${fireTxt}`
      : `爆破筏${hasDemoRaft ? '有' : '无'} · 火艨艟${hasFireGalley ? '有' : '无'}${unique.base.length > 0 ? ` · ${unique.base[0]}` : ''} · 大帆船${hasCarrack ? '有' : '无'}${hasDragonShip ? ` · ${fireTxt}` : ''} · 造船匠${hasShipwright ? '有' : '无'}`;
    return {
      civEn: c.en, civZh: c.zh, cols: [colA, colB, colC],
      dockWood, boatWood, totalWood4, trainTimeSec,
      foodPerShipPerMin: rates?.foodPerShipPerMin ?? null,
      goldPerShipPerMin: rates?.goldPerShipPerMin ?? 0,
      payback4Min, teamDockDiscountApplied: dockQuote.teamDiscountApplied, hasDemoRaft, hasFireGalley,
      uniqueWarships: unique.base,
      uniqueWarshipsFull: unique.full,
      hasGalleon, hasCarrack, hasFastFireShip, hasDragonShip, hasHeavyDemoShip, hasShipwright, hasDryDock, hasCarvelHull, hasClinkerConstruction, warshipBonusNote,
    };
  });
}

export function buildNomadDockRowEvidence(row: NomadDockMatrixRow): ResolvedEvidenceDetail {
  const goldTxt = row.goldPerShipPerMin > 0 ? `，单船副产 ${row.goldPerShipPerMin.toFixed(2)} 金/分（不计入回本）` : '';
  const pbTxt = row.payback4Min !== null ? `，4 船折木回本 ${row.payback4Min.toFixed(2)} 分` : '';
  const demoTxt = row.hasDemoRaft ? '有爆破筏' : '无爆破筏';
  const uniqueTxt = row.uniqueWarshipsFull.length > 0 ? `；独舰：${row.uniqueWarshipsFull.join('、')}` : '';
  const fireTxt = row.hasDragonShip ? '龙舟（替代快速喷火船）' : `快速喷火船${row.hasFastFireShip ? '有' : '无'}`;
  const impTxt = `帝王水军：大型战舰${row.hasGalleon ? '有' : '无'}、大帆船${row.hasCarrack ? '有' : '无'}、${fireTxt}、重型爆破船${row.hasHeavyDemoShip ? '有' : '无'}、造船匠${row.hasShipwright ? '有' : '无'}、干船坞${row.hasDryDock ? '有' : '无'}、外板平接船体${row.hasCarvelHull ? '有' : '无'}、鱼鳞式建造法（城堡）${row.hasClinkerConstruction ? '有' : '无'}`;
  const bonusTxt = row.warshipBonusNote ? `；战船加成：${row.warshipBonusNote}` : '';
  return {
    id: `row:${row.civEn}`,
    subject: `${row.civZh}黑暗抢海与水战护海`,
    condition: '黑暗时代单船坞 4 艘渔船、封建基础水军与帝王水军准入核对',
    dataBasis: `船坞 ${row.dockWood} 木、渔船 ${row.boatWood} 木（4 船 ${row.totalWood4} 木），单船训练 ${row.trainTimeSec.toFixed(2)} 秒${row.foodPerShipPerMin !== null ? `，单船鱼食 ${row.foodPerShipPerMin.toFixed(2)} 食/分` : ''}${goldTxt}${pbTxt}；封建水军：${demoTxt}、火艨艟${row.hasFireGalley ? '有' : '无'}${uniqueTxt}；${impTxt}${bonusTxt}。`,
    version: 'DE Update 188329',
    sourceLabel: '游戏数据船坞费用、渔船采集与科技树',
    participates: 'calculated',
  };
}
