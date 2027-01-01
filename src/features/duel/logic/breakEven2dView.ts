/** 盈亏平衡 2D 复核视图适配：签名、冻结快照、输入构造、逐字状态与汇总结论文案。 */
import { civByEn } from '../../../data';
import type { BreakEvenResult } from '../../../domain/breakEven';
import {
  deriveBreakEven2dAnalysis, isOppositeWinner, type BreakEven2dAnalysis, type BreakEven2dRowError,
  type BreakEven2dRowState, type BreakEven2dSample, type BreakEven2dStaticRowState, type BreakEven2dTaskPhase,
} from '../../../domain/breakEven2d';
import type { KiteOptions } from '../../../domain/contactKite';
import { groupFight, type GroupOutcome } from '../../../domain/duel';
import type { DuelElevation, DuelEnvState, DuelStaggered, DuelTerrain } from '../../../domain/duelParams';
import { fmtSide, type SideSpec } from '../../../domain/duelState';
import { collectDuelUnmodeledWithCivGuidance } from './duelModeledStatusCopy';
import { partitionDuelSpecialMechanisms } from '../../../domain/duelUnmodeledPartition';
import { AGE_ZH } from '../../../domain/ratings';
import { SIM2D_MAX_PER_SIDE, type Sim2dFallback, type Sim2dInput } from '../../../domain/sim2d/types';
import type { SimContext } from '../../../domain/simulator';
import { buildDuelBattleEnvView, buildSim2dEnvOptions, type DuelBattleEnvView } from './duelEnvView';
import { formatBreakEvenSide } from './duelKiteView';
import { modeledBasePillLabel } from './duelModeledCopy';
import { unmodeledEntries } from './duelResultHelpers';
import { selectedTechsOf, type Resolved } from './duelSide';
import { formatGameSeconds } from './duelTime';
import { singleDuelHasModeledSplash } from './friendlyFireView';
import { buildSim2dSpecialBundle } from './sim2dSpecialAdapter';

export interface BreakEvenBattleInput { readonly env: DuelEnvState; readonly friendlyFireOnAllies: boolean; readonly seed: number; readonly kite?: KiteOptions }
export interface BreakEvenSideSnapshot { readonly unit: Resolved['u']; readonly civZh: string; readonly unitZh: string; readonly ageZh: string; readonly techLabel: string; readonly relics: number; readonly kite: boolean; readonly text: string }
export interface BreakEvenSnapshot {
  readonly mode: '1' | 'n'; readonly nb: number; readonly sig: string; readonly aSide: BreakEvenSideSnapshot; readonly bSide: BreakEvenSideSnapshot;
  readonly conditions: readonly string[]; readonly envView: DuelBattleEnvView; readonly effectiveFf: boolean; readonly hasModeledSplash: boolean;
  readonly seed: number; readonly kite?: KiteOptions; readonly activeMechNames: readonly string[];
  readonly buildInput: (n: number) => Sim2dInput; readonly quickOutcomeAt: (n: number) => GroupOutcome | null; readonly summaryText: string;
}

export const buildBreakEvenSig = (p: {
  readonly mode: '1' | 'n'; readonly aSpec: SideSpec; readonly bSpec: SideSpec; readonly nb: number; readonly kite?: KiteOptions;
  readonly aRelics: number; readonly bRelics: number; readonly elevation: DuelElevation; readonly effectiveTerrain: DuelTerrain; readonly effectiveStaggered: DuelStaggered; readonly effectiveFf: boolean; readonly seed: number;
}): string => [p.mode, fmtSide(p.aSpec), fmtSide(p.bSpec), p.nb, Number(Boolean(p.kite?.a)), Number(Boolean(p.kite?.b)), p.aRelics, p.bRelics, p.elevation, p.effectiveTerrain, p.effectiveStaggered, Number(p.effectiveFf), p.seed].join('|');

