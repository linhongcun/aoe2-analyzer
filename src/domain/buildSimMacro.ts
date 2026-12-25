/**
 * 中前期多 TC 纵深三层宏观账本、稀疏关键帧采样、确定性动态配工与文明折后 TC 木费（issue 1955）。
 * 纯领域模块：零 React / CORE 依赖；对 buildSim / buildOrder 仅使用 import type，零静态环。
 */
import type { Task } from './buildOrder';
import type { EcoData, MacroHorizonTrace, MacroLedgerSample, Res, Stock } from './buildSim';
import type { FarmRingEndSummary } from './buildSimFarmRings';
import type { WoodlineEndZoneSnapshot } from './buildSimWoodline';
import { applyEffects, baseMods } from './buildSimEffects';
import { applyAggregatedResource } from './unitCost';

const RES4: readonly Res[] = ['food', 'wood', 'gold', 'stone'];
const EPS = 1e-9;
const r1 = (x: number) => Math.round(x * 10) / 10;

const ECO_BUILDING_IDS: ReadonlySet<number> = new Set([50, 68, 70, 84, 109, 116, 137, 562, 584, 1187, 1734, 1808, 2556]);
const ECO_TECH_EXTRA_IDS: ReadonlySet<number> = new Set([22, 101, 102, 103, 506]);
const ECO_UNIT_IDS: ReadonlySet<number> = new Set([13, 83]);

const zeroStock = (): Stock => ({ food: 0, wood: 0, gold: 0, stone: 0 });
const cloneStock = (s: Readonly<Stock>): Stock => ({ food: s.food, wood: s.wood, gold: s.gold, stone: s.stone });

function addInto(dst: Stock, src: Readonly<Partial<Stock>>) {
  if (src.food) dst.food += src.food;
  if (src.wood) dst.wood += src.wood;
  if (src.gold) dst.gold += src.gold;
  if (src.stone) dst.stone += src.stone;
}

const tcWoodCostCache = new WeakMap<EcoData, Map<string, number>>();

/**
 * 按固定 eco.json 数据派生指定文明在目标时代的城镇中心折后木费（零硬编码，带 WeakMap 缓存）。
 * 覆盖不列颠城堡+ 137.5 木（tech 381）、马里 234 木（275×0.85=233.75 经 roundHalfPrice，与 buildSim/malians197 一致）及通用 275 木。
 */
export function effectiveTcWoodCost(eco: EcoData, civ: string, targetAge: number): number {
  const base = eco.buildings[109]?.cost.Wood ?? 275;
  if (!civ || civ === 'Generic') return base;
  let byKey = tcWoodCostCache.get(eco);
  if (!byKey) tcWoodCostCache.set(eco, (byKey = new Map()));
  const key = `${civ}:${targetAge}`;
  const cached = byKey.get(key);
  if (cached !== undefined) return cached;
  const cls = eco.buildings[109]?.class ?? 3;
  const m = baseMods();
  const rows = (eco.civEco[civ] ?? []).filter((r) => r.source !== 'team' && r.age <= targetAge);
  for (const r of rows) {
    applyEffects(
      m,
      r.effects.filter((e) => e.kind !== 'freeTech'),
      { buildingWood: civ === 'Malians' },
    );
  }
  const mul = m.costMul['unit:109'];
  const buildingWood = m.buildingWoodCost[cls];
  const raw = (mul?.all ?? 1) * (mul?.wood ?? 1);
  const factor = buildingWood !== undefined ? Math.round(raw * buildingWood * 1e6) / 1e6 : raw;
  const add = m.costAdd['unit:109']?.wood;
  const out = applyAggregatedResource(base, { ...(add !== undefined ? { add } : {}), ...(factor !== 1 ? { factor } : {}) }, false);
  byKey.set(key, out);
  return out;
}

/** 将单笔资源支出互斥归类至第 3 层宏观账本：经济扩张投资 spentEco 或军事投入 spentMilitary。 */
export function classifySpendCategory(kind: 'unit' | 'building' | 'tech' | 'up', id: number, eco: EcoData): 'eco' | 'military' {
  if (kind === 'unit') return ECO_UNIT_IDS.has(id) ? 'eco' : 'military';
  if (kind === 'building') return ECO_BUILDING_IDS.has(id) ? 'eco' : 'military';
  if (kind === 'tech') return Boolean(eco.ecoTechs[id]) || ECO_TECH_EXTRA_IDS.has(id) ? 'eco' : 'military';
  return 'military';
}

