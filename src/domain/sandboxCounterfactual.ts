/**
 * 沙盘按需反事实重放与对照纯领域模块（issue 2587）。
 * 覆盖模块 A（林线收益与动作时刻）、模块 B（转次金补营 vs 回 TC 锁定重放）与模块 C（竞技场拍堡买石 2 手对算）。
 * 零 React / CORE 静态值依赖；仅在懒加载沙盘功能页中按需引入。
 */
import { ECO } from '../data/eco';
import type { GoldRelocateCampStrategy, GoldRelocateReceipt, HarassmentEvent } from './buildHarassmentTypes';
import { formatHarassmentClock } from './buildHarassment';
import {
  simulateBuild,
  type BuildSimObservationTrace,
  type BuildTimeline,
  type EcoData,
  type MacroLedgerSample,
  type Stock,
  type UpgradeData,
  type WoodlineEndZoneSnapshot,
} from './buildSim';
import type { CampAssignmentTask } from './buildSimWoodline';
import { solveCustomBuildPlan } from './customBuildPlanner/solver';
import { effectiveTimelineEndSec } from './sandboxSnapshotCore';
import type { InitialSetupConfig } from './sandboxStartConfig';
import type {
  CustomBuildPlanResult,
  CustomBuildPlannerContext,
  CustomSimOptions,
  NormalizedCustomBuildGoal,
} from './customBuildPlanner/types';
import {
  classifyGoldRelocateCompareEntry,
  formatCampZoneNameZh,
  formatWholeClockMmSs,
  isArenaCastleBuyStoneEligible,
  summarizeWoodlineChipText,
  type GoldRelocateCompareEntryKind,
} from './sandboxCounterfactualMeta';

export {
  classifyGoldRelocateCompareEntry,
  formatCampZoneNameZh,
  formatWholeClockMmSs,
  isArenaCastleBuyStoneEligible,
  summarizeWoodlineChipText,
  type GoldRelocateCompareEntryKind,
};

const r1 = (n: number) => Math.round(n * 10) / 10;
const sumStock4 = (s: Readonly<Stock>): number => s.food + s.wood + s.gold + s.stone;

export function buildUpgradeDataFromCore(ctx: CustomBuildPlannerContext): UpgradeData {
  return (ctx.upgrades ?? Object.fromEntries(ctx.core.units.filter((u) => u.up).map((u) => [u.id, u.up]))) as UpgradeData;
}

export interface WoodlineCounterfactualActionItem {
  readonly key: string;
  readonly startSec: number;
  readonly clockMmSs: string;
  readonly kind: 'auto_camp' | 'auto_wood_refresh' | 'mule_relocate';
  readonly kindLabelZh: '增营' | '刷新' | '前移';
  readonly campTask: CampAssignmentTask | null;
  readonly zoneIndex: number | null;
  readonly zoneNameZh: string;
}

export interface WoodlineCounterfactualResult {
  readonly status: 'computed' | 'no_refresh_or_relocate' | 'missing_observation' | 'endpoint_mismatch';
  readonly horizonSec: number;
  readonly woodDelta: number | null;
  readonly netEcoSurplusDelta: number | null;
  readonly endZones: readonly WoodlineEndZoneSnapshot[];
  readonly actions: readonly WoodlineCounterfactualActionItem[];
}

export function extractWoodlineCounterfactualActions(obs: BuildSimObservationTrace): WoodlineCounterfactualActionItem[] {
  const raw: (WoodlineCounterfactualActionItem & { readonly sortSeq: number })[] = [];
  for (const b of obs.buildings) {
    if (b.stepIndex !== null) continue;
    if (b.source !== 'auto_camp' && b.source !== 'auto_wood_refresh') continue;
    if (b.paidAt === null || !Number.isFinite(b.paidAt)) continue;
    const task: CampAssignmentTask | null = b.source === 'auto_wood_refresh' ? 'wood' : (b.campTask ?? null);
    const zIdx = typeof b.zoneIndex === 'number' && Number.isFinite(b.zoneIndex) ? b.zoneIndex : null;
    raw.push({
      key: `bld-${b.id}`,
      startSec: b.paidAt,
      clockMmSs: formatWholeClockMmSs(b.paidAt),
      kind: b.source,
      kindLabelZh: b.source === 'auto_wood_refresh' ? '刷新' : '增营',
      campTask: task,
      zoneIndex: zIdx,
      zoneNameZh: formatCampZoneNameZh(zIdx, task),
      sortSeq: b.cashflowSeqs?.[0] ?? Number.POSITIVE_INFINITY,
    });
  }
  for (const m of obs.muleRelocations ?? []) {
    if (!Number.isFinite(m.startedAt)) continue;
    raw.push({
      key: `mule-${m.id}`,
      startSec: m.startedAt,
      clockMmSs: formatWholeClockMmSs(m.startedAt),
      kind: 'mule_relocate',
      kindLabelZh: '前移',
      campTask: 'wood',
      zoneIndex: m.zoneIndex,
      zoneNameZh: formatCampZoneNameZh(m.zoneIndex, 'wood'),
      sortSeq: m.cashflowSeq,
    });
  }
  raw.sort((a, b) => a.startSec - b.startSec || a.sortSeq - b.sortSeq || a.key.localeCompare(b.key));
  return raw.map(({ sortSeq: _ignored, ...item }) => {
    void _ignored;
    return item;
  });
}

