/**
 * 沙盘同刻阅读的冻结契约纯类型（零 React / CORE 依赖）。
 * 由沙盘阅读视图对外提供只读快照与原步身份。
 */
import type { Stock } from './buildSim';
import type { SimCashflowEvent } from './buildSimLedgerTypes';
import type { SimStepActionRecord } from './buildSimObservationTypes';
import type { TimelineSeriesVillagers } from './buildSimTimelineSeries';

export type SandboxReadingTab = 'animation' | 'steps' | 'chart';
export type SandboxPlaybackRate = 1 | 4 | 12;
export type SandboxPlaybackStatus = 'paused' | 'playing' | 'ended';
export type SandboxStepFilter = 'all' | 'key';

/** 唯一标识一次有效求解结果：区分阅读切步与重算/微调/改参。 */
export interface SandboxPlanIdentity {
  /** 每次接纳新求解结果（含同参重算、微调、缓存恢复推荐）时严格单调递增；单独切步或改视图不变 */
  readonly resultGeneration: number;
  readonly configKey: string;
  readonly hasOverrides: boolean;
  readonly isFeasible: boolean;
  readonly isStale: boolean;
  readonly effectiveEndSec: number;
  readonly effectiveEndTenth: number;
}

export interface SandboxStepSubEvent {
  readonly kind: 'start' | 'pay' | 'click' | 'done' | 'reach';
  readonly labelZh: string;
  readonly atSec: number;
  readonly atTenth: number;
  readonly withinRange: boolean;
}

/** 沙盘阅读视图的原步统一描述符（0-based stepIndex，展示与公开 step = stepIndex + 1）。 */
export interface SandboxOrderedStepItem {
  readonly resultGeneration: number;
  /** 严格 0-based 原清单下标（唯一步骤键，绝不因筛选改变） */
  readonly stepIndex: number;
  /** 1-based 展示步号与 URL step 对应值 */
  readonly displayStepNo: number;
  readonly startAtSec: number;
  readonly startAtTenth: number;
  /** 是否有精确 0.1s 模型时刻（正常求解恒为 exact_0_1s；外部退化数据为 approx） */
  readonly timePrecision: 'exact_0_1s' | 'approx';
  /** 开始时已到达的时代（用于按时代分组） */
  readonly startAge: 1 | 2 | 3 | 4;
  /** 同刻分组信息：sameTickTotal > 1 表示同刻多步 */
  readonly sameTickGroupKey: string;
  readonly sameTickPos: number;
  readonly sameTickTotal: number;
  readonly isKeyNode: boolean;
  readonly noteZh: string;
  /** 该步起始时的行内分民（绝不被全局同刻结算值覆盖） */
  readonly stepVillagers: Readonly<TimelineSeriesVillagers>;
  /** 与上一原步（stepIndex - 1）起始分民的差值（第 0 步为 null） */
  readonly deltaFromPrevStep: Readonly<TimelineSeriesVillagers> | null;
  /** 本步 startStep 时、payQ 扣费前的未舍入起始库存（源自 observationTrace.stepPreStock[stepIndex]） */
  readonly preStock: Readonly<Stock>;
  /** 本步全部动作级应付/实付/开始/完工记录 */
  readonly actions: readonly SimStepActionRecord[];
  readonly subEvents: readonly SandboxStepSubEvent[];
  readonly cashflowEvents: readonly SimCashflowEvent[];
}

/** 阅读状态快照（仅用于同方案编辑返回恢复，不进入 URL）。 */
export interface SandboxReadingSnapshot {
  readonly plan: SandboxPlanIdentity;
  readonly currentTenth: number;
  readonly currentSec: number;
  readonly playback: SandboxPlaybackStatus;
  readonly rate: SandboxPlaybackRate;
  readonly activeTab: SandboxReadingTab;
  readonly selectedStepIndex: number | null;
  readonly filter: SandboxStepFilter;
}
