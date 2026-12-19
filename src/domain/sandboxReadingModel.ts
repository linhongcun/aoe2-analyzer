/** 沙盘同刻阅读模型纯领域模块：原步稳定排序、同刻多步分组、前后步导航与五定位里程碑（零 React / CORE）。 */
import type { BuildOrder } from './buildOrder';
import type { BuildTimeline, Stock } from './buildSim';
import type { SimCashflowEvent } from './buildSimLedgerTypes';
import type { SimStepActionRecord } from './buildSimObservationTypes';
import type { TimelineSeriesVillagers } from './buildSimTimelineSeries';
import { effectiveTimelineEndSec } from './sandboxSnapshotCore';
import type { SandboxOrderedStepItem, SandboxStepSubEvent } from './sandboxTimelineContract';

type BuildStep = BuildOrder['steps'][number];

const EPS = 1e-6;
const toTenth = (sec: number): number => Math.max(0, Math.round(sec * 10));
const r1 = (sec: number): number => Math.round(sec * 10) / 10;
const zeroStock = (): Stock => ({ food: 0, wood: 0, gold: 0, stone: 0 });
const AGE_ZH: Record<2 | 3 | 4, string> = { 2: '封建', 3: '城堡', 4: '帝王' };
const ECO_SIMPLE_BUILDINGS = new Set([50, 70, 68, 562, 584, 2556]);

function reachedAgeAtStart(timeline: BuildTimeline, startAt: number): 1 | 2 | 3 | 4 {
  let age: 1 | 2 | 3 | 4 = 1;
  for (const au of timeline.ageUps) {
    if (au.reachAt > 0 && au.reachAt <= startAt + EPS) {
      const n: 2 | 3 | 4 = au.age === 'imperial' ? 4 : au.age === 'castle' ? 3 : 2;
      if (n > age) age = n;
    }
  }
  return age;
}

const isStepKeyNode = (step: BuildStep, hasAnomalies: boolean): boolean =>
  hasAnomalies || step.actions.some((a) => a.type !== 'build' || !ECO_SIMPLE_BUILDINGS.has(a.building));

const toSevenBuckets = (v: BuildTimeline['steps'][number]['villagers']): TimelineSeriesVillagers =>
  ({ food: v.food, wood: v.wood, gold: v.gold, stone: v.stone, build: v.build, harassed: 0, idle: v.idle });

const diffVillagers = (cur: TimelineSeriesVillagers, prev: TimelineSeriesVillagers): TimelineSeriesVillagers => ({
  food: cur.food - prev.food, wood: cur.wood - prev.wood, gold: cur.gold - prev.gold, stone: cur.stone - prev.stone,
  build: cur.build - prev.build, harassed: cur.harassed - prev.harassed, idle: cur.idle - prev.idle,
});

function buildStepSubEvents(
  step: BuildStep, tlStep: BuildTimeline['steps'][number], actions: readonly SimStepActionRecord[], effectiveEndSec: number,
): SandboxStepSubEvent[] {
  const out: SandboxStepSubEvent[] = [];
  const push = (kind: SandboxStepSubEvent['kind'], labelZh: string, atSec: number) => {
    const sec = r1(Math.max(0, atSec)), atTenth = toTenth(sec);
    if (!out.some((x) => x.kind === kind && x.atTenth === atTenth && x.labelZh === labelZh)) {
      out.push({ kind, labelZh, atSec: sec, atTenth, withinRange: sec <= effectiveEndSec + EPS });
    }
  };
  push('start', '开始', tlStep.startAt);
  const ageUpAction = step.actions.find((a) => a.type === 'ageUp');
  const paidTimes = actions.map((a) => a.paidAt).filter((x): x is number => x !== null && Number.isFinite(x));
  const earliestPaid = paidTimes.length > 0 ? Math.min(...paidTimes) : null;
  if (ageUpAction?.type === 'ageUp') {
    const ageName = AGE_ZH[ageUpAction.age];
    if (tlStep.researchAt !== undefined && tlStep.researchAt > 0) push('click', `点${ageName}`, tlStep.researchAt);
    else if (earliestPaid !== null && Math.abs(earliestPaid - tlStep.startAt) > EPS) push('pay', '实付', earliestPaid);
    if (tlStep.doneAt > tlStep.startAt + EPS) push('reach', `到达${ageName}`, tlStep.doneAt);
  } else {
    if (earliestPaid !== null && Math.abs(earliestPaid - tlStep.startAt) > EPS) push('pay', actions.some((a) => a.kind === 'build') ? '实付开工' : '实付', earliestPaid);
    if (tlStep.researchAt !== undefined && tlStep.researchAt > tlStep.startAt + EPS) push('click', '开始研究', tlStep.researchAt);
    if (tlStep.doneAt > tlStep.startAt + EPS) push('done', '完成', tlStep.doneAt);
  }
  return out;
}

