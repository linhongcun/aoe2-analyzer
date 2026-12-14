import { beforeAll, describe, expect, it } from 'vitest';
import { loadTrees } from '../../src/data';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import type { EcoData } from '../../src/domain/buildSim';
import { planCustomBuild, type CustomBuildPlannerContext } from '../../src/domain/customBuildPlanner';
import { actionFactLines, actionGuidanceLines, deviationLongText } from '../../src/domain/sandboxPracticeCopy';
import type { SandboxPracticeCommand, SandboxPracticeCommandInput, SandboxPracticeCommandMeta, SandboxPracticeStore } from '../../src/domain/sandboxPracticeContract';
import {
  elapsedMsToTenth,
  evaluatePracticeEligibility,
  formatDeltaSecZh,
  validatePracticeStepOrder,
} from '../../src/domain/sandboxPracticeEngine';
import { buildOrderedStepItems, resolveMilestones } from '../../src/domain/sandboxReadingModel';
import { createSandboxPracticeStore } from '../../src/domain/sandboxPracticeStore';
import { effectiveTimelineEndSec } from '../../src/domain/sandboxSnapshot';
import type { SandboxPlanIdentity } from '../../src/domain/sandboxTimelineContract';

const eco = ECO as unknown as EcoData;
let plannerCtx: CustomBuildPlannerContext;
let commandSeq = 0;

beforeAll(async () => {
  plannerCtx = { core: CORE, trees: await loadTrees(), eco };
});

function franksFixture() {
  const res = planCustomBuild(plannerCtx, {
    civ: 'Franks',
    targetAge: 3,
    milestoneBuildings: [
      { buildingId: 101, count: 1 },
      { buildingId: 104, count: 1 },
    ],
    techs: { ecoTechs: [14, 202] },
    steadyProduction: [
      { unitId: 83, buildingId: 109, count: 1 },
      { unitId: 38, buildingId: 101, count: 1 },
      { unitId: 125, buildingId: 104, count: 1 },
    ],
    horizonSec: 1500,
  });
  if (res.status !== 'feasible' || !res.order || !res.timeline) throw new Error(`unexpected fixture status ${res.status}`);
  const endSec = effectiveTimelineEndSec(res.timeline);
  const plan: SandboxPlanIdentity = {
    resultGeneration: 7,
    configKey: 'franks-fixture',
    hasOverrides: false,
    isFeasible: true,
    isStale: false,
    effectiveEndSec: endSec,
    effectiveEndTenth: Math.round(endSec * 10),
  };
  const steps = buildOrderedStepItems(res.order, res.timeline, plan.resultGeneration, endSec);
  return { plan, steps, endSec, milestones: resolveMilestones({ timeline: res.timeline, targetAge: 3, effectiveEndSec: endSec, firstCombatUnitAt: 1178.4, lastCombatUnitAt: 1478.4, hasMilitaryLine: true }) };
}

function meta(store: SandboxPracticeStore, overrides?: Partial<SandboxPracticeCommandMeta>): SandboxPracticeCommandMeta {
  const state = store.getState();
  commandSeq += 1;
  return {
    sourceId: 'main',
    clientKind: 'main',
    connectionEpoch: 0,
    commandId: `oracle-${commandSeq}`,
    expectedResultGeneration: state.plan?.resultGeneration ?? -1,
    expectedSessionId: state.sessionId,
    expectedRevision: state.revision,
    ...overrides,
  };
}

function send(store: SandboxPracticeStore, command: SandboxPracticeCommandInput) {
  return store.dispatch({ ...command, meta: meta(store) } as SandboxPracticeCommand);
}