function macroNetEco(sample: MacroLedgerSample): number {
  return sumStock4(sample.cumulativeGathered) - sumStock4(sample.spentEco);
}

/**
 * 模块 A：按需执行「关闭自动刷新和骡车前移」反事实重放。
 * 保留自动增营不变，校验两侧末样本时间差 <= 0.1 秒后计算毛木差与扣投入净差。
 */
export function runWoodlineCounterfactual(input: {
  readonly ctx: CustomBuildPlannerContext;
  readonly result: CustomBuildPlanResult;
  readonly timeline: BuildTimeline;
}): WoodlineCounterfactualResult {
  const { ctx, result, timeline } = input;
  const mt = timeline.macroTrace;
  const obs = timeline.observationTrace;
  const horizonSec = mt?.horizonSec ?? timeline.steps.at(-1)?.doneAt ?? 0;
  const endZones = mt?.woodlineEndZones ?? [];
  if (!mt || !obs) {
    return { status: 'missing_observation', horizonSec, woodDelta: null, netEcoSurplusDelta: null, endZones, actions: [] };
  }
  const actions = extractWoodlineCounterfactualActions(obs);
  const hasRefreshOrReloc = (mt.woodlineRefreshes ?? 0) > 0 || (mt.muleRelocations ?? 0) > 0;
  if (!hasRefreshOrReloc || !result.order || !result.simOptions) {
    return { status: 'no_refresh_or_relocate', horizonSec, woodDelta: null, netEcoSurplusDelta: null, endZones, actions };
  }
  const eco = (ctx.eco ?? ECO) as EcoData;
  const upgrades = buildUpgradeDataFromCore(ctx);
  const simCiv = result.civSupport?.simulatedEcoCiv ?? result.goal.civ;
  const goal = result.goal as NormalizedCustomBuildGoal;
  const simParams = goal.simParams ?? timeline.params;
  const altCustom: CustomSimOptions = {
    ...result.simOptions,
    skipErrorBand: true,
    skipTimelineSeries: true,
    recordMacroTrace: true,
    phase2Policy: {
      ...result.simOptions.phase2Policy,
      disableAutoWoodRefresh: true,
      disableMuleRelocate: true,
    },
  };
  const altTl = simulateBuild(result.order, simCiv, eco, upgrades, simParams, altCustom);
  const baseEnd = mt.samples.at(-1);
  const altEnd = altTl.macroTrace?.samples.at(-1);
  if (!baseEnd || !altEnd || Math.abs(baseEnd.atSec - altEnd.atSec) > 0.1 + 1e-9) {
    return { status: 'endpoint_mismatch', horizonSec, woodDelta: null, netEcoSurplusDelta: null, endZones, actions };
  }
  const woodDelta = baseEnd.cumulativeGathered.wood - altEnd.cumulativeGathered.wood;
  const netEcoSurplusDelta = macroNetEco(baseEnd) - macroNetEco(altEnd);
  return { status: 'computed', horizonSec, woodDelta, netEcoSurplusDelta, endZones, actions };
}

export interface HarassmentCompareSideMetrics {
  readonly strategy: GoldRelocateCampStrategy;
  readonly strategyLabelZh: '补营' | '回 TC';
  readonly timeSec: number | null;
  readonly timeLabelZh: string;
  readonly endSec: number | null;
  readonly villagers: number | null;
  readonly gatheredTotal: number | null;
  readonly spentEcoTotal: number | null;
  readonly netEcoSurplus: number | null;
  readonly stockTotal: number | null;
}

