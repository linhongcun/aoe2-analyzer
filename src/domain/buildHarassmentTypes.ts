/**
 * 外部骚扰确定性情景引擎、双式资源守恒账本与面向下游多 TC 扩展钩子的纯类型契约（issue 1954 · Rule 4 冻结契约）。
 * 严禁任何非顶层 import type 的运行期导入（100% CORE-free、ECO-free、mapModels-free）。
 */
import type { Stock } from './buildSim';
import type { DistanceTier } from './mapModelTypes';

/** 本期支持受扰的 5 类陆地采集工种（UI 固定序：伐木/采金置顶，排除 TC 脚下肉类、捕鱼与建造） */
export const HARASSMENT_TASKS = ['wood', 'gold', 'berries', 'farm', 'stone'] as const;
export type HarassmentTask = (typeof HARASSMENT_TASKS)[number];

/** 单方案骚扰事件硬上限（PRD D8） */
export const MAX_HARASSMENT_EVENTS = 4 as const;
export const MAX_GOLD_RELOCATE_EVENTS = 1 as const;

export const HARASSMENT_BOUNDS = Object.freeze({
  atSec: { min: 0, max: 3600 },
  count: { min: 0, max: 80 },
  durationSec: { min: 0, max: 600 },
  tiles: { min: 1, max: 60 },
} as const);

/** 情景一：指定时刻陆地资源区受扰停采躲 TC */
export interface RaidShelterEvent {
  readonly type: 'raid_shelter';
  /** 触发时刻（游戏秒，0–3600 整数） */
  readonly atSec: number;
  /** 受影响陆地采集工种 */
  readonly task: HarassmentTask;
  /** 请求撤离人数（0–80 整数；0 跳过全过程；超出当刻合资格池自动夹紧） */
  readonly count: number;
  /** 抵达 TC 后的驻留躲避时长（秒，0–600 整数；0 跳过往返与无事件完全一致） */
  readonly durationSec: number;
}

export type GoldRelocateCampStrategy = 'build_camp' | 'walk_tc';
export type GoldRelocateTargetSite = 'secondary' | 'third';

/** 情景二：指定时刻主金被压被迫转次金（或竞技场墙外三金），持续至模拟结束 */
export interface GoldRelocateEvent {
  readonly type: 'gold_relocate';
  /** 触发时刻（游戏秒，0–3600 整数） */
  readonly atSec: number;
  /** 次金营地策略：'build_camp' 补建文明同源投放建筑（默认）；'walk_tc' 不补营长途回 TC */
  readonly campStrategy: GoldRelocateCampStrategy;
  /** 目标矿点：默认 'secondary'（次金/墙内次金）；已建模且含 third_gold 地图可选 'third'（墙外三金） */
  readonly targetSite?: GoldRelocateTargetSite;
  /** 可选显式覆写：次金到 TC 单程格数（1–60，保留至多 1 位小数）；省略时按地图/通用规则派生 */
  readonly secondaryGoldToTcTiles?: number;
  /** 可选显式覆写：主金至次金单程转场格数（1–60，保留至多 1 位小数）；省略时按正交公式派生 */
  readonly relocateWalkTiles?: number;
}

/**
 * 可扩展确定性扰动事件联合类型（按 type 判别）。
 * 本期严格仅含两类外部骚扰；未来若扩展其他扰动类型可在联合类型追加新分支。
 */
export type HarassmentEvent = RaidShelterEvent | GoldRelocateEvent;

export type DistanceSourceTier = 'map_rms_radius' | 'generic_default' | 'orthogonal_formula' | 'user_override';

/** 已建模地图注入的次金/三金物理默认距（零 mapModels.json 耦合，由调用方经 extractMapGoldRelocateDefaults 传入） */
export interface HarassmentMapGoldDefaults {
  readonly mapId: string;
  readonly mapName: string;
  readonly tier: DistanceTier;
  readonly secondaryGoldToTcTiles: number;
  readonly thirdGoldToTcTiles: number | null;
  readonly sourceLabelZh: string;
  /** 可选：已建模地图实测主金至备用金直线转场格数下界（如阿拉伯 1v1；闭图竞技场为 null） */
  readonly relocateWalkTiles?: number | null;
  readonly relocateSourceLabelZh?: string | null;
  /** 可选：三金是否位于预置围墙外（竞技场 true；开放图阿拉伯 false；未传时按历史默认 true 处理） */
  readonly thirdGoldIsOutsideWall?: boolean;
  /** 可选：三金专属来源口径标签（未传时复用 sourceLabelZh） */
  readonly thirdSourceLabelZh?: string | null;
  /** 可选：次金是否位于主矿/墙内矿名义容量之外（阿拉伯副金位于 outsideNear，不计入主金 5,600 消耗） */
  readonly secondaryGoldOutsideInsideCap?: boolean;
}

