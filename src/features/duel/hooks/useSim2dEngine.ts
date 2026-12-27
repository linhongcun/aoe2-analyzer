/**
 * issue 2016：#/duel 专属 2D Web Worker 异步调度、配套快照承接（P1-1）、防竞态与多局均值参照 Hook。
 * 严禁在 useEffect 内同步调用 setState；所有签名切换自动派生，cleanup 仅 cancel/clearTimeout。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  checkSim2dEligibility,
  createSim2dClient,
  SIM2D_DEFAULT_SEED,
  type Sim2dBatchInput,
  type Sim2dBatchOutcome,
  type Sim2dBatchSummary,
  type Sim2dClient,
  type Sim2dClientHandle,
  type Sim2dFallback,
  type Sim2dInput,
  type Sim2dOutcome,
} from '../../../domain/sim2d/client';
import { DUEL_SIM2D_BATCH_RUNS } from '../logic/sim2dAdapter';

const PENDING_OVERLAY_MS = 120;

export interface Sim2dCommittedSnapshot<TMeta> {
  readonly sig: string;
  readonly modeKey: string;
  readonly meta: TMeta;
  readonly outcome: Extract<Sim2dOutcome, { status: 'ok' }>;
}

export interface UseSim2dRunInput<TMeta> {
  readonly enabled: boolean;
  readonly configSig: string;
  readonly modeKey: string;
  readonly meta: TMeta | null;
  readonly simInput: Sim2dInput | null;
  readonly preloadedSnap?: Sim2dCommittedSnapshot<TMeta> | null;
}

export interface UseSim2dRunState<TMeta> {
  /** 当前 configSig 已定型的配套快照 */
  readonly fresh: Sim2dCommittedSnapshot<TMeta> | null;
  /** 同 modeKey 上一次定型快照（仅 enabled && !fresh && last.modeKey === modeKey 时返回） */
  readonly carryover: Sim2dCommittedSnapshot<TMeta> | null;
  /** 0ms 同步准入预检命中的降级信息 */
  readonly eligibilityFallback: Sim2dFallback | null;
  /** Worker 异常回落文案 */
  readonly workerError: string | null;
  /** Worker 异常类型（timeout / runtime） */
  readonly workerErrorKind: 'timeout' | 'runtime' | null;
  /** 仅单次推演耗时 > 120ms 为 true */
  readonly showPendingOverlay: boolean;
  /** 事件驱动清错并在当前 URL 原地重建 2D 推演 */
  readonly retry: () => void;
}