export type HarassmentCompareIdenticalReason = 'insufficient_resources' | 'no_miners' | 'after_sim_end';

export interface HarassmentGoldCompareResult {
  readonly status: 'ok' | 'identical_unbuilt' | 'infeasible' | 'missing_receipt';
  readonly identicalReason?: HarassmentCompareIdenticalReason;
  readonly identicalMessageZh?: string;
  readonly canApply: boolean;
  readonly hasMacroLedger: boolean;
  readonly current: HarassmentCompareSideMetrics;
  readonly alternative: HarassmentCompareSideMetrics | null;
  readonly preservedOtherLabelZh: string | null;
  readonly spendExplainZh: string | null;
}

const TARGET_AGE_TIME_LABEL: Readonly<Record<2 | 3 | 4, string>> = {
  2: '到达封建时代',
  3: '到达城堡时代',
  4: '到达帝王时代',
};

function resolveSideMetrics(tl: BuildTimeline, targetAge: 2 | 3 | 4, strategy: GoldRelocateCampStrategy): HarassmentCompareSideMetrics {
  const ageKey = targetAge === 2 ? 'feudal' : targetAge === 3 ? 'castle' : 'imperial';
  const ageHit = tl.ageUps.find((a) => a.age === ageKey);
  const macroEnd = tl.macroTrace?.samples.at(-1);
  const seriesEnd = tl.timelineSeries?.samples.at(-1);
  const endLedger = tl.harassmentReport?.ledgerAtEnd;
  const endSec = macroEnd?.atSec ?? seriesEnd?.atSec ?? endLedger?.atSec ?? null;
  const stockTotal = macroEnd ? sumStock4(macroEnd.stock) : endLedger ? sumStock4(endLedger.stock) : seriesEnd ? sumStock4(seriesEnd.stock) : null;
  const villagers = macroEnd?.aliveVillagers ?? seriesEnd?.aliveVillagers ?? null;
  const gatheredTotal = macroEnd ? sumStock4(macroEnd.cumulativeGathered) : null;
  const spentEcoTotal = macroEnd ? sumStock4(macroEnd.spentEco) : null;
  const netEcoSurplus = gatheredTotal !== null && spentEcoTotal !== null ? gatheredTotal - spentEcoTotal : null;
  return {
    strategy,
    strategyLabelZh: strategy === 'build_camp' ? '补营' : '回 TC',
    timeSec: ageHit ? ageHit.reachAt : endSec,
    timeLabelZh: ageHit ? TARGET_AGE_TIME_LABEL[targetAge] : '方案终点',
    endSec,
    villagers,
    gatheredTotal,
    spentEcoTotal,
    netEcoSurplus,
    stockTotal,
  };
}

function describeOtherHarassmentEvent(events: readonly HarassmentEvent[], targetInputIndex: number): string | null {
  const other = events.find((_, idx) => idx !== targetInputIndex);
  if (!other) return null;
  if (other.type === 'raid_shelter') {
    const taskName = other.task === 'wood' ? '伐木受扰' : other.task === 'gold' ? '采金受扰' : other.task === 'stone' ? '采石受扰' : other.task === 'berries' ? '采果受扰' : '农田受扰';
    return `${formatHarassmentClock(other.atSec)} ${taskName}`;
  }
  return `${formatHarassmentClock(other.atSec)} 转次金`;
}

