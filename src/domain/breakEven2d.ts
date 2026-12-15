/**
 * issue 2153：单位 PK 盈亏平衡 2D 复核纯领域层。
 * 只做资格预检、样本分类、非单调检测、定向探测规划与汇总结论派生；不依赖 React 或主线程引擎。
 */
import type { BreakEvenResult } from './breakEven';
import type { GroupOutcome } from './duel';
import { checkSim2dEligibility } from './sim2d/eligibility';
import { SIM2D_MAX_PER_SIDE, type Sim2dFallback, type Sim2dInput, type Sim2dSummary } from './sim2d/types';

export const BREAK_EVEN_2D_MAX_AUTO_RUNS = 3;
export const BREAK_EVEN_2D_MAX_PROBE_RUNS = 12;
export const BREAK_EVEN_2D_PROBE_TIMEOUT_MS = 15_000;
export const BREAK_EVEN_2D_PROBE_STEPS = [1, 2, 4, 8, 16, 32, 64] as const;

export type BreakEven2dRowSource = 'estimate' | 'probe';
export type BreakEven2dProbeDirection = 'up' | 'down' | 'from-cap';

interface BreakEven2dSampleBase {
  readonly n: number;
  readonly aAlive: number;
  readonly bAlive: number;
  readonly duration: number;
  readonly source: BreakEven2dRowSource;
  readonly stochasticRolls?: number;
}

export type BreakEven2dSample =
  | (BreakEven2dSampleBase & { readonly kind: 'win-a' })
  | (BreakEven2dSampleBase & { readonly kind: 'win-b' })
  | (BreakEven2dSampleBase & { readonly kind: 'draw' })
  | (BreakEven2dSampleBase & { readonly kind: 'unfinished'; readonly stopReason: 'timeout' | 'disengaged' });

export interface BreakEven2dRowError {
  readonly kind: 'error';
  readonly n: number;
  readonly errorKind: 'timeout' | 'runtime';
  readonly message: string;
  readonly source: BreakEven2dRowSource;
}

export type BreakEven2dRowState =
  | { readonly kind: 'pending'; readonly n: number; readonly active: boolean }
  | BreakEven2dSample
  | { readonly kind: 'over-cap'; readonly n: number; readonly limit: number; readonly side: 'a' | 'b'; readonly message: string }
  | { readonly kind: 'ineligible'; readonly n: number; readonly fallback: Sim2dFallback }
  | BreakEven2dRowError
  | { readonly kind: 'unreviewed'; readonly n: number };

export type BreakEven2dTaskPhase =
  | { readonly status: 'idle' }
  | { readonly status: 'auto-running'; readonly completed: number; readonly total: number; readonly currentN: number | null }
  | {
      readonly status: 'probing';
      readonly direction: BreakEven2dProbeDirection;
      readonly completed: number;
      readonly budget: number;
      readonly currentN: number | null;
    }
  | { readonly status: 'done'; readonly mode: 'auto' | 'probe'; readonly probeRunsUsed: number }
  | { readonly status: 'cancelled'; readonly mode: 'auto' | 'probe'; readonly direction?: BreakEven2dProbeDirection }
  | { readonly status: 'limit-runs'; readonly direction: BreakEven2dProbeDirection; readonly budget: number }
  | { readonly status: 'limit-timeout'; readonly direction: BreakEven2dProbeDirection; readonly timeoutMs: number }
  | { readonly status: 'error'; readonly mode: 'auto' | 'probe'; readonly direction?: BreakEven2dProbeDirection; readonly error: BreakEven2dRowError };

export type BreakEven2dWinSample = Extract<BreakEven2dSample, { kind: 'win-a' }>;
export type BreakEven2dNonWinSample = Exclude<BreakEven2dSample, { kind: 'win-a' }>;
export type BreakEven2dReversalPair = readonly [BreakEven2dNonWinSample, BreakEven2dWinSample];
export type BreakEven2dStaticRowState = Extract<BreakEven2dRowState, { kind: 'over-cap' | 'ineligible' }>;

