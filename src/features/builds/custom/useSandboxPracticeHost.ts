import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type {
  SandboxPracticeCommand,
  SandboxPracticeCommandInput,
  SandboxPracticeCommandMeta,
  SandboxPracticeEligibility,
  SandboxPracticeOperationLock,
  SandboxPracticePauseReason,
  SandboxPracticeRate,
} from '../../../domain/sandboxPracticeContract';
import { evaluatePracticeEligibility } from '../../../domain/sandboxPracticeEngine';
import { deviationLongText } from '../../../domain/sandboxPracticeCopy';
import { createSandboxPracticeStore } from '../../../domain/sandboxPracticeStore';
import type { SandboxReadingBridge } from '../../../domain/sandboxTimelineContract';
import {
  leavesCurrentSandboxPlan,
  normalizeInAppTargetPath,
  performInAppForwardNavigate,
  registerInAppLeaveGuard,
  requestInAppLeave,
  type InAppLeaveOptions,
} from '../../../shared/utils/inAppLeaveGuard';

export type PracticeBlockedReason = Extract<SandboxPracticeEligibility, { readonly kind: 'plan_blocked' }>['reason'];
export type PracticeClearRequestKind = 'reset' | 'exit' | 'edit_param' | 'recompute' | 'leave';

export interface PracticeClearRequest {
  readonly kind: PracticeClearRequestKind;
  readonly apply: () => void;
  readonly triggerEl: HTMLElement | null;
  readonly onCancel?: () => void;
}

export interface UseSandboxPracticeHostInput {
  readonly bridge: SandboxReadingBridge | null;
  readonly hasPlanSurface: boolean;
  readonly blockedReason: PracticeBlockedReason | null;
  readonly editingPlan: boolean;
  readonly duelOpen: boolean;
}

