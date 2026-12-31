/**
 * 战略页固定战例逐组查看契约（issue 2689）。
 * 采用扁平三态判别联合，按编号收窄整个条目，并在类型层禁止确定性单局携带批次统计、种子或对照字段。
 */

export const FIXED_SAMPLES_INTRO =
  '这 5 组固定样本不随上方己方文明、时代、对局规模或科技变化，也不代表实战胜率。';

export const ARENA_FIXED_SAMPLES_INTRO =
  '固定样本不随上方己方文明、对局规模、路线或任何推演条件改变，也不代表实战胜率。';

export const NEUTRAL_TARGET_LINE =
  '以中国为中性标靶。所涉兵种的封建战斗和训练价均无加成，研究费减 5% 不计入 2D 仿真。';

export const SAMPLE_NOTE_MONTE_CARLO = '另跑 10 局随机模拟（不含首局）';
export const ARENA_SAMPLE_NOTE_MONTE_CARLO = '另跑 10 局随机模拟（不含默认局）';
export const SAMPLE_NOTE_COMPARISON = '两种打法各模拟 10 局';
export const SAMPLE_NOTE_DETERMINISTIC = '确定性单局（纯近战无随机）';
export const ARENA_SAMPLE_NOTE_DETERMINISTIC = '确定性样本 · 10 次结果相同';

export const FAR_FIXED_SAMPLES_INTRO =
  '固定样本不随上方己方文明、规模、时代或任何条件改变，也不代表实战胜率。';

export type StrategyCaseStudySectionPrefix = 'af' | 'pk' | 'fi' | 'afi' | 'far';
export type StrategyCaseStudyId =
  | 'F1'
  | 'F2'
  | 'F3'
  | 'F4'
  | 'F5'
  | 'P1'
  | 'P2'
  | 'P3'
  | 'P4'
  | 'P5'
  | '1'
  | '2'
  | '3'
  | '4'
  | '5'
  | 'R1'
  | 'R2'
  | 'R3'
  | 'R4'
  | 'R5'
  | 'R6'
  | 'R7'
  | 'R8';

export interface StrategyCaseDetailRow {
  readonly label: string;
  readonly lines: readonly string[];
}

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
  readonly sampleNote: typeof SAMPLE_NOTE_MONTE_CARLO | typeof ARENA_SAMPLE_NOTE_MONTE_CARLO;
}

export interface StrategyCaseDualSchemeItem {
  readonly key: 'primary' | 'alt';
  readonly idSuffix: 'primary' | 'alt';
  readonly name: string;
  readonly costText?: string;
  readonly conditionLines: readonly string[];
  readonly sides: readonly [StrategyCaseMonteCarloSide, StrategyCaseMonteCarloSide];
  readonly avgSurvivors: readonly [string, string];
  readonly defaultSingleText: string;
  readonly replayLabel: string;
  readonly replaySchemeText: string;
  readonly replayAriaLabel: string;
  readonly href: () => string | null;
}

export interface StrategyCaseDualSchemeOutcome {
  readonly kind: 'dual-scheme-monte-carlo';
  readonly schemes: readonly [StrategyCaseDualSchemeItem, StrategyCaseDualSchemeItem];
  readonly sampleNote: typeof ARENA_SAMPLE_NOTE_MONTE_CARLO;
}

