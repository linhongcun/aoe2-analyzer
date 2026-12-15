/** 盈亏平衡 2D 复核视图适配：签名、冻结快照、输入构造、逐字状态与汇总结论文案。 */
import { civByEn } from '../../../data';
import type { BreakEvenResult } from '../../../domain/breakEven';
import {
  deriveBreakEven2dAnalysis,
  isOppositeWinner,
  type BreakEven2dAnalysis,
  type BreakEven2dRowError,
  type BreakEven2dRowState,
  type BreakEven2dSample,
  type BreakEven2dStaticRowState,
  type BreakEven2dTaskPhase,
} from '../../../domain/breakEven2d';
import type { KiteOptions } from '../../../domain/contactKite';
import { groupFight, type GroupOutcome } from '../../../domain/duel';
import type { DuelEnvState, DuelElevation, DuelTerrainFormation } from '../../../domain/duelParams';
import { fmtSide, type SideSpec } from '../../../domain/duelState';
import { collectDuelUnmodeled, partitionDuelSpecialMechanisms } from '../../../domain/duelUnmodeled';
import { SIM2D_MAX_PER_SIDE, type Sim2dFallback, type Sim2dInput } from '../../../domain/sim2d/types';
import type { SimContext } from '../../../domain/simulator';
import { AGE_ZH } from '../../../domain/ratings';
import { buildDuelBattleEnvView, buildSim2dEnvOptions, type DuelBattleEnvView } from './duelEnvView';
import { formatBreakEvenSide } from './duelKiteView';
import { modeledBasePillLabel } from './duelModeledCopy';
import { unmodeledEntries } from './duelResultHelpers';
import { selectedTechsOf, type Resolved } from './duelSide';
import { singleDuelHasModeledSplash } from './friendlyFireView';
import { buildSim2dSpecialBundle } from './sim2dSpecialAdapter';
import { formatGameSeconds } from './duelTime';

export interface BreakEvenBattleInput {
  readonly env: DuelEnvState;
  readonly friendlyFireOnAllies: boolean;
  readonly seed: number;
  readonly kite?: KiteOptions;
}

export interface BreakEvenSideSnapshot {
  readonly unit: Resolved['u'];
  readonly civZh: string;
  readonly unitZh: string;
  readonly ageZh: string;
  readonly techLabel: string;
  readonly relics: number;
  readonly kite: boolean;
  readonly text: string;
}

export interface BreakEvenSnapshot {
  readonly mode: '1' | 'n';
  readonly nb: number;
  readonly sig: string;
  readonly aSide: BreakEvenSideSnapshot;
  readonly bSide: BreakEvenSideSnapshot;
  readonly conditions: readonly string[];
  readonly envView: DuelBattleEnvView;
  readonly effectiveFf: boolean;
  readonly hasModeledSplash: boolean;
  readonly seed: number;
  readonly kite?: KiteOptions;
  readonly activeMechNames: readonly string[];
  readonly buildInput: (n: number) => Sim2dInput;
  readonly quickOutcomeAt: (n: number) => GroupOutcome | null;
  readonly summaryText: string;
}

export function buildBreakEvenSig(p: {
  readonly mode: '1' | 'n';
  readonly aSpec: SideSpec;
  readonly bSpec: SideSpec;
  readonly nb: number;
  readonly kite?: KiteOptions;
  readonly aRelics: number;
  readonly bRelics: number;
  readonly elevation: DuelElevation;
  readonly effectiveTf: DuelTerrainFormation;
  readonly effectiveFf: boolean;
  readonly seed: number;
}): string {
  return [
    p.mode,
    fmtSide(p.aSpec),
    fmtSide(p.bSpec),
    p.nb,
    Number(Boolean(p.kite?.a)),
    Number(Boolean(p.kite?.b)),
    p.aRelics,
    p.bRelics,
    p.elevation,
    p.effectiveTf,
    Number(p.effectiveFf),
    p.seed,
  ].join('|');
}

