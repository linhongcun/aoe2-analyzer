/**
 * issue 2015：Web Worker 协议可序列化（P1-3）、8 TypedArray 零拷贝转移（R2 P2-1）、
 * 防竞态取消控制器与首屏冷加载静态隔离闭环单测（AC-5）。
 */
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { CORE } from '../../src/data/core';
import { fighterFrom } from '../../src/domain/duelFighter';
import {
  createSim2dClient,
  runSim2d,
  SIM2D_DEFAULT_BATCH_TIMEOUT_MS,
  SIM2D_DEFAULT_RUN_TIMEOUT_MS,
  SIM2D_DEFAULT_SEED,
  type Sim2dBatchInput,
  type Sim2dInput,
  type Sim2dWorkerLike,
  type Sim2dWorkerRequest,
  type Sim2dWorkerResponse,
} from '../../src/domain/sim2d';
import { collectReplayTransferables } from '../../src/domain/sim2d/worker';
import { presetUpTo, simTechs, simulate } from '../../src/domain/simulator';
// @ts-expect-error 纯 JS 分层脚本
import { parseImports, ROOT } from '../../scripts/check-layers.mjs';
import { ctx } from './helpers';

function sampleInput(): Sim2dInput {
  const pal = CORE.unitById[569]!;
  const halb = CORE.unitById[359]!;
  const fPal = fighterFrom(pal, simulate(ctx, pal, 'Franks', 4, presetUpTo(simTechs(ctx, pal, 'Franks'), 4, 'Franks'), new Set()));
  const fHalb = fighterFrom(halb, simulate(ctx, halb, 'Bulgarians', 4, presetUpTo(simTechs(ctx, halb, 'Bulgarians'), 4, 'Bulgarians'), new Set()));
  return {
    a: [{ uid: 569, count: 4, fighter: fPal, pic: pal.pic }],
    b: [{ uid: 359, count: 6, fighter: fHalb, pic: halb.pic }],
    options: { seed: SIM2D_DEFAULT_SEED, enabledHookIds: ['demo-hook-id'] },
  };
}

function sampleRangedInput(): Sim2dInput {
  const unit = CORE.unitById[492]!;
  const fighterFor = (civ: string) => fighterFrom(unit, simulate(ctx, unit, civ, 4, presetUpTo(simTechs(ctx, unit, civ), 4, civ), new Set()));
  return {
    a: [{ uid: 492, count: 1, fighter: fighterFor('Britons'), pic: unit.pic }],
    b: [{ uid: 492, count: 1, fighter: fighterFor('Italians'), pic: unit.pic }],
    options: { seed: SIM2D_DEFAULT_SEED },
  };
}

class MockWorker implements Sim2dWorkerLike {
  readonly sent: Sim2dWorkerRequest[] = [];
  terminated = false;
  private msgListeners = new Set<(ev: { data?: unknown; message?: string }) => void>();
  private errListeners = new Set<(ev: { data?: unknown; message?: string }) => void>();

  postMessage(message: unknown): void {
    // 严格校验每条出站消息 100% 满足 structuredClone
    const cloned = structuredClone(message) as Sim2dWorkerRequest;
    this.sent.push(cloned);
  }
  terminate(): void {
    this.terminated = true;
  }
  addEventListener(type: 'message' | 'error', listener: (ev: { data?: unknown; message?: string }) => void): void {
    (type === 'message' ? this.msgListeners : this.errListeners).add(listener);
  }
  removeEventListener(type: 'message' | 'error', listener: (ev: { data?: unknown; message?: string }) => void): void {
    (type === 'message' ? this.msgListeners : this.errListeners).delete(listener);
  }
  emitMessage(data: Sim2dWorkerResponse): void {
    for (const fn of this.msgListeners) fn({ data });
  }
  emitError(message: string): void {
    for (const fn of this.errListeners) fn({ message });
  }
}