export interface StrategyCaseDeterministicSiegeOutcome {
  readonly kind: 'deterministic-siege';
  readonly buildingLabel: '建筑状态';
  readonly buildingHeadline: string;
  readonly buildingLines: readonly string[];
  readonly endLabel: '终局与幸存';
  readonly endHeadline: string;
  readonly endLines: readonly string[];
  readonly warningLine?: string;
  readonly sampleNote: typeof ARENA_SAMPLE_NOTE_DETERMINISTIC;
  readonly sides?: never;
  readonly wins?: never;
  readonly runs?: never;
  readonly seed?: never;
  readonly rolls?: never;
  readonly range?: never;
  readonly batch10Result?: never;
  readonly comparisonSides?: never;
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

export interface StrategyCaseDualSchemeDetails {
  readonly kind: 'dual-scheme-monte-carlo';
  readonly rows: readonly StrategyCaseDetailRow[];
}

export interface StrategyCaseArenaMonteCarloDetails {
  readonly kind: 'monte-carlo-arena';
  readonly rows: readonly StrategyCaseDetailRow[];
  readonly defaultSingleSeed: 188329;
  readonly batch10Result: string;
}

export interface StrategyCaseDeterministicSiegeDetails {
  readonly kind: 'deterministic-siege';
  readonly rows: readonly StrategyCaseDetailRow[];
  readonly seed?: never;
  readonly defaultSingleSeed?: never;
  readonly defaultSingleResult?: never;
  readonly rolls?: never;
  readonly runs?: never;
  readonly batch10Result?: never;
  readonly wins?: never;
  readonly range?: never;
  readonly standGroundResult?: never;
}

interface StrategyCaseStudyBase {
  readonly sourceKey: string;
  readonly displayId?: string;
  readonly groupLabel?: string;
  readonly question: string;
  readonly premise: readonly string[];
}

export interface StrategyComparisonCaseStudy extends StrategyCaseStudyBase {
  readonly id: 'F2';
  readonly outcome: StrategyCaseComparisonOutcome;
  readonly details: StrategyCaseComparisonDetails;
  readonly replay: StrategyCaseReplay;
}

export interface StrategyMonteCarloCaseStudy extends StrategyCaseStudyBase {
  readonly id: 'F1' | 'F3' | 'F4' | 'F5' | 'P1' | 'P2' | 'P3';
  readonly outcome: StrategyCaseMonteCarloOutcome;
  readonly details: StrategyCaseMonteCarloDetails;
  readonly replay: StrategyCaseReplay;
}

export interface StrategyDeterministicCaseStudy extends StrategyCaseStudyBase {
  readonly id: 'P4' | 'P5';
  readonly outcome: StrategyCaseDeterministicOutcome;
  readonly details: StrategyCaseDeterministicDetails;
  readonly replay: StrategyCaseReplay;
}

export interface StrategyDualSchemeCaseStudy extends StrategyCaseStudyBase {
  readonly id: '1' | '2';
  readonly displayId: '第 1 组' | '第 2 组';
  readonly groupLabel: string;
  readonly outcome: StrategyCaseDualSchemeOutcome;
  readonly details: StrategyCaseDualSchemeDetails;
  readonly replay?: never;
}

export interface StrategyArenaMonteCarloCaseStudy extends StrategyCaseStudyBase {
  readonly id: '3';
  readonly displayId: '第 3 组';
  readonly outcome: StrategyCaseMonteCarloOutcome;
  readonly details: StrategyCaseArenaMonteCarloDetails;
  readonly replay: StrategyCaseReplay;
}

export interface StrategyDeterministicSiegeCaseStudy extends StrategyCaseStudyBase {
  readonly id: '1' | '2' | '4' | '5';
  readonly displayId: '第 1 组' | '第 2 组' | '第 4 组' | '第 5 组';
  readonly outcome: StrategyCaseDeterministicSiegeOutcome;
  readonly details: StrategyCaseDeterministicSiegeDetails;
  readonly replay: StrategyCaseReplay;
}

export type StrategyCaseStudyItem =
  | StrategyComparisonCaseStudy
  | StrategyMonteCarloCaseStudy
  | StrategyDeterministicCaseStudy;

export interface StrategyArenaDeterministicOutcome {
  readonly kind: 'deterministic-arena';
  readonly winner: string;
  readonly metricsLines: readonly string[];
  readonly sampleNote: typeof ARENA_SAMPLE_NOTE_DETERMINISTIC;
  readonly sides?: never;
  readonly wins?: never;
  readonly runs?: never;
  readonly seed?: never;
  readonly rolls?: never;
  readonly defaultSingleSeed?: never;
  readonly batch10Result?: never;
}

export interface StrategyArenaDeterministicDetails {
  readonly kind: 'deterministic-arena';
  readonly rows: readonly StrategyCaseDetailRow[];
  readonly seed?: never;
  readonly defaultSingleSeed?: never;
  readonly defaultSingleResult?: never;
  readonly rolls?: never;
  readonly runs?: never;
  readonly batch10Result?: never;
  readonly wins?: never;
}

export interface StrategyFlexibleSchemeBase {
  readonly key: 'primary' | 'alt';
  readonly idSuffix: 'primary' | 'alt';
  readonly name: string;
  readonly costText?: string;
  readonly conditionLines: readonly string[];
  readonly replayLabel: string;
  readonly replaySchemeText: string;
  readonly replayAriaLabel: string;
  readonly href: () => string | null;
}

export interface StrategyFlexibleDeterministicScheme extends StrategyFlexibleSchemeBase {
  readonly sampleKind: 'deterministic';
  readonly winner: string;
  readonly metricsLines: readonly string[];
  readonly sampleNote: typeof ARENA_SAMPLE_NOTE_DETERMINISTIC;
  readonly sides?: never;
  readonly wins?: never;
  readonly runs?: never;
  readonly seed?: never;
  readonly rolls?: never;
  readonly defaultSingleSeed?: never;
  readonly defaultSingleText?: never;
  readonly avgSurvivors?: never;
  readonly batchMetricsLine?: never;
}

export interface StrategyFlexibleMonteCarloScheme extends StrategyFlexibleSchemeBase {
  readonly sampleKind: 'monte-carlo';
  readonly sides: readonly [StrategyCaseMonteCarloSide, StrategyCaseMonteCarloSide];
  readonly avgSurvivors: readonly [string, string];
  readonly batchMetricsLine: string;
  readonly defaultSingleSeed: 188329;
  readonly defaultSingleText: string;
  readonly sampleNote: '另跑 10 局（不含默认局）';
}

export type StrategyFlexibleSchemeItem = StrategyFlexibleDeterministicScheme | StrategyFlexibleMonteCarloScheme;

export interface StrategyFlexibleDualSchemeOutcome {
  readonly kind: 'dual-scheme';
  readonly schemes: readonly [StrategyFlexibleSchemeItem, StrategyFlexibleSchemeItem];
}

export interface StrategyFlexibleDualSchemeDetails {
  readonly kind: 'dual-scheme';
  readonly rows: readonly StrategyCaseDetailRow[];
}

export interface StrategyArenaDeterministicCaseStudy extends StrategyCaseStudyBase {
  readonly id: 'R1';
  readonly displayId: '第 1 组';
  readonly outcome: StrategyArenaDeterministicOutcome;
  readonly details: StrategyArenaDeterministicDetails;
  readonly replay: StrategyCaseReplay;
}

export interface StrategyFlexibleDualSchemeCaseStudy extends StrategyCaseStudyBase {
  readonly id: 'R2' | 'R3' | 'R4' | 'R5' | 'R6' | 'R7' | 'R8';
  readonly displayId: '第 2 组' | '第 3 组' | '第 4 组' | '第 5 组' | '第 6 组' | '第 7 组' | '第 8 组';
  readonly outcome: StrategyFlexibleDualSchemeOutcome;
  readonly details: StrategyFlexibleDualSchemeDetails;
  readonly replay?: never;
}

export type StrategyAnyCaseStudyItem =
  | StrategyCaseStudyItem
  | StrategyDualSchemeCaseStudy
  | StrategyArenaMonteCarloCaseStudy
  | StrategyDeterministicSiegeCaseStudy
  | StrategyArenaDeterministicCaseStudy
  | StrategyFlexibleDualSchemeCaseStudy;

export function assertNever(value: never): never {
  throw new Error(`未处理的战例分支：${String(value)}`);
}

export function requireSourceCase<T extends { readonly key: string }>(
  list: readonly T[],
  key: string,
): T {
  const found = list.find((item) => item.key === key);
  if (!found) {
    throw new Error(`固定战例映射缺失源记录：${key}`);
  }
  return found;
}
