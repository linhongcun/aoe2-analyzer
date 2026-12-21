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
import { FORMATION_STEADY_POP_CAP_MILLI, type FormationSteadyQueryValues } from './formationSteadyRoute';
import { resolveDefaultImperialProductionTechs, type ImperialProductionTechResolution } from './formationProductionTechs';
import { VILLAGER_UNIT_ID } from './gameIds';
import {
  BUILDING_LIMIT,
  calculateProduction,
  effectiveProductionTechs,
  productionBuildings,
  type ProductionConfig,
  type ProductionContext,
  type ProductionResult,
} from './production';
import { DEFAULT_PRODUCTION_SUPPLY } from './productionSupplyTypes';
import { unitTrainCount } from './trainBatch';
import { resolveEffectiveUnitPopSpaceMilli } from './unitPopulation';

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
  readonly popPoolMilli: number;
  readonly villagers: number;
  readonly villagerPopMilli: number;
  readonly remainingPopMilli: number;
  readonly armyPopUsedMilli: number;
  readonly unspentPopMilli: number;
  readonly allocation: FormationPopAllocationResult | null;
  readonly rows: readonly FormationImperialSteadyRow[];
  readonly queueRows: readonly FormationQueueRowSpec[];
  readonly productionConfig: ProductionConfig;
  readonly productionResult: ProductionResult;
  readonly productionTechResolution: ImperialProductionTechResolution;
  readonly effectiveProductionTechIds: readonly number[];
  readonly minExactMilli: number;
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
}

interface ContinuousRow {
  readonly unitId: number;
  readonly role: FormationBatchRole;
  readonly popPerUnit: number;
  readonly maxPop: number;
}

const RES_KEYS = ['Food', 'Wood', 'Gold', 'Stone'] as const;
const uniqueSorted = (ids: readonly number[]) => [...new Set(ids)].sort((a, b) => a - b);
const EPS = 1e-9;

function roleOf(row: { readonly role: FormationBatchRole }): 'main' | 'siege' | 'aura' | 'other' {
  if (row.role === 'field' || row.role === 'field-heavy') return 'main';
  if (row.role === 'aura-support') return 'aura';
  if (row.role.startsWith('siege-')) return 'siege';
  return 'other';
}

function continuousDistribution(rows: readonly ContinuousRow[], totalPop: number): number[] {
  if (!rows.length || totalPop <= 0) return rows.map(() => 0);
  const mainIdx = rows.flatMap((row, index) => (roleOf(row) === 'main' ? [index] : []));
  if (!mainIdx.length) {
    // 纯封顶阵容：连续等权水漫（单调、分段线性，终点精确触顶）。
    const maxes = rows.map((row) => row.maxPop);
    const sumMax = maxes.reduce((sum, value) => sum + value, 0);
    if (totalPop >= sumMax) return [...maxes];
    let lo = 0;
    let hi = Math.max(...maxes, 1);
    const sumAt = (lambda: number) => maxes.reduce((sum, max) => sum + Math.min(max, Math.max(0, lambda)), 0);
    for (let i = 0; i < 64; i += 1) {
      const mid = (lo + hi) / 2;
      if (sumAt(mid) < totalPop) lo = mid;
      else hi = mid;
    }
    return maxes.map((max) => Math.min(max, Math.max(0, (lo + hi) / 2)));
  }

  const out = rows.map(() => 0);
  const siegeIdx = rows.flatMap((row, index) => (roleOf(row) === 'siege' ? [index] : []));
  const auraIdx = rows.flatMap((row, index) => (roleOf(row) === 'aura' ? [index] : []));
  let siegeTotal = 0;
  for (const index of siegeIdx) {
    const row = rows[index]!;
    let target = 0;
    if (row.role === 'siege-anchor-ranged') target = Math.min(5, totalPop / 15) * row.popPerUnit;
    else if (row.role === 'siege-anchor-push') target = Math.min(6, totalPop / 10) * row.popPerUnit;
    else if (row.role === 'siege-burst') target = Math.min(totalPop * 0.1, 8 * row.popPerUnit);
    else if (row.role === 'siege-field') target = Math.min(totalPop * 0.2, 16 * row.popPerUnit);
    else if (row.role === 'siege-shield') target = Math.min(totalPop * 0.15, 12 * row.popPerUnit);
    target = Math.min(row.maxPop, target);
    out[index] = target;
    siegeTotal += target;
  }
  const siegeCap = totalPop * 0.35;
  if (siegeTotal > siegeCap && siegeTotal > 0) {
    const ratio = siegeCap / siegeTotal;
    siegeTotal = 0;
    for (const index of siegeIdx) {
      out[index] = out[index]! * ratio;
      siegeTotal += out[index]!;
    }
  }

  let auraTotal = 0;
  for (const index of auraIdx) {
    const row = rows[index]!;
    const target = Math.min(row.maxPop, Math.min(totalPop * 0.12, 8 * row.popPerUnit));
    out[index] = target;
    auraTotal += target;
  }

  const mainRest = Math.max(0, totalPop - siegeTotal - auraTotal);
  const hasNonElephantField = mainIdx.some((index) => rows[index]!.role === 'field' && rows[index]!.unitId !== 873 && rows[index]!.unitId !== 875);
  const weights = mainIdx.map((index) => (rows[index]!.role === 'field-heavy' ? (hasNonElephantField ? 1 : 2) : 2));
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0);
  mainIdx.forEach((index, order) => {
    out[index] = weightSum > 0 ? (mainRest * weights[order]!) / weightSum : 0;
  });
  return out;
}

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

