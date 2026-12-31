/** 帝王稳态零村民纯设施自给求解与阻断短路结果工厂。 */
import { ratePerMinute } from './formatTime';
import {
  allocateFormationPop,
  type FormationBatchRole,
  type FormationPopRowConstraint,
} from './formationBatchAlloc';
import type { FormationQueueRowSpec } from './formationBatchRoute';
import type {
  FormationImperialSteadyRow,
  FormationImperialSteadyStatus,
  FormationImperialSteadySuccess,
} from './formationImperialSteady';
import type { ImperialProductionTechResolution } from './formationProductionTechs';
import type { FormationSteadyBlockReason, SplitTargetBounds } from './formationSplitBounds';
import type { FormationSteadyQueryValues } from './formationSteadyRoute';
import {
  BUILDING_LIMIT,
  calculateProduction,
  effectiveProductionTechs,
  type ProductionConfig,
  type ProductionContext,
} from './production';
import {
  RES_KEYS,
  STEADY_TIE_EPS,
  evalVillagersFromSpend,
  spendForCounts,
  type SteadyProbeSummary,
  type SteadyRowMeta,
} from './formationImperialSteadySearch';
import type { ProductionCalculateOptions } from './productionSupplyTypes';
import type { ProductionResult } from './production';
import type { GatherRes } from './realCost';

