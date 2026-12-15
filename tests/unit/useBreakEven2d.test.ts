/** 盈亏平衡 2D 复核 Hook：懒加载、自动复核、缓存重试、预算边界与同签恢复。 */
import { createElement, useEffect } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BreakEvenResult } from '../../src/domain/breakEven';
import type { GroupOutcome } from '../../src/domain/duel';
import { fighterFrom } from '../../src/domain/duel';
import type { Sim2dClient, Sim2dClientHandle, Sim2dInput, Sim2dOutcome, Sim2dStatus, Sim2dSummary } from '../../src/domain/sim2d/types';
import { allNumeric, simTechs, simulate } from '../../src/domain/simulator';
import { useBreakEven2d, type UseBreakEven2dResult } from '../../src/features/duel/hooks/useBreakEven2d';
import { ctx, unit } from './helpers';

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

const F = (en: string, civ: string) => {
  const u = unit(en);
  const av = simTechs(ctx, u, civ);
  return fighterFrom(u, simulate(ctx, u, civ, 4, allNumeric(av), new Set()));
};
const paladin = F('Paladin', 'Franks');
const halberdier = F('Halberdier', 'Bulgarians');
const inputAt = (na: number, nb = 27): Sim2dInput => ({
  a: [{ uid: 1, count: na, fighter: paladin }],
  b: [{ uid: 2, count: nb, fighter: halberdier }],
});
const contact = { a: [], b: [], meleeAt: null, firstStrike: null, firstFire: null };
const outcome = (winner: 'a' | 'b'): GroupOutcome => ({
  status: 'win',
  winner,
  aAlive: winner === 'a' ? 1 : 0,
  bAlive: winner === 'b' ? 1 : 0,
  hpLeft: 0,
  duration: 1,
  timeline: [],
  contact,
});
const quick: BreakEvenResult = {
  n: 16,
  nb: 27,
  cap: 200,
  capReached: false,
  rows: [15, 16, 17].map((n) => ({ n, win: n >= 16, r: outcome(n >= 16 ? 'a' : 'b') })),
  isolatedWins: [],
  unstableBelow: false,
};

const cost = { Food: 0, Wood: 0, Gold: 0, Stone: 0, total: 0 };
const side = (alive: number) => ({
  rows: [],
  total: {
    initial: alive,
    spawned: 0,
    lost: 0,
    alive,
    hp: alive,
    maxHpTotal: alive,
    lostCost: cost,
    damageDealt: 0,
    hasDismount: false,
    dismountedAlive: 0,
    dismountedTotal: 0,
    mountedLostCost: cost,
    aliveMaxHpTotal: alive,
    friendlyFireDamage: 0,
    friendlyFireKills: 0,
  },
  kite: { enabled: false, triggered: false, retreated: 0, capHit: false, capHitAt: null },
});
const summary = (status: Sim2dStatus, winner: 'a' | 'b' | 'draw' | null, aAlive: number, bAlive: number): Sim2dSummary => ({
  engine: 'sim2d-v1',
  seed: 1,
  dt: 0.05,
  ticks: 20,
  status,
  winner,
  duration: 1,
  a: side(aAlive),
  b: side(bAlive),
  keyTimes: {
    firstFireAt: null,
    firstFireSide: null,
    firstFireAtA: null,
    firstFireAtB: null,
    returnFireAt: null,
    returnFireSide: null,
    meleeContactAt: null,
    disengagedAt: null,
  },
  stochasticRolls: 0,
  opening: null,
  computeMs: 1,
});
const ok = (n: number, threshold: number): Sim2dOutcome =>
  n >= threshold ? { status: 'ok', summary: summary('win', 'a', 1, 0) } : { status: 'ok', summary: summary('win', 'b', 0, 1) };

