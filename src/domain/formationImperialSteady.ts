/** 帝王 200 人口稳态农军分配求解器；复用持续生产真实引擎，严格毫人口定点守恒。 */
import { ECO } from '../data/eco';
import { DAT } from './datEffects';
import { evaluateFarmFood, FARM_BUILDING_ID } from './foodAmountFacts';
import {
  allocateFormationPop,
  computeFormationMinPop,
  type FormationAllocatedPopRow,
  type FormationBatchRole,
  type FormationPopAllocationResult,
  type FormationPopRowConstraint,
} from './formationBatchAlloc';
import type { FormationQueueRowSpec } from './formationBatchRoute';
import {
  findUnitPopReducingTechIds,
  RES_KEYS,
  solveContinuousAndLand,
  syncSupplyTechsForSteady,
  uniqueSortedIds,
  type SteadyProbeSummary,
  type SteadyRowMeta,
} from './formationImperialSteadySearch';
import { resolveDefaultImperialProductionTechs, type ImperialProductionTechResolution } from './formationProductionTechs';
import { FORMATION_STEADY_POP_CAP_MILLI, type FormationSteadyQueryValues } from './formationSteadyRoute';
import { VILLAGER_UNIT_ID } from './gameIds';
import {
  BUILDING_LIMIT,
  calculateProduction,
  effectiveProductionTechs,
  productionBuildings,
  productionTechs,
  type ProductionConfig,
  type ProductionContext,
  type ProductionResult,
} from './production';
import { topoSortByproductEdges } from './productionSupply';
import { normalizeProductionSupplyForContext } from './productionSupplyCodec';
import {
  DEFAULT_PRODUCTION_SUPPLY,
  type ProductionCalculateOptions,
  type ProductionSupplyConfig,
} from './productionSupplyTypes';
import type { GatherRes } from './realCost';
import { unitTrainCount } from './trainBatch';
import { POP_SPACE_SCALE, resolveEffectiveUnitPopSpaceMilli } from './unitPopulation';

export type FormationImperialSteadyStatus = 'ok' | 'hero-only' | 'unreachable' | 'insufficient-army' | 'invalid';
export type FormationFarmReseedEstimate =
  | { readonly kind: 'ok'; readonly foodPerFarm: number; readonly farmWoodCost: number; readonly woodPerMin: number; readonly villagersExact: number; readonly villagers: number; readonly referenceVillagerPopMilli: number; readonly referenceArmyPopMilli: number; readonly polishNote: boolean }
  | { readonly kind: 'zero-food' }
  | { readonly kind: 'unmodeled-khitans' }
  | { readonly kind: 'unmodeled-pending' }
  | { readonly kind: 'unavailable' };

export interface FormationImperialSteadyRow {
  readonly unitId: number;
  readonly unitZh: string;
  readonly building: number;
  readonly buildingZh: string;
  readonly count: number;
  readonly theoreticalCount: number | null;
  readonly continuousArmyPop: number;
  readonly villagersPerArmyPop: number;
  readonly popPerUnitMilli: number;
  readonly trainCount: number;
  readonly role: FormationBatchRole;
  readonly maxQty: number | null;
  readonly allocation: FormationAllocatedPopRow | null;
  readonly paused: boolean;
  readonly rebuildMinutes: number | null;
  readonly isBottleneck: boolean;
}

export interface FormationImperialSteadyAdjustment {
  readonly unitId: number;
  readonly unitZh: string;
  readonly building: number;
  readonly buildingZh: string;
  readonly fromCount: number;
  readonly toCount: number;
}

