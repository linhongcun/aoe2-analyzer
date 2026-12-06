/**
 * 多规模地图物理工作台纯 UI 适配层（Issue 1952，零 React / 零 CORE / 零 ECO）。
 * 100% 消费 Issue 1951 mapSpatial 公开契约，提供 11 个团战主路段规范映射、22 组主/副路线配对、
 * 敌方参照轴元数据与角色口径提示，不含任何平行距离或矿量硬编码。
 */
import type { MapMatchSize, MapPhysicalModel, MapPlayerRole, MapSpatialRelationKind, MapSpatialRoute, MapSpatialRouteId } from '../../domain/mapModelTypes';
import { getSpatialRoute, getSpatialRoutes } from '../../domain/mapSpatial';

export type TeamMatchSize = Exclude<MapMatchSize, '1v1'>;

export interface SpatialRouteSamplePair {
  readonly fromSlot: string;
  readonly toSlot: string;
  readonly fromRoleShort: '边' | '内';
  readonly toRoleShort: '边' | '内' | null;
  readonly toSuffixZh: string;
  readonly primaryTiles: number;
  readonly secondaryTiles: number;
}

export interface SpatialRoutePairCard {
  readonly primaryRouteId: MapSpatialRouteId;
  readonly secondaryRouteId: MapSpatialRouteId;
  readonly primaryRoute: MapSpatialRoute;
  readonly secondaryRoute: MapSpatialRoute;
  readonly isRelic: boolean;
  readonly shortLabelZh: string;
  readonly relationKind: MapSpatialRelationKind;
  readonly relationBadgeZh: '对位敌家' | '跨侧敌家' | '己方驰援' | '公共争夺';
  readonly relationTone: 'bad' | 'warn' | 'link' | 'accent';
  readonly isEnemyAxis: boolean;
  readonly samples: readonly SpatialRouteSamplePair[];
}

export interface EnemyReferenceAxisMeta {
  readonly routeId: MapSpatialRouteId;
  readonly fromLabelZh: string;
  readonly targetAxisZh: string;
}

const PRIMARY_TO_SECONDARY: Readonly<Partial<Record<MapSpatialRouteId, MapSpatialRouteId>>> = {
  flank_to_direct_enemy_wall: 'flank_to_direct_enemy_gate',
  flank_to_ally_flank_wall: 'flank_to_ally_flank_gate',
  flank_to_cross_enemy_wall: 'flank_to_cross_enemy_gate',
  flank_to_ally_pocket_wall: 'flank_to_ally_pocket_gate',
  flank_to_relic_nearest: 'flank_to_relic_farthest',
  pocket_to_ally_same_flank_wall: 'pocket_to_ally_same_flank_gate',
  pocket_to_ally_opposite_flank_wall: 'pocket_to_ally_opposite_flank_gate',
  pocket_to_direct_enemy_pocket_wall: 'pocket_to_direct_enemy_pocket_gate',
  pocket_to_same_enemy_flank_wall: 'pocket_to_same_enemy_flank_gate',
  pocket_to_opposite_enemy_flank_wall: 'pocket_to_opposite_enemy_flank_gate',
  pocket_to_relic_nearest: 'pocket_to_relic_farthest',
};

const SECONDARY_TO_PRIMARY: Readonly<Record<string, MapSpatialRouteId>> = Object.fromEntries(
  Object.entries(PRIMARY_TO_SECONDARY).map(([primary, secondary]) => [secondary, primary as MapSpatialRouteId]),
);

const ROUTES_2V2_FLANK: readonly MapSpatialRouteId[] = [
  'flank_to_direct_enemy_wall',
  'flank_to_ally_flank_wall',
  'flank_to_cross_enemy_wall',
  'flank_to_relic_nearest',
];

const ROUTES_34_FLANK: readonly MapSpatialRouteId[] = ['flank_to_direct_enemy_wall', 'flank_to_ally_pocket_wall', 'flank_to_relic_nearest'];

const ROUTES_34_POCKET: readonly MapSpatialRouteId[] = [
  'pocket_to_ally_same_flank_wall',
  'pocket_to_ally_opposite_flank_wall',
  'pocket_to_direct_enemy_pocket_wall',
  'pocket_to_same_enemy_flank_wall',
  'pocket_to_opposite_enemy_flank_wall',
  'pocket_to_relic_nearest',
];

const ENEMY_PRIMARY_ROUTES: ReadonlySet<MapSpatialRouteId> = new Set([
  'flank_to_direct_enemy_wall',
  'flank_to_cross_enemy_wall',
  'pocket_to_direct_enemy_pocket_wall',
  'pocket_to_same_enemy_flank_wall',
  'pocket_to_opposite_enemy_flank_wall',
]);