type Handler = (input: Sim2dInput) => Sim2dOutcome | 'pending' | { readonly clientError: 'timeout' | 'runtime' };
interface FakeRun {
  readonly input: Sim2dInput;
  readonly handle: Sim2dClientHandle<Sim2dOutcome>;
}
function fakeClientFactory(handler: Handler) {
  const runs: FakeRun[] = [];
  let cancelled = 0;
  let disposed = 0;
  let seq = 0;
  const client: Sim2dClient = {
    run(input) {
      const runId = ++seq;
      let settled = false;
      let resolvePromise!: (value: Awaited<Sim2dClientHandle<Sim2dOutcome>['promise']>) => void;
      const promise = new Promise<Awaited<Sim2dClientHandle<Sim2dOutcome>['promise']>>((resolve) => {
        resolvePromise = resolve;
      });
      const handle: Sim2dClientHandle<Sim2dOutcome> = {
        runId,
        promise,
        cancel() {
          if (settled) return;
          settled = true;
          cancelled++;
          resolvePromise({ status: 'cancelled', runId });
        },
      };
      const result = handler(input);
      if (result !== 'pending')
        queueMicrotask(() => {
          if (!settled) {
            settled = true;
            if ('clientError' in result) resolvePromise({ status: 'error', runId, errorKind: result.clientError, message: `synthetic ${result.clientError}` });
            else resolvePromise({ status: 'ok', runId, data: result });
          }
        });
      runs.push({ input, handle });
      return handle;
    },
    runBatch() {
      throw new Error('not used');
    },
    cancelActive() {
      runs.at(-1)?.handle.cancel();
    },
    dispose() {
      disposed++;
    },
  };
  return { client, runs, stats: () => ({ cancelled, disposed }) };
}