function buildSpendExplanation(cur: HarassmentCompareSideMetrics, alt: HarassmentCompareSideMetrics, hasMacro: boolean): string | null {
  if (!hasMacro || cur.timeSec === null || alt.timeSec === null || cur.gatheredTotal === null || alt.gatheredTotal === null || cur.spentEcoTotal === null || alt.spentEcoTotal === null || cur.netEcoSurplus === null || alt.netEcoSurplus === null) {
    return null;
  }
  // 口径不同（如一侧达成目标时代而另一侧仅到方案终点）时不报早/晚达成（issue 2620）。
  if (cur.timeLabelZh !== alt.timeLabelZh) return null;
  const timeDiff = r1(alt.timeSec - cur.timeSec);
  const vilDiff = alt.villagers !== null && cur.villagers !== null ? alt.villagers - cur.villagers : null;
  const gatheredDiff = Math.round(alt.gatheredTotal - cur.gatheredTotal);
  const spentDiff = Math.round(alt.spentEcoTotal - cur.spentEcoTotal);
  const netDiff = Math.round(alt.netEcoSurplus - cur.netEcoSurplus);
  const timePhrase = Math.abs(timeDiff) <= 0.05 ? '同时达成目标' : timeDiff < 0 ? `早达成 ${Math.abs(timeDiff).toFixed(1)}s` : `晚达成 ${Math.abs(timeDiff).toFixed(1)}s`;
  const gatherPhrase = gatheredDiff === 0 ? '采集相同' : gatheredDiff > 0 ? `多采 ${gatheredDiff} 资` : `少采 ${Math.abs(gatheredDiff)} 资`;
  const netPhrase = netDiff === 0 ? '净余相同' : netDiff > 0 ? `净余多 ${netDiff} 资` : `净余少 ${Math.abs(netDiff)} 资`;
  const spendPhrase = spentDiff === 0 ? '投入相同' : spentDiff > 0 ? `多投入 ${spentDiff} 资` : `省下 ${Math.abs(spentDiff)} 资投入`;
  const vilPhrase = vilDiff === null || vilDiff === 0 ? '' : vilDiff > 0 ? `，多产 ${vilDiff} 民` : `，少产 ${Math.abs(vilDiff)} 民`;
  return `${alt.strategyLabelZh} ${timePhrase}${vilPhrase}。${spendPhrase}，${gatherPhrase}，${netPhrase}。`;
}

/**
 * 模块 B：锁定当前无骚扰基线流程，仅翻转目标 gold_relocate 事件的 campStrategy 重放对照。
 */
export function runHarassmentGoldCompare(input: {
  readonly ctx: CustomBuildPlannerContext;
  readonly result: CustomBuildPlanResult;
  readonly timeline: BuildTimeline;
  readonly receipt: GoldRelocateReceipt;
}): HarassmentGoldCompareResult {
  const { ctx, result, timeline, receipt } = input;
  const goal = result.goal as NormalizedCustomBuildGoal;
  const targetAge = (goal.targetAge === 2 || goal.targetAge === 4 ? goal.targetAge : 3) as 2 | 3 | 4;
  const current = resolveSideMetrics(timeline, targetAge, receipt.campStrategy);
  const baseEvents = timeline.harassmentReport?.events ?? goal.simParams?.harassmentEvents ?? [];
  const preservedOtherLabelZh = describeOtherHarassmentEvent(baseEvents, receipt.inputIndex);

  if (!result.order || !result.simOptions || baseEvents.length === 0) {
    return { status: 'infeasible', canApply: false, hasMacroLedger: false, current, alternative: null, preservedOtherLabelZh, spendExplainZh: null };
  }
  const nextStrategy: GoldRelocateCampStrategy = receipt.campStrategy === 'build_camp' ? 'walk_tc' : 'build_camp';
  const nextEvents = baseEvents.map((ev, idx) =>
    ev.type === 'gold_relocate' && idx === receipt.inputIndex ? { ...ev, campStrategy: nextStrategy } : ev,
  );
  const eco = (ctx.eco ?? ECO) as EcoData;
  const upgrades = buildUpgradeDataFromCore(ctx);
  const simCiv = result.civSupport?.simulatedEcoCiv ?? goal.civ;
  const simParams = goal.simParams ?? timeline.params;
  const altTl = simulateBuild(
    result.order,
    simCiv,
    eco,
    upgrades,
    { ...simParams, harassmentEvents: nextEvents },
    {
      ...result.simOptions,
      skipErrorBand: true,
      skipTimelineSeries: false,
    },
  );
  const timedOut = altTl.anomalies.some((a) => a.type === 'timeout');
  if (timedOut || altTl.steps.length === 0) {
    return { status: 'infeasible', canApply: false, hasMacroLedger: false, current, alternative: null, preservedOtherLabelZh, spendExplainZh: null };
  }
  const altGr = altTl.harassmentReport?.receipts.find(
    (r): r is GoldRelocateReceipt => r.type === 'gold_relocate' && (r.inputIndex === receipt.inputIndex || Math.abs(r.atSec - receipt.atSec) <= 0.1),
  );
  if (!altGr) {
    return { status: 'missing_receipt', canApply: false, hasMacroLedger: false, current, alternative: null, preservedOtherLabelZh, spendExplainZh: null };
  }
  if (nextStrategy === 'build_camp') {
    if (altGr.campStatus === 'unbuilt_insufficient_resources') {
      return {
        status: 'identical_unbuilt',
        identicalReason: 'insufficient_resources',
        identicalMessageZh: '木材不足，试算补营全程未能建营，实际执行路径与直接回 TC 相同。',
        canApply: false,
        hasMacroLedger: false,
        current,
        alternative: null,
        preservedOtherLabelZh,
        spendExplainZh: null,
      };
    }
    if (altGr.campStatus === 'unbuilt_no_miners') {
      return {
        status: 'identical_unbuilt',
        identicalReason: 'no_miners',
        identicalMessageZh: '试算补营触发时无金农到场，未能建营，实际执行路径与直接回 TC 相同。',
        canApply: false,
        hasMacroLedger: false,
        current,
        alternative: null,
        preservedOtherLabelZh,
        spendExplainZh: null,
      };
    }
    if (altGr.campStatus === 'after_sim_end') {
      return {
        status: 'identical_unbuilt',
        identicalReason: 'after_sim_end',
        identicalMessageZh: '试算补营晚于模拟终点，未发生转场建营。',
        canApply: false,
        hasMacroLedger: false,
        current,
        alternative: null,
        preservedOtherLabelZh,
        spendExplainZh: null,
      };
    }
  }
  const alternative = resolveSideMetrics(altTl, targetAge, nextStrategy);
  const hasMacroLedger = current.netEcoSurplus !== null && alternative.netEcoSurplus !== null;
  return {
    status: 'ok',
    canApply: true,
    hasMacroLedger,
    current,
    alternative,
    preservedOtherLabelZh,
    spendExplainZh: buildSpendExplanation(current, alternative, hasMacroLedger),
  };
}

