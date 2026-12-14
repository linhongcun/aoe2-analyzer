/**
 * 沙盘同刻阅读模型纯领域模块：
 * 原步稳定排序、同刻多步分组、占位到达行判定、前后步导航、五定位里程碑与当前/下一事件叙述。
 * 零 React、零 features/、零静态 CORE 依赖。
 */
import type { BuildOrder } from './buildOrder';
import type { BuildTimeline, Stock } from './buildSim';

type BuildStep = BuildOrder['steps'][number];
import type { SimCashflowEvent } from './buildSimLedgerTypes';
import type { SimStepActionRecord } from './buildSimObservationTypes';
import type { TimelineSeriesVillagers } from './buildSimTimelineSeries';
import { formatSandboxClock } from './sandboxDuelCore';
import { effectiveTimelineEndSec } from './sandboxSnapshotCore';
import type { SandboxOrderedStepItem, SandboxStepSubEvent } from './sandboxTimelineContract';

const EPS = 1e-6;
const toTenth = (sec: number): number => Math.max(0, Math.round(sec * 10));
const r1 = (sec: number): number => Math.round(sec * 10) / 10;
const zeroStock = (): Stock => ({ food: 0, wood: 0, gold: 0, stone: 0 });

const AGE_ZH: Record<2 | 3 | 4, string> = { 2: '封建', 3: '城堡', 4: '帝王' };
const ECO_SIMPLE_BUILDINGS = new Set([50, 70, 68, 562, 584, 2556]);

/**
 * 识别规划器全部 4 处同构的时代到达占位行（封建/城堡/帝王占位），保留黑暗时代真实推鹿（count > 0）。
 */
export function isPlaceholderArrivalStep(step: BuildStep): boolean {
  if (step.phase !== 'feudal' && step.phase !== 'castle' && step.phase !== 'imperial') return false;
  if (step.actions.length !== 1) return false;
  const only = step.actions[0]!;
  return only.type === 'lure' && only.target === 'deer' && only.count === undefined;
}

/** 判定某一步是否计入可确认步骤分母。 */
export function isStepConfirmable(step: BuildStep): boolean {
  if (isPlaceholderArrivalStep(step)) return false;
  if (step.actions.length === 0) return false;
  return step.actions.some((a) => {
    if (a.type === 'lure') return a.target === 'boar' || (a.target === 'deer' && typeof a.count === 'number' && a.count > 0);
    return true;
  });
}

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

function isStepKeyNode(step: BuildStep, hasAnomalies: boolean): boolean {
  if (hasAnomalies) return true;
  for (const a of step.actions) {
    if (a.type === 'ageUp' || a.type === 'train' || a.type === 'marketTrade' || a.type === 'upgrade') return true;
    if (a.type === 'research') return true;
    if (a.type === 'build' && !ECO_SIMPLE_BUILDINGS.has(a.building)) return true;
  }
  return false;
}

function toSevenBuckets(v: BuildTimeline['steps'][number]['villagers']): TimelineSeriesVillagers {
  return {
    food: v.food,
    wood: v.wood,
    gold: v.gold,
    stone: v.stone,
    build: v.build,
    harassed: 0,
    idle: v.idle,
  };
}

function diffVillagers(cur: TimelineSeriesVillagers, prev: TimelineSeriesVillagers): TimelineSeriesVillagers {
  return {
    food: cur.food - prev.food,
    wood: cur.wood - prev.wood,
    gold: cur.gold - prev.gold,
    stone: cur.stone - prev.stone,
    build: cur.build - prev.build,
    harassed: cur.harassed - prev.harassed,
    idle: cur.idle - prev.idle,
  };
}

