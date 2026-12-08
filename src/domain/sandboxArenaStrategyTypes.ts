/**
 * 沙盘竞技场 1v1 策略纯领域类型、常量与敌主金三态徽标辅助（issue 1989，零 React 依赖）。
 */
import type { Core } from '../data';
import type { ForwardDropLedgerResult, MapAnalysisContext, RangeCoverageResult, RangeCoverageStatus, ScoutWallReachResult } from './mapAnalysisTypes';
import type { MapArenaTacticsModel } from './mapArenaTactics';
import type { MapCalibrationSummary } from './mapCalibrationSummary';
import type {
  DistanceQuantileSummary,
  DistanceTier,
  MapBackGoldReference,
  MapEnemyGoldPosition,
  MapHerdPresetId,
  MapPhysicalModel,
  MapStartingAssetSummary,
  MapZoneResourceSummary,
  UnknownDistanceMetric,
} from './mapModelTypes';
import type { RelicIncomeData } from './relicIncome';
import type { SandboxStrategyAge } from './sandboxArabiaStrategy';
import type { Building, Tech, Trees } from './types';

export type ArenaOverlayBuildingId = 82 | 79 | 1665;
export type ArenaRangeAnchor = 'enemy_outside_wall' | 'own_inside_defense';
export type ArenaStrategyTab = 'castle' | 'breach' | 'relic' | 'treecut';
export type ArenaDropMode = 'castle' | 'tower';
export type ArenaBadgeTone = 'good' | 'warn' | 'bad' | 'neutral';

export const ARENA_OVERLAY_BUILDING_IDS: readonly ArenaOverlayBuildingId[] = [82, 79, 1665];
export const ARENA_BUILDER_PRESETS: readonly number[] = [2, 4, 6, 8, 10];
export const ARENA_RELIC_COUNT_OPTIONS: readonly (1 | 2 | 3 | 4 | 5)[] = [1, 2, 3, 4, 5];
export const ARENA_RELIC_MINUTES_OPTIONS: readonly (10 | 20)[] = [10, 20];

const BACK_GOLD_UNAVAILABLE_REASON = '已侦察背金：前金压金模型不适用，背金距墙的多局分布待校准。';

export const GOLDPOS_OPTIONS: readonly (readonly [MapEnemyGoldPosition, string])[] = [
  ['unknown', '未侦察'],
  ['forward', '前金'],
  ['back', '背金'],
];

/** 竞技场敌方浆果丛距石墙净距专用未采样常量：严禁错绑 siteBerriesFromTcTiles（距己方 TC 步距）。 */
export const ARENA_ENEMY_BERRIES_TO_WALL_UNKNOWN: UnknownDistanceMetric = {
  status: 'unknown',
  range: null,
  unit: 'tiles',
  reason: '敌方浆果丛距石墙净距尚未采样校准，暂不判定。',
  provenance: {
    kind: 'unknown',
    version: 'DE Update 188329',
    sourceRef: 'unmeasured:arena:enemy-berries-to-wall',
    unit: 'tiles',
    conditions: '1v1 竞技场敌方浆果丛（6 丛）距石墙净距',
    summary: '敌方浆果丛距石墙净距尚未采样校准，暂不判定。',
  },
};

export interface ArenaRangeTechOption {
  readonly tech: Tech;
  readonly rangeDelta: number;
}

export interface ArenaOverlayBuildingOption {
  readonly buildingId: ArenaOverlayBuildingId;
  readonly building: Building | null;
  readonly nameZh: string;
  readonly available: boolean;
  readonly disabledReason: string | null;
}

export interface ArenaRangeTargetRow {
  readonly id: string;
  readonly label: string;
  readonly crossesWall: boolean;
  readonly isEnemyMainGold: boolean;
  readonly result: RangeCoverageResult;
  readonly badge: { readonly text: string; readonly tone: ArenaBadgeTone };
}