export interface DynamicTargetHint {
  readonly requiredExact: Readonly<Record<Res, number>>;
  readonly landing: Readonly<Record<Res, number>>;
  readonly foodRatePerVilPerMin: number;
  readonly militaryFoodSpendPerMin: number;
}

export interface DynamicAssignInput {
  readonly alloc: Readonly<Record<Task, number>>;
  readonly stock: Readonly<Stock>;
  readonly activeTcCount: number;
  readonly villagerFoodCost: number;
  readonly farmWoodCost: number;
  readonly activeFarmPlots: number;
  readonly pendingFarms: number;
  readonly borrowedFarmBuilders: number;
  readonly hint?: DynamicTargetHint;
  readonly overrideTask?: Task;
}

const FOOD_TASKS: readonly Task[] = ['sheep', 'boar', 'deer', 'hunt', 'berries', 'farm', 'fish'];
const SHARE_TIE_ORDER: readonly Res[] = ['wood', 'food', 'gold', 'stone'];

/**
 * 纵深延展段纯确定性动态配工规则（零随机性）：
 * 1) 支持测试夹具 overrideTask；
 * 2) 保障伐木底线（覆盖农田新建/续种、补房与军事木耗）；
 * 3) 优先满足全部运行 TC 产民 + 军事耗粮所需的农田岗位（木不足且无空闲田时先派伐木）；
 * 4) 余量按目标占比最大相对缺口（同值 wood -> farm -> gold -> stone）确定性选岗。
 */
export function chooseDynamicWorkerTask(input: DynamicAssignInput): Task {
  if (input.overrideTask) return input.overrideTask;

  const { alloc, stock, activeTcCount, villagerFoodCost, farmWoodCost, activeFarmPlots, pendingFarms, borrowedFarmBuilders, hint } = input;
  const curFood = FOOD_TASKS.reduce((s, k) => s + alloc[k], 0);
  const curWood = alloc.wood;
  const curGold = alloc.gold;
  const curStone = alloc.stone;

  const foodRate = Math.max(10, hint?.foodRatePerVilPerMin ?? 20);
  const tcFoodPerMin = activeTcCount * villagerFoodCost * 2.4;
  const milFoodPerMin = hint?.militaryFoodSpendPerMin ?? 0;
  const tcAndMilFoodVils = (tcFoodPerMin + milFoodPerMin) / foodRate;
  const targetFoodW = Math.max(hint?.requiredExact.food ?? 0, tcAndMilFoodVils, activeTcCount * 6);

  const landingWood = hint?.landing.wood ?? 6;
  const minWoodFloor = Math.max(landingWood, Math.ceil(alloc.farm * 0.35), activeTcCount * 2 + 2);
  const targetWoodW = Math.max(hint?.requiredExact.wood ?? 0, minWoodFloor, targetFoodW * 0.45);
  const targetGoldW =
    (hint?.requiredExact.gold ?? 0) > EPS || (hint?.landing.gold ?? 0) > 0 ? Math.max(hint?.requiredExact.gold ?? 0, hint?.landing.gold ?? 0) : 0;
  const targetStoneW =
    (hint?.requiredExact.stone ?? 0) > EPS || (hint?.landing.stone ?? 0) > 0 ? Math.max(hint?.requiredExact.stone ?? 0, hint?.landing.stone ?? 0) : 0;

  const totalW = Math.max(EPS, targetFoodW + targetWoodW + targetGoldW + targetStoneW);
  const targetShare: Record<Res, number> = {
    food: targetFoodW / totalW,
    wood: targetWoodW / totalW,
    gold: targetGoldW / totalW,
    stone: targetStoneW / totalW,
  };

  const totalCur = Math.max(1, curFood + curWood + curGold + curStone);
  const curShare: Record<Res, number> = {
    food: curFood / totalCur,
    wood: curWood / totalCur,
    gold: curGold / totalCur,
    stone: curStone / totalCur,
  };

  const farmDemand = alloc.farm + borrowedFarmBuilders;
  const farmSupply = activeFarmPlots + pendingFarms;
  const hasFreeFarm = farmDemand < farmSupply;
  const canAffordFarm = stock.wood + EPS >= farmWoodCost;
  const farmQueuedWithoutWood = !hasFreeFarm && !canAffordFarm && farmDemand >= farmSupply;

  if (curWood < minWoodFloor) return 'wood';
  if ((hasFreeFarm || (curShare.food < targetShare.food - EPS && canAffordFarm)) && !farmQueuedWithoutWood) {
    return 'farm';
  }

  let bestRes: Res = 'wood';
  let bestGap = -Infinity;
  for (const r of SHARE_TIE_ORDER) {
    if (r === 'gold' && targetGoldW <= EPS) continue;
    if (r === 'stone' && targetStoneW <= EPS) continue;
    if (r === 'food' && farmQueuedWithoutWood) continue;
    const gap = targetShare[r] - curShare[r];
    if (gap > bestGap + EPS) {
      bestGap = gap;
      bestRes = r;
    }
  }
  return bestRes === 'food' ? 'farm' : bestRes;
}