export function buildOrderedStepItems(
  order: BuildOrder, timeline: BuildTimeline, resultGeneration: number, effectiveEndSecInput?: number,
): readonly SandboxOrderedStepItem[] {
  const effectiveEndSec = effectiveEndSecInput ?? effectiveTimelineEndSec(timeline);
  const obs = timeline.observationTrace, hasExact = Boolean(timeline.timelineSeries?.samples.length);
  const actionsByStep = new Map<number, SimStepActionRecord[]>(), cfByStep = new Map<number, SimCashflowEvent[]>();
  for (const act of obs?.stepActions ?? []) { const l = actionsByStep.get(act.stepIndex); if (l) l.push(act); else actionsByStep.set(act.stepIndex, [act]); }
  for (const ev of obs?.cashflowEvents ?? []) { if (ev.stepIndex === null) continue; const l = cfByStep.get(ev.stepIndex); if (l) l.push(ev); else cfByStep.set(ev.stepIndex, [ev]); }

  const indices = timeline.steps.map((_, i) => i).sort((a, b) => toTenth(timeline.steps[a]!.startAt) - toTenth(timeline.steps[b]!.startAt) || a - b);
  const groupBuckets = new Map<number, number[]>();
  for (const idx of indices) {
    const tenth = toTenth(timeline.steps[idx]!.startAt);
    const arr = groupBuckets.get(tenth);
    if (arr) arr.push(idx); else groupBuckets.set(tenth, [idx]);
  }

  return indices.map((stepIndex) => {
    const tlStep = timeline.steps[stepIndex]!, boStep = order.steps[stepIndex] ?? { vils: tlStep.vils, actions: [], note: '' };
    const startAtSec = r1(Math.max(0, tlStep.startAt)), startAtTenth = toTenth(startAtSec);
    const bucket = groupBuckets.get(startAtTenth) ?? [stepIndex];
    const stepVillagers = toSevenBuckets(tlStep.villagers);
    const prevTlStep = stepIndex > 0 ? timeline.steps[stepIndex - 1] : undefined;
    const actions = actionsByStep.get(stepIndex) ?? [];
    return {
      resultGeneration, stepIndex, displayStepNo: stepIndex + 1, startAtSec, startAtTenth,
      timePrecision: hasExact ? 'exact_0_1s' : 'approx', startAge: reachedAgeAtStart(timeline, startAtSec),
      sameTickGroupKey: `${resultGeneration}:${startAtTenth}`, sameTickPos: bucket.indexOf(stepIndex) + 1, sameTickTotal: bucket.length,
      isKeyNode: isStepKeyNode(boStep, tlStep.anomalies.length > 0), noteZh: boStep.note ?? '',
      stepVillagers, deltaFromPrevStep: prevTlStep ? diffVillagers(stepVillagers, toSevenBuckets(prevTlStep.villagers)) : null,
      preStock: obs?.stepPreStock[stepIndex] ?? tlStep.stock ?? zeroStock(), actions,
      subEvents: buildStepSubEvents(boStep, tlStep, actions, effectiveEndSec), cashflowEvents: cfByStep.get(stepIndex) ?? [],
    };
  });
}

export function resolveActiveStepAt(orderedSteps: readonly SandboxOrderedStepItem[], atSec: number): SandboxOrderedStepItem | null {
  if (!orderedSteps.length) return null;
  const tenth = toTenth(atSec);
  let best = orderedSteps[0]!;
  for (const item of orderedSteps) { if (item.startAtTenth <= tenth) best = item; else break; }
  return best;
}

