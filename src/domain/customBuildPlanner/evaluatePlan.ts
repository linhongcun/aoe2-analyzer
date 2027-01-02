/** Step C 辅助模块：初始求解参数、严格零绕过 C1-C8 评估、R1-R6 阻尼纠偏与里程碑快照。 */
import type { BuildTimeline, EcoData, Res, Stock } from '../buildSim';
import type { NormalizedCustomBuildGoal, PlanBlocker, PlanParams, PopSnapshot } from './types';
import { computeSteadyState, naturalFoodBudget, withActualLanding } from './steadyState';
import { HEAVY_IDS, postTargetBuildVils, startVillagersFor, totalBuildingStoneNeed } from './planHelpers';
import { allocateLanding, checkPhaseSplitConflicts, computeAdvancedSeeds, evaluateMarketBlockers, targetAgeKey, type TargetAgeKey } from './evaluateAdvanced';
import { evaluateTargetPhaseSplitLockBlockers } from './phaseSplitLocks';

const RES: readonly Res[] = ['food', 'wood', 'gold', 'stone'];
const stockSum = (x: Stock) => x.food + x.wood + x.gold + x.stone;

export const makeBlocker = (
  code: PlanBlocker['code'],
  reasonZh: string,
  suggestionZh: string,
  resource: Res | null = null,
  stepIndex: number | null = null,
  at: number | null = null,
  shortfall = 0,
): PlanBlocker => ({ code, reasonZh, suggestionZh, resource, stepIndex, at, shortfall });

function plannedFinalVils(
  goal: NormalizedCustomBuildGoal,
  click: number,
  added: number,
  castleAdded: number,
  heavyBuilders: number,
  eco: EcoData,
): number {
  const ov = goal.overrides;
  if (goal.targetAge === 2) {
    if (ov.feudalAddedVils !== undefined) return click + ov.feudalAddedVils;
    return click + Math.max(postTargetBuildVils(goal, heavyBuilders, eco), added);
  }
  if (goal.targetAge === 4) {
    const freeCastle = goal.civ === 'Bengalis' ? 2 : 0;
    return click + added + Math.max(freeCastle, castleAdded) + postTargetBuildVils(goal, heavyBuilders, eco);
  }
  return click + added + postTargetBuildVils(goal, heavyBuilders, eco);
}

