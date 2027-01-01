/** 冻结的战略工作台容器与专题适配器契约（issue 2644，issue 2681 冻结共享比较表与时序图扩展）。 */
import type { ReactNode } from 'react';
import type { Core } from '../../data';
import type { MapMatchSize, MapPhysicalModel } from '../../domain/mapModelTypes';
import type { RelicIncomeData } from '../../domain/relicIncome';
import type { StrategyAge, StrategyInvalidField, StrategyMapId, StrategyTopicSlug } from '../../domain/strategyRoute';
import type { Trees } from '../../domain/types';

import type {
  StrategyCivComparisonModel,
  StrategyEvidenceDisclosureItem,
  StrategyTimelineInterpolation,
  StrategyTimelinePoint,
} from '../../domain/strategyComparisonTypes';

export type {
  StrategyCivComparisonBadge,
  StrategyCivComparisonBaseline,
  StrategyCivComparisonCell,
  StrategyCivComparisonColumn,
  StrategyCivComparisonModel,
  StrategyCivComparisonRow,
  StrategyCivComparisonScopeBanner,
  StrategyComparisonCellTone,
  StrategyComparisonMetricItem,
  StrategyEvidenceDisclosureItem,
  StrategyMetricDirection,
  StrategyParticipation,
  StrategyTimelineInterpolation,
  StrategyTimelinePoint,
} from '../../domain/strategyComparisonTypes';

/** 区分「跟随当前档位物理样本默认值」与「用户显式自定义（即使恰等于 P50）」。 */
export type StrategyFieldSource = 'sample_default' | 'custom';

export interface StrategySourcedValue<T> {
  readonly value: T;
  readonly source: StrategyFieldSource;
}

export type StrategyColumnKey = 'A' | 'B' | 'C';
export type StrategyToolKind = 'maps' | 'sandbox' | 'duel' | 'formations' | 'construction' | 'siege' | 'production' | 'strategy';
export type StrategyLoadStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface StrategyPhysicalCardItem {
  readonly id: string;
  readonly label: string;
  readonly valueText: string;
  readonly rangeOrCountText: string;
  readonly metricTag?: string;
  readonly missingReason?: string;
}

export interface StrategyMatrixCivRow {
  readonly civEn: string;
  readonly civZh: string;
  readonly cols: readonly [string, string, string];
  readonly evidenceItems: readonly StrategyEvidenceDisclosureItem[];
}

export interface StrategyToolLinkItem {
  readonly key: string;
  readonly tool: StrategyToolKind;
  readonly label: string;
  readonly href: string | null;
  readonly note?: string;
  readonly noteContent?: ReactNode;
  readonly disabledReason?: string;
}

export interface StrategyTopicSharedContext {
  readonly map: StrategyMapId;
  readonly topic: StrategyTopicSlug;
  readonly size: MapMatchSize;
  readonly civ: string;
  readonly age: StrategyAge;
  readonly civExplicit: boolean;
}

export interface StrategyTopicDataDeps {
  readonly core: Core;
  readonly trees: Trees;
  readonly model: MapPhysicalModel | null;
  readonly modelStatus: StrategyLoadStatus;
  readonly relicData: RelicIncomeData | null;
  readonly relicStatus: StrategyLoadStatus;
}

export interface StrategyTopicParseResult<TState> {
  readonly state: TState;
  readonly invalidFields: readonly StrategyInvalidField[];
  readonly droppedNotices: readonly string[];
}

export interface StrategyCivComparisonTableProps {
  readonly model: StrategyCivComparisonModel;
  readonly selfCiv: string;
  readonly onAssignCiv: (civEn: string) => void;
  readonly onBackToWorkbench: () => void;
}

export function mapLoadStatusToScopeBannerStatus(status: StrategyLoadStatus | undefined): 'ready' | 'loading' | 'error' {
  return status === 'ready' || status === 'error' ? status : 'loading';
}

