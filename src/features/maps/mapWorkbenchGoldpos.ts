/**
 * 1v1 竞技场敌方主金朝向三态（unknown / forward / back）纯视图逻辑（Issue 1908）。
 * 与 mapWorkbenchViewModel、MapRangeOverlayPanel、MapArenaTacticsCards 共享，严守背金不可判定与未侦察禁绿规则。
 */
import type { RangeCoverageResult, RangeCoverageStatus } from '../../domain/mapAnalysisTypes';
import type { DistanceTier, MapEnemyGoldPosition } from '../../domain/mapModelTypes';

export const BACK_GOLD_UNAVAILABLE_REASON = '已侦察背金：前金压金模型不适用，背金距墙的多局分布待校准。';

export const GOLDPOS_OPTIONS: readonly (readonly [MapEnemyGoldPosition, string])[] = [
  ['unknown', '未侦察'],
  ['forward', '前金'],
  ['back', '背金'],
];

export function applyEnemyGoldposCoverage(base: RangeCoverageResult, goldpos: MapEnemyGoldPosition): RangeCoverageResult {
  if (goldpos !== 'back') return base;
  return {
    ...base,
    status: 'unavailable',
    effectiveShotDistance: null,
    marginTiles: null,
    coveredByDistanceTier: null,
    marginByDistanceTier: null,
    reason: BACK_GOLD_UNAVAILABLE_REASON,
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
): { readonly text: string; readonly cls: string } {
  if (goldpos === 'back') {
    return { text: '背金 · 前金模型不适用', cls: 'map-wb-pill-neutral' };
  }
  if (goldpos === 'unknown') {
    if (status === 'covered') return { text: '未侦察 · 仅前金可覆盖', cls: 'map-wb-pill-warn' };
    if (status === 'seedDependent') return { text: '未侦察 · 前金随图位波动', cls: 'map-wb-pill-warn' };
    if (status === 'outOfRange') return { text: '未侦察 · 前金也够不到', cls: 'map-wb-pill-neutral' };
    if (status === 'unknown') return { text: '数据待补，暂不判定', cls: 'map-wb-pill-neutral' };
    return { text: '当前不可用', cls: 'map-wb-pill-neutral' };
  }
  if (status === 'covered') return { text: '全档可覆盖', cls: 'map-wb-pill-good' };
  if (status === 'seedDependent') return { text: '随图位波动', cls: 'map-wb-pill-warn' };
  if (status === 'outOfRange') return { text: '射程不足', cls: 'map-wb-pill-bad' };
  if (status === 'unknown') return { text: '数据待补，暂不判定', cls: 'map-wb-pill-neutral' };
  return { text: '当前不可用', cls: 'map-wb-pill-neutral' };
}

export function getCastleDropStatusPill(
  ageLocked: boolean,
  goldpos: MapEnemyGoldPosition,
  coverage: RangeCoverageResult,
  seed: DistanceTier,
): { readonly tone: 'good' | 'warn' | 'neutral'; readonly text: string } {
  if (ageLocked) return { tone: 'warn', text: '封建未解锁' };
  if (goldpos === 'back') return { tone: 'neutral', text: '背金 · 前金模型不适用' };
  const coveredThisTier =
    coverage.status === 'covered' || (coverage.status === 'seedDependent' && Boolean(coverage.coveredByDistanceTier?.[seed]));
  if (goldpos === 'unknown') {
    if (coveredThisTier) return { tone: 'warn', text: '未侦察 · 仅前金可覆盖' };
    if (coverage.status === 'seedDependent') return { tone: 'warn', text: '未侦察 · 前金随档位波动' };
    return { tone: 'neutral', text: '未侦察 · 前金也够不到' };
  }
  if (coverage.status === 'covered') return { tone: 'good', text: '前金 · 全档可覆盖' };
  if (coveredThisTier) return { tone: 'good', text: '前金 · 当前档位可覆盖' };
  if (coverage.status === 'seedDependent') return { tone: 'warn', text: '前金 · 随档位波动' };
  return { tone: 'neutral', text: '前金 · 射程不足' };
}
