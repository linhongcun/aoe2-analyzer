/**
 * 游牧专题一「抢海渔业账」纯领域引擎（issue 2645，懒加载隔离）。
 * 严禁导入 src/domain/buildSimPhysics.ts（避免触发 #/sandbox?map=arena 27 > 26 分块回归）。
 * 独立使用 FARM_PHYSICS 复算首圈农田速率，并在单测与 calibratedFarmRate 校验误差 < 1e-12。
 */
import { civByEn, civs, type Core } from '../data';
import { ECO } from '../data/eco';
import { FARM_PHYSICS } from './farmPhysicsConstants';
import { evaluateFarmFoodForKnown } from './foodAmountFacts';
import { effectiveGatherRate } from './gatherRate';
import type { MapPhysicalModel } from './mapModelTypes';
import {
  parseStrictIntParam,
  parseSourcedNumberParam,
  unitUsableInAge,
  type StrategySourcedValue,
} from './strategyMatrixHelpers';
import type { StrategyInvalidField } from './strategyRoute';
import type { Trees } from './types';
import { unitCost } from './unitCost';

export type FishDistanceTier = 'nearest1' | 'nearest2' | 'nearest3';
export const NOMAD_DOCK_OWN_QUERY_KEYS = ['boats', 'ftier', 'fdist', 'fsrc', 'min'] as const;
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
  readonly foodPerShipPerMin: number | null;
  readonly goldPerShipPerMin: number | null;
}

export interface NomadDockComputation {
  readonly fishDistReady: boolean;
  readonly effectiveFishDist: number | null;
  readonly distIsSampleDefault: boolean;
  readonly dockWoodBase: number;
  readonly boatWoodBase: number;
  readonly totalWoodInvest: number;
  readonly trainTimeSec: number;
  readonly farmFood: number;
  readonly farmWood: number;
  readonly firstRingFarmRatePerMin: number;
  readonly baseShipFoodPerMin: number | null;
  readonly fullFleetFoodPerMin: number | null;
  readonly farmersEq: number | null;
  readonly woodSavedPerMin: number | null;
  readonly paybackMinutes: number | null;
  readonly timeline: readonly NomadDockTimelinePoint[];
  readonly selectedMinutePoint: NomadDockTimelinePoint | null;
  readonly selfCivRow: NomadDockCivCompareRow;
  readonly oppCivRow: NomadDockCivCompareRow;
  readonly compareCivRows: readonly NomadDockCivCompareRow[];
}

export interface NomadDockMatrixRow {
  readonly civEn: string;
  readonly civZh: string;
  readonly cols: readonly [string, string, string];
  readonly dockWood: number;
  readonly boatWood: number;
  readonly hasDemoRaft: boolean;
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
  const boats = parseStrictIntParam(sp, 'boats', '渔船数量', 1, 12, 4, invalid, 'st-dock-boats');
  const minutes = parseStrictIntParam(sp, 'min', '观察时长', 1, 60, 10, invalid, 'st-dock-min');