export type BreakEven2dVerdict =
  | {
      readonly kind: 'ineligible-or-over-cap';
      readonly sub: 'table-over-cap' | 'table-unit-ineligible' | 'all-rows-over-cap' | 'cap-tested-not-win';
      readonly fallback?: Sim2dFallback;
      readonly capLimit: number;
      readonly testedCapSample?: BreakEven2dSample;
    }
  | { readonly kind: 'non-monotonic'; readonly winSample: BreakEven2dWinSample; readonly laterNonWinSample: BreakEven2dNonWinSample }
  | { readonly kind: 'consistent'; readonly reversalPair: BreakEven2dReversalPair | null; readonly atLowerBoundOne: boolean; readonly testedRangeText: string }
  | { readonly kind: 'opposite'; readonly reversalPair: BreakEven2dReversalPair; readonly diffFromQuick: number | null }
  | {
      readonly kind: 'diverged';
      readonly sub: 'all-lose' | 'all-non-win' | 'all-win' | 'all-win-at-one' | 'reversal-non-opposite' | 'bracketed-unclosed';
      readonly reversalPair?: BreakEven2dReversalPair;
      readonly bracket?: BreakEven2dReversalPair;
      readonly diffFromQuick: number | null;
      readonly testedRangeText: string;
    };

export interface BreakEven2dEligibilityResult {
  readonly tableFallback: Sim2dFallback | null;
  readonly autoEligibleNs: readonly number[];
  readonly staticRows: ReadonlyMap<number, BreakEven2dStaticRowState>;
}

export interface BreakEven2dProbeCandidate {
  readonly n: number;
  readonly role: 'search' | 'ref';
}

export interface DeriveBreakEven2dInput {
  readonly quick: BreakEvenResult;
  readonly quickOutcomes: ReadonlyMap<number, GroupOutcome>;
  readonly tableFallback: Sim2dFallback | null;
  readonly autoEligibleNs: readonly number[];
  readonly samples: ReadonlyMap<number, BreakEven2dSample>;
  readonly errors: ReadonlyMap<number, BreakEven2dRowError>;
  readonly taskPhase: BreakEven2dTaskPhase;
  readonly stale: boolean;
  readonly currentNa: number | null;
  readonly capLimit?: number;
}

export interface BreakEven2dPrimaryTarget {
  readonly n: number;
  readonly isFallbackEstimate: boolean;
}

export interface BreakEven2dAnalysis {
  readonly verdict: BreakEven2dVerdict | null;
  readonly probeDirection: BreakEven2dProbeDirection | null;
  readonly primaryTarget: BreakEven2dPrimaryTarget | null;
  readonly pinnedNs: readonly number[];
  readonly overflowNs: readonly number[];
  readonly testedCount: number;
  readonly testedRangeText: string;
  readonly autoIncomplete: boolean;
  readonly hasExplicitOpposite: boolean;
  readonly nonMonotonic: ReturnType<typeof findNonMonotonicCounterexample>;
  readonly reversalPair: ReturnType<typeof findAdjacentReversalPair>;
}

type WinSample = BreakEven2dWinSample;
type NonWinSample = BreakEven2dNonWinSample;
type ReversalPair = BreakEven2dReversalPair;

const sortedSamples = (samples: ReadonlyMap<number, BreakEven2dSample>) => [...samples.values()].sort((x, y) => x.n - y.n);
export const isSampleWinA = (sample: BreakEven2dSample): sample is WinSample => sample.kind === 'win-a';

const overCapState = (n: number, limit: number, side: 'a' | 'b', message: string): BreakEven2dStaticRowState => ({
  kind: 'over-cap',
  n,
  limit,
  side,
  message,
});

/** 逐行静态预检：整表已通过时，把可自动复核的相邻档与逐行超限/不适用档分开。 */
export function selectAutoReviewCandidates(params: {
  readonly quick: BreakEvenResult;
  readonly buildInput: (n: number) => Sim2dInput;
  readonly capLimit?: number;
}): { readonly autoEligibleNs: readonly number[]; readonly staticRows: ReadonlyMap<number, BreakEven2dStaticRowState> } {
  const capLimit = params.capLimit ?? SIM2D_MAX_PER_SIDE;
  const staticRows = new Map<number, BreakEven2dStaticRowState>();
  const eligible: number[] = [];
  if (params.quick.interrupted) return { autoEligibleNs: eligible, staticRows };
  const rows = [...params.quick.rows].sort((x, y) => x.n - y.n).slice(0, BREAK_EVEN_2D_MAX_AUTO_RUNS);
  for (const row of rows) {
    if (row.n > capLimit) {
      staticRows.set(row.n, overCapState(row.n, capLimit, 'a', `A 方 ${row.n} 人，超过每侧 ${capLimit} 个实体的上限`));
      continue;
    }
    const fallback = checkSim2dEligibility(params.buildInput(row.n));
    if (fallback) {
      if (fallback.reason === 'over-unit-cap') {
        staticRows.set(row.n, overCapState(row.n, fallback.limit ?? capLimit, fallback.side === 'b' ? 'b' : 'a', fallback.message));
      } else {
        staticRows.set(row.n, { kind: 'ineligible', n: row.n, fallback });
      }
      continue;
    }
    eligible.push(row.n);
  }
  return { autoEligibleNs: eligible, staticRows };
}