const sideSnapshot = (side: Resolved, kite: boolean): BreakEvenSideSnapshot => ({
  unit: side.u, civZh: civByEn(side.civ)?.zh ?? side.civ, unitZh: side.u.zh, ageZh: AGE_ZH[side.age] ?? '',
  techLabel: Array.isArray(side.spec.techs) ? (side.spec.techs.length ? `自选科技 ${side.sel.size} 项` : '无科技') : side.spec.techs === 'f' ? '满科技' : '当前时代满科技',
  relics: side.relics, kite, text: formatBreakEvenSide(side, kite),
});

export function buildBreakEvenSnapshot(params: { readonly ctx: SimContext; readonly sideA: Resolved; readonly sideB: Resolved; readonly mode: '1' | 'n'; readonly nb: number; readonly battle: BreakEvenBattleInput }): BreakEvenSnapshot {
  const { ctx, sideA, sideB, mode, nb, battle: { env, friendlyFireOnAllies, seed, kite } } = params;
  const envView = buildDuelBattleEnvView({ env, isOneVOne: mode === '1', sideA: { civ: sideA.civ, age: sideA.age, techs: selectedTechsOf(sideA) }, sideB: { civ: sideB.civ, age: sideB.age, techs: selectedTechsOf(sideB) } });
  const hasModeledSplash = singleDuelHasModeledSplash(sideA, sideB);
  const effectiveFf = mode === '1' || !hasModeledSplash ? true : friendlyFireOnAllies;
  const sig = buildBreakEvenSig({ mode, aSpec: sideA.spec, bSpec: sideB.spec, nb, kite, aRelics: sideA.relics, bRelics: sideB.relics, elevation: envView.elevation, effectiveTerrain: envView.effectiveTerrain, effectiveStaggered: envView.effectiveStaggered, effectiveFf, seed });
  const buildInput = (n: number): Sim2dInput => {
    const bundle = buildSim2dSpecialBundle(ctx, [{ resolved: sideA, count: n }], [{ resolved: sideB, count: nb }]);
    return {
      a: bundle.a, b: bundle.b,
      options: { seed, recordReplay: false, friendlyFireOnAllies: effectiveFf, ...(kite ? { kite } : {}), ...(bundle.enabledHookIds.length ? { enabledHookIds: bundle.enabledHookIds } : {}), ...buildSim2dEnvOptions(envView) },
    };
  };
  const firstBundle = buildSim2dSpecialBundle(ctx, [{ resolved: sideA, count: 1 }], [{ resolved: sideB, count: nb }]);
  const { modeled } = partitionDuelSpecialMechanisms(collectDuelUnmodeledWithCivGuidance(unmodeledEntries(sideA, sideB, 1, nb), { omitModeledMeleeTrample: true, omitModeledRangedSplash: true, omitModeledPassThrough: true }), { engineMode: 'sim2d', activeSim2dMechs: firstBundle.activeMechs });
  const mechNames = [...new Set(modeled.flatMap((entry) => entry.mechanisms.map((m) => modeledBasePillLabel(m, entry.unit))))];
  const conditions = [
    envView.elevation === 'a' ? 'A 占高地' : envView.elevation === 'b' ? 'B 占高地' : '平地',
    envView.effectiveTerrain === 'chokepoint' ? '窄口' : '开阔',
    ...(envView.hasAnyStaggered ? [envView.effectiveStaggered === 'ab' ? '双侧散阵' : envView.effectiveStaggered === 'a' ? 'A 散阵，B 标准阵' : 'A 标准阵，B 散阵'] : []),
    mode === '1' || !hasModeledSplash ? '友伤不适用' : effectiveFf ? '友伤开启' : '友伤关闭',
    kite?.a && kite?.b ? '双方拉扯' : kite?.a ? 'A 拉扯' : kite?.b ? 'B 拉扯' : '双方不拉扯',
    `种子 #${seed}`,
    mechNames.length ? `特色机制 · ${mechNames.join('、')}` : '无适用特色机制',
  ];
  const quickCache = new Map<number, GroupOutcome | null>();
  const quickOutcomeAt = (n: number) => {
    if (quickCache.has(n)) return quickCache.get(n)!;
    const r = kite ? groupFight(sideA.F, n, sideB.F, nb, { kite }) : groupFight(sideA.F, n, sideB.F, nb);
    const out = r.status === 'error' ? null : r;
    quickCache.set(n, out);
    return out;
  };
  const aSide = sideSnapshot(sideA, Boolean(kite?.a)), bSide = sideSnapshot(sideB, Boolean(kite?.b));
  return Object.freeze({ mode, nb, sig, aSide, bSide, conditions, envView, effectiveFf, hasModeledSplash, seed, ...(kite ? { kite } : {}), activeMechNames: mechNames, buildInput, quickOutcomeAt, summaryText: `${aSide.text} vs ${bSide.text}` });
}