export interface NormalizedArenaOverlay {
  readonly buildingId: ArenaOverlayBuildingId;
  readonly techIds: readonly number[];
  readonly legalTechs: readonly ArenaRangeTechOption[];
  readonly autoNormalizeNote: string | null;
}

export interface ArenaForwardTowerDropModel {
  readonly buildingId: 79 | 1665;
  readonly buildingName: string;
  readonly goldpos: MapEnemyGoldPosition;
  readonly backGoldRef: MapBackGoldReference | null;
  readonly coverage: RangeCoverageResult;
  readonly forwardTower: ForwardDropLedgerResult;
  readonly insideStoneCap: number | null;
  readonly stoneShare: number | null;
  readonly civHighlights: readonly string[];
  readonly constructionLink: string | null;
  readonly boundaries: readonly string[];
}

export interface SandboxArenaStrategyInput {
  readonly model: MapPhysicalModel;
  readonly core: Core;
  readonly trees: Trees;
  readonly civ: string;
  readonly oppCiv: string;
  readonly tier: DistanceTier;
  readonly age: SandboxStrategyAge;
  readonly herd?: MapHerdPresetId;
  readonly overlayBuildingId: ArenaOverlayBuildingId;
  readonly anchor: ArenaRangeAnchor;
  readonly goldpos: MapEnemyGoldPosition;
  readonly rangeTechIds: readonly number[];
  readonly builders: number;
  readonly relics: 1 | 2 | 3 | 4 | 5;
  readonly relicMinutes: 10 | 20;
  readonly relicData: RelicIncomeData | null;
  readonly relicStatus: 'loading' | 'ready' | 'error';
  readonly analysisCtx?: Readonly<Required<MapAnalysisContext>>;
}

export interface ArenaBackGoldDistribution {
  readonly sampleMatchCount: number;
  readonly dataBuild: number;
  readonly nearestWallExt: DistanceQuantileSummary;
  readonly enemyGateWallExt: DistanceQuantileSummary | null;
}

export interface SandboxArenaStrategyModel {
  readonly civ: string;
  readonly civZh: string;
  readonly isGeneric: boolean;
  readonly oppCiv: string;
  readonly oppCivZh: string;
  readonly tier: DistanceTier;
  readonly age: SandboxStrategyAge;
  readonly physicalHref: string;
  readonly calibration: MapCalibrationSummary;
  readonly backGoldDistribution: ArenaBackGoldDistribution | null;
  readonly normalizedOverlay: NormalizedArenaOverlay;
  readonly overlayBuildingOptions: readonly ArenaOverlayBuildingOption[];
  readonly activeOverlayRange: number | null;
  readonly rangeTargets: readonly ArenaRangeTargetRow[];
  readonly backGoldRef: MapBackGoldReference | null;
  readonly scoutActive: ScoutWallReachResult;
  readonly scoutGateOnly: ScoutWallReachResult;
  readonly scoutDark: ScoutWallReachResult;
  readonly startingAssetsSelf: MapStartingAssetSummary;
  readonly startingAssetsOpp: MapStartingAssetSummary | null;
  readonly zoneSummary: MapZoneResourceSummary;
  readonly tactics: MapArenaTacticsModel;
  readonly towerDrop: ArenaForwardTowerDropModel;
}

export function extractBackGoldDistribution(model: MapPhysicalModel, calibration?: MapCalibrationSummary): ArenaBackGoldDistribution | null {
  const enc = model.enclosureProfile;
  if (!enc?.isMultiSeedCalibrated) return null;
  return {
    sampleMatchCount: enc.sampleMatchCount,
    dataBuild: calibration?.dataBuild ?? 188329,
    nearestWallExt: enc.nonFrontMainGoldNearestWallExt,
    enemyGateWallExt: enc.nonFrontMainGoldEnemyGateWallExt ?? null,
  };
}

