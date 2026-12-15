/** 盈亏平衡 2D 复核纯领域层：资格、分类、探测规划、汇总结论与显隐分区。 */
import { describe, expect, it } from 'vitest';
import type { BreakEvenResult } from '../../src/domain/breakEven';
import {
  BREAK_EVEN_2D_MAX_AUTO_RUNS,
  BREAK_EVEN_2D_MAX_PROBE_RUNS,
  BREAK_EVEN_2D_PROBE_STEPS,
  BREAK_EVEN_2D_PROBE_TIMEOUT_MS,
  classifySim2dSummaryToSample,
  deriveBreakEven2dAnalysis,
  evaluateBreakEven2dEligibility,
  findAdjacentReversalPair,
  findNonMonotonicCounterexample,
  formatContiguousRanges,
  isOppositeWinner,
  planNextProbeCandidate,
  type BreakEven2dNonWinSample,
  type BreakEven2dProbeDirection,
  type BreakEven2dSample,
  type BreakEven2dTaskPhase,
  type BreakEven2dWinSample,
} from '../../src/domain/breakEven2d';
import type { GroupOutcome } from '../../src/domain/duel';
import { fighterFrom } from '../../src/domain/duel';
import { allNumeric, simTechs, simulate } from '../../src/domain/simulator';
import type { Sim2dInput, Sim2dSummary } from '../../src/domain/sim2d/types';
import { ctx, unit } from './helpers';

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
const outcome = (winner: 'a' | 'b' | 'draw' | null): GroupOutcome => ({
  status: winner === 'draw' ? 'draw' : winner === null ? 'timeout' : 'win',
  winner,
  aAlive: winner === 'a' ? 1 : 0,
  bAlive: winner === 'b' ? 1 : 0,
  hpLeft: 0,
  duration: 1,
  timeline: [],
  contact,
});

const quick = (n: number | null, rowNs: number[], interrupted = false): BreakEvenResult => ({
  n,
  nb: 27,
  cap: 200,
  capReached: n === null,
  rows: rowNs.map((x) => ({ n: x, win: x === n, r: outcome(x === n ? 'a' : 'b') })),
  isolatedWins: [],
  unstableBelow: false,
  ...(interrupted ? { interrupted: { n: rowNs[0] ?? 1, result: { status: 'error' as const, reason: 'x', winner: null } } } : {}),
});

const winA = (n: number, source: 'estimate' | 'probe' = 'estimate'): BreakEven2dWinSample => ({ kind: 'win-a', n, aAlive: 1, bAlive: 0, duration: 1, source });
const winB = (n: number, source: 'estimate' | 'probe' = 'estimate'): BreakEven2dNonWinSample => ({
  kind: 'win-b',
  n,
  aAlive: 0,
  bAlive: 1,
  duration: 1,
  source,
});
const unfinished = (n: number, source: 'estimate' | 'probe' = 'estimate'): BreakEven2dNonWinSample => ({
  kind: 'unfinished',
  stopReason: 'timeout',
  n,
  aAlive: 1,
  bAlive: 1,
  duration: 69.5,
  source,
});
const sampleMap = (...samples: BreakEven2dSample[]) => new Map(samples.map((s) => [s.n, s]));
const doneAuto: BreakEven2dTaskPhase = { status: 'done', mode: 'auto', probeRunsUsed: 0 };

const derive = (params: {
  quick?: BreakEvenResult;
  quickOutcomes?: ReadonlyMap<number, GroupOutcome>;
  samples?: ReadonlyMap<number, BreakEven2dSample>;
  autoEligibleNs?: readonly number[];
  taskPhase?: BreakEven2dTaskPhase;
  stale?: boolean;
  currentNa?: number | null;
  tableFallback?: ReturnType<typeof evaluateBreakEven2dEligibility>['tableFallback'];
}) =>
  deriveBreakEven2dAnalysis({
    quick: params.quick ?? quick(16, [15, 16, 17]),
    quickOutcomes: params.quickOutcomes ?? new Map(),
    tableFallback: params.tableFallback ?? null,
    autoEligibleNs: params.autoEligibleNs ?? [15, 16, 17],
    samples: params.samples ?? new Map(),
    errors: new Map(),
    taskPhase: params.taskPhase ?? doneAuto,
    stale: params.stale ?? false,
    currentNa: params.currentNa ?? null,
  });

