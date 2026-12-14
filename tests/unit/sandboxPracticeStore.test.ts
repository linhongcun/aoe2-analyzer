import { describe, expect, it } from 'vitest';
import type {
  SandboxPracticeClientKind,
  SandboxPracticeCommand,
  SandboxPracticeCommandInput,
  SandboxPracticeRate,
} from '../../src/domain/sandboxPracticeContract';
import { evaluatePracticeEligibility } from '../../src/domain/sandboxPracticeEngine';
import { createSandboxPracticeStore } from '../../src/domain/sandboxPracticeStore';
import { makeSteps, meta, plan, remoteMeta, send, setup } from './sandboxPracticeStoreTestUtils';

describe('sandbox practice store clock and session machine', () => {
  it('keeps sub-tenth remainders, settles rate segments, and never rolls the clock backward', () => {
    const h = setup(2);
    expect(send(h.store, { type: 'START' }).ok).toBe(true);
    h.setNow(1099);
    expect(h.store.getLiveElapsedTenth()).toBe(0);
    h.setNow(1100);
    expect(h.store.getLiveElapsedTenth()).toBe(1);

    const rateResult = send(h.store, { type: 'SET_RATE', rate: 4 as SandboxPracticeRate });
    expect(rateResult.ok).toBe(true);
    h.setNow(1150);
    expect(h.store.getLiveElapsedTenth()).toBe(3);

    const pause = send(h.store, { type: 'PAUSE', reason: 'manual' });
    expect(pause.ok).toBe(true);
    expect(h.store.getState().accumulatedMs).toBeCloseTo(300, 6);
    h.setNow(5000);
    expect(h.store.getLiveElapsedTenth()).toBe(3);

    expect(send(h.store, { type: 'RESUME' }).ok).toBe(true);
    h.setNow(5100);
    expect(h.store.getLiveElapsedTenth()).toBe(7);
    h.setNow(4990);
    expect(h.store.getLiveElapsedTenth()).toBe(7);
    const rollbackPause = send(h.store, { type: 'PAUSE', reason: 'continuity_lost' });
    expect(rollbackPause.ok).toBe(true);
    if (rollbackPause.ok) {
      expect(rollbackPause.state.pauseReason).toBe('continuity_lost');
      expect(rollbackPause.state.accumulatedMs).toBeCloseTo(700, 6);
    }
  });

  it('detects underlying clock rollback before the first forward read after START, RESUME, and CONFIRM_STEP', () => {
    const h = setup(2);
    expect(send(h.store, { type: 'START' }).ok).toBe(true);
    h.setNow(900);
    h.store.reportClientVisibility('main', 0, true, 900);
    expect(h.store.getState().pauseReason).toBe('continuity_lost');
    expect(h.store.getState().accumulatedMs).toBe(0);

    h.setNow(2000);
    expect(send(h.store, { type: 'RESUME' }).ok).toBe(true);
    h.setNow(1900);
    h.store.reportClientVisibility('main', 0, true, 1900);
    expect(h.store.getState().pauseReason).toBe('continuity_lost');
    expect(h.store.getState().accumulatedMs).toBe(0);

    h.setNow(2000);
    expect(send(h.store, { type: 'RESUME' }).ok).toBe(true);
    h.setNow(2100);
    expect(send(h.store, { type: 'CONFIRM_STEP', targetStepIndex: 0 }).ok).toBe(true);
    h.setNow(2050);
    h.store.reportClientVisibility('main', 0, true, 2050);
    expect(h.store.getState().pauseReason).toBe('continuity_lost');
    expect(h.store.getState().accumulatedMs).toBeCloseTo(100, 6);
  });

  it('keeps a pre-watchdog rendered forward jump from contaminating the trusted continuity freeze or the next resume', () => {
    const h = setup(1);
    send(h.store, { type: 'START' });
    h.advance(1000);
    expect(h.store.getLiveElapsedMs()).toBeCloseTo(1000, 6);
    h.advance(10_000);
    expect(h.store.getLiveElapsedMs()).toBeCloseTo(11_000, 6);
    const paused = send(h.store, { type: 'PAUSE', reason: 'continuity_lost', freezeAccumulatedMs: 1000 });
    expect(paused.ok).toBe(true);
    expect(h.store.getState().accumulatedMs).toBeCloseTo(1000, 6);
    expect(send(h.store, { type: 'RESUME' }).ok).toBe(true);
    h.advance(100);
    expect(h.store.getLiveElapsedMs()).toBeCloseTo(1100, 6);
  });

  it('enforces the idle panel-open matrix and makes RESET and EXIT symmetric anti-deadlock round swaps', () => {
    const h = setup(2);
    expect(send(h.store, { type: 'SET_RATE', rate: 4 }).ok).toBe(false);
    expect(send(h.store, { type: 'RESET' }).ok).toBe(false);
    expect(send(h.store, { type: 'EXIT' }).ok).toBe(false);
    expect(send(h.store, { type: 'START' }).ok).toBe(true);

    const oldSession = h.store.getState().sessionId;
    const terminations: string[] = [];
    const off = h.store.onSessionTerminated((ev) => terminations.push(`${ev.sessionId}:${ev.reason}`));
    h.advance(100);
    const reset = send(h.store, { type: 'RESET' });
    expect(reset.ok).toBe(true);
    if (reset.ok) {
      expect(reset.state.sessionId).not.toBe(oldSession);
      expect(reset.state.revision).toBe(0);
      expect(reset.state.status).toBe('idle');
      expect(reset.state.panelOpen).toBe(true);
      expect(reset.state.idleReason).toBe('reset');
      expect(reset.state.records).toHaveLength(0);
      expect(reset.state.rate).toBe(1);
    }
    expect(terminations).toEqual([`${oldSession}:reset`]);
    expect(h.store.hasLiveProgress()).toBe(false);

    expect(send(h.store, { type: 'SET_RATE', rate: 4 }).ok).toBe(false);
    expect(send(h.store, { type: 'RESET' }).ok).toBe(false);
    expect(send(h.store, { type: 'START' }).ok).toBe(true);
    h.advance(100);
    const exit = send(h.store, { type: 'EXIT' });
    expect(exit.ok).toBe(true);
    if (exit.ok) {
      expect(exit.state.status).toBe('idle');
      expect(exit.state.panelOpen).toBe(false);
      expect(exit.state.idleReason).toBe('initial');
      expect(exit.state.revision).toBe(0);
    }
    expect(terminations).toHaveLength(2);
    expect(terminations[1]).toContain(':exited');
    expect(send(h.store, { type: 'START' }).ok).toBe(true);
    off();
  });

  it('keeps completed rounds completed across lock and clear-cancel release, then permits reset after unlock', () => {
    const h = setup(1);
    expect(send(h.store, { type: 'START' }).ok).toBe(true);
    h.advance(100);
    const confirmed = send(h.store, { type: 'CONFIRM_STEP', targetStepIndex: 0 });
    expect(confirmed.ok).toBe(true);
    expect(h.store.getState().status).toBe('completed');

    h.store.setOperationLock('editing');
    expect(h.store.getState().status).toBe('completed');
    expect(h.store.getState().pauseReason).toBeNull();
    expect(h.store.getState().operationLock).toBe('editing');
    const locked = send(h.store, { type: 'RESET' });
    expect(locked.ok).toBe(false);
    if (!locked.ok) expect(locked.reason).toBe('operation_locked');

    h.store.setOperationLock('none', undefined, { fromClearCancel: true });
    expect(h.store.getState().status).toBe('completed');
    expect(h.store.getState().pauseReason).toBeNull();
    const reset = send(h.store, { type: 'RESET' });
    expect(reset.ok).toBe(true);
  });

  it('supports undo from completed as paused, blocks confirmation while paused, and resumes cleanly', () => {
    const h = setup(1);
    send(h.store, { type: 'START' });
    h.advance(100);
    send(h.store, { type: 'CONFIRM_STEP', targetStepIndex: 0 });
    expect(h.store.getState().status).toBe('completed');
    const undo = send(h.store, { type: 'UNDO_STEP', targetStepIndex: 0 });
    expect(undo.ok).toBe(true);
    if (undo.ok) {
      expect(undo.state.status).toBe('paused');
      expect(undo.state.pauseReason).toBe('undo_from_completed');
      expect(undo.state.records).toHaveLength(0);
    }
    const confirmWhilePaused = send(h.store, { type: 'CONFIRM_STEP', targetStepIndex: 0 });
    expect(confirmWhilePaused.ok).toBe(false);
    if (!confirmWhilePaused.ok) expect(confirmWhilePaused.reason).toBe('invalid_status');
    expect(send(h.store, { type: 'RESUME' }).ok).toBe(true);
    expect(send(h.store, { type: 'CONFIRM_STEP', targetStepIndex: 0 }).ok).toBe(true);
    expect(h.store.getState().status).toBe('completed');
  });

  it('validates generation, session, revision, current target and duplicate command ids in gate order', () => {
    const h = setup(2);
    const startCmd: SandboxPracticeCommand = { type: 'START', meta: meta(h.store) };
    const first = h.store.dispatch(startCmd);
    expect(first.ok).toBe(true);
    const duplicate = h.store.dispatch(startCmd);
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) expect(duplicate.reason).toBe('duplicate_command');

    const staleRevision = send(h.store, { type: 'PAUSE', reason: 'manual' }, { expectedRevision: 0 });
    expect(staleRevision.ok).toBe(false);
    if (!staleRevision.ok) expect(staleRevision.reason).toBe('stale_revision');
    const staleGeneration = send(h.store, { type: 'PAUSE', reason: 'manual' }, { expectedResultGeneration: 99 });
    expect(staleGeneration.ok).toBe(false);
    if (!staleGeneration.ok) expect(staleGeneration.reason).toBe('stale_generation');
    const staleSession = send(h.store, { type: 'PAUSE', reason: 'manual' }, { expectedSessionId: 'old' });
    expect(staleSession.ok).toBe(false);
    if (!staleSession.ok) expect(staleSession.reason).toBe('stale_session');

    h.advance(100);
    const wrongTarget = send(h.store, { type: 'CONFIRM_STEP', targetStepIndex: 1 });
    expect(wrongTarget.ok).toBe(false);
    if (!wrongTarget.ok) expect(wrongTarget.reason).toBe('target_mismatch');
  });

  it('bounds the successful-command idempotency ring to 256 entries', () => {
    const h = setup(1);
    send(h.store, { type: 'START' });
    const firstId = 'ring-first';
    const state0 = h.store.getState();
    const first: SandboxPracticeCommand = {
      type: 'SET_RATE',
      rate: 4,
      meta: {
        sourceId: 'main',
        clientKind: 'main',
        connectionEpoch: 0,
        commandId: firstId,
        expectedResultGeneration: 1,
        expectedSessionId: state0.sessionId,
        expectedRevision: state0.revision,
      },
    };
    expect(h.store.dispatch(first).ok).toBe(true);
    for (let i = 1; i < 300; i += 1) {
      expect(send(h.store, { type: 'SET_RATE', rate: i % 2 === 0 ? 4 : 1 }).ok).toBe(true);
    }
    const replayAfterEviction = send(h.store, { type: 'SET_RATE', rate: 12 }, { commandId: firstId });
    expect(replayAfterEviction.ok).toBe(true);
  });

  it('registers one remote epoch, enforces whitelist and visibility-based all-hidden pause', () => {
    const h = setup(2);
    send(h.store, { type: 'START' });
    const registration = h.store.registerRemoteClient('remote-a');
    expect(registration.ok).toBe(true);
    if (!registration.ok) return;
    const epoch = registration.connectionEpoch;
    expect(h.store.getState().activeRemoteConnectionEpoch).toBe(epoch);
    expect(h.store.getState().visibleClientCount).toBe(1);

    const forbidden = h.store.dispatch({ type: 'RESET', meta: remoteMeta(h.store, 'remote-a', epoch) });
    expect(forbidden.ok).toBe(false);
    if (!forbidden.ok) expect(forbidden.reason).toBe('forbidden_for_remote');
    const badPause = h.store.dispatch({ type: 'PAUSE', reason: 'preview_play', meta: remoteMeta(h.store, 'remote-a', epoch) });
    expect(badPause.ok).toBe(false);
    if (!badPause.ok) expect(badPause.reason).toBe('forbidden_for_remote');

    h.store.reportClientVisibility('remote-a', epoch, true);
    expect(h.store.getState().visibleClientCount).toBe(2);
    h.store.reportClientVisibility('main', 0, false);
    expect(h.store.getState().visibleClientCount).toBe(1);
    expect(h.store.getState().status).toBe('running');
    h.store.reportClientVisibility('remote-a', epoch, false);
    expect(h.store.getState().visibleClientCount).toBe(0);
    expect(h.store.getState().status).toBe('paused');
    expect(h.store.getState().pauseReason).toBe('all_views_hidden');

    const staleEpoch = h.store.dispatch({ type: 'RESUME', meta: remoteMeta(h.store, 'remote-a', epoch + 1) });
    expect(staleEpoch.ok).toBe(false);
    if (!staleEpoch.ok) expect(staleEpoch.reason).toBe('unauthorized_client');
    const resume = h.store.dispatch({ type: 'RESUME', meta: remoteMeta(h.store, 'remote-a', epoch) });
    expect(resume.ok).toBe(true);
  });

  it('revokes remote clients on reset and invalidation and never revives old progress', () => {
    const h = setup(2);
    send(h.store, { type: 'START' });
    const reg = h.store.registerRemoteClient('remote-a');
    if (!reg.ok) throw new Error('registration failed');
    const events: Array<{ sessionId: string; reason: string; epoch: number | null }> = [];
    h.store.onSessionTerminated((ev) => events.push({ sessionId: ev.sessionId, reason: ev.reason, epoch: ev.revokedConnectionEpoch }));
    h.advance(200);
    send(h.store, { type: 'CONFIRM_STEP', targetStepIndex: 0 });
    send(h.store, { type: 'RESET' });
    expect(events).toHaveLength(1);
    expect(events[0]!.epoch).toBe(reg.connectionEpoch);
    expect(h.store.getState().activeRemoteClientId).toBeNull();

    send(h.store, { type: 'START' });
    h.advance(100);
    h.store.syncPlan(h.plan, h.steps, { kind: 'plan_blocked', reason: 'stale' }, 'plan_stale');
    expect(h.store.getState().status).toBe('invalidated');
    expect(h.store.getState().records).toHaveLength(0);
    expect(h.store.hasLiveProgress()).toBe(false);
    h.store.syncPlan(h.plan, h.steps, evaluatePracticeEligibility(h.plan, h.steps));
    const revived = h.store.getState();
    expect(revived.status).toBe('idle');
    expect(revived.panelOpen).toBe(false);
    expect(revived.records).toHaveLength(0);
  });

  it('keeps approx-only practice eligible while suppressing exact deviation claims', () => {
    let now = 0;
    const store = createSandboxPracticeStore({ clock: { now: () => now } });
    const p = plan();
    const steps = makeSteps(2, { precision: 'approx' });
    const eligibility = evaluatePracticeEligibility(p, steps);
    expect(eligibility).toEqual({ kind: 'eligible', totalConfirmable: 2, hasApproxOnly: true });
    store.syncPlan(p, steps, eligibility);
    send(store, { type: 'START' });
    now = 100;
    const confirmed = send(store, { type: 'CONFIRM_STEP', targetStepIndex: 0 });
    expect(confirmed.ok).toBe(true);
    if (confirmed.ok && confirmed.affectedRecord) {
      expect(confirmed.affectedRecord.timePrecision).toBe('approx');
      expect(confirmed.affectedRecord.deltaTenth).toBeNull();
      expect(confirmed.affectedRecord.deviationKind).toBe('approx');
    }
  });

  it('reports live progress only after positive elapsed time or a valid record', () => {
    const h = setup(1);
    expect(h.store.hasLiveProgress()).toBe(false);
    send(h.store, { type: 'START' });
    expect(h.store.hasLiveProgress()).toBe(false);
    h.advance(1);
    expect(h.store.hasLiveProgress()).toBe(true);
    send(h.store, { type: 'RESET' });
    expect(h.store.hasLiveProgress()).toBe(false);
  });

  it('rejects non-zero epochs for main clients and unknown remote clients', () => {
    const h = setup(1);
    send(h.store, { type: 'START' });
    const kinds: SandboxPracticeClientKind[] = ['main', 'inline_mini'];
    for (const clientKind of kinds) {
      const bad = send(h.store, { type: 'PAUSE', reason: 'manual' }, { clientKind, connectionEpoch: 1 });
      expect(bad.ok).toBe(false);
      if (!bad.ok) expect(bad.reason).toBe('unauthorized_client');
    }
    const unknown = send(h.store, { type: 'PAUSE', reason: 'manual' }, { sourceId: 'ghost', clientKind: 'remote_window', connectionEpoch: 1 });
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.reason).toBe('unauthorized_client');
  });
});