const ROUTE_SHORT_LABELS: Readonly<Partial<Record<MapSpatialRouteId, string>>> = {
  flank_to_direct_enemy_wall: '对位敌边',
  flank_to_ally_flank_wall: '己方另一边',
  flank_to_cross_enemy_wall: '斜对敌边',
  flank_to_ally_pocket_wall: '相邻己内',
  flank_to_relic_nearest: '中场圣物',
  pocket_to_ally_same_flank_wall: '同侧己边',
  pocket_to_ally_opposite_flank_wall: '异侧己边',
  pocket_to_direct_enemy_pocket_wall: '对位敌内',
  pocket_to_same_enemy_flank_wall: '同侧敌边',
  pocket_to_opposite_enemy_flank_wall: '异侧敌边',
  pocket_to_relic_nearest: '中场圣物',
};

const AXIS_LABEL_ZH: Readonly<Partial<Record<MapSpatialRouteId, string>>> = {
  flank_to_direct_enemy_wall: '对位敌边轴',
  flank_to_cross_enemy_wall: '斜对敌边轴',
  pocket_to_direct_enemy_pocket_wall: '对位敌内轴',
  pocket_to_same_enemy_flank_wall: '同侧敌边轴',
  pocket_to_opposite_enemy_flank_wall: '异侧敌边轴',
};

export function allowedPrimaryRoutesFor(size: MapMatchSize, role: MapPlayerRole): readonly MapSpatialRouteId[] {
  if (size === '1v1') return [];
  if (size === '2v2') return role === 'flank' ? ROUTES_2V2_FLANK : [];
  if (role === 'pocket') return ROUTES_34_POCKET;
  if (role === 'flank') return ROUTES_34_FLANK;
  return [];
}

export function defaultPrimaryRouteFor(size: MapMatchSize, role: MapPlayerRole): MapSpatialRouteId | null {
  if (size === '1v1') return null;
  if (role === 'pocket' && (size === '3v3' || size === '4v4')) return 'pocket_to_ally_same_flank_wall';
  return 'flank_to_direct_enemy_wall';
}

export function normalizePrimaryRouteId(size: MapMatchSize, role: MapPlayerRole, rawRoute: string | null | undefined): MapSpatialRouteId | null {
  const fallback = defaultPrimaryRouteFor(size, role);
  if (size === '1v1' || fallback === null) return null;
  const trimmed = rawRoute?.trim() ?? '';
  if (!trimmed) return fallback;
  const allowed = allowedPrimaryRoutesFor(size, role);
  if (allowed.includes(trimmed as MapSpatialRouteId)) {
    return trimmed as MapSpatialRouteId;
  }
  const mappedPrimary = SECONDARY_TO_PRIMARY[trimmed];
  if (mappedPrimary && allowed.includes(mappedPrimary)) {
    return mappedPrimary;
  }
  return fallback;
}

export function isEnemySpatialRoute(routeId: MapSpatialRouteId | null | undefined): boolean {
  if (!routeId) return false;
  if (ENEMY_PRIMARY_ROUTES.has(routeId)) return true;
  const primary = SECONDARY_TO_PRIMARY[routeId];
  return primary !== undefined && ENEMY_PRIMARY_ROUTES.has(primary);
}

export function defaultEnemyAxisRouteFor(size: MapMatchSize, role: MapPlayerRole): MapSpatialRouteId | null {
  if (size === '1v1') return null;
  if (role === 'pocket' && (size === '3v3' || size === '4v4')) return 'pocket_to_direct_enemy_pocket_wall';
  return 'flank_to_direct_enemy_wall';
}

export function getSpatialRouteShortLabel(routeId: MapSpatialRouteId | null | undefined): string {
  if (!routeId) return '对位敌边';
  const primary = SECONDARY_TO_PRIMARY[routeId] ?? routeId;
  return ROUTE_SHORT_LABELS[primary] ?? '目标路段';
}

export function resolveEnemyAxisMeta(size: TeamMatchSize, role: MapPlayerRole, axisRouteId: MapSpatialRouteId | null): EnemyReferenceAxisMeta {
  const fallback = defaultEnemyAxisRouteFor(size, role) ?? 'flank_to_direct_enemy_wall';
  const candidate = axisRouteId && isEnemySpatialRoute(axisRouteId) ? (SECONDARY_TO_PRIMARY[axisRouteId] ?? axisRouteId) : fallback;
  const allowed = allowedPrimaryRoutesFor(size, role);
  const routeId = allowed.includes(candidate) ? candidate : fallback;
  const roleZh = role === 'pocket' ? '内家' : '边家';
  return {
    routeId,
    fromLabelZh: `${size} ${roleZh}`,
    targetAxisZh: AXIS_LABEL_ZH[routeId] ?? '对位敌家轴',
  };
}

