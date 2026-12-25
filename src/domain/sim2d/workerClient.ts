/**
 * issue 2015 / issue 2586：主线程防竞态 Web Worker 控制器。
 * 支持冷启动 ready 握手（等待脚本加载完毕再启动执行看门狗）、按实例隔离迟到包、
 * 派发后取消/热覆盖立即 terminate 旧实例以消除排队超时，以及单一幂等结算。
 * 绝不静态导入 ./engine 或 ./worker，保证主线程分包零冗余。
 */
import {
  SIM2D_DEFAULT_BATCH_TIMEOUT_MS,
  SIM2D_DEFAULT_READY_TIMEOUT_MS,
  SIM2D_DEFAULT_RUN_TIMEOUT_MS,
  type Sim2dBatchInput,
  type Sim2dBatchOutcome,
  type Sim2dClient,
  type Sim2dClientHandle,
  type Sim2dClientOptions,
  type Sim2dClientResult,
  type Sim2dInput,
  type Sim2dOutcome,
  type Sim2dRunPhase,
  type Sim2dWorkerLike,
  type Sim2dWorkerRequest,
  type Sim2dWorkerResponse,
} from './types';

interface ActiveJob<T> {
  readonly runId: number;
  readonly kind: 'run' | 'batch';
  readonly resolve: (res: Sim2dClientResult<T>) => void;
  readonly onProgress?: (completed: number, total: number) => void;
  readonly onPhase?: (phase: Sim2dRunPhase) => void;
  readonly timeoutMs: number;
  dispatched: boolean;
  pendingDispatch: (() => void) | null;
  timer: ReturnType<typeof setTimeout> | null;
  settled: boolean;
}

interface WorkerListeners {
  readonly onMessage: (ev: { data?: unknown }) => void;
  readonly onError: (ev: { message?: string }) => void;
}

function defaultWorkerFactory(): Sim2dWorkerLike | null {
  if (typeof Worker === 'undefined') return null;
  try {
    return new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }) as unknown as Sim2dWorkerLike;
  } catch {
    return null;
  }
}