export function initialParams(
  goal: NormalizedCustomBuildGoal,
  steady: ReturnType<typeof computeSteadyState>,
  eco: EcoData,
  farmBaseCap: number,
  netNaturalFood: number,
): { params: PlanParams; conflict: PlanBlocker | null } {
  const ov = goal.overrides;
  const heavyBuilders = ov.heavyBuilders ?? 4;
  const startVils = startVillagersFor(goal.civ, goal.opening);
  const postVils = postTargetBuildVils(goal, heavyBuilders, eco);
  const totalSteady = Math.max(1, steady.requiredTotalVillagers);
  const openingStone =
    goal.opening.townCenterCount === 0
      ? Math.max(0, goal.opening.stock.stone - goal.opening.firstTcEffectiveCost.stone)
      : goal.opening.stock.stone;

  let click: number;
  let added: number;
  let castleAdded = 0;
  if (goal.targetAge === 2) {
    const baseMin = steady.requiredVillagersExact.gold > 0 ? 19 : 18;
    const minAge2 = Math.max(baseMin, startVils + (steady.requiredVillagersExact.gold > 0 ? 16 : 15));
    const needClick = Math.max(minAge2, totalSteady - postVils);
    click = Math.max(minAge2, Math.min(28, needClick));
    added = ov.feudalAddedVils ?? 0;
  } else {
    const needCastleClick = Math.max(23, totalSteady - postVils);
    const netStoneSeed = Math.max(0, totalBuildingStoneNeed(goal, eco) - openingStone);
    if (goal.civ === 'Bengalis') {
      click = Math.max(24, Math.min(25, needCastleClick - 4));
      added = Math.max(netStoneSeed >= 450 ? 7 : 4, needCastleClick - click);
    } else {
      const minClick = Math.max(25, startVils + 22);
      click = Math.max(minClick, Math.min(27, needCastleClick - 2));
      added = Math.max(2, needCastleClick - click);
    }
  }
  const netStoneBase = Math.max(0, totalBuildingStoneNeed(goal, eco) - openingStone);
  let defaultStoneStart = netStoneBase > 0 ? Math.max(14, Math.min(click - 2, netStoneBase >= 600 ? 15 : 19)) : 60;
  let defaultGoldStart = goal.targetAge >= 3 ? Math.max(15, Math.min(click - 1, 20)) : steady.landingVillagers.gold > 0 ? click + 1 : 60;
  let extraPreFood = 0;
  const isNonStandardSeed = goal.opening.config.preset !== 'standard' || goal.opening.isCustomized;
  if (isNonStandardSeed) {
    const foodDeficit = Math.max(0, 200 - goal.opening.stock.food);
    const goldDeficit = Math.max(0, 100 - goal.opening.stock.gold);
    if (foodDeficit > 0) extraPreFood += foodDeficit;
    if (goldDeficit > 0) {
      if (goal.targetAge >= 3) defaultGoldStart = Math.max(12, Math.min(click - 3, defaultGoldStart - Math.ceil(goldDeficit / 35)));
      else if (goal.techs.loom === 'dark' && goal.opening.stock.gold < 50) defaultGoldStart = Math.min(defaultGoldStart, Math.max(12, click - 6));
    }
  }
  if (goal.targetAge === 4 || goal.feudalTransition || goal.market.strategy !== 'none') {
    const adv = computeAdvancedSeeds({ goal, eco, startVils, totalSteady, postVils, defaultClick: click, defaultAdded: added, defaultGoldStart, defaultStoneStart });
    ({ click, added, castleAdded, goldStart: defaultGoldStart, stoneStart: defaultStoneStart, extraPreFood } = adv);
  }
  if (ov.feudalClickVils !== undefined) click = ov.feudalClickVils;
  if (ov.feudalAddedVils !== undefined) added = ov.feudalAddedVils;
  else if (goal.targetAge === 3 && click + added + postVils < totalSteady) added = Math.min(15, Math.max(added, totalSteady - click - postVils));
  else if (goal.targetAge === 2 && ov.feudalClickVils === undefined && click + postVils < totalSteady) click = Math.min(40, totalSteady - postVils);
  else if (goal.targetAge === 2 && ov.feudalClickVils !== undefined && click + postVils < totalSteady)
    added = Math.min(15, Math.max(postVils, totalSteady - click));
  if (ov.castleAddedVils !== undefined) castleAdded = ov.castleAddedVils;
  else if (goal.targetAge === 4 && click + added + castleAdded + postVils < totalSteady)
    castleAdded = Math.min(15, Math.max(castleAdded, totalSteady - click - added - postVils));

  const castleClick = goal.targetAge >= 3 ? click + added : click;
  const freeCastle = goal.targetAge === 4 && goal.civ === 'Bengalis' ? 2 : 0;
  const imperialClick = goal.targetAge === 4 ? castleClick + Math.max(freeCastle, castleAdded) : castleClick;
  const finalVils = plannedFinalVils(goal, click, added, castleAdded, heavyBuilders, eco);

  const darkLock = ov.phaseSplits?.dark ?? {};
  const feudalLock = ov.phaseSplits?.feudal ?? {};
  const castleLock = ov.phaseSplits?.castle ?? {};
  const imperialLock = ov.phaseSplits?.imperial ?? {};
  const feudalAvail = goal.targetAge >= 3 ? castleClick : finalVils;
  const castleAvail = goal.targetAge === 4 ? imperialClick : finalVils;
  const conflict = checkPhaseSplitConflicts({ targetAge: goal.targetAge, click, feudalAvail, castleAvail, finalVils, darkLock, feudalLock, castleLock, imperialLock });

  const landingLock = goal.targetAge === 4 ? imperialLock : goal.targetAge === 3 ? castleLock : feudalLock;
  const landing = allocateLanding(finalVils, steady.requiredVillagersExact, landingLock);

  const preTargetFoodNeed =
    (goal.targetAge === 2 ? Math.max(2520, (click - startVils) * 50 + 500 + 1150) : Math.max(2700, (castleClick - startVils) * 50 + 500 + 800 + 450)) + extraPreFood;
  const estTransition = Math.max(1, Math.min(8, Math.ceil(Math.max(0, preTargetFoodNeed - netNaturalFood) / Math.max(1, farmBaseCap))));

  return {
    params: {
      feudalClickVils: click,
      feudalAddedVils: added,
      ...(goal.targetAge === 4 ? { castleAddedVils: castleAdded } : {}),
      stoneStartVil: ov.stoneStartVil ?? defaultStoneStart,
      goldStartVil: ov.goldStartVil ?? defaultGoldStart,
      heavyBuilders,
      transitionFarms: estTransition,
      landing,
      phaseSplits: ov.phaseSplits ?? {},
      extraDarkHouses: 0,
    },
    conflict,
  };
}