export interface StrategyTimelineThreshold {
  readonly id: string;
  readonly y: number;
  readonly label: string;
  readonly tone: 'warn' | 'accent' | 'muted';
}

export interface StrategyTimelineMarker {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly label: string;
  readonly tone: 'accent' | 'good' | 'warn';
}

export interface StrategyTimelineEmptyState {
  readonly reason: string;
  readonly actionLabel?: string;
  readonly onAction?: () => void;
}

export interface StrategyTimelineChartProps {
  readonly id: string;
  readonly title: string;
  readonly subtitle: string;
  readonly yUnitLabel: string;
  readonly xOriginLabel: string;
  readonly interpolation: StrategyTimelineInterpolation;
  readonly points: readonly StrategyTimelinePoint[];
  readonly xTicks?: readonly { readonly x: number; readonly label: string }[];
  readonly thresholds?: readonly StrategyTimelineThreshold[];
  readonly markers?: readonly StrategyTimelineMarker[];
  readonly selectedX: number;
  readonly selectedPointId?: string;
  readonly currentReadingLabel?: string;
  readonly readOnly?: boolean;
  readonly onSelectPoint?: (point: StrategyTimelinePoint) => void;
  readonly emptyState?: StrategyTimelineEmptyState | null;
  readonly tableToggleLabel?: string;
  readonly heightPx?: number;
  readonly onInteractStart?: () => void;
  readonly onInteractCancel?: () => void;
  readonly sliderDataAttrs?: Readonly<Record<string, string>>;
}

export interface StrategyTopicRenderModel {
  readonly physicalCards: readonly [
    StrategyPhysicalCardItem,
    StrategyPhysicalCardItem,
    StrategyPhysicalCardItem,
    StrategyPhysicalCardItem,
  ];
  readonly sampleMetaLine: string;
  readonly sampleLimitsLines: readonly string[];
  /** 旧版 56 国文本矩阵；接入 renderCivComparison 或 civComparison 的专题必须传 []。 */
  readonly matrixRows56: readonly StrategyMatrixCivRow[];
  readonly matrixSummaryLine?: string;
  readonly methodologyNotes: readonly string[];
  readonly toolLinks: readonly StrategyToolLinkItem[];
  readonly footerExtra?: ReactNode;
  readonly firstErrorFieldId: string | null;
  readonly statusAnnouncement: string;
  readonly copyDisabled: boolean;

  // issue 2681 冻结可选扩展（向后兼容其余 8 题零改动）
  readonly conditionSummary?: string;
  readonly conditionSummaryAriaLabel?: string;
  readonly civComparison?: StrategyCivComparisonModel;
  readonly physicalSectionTitle?: string;
  readonly physicalCustomBody?: ReactNode;
  readonly suppressDefaultEvidenceFooter?: boolean;
}

export interface StrategyTopicSlotProps<TState> {
  readonly shared: StrategyTopicSharedContext;
  readonly state: TState;
  readonly deps: StrategyTopicDataDeps;
  readonly invalidFields: readonly StrategyInvalidField[];
  readonly onChangeShared: (patch: Partial<Pick<StrategyTopicSharedContext, 'civ' | 'age'>>) => void;
  readonly onChangeState: (next: TState) => void;
  /** 按键局部增量修改 URL 查询参数，完整保留未修复坏参与退役键（issue 2666）。 */
  readonly onPatchQuery?: (patch: Readonly<Record<string, string | undefined>>, note?: string) => void;
  readonly onRetryModel: () => void;
  readonly onRetryRelic: () => void;
  readonly onResetTopic: () => void;
}

export interface StrategyTopicCivComparisonSlotProps<TState> {
  readonly shared: StrategyTopicSharedContext;
  readonly state: TState;
  readonly deps: StrategyTopicDataDeps;
  readonly invalidFields: readonly StrategyInvalidField[];
  readonly baselineModel?: MapPhysicalModel | null;
  readonly baselineStatus?: StrategyLoadStatus;
  readonly onRetryBaseline?: () => void;
  readonly onAssignCiv: (civEn: string) => void;
  readonly onBackToWorkbench: () => void;
  readonly onFocusControlsField: (fieldId: string) => void;
}