describe('breakEven2d 常量与样本分类', () => {
  it('冻结预算常量', () => {
    expect(BREAK_EVEN_2D_MAX_AUTO_RUNS).toBe(3);
    expect(BREAK_EVEN_2D_MAX_PROBE_RUNS).toBe(12);
    expect(BREAK_EVEN_2D_PROBE_TIMEOUT_MS).toBe(15_000);
    expect(BREAK_EVEN_2D_PROBE_STEPS).toEqual([1, 2, 4, 8, 16, 32, 64]);
  });

  it('把 2D summary 映射为四类互斥样本并保留随机掷骰数', () => {
    const side = (alive: number) => ({
      rows: [],
      total: {
        initial: alive,
        spawned: 0,
        lost: 0,
        alive,
        hp: alive,
        maxHpTotal: alive,
        lostCost: { Food: 0, Wood: 0, Gold: 0, Stone: 0, total: 0 },
        damageDealt: 0,
        hasDismount: false,
        dismountedAlive: 0,
        dismountedTotal: 0,
        mountedLostCost: { Food: 0, Wood: 0, Gold: 0, Stone: 0, total: 0 },
        aliveMaxHpTotal: alive,
        friendlyFireDamage: 0,
        friendlyFireKills: 0,
      },
      kite: { enabled: false, triggered: false, retreated: 0, capHit: false, capHitAt: null },
    });
    const base: Sim2dSummary & { stochasticRolls?: number } = {
      engine: 'sim2d-v1',
      seed: 1,
      dt: 0.05,
      ticks: 20,
      status: 'win',
      winner: 'a',
      duration: 1,
      a: side(2),
      b: side(0),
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
      stochasticRolls: 7,
      opening: null,
      computeMs: 1,
    };
    expect(classifySim2dSummaryToSample(3, base, 'probe')).toMatchObject({ kind: 'win-a', n: 3, aAlive: 2, stochasticRolls: 7 });
    expect(classifySim2dSummaryToSample(3, { ...base, winner: 'b' }, 'estimate').kind).toBe('win-b');
    expect(classifySim2dSummaryToSample(3, { ...base, status: 'draw', winner: 'draw' }, 'estimate').kind).toBe('draw');
    expect(classifySim2dSummaryToSample(3, { ...base, status: 'timeout', winner: null }, 'estimate')).toMatchObject({
      kind: 'unfinished',
      stopReason: 'timeout',
    });
    expect(classifySim2dSummaryToSample(3, { ...base, status: 'disengaged', winner: null }, 'estimate')).toMatchObject({
      kind: 'unfinished',
      stopReason: 'disengaged',
    });
  });

  it('只在双方都有明确获胜方且不同的时候判定显式相反', () => {
    expect(isOppositeWinner(outcome('a'), winB(16))).toBe(true);
    expect(isOppositeWinner(outcome('b'), winA(16))).toBe(true);
    expect(isOppositeWinner(outcome('draw'), winA(16))).toBe(false);
    expect(isOppositeWinner(outcome(null), winA(16))).toBe(false);
    expect(isOppositeWinner(outcome('a'), unfinished(16))).toBe(false);
  });

  it('连续实测区间只合并真实相邻人数', () => {
    expect(formatContiguousRanges([])).toBe('');
    expect(formatContiguousRanges([17, 15, 16])).toBe('15–17');
    expect(formatContiguousRanges([15, 16, 18, 20, 21, 22])).toBe('15–16、18、20–22');
  });
});