export interface FormationImperialSteadySuccess {
  readonly ok: true;
  readonly status: Exclude<FormationImperialSteadyStatus, 'invalid'>;
  readonly mode: FormationSteadyQueryValues['mode'];
  readonly popCapMilli: number;
  readonly heroPopMilli: number;
  /** 设施人口占用（毫人口，如葡萄牙大商站 20_000/座）；无设施外供时为 0。 */
  readonly facilityPopMilli: number;
  /** 捕鱼船人口占用（毫人口，1_000/艘）；无渔船外供时为 0。 */
  readonly fishingShipPopMilli: number;
  /** 扣除 heroPopMilli、facilityPopMilli、fishingShipPopMilli 后剩余人口池（毫人口，>= 0）。 */
  readonly popPoolMilli: number;
  /** 实际计入 200 人口守恒的总村民数：baseVillagers + reseedVillagersApplied。 */
  readonly villagers: number;
  /** 直接生产兵种所需村民数（等于 productionResult.total）。 */
  readonly baseVillagers: number;
  /** 闭环计入的补种伐木工人数（开环或未建模文明降级时恒为 0）。 */
  readonly reseedVillagersApplied: number;
  /** 农田补种闭环是否实际生效（closeFarmReseed === true 且 farmReseed.kind 为 'ok' | 'zero-food' 时为 true）。 */
  readonly farmReseedClosed: boolean;
  /** villagers * pvMilli（孟加拉大乘 0.9 同样作用于 reseedVillagersApplied）。 */
  readonly villagerPopMilli: number;
  readonly remainingPopMilli: number;
  readonly armyPopUsedMilli: number;
  readonly unspentPopMilli: number;
  readonly allocation: FormationPopAllocationResult | null;
  readonly rows: readonly FormationImperialSteadyRow[];
  readonly queueRows: readonly FormationQueueRowSpec[];
  /** 已同步 754/629/1061 供给科技，可直接送入 encodeProduction 生成去程 #/production 链接。 */
  readonly productionConfig: ProductionConfig;
  readonly productionResult: ProductionResult;
  readonly productionTechResolution: ImperialProductionTechResolution;
  readonly effectiveProductionTechIds: readonly number[];
  readonly minExactMilli: number;
  /** 空池、split 无根或 bldg 模式下为 null，绝不返回非正/极小虚假时长。 */
  readonly theoreticalRebuildMinutes: number | null;
  readonly actualRebuildMinutes: number | null;
  readonly hasPausedRows: boolean;
  readonly adjustments: readonly FormationImperialSteadyAdjustment[];
  readonly farmReseed: FormationFarmReseedEstimate;
}

export interface FormationImperialSteadyFailure {
  readonly ok: false;
  readonly status: 'invalid';
  readonly reason: string;
  readonly productionErrors: readonly string[];
}
export type FormationImperialSteadyResult = FormationImperialSteadySuccess | FormationImperialSteadyFailure;

export interface SolveFormationImperialSteadyInput {
  readonly ctx: ProductionContext;
  readonly civ: string;
  readonly refillUnitIds: readonly number[];
  readonly heroUnitIds?: readonly number[];
  readonly activePaidUnlockIds?: readonly number[];
  readonly activeCostTechIds?: readonly number[];
  readonly roleOverrides?: Readonly<Record<string, FormationBatchRole>>;
  readonly steady: FormationSteadyQueryValues;
  readonly manualQueueRows?: readonly FormationQueueRowSpec[];
  /** 是否启用农田补种木耗闭环（ADD-CL）。默认 false，保持与现网开环 100% 兼容。 */
  readonly closeFarmReseed?: boolean;
  /**
   * 可选通用外部供给配置（0–20 圣物、无神论、大乘与 6 大文明专属供给）。
   * - 未传（undefined）：沿用既有 Bengalis + steady.mahayana !== false 兼容逻辑，零回归；
   * - 传入时：为唯一供给真源，自动剥离异文明字段，并由本函数唯一负责将当前文明激活的
   *   vineyards(754) / paperMoney(629) / tuntian(1061) 同步写入 productionConfig.techs 与 effectiveProductionTechIds
   *   （关闭或换文明时剔除），保证 encodeProduction(result.productionConfig) 直接无损往返 #/production。
   */
  readonly supply?: ProductionSupplyConfig;
  /** 可选持续生产附加参数（按需注入动态加载的 relicData；严禁域层静态 import 圣物 JSON）。 */
  readonly productionOptions?: ProductionCalculateOptions;
}

const EPS = 1e-9;

function imperialFarmWoodCost(ctx: ProductionContext, civ: string): number {
  let cost = ctx.core.buildingById[FARM_BUILDING_ID]?.cost.Wood ?? 60;
  for (const entry of DAT.civs[civ]?.bonus ?? []) {
    if (entry.age > 4) continue;
    for (const effect of entry.eco) {
      if (effect.a !== 100 && effect.a !== 104) continue;
      if (!(effect.t?.includes(FARM_BUILDING_ID) || effect.unit === FARM_BUILDING_ID)) continue;
      if (!Number.isFinite(effect.v)) continue;
      if (effect.op === 'mul' && effect.v > 0) cost *= effect.v;
      else if (effect.op === 'add') cost += effect.v;
      else if (effect.op === 'set' && effect.v >= 0) cost = effect.v;
    }
  }
  return Math.round(cost * 1e6) / 1e6;
}

