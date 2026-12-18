/**
 * 沙盘同刻对齐观测载荷纯类型契约（零 React / CORE 依赖）。
 * 由最终完整重放产出并挂于 BuildTimeline.observationTrace，供动画基地状态、步骤实付与近 1 分钟账本共享。
 */
import type { Stock } from './buildSim';
import type { SimCashflowEvent } from './buildSimLedgerTypes';
import type { CampAssignmentTask, MuleRelocationLifecycleRecord } from './buildSimWoodline';

export type { MuleRelocationLifecycleRecord };

/**
 * 建筑全生命周期记录：覆盖初始建筑、手动建造、自动补房、自动新田、自动增营、次金补营、林线刷新与自动补农田锚点。
 * 单步多栋按 count 逐栋拆分为独立记录，与 Construction 实例一一绑定。
 */
export interface SimBuildingLifecycleRecord {
  readonly id: number;
  readonly buildingId: number;
  readonly stepIndex: number | null;
  readonly source: 'initial' | 'step' | 'auto_house' | 'auto_farm' | 'auto_camp' | 'secondary_camp' | 'auto_wood_refresh' | 'auto_farm_anchor';
  readonly queuedAt: number;
  readonly paidAt: number | null;
  readonly doneAt: number | null;
  readonly builders: number;
  readonly campTask?: CampAssignmentTask | null;
  readonly cashflowSeqs?: readonly number[];
  readonly campId?: number;
  readonly zoneIndex?: number;
  readonly replacesCampId?: number | null;
  readonly retiredAt?: number | null;
}

/** 单位队列/训练/完工记录：精确分离排队、在训与已成军。 */
export interface SimUnitLifecycleRecord {
  readonly id: number;
  readonly unitId: number;
  readonly buildingId: number;
  readonly stepIndex: number | null;
  readonly source: 'order_step' | 'transition' | 'steady' | 'tc_vil' | 'bonus_vil';
  readonly queuedAt: number;
  readonly startedAt: number | null;
  readonly doneAt: number | null;
}

/** 步骤动作级实付、等待、开工与完工明细。 */
export interface SimStepActionRecord {
  readonly stepIndex: number;
  readonly actionIndex: number;
  readonly kind: 'build' | 'train' | 'research' | 'ageUp' | 'upgrade' | 'marketTrade';
  readonly entityKind?: 'unit' | 'building' | 'tech' | 'resource';
  readonly entityId?: number;
  readonly count: number;
  readonly queuedAt: number;
  readonly paidAt: number | null;
  readonly startedAt: number | null;
  readonly doneAt: number | null;
  readonly cost: Readonly<Stock>;
  readonly cashflowSeqs: readonly number[];
}

/** 挂在 BuildTimeline.observationTrace 上的单轮实算观测载荷（常规与延展方案均完整产出）。 */
export interface BuildSimObservationTrace {
  readonly schemaVersion: 1;
  /** 首帧第一笔支出前的完整未舍入初始库存 */
  readonly preSpendStock: Readonly<Stock>;
  /** 每步 startStep 时、本步 payQ 扣费前的未舍入起始库存（下标 0..steps.length-1） */
  readonly stepPreStock: readonly Readonly<Stock>[];
  readonly cashflowEvents: readonly SimCashflowEvent[];
  readonly buildings: readonly SimBuildingLifecycleRecord[];
  readonly units: readonly SimUnitLifecycleRecord[];
  readonly stepActions: readonly SimStepActionRecord[];
  /** 二期 Issue 2388：本次推演记录的全部伐木骡车贴林前移生命周期记录（按起移与 seq 升序） */
  readonly muleRelocations?: readonly MuleRelocationLifecycleRecord[];
  /** 是否完整记录了本轮全部 7 类库存变动点 */
  readonly ledgerComplete: boolean;
}