const techLabelOf = (side: Resolved) =>
  Array.isArray(side.spec.techs) ? (side.spec.techs.length ? `自选科技 ${side.sel.size} 项` : '无科技') : side.spec.techs === 'f' ? '满科技' : '当前时代满科技';

function sideSnapshot(side: Resolved, kite: boolean): BreakEvenSideSnapshot {
  return {
    unit: side.u,
    civZh: civByEn(side.civ)?.zh ?? side.civ,
    unitZh: side.u.zh,
    ageZh: AGE_ZH[side.age] ?? '',
    techLabel: techLabelOf(side),
    relics: side.relics,
    kite,
    text: formatBreakEvenSide(side, kite),
  };
}

/** 由当前完整输入构造不可变快照；快速完成时捕获后，变灰期绝不混入新参数。 */
export function buildBreakEvenSnapshot(params: {
  readonly ctx: SimContext;
  readonly sideA: Resolved;
  readonly sideB: Resolved;
  readonly mode: '1' | 'n';
  readonly nb: number;
  readonly battle: BreakEvenBattleInput;
}): BreakEvenSnapshot {
  const { ctx, sideA, sideB, mode, nb, battle } = params;
  const { env, friendlyFireOnAllies, seed, kite } = battle;
  const envView = buildDuelBattleEnvView({
    env,
    isOneVOne: mode === '1',
    sideA: { civ: sideA.civ, age: sideA.age, techs: selectedTechsOf(sideA) },
    sideB: { civ: sideB.civ, age: sideB.age, techs: selectedTechsOf(sideB) },
  });
  const hasModeledSplash = singleDuelHasModeledSplash(sideA, sideB);
  const effectiveFf = mode === '1' || !hasModeledSplash ? true : friendlyFireOnAllies;
  const sig = buildBreakEvenSig({
    mode,
    aSpec: sideA.spec,
    bSpec: sideB.spec,
    nb,
    kite,
    aRelics: sideA.relics,
    bRelics: sideB.relics,
    elevation: envView.elevation,
    effectiveTf: envView.effectiveTf,
    effectiveFf,
    seed,
  });
  const buildInput = (n: number): Sim2dInput => {
    const bundle = buildSim2dSpecialBundle(ctx, [{ resolved: sideA, count: n }], [{ resolved: sideB, count: nb }]);
    return {
      a: bundle.a,
      b: bundle.b,
      options: {
        seed,
        recordReplay: false,
        friendlyFireOnAllies: effectiveFf,
        ...(kite ? { kite } : {}),
        ...(bundle.enabledHookIds.length ? { enabledHookIds: bundle.enabledHookIds } : {}),
        ...buildSim2dEnvOptions(envView),
      },
    };
  };
  const firstBundle = buildSim2dSpecialBundle(ctx, [{ resolved: sideA, count: 1 }], [{ resolved: sideB, count: nb }]);
  const allItems = collectDuelUnmodeled(unmodeledEntries(sideA, sideB, 1, nb), {
    omitModeledMeleeTrample: true,
    omitModeledRangedSplash: true,
    omitModeledPassThrough: true,
  });
  const { modeled } = partitionDuelSpecialMechanisms(allItems, { engineMode: 'sim2d', activeSim2dMechs: firstBundle.activeMechs });
  const mechNames: string[] = [];
  for (const entry of modeled) {
    for (const mech of entry.mechanisms) {
      const label = modeledBasePillLabel(mech, entry.unit);
      if (!mechNames.includes(label)) mechNames.push(label);
    }
  }
  const elevationLabel = envView.elevation === 'a' ? 'A 占高地' : envView.elevation === 'b' ? 'B 占高地' : '平地';
  const terrainLabel = envView.effectiveTf === 'staggered' ? '散阵' : envView.effectiveTf === 'chokepoint' ? '窄口' : '开阔';
  const ffLabel = mode === '1' || !hasModeledSplash ? '友伤不适用' : effectiveFf ? '友伤开启' : '友伤关闭';
  const kiteLabel = kite?.a && kite?.b ? '双方拉扯' : kite?.a ? 'A 拉扯' : kite?.b ? 'B 拉扯' : '双方不拉扯';
  const conditions = [
    elevationLabel,
    terrainLabel,
    ffLabel,
    kiteLabel,
    `种子 #${seed}`,
    mechNames.length ? `特色机制 · ${mechNames.join('、')}` : '无适用特色机制',
  ];
  const quickCache = new Map<number, GroupOutcome | null>();
  const quickOutcomeAt = (n: number) => {
    if (quickCache.has(n)) return quickCache.get(n)!;
    const result = kite ? groupFight(sideA.F, n, sideB.F, nb, { kite }) : groupFight(sideA.F, n, sideB.F, nb);
    const outcome = result.status === 'error' ? null : result;
    quickCache.set(n, outcome);
    return outcome;
  };
  const aSide = sideSnapshot(sideA, Boolean(kite?.a));
  const bSide = sideSnapshot(sideB, Boolean(kite?.b));
  return Object.freeze({
    mode,
    nb,
    sig,
    aSide,
    bSide,
    conditions,
    envView,
    effectiveFf,
    hasModeledSplash,
    seed,
    ...(kite ? { kite } : {}),
    activeMechNames: mechNames,
    buildInput,
    quickOutcomeAt,
    summaryText: `${aSide.text} vs ${bSide.text}`,
  });
}