describe('sim2d AC-5: wire serialization (P1-3), 8-buffer transferables (R2 P2-1) & race-safe Worker client', () => {
  it('guarantees structuredClone safety for all wire requests and collects all 8 unique replay buffers', () => {
    const inp = sampleInput();
    const batchInp: Sim2dBatchInput = { a: inp.a, b: inp.b, runs: 3, baseSeed: SIM2D_DEFAULT_SEED, options: { enabledHookIds: ['x'] } };
    const reqs: Sim2dWorkerRequest[] = [
      { type: 'run', runId: 1, input: inp },
      { type: 'batch', runId: 2, input: batchInp },
      { type: 'cancel', runId: 2 },
    ];
    for (const req of reqs) {
      expect(structuredClone(req)).toEqual(req);
    }

    const rangedOut = runSim2d(sampleRangedInput());
    expect(rangedOut.status === 'ok' && rangedOut.summary.opening !== null).toBe(true);
    if (rangedOut.status === 'ok') {
      expect(rangedOut.summary.opening).toMatchObject({ side: 'a', endReason: 'return-fire', volleys: 2 });
      expect(rangedOut.summary.keyTimes).toMatchObject({ firstFireAtA: 0.9, firstFireAtB: 4, returnFireAt: 4, returnFireSide: 'b' });
      const response: Sim2dWorkerResponse = { type: 'result', runId: 9, outcome: rangedOut };
      expect(structuredClone(response)).toEqual(response);
    }

    const res = runSim2d(inp);
    expect(res.status === 'ok' && res.replay !== undefined).toBe(true);
    if (res.status === 'ok') {
      const transfers = collectReplayTransferables(res.replay);
      expect(transfers).toHaveLength(8);
      expect(new Set(transfers).size).toBe(8);
    }
  });

  it('handles run, batch progress, superseding cancellation, stale-packet drop, timeout terminate & error rebuild', async () => {
    const workers: MockWorker[] = [];
    const client = createSim2dClient({
      workerFactory: () => {
        const w = new MockWorker();
        workers.push(w);
        return w;
      },
      runTimeoutMs: 40,
      batchTimeoutMs: 80,
    });
    const inp = sampleInput();
    const realOut = runSim2d(inp);

    // 1) Superseding dispatched run terminates busy worker immediately, cancels old runId, rebuilds fresh worker & ignores stale result
    const h1 = client.run(inp);
    const h2 = client.run(inp);
    expect(h2.runId).toBe(h1.runId + 1);
    expect(await h1.promise).toEqual({ status: 'cancelled', runId: h1.runId });
    expect(workers[0]!.terminated).toBe(true);
    expect(workers).toHaveLength(2);
    workers[0]!.emitMessage({ type: 'result', runId: h1.runId, outcome: realOut }); // stale -> ignored
    workers[1]!.emitMessage({ type: 'result', runId: h2.runId, outcome: realOut });
    const r2 = await h2.promise;
    expect(r2.status).toBe('ok');

    // 2) Batch progress + completion
    const ticks: Array<[number, number]> = [];
    const hb = client.runBatch({ a: inp.a, b: inp.b, runs: 2 }, (c, t) => ticks.push([c, t]));
    workers[1]!.emitMessage({ type: 'progress', runId: hb.runId, completed: 1, total: 2 });
    workers[1]!.emitMessage({ type: 'progress', runId: hb.runId, completed: 2, total: 2 });
    workers[1]!.emitMessage({
      type: 'batch-result',
      runId: hb.runId,
      outcome: { status: 'fallback', reason: 'over-unit-cap', message: 'test' },
    });
    expect((await hb.promise).status).toBe('ok');
    expect(ticks).toEqual([
      [1, 2],
      [2, 2],
    ]);

    // 3) Timeout triggers terminate() with errorKind='timeout' and next call lazily rebuilds a fresh worker
    expect(SIM2D_DEFAULT_RUN_TIMEOUT_MS).toBe(10_000);
    expect(SIM2D_DEFAULT_BATCH_TIMEOUT_MS).toBe(30_000);
    const h3 = client.run(inp);
    const r3 = await h3.promise;
    expect(r3.status).toBe('error');
    if (r3.status === 'error') expect(r3.errorKind).toBe('timeout');
    expect(workers[1]!.terminated).toBe(true);

    const h4 = client.run(inp);
    expect(workers).toHaveLength(3);
    workers[2]!.emitError('boom');
    const r4 = await h4.promise;
    expect(r4.status).toBe('error');
    if (r4.status === 'error') expect(r4.errorKind).toBe('runtime');
    expect(workers[2]!.terminated).toBe(true);

    // 4) Worker error message also resets worker with errorKind='runtime' and next call recovers
    const h5 = client.run(inp);
    expect(workers).toHaveLength(4);
    workers[3]!.emitMessage({ type: 'error', runId: h5.runId, message: 'worker runtime fail' });
    const r5 = await h5.promise;
    expect(r5.status).toBe('error');
    if (r5.status === 'error') expect(r5.errorKind).toBe('runtime');
    expect(workers[3]!.terminated).toBe(true);

    const h6 = client.run(inp);
    expect(workers).toHaveLength(5);
    workers[4]!.emitMessage({ type: 'result', runId: h6.runId, outcome: realOut });
    expect((await h6.promise).status).toBe('ok');

    client.dispose();
  });

  it('waits for ready handshake before arming run timeout, terminates busy worker on cancel/overwrite, and isolates stale instances', async () => {
    vi.useFakeTimers();
    try {
      const workers: MockWorker[] = [];
      const phases: string[] = [];
      const client = createSim2dClient({
        workerFactory: () => {
          const w = new MockWorker();
          workers.push(w);
          return w;
        },
        waitForReady: true,
        readyTimeoutMs: 500,
        runTimeoutMs: 100,
      });
      const inp = sampleInput();
      const realOut = runSim2d(inp);

      // 1) Slow cold start (300ms > 100ms runTimeoutMs) must NOT trigger run timeout
      const h1 = client.run(inp, (p) => phases.push(p));
      expect(phases).toEqual(['preparing']);
      expect(workers[0]!.sent).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(300);
      expect(workers[0]!.terminated).toBe(false);

      // Now ready arrives -> transitions to running and dispatches
      workers[0]!.emitMessage({ type: 'ready' });
      expect(phases).toEqual(['preparing', 'running']);
      expect(workers[0]!.sent).toHaveLength(1);

      // 2) Superseding a dispatched job terminates busy worker immediately so next job gets a fresh worker
      const h2 = client.run(inp);
      expect(await h1.promise).toEqual({ status: 'cancelled', runId: h1.runId });
      expect(workers[0]!.terminated).toBe(true);
      expect(workers).toHaveLength(2);

      // Stale worker packets must be completely ignored
      workers[0]!.emitMessage({ type: 'ready' });
      workers[0]!.emitError('stale boom');
      workers[0]!.emitMessage({ type: 'result', runId: h2.runId, outcome: realOut });
      expect(workers[1]!.terminated).toBe(false);
      expect(workers[1]!.sent).toHaveLength(0);

      workers[1]!.emitMessage({ type: 'ready' });
      workers[1]!.emitMessage({ type: 'result', runId: h2.runId, outcome: realOut });
      expect((await h2.promise).status).toBe('ok');

      // 3) Ready timeout destroys stuck worker and reports timeout
      client.dispose();
      const w3List: MockWorker[] = [];
      const client2 = createSim2dClient({
        workerFactory: () => {
          const w = new MockWorker();
          w3List.push(w);
          return w;
        },
        waitForReady: true,
        readyTimeoutMs: 50,
        runTimeoutMs: 100,
      });
      const h3 = client2.run(inp);
      await vi.advanceTimersByTimeAsync(60);
      const r3 = await h3.promise;
      expect(r3.status).toBe('error');
      if (r3.status === 'error') expect(r3.errorKind).toBe('timeout');
      expect(w3List[0]!.terminated).toBe(true);
      client2.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('cancels preparing job without terminating warming worker and dispatches next job once ready', async () => {
    const workers: MockWorker[] = [];
    const client = createSim2dClient({
      workerFactory: () => {
        const w = new MockWorker();
        workers.push(w);
        return w;
      },
      waitForReady: true,
      readyTimeoutMs: 1000,
      runTimeoutMs: 1000,
    });
    const inp = sampleInput();
    const realOut = runSim2d(inp);
    const h1 = client.run(inp);
    h1.cancel();
    expect(await h1.promise).toEqual({ status: 'cancelled', runId: h1.runId });
    expect(workers[0]!.terminated).toBe(false);
    const h2 = client.run(inp);
    workers[0]!.emitMessage({ type: 'ready' });
    expect(workers[0]!.sent).toHaveLength(1);
    expect(workers[0]!.sent[0]?.type).toBe('run');
    workers[0]!.emitMessage({ type: 'result', runId: h2.runId, outcome: realOut });
    expect((await h2.promise).status).toBe('ok');
    client.dispose();
  });

  it('supports Node no-Worker dynamic sync fallback and respects allowSyncFallback: false', async () => {
    const inp = sampleInput();
    const fallbackClient = createSim2dClient({ allowSyncFallback: true });
    const res = await fallbackClient.run(inp).promise;
    expect(res.status === 'ok' && res.data.status === 'ok').toBe(true);

    const prog: number[] = [];
    const batchRes = await fallbackClient.runBatch({ a: inp.a, b: inp.b, runs: 2 }, (c) => prog.push(c)).promise;
    expect(batchRes.status === 'ok' && batchRes.data.status === 'ok').toBe(true);
    expect(prog).toEqual([1]);
    if (batchRes.status === 'ok' && batchRes.data.status === 'ok') {
      expect(batchRes.data.batch.runs).toBe(1);
      expect(batchRes.data.batch.requestedRuns).toBe(2);
      expect(batchRes.data.batch.deterministic).toBe(true);
    }
    fallbackClient.dispose();

    const strictClient = createSim2dClient({ allowSyncFallback: false });
    const err = await strictClient.run(inp).promise;
    expect(err.status).toBe('error');
    strictClient.dispose();
  });

  it('runs real worker batch deterministic short-circuit without progress or a second sample', async () => {
    const inp = sampleInput();
    const batchInp: Sim2dBatchInput = { a: inp.a, b: inp.b, runs: 2, baseSeed: SIM2D_DEFAULT_SEED };
    const posted: Sim2dWorkerResponse[] = [];
    let listener: ((ev: { data: unknown }) => void) | undefined;
    vi.stubGlobal('self', {
      postMessage: (msg: Sim2dWorkerResponse) => posted.push(msg),
      addEventListener: (_type: 'message', fn: (ev: { data: unknown }) => void) => {
        listener = fn;
      },
    });
    vi.resetModules();
    try {
      await import('../../src/domain/sim2d/worker');
      listener?.({ data: { type: 'batch', runId: 91, input: batchInp } });
      await vi.waitFor(() => expect(posted.some((msg) => msg.type === 'batch-result')).toBe(true));
      expect(posted.filter((msg) => msg.type === 'progress')).toEqual([]);
      const result = posted.find((msg) => msg.type === 'batch-result');
      expect(result && structuredClone(result)).toEqual(result);
      if (result?.type === 'batch-result' && result.outcome.status === 'ok') {
        expect(result.outcome.batch.runs).toBe(1);
        expect(result.outcome.batch.requestedRuns).toBe(2);
        expect(result.outcome.batch.deterministic).toBe(true);
        expect(result.outcome.batch.samples).toHaveLength(1);
      } else {
        throw new Error('expected ok batch-result');
      }
    } finally {
      vi.unstubAllGlobals();
      vi.resetModules();
    }
  });

  it('isolates main bundle & cold-load entries from any static dependency on src/domain/sim2d/', () => {
    const protectedEntries = ['src/main.tsx', 'src/app/App.tsx', 'src/features/home/components/Home.tsx', 'src/domain/realCost.ts', 'src/domain/simulator.ts'];
    for (const entry of protectedEntries) {
      const seen = new Set<string>([entry]);
      const queue = [entry];
      let reachesSim2d: string | null = null;
      for (let head = 0; head < queue.length && !reachesSim2d; head++) {
        const cur = queue[head]!;
        for (const edge of parseImports(join(ROOT, cur))) {
          if (edge.typeOnly || edge.dynamic || !edge.to) continue;
          if (edge.to.startsWith('src/domain/sim2d/')) {
            reachesSim2d = `${cur} -> ${edge.to}`;
            break;
          }
          if (!seen.has(edge.to) && edge.to.startsWith('src/')) {
            seen.add(edge.to);
            queue.push(edge.to);
          }
        }
      }
      expect(reachesSim2d, `${entry} must not statically reach src/domain/sim2d/`).toBeNull();
    }
  });
});