export function stepNavigationTarget(
  orderedSteps: readonly SandboxOrderedStepItem[], currentTenth: number, selectedStepIndex: number | null, direction: 'prev' | 'next',
): SandboxOrderedStepItem | null {
  if (!orderedSteps.length) return null;
  const selPos = selectedStepIndex !== null ? orderedSteps.findIndex((s) => s.stepIndex === selectedStepIndex) : -1;
  if (selPos >= 0 && orderedSteps[selPos]!.startAtTenth === currentTenth) {
    return orderedSteps[direction === 'prev' ? selPos - 1 : selPos + 1] ?? null;
  }
  if (direction === 'prev') {
    let lastPos = -1;
    for (let i = 0; i < orderedSteps.length; i++) { if (orderedSteps[i]!.startAtTenth <= currentTenth) lastPos = i; else break; }
    if (lastPos < 0) return null;
    return orderedSteps[lastPos]!.startAtTenth === currentTenth ? (orderedSteps[lastPos - 1] ?? null) : orderedSteps[lastPos]!;
  }
  return orderedSteps.find((s) => s.startAtTenth > currentTenth) ?? null;
}

export const isWithinEffectiveWindow = (atSec: number, effectiveEndSec: number): boolean => atSec <= effectiveEndSec + 1e-6;

export interface SandboxMilestoneItem { readonly id: 'click_age' | 'reach_age' | 'first_unit' | 'last_unit' | 'end'; readonly labelZh: string; readonly atSec: number | null; readonly emptyTextZh: string; }

export function resolveMilestones(params: {
  readonly timeline: BuildTimeline; readonly targetAge: 2 | 3 | 4; readonly effectiveEndSec: number;
  readonly firstCombatUnitAt: number | null; readonly lastCombatUnitAt: number | null; readonly hasMilitaryLine: boolean;
}): readonly SandboxMilestoneItem[] {
  const { timeline, targetAge, effectiveEndSec, firstCombatUnitAt, lastCombatUnitAt, hasMilitaryLine } = params;
  const targetKey = targetAge === 2 ? 'feudal' : targetAge === 3 ? 'castle' : 'imperial', targetZh = AGE_ZH[targetAge];
  const ageEntry = timeline.ageUps.find((a) => a.age === targetKey);
  const inRange = (v: number | null | undefined, requirePos = false) => v != null && (!requirePos || v > 0) && v <= effectiveEndSec + EPS ? r1(v) : null;
  const noUnitText = hasMilitaryLine ? '未成可战兵' : '无军事产线';
  return [
    { id: 'click_age', labelZh: `点击${targetZh}`, atSec: inRange(ageEntry?.clickAt, true), emptyTextZh: '未点击' },
    { id: 'reach_age', labelZh: `到达${targetZh}`, atSec: inRange(ageEntry?.reachAt, true), emptyTextZh: '未到达' },
    { id: 'first_unit', labelZh: '首兵', atSec: inRange(firstCombatUnitAt), emptyTextZh: noUnitText },
    { id: 'last_unit', labelZh: '末兵', atSec: inRange(lastCombatUnitAt), emptyTextZh: noUnitText },
    { id: 'end', labelZh: '终点', atSec: r1(effectiveEndSec), emptyTextZh: '无终点' },
  ];
}

export function resolveSandboxVillagerPeak(series: { readonly samples: readonly { readonly villagers: TimelineSeriesVillagers }[] } | null | undefined): TimelineSeriesVillagers {
  const peak = { food: 0, wood: 0, gold: 0, stone: 0, build: 0, harassed: 0, idle: 0 };
  for (const s of series?.samples ?? []) {
    peak.food = Math.max(peak.food, s.villagers.food); peak.wood = Math.max(peak.wood, s.villagers.wood);
    peak.gold = Math.max(peak.gold, s.villagers.gold); peak.stone = Math.max(peak.stone, s.villagers.stone);
    peak.build = Math.max(peak.build, s.villagers.build); peak.harassed = Math.max(peak.harassed, s.villagers.harassed);
    peak.idle = Math.max(peak.idle, s.villagers.idle);
  }
  return peak;
}