const unitIneligibleLabel = (reason: Sim2dFallback['reason']) =>
  reason === 'non-repeatable-attack' ? '有单位无法重复普攻' : reason === 'missing-collision' ? '缺少单位碰撞数据' : reason === 'invalid-stats' ? '单位属性无效' : '双方均无法移动进入射程';

export function breakEvenEntryNote(tableFallback: Sim2dFallback | null, nb: number): string {
  if (!tableFallback) return `对阵 B × ${nb}，A 需要多少人？先估算开阔平地上的人数，再保留当前战场环境，自动复核上限内的相邻档。`;
  if (tableFallback.reason === 'over-unit-cap') {
    return `B 方 ${nb} 人，超过每侧 ${tableFallback.limit ?? SIM2D_MAX_PER_SIDE} 个实体的上限，无法进行 2D 复核。仅作开阔平地快速解析估算，不计高地、散阵、窄口、友伤及 2D 特色机制。`;
  }
  return `${unitIneligibleLabel(tableFallback.reason)}（${tableFallback.message}），无法进行 2D 复核，仅作开阔平地快速解析估算。`;
}

export const sampleCompactLabel = (s: BreakEven2dSample) => (s.kind === 'win-a' ? '胜' : s.kind === 'win-b' ? '负' : s.kind === 'draw' ? '平局' : '未分胜负');

export const quickOutcomeLabel = (o: GroupOutcome | null) =>
  !o ? '估算未完成' : o.status === 'win' ? (o.winner === 'a' ? 'A 胜' : 'A 负') : o.status === 'draw' ? '平局' : o.status === 'timeout' ? '达到模拟时限，暂无胜者' : o.status === 'limit' ? '达到计算上限，暂无胜者' : '双方脱离接战，暂无胜者';

export interface BreakEvenRowView {
  readonly n: number; readonly quickOutcome: GroupOutcome | null; readonly quickLabel: string; readonly state: BreakEven2dRowState;
  readonly stateLabel: string; readonly stateDetail: string; readonly opposite: boolean; readonly reversalPoint: boolean; readonly tested: boolean; readonly source: 'estimate' | 'probe';
}

export function rowStateLabel(state: BreakEven2dRowState): { readonly label: string; readonly detail: string } {
  if (state.kind === 'pending') return { label: '复核中', detail: '' };
  if (state.kind === 'win-a') return { label: '2D A 胜', detail: '' };
  if (state.kind === 'win-b') return { label: '2D A 负（B 胜）', detail: '' };
  if (state.kind === 'draw') return { label: '2D 平局', detail: '' };
  if (state.kind === 'unfinished') return { label: '2D 未分胜负', detail: state.stopReason === 'timeout' ? '模拟时限已到' : '双方脱离接战' };
  if (state.kind === 'over-cap') return { label: `超 ${state.limit} 上限不可复核`, detail: '仅估算' };
  if (state.kind === 'ineligible') return { label: '不适用 2D', detail: state.fallback.message };
  if (state.kind === 'error') return { label: state.errorKind === 'timeout' ? '后台超时' : '后台异常', detail: '该档未完成' };
  return { label: '未复核', detail: '' };
}

