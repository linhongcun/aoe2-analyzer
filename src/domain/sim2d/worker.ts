/**
 * issue 2015：浏览器 Web Worker 入口。
 * 严格遵守 P2-2（局部窄接口断言 self，严禁 /// <reference lib="webworker" />）与 R2 P2-1（收集全部 8 个 TypedArray 唯一 .buffer 零拷贝转移）。
 */
import { checkSim2dEligibility } from './eligibility';
import { runSim2d } from './engine';
import { batchRunSeed, normalizeSeed } from './rng';
import { aggregateBatchSamples, sampleFromSummary } from './summary';
import {
  SIM2D_DEFAULT_BATCH_RUNS,
  SIM2D_MAX_BATCH_RUNS,
  type Sim2dBatchInput,
  type Sim2dBatchSample,
  type Sim2dReplay,
  type Sim2dWorkerRequest,
  type Sim2dWorkerResponse,
} from './types';

interface WorkerGlobalScopeLike {
  postMessage(message: Sim2dWorkerResponse, transfer?: Transferable[]): void;
  addEventListener(type: 'message', listener: (ev: { data: unknown }) => void): void;
}

const scope = (typeof self !== 'undefined' ? self : undefined) as unknown as WorkerGlobalScopeLike | undefined;
const cancelledRuns = new Set<number>();

/** R2 P2-1：收集 Sim2dReplay 全部 8 个 TypedArray 的唯一 ArrayBuffer 作为零拷贝 Transferables */
export function collectReplayTransferables(replay?: Sim2dReplay): Transferable[] {
  if (!replay) return [];
  const unique = new Set<ArrayBuffer>([
    replay.times.buffer as ArrayBuffer,
    replay.unitFrames.buffer as ArrayBuffer,
    replay.rowAlive.buffer as ArrayBuffer,
    replay.rowHp.buffer as ArrayBuffer,
    replay.projFrameOffsets.buffer as ArrayBuffer,
    replay.projectiles.buffer as ArrayBuffer,
    replay.effectFrameOffsets.buffer as ArrayBuffer,
    replay.effects.buffer as ArrayBuffer,
  ]);
  if (replay.projEndPos) unique.add(replay.projEndPos.buffer as ArrayBuffer);
  if (replay.unitSpecialFrames) unique.add(replay.unitSpecialFrames.buffer as ArrayBuffer);
  if (replay.sideSpecialFrames) unique.add(replay.sideSpecialFrames.buffer as ArrayBuffer);
  return Array.from(unique);
}

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
}

function yieldMacrotask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function handleBatch(runId: number, input: Sim2dBatchInput): Promise<void> {
  const t0 = nowMs();
  const fallback = checkSim2dEligibility(input);
  if (fallback) {
    scope?.postMessage({ type: 'batch-result', runId, outcome: fallback });
    return;
  }
  const baseSeed = normalizeSeed(input.baseSeed);
  const rawRuns = input.runs ?? SIM2D_DEFAULT_BATCH_RUNS;
  const runs = Math.max(1, Math.min(SIM2D_MAX_BATCH_RUNS, Math.trunc(Number.isFinite(rawRuns) ? rawRuns : SIM2D_DEFAULT_BATCH_RUNS)));

  const samples: Sim2dBatchSample[] = [];
  let deterministic = false;
  for (let k = 0; k < runs; k++) {
    if (cancelledRuns.has(runId)) {
      cancelledRuns.delete(runId);
      scope?.postMessage({ type: 'cancelled', runId });
      return;
    }
    const seed = batchRunSeed(baseSeed, k);
    const res = runSim2d({
      a: input.a,
      b: input.b,
      ...(input.buildings ? { buildings: input.buildings } : {}),
      options: { ...input.options, seed, recordReplay: false },
    });
    if (res.status === 'fallback') {
      scope?.postMessage({ type: 'batch-result', runId, outcome: res });
      return;
    }
    samples.push(sampleFromSummary(seed, res.summary));
    if (k === 0 && res.summary.stochasticRolls === 0) {
      deterministic = true;
      break;
    }
    scope?.postMessage({ type: 'progress', runId, completed: k + 1, total: runs });
    if (k + 1 < runs) await yieldMacrotask();
  }

  if (cancelledRuns.has(runId)) {
    cancelledRuns.delete(runId);
    scope?.postMessage({ type: 'cancelled', runId });
    return;
  }
  scope?.postMessage({
    type: 'batch-result',
    runId,
    outcome: { status: 'ok', batch: aggregateBatchSamples(baseSeed, samples, Math.max(0, nowMs() - t0), { deterministic, requestedRuns: runs }) },
  });
}

if (typeof scope?.addEventListener === 'function') {
  scope.addEventListener('message', (ev) => {
    const req = ev.data as Sim2dWorkerRequest | undefined;
    if (!req || typeof req !== 'object') return;
    if (req.type === 'cancel') {
      cancelledRuns.add(req.runId);
      return;
    }
    if (req.type === 'run') {
      if (cancelledRuns.has(req.runId)) {
        cancelledRuns.delete(req.runId);
        scope?.postMessage({ type: 'cancelled', runId: req.runId });
        return;
      }
      try {
        const outcome = runSim2d(req.input);
        if (cancelledRuns.has(req.runId)) {
          cancelledRuns.delete(req.runId);
          scope?.postMessage({ type: 'cancelled', runId: req.runId });
          return;
        }
        const transfer = outcome.status === 'ok' ? collectReplayTransferables(outcome.replay) : [];
        scope?.postMessage({ type: 'result', runId: req.runId, outcome }, transfer);
      } catch (err) {
        scope?.postMessage({ type: 'error', runId: req.runId, message: err instanceof Error ? err.message : String(err) });
      }
      return;
    }
    if (req.type === 'batch') {
      handleBatch(req.runId, req.input).catch((err) => {
        scope?.postMessage({ type: 'error', runId: req.runId, message: err instanceof Error ? err.message : String(err) });
      });
    }
  });
  scope.postMessage({ type: 'ready' });
}