/** 单局 2D 推演 Hook：同步预检短路、单调 runId 防竞态、120ms 防抖遮罩、同模式配套快照承接与雷达预载槽复用。 */
export function useSim2dRun<TMeta>({ enabled, configSig, modeKey, meta, simInput, preloadedSnap = null }: UseSim2dRunInput<TMeta>): UseSim2dRunState<TMeta> {
  const clientRef = useRef<Sim2dClient | null>(null);
  const runSeqRef = useRef(0);

  const eligibilityFallback = useMemo<Sim2dFallback | null>(() => {
    if (!enabled || !simInput) return null;
    return checkSim2dEligibility(simInput);
  }, [enabled, simInput]);

  const [lastSnapshot, setLastSnapshot] = useState<Sim2dCommittedSnapshot<TMeta> | null>(null);
  const [errorState, setErrorState] = useState<{ sig: string; message: string; kind: 'timeout' | 'runtime' } | null>(null);
  const [pendingSig, setPendingSig] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);

  const retry = useCallback(() => {
    setErrorState(null);
    setPendingSig(null);
    setRetryNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    return () => {
      clientRef.current?.dispose();
      clientRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!enabled || !simInput || !meta || eligibilityFallback) {
      runSeqRef.current++;
      clientRef.current?.cancelActive();
      return;
    }

    if (preloadedSnap && preloadedSnap.sig === configSig && preloadedSnap.modeKey === modeKey) {
      runSeqRef.current++;
      clientRef.current?.cancelActive();
      queueMicrotask(() => {
        setErrorState(null);
        setPendingSig((prev) => (prev === configSig ? null : prev));
        setLastSnapshot(preloadedSnap);
      });
      return;
    }

    const reqId = ++runSeqRef.current;
    if (!clientRef.current) {
      clientRef.current = createSim2dClient();
    }
    const client = clientRef.current;
    const handle = client.run(simInput);
    const timer = setTimeout(() => {
      if (runSeqRef.current === reqId) {
        setPendingSig(configSig);
      }
    }, PENDING_OVERLAY_MS);

    void handle.promise.then((res) => {
      clearTimeout(timer);
      if (runSeqRef.current !== reqId) return;
      setPendingSig((prev) => (prev === configSig ? null : prev));
      if (res.status === 'cancelled') return;
      if (res.status === 'error') {
        setErrorState({ sig: configSig, message: res.message, kind: res.errorKind ?? 'runtime' });
        return;
      }
      if (res.data.status === 'fallback') {
        setErrorState({ sig: configSig, message: res.data.message, kind: 'runtime' });
        return;
      }
      setErrorState(null);
      setLastSnapshot({ sig: configSig, modeKey, meta, outcome: res.data });
    });

    return () => {
      clearTimeout(timer);
      handle.cancel();
    };
  }, [enabled, configSig, modeKey, meta, simInput, eligibilityFallback, retryNonce, preloadedSnap]);

  const preloadedMatch = enabled && !eligibilityFallback && preloadedSnap?.sig === configSig && preloadedSnap.modeKey === modeKey
    ? preloadedSnap
    : null;
  const fresh = enabled && !eligibilityFallback ? (preloadedMatch ?? (lastSnapshot?.sig === configSig ? lastSnapshot : null)) : null;
  const carryover =
    enabled && !eligibilityFallback && !fresh && lastSnapshot && lastSnapshot.modeKey === modeKey ? lastSnapshot : null;
  const activeError = enabled && !eligibilityFallback && !fresh && errorState?.sig === configSig ? errorState : null;
  const workerError = activeError?.message ?? null;
  const workerErrorKind = activeError?.kind ?? null;
  const showPendingOverlay = enabled && !eligibilityFallback && !fresh && !workerError && pendingSig === configSig;

  return {
    fresh,
    carryover,
    eligibilityFallback,
    workerError,
    workerErrorKind,
    showPendingOverlay,
    retry,
  };
}

export type Sim2dBatchState =
  | { readonly status: 'idle' }
  | { readonly status: 'running'; readonly completed: number; readonly total: number }
  | { readonly status: 'cancelled' }
  | { readonly status: 'error'; readonly message: string }
  | { readonly status: 'done'; readonly batch: Sim2dBatchSummary };

export interface UseSim2dBatchController {
  readonly state: Sim2dBatchState;
  readonly runs: number;
  readonly start: () => void;
  readonly cancel: () => void;
  readonly dismiss: () => void;
}

type BatchRecord = { readonly sig: string; readonly state: Sim2dBatchState };

/** 多局均值参照 Hook（独立 Worker 实例、按基础配置签名 batchBaseSig 自动收起与取消、绝不改 URL）。
 *  签名失活即销毁其记录：参数变更或取消后改回原参数，绝不复活旧「运行中」或旧统计；仅用户显式重跑可重新启用当前签名。 */
