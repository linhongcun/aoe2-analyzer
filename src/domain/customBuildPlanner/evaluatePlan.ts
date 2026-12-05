/** Step C 辅助模块：初始求解参数、严格零绕过 C1-C8 评估、R1-R6 阻尼纠偏与里程碑快照。 */
import type { BuildTimeline, EcoData, Res, Stock } from '../buildSim';
import type { NormalizedCustomBuildGoal, PlanBlocker, PlanParams, PopSnapshot } from './types';
import { computeSteadyState, naturalFoodBudget, withActualLanding } from './steadyState';
import { HEAVY_IDS, postTargetBuildVils, startVillagersFor, totalBuildingStoneNeed } from './planHelpers';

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

function allocateLanding(total: number, exact: Record<Res, number>, lock: Partial<Record<Res, number>> = {}): Stock {
  const out: Stock = { food: 0, wood: 0, gold: 0, stone: 0 };
  let used = 0;
  for (const r of RES) {
    if (lock[r] !== undefined) {
      out[r] = Math.max(0, Math.floor(lock[r]!));
      used += out[r];
    }
  }
  const unlocked = RES.filter((r) => lock[r] === undefined);
  if (unlocked.length === 0) return out;
  const needOrder = [...unlocked].sort((a, b) => exact[b] - exact[a]);
  for (const r of needOrder) {
    const floorNeed = Math.ceil(Math.max(0, exact[r] - 1e-9));
    const give = Math.min(floorNeed, Math.max(0, total - used));
    out[r] = give;
    used += give;
  }
  let rem = Math.max(0, total - used);
  if (rem > 0 && lock.wood === undefined && exact.food > 0) {
    out.wood += 1;
    rem -= 1;
  }
  const exactUnlocked = unlocked.reduce((s, r) => s + exact[r], 0);
  for (let i = 0; i < rem; i++) {
    let best: Res = unlocked[0]!;
    let worst = -Infinity;
    for (const r of unlocked) {
      const target = exactUnlocked > 1e-9 ? (exact[r] / exactUnlocked) * total : total / unlocked.length;
      const deficit = target - out[r];
      if (deficit > worst) {
        worst = deficit;
        best = r;
      }
    }
    out[best] += 1;
  }
  return out;
}