interface HarnessProps {
  activeSig: string | null;
  currentSig: string;
  nb?: number;
  factory: () => Sim2dClient;
}
async function mountHarness(props: HarnessProps) {
  let latest: UseBreakEven2dResult | null = null;
  const Probe = (p: HarnessProps) => {
    const value = useBreakEven2d({
      activeSig: p.activeSig,
      currentSig: p.currentSig,
      quick,
      buildInput: (n) => inputAt(n, p.nb ?? 27),
      clientFactory: p.factory,
    });
    useEffect(() => {
      latest = value;
    }, [value]);
    return null;
  };
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(createElement(Probe, props));
  });
  const update = async (next: HarnessProps) => {
    await act(async () => {
      renderer.update(createElement(Probe, next));
    });
  };
  const flush = async (times = 1) => {
    for (let i = 0; i < times; i++) await act(async () => new Promise<void>((resolve) => setTimeout(resolve, 0)));
  };
  const flushUntil = async (pred: () => boolean, label: string) => {
    for (let i = 0; i < 80; i++) {
      if (pred()) return;
      await flush();
    }
    throw new Error(`timeout waiting ${label}; phase=${JSON.stringify(latest?.taskPhase)}`);
  };
  return {
    latest: () => {
      if (!latest) throw new Error('hook not mounted');
      return latest;
    },
    update,
    flush,
    flushUntil,
    unmount: async () => {
      await act(async () => renderer.unmount());
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('useBreakEven2d 自动复核与懒加载', () => {
  it('整表阻断时绝不创建 Worker client', async () => {
    const fake = fakeClientFactory((input) => ok(input.a[0]!.count, 16));
    const factory = vi.fn(() => fake.client);
    const h = await mountHarness({ activeSig: 'sig1', currentSig: 'sig1', nb: 121, factory });
    await h.flush(3);
    expect(factory).not.toHaveBeenCalled();
    expect(h.latest().eligibility.tableFallback).toMatchObject({ reason: 'over-unit-cap', side: 'b' });
    expect(h.latest().taskPhase).toEqual({ status: 'idle' });
    await h.unmount();
  });

  it('自动串行复核三档，强制 recordReplay=false 且只创建一个 client', async () => {
    const fake = fakeClientFactory((input) => ok(input.a[0]!.count, 16));
    const factory = vi.fn(() => fake.client);
    const h = await mountHarness({ activeSig: 'sig1', currentSig: 'sig1', factory });
    await h.flushUntil(() => h.latest().taskPhase.status === 'done', 'auto done');
    expect(factory).toHaveBeenCalledTimes(1);
    expect(fake.runs.map((r) => r.input.a[0]!.count)).toEqual([15, 16, 17]);
    expect(fake.runs.every((r) => r.input.options?.recordReplay === false)).toBe(true);
    expect([...h.latest().samples.keys()].sort((a, b) => a - b)).toEqual([15, 16, 17]);
    expect(h.latest().taskPhase).toEqual({ status: 'done', mode: 'auto', probeRunsUsed: 0 });
    await h.unmount();
    expect(fake.stats().disposed).toBe(1);
  });

  it('自动错误只保留错误档；任务重试跳过已缓存样本并补齐余档', async () => {
    let fail16 = true;
    const fake = fakeClientFactory((input) => {
      const n = input.a[0]!.count;
      if (n === 16 && fail16) return { clientError: 'runtime' };
      return ok(n, 16);
    });
    const h = await mountHarness({ activeSig: 'sig1', currentSig: 'sig1', factory: () => fake.client });
    await h.flushUntil(() => h.latest().taskPhase.status === 'error', 'auto error');
    expect(fake.runs.map((r) => r.input.a[0]!.count)).toEqual([15, 16]);
    expect(h.latest().errors.get(16)).toMatchObject({ source: 'estimate', errorKind: 'runtime' });
    fail16 = false;
    await act(async () => h.latest().retryTask());
    await h.flushUntil(() => h.latest().taskPhase.status === 'done', 'auto retry done');
    expect(fake.runs.map((r) => r.input.a[0]!.count)).toEqual([15, 16, 16, 17]);
    expect(h.latest().errors.size).toBe(0);
    expect([...h.latest().samples.keys()].sort((a, b) => a - b)).toEqual([15, 16, 17]);
    await h.unmount();
  });
  it('单局后台超时写成 timeout 错误且不误记样本', async () => {
    const fake = fakeClientFactory((input) => (input.a[0]!.count === 15 ? { clientError: 'timeout' } : ok(input.a[0]!.count, 16)));
    const h = await mountHarness({ activeSig: 'sig1', currentSig: 'sig1', factory: () => fake.client });
    await h.flushUntil(() => h.latest().taskPhase.status === 'error', 'auto timeout');
    expect(h.latest().taskPhase).toMatchObject({ status: 'error', mode: 'auto' });
    expect(h.latest().errors.get(15)).toMatchObject({ errorKind: 'timeout', source: 'estimate' });
    expect(h.latest().samples.size).toBe(0);
    await h.unmount();
  });
});

describe('useBreakEven2d stale 取消与同签恢复', () => {
  it('参数切走迁移 cancelled、保留已完成样本；恢复原签名绝不自动复活，显式重试只补未完成档', async () => {
    let unblock = false;
    const fake = fakeClientFactory((input) => {
      const n = input.a[0]!.count;
      if (n === 15 || unblock) return ok(n, 16);
      return 'pending';
    });
    const props = { activeSig: 'sig1', currentSig: 'sig1', factory: () => fake.client };
    const h = await mountHarness(props);
    await h.flushUntil(() => {
      const p = h.latest().taskPhase;
      return p.status === 'auto-running' && p.currentN === 16;
    }, 'second auto run');
    expect(h.latest().samples.has(15)).toBe(true);

    await h.update({ ...props, currentSig: 'sig2' });
    expect(fake.stats().cancelled).toBe(1);
    expect(h.latest().stale).toBe(true);
    expect(h.latest().taskPhase).toEqual({ status: 'cancelled', mode: 'auto' });
    expect(h.latest().samples.has(15)).toBe(true);

    await h.update({ ...props, currentSig: 'sig1' });
    await h.flush(5);
    expect(h.latest().taskPhase).toEqual({ status: 'cancelled', mode: 'auto' });
    expect(fake.runs).toHaveLength(2);

    unblock = true;
    await act(async () => h.latest().retryTask());
    await h.flushUntil(() => h.latest().taskPhase.status === 'done', 'retry after revert');
    expect(fake.runs.map((r) => r.input.a[0]!.count)).toEqual([15, 16, 16, 17]);
    expect([...h.latest().samples.keys()].sort((a, b) => a - b)).toEqual([15, 16, 17]);
    await h.unmount();
  });
});

describe('useBreakEven2d 定向探测', () => {
  it('第 12 局搜索完成闭合后只剩参考档时按正常完成，不误报 12 局触限', async () => {
    const fake = fakeClientFactory((input) => ok(input.a[0]!.count, 82));
    const h = await mountHarness({ activeSig: 'sig1', currentSig: 'sig1', factory: () => fake.client });
    await h.flushUntil(() => h.latest().taskPhase.status === 'done', 'auto done');
    await act(async () => h.latest().startProbe('up'));
    await h.flushUntil(() => {
      const p = h.latest().taskPhase;
      return p.status === 'done' && p.mode === 'probe';
    }, 'probe done');
    expect(fake.runs.map((r) => r.input.a[0]!.count)).toEqual([15, 16, 17, 18, 20, 24, 32, 48, 80, 120, 100, 90, 85, 82, 81]);
    expect(h.latest().taskPhase).toEqual({ status: 'done', mode: 'probe', probeRunsUsed: 12 });
    await h.unmount();
  });

  it('手动取消探测保留缓存；重试沿用方向并跳过已测候选', async () => {
    let unblock = false;
    const fake = fakeClientFactory((input) => {
      const n = input.a[0]!.count;
      if (n <= 18 || unblock) return ok(n, 30);
      return 'pending';
    });
    const h = await mountHarness({ activeSig: 'sig1', currentSig: 'sig1', factory: () => fake.client });
    await h.flushUntil(() => h.latest().taskPhase.status === 'done', 'auto done');
    await act(async () => h.latest().startProbe('up'));
    await h.flushUntil(() => {
      const p = h.latest().taskPhase;
      return p.status === 'probing' && p.currentN === 20;
    }, 'probe second pending run');
    await act(async () => h.latest().cancelTask());
    expect(h.latest().taskPhase).toEqual({ status: 'cancelled', mode: 'probe', direction: 'up' });
    expect(h.latest().samples.has(18)).toBe(true);
    expect(h.latest().samples.has(20)).toBe(false);

    unblock = true;
    await act(async () => h.latest().retryTask());
    await h.flushUntil(() => h.latest().taskPhase.status !== 'probing', 'probe retry settles');
    const probeNs = fake.runs.slice(3).map((r) => r.input.a[0]!.count);
    expect(probeNs.filter((n) => n === 18)).toHaveLength(1);
    expect(probeNs.filter((n) => n === 20).length).toBeGreaterThanOrEqual(1);
    expect(h.latest().samples.has(18)).toBe(true);
    await h.unmount();
  });

  it('15 秒探测总预算触发 limit-timeout 并取消在途局', async () => {
    vi.useFakeTimers();
    const fake = fakeClientFactory((input) => {
      const n = input.a[0]!.count;
      return n <= 17 ? ok(n, 30) : 'pending';
    });
    const h = await mountHarness({ activeSig: 'sig1', currentSig: 'sig1', factory: () => fake.client });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(h.latest().taskPhase.status).toBe('done');
    await act(async () => h.latest().startProbe('up'));
    expect(h.latest().taskPhase.status).toBe('probing');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    expect(h.latest().taskPhase).toEqual({ status: 'limit-timeout', direction: 'up', timeoutMs: 15_000 });
    expect(fake.stats().cancelled).toBeGreaterThanOrEqual(1);
    await h.unmount();
  });
});
