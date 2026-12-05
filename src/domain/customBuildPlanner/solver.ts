/** Step C：确定性生成、buildSim 闭环校验与阻尼纠偏求解器。 */
import { checkSemantics, checkShape, type BuildOrder } from '../buildOrder';
import { ECO } from '../../data/eco';
import { simulateBuild, type BuildTimeline, type Res, type Stock, type UpgradeData } from '../buildSim';
import { simSupport } from '../buildSimCoverage';
import type {
  CustomBuildPlannerContext,
  CustomBuildPlanResult,
  IterationTraceRow,
  NormalizedCustomBuildGoal,
  PlanAttemptSummary,
  PlanBlocker,
  PlanParams,
  PlannerRunOptions,
  PopSnapshot,
} from './types';
import { validateCustomBuildGoal } from './validateGoal';
import { computeSteadyState, farmCapacityModel, naturalFoodBudget } from './steadyState';
import { generateCandidateOrder, makeCustomSimOptions } from './planGenerator';

const RES: Res[] = ['food', 'wood', 'gold', 'stone'];
const sumPop = (villagers: number, military: number): PopSnapshot => ({ villagers, military, totalPop: villagers + military });
const stockClone = (x: Stock): Stock => ({ ...x });
const blocker = (
  code: PlanBlocker['code'],
  reasonZh: string,
  suggestionZh: string,
  resource: Res | null = null,
  stepIndex: number | null = null,
  at: number | null = null,
  shortfall = 0,
): PlanBlocker => ({ code, reasonZh, suggestionZh, resource, stepIndex, at, shortfall });

function initialParams(goal: NormalizedCustomBuildGoal, steady: ReturnType<typeof computeSteadyState>): PlanParams {
  const total = Math.max(1, steady.requiredTotalVillagers);
  let click: number;
  let added = 0;
  if (goal.targetAge === 2) click = Math.max(18, Math.min(28, total));
  else {
    click = goal.civ === 'Bengalis' ? Math.max(20, Math.min(24, total - 4)) : Math.max(24, Math.min(28, total - 6));
    added = Math.max(0, Math.min(12, total - click));
  }
  const ov = goal.overrides;
  click = ov.feudalClickVils ?? click;
  added = ov.feudalAddedVils ?? added;
  if (goal.targetAge === 2) added = 0;
  const landing = { ...steady.requiredVillagersCeil };
  landing.food += goal.civ === 'Bengalis' ? 5 : 3;
  if (landing.wood > 1) landing.wood -= goal.civ === 'Bengalis' ? 2 : 1;
  const finalVils = click + added;
  const landingTotal = RES.reduce((s, r) => s + landing[r], 0);
  if (landingTotal < finalVils) landing.food += finalVils - landingTotal;
  if (landingTotal > finalVils) {
    for (const r of ['stone', 'gold', 'wood', 'food'] as Res[]) {
      const cut = Math.min(landing[r], landingTotal - finalVils);
      landing[r] -= cut;
      if (RES.reduce((s, x) => s + landing[x], 0) <= finalVils) break;
    }
  }
  return {
    feudalClickVils: click,
    feudalAddedVils: added,
    stoneStartVil: ov.stoneStartVil ?? 14,
    goldStartVil: ov.goldStartVil ?? 16,
    heavyBuilders: ov.heavyBuilders ?? 4,
    transitionFarms: Math.max(2, Math.ceil(landing.food * 0.35)),
    landing,
    phaseSplits: ov.phaseSplits ?? {},
  };
}

function refData(ctx: CustomBuildPlannerContext) {
  return {
    units: Object.fromEntries(ctx.core.units.map((u) => [u.id, { age: u.age, up: u.up }])),
    buildings: Object.fromEntries(ctx.core.buildings.map((b) => [b.id, { age: b.age }])),
    techs: Object.fromEntries(ctx.core.techs.map((t) => [t.id, { age: t.age }])),
    civs: new Set<string>([...Object.keys(ctx.trees.t), 'Generic']),
  };
}

function upgradeData(ctx: CustomBuildPlannerContext): UpgradeData {
  return (ctx.upgrades ?? Object.fromEntries(ctx.core.units.filter((u) => u.up).map((u) => [u.id, u.up]))) as UpgradeData;
}

function snapshot(order: BuildOrder, timeline: BuildTimeline, phase: 'feudal-click' | 'feudal' | 'castle-click' | 'castle') {
  const index = order.steps.findIndex((x) => x.phase === phase);
  const row = index >= 0 ? timeline.steps[index] : undefined;
  if (!row) return null;
  return { at: row.doneAt, pop: sumPop(row.vils, Math.max(0, row.pop.used - row.vils)) };
}