  let fishTier: FishDistanceTier = 'nearest1';
  const tierVals = sp.getAll('ftier');
  if (tierVals.length > 1) {
    invalid.push({ param: 'ftier', fieldId: 'st-dock-ftier', label: '鱼距档位', reason: '参数 ftier 重复出现。' });
  } else if (tierVals.length === 1) {
    const v = (tierVals[0] ?? '').trim();
    if (v === 'nearest1' || v === 'nearest2' || v === 'nearest3') fishTier = v;
    else invalid.push({ param: 'ftier', fieldId: 'st-dock-ftier', label: '鱼距档位', reason: `鱼距档位「${v}」无效。` });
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
  // 在每个新船出海时刻 t_k = k * trainTimeSec 检查累计船秒是否已达标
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

/** 黑暗时代深海鱼单船产食/副产金（零引入 productionSupplyGather，防拆分污染 index mapDeps）。 */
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

function buildCivRow(core: Core, civEn: string, fishDist: number | null): NomadDockCivCompareRow {
  const civZh = civByEn(civEn)?.zh ?? civEn;
  const dockWood = unitCost(core.buildingById[45]!, civEn, 1, []).cost.Wood ?? 150;
  const boatWood = unitCost(core.unitById[13]!, civEn, 1, []).cost.Wood ?? 75;
  if (fishDist === null) {
    return { civEn, civZh, dockWood, boatWood, foodPerShipPerMin: null, goldPerShipPerMin: null };
  }
  const r = computeDarkAgeDeepFishRates(civEn, fishDist);
  return { civEn, civZh, dockWood, boatWood, foodPerShipPerMin: r.foodPerShipPerMin, goldPerShipPerMin: r.goldPerShipPerMin };
}

const SPOTLIGHT_CIVS = ['Malians', 'Italians', 'Vikings', 'Japanese', 'Dravidians', 'Berbers', 'Danes', 'Varangians'] as const;

export function computeNomadDock(
  state: NomadDockState,
  civ: string,
  opp: string,
  model: MapPhysicalModel | null,
  core: Core,
  trees: Trees,
): NomadDockComputation {
  const effectiveFishDist = state.fishDist.source === 'custom'
    ? state.fishDist.value
    : resolveNomadFishSampleDist(model, state.fishTier);
  const dockWoodBase = core.buildingById[45]?.cost.Wood ?? 150;
  const boatWoodBase = core.unitById[13]?.cost.Wood ?? 75;
  const trainTimeSec = core.unitById[13]?.tt ?? 40;
  const totalWoodInvest = dockWoodBase + state.boats * boatWoodBase;

  const farmFoodRes = evaluateFarmFoodForKnown({ core, trees }, '', new Set());
  const farmFood = farmFoodRes.value !== null && farmFoodRes.value > 0 ? farmFoodRes.value : 175;
  const farmWood = core.buildingById[50]?.cost.Wood ?? 60;
  const firstRingFarmRatePerMin = computeFirstRingFarmRatePerMin();

  // issue 2645 R1 P1-1: 样本模式缺值时严禁回退单挑 3.71 格，暂停全部鱼距相关读数。
  if (effectiveFishDist === null) {
    return {
      fishDistReady: false,
      effectiveFishDist: null,
      distIsSampleDefault: state.fishDist.source === 'sample_default',
      dockWoodBase, boatWoodBase, totalWoodInvest, trainTimeSec,
      farmFood, farmWood, firstRingFarmRatePerMin,
      baseShipFoodPerMin: null, fullFleetFoodPerMin: null, farmersEq: null, woodSavedPerMin: null, paybackMinutes: null,
      timeline: [], selectedMinutePoint: null,
      selfCivRow: buildCivRow(core, civ, null),
      oppCivRow: buildCivRow(core, opp, null),
      compareCivRows: SPOTLIGHT_CIVS.map((en) => buildCivRow(core, en, null)),
    };
  }

  const fishWalk = effectiveFishDist;
  const genericRates = computeDarkAgeDeepFishRates('', fishWalk);
  const baseShipFoodPerMin = genericRates.foodPerShipPerMin;
  const fullFleetFoodPerMin = baseShipFoodPerMin * state.boats;
  const farmersEq = firstRingFarmRatePerMin > EPS ? fullFleetFoodPerMin / firstRingFarmRatePerMin : 0;
  const woodSavedPerMin = fullFleetFoodPerMin * (farmWood / farmFood);
  const paybackMinutes = solveDockWoodPaybackMinutes(state.boats, trainTimeSec, baseShipFoodPerMin, farmWood, farmFood, totalWoodInvest);

  const makePoint = (minute: number): NomadDockTimelinePoint => {
    const shipSeconds = cumulativeShipSeconds(state.boats, trainTimeSec, minute * 60);
    const extraFishFood = shipSeconds * (baseShipFoodPerMin / 60);
    const woodSavedEq = extraFishFood * (farmWood / farmFood);
    return { minute, shipSeconds, extraFishFood, woodSavedEq };
  };
  const timeline = [5, 10, 15].map(makePoint);
  const selectedMinutePoint = makePoint(state.minutes);
  const selfCivRow = buildCivRow(core, civ, fishWalk);
  const oppCivRow = buildCivRow(core, opp, fishWalk);
  const compareCivRows = SPOTLIGHT_CIVS.map((en) => buildCivRow(core, en, fishWalk));

  return {
    fishDistReady: true,
    effectiveFishDist,
    distIsSampleDefault: state.fishDist.source === 'sample_default',
    dockWoodBase, boatWoodBase, totalWoodInvest, trainTimeSec,
    farmFood, farmWood, firstRingFarmRatePerMin,
    baseShipFoodPerMin, fullFleetFoodPerMin, farmersEq, woodSavedPerMin, paybackMinutes,
    timeline, selectedMinutePoint, selfCivRow, oppCivRow, compareCivRows,
  };
}

export function buildNomadDockMatrix56(core: Core, trees: Trees): readonly NomadDockMatrixRow[] {
  return civs.map((c) => {
    const dockWood = unitCost(core.buildingById[45]!, c.en, 1, []).cost.Wood ?? 150;
    const boatWood = unitCost(core.unitById[13]!, c.en, 1, []).cost.Wood ?? 75;
    const hasDemoRaft = unitUsableInAge(core, trees, c.en, 1104, 2);
    return {
      civEn: c.en,
      civZh: c.zh,
      cols: [
        `首座船坞 ${dockWood} 木`,
        `每艘渔船 ${boatWood} 木`,
        hasDemoRaft ? '封建爆破筏 · 可训练' : '封建爆破筏 · 不可训练',
      ],
      dockWood, boatWood, hasDemoRaft,
    };
  });
}