export function buildSteadyRowMetas(
  refillIds: readonly number[],
  constraints: readonly FormationPopRowConstraint[],
  probeResult: ProductionResult,
  income: Record<GatherRes, number>,
  roleOverrides: Readonly<Record<string, FormationBatchRole>> | undefined,
  reseedVillagersPerFoodPerMin = 0,
  maxPop?: number,
): SteadyRowMeta[] | { readonly error: string } {
  const popProbe = allocateFormationPop(4, 200, constraints, { roleOverrides, ...(maxPop !== undefined ? { maxPop } : {}) });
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

interface ZeroVilEval {
  readonly counts: number[];
  readonly actualRebuild: number;
  readonly totalBldg: number;
  readonly sumRebuild: number;
  readonly maxExtUtil: number;
}

function evalZeroVilVector(
  summary: SteadyProbeSummary,
  counts: number[],
  allocQty: readonly number[],
): ZeroVilEval | null {
  const spend = spendForCounts(summary, counts);
  if (evalVillagersFromSpend(summary, spend).totalVillagers > 0) return null;
  let actualRebuild = 0;
  let sumRebuild = 0;
  for (let i = 0; i < counts.length; i += 1) {
    const line = summary.lines[i]!;
    const perMin = ratePerMinute(counts[i]!, line.seconds) * line.trainCount;
    if (!(perMin > 0) || !Number.isFinite(perMin)) return null;
    const minutes = allocQty[i]! / perMin;
    if (!(minutes > 0) || !Number.isFinite(minutes)) return null;
    sumRebuild += minutes;
    if (minutes > actualRebuild) actualRebuild = minutes;
  }
  let maxExtUtil = 0;
  for (const res of RES_KEYS) {
    const ext = summary.external[res];
    if (ext > 0) maxExtUtil = Math.max(maxExtUtil, spend[res] / ext);
  }
  return {
    counts,
    actualRebuild,
    totalBldg: counts.reduce((sum, n) => sum + n, 0),
    sumRebuild,
    maxExtUtil,
  };
}

function isBetterZeroVil(a: ZeroVilEval, b: ZeroVilEval): boolean {
  if (Math.abs(a.actualRebuild - b.actualRebuild) > STEADY_TIE_EPS) return a.actualRebuild < b.actualRebuild;
  if (a.totalBldg !== b.totalBldg) return a.totalBldg > b.totalBldg;
  if (Math.abs(a.sumRebuild - b.sumRebuild) > STEADY_TIE_EPS) return a.sumRebuild < b.sumRebuild;
  if (Math.abs(a.maxExtUtil - b.maxExtUtil) > STEADY_TIE_EPS) return a.maxExtUtil < b.maxExtUtil;
  for (let i = 0; i < a.counts.length; i += 1) {
    if (a.counts[i] !== b.counts[i]) return a.counts[i]! > b.counts[i]!;
  }
  return false;
}

/** 仅依靠设施/外供（0 村民）求各路 >=1 座的可养最大建筑组合；连 [1,...,1] 都需村民时返回 null。 */
export function solveZeroVillagerFacilitySplit(params: {
  readonly summary: SteadyProbeSummary;
  readonly metas: readonly SteadyRowMeta[];
  readonly constraints: readonly FormationPopRowConstraint[];
  readonly roleOverrides: Readonly<Record<string, FormationBatchRole>> | undefined;
  readonly popPoolMilli: number;
  readonly continuousDistributionAtPool: readonly number[];
  readonly maxPop?: number;
}): number[] | null {
  const { summary, metas, constraints, roleOverrides, popPoolMilli, continuousDistributionAtPool, maxPop } = params;
  const ones = metas.map(() => 1);
  if (evalVillagersFromSpend(summary, spendForCounts(summary, ones)).totalVillagers > 0) return null;
  const alloc = allocateFormationPop(4, popPoolMilli / 1000, constraints, {
    roleOverrides,
    ...(maxPop !== undefined ? { maxPop } : {}),
  });
  if (!alloc.ok) return null;
  const allocQty = alloc.rows.map((r) => r.qty);
  const seedOnes = evalZeroVilVector(summary, ones, allocQty);
  if (!seedOnes) return null;

  const seeds: ZeroVilEval[] = [seedOnes];
  // 按资源外供约束反推连续 p* 候选种子，与 [1,...,1] 一并做有界贪心增广。
  const spendAt1 = RES_KEYS.reduce(
    (acc, r) => ({ ...acc, [r]: 0 }),
    {} as Record<(typeof RES_KEYS)[number], number>,
  );
  for (let i = 0; i < metas.length; i += 1) {
    const m = metas[i]!;
    const batchesPerMin = (continuousDistributionAtPool[i] ?? 0) / (m.popPerUnit * m.trainCount);
    for (const r of RES_KEYS) spendAt1[r] += m.costPerBatch[r] * batchesPerMin;
  }
  let pStar = 0;
  for (const r of RES_KEYS) {
    if (spendAt1[r] > 0 && summary.external[r] > 0) pStar = Math.max(pStar, spendAt1[r] / summary.external[r]);
  }
  if (pStar > 0 && Number.isFinite(pStar)) {
    const floorVec = metas.map((m, i) => {
      const denom = pStar * m.popPerUnit * m.perMinPerBldg;
      const raw = denom > 0 ? Math.floor((continuousDistributionAtPool[i] ?? 0) / denom) : 1;
      return Math.min(BUILDING_LIMIT, Math.max(1, raw));
    });
    const seedP = evalZeroVilVector(summary, floorVec, allocQty);
    if (seedP) seeds.push(seedP);
  }

  let best = seedOnes;
  const seen = new Set<string>();
  for (const seed of seeds) {
    let cur = seed;
    if (isBetterZeroVil(cur, best)) best = cur;
    for (let guard = 0; guard < 1200; guard += 1) {
      const key = cur.counts.join(',');
      if (seen.has(key)) break;
      seen.add(key);
      let nextBest: ZeroVilEval | null = null;
      for (let i = 0; i < cur.counts.length; i += 1) {
        if (cur.counts[i]! >= BUILDING_LIMIT) continue;
        const candCounts = [...cur.counts];
        candCounts[i] = candCounts[i]! + 1;
        const cand = evalZeroVilVector(summary, candCounts, allocQty);
        if (!cand) continue;
        if (!nextBest || isBetterZeroVil(cand, nextBest)) nextBest = cand;
      }
      if (!nextBest || !isBetterZeroVil(nextBest, cur)) break;
      cur = nextBest;
      if (isBetterZeroVil(cur, best)) best = cur;
    }
  }
  return best.counts;
}

/** 构造统一阻断短路结果；非 bldg 模式清空 queueRows 与 rows，避免 1/1/1 探针泄漏下游。 */
export function buildBlockedSteadyResult(params: {
  readonly ctx: ProductionContext;
  readonly baseConfig: Omit<ProductionConfig, 'rows'>;
  readonly productionOptions?: ProductionCalculateOptions;
  readonly status: Exclude<FormationImperialSteadyStatus, 'ok' | 'hero-only' | 'invalid'>;
  readonly blockReason: FormationSteadyBlockReason;
  readonly steady: FormationSteadyQueryValues;
  readonly bounds: SplitTargetBounds;
  readonly resolution: ImperialProductionTechResolution;
  readonly feitoriaUnitPopMilli: number | null | undefined;
  readonly metas: readonly SteadyRowMeta[];
  readonly constraints: readonly FormationPopRowConstraint[];
  readonly manualQueueRows?: readonly FormationQueueRowSpec[];
}): FormationImperialSteadySuccess {
  const { ctx, baseConfig, productionOptions, status, blockReason, steady, bounds, resolution, feitoriaUnitPopMilli, metas, constraints, manualQueueRows } = params;
  const keepManual = steady.mode === 'bldg' && Boolean(manualQueueRows?.length);
  const emptyConfig: ProductionConfig = { ...baseConfig, rows: [] };
  const emptyResult = calculateProduction(ctx, emptyConfig, productionOptions);
  const queueRows: readonly FormationQueueRowSpec[] = keepManual ? manualQueueRows! : [];
  const rows: FormationImperialSteadyRow[] = keepManual
    ? manualQueueRows!.map((row, index) => {
        const meta = metas[index]!;
        return {
          unitId: row.unit,
          unitZh: ctx.core.unitById[row.unit]?.zh ?? `单位 ${row.unit}`,
          building: row.building,
          buildingZh: ctx.core.buildingById[row.building]?.zh ?? `建筑 ${row.building}`,
          count: row.count,
          theoreticalCount: null,
          continuousArmyPop: 0,
          villagersPerArmyPop: meta.villagersPerArmyPop,
          popPerUnitMilli: meta.popPerUnitMilli,
          trainCount: constraints[index]?.trainCount ?? 1,
          role: meta.role,
          maxQty: meta.maxQty,
          allocation: null,
          paused: row.count === 0,
          rebuildMinutes: null,
          isBottleneck: false,
        };
      })
    : [];
  return {
    ok: true,
    status,
    blockReason,
    ...(feitoriaUnitPopMilli !== undefined ? { feitoriaUnitPopMilli } : {}),
    mode: steady.mode,
    popCapMilli: bounds.popCapMilli,
    heroPopMilli: bounds.heroPopMilli,
    facilityPopMilli: bounds.facilityPopMilli,
    fishingShipPopMilli: bounds.fishingShipPopMilli,
    popPoolMilli: bounds.popPoolMilli,
    villagers: 0,
    baseVillagers: 0,
    reseedVillagersApplied: 0,
    farmReseedClosed: false,
    villagerPopMilli: 0,
    remainingPopMilli: 0,
    armyPopUsedMilli: 0,
    unspentPopMilli: 0,
    allocation: null,
    rows,
    queueRows,
    productionConfig: emptyConfig,
    productionResult: emptyResult,
    productionTechResolution: resolution,
    effectiveProductionTechIds: [...effectiveProductionTechs(ctx, emptyConfig)].sort((a, b) => a - b),
    minExactMilli: bounds.minExactMilli,
    theoreticalRebuildMinutes: null,
    actualRebuildMinutes: null,
    hasPausedRows: queueRows.some((row) => row.count === 0),
    adjustments: [],
    farmReseed: { kind: 'zero-food' },
  };
}