/** 0ms 资格预检：先以候选 A=1 检查整表，通过后逐行检查；任何整表阻断都使自动复核队列为空。 */
export function evaluateBreakEven2dEligibility(params: {
  readonly quick: BreakEvenResult;
  readonly buildInput: (n: number) => Sim2dInput;
  readonly capLimit?: number;
}): BreakEven2dEligibilityResult {
  const tableFallback = checkSim2dEligibility(params.buildInput(1));
  if (tableFallback) {
    const entry = (n: number): BreakEven2dStaticRowState =>
      tableFallback.reason === 'over-unit-cap'
        ? overCapState(n, tableFallback.limit ?? params.capLimit ?? SIM2D_MAX_PER_SIDE, tableFallback.side === 'b' ? 'b' : 'a', tableFallback.message)
        : { kind: 'ineligible', n, fallback: tableFallback };
    return { tableFallback, autoEligibleNs: [], staticRows: new Map(params.quick.rows.map((row) => [row.n, entry(row.n)])) };
  }
  const rowSelection = selectAutoReviewCandidates(params);
  return { tableFallback: null, autoEligibleNs: rowSelection.autoEligibleNs, staticRows: rowSelection.staticRows };
}

export function classifySim2dSummaryToSample(
  n: number,
  summary: Sim2dSummary & { readonly stochasticRolls?: number },
  source: BreakEven2dRowSource,
): BreakEven2dSample {
  const base = {
    n,
    aAlive: summary.a.total.alive,
    bAlive: summary.b.total.alive,
    duration: summary.duration,
    source,
    ...(summary.stochasticRolls !== undefined ? { stochasticRolls: summary.stochasticRolls } : {}),
  };
  if (summary.status === 'win' && summary.winner === 'a') return { ...base, kind: 'win-a' };
  if (summary.status === 'win' && summary.winner === 'b') return { ...base, kind: 'win-b' };
  if (summary.status === 'draw' || summary.winner === 'draw') return { ...base, kind: 'draw' };
  return { ...base, kind: 'unfinished', stopReason: summary.status === 'disengaged' ? 'disengaged' : 'timeout' };
}

export function isOppositeWinner(quick: GroupOutcome, sample: BreakEven2dSample): boolean {
  const quickWinner = quick.status === 'win' ? quick.winner : null;
  const simWinner = sample.kind === 'win-a' ? 'a' : sample.kind === 'win-b' ? 'b' : null;
  return quickWinner !== null && simWinner !== null && quickWinner !== simWinner;
}

/** 全样本非单调反例：优先返回人数紧邻的低档胜、高档未胜，其次返回排序后首个反例。 */
export function findNonMonotonicCounterexample(
  samples: ReadonlyMap<number, BreakEven2dSample>,
): { readonly winSample: WinSample; readonly laterNonWinSample: NonWinSample } | null {
  const sorted = sortedSamples(samples);
  for (let i = 0; i + 1 < sorted.length; i++) {
    const cur = sorted[i]!;
    const next = sorted[i + 1]!;
    if (cur.kind === 'win-a' && next.kind !== 'win-a' && next.n === cur.n + 1) {
      return { winSample: cur, laterNonWinSample: next };
    }
  }
  for (let i = 0; i + 1 < sorted.length; i++) {
    const cur = sorted[i]!;
    const next = sorted[i + 1]!;
    if (cur.kind === 'win-a' && next.kind !== 'win-a') return { winSample: cur, laterNonWinSample: next };
  }
  return null;
}

export function findAdjacentReversalPair(samples: ReadonlyMap<number, BreakEven2dSample>): ReversalPair | null {
  const sorted = sortedSamples(samples);
  for (let i = 0; i + 1 < sorted.length; i++) {
    const lo = sorted[i]!;
    const hi = sorted[i + 1]!;
    if (lo.kind !== 'win-a' && hi.kind === 'win-a' && hi.n === lo.n + 1) return [lo, hi];
  }
  return null;
}