/** 提取第 N 座城堡（building 82）有限完工时刻（asc 升序，严禁使用 effectiveEndSec）。 */
export function extractTargetCastleDoneAt(timeline: BuildTimeline | null | undefined, targetCount: number): number | null {
  if (!timeline || targetCount < 1) return null;
  const doneList = (timeline.customTrace?.buildingEvents ?? [])
    .filter((e) => e.building === 82 && Number.isFinite(e.doneAt))
    .map((e) => e.doneAt)
    .sort((a, b) => a - b);
  return doneList.length >= targetCount ? doneList[targetCount - 1]! : null;
}

export type ArenaCastleCompareVerdict =
  | 'buy2_faster'
  | 'mine_faster'
  | 'near_tie'
  | 'insufficient_lots'
  | 'infeasible'
  | 'missing_timestamp';

export interface ArenaBuyStoneCompareResult {
  readonly verdict: ArenaCastleCompareVerdict;
  readonly noneCastleDoneAt: number | null;
  readonly buy2CastleDoneAt: number | null;
  readonly noneEndSec: number | null;
  readonly buy2EndSec: number | null;
  readonly deltaSec: number | null;
  readonly executedLots: number | null;
  readonly plannedLots: 2;
  readonly goldSpent: number | null;
  readonly stoneGained: number | null;
  readonly isGoldShortfall: boolean;
  readonly failureReasonZh: string | null;
  readonly canApplyBuy2: boolean;
}

function safeEndSec(tl: BuildTimeline | null | undefined): number | null {
  if (!tl) return null;
  const end = effectiveTimelineEndSec(tl);
  return Number.isFinite(end) ? end : null;
}