function popAt(timeline: BuildTimeline, at: number, startVils: number): PopSnapshot {
  const paidVils = (timeline.villagerEvents ?? []).filter((e) => e.to <= at + 1e-9).length;
  const bonusVils = (timeline.bonusVillagerEvents ?? []).filter((e) => e.at <= at + 1e-9).reduce((s, e) => s + e.count, 0);
  const villagers = startVils + paidVils + bonusVils;
  const milTrained = (timeline.customTrace?.productionBatches ?? []).filter((b) => b.unitId !== 83 && b.startedAt <= at + 1e-9).length;
  const transitionMil = (timeline.customTrace?.transitionBatches ?? []).filter((b) => b.queuedAt <= at + 1e-9).length;
  const startScouts = timeline.combatTrace?.startScouts ?? 1;
  const military = startScouts + milTrained + transitionMil;
  return { villagers, military, totalPop: villagers + military };
}

export function milestonePop(timeline: BuildTimeline, age: TargetAgeKey, kind: 'clickAt' | 'reachAt', startVils: number) {
  const row = timeline.ageUps.find((x) => x.age === age);
  if (!row) return null;
  if (kind === 'clickAt' && row.clickVils !== undefined && row.clickPop !== undefined) {
    return {
      at: row.clickAt,
      pop: { villagers: row.clickVils, military: Math.max(0, row.clickPop - row.clickVils), totalPop: row.clickPop },
    };
  }
  return { at: row[kind], pop: popAt(timeline, row[kind], startVils) };
}