describe('breakEven2d 资格预检', () => {
  it('整表 B 超 120 时只用候选 A=1 预检一次，自动队列为空且逐行标记超限仅估算', () => {
    const calls: number[] = [];
    const result = evaluateBreakEven2dEligibility({
      quick: quick(16, [15, 16, 17]),
      buildInput: (n) => {
        calls.push(n);
        return inputAt(n, 121);
      },
    });
    expect(calls).toEqual([1]);
    expect(result.tableFallback).toMatchObject({ reason: 'over-unit-cap', side: 'b' });
    expect(result.autoEligibleNs).toEqual([]);
    expect([...result.staticRows.keys()]).toEqual([15, 16, 17]);
    expect(result.staticRows.get(15)).toMatchObject({ kind: 'over-cap', side: 'b', limit: 120 });
  });

  it('整表单位不适用时逐行标记不适用 2D，且不派自动复核', () => {
    const noAttack = { ...paladin, canAttack: false };
    const result = evaluateBreakEven2dEligibility({
      quick: quick(16, [15, 16, 17]),
      buildInput: (n) => ({ a: [{ uid: 1, count: n, fighter: noAttack }], b: [{ uid: 2, count: 27, fighter: halberdier }] }),
    });
    expect(result.tableFallback).toMatchObject({ reason: 'non-repeatable-attack', side: 'a' });
    expect(result.autoEligibleNs).toEqual([]);
    expect([...result.staticRows.keys()]).toEqual([15, 16, 17]);
    expect(result.staticRows.get(16)).toMatchObject({ kind: 'ineligible', fallback: { reason: 'non-repeatable-attack' } });
  });

  it('快速三档全部通过时自动复核最多三档', () => {
    const result = evaluateBreakEven2dEligibility({ quick: quick(16, [15, 16, 17]), buildInput: (n) => inputAt(n) });
    expect(result.tableFallback).toBeNull();
    expect(result.autoEligibleNs).toEqual([15, 16, 17]);
    expect(result.staticRows.size).toBe(0);
  });

  it('A 方逐行超 120 不整表阻断：可测档保留，超限行逐行标注', () => {
    const result = evaluateBreakEven2dEligibility({ quick: quick(121, [120, 121, 122]), buildInput: (n) => inputAt(n, 10) });
    expect(result.tableFallback).toBeNull();
    expect(result.autoEligibleNs).toEqual([120]);
    expect(result.staticRows.get(121)).toMatchObject({ kind: 'over-cap', side: 'a', limit: 120 });
    expect(result.staticRows.get(122)).toMatchObject({ kind: 'over-cap', side: 'a', limit: 120 });
  });

  it('估算 120、121、122 与 capReached 严格按 120 边界拆分自动档和静态超限行', () => {
    const at120 = evaluateBreakEven2dEligibility({ quick: quick(120, [119, 120, 121]), buildInput: (n) => inputAt(n, 10) });
    expect(at120.autoEligibleNs).toEqual([119, 120]);
    expect([...at120.staticRows.keys()]).toEqual([121]);
    const at121 = evaluateBreakEven2dEligibility({ quick: quick(121, [120, 121, 122]), buildInput: (n) => inputAt(n, 10) });
    expect(at121.autoEligibleNs).toEqual([120]);
    expect([...at121.staticRows.keys()]).toEqual([121, 122]);
    const at122 = evaluateBreakEven2dEligibility({ quick: quick(122, [121, 122]), buildInput: (n) => inputAt(n, 10) });
    expect(at122.autoEligibleNs).toEqual([]);
    expect([...at122.staticRows.keys()]).toEqual([121, 122]);
    const cap = evaluateBreakEven2dEligibility({ quick: quick(null, [200]), buildInput: (n) => inputAt(n, 10) });
    expect(cap.autoEligibleNs).toEqual([]);
    expect([...cap.staticRows.keys()]).toEqual([200]);
  });

  it('快速计算被中断时不派任何自动复核档', () => {
    const result = evaluateBreakEven2dEligibility({ quick: quick(null, [], true), buildInput: (n) => inputAt(n) });
    expect(result.tableFallback).toBeNull();
    expect(result.autoEligibleNs).toEqual([]);
  });
});

describe('breakEven2d 非单调与相邻反转', () => {
  it('优先返回人数紧邻的低档胜、高档未胜反例', () => {
    const samples = sampleMap(winA(13), winA(17), unfinished(18), winA(19));
    expect(findNonMonotonicCounterexample(samples)).toMatchObject({ winSample: { n: 17 }, laterNonWinSample: { n: 18 } });
    expect(findAdjacentReversalPair(samples)).toMatchObject([{ n: 18 }, { n: 19 }]);
  });

  it('无反例时识别首个相邻非胜到胜反转对', () => {
    const samples = sampleMap(winB(15), winB(16), winA(17), winA(18));
    expect(findNonMonotonicCounterexample(samples)).toBeNull();
    expect(findAdjacentReversalPair(samples)).toMatchObject([{ n: 16 }, { n: 17 }]);
  });
});