function plannedFinalVils(goal: NormalizedCustomBuildGoal, click: number, added: number, heavyBuilders: number, eco: EcoData): number {
  const ov = goal.overrides;
  if (goal.targetAge === 2) {
    if (ov.feudalAddedVils !== undefined) return click + ov.feudalAddedVils;
    return click + postTargetBuildVils(goal, heavyBuilders, eco);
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
  const startVils = startVillagersFor(goal.civ);
  const postVils = postTargetBuildVils(goal, heavyBuilders, eco);
  const totalSteady = Math.max(1, steady.requiredTotalVillagers);

  let click: number;
  let added: number;
  if (goal.targetAge === 2) {
    const baseMin = steady.requiredVillagersExact.gold > 0 ? 19 : 18;
    const minAge2 = Math.max(baseMin, startVils + (steady.requiredVillagersExact.gold > 0 ? 16 : 15));
    const needClick = Math.max(minAge2, totalSteady - postVils);
    click = Math.max(minAge2, Math.min(28, needClick));
    added = ov.feudalAddedVils ?? 0;
  } else {
    const needCastleClick = Math.max(23, totalSteady - postVils);
    if (goal.civ === 'Bengalis') {
      click = Math.max(24, Math.min(25, needCastleClick - 4));
      added = Math.max(4, needCastleClick - click);
    } else {
      const minClick = Math.max(25, startVils + 22);
      click = Math.max(minClick, Math.min(27, needCastleClick - 2));
      added = Math.max(2, needCastleClick - click);
    }
  }
  if (ov.feudalClickVils !== undefined) click = ov.feudalClickVils;
  if (ov.feudalAddedVils !== undefined) added = ov.feudalAddedVils;
  else if (goal.targetAge === 3 && click + added + postVils < totalSteady) added = Math.min(15, Math.max(added, totalSteady - click - postVils));
  else if (goal.targetAge === 2 && ov.feudalClickVils === undefined && click + postVils < totalSteady) click = Math.min(40, totalSteady - postVils);

  const castleClick = goal.targetAge === 3 ? click + added : click;
  const finalVils = plannedFinalVils(goal, click, added, heavyBuilders, eco);

  const darkLock = ov.phaseSplits?.dark ?? {};
  const feudalLock = ov.phaseSplits?.feudal ?? {};
  const castleLock = ov.phaseSplits?.castle ?? {};
  const sumLock = (m: Partial<Record<Res, number>>) => RES.reduce((s, r) => s + (m[r] ?? 0), 0);
  const allLocked = (m: Partial<Record<Res, number>>) => RES.every((r) => m[r] !== undefined);
  const feudalAvail = goal.targetAge === 3 ? castleClick : finalVils;
  let conflict: PlanBlocker | null = null;
  if (sumLock(darkLock) > click || (allLocked(darkLock) && sumLock(darkLock) !== click))
    conflict = makeBlocker(
      'override_conflict',
      `黑暗阶段覆写分配之和 ${sumLock(darkLock)} 与点封村民数 ${click} 冲突。`,
      '调低或放开至少一项黑暗分配，或调整点封村民数。',
    );
  else if (sumLock(feudalLock) > feudalAvail || (allLocked(feudalLock) && sumLock(feudalLock) !== feudalAvail))
    conflict = makeBlocker(
      'override_conflict',
      `封建阶段覆写分配之和 ${sumLock(feudalLock)} 与封建可用村民数 ${feudalAvail} 冲突。`,
      '调低或放开至少一项封建分配，或调整封建村民数。',
    );
  else if (sumLock(castleLock) > finalVils || (allLocked(castleLock) && sumLock(castleLock) !== finalVils))
    conflict = makeBlocker(
      'override_conflict',
      `城堡阶段覆写分配之和 ${sumLock(castleLock)} 与落地总村民数 ${finalVils} 冲突。`,
      '放开至少一项城堡资源覆写或使四项之和匹配落地村民数。',
    );

  const landingLock = goal.targetAge === 3 ? castleLock : feudalLock;
  const landing = allocateLanding(finalVils, steady.requiredVillagersExact, landingLock);

  const preTargetFoodNeed =
    goal.targetAge === 2 ? Math.max(2520, (click - startVils) * 50 + 500 + 1150) : Math.max(2700, (castleClick - startVils) * 50 + 500 + 800 + 450);
  const estTransition = Math.max(1, Math.min(6, Math.ceil(Math.max(0, preTargetFoodNeed - netNaturalFood) / Math.max(1, farmBaseCap))));

  const netStone = Math.max(0, totalBuildingStoneNeed(goal, eco) - 200);
  const defaultStoneStart = netStone > 0 ? Math.max(16, Math.min(click - 2, netStone >= 600 ? 17 : 20)) : 60;
  const defaultGoldStart = goal.targetAge === 3 ? Math.max(15, Math.min(click - 1, 20)) : landing.gold > 0 ? click + 1 : 60;

  return {
    params: {
      feudalClickVils: click,
      feudalAddedVils: added,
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
  const military = 1 + milTrained;
  return { villagers, military, totalPop: villagers + military };
}

export function milestonePop(timeline: BuildTimeline, age: 'feudal' | 'castle', kind: 'clickAt' | 'reachAt', startVils: number) {
  const row = timeline.ageUps.find((x) => x.age === age);
  return row ? { at: row[kind], pop: popAt(timeline, row[kind], startVils) } : null;
}

export function evaluatePlan(
  goal: NormalizedCustomBuildGoal,
  steady: ReturnType<typeof computeSteadyState>,
  orderErrors: string[],
  timeline: BuildTimeline,
): { blockers: PlanBlocker[]; penalty: number; feasible: boolean; actualSteady: ReturnType<typeof computeSteadyState> } {
  const out: PlanBlocker[] = [];
  const trace = timeline.customTrace;
  const actualLanding = trace?.landingVillagers ?? { food: 0, wood: 0, gold: 0, stone: 0 };
  const actualSteady = withActualLanding(steady, actualLanding);

  // C1-C4: 严格零绕过
  if (orderErrors.length) out.push(makeBlocker('shape_invalid', `生成方案未通过语义校验：${orderErrors[0]}`, '调整生成顺序或初始分配。'));
  if (timeline.anomalies.some((x) => x.type === 'timeout')) out.push(makeBlocker('timeout', '模拟在时限内未完成。', '调整人口或资源配比。'));
  if (timeline.tcIdleTotal > 15 + 1e-9)
    out.push(makeBlocker('tc_idle', `城镇中心累计闲置 ${timeline.tcIdleTotal.toFixed(1)} 秒。`, '增加前期食物或调整点击人口。', 'food'));
  if ((trace?.darkMaxSingleTcIdleSec ?? 0) > 5 + 1e-9)
    out.push(makeBlocker('tc_idle', `黑暗时代单次城镇中心闲置 ${trace!.darkMaxSingleTcIdleSec.toFixed(1)} 秒。`, '前置更多食物村民。', 'food'));
  if ((trace?.preTargetAgePopBlockSec ?? 0) > 2 + 1e-9)
    out.push(makeBlocker('pop_block', `目标时代前卡房 ${trace!.preTargetAgePopBlockSec.toFixed(1)} 秒。`, '提前房屋建造并留足木材。', 'wood'));

  // C5: 到达目标时代 + 目标建筑完工座数 >= count + 重型开工延迟 <= 2s
  const targetAgeRow = timeline.ageUps.find((x) => x.age === (goal.targetAge === 2 ? 'feudal' : 'castle'));
  if (!targetAgeRow) out.push(makeBlocker('resource_short', '未到达目标时代。', '增加关键资源采集或调整目标人口。'));
  const targetAt = targetAgeRow?.reachAt;

  for (const need of goal.requiredBuildings) {
    const doneCount = timeline.buildingsDone.filter((x) => x.building === need.buildingId).length;
    if (doneCount < need.count)
      out.push(makeBlocker('missing_building', `建筑 ${need.buildingId} 实际完工 ${doneCount}/${need.count} 座。`, '提前准备建筑成本并保留施工村民。'));
    if (HEAVY_IDS.has(need.buildingId) && targetAt !== undefined) {
      const events = (trace?.buildingEvents ?? []).filter((x) => x.building === need.buildingId);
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

  // C8: 农田休耕断粮门禁 + 关键动作资源阻塞诊断
  if ((trace?.farms.fallowVillagerSeconds ?? 0) > 15 + 1e-9)
    out.push(makeBlocker('farm_fallow', `农田休耕/断粮 ${trace!.farms.fallowVillagerSeconds.toFixed(1)} 村民秒。`, '增加伐木村民保障续田木材。', 'wood'));

  const hasCoreFailure = out.length > 0;
  const heavyEntityIds = new Set(['82', '109', '1251']);
  for (const st of timeline.steps) {
    const isHeavy = st.action === 'build' && st.entity?.id !== undefined && heavyEntityIds.has(st.entity.id);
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
    penalty += b.code === 'timeout' || b.code === 'missing_building' ? 500 : b.code === 'steady_gap' || b.code === 'resource_short' ? 200 : 80;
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
  const landingLock = goal.targetAge === 3 ? (ov.phaseSplits?.castle ?? {}) : feudalLock;
  const allLocked = (m: Partial<Record<Res, number>>) => RES.every((r) => m[r] !== undefined);
  const syncLandingTotal = (prefer: Res): boolean => {
    const wantTotal = plannedFinalVils(goal, params.feudalClickVils, params.feudalAddedVils, params.heavyBuilders, eco);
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
    if (goal.targetAge === 3 && ov.feudalAddedVils === undefined && !allLocked(feudalLock) && params.feudalAddedVils < 15) {
      params.feudalAddedVils += 1;
      return syncLandingTotal(to);
    }
    if (ov.feudalClickVils === undefined && !allLocked(darkLock) && !(goal.targetAge === 3 && allLocked(feudalLock)) && params.feudalClickVils < 40) {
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

  const goldB = blockers.find((b) => b.resource === 'gold' && (b.shortfall === 0 || b.shortfall >= 25));
  if (goldB) {
    const targetAt = timeline?.ageUps.find((x) => x.age === (goal.targetAge === 2 ? 'feudal' : 'castle'))?.reachAt;
    const preTarget = goldB.at !== null && targetAt !== undefined && goldB.at < targetAt;
    if (preTarget && goldB.shortfall >= 25 && ov.goldStartVil === undefined && params.goldStartVil > 14) {
      const step = Math.max(2, Math.ceil((goldB.shortfall || 80) / 80));
      params.goldStartVil = Math.max(14, params.goldStartVil - step);
      changed = true;
    } else if (shiftOrAdd('gold')) changed = true;
    if (changed && !escalate) return true;
  }

  if (blockers.some((b) => b.code === 'pop_block')) {
    params.extraDarkHouses = Math.min(4, (params.extraDarkHouses ?? 0) + 1);
    shiftOrAdd('wood');
    return true;
  }
  if (blockers.some((b) => b.code === 'farm_fallow' || b.resource === 'wood')) {
    if (shiftOrAdd('wood')) return true;
  }
  if (blockers.some((b) => b.code === 'tc_idle')) {
    const tr = timeline?.customTrace;
    if (tr && tr.naturalFood.sheep.depletedAt !== null && tr.naturalFood.boar.depletedAt !== null && params.transitionFarms < 5) {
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
  if (params.transitionFarms < 7) {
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
  base.firstFarmPaidAt = tr.farms.firstPaidAt;
  base.firstFarmCompletedAt = tr.farms.firstCompletedAt;
  base.transitionFarmsBuilt = Math.min(transitionFarmsBuilt, tr.farms.built);
  base.reseedCount = tr.farms.reseedCount;
  base.fallowVillagerSeconds = tr.farms.fallowVillagerSeconds;
  return base;
}