export function evaluatePlan(
  goal: NormalizedCustomBuildGoal,
  steady: ReturnType<typeof computeSteadyState>,
  orderErrors: string[],
  timeline: BuildTimeline,
  landingVillagersOverride?: Readonly<Record<Res, number>>,
): { blockers: PlanBlocker[]; penalty: number; feasible: boolean; actualSteady: ReturnType<typeof computeSteadyState> } {
  const out: PlanBlocker[] = [];
  const trace = timeline.customTrace;
  const actualLanding = landingVillagersOverride ?? trace?.landingVillagers ?? { food: 0, wood: 0, gold: 0, stone: 0 };
  const actualSteady = withActualLanding(steady, actualLanding, trace?.landingEffectiveCamps, trace?.landingFarmAnchors);

  // C1-C4: 严格零绕过（非标准/标准满人口消费三项有效值；标准低食物仅消费有效 TC 闲置）
  const isNonStandardOpening = goal.opening.config.preset !== 'standard' || goal.opening.isCustomized;
  const hasPopWait = isNonStandardOpening || (goal.opening.popUsed >= goal.opening.popCap && !goal.opening.noHouses);
  const tcIdleCheck = hasPopWait || goal.opening.stock.food < 50 ? (trace?.effectiveTcIdleTotal ?? timeline.tcIdleTotal) : timeline.tcIdleTotal;
  const darkMaxIdleCheck = hasPopWait || goal.opening.stock.food < 50 ? (trace?.effectiveDarkMaxSingleTcIdleSec ?? trace?.darkMaxSingleTcIdleSec ?? 0) : (trace?.darkMaxSingleTcIdleSec ?? 0);
  const popBlockCheck = hasPopWait ? (trace?.effectivePreTargetAgePopBlockSec ?? trace?.preTargetAgePopBlockSec ?? 0) : (trace?.preTargetAgePopBlockSec ?? 0);
  if (orderErrors.length) out.push(makeBlocker('shape_invalid', `生成方案未通过语义校验：${orderErrors[0]}`, '调整生成顺序或初始分配。'));
  if (timeline.anomalies.some((x) => x.type === 'timeout')) out.push(makeBlocker('timeout', '模拟在时限内未完成。', '调整人口或资源配比。'));
  if (tcIdleCheck > 15 + 1e-9)
    out.push(makeBlocker('tc_idle', `城镇中心累计闲置 ${tcIdleCheck.toFixed(1)} 秒。`, '增加前期食物或调整点击人口。', 'food'));
  if (darkMaxIdleCheck > 5 + 1e-9)
    out.push(makeBlocker('tc_idle', `黑暗时代单次城镇中心闲置 ${darkMaxIdleCheck.toFixed(1)} 秒。`, '前置更多食物村民。', 'food'));
  if (popBlockCheck > 2 + 1e-9)
    out.push(makeBlocker('pop_block', `目标时代前卡房 ${popBlockCheck.toFixed(1)} 秒。`, '提前房屋建造并留足木材。', 'wood'));

  // C5: 到达目标时代 + 目标建筑完工座数 >= count + 重型开工延迟 <= 2s
  const targetAgeRow = timeline.ageUps.find((x) => x.age === targetAgeKey(goal.targetAge));
  if (!targetAgeRow) out.push(makeBlocker('resource_short', '未到达目标时代。', '增加关键资源采集或调整目标人口。'));
  const targetAt = targetAgeRow?.reachAt;
  out.push(...evaluateMarketBlockers(goal, timeline));
  if (goal.feudalTransition) {
    const doneFt = (trace?.transitionBatches ?? []).filter((b) => b.doneAt !== null).length;
    if (doneFt < goal.feudalTransition.count)
      out.push(makeBlocker('steady_gap', `封建过渡兵仅完成 ${doneFt}/${goal.feudalTransition.count} 个。`, '增加封建补民或对应资源采集。', 'food'));
  }

  const isZeroTcStart = goal.opening.townCenterCount === 0;
  for (const need of goal.requiredBuildings) {
    const rawDoneCount = timeline.buildingsDone.filter((x) => x.building === need.buildingId).length;
    const doneCount = isZeroTcStart && need.buildingId === 109 ? Math.max(0, rawDoneCount - 1) : rawDoneCount;
    if (doneCount < need.count)
      out.push(makeBlocker('missing_building', `建筑 ${need.buildingId} 实际完工 ${doneCount}/${need.count} 座。`, '提前准备建筑成本并保留施工村民。'));
    if (HEAVY_IDS.has(need.buildingId) && targetAt !== undefined) {
      const rawEvents = (trace?.buildingEvents ?? []).filter((x) => x.building === need.buildingId);
      const events = isZeroTcStart && need.buildingId === 109 ? rawEvents.slice(1) : rawEvents;
      const worstDelay = events.slice(0, need.count).reduce((mx, ev) => Math.max(mx, ev.startedAt - targetAt), 0);
      if (events.length < need.count || worstDelay > 2 + 1e-9) {
        const resHint: Res = need.buildingId === 82 || need.buildingId === 1251 ? 'stone' : 'wood';
        out.push(
          makeBlocker(
            'missing_building',
            `重型建筑 ${need.buildingId} 到时代后 ${worstDelay.toFixed(1)}s 才开工或座数不足。`,
            '提前采集石料/木材并保留施工村民。',
            resHint,
            null,
            targetAt,
          ),
        );
      }
    }
  }

  // C6: 全部稳态槽位 continuous === true（>=3 批且 maxGapSec <= 2.0s）
  for (const slot of trace?.slotVerifications ?? []) {
    if (!slot.continuous || slot.batches < 3 || slot.maxGapSec > 2 + 1e-9) {
      const line = steady.productionLines.find((l) => l.unitId === slot.unitId && l.buildingId === slot.buildingId);
      const primaryRes: Res =
        line && line.cost.gold >= line.cost.food && line.cost.gold > 0 ? 'gold' : line && line.cost.wood > line.cost.food ? 'wood' : 'food';
      out.push(
        makeBlocker(
          'steady_gap',
          `产地 ${slot.buildingId} 槽位 ${slot.slot} 批次 ${slot.batches}、最大断训 ${slot.maxGapSec.toFixed(1)}s。`,
          '补足持续训练资源或调整落地分民。',
          primaryRes,
          null,
          slot.slotReadyAt,
        ),
      );
    }
  }

  // C7: 实际落地分民有效收入 >= 0.98 * totalSpendPerMin
  if (!actualSteady.coversSteadySpend) {
    let worstRes: Res = 'food';
    let worstRatio = 1;
    for (const r of RES) {
      if (actualSteady.totalSpendPerMin[r] <= 1e-9) continue;
      const ratio = actualSteady.effectiveIncomePerMin[r] / actualSteady.totalSpendPerMin[r];
      if (ratio < worstRatio) {
        worstRatio = ratio;
        worstRes = r;
      }
    }
    out.push(
      makeBlocker(
        'resource_short',
        `实际落地分民收入不足以覆盖稳态开销，缺口在 ${worstRes}（${actualSteady.effectiveIncomePerMin[worstRes].toFixed(1)}/${actualSteady.totalSpendPerMin[worstRes].toFixed(1)} 每分钟）。`,
        '增加对应资源落地村民或调整生产结构。',
        worstRes,
      ),
    );
  }

  // C8: 农田休耕断粮门禁 + 目标阶段实际落地分民硬锁核验 + 关键动作资源阻塞诊断
  if ((trace?.farms.fallowVillagerSeconds ?? 0) > 15 + 1e-9)
    out.push(makeBlocker('farm_fallow', `农田休耕/断粮 ${trace!.farms.fallowVillagerSeconds.toFixed(1)} 村民秒。`, '增加伐木村民保障续田木材。', 'wood'));
  out.push(...evaluateTargetPhaseSplitLockBlockers(goal, actualLanding));

  const hasCoreFailure = out.length > 0;
  const heavyEntityIds = new Set(['82', '109', '1251']);
  let skippedZeroTcFirstTc = false;
  for (const st of timeline.steps) {
    const isZeroTcFirstTcStep = isZeroTcStart && !skippedZeroTcFirstTc && st.action === 'build' && st.entity?.id === '109';
    if (isZeroTcFirstTcStep) skippedZeroTcFirstTc = true;
    const isHeavy = !isZeroTcFirstTcStep && st.action === 'build' && st.entity?.id !== undefined && heavyEntityIds.has(st.entity.id);
    for (const a of st.anomalies) {
      if (a.type !== 'resource_short' || !a.resource) continue;
      const wait = a.waitSec ?? 0;
      if ((isHeavy && wait >= 2) || (hasCoreFailure && wait >= 15)) {
        out.push(
          makeBlocker(
            'resource_short',
            `${a.from.toFixed(1)}s 处缺 ${a.resource} ${Math.max(0, a.shortfall ?? 0).toFixed(0)}（等待 ${wait.toFixed(1)}s）。`,
            '提前调配村民采集该短缺资源。',
            a.resource,
            st.index,
            a.from,
            a.shortfall ?? 0,
          ),
        );
      }
    }
  }

  const unique = new Map(out.map((x) => [`${x.code}:${x.resource ?? ''}:${x.reasonZh}`, x]));
  const blockers = [...unique.values()];
  let penalty = orderErrors.length * 1000;
  for (const b of blockers) {
    penalty +=
      b.code === 'timeout' || b.code === 'missing_building' || b.code === 'override_conflict'
        ? 500
        : b.code === 'steady_gap' || b.code === 'resource_short'
          ? 200
          : 80;
    if (b.shortfall > 0) penalty += Math.min(150, Math.round(b.shortfall / 10));
  }
  penalty += Math.round(timeline.tcIdleTotal * 2);
  return { blockers, penalty, feasible: blockers.length === 0, actualSteady };
}