function buildStepSubEvents(
  step: BuildStep,
  tlStep: BuildTimeline['steps'][number],
  actions: readonly SimStepActionRecord[],
  effectiveEndSec: number,
): SandboxStepSubEvent[] {
  const out: SandboxStepSubEvent[] = [];
  const push = (kind: SandboxStepSubEvent['kind'], labelZh: string, atSec: number) => {
    const sec = r1(Math.max(0, atSec));
    const atTenth = toTenth(sec);
    if (out.some((x) => x.kind === kind && x.atTenth === atTenth && x.labelZh === labelZh)) return;
    out.push({ kind, labelZh, atSec: sec, atTenth, withinRange: sec <= effectiveEndSec + EPS });
  };

  push('start', '开始', tlStep.startAt);

  const ageUpAction = step.actions.find((a) => a.type === 'ageUp');
  const paidTimes = actions.map((a) => a.paidAt).filter((x): x is number => x !== null && Number.isFinite(x));
  const earliestPaid = paidTimes.length > 0 ? Math.min(...paidTimes) : null;

  if (ageUpAction && ageUpAction.type === 'ageUp') {
    const ageName = AGE_ZH[ageUpAction.age];
    if (tlStep.researchAt !== undefined && tlStep.researchAt > 0) {
      push('click', `点${ageName}`, tlStep.researchAt);
    } else if (earliestPaid !== null && Math.abs(earliestPaid - tlStep.startAt) > EPS) {
      push('pay', '实付', earliestPaid);
    }
    if (tlStep.doneAt > tlStep.startAt + EPS) {
      push('reach', `到达${ageName}`, tlStep.doneAt);
    }
  } else {
    if (earliestPaid !== null && Math.abs(earliestPaid - tlStep.startAt) > EPS) {
      const isBuild = actions.some((a) => a.kind === 'build');
      push('pay', isBuild ? '实付开工' : '实付', earliestPaid);
    }
    if (tlStep.researchAt !== undefined && tlStep.researchAt > tlStep.startAt + EPS) {
      push('click', '开始研究', tlStep.researchAt);
    }
    if (tlStep.doneAt > tlStep.startAt + EPS) {
      push('done', '完成', tlStep.doneAt);
    }
  }
  return out;
}

/** 构建按 startAt 升序、同刻按原步号升序排列的统一原步描述符数组。 */
export function buildOrderedStepItems(
  order: BuildOrder,
  timeline: BuildTimeline,
  resultGeneration: number,
  effectiveEndSecInput?: number,
): readonly SandboxOrderedStepItem[] {
  const effectiveEndSec = effectiveEndSecInput ?? effectiveTimelineEndSec(timeline);
  const obs = timeline.observationTrace;
  const hasExact = Boolean(timeline.timelineSeries?.samples.length);
  const actionsByStep = new Map<number, SimStepActionRecord[]>();
  const cfByStep = new Map<number, SimCashflowEvent[]>();

  if (obs) {
    for (const act of obs.stepActions) {
      const list = actionsByStep.get(act.stepIndex);
      if (list) list.push(act);
      else actionsByStep.set(act.stepIndex, [act]);
    }
    for (const ev of obs.cashflowEvents) {
      if (ev.stepIndex === null) continue;
      const list = cfByStep.get(ev.stepIndex);
      if (list) list.push(ev);
      else cfByStep.set(ev.stepIndex, [ev]);
    }
  }

  const indices = timeline.steps.map((_, i) => i);
  indices.sort((a, b) => {
    const sa = timeline.steps[a]!;
    const sb = timeline.steps[b]!;
    const ta = toTenth(sa.startAt);
    const tb = toTenth(sb.startAt);
    return ta !== tb ? ta - tb : a - b;
  });

  const groupBuckets = new Map<number, number[]>();
  for (const idx of indices) {
    const tenth = toTenth(timeline.steps[idx]!.startAt);
    const arr = groupBuckets.get(tenth);
    if (arr) arr.push(idx);
    else groupBuckets.set(tenth, [idx]);
  }

  return indices.map((stepIndex) => {
    const tlStep = timeline.steps[stepIndex]!;
    const boStep = order.steps[stepIndex] ?? { vils: tlStep.vils, actions: [], note: '' };
    const startAtSec = r1(Math.max(0, tlStep.startAt));
    const startAtTenth = toTenth(startAtSec);
    const bucket = groupBuckets.get(startAtTenth) ?? [stepIndex];
    const sameTickPos = bucket.indexOf(stepIndex) + 1;
    const sameTickTotal = bucket.length;
    const stepVillagers = toSevenBuckets(tlStep.villagers);
    const prevTlStep = stepIndex > 0 ? timeline.steps[stepIndex - 1] : undefined;
    const deltaFromPrevStep = prevTlStep ? diffVillagers(stepVillagers, toSevenBuckets(prevTlStep.villagers)) : null;
    const preStock = obs?.stepPreStock[stepIndex] ?? tlStep.stock ?? zeroStock();
    const actions = actionsByStep.get(stepIndex) ?? [];
    const cashflowEvents = cfByStep.get(stepIndex) ?? [];
    const subEvents = buildStepSubEvents(boStep, tlStep, actions, effectiveEndSec);

    return {
      resultGeneration,
      stepIndex,
      displayStepNo: stepIndex + 1,
      startAtSec,
      startAtTenth,
      timePrecision: hasExact ? 'exact_0_1s' : 'approx',
      startAge: reachedAgeAtStart(timeline, startAtSec),
      sameTickGroupKey: `${resultGeneration}:${startAtTenth}`,
      sameTickPos,
      sameTickTotal,
      isKeyNode: isStepKeyNode(boStep, tlStep.anomalies.length > 0),
      isConfirmable: isStepConfirmable(boStep),
      noteZh: boStep.note ?? '',
      stepVillagers,
      deltaFromPrevStep,
      preStock,
      actions,
      subEvents,
      cashflowEvents,
    };
  });
}

