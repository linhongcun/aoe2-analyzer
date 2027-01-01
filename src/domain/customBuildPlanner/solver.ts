/** Step C：确定性生成、buildSim 闭环校验与阻尼纠偏求解器。 */
import { checkSemantics, checkShape, type BuildOrder } from '../buildOrder';
import { ECO } from '../../data/eco';
import { buildingAge, trainingUnitAge } from '../availabilityAge';
import { productionTechAge } from '../productionTechAge';
import { civNoHouses, simulateBuild, type Res, type Stock, type UpgradeData } from '../buildSim';
import { createStage1PrefixCache } from '../buildSimStage1Checkpoint';
import { freeEcoTechIds } from './steadyState';
import { buildCivCampPhysicsSnapshot } from './planCampExpansion';
import { hasActiveHarassmentEvents } from '../buildHarassment';
import { simSupport } from '../buildSimCoverage';
import { constructionTownCenterBuildTime } from '../buildTimeFacts';
import { evaluateZeroTcOpening } from '../sandboxStartConfig';
import type {
  CustomBuildGoal,
  CustomBuildPlannerContext,
  CustomBuildPlanResult,
  IterationTraceRow,
  PlanAttemptSummary,
  PlanBlocker,
  PlanParams,
  PlannerRunOptions,
} from './types';
import { validateCustomBuildGoal } from './validateGoal';
import { computeSteadyState, farmCapacityModel, naturalFoodBudget, withActualLanding } from './steadyState';
import { makeCustomSimOptions, startVillagersFor } from './planHelpers';
import { generateCandidatePlan } from './planGenerator';
import { applyFeedback, evaluatePlan, initialParams, makeBlocker, mergeFoodBudget, milestonePop } from './evaluatePlan';
import { extractFastImperialMilestones, extractFeudalTransitionMilestones, extractMarketSummary, targetAgeKey } from './evaluateAdvanced';
import { evaluateTargetPhaseSplitLockBlockers } from './phaseSplitLocks';

const SOLVER_RES: readonly Res[] = ['food', 'wood', 'gold', 'stone'];
const stockClone = (x: Stock): Stock => ({ ...x });

function buildRefData(ctx: CustomBuildPlannerContext, civ: string) {
  const generic = civ === 'Generic';
  return {
    units: Object.fromEntries(ctx.core.units.map((u) => [u.id, { age: generic ? u.age : trainingUnitAge(civ, u.id, u.age), up: u.up }])),
    buildings: Object.fromEntries(ctx.core.buildings.map((b) => [b.id, { age: generic ? b.age : buildingAge(b, civ, ctx.trees) }])),
    techs: Object.fromEntries(ctx.core.techs.map((t) => [t.id, { age: generic ? t.age : productionTechAge(t, civ) }])),
    civs: new Set<string>([...Object.keys(ctx.trees.t), 'Generic']),
  };
}

function buildUpgradeData(ctx: CustomBuildPlannerContext): UpgradeData {
  return (ctx.upgrades ?? Object.fromEntries(ctx.core.units.filter((u) => u.up).map((u) => [u.id, u.up]))) as UpgradeData;
}