function isKhitanPastureUnclosed(civ: string): boolean {
  const pasture = ECO.civSupply?.khitanPasture;
  return Boolean(pasture && pasture.civ === civ && pasture.steadyRateClosed === false);
}

function extractSupplyPopMilli(result: ProductionResult): { facilityPopMilli: number; fishingShipPopMilli: number } {
  if (!result.supply) return { facilityPopMilli: 0, fishingShipPopMilli: 0 };
  const facilityPopMilli = Math.round(result.supply.population.facilities.reduce((sum, item) => sum + item.population, 0) * 1000);
  const fishingShipPopMilli = Math.round(result.supply.population.fishingShips * 1000);
  return { facilityPopMilli, fishingShipPopMilli };
}

function buildSupplyForSolve(
  ctx: ProductionContext,
  civ: string,
  steady: FormationSteadyQueryValues,
  techIds: readonly number[],
  inputSupply: ProductionSupplyConfig | undefined,
): ProductionSupplyConfig | undefined {
  if (inputSupply === undefined) {
    return civ === 'Bengalis' && steady.mahayana !== false
      ? { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, mahayana: true }
      : undefined;
  }
  if (inputSupply.enabled !== true) return undefined;
  const normalized = normalizeProductionSupplyForContext(ctx, {
    civ, age: 4, walk: steady.walk, farm: steady.farm, techs: [...techIds], rows: [], supply: inputSupply,
  });
  return normalized.config.supply;
}

export function estimateImperialFarmReseed({
  ctx, civ, productionResult, villagers, pvMilli, popPoolMilli, foodTask = 'farm',
}: {
  readonly ctx: ProductionContext;
  readonly civ: string;
  readonly productionResult: ProductionResult;
  readonly villagers: number;
  readonly pvMilli: number;
  readonly popPoolMilli: number;
  readonly foodTask?: ProductionSupplyConfig['foodTask'];
}): FormationFarmReseedEstimate {
  const food = productionResult.resources.find((row) => row.key === 'Food');
  const wood = productionResult.resources.find((row) => row.key === 'Wood');
  const farmFoodPerMin = productionResult.supply
    ? (foodTask === 'farm' ? (productionResult.supply.resources.find((row) => row.key === 'Food')?.netGap ?? 0) : 0)
    : (food?.spend ?? 0);
  if (!(farmFoodPerMin > 0)) return { kind: 'zero-food' };
  if (isKhitanPastureUnclosed(civ)) return { kind: 'unmodeled-khitans' };
  const farm = evaluateFarmFood(ctx, civ, 4);
  if (farm.status === 'pending' || farm.value === null || !(farm.value > 0)) return { kind: 'unmodeled-pending' };
  const woodIncome = wood?.income ?? 0;
  if (!(woodIncome > 0) || !Number.isFinite(woodIncome)) return { kind: 'unavailable' };
  const farmWoodCost = imperialFarmWoodCost(ctx, civ);
  const woodPerMin = (farmFoodPerMin * farmWoodCost) / farm.value;
  const villagersExact = woodPerMin / woodIncome;
  const reseedVillagers = Math.max(0, Math.ceil(villagersExact - EPS));
  const referenceVillagerPopMilli = (villagers + reseedVillagers) * pvMilli;
  return {
    kind: 'ok',
    foodPerFarm: farm.value,
    farmWoodCost,
    woodPerMin,
    villagersExact,
    villagers: reseedVillagers,
    referenceVillagerPopMilli,
    referenceArmyPopMilli: Math.max(0, popPoolMilli - referenceVillagerPopMilli),
    polishNote: civ === 'Poles',
  };
}