export function estimateImperialFarmReseed({
  ctx,
  civ,
  productionResult,
  villagers,
  pvMilli,
  popPoolMilli,
}: {
  readonly ctx: ProductionContext;
  readonly civ: string;
  readonly productionResult: ProductionResult;
  readonly villagers: number;
  readonly pvMilli: number;
  readonly popPoolMilli: number;
}): FormationFarmReseedEstimate {
  const food = productionResult.resources.find((row) => row.key === 'Food');
  const wood = productionResult.resources.find((row) => row.key === 'Wood');
  const foodSpendPerMin = food?.spend ?? 0;
  if (!(foodSpendPerMin > 0)) return { kind: 'zero-food' };
  const pasture = ECO.civSupply?.khitanPasture;
  if (pasture && pasture.civ === civ && pasture.steadyRateClosed === false) return { kind: 'unmodeled-khitans' };
  const farm = evaluateFarmFood(ctx, civ, 4);
  if (farm.status === 'pending' || farm.value === null || !(farm.value > 0)) return { kind: 'unmodeled-pending' };
  const woodIncome = wood?.income ?? 0;
  if (!(woodIncome > 0) || !Number.isFinite(woodIncome)) return { kind: 'unavailable' };
  const farmWoodCost = imperialFarmWoodCost(ctx, civ);
  const woodPerMin = (foodSpendPerMin * farmWoodCost) / farm.value;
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

function productionSupplyForMahayana(civ: string, enabled: boolean) {
  return civ === 'Bengalis' && enabled ? { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true as const, mahayana: true as const } : undefined;
}

function resolveSteadyTechs({
  ctx,
  civ,
  refillUnitIds,
  rowBuildings,
  activePaidUnlockIds,
  activeCostTechIds,
  stech,
}: {
  readonly ctx: ProductionContext;
  readonly civ: string;
  readonly refillUnitIds: readonly number[];
  readonly rowBuildings: readonly number[];
  readonly activePaidUnlockIds: readonly number[];
  readonly activeCostTechIds: readonly number[];
  readonly stech: FormationSteadyQueryValues['stech'];
}): { readonly resolution: ImperialProductionTechResolution; readonly techIds: readonly number[] } {
  const resolution = resolveDefaultImperialProductionTechs({ ctx, civ, refillUnitIds, rowBuildings, activePaidUnlockIds, activeCostTechIds });
  if (stech === undefined) return { resolution, techIds: resolution.techIds };
  const explicit = activeCostTechIds.filter((id) => resolution.techIds.includes(id));
  const base = uniqueSorted([...activePaidUnlockIds, ...explicit]);
  return { resolution, techIds: uniqueSorted([...base, ...(stech === 'none' ? [] : stech)]) };
}

/** 求解帝王稳态。调用方负责先过滤英雄；本函数仍按 Pattern B 校验并独占处理纯英雄边界。 */
export function solveFormationImperialSteady(input: SolveFormationImperialSteadyInput): FormationImperialSteadyResult {
  const { ctx, civ, steady } = input;
  const activePaidUnlockIds = uniqueSorted(input.activePaidUnlockIds ?? []);
  const activeCostTechIds = uniqueSorted(input.activeCostTechIds ?? []);
  const popCtx = { ...ctx.core, trees: ctx.trees, age: 4 as const };
  const heroIds = input.heroUnitIds ?? [];
  const refillIds = input.refillUnitIds;
  const heroPopMilli = heroIds.reduce((sum, uid) => {
    const trainLimit = ctx.core.unitById[uid]?.trainLimit ?? 1;
    return sum + trainLimit * resolveEffectiveUnitPopSpaceMilli(uid, civ, activeCostTechIds, popCtx);
  }, 0);
  const popPoolMilli = FORMATION_STEADY_POP_CAP_MILLI - heroPopMilli;
  if (!refillIds.length) {
    const emptyConfig: ProductionConfig = { civ, age: 4, walk: steady.walk, farm: steady.farm, techs: [], rows: [] };
    const emptyResult = calculateProduction(ctx, emptyConfig);
    return {
      ok: true,
      status: 'hero-only',
      mode: steady.mode,
      popCapMilli: FORMATION_STEADY_POP_CAP_MILLI,
      heroPopMilli,
      popPoolMilli,
      villagers: 0,
      villagerPopMilli: 0,
      remainingPopMilli: 0,
      armyPopUsedMilli: 0,
      unspentPopMilli: 0,
      allocation: null,
      rows: [],
      queueRows: [],
      productionConfig: emptyConfig,
      productionResult: emptyResult,
      productionTechResolution: { techIds: [], defaultStechIds: [], overrideCandidateIds: [] },
      effectiveProductionTechIds: [],
      minExactMilli: 0,
      theoreticalRebuildMinutes: null,
      actualRebuildMinutes: null,
      hasPausedRows: false,
      adjustments: [],
      farmReseed: { kind: 'zero-food' },
    };
  }

  const constraints: FormationPopRowConstraint[] = refillIds.map((uid) => {
    const unit = ctx.core.unitById[uid];
    return {
      unitId: uid,
      minQty: 1,
      popPerUnit: resolveEffectiveUnitPopSpaceMilli(uid, civ, activeCostTechIds, popCtx) / 1000,
      trainCount: unitTrainCount(unit),
      ...(unit?.trainLimit !== undefined ? { trainLimit: unit.trainLimit } : {}),
      unitZh: unit?.zh ?? `单位 ${uid}`,
    };
  });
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

  const resolveBuilding = (uid: number): number | null => {
    const allowed = allowedByUnit.get(uid) ?? [];
    if (!allowed.length) return null;
    if (steady.mode === 'bldg') {
      const row = input.manualQueueRows?.find((item) => item.unit === uid);
      return row && allowed.includes(row.building) ? row.building : null;
    }
    const override = steady.sites.find((item) => item.unit === uid);
    return override && allowed.includes(override.building) ? override.building : allowed[0]!;
  };

  const initialRows: FormationQueueRowSpec[] = [];
  for (const uid of refillIds) {
    const building = resolveBuilding(uid);
    if (building === null) return { ok: false, status: 'invalid', reason: `${ctx.core.unitById[uid]?.zh ?? `单位 ${uid}`}当前没有可用训练地点。`, productionErrors: [] };
    initialRows.push({ unit: uid, building, count: 1 });
  }
  const rowBuildings = initialRows.map((row) => row.building);
  const techResolutionInput = {
    ctx,
    civ,
    refillUnitIds: refillIds,
    rowBuildings,
    activePaidUnlockIds,
    activeCostTechIds,
    stech: steady.stech,
  };
  const { resolution, techIds } = resolveSteadyTechs(techResolutionInput);
  const baseConfig = {
    civ,
    age: 4,
    walk: steady.walk,
    farm: steady.farm,
    techs: [...techIds],
    ...(productionSupplyForMahayana(civ, steady.mahayana !== false) ? { supply: productionSupplyForMahayana(civ, steady.mahayana !== false) } : {}),
  };

  const probeConfig: ProductionConfig = { ...baseConfig, rows: initialRows.map((row) => ({ ...row, count: '1' })) };
  const probeResult = calculateProduction(ctx, probeConfig);
  if (probeResult.errors.length > 0 || probeResult.lines.length !== refillIds.length) {
    return { ok: false, status: 'invalid', reason: '当前科技或训练地点组合无法计算持续生产。', productionErrors: probeResult.errors };
  }

  const popProbe = allocateFormationPop(4, 200, constraints, { roleOverrides: input.roleOverrides });
  if (!popProbe.ok) return { ok: false, status: 'invalid', reason: popProbe.message, productionErrors: [] };
  const minExactMilli = computeFormationMinPop(constraints, input.roleOverrides).minPopExactMilli;
  const rowMeta = refillIds.map((uid, index) => {
    const probeLine = probeResult.lines[index]!;
    const alloc = popProbe.rows[index]!;
    const popPerUnitMilli = Math.round((constraints[index]!.popPerUnit ?? 1) * 1000);
    const popPerUnit = popPerUnitMilli / 1000;
    const perMin = probeLine.perMinute;
    if (!(perMin > 0) || !Number.isFinite(perMin)) return null;
    let villagersPerArmyPop = 0;
    for (const res of RES_KEYS) {
      const income = probeResult.resources.find((row) => row.key === res)?.income ?? 0;
      if (!(income > 0)) {
        if (probeLine.spend[res] > 0) return null;
        continue;
      }
      villagersPerArmyPop += (probeLine.spend[res] / perMin) / income / popPerUnit;
    }
    return {
      unitId: uid,
      role: alloc.role,
      popPerUnit,
      popPerUnitMilli,
      maxPop: alloc.maxQty === null ? Number.POSITIVE_INFINITY : alloc.maxQty * popPerUnit,
      maxQty: alloc.maxQty,
      perMinPerBldg: perMin,
      villagersPerArmyPop,
    };
  });
  if (rowMeta.some((row) => row === null)) return { ok: false, status: 'invalid', reason: '无法核实单座产出或采集效率。', productionErrors: [] };
  const metas = rowMeta as readonly NonNullable<(typeof rowMeta)[number]>[];
  const continuousRows: ContinuousRow[] = metas.map((meta) => ({ unitId: meta.unitId, role: meta.role, popPerUnit: meta.popPerUnit, maxPop: meta.maxPop }));

  const pvMilli = resolveEffectiveUnitPopSpaceMilli(VILLAGER_UNIT_ID, civ, civ === 'Bengalis' && steady.mahayana !== false ? [834] : [], popCtx);
  const pv = pvMilli / 1000;
  const continuousAt = (armyPop: number) => continuousDistribution(continuousRows, armyPop);
  const supportSum = (armyPop: number) => continuousAt(armyPop).reduce((sum, armyPopRow, index) => sum + armyPopRow * metas[index]!.villagersPerArmyPop, 0);
  const hasUncappedMain = metas.some((meta) => meta.role === 'field' || meta.role === 'field-heavy');
  const cappedMaxPop = metas.reduce((sum, meta) => sum + (Number.isFinite(meta.maxPop) ? meta.maxPop : 0), 0);
  const popPool = popPoolMilli / 1000;
  const maxArmyPop = hasUncappedMain ? popPool : Math.min(popPool, cappedMaxPop);

  let theoreticalRebuildMinutes: number | null = null;
  let targetArmyPop: number;
  if (steady.mode === 'pace') {
    const pace = steady.paceMinutes;
    const totalUse = (armyPop: number) => armyPop + (pv / pace) * supportSum(armyPop);
    if (totalUse(maxArmyPop) < popPool) targetArmyPop = maxArmyPop;
    else {
      let lo = 0;
      let hi = maxArmyPop;
      for (let step = 0; step < 64; step += 1) {
        const mid = (lo + hi) / 2;
        if (totalUse(mid) <= popPool) lo = mid;
        else hi = mid;
      }
      targetArmyPop = lo;
    }
    theoreticalRebuildMinutes = steady.paceMinutes;
  } else if (steady.mode === 'split') {
    targetArmyPop = Math.min(maxArmyPop, Math.max(0, popPool - steady.splitVillagerPop));
    const supportPop = supportSum(targetArmyPop);
    const villagerEntities = steady.splitVillagerPop / pv;
    theoreticalRebuildMinutes = villagerEntities > 0 ? supportPop / villagerEntities : null;
  } else {
    targetArmyPop = 0;
  }

  const theoreticalDistribution = steady.mode === 'bldg' ? metas.map(() => 0) : continuousAt(targetArmyPop);
  const theoreticalCounts = metas.map((meta, index) => {
    if (steady.mode === 'bldg' || theoreticalRebuildMinutes === null || !(theoreticalRebuildMinutes > 0)) return null;
    return theoreticalDistribution[index]! / (theoreticalRebuildMinutes * meta.popPerUnit * meta.perMinPerBldg);
  });

  const landedRows: FormationQueueRowSpec[] = initialRows.map((row, index) => {
    if (steady.mode === 'bldg') {
      const manual = input.manualQueueRows?.find((item) => item.unit === row.unit);
      return { ...row, count: manual?.count ?? 0 };
    }
    const theoretical = theoreticalCounts[index];
    return { ...row, count: Math.min(BUILDING_LIMIT, Math.max(1, Math.round(theoretical ?? 1))) };
  });

  const makeConfig = (rows: readonly FormationQueueRowSpec[]): ProductionConfig => ({
    ...baseConfig,
    rows: rows.map((row) => ({ unit: row.unit, building: row.building, count: String(row.count) })),
  });
  const finalRows = landedRows.map((row) => ({ ...row }));
  let productionResult = calculateProduction(ctx, makeConfig(finalRows));
  if (productionResult.errors.length > 0) {
    return { ok: false, status: 'invalid', reason: '当前生产建筑队列无法计算。', productionErrors: productionResult.errors };
  }

  const adjustments: FormationImperialSteadyAdjustment[] = [];
  if (steady.mode !== 'bldg') {
    const initialCounts = new Map(finalRows.map((row) => [row.unit, row.count]));
    let guard = 0;
    for (;;) {
      const villagersNow = productionResult.total;
      const villagerPopNowMilli = villagersNow * pvMilli;
      if (villagerPopNowMilli + minExactMilli <= popPoolMilli) break;
      const candidates = finalRows
        .map((row, index) => ({ row, index, overflow: row.count - (theoreticalCounts[index] ?? row.count) }))
        .filter((item) => item.row.count > 1);
      if (!candidates.length || guard >= 1200) break;
      candidates.sort((a, b) => (b.overflow !== a.overflow ? b.overflow - a.overflow : a.index - b.index));
      const picked = candidates[0]!;
      finalRows[picked.index]!.count -= 1;
      productionResult = calculateProduction(ctx, makeConfig(finalRows));
      if (productionResult.errors.length > 0) break;
      guard += 1;
    }
    for (const row of finalRows) {
      const fromCount = initialCounts.get(row.unit) ?? row.count;
      if (fromCount !== row.count) {
        adjustments.push({
          unitId: row.unit,
          unitZh: ctx.core.unitById[row.unit]?.zh ?? `单位 ${row.unit}`,
          building: row.building,
          buildingZh: ctx.core.buildingById[row.building]?.zh ?? `建筑 ${row.building}`,
          fromCount,
          toCount: row.count,
        });
      }
    }
  }

  const villagers = productionResult.total;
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
    const tolerance = Math.max(1e-9, 1e-9 * actualRebuildMinutes);
    for (const item of rebuilds) if (item.rebuildMinutes !== null && Math.abs(item.rebuildMinutes - actualRebuildMinutes) <= tolerance) item.isBottleneck = true;
  }

  const rows: FormationImperialSteadyRow[] = finalRows.map((row, index) => {
    const meta = metas[index]!;
    return {
      unitId: row.unit,
      unitZh: ctx.core.unitById[row.unit]?.zh ?? `单位 ${row.unit}`,
      building: row.building,
      buildingZh: ctx.core.buildingById[row.building]?.zh ?? `建筑 ${row.building}`,
      count: row.count,
      theoreticalCount: theoreticalCounts[index] ?? null,
      continuousArmyPop: theoreticalDistribution[index] ?? 0,
      villagersPerArmyPop: meta.villagersPerArmyPop,
      popPerUnitMilli: meta.popPerUnitMilli,
      trainCount: constraints[index]!.trainCount ?? 1,
      role: meta.role,
      maxQty: meta.maxQty,
      allocation: allocationRows[index] ?? null,
      paused: row.count === 0,
      rebuildMinutes: rebuilds[index]!.rebuildMinutes,
      isBottleneck: rebuilds[index]!.isBottleneck,
    };
  });

  const effectiveTechs = [...effectiveProductionTechs(ctx, productionConfig)].sort((a, b) => a - b);
  return {
    ok: true,
    status,
    mode: steady.mode,
    popCapMilli: FORMATION_STEADY_POP_CAP_MILLI,
    heroPopMilli,
    popPoolMilli,
    villagers,
    villagerPopMilli,
    remainingPopMilli,
    armyPopUsedMilli: allocation?.ok ? allocation.totalPopUsedMilli : 0,
    unspentPopMilli: allocation?.ok ? allocation.unspentPopMilli : 0,
    allocation,
    rows,
    queueRows: finalRows,
    productionConfig,
    productionResult,
    productionTechResolution: resolution,
    effectiveProductionTechIds: effectiveTechs,
    minExactMilli,
    theoreticalRebuildMinutes,
    actualRebuildMinutes,
    hasPausedRows: finalRows.some((row) => row.count === 0),
    adjustments,
    farmReseed: estimateImperialFarmReseed({ ctx, civ, productionResult, villagers, pvMilli, popPoolMilli }),
  };
}