/** 全部 12 专题适配器共同实现的冻结契约。 */
export interface StrategyTopicAdapter<TState> {
  readonly mapId: StrategyMapId;
  readonly topicSlug: StrategyTopicSlug;
  readonly requiresRelicData: boolean;
  readonly supportedAges: readonly StrategyAge[];
  readonly defaultAge: StrategyAge;
  readonly defaultCiv: string;
  readonly ownQueryKeys: readonly string[];
  createDefaultState(size: MapMatchSize, model: MapPhysicalModel | null, shared: StrategyTopicSharedContext): TState;
  parseQuery(sp: URLSearchParams, size: MapMatchSize, model: MapPhysicalModel | null, shared: StrategyTopicSharedContext): StrategyTopicParseResult<TState>;
  encodeQuery(state: TState, size: MapMatchSize, model: MapPhysicalModel | null, shared: StrategyTopicSharedContext): Readonly<Record<string, string | undefined>>;
  onSizeChange(prev: TState, nextSize: MapMatchSize, nextModel: MapPhysicalModel | null, shared: StrategyTopicSharedContext): TState;
  onCivOrAgeChange(prev: TState, nextShared: StrategyTopicSharedContext, deps: StrategyTopicDataDeps): { readonly state: TState; readonly removedLabels: readonly string[] };
  patchSharedUrl?(currentSp: URLSearchParams, patch: Partial<Pick<StrategyTopicSharedContext, 'civ' | 'age'>>, deps: StrategyTopicDataDeps): { readonly nextSp: URLSearchParams; readonly removedLabels: readonly string[] };
  patchSizeUrl?(currentSp: URLSearchParams, nextSize: MapMatchSize): { readonly nextSp: URLSearchParams; readonly removedLabels: readonly string[] };
  compute(state: TState, shared: StrategyTopicSharedContext, deps: StrategyTopicDataDeps): StrategyTopicRenderModel;
  renderControls(props: StrategyTopicSlotProps<TState>): ReactNode;
  renderResults(props: StrategyTopicSlotProps<TState>): ReactNode;
  /** 可选：按专题独立挂载的新版 56 国定量比较表 React 容器槽（issue 2681 冻结）。 */
  renderCivComparison?(props: StrategyTopicCivComparisonSlotProps<TState>): ReactNode;
  /** 可选：构造用于剪贴板复制与手动复制框的规范化分享查询参数（不改当前地址栏）。 */
  encodeCanonicalShareQuery?(
    state: TState,
    size: MapMatchSize,
    model: MapPhysicalModel | null,
    shared: StrategyTopicSharedContext,
  ): Readonly<Record<string, string | undefined>>;
}

export interface StrategyLoadFailureBanner {
  readonly scope: 'model' | 'relic';
  readonly message: string;
  readonly onRetry: () => void;
  readonly onResetDefault?: () => void;
}

export interface StrategyWorkbenchShellProps {
  readonly shared: StrategyTopicSharedContext;
  readonly renderModel: StrategyTopicRenderModel;
  readonly invalidFields: readonly StrategyInvalidField[];
  readonly notices: readonly string[];
  readonly busyMessage: string | null;
  readonly topicPending?: boolean;
  readonly failureBanner: StrategyLoadFailureBanner | null;
  readonly controlsSlot: ReactNode;
  readonly resultsSlot: ReactNode;
  readonly civComparisonSlot?: ReactNode;
  readonly onSelectMap: (map: StrategyMapId) => void;
  readonly onSelectTopic: (topic: StrategyTopicSlug) => void;
  readonly onSelectSize: (size: MapMatchSize) => void;
  readonly onAssignCivFromMatrix: (civEn: string) => void;
  readonly onCopyShareUrl: () => Promise<boolean>;
  readonly shareUrlForManualCopy: string;
  readonly onResetTopic: () => void;
}