function buildRowMetas(
  refillIds: readonly number[],
  constraints: readonly FormationPopRowConstraint[],
  probeResult: ProductionResult,
  income: Record<GatherRes, number>,
  roleOverrides: Readonly<Record<string, FormationBatchRole>> | undefined,
  reseedVillagersPerFoodPerMin = 0,
): SteadyRowMeta[] | { readonly error: string } {
  const popProbe = allocateFormationPop(4, 200, constraints, { roleOverrides });
  if (!popProbe.ok) return { error: popProbe.message };
  const metas: SteadyRowMeta[] = [];
  for (let index = 0; index < refillIds.length; index += 1) {
    const uid = refillIds[index]!;
    const probeLine = probeResult.lines[index]!;
    const alloc = popProbe.rows[index]!;
    const popPerUnitMilli = Math.round((constraints[index]!.popPerUnit ?? 1) * 1000);
    const popPerUnit = popPerUnitMilli / 1000;
    const perMin = probeLine.perMinute;
    if (!(perMin > 0) || !Number.isFinite(perMin)) return { error: '无法核实单座产出或采集效率。' };
    let villagersPerArmyPop = 0;
    for (const res of RES_KEYS) {
      const inc = income[res];
      if (!(inc > 0)) {
        if (probeLine.spend[res] > 0) return { error: '无法核实单座产出或采集效率。' };
        continue;
      }
      villagersPerArmyPop += probeLine.spend[res] / perMin / inc / popPerUnit;
    }
    if (reseedVillagersPerFoodPerMin > 0 && probeLine.spend.Food > 0) {
      villagersPerArmyPop += (probeLine.spend.Food / perMin / popPerUnit) * reseedVillagersPerFoodPerMin;
    }
    const costPerBatch: Record<GatherRes, number> = {
      Food: probeLine.cost.Food ?? 0,
      Wood: probeLine.cost.Wood ?? 0,
      Gold: probeLine.cost.Gold ?? 0,
      Stone: probeLine.cost.Stone ?? 0,
    };
    metas.push({
      unitId: uid,
      role: alloc.role,
      popPerUnit,
      popPerUnitMilli,
      maxPop: alloc.maxQty === null ? Number.POSITIVE_INFINITY : alloc.maxQty * popPerUnit,
      maxQty: alloc.maxQty,
      perMinPerBldg: perMin,
      villagersPerArmyPop,
      trainCount: probeLine.trainCount,
      costPerBatch,
    });
  }
  return metas;
}