function relationMetaFor(relationKind: MapSpatialRelationKind): {
  readonly badge: SpatialRoutePairCard['relationBadgeZh'];
  readonly tone: SpatialRoutePairCard['relationTone'];
} {
  if (relationKind === 'direct_enemy') return { badge: '对位敌家', tone: 'bad' };
  if (relationKind === 'cross_enemy') return { badge: '跨侧敌家', tone: 'warn' };
  if (relationKind === 'relic') return { badge: '公共争夺', tone: 'accent' };
  return { badge: '己方驰援', tone: 'link' };
}

function roleShortChar(role: MapPlayerRole | 'relic'): '边' | '内' | null {
  if (role === 'pocket') return '内';
  if (role === 'flank') return '边';
  return null;
}

function sampleSuffixFor(size: MapMatchSize, primaryRouteId: MapSpatialRouteId): string {
  if (size !== '3v3') return '';
  if (primaryRouteId === 'pocket_to_ally_same_flank_wall') return '（较近）';
  if (primaryRouteId === 'pocket_to_ally_opposite_flank_wall') return '（较远）';
  return '';
}

export function buildSpatialRouteCards(model: MapPhysicalModel, role: MapPlayerRole): readonly SpatialRoutePairCard[] {
  if (model.matchSize === '1v1') return [];
  const primaryIds = allowedPrimaryRoutesFor(model.matchSize, role);
  const cards: SpatialRoutePairCard[] = [];

  for (const primaryRouteId of primaryIds) {
    const secondaryRouteId = PRIMARY_TO_SECONDARY[primaryRouteId];
    if (!secondaryRouteId) continue;
    const primaryRoute = getSpatialRoute(model, primaryRouteId, role);
    const secondaryRoute = getSpatialRoute(model, secondaryRouteId, role);
    if (!primaryRoute || !secondaryRoute) continue;

    const rel = relationMetaFor(primaryRoute.relationKind);
    const isRelic = primaryRoute.endpointKind === 'relic';
    const fromRoleShort = roleShortChar(primaryRoute.fromRole) ?? '边';
    const toRoleShort = roleShortChar(primaryRoute.toRole);
    const toSuffixZh = sampleSuffixFor(model.matchSize, primaryRouteId);

    const primaryDirs = primaryRoute.metric.status === 'known' ? (primaryRoute.metric.samples?.directions ?? []) : [];
    const secondaryDirs = secondaryRoute.metric.status === 'known' ? (secondaryRoute.metric.samples?.directions ?? []) : [];
    const samples: SpatialRouteSamplePair[] = [];
    const len = Math.min(primaryDirs.length, secondaryDirs.length);
    for (let i = 0; i < len; i += 1) {
      const pDir = primaryDirs[i]!;
      const sDir = secondaryDirs[i]!;
      samples.push({
        fromSlot: pDir.fromSlot ?? `P${i + 1}`,
        toSlot: pDir.toSlot ?? (isRelic ? 'relic' : ''),
        fromRoleShort,
        toRoleShort,
        toSuffixZh,
        primaryTiles: pDir.tiles,
        secondaryTiles: sDir.tiles,
      });
    }

    cards.push({
      primaryRouteId,
      secondaryRouteId,
      primaryRoute,
      secondaryRoute,
      isRelic,
      shortLabelZh: ROUTE_SHORT_LABELS[primaryRouteId] ?? primaryRoute.labelZh,
      relationKind: primaryRoute.relationKind,
      relationBadgeZh: rel.badge,
      relationTone: rel.tone,
      isEnemyAxis: ENEMY_PRIMARY_ROUTES.has(primaryRouteId),
      samples,
    });
  }

  return cards;
}

export function getSpatialRoleCaveat(size: MapMatchSize, role: MapPlayerRole): string | null {
  if (role !== 'pocket') return null;
  if (size === '3v3') {
    return '3v3 每队仅 1 名内家，两侧均有己边；下表以距本家 TC 较近的己边记为「同侧」，另一侧记为「异侧」。';
  }
  if (size === '4v4') {
    return '同队另一名内家已在拓扑图按环序落位；本档录像未单独采样内家互援距离，不补编数值。';
  }
  return null;
}

export function extractModelReplayMatchId(model: MapPhysicalModel): string | null {
  if (model.goldPositionSamples?.matchId) return model.goldPositionSamples.matchId;
  if (model.backGoldReference?.sample.matchId) return model.backGoldReference.sample.matchId;
  const routes = getSpatialRoutes(model);
  for (const route of routes) {
    if (route.metric.status === 'known' && route.metric.samples?.matchIds.length) {
      return route.metric.samples.matchIds[0] ?? null;
    }
  }
  return null;
}