export function applyFeedback(
  goal: NormalizedCustomBuildGoal,
  steady: ReturnType<typeof computeSteadyState>,
  params: PlanParams,
  blockers: PlanBlocker[],
  timeline: BuildTimeline | null,
  eco: EcoData,
  escalate: boolean,
): boolean {
  const ov = goal.overrides;
  const darkLock = ov.phaseSplits?.dark ?? {};
  const feudalLock = ov.phaseSplits?.feudal ?? {};
  const castleLock = ov.phaseSplits?.castle ?? {};
  const landingLock = goal.targetAge === 4 ? (ov.phaseSplits?.imperial ?? {}) : goal.targetAge === 3 ? castleLock : feudalLock;
  const allLocked = (m: Partial<Record<Res, number>>) => RES.every((r) => m[r] !== undefined);
  const syncLandingTotal = (prefer: Res): boolean => {
    const wantTotal = plannedFinalVils(goal, params.feudalClickVils, params.feudalAddedVils, params.castleAddedVils ?? 0, params.heavyBuilders, eco);
    let diff = wantTotal - stockSum(params.landing);
    while (diff > 0) {
      const target = landingLock[prefer] === undefined ? prefer : RES.find((r) => landingLock[r] === undefined);
      if (!target) return false;
      params.landing[target] += 1;
      diff -= 1;
    }
    while (diff < 0) {
      const donor = [...RES]
        .filter((r) => landingLock[r] === undefined && params.landing[r] > 0)
        .sort((a, b) => params.landing[b] - steady.requiredVillagersExact[b] - (params.landing[a] - steady.requiredVillagersExact[a]))[0];
      if (!donor) return false;
      params.landing[donor] -= 1;
      diff += 1;
    }
    return true;
  };
  const addTotalVil = (to: Res): boolean => {
    if (allLocked(landingLock)) return false;
    if (goal.targetAge === 4 && ov.castleAddedVils === undefined && !allLocked(castleLock) && (params.castleAddedVils ?? 0) < 15) {
      params.castleAddedVils = (params.castleAddedVils ?? 4) + 1;
      return syncLandingTotal(to);
    }
    if (goal.targetAge >= 3 && ov.feudalAddedVils === undefined && !allLocked(feudalLock) && params.feudalAddedVils < 15) {
      params.feudalAddedVils += 1;
      return syncLandingTotal(to);
    }
    if (goal.targetAge === 2 && ov.feudalClickVils !== undefined && ov.feudalAddedVils === undefined && !allLocked(feudalLock)) {
      const basePost = postTargetBuildVils(goal, params.heavyBuilders, eco);
      const nextAdded = Math.max(params.feudalAddedVils, basePost) + 1;
      if (nextAdded <= 15) {
        params.feudalAddedVils = nextAdded;
        return syncLandingTotal(to);
      }
    }
    if (ov.feudalClickVils === undefined && !allLocked(darkLock) && !(goal.targetAge >= 3 && allLocked(feudalLock)) && params.feudalClickVils < 40) {
      params.feudalClickVils += 1;
      return syncLandingTotal(to);
    }
    return false;
  };
  const shiftOrAdd = (to: Res): boolean => {
    if (landingLock[to] !== undefined) return addTotalVil(to);
    const donor = [...RES]
      .filter((r) => r !== to && landingLock[r] === undefined && params.landing[r] > 1)
      .filter((r) => (params.landing[r] - 1) * steady.incomePerVilPerMin[r] + 1e-9 >= steady.totalSpendPerMin[r] * 0.98)
      .sort((a, b) => params.landing[b] - steady.requiredVillagersExact[b] - (params.landing[a] - steady.requiredVillagersExact[a]))[0];
    if (donor && !escalate) {
      params.landing[donor] -= 1;
      params.landing[to] += 1;
      return true;
    }
    return addTotalVil(to);
  };

  const primary = blockers[0];
  if (!primary) return false;
  let changed = false;

  const stoneB = blockers.find((b) => b.resource === 'stone');
  if (stoneB) {
    if (ov.stoneStartVil === undefined && params.stoneStartVil > 12) {
      const step = Math.max(2, Math.ceil((stoneB.shortfall || 80) / 60));
      params.stoneStartVil = Math.max(12, params.stoneStartVil - step);
      changed = true;
    } else if (addTotalVil('stone')) changed = true;
    if (changed && !escalate) return true;
  }

  const goldB = blockers.find((b) => b.resource === 'gold' && (b.shortfall === 0 || b.shortfall >= 25 || b.code === 'market_shortfall'));
  if (goldB) {
    const targetAt = timeline?.ageUps.find((x) => x.age === targetAgeKey(goal.targetAge))?.reachAt;
    const preTarget = goldB.at !== null && targetAt !== undefined && goldB.at <= targetAt + 1e-9;
    if (preTarget && (goldB.shortfall >= 25 || goldB.code === 'market_shortfall') && ov.goldStartVil === undefined && params.goldStartVil > 14) {
      const step = Math.max(2, Math.ceil((goldB.shortfall || 80) / 80));
      params.goldStartVil = Math.max(14, params.goldStartVil - step);
      changed = true;
    } else if (shiftOrAdd('gold')) changed = true;
    if (changed && !escalate) return true;
  }

  const targetAt = timeline?.ageUps.find((x) => x.age === targetAgeKey(goal.targetAge))?.reachAt;
  const steadyDeficitRes = [...RES]
    .filter((r) => steady.totalSpendPerMin[r] > 1e-9 && params.landing[r] * steady.incomePerVilPerMin[r] + 1e-9 < steady.totalSpendPerMin[r] * 0.98)
    .sort(
      (a, b) =>
        (steady.totalSpendPerMin[b] - params.landing[b] * steady.incomePerVilPerMin[b]) / steady.totalSpendPerMin[b] -
        (steady.totalSpendPerMin[a] - params.landing[a] * steady.incomePerVilPerMin[a]) / steady.totalSpendPerMin[a],
    )[0];
  if (steadyDeficitRes && shiftOrAdd(steadyDeficitRes)) return true;

  if (blockers.some((b) => b.code === 'pop_block')) {
    params.extraDarkHouses = Math.min(4, (params.extraDarkHouses ?? 0) + 1);
    shiftOrAdd('wood');
    return true;
  }
  if (goal.targetAge === 4 && blockers.some((b) => b.code === 'tc_idle')) {
    const castleReachAt = timeline?.ageUps.find((x) => x.age === 'castle')?.reachAt;
    const preCastleFoodShort =
      castleReachAt !== undefined && blockers.some((b) => b.resource === 'food' && b.at !== null && b.at < castleReachAt);
    if (preCastleFoodShort && ov.feudalAddedVils === undefined && !allLocked(feudalLock) && params.feudalAddedVils < 12) {
      params.feudalAddedVils += 1;
      if (params.transitionFarms < 5) params.transitionFarms += 1;
      return syncLandingTotal('food');
    }
  }
  const foodGapOnly = blockers.some((b) => b.code === 'steady_gap' && b.resource === 'food') && !blockers.some((b) => b.code === 'farm_fallow' || (b.code === 'steady_gap' && b.resource === 'wood'));
  if (foodGapOnly && addTotalVil('food')) return true;
  if (blockers.some((b) => b.code === 'farm_fallow' || (b.resource === 'wood' && (b.code === 'steady_gap' || b.at === null || (targetAt !== undefined && b.at >= targetAt))))) {
    if (shiftOrAdd('wood')) return true;
  }
  if (blockers.some((b) => b.code === 'tc_idle')) {
    const tr = timeline?.customTrace;
    const castleReachAt = timeline?.ageUps.find((x) => x.age === 'castle')?.reachAt;
    const preCastleFoodShort =
      goal.targetAge === 4 &&
      castleReachAt !== undefined &&
      blockers.some((b) => b.resource === 'food' && b.at !== null && b.at < castleReachAt);
    if (preCastleFoodShort && ov.feudalAddedVils === undefined && !allLocked(feudalLock) && params.feudalAddedVils < 12) {
      params.feudalAddedVils += 1;
      if (params.transitionFarms < 5) params.transitionFarms += 1;
      return syncLandingTotal('food');
    }
    if (tr && tr.naturalFood.sheep.depletedAt !== null && tr.naturalFood.boar.depletedAt !== null && params.transitionFarms < 8) {
      params.transitionFarms += 1;
      return true;
    }
    if (addTotalVil('food')) return true;
    if (shiftOrAdd('food')) return true;
  }

  const worstRes =
    [...RES]
      .filter((r) => steady.totalSpendPerMin[r] > 1e-9)
      .sort(
        (a, b) =>
          (steady.totalSpendPerMin[b] - params.landing[b] * steady.incomePerVilPerMin[b]) / steady.totalSpendPerMin[b] -
          (steady.totalSpendPerMin[a] - params.landing[a] * steady.incomePerVilPerMin[a]) / steady.totalSpendPerMin[a],
      )[0] ?? 'food';
  if (shiftOrAdd(primary.resource ?? worstRes)) return true;
  if (params.transitionFarms < 9) {
    params.transitionFarms += 1;
    return true;
  }
  return changed;
}

export function mergeFoodBudget(base: ReturnType<typeof naturalFoodBudget>, timeline: BuildTimeline, transitionFarmsBuilt: number) {
  const tr = timeline.customTrace;
  if (!tr) return base;
  for (const key of ['sheep', 'boar', 'berries', 'deer'] as const) {
    base[key].gatheredFood = tr.naturalFood[key].gathered;
    base[key].depletedAt = tr.naturalFood[key].depletedAt;
  }
  Object.assign(base, {
    firstFarmPaidAt: tr.farms.firstPaidAt,
    firstFarmCompletedAt: tr.farms.firstCompletedAt,
    transitionFarmsBuilt: Math.min(transitionFarmsBuilt, tr.farms.built),
    reseedCount: tr.farms.reseedCount,
    fallowVillagerSeconds: tr.farms.fallowVillagerSeconds,
  });
  return base;
}
