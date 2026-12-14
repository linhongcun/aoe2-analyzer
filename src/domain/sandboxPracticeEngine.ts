import type {
  SandboxPracticeCommand,
  SandboxPracticeDerivedView,
  SandboxPracticeEligibility,
  SandboxPracticeInvalidationReason,
  SandboxPracticeOperationLock,
  SandboxPracticePauseReason,
  SandboxPracticeRejectReason,
  SandboxPracticeSessionState,
  SandboxPracticeStepRecord,
} from './sandboxPracticeContract';
import type { SandboxOrderedStepItem, SandboxPlanIdentity } from './sandboxTimelineContract';

export type PracticeStateCore = Omit<SandboxPracticeSessionState, 'derived'>;

export interface PracticeCommandContext {
  readonly duplicateCommand: boolean;
  readonly nextConfirmedSeq: number;
}

export interface PracticeCommandSuccess {
  readonly ok: true;
  readonly core: PracticeStateCore;
  readonly affectedRecord?: SandboxPracticeStepRecord;
  readonly terminateReason?: SandboxPracticeInvalidationReason | 'reset';
  readonly nextConfirmedSeq: number;
}

export interface PracticeCommandFailure {
  readonly ok: false;
  readonly reason: SandboxPracticeRejectReason;
}

export type PracticeCommandOutcome = PracticeCommandSuccess | PracticeCommandFailure;

export function elapsedMsToTenth(accumulatedMs: number): number {
  if (!Number.isFinite(accumulatedMs) || accumulatedMs <= 0) return 0;
  return Math.floor((accumulatedMs + 1e-6) / 100);
}

export function formatDeltaSecZh(absTenth: number): string {
  const whole = Math.floor(Math.abs(absTenth) / 10);
  const frac = Math.abs(absTenth) % 10;
  return frac === 0 ? String(whole) : `${whole}.${frac}`;
}

export function computeLiveElapsedMs(state: PracticeStateCore, nowMs: number): number {
  if (state.status !== 'running' || state.segmentStartedAtMs === null) return state.accumulatedMs;
  const delta = Math.max(0, nowMs - state.segmentStartedAtMs);
  return state.accumulatedMs + delta * state.rate;
}

function settledAt(state: PracticeStateCore, nowMs: number): PracticeStateCore {
  if (state.status !== 'running') return state;
  const accumulatedMs = computeLiveElapsedMs(state, nowMs);
  return {
    ...state,
    accumulatedMs,
    segmentStartedAtMs: nowMs,
    settledElapsedTenth: elapsedMsToTenth(accumulatedMs),
  };
}

export function stopPracticeAt(state: PracticeStateCore, nowMs: number, pauseReason: SandboxPracticePauseReason, freezeAccumulatedMs?: number): PracticeStateCore {
  const live = computeLiveElapsedMs(state, nowMs);
  const accumulatedMs =
    pauseReason === 'continuity_lost'
      ? typeof freezeAccumulatedMs === 'number' && Number.isFinite(freezeAccumulatedMs)
        ? Math.min(live, Math.max(state.accumulatedMs, freezeAccumulatedMs))
        : state.accumulatedMs
      : live;
  return {
    ...state,
    status: 'paused',
    pauseReason,
    accumulatedMs,
    segmentStartedAtMs: null,
    settledElapsedTenth: elapsedMsToTenth(accumulatedMs),
  };
}

export function derivePracticeView(state: PracticeStateCore, orderedSteps: readonly SandboxOrderedStepItem[]): SandboxPracticeDerivedView {
  const confirmableSteps = orderedSteps.filter((step) => step.isConfirmable);
  const confirmed = new Set(state.records.map((record) => record.stepIndex));
  const remaining = confirmableSteps.filter((step) => !confirmed.has(step.stepIndex));
  const currentStep = remaining[0] ?? null;
  const nextStep = remaining[1] ?? null;
  const latestRecord = state.records[state.records.length - 1] ?? null;
  const recordByStepIndex: Record<number, SandboxPracticeStepRecord> = {};
  const summaryCounts = { early: 0, onTime: 0, late: 0, approx: 0 };
  for (const record of state.records) {
    recordByStepIndex[record.stepIndex] = record;
    if (record.deviationKind === 'early') summaryCounts.early += 1;
    else if (record.deviationKind === 'on_time') summaryCounts.onTime += 1;
    else if (record.deviationKind === 'late') summaryCounts.late += 1;
    else summaryCounts.approx += 1;
  }
  const totalConfirmable = confirmableSteps.length;
  const confirmedCount = state.records.length;
  return {
    totalConfirmable,
    confirmedCount,
    progressRatio: totalConfirmable > 0 ? confirmedCount / totalConfirmable : 0,
    currentStep,
    nextStep,
    latestRecord,
    recordByStepIndex,
    summaryCounts,
    hasProgress: state.status === 'running' || state.accumulatedMs > 0 || state.records.length > 0,
    canConfirm: state.status === 'running' && state.operationLock === 'none' && currentStep !== null,
    canUndo:
      (state.status === 'running' || state.status === 'paused' || state.status === 'completed') &&
      state.operationLock === 'none' &&
      latestRecord !== null,
    canResume: state.status === 'paused' && state.operationLock === 'none',
  };
}