describe('sandbox practice store remote concurrency contract', () => {
  it('lets only the first same-revision cross-client confirmation write and rejects the loser without marking the next step', () => {
    const h = setup(3);
    send(h.store, { type: 'START' });
    const reg = h.store.registerRemoteClient('remote-a');
    if (!reg.ok) throw new Error('registration failed');
    const revision = h.store.getState().revision;
    const mainCmd: SandboxPracticeCommand = {
      type: 'CONFIRM_STEP',
      targetStepIndex: 0,
      meta: meta(h.store, { commandId: 'race-main', expectedRevision: revision }),
    };
    const remoteCmd: SandboxPracticeCommand = {
      type: 'CONFIRM_STEP',
      targetStepIndex: 0,
      meta: meta(h.store, {
        sourceId: 'remote-a',
        clientKind: 'remote_window',
        connectionEpoch: reg.connectionEpoch,
        commandId: 'race-remote',
        expectedRevision: revision,
      }),
    };
    expect(h.store.dispatch(mainCmd).ok).toBe(true);
    const loser = h.store.dispatch(remoteCmd);
    expect(loser.ok).toBe(false);
    if (!loser.ok) expect(loser.reason).toBe('stale_revision');
    expect(h.store.getState().records.map((record) => record.stepIndex)).toEqual([0]);
    expect(h.store.getState().derived.currentStep?.stepIndex).toBe(1);
  });

  it('lets only one same-revision cross-client undo write take effect', () => {
    const h = setup(2);
    send(h.store, { type: 'START' });
    const reg = h.store.registerRemoteClient('remote-a');
    if (!reg.ok) throw new Error('registration failed');
    h.advance(100);
    expect(send(h.store, { type: 'CONFIRM_STEP', targetStepIndex: 0 }).ok).toBe(true);
    const revision = h.store.getState().revision;
    const mainUndo: SandboxPracticeCommand = {
      type: 'UNDO_LATEST',
      expectedStepIndex: 0,
      meta: meta(h.store, { commandId: 'undo-race-main', expectedRevision: revision }),
    };
    const remoteUndo: SandboxPracticeCommand = {
      type: 'UNDO_LATEST',
      expectedStepIndex: 0,
      meta: meta(h.store, {
        sourceId: 'remote-a',
        clientKind: 'remote_window',
        connectionEpoch: reg.connectionEpoch,
        commandId: 'undo-race-remote',
        expectedRevision: revision,
      }),
    };
    expect(h.store.dispatch(remoteUndo).ok).toBe(true);
    const loser = h.store.dispatch(mainUndo);
    expect(loser.ok).toBe(false);
    if (!loser.ok) expect(loser.reason).toBe('stale_revision');
    expect(h.store.getState().records).toHaveLength(0);
  });

  it('rejects every non-whitelisted remote write verb as forbidden before state-specific handling', () => {
    const h = setup(2);
    send(h.store, { type: 'START' });
    const reg = h.store.registerRemoteClient('remote-a');
    if (!reg.ok) throw new Error('registration failed');
    const commands: SandboxPracticeCommandInput[] = [
      { type: 'START' },
      { type: 'SET_RATE', rate: 4 },
      { type: 'UNDO_STEP', targetStepIndex: 0 },
      { type: 'RESET' },
      { type: 'EXIT' },
    ];
    for (const command of commands) {
      const result = h.store.dispatch({ ...command, meta: remoteMeta(h.store, 'remote-a', reg.connectionEpoch) } as SandboxPracticeCommand);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toBe('forbidden_for_remote');
    }
  });

  it('revokes the previous remote epoch when a replacement client registers', () => {
    const h = setup(1);
    send(h.store, { type: 'START' });
    const first = h.store.registerRemoteClient('remote-a');
    const second = h.store.registerRemoteClient('remote-b');
    if (!first.ok || !second.ok) throw new Error('registration failed');
    expect(second.connectionEpoch).toBeGreaterThan(first.connectionEpoch);
    const stale = h.store.dispatch({ type: 'PAUSE', reason: 'manual', meta: remoteMeta(h.store, 'remote-a', first.connectionEpoch) });
    expect(stale.ok).toBe(false);
    if (!stale.ok) expect(stale.reason).toBe('unauthorized_client');
    const current = h.store.dispatch({ type: 'PAUSE', reason: 'manual', meta: remoteMeta(h.store, 'remote-b', second.connectionEpoch) });
    expect(current.ok).toBe(true);
  });

  it('refuses registration after invalidation and rejects old-session writes as stale_session', () => {
    const h = setup(1);
    send(h.store, { type: 'START' });
    const oldSession = h.store.getState().sessionId;
    h.store.syncPlan(h.plan, h.steps, { kind: 'plan_blocked', reason: 'stale' }, 'plan_stale');
    const registration = h.store.registerRemoteClient('remote-late');
    expect(registration.ok).toBe(false);
    if (!registration.ok) expect(registration.reason).toBe('stale_session');
    const late = send(h.store, { type: 'PAUSE', reason: 'manual' }, { expectedSessionId: oldSession });
    expect(late.ok).toBe(false);
    if (!late.ok) expect(late.reason).toBe('stale_session');
  });

  it('pauses immediately when the last visible remote unregisters while main is hidden', () => {
    const h = setup(1);
    send(h.store, { type: 'START' });
    const reg = h.store.registerRemoteClient('remote-a');
    if (!reg.ok) throw new Error('registration failed');
    h.store.reportClientVisibility('remote-a', reg.connectionEpoch, true);
    h.store.reportClientVisibility('main', 0, false);
    expect(h.store.getState().status).toBe('running');
    h.store.unregisterRemoteClient('remote-a', reg.connectionEpoch);
    expect(h.store.getState().status).toBe('paused');
    expect(h.store.getState().pauseReason).toBe('all_views_hidden');
  });

  it('broadcasts host destruction and permanently invalidates the round', () => {
    const h = setup(1);
    send(h.store, { type: 'START' });
    const events: string[] = [];
    h.store.onSessionTerminated((ev) => events.push(`${ev.sessionId}:${ev.reason}`));
    h.store.destroy();
    expect(events).toEqual([`${h.store.getState().sessionId}:host_destroyed`]);
    expect(h.store.getState().status).toBe('invalidated');
    expect(h.store.getState().invalidationReason).toBe('host_destroyed');
    h.store.syncPlan(h.plan, h.steps, evaluatePracticeEligibility(h.plan, h.steps));
    expect(h.store.getState().status).toBe('invalidated');
  });
});