export function createSim2dClient(options: Sim2dClientOptions = {}): Sim2dClient {
  const runTimeoutMs = options.runTimeoutMs ?? SIM2D_DEFAULT_RUN_TIMEOUT_MS;
  const batchTimeoutMs = options.batchTimeoutMs ?? SIM2D_DEFAULT_BATCH_TIMEOUT_MS;
  const readyTimeoutMs = options.readyTimeoutMs ?? SIM2D_DEFAULT_READY_TIMEOUT_MS;
  const waitForReady = options.waitForReady ?? !options.workerFactory;
  const allowSyncFallback = options.allowSyncFallback ?? true;

  let worker: Sim2dWorkerLike | null = null;
  let listeners: WorkerListeners | null = null;
  let workerReady = false;
  let readyTimer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;
  let seq = 0;
  let active: ActiveJob<Sim2dOutcome | Sim2dBatchOutcome> | null = null;

  const clearRunTimer = (job: ActiveJob<Sim2dOutcome | Sim2dBatchOutcome>) => {
    if (job.timer !== null) {
      clearTimeout(job.timer);
      job.timer = null;
    }
  };

  const clearReadyTimer = () => {
    if (readyTimer !== null) {
      clearTimeout(readyTimer);
      readyTimer = null;
    }
  };

  const settleActive = (res: Sim2dClientResult<Sim2dOutcome | Sim2dBatchOutcome>) => {
    const job = active;
    if (!job || job.settled) return;
    job.settled = true;
    job.pendingDispatch = null;
    clearRunTimer(job);
    active = null;
    job.resolve(res);
  };

  const destroyWorker = () => {
    clearReadyTimer();
    const cur = worker;
    const curListeners = listeners;
    worker = null;
    listeners = null;
    workerReady = false;
    if (!cur) return;
    if (curListeners) {
      cur.removeEventListener('message', curListeners.onMessage);
      cur.removeEventListener('error', curListeners.onError);
    }
    try {
      cur.terminate();
    } catch {
      // ignore terminate error
    }
  };

  const armRunTimer = (job: ActiveJob<Sim2dOutcome | Sim2dBatchOutcome>) => {
    clearRunTimer(job);
    job.timer = setTimeout(() => {
      if (active === job && !job.settled) {
        destroyWorker();
        settleActive({ status: 'error', runId: job.runId, errorKind: 'timeout', message: `2D 仿真超时（${job.timeoutMs}ms），已重置 Worker` });
      }
    }, job.timeoutMs);
  };

  const dispatchJob = (
    inst: Sim2dWorkerLike,
    job: ActiveJob<Sim2dOutcome | Sim2dBatchOutcome>,
    req: Sim2dWorkerRequest,
  ) => {
    if (worker !== inst || active !== job || job.settled || job.dispatched) return;
    job.pendingDispatch = null;
    job.dispatched = true;
    job.onPhase?.('running');
    armRunTimer(job);
    try {
      inst.postMessage(req);
    } catch (err) {
      destroyWorker();
      settleActive({ status: 'error', runId: job.runId, errorKind: 'runtime', message: err instanceof Error ? err.message : String(err) });
    }
  };

  const armReadyTimer = (inst: Sim2dWorkerLike) => {
    clearReadyTimer();
    readyTimer = setTimeout(() => {
      if (worker !== inst || workerReady) return;
      const curRunId = active?.runId ?? seq;
      destroyWorker();
      if (active && !active.settled) {
        settleActive({ status: 'error', runId: curRunId, errorKind: 'timeout', message: `2D 仿真初始化超时（${readyTimeoutMs}ms），已重置 Worker` });
      }
    }, readyTimeoutMs);
  };

  const ensureWorker = (): Sim2dWorkerLike | null => {
    if (worker) return worker;
    let created: Sim2dWorkerLike | null;
    try {
      created = options.workerFactory ? options.workerFactory() : defaultWorkerFactory();
    } catch {
      return null;
    }
    if (!created) return null;

    const inst = created;
    const isCurrent = () => worker === inst;

    const onMessage = (ev: { data?: unknown }) => {
      if (!isCurrent()) return;
      const msg = ev.data as Sim2dWorkerResponse | undefined;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'ready') {
        clearReadyTimer();
        workerReady = true;
        if (active && !active.settled && !active.dispatched && active.pendingDispatch) {
          const run = active.pendingDispatch;
          active.pendingDispatch = null;
          run();
        }
        return;
      }
      if (!active || msg.runId !== active.runId) return;
      if (msg.type === 'progress') {
        active.onProgress?.(msg.completed, msg.total);
        return;
      }
      if (msg.type === 'result' && active.kind === 'run') {
        settleActive({ status: 'ok', runId: msg.runId, data: msg.outcome });
        return;
      }
      if (msg.type === 'batch-result' && active.kind === 'batch') {
        settleActive({ status: 'ok', runId: msg.runId, data: msg.outcome });
        return;
      }
      if (msg.type === 'cancelled') {
        settleActive({ status: 'cancelled', runId: msg.runId });
        return;
      }
      if (msg.type === 'error') {
        destroyWorker();
        settleActive({ status: 'error', runId: msg.runId, errorKind: 'runtime', message: msg.message });
      }
    };

    const onError = (ev: { message?: string }) => {
      if (!isCurrent()) return;
      const msg = ev.message || '2D 仿真 Worker 发生异常';
      const curRunId = active?.runId ?? seq;
      destroyWorker();
      settleActive({ status: 'error', runId: curRunId, errorKind: 'runtime', message: msg });
    };

    inst.addEventListener('message', onMessage);
    inst.addEventListener('error', onError);
    worker = inst;
    listeners = { onMessage, onError };
    workerReady = !waitForReady;
    if (waitForReady) armReadyTimer(inst);
    return inst;
  };

  const cancelJob = (runId: number) => {
    if (!active || active.runId !== runId || active.settled) return;
    const wasDispatched = active.dispatched;
    active.pendingDispatch = null;
    if (wasDispatched && worker) {
      try {
        const cancelMsg: Sim2dWorkerRequest = { type: 'cancel', runId };
        worker.postMessage(cancelMsg);
      } catch {
        // ignore cancel postMessage errors
      }
      destroyWorker();
    }
    settleActive({ status: 'cancelled', runId });
  };

  const cancelActive = () => {
    if (active) cancelJob(active.runId);
  };

  const startWorkerJob = <T extends Sim2dOutcome | Sim2dBatchOutcome>(
    kind: 'run' | 'batch',
    reqBuilder: (runId: number) => Sim2dWorkerRequest,
    timeoutMs: number,
    syncExec: () => Promise<T>,
    onProgress?: (completed: number, total: number) => void,
    onPhase?: (phase: Sim2dRunPhase) => void,
  ): Sim2dClientHandle<T> => {
    const runId = ++seq;
    cancelActive();

    if (disposed) {
      return {
        runId,
        promise: Promise.resolve({ status: 'cancelled', runId }),
        cancel: () => undefined,
      };
    }

    const w = ensureWorker();
    if (!w) {
      if (!allowSyncFallback) {
        return {
          runId,
          promise: Promise.resolve({ status: 'error', runId, errorKind: 'runtime', message: '当前环境不支持 Web Worker' }),
          cancel: () => undefined,
        };
      }
      let resolveFn!: (res: Sim2dClientResult<T>) => void;
      const promise = new Promise<Sim2dClientResult<T>>((resolve) => {
        resolveFn = resolve;
      });
      const job: ActiveJob<Sim2dOutcome | Sim2dBatchOutcome> = {
        runId,
        kind,
        resolve: resolveFn as (res: Sim2dClientResult<Sim2dOutcome | Sim2dBatchOutcome>) => void,
        onProgress,
        onPhase,
        timeoutMs,
        dispatched: true,
        pendingDispatch: null,
        timer: null,
        settled: false,
      };
      active = job;
      onPhase?.('running');
      Promise.resolve()
        .then(() => syncExec())
        .then((data) => {
          if (active === job && !job.settled) {
            settleActive({ status: 'ok', runId, data });
          }
        })
        .catch((err) => {
          if (active === job && !job.settled) {
            settleActive({ status: 'error', runId, errorKind: 'runtime', message: err instanceof Error ? err.message : String(err) });
          }
        });
      return { runId, promise, cancel: () => cancelJob(runId) };
    }

    let resolveFn!: (res: Sim2dClientResult<T>) => void;
    const promise = new Promise<Sim2dClientResult<T>>((resolve) => {
      resolveFn = resolve;
    });
    const job: ActiveJob<Sim2dOutcome | Sim2dBatchOutcome> = {
      runId,
      kind,
      resolve: resolveFn as (res: Sim2dClientResult<Sim2dOutcome | Sim2dBatchOutcome>) => void,
      onProgress,
      onPhase,
      timeoutMs,
      dispatched: false,
      pendingDispatch: null,
      timer: null,
      settled: false,
    };
    active = job;
    const req = reqBuilder(runId);
    if (workerReady) {
      dispatchJob(w, job, req);
    } else {
      job.pendingDispatch = () => dispatchJob(w, job, req);
      job.onPhase?.('preparing');
      if (readyTimer === null) armReadyTimer(w);
    }
    return { runId, promise, cancel: () => cancelJob(runId) };
  };

  return {
    run(input: Sim2dInput, onPhase?: (phase: Sim2dRunPhase) => void): Sim2dClientHandle<Sim2dOutcome> {
      return startWorkerJob<Sim2dOutcome>(
        'run',
        (runId) => ({ type: 'run', runId, input }),
        runTimeoutMs,
        async () => {
          const { runSim2d } = await import('./engine');
          return runSim2d(input);
        },
        undefined,
        onPhase,
      );
    },
    runBatch(input: Sim2dBatchInput, onProgress?: (completed: number, total: number) => void): Sim2dClientHandle<Sim2dBatchOutcome> {
      return startWorkerJob<Sim2dBatchOutcome>(
        'batch',
        (runId) => ({ type: 'batch', runId, input }),
        batchTimeoutMs,
        async () => {
          const { runSim2dBatch } = await import('./engine');
          const res = runSim2dBatch(input);
          if (res.status === 'ok') onProgress?.(res.batch.runs, res.batch.runs);
          return res;
        },
        onProgress,
      );
    },
    cancelActive,
    dispose() {
      disposed = true;
      cancelActive();
      destroyWorker();
    },
  };
}
