/**
 * 沙盘同刻阅读与下游计时跟练共享的冻结契约纯类型（零 React / CORE 依赖）。
 * 由沙盘阅读视图对外提供只读快照、原步身份与受控协作桥接。
 */
import type { Stock } from './buildSim';
import type { SimCashflowEvent } from './buildSimLedgerTypes';
import type { SimStepActionRecord } from './buildSimObservationTypes';
import type { TimelineSeriesVillagers } from './buildSimTimelineSeries';

export type SandboxReadingTab = 'animation' | 'steps';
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

/** 沙盘阅读视图与下游计时跟练共用的原步统一描述符（0-based stepIndex，展示与公开 step = stepIndex + 1）。 */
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
  /**
   * 步序可确认分母判定（覆盖全部 4 处时代到达占位行）：
   * - phase ∈ {'feudal','castle','imperial'} 且 actions 仅含无 count 的 { type: 'lure', target: 'deer' } → false；
   * - 其余含可执行安排（分民、真实推鹿 count > 0 / 引猪、建造、升代、研究、交易、启动训练）→ true；
   * - 空动作或无实操行 → false。
   */
  readonly isConfirmable: boolean;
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

/** 对外暴露的只读阅读状态快照（不含任何练习字段）。 */
export interface SandboxReadingSnapshot {
  readonly plan: SandboxPlanIdentity;
  readonly currentTenth: number;
  readonly currentSec: number;
  readonly hoverTenth: number | null;
  readonly playback: SandboxPlaybackStatus;
  readonly rate: SandboxPlaybackRate;
  readonly activeTab: SandboxReadingTab;
  readonly selectedStepIndex: number | null;
  readonly filter: SandboxStepFilter;
  readonly autoFollow: boolean;
}

export type SandboxBridgeInteractionEvent = {
  readonly type: 'preview_play' | 'open_duel_modal' | 'enter_edit' | 'plan_invalidated';
};

/** 提供给下游计时跟练的受控只读/协作桥接接口（默认零练习订阅者，零练习状态）。 */
export interface SandboxReadingBridge {
  readonly getSnapshot: () => SandboxReadingSnapshot;
  readonly getOrderedSteps: () => readonly SandboxOrderedStepItem[];
  readonly subscribe: (listener: (snap: SandboxReadingSnapshot) => void) => () => void;
  /** 外部跟练启动或继续时调用：暂停预览播放，保留 t、选步与预览倍速 */
  readonly pausePreview: (reason: 'external_practice') => void;
  /**
   * 外部受控切换阅读视图页签（'animation' | 'steps'）；
   * 若正在播放先自动暂停，绝不改 currentTenth / selectedStepIndex / URL step，绝不抢行焦点。
   */
  readonly setActiveTab: (tab: SandboxReadingTab) => void;
  /**
   * 找原行专用：切至步骤清单、必要时将筛选恢复全部、关闭预览追滚并滚动聚焦原行，
   * 绝不代替玩家点开展开态、绝不改 t、绝不写入 URL step。
   */
  readonly revealStepRowWithoutSelecting: (stepIndex: number) => void;
  /** 主动触发播放、打开 PK 弹层、进入编辑或方案失效前发出的只读拦截通知 */
  readonly onInteractionEvent: (listener: (ev: SandboxBridgeInteractionEvent) => void) => () => void;
}