function franksSession() {
  const fixture = franksFixture();
  let now = 0;
  const store = createSandboxPracticeStore({ clock: { now: () => now }, hostInstanceId: 'oracle-host' });
  store.syncPlan(fixture.plan, fixture.steps, evaluatePracticeEligibility(fixture.plan, fixture.steps));
  expect(send(store, { type: 'START' }).ok).toBe(true);
  const confirmCurrentAt = (sec: number) => {
    now = sec * 1000;
    const current = store.getState().derived.currentStep;
    if (!current) throw new Error('no current step');
    return send(store, { type: 'CONFIRM_STEP', targetStepIndex: current.stepIndex });
  };
  const prepareBefore = (stepIndex: number) => {
    for (;;) {
      const current = store.getState().derived.currentStep;
      if (!current || current.stepIndex >= stepIndex) return;
      const result = confirmCurrentAt(current.startAtSec);
      if (!result.ok) throw new Error(`prepare confirm failed at ${current.stepIndex}`);
    }
  };
  return {
    ...fixture,
    store,
    confirmCurrentAt,
    prepareBefore,
    setNowSec(sec: number) {
      now = sec * 1000;
    },
  };
}

describe('sandbox practice pure engine helpers', () => {
  it('floors display tenths without discarding internal sub-tenth time and formats Chinese decimal seconds', () => {
    expect(elapsedMsToTenth(0)).toBe(0);
    expect(elapsedMsToTenth(99.99)).toBe(0);
    expect(elapsedMsToTenth(100)).toBe(1);
    expect(elapsedMsToTenth(109.99)).toBe(1);
    expect(formatDeltaSecZh(20)).toBe('2');
    expect(formatDeltaSecZh(2)).toBe('0.2');
    expect(formatDeltaSecZh(196)).toBe('19.6');
  });

  it('detects duplicate, non-monotonic, wrong-generation and out-of-range ordered-step data', () => {
    const fixture = franksFixture();
    expect(validatePracticeStepOrder(fixture.plan, fixture.steps)).toBe(true);
    const duplicated = fixture.steps.map((x) => (x.stepIndex === 1 ? { ...x, stepIndex: 0 } : x));
    expect(validatePracticeStepOrder(fixture.plan, duplicated)).toBe(false);
    const wrongGeneration = fixture.steps.map((x) => ({ ...x, resultGeneration: 99 }));
    expect(validatePracticeStepOrder(fixture.plan, wrongGeneration)).toBe(false);
    const reversed = [...fixture.steps].reverse();
    expect(validatePracticeStepOrder(fixture.plan, reversed)).toBe(false);
    expect(evaluatePracticeEligibility(fixture.plan, reversed).kind).toBe('steps_unverifiable');
  });
});