/** 自由拖动或播放时，返回所有满足 startAt <= t + EPS 中原序最后一步（同刻取末行）。 */
export function resolveActiveStepAt(
  orderedSteps: readonly SandboxOrderedStepItem[],
  atSec: number,
): SandboxOrderedStepItem | null {
  if (orderedSteps.length === 0) return null;
  const tenth = toTenth(atSec);
  let best = orderedSteps[0]!;
  for (let i = 0; i < orderedSteps.length; i++) {
    const item = orderedSteps[i]!;
    if (item.startAtTenth <= tenth) best = item;
    else break;
  }
  return best;
}

/**
 * 确定性上一步/下一步导航：
 * - 若已手选某行且当前时刻正好落在该行 startAt：直接按 orderedSteps 顺序进退 1 步（同刻组内逐行切换，t 不变）；
 * - 若停在两步之间或延展段：上一步回最近已开始原步（同刻末行），下一步跳下一开始原步；
 * - 越界返回 null。
 */
export function stepNavigationTarget(
  orderedSteps: readonly SandboxOrderedStepItem[],
  currentTenth: number,
  selectedStepIndex: number | null,
  direction: 'prev' | 'next',
): SandboxOrderedStepItem | null {
  if (orderedSteps.length === 0) return null;
  const selPos = selectedStepIndex !== null ? orderedSteps.findIndex((s) => s.stepIndex === selectedStepIndex) : -1;

  if (selPos >= 0 && orderedSteps[selPos]!.startAtTenth === currentTenth) {
    const targetPos = direction === 'prev' ? selPos - 1 : selPos + 1;
    return targetPos >= 0 && targetPos < orderedSteps.length ? orderedSteps[targetPos]! : null;
  }

  if (direction === 'prev') {
    let lastPos = -1;
    for (let i = 0; i < orderedSteps.length; i++) {
      if (orderedSteps[i]!.startAtTenth <= currentTenth) lastPos = i;
      else break;
    }
    if (lastPos < 0) return null;
    if (orderedSteps[lastPos]!.startAtTenth === currentTenth) {
      return lastPos > 0 ? orderedSteps[lastPos - 1]! : null;
    }
    return orderedSteps[lastPos]!;
  }

  for (let i = 0; i < orderedSteps.length; i++) {
    if (orderedSteps[i]!.startAtTenth > currentTenth) return orderedSteps[i]!;
  }
  return null;
}