export interface ResolvedGoldRelocateDistances {
  readonly targetSite: GoldRelocateTargetSite;
  readonly secondaryGoldToTcTiles: number;
  readonly secondarySourceTier: DistanceSourceTier;
  readonly secondarySourceLabelZh: string;
  readonly relocateWalkTiles: number;
  readonly relocateSourceTier: DistanceSourceTier;
  readonly relocateSourceLabelZh: string;
  readonly isOutsideWallThirdGold: boolean;
  /** 可选：目标备用矿是否位于 zones.inside 名义金矿容量之外（竞技场三金与阿拉伯副金/三金为 true） */
  readonly excludesInsideGoldCap?: boolean;
}

/**
 * 某精确游戏时刻的双式资源守恒账本快照（供 issue 1954 A/B 同刻账本及 issue 1955 三层宏观账本共用）。
 * 严格不变量（误差 <= 1e-6）：
 * 1) 有效产出守恒：gatheredTotal[r] === deposited[r] + inHand[r]；
 * 2) 资产负债守恒：stock[r] === start[r] + deposited[r] + grants[r] + techReward[r] + marketNet[r] - spentTotal[r]；
 * 3) harassmentDiscarded 四资源恒为 0 且 stock[r] >= 0。
 */
export interface HarassmentLedgerSnapshot {
  readonly atSec: number;
  /** t=0 期初库存（含文明起始资源加减） */
  readonly start: Stock;
  /** 自 t=0 起经村民/渔船实际交仓入库的累计产出（含交仓加成与 SPECIAL_INCOME 副产，不含初始/赠资/科技返金/市场） */
  readonly deposited: Stock;
  /** atSec 时刻全部在岗/在途/撤离/转场/施工冻结农民（含渔船）袋中手持资源合计 */
  readonly inHand: Stock;
  /** 有效累计实际采出（严格等于 deposited + inHand，零幽灵资源） */
  readonly gatheredTotal: Stock;
  /** atSec 时刻可用资源库存 */
  readonly stock: Stock;
  /** 自 t=0 起时代晋升赠资累计（含抵消项） */
  readonly grants: Stock;
  /** 自 t=0 起科技/升级返金累计（如西班牙） */
  readonly techReward: Stock;
  /** 自 t=0 起全部累计支出（建造、训练、研究、续田、次金补营） */
  readonly spentTotal: Stock;
  /** 其中次金补建新投放建筑的额外支出（未补营或未扣费时全 0） */
  readonly spentSecondaryCamp: Stock;
  /** 自 t=0 起市场交易净变动（卖出为负、买入/得金为正） */
  readonly marketNet: Stock;
  /** 既有非骚扰跨资源转岗/借工/引猪/重型锁定产生的清包审计量（与骚扰路径严格分离） */
  readonly nonHarassmentDiscarded: Stock;
  /** 骚扰状态机路径清包量（不变量：恒为 { food: 0, wood: 0, gold: 0, stone: 0 }） */
  readonly harassmentDiscarded: Stock;
}

/** 停工村民秒数学并集拆解（逐 0.1s tick 按单人状态互斥累计，绝不双计） */
export interface HarassmentWorkerSecondsBreakdown {
  readonly total: number;
  readonly retreat: number;
  readonly shelter: number;
  readonly returnWalk: number;
  readonly relocate: number;
  readonly buildCamp: number;
}

export type RaidShelterStatus = 'executed' | 'clamped' | 'skipped_zero' | 'zero_eligible' | 'after_sim_end';

export interface RaidShelterReceipt {
  readonly type: 'raid_shelter';
  readonly inputIndex: number;
  readonly atSec: number;
  readonly task: HarassmentTask;
  readonly requestedCount: number;
  readonly eligibleCount: number;
  readonly actualCount: number;
  readonly clamped: boolean;
  readonly clampReasonZh: string | null;
  readonly excludedBuildersCount: number;
  readonly excludedBorrowedCount: number;
  readonly durationSec: number;
  /** 单人标准三段耗时（秒，按触发刻移速离散向上取整至 0.1s；跳过/未触发时为 0） */
  readonly retreatSecPerWorker: number;
  readonly shelterSecPerWorker: number;
  readonly returnSecPerWorker: number;
  readonly windowStartSec: number;
  readonly windowEndSec: number;
  /** 本事件受扰农民抵达 TC 瞬间一次性入账的在手资源总量（守恒入仓） */
  readonly depositedOnArrival: number;
  /** 是否与另一条同工种事件产生同人重叠并按 max(shelterUntil) 合并延长 */
  readonly overlapMerged: boolean;
  readonly status: RaidShelterStatus;
}

/** 7 态穷尽次金营地终态枚举（TRD v2 §二 P1-2） */
export type GoldRelocateCampStatus =
  'completed' | 'completed_after_wait' | 'building_incomplete' | 'unbuilt_insufficient_resources' | 'unbuilt_no_miners' | 'walk_tc' | 'after_sim_end';