export function withDerived(state: PracticeStateCore, orderedSteps: readonly SandboxOrderedStepItem[]): SandboxPracticeSessionState {
  return { ...state, derived: derivePracticeView(state, orderedSteps) };
}

export function validatePracticeStepOrder(plan: SandboxPlanIdentity | null, orderedSteps: readonly SandboxOrderedStepItem[]): boolean {
  if (!plan) return false;
  if (orderedSteps.length === 0) return true;
  const seen = new Set<number>();
  let previousTenth = -1;
  for (const step of orderedSteps) {
    if (!Number.isInteger(step.stepIndex) || step.stepIndex < 0 || step.stepIndex >= orderedSteps.length) return false;
    if (seen.has(step.stepIndex)) return false;
    seen.add(step.stepIndex);
    if (step.resultGeneration !== plan.resultGeneration) return false;
    if (!Number.isInteger(step.startAtTenth) || step.startAtTenth < previousTenth) return false;
    previousTenth = step.startAtTenth;
    if (step.displayStepNo !== step.stepIndex + 1) return false;
  }
  return seen.size === orderedSteps.length;
}

export function evaluatePracticeEligibility(
  plan: SandboxPlanIdentity | null,
  orderedSteps: readonly SandboxOrderedStepItem[],
  blockedReason?: Extract<SandboxPracticeEligibility, { readonly kind: 'plan_blocked' }>['reason'],
): SandboxPracticeEligibility {
  if (!plan) return { kind: 'no_plan' };
  if (blockedReason) return { kind: 'plan_blocked', reason: blockedReason };
  if (!validatePracticeStepOrder(plan, orderedSteps)) return { kind: 'steps_unverifiable' };
  const confirmable = orderedSteps.filter((step) => step.isConfirmable);
  if (confirmable.length === 0) return { kind: 'no_confirmable_steps' };
  return {
    kind: 'eligible',
    totalConfirmable: confirmable.length,
    hasApproxOnly: confirmable.every((step) => step.timePrecision === 'approx'),
  };
}

export function makePracticeCore(params: {
  readonly hostInstanceId: string;
  readonly sessionId: string;
  readonly plan: SandboxPlanIdentity | null;
  readonly eligibility: SandboxPracticeEligibility;
  readonly status?: PracticeStateCore['status'];
  readonly panelOpen?: boolean;
  readonly idleReason?: PracticeStateCore['idleReason'];
  readonly invalidationReason?: PracticeStateCore['invalidationReason'];
}): PracticeStateCore {
  const eligible = params.plan !== null && params.eligibility.kind === 'eligible';
  const status = params.status ?? (eligible ? 'idle' : 'invalidated');
  return {
    schemaVersion: 1,
    hostInstanceId: params.hostInstanceId,
    plan: params.plan,
    eligibility: params.eligibility,
    sessionId: params.sessionId,
    revision: 0,
    panelOpen: params.panelOpen ?? false,
    status,
    idleReason: status === 'idle' ? (params.idleReason ?? 'initial') : null,
    pauseReason: null,
    invalidationReason: status === 'invalidated' ? (params.invalidationReason ?? null) : null,
    operationLock: 'none',
    accumulatedMs: 0,
    segmentStartedAtMs: null,
    settledElapsedTenth: 0,
    rate: 1,
    records: [],
    visibleClientCount: 0,
    activeRemoteClientId: null,
    activeRemoteConnectionEpoch: null,
  };
}

export function samePlanIdentity(a: SandboxPlanIdentity | null, b: SandboxPlanIdentity | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.resultGeneration === b.resultGeneration &&
    a.configKey === b.configKey &&
    a.hasOverrides === b.hasOverrides &&
    a.isFeasible === b.isFeasible &&
    a.isStale === b.isStale &&
    a.effectiveEndTenth === b.effectiveEndTenth
  );
}

function reject(reason: SandboxPracticeRejectReason): PracticeCommandFailure {
  return { ok: false, reason };
}

