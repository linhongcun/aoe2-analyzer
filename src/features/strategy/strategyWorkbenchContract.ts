/** 冻结的战略工作台容器与专题适配器契约（issue 2644，供二期 issue 2645 零返工复用）。 */
import type { ReactNode } from 'react';
import type { Core } from '../../data';
import type { MapMatchSize, MapPhysicalModel } from '../../domain/mapModelTypes';
import type { RelicIncomeData } from '../../domain/relicIncome';
import type { StrategyAge, StrategyInvalidField, StrategyMapId, StrategyTopicSlug } from '../../domain/strategyRoute';
import type { Trees } from '../../domain/types';

/** 区分「跟随当前档位物理样本默认值」与「用户显式自定义（即使恰等于 P50）」。 */
export type StrategyFieldSource = 'sample_default' | 'custom';

export interface StrategySourcedValue<T> {
  readonly value: T;
  readonly source: StrategyFieldSource;
}

export type StrategyParticipation = 'calculated' | 'reference-only' | 'unverified';
export type StrategyColumnKey = 'A' | 'B' | 'C';
export type StrategyToolKind = 'maps' | 'sandbox' | 'duel' | 'formations' | 'construction' | 'siege' | 'production' | 'strategy';
export type StrategyCivMode = 'dual' | 'single';
export type StrategyLoadStatus = 'idle' | 'loading' | 'ready' | 'error';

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

export interface StrategyPhysicalCardItem {
  readonly id: string;
  readonly label: string;
  readonly valueText: string;
  readonly rangeOrCountText: string;
  readonly metricTag?: string;
  readonly missingReason?: string;
}

export interface StrategyPairSummaryRow {
  readonly label: string;
  readonly selfValue: string;
  readonly oppValue: string;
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
  readonly disabledReason?: string;
}

export interface StrategyTopicSharedContext {
  readonly map: StrategyMapId;
  readonly topic: StrategyTopicSlug;
  readonly size: MapMatchSize;
  readonly civ: string;
  readonly opp: string;
  readonly age: StrategyAge;
  readonly civExplicit: boolean;
  readonly oppExplicit: boolean;
  readonly civMode?: StrategyCivMode;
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

export interface StrategyTopicRenderModel {
  readonly physicalCards: readonly [
    StrategyPhysicalCardItem,
    StrategyPhysicalCardItem,
    StrategyPhysicalCardItem,
    StrategyPhysicalCardItem,
  ];
  readonly sampleMetaLine: string;
  readonly sampleLimitsLines: readonly string[];
  readonly pairSummary: readonly StrategyPairSummaryRow[];
  readonly matrixRows56: readonly StrategyMatrixCivRow[];
  readonly matrixSummaryLine?: string;
  readonly methodologyNotes: readonly string[];
  readonly toolLinks: readonly StrategyToolLinkItem[];
  readonly footerExtra?: ReactNode;
  readonly firstErrorFieldId: string | null;
  readonly statusAnnouncement: string;
  readonly copyDisabled: boolean;
}

export interface StrategyTopicSlotProps<TState> {
  readonly shared: StrategyTopicSharedContext;
  readonly state: TState;
  readonly deps: StrategyTopicDataDeps;
  readonly invalidFields: readonly StrategyInvalidField[];
  readonly onChangeShared: (patch: Partial<Pick<StrategyTopicSharedContext, 'civ' | 'opp' | 'age'>>) => void;
  readonly onChangeState: (next: TState) => void;
  readonly onRetryModel: () => void;
  readonly onRetryRelic: () => void;
  readonly onResetTopic: () => void;
}

/** 一期 2 题与二期 issue 2645 6 题共同实现的冻结专题适配器契约。 */
export interface StrategyTopicAdapter<TState> {
  readonly mapId: StrategyMapId;
  readonly topicSlug: StrategyTopicSlug;
  readonly requiresRelicData: boolean;
  readonly supportedAges: readonly StrategyAge[];
  readonly defaultAge: StrategyAge;
  readonly defaultCiv: string;
  readonly defaultOpp?: string;
  /** 缺省 'dual'；设为 'single' 时不渲染对手选择器、双方对照或第二指派按钮（issue 2661）。 */
  readonly civMode?: StrategyCivMode;
  /** 本专题专属 URL 键白名单（严禁含公共键；用于二次校验与跨题冲突检测）。 */
  readonly ownQueryKeys: readonly string[];
  createDefaultState(size: MapMatchSize, model: MapPhysicalModel | null, shared: StrategyTopicSharedContext): TState;
  parseQuery(sp: URLSearchParams, size: MapMatchSize, model: MapPhysicalModel | null, shared: StrategyTopicSharedContext): StrategyTopicParseResult<TState>;
  encodeQuery(state: TState, size: MapMatchSize, model: MapPhysicalModel | null, shared: StrategyTopicSharedContext): Readonly<Record<string, string | undefined>>;
  onSizeChange(prev: TState, nextSize: MapMatchSize, nextModel: MapPhysicalModel | null, shared: StrategyTopicSharedContext): TState;
  onCivOrAgeChange(prev: TState, nextShared: StrategyTopicSharedContext, deps: StrategyTopicDataDeps): { readonly state: TState; readonly removedLabels: readonly string[] };
  /** 可选：按键增量更新单侧文明或规模 URL，避免整份重编码误清未修复的原始非法参数。 */
  patchSharedUrl?(currentSp: URLSearchParams, patch: Partial<Pick<StrategyTopicSharedContext, 'civ' | 'opp'>>, deps: StrategyTopicDataDeps): { readonly nextSp: URLSearchParams; readonly removedLabels: readonly string[] };
  patchSizeUrl?(currentSp: URLSearchParams, nextSize: MapMatchSize): { readonly nextSp: URLSearchParams; readonly removedLabels: readonly string[] };
  compute(state: TState, shared: StrategyTopicSharedContext, deps: StrategyTopicDataDeps): StrategyTopicRenderModel;
  renderControls(props: StrategyTopicSlotProps<TState>): ReactNode;
  renderResults(props: StrategyTopicSlotProps<TState>): ReactNode;
}

export interface StrategyLoadFailureBanner {
  readonly scope: 'model' | 'relic';
  readonly message: string;
  readonly onRetry: () => void;
  readonly onResetDefault?: () => void;
}

export interface StrategyWorkbenchShellProps {
  readonly shared: StrategyTopicSharedContext;
  readonly civMode?: StrategyCivMode;
  readonly renderModel: StrategyTopicRenderModel;
  readonly invalidFields: readonly StrategyInvalidField[];
  readonly notices: readonly string[];
  readonly busyMessage: string | null;
  readonly failureBanner: StrategyLoadFailureBanner | null;
  readonly controlsSlot: ReactNode;
  readonly resultsSlot: ReactNode;
  readonly onSelectMap: (map: StrategyMapId) => void;
  readonly onSelectTopic: (topic: StrategyTopicSlug) => void;
  readonly onSelectSize: (size: MapMatchSize) => void;
  readonly onAssignCivFromMatrix: (role: 'self' | 'opp', civEn: string) => void;
  readonly onCopyShareUrl: () => Promise<boolean>;
  readonly shareUrlForManualCopy: string;
  readonly onResetTopic: () => void;
}