/** 只合并真实相邻人数的连续段；未测空隙用顿号分隔，绝不跨空隙写区间。 */
export function formatContiguousRanges(ns: readonly number[]): string {
  const sorted = [...new Set(ns)].sort((a, b) => a - b);
  if (!sorted.length) return '';
  const parts: string[] = [];
  let start = sorted[0]!;
  let prev = start;
  const flush = () => parts.push(start === prev ? `${start}` : `${start}–${prev}`);
  for (let i = 1; i < sorted.length; i++) {
    const n = sorted[i]!;
    if (n === prev + 1) prev = n;
    else {
      flush();
      start = prev = n;
    }
  }
  flush();
  return parts.join('、');
}

/** 无状态缓存复用探测规划器；anchor 必须固定为初始自动复核边界，from-cap 固定为 null。 */
export function planNextProbeCandidate(params: {
  readonly samples: ReadonlyMap<number, BreakEven2dSample>;
  readonly direction: BreakEven2dProbeDirection;
  readonly anchor: number | null;
  readonly capLimit?: number;
}): BreakEven2dProbeCandidate | null {
  const capLimit = params.capLimit ?? SIM2D_MAX_PER_SIDE;
  const { samples, direction, anchor } = params;
  if (findNonMonotonicCounterexample(samples)) return null;
  const sorted = sortedSamples(samples);
  let loSample: NonWinSample | null = null;
  let hiSample: WinSample | null = null;
  for (const sample of sorted) {
    if (sample.kind === 'win-a') {
      if (!hiSample || sample.n < hiSample.n) hiSample = sample;
    } else if (!loSample || sample.n > loSample.n) {
      loSample = sample;
    }
  }
  const lo = loSample?.n ?? null;
  const hi = hiSample?.n ?? null;

  if (lo !== null && hi !== null && hi - lo === 1) {
    if (direction === 'up') {
      const ref = hi + 1;
      if (ref <= capLimit && !samples.has(ref)) return { n: ref, role: 'ref' };
    } else if (direction === 'down') {
      const ref = lo - 1;
      if (ref >= 1 && !samples.has(ref)) return { n: ref, role: 'ref' };
    } else {
      const before = lo - 1;
      if (before >= 1 && !samples.has(before)) return { n: before, role: 'ref' };
      const after = hi + 1;
      if (after <= capLimit && !samples.has(after)) return { n: after, role: 'ref' };
    }
    return null;
  }

  if (lo !== null && hi !== null && hi - lo > 1) {
    return { n: Math.floor((lo + hi) / 2), role: 'search' };
  }

  if (direction === 'from-cap') {
    if (!samples.has(capLimit)) return { n: capLimit, role: 'search' };
    if (samples.get(capLimit)!.kind !== 'win-a') return null;
    if (!samples.has(1)) return { n: 1, role: 'search' };
    return null;
  }

  if (direction === 'up') {
    if (lo !== null && lo >= capLimit) return null;
    let cur = anchor ?? lo ?? 1;
    for (const step of BREAK_EVEN_2D_PROBE_STEPS) {
      const cand = Math.min(capLimit, cur + step);
      if (!samples.has(cand)) return { n: cand, role: 'search' };
      cur = cand;
      if (cur >= capLimit) return null;
    }
    return null;
  }

  if (hi !== null && hi <= 1) return null;
  let cur = anchor ?? hi ?? capLimit;
  for (const step of BREAK_EVEN_2D_PROBE_STEPS) {
    const cand = Math.max(1, cur - step);
    if (!samples.has(cand)) return { n: cand, role: 'search' };
    cur = cand;
    if (cur <= 1) return null;
  }
  return null;
}

