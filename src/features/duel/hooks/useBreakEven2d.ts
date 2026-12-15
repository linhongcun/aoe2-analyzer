/**
 * issue 2153：盈亏平衡 2D 复核的独立懒加载 Worker 调度 Hook。
 * 只做后台串行派单、单调序号防竞态、取消/超时/重试与同签恢复；主线程绝不静态引入 2D 引擎。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BREAK_EVEN_2D_MAX_PROBE_RUNS,
  BREAK_EVEN_2D_PROBE_TIMEOUT_MS,
  classifySim2dSummaryToSample,
  evaluateBreakEven2dEligibility,
  planNextProbeCandidate,
  type BreakEven2dEligibilityResult,
  type BreakEven2dProbeDirection,
  type BreakEven2dRowError,
  type BreakEven2dRowSource,
  type BreakEven2dSample,
  type BreakEven2dTaskPhase,
} from '../../../domain/breakEven2d';
import type { BreakEvenResult } from '../../../domain/breakEven';
import { checkSim2dEligibility } from '../../../domain/sim2d/eligibility';
import { createSim2dClient } from '../../../domain/sim2d/workerClient';
import type { Sim2dClient, Sim2dClientHandle, Sim2dInput, Sim2dOutcome } from '../../../domain/sim2d/types';

export interface UseBreakEven2dParams {
  readonly activeSig: string | null;
  readonly currentSig: string;
  readonly quick: BreakEvenResult | null;
  readonly buildInput: (n: number) => Sim2dInput;
  readonly clientFactory?: () => Sim2dClient;
}

interface BreakEven2dControllerState {
  readonly sig: string;
  readonly samples: ReadonlyMap<number, BreakEven2dSample>;
  readonly errors: ReadonlyMap<number, BreakEven2dRowError>;
  readonly taskPhase: BreakEven2dTaskPhase;
}

export interface UseBreakEven2dResult {
  readonly sig: string | null;
  readonly stale: boolean;
  readonly eligibility: BreakEven2dEligibilityResult;
  readonly samples: ReadonlyMap<number, BreakEven2dSample>;
  readonly errors: ReadonlyMap<number, BreakEven2dRowError>;
  readonly taskPhase: BreakEven2dTaskPhase;
  readonly startProbe: (direction: BreakEven2dProbeDirection) => void;
  readonly cancelTask: () => void;
  readonly retryTask: () => void;
  readonly retryRow: (n: number) => void;
}

const emptyEligibility: BreakEven2dEligibilityResult = { tableFallback: null, autoEligibleNs: [], staticRows: new Map() };
const idlePhase: BreakEven2dTaskPhase = { status: 'idle' };
const freshState = (sig: string): BreakEven2dControllerState => ({ sig, samples: new Map(), errors: new Map(), taskPhase: idlePhase });
const running = (phase: BreakEven2dTaskPhase): phase is Extract<BreakEven2dTaskPhase, { status: 'auto-running' | 'probing' }> =>
  phase.status === 'auto-running' || phase.status === 'probing';

type RunOneResult =
  | { readonly type: 'ok'; readonly sample: BreakEven2dSample }
  | { readonly type: 'error'; readonly error: BreakEven2dRowError }
  | { readonly type: 'cancelled' };

/** 独立后台 2D 复核控制器；activeSig 与 currentSig 分离时立即取消但保留已完成样本。 */
export function useBreakEven2d(params: UseBreakEven2dParams): UseBreakEven2dResult {
  const { activeSig, currentSig, quick, buildInput, clientFactory } = params;
  const clientRef = useRef<Sim2dClient | null>(null);
  const activeHandleRef = useRef<Sim2dClientHandle<Sim2dOutcome> | null>(null);
  const runSeqRef = useRef(0);
  const probeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastProbeDirectionRef = useRef<BreakEven2dProbeDirection | null>(null);
  const [state, setState] = useState<BreakEven2dControllerState | null>(() => (activeSig ? freshState(activeSig) : null));
  const stateRef = useRef<BreakEven2dControllerState | null>(state);
  const configRef = useRef({ activeSig, currentSig, quick, buildInput, eligibility: emptyEligibility });

  const eligibility = useMemo<BreakEven2dEligibilityResult>(() => {
    if (!activeSig || !quick) return emptyEligibility;
    return evaluateBreakEven2dEligibility({ quick, buildInput });
  }, [activeSig, quick, buildInput]);
  if (activeSig && state?.sig !== activeSig) setState(freshState(activeSig));

  const commitState = useCallback((update: (prev: BreakEven2dControllerState) => BreakEven2dControllerState) => {
    const prev = stateRef.current;
    if (!prev) return;
    const next = update(prev);
    if (next === prev) return;
    stateRef.current = next;
    setState(next);
  }, []);

  useEffect(() => {
    configRef.current = { activeSig, currentSig, quick, buildInput, eligibility };
  }, [activeSig, currentSig, quick, buildInput, eligibility]);

  useEffect(() => {
    if (stateRef.current?.sig !== state?.sig) stateRef.current = state;
  }, [state]);

  const clearProbeTimer = useCallback(() => {
    if (probeTimerRef.current !== null) {
      clearTimeout(probeTimerRef.current);
      probeTimerRef.current = null;
    }
  }, []);

  const getClient = useCallback(() => {
    if (!clientRef.current) clientRef.current = clientFactory ? clientFactory() : createSim2dClient();
    return clientRef.current;
  }, [clientFactory]);

  const cancelActiveHandle = useCallback(() => {
    activeHandleRef.current?.cancel();
    activeHandleRef.current = null;
  }, []);

  const runOne = useCallback(
    async (n: number, source: BreakEven2dRowSource, seq: number): Promise<RunOneResult> => {
      const inputBase = configRef.current.buildInput(n);
      const precheck = checkSim2dEligibility(inputBase);
      if (precheck) {
        return { type: 'error', error: { kind: 'error', n, errorKind: 'runtime', message: precheck.message, source } };
      }
      const input: Sim2dInput = {
        a: inputBase.a,
        b: inputBase.b,
        ...(inputBase.buildings ? { buildings: inputBase.buildings } : {}),
        options: { ...(inputBase.options ?? {}), recordReplay: false },
      };
      let handle: Sim2dClientHandle<Sim2dOutcome>;
      try {
        handle = getClient().run(input);
      } catch (error) {
        return { type: 'error', error: { kind: 'error', n, errorKind: 'runtime', message: error instanceof Error ? error.message : String(error), source } };
      }
      activeHandleRef.current = handle;
      const res = await handle.promise;
      if (activeHandleRef.current === handle) activeHandleRef.current = null;
      if (runSeqRef.current !== seq || res.status === 'cancelled') return { type: 'cancelled' };
      if (res.status === 'error') {
        return { type: 'error', error: { kind: 'error', n, errorKind: res.errorKind ?? 'runtime', message: res.message, source } };
      }
      if (res.data.status === 'fallback') {
        return { type: 'error', error: { kind: 'error', n, errorKind: 'runtime', message: res.data.message, source } };
      }
      const sample = classifySim2dSummaryToSample(n, res.data.summary, source);
      commitState((prev) => {
        const samples = new Map(prev.samples);
        samples.set(n, sample);
        const errors = new Map(prev.errors);
        errors.delete(n);
        return { ...prev, samples, errors };
      });
      return { type: 'ok', sample };
    },
    [commitState, getClient],
  );

  const finishIfCurrent = useCallback(
    (seq: number, phase: BreakEven2dTaskPhase) => {
      if (runSeqRef.current !== seq) return;
      clearProbeTimer();
      commitState((prev) => ({ ...prev, taskPhase: phase }));
    },
    [clearProbeTimer, commitState],
  );

  const recordError = useCallback(
    (error: BreakEven2dRowError, phase: BreakEven2dTaskPhase) => {
      commitState((prev) => {
        const errors = new Map(prev.errors);
        errors.set(error.n, error);
        return { ...prev, errors, taskPhase: phase };
      });
    },
    [commitState],
  );

  const runAuto = useCallback(async () => {
    const cfg = configRef.current;
    const current = stateRef.current;
    if (!cfg.activeSig || cfg.activeSig !== cfg.currentSig || !cfg.quick || cfg.eligibility.tableFallback || cfg.quick.interrupted || !current) return;
    if (running(current.taskPhase)) return;
    const eligible = cfg.eligibility.autoEligibleNs;
    const seq = ++runSeqRef.current;
    clearProbeTimer();
    const completedCount = () => eligible.filter((n) => stateRef.current?.samples.has(n)).length;
    commitState((prev) => ({ ...prev, taskPhase: { status: 'auto-running', completed: completedCount(), total: eligible.length, currentN: null } }));
    for (const n of eligible) {
      if (runSeqRef.current !== seq) return;
      if (stateRef.current?.samples.has(n)) continue;
      commitState((prev) => ({
        ...prev,
        taskPhase: { status: 'auto-running', completed: completedCount(), total: eligible.length, currentN: n },
      }));
      const result = await runOne(n, 'estimate', seq);
      if (result.type === 'cancelled') return;
      if (result.type === 'error') {
        recordError(result.error, { status: 'error', mode: 'auto', error: result.error });
        return;
      }
    }
    finishIfCurrent(seq, { status: 'done', mode: 'auto', probeRunsUsed: 0 });
  }, [clearProbeTimer, commitState, finishIfCurrent, recordError, runOne]);

  const runProbe = useCallback(
    async (seq: number, direction: BreakEven2dProbeDirection, anchor: number | null) => {
      let attempted = 0;
      let completed = 0;
      for (let guard = 0; guard < 160; guard++) {
        if (runSeqRef.current !== seq) return;
        const samples = stateRef.current?.samples ?? new Map<number, BreakEven2dSample>();
        const next = planNextProbeCandidate({ samples, direction, anchor });
        if (!next || (attempted >= BREAK_EVEN_2D_MAX_PROBE_RUNS && next.role === 'ref')) {
          finishIfCurrent(seq, { status: 'done', mode: 'probe', probeRunsUsed: attempted });
          return;
        }
        if (attempted >= BREAK_EVEN_2D_MAX_PROBE_RUNS) {
          finishIfCurrent(seq, { status: 'limit-runs', direction, budget: BREAK_EVEN_2D_MAX_PROBE_RUNS });
          return;
        }
        attempted++;
        commitState((prev) => ({
          ...prev,
          taskPhase: { status: 'probing', direction, completed, budget: BREAK_EVEN_2D_MAX_PROBE_RUNS, currentN: next.n },
        }));
        const result = await runOne(next.n, 'probe', seq);
        if (result.type === 'cancelled') return;
        if (result.type === 'error') {
          clearProbeTimer();
          recordError(result.error, { status: 'error', mode: 'probe', direction, error: result.error });
          return;
        }
        completed++;
        commitState((prev) => ({
          ...prev,
          taskPhase: { status: 'probing', direction, completed, budget: BREAK_EVEN_2D_MAX_PROBE_RUNS, currentN: next.n },
        }));
      }
      finishIfCurrent(seq, { status: 'limit-runs', direction, budget: BREAK_EVEN_2D_MAX_PROBE_RUNS });
    },
    [clearProbeTimer, commitState, finishIfCurrent, recordError, runOne],
  );

  const startProbe = useCallback(
    (direction: BreakEven2dProbeDirection) => {
      const cfg = configRef.current;
      const current = stateRef.current;
      if (!cfg.activeSig || cfg.activeSig !== cfg.currentSig || !current || running(current.taskPhase)) return;
      const eligible = cfg.eligibility.autoEligibleNs;
      const anchor = direction === 'up' ? Math.max(...eligible) : direction === 'down' ? Math.min(...eligible) : null;
      if ((direction === 'up' || direction === 'down') && !Number.isFinite(anchor)) return;
      const seq = ++runSeqRef.current;
      lastProbeDirectionRef.current = direction;
      cancelActiveHandle();
      clearProbeTimer();
      probeTimerRef.current = setTimeout(() => {
        if (runSeqRef.current !== seq) return;
        runSeqRef.current++;
        cancelActiveHandle();
        commitState((prev) => ({ ...prev, taskPhase: { status: 'limit-timeout', direction, timeoutMs: BREAK_EVEN_2D_PROBE_TIMEOUT_MS } }));
      }, BREAK_EVEN_2D_PROBE_TIMEOUT_MS);
      commitState((prev) => ({
        ...prev,
        taskPhase: { status: 'probing', direction, completed: 0, budget: BREAK_EVEN_2D_MAX_PROBE_RUNS, currentN: null },
      }));
      void runProbe(seq, direction, anchor);
    },
    [cancelActiveHandle, clearProbeTimer, commitState, runProbe],
  );

  const cancelTask = useCallback(() => {
    const current = stateRef.current;
    if (!current || !running(current.taskPhase)) return;
    const phase = current.taskPhase;
    runSeqRef.current++;
    clearProbeTimer();
    cancelActiveHandle();
    commitState((prev) => ({
      ...prev,
      taskPhase: phase.status === 'probing' ? { status: 'cancelled', mode: 'probe', direction: phase.direction } : { status: 'cancelled', mode: 'auto' },
    }));
  }, [cancelActiveHandle, clearProbeTimer, commitState]);

  const retryTask = useCallback(() => {
    const phase = stateRef.current?.taskPhase;
    if (!phase || running(phase)) return;
    if ((phase.status === 'error' || phase.status === 'cancelled') && phase.mode === 'auto') {
      void runAuto();
      return;
    }
    const direction =
      phase.status === 'limit-runs' || phase.status === 'limit-timeout'
        ? phase.direction
        : (phase.status === 'cancelled' || phase.status === 'error') && phase.mode === 'probe'
          ? phase.direction
          : null;
    if (direction) startProbe(direction);
    else if ((phase.status === 'cancelled' || phase.status === 'error') && phase.mode === 'auto') void runAuto();
  }, [runAuto, startProbe]);

  const retryRow = useCallback(
    (n: number) => {
      const error = stateRef.current?.errors.get(n);
      if (!error) return;
      if (error.source === 'estimate') void runAuto();
      else startProbe(lastProbeDirectionRef.current ?? 'from-cap');
    },
    [runAuto, startProbe],
  );

  useEffect(() => {
    const runSeq = runSeqRef;
    return () => {
      runSeq.current++;
      clearProbeTimer();
      cancelActiveHandle();
      clientRef.current?.dispose();
      clientRef.current = null;
    };
  }, [cancelActiveHandle, clearProbeTimer]);

  useEffect(() => {
    if (!activeSig || activeSig !== currentSig) return;
    const boundSig = activeSig;
    const runSeq = runSeqRef;
    return () => {
      runSeq.current++;
      clearProbeTimer();
      cancelActiveHandle();
      commitState((prev) => {
        if (prev.sig !== boundSig || !running(prev.taskPhase)) return prev;
        return {
          ...prev,
          taskPhase:
            prev.taskPhase.status === 'probing'
              ? { status: 'cancelled', mode: 'probe', direction: prev.taskPhase.direction }
              : { status: 'cancelled', mode: 'auto' },
        };
      });
    };
  }, [activeSig, currentSig, cancelActiveHandle, clearProbeTimer, commitState]);

  useEffect(() => {
    if (!activeSig || activeSig !== currentSig || !quick || eligibility.tableFallback || quick.interrupted) return;
    if (state?.sig !== activeSig || state.taskPhase.status !== 'idle') return;
    const timer = setTimeout(() => void runAuto(), 0);
    return () => clearTimeout(timer);
  }, [activeSig, currentSig, quick, eligibility, state, runAuto]);

  const activeState = activeSig && state?.sig === activeSig ? state : null;
  return {
    sig: activeState?.sig ?? null,
    stale: activeSig !== null && activeSig !== currentSig,
    eligibility,
    samples: activeState?.samples ?? new Map(),
    errors: activeState?.errors ?? new Map(),
    taskPhase: activeState?.taskPhase ?? idlePhase,
    startProbe,
    cancelTask,
    retryTask,
    retryRow,
  };
}

export { useBreakEvenStageScrollFocus } from './useBreakEvenStageScrollFocus';
