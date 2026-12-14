import type {
  SandboxPracticeClock,
  SandboxPracticeDispatchResult,
  SandboxPracticeEligibility,
  SandboxPracticeInvalidationReason,
  SandboxPracticeOperationLock,
  SandboxPracticeRemoteRegistrationResult,
  SandboxPracticeSessionState,
  SandboxPracticeStore,
  SandboxPracticeStoreOptions,
} from './sandboxPracticeContract';
import {
  applyOperationLock,
  applyPracticeCommand,
  computeLiveElapsedMs,
  elapsedMsToTenth,
  evaluatePracticeEligibility,
  invalidatePracticeCore,
  makePracticeCore,
  samePlanIdentity,
  stopPracticeAt,
  withDerived,
  type PracticeStateCore,
} from './sandboxPracticeEngine';
import type { SandboxOrderedStepItem } from './sandboxTimelineContract';

let storeSeq = 0;

function randomToken(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function nextId(prefix: string): string {
  storeSeq += 1;
  return `${prefix}-${storeSeq.toString(36)}-${randomToken()}`;
}

type TerminationEvent = {
  readonly sessionId: string;
  readonly reason: SandboxPracticeInvalidationReason | 'reset';
  readonly revokedRemoteClientId: string | null;
  readonly revokedConnectionEpoch: number | null;
};

function sameEligibility(a: SandboxPracticeEligibility, b: SandboxPracticeEligibility): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'eligible' && b.kind === 'eligible') return a.totalConfirmable === b.totalConfirmable && a.hasApproxOnly === b.hasApproxOnly;
  if (a.kind === 'plan_blocked' && b.kind === 'plan_blocked') return a.reason === b.reason;
  return true;
}

function invalidationFromEligibility(
  eligibility: SandboxPracticeEligibility,
  hint?: SandboxPracticeInvalidationReason,
): SandboxPracticeInvalidationReason {
  if (hint) return hint;
  if (eligibility.kind === 'no_confirmable_steps') return 'no_confirmable_steps';
  if (eligibility.kind === 'steps_unverifiable') return 'steps_unverifiable';
  if (eligibility.kind === 'plan_blocked') {
    if (eligibility.reason === 'stale') return 'plan_stale';
    if (eligibility.reason === 'infeasible') return 'plan_infeasible';
    if (eligibility.reason === 'solve_error') return 'solve_error';
    if (eligibility.reason === 'invalid_horizon' || eligibility.reason === 'invalid_config') return 'input_invalid';
    return 'plan_recomputed';
  }
  return 'plan_changed';
}