export interface SandboxMilestoneItem {
  readonly id: 'click_age' | 'reach_age' | 'first_unit' | 'last_unit' | 'end';
  readonly labelZh: string;
  readonly atSec: number | null;
  readonly emptyTextZh: string;
}

/** 构造顶部五定位里程碑条（严格裁剪在 [0, effectiveEndSec] 之内）。 */
export function resolveMilestones(params: {
  readonly timeline: BuildTimeline;
  readonly targetAge: 2 | 3 | 4;
  readonly effectiveEndSec: number;
  readonly firstCombatUnitAt: number | null;
  readonly lastCombatUnitAt: number | null;
  readonly hasMilitaryLine: boolean;
}): readonly SandboxMilestoneItem[] {
  const { timeline, targetAge, effectiveEndSec, firstCombatUnitAt, lastCombatUnitAt, hasMilitaryLine } = params;
  const targetKey = targetAge === 2 ? 'feudal' : targetAge === 3 ? 'castle' : 'imperial';
  const targetZh = AGE_ZH[targetAge];
  const ageEntry = timeline.ageUps.find((a) => a.age === targetKey);
  const clickSec =
    ageEntry && ageEntry.clickAt > 0 && ageEntry.clickAt <= effectiveEndSec + EPS ? r1(ageEntry.clickAt) : null;
  const reachSec =
    ageEntry && ageEntry.reachAt > 0 && ageEntry.reachAt <= effectiveEndSec + EPS ? r1(ageEntry.reachAt) : null;
  const firstSec =
    firstCombatUnitAt !== null && firstCombatUnitAt <= effectiveEndSec + EPS ? r1(firstCombatUnitAt) : null;
  const lastSec =
    lastCombatUnitAt !== null && lastCombatUnitAt <= effectiveEndSec + EPS ? r1(lastCombatUnitAt) : null;
  const noUnitText = hasMilitaryLine ? '未成可战兵' : '无军事产线';

  return [
    { id: 'click_age', labelZh: `点击${targetZh}`, atSec: clickSec, emptyTextZh: '未点击' },
    { id: 'reach_age', labelZh: `到达${targetZh}`, atSec: reachSec, emptyTextZh: '未到达' },
    { id: 'first_unit', labelZh: '首兵', atSec: firstSec, emptyTextZh: noUnitText },
    { id: 'last_unit', labelZh: '末兵', atSec: lastSec, emptyTextZh: noUnitText },
    { id: 'end', labelZh: '终点', atSec: r1(effectiveEndSec), emptyTextZh: '无终点' },
  ];
}

export interface SandboxNextEventPreview {
  readonly atSec: number;
  readonly deltaSec: number;
  readonly labelZh: string;
  readonly stepIndex: number | null;
}

export interface SandboxNarrativeState {
  readonly phaseTagZh: string | null;
  readonly currentHeadlineZh: string;
  readonly currentDetailZh: string;
  readonly nextEvent: SandboxNextEventPreview | null;
  readonly atEnd: boolean;
}