export function applyEnemyGoldposCoverage(base: RangeCoverageResult, goldpos: MapEnemyGoldPosition, reasonOverride?: string): RangeCoverageResult {
  if (goldpos !== 'back') return base;
  return {
    ...base,
    status: 'unavailable',
    effectiveShotDistance: null,
    marginTiles: null,
    coveredByDistanceTier: null,
    marginByDistanceTier: null,
    reason: reasonOverride ?? BACK_GOLD_UNAVAILABLE_REASON,
  };
}

export function formatGoldposSyncLabel(goldpos: MapEnemyGoldPosition): string {
  if (goldpos === 'forward') return '主金前金';
  if (goldpos === 'back') return '主金背金';
  return '主金未侦察';
}

export function getEnemyMainGoldRangeBadge(
  status: RangeCoverageStatus,
  goldpos: MapEnemyGoldPosition,
): { readonly text: string; readonly tone: ArenaBadgeTone } {
  if (goldpos === 'back') return { text: '已侦察背金 · 不判定', tone: 'neutral' };
  if (goldpos === 'unknown') {
    if (status === 'covered') return { text: '未侦察 · 仅前金可覆盖', tone: 'warn' };
    if (status === 'seedDependent') return { text: '未侦察 · 前金随图位波动', tone: 'warn' };
    if (status === 'outOfRange') return { text: '未侦察 · 前金也够不到', tone: 'neutral' };
    if (status === 'unknown') return { text: '数据待补，暂不判定', tone: 'neutral' };
    return { text: '当前不可用', tone: 'neutral' };
  }
  if (status === 'covered') return { text: '全档可覆盖', tone: 'good' };
  if (status === 'seedDependent') return { text: '随图位波动', tone: 'warn' };
  if (status === 'outOfRange') return { text: '射程不足', tone: 'bad' };
  if (status === 'unknown') return { text: '数据待补，暂不判定', tone: 'neutral' };
  return { text: '当前不可用', tone: 'neutral' };
}

export function getStandardRangeBadge(status: RangeCoverageStatus): { readonly text: string; readonly tone: ArenaBadgeTone } {
  if (status === 'covered') return { text: '全档可覆盖', tone: 'good' };
  if (status === 'seedDependent') return { text: '随图位波动', tone: 'warn' };
  if (status === 'outOfRange') return { text: '射程不足', tone: 'bad' };
  if (status === 'unknown') return { text: '数据待补，暂不判定', tone: 'neutral' };
  return { text: '当前不可用', tone: 'neutral' };
}

export function getDropCoverageStatusPill(
  ageLocked: boolean,
  goldpos: MapEnemyGoldPosition,
  coverage: RangeCoverageResult,
  tier: DistanceTier,
): { readonly tone: ArenaBadgeTone; readonly text: string } {
  if (ageLocked) return { tone: 'warn', text: '封建未解锁' };
  if (goldpos === 'back') return { tone: 'neutral', text: '已侦察背金 · 不判定' };
  const coveredThisTier = coverage.status === 'covered' || (coverage.status === 'seedDependent' && Boolean(coverage.coveredByDistanceTier?.[tier]));
  if (goldpos === 'unknown') {
    if (coveredThisTier) return { tone: 'warn', text: '未侦察 · 仅前金可覆盖' };
    if (coverage.status === 'seedDependent') return { tone: 'warn', text: '未侦察 · 前金随档位波动' };
    return { tone: 'neutral', text: '未侦察 · 前金也够不到' };
  }
  if (coverage.status === 'covered') return { tone: 'good', text: '前金 · 全档可覆盖' };
  if (coveredThisTier) return { tone: 'good', text: '前金 · 当前档位可覆盖' };
  if (coverage.status === 'seedDependent') return { tone: 'warn', text: '前金 · 随档位波动' };
  return { tone: 'bad', text: '前金 · 射程不足' };
}

export function fmtArenaDec(val: number, maxDecimals = 1): string {
  const factor = 10 ** maxDecimals;
  return (Math.round(val * factor) / factor).toLocaleString('zh-CN', { maximumFractionDigits: maxDecimals });
}