export function useSim2dBatch(batchBaseSig: string, simInput: Sim2dInput | null, enabled: boolean): UseSim2dBatchController {
  const clientRef = useRef<Sim2dClient | null>(null);
  const handleRef = useRef<Sim2dClientHandle<Sim2dBatchOutcome> | null>(null);
  const runSeqRef = useRef(0);
  const [record, setRecord] = useState<BatchRecord | null>(null);

  useEffect(() => {
    return () => {
      handleRef.current?.cancel();
      handleRef.current = null;
      clientRef.current?.dispose();
      clientRef.current = null;
    };
  }, []);

  // 参数签名或可用性变化时自动取消在途批跑并销毁该签名记录，改回原签名亦无记录可复活
  useEffect(() => {
    const seqRef = runSeqRef;
    const sig = batchBaseSig;
    return () => {
      seqRef.current++;
      handleRef.current?.cancel();
      handleRef.current = null;
      setRecord((prev) => (prev && prev.sig === sig ? null : prev));
    };
  }, [batchBaseSig, enabled]);

  const start = useCallback(() => {
    if (!enabled || !simInput) return;
    handleRef.current?.cancel();
    const reqId = ++runSeqRef.current;
    if (!clientRef.current) {
      clientRef.current = createSim2dClient();
    }
    const batchInput: Sim2dBatchInput = {
      a: simInput.a,
      b: simInput.b,
      ...(simInput.buildings ? { buildings: simInput.buildings } : {}),
      baseSeed: SIM2D_DEFAULT_SEED,
      runs: DUEL_SIM2D_BATCH_RUNS,
      ...(simInput.options
        ? {
            options: {
              ...(simInput.options.maxTime !== undefined ? { maxTime: simInput.options.maxTime } : {}),
              ...(simInput.options.kite ? { kite: simInput.options.kite } : {}),
              ...(simInput.options.friendlyFireOnAllies !== undefined ? { friendlyFireOnAllies: simInput.options.friendlyFireOnAllies } : {}),
              ...(simInput.options.enabledHookIds?.length ? { enabledHookIds: simInput.options.enabledHookIds } : {}),
              ...(simInput.options.elevation && simInput.options.elevation !== 'flat' ? { elevation: simInput.options.elevation } : {}),
              ...(simInput.options.elevationModifiers ? { elevationModifiers: simInput.options.elevationModifiers } : {}),
              ...(simInput.options.formation && simInput.options.formation !== 'standard' ? { formation: simInput.options.formation } : {}),
              ...(simInput.options.formationA && simInput.options.formationA !== 'standard' ? { formationA: simInput.options.formationA } : {}),
              ...(simInput.options.formationB && simInput.options.formationB !== 'standard' ? { formationB: simInput.options.formationB } : {}),
              ...(simInput.options.terrain && simInput.options.terrain !== 'open' ? { terrain: simInput.options.terrain } : {}),
            },
          }
        : {}),
    };
    setRecord({ sig: batchBaseSig, state: { status: 'running', completed: 0, total: DUEL_SIM2D_BATCH_RUNS } });
    const handle = clientRef.current.runBatch(batchInput, (completed, total) => {
      if (runSeqRef.current !== reqId) return;
      setRecord({ sig: batchBaseSig, state: { status: 'running', completed, total } });
    });
    handleRef.current = handle;
    void handle.promise.then((res) => {
      if (runSeqRef.current !== reqId) return;
      handleRef.current = null;
      if (res.status === 'cancelled') {
        setRecord({ sig: batchBaseSig, state: { status: 'cancelled' } });
        return;
      }
      if (res.status === 'error') {
        setRecord({ sig: batchBaseSig, state: { status: 'error', message: res.message } });
        return;
      }
      if (res.data.status === 'fallback') {
        setRecord({ sig: batchBaseSig, state: { status: 'error', message: res.data.message } });
        return;
      }
      setRecord({ sig: batchBaseSig, state: { status: 'done', batch: res.data.batch } });
    });
  }, [batchBaseSig, enabled, simInput]);

  const cancel = useCallback(() => {
    if (!handleRef.current) return;
    const h = handleRef.current;
    handleRef.current = null;
    h.cancel();
    setRecord({ sig: batchBaseSig, state: { status: 'cancelled' } });
  }, [batchBaseSig]);

  const dismiss = useCallback(() => {
    setRecord({ sig: batchBaseSig, state: { status: 'idle' } });
  }, [batchBaseSig]);

  const activeState: Sim2dBatchState = enabled && record && record.sig === batchBaseSig ? record.state : { status: 'idle' };
  return { state: activeState, runs: DUEL_SIM2D_BATCH_RUNS, start, cancel, dismiss };
}