/** 求解帝王稳态。调用方负责先过滤英雄；本函数仍按 Pattern B 校验并独占处理纯英雄边界。 */
export function solveFormationImperialSteady(input: SolveFormationImperialSteadyInput): FormationImperialSteadyResult {
  const { ctx, civ, steady } = input;
  const closeFarmReseed = input.closeFarmReseed === true;
  const activePaidUnlockIds = uniqueSortedIds(input.activePaidUnlockIds ?? []);
  const activeCostTechIds = uniqueSortedIds(input.activeCostTechIds ?? []);
  const popCtx = { ...ctx.core, trees: ctx.trees, age: 4 as const };
  const heroIds = input.heroUnitIds ?? [];
  const refillIds = input.refillUnitIds;
  const heroPopMilliOf = (costTechs: readonly number[]) =>
    heroIds.reduce((sum, uid) => {
      const trainLimit = ctx.core.unitById[uid]?.trainLimit ?? 1;
      return sum + trainLimit * resolveEffectiveUnitPopSpaceMilli(uid, civ, costTechs, popCtx);
    }, 0);
  const heroPopMilli = heroPopMilliOf(activeCostTechIds);
  const availableProdTechIds = new Set(productionTechs(ctx, { civ, age: 4 }).map((t) => t.id));

  if (!refillIds.length) {
    const heroSupply = input.supply !== undefined ? buildSupplyForSolve(ctx, civ, steady, [], input.supply) : undefined;
    const heroTechs = input.supply !== undefined ? syncSupplyTechsForSteady([], civ, availableProdTechIds, heroSupply) : [];
    const emptyConfig: ProductionConfig = {
      civ, age: 4, walk: steady.walk, farm: steady.farm, techs: heroTechs, rows: [],
      ...(heroSupply ? { supply: heroSupply } : {}),
    };
    const emptyResult = calculateProduction(ctx, emptyConfig, input.productionOptions);
    if (emptyResult.errors.length > 0) {
      return { ok: false, status: 'invalid', reason: '当前外部供给参数无效。', productionErrors: emptyResult.errors };
    }
    const { facilityPopMilli, fishingShipPopMilli } = extractSupplyPopMilli(emptyResult);
    const popPoolMilli = Math.max(0, FORMATION_STEADY_POP_CAP_MILLI - heroPopMilli - facilityPopMilli - fishingShipPopMilli);
    return {
      ok: true, status: 'hero-only', mode: steady.mode, popCapMilli: FORMATION_STEADY_POP_CAP_MILLI,
      heroPopMilli, facilityPopMilli, fishingShipPopMilli, popPoolMilli,
      villagers: 0, baseVillagers: 0, reseedVillagersApplied: 0, farmReseedClosed: false,
      villagerPopMilli: 0, remainingPopMilli: 0, armyPopUsedMilli: 0, unspentPopMilli: 0,
      allocation: null, rows: [], queueRows: [],
      productionConfig: emptyConfig, productionResult: emptyResult,
      productionTechResolution: { techIds: [], defaultStechIds: [], overrideCandidateIds: [] },
      effectiveProductionTechIds: input.supply !== undefined ? [...effectiveProductionTechs(ctx, emptyConfig)].sort((a, b) => a - b) : [],
      minExactMilli: 0, theoreticalRebuildMinutes: null, actualRebuildMinutes: null,
      hasPausedRows: false, adjustments: [], farmReseed: { kind: 'zero-food' },
    };
  }

  const makeConstraints = (costTechs: readonly number[]): FormationPopRowConstraint[] =>
    refillIds.map((uid) => {
      const unit = ctx.core.unitById[uid];
      return {
        unitId: uid,
        minQty: 1,
        popPerUnit: resolveEffectiveUnitPopSpaceMilli(uid, civ, costTechs, popCtx) / 1000,
        trainCount: unitTrainCount(unit),
        ...(unit?.trainLimit !== undefined ? { trainLimit: unit.trainLimit } : {}),
        unitZh: unit?.zh ?? `单位 ${uid}`,
      };
    });
  const constraints = makeConstraints(activeCostTechIds);
  if (constraints.some((row) => row.trainLimit !== undefined)) {
    return { ok: false, status: 'invalid', reason: '唯一英雄必须先剥离，不能进入可补兵求解。', productionErrors: [] };
  }

  const unlockProbeConfig: ProductionConfig = { civ, age: 4, walk: steady.walk, farm: steady.farm, techs: [...activePaidUnlockIds], rows: [] };
  const allowedByUnit = new Map<number, number[]>();
  for (const uid of refillIds) {
    const unit = ctx.core.unitById[uid];
    if (!unit) return { ok: false, status: 'invalid', reason: `单位 ${uid} 不存在。`, productionErrors: [] };
    allowedByUnit.set(uid, productionBuildings(ctx, unlockProbeConfig, unit));
  }
  const initialRows: FormationQueueRowSpec[] = [];
  for (const uid of refillIds) {
    const allowed = allowedByUnit.get(uid) ?? [];
    let building: number | null = null;
    if (allowed.length) {
      if (steady.mode === 'bldg') {
        const row = input.manualQueueRows?.find((item) => item.unit === uid);
        building = row && allowed.includes(row.building) ? row.building : null;
      } else {
        const override = steady.sites.find((item) => item.unit === uid);
        building = override && allowed.includes(override.building) ? override.building : allowed[0]!;
      }
    }
    if (building === null) return { ok: false, status: 'invalid', reason: `${ctx.core.unitById[uid]?.zh ?? `单位 ${uid}`}当前没有可用训练地点。`, productionErrors: [] };
    initialRows.push({ unit: uid, building, count: 1 });
  }

  const resolution = resolveDefaultImperialProductionTechs({
    ctx, civ, refillUnitIds: refillIds, rowBuildings: initialRows.map((r) => r.building),
    activePaidUnlockIds, activeCostTechIds,
  });
  const rawTechIds = steady.stech === undefined
    ? resolution.techIds
    : uniqueSortedIds([...activePaidUnlockIds, ...activeCostTechIds.filter((id) => resolution.techIds.includes(id)), ...(steady.stech === 'none' ? [] : steady.stech)]);
  const effectiveSupply = buildSupplyForSolve(ctx, civ, steady, rawTechIds, input.supply);
  const configTechIds = input.supply !== undefined
    ? syncSupplyTechsForSteady(rawTechIds, civ, availableProdTechIds, effectiveSupply)
    : rawTechIds;
  const baseConfig = {
    civ, age: 4, walk: steady.walk, farm: steady.farm, techs: [...configTechIds],
    ...(effectiveSupply ? { supply: effectiveSupply } : {}),
  };

  const probeConfig: ProductionConfig = { ...baseConfig, rows: initialRows.map((row) => ({ ...row, count: '1' })) };
  const probeResult = calculateProduction(ctx, probeConfig, input.productionOptions);
  if (probeResult.errors.length > 0 || probeResult.lines.length !== refillIds.length) {
    return { ok: false, status: 'invalid', reason: '当前科技或训练地点组合无法计算持续生产。', productionErrors: probeResult.errors };
  }

  const external: Record<GatherRes, number> = { Food: 0, Wood: 0, Gold: 0, Stone: 0 };
  const income: Record<GatherRes, number> = { Food: 0, Wood: 0, Gold: 0, Stone: 0 };
  const byproductEdges = probeResult.supply
    ? probeResult.supply.byproductItems.map(({ source, target, ratio }) => ({ source, target, ratio }))
    : [];
  const topoOrder = probeResult.supply ? topoSortByproductEdges(byproductEdges) : ['Stone', 'Wood', 'Food', 'Gold'] as const;
  if (!topoOrder) return { ok: false, status: 'invalid', reason: '副产联动规则出现循环依赖，无法求解稳态。', productionErrors: [] };
  if (probeResult.supply) {
    for (const r of probeResult.supply.resources) {
      external[r.key] = r.external;
      income[r.key] = r.income;
    }
  } else {
    for (const r of probeResult.resources) income[r.key] = r.income;
  }
  const { facilityPopMilli, fishingShipPopMilli } = extractSupplyPopMilli(probeResult);
  const popPoolMilli = Math.max(0, FORMATION_STEADY_POP_CAP_MILLI - heroPopMilli - facilityPopMilli - fishingShipPopMilli);
  const farmEval = evaluateFarmFood(ctx, civ, 4);
  const farmWoodCost = imperialFarmWoodCost(ctx, civ);
  const canModelReseed =
    !isKhitanPastureUnclosed(civ) &&
    farmEval.status === 'known' && farmEval.value !== null && farmEval.value > 0 &&
    income.Wood > 0 && Number.isFinite(income.Wood);
  const foodTask = effectiveSupply?.enabled === true ? effectiveSupply.foodTask : 'farm';
  const summary: SteadyProbeSummary = {
    lines: probeResult.lines.map((line) => ({
      seconds: line.seconds,
      trainCount: line.trainCount,
      costPerBatch: { Food: line.cost.Food ?? 0, Wood: line.cost.Wood ?? 0, Gold: line.cost.Gold ?? 0, Stone: line.cost.Stone ?? 0 },
      perMinPerBldg: line.perMinute,
      spendPerBldg: { ...line.spend },
    })),
    supplyActive: Boolean(probeResult.supply),
    external,
    income,
    byproductEdges,
    topoOrder,
    facilityPopMilli,
    fishingShipPopMilli,
    foodTask,
    closeFarmReseed,
    canModelReseed,
    farmWoodCost,
    foodPerFarm: canModelReseed ? farmEval.value! : 0,
  };

  const reseedVilPerFood = closeFarmReseed && canModelReseed && foodTask === 'farm'
    ? farmWoodCost / (farmEval.value! * income.Wood)
    : 0;
  const metasRes = buildRowMetas(refillIds, constraints, probeResult, income, input.roleOverrides, reseedVilPerFood);
  if ('error' in metasRes) return { ok: false, status: 'invalid', reason: metasRes.error, productionErrors: [] };
  const metas = metasRes;
  const minExactMilli = computeFormationMinPop(constraints, input.roleOverrides).minPopExactMilli;
  const mahayanaActive = civ === 'Bengalis' && (input.supply === undefined ? steady.mahayana !== false : effectiveSupply?.enabled === true && effectiveSupply.mahayana === true);
  const pvMilli = resolveEffectiveUnitPopSpaceMilli(VILLAGER_UNIT_ID, civ, mahayanaActive ? [834] : [], popCtx);

  const unitPopReducingTechIds = findUnitPopReducingTechIds(activeCostTechIds, [...refillIds, ...heroIds], civ, popCtx);
  const hasVillagerPopReduction = pvMilli < POP_SPACE_SCALE;
  let baselineGuard: { readonly totalQty: number; readonly counts: readonly number[] } | null = null;
  if (steady.mode !== 'bldg' && (unitPopReducingTechIds.length > 0 || hasVillagerPopReduction)) {
    const baseCostTechs = activeCostTechIds.filter((id) => !unitPopReducingTechIds.includes(id));
    const baseHeroPopMilli = heroPopMilliOf(baseCostTechs);
    const basePopPoolMilli = Math.max(0, FORMATION_STEADY_POP_CAP_MILLI - baseHeroPopMilli - facilityPopMilli - fishingShipPopMilli);
    const baseConstraints = makeConstraints(baseCostTechs);
    const baseMetasRes = buildRowMetas(refillIds, baseConstraints, probeResult, income, input.roleOverrides, reseedVilPerFood);
    if (!('error' in baseMetasRes)) {
      const baseMinExactMilli = computeFormationMinPop(baseConstraints, input.roleOverrides).minPopExactMilli;
      const basePlan = solveContinuousAndLand({
        summary, metas: baseMetasRes, constraints: baseConstraints, roleOverrides: input.roleOverrides,
        steady, pvMilli: POP_SPACE_SCALE, popPoolMilli: basePopPoolMilli, minExactMilli: baseMinExactMilli,
        isBaseline: true,
      });
      if (basePlan.bestTotalQty !== null) {
        baselineGuard = { totalQty: basePlan.bestTotalQty, counts: basePlan.selectedCounts };
      }
    }
  }

  const plan = solveContinuousAndLand({
    summary, metas, constraints, roleOverrides: input.roleOverrides,
    steady, pvMilli, popPoolMilli, minExactMilli, baselineGuard,
  });

  const makeConfig = (rows: readonly FormationQueueRowSpec[]): ProductionConfig => ({
    ...baseConfig,
    rows: rows.map((row) => ({ unit: row.unit, building: row.building, count: String(row.count) })),
  });
  const finalRows: { unit: number; building: number; count: number }[] = initialRows.map((row, index) => {
    if (steady.mode === 'bldg') {
      const manual = input.manualQueueRows?.find((item) => item.unit === row.unit);
      return { ...row, count: manual?.count ?? 0 };
    }
    return { ...row, count: Math.min(BUILDING_LIMIT, Math.max(1, plan.selectedCounts[index] ?? 1)) };
  });
  let productionResult = calculateProduction(ctx, makeConfig(finalRows), input.productionOptions);
  if (productionResult.errors.length > 0) {
    return { ok: false, status: 'invalid', reason: '当前生产建筑队列无法计算。', productionErrors: productionResult.errors };
  }

  const adjustments: FormationImperialSteadyAdjustment[] = [];
  if (steady.mode !== 'bldg' && plan.needsTrim) {
    const initialCounts = new Map(finalRows.map((row) => [row.unit, row.count]));
    let guard = 0;
    for (;;) {
      const reseedStep = closeFarmReseed
        ? estimateImperialFarmReseed({ ctx, civ, productionResult, villagers: productionResult.total, pvMilli, popPoolMilli, foodTask })
        : null;
      const vilNow = productionResult.total + (reseedStep?.kind === 'ok' ? reseedStep.villagers : 0);
      if (vilNow * pvMilli + minExactMilli <= popPoolMilli) break;
      const candidates = finalRows
        .map((row, index) => ({ row, index, overflow: row.count - (plan.theoreticalCounts[index] ?? row.count) }))
        .filter((item) => item.row.count > 1);
      if (!candidates.length || guard >= 1200) break;
      candidates.sort((a, b) => (b.overflow !== a.overflow ? b.overflow - a.overflow : a.index - b.index));
      finalRows[candidates[0]!.index]!.count -= 1;
      productionResult = calculateProduction(ctx, makeConfig(finalRows), input.productionOptions);
      if (productionResult.errors.length > 0) break;
      guard += 1;
    }
    for (const row of finalRows) {
      const fromCount = initialCounts.get(row.unit) ?? row.count;
      if (fromCount !== row.count) {
        adjustments.push({
          unitId: row.unit, unitZh: ctx.core.unitById[row.unit]?.zh ?? `单位 ${row.unit}`,
          building: row.building, buildingZh: ctx.core.buildingById[row.building]?.zh ?? `建筑 ${row.building}`,
          fromCount, toCount: row.count,
        });
      }
    }
  }

  const baseVillagers = productionResult.total;
  const farmReseed = estimateImperialFarmReseed({ ctx, civ, productionResult, villagers: baseVillagers, pvMilli, popPoolMilli, foodTask });
  const reseedVillagersApplied = closeFarmReseed && farmReseed.kind === 'ok' ? farmReseed.villagers : 0;
  const farmReseedClosed = closeFarmReseed && (farmReseed.kind === 'ok' || farmReseed.kind === 'zero-food');
  const villagers = baseVillagers + reseedVillagersApplied;
  const villagerPopMilli = villagers * pvMilli;
  const remainingPopMilli = Math.max(0, popPoolMilli - villagerPopMilli);
  let status: FormationImperialSteadySuccess['status'] = 'ok';
  let allocation: FormationPopAllocationResult | null = null;
  if (villagerPopMilli >= popPoolMilli) status = 'unreachable';
  else if (remainingPopMilli < minExactMilli) status = 'insufficient-army';
  else {
    allocation = allocateFormationPop(4, remainingPopMilli / 1000, constraints, { roleOverrides: input.roleOverrides });
    if (!allocation.ok) status = 'insufficient-army';
  }

  const productionConfig = makeConfig(finalRows);
  const allocationRows = allocation?.ok ? allocation.rows : [];
  const rebuilds = finalRows.map((row, index) => {
    const line = productionResult.lines[index];
    const alloc = allocationRows[index] ?? null;
    if (!line || row.count === 0 || !alloc) return { rebuildMinutes: null, isBottleneck: false };
    const minutes = alloc.qty / line.perMinute;
    return { rebuildMinutes: Number.isFinite(minutes) && minutes > 0 ? minutes : null, isBottleneck: false };
  });
  const activeTimes = rebuilds.map((item) => item.rebuildMinutes).filter((value): value is number => value !== null);
  const actualRebuildMinutes = activeTimes.length ? Math.max(...activeTimes) : null;
  if (actualRebuildMinutes !== null) {
    const tolerance = Math.max(EPS, EPS * actualRebuildMinutes);
    for (const item of rebuilds) if (item.rebuildMinutes !== null && Math.abs(item.rebuildMinutes - actualRebuildMinutes) <= tolerance) item.isBottleneck = true;
  }

  const rows: FormationImperialSteadyRow[] = finalRows.map((row, index) => {
    const meta = metas[index]!;
    return {
      unitId: row.unit, unitZh: ctx.core.unitById[row.unit]?.zh ?? `单位 ${row.unit}`,
      building: row.building, buildingZh: ctx.core.buildingById[row.building]?.zh ?? `建筑 ${row.building}`,
      count: row.count, theoreticalCount: plan.theoreticalCounts[index] ?? null,
      continuousArmyPop: plan.theoreticalDistribution[index] ?? 0,
      villagersPerArmyPop: meta.villagersPerArmyPop, popPerUnitMilli: meta.popPerUnitMilli,
      trainCount: constraints[index]!.trainCount ?? 1, role: meta.role, maxQty: meta.maxQty,
      allocation: allocationRows[index] ?? null, paused: row.count === 0,
      rebuildMinutes: rebuilds[index]!.rebuildMinutes, isBottleneck: rebuilds[index]!.isBottleneck,
    };
  });

  return {
    ok: true, status, mode: steady.mode, popCapMilli: FORMATION_STEADY_POP_CAP_MILLI,
    heroPopMilli, facilityPopMilli, fishingShipPopMilli, popPoolMilli,
    villagers, baseVillagers, reseedVillagersApplied, farmReseedClosed, villagerPopMilli,
    remainingPopMilli,
    armyPopUsedMilli: allocation?.ok ? allocation.totalPopUsedMilli : 0,
    unspentPopMilli: allocation?.ok ? allocation.unspentPopMilli : 0,
    allocation, rows, queueRows: finalRows, productionConfig, productionResult,
    productionTechResolution: resolution,
    effectiveProductionTechIds: [...effectiveProductionTechs(ctx, productionConfig)].sort((a, b) => a - b),
    minExactMilli, theoreticalRebuildMinutes: plan.theoreticalRebuildMinutes,
    actualRebuildMinutes, hasPausedRows: finalRows.some((row) => row.count === 0),
    adjustments, farmReseed,
  };
}
