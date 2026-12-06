import type { MutableRefObject, ReactNode } from 'react';
import type {
  DistanceTier,
  MapEnemyGoldPosition,
  MapHerdPresetId,
  MapMatchSize,
  MapPhysicalModel,
  MapPlayerRole,
  MapSpatialRouteId,
  MapStartingAssetSummary,
  MapZoneResourceSummary,
} from '../../domain/mapModelTypes';
import type {
  BreachLedgerResult,
  ForwardDropLedgerResult,
  MapAnalysisContext,
  RangeCoverageResult,
  RelicControlLedgerResult,
  ScoutWallReachResult,
  SpatialRouteTravelTimeResult,
  TravelTimeResult,
} from '../../domain/mapAnalysis';
import type { RelicIncomeData } from '../../domain/relicIncome';

export type MapAnalysisAge = 2 | 3 | 4;
export type MapOverlayBuilding = 'none' | '82' | '79' | '1665';
export type MapOverlayPosition = 'offense' | 'defense';
export type MapRelicMinutes = 10 | 20;
export type MapRelicLoadStatus = 'loading' | 'ready' | 'error';

/** issue 1867 / issue 1908 / issue 1952 15 键 canonical 共享分析状态（严禁在地图页建第二套平行选择器） */
export interface MapAnalysisState {
  readonly size: MapMatchSize;
  readonly role: MapPlayerRole;
  readonly route: MapSpatialRouteId | null;
  readonly seed: DistanceTier;
  readonly civ: string;
  readonly opp: string;
  readonly age: MapAnalysisAge;
  readonly overlay: MapOverlayBuilding;
  readonly pos: MapOverlayPosition;
  readonly rtech: readonly number[];
  readonly builders: number;
  readonly relics: number;
  readonly rmin: MapRelicMinutes;
  readonly herd: MapHerdPresetId;
  readonly goldpos: MapEnemyGoldPosition;
}

/** 射程覆盖目标单行视图（同时保留 issue 1866 原始 RangeCoverageResult 供 issue 1868 卡 1 复用） */
export interface MapRangeTargetRow {
  readonly id: 'mainGold' | 'mainStone' | 'tc' | 'backForest' | 'ownGoldDef' | 'ownStoneDef' | 'forwardWorkshop' | 'nearestRelic';
  readonly label: string;
  /** 距离口径说明：true 表示跨 1 格石墙，false 表示同侧墙内无隔墙 */
  readonly crossesWall: boolean;
  readonly result: RangeCoverageResult;
}

/** issue 1867 已按当前 state 从 issue 1866 引擎推导完成的共享只读结果（供 issue 1868 五类战术卡直接复用零重复算） */
export interface MapWorkbenchDerived {
  readonly startingAssetsSelf: MapStartingAssetSummary;
  readonly startingAssetsOpp: MapStartingAssetSummary;
  readonly zoneSummary: MapZoneResourceSummary;
  /** 当 overlay === 'none' 时仍保留当前 (civ, age) 默认合法防御建筑 ID（82/79/1665） */
  readonly effectiveForwardBuildingId: 82 | 79 | 1665;
  readonly activeOverlayRange: number | null;
  readonly legalRangeTechIds: readonly number[];
  readonly rangeTargets: readonly MapRangeTargetRow[];
  /**
   * 始终按「敌墙外贴墙位 + 城堡 82（沿用 state.rtech 中城堡合法射程科技，封建自动返回 unavailable）」缓存主金覆盖结果，
   * 供 issue 1868 卡 1 直接读取，不受用户切换 overlay/pos 干扰。
   */
  readonly castleOffenseMainGoldCoverage: RangeCoverageResult;
  /**
   * 对应 effectiveForwardBuildingId（82/79/1665）的前置施工时间账；
   * 若 issue 1868 卡 1 在用户选看箭塔/城楼时仍需专算城堡 82，可直接复用 slotCtx.analysisCtx 调用 calculateForwardDropLedger 零重建上下文。
   */
  readonly forwardDrop: ForwardDropLedgerResult;
  readonly breachWall: readonly BreachLedgerResult[];
  readonly breachGate: readonly BreachLedgerResult[];
  readonly relicControl: RelicControlLedgerResult | null;
  readonly relicEscortNearest: TravelTimeResult | null;
  readonly relicEscortFarthest: TravelTimeResult | null;
  readonly scoutActive: ScoutWallReachResult;
  readonly scoutGateOnly: ScoutWallReachResult;
  readonly scoutDark: ScoutWallReachResult;
  readonly spatialRouteTravel: SpatialRouteTravelTimeResult | null;
}

/** issue 1867 / issue 1952 暴露给挂载槽的受控状态写回回调（统一走 replace: true + 合法化 + 预留键透传） */
export interface MapWorkbenchActions {
  readonly patchState: (patch: Partial<MapAnalysisState>, statusNotice?: string) => void;
  readonly switchSize: (size: MapMatchSize) => void;
  readonly switchRole: (role: MapPlayerRole) => void;
  readonly selectRoute: (routeId: MapSpatialRouteId) => void;
  readonly switchAge: (age: MapAnalysisAge) => void;
  readonly switchOverlay: (overlay: MapOverlayBuilding) => void;
  /** 供 issue 1868 卡 3 在 relicStatus === 'error' 时原地触发圣物数据分包重试 */
  readonly retryRelic: () => void;
}

/** 传递给 issue 1868 挂载槽的完整只读上下文 */
export interface MapWorkbenchSlotContext {
  readonly mapId: string;
  readonly model: MapPhysicalModel;
  readonly state: Readonly<MapAnalysisState>;
  readonly analysisCtx: Readonly<Required<MapAnalysisContext>>;
  readonly relicData: RelicIncomeData | null;
  /** 区分圣物异步数据分包的加载中 / 就绪 / 失败态，供 issue 1868 卡 3 精准降级 */
  readonly relicStatus: MapRelicLoadStatus;
  readonly derived: Readonly<MapWorkbenchDerived>;
  readonly actions: Readonly<MapWorkbenchActions>;
}

export type MapWorkbenchAfterLedgersSlot = (ctx: MapWorkbenchSlotContext) => ReactNode;

export interface MapPhysicalWorkbenchProps {
  readonly mapId: string;
  readonly model: MapPhysicalModel;
  /** 可选：Maps.tsx 透传 getMapAvailableMatchSizes(mapId)；缺省时工作台内部自动查询，保持既有单测零改动 */
  readonly availableSizes?: readonly MapMatchSize[];
  readonly params: URLSearchParams;
  readonly onUpdateParams: (next: URLSearchParams) => void;
  /**
   * 可选：工作台在 core/trees 就绪后于 useEffect 中写入经完整合法化（含 rtech 过滤与前置补齐）的 canonical 查询串（不含前导 ?），
   * 供 Maps.tsx「复制分析链接」优先读取，零新增主包体积、零触发父组件重渲染；卸载或切图时置为 null。
   */
  readonly shareSearchRef?: MutableRefObject<string | null>;
  /**
   * 可选：由 Maps.tsx 在点击目录重选当前地图时递增，通知工作台在不卸载重挂的前提下清空上一轮 interactionNotice。
   */
  readonly reselectToken?: number;
  /**
   * issue 1868 专属挂载槽：渲染位置锁定于「板块三：4 组物理时间账」之后、「板块四：物理模型来源与口径说明」之前。
   * issue 1867 阶段不传入此 prop，工作台严格渲染 null（零空壳、零占位文案、零多余间距）。
   */
  readonly renderAfterLedgers?: MapWorkbenchAfterLedgersSlot;
}
