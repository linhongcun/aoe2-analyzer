/** 盈亏平衡 2D 视图适配：签名闭环、冻结快照、八态映射、五类逐字结论与输入同源。 */
import { describe, expect, it } from 'vitest';
import type { BreakEvenResult } from '../../src/domain/breakEven';
import type { BreakEven2dSample, BreakEven2dTaskPhase } from '../../src/domain/breakEven2d';
import { deriveBreakEven2dAnalysis } from '../../src/domain/breakEven2d';
import type { GroupOutcome } from '../../src/domain/duel';
import type { Sim2dFallback } from '../../src/domain/sim2d/types';
import {
  breakEvenEntryNote,
  buildBreakEvenRowViews,
  buildBreakEvenSig,
  buildBreakEvenSnapshot,
  buildBreakEvenVerdictView,
  rowStateLabel,
} from '../../src/features/duel/logic/breakEven2dView';
import { resolve, type Resolved } from '../../src/features/duel/logic/duelSide';
import { ctx, units } from './helpers';

const byId = Object.fromEntries(units.map((u) => [u.id, u]));
const side = (en: string, civ: string) => {
  const u = units.find((x) => x.en === en)!;
  const resolved = resolve(ctx, byId, { uid: u.id, civ, age: 4, techs: 'f' }, u.id, 0);
  if ('unavail' in resolved) throw new Error('test unit unavailable');
  return resolved as Resolved;
};
const paladin = () => side('Paladin', 'Franks');
const halberdier = () => side('Halberdier', 'Bulgarians');

const sigBase = {
  mode: 'n' as const,
  aSpec: paladin().spec,
  bSpec: halberdier().spec,
  nb: 27,
  kite: undefined,
  aRelics: 0,
  bRelics: 0,
  elevation: 'flat' as const,
  effectiveTerrain: 'open' as const,
  effectiveStaggered: 'none' as const,
  effectiveFf: true,
  seed: 188329,
};