describe('Franks 25-minute practice oracle', () => {
  it('stays silent at 0:25 before manual confirmation and exposes 46 confirmable steps', () => {
    const h = franksSession();
    expect(h.steps).toHaveLength(46);
    expect(h.steps.every((x) => x.isConfirmable)).toBe(true);
    h.setNowSec(25);
    const state = h.store.getState();
    expect(state.derived.confirmedCount).toBe(0);
    expect(state.derived.totalConfirmable).toBe(46);
    expect(state.derived.progressRatio).toBe(0);
  });

  it.each([
    [450.9, -2, 'early'],
    [451.1, 0, 'on_time'],
    [451.3, 2, 'late'],
  ] as const)('confirms step 11 at %s with exact start-tick deviation', (atSec, delta, kind) => {
    const h = franksSession();
    h.prepareBefore(10);
    expect(h.store.getState().derived.currentStep?.stepIndex).toBe(10);
    expect(h.steps[10]!.startAtSec).toBe(451.1);
    const result = h.confirmCurrentAt(atSec);
    expect(result.ok).toBe(true);
    if (!result.ok || !result.affectedRecord) return;
    expect(result.affectedRecord.deltaTenth).toBe(delta);
    expect(result.affectedRecord.deviationKind).toBe(kind);
    expect(result.state.derived.recordByStepIndex[11]).toBeUndefined();
    expect(result.state.derived.currentStep?.stepIndex).toBe(11);
  });

  it('separates step 20 start at 601.1 from the later age-up click at 626.1', () => {
    const h = franksSession();
    h.prepareBefore(19);
    const step20 = h.steps[19]!;
    expect(step20.startAtSec).toBe(601.1);
    expect(step20.subEvents.some((ev) => ev.kind === 'click' && ev.atSec === 626.1)).toBe(true);
    expect(actionGuidanceLines(step20)).toContain('先研究织布机，城镇中心空出后再点升级。');
    const result = h.confirmCurrentAt(626.1);
    expect(result.ok).toBe(true);
    if (!result.ok || !result.affectedRecord) return;
    expect(result.affectedRecord.deltaTenth).toBe(250);
    expect(deviationLongText(result.affectedRecord)).toBe('较步骤开始晚记 25 秒');
  });

  it('derives exact current-task payment facts for steps 20, 23 and the two adjacent farms', () => {
    const h = franksFixture();
    const step20 = actionFactLines(h.steps[19]!);
    expect(step20.eventLineZh).toBe('2 项扣费 10:01.1 · 点封建 10:26.1 · 到达 12:36.1');

    const step23 = actionFactLines(h.steps[22]!);
    expect(step23.costLineZh).toBe('起始木材 25 · 扣费前 65 · 扣费后 5');
    expect(step23.eventLineZh).toBe('实付 10:20.9 · 完工 10:35.8');

    const step42 = actionFactLines(h.steps[41]!);
    expect(step42.costLineZh).toBe('起始木材 285 · 扣费后 225');
    const step43 = actionFactLines(h.steps[42]!);
    expect(step43.costLineZh).toBe('起始木材 225 · 扣费后 165');

    const step35 = h.steps[34]!;
    expect(step35.subEvents.some((ev) => ev.kind === 'click' && ev.atSec === 988.3)).toBe(true);
    expect(step35.subEvents.some((ev) => ev.kind === 'reach' && ev.atSec === 1148.3)).toBe(true);
  });

  it('uses step start rather than the 620.9 payment subevent for step 23 deviation', () => {
    const h = franksSession();
    h.prepareBefore(22);
    const step23 = h.steps[22]!;
    expect(step23.startAtSec).toBe(601.3);
    expect(step23.subEvents.some((ev) => ev.kind === 'pay' && ev.atSec === 620.9)).toBe(true);
    const result = h.confirmCurrentAt(620.9);
    expect(result.ok).toBe(true);
    if (!result.ok || !result.affectedRecord) return;
    expect(result.affectedRecord.deltaTenth).toBe(196);
    expect(deviationLongText(result.affectedRecord)).toBe('较步骤开始晚记 19.6 秒');
  });

  it.each([
    [33, 979.2, -20, 'early'],
    [33, 981.2, 0, 'on_time'],
    [33, 983.2, 20, 'late'],
    [34, 981.2, 0, 'on_time'],
  ] as const)('keeps same-tick steps 34 and 35 independent for index %i', (targetIndex, atSec, delta, kind) => {
    const h = franksSession();
    h.prepareBefore(targetIndex);
    expect(h.steps[targetIndex]!.startAtSec).toBe(981.2);
    const result = h.confirmCurrentAt(atSec);
    expect(result.ok).toBe(true);
    if (!result.ok || !result.affectedRecord) return;
    expect(result.affectedRecord.stepIndex).toBe(targetIndex);
    expect(result.affectedRecord.deltaTenth).toBe(delta);
    expect(result.affectedRecord.deviationKind).toBe(kind);
  });

  it('supports non-contiguous undo across steps 41 to 43 and makes the reconfirmed row the latest undo target', () => {
    const h = franksSession();
    h.prepareBefore(40);
    for (const index of [40, 41, 42]) {
      expect(h.store.getState().derived.currentStep?.stepIndex).toBe(index);
      const stepAt = h.steps[index]!.startAtSec;
      expect(h.confirmCurrentAt(stepAt).ok).toBe(true);
    }
    expect(send(h.store, { type: 'PAUSE', reason: 'manual' }).ok).toBe(true);
    const undo = send(h.store, { type: 'UNDO_STEP', targetStepIndex: 41 });
    expect(undo.ok).toBe(true);
    if (!undo.ok) return;
    expect(undo.state.derived.recordByStepIndex[40]).toBeDefined();
    expect(undo.state.derived.recordByStepIndex[41]).toBeUndefined();
    expect(undo.state.derived.recordByStepIndex[42]).toBeDefined();
    expect(undo.state.derived.currentStep?.stepIndex).toBe(41);
    expect(undo.state.derived.nextStep?.stepIndex).toBe(43);
    expect(send(h.store, { type: 'CONFIRM_STEP', targetStepIndex: 41 }).ok).toBe(false);
    expect(send(h.store, { type: 'RESUME' }).ok).toBe(true);
    h.setNowSec(1150);
    const reconfirm = send(h.store, { type: 'CONFIRM_STEP', targetStepIndex: 41 });
    expect(reconfirm.ok).toBe(true);
    if (!reconfirm.ok) return;
    expect(reconfirm.state.derived.currentStep?.stepIndex).toBe(43);
    expect(reconfirm.state.derived.latestRecord?.stepIndex).toBe(41);
  });

  it('requires three independent confirmations for same-tick steps 44 to 46, completes, then undo returns paused at 45/46', () => {
    const h = franksSession();
    h.prepareBefore(43);
    for (const index of [43, 44, 45]) {
      expect(h.store.getState().derived.currentStep?.stepIndex).toBe(index);
      expect(h.steps[index]!.startAtSec).toBe(1173.4);
      expect(h.confirmCurrentAt(1173.4).ok).toBe(true);
      if (index < 45) expect(h.store.getState().status).toBe('running');
    }
    const done = h.store.getState();
    expect(done.status).toBe('completed');
    expect(done.derived.confirmedCount).toBe(46);
    expect(done.derived.progressRatio).toBe(1);
    const undo = send(h.store, { type: 'UNDO_LATEST', expectedStepIndex: 45 });
    expect(undo.ok).toBe(true);
    if (!undo.ok) return;
    expect(undo.state.status).toBe('paused');
    expect(undo.state.pauseReason).toBe('undo_from_completed');
    expect(undo.state.derived.confirmedCount).toBe(45);
    expect(undo.state.derived.currentStep?.stepIndex).toBe(45);
  });

  it('allows approx-only steps while suppressing exact deviation and counting them separately', () => {
    const fixture = franksFixture();
    const approxSteps = fixture.steps.slice(0, 1).map((x) => ({ ...x, timePrecision: 'approx' as const }));
    let now = 0;
    const store = createSandboxPracticeStore({ clock: { now: () => now }, hostInstanceId: 'approx-host' });
    const eligibility = evaluatePracticeEligibility(fixture.plan, approxSteps);
    expect(eligibility).toMatchObject({ kind: 'eligible', hasApproxOnly: true });
    store.syncPlan(fixture.plan, approxSteps, eligibility);
    expect(send(store, { type: 'START' }).ok).toBe(true);
    now = 1234;
    const result = send(store, { type: 'CONFIRM_STEP', targetStepIndex: 0 });
    expect(result.ok).toBe(true);
    if (!result.ok || !result.affectedRecord) return;
    expect(result.affectedRecord.deltaTenth).toBeNull();
    expect(result.affectedRecord.deviationKind).toBe('approx');
    expect(deviationLongText(result.affectedRecord)).toBe('约时不比较早晚');
    expect(result.state.derived.summaryCounts.approx).toBe(1);
  });

  it('continues to accept manual confirmations after the 1500-second practice horizon', () => {
    const h = franksSession();
    h.prepareBefore(45);
    h.setNowSec(1500.5);
    const result = send(h.store, { type: 'CONFIRM_STEP', targetStepIndex: 45 });
    expect(result.ok).toBe(true);
    if (!result.ok || !result.affectedRecord) return;
    expect(result.affectedRecord.confirmedAtTenth).toBe(15005);
    expect(result.state.status).toBe('completed');
  });
});