export function buildBreakEvenRowViews(params: {
  readonly quick: BreakEvenResult; readonly quickOutcomeAt: (n: number) => GroupOutcome | null; readonly samples: ReadonlyMap<number, BreakEven2dSample>;
  readonly errors: ReadonlyMap<number, BreakEven2dRowError>; readonly staticRows: ReadonlyMap<number, BreakEven2dStaticRowState>;
  readonly autoEligibleNs: readonly number[]; readonly taskPhase: BreakEven2dTaskPhase; readonly rowNs: readonly number[];
}): BreakEvenRowView[] {
  const running = params.taskPhase.status === 'auto-running' || params.taskPhase.status === 'probing';
  return params.rowNs.map((n) => {
    const sample = params.samples.get(n), error = params.errors.get(n), staticRow = params.staticRows.get(n);
    const active = running && params.taskPhase.currentN === n;
    const queued = params.taskPhase.status === 'auto-running' && params.autoEligibleNs.includes(n);
    const state: BreakEven2dRowState = sample ?? error ?? staticRow ?? (running && (active || queued) ? { kind: 'pending', n, active } : { kind: 'unreviewed', n });
    const quickRowOutcome = params.quick.rows.find((row) => row.n === n)?.r;
    const quickOutcome = quickRowOutcome ?? params.quickOutcomeAt(n);
    const text = rowStateLabel(state);
    return {
      n, quickOutcome, quickLabel: quickOutcomeLabel(quickOutcome), state, stateLabel: text.label, stateDetail: text.detail,
      opposite: Boolean(sample && quickOutcome && isOppositeWinner(quickOutcome, sample)),
      reversalPoint: state.kind === 'win-a' && Boolean(params.samples.get(n - 1) && params.samples.get(n - 1)!.kind !== 'win-a'),
      tested: Boolean(sample), source: sample?.source ?? (quickRowOutcome ? 'estimate' : 'probe'),
    };
  });
}

export interface BreakEvenVerdictView { readonly title: string; readonly icon: 'check' | 'triangle-alert' | 'info'; readonly tone: 'ok' | 'warn' | 'bad' | 'neutral'; readonly lines: readonly string[] }

const diffLine = (winN: number, quickN: number | null) =>
  quickN === null || winN === quickN ? `局部反转点为 ${winN} 人。` : `局部反转点为 ${winN} 人，比估算${winN > quickN ? '多' : '少'} ${Math.abs(winN - quickN)} 人。`;

