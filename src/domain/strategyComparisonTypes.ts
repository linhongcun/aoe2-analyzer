/**
 * 战略 56 国定量比较表与轻量时序曲线共享纯数据类型（issue 2681）。
 * 供 src/domain/ 纯计算模块零越层引用，并由 strategyWorkbenchContract.ts 原样再导出。
 */

export type StrategyParticipation = 'calculated' | 'reference-only' | 'unverified';

export interface StrategyEvidenceDisclosureItem {
  readonly id: string;
  readonly subject: string;
  readonly condition: string;
  readonly dataBasis: string;
  readonly version: string;
  readonly sourceLabel: string;
  readonly participates: StrategyParticipation;
  readonly uncalculatedReason?: string;
}

export type StrategyMetricDirection = 'higher-better' | 'lower-better' | 'neutral';
export type StrategyComparisonCellTone = 'better' | 'worse' | 'equal' | 'neutral' | 'standalone' | 'na';

export interface StrategyCivComparisonBaseline {
  readonly id: string;
  readonly label: string;
  /** 完整同条件白板描述（含规模、距离、观察期、人数、科技与计时起点）。 */
  readonly conditionSummary: string;
  /** 按指标 key 索引的未舍入白板原值，支持同视觉列内主副多指标各自对齐独立基准。 */
  readonly valuesByMetric: Readonly<Record<string, number | null>>;
  readonly formattedByMetric: Readonly<Record<string, string>>;
}

/** 单个可量化指标项（主标量与副指标共享同一强类型，唯一差值真源为 deltaRaw）。 */
export interface StrategyComparisonMetricItem {
  readonly key: string;
  readonly label?: string;
  readonly rawValue: number;
  readonly formattedValue: string;
  readonly unit: string;
  readonly decimals: 0 | 1 | 2;
  readonly minDisplayStep?: number;
  readonly direction: StrategyMetricDirection;
  readonly baselineId: string | null;
  /** 相对同组白板未舍入差值（rawValue - baselineRaw）；唯一真源，由 formatComparisonDelta 统一格式化。 */
  readonly deltaRaw: number | null;
  /** 项级反直觉中性守卫：为 true 时强制 tone='neutral'、严禁标红标绿，必附 neutralReason。 */
  readonly neutral?: boolean;
  readonly neutralReason?: string;
  /** 有实值但无同类白板基准时的单列原因。 */
  readonly standaloneReason?: string;
}

export interface StrategyCivComparisonColumn {
  readonly key: string;
  readonly label: string;
  readonly hint: string;
  readonly primaryKind: 'numeric' | 'category';
  readonly primaryMetricKey?: string;
  readonly unit?: string;
  readonly decimals?: 0 | 1 | 2;
  readonly direction?: StrategyMetricDirection;
  /** 列级中性守卫（下传至列内项级判定）。 */
  readonly neutral?: boolean;
  readonly neutralReason?: string;
  readonly sortable?: boolean;
}

/** 单元格三态判别联合：彻底区分「量化数值」「有效非数值类别」「缺件不适用」。 */
export type StrategyCivComparisonCell =
  | {
      readonly kind: 'numeric';
      readonly primary: StrategyComparisonMetricItem;
      readonly secondary?: readonly StrategyComparisonMetricItem[];
      readonly subNote?: string;
    }
  | {
      readonly kind: 'category';
      readonly categoryLabel: string;
      readonly categoryTone?: 'accent' | 'good' | 'muted' | 'neutral';
      readonly sortRank?: number;
      readonly secondary?: readonly StrategyComparisonMetricItem[];
      readonly subNote?: string;
    }
  | {
      readonly kind: 'na';
      readonly notApplicableReason: string;
      readonly subNote?: string;
    };

export interface StrategyCivComparisonBadge {
  readonly label: string;
  readonly detail?: string;
  readonly kind: 'side-yield' | 'unlock' | 'system' | 'neutral';
}

export interface StrategyCivComparisonRow {
  readonly civEn: string;
  readonly civZh: string;
  readonly py?: string;
  readonly pyi?: string;
  readonly mechanism: string;
  readonly conditionNote?: string;
  readonly featured: boolean;
  readonly groupKeys: readonly string[];
  readonly relevanceScore: number;
  readonly cells: Readonly<Record<string, StrategyCivComparisonCell>>;
  readonly sideBadges?: readonly StrategyCivComparisonBadge[];
  readonly evidenceItems: readonly StrategyEvidenceDisclosureItem[];
}

export interface StrategyCivComparisonScopeBanner {
  readonly message: string;
  readonly status?: 'ready' | 'loading' | 'error';
  readonly onRetry?: () => void;
}

export interface StrategyCivComparisonModel {
  readonly title: string;
  readonly subtitle?: string;
  readonly activeConditionLine: string;
  readonly axisOrScopeLine: string;
  readonly scopeBanner?: StrategyCivComparisonScopeBanner;
  readonly baselines: readonly StrategyCivComparisonBaseline[];
  readonly columns:
    | readonly [StrategyCivComparisonColumn]
    | readonly [StrategyCivComparisonColumn, StrategyCivComparisonColumn];
  readonly groupFilters: readonly { readonly key: string; readonly label: string }[];
  readonly allFilterLabel?: string;
  readonly featuredFilterLabel?: string;
  readonly rows: readonly StrategyCivComparisonRow[];
  readonly initialVisibleCount?: number;
  readonly unavailableReason?: string;
  readonly unavailableAction?: { readonly label: string; readonly onAction: () => void };
}

export type StrategyTimelineInterpolation = 'piecewise-linear' | 'step-after';

export interface StrategyTimelinePoint {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly yBefore?: number;
  readonly kind: 'origin' | 'regular' | 'event' | 'selected' | 'payback' | 'threshold' | 'custom';
  readonly xLabel: string;
  readonly eventLabel: string;
  readonly yLabel: string;
  readonly yBeforeLabel?: string;
  readonly ariaValueText: string;
  /** 必填：仅允许精确写回外部状态的点设 true 并填 commitValue；浮点交存/回本点显式 false。 */
  readonly selectable: boolean;
  readonly commitValue?: number;
  /** 可选无损规范文本（高精度小数回写时优先读此值，禁止对浮点直接 String()）。 */
  readonly commitText?: string;
  readonly badgeIndex?: number;
}