function authorized(state: PracticeStateCore, cmd: SandboxPracticeCommand): SandboxPracticeRejectReason | null {
  const meta = cmd.meta;
  if (meta.clientKind === 'main' || meta.clientKind === 'inline_mini') {
    return meta.connectionEpoch === 0 ? null : 'unauthorized_client';
  }
  if (meta.sourceId !== state.activeRemoteClientId || meta.connectionEpoch !== state.activeRemoteConnectionEpoch) return 'unauthorized_client';
  const allowed = cmd.type === 'CONFIRM_STEP' || cmd.type === 'UNDO_LATEST' || cmd.type === 'PAUSE' || cmd.type === 'RESUME';
  if (!allowed) return 'forbidden_for_remote';
  if (cmd.type === 'PAUSE' && cmd.reason !== 'manual') return 'forbidden_for_remote';
  return null;
}

function freshRound(
  state: PracticeStateCore,
  sessionId: string,
  panelOpen: boolean,
  idleReason: 'initial' | 'reset',
): PracticeStateCore {
  return {
    ...state,
    sessionId,
    revision: 0,
    panelOpen,
    status: 'idle',
    idleReason,
    pauseReason: null,
    invalidationReason: null,
    operationLock: 'none',
    accumulatedMs: 0,
    segmentStartedAtMs: null,
    settledElapsedTenth: 0,
    rate: 1,
    records: [],
    visibleClientCount: 0,
    activeRemoteClientId: null,
    activeRemoteConnectionEpoch: null,
  };
}

function invalidatedRound(state: PracticeStateCore, reason: SandboxPracticeInvalidationReason): PracticeStateCore {
  return {
    ...state,
    revision: state.revision + 1,
    panelOpen: false,
    status: 'invalidated',
    idleReason: null,
    pauseReason: null,
    invalidationReason: reason,
    operationLock: 'none',
    accumulatedMs: 0,
    segmentStartedAtMs: null,
    settledElapsedTenth: 0,
    rate: 1,
    records: [],
    visibleClientCount: 0,
    activeRemoteClientId: null,
    activeRemoteConnectionEpoch: null,
  };
}

function bump(state: PracticeStateCore): PracticeStateCore {
  return { ...state, revision: state.revision + 1 };
}