function unitIneligibleLabel(reason: Sim2dFallback['reason']): string {
  return reason === 'non-repeatable-attack'
    ? '有单位无法重复普攻'
    : reason === 'missing-collision'
      ? '缺少单位碰撞数据'
      : reason === 'invalid-stats'
        ? '单位属性无效'
        : '双方均无法移动进入射程';
}

export function breakEvenEntryNote(tableFallback: Sim2dFallback | null, nb: number): string {
  if (!tableFallback) return `对阵 B × ${nb}，A 需要多少人？先估算开阔平地上的人数，再保留当前战场环境，自动复核上限内的相邻档。`;
  if (tableFallback.reason === 'over-unit-cap') {
    const limit = tableFallback.limit ?? SIM2D_MAX_PER_SIDE;
    return `B 方 ${nb} 人，超过每侧 ${limit} 个实体的上限，无法进行 2D 复核。仅作开阔平地快速解析估算，不计高地、散阵、窄口、友伤及 2D 特色机制。`;
  }
  return `${unitIneligibleLabel(tableFallback.reason)}（${tableFallback.message}），无法进行 2D 复核，仅作开阔平地快速解析估算。`;
}

export const sampleCompactLabel = (sample: BreakEven2dSample) =>
  sample.kind === 'win-a' ? '胜' : sample.kind === 'win-b' ? '负' : sample.kind === 'draw' ? '平局' : '未分胜负';

export function quickOutcomeLabel(outcome: GroupOutcome | null): string {
  if (!outcome) return '估算未完成';
  if (outcome.status === 'win') return outcome.winner === 'a' ? 'A 胜' : 'A 负';
  if (outcome.status === 'draw') return '平局';
  if (outcome.status === 'timeout') return '达到模拟时限，暂无胜者';
  if (outcome.status === 'limit') return '达到计算上限，暂无胜者';
  return '双方脱离接战，暂无胜者';
}

