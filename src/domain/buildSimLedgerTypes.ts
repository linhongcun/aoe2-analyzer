/**
 * 开局模拟器统一收支事件账本与首步开局对账摘要纯类型契约。
 * 零运行期依赖，供 buildSim、沙盘首步「开局收支」与后续同刻对齐模块直接消费。
 */
import type { Stock } from './buildSim';
import type { CampAssignmentTask } from './buildSimWoodline';

export type SimCashflowEventKind =
  | 'build_foundation'
  | 'auto_house'
  | 'auto_farm'
  | 'auto_camp'
  | 'auto_wood_refresh'
  | 'mule_relocate'
  | 'auto_farm_anchor'
  | 'train_start'
  | 'research_start'
  | 'age_up_start'
  | 'first_tc_complete'
  | 'post_tc_grant'
  | 'age_up_grant'
  | 'tech_reward'
  | 'market_trade'
  | 'gather_deposit'
  | 'stock_loss';

export interface SimCashflowEvent {
  /** 精确未舍入模型时间（秒，来自 tick * 0.1） */
  readonly atSec: number;
  /** 同一求解内严格递增执行序号（区分同秒多笔事件） */
  readonly seq: number;
  /** 对应 0-based 步骤下标；非步骤直接触发（如首民 TC 自动排队、自动补房）为 null */
  readonly stepIndex: number | null;
  readonly kind: SimCashflowEventKind;
  readonly entityKind?: 'unit' | 'building' | 'tech' | 'resource';
  readonly entityId?: number;
  readonly count?: number;
  /** 本笔结算前未舍入四项库存 */
  readonly before: Readonly<Stock>;
  /** 本笔有符号变动（支出为负，入账/奖励为正） */
  readonly delta: Readonly<Stock>;
  /** 本笔结算后未舍入四项库存 */
  readonly after: Readonly<Stock>;
  /** 面向展示的稳定短标签（如「房屋 ×2」「村民 ×1」「织布机」「首座城镇中心」） */
  readonly labelZh: string;
  /** 营地/锚点建造或前移来源 */
  readonly campSource?: 'step' | 'auto_camp' | 'secondary_camp' | 'auto_wood_refresh' | 'mule_relocate' | 'auto_farm_anchor';
  /** 本次建营/锚点实际归属的单一任务（含二期农田交存点 'farm'） */
  readonly campTask?: CampAssignmentTask;
  /** 二期 Issue 2388：关联活跃营地实体 ID */
  readonly campId?: number;
  /** 二期 Issue 2388：关联伐木分区号 */
  readonly zoneIndex?: number;
  /** 二期 Issue 2388：仅 mule_relocate，本次本区伐木停工秒数（5 / 4.5 / 4.1） */
  readonly relocateDowntimeSec?: number;
  /** 二期 Issue 2388：仅 auto_wood_refresh 且为聚落 2556 时置 true，供核账副句区分 */
  readonly retiresSettlement?: boolean;
}

/** 专供首步「开局收支」展开区消费的轻量结构化视图（由 cashflowEvents 直接投影） */
export interface OpeningLedgerSummary {
  readonly preSpendStock: Readonly<Stock>;
  readonly preSpendPop: { readonly used: number; readonly cap: number };
  /** t = 0 实际发生的全部收支事件（按 seq 排序） */
  readonly zeroSecEvents: readonly SimCashflowEvent[];
  /** t = 0 全部事件结算后的可用库存（恒等于 TimelineSeriesSample[0].stock） */
  readonly zeroSecAfterStock: Readonly<Stock>;
  /** t = 0 结算后的实际村民分工（施工者绝不重复计入采集） */
  readonly zeroSecVillagers: {
    readonly food: number;
    readonly wood: number;
    readonly gold: number;
    readonly stone: number;
    readonly build: number;
    readonly idle: number;
  };
  /** 若 zeroSecEvents 为空（如全零库存等待交存），记录首笔真实支付事件及此前累计交存 */
  readonly firstDeferredPayment: {
    readonly atSec: number;
    readonly depositsBeforePayment: Readonly<Stock>;
    readonly eventsAtPaymentSec: readonly SimCashflowEvent[];
    readonly afterStock: Readonly<Stock>;
  } | null;
  /** 首名新训村民入列时刻（若 > 0，供提示「首名新训村民于 {t} 入列，训练费不计入零秒」） */
  readonly firstPaidVillagerQueuedAt: number | null;
}