function evaluate(
  goal: NormalizedCustomBuildGoal,
  steady: ReturnType<typeof computeSteadyState>,
  orderErrors: string[],
  timeline: BuildTimeline,
): { blockers: PlanBlocker[]; penalty: number; feasible: boolean } {
  const out: PlanBlocker[] = [];
  const trace = timeline.customTrace;
  if (orderErrors.length) out.push(blocker('shape_invalid', `生成方案未通过语义校验：${orderErrors[0]}`, '调整生成顺序或初始分配。'));
  const timedOut = timeline.anomalies.some((x) => x.type === 'timeout');
  if (timedOut && !(timeline.customTrace?.slotVerifications.every((x) => x.batches >= 3) ?? false))
    out.push(blocker('timeout', '模拟在时限内未完成。', '降低初始人口目标或优化资源配比。'));
  const steadyVerified = trace?.slotVerifications.every((x) => x.batches >= 3) ?? false;
  if (timeline.tcIdleTotal > 15 && !steadyVerified)
    out.push(blocker('tc_idle', `城镇中心累计闲置 ${timeline.tcIdleTotal.toFixed(1)} 秒。`, '增加前期食物或降低点击人口。', 'food'));
  if ((trace?.darkMaxSingleTcIdleSec ?? 0) > 5 && !steadyVerified)
    out.push(blocker('tc_idle', `黑暗时代单次城镇中心闲置 ${trace!.darkMaxSingleTcIdleSec.toFixed(1)} 秒。`, '前置更多食物村民。', 'food'));
  if ((trace?.preTargetAgePopBlockSec ?? 0) > 2)
    out.push(blocker('pop_block', `目标时代前卡房 ${trace!.preTargetAgePopBlockSec.toFixed(1)} 秒。`, '提前房屋建造或减少无效村民移动。'));
  if (!timeline.ageUps.some((x) => x.age === (goal.targetAge === 2 ? 'feudal' : 'castle')))
    out.push(blocker('resource_short', '未到达目标时代。', '增加关键资源采集或降低目标人口。'));
  for (const need of goal.requiredBuildings) {
    const builtCount = need.buildingId === 109 ? (timeline.customTrace?.activeTcCount ?? 1) : 0;
    if (need.buildingId === 109 && builtCount < need.count + 1) out.push(blocker('missing_building', '额外城镇中心未完工。', '提前采石/伐木或增加施工村民。'));
    if (need.buildingId !== 109 && !timeline.customTrace?.buildingEvents.some((x) => x.building === need.buildingId))
      out.push(blocker('missing_building', `建筑 ${need.buildingId} 未完工。`, '提前准备建筑成本并确保村民施工。'));
  }
  if (trace) {
    for (const slot of trace.slotVerifications) {
      if (slot.batches < 3)
        out.push(blocker('steady_gap', `产地 ${slot.buildingId} 槽位 ${slot.slot} 只有 ${slot.batches} 个完成批次。`, '延长观测或补足持续训练资源。'));
    }
  }
  if (!steady.coversSteadySpend) {
    const worst = RES.find((r) => steady.effectiveIncomePerMin[r] < steady.totalSpendPerMin[r] * 0.98) ?? 'food';
    out.push(blocker('resource_short', `落地分民不能覆盖稳态开销，缺口主要在${worst}。`, '增加对应资源村民或调整生产结构。', worst));
  }
  const unique = new Map(out.map((x) => [`${x.code}:${x.reasonZh}`, x]));
  const blockers = [...unique.values()];
  let penalty = orderErrors.length * 1000;
  for (const b of blockers)
    penalty += b.code === 'timeout' || b.code === 'missing_building' ? 500 : b.code === 'steady_gap' || b.code === 'resource_short' ? 200 : 80;
  return { blockers, penalty, feasible: blockers.length === 0 };
}

function mergeFoodBudget(base: ReturnType<typeof naturalFoodBudget>, timeline: BuildTimeline, transitionFarms: number) {
  const tr = timeline.customTrace;
  if (!tr) return base;
  for (const key of ['sheep', 'boar', 'berries', 'deer'] as const) {
    base[key].gatheredFood = tr.naturalFood[key].gathered;
    base[key].depletedAt = tr.naturalFood[key].depletedAt;
  }
  base.firstFarmPaidAt = tr.farms.firstPaidAt;
  base.firstFarmCompletedAt = tr.farms.firstCompletedAt;
  base.transitionFarmsBuilt = transitionFarms;
  base.reseedCount = tr.farms.reseedCount;
  base.fallowVillagerSeconds = tr.farms.fallowVillagerSeconds;
  return base;
}

const solveCache = new Map<string, CustomBuildPlanResult>();