export function applyPracticeCommand(
  stateInput: PracticeStateCore,
  orderedSteps: readonly SandboxOrderedStepItem[],
  cmd: SandboxPracticeCommand,
  nowMs: number,
  context: PracticeCommandContext,
  freshSessionId: () => string,
): PracticeCommandOutcome {
  const state = stateInput;

  const auth = authorized(state, cmd);
  if (auth) return reject(auth);
  if (context.duplicateCommand) return reject('duplicate_command');
  if (!state.plan || cmd.meta.expectedResultGeneration !== state.plan.resultGeneration) return reject('stale_generation');
  if (cmd.meta.expectedSessionId !== state.sessionId || state.status === 'invalidated') return reject('stale_session');
  if (state.operationLock !== 'none') return reject('operation_locked');
  if (cmd.meta.expectedRevision !== state.revision) return reject('stale_revision');

  const success = (core: PracticeStateCore, extra?: Partial<PracticeCommandSuccess>): PracticeCommandSuccess => ({
    ok: true,
    core,
    nextConfirmedSeq: context.nextConfirmedSeq,
    ...extra,
  });

  switch (cmd.type) {
    case 'START': {
      if (state.status !== 'idle') return reject('invalid_status');
      if (state.eligibility.kind !== 'eligible') return reject('not_eligible');
      return success({
        ...bump(state),
        panelOpen: true,
        status: 'running',
        idleReason: null,
        pauseReason: null,
        accumulatedMs: 0,
        segmentStartedAtMs: nowMs,
        settledElapsedTenth: 0,
        rate: 1,
      });
    }
    case 'PAUSE': {
      if (state.status !== 'running') return reject('invalid_status');
      return success(bump(stopPracticeAt(state, nowMs, cmd.reason, cmd.freezeAccumulatedMs)));
    }
    case 'RESUME': {
      if (state.status !== 'paused') return reject('invalid_status');
      return success({
        ...bump(state),
        status: 'running',
        pauseReason: null,
        segmentStartedAtMs: nowMs,
      });
    }
    case 'CONFIRM_STEP': {
      if (state.status !== 'running') return reject('invalid_status');
      const view = derivePracticeView(state, orderedSteps);
      const step = view.currentStep;
      if (!step || cmd.targetStepIndex !== step.stepIndex) return reject('target_mismatch');
      const settled = settledAt(state, nowMs);
      const confirmedAtTenth = elapsedMsToTenth(settled.accumulatedMs);
      const exact = step.timePrecision === 'exact_0_1s';
      const deltaTenth = exact ? confirmedAtTenth - step.startAtTenth : null;
      const record: SandboxPracticeStepRecord = {
        stepIndex: step.stepIndex,
        displayStepNo: step.displayStepNo,
        confirmedAtTenth,
        plannedStartTenth: step.startAtTenth,
        timePrecision: step.timePrecision,
        deltaTenth,
        deviationKind: !exact ? 'approx' : deltaTenth! < 0 ? 'early' : deltaTenth! > 0 ? 'late' : 'on_time',
        confirmedSeq: context.nextConfirmedSeq,
      };
      const records = [...settled.records, record];
      const completed = records.length === view.totalConfirmable;
      return success(
        {
          ...bump(settled),
          status: completed ? 'completed' : 'running',
          pauseReason: null,
          segmentStartedAtMs: completed ? null : nowMs,
          settledElapsedTenth: confirmedAtTenth,
          records,
        },
        { affectedRecord: record, nextConfirmedSeq: context.nextConfirmedSeq + 1 },
      );
    }
    case 'UNDO_STEP':
    case 'UNDO_LATEST': {
      if (state.status !== 'running' && state.status !== 'paused' && state.status !== 'completed') return reject('invalid_status');
      const view = derivePracticeView(state, orderedSteps);
      const target =
        cmd.type === 'UNDO_STEP'
          ? view.recordByStepIndex[cmd.targetStepIndex]
          : view.latestRecord && view.latestRecord.stepIndex === cmd.expectedStepIndex
            ? view.latestRecord
            : undefined;
      if (!target) return reject('target_mismatch');
      let next = state.status === 'running' ? settledAt(state, nowMs) : state;
      next = {
        ...bump(next),
        status: state.status === 'completed' ? 'paused' : state.status,
        pauseReason: state.status === 'completed' ? 'undo_from_completed' : state.pauseReason,
        segmentStartedAtMs: state.status === 'running' ? nowMs : null,
        settledElapsedTenth: elapsedMsToTenth(next.accumulatedMs),
        records: next.records.filter((record) => record.stepIndex !== target.stepIndex),
      };
      return success(next, { affectedRecord: target });
    }
    case 'SET_RATE': {
      if (state.status !== 'running' && state.status !== 'paused') return reject('invalid_status');
      const settled = state.status === 'running' ? settledAt(state, nowMs) : state;
      return success({ ...bump(settled), rate: cmd.rate });
    }
    case 'RESET': {
      if (state.status !== 'running' && state.status !== 'paused' && state.status !== 'completed') return reject('invalid_status');
      return success(freshRound(state, freshSessionId(), true, 'reset'), { terminateReason: 'reset' });
    }
    case 'EXIT': {
      const exitAllowed =
        state.status === 'running' || state.status === 'paused' || state.status === 'completed' || (state.status === 'idle' && state.panelOpen);
      if (!exitAllowed) return reject('invalid_status');
      if (state.plan && state.eligibility.kind === 'eligible') {
        return success(freshRound(state, freshSessionId(), false, 'initial'), { terminateReason: 'exited' });
      }
      return success(invalidatedRound(state, 'exited'), { terminateReason: 'exited' });
    }
  }
}

export function pauseReasonForLock(lock: SandboxPracticeOperationLock): SandboxPracticePauseReason | null {
  if (lock === 'duel_modal' || lock === 'editing' || lock === 'clear_confirm') return lock;
  return null;
}

export function applyOperationLock(
  state: PracticeStateCore,
  lock: SandboxPracticeOperationLock,
  nowMs: number,
  options?: { readonly fromClearCancel?: boolean },
): PracticeStateCore {
  if (state.operationLock === lock && !options?.fromClearCancel) return state;
  let next = state;
  if (lock !== 'none' && state.status === 'running') {
    next = stopPracticeAt(state, nowMs, pauseReasonForLock(lock) ?? 'manual');
  }
  let pauseReason = next.pauseReason;
  if (next.status === 'completed') {
    pauseReason = null;
  } else if (next.status === 'paused') {
    const lockReason = pauseReasonForLock(lock);
    if (lockReason) pauseReason = lockReason;
    else if (options?.fromClearCancel && lock === 'none') pauseReason = 'clear_canceled';
  }
  return {
    ...next,
    revision: next.revision + 1,
    operationLock: lock,
    pauseReason,
  };
}

export function invalidatePracticeCore(state: PracticeStateCore, reason: SandboxPracticeInvalidationReason): PracticeStateCore {
  return invalidatedRound(state, reason);
}

export function resetPracticeRound(state: PracticeStateCore, sessionId: string, panelOpen: boolean, idleReason: 'initial' | 'reset'): PracticeStateCore {
  return freshRound(state, sessionId, panelOpen, idleReason);
}