/** 生成右栏「现在做 / 接下来」文字叙述。 */
export function describeDeltaNarrative(params: {
  readonly orderedSteps: readonly SandboxOrderedStepItem[];
  readonly activeStep: SandboxOrderedStepItem | null;
  readonly timeline: BuildTimeline;
  readonly currentSec: number;
  readonly effectiveEndSec: number;
  readonly firstCombatUnitAt: number | null;
  readonly lastCombatUnitAt: number | null;
}): SandboxNarrativeState {
  const { orderedSteps, activeStep, timeline, currentSec, effectiveEndSec, firstCombatUnitAt, lastCombatUnitAt } = params;
  const curTenth = toTenth(currentSec);
  const endTenth = toTenth(effectiveEndSec);
  const atEnd = curTenth >= endTenth;
  const lastStep = orderedSteps[orderedSteps.length - 1] ?? null;
  const landingEndSec = timeline.timelineSeries?.landingEndSec ?? effectiveEndSec;
  const inHorizonTail = effectiveEndSec > landingEndSec + 0.5 && currentSec > landingEndSec + EPS;
  const afterLastStep = lastStep !== null && currentSec > lastStep.startAtSec + EPS;

  let phaseTagZh: string | null = null;
  if (atEnd) phaseTagZh = '已到方案终点';
  else if (inHorizonTail) phaseTagZh = '延展段';
  else if (afterLastStep) phaseTagZh = '末步已开始';

  const currentHeadlineZh = atEnd
    ? '已到方案终点'
    : activeStep
      ? `第 ${activeStep.displayStepNo} 步 · ${activeStep.noteZh || '分配与执行'}`
      : '方案起始';

  let currentDetailZh = '';
  if (atEnd) {
    currentDetailZh = timeline.macroTrace ? '已到观察终点，不计未完成的训练。' : '已到本次时间线终点。';
  } else if (inHorizonTail) {
    currentDetailZh = '开局步骤已落地，延展段按稳态产线与动态配工继续推进。';
  } else if (activeStep) {
    const pendingAct = activeStep.actions.find((a) => a.paidAt === null || a.paidAt > currentSec + EPS);
    if (pendingAct?.paidAt !== null && pendingAct?.paidAt !== undefined && pendingAct.paidAt <= effectiveEndSec + EPS) {
      currentDetailZh = `等待实付，将于 ${formatSandboxClock(pendingAct.paidAt)} 扣款执行。`;
    } else if (activeStep.sameTickTotal > 1) {
      currentDetailZh = `同刻共 ${activeStep.sameTickTotal} 步（第 ${activeStep.sameTickPos}/${activeStep.sameTickTotal} 步）。`;
    } else {
      currentDetailZh = `始于 ${formatSandboxClock(activeStep.startAtSec)}，全局读数取同刻结算后。`;
    }
  }

  let nextEvent: SandboxNextEventPreview | null = null;
  if (!atEnd) {
    const candidates: SandboxNextEventPreview[] = [];
    const nextStep = orderedSteps.find((s) => s.startAtTenth > curTenth);
    if (nextStep && nextStep.startAtSec <= effectiveEndSec + EPS) {
      candidates.push({
        atSec: nextStep.startAtSec,
        deltaSec: r1(nextStep.startAtSec - currentSec),
        labelZh: `第 ${nextStep.displayStepNo} 步 · ${nextStep.noteZh || '下一步'}`,
        stepIndex: nextStep.stepIndex,
      });
    }
    if (firstCombatUnitAt !== null && toTenth(firstCombatUnitAt) > curTenth && firstCombatUnitAt <= effectiveEndSec + EPS) {
      candidates.push({
        atSec: firstCombatUnitAt,
        deltaSec: r1(firstCombatUnitAt - currentSec),
        labelZh: '首个可战单位成军',
        stepIndex: null,
      });
    }
    if (lastCombatUnitAt !== null && toTenth(lastCombatUnitAt) > curTenth && lastCombatUnitAt <= effectiveEndSec + EPS) {
      candidates.push({
        atSec: lastCombatUnitAt,
        deltaSec: r1(lastCombatUnitAt - currentSec),
        labelZh: '观察期内末兵成军',
        stepIndex: null,
      });
    }
    if (effectiveEndSec > landingEndSec + 0.5 && toTenth(landingEndSec) > curTenth) {
      candidates.push({
        atSec: landingEndSec,
        deltaSec: r1(landingEndSec - currentSec),
        labelZh: '开局落地分界',
        stepIndex: null,
      });
    }
    candidates.sort((a, b) => a.atSec - b.atSec);
    nextEvent = candidates[0] ?? {
      atSec: effectiveEndSec,
      deltaSec: r1(effectiveEndSec - currentSec),
      labelZh: '观察终点',
      stepIndex: null,
    };
  }

  return { phaseTagZh, currentHeadlineZh, currentDetailZh, nextEvent, atEnd };
}