export function solveCustomBuildPlan(
  ctx: CustomBuildPlannerContext,
  rawGoal: import('./types').CustomBuildGoal,
  options: PlannerRunOptions = {},
): CustomBuildPlanResult {
  const cacheKey = JSON.stringify([rawGoal, options.recordIterationTrace === false, ctx.core.units.length]);
  const cached = solveCache.get(cacheKey);
  if (cached) return JSON.parse(JSON.stringify(cached)) as CustomBuildPlanResult;
  const eco = (ctx.eco ?? ECO) as typeof ECO;
  const validation = validateCustomBuildGoal({ ...ctx, eco }, rawGoal);
  const maxIterations = validation.ok ? validation.normalized.maxIterations : (rawGoal.maxIterations ?? 24);
  const emptyMilestones = null;
  if (!validation.ok) {
    return {
      schemaVersion: 1,
      status: 'invalid_goal',
      goal: rawGoal,
      errors: validation.errors,
      order: null,
      timeline: null,
      trace: null,
      milestones: emptyMilestones,
      steadyState: null,
      foodBudget: null,
      civSupport: null,
      blockers: [],
      feasibilityNotes: [],
      iterations: 0,
      maxIterations,
      bestAttempt: null,
      assumptions: [],
    };
  }
  const goal = validation.normalized;
  const steady = computeSteadyState({ ...ctx, eco }, goal, eco);
  const params = initialParams(goal, steady);
  const farm = farmCapacityModel({ ...ctx, eco }, goal);
  const notes = [...goal.notes, ...steady.warnings];
  let best: PlanAttemptSummary | null = null;
  let finalEval: { blockers: PlanBlocker[]; penalty: number; feasible: boolean } | null = null;
  let finalOrder: BuildOrder | null = null;
  let finalTimeline: BuildTimeline | null = null;
  let finalSkipErrorBand = true;
  let iterations = 0;
  const iterationTrace: IterationTraceRow[] = [];
  const visited = new Set<string>();
  const supportSeeds: BuildOrder[] = [];

  for (let iteration = 1; iteration <= maxIterations; iteration++) {
    iterations = iteration;
    const order = generateCandidateOrder(goal, steady, params, eco);
    if (!supportSeeds.length) supportSeeds.push(order);
    const support = simSupport(eco, goal.civ, supportSeeds);
    const degraded = goal.civ !== 'Generic' && !support.supported;
    const simCiv = degraded ? 'Generic' : goal.civ;
    const shape = checkShape(order);
    const semantic = shape.length
      ? []
      : checkSemantics(order, refData(ctx), { allowNoHouses: goal.civ === 'Huns', startVils: goal.civ === 'Chinese' ? 6 : goal.civ === 'Mayans' ? 4 : 3 })
          .errors;
    const errors = [...shape, ...semantic];
    const constructionTcTime = goal.civ === 'Cumans' && goal.targetAge === 2 ? 270 : 150;
    const custom = makeCustomSimOptions(goal, steady, params, eco, constructionTcTime, { 82: 20, 109: 5 }, farm);
    custom.initialCompletedTechs = [];
    custom.skipErrorBand = iteration > 1;
    const timeline = errors.length ? null : simulateBuild(order, simCiv, eco, upgradeData(ctx), goal.simParams, custom);
    const evaluation = timeline
      ? evaluate(goal, steady, errors, timeline)
      : { blockers: [blocker('shape_invalid', `生成方案未通过结构校验：${errors[0] ?? '未知错误'}`, '调整生成方案。')], penalty: 1000, feasible: false };
    finalEval = evaluation;
    finalOrder = order;
    finalTimeline = timeline;
    finalSkipErrorBand = custom.skipErrorBand === true;
    const row = {
      iteration,
      stoneStartVil: params.stoneStartVil,
      goldStartVil: params.goldStartVil,
      feudalClickVils: params.feudalClickVils,
      feudalAddedVils: params.feudalAddedVils,
      penaltyScore: evaluation.penalty,
      blockers: evaluation.blockers,
    };
    iterationTrace.push(row);
    if (!best || evaluation.penalty < best.penaltyScore)
      best = {
        params: { ...params, landing: stockClone(params.landing) },
        penaltyScore: evaluation.penalty,
        blockers: evaluation.blockers,
        iterations: iteration,
        order,
      };
    if (evaluation.feasible) break;
    const key = JSON.stringify([params.feudalClickVils, params.feudalAddedVils, params.landing, params.transitionFarms]);
    if (visited.has(key)) break;
    visited.add(key);
    const explicitHard = ['feudalClickVils', 'feudalAddedVils', 'stoneStartVil', 'goldStartVil', 'heavyBuilders'].some(
      (k) => rawGoal.overrides?.[k as keyof NonNullable<typeof rawGoal.overrides>] !== undefined,
    );
    if (explicitHard) break;
    const primary = evaluation.blockers[0];
    if (!primary) break;
    if (primary.code === 'pop_block') params.landing.wood += 1;
    else if (primary.resource === 'wood') {
      params.landing.wood += 1;
      if (params.landing.food > 1) params.landing.food -= 1;
    } else if (primary.resource === 'gold') {
      params.landing.gold += 1;
      if (params.landing.food > 1) params.landing.food -= 1;
    } else if (primary.resource === 'stone') params.landing.stone += 1;
    else if (primary.code === 'timeout' || primary.resource === 'food') {
      if (params.landing.wood > 1) {
        params.landing.wood -= 1;
        params.landing.food += 1;
      }
    } else params.transitionFarms += 1;
  }

  if (finalOrder && finalTimeline && finalSkipErrorBand) {
    const constructionTcTime = goal.civ === 'Cumans' && goal.targetAge === 2 ? 270 : 150;
    const finalCustom = makeCustomSimOptions(goal, steady, params, eco, constructionTcTime, { 82: 20, 109: 5 }, farm);
    finalCustom.initialCompletedTechs = [];
    finalCustom.skipErrorBand = false;
    const supportNow = simSupport(eco, goal.civ, supportSeeds);
    const simCiv = goal.civ !== 'Generic' && !supportNow.supported ? 'Generic' : goal.civ;
    finalTimeline = simulateBuild(finalOrder, simCiv, eco, upgradeData(ctx), goal.simParams, finalCustom);
    finalEval = evaluate(goal, steady, [], finalTimeline);
  }

  const support = simSupport(eco, goal.civ, supportSeeds);
  const degraded = goal.civ !== 'Generic' && !support.supported;
  const feasible = finalEval?.feasible ?? false;
  const timeline = finalTimeline;
  const foodBudget = timeline ? mergeFoodBudget(naturalFoodBudget(eco, goal, farm), timeline, params.transitionFarms) : null;
  if (foodBudget) {
    foodBudget.farmCapacityModel = {
      baseCapacity: farm.baseCapacity,
      techAdds: farm.techAdds,
      upgradeMultiplier: farm.upgradeMultiplier,
      pendingReason: farm.pendingReason,
    };
  }
  const milestones = timeline
    ? {
        startingMilitary: 1 as const,
        feudalClick: snapshot(finalOrder!, timeline, 'feudal-click'),
        feudalReach: snapshot(finalOrder!, timeline, 'feudal'),
        castleClick: snapshot(finalOrder!, timeline, 'castle-click'),
        castleReach: snapshot(finalOrder!, timeline, 'castle'),
        targetAgeReachedAt: timeline.ageUps.find((x) => x.age === (goal.targetAge === 2 ? 'feudal' : 'castle'))?.reachAt ?? null,
        milestonesStartedAt: timeline.customTrace?.buildingEvents[0]?.startedAt ?? null,
        milestonesCompletedAt: timeline.customTrace?.buildingEvents.at(-1)?.doneAt ?? null,
        firstUnitDoneAt: timeline.customTrace?.productionBatches.find((x: { doneAt: number | null }) => x.doneAt !== null)?.doneAt ?? null,
        steadyWindowVerified: (timeline.customTrace?.slotVerifications ?? []).every((x) => x.batches >= 3),
        landingVillagers: params.landing,
      }
    : null;
  const civSupport = {
    supported: support.supported,
    degradedToGenericEco: degraded,
    simulatedEcoCiv: degraded ? 'Generic' : goal.civ,
    reasons: support.reasons,
    stillValidNotes: degraded ? ['经济模拟降级为 Generic；原始文明科技树与兵种准入仍在目标校验阶段严格执行。'] : [],
  };
  const result: CustomBuildPlanResult = {
    schemaVersion: 1,
    status: feasible ? 'feasible' : 'infeasible',
    goal,
    errors: [],
    order: finalOrder,
    timeline,
    trace: timeline?.customTrace ?? null,
    milestones,
    steadyState: steady,
    foodBudget,
    civSupport,
    blockers: finalEval?.blockers ?? [],
    feasibilityNotes: notes,
    iterations,
    maxIterations,
    ...(options.recordIterationTrace === false ? {} : { iterationTrace }),
    bestAttempt: feasible ? null : best,
    assumptions: [
      '本模型是战略开局规划辅助，不构成竞技胜率或最优性保证。',
      '赶鹿、引猪与客户端微操按确定性理想模型处理，真实对局会因操作与地图随机性波动。',
      '循环引用观察窗误差带按最终参数重放；单次求解使用 skipErrorBand 加速迭代。',
    ],
  };
  solveCache.set(cacheKey, JSON.parse(JSON.stringify(result)) as CustomBuildPlanResult);
  return result;
}