export function createSandboxPracticeStore(options: SandboxPracticeStoreOptions = {}): SandboxPracticeStore {
  const clock: SandboxPracticeClock = options.clock ?? { now: () => performance.now() };
  const hostInstanceId = options.hostInstanceId ?? nextId('practice-host');
  const mainClientId = options.mainClientId ?? 'main';
  let mainVisible = options.initialMainVisible ?? true;
  let remoteVisible = false;
  let nextConnectionEpoch = 0;
  let nextConfirmedSeq = 1;
  let orderedSteps: readonly SandboxOrderedStepItem[] = [];
  let core = makePracticeCore({
    hostInstanceId,
    sessionId: nextId('practice-session'),
    plan: null,
    eligibility: { kind: 'no_plan' },
    status: 'invalidated',
  });
  let snapshot = withDerived(withVisible(core), orderedSteps);
  const listeners = new Set<(state: SandboxPracticeSessionState) => void>();
  const terminationListeners = new Set<(ev: TerminationEvent) => void>();
  let commandRing: string[] = [];
  let commandSet = new Set<string>();
  let commandSessionId = core.sessionId;
  let destroyed = false;
  let observedElapsedMs = 0;

  function observeLiveMs(nowMs: number): number {
    const raw = computeLiveElapsedMs(core, nowMs);
    if (core.status === 'running' && raw > observedElapsedMs) observedElapsedMs = raw;
    if (core.status === 'running') return Math.max(raw, observedElapsedMs);
    return core.accumulatedMs;
  }

  function resetObservedElapsed(value = 0): void {
    observedElapsedMs = value;
  }

  function hasClockRollback(nowMs: number, rawElapsedMs: number): boolean {
    if (core.status !== 'running') return false;
    if (rawElapsedMs + 1e-6 < observedElapsedMs) return true;
    return core.segmentStartedAtMs !== null && nowMs < core.segmentStartedAtMs;
  }

  function enforceClockContinuity(nowMs: number): void {
    if (core.status !== 'running') return;
    const raw = computeLiveElapsedMs(core, nowMs);
    if (!hasClockRollback(nowMs, raw)) {
      if (raw > observedElapsedMs) observedElapsedMs = raw;
      return;
    }
    const accumulatedMs = Math.max(core.accumulatedMs, observedElapsedMs);
    commit({
      ...core,
      revision: core.revision + 1,
      status: 'paused',
      pauseReason: 'continuity_lost',
      accumulatedMs,
      segmentStartedAtMs: null,
      settledElapsedTenth: elapsedMsToTenth(accumulatedMs),
    });
  }

  function visibleCountFor(state: PracticeStateCore): number {
    return (mainVisible ? 1 : 0) + (remoteVisible && state.activeRemoteClientId !== null ? 1 : 0);
  }

  function withVisible(state: PracticeStateCore): PracticeStateCore {
    return { ...state, visibleClientCount: visibleCountFor(state) };
  }

  function commit(nextCore: PracticeStateCore): void {
    core = withVisible(nextCore);
    snapshot = withDerived(core, orderedSteps);
    for (const listener of listeners) listener(snapshot);
  }

  function rememberCommand(commandId: string): void {
    if (commandSessionId !== core.sessionId) {
      commandSessionId = core.sessionId;
      commandRing = [];
      commandSet = new Set();
    }
    if (commandSet.has(commandId)) return;
    commandSet.add(commandId);
    commandRing.push(commandId);
    if (commandRing.length > 256) {
      const oldest = commandRing.shift();
      if (oldest !== undefined) commandSet.delete(oldest);
    }
  }

  function isDuplicateCommand(commandId: string): boolean {
    return commandSessionId === core.sessionId && commandSet.has(commandId);
  }

  function resetCommandIdsForSession(): void {
    commandSessionId = core.sessionId;
    commandRing = [];
    commandSet = new Set();
  }

  function revokeRemote(): { readonly clientId: string | null; readonly epoch: number | null } {
    const revoked = { clientId: core.activeRemoteClientId, epoch: core.activeRemoteConnectionEpoch };
    if (core.activeRemoteClientId !== null || core.activeRemoteConnectionEpoch !== null) nextConnectionEpoch += 1;
    remoteVisible = false;
    return revoked;
  }

  function emitTermination(reason: SandboxPracticeInvalidationReason | 'reset'): void {
    const revoked = revokeRemote();
    const ev: TerminationEvent = {
      sessionId: core.sessionId,
      reason,
      revokedRemoteClientId: revoked.clientId,
      revokedConnectionEpoch: revoked.epoch,
    };
    for (const listener of terminationListeners) listener(ev);
  }

  function pauseIfAllHidden(nowMs: number): void {
    if (visibleCountFor(core) > 0 || core.status !== 'running') return;
    const paused = stopPracticeAt(core, nowMs, 'all_views_hidden');
    commit({ ...paused, revision: core.revision + 1 });
  }

  function refreshSnapshotOnly(nextCore: PracticeStateCore): void {
    core = withVisible(nextCore);
    snapshot = withDerived(core, orderedSteps);
  }

  function terminateAndInvalidate(reason: SandboxPracticeInvalidationReason): void {
    emitTermination(reason);
    commit(invalidatePracticeCore(core, reason));
  }

  return {
    getState: () => snapshot,
    getOrderedSteps: () => orderedSteps,
    getLiveElapsedTenth: (nowMs) => elapsedMsToTenth(observeLiveMs(nowMs ?? clock.now())),
    getLiveElapsedMs: (nowMs) => observeLiveMs(nowMs ?? clock.now()),
    hasLiveProgress: (nowMs) => observeLiveMs(nowMs ?? clock.now()) > 0 || core.records.length > 0,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispatch: (cmd, nowMs) => {
      const now = nowMs ?? clock.now();
      const rawNow = computeLiveElapsedMs(core, now);
      const rollback = hasClockRollback(now, rawNow);
      let commandCore = core;
      let commandNow = now;
      let commandToApply = cmd;
      if (rollback) {
        const trustedAccumulatedMs = Math.max(core.accumulatedMs, observedElapsedMs);
        if (cmd.type === 'PAUSE') {
          const segmentMs = core.rate > 0 ? (trustedAccumulatedMs - core.accumulatedMs) / core.rate : 0;
          commandNow = (core.segmentStartedAtMs ?? now) + segmentMs;
          commandToApply = { ...cmd, reason: 'continuity_lost', freezeAccumulatedMs: trustedAccumulatedMs };
        } else {
          commandCore = {
            ...core,
            status: 'paused',
            pauseReason: 'continuity_lost',
            accumulatedMs: trustedAccumulatedMs,
            segmentStartedAtMs: null,
            settledElapsedTenth: elapsedMsToTenth(trustedAccumulatedMs),
          };
        }
      }
      const duplicate = isDuplicateCommand(cmd.meta.commandId);
      const beforeSessionId = core.sessionId;
      const beforeRemoteClientId = core.activeRemoteClientId;
      const beforeRemoteEpoch = core.activeRemoteConnectionEpoch;
      const outcome = applyPracticeCommand(commandCore, orderedSteps, commandToApply, commandNow, { duplicateCommand: duplicate, nextConfirmedSeq }, () =>
        nextId('practice-session'),
      );
      if (!outcome.ok) {
        if (rollback && cmd.type !== 'PAUSE') {
          commit({ ...commandCore, revision: core.revision + 1 });
        }
        return { ok: false, commandId: cmd.meta.commandId, reason: outcome.reason, latest: snapshot };
      }
      if (outcome.terminateReason) {
        if (beforeRemoteClientId !== null || beforeRemoteEpoch !== null) nextConnectionEpoch += 1;
        remoteVisible = false;
        const ev: TerminationEvent = {
          sessionId: beforeSessionId,
          reason: outcome.terminateReason,
          revokedRemoteClientId: beforeRemoteClientId,
          revokedConnectionEpoch: beforeRemoteEpoch,
        };
        for (const listener of terminationListeners) listener(ev);
      }
      nextConfirmedSeq = outcome.nextConfirmedSeq;
      if (cmd.type === 'START' || cmd.type === 'RESET' || cmd.type === 'EXIT') resetObservedElapsed();
      else if (outcome.core.status !== 'running') resetObservedElapsed(outcome.core.accumulatedMs);
      commit(outcome.core);
      if (core.sessionId !== beforeSessionId) resetCommandIdsForSession();
      rememberCommand(cmd.meta.commandId);
      const result: SandboxPracticeDispatchResult = {
        ok: true,
        commandId: cmd.meta.commandId,
        state: snapshot,
        ...(outcome.affectedRecord ? { affectedRecord: outcome.affectedRecord } : {}),
      };
      return result;
    },
    registerRemoteClient: (clientId) => {
      if (core.status === 'invalidated' || destroyed) {
        const failed: SandboxPracticeRemoteRegistrationResult = { ok: false, reason: 'stale_session', state: snapshot };
        return failed;
      }
      if (core.eligibility.kind !== 'eligible') {
        const failed: SandboxPracticeRemoteRegistrationResult = { ok: false, reason: 'not_eligible', state: snapshot };
        return failed;
      }
      nextConnectionEpoch += 1;
      remoteVisible = false;
      commit({
        ...core,
        revision: core.revision + 1,
        activeRemoteClientId: clientId,
        activeRemoteConnectionEpoch: nextConnectionEpoch,
      });
      return { ok: true, connectionEpoch: nextConnectionEpoch, state: snapshot };
    },
    unregisterRemoteClient: (clientId, connectionEpoch, nowMs) => {
      if (clientId !== core.activeRemoteClientId || connectionEpoch !== core.activeRemoteConnectionEpoch) return;
      nextConnectionEpoch += 1;
      remoteVisible = false;
      commit({
        ...core,
        revision: core.revision + 1,
        activeRemoteClientId: null,
        activeRemoteConnectionEpoch: null,
      });
      pauseIfAllHidden(nowMs ?? clock.now());
    },
    reportClientVisibility: (clientId, connectionEpoch, visible, nowMs) => {
      enforceClockContinuity(nowMs ?? clock.now());
      if (clientId === mainClientId) {
        if (connectionEpoch !== 0 || mainVisible === visible) return;
        mainVisible = visible;
      } else if (clientId === core.activeRemoteClientId && connectionEpoch === core.activeRemoteConnectionEpoch) {
        if (remoteVisible === visible) return;
        remoteVisible = visible;
      } else {
        return;
      }
      refreshSnapshotOnly(core);
      snapshot = withDerived(core, orderedSteps);
      for (const listener of listeners) listener(snapshot);
      pauseIfAllHidden(nowMs ?? clock.now());
    },
    syncPlan: (plan, nextSteps, eligibilityInput, invalidationHint, nowMs) => {
      void nowMs;
      if (destroyed) return;
      const eligibility = evaluatePracticeEligibility(plan, nextSteps, eligibilityInput.kind === 'plan_blocked' ? eligibilityInput.reason : undefined);
      const finalEligibility = eligibilityInput.kind === eligibility.kind ? eligibilityInput : eligibility;
      orderedSteps = nextSteps;
      const eligible = plan !== null && finalEligibility.kind === 'eligible';
      if (!eligible) {
        resetObservedElapsed();
        const reason = invalidationFromEligibility(finalEligibility, invalidationHint);
        if (core.status !== 'invalidated') {
          terminateAndInvalidate(reason);
        } else if (!samePlanIdentity(core.plan, plan) || !sameEligibility(core.eligibility, finalEligibility)) {
          commit({ ...core, plan, eligibility: finalEligibility, invalidationReason: core.invalidationReason ?? reason });
        } else {
          refreshSnapshotOnly(core);
        }
        return;
      }

      const generationChanged = core.plan?.resultGeneration !== plan.resultGeneration;
      const identityChanged = !samePlanIdentity(core.plan, plan);
      if (core.status !== 'invalidated' && generationChanged) {
        emitTermination(invalidationHint ?? 'plan_recomputed');
      }
      if (core.status === 'invalidated' || generationChanged) {
        nextConfirmedSeq = 1;
        resetObservedElapsed();
        const fresh = makePracticeCore({
          hostInstanceId,
          sessionId: nextId('practice-session'),
          plan,
          eligibility: finalEligibility,
          status: 'idle',
          panelOpen: false,
          idleReason: 'initial',
        });
        commit(fresh);
        resetCommandIdsForSession();
        return;
      }
      if (identityChanged || !sameEligibility(core.eligibility, finalEligibility)) {
        commit({ ...core, plan, eligibility: finalEligibility, revision: core.revision + (sameEligibility(core.eligibility, finalEligibility) ? 0 : 1) });
      } else {
        refreshSnapshotOnly({ ...core, plan, eligibility: finalEligibility });
      }
    },
    setOperationLock: (lock: SandboxPracticeOperationLock, nowMs, lockOptions) => {
      const now = nowMs ?? clock.now();
      enforceClockContinuity(now);
      const next = applyOperationLock(core, lock, now, lockOptions);
      if (next !== core) commit(next);
    },
    onSessionTerminated: (listener) => {
      terminationListeners.add(listener);
      return () => {
        terminationListeners.delete(listener);
      };
    },
    destroy: (nowMs) => {
      void nowMs;
      if (destroyed) return;
      destroyed = true;
      emitTermination('host_destroyed');
      commit(invalidatePracticeCore(core, 'host_destroyed'));
    },
  };
}