export function solveCustomBuildPlan(ctx: CustomBuildPlannerContext, rawGoal: CustomBuildGoal, options: PlannerRunOptions = {}): CustomBuildPlanResult {
  const eco = (ctx.eco ?? ECO) as typeof ECO;
  const validation = validateCustomBuildGoal({ ...ctx, eco }, rawGoal);
  const maxIterations = validation.ok ? validation.normalized.maxIterations : (rawGoal.maxIterations ?? 24);
  if (!validation.ok) {
    return {
      schemaVersion: 1,
      status: 'invalid_goal',
      goal: rawGoal,
      errors: validation.errors,
      order: null,
      timeline: null,
      trace: null,
      milestones: null,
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
  const farm = farmCapacityModel({ ...ctx, eco }, goal);
  const baseBudget = naturalFoodBudget(eco, goal, farm);

  if (goal.opening.townCenterCount === 0) {
    const zeroCheck = evaluateZeroTcOpening(goal.opening, goal.civ, eco, ctx.trees);
    if (zeroCheck.kind === 'no_legal_action') {
      return {
        schemaVersion: 1,
        status: 'no_legal_action',
        goal,
        errors: [],
        order: null,
        timeline: null,
        trace: null,
        milestones: null,
        steadyState: steady,
        foodBudget: baseBudget,
        civSupport: { supported: true, degradedToGenericEco: false, simulatedEcoCiv: goal.civ, reasons: [], stillValidNotes: [] },
        blockers: [makeBlocker('resource_short', zeroCheck.reasonZh, '请调整起始库存或恢复通用标准。', zeroCheck.deficits[0]?.res ?? 'wood')],
        feasibilityNotes: [...goal.notes, ...steady.warnings],
        iterations: 0,
        maxIterations,
        ...(options.recordIterationTrace === false ? {} : { iterationTrace: [] }),
        bestAttempt: null,
        noLegalAction: {
          kind: 'zero_tc_unaffordable',
          requiredTcCost: goal.opening.firstTcEffectiveCost,
          deficits: zeroCheck.deficits,
          reasonZh: zeroCheck.reasonZh,
          canAdjustFood: zeroCheck.canAdjustFood,
          canAdjustWood: zeroCheck.canAdjustWood,
          canAdjustStone: zeroCheck.canAdjustStone,
        },
        openingLedger: null,
        cashflowEvents: null,
        assumptions: ['通用无城开局无法支付首座城镇中心或任何前置交存建筑，已直接输出缺口与恢复入口。'],
      };
    }
  }

  const ref = buildRefData(ctx, goal.civ);
  const upgrades = buildUpgradeData(ctx);
  const constructionTcTime = constructionTownCenterBuildTime() ?? 150;
  const buildingPop = Object.fromEntries(
    ctx.core.buildings.filter((b) => ![70, 82, 109, 1251, 1734, 2556].includes(b.id) && (b.pop ?? 0) > 0).map((b) => [b.id, b.pop ?? 0]),
  );
  const buildingAgeMap = Object.fromEntries(ctx.core.buildings.map((b) => [b.id, goal.civ === 'Generic' ? b.age : buildingAge(b, goal.civ, ctx.trees)]));
  const startVils = startVillagersFor(goal.civ, goal.opening);
  const minShapeVils = Math.min(3, startVils);
  const allowDelayedOpeningHouse =
    goal.opening.townCenterCount === 0 || goal.opening.stock.wood < (goal.civ === 'Chinese' ? 25 : 50) || startVils < 2 || goal.opening.overPop;
  const notes = [...goal.notes, ...steady.warnings];
  const preAutoFreeTechs = new Set(freeEcoTechIds(eco, goal.civ, goal.targetAge, goal.simParams.team));
  const prePlanCtx = {
    noHouses: civNoHouses(eco, goal.civ),
    autoFreeTechs: preAutoFreeTechs,
    campPhysics: buildCivCampPhysicsSnapshot(eco, goal, [...new Set([...goal.techs.effectiveEcoTechs, ...preAutoFreeTechs])]),
  };

  const makeConflictResult = (params: PlanParams, conflict: PlanBlocker): CustomBuildPlanResult => ({
    schemaVersion: 1,
    status: 'infeasible',
    goal,
    errors: [],
    order: null,
    timeline: null,
    trace: null,
    milestones: null,
    steadyState: steady,
    foodBudget: baseBudget,
    civSupport: { supported: true, degradedToGenericEco: false, simulatedEcoCiv: goal.civ, reasons: [], stillValidNotes: [] },
    blockers: [conflict],
    feasibilityNotes: [...goal.notes, ...steady.warnings],
    iterations: 0,
    maxIterations,
    ...(options.recordIterationTrace === false ? {} : { iterationTrace: [] }),
    bestAttempt: { params: { ...params, landing: stockClone(params.landing) }, penaltyScore: 1000, blockers: [conflict], iterations: 0, order: null },
    assumptions: ['用户阶段分配覆写超过可用村民数，已按硬锁原则原样保留并报告冲突。'],
  });

  const ovSplits = goal.overrides.phaseSplits;
  const hasAnyPhaseSplitLock = Boolean(
    ovSplits &&
      (['dark', 'feudal', 'castle', 'imperial'] as const).some((phase) => {
        const lock = ovSplits[phase];
        return Boolean(lock && SOLVER_RES.some((r) => lock[r] !== undefined));
      }),
  );

  const localSupportCache = new Map<string, { supported: boolean; reasons: string[] }>();
  const checkSupport = (order: BuildOrder) => {
    const ids = new Set<string>();
    for (const st of order.steps) {
      for (const a of st.actions) {
        ids.add(`a:${a.type}`);
        if (a.type === 'build') ids.add(`b:${a.building}`);
        else if (a.type === 'research') ids.add(`r:${a.tech}`);
        else if (a.type === 'train' || a.type === 'upgrade') ids.add(`u:${a.unit}`);
      }
    }
    const scopeKey = [...ids].sort().join(',');
    let hit = localSupportCache.get(scopeKey);
    if (!hit) {
      hit = simSupport(eco, goal.civ, [order]);
      localSupportCache.set(scopeKey, hit);
    }
    return hit;
  };

  const hasActiveHarassment = hasActiveHarassmentEvents(goal.simParams.harassmentEvents);
  const stage1SimParams = hasActiveHarassment ? { ...goal.simParams, harassmentEvents: undefined } : goal.simParams;
  const stage1SimCache = new Map<string, ReturnType<typeof simulateBuild>>();
  const stage1PrefixCache = createStage1PrefixCache();
  const targetBIds = new Set((goal.milestoneBuildings.length ? goal.milestoneBuildings : goal.requiredBuildings).map((x) => x.buildingId));
  const stage1CompletionSec = (timeline: ReturnType<typeof simulateBuild> | null): number => {
    if (!timeline) return Number.POSITIVE_INFINITY;
    let skippedFirst = false;
    const evs = (timeline.customTrace?.buildingEvents ?? []).filter((e) => {
      if (!targetBIds.has(e.building)) return false;
      if (goal.opening.townCenterCount === 0 && e.building === 109 && !skippedFirst) {
        skippedFirst = true;
        return false;
      }
      return true;
    });
    if (evs.length > 0) return Math.max(...evs.map((e) => e.doneAt));
    return timeline.ageUps.find((x) => x.age === targetAgeKey(goal.targetAge))?.reachAt ?? Number.POSITIVE_INFINITY;
  };

  interface Stage1Candidate {
    readonly conflictResult?: CustomBuildPlanResult;
    readonly best: PlanAttemptSummary | null;
    readonly bestPlan: ReturnType<typeof generateCandidatePlan> | null;
    readonly bestParams: PlanParams | null;
    readonly bestSupport: { supported: boolean; reasons: string[] } | null;
    readonly bestTimeline: ReturnType<typeof simulateBuild> | null;
    readonly finalEval: ReturnType<typeof evaluatePlan> | null;
    readonly iterations: number;
    readonly iterationTrace: IterationTraceRow[];
    readonly completionSec: number;
    readonly tcIdleTotal: number;
    readonly feudalClickVils: number;
  }

  const runStage1 = (seedOffset: PlannerRunOptions['initialSeedOffset'], probeClick?: number): Stage1Candidate => {
    const seedGoal = probeClick !== undefined ? { ...goal, overrides: { ...goal.overrides, feudalClickVils: probeClick } } : goal;
    const { params, conflict } = initialParams(seedGoal, steady, eco, farm.baseCapacity, baseBudget.totalNetFood);
    if (conflict) {
      return {
        conflictResult: makeConflictResult(params, conflict),
        best: null,
        bestPlan: null,
        bestParams: null,
        bestSupport: null,
        bestTimeline: null,
        finalEval: null,
        iterations: 0,
        iterationTrace: [],
        completionSec: Number.POSITIVE_INFINITY,
        tcIdleTotal: Number.POSITIVE_INFINITY,
        feudalClickVils: params.feudalClickVils,
      };
    }

    if (goal.overrides.stoneStartVil === undefined) params.stoneStartVil += seedOffset?.stoneStartVilDelay ?? 0;
    if (goal.overrides.goldStartVil === undefined) params.goldStartVil += seedOffset?.goldStartVilDelay ?? 0;
    if (probeClick === undefined && goal.overrides.feudalClickVils === undefined && seedOffset?.feudalClickVilsDelta) {
      const darkLock = ovSplits?.dark ?? {};
      const feudalLock = ovSplits?.feudal ?? {};
      const landingLock = goal.targetAge === 4 ? (ovSplits?.imperial ?? {}) : goal.targetAge === 3 ? (ovSplits?.castle ?? {}) : feudalLock;
      const allLocked = (lock: Partial<Record<Res, number>>) => SOLVER_RES.every((r) => lock[r] !== undefined);
      const targetRes = landingLock.wood === undefined ? 'wood' : SOLVER_RES.find((r) => landingLock[r] === undefined);
      if (targetRes !== undefined && !allLocked(darkLock) && !(goal.targetAge >= 3 && allLocked(feudalLock))) {
        const nextClick = Math.min(34, params.feudalClickVils + seedOffset.feudalClickVilsDelta);
        const actualDelta = Math.max(0, nextClick - params.feudalClickVils);
        if (actualDelta > 0) {
          params.feudalClickVils = nextClick;
          params.landing[targetRes] += actualDelta;
        }
      }
    }

    let best: PlanAttemptSummary | null = null;
    let bestPlan: ReturnType<typeof generateCandidatePlan> | null = null;
    let bestParams: PlanParams | null = null;
    let bestSupport: { supported: boolean; reasons: string[] } | null = null;
    let bestTimeline: ReturnType<typeof simulateBuild> | null = null;
    let finalEval: ReturnType<typeof evaluatePlan> | null = null;
    let iterations = 0;
    const iterationTrace: IterationTraceRow[] = [];
    const visited = new Set<string>();
    let noImproveStreak = 0;
    for (let iteration = 1; iteration <= maxIterations; iteration++) {
      iterations = iteration;
      const plan = generateCandidatePlan(goal, steady, params, eco, buildingAgeMap, ctx.trees, prePlanCtx);
      const support = checkSupport(plan.order);
      const degraded = goal.civ !== 'Generic' && !support.supported;
      const simCiv = degraded ? 'Generic' : goal.civ;
      const shape = checkShape(plan.order, { minStartVils: minShapeVils });
      const semantic = shape.length
        ? []
        : checkSemantics(plan.order, ref, { allowNoHouses: goal.civ === 'Huns', allowDelayedOpeningHouse, startVils }).errors;
      const errors = [...shape, ...semantic];
      const custom = makeCustomSimOptions(goal, steady, params, eco, constructionTcTime, buildingPop, farm, plan.builderPlans);
      custom.skipErrorBand = true;
      custom.skipTimelineSeries = true;
      let timeline: ReturnType<typeof simulateBuild> | null = null;
      if (errors.length === 0) {
        const bpKey = JSON.stringify(custom.builderPlans);
        const stepKeys = plan.order.steps.map((s) => JSON.stringify([s.vils, s.phase, s.waitForBuilt, s.actions]));
        const cacheKey = `${simCiv}|${bpKey}|${plan.order.id}|${stepKeys.join(';')}`;
        const cached = stage1SimCache.get(cacheKey);
        if (cached) {
          timeline = cached;
        } else {
          custom.stage1Cache = {
            cache: stage1PrefixCache,
            bpKey,
            stepKeys,
            captureAllowed: iteration >= 2 || Boolean(seedOffset) || probeClick !== undefined,
          };
          timeline = simulateBuild(plan.order, simCiv, eco, upgrades, stage1SimParams, custom);
          stage1SimCache.set(cacheKey, timeline);
        }
      }
      const evaluation = timeline
        ? evaluatePlan(goal, steady, errors, timeline)
        : {
            blockers: [makeBlocker('shape_invalid', `生成方案未通过结构校验：${errors[0] ?? '未知错误'}`, '调整生成方案。')],
            penalty: 2000,
            feasible: false,
            actualSteady: steady,
          };
      iterationTrace.push({
        iteration,
        stoneStartVil: params.stoneStartVil,
        goldStartVil: params.goldStartVil,
        feudalClickVils: params.feudalClickVils,
        feudalAddedVils: params.feudalAddedVils,
        penaltyScore: evaluation.penalty,
        blockers: evaluation.blockers,
      });
      if (!best || evaluation.penalty < best.penaltyScore) {
        best = {
          params: { ...params, landing: stockClone(params.landing) },
          penaltyScore: evaluation.penalty,
          blockers: evaluation.blockers,
          iterations: iteration,
          order: plan.order,
        };
        bestPlan = plan;
        bestParams = { ...params, landing: stockClone(params.landing) };
        bestSupport = support;
        bestTimeline = timeline;
        finalEval = evaluation;
        noImproveStreak = 0;
      } else {
        noImproveStreak++;
      }
      if (evaluation.feasible) break;
      const stateKey = JSON.stringify([
        params.feudalClickVils,
        params.feudalAddedVils,
        params.castleAddedVils ?? 0,
        params.landing,
        params.transitionFarms,
        params.stoneStartVil,
        params.goldStartVil,
        params.heavyBuilders,
        params.extraDarkHouses ?? 0,
      ]);
      const seenBefore = visited.has(stateKey);
      visited.add(stateKey);
      const prevRow = iterationTrace.length >= 2 ? iterationTrace[iterationTrace.length - 2] : undefined;
      const stalled =
        seenBefore || (prevRow !== undefined && prevRow.penaltyScore === evaluation.penalty && prevRow.blockers.length === evaluation.blockers.length);
      if (goal.targetAge === 4 && noImproveStreak >= 3 && seenBefore) break;
      if (!applyFeedback(goal, steady, params, evaluation.blockers, timeline, eco, stalled)) break;
    }

    return {
      best,
      bestPlan,
      bestParams,
      bestSupport,
      bestTimeline,
      finalEval,
      iterations,
      iterationTrace,
      completionSec: stage1CompletionSec(bestTimeline),
      tcIdleTotal: bestTimeline?.tcIdleTotal ?? Number.POSITIVE_INFINITY,
      feudalClickVils: bestParams?.feudalClickVils ?? params.feudalClickVils,
    };
  };

  const finalizeCandidate = (cand: Stage1Candidate): CustomBuildPlanResult => {
    if (cand.conflictResult) return cand.conflictResult;
    const { best, bestPlan, bestParams, bestSupport, bestTimeline, finalEval, iterations, iterationTrace } = cand;
    // 仅终态跑 1 次含近 2 格 / 远 7 格误差带的完整重放（两段式 horizonSec 仅在此阶段注入，严禁进入阶段 1 搜索循环）
    const chosenPlan = bestPlan!;
    const chosenParams = bestParams!;
    const support = bestSupport ?? simSupport(eco, goal.civ, [chosenPlan.order]);
    const degraded = goal.civ !== 'Generic' && !support.supported;
    const simCiv = degraded ? 'Generic' : goal.civ;
    const hasHorizon = goal.horizonSec !== undefined;
    const finalCustom = makeCustomSimOptions(goal, steady, chosenParams, eco, constructionTcTime, buildingPop, farm, chosenPlan.builderPlans);
    finalCustom.skipErrorBand = false;
    finalCustom.recordCashflow = true;
    if (goal.mapContext?.mineCaps) {
      finalCustom.mineCaps = goal.mapContext.mineCaps;
    } else if (bestTimeline?.timelineSeries && bestTimeline.openingLedger && bestTimeline.observationTrace && !hasActiveHarassment && !hasHorizon) {
      finalCustom.reuseMainTimeline = bestTimeline;
    }
    if (hasHorizon) {
      finalCustom.horizonSec = goal.horizonSec;
      finalCustom.dynamicPool = true;
      finalCustom.recordMacroTrace = true;
      finalCustom.maxTimeSec = Math.max(finalCustom.maxTimeSec ?? 1800, goal.horizonSec! + 60);
    }
    const finalShape = checkShape(chosenPlan.order, { minStartVils: minShapeVils });
    const finalSemantic = finalShape.length
      ? []
      : checkSemantics(chosenPlan.order, ref, { allowNoHouses: goal.civ === 'Huns', allowDelayedOpeningHouse, startVils }).errors;
    const finalErrors = [...finalShape, ...finalSemantic];
    const finalTimeline = finalErrors.length ? null : simulateBuild(chosenPlan.order, simCiv, eco, upgrades, goal.simParams, finalCustom);
    const horizonLandingOverride = hasHorizon && finalEval ? finalEval.actualSteady.landingVillagers : undefined;
    const evaluated = finalTimeline ? evaluatePlan(goal, steady, finalErrors, finalTimeline, horizonLandingOverride) : finalEval;
    const baselineFeasible = finalEval?.feasible ?? false;
    const hardTimeout = Boolean(finalTimeline?.anomalies.some((a) => a.type === 'timeout'));
    const finalSteady =
      hasHorizon && finalEval
        ? finalTimeline?.customTrace?.landingEffectiveCamps || finalTimeline?.customTrace?.landingFarmAnchors !== undefined
          ? withActualLanding(
              finalEval.actualSteady,
              finalEval.actualSteady.landingVillagers,
              finalTimeline.customTrace.landingEffectiveCamps,
              finalTimeline.customTrace.landingFarmAnchors,
            )
          : finalEval.actualSteady
        : (evaluated?.actualSteady ?? steady);
    const lockCheckLanding = (hasActiveHarassment || hasHorizon) && finalEval ? finalEval.actualSteady.landingVillagers : finalSteady.landingVillagers;
    const finalLockBlockers = evaluateTargetPhaseSplitLockBlockers(goal, lockCheckLanding);
    const baseBlockers = hasHorizon && baselineFeasible ? (finalEval?.blockers ?? []) : (evaluated?.blockers ?? []);
    const finalBlockers =
      finalLockBlockers.length > 0 && !baseBlockers.some((b) => b.code === 'override_conflict')
        ? [...baseBlockers, ...finalLockBlockers]
        : baseBlockers;
    const feasible =
      finalLockBlockers.length === 0 &&
      (hasActiveHarassment || hasHorizon
        ? baselineFeasible && finalErrors.length === 0 && finalTimeline !== null && !hardTimeout
        : (evaluated?.feasible ?? false));
    const steadyWindowVerified =
      hasHorizon && baselineFeasible ? true : (finalTimeline?.customTrace?.slotVerifications ?? []).every((x) => x.continuous && x.maxGapSec <= 2 + 1e-9);

    const foodBudget = finalTimeline ? mergeFoodBudget(naturalFoodBudget(eco, goal, farm), finalTimeline, chosenPlan.transitionFarmsPlanned) : null;
    let skippedFirstTc = false;
    const targetEvents = (finalTimeline?.customTrace?.buildingEvents ?? []).filter((e) => {
      if (!targetBIds.has(e.building)) return false;
      if (goal.opening.townCenterCount === 0 && e.building === 109 && !skippedFirstTc) {
        skippedFirstTc = true;
        return false;
      }
      return true;
    });
    const targetReachedAt = finalTimeline?.ageUps.find((x) => x.age === targetAgeKey(goal.targetAge))?.reachAt ?? null;
    const hasMilitaryProd = goal.steadyProduction.some((x) => x.unitId !== 83);
    const completedBatches = (finalTimeline?.customTrace?.productionBatches ?? []).filter((b) => b.doneAt !== null);
    const firstUnitBatches = hasMilitaryProd
      ? completedBatches.filter((b) => b.unitId !== 83)
      : completedBatches.filter((b) => targetReachedAt !== null && b.startedAt + 1e-9 >= targetReachedAt);
    const firstUnitDoneAt = firstUnitBatches.length ? Math.min(...firstUnitBatches.map((b) => b.doneAt!)) : null;

    const feudalTransition = finalTimeline ? extractFeudalTransitionMilestones(goal, finalTimeline, startVils, milestonePop) : null;
    const fastImperial = finalTimeline ? extractFastImperialMilestones(goal, finalTimeline, eco, startVils, milestonePop, firstUnitDoneAt) : null;
    const marketSummary = finalTimeline ? extractMarketSummary(goal, finalTimeline) : null;

    const milestones = finalTimeline
      ? {
          startingMilitary: goal.opening.scouts,
          feudalClick: milestonePop(finalTimeline, 'feudal', 'clickAt', startVils),
          feudalReach: milestonePop(finalTimeline, 'feudal', 'reachAt', startVils),
          castleClick: milestonePop(finalTimeline, 'castle', 'clickAt', startVils),
          castleReach: milestonePop(finalTimeline, 'castle', 'reachAt', startVils),
          ...(goal.targetAge === 4
            ? {
                imperialClick: milestonePop(finalTimeline, 'imperial', 'clickAt', startVils),
                imperialReach: milestonePop(finalTimeline, 'imperial', 'reachAt', startVils),
              }
            : {}),
          targetAgeReachedAt: targetReachedAt,
          milestonesStartedAt: targetEvents.length ? Math.min(...targetEvents.map((e) => e.startedAt)) : null,
          milestonesCompletedAt: targetEvents.length ? Math.max(...targetEvents.map((e) => e.doneAt)) : null,
          firstUnitDoneAt,
          steadyWindowVerified,
          landingVillagers: finalSteady.landingVillagers,
          ...(feudalTransition ? { feudalTransition } : {}),
          ...(fastImperial ? { fastImperial } : {}),
          ...(marketSummary ? { marketSummary } : {}),
        }
      : null;

    const civSupport = {
      supported: support.supported,
      degradedToGenericEco: degraded,
      simulatedEcoCiv: degraded ? 'Generic' : goal.civ,
      reasons: [...new Set(support.reasons)],
      stillValidNotes: degraded
        ? [
            '原始文明的科技树单位、建筑与科技准入仍在目标校验阶段严格执行。',
            '单位与建筑基础造价、训练周期与重型施工工期仍按固定数据口径计算。',
            '有限自然食物池、腐损率与实建/续种农田规则在降级仿真中保持不变。',
            '重型建筑多人锁定施工、完工归队与人口上限规则仍完整生效。',
          ]
        : [],
    };
    const result: CustomBuildPlanResult = {
      schemaVersion: 1,
      status: feasible ? 'feasible' : 'infeasible',
      goal,
      errors: [],
      order: chosenPlan.order,
      timeline: finalTimeline,
      trace: finalTimeline?.customTrace ?? null,
      milestones,
      steadyState: finalSteady,
      foodBudget,
      civSupport,
      blockers: finalBlockers,
      feasibilityNotes: notes,
      iterations,
      maxIterations,
      ...(options.recordIterationTrace === false ? {} : { iterationTrace }),
      bestAttempt: feasible ? null : best,
      ...(hasActiveHarassment ? { replayedLockedBaseline: true } : {}),
      simOptions: finalCustom,
      noLegalAction: null,
      openingLedger: finalTimeline?.openingLedger ?? null,
      cashflowEvents: finalTimeline?.cashflowEvents ?? null,
      assumptions: [
        '本模型是战略开局规划辅助，不构成竞技胜率或最优性保证。',
        '引野猪计入 1 名村民往返行军耗时，推鹿按斥候操作不扣村民工时；建筑摆位与逐帧拉扯等客户端微操未模拟，真实对局会随操作与地图排布波动。',
        '多人重型建筑按同时到场锁定施工计算；迭代搜索使用 skipErrorBand 加速，终态完整重放近 2 格 / 远 7 格误差带。',
      ],
    };
    return result;
  };

  const mainCand = runStage1(options.initialSeedOffset);
  if (mainCand.conflictResult) return mainCand.conflictResult;

  // 分支 A（主尝试不可行补救）：保留玩家可能锁定的 feudalAddedVils，仅试探未锁定的 feudalClickVils（issue 2581）
  const canRescueInfeasible =
    !options.initialSeedOffset &&
    goal.targetAge === 3 &&
    goal.overrides.feudalClickVils === undefined &&
    !hasAnyPhaseSplitLock &&
    maxIterations >= 12;
  const isBuyStoneCastleScenario =
    goal.market.strategy === 'buy-stone-castle' ||
    (goal.market.orders.some((o) => o.resource === 'Stone' && o.direction === 'buy') &&
      goal.requiredBuildings.some((b) => b.buildingId === 82 || b.buildingId === 1251));
  const mainFeasible = Boolean(mainCand.finalEval?.feasible);
  const shouldRescue = !mainFeasible && canRescueInfeasible;
  // 分支 B（已可行买石拍堡过冗优化）：排除补民锁与封建军事过渡，保障常规开局零额外探测
  const shouldOptimizeBloated =
    mainFeasible &&
    canRescueInfeasible &&
    goal.overrides.feudalAddedVils === undefined &&
    !goal.feudalTransition &&
    isBuyStoneCastleScenario &&
    (mainCand.bestParams?.feudalAddedVils ?? 0) >= 6;

  let winner = mainCand;
  if (shouldRescue || shouldOptimizeBloated) {
    const baseClick = mainCand.iterationTrace[0]?.feudalClickVils ?? mainCand.bestParams?.feudalClickVils ?? 25;
    const candidates: Stage1Candidate[] = mainFeasible ? [mainCand] : [];
    const tried = new Set<number>([baseClick]);
    for (const delta of [1, 2, 3, 4]) {
      const candClick = Math.min(34, baseClick + delta);
      if (tried.has(candClick)) continue;
      tried.add(candClick);
      const cand = runStage1(undefined, candClick);
      if (!cand.conflictResult && cand.finalEval?.feasible) candidates.push(cand);
    }
    if (candidates.length > 0) {
      candidates.sort((a, b) => {
        if (Math.abs(a.completionSec - b.completionSec) > 1e-9) return a.completionSec - b.completionSec;
        if (Math.abs(a.tcIdleTotal - b.tcIdleTotal) > 1e-9) return a.tcIdleTotal - b.tcIdleTotal;
        return a.feudalClickVils - b.feudalClickVils;
      });
      winner = candidates[0]!;
    }
  }
  return finalizeCandidate(winner);
}