/** 从市场流水评估买石 2 手结果（可单独用于反例单测）。 */
export function evaluateArenaBuyStoneOutcome(input: {
  readonly noneTimeline: BuildTimeline | null | undefined;
  readonly buy2Result: Pick<CustomBuildPlanResult, 'status' | 'timeline'>;
  readonly targetCastleCount: number;
}): ArenaBuyStoneCompareResult {
  const { noneTimeline, buy2Result, targetCastleCount } = input;
  const noneCastleDoneAt = extractTargetCastleDoneAt(noneTimeline, targetCastleCount);
  const altTl = buy2Result.timeline;
  const buy2CastleDoneAt = extractTargetCastleDoneAt(altTl, targetCastleCount);
  const noneEndSec = safeEndSec(noneTimeline);
  const buy2EndSec = safeEndSec(altTl);
  const stoneTrades = altTl ? (altTl.marketTrades ?? []).filter((tr) => tr.direction === 'buy' && tr.resource === 'Stone') : null;
  const executedLots = stoneTrades ? stoneTrades.length : null;
  const goldSpent = stoneTrades ? stoneTrades.reduce((s, tr) => s + Math.abs(tr.goldDelta), 0) : null;
  const stoneGained = stoneTrades ? stoneTrades.reduce((s, tr) => s + tr.resourceDelta, 0) : null;
  const stoneFailures = (altTl?.marketFailures ?? []).filter((f) => f.direction === 'buy' && f.resource === 'Stone');
  const firstFail = stoneFailures[0] ?? null;
  const isGoldShortfall = Boolean(firstFail && firstFail.reason === 'insufficient_stock' && firstFail.shortfallResource === 'gold');
  const failureReasonZh = firstFail ? firstFail.reasonZh : null;
  const deltaSec = noneCastleDoneAt !== null && buy2CastleDoneAt !== null ? r1(buy2CastleDoneAt - noneCastleDoneAt) : null;

  if (buy2Result.status !== 'feasible') {
    return { verdict: 'infeasible', noneCastleDoneAt, buy2CastleDoneAt, noneEndSec, buy2EndSec, deltaSec, executedLots, plannedLots: 2, goldSpent, stoneGained, isGoldShortfall, failureReasonZh, canApplyBuy2: false };
  }
  if ((executedLots ?? 0) < 2 || stoneFailures.length > 0) {
    return { verdict: 'insufficient_lots', noneCastleDoneAt, buy2CastleDoneAt, noneEndSec, buy2EndSec, deltaSec, executedLots, plannedLots: 2, goldSpent, stoneGained, isGoldShortfall, failureReasonZh, canApplyBuy2: false };
  }
  if (noneCastleDoneAt === null || buy2CastleDoneAt === null || deltaSec === null) {
    return { verdict: 'missing_timestamp', noneCastleDoneAt, buy2CastleDoneAt, noneEndSec, buy2EndSec, deltaSec: null, executedLots, plannedLots: 2, goldSpent, stoneGained, isGoldShortfall: false, failureReasonZh: null, canApplyBuy2: false };
  }
  const verdict: ArenaCastleCompareVerdict =
    Math.abs(deltaSec) <= 3.0 + 1e-9 ? 'near_tie' : deltaSec < 0 ? 'buy2_faster' : 'mine_faster';
  return { verdict, noneCastleDoneAt, buy2CastleDoneAt, noneEndSec, buy2EndSec, deltaSec, executedLots, plannedLots: 2, goldSpent, stoneGained, isGoldShortfall: false, failureReasonZh: null, canApplyBuy2: true };
}

/** 模块 C：以同参 buy-stone:2 求解并与纯挖石落堡时刻（b82.doneAt）比较。 */
export function runArenaBuyStoneCompare(input: {
  readonly ctx: CustomBuildPlannerContext;
  readonly result: CustomBuildPlanResult;
  readonly timeline: BuildTimeline;
  readonly openingConfig?: InitialSetupConfig;
}): ArenaBuyStoneCompareResult {
  const { ctx, result, timeline, openingConfig } = input;
  const goal = result.goal as NormalizedCustomBuildGoal;
  const targetCastleCount = goal.milestoneBuildings.find((b) => b.buildingId === 82)?.count ?? 1;
  const buy2Goal = {
    civ: goal.civ,
    targetAge: goal.targetAge,
    milestoneBuildings: goal.milestoneBuildings,
    steadyProduction: goal.steadyProduction,
    maintenance: goal.maintenance,
    techs: goal.techs,
    mapFood: goal.mapFood,
    simParams: goal.simParams,
    ...(goal.mapContext ? { mapContext: goal.mapContext } : {}),
    overrides: goal.overrides,
    market: { strategy: 'buy-stone-castle' as const, buyStoneLots: 2 as const },
    feudalTransition: goal.feudalTransition,
    maxIterations: goal.maxIterations,
    horizonSec: goal.horizonSec,
    ...(openingConfig ? { opening: openingConfig } : {}),
  };
  const buy2Result = solveCustomBuildPlan(ctx, buy2Goal);
  return evaluateArenaBuyStoneOutcome({ noneTimeline: timeline, buy2Result, targetCastleCount });
}