export function buildBreakEvenVerdictView(analysis: BreakEven2dAnalysis, quick: BreakEvenResult, nb?: number): BreakEvenVerdictView | null {
  const verdict = analysis.verdict;
  if (!verdict) return null;
  const lines: string[] = [];
  let title: string, icon: BreakEvenVerdictView['icon'], tone: BreakEvenVerdictView['tone'];
  if (verdict.kind === 'consistent') {
    title = '与估算一致'; icon = 'check'; tone = 'ok';
    if (verdict.atLowerBoundOne) lines.push(`${verdict.testedRangeText} 人，A 全胜`, '已到 1 人下限。');
    else if (verdict.reversalPair) lines.push(`${verdict.reversalPair[0].n} 人${sampleCompactLabel(verdict.reversalPair[0])}，${verdict.reversalPair[1].n} 人胜。`);
  } else if (verdict.kind === 'opposite') {
    title = '与估算相反'; icon = 'triangle-alert'; tone = 'warn';
    const [lo, hi] = verdict.reversalPair;
    lines.push(`${lo.n} 人${sampleCompactLabel(lo)}，${hi.n} 人胜。`, diffLine(hi.n, quick.n));
  } else if (verdict.kind === 'non-monotonic') {
    title = '检测到 2D 非单调波动'; icon = 'triangle-alert'; tone = 'bad';
    lines.push(`${verdict.winSample.n} 人胜，${verdict.laterNonWinSample.n} 人${sampleCompactLabel(verdict.laterNonWinSample)}。`, '局部取胜不代表更高人数必胜。');
  } else if (verdict.kind === 'diverged') {
    title = '与估算偏离'; icon = 'info'; tone = 'neutral';
    if (verdict.sub === 'all-lose') lines.push(`${verdict.testedRangeText} 人，A 全负`, '试试更多人数，查找局部反转点。');
    else if (verdict.sub === 'all-non-win') lines.push(`${verdict.testedRangeText} 人，A 均未胜`, '试试更多人数，查找局部反转点。');
    else if (verdict.sub === 'all-win') lines.push(`${verdict.testedRangeText} 人，A 全胜`, '更少的人数也可能取胜。');
    else if (verdict.sub === 'all-win-at-one') lines.push(`${verdict.testedRangeText} 人，A 全胜`, '已到 1 人下限。');
    else if (verdict.reversalPair) lines.push(`${verdict.reversalPair[0].n} 人${sampleCompactLabel(verdict.reversalPair[0])}，${verdict.reversalPair[1].n} 人胜。`, diffLine(verdict.reversalPair[1].n, quick.n));
    else if (verdict.bracket) lines.push(`${verdict.bracket[0].n} 人${sampleCompactLabel(verdict.bracket[0])}，${verdict.bracket[1].n} 人胜，中间仍有未测档位。`);
  } else {
    title = verdict.sub === 'all-rows-over-cap' ? '估算档超限' : verdict.sub === 'cap-tested-not-win' ? '已达复核上限' : '超限或不适用 2D';
    icon = 'info'; tone = 'neutral';
    if (verdict.sub === 'all-rows-over-cap') lines.push(`可从 ${verdict.capLimit} 人开始探测`, '先核实上限档，若 A 胜再向下探测。');
    else if (verdict.sub === 'cap-tested-not-win') lines.push(`已测至 ${verdict.capLimit} 人，未找到相邻反转点。`);
    else if (verdict.sub === 'table-over-cap') lines.push(`B 方 ${nb ?? '?'} 人，超过每侧 ${verdict.capLimit} 个实体的上限，无法进行 2D 复核。`, '仅作开阔平地快速解析估算，不计高地、散阵、窄口、友伤及 2D 特色机制。');
    else lines.push(`${verdict.fallback ? `${unitIneligibleLabel(verdict.fallback.reason)}。` : ''}${verdict.fallback?.message ?? '无法进行 2D 复核'}`, '仅作开阔平地快速解析估算，不计高地、散阵、窄口、友伤及 2D 特色机制。');
  }
  if (analysis.testedCount > 0) lines.push('仅核实已测档位，未穷举全区间。');
  return { title, icon, tone, lines };
}

export const probeButtonLabel = (d: 'up' | 'down' | 'from-cap') =>
  d === 'up' ? '向上探测当前 2D 反转点' : d === 'down' ? '向下探测当前 2D 反转点' : `探测 ${SIM2D_MAX_PER_SIDE} 上限内 2D 反转点`;

export function narrowestKnownLine(samples: ReadonlyMap<number, BreakEven2dSample>): string {
  const sorted = [...samples.values()].sort((a, b) => a.n - b.n);
  if (!sorted.length) return '暂无已测档位';
  const nonWin = sorted.filter((s) => s.kind !== 'win-a').at(-1), win = sorted.find((s) => s.kind === 'win-a');
  if (nonWin && win && nonWin.n < win.n) return `${nonWin.n} 人${sampleCompactLabel(nonWin)}，${win.n} 人胜，中间仍有未测档位`;
  if (sorted.every((s) => s.kind !== 'win-a')) return `最高已测 ${sorted[sorted.length - 1]!.n} 人${sampleCompactLabel(sorted[sorted.length - 1]!)}`;
  if (sorted.every((s) => s.kind === 'win-a')) return `最低已测 ${sorted[0]!.n} 人胜`;
  return `已测 ${sorted[0]!.n}–${sorted[sorted.length - 1]!.n} 人`;
}

export { deriveBreakEven2dAnalysis, formatGameSeconds };