export interface BreakEvenRowView {
  readonly n: number;
  readonly quickOutcome: GroupOutcome | null;
  readonly quickLabel: string;
  readonly state: BreakEven2dRowState;
  readonly stateLabel: string;
  readonly stateDetail: string;
  readonly opposite: boolean;
  readonly reversalPoint: boolean;
  readonly tested: boolean;
  readonly source: 'estimate' | 'probe';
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

/** 汇总 quick / static / pending / error / sample 为每行互斥状态，并计算反胜与局部反转标签。 */
export function buildBreakEvenRowViews(params: {
  readonly quick: BreakEvenResult;
  readonly quickOutcomeAt: (n: number) => GroupOutcome | null;
  readonly samples: ReadonlyMap<number, BreakEven2dSample>;
  readonly errors: ReadonlyMap<number, BreakEven2dRowError>;
  readonly staticRows: ReadonlyMap<number, BreakEven2dStaticRowState>;
  readonly autoEligibleNs: readonly number[];
  readonly taskPhase: BreakEven2dTaskPhase;
  readonly rowNs: readonly number[];
}): BreakEvenRowView[] {
  const running = params.taskPhase.status === 'auto-running' || params.taskPhase.status === 'probing';
  return params.rowNs.map((n) => {
    const sample = params.samples.get(n);
    const error = params.errors.get(n);
    const staticRow = params.staticRows.get(n);
    const active = (params.taskPhase.status === 'auto-running' || params.taskPhase.status === 'probing') && params.taskPhase.currentN === n;
    const queued = params.taskPhase.status === 'auto-running' && params.autoEligibleNs.includes(n);
    const state: BreakEven2dRowState =
      sample ?? error ?? staticRow ?? (running && (active || queued) ? { kind: 'pending', n, active } : { kind: 'unreviewed', n });
    const quickRowOutcome = params.quick.rows.find((row) => row.n === n)?.r;
    const quickOutcome = quickRowOutcome ?? params.quickOutcomeAt(n);
    const text = rowStateLabel(state);
    const reversalPoint = state.kind === 'win-a' && Boolean(params.samples.get(n - 1) && params.samples.get(n - 1)!.kind !== 'win-a');
    return {
      n,
      quickOutcome,
      quickLabel: quickOutcomeLabel(quickOutcome),
      state,
      stateLabel: text.label,
      stateDetail: text.detail,
      opposite: Boolean(sample && quickOutcome && isOppositeWinner(quickOutcome, sample)),
      reversalPoint,
      tested: Boolean(sample),
      source: sample?.source ?? (quickRowOutcome ? 'estimate' : 'probe'),
    };
  });
}

export interface BreakEvenVerdictView {
  readonly title: string;
  readonly icon: 'check' | 'triangle-alert' | 'info';
  readonly tone: 'ok' | 'warn' | 'bad' | 'neutral';
  readonly lines: readonly string[];
}

const diffLine = (winN: number, quickN: number | null) => {
  if (quickN === null) return `局部反转点为 ${winN} 人。`;
  const diff = winN - quickN;
  if (diff === 0) return `局部反转点为 ${winN} 人。`;
  return `局部反转点为 ${winN} 人，比估算${diff > 0 ? '多' : '少'} ${Math.abs(diff)} 人。`;
};

/** 把领域 5 类结论映射为右卡逐字标题与说明；任何样本结论都声明局部核实边界。 */
export function buildBreakEvenVerdictView(analysis: BreakEven2dAnalysis, quick: BreakEvenResult, nb?: number): BreakEvenVerdictView | null {
  const verdict = analysis.verdict;
  if (!verdict) return null;
  const lines: string[] = [];
  let title: string;
  let icon: BreakEvenVerdictView['icon'];
  let tone: BreakEvenVerdictView['tone'];
  if (verdict.kind === 'consistent') {
    title = '与估算一致';
    icon = 'check';
    tone = 'ok';
    if (verdict.atLowerBoundOne) lines.push(`${verdict.testedRangeText} 人，A 全胜`, '已到 1 人下限。');
    else if (verdict.reversalPair)
      lines.push(`${verdict.reversalPair[0].n} 人${sampleCompactLabel(verdict.reversalPair[0])}，${verdict.reversalPair[1].n} 人胜。`);
  } else if (verdict.kind === 'opposite') {
    title = '与估算相反';
    icon = 'triangle-alert';
    tone = 'warn';
    const [lo, hi] = verdict.reversalPair;
    lines.push(`${lo.n} 人${sampleCompactLabel(lo)}，${hi.n} 人胜。`, diffLine(hi.n, quick.n));
  } else if (verdict.kind === 'non-monotonic') {
    title = '检测到 2D 非单调波动';
    icon = 'triangle-alert';
    tone = 'bad';
    lines.push(
      `${verdict.winSample.n} 人胜，${verdict.laterNonWinSample.n} 人${sampleCompactLabel(verdict.laterNonWinSample)}。`,
      '局部取胜不代表更高人数必胜。',
    );
  } else if (verdict.kind === 'diverged') {
    title = '与估算偏离';
    icon = 'info';
    tone = 'neutral';
    if (verdict.sub === 'all-lose') lines.push(`${verdict.testedRangeText} 人，A 全负`, '试试更多人数，查找局部反转点。');
    else if (verdict.sub === 'all-non-win') lines.push(`${verdict.testedRangeText} 人，A 均未胜`, '试试更多人数，查找局部反转点。');
    else if (verdict.sub === 'all-win') lines.push(`${verdict.testedRangeText} 人，A 全胜`, '更少的人数也可能取胜。');
    else if (verdict.sub === 'all-win-at-one') lines.push(`${verdict.testedRangeText} 人，A 全胜`, '已到 1 人下限。');
    else if (verdict.reversalPair)
      lines.push(
        `${verdict.reversalPair[0].n} 人${sampleCompactLabel(verdict.reversalPair[0])}，${verdict.reversalPair[1].n} 人胜。`,
        diffLine(verdict.reversalPair[1].n, quick.n),
      );
    else if (verdict.bracket)
      lines.push(`${verdict.bracket[0].n} 人${sampleCompactLabel(verdict.bracket[0])}，${verdict.bracket[1].n} 人胜，中间仍有未测档位。`);
  } else {
    title = verdict.sub === 'all-rows-over-cap' ? '估算档超限' : verdict.sub === 'cap-tested-not-win' ? '已达复核上限' : '超限或不适用 2D';
    icon = 'info';
    tone = 'neutral';
    if (verdict.sub === 'all-rows-over-cap') lines.push(`可从 ${verdict.capLimit} 人开始探测`, '先核实上限档，若 A 胜再向下探测。');
    else if (verdict.sub === 'cap-tested-not-win') lines.push(`已测至 ${verdict.capLimit} 人，未找到相邻反转点。`);
    else if (verdict.sub === 'table-over-cap') {
      lines.push(
        `B 方 ${nb ?? '?'} 人，超过每侧 ${verdict.capLimit} 个实体的上限，无法进行 2D 复核。`,
        '仅作开阔平地快速解析估算，不计高地、散阵、窄口、友伤及 2D 特色机制。',
      );
    } else {
      const prefix = verdict.fallback ? `${unitIneligibleLabel(verdict.fallback.reason)}。` : '';
      lines.push(`${prefix}${verdict.fallback?.message ?? '无法进行 2D 复核'}`, '仅作开阔平地快速解析估算，不计高地、散阵、窄口、友伤及 2D 特色机制。');
    }
  }
  if (analysis.testedCount > 0) lines.push('仅核实已测档位，未穷举全区间。');
  return { title, icon, tone, lines };
}

export function probeButtonLabel(direction: 'up' | 'down' | 'from-cap'): string {
  if (direction === 'up') return '向上探测当前 2D 反转点';
  if (direction === 'down') return '向下探测当前 2D 反转点';
  return `探测 ${SIM2D_MAX_PER_SIDE} 上限内 2D 反转点`;
}

export function narrowestKnownLine(samples: ReadonlyMap<number, BreakEven2dSample>): string {
  const sorted = [...samples.values()].sort((a, b) => a.n - b.n);
  if (!sorted.length) return '暂无已测档位';
  const analysisInputHint = sorted.filter((s) => s.kind !== 'win-a').at(-1);
  const win = sorted.find((s) => s.kind === 'win-a');
  if (analysisInputHint && win && analysisInputHint.n < win.n) {
    return `${analysisInputHint.n} 人${sampleCompactLabel(analysisInputHint)}，${win.n} 人胜，中间仍有未测档位`;
  }
  const max = sorted[sorted.length - 1]!;
  const min = sorted[0]!;
  if (sorted.every((s) => s.kind !== 'win-a')) return `最高已测 ${max.n} 人${sampleCompactLabel(max)}`;
  if (sorted.every((s) => s.kind === 'win-a')) return `最低已测 ${min.n} 人胜`;
  return `已测 ${min.n}–${max.n} 人`;
}

export { deriveBreakEven2dAnalysis, formatGameSeconds };