/** 派生 5 类汇总结论、探测方向、唯一主推荐与显隐行分区；缺回包时不产出结论或推荐。 */
export function deriveBreakEven2dAnalysis(input: DeriveBreakEven2dInput): BreakEven2dAnalysis {
  const capLimit = input.capLimit ?? SIM2D_MAX_PER_SIDE;
  const sorted = sortedSamples(input.samples);
  const testedNs = sorted.map((s) => s.n);
  const testedRangeText = formatContiguousRanges(testedNs);
  const autoIncomplete = input.taskPhase.status === 'auto-running' || input.autoEligibleNs.some((n) => !input.samples.has(n));
  const nonMonotonic = findNonMonotonicCounterexample(input.samples);
  const reversalPair = nonMonotonic === null ? findAdjacentReversalPair(input.samples) : null;
  let hasExplicitOpposite = false;
  for (const [n, sample] of input.samples) {
    const quick = input.quickOutcomes.get(n);
    if (quick && isOppositeWinner(quick, sample)) {
      hasExplicitOpposite = true;
      break;
    }
  }
  const base = { autoIncomplete, hasExplicitOpposite, nonMonotonic, reversalPair, testedRangeText };
  const finish = (
    verdict: BreakEven2dVerdict | null,
    probeDirection: BreakEven2dProbeDirection | null,
    primaryTarget: BreakEven2dPrimaryTarget | null,
  ): BreakEven2dAnalysis => {
    const analysis: BreakEven2dAnalysis = { verdict, probeDirection, primaryTarget, pinnedNs: [], overflowNs: [], testedCount: input.samples.size, ...base };
    const pinned = new Set<number>();
    for (const row of input.quick.rows) pinned.add(row.n);
    const addIfSample = (n: number) => {
      if (input.samples.has(n)) pinned.add(n);
    };
    if (reversalPair) {
      pinned.add(reversalPair[0].n);
      pinned.add(reversalPair[1].n);
      addIfSample(reversalPair[0].n - 1);
      addIfSample(reversalPair[1].n + 1);
    }
    if (nonMonotonic) {
      pinned.add(nonMonotonic.winSample.n);
      pinned.add(nonMonotonic.laterNonWinSample.n);
      addIfSample(nonMonotonic.winSample.n - 1);
      addIfSample(nonMonotonic.winSample.n + 1);
      addIfSample(nonMonotonic.laterNonWinSample.n - 1);
      addIfSample(nonMonotonic.laterNonWinSample.n + 1);
    }
    if (input.currentNa !== null && input.samples.has(input.currentNa)) pinned.add(input.currentNa);
    if (verdict?.kind === 'diverged' && verdict.bracket) {
      pinned.add(verdict.bracket[0].n);
      pinned.add(verdict.bracket[1].n);
    } else {
      const direction =
        input.taskPhase.status === 'probing' || input.taskPhase.status === 'limit-runs' || input.taskPhase.status === 'limit-timeout'
          ? input.taskPhase.direction
          : (input.taskPhase.status === 'cancelled' || input.taskPhase.status === 'error') && input.taskPhase.mode === 'probe'
            ? input.taskPhase.direction
            : input.taskPhase.status === 'done' && input.taskPhase.mode === 'probe'
              ? probeDirection
              : undefined;
      const probeSamples = sorted.filter((sample) => sample.source === 'probe');
      if (direction === 'up' && probeSamples.length) pinned.add(probeSamples[probeSamples.length - 1]!.n);
      if (direction === 'down' && probeSamples.length) pinned.add(probeSamples[0]!.n);
      if (direction === 'from-cap' && probeSamples.length) {
        pinned.add(probeSamples[0]!.n);
        pinned.add(probeSamples[probeSamples.length - 1]!.n);
      }
      if (!direction && probeSamples.length) {
        const everyWin = sorted.length > 0 && sorted.every(isSampleWinA);
        const everyNonWin = sorted.length > 0 && sorted.every((sample) => !isSampleWinA(sample));
        if (everyWin && sorted[0]!.n === 1) pinned.add(probeSamples[0]!.n);
        if (everyNonWin && sorted[sorted.length - 1]!.n === capLimit) pinned.add(probeSamples[probeSamples.length - 1]!.n);
      }
    }
    for (const n of input.errors.keys()) pinned.add(n);
    for (const n of input.autoEligibleNs) if (!input.samples.has(n)) pinned.add(n);
    if ((input.taskPhase.status === 'auto-running' || input.taskPhase.status === 'probing') && input.taskPhase.currentN !== null) {
      pinned.add(input.taskPhase.currentN);
    }
    const overflowNs = sorted.filter((s) => s.source === 'probe' && !pinned.has(s.n)).map((s) => s.n);
    return { ...analysis, pinnedNs: [...pinned].sort((a, b) => a - b), overflowNs };
  };

  if (input.tableFallback) {
    const overCap = input.tableFallback.reason === 'over-unit-cap';
    return finish(
      { kind: 'ineligible-or-over-cap', sub: overCap ? 'table-over-cap' : 'table-unit-ineligible', fallback: input.tableFallback, capLimit },
      null,
      null,
    );
  }
  if (nonMonotonic) {
    return finish({ kind: 'non-monotonic', winSample: nonMonotonic.winSample, laterNonWinSample: nonMonotonic.laterNonWinSample }, null, null);
  }
  if (input.quick.interrupted) return finish(null, null, null);
  const notRunning = input.taskPhase.status !== 'auto-running' && input.taskPhase.status !== 'probing';
  if (input.autoEligibleNs.length === 0 && input.samples.size === 0) {
    return finish({ kind: 'ineligible-or-over-cap', sub: 'all-rows-over-cap', capLimit }, notRunning ? 'from-cap' : null, null);
  }
  if (autoIncomplete) return finish(null, null, null);

  const minTested = testedNs[0] ?? null;
  const maxTested = testedNs.length ? testedNs[testedNs.length - 1]! : null;
  const allWin = sorted.length > 0 && sorted.every(isSampleWinA);
  const allNonWin = sorted.length > 0 && sorted.every((s) => !isSampleWinA(s));
  const diffOf = (winN: number | null) => (input.quick.n !== null && winN !== null ? winN - input.quick.n : null);

  if (allNonWin && maxTested === capLimit) {
    const capSample = input.samples.get(capLimit);
    return finish({ kind: 'ineligible-or-over-cap', sub: 'cap-tested-not-win', capLimit, ...(capSample ? { testedCapSample: capSample } : {}) }, null, null);
  }

  let verdict: BreakEven2dVerdict | null = null;
  let probeDirection: BreakEven2dProbeDirection | null = null;
  if (reversalPair) {
    const winN = reversalPair[1].n;
    if (input.quick.n !== null && winN === input.quick.n && !hasExplicitOpposite) {
      verdict = { kind: 'consistent', reversalPair, atLowerBoundOne: false, testedRangeText };
    } else if (hasExplicitOpposite) {
      verdict = { kind: 'opposite', reversalPair, diffFromQuick: diffOf(winN) };
    } else {
      verdict = { kind: 'diverged', sub: 'reversal-non-opposite', reversalPair, diffFromQuick: diffOf(winN), testedRangeText };
    }
  } else if (allWin && minTested === 1) {
    verdict =
      input.quick.n === 1 && !hasExplicitOpposite
        ? { kind: 'consistent', reversalPair: null, atLowerBoundOne: true, testedRangeText }
        : { kind: 'diverged', sub: 'all-win-at-one', diffFromQuick: diffOf(minTested), testedRangeText };
  } else if (allWin && minTested !== null && minTested > 1) {
    verdict = { kind: 'diverged', sub: 'all-win', diffFromQuick: diffOf(minTested), testedRangeText };
    if (input.taskPhase.status === 'done') probeDirection = 'down';
  } else if (allNonWin && maxTested !== null && maxTested < capLimit) {
    verdict = {
      kind: 'diverged',
      sub: sorted.every((s) => s.kind === 'win-b') ? 'all-lose' : 'all-non-win',
      diffFromQuick: null,
      testedRangeText,
    };
    if (input.taskPhase.status === 'done') probeDirection = 'up';
  } else if (sorted.length > 0) {
    let lo: NonWinSample | null = null;
    let hi: WinSample | null = null;
    for (const sample of sorted) {
      if (sample.kind === 'win-a') {
        if (!hi || sample.n < hi.n) hi = sample;
      } else if (!lo || sample.n > lo.n) lo = sample;
    }
    if (lo && hi && lo.n < hi.n) {
      verdict = { kind: 'diverged', sub: 'bracketed-unclosed', bracket: [lo, hi], diffFromQuick: diffOf(hi.n), testedRangeText };
    }
  }

  let primaryTarget: BreakEven2dPrimaryTarget | null = null;
  if (!input.stale && !input.quick.interrupted && !input.tableFallback && !autoIncomplete && input.taskPhase.status !== 'probing') {
    if (reversalPair) primaryTarget = { n: reversalPair[1].n, isFallbackEstimate: false };
    else if (input.taskPhase.status === 'done' && input.quick.n !== null && input.samples.has(input.quick.n)) {
      primaryTarget = { n: input.quick.n, isFallbackEstimate: verdict?.kind !== 'consistent' };
    }
  }
  return finish(verdict, probeDirection, primaryTarget);
}