export interface MacroSampleInput {
  readonly tick: number;
  readonly atSec: number;
  readonly reachedAge: 1 | 2 | 3 | 4;
  readonly activeTcCount: number;
  readonly aliveVillagers: number;
  readonly paidVillagers: number;
  readonly bonusVillagers: number;
  readonly byTask: Readonly<Record<Res | 'build' | 'idle', number>>;
  readonly stock: Readonly<Stock>;
  readonly force?: boolean;
}

const sameByTask = (a: Readonly<Record<Res | 'build' | 'idle', number>>, b: Readonly<Record<Res | 'build' | 'idle', number>>) =>
  a.food === b.food && a.wood === b.wood && a.gold === b.gold && a.stone === b.stone && a.build === b.build && a.idle === b.idle;

/** 三层宏观账本记录器（稀疏事件关键帧 + 1.0s 定期锚点，数学等价于全量 0.1s 数组）。 */
export function createMacroLedgerRecorder(opts: { horizonSec: number; startVillagers: number }) {
  const cumulativeGathered = zeroStock();
  const spentEco = zeroStock();
  const spentMilitary = zeroStock();
  const marketNet = zeroStock();
  const samples: MacroLedgerSample[] = [];
  let firstExtraTcStartAt: number | null = null;
  let autoFarmsBuilt = 0;
  let autoHousesBuilt = 0;
  let autoCampsBuilt = 0;
  let woodlineRefreshes = 0;
  let woodlineRefreshWoodSpent = 0;
  let woodlineRefreshBuildingId: number | null = null;
  let muleRelocations = 0;
  let muleRelocationDowntimeVilSec = 0;
  let autoFarmAnchorsBuilt = 0;
  let concurrentAutoHouseEvents = 0;
  let farmReseedWoodSpent = 0;
  let dirty = true;

  const onDeposit = (res: Res, amount: number) => {
    if (!(amount > EPS)) return;
    cumulativeGathered[res] += amount;
    dirty = true;
  };

  const addSpentEco = (cost: Readonly<Partial<Stock>>, atSec?: number) => {
    void atSec;
    addInto(spentEco, cost);
    if ((cost.food ?? 0) > EPS || (cost.wood ?? 0) > EPS || (cost.gold ?? 0) > EPS || (cost.stone ?? 0) > EPS) {
      dirty = true;
    }
  };

  const addSpentMilitary = (cost: Readonly<Partial<Stock>>) => {
    addInto(spentMilitary, cost);
    if ((cost.food ?? 0) > EPS || (cost.wood ?? 0) > EPS || (cost.gold ?? 0) > EPS || (cost.stone ?? 0) > EPS) {
      dirty = true;
    }
  };

  const onMarketTrade = (delta: Readonly<Stock>) => {
    for (const r of RES4) marketNet[r] += delta[r];
    dirty = true;
  };

  const noteExtraTcStart = (atSec: number) => {
    if (firstExtraTcStartAt === null) firstExtraTcStartAt = r1(atSec);
    dirty = true;
  };

  const noteAutoFarmBuilt = () => {
    autoFarmsBuilt++;
    dirty = true;
  };

  const noteAutoHouseBuilt = (wasConcurrent: boolean) => {
    autoHousesBuilt++;
    if (wasConcurrent) concurrentAutoHouseEvents++;
    dirty = true;
  };

  const noteAutoCampBuilt = () => {
    autoCampsBuilt++;
    dirty = true;
  };

  const noteWoodlineRefreshWoodSpent = (woodSpent: number, buildingId: number) => {
    if (woodSpent > EPS) woodlineRefreshWoodSpent += woodSpent;
    if (woodlineRefreshBuildingId === null) woodlineRefreshBuildingId = buildingId;
    dirty = true;
  };

  const noteWoodlineRefreshCompleted = (buildingId: number) => {
    woodlineRefreshes++;
    woodlineRefreshBuildingId = buildingId;
    dirty = true;
  };

  const noteMuleRelocationCompleted = () => {
    muleRelocations++;
    dirty = true;
  };

  const addMuleRelocationDowntimeVilSec = (dtVilSec: number) => {
    if (!(dtVilSec > EPS)) return;
    muleRelocationDowntimeVilSec += dtVilSec;
    dirty = true;
  };

  const noteAutoFarmAnchorBuilt = () => {
    autoFarmAnchorsBuilt++;
    dirty = true;
  };

  const noteFarmReseedWood = (woodSpent: number, atSec?: number) => {
    if (!(woodSpent > EPS)) return;
    farmReseedWoodSpent += woodSpent;
    addSpentEco({ wood: woodSpent }, atSec);
  };

  const recordSampleIfNeeded = (input: MacroSampleInput) => {
    const prev = samples.length > 0 ? samples[samples.length - 1]! : null;
    const stateChanged =
      !prev ||
      prev.reachedAge !== input.reachedAge ||
      prev.activeTcCount !== input.activeTcCount ||
      prev.aliveVillagers !== input.aliveVillagers ||
      prev.paidVillagers !== input.paidVillagers ||
      prev.bonusVillagers !== input.bonusVillagers ||
      !sameByTask(prev.byTask, input.byTask);

    if (!input.force && !dirty && !stateChanged && input.tick % 10 !== 0) return;

    const atSec = r1(input.atSec);
    const frame: MacroLedgerSample = {
      atSec,
      reachedAge: input.reachedAge,
      activeTcCount: input.activeTcCount,
      aliveVillagers: input.aliveVillagers,
      startVillagers: opts.startVillagers,
      paidVillagers: input.paidVillagers,
      bonusVillagers: input.bonusVillagers,
      byTask: { ...input.byTask },
      cumulativeGathered: cloneStock(cumulativeGathered),
      stock: cloneStock(input.stock),
      spentEco: cloneStock(spentEco),
      spentMilitary: cloneStock(spentMilitary),
      marketNet: cloneStock(marketNet),
    };
    if (prev && Math.abs(prev.atSec - atSec) <= EPS) {
      samples[samples.length - 1] = frame;
    } else {
      samples.push(frame);
    }
    dirty = false;
  };

  const finish = (endSnapshots?: {
    readonly woodlineEndZones?: readonly WoodlineEndZoneSnapshot[];
    readonly farmRingSummary?: FarmRingEndSummary;
  }): MacroHorizonTrace => ({
    horizonSec: r1(opts.horizonSec),
    firstExtraTcStartAt,
    samples,
    autoFarmsBuilt,
    autoHousesBuilt,
    autoCampsBuilt,
    woodlineRefreshes,
    woodlineRefreshWoodSpent: r1(woodlineRefreshWoodSpent),
    woodlineRefreshBuildingId,
    muleRelocations,
    muleRelocationDowntimeVilSec: r1(muleRelocationDowntimeVilSec),
    autoFarmAnchorsBuilt,
    concurrentAutoHouseEvents,
    farmReseedWoodSpent: r1(farmReseedWoodSpent),
    ...(endSnapshots?.woodlineEndZones !== undefined ? { woodlineEndZones: endSnapshots.woodlineEndZones } : {}),
    ...(endSnapshots?.farmRingSummary !== undefined ? { farmRingSummary: endSnapshots.farmRingSummary } : {}),
  });

  return {
    onDeposit,
    addSpentEco,
    addSpentMilitary,
    onMarketTrade,
    noteExtraTcStart,
    noteAutoFarmBuilt,
    noteAutoHouseBuilt,
    noteAutoCampBuilt,
    noteWoodlineRefreshWoodSpent,
    noteWoodlineRefreshCompleted,
    noteMuleRelocationCompleted,
    addMuleRelocationDowntimeVilSec,
    noteAutoFarmAnchorBuilt,
    noteFarmReseedWood,
    recordSampleIfNeeded,
    finish,
  };
}