function commandId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `practice-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function outerLock(editingPlan: boolean, duelOpen: boolean): SandboxPracticeOperationLock {
  if (duelOpen) return 'duel_modal';
  if (editingPlan) return 'editing';
  return 'none';
}

function durableActionTrigger(el: HTMLElement | null): HTMLElement | null {
  if (!el) return null;
  const pickerRoot = el.closest('.civpick');
  const pickerTrigger = pickerRoot?.querySelector('.cp-trigger');
  return pickerTrigger instanceof HTMLElement ? pickerTrigger : el;
}

export function useSandboxPracticeHost(input: UseSandboxPracticeHostInput) {
  const { bridge, hasPlanSurface, blockedReason, editingPlan, duelOpen } = input;
  const [store] = useState(() => createSandboxPracticeStore({ mainClientId: 'main' }));
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  const subscribeReading = useCallback(
    (onStoreChange: () => void) => {
      if (!bridge) return () => {};
      return bridge.subscribe(() => onStoreChange());
    },
    [bridge],
  );
  const getReadingSnapshot = useCallback(() => bridge?.getSnapshot() ?? null, [bridge]);
  const readingSnapshot = useSyncExternalStore(subscribeReading, getReadingSnapshot, () => null);
  const readingPlan = readingSnapshot?.plan ?? null;
  const orderedSteps = useMemo(() => (bridge && readingPlan ? bridge.getOrderedSteps() : []), [bridge, readingPlan]);
  const [announcement, setAnnouncement] = useState('');
  const [frameElapsed, setFrameElapsed] = useState({ revision: -1, tenth: 0 });
  const [clearRequest, setClearRequestState] = useState<PracticeClearRequest | null>(null);
  const clearRequestRef = useRef<PracticeClearRequest | null>(null);

  const setClearRequest = useCallback((request: PracticeClearRequest | null) => {
    clearRequestRef.current = request;
    setClearRequestState(request);
  }, []);

  const eligibility = useMemo<SandboxPracticeEligibility>(() => {
    if (!bridge || !hasPlanSurface) return { kind: 'no_plan' };
    if (blockedReason) return { kind: 'plan_blocked', reason: blockedReason };
    return evaluatePracticeEligibility(readingSnapshot?.plan ?? null, orderedSteps);
  }, [bridge, hasPlanSurface, blockedReason, readingSnapshot?.plan, orderedSteps]);

  useEffect(() => {
    const plan = bridge && hasPlanSurface ? (readingSnapshot?.plan ?? bridge.getSnapshot().plan) : null;
    store.syncPlan(plan, orderedSteps, eligibility);
  }, [bridge, hasPlanSurface, readingSnapshot?.plan, orderedSteps, eligibility, store]);

  const makeMeta = useCallback((): SandboxPracticeCommandMeta => {
    const current = store.getState();
    return {
      sourceId: 'main',
      clientKind: 'main',
      connectionEpoch: 0,
      commandId: commandId(),
      expectedResultGeneration: current.plan?.resultGeneration ?? -1,
      expectedSessionId: current.sessionId,
      expectedRevision: current.revision,
    };
  }, [store]);

  const dispatchSimple = useCallback(
    (command: SandboxPracticeCommandInput) => store.dispatch({ ...command, meta: makeMeta() } as SandboxPracticeCommand),
    [store, makeMeta],
  );

  const pauseWithReason = useCallback(
    (reason: SandboxPracticePauseReason, freezeAccumulatedMs?: number) => dispatchSimple({ type: 'PAUSE', reason, freezeAccumulatedMs }),
    [dispatchSimple],
  );

  const startPractice = useCallback(() => {
    if (!bridge) return false;
    bridge.pausePreview('external_practice');
    bridge.setActiveTab('steps');
    const result = dispatchSimple({ type: 'START' });
    if (result.ok) {
      setAnnouncement('跟练已开始。完成后手动确认每一步。');
      requestAnimationFrame(() => document.getElementById('sbx-practice-heading')?.focus({ preventScroll: true }));
    }
    return result.ok;
  }, [bridge, dispatchSimple]);

  const confirmStep = useCallback(
    (stepIndex: number) => {
      const result = dispatchSimple({ type: 'CONFIRM_STEP', targetStepIndex: stepIndex });
      if (!result.ok) {
        setAnnouncement('状态已变化，请按当前步骤重新确认。');
        return result;
      }
      const record = result.affectedRecord;
      if (record) {
        const base = `已确认第 ${record.displayStepNo} 步，${deviationLongText(record)}。`;
        if (result.state.status === 'completed') {
          setAnnouncement(`${base}本轮已完成。`);
          requestAnimationFrame(() => document.getElementById('sbx-practice-heading')?.focus({ preventScroll: true }));
        } else {
          const next = result.state.derived.currentStep;
          setAnnouncement(next ? `${base}下一项为第 ${next.displayStepNo} 步。` : base);
        }
      }
      return result;
    },
    [dispatchSimple],
  );

  const undoLatest = useCallback(() => {
    const latest = store.getState().derived.latestRecord;
    if (!latest) return null;
    const result = dispatchSimple({ type: 'UNDO_LATEST', expectedStepIndex: latest.stepIndex });
    if (result.ok) {
      const current = result.state.derived.currentStep;
      setAnnouncement(
        result.state.pauseReason === 'undo_from_completed'
          ? `已撤销第 ${latest.displayStepNo} 步。继续后才能补记。`
          : `已撤销第 ${latest.displayStepNo} 步。当前第 ${current?.displayStepNo ?? latest.displayStepNo} 步。`,
      );
      if (result.state.records.length === 0) {
        requestAnimationFrame(() => document.getElementById('sbx-practice-heading')?.focus({ preventScroll: true }));
      }
    }
    return result;
  }, [dispatchSimple, store]);

  const undoStep = useCallback(
    (stepIndex: number) => {
      const existing = store.getState().derived.recordByStepIndex[stepIndex];
      const result = dispatchSimple({ type: 'UNDO_STEP', targetStepIndex: stepIndex });
      if (result.ok && existing) {
        const current = result.state.derived.currentStep;
        setAnnouncement(
          result.state.pauseReason === 'undo_from_completed'
            ? `已撤销第 ${existing.displayStepNo} 步。继续后才能补记。`
            : `已撤销第 ${existing.displayStepNo} 步。当前第 ${current?.displayStepNo ?? existing.displayStepNo} 步。`,
        );
        requestAnimationFrame(() => {
          document.querySelector<HTMLElement>(`[data-step="${stepIndex}"] .tl-step`)?.focus({ preventScroll: true });
        });
      }
      return result;
    },
    [dispatchSimple, store],
  );

  const pausePractice = useCallback(() => {
    const result = pauseWithReason('manual');
    if (result.ok) setAnnouncement('已暂停。继续后才能确认。');
    return result;
  }, [pauseWithReason]);

  const resumePractice = useCallback(() => {
    bridge?.pausePreview('external_practice');
    bridge?.setActiveTab('steps');
    const result = dispatchSimple({ type: 'RESUME' });
    if (result.ok) setAnnouncement('已继续跟练。');
    return result;
  }, [bridge, dispatchSimple]);

  const setRate = useCallback(
    (rate: SandboxPracticeRate) => {
      const result = dispatchSimple({ type: 'SET_RATE', rate });
      if (result.ok) setAnnouncement(`计时倍速已设为 ${rate} 倍。`);
      return result;
    },
    [dispatchSimple],
  );

  const openClearRequest = useCallback(
    (kind: PracticeClearRequestKind, triggerEl: HTMLElement | null, apply: () => void, onCancel?: () => void) => {
      store.setOperationLock('clear_confirm');
      setClearRequest({ kind, apply, triggerEl: durableActionTrigger(triggerEl), onCancel });
    },
    [setClearRequest, store],
  );

  const guardDestructiveAction = useCallback(
    (kind: PracticeClearRequestKind, triggerEl: HTMLElement | null, apply: () => void, onCancel?: () => void): boolean => {
      if (clearRequestRef.current) return true;
      if (!store.hasLiveProgress()) {
        apply();
        return false;
      }
      openClearRequest(kind, triggerEl, apply, onCancel);
      return true;
    },
    [openClearRequest, store],
  );

  const finishResetRound = useCallback(() => {
    const result = dispatchSimple({ type: 'RESET' });
    if (result.ok) {
      setAnnouncement('已重置。开始后从 0:00、1× 重新计时。');
      requestAnimationFrame(() => document.getElementById('sbx-practice-heading')?.focus({ preventScroll: true }));
    }
  }, [dispatchSimple]);

  const finishExitRound = useCallback(
    (preferredFocusEl?: HTMLElement | null) => {
      const result = dispatchSimple({ type: 'EXIT' });
      if (result.ok) {
        setAnnouncement('已退出跟练，记录已清空。');
        requestAnimationFrame(() => {
          const target = preferredFocusEl?.isConnected
            ? preferredFocusEl
            : (document.querySelector<HTMLElement>('[data-testid="sbx-return-plan-btn"]') ??
              document.querySelector<HTMLElement>('[data-testid="sbx-edit-regenerate-btn"]') ??
              document.querySelector<HTMLElement>('[data-testid="sbx-practice-start"]'));
          target?.focus({ preventScroll: true });
        });
      }
    },
    [dispatchSimple],
  );

  const requestReset = useCallback(
    (triggerEl: HTMLElement | null) => {
      if (!store.hasLiveProgress()) finishResetRound();
      else openClearRequest('reset', triggerEl, () => {});
    },
    [finishResetRound, openClearRequest, store],
  );

  const requestExit = useCallback(
    (triggerEl: HTMLElement | null) => {
      if (!store.hasLiveProgress()) finishExitRound();
      else openClearRequest('exit', triggerEl, () => {});
    },
    [finishExitRound, openClearRequest, store],
  );

  const cancelClearRequest = useCallback(() => {
    const request = clearRequestRef.current;
    if (!request) return;
    setClearRequest(null);
    const nextOuterLock = outerLock(editingPlan, duelOpen);
    store.setOperationLock(nextOuterLock, undefined, { fromClearCancel: true });
    const after = store.getState();
    setAnnouncement(after.status === 'completed' || nextOuterLock !== 'none' ? '已取消，保留本轮记录。' : '已取消，保留本轮记录。请手动继续。');
    request.onCancel?.();
    requestAnimationFrame(() => {
      if (request.triggerEl?.isConnected) request.triggerEl.focus({ preventScroll: true });
    });
  }, [duelOpen, editingPlan, setClearRequest, store]);

  const confirmClearRequest = useCallback(() => {
    const request = clearRequestRef.current;
    if (!request) return;
    setClearRequest(null);
    store.setOperationLock('none');
    if (request.kind === 'reset') finishResetRound();
    else finishExitRound(request.kind === 'edit_param' || request.kind === 'recompute' ? request.triggerEl : null);
    request.apply();
  }, [finishExitRound, finishResetRound, setClearRequest, store]);

  useEffect(() => {
    const desired = clearRequest ? 'clear_confirm' : outerLock(editingPlan, duelOpen);
    store.setOperationLock(desired);
  }, [clearRequest, duelOpen, editingPlan, store]);

  useEffect(() => {
    if (!bridge) return;
    return bridge.onInteractionEvent((ev) => {
      if (ev.type === 'preview_play') pauseWithReason('preview_play');
      else if (ev.type === 'open_duel_modal') store.setOperationLock('duel_modal');
      else if (ev.type === 'enter_edit') store.setOperationLock('editing');
    });
  }, [bridge, pauseWithReason, store]);

  useEffect(() => {
    if (state.status !== 'running') return;
    let rafId = 0;
    const tick = () => {
      const tenth = store.getLiveElapsedTenth();
      setFrameElapsed((prev) => (prev.revision === state.revision && prev.tenth === tenth ? prev : { revision: state.revision, tenth }));
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [state.status, state.revision, store]);
  const liveElapsedTenth = state.status === 'running' && frameElapsed.revision === state.revision ? frameElapsed.tenth : state.settledElapsedTenth;

  useEffect(() => {
    const report = () => store.reportClientVisibility('main', 0, document.visibilityState === 'visible');
    const pageHide = () => store.destroy();
    document.addEventListener('visibilitychange', report);
    window.addEventListener('pagehide', pageHide);
    report();
    return () => {
      document.removeEventListener('visibilitychange', report);
      window.removeEventListener('pagehide', pageHide);
      store.destroy();
    };
  }, [store]);

  useEffect(() => {
    if (state.status !== 'running') return;
    let armed = document.visibilityState === 'visible';
    let lastWallMs = performance.now();
    let lastTrustedAccumulatedMs = store.getLiveElapsedMs(lastWallMs);
    const resetBaseline = () => {
      lastWallMs = performance.now();
      lastTrustedAccumulatedMs = store.getLiveElapsedMs(lastWallMs);
    };
    const onVisibility = () => {
      armed = document.visibilityState === 'visible';
      resetBaseline();
    };
    const tick = () => {
      if (!armed) return;
      const now = performance.now();
      const gap = now - lastWallMs;
      if (gap > 4000) {
        pauseWithReason('continuity_lost', lastTrustedAccumulatedMs);
        return;
      }
      lastWallMs = now;
      lastTrustedAccumulatedMs = store.getLiveElapsedMs(now);
    };
    document.addEventListener('visibilitychange', onVisibility);
    const intervalId = window.setInterval(tick, 250);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(intervalId);
    };
  }, [pauseWithReason, state.revision, state.status, store]);

  const guardRef = useRef(guardDestructiveAction);
  useEffect(() => {
    guardRef.current = guardDestructiveAction;
  }, [guardDestructiveAction]);

  useEffect(
    () =>
      registerInAppLeaveGuard((targetPath, proceed, options?: InAppLeaveOptions) => {
        if (!leavesCurrentSandboxPlan(targetPath) || !store.hasLiveProgress()) return false;
        return guardRef.current('leave', options?.triggerEl ?? null, proceed, options?.onCancel);
      }),
    [store],
  );

  useEffect(() => {
    const onClickCapture = (event: MouseEvent) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest<HTMLAnchorElement>('a[href]');
      if (!anchor || anchor.closest('[data-inapp-leave-managed="true"]')) return;
      if (anchor.target === '_blank' || anchor.hasAttribute('download')) return;
      const targetPath = normalizeInAppTargetPath(anchor.getAttribute('href') ?? anchor.href);
      if (!targetPath || !leavesCurrentSandboxPlan(targetPath) || !store.hasLiveProgress()) return;
      event.preventDefault();
      event.stopPropagation();
      guardRef.current('leave', anchor, () => performInAppForwardNavigate(targetPath));
    };
    document.addEventListener('click', onClickCapture, true);
    return () => document.removeEventListener('click', onClickCapture, true);
  }, [store]);

  const revealCurrent = useCallback(() => {
    const current = store.getState().derived.currentStep;
    if (current) bridge?.revealStepRowWithoutSelecting(current.stepIndex);
  }, [bridge, store]);

  return {
    store,
    state,
    orderedSteps,
    readingSnapshot,
    liveElapsedTenth,
    announcement,
    clearRequest,
    overlayOpen: clearRequest !== null || duelOpen,
    startPractice,
    confirmStep,
    undoStep,
    undoLatest,
    pausePractice,
    resumePractice,
    setRate,
    requestReset,
    requestExit,
    revealCurrent,
    guardDestructiveAction,
    cancelClearRequest,
    confirmClearRequest,
    requestInAppLeave,
  };
}