describe('breakEven2d 探测规划器', () => {
  const runPlan = (direction: BreakEven2dProbeDirection, anchor: number | null, initial: BreakEven2dSample[], outcomes: Record<number, BreakEven2dSample>) => {
    const samples = sampleMap(...initial);
    const order: number[] = [];
    for (let guard = 0; guard < 30; guard++) {
      const next = planNextProbeCandidate({ samples, direction, anchor });
      if (!next) break;
      order.push(next.n);
      const sample = outcomes[next.n];
      if (!sample) throw new Error(`missing synthetic outcome ${next.n}`);
      (samples as Map<number, BreakEven2dSample>).set(next.n, { ...sample, source: 'probe' });
    }
    return { order, size: samples.size };
  };

  it('敌方高地向上探测复现指数倍增、二分与参考档顺序', () => {
    const seq: BreakEven2dSample[] = [winB(15), winB(16), winB(17)];
    const outcomes: Record<number, BreakEven2dSample> = {};
    for (const n of [18, 20, 24, 28, 29]) outcomes[n] = winB(n, 'probe');
    for (const n of [30, 31, 32]) outcomes[n] = winA(n, 'probe');
    const result = runPlan('up', 17, seq, outcomes);
    expect(result.order).toEqual([18, 20, 24, 32, 28, 30, 29, 31]);
  });

  it('梯次阵型向下探测复现长距离收敛与参考档顺序', () => {
    const outcomes: Record<number, BreakEven2dSample> = {};
    for (let n = 1; n <= 120; n++) outcomes[n] = n >= 30 ? winA(n, 'probe') : winB(n, 'probe');
    const result = runPlan('down', 54, [winA(54), winA(55), winA(56)], outcomes);
    expect(result.order).toEqual([53, 51, 47, 39, 23, 31, 27, 29, 30, 28]);
  });

  it('from-cap 先测上限档；上限胜且 1 也胜时两局早停', () => {
    const samples = sampleMap(winA(120, 'probe'));
    expect(planNextProbeCandidate({ samples, direction: 'from-cap', anchor: null })).toEqual({ n: 1, role: 'search' });
    samples.set(1, winA(1, 'probe'));
    expect(planNextProbeCandidate({ samples, direction: 'from-cap', anchor: null })).toBeNull();
  });

  it('from-cap 上限胜、1 未胜后二分闭合，并先补反转前再补反转后参考档', () => {
    const samples = sampleMap(winA(120, 'probe'), winB(1, 'probe'), winB(59, 'probe'), winA(60, 'probe'));
    expect(planNextProbeCandidate({ samples, direction: 'from-cap', anchor: null })).toEqual({ n: 58, role: 'ref' });
    samples.set(58, winB(58, 'probe'));
    expect(planNextProbeCandidate({ samples, direction: 'from-cap', anchor: null })).toEqual({ n: 61, role: 'ref' });
  });

  it('出现非单调反例后立即停止规划，已缓存候选不重复派发', () => {
    const samples = sampleMap(winA(13), unfinished(18), winA(19));
    expect(planNextProbeCandidate({ samples, direction: 'down', anchor: 19 })).toBeNull();
    const monotonic = sampleMap(winB(17), winA(18));
    expect(planNextProbeCandidate({ samples: monotonic, direction: 'up', anchor: 17 })).toEqual({ n: 19, role: 'ref' });
  });
});

