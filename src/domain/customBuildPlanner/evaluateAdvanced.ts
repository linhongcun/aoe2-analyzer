/** 3 期扩展评估、初始种子与里程碑提取：市场交易、封建过渡与第 4 时代直帝（issue 1846）。 */
import type { BuildTimeline, EcoData, Res, Stock } from '../buildSim';
import { MARKET_BUILDING_IDS } from '../buildSimMarket';
import type {
  FastImperialMilestones,
  FeudalTransitionMilestones,
  MarketTimelineSummary,
  NormalizedCustomBuildGoal,
  PlanBlocker,
  PopSnapshot,
} from './types';
import { feudalTransitionBudget, marketPreTargetDelta, marketStonePlan } from './planAdvanced';
import { hasFreeChemistry } from './planImperial';

export type TargetAgeKey = 'feudal' | 'castle' | 'imperial';

const RES4: readonly Res[] = ['food', 'wood', 'gold', 'stone'];

export function allocateLanding(total: number, exact: Record<Res, number>, lock: Partial<Record<Res, number>> = {}): Stock {
  const out: Stock = { food: 0, wood: 0, gold: 0, stone: 0 };
  let used = 0;
  for (const r of RES4) {
    if (lock[r] !== undefined) {
      out[r] = Math.max(0, Math.floor(lock[r]!));
      used += out[r];
    }
  }
  const unlocked = RES4.filter((r) => lock[r] === undefined);
  if (unlocked.length === 0) return out;
  const avail = Math.max(0, total - used);
  const ceilNeed = Object.fromEntries(unlocked.map((r) => [r, Math.ceil(Math.max(0, exact[r] - 1e-9))])) as Record<Res, number>;
  const ceilTotal = unlocked.reduce((s, r) => s + (ceilNeed[r] ?? 0), 0);
  if (avail >= ceilTotal) {
    for (const r of unlocked) {
      out[r] = ceilNeed[r] ?? 0;
      used += out[r];
    }
  } else {
    // 总可用村民低于稳态需求之和时按比例分配，避免单项先吃满而把 food/wood 饿成 0
    const exactSum = unlocked.reduce((s, r) => s + Math.max(0, exact[r]), 0);
    for (let i = 0; i < avail; i++) {
      let best: Res = unlocked[0]!;
      let worst = -Infinity;
      for (const r of unlocked) {
        const target = exactSum > 1e-9 ? (Math.max(0, exact[r]) / exactSum) * avail : avail / unlocked.length;
        const deficit = target - out[r];
        if (deficit > worst) {
          worst = deficit;
          best = r;
        }
      }
      out[best] += 1;
      used += 1;
    }
  }
  let rem = Math.max(0, total - used);
  if (rem > 0 && lock.wood === undefined && exact.food > 0) {
    out.wood += 1;
    rem -= 1;
  }
  const exactUnlocked = unlocked.reduce((s, r) => s + exact[r], 0);
  for (let i = 0; i < rem; i++) {
    // 额外冗余村民分配到农田时需同步预留伐木工（至少 1 伐木配 2.2 农田），防止高农田低木材引发续田断木休耕
    if (lock.wood === undefined && out.food >= 8 && out.wood < Math.ceil(out.food * 0.45)) {
      out.wood += 1;
      continue;
    }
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

export function checkPhaseSplitConflicts(input: {
  targetAge: 2 | 3 | 4;
  click: number;
  feudalAvail: number;
  castleAvail: number;
  finalVils: number;
  darkLock: Partial<Record<Res, number>>;
  feudalLock: Partial<Record<Res, number>>;
  castleLock: Partial<Record<Res, number>>;
  imperialLock: Partial<Record<Res, number>>;
}): PlanBlocker | null {
  const { targetAge, click, feudalAvail, castleAvail, finalVils, darkLock, feudalLock, castleLock, imperialLock } = input;
  const sumLock = (m: Partial<Record<Res, number>>) => RES4.reduce((s, r) => s + (m[r] ?? 0), 0);
  const allLocked = (m: Partial<Record<Res, number>>) => RES4.every((r) => m[r] !== undefined);
  const mk = (reasonZh: string, suggestionZh: string): PlanBlocker => ({
    code: 'override_conflict',
    stepIndex: null,
    at: null,
    resource: null,
    shortfall: 0,
    reasonZh,
    suggestionZh,
  });
  if (sumLock(darkLock) > click || (allLocked(darkLock) && sumLock(darkLock) !== click))
    return mk(`黑暗阶段覆写分配之和 ${sumLock(darkLock)} 与点封村民数 ${click} 冲突。`, '调低或放开至少一项黑暗分配，或调整点封村民数。');
  if (sumLock(feudalLock) > feudalAvail || (allLocked(feudalLock) && sumLock(feudalLock) !== feudalAvail))
    return mk(`封建阶段覆写分配之和 ${sumLock(feudalLock)} 与封建可用村民数 ${feudalAvail} 冲突。`, '调低或放开至少一项封建分配，或调整封建村民数。');
  if (sumLock(castleLock) > castleAvail || (allLocked(castleLock) && sumLock(castleLock) !== castleAvail))
    return mk(`城堡阶段覆写分配之和 ${sumLock(castleLock)} 与城堡可用村民数 ${castleAvail} 冲突。`, '放开至少一项城堡资源覆写或使四项之和匹配城堡村民数。');
  if (targetAge === 4 && (sumLock(imperialLock) > finalVils || (allLocked(imperialLock) && sumLock(imperialLock) !== finalVils)))
    return mk(`帝王阶段覆写分配之和 ${sumLock(imperialLock)} 与帝王落地总村民数 ${finalVils} 冲突。`, '放开至少一项帝王资源覆写或使四项之和匹配落地村民数。');
  return null;
}

export function targetAgeKey(age: 2 | 3 | 4): TargetAgeKey {
  return age === 2 ? 'feudal' : age === 3 ? 'castle' : 'imperial';
}

export function computeAdvancedSeeds(input: {
  goal: NormalizedCustomBuildGoal;
  eco: EcoData;
  startVils: number;
  totalSteady: number;
  postVils: number;
  defaultClick: number;
  defaultAdded: number;
  defaultGoldStart: number;
  defaultStoneStart: number;
}): {
  click: number;
  added: number;
  castleAdded: number;
  goldStart: number;
  stoneStart: number;
  extraPreFood: number;
} {
  const { goal, eco, startVils, totalSteady, postVils } = input;
  let click = input.defaultClick;
  let added = input.defaultAdded;
  let castleAdded = 0;
  let goldStart = input.defaultGoldStart;
  let stoneStart = input.defaultStoneStart;
  let extraPreFood = 0;

  const { netStoneNeed } = marketStonePlan(goal, eco);
  const mktDelta = marketPreTargetDelta(goal);

  if (goal.targetAge === 4) {
    const freeFeudal = goal.civ === 'Bengalis' ? 2 : 0;
    const freeCastle = goal.civ === 'Bengalis' ? 2 : 0;
    const minClick = Math.max(25, startVils + 22);
    click = Math.max(minClick, 26);
    added = 2 + freeFeudal;
    const minCastleAdded = freeCastle + 4;
    const needImpClick = Math.max(click + added + minCastleAdded, totalSteady - postVils);
    castleAdded = Math.max(minCastleAdded, Math.min(15, needImpClick - click - added));
    // 高消耗直帝（如火枪+手推炮需 46~50 村）先适度提高黑暗/封建人口，首轮即接近稳态总需求
    let deficit = needImpClick - (click + added + castleAdded);
    if (deficit > 0) {
      const addClick = Math.min(4, deficit);
      click += addClick;
      deficit -= addClick;
    }
    if (deficit > 0) added = Math.min(15, added + deficit);
    goldStart = Math.max(15, Math.min(click - 1, 19));
    stoneStart = netStoneNeed > 0 ? Math.max(16, Math.min(click - 2, netStoneNeed >= 600 ? 17 : 20)) : 60;
    extraPreFood = 1100;
  } else if (goal.feudalTransition) {
    const ft = feudalTransitionBudget(goal.feudalTransition, eco, goal.civ)!;
    click = Math.max(Math.max(20, startVils + 17), Math.min(23, 21));
    const needCastleClick = Math.max(click + ft.extraFeudalVils, totalSteady - postVils);
    added = Math.max(ft.extraFeudalVils, Math.min(15, needCastleClick - click));
    goldStart = ft.gold > 0 ? Math.max(15, Math.min(click - 1, 18)) : Math.max(18, Math.min(click + 1, 21));
    extraPreFood = ft.food;
  }

  // 市场买石 / 自定义买资源：按需提前采金，按扣减后 netStoneNeed 调整采石起点
  if (goal.market.strategy !== 'none') {
    stoneStart = netStoneNeed > 0 ? Math.max(16, Math.min(click - 2, netStoneNeed >= 500 ? 17 : 20)) : 60;
    if (mktDelta.extraGoldNeeded > 0) {
      goldStart = Math.max(14, Math.min(goldStart, Math.min(click - 2, mktDelta.extraGoldNeeded >= 250 ? 17 : 19)));
    } else if (mktDelta.savedGold >= 150 && goal.targetAge === 3 && !goal.feudalTransition) {
      goldStart = Math.min(60, Math.max(goldStart, click + 1));
    }
  }

  return { click, added, castleAdded, goldStart, stoneStart, extraPreFood };
}

export function evaluateMarketBlockers(goal: NormalizedCustomBuildGoal, timeline: BuildTimeline): PlanBlocker[] {
  const out: PlanBlocker[] = [];
  for (const f of timeline.marketFailures ?? []) {
    const res: Res = f.shortfallResource ?? (f.reason === 'missing_market' ? 'wood' : 'gold');
    out.push({
      code: 'market_shortfall',
      stepIndex: f.step,
      at: f.at,
      resource: res,
      shortfall: f.shortfall,
      reasonZh: f.reasonZh,
      suggestionZh: f.reason === 'missing_market' ? '确保在交易前已建造并完工市场。' : '增加对应资源采集村民或减少市场买卖手数。',
    });
  }
  void goal;
  return out;
}

type MilestonePopFn = (
  timeline: BuildTimeline,
  age: TargetAgeKey,
  kind: 'clickAt' | 'reachAt',
  startVils: number,
) => { at: number; pop: PopSnapshot } | null;

export function extractFeudalTransitionMilestones(
  goal: NormalizedCustomBuildGoal,
  timeline: BuildTimeline,
  startVils: number,
  milestonePop: MilestonePopFn,
): FeudalTransitionMilestones | null {
  const ft = goal.feudalTransition;
  if (!ft) return null;
  const batches = timeline.customTrace?.transitionBatches ?? [];
  const completed = batches.filter((b) => b.doneAt !== null);
  const lastUnitQueuedAt = batches.length ? Math.max(...batches.map((b) => b.queuedAt)) : null;
  const lastUnitDoneAt = completed.length ? Math.max(...completed.map((b) => b.doneAt!)) : null;
  const castleClick = milestonePop(timeline, 'castle', 'clickAt', startVils);
  const castleReach = milestonePop(timeline, 'castle', 'reachAt', startVils);
  const castleClickAt = castleClick?.at ?? null;
  return {
    unitId: ft.unitId,
    buildingId: ft.buildingId,
    plannedCount: ft.count,
    completedCount: completed.length,
    lastUnitQueuedAt,
    castleClickAt,
    castleClickPop: castleClick?.pop ?? null,
    lastUnitDoneAt,
    castleReachAt: castleReach?.at ?? null,
    overlapClick: castleClickAt !== null && lastUnitDoneAt !== null && castleClickAt < lastUnitDoneAt - 1e-9,
  };
}

export function extractFastImperialMilestones(
  goal: NormalizedCustomBuildGoal,
  timeline: BuildTimeline,
  eco: EcoData,
  startVils: number,
  milestonePop: MilestonePopFn,
  firstUnitDoneAt: number | null,
): FastImperialMilestones | null {
  if (goal.targetAge !== 4) return null;
  const imperialClick = milestonePop(timeline, 'imperial', 'clickAt', startVils);
  const imperialReach = milestonePop(timeline, 'imperial', 'reachAt', startVils);
  const chemistryRequired = goal.techs.requiredUnlockTechs.includes(47);
  const chemistryFree = chemistryRequired && hasFreeChemistry(eco, goal.civ);
  const chemistryReadyAt = chemistryRequired ? (timeline.customTrace?.techDoneAt?.[47] ?? (chemistryFree ? (imperialReach?.at ?? null) : null)) : null;

  const milLines = goal.steadyProduction.filter((x) => x.unitId !== 83);
  let buildingReadyAt: number | null = null;
  if (milLines.length) {
    const times: number[] = [];
    for (const line of milLines) {
      const done = timeline.buildingsDone.filter((b) => b.building === line.buildingId).map((b) => b.at);
      if (done.length) times.push(done[0]!);
    }
    if (times.length === milLines.length) buildingReadyAt = Math.max(...times);
  }
  const trainingReadyAt =
    imperialReach !== null
      ? Math.max(imperialReach.at, chemistryRequired ? (chemistryReadyAt ?? imperialReach.at) : 0, buildingReadyAt ?? 0)
      : null;

  return {
    imperialClick,
    imperialReach,
    chemistryRequired,
    chemistryFree,
    chemistryReadyAt,
    trainingReadyAt: chemistryRequired && chemistryReadyAt === null ? null : trainingReadyAt,
    firstUnitDoneAt: milLines.length ? firstUnitDoneAt : null,
  };
}

export function extractMarketSummary(goal: NormalizedCustomBuildGoal, timeline: BuildTimeline): MarketTimelineSummary | null {
  const trades = timeline.marketTrades ?? [];
  const failures = timeline.marketFailures ?? [];
  if (goal.market.strategy === 'none' && !trades.length && !failures.length) return null;
  const plannedLots = goal.market.orders.reduce((s, o) => s + o.lots, 0);
  const netDelta: Stock = { food: 0, wood: 0, gold: 0, stone: 0 };
  for (const tr of trades) {
    netDelta.gold += tr.goldDelta;
    const key = tr.resource.toLowerCase() as 'food' | 'wood' | 'stone';
    netDelta[key] += tr.resourceDelta;
  }
  const marketDone = timeline.buildingsDone.find((b) => MARKET_BUILDING_IDS.has(b.building))?.at ?? null;
  const marketWaitSec = timeline.anomalies
    .filter((a) => a.type === 'prereq_wait' && a.missing?.includes('市场'))
    .reduce((s, a) => s + (a.waitSec ?? 0), 0);
  return {
    enabled: goal.market.strategy !== 'none',
    strategy: goal.market.strategy,
    plannedLots,
    executedLots: trades.length,
    failedCount: failures.length,
    fee: trades[0]?.fee ?? failures[0]?.fee ?? null,
    netDelta,
    marketCompletedAt: marketDone,
    marketWaitSec: Math.round(marketWaitSec * 10) / 10,
  };
}
