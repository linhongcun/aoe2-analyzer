/**
 * 战略页固定战例逐组查看契约（issue 2689）。
 * 采用扁平三态判别联合，按编号收窄整个条目，并在类型层禁止确定性单局携带批次统计、种子或对照字段。
 */

export const FIXED_SAMPLES_INTRO =
  '这 5 组固定样本不随上方己方文明、时代、对局规模或科技变化，也不代表实战胜率。';

export const NEUTRAL_TARGET_LINE =
  '以中国为中性标靶。所涉兵种的封建战斗和训练价均无加成，研究费减 5% 不计入 2D 仿真。';

export const SAMPLE_NOTE_MONTE_CARLO = '另跑 10 局随机模拟（不含首局）';
export const SAMPLE_NOTE_COMPARISON = '两种打法各模拟 10 局';
export const SAMPLE_NOTE_DETERMINISTIC = '确定性单局（纯近战无随机）';

export type StrategyCaseStudyId = 'F1' | 'F2' | 'F3' | 'F4' | 'F5' | 'P1' | 'P2' | 'P3' | 'P4' | 'P5';

export interface StrategyCaseReplay {
  readonly label: string;
  readonly ariaLabel: string;
  readonly href: () => string | null;
}

export interface StrategyCaseComparisonSide {
  readonly label: string;
  readonly tactic: string;
  readonly icon: 'bow-arrow' | 'sword';
  readonly winner: string;
  readonly wins: number;
  readonly runs: number;
  readonly isReplayTarget: boolean;
}

export interface StrategyCaseComparisonOutcome {
  readonly kind: 'comparison';
  readonly sides: readonly [StrategyCaseComparisonSide, StrategyCaseComparisonSide];
  readonly extraSummary: string;
  readonly sampleNote: typeof SAMPLE_NOTE_COMPARISON;
}

export interface StrategyCaseMonteCarloSide {
  readonly winner: string;
  readonly wins: number;
  readonly runs: number;
}

export interface StrategyCaseMonteCarloOutcome {
  readonly kind: 'monte-carlo';
  readonly sides:
    | readonly [StrategyCaseMonteCarloSide]
    | readonly [StrategyCaseMonteCarloSide, StrategyCaseMonteCarloSide];
  readonly metricsLine: string;
  readonly sampleNote: typeof SAMPLE_NOTE_MONTE_CARLO;
}

export interface StrategyCaseDeterministicOutcome {
  readonly kind: 'deterministic';
  readonly winner: string;
  readonly metricsLine: string;
  readonly sampleNote: typeof SAMPLE_NOTE_DETERMINISTIC;
  readonly sides?: never;
  readonly wins?: never;
  readonly runs?: never;
  readonly seed?: never;
  readonly batch10Result?: never;
  readonly comparisonSides?: never;
}

export interface StrategyCaseComparisonDetails {
  readonly kind: 'comparison';
  readonly matchupLines: readonly string[];
  readonly techLines: readonly string[];
  readonly costLine: string;
  readonly defaultSingleSeed: 188329;
  readonly defaultSingleResult: string;
  readonly batch10Result: string;
  readonly standGroundResult: string;
  readonly neutralTargetLine: string;
}

export interface StrategyCaseMonteCarloDetails {
  readonly kind: 'monte-carlo';
  readonly matchupLines: readonly string[];
  readonly techLines: readonly string[];
  readonly costLine: string;
  readonly defaultSingleSeed: 188329;
  readonly defaultSingleResult: string;
  readonly batch10Result: string;
  readonly noteLine?: string;
  readonly neutralTargetLine: string;
  readonly standGroundResult?: never;
}

export interface StrategyCaseDeterministicDetails {
  readonly kind: 'deterministic';
  readonly matchupLines: readonly string[];
  readonly techLines: readonly string[];
  readonly costLine: string;
  readonly deterministicResult: string;
  readonly noteLine: string;
  readonly neutralTargetLine: string;
  readonly defaultSingleSeed?: never;
  readonly defaultSingleResult?: never;
  readonly seed?: never;
  readonly runs?: never;
  readonly batch10Result?: never;
  readonly standGroundResult?: never;
}

interface StrategyCaseStudyBase {
  readonly sourceKey: string;
  readonly question: string;
  readonly premise: readonly string[];
  readonly replay: StrategyCaseReplay;
}

export interface StrategyComparisonCaseStudy extends StrategyCaseStudyBase {
  readonly id: 'F2';
  readonly outcome: StrategyCaseComparisonOutcome;
  readonly details: StrategyCaseComparisonDetails;
}

export interface StrategyMonteCarloCaseStudy extends StrategyCaseStudyBase {
  readonly id: 'F1' | 'F3' | 'F4' | 'F5' | 'P1' | 'P2' | 'P3';
  readonly outcome: StrategyCaseMonteCarloOutcome;
  readonly details: StrategyCaseMonteCarloDetails;
}

export interface StrategyDeterministicCaseStudy extends StrategyCaseStudyBase {
  readonly id: 'P4' | 'P5';
  readonly outcome: StrategyCaseDeterministicOutcome;
  readonly details: StrategyCaseDeterministicDetails;
}

export type StrategyCaseStudyItem =
  | StrategyComparisonCaseStudy
  | StrategyMonteCarloCaseStudy
  | StrategyDeterministicCaseStudy;

export function assertNever(value: never): never {
  throw new Error(`未处理的战例分支：${String(value)}`);
}

export function requireSourceCase<T extends { readonly key: string; readonly href: () => string | null }>(
  list: readonly T[],
  key: string,
): T {
  const found = list.find((item) => item.key === key);
  if (!found) {
    throw new Error(`固定战例映射缺失源记录：${key}`);
  }
  return found;
}