export interface GoldRelocateReceipt {
  readonly type: 'gold_relocate';
  readonly inputIndex: number;
  readonly atSec: number;
  readonly campStrategy: GoldRelocateCampStrategy;
  readonly targetSite: GoldRelocateTargetSite;
  readonly relocatedMiners: number;
  readonly delayedToFirstArrival: boolean;
  readonly distances: ResolvedGoldRelocateDistances;
  readonly relocateSecPerWorker: number;
  /** 转场刻主金农携出并守恒保留的手持旧金总量 */
  readonly carriedPreservedGold: number;
  /** 文明同源投放建筑 ID（584 采矿场 / 1808 骡车 / 2556 聚落） */
  readonly campBuildingId: number;
  readonly campBuildingNameZh: string;
  readonly campCost: Stock;
  readonly campPaid: boolean;
  readonly campPaidAt: number | null;
  readonly campCompletedAt: number | null;
  readonly campBuildersCount: number;
  readonly campBuildDurationSec: number;
  readonly campWaitResourceSec: number;
  readonly campPopAdded: number;
  readonly campStatus: GoldRelocateCampStatus;
  readonly unbuiltReasonZh: string | null;
  /** 切墙外三金后在墙外实际入库的新采毛金/净金（不扣竞技场墙内 8,800 上限） */
  readonly outsideThirdGoldMinedGross: number;
  readonly outsideThirdGoldMinedNet: number;
}

export type HarassmentEventReceipt = RaidShelterReceipt | GoldRelocateReceipt;

/** 时间线轨道与无障碍分段清单消费的受扰窗口 */
export interface HarassmentTimelineWindow {
  readonly id: string;
  readonly type: 'raid_shelter' | 'gold_relocate';
  /** 映射到 TimelineChart 轨道行：wood->wood, gold->gold, berries/farm->food, stone->stone */
  readonly rowKey: 'food' | 'wood' | 'gold' | 'stone';
  readonly task: HarassmentTask;
  readonly from: number;
  readonly to: number;
  readonly clamped: boolean;
  readonly shortLabelZh: string;
  readonly ariaLabelZh: string;
}

/** BuildTimeline.harassmentReport 完整输出（无有效骚扰事件时严格省略该键） */
export interface BuildHarassmentReport {
  readonly events: readonly HarassmentEvent[];
  readonly receipts: readonly HarassmentEventReceipt[];
  readonly workerSeconds: HarassmentWorkerSecondsBreakdown;
  readonly windows: readonly HarassmentTimelineWindow[];
  readonly secondaryGoldActive: boolean;
  readonly outsideThirdGoldMinedGross: number;
  readonly outsideThirdGoldMinedNet: number;
  readonly minStockObserved: Stock;
  /** 最后一个活跃骚扰窗口结束时刻的同刻账本（如算例 2 的 11:27.6） */
  readonly ledgerAtLastWindowEnd: HarassmentLedgerSnapshot | null;
  /** 到达目标时代（或模拟终点）时刻的同刻账本 */
  readonly ledgerAtEnd: HarassmentLedgerSnapshot;
}

/**
 * 面向下游 issue 1955（多 TC 纵深推演）的显式扩展钩子契约：
 * 本期仅使用默认单 TC 行为；下游可无缝注入多 TC 躲避距离与三层支出分类，无需改写骚扰状态机。
 */
export interface HarassmentMultiTcHooks {
  /** 覆盖某工种撤离/返岗至最近己方 TC 的单程格数（多 TC 就近躲避预留） */
  readonly resolveShelterDistanceTiles?: (task: HarassmentTask, defaultTiles: number) => number;
  /** 当次金补建新营扣费时向外部宏观账本记账（如 spentEco.wood / spentEco.food 分类入账） */
  readonly onSecondaryCampSpend?: (cost: Stock, buildingId: number, atSec: number) => void;
}

/** CustomSimOptions 与 BuildSimRunOptions 共同继承的账本与多 TC 扩展选项（TRD v2 §四 P1-4） */
export interface BuildSimLedgerOptions {
  /** 可选精确查询时刻（秒）：在 runOnce 对应 tick 捕获同刻双式资源账本（不改变任何物理模拟） */
  readonly ledgerAtSec?: number;
  /** 强制启用资源账本追踪（默认仅在有活跃骚扰或传 ledgerAtSec 时开启） */
  readonly captureLedger?: boolean;
  /** 预留给下游 issue 1955 多 TC 纵深注入的扩展钩子 */
  readonly multiTcHooks?: HarassmentMultiTcHooks;
  /** 显式跳过主路径 timelineSeries 稀疏轨迹录制（求解器阶段 1 搜索循环与列表页摘要预览专用，默认 false） */
  skipTimelineSeries?: boolean;
}