describe('breakEven2d 汇总结论派生', () => {
  it('整表阻断优先级最高且无探测与主推荐', () => {
    const fallback = evaluateBreakEven2dEligibility({ quick: quick(16, [15, 16, 17]), buildInput: (n) => inputAt(n, 121) }).tableFallback;
    const result = derive({ tableFallback: fallback, samples: sampleMap(winA(15), winB(16)), autoEligibleNs: [] });
    expect(result.verdict).toMatchObject({ kind: 'ineligible-or-over-cap', sub: 'table-over-cap' });
    expect(result.probeDirection).toBeNull();
    expect(result.primaryTarget).toBeNull();
  });

  it('非单调优先于快速中断以外的普通汇总结论', () => {
    const samples = sampleMap(winA(17), unfinished(18), winA(19));
    const result = derive({ samples, autoEligibleNs: [] });
    expect(result.verdict).toMatchObject({ kind: 'non-monotonic', winSample: { n: 17 }, laterNonWinSample: { n: 18 } });
    expect(result.primaryTarget).toBeNull();
  });

  it('快速中断永远短路，不落入侵顶或探测逻辑', () => {
    const result = derive({ quick: quick(null, [], true), autoEligibleNs: [], samples: new Map() });
    expect(result.verdict).toBeNull();
    expect(result.probeDirection).toBeNull();
    expect(result.primaryTarget).toBeNull();
  });

  it('所有快速行超上限且零样本时只开放 from-cap 探测，不编造结论', () => {
    const result = derive({ quick: quick(121, [121, 122]), autoEligibleNs: [], taskPhase: { status: 'idle' }, samples: new Map() });
    expect(result.verdict).toMatchObject({ kind: 'ineligible-or-over-cap', sub: 'all-rows-over-cap' });
    expect(result.probeDirection).toBe('from-cap');
  });

  it('自动复核缺回包时即使已有相邻反转也不产结论、探测或主推荐', () => {
    const result = derive({ samples: sampleMap(winB(15), winB(16), winA(17)), autoEligibleNs: [15, 16, 17, 18] });
    expect(result.autoIncomplete).toBe(true);
    expect(result.verdict).toBeNull();
    expect(result.probeDirection).toBeNull();
    expect(result.primaryTarget).toBeNull();
  });

  it('到边界正常完成但未找到反转时保留单侧最值探测档', () => {
    const out = derive({
      samples: sampleMap(winB(118, 'probe'), winB(119, 'probe'), winB(120, 'probe')),
      autoEligibleNs: [],
      taskPhase: { status: 'done', mode: 'probe', probeRunsUsed: 3 },
    });
    expect(out.verdict).toMatchObject({ kind: 'ineligible-or-over-cap', sub: 'cap-tested-not-win' });
    expect(out.pinnedNs).toContain(120);
    const bottomWin = derive({
      samples: sampleMap(winA(1, 'probe'), winA(2, 'probe'), winA(3, 'probe')),
      autoEligibleNs: [],
      taskPhase: { status: 'done', mode: 'probe', probeRunsUsed: 3 },
    });
    expect(bottomWin.verdict).toMatchObject({ kind: 'diverged', sub: 'all-win-at-one' });
    expect(bottomWin.pinnedNs).toContain(1);
  });

  it('实测上限档仍全胜不了时给 cap-tested-not-win', () => {
    const result = derive({ samples: sampleMap(winB(118, 'probe'), unfinished(120, 'probe')), autoEligibleNs: [] });
    expect(result.verdict).toMatchObject({ kind: 'ineligible-or-over-cap', sub: 'cap-tested-not-win', testedCapSample: { n: 120 } });
  });

  it('相邻反转且与快速门槛一致且无显式相反时为 consistent，主推荐非回退估计', () => {
    const quickOutcomes = new Map([
      [15, outcome('b')],
      [16, outcome('a')],
      [17, outcome('a')],
    ]);
    const result = derive({ quickOutcomes, samples: sampleMap(winB(15), winA(16), winA(17)) });
    expect(result.verdict).toMatchObject({ kind: 'consistent', reversalPair: [{ n: 15 }, { n: 16 }] });
    expect(result.primaryTarget).toEqual({ n: 16, isFallbackEstimate: false });
    expect(result.pinnedNs).toEqual(expect.arrayContaining([15, 16, 17]));
  });

  it('显式相反优先于门槛数字一致，结论为 opposite 并给差值', () => {
    const quickOutcomes = new Map([
      [15, outcome('b')],
      [16, outcome('a')],
      [17, outcome('a')],
    ]);
    const result = derive({ quickOutcomes, samples: sampleMap(winB(15), winB(16), winA(17)) });
    expect(result.verdict).toMatchObject({ kind: 'opposite', reversalPair: [{ n: 16 }, { n: 17 }], diffFromQuick: 1 });
    expect(result.primaryTarget).toEqual({ n: 17, isFallbackEstimate: false });
  });

  it('相邻反转但无显式相反且偏离快速门槛时为 reversal-non-opposite', () => {
    const q = quick(30, [29, 30, 31]);
    const quickOutcomes = new Map([
      [15, outcome('b')],
      [16, outcome('b')],
      [17, outcome('a')],
    ]);
    const result = derive({ quick: q, quickOutcomes, samples: sampleMap(winB(15), winB(16), winA(17)) });
    expect(result.verdict).toMatchObject({ kind: 'diverged', sub: 'reversal-non-opposite', diffFromQuick: -13 });
    expect(result.primaryTarget).toEqual({ n: 17, isFallbackEstimate: false });
  });

  it('全胜到 1 只在快速门槛也是 1 时 consistent，否则 diverged', () => {
    const samples = sampleMap(winA(1), winA(2), winA(3));
    expect(derive({ quick: quick(1, [1, 2]), samples, autoEligibleNs: [1, 2] }).verdict).toMatchObject({ kind: 'consistent', atLowerBoundOne: true });
    expect(derive({ samples, autoEligibleNs: [] }).verdict).toMatchObject({ kind: 'diverged', sub: 'all-win-at-one' });
  });

  it('全胜未到下边界开放向下探测；全非胜未到上限按是否全是 B 胜区分', () => {
    expect(derive({ samples: sampleMap(winA(15), winA(16), winA(17)) }).probeDirection).toBe('down');
    expect(derive({ samples: sampleMap(winA(15), winA(16), winA(17)) }).verdict).toMatchObject({ sub: 'all-win' });
    expect(derive({ samples: sampleMap(winB(15), winB(16), winB(17)) }).probeDirection).toBe('up');
    expect(derive({ samples: sampleMap(winB(15), winB(16), winB(17)) }).verdict).toMatchObject({ sub: 'all-lose' });
    expect(derive({ samples: sampleMap(winB(15), unfinished(16), winB(17)) }).verdict).toMatchObject({ sub: 'all-non-win' });
  });

  it('混合样本但没有闭合相邻反转时为 bracketed-unclosed，不开放方向按钮', () => {
    const result = derive({ samples: sampleMap(winB(15), winB(16), winB(17), winA(20, 'probe')) });
    expect(result.verdict).toMatchObject({ kind: 'diverged', sub: 'bracketed-unclosed', bracket: [{ n: 17 }, { n: 20 }] });
    expect(result.probeDirection).toBeNull();
  });

  it('stale、probing、quick interrupted 与非单调都禁止主推荐', () => {
    const samples = sampleMap(winB(15), winA(16), winA(17));
    expect(derive({ samples, stale: true }).primaryTarget).toBeNull();
    expect(derive({ samples, taskPhase: { status: 'probing', direction: 'down', completed: 0, budget: 12, currentN: 14 } }).primaryTarget).toBeNull();
  });

  it('行分区固定快速三档、反转参照、当前档、错误与在途档；其余 probe 样本进入更多已测', () => {
    const errors = new Map([[20, { kind: 'error' as const, n: 20, errorKind: 'runtime' as const, message: 'x', source: 'probe' as const }]]);
    const result = deriveBreakEven2dAnalysis({
      quick: quick(16, [15, 16, 17]),
      quickOutcomes: new Map(),
      tableFallback: null,
      autoEligibleNs: [15, 16, 17],
      samples: sampleMap(winB(15), winA(16), winA(17), winA(18, 'probe'), winA(25, 'probe'), winA(30, 'probe')),
      errors,
      taskPhase: { status: 'probing', direction: 'down', completed: 1, budget: 12, currentN: 14 },
      stale: false,
      currentNa: 25,
    });
    expect(result.pinnedNs).toEqual(expect.arrayContaining([14, 15, 16, 17, 18, 20, 25]));
    expect(result.overflowNs).toEqual([30]);
    expect(result.testedCount).toBe(6);
    expect(result.testedRangeText).toBe('15–18、25、30');
  });
});