const contact = { a: [], b: [], meleeAt: null, firstStrike: null, firstFire: null };
const outcome = (winner: 'a' | 'b' | 'draw' | null): GroupOutcome => ({
  status: winner === 'draw' ? 'draw' : winner === null ? 'timeout' : 'win',
  winner,
  aAlive: winner === 'a' ? 2 : 0,
  bAlive: winner === 'b' ? 3 : 0,
  hpLeft: 0,
  duration: 12.34,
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
const sample = (kind: BreakEven2dSample['kind'], n: number, source: 'estimate' | 'probe' = 'estimate'): BreakEven2dSample =>
  kind === 'unfinished'
    ? { kind, stopReason: 'timeout', n, aAlive: 1, bAlive: 1, duration: 69.5, source }
    : ({ kind, n, aAlive: kind === 'win-a' ? 2 : 0, bAlive: kind === 'win-b' ? 3 : 0, duration: 23.5, source } as BreakEven2dSample);
const doneAuto: BreakEven2dTaskPhase = { status: 'done', mode: 'auto', probeRunsUsed: 0 };

describe('breakEven2dView 签名与冻结快照', () => {
  it('签名覆盖高地、地形、友伤、种子、拉扯、圣物与 B 人数', () => {
    const base = buildBreakEvenSig(sigBase);
    expect(buildBreakEvenSig(sigBase)).toBe(base);
    expect(buildBreakEvenSig({ ...sigBase, elevation: 'b' })).not.toBe(base);
    expect(buildBreakEvenSig({ ...sigBase, effectiveTerrain: 'chokepoint' })).not.toBe(base);
    expect(buildBreakEvenSig({ ...sigBase, effectiveStaggered: 'a' })).not.toBe(base);
    expect(buildBreakEvenSig({ ...sigBase, effectiveFf: false })).not.toBe(base);
    expect(buildBreakEvenSig({ ...sigBase, seed: 188330 })).not.toBe(base);
    expect(buildBreakEvenSig({ ...sigBase, kite: { a: true, b: false } })).not.toBe(base);
    expect(buildBreakEvenSig({ ...sigBase, nb: 28 })).not.toBe(base);
    expect(buildBreakEvenSig({ ...sigBase, aRelics: 1 })).not.toBe(base);
  });

  it('快照列出已配置的 2D 特色机制但不声称已触发', () => {
    const snap = buildBreakEvenSnapshot({
      ctx,
      sideA: side('Elite Shrivamsha Rider', 'Gurjaras'),
      sideB: side('Arbalester', 'Britons'),
      mode: 'n',
      nb: 30,
      battle: { env: { elevation: 'flat', terrain: 'open', staggered: 'none' }, friendlyFireOnAllies: true, seed: 188329 },
    });
    expect(snap.conditions).toContain('特色机制 · 充能躲箭盾');
    expect(snap.activeMechNames).toEqual(['充能躲箭盾']);
  });

  it('快照输入与主舞台同源，强制 recordReplay=false 且 1v1 地形开阔', () => {
    const a = paladin();
    const b = halberdier();
    const snap = buildBreakEvenSnapshot({
      ctx,
      sideA: a,
      sideB: b,
      mode: '1',
      nb: 1,
      battle: { env: { elevation: 'b', terrain: 'chokepoint', staggered: 'ab' }, friendlyFireOnAllies: false, seed: 42 },
    });
    expect(snap.envView.effectiveTerrain).toBe('open');
    expect(snap.envView.effectiveStaggered).toBe('none');
    expect(snap.effectiveFf).toBe(true);
    expect(snap.conditions).toContain('B 占高地');
    expect(snap.conditions).toContain('开阔');
    expect(snap.conditions).toContain('友伤不适用');
    const input = snap.buildInput(17);
    expect(input.a[0]?.count).toBe(17);
    expect(input.b[0]?.count).toBe(1);
    expect(input.options?.recordReplay).toBe(false);
    expect(input.options?.seed).toBe(42);
    expect(input.options?.elevation).toBe('b');
    expect(input.options?.formation).toBeUndefined();
    expect(input.options?.terrain).toBeUndefined();
    expect(snap.quickOutcomeAt(16)).toBe(snap.quickOutcomeAt(16));
  });
});

describe('breakEven2dView 入口与单档八态', () => {
  it('收起态整表超限和单位不适用文案均不承诺切入 2D', () => {
    const cap: Sim2dFallback = { status: 'fallback', reason: 'over-unit-cap', side: 'b', limit: 120, message: 'B 方 121 人，超过每侧 120 个实体的上限' };
    expect(breakEvenEntryNote(cap, 121)).toContain('无法进行 2D 复核');
    expect(breakEvenEntryNote(cap, 121)).toContain('仅作开阔平地快速解析估算');
    expect(breakEvenEntryNote(cap, 121)).not.toContain('点击');
    const unitCap: Sim2dFallback = { status: 'fallback', reason: 'missing-collision', side: 'a', unitName: 'x', message: 'A 方 x 缺少单位碰撞数据' };
    expect(breakEvenEntryNote(unitCap, 27)).toContain('缺少单位碰撞数据');
    expect(breakEvenEntryNote(null, 27)).toContain('自动复核上限内的相邻档');
  });

  it('逐行状态互斥并识别显式反胜、局部反转点和额外探测档', () => {
    const samples = new Map<number, BreakEven2dSample>([
      [16, sample('win-b', 16)],
      [17, sample('win-a', 17)],
      [20, sample('draw', 20, 'probe')],
    ]);
    const rows = buildBreakEvenRowViews({
      quick,
      quickOutcomeAt: (n) => outcome(n >= 16 ? 'a' : 'b'),
      samples,
      errors: new Map([[18, { kind: 'error', n: 18, errorKind: 'timeout', message: 'slow', source: 'probe' }]]),
      staticRows: new Map([[121, { kind: 'over-cap', n: 121, limit: 120, side: 'a', message: 'cap' }]]),
      autoEligibleNs: [15, 16, 17],
      taskPhase: { status: 'auto-running', completed: 1, total: 3, currentN: 17 },
      rowNs: [15, 16, 17, 18, 20, 21, 121],
    });
    const byN = new Map(rows.map((row) => [row.n, row]));
    expect(byN.get(15)?.state.kind).toBe('pending');
    expect(byN.get(16)?.stateLabel).toBe('2D A 负（B 胜）');
    expect(byN.get(16)?.opposite).toBe(true);
    expect(byN.get(17)?.stateLabel).toBe('2D A 胜');
    expect(byN.get(17)?.reversalPoint).toBe(true);
    expect(byN.get(18)?.stateLabel).toBe('后台超时');
    expect(byN.get(20)?.stateLabel).toBe('2D 平局');
    expect(byN.get(20)?.source).toBe('probe');
    expect(byN.get(21)?.source).toBe('probe');
    expect(byN.get(121)?.stateLabel).toBe('超 120 上限不可复核');
    expect(rowStateLabel({ kind: 'unfinished', n: 18, stopReason: 'timeout', aAlive: 8, bAlive: 2, duration: 69.5, source: 'estimate' }).detail).toBe(
      '模拟时限已到',
    );
  });
});

describe('breakEven2dView 汇总结论', () => {
  const analysisFor = (samples: BreakEven2dSample[]) => {
    const sampleMap = new Map(samples.map((s) => [s.n, s]));
    return deriveBreakEven2dAnalysis({
      quick,
      quickOutcomes: new Map(samples.map((s) => [s.n, outcome(s.n >= 16 ? 'a' : 'b')])),
      tableFallback: null,
      autoEligibleNs: [15, 16, 17],
      samples: sampleMap,
      errors: new Map(),
      taskPhase: doneAuto,
      stale: false,
      currentNa: null,
    });
  };

  it('相反结论给出局部反转点、差值和局部核实边界', () => {
    const analysis = analysisFor([sample('win-b', 15), sample('win-b', 16), sample('win-a', 17)]);
    const view = buildBreakEvenVerdictView(analysis, quick)!;
    expect(view.title).toBe('与估算相反');
    expect(view.lines.join('\n')).toContain('16 人负，17 人胜。');
    expect(view.lines.join('\n')).toContain('局部反转点为 17 人，比估算多 1 人。');
    expect(view.lines.join('\n')).toContain('仅核实已测档位，未穷举全区间。');
  });

  it('非单调结论优先并保留真实未分胜负措辞', () => {
    const analysis = analysisFor([sample('win-a', 17), sample('unfinished', 18), sample('win-a', 19)]);
    const view = buildBreakEvenVerdictView(analysis, quick)!;
    expect(view.title).toBe('检测到 2D 非单调波动');
    expect(view.lines.join('\n')).toContain('17 人胜，18 人未分胜负。');
    expect(view.lines.join('\n')).toContain('局部取胜不代表更高人数必胜。');
  });

  it('全负与整表上限分别映射到探测入口和诚实边界', () => {
    const lose = analysisFor([sample('win-b', 15), sample('win-b', 16), sample('win-b', 17)]);
    expect(buildBreakEvenVerdictView(lose, quick)?.title).toBe('与估算偏离');
    expect(lose.probeDirection).toBe('up');
    const capAnalysis = deriveBreakEven2dAnalysis({
      quick: { ...quick, rows: [121, 122].map((n) => ({ n, win: false, r: outcome('b') })) },
      quickOutcomes: new Map(),
      tableFallback: null,
      autoEligibleNs: [],
      samples: new Map(),
      errors: new Map(),
      taskPhase: doneAuto,
      stale: false,
      currentNa: null,
    });
    const capView = buildBreakEvenVerdictView(capAnalysis, quick)!;
    expect(capView.title).toBe('估算档超限');
    expect(capView.lines.join('\n')).toContain('可从 120 人开始探测');
    expect(capAnalysis.probeDirection).toBe('from-cap');
  });
});
