/**
 * issue 2015：主线程防竞态 Web Worker 控制器（runId 单调递增、覆盖取消、看门狗 terminate 重建、无 Worker 动态 import('./engine') 回退）。
 * 绝不静态导入 ./engine 或 ./worker，保证主线程分包零冗余。
 */
import {
  SIM2D_DEFAULT_BATCH_TIMEOUT_MS,
  SIM2D_DEFAULT_RUN_TIMEOUT_MS,
  type Sim2dBatchInput,
  type Sim2dBatchOutcome,
  type Sim2dClient,
  type Sim2dClientHandle,
  type Sim2dClientOptions,
  type Sim2dClientResult,
  type Sim2dInput,
  type Sim2dOutcome,
  type Sim2dWorkerLike,
  type Sim2dWorkerRequest,
  type Sim2dWorkerResponse,
} from './types';

interface ActiveJob<T> {
  readonly runId: number;
  readonly kind: 'run' | 'batch';
  readonly resolve: (res: Sim2dClientResult<T>) => void;
  readonly onProgress?: (completed: number, total: number) => void;
  timer: ReturnType<typeof setTimeout> | null;
  settled: boolean;
}

function defaultWorkerFactory(): Sim2dWorkerLike | null {
  if (typeof Worker === 'undefined') return null;
  return new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }) as unknown as Sim2dWorkerLike;
}

export function createSim2dClient(options: Sim2dClientOptions = {}): Sim2dClient {
  const runTimeoutMs = options.runTimeoutMs ?? SIM2D_DEFAULT_RUN_TIMEOUT_MS;
  const batchTimeoutMs = options.batchTimeoutMs ?? SIM2D_DEFAULT_BATCH_TIMEOUT_MS;
  const allowSyncFallback = options.allowSyncFallback ?? true;

  let worker: Sim2dWorkerLike | null = null;
  let disposed = false;
  let seq = 0;
  let active: ActiveJob<Sim2dOutcome | Sim2dBatchOutcome> | null = null;

  const clearTimer = (job: ActiveJob<Sim2dOutcome | Sim2dBatchOutcome>) => {
    if (job.timer !== null) {
      clearTimeout(job.timer);
      job.timer = null;
    }
  };

  const settleActive = (res: Sim2dClientResult<Sim2dOutcome | Sim2dBatchOutcome>) => {
    const job = active;
    if (!job || job.settled) return;
    job.settled = true;
    clearTimer(job);
    active = null;
    job.resolve(res);
  };

  const destroyWorker = () => {
    if (!worker) return;
    worker.removeEventListener('message', onMessage);
    worker.removeEventListener('error', onError);
    try {
      worker.terminate();
    } catch {
      // ignore terminate error
    }
    worker = null;
  };

  const onMessage = (ev: { data?: unknown }) => {
    const msg = ev.data as Sim2dWorkerResponse | undefined;
    if (!msg || typeof msg !== 'object' || !active || msg.runId !== active.runId) return;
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
    const msg = ev.message || '2D 仿真 Worker 发生异常';
    const curRunId = active?.runId ?? seq;
    destroyWorker();
    settleActive({ status: 'error', runId: curRunId, errorKind: 'runtime', message: msg });
  };

  const ensureWorker = (): Sim2dWorkerLike | null => {
    if (worker) return worker;
    const created = options.workerFactory ? options.workerFactory() : defaultWorkerFactory();
    if (!created) return null;
    created.addEventListener('message', onMessage);
    created.addEventListener('error', onError);
    worker = created;
    return worker;
  };

  const cancelJob = (runId: number) => {
    if (!active || active.runId !== runId || active.settled) return;
    if (worker) {
      try {
        const cancelMsg: Sim2dWorkerRequest = { type: 'cancel', runId };
        worker.postMessage(cancelMsg);
      } catch {
        // ignore cancel postMessage errors
      }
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
        timer: null,
        settled: false,
      };
      active = job;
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
      timer: setTimeout(() => {
        if (active === job && !job.settled) {
          destroyWorker();
          settleActive({ status: 'error', runId, errorKind: 'timeout', message: `2D 仿真超时（${timeoutMs}ms），已重置 Worker` });
        }
      }, timeoutMs),
      settled: false,
    };
    active = job;
    try {
      w.postMessage(reqBuilder(runId));
    } catch (err) {
      destroyWorker();
      settleActive({ status: 'error', runId, errorKind: 'runtime', message: err instanceof Error ? err.message : String(err) });
    }
    return { runId, promise, cancel: () => cancelJob(runId) };
  };

  return {
    run(input: Sim2dInput): Sim2dClientHandle<Sim2dOutcome> {
      return startWorkerJob<Sim2dOutcome>(
        'run',
        (runId) => ({ type: 'run', runId, input }),
        runTimeoutMs,
        async () => {
          const { runSim2d } = await import('./engine');
          return runSim2d(input);
        },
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
