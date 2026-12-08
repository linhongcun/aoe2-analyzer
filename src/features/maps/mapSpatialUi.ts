/**
 * 多规模地图物理工作台纯 UI 适配层（Issue 1952 / Issue 1995 / Issue 1997，零 React / 零 CORE / 零 ECO）。
 * 100% 消费 mapSpatial 公开契约，提供竞技场 12 团战路段配对与黑森林 25 林道隘口路段映射。
 */
import type {
  EnclosedKind,
  MapMatchSize,
  MapPhysicalModel,
  MapPlayerRole,
  MapSpatialRelationKind,
  MapSpatialRoute,
  MapSpatialRouteId,
} from '../../domain/mapModelTypes';
import { getSpatialRoute } from '../../domain/mapSpatial';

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
}

export interface ForestChokeRouteCard {
  readonly primaryRouteId: MapSpatialRouteId;
  readonly primaryRoute: MapSpatialRoute;
  readonly companionRelicRoute: MapSpatialRoute | null;
  readonly isRelic: boolean;
  readonly isDirectFrontChoke: boolean;
  readonly isAlly: boolean;
  readonly shortLabelZh: string;
  readonly relationKind: MapSpatialRelationKind;
  readonly relationBadgeZh: '对位敌家' | '跨侧敌家' | '己方驰援' | '公共争夺';
  readonly relationTone: 'bad' | 'warn' | 'link' | 'accent';
}

const PRIMARY_TO_SECONDARY: Readonly<Partial<Record<MapSpatialRouteId, MapSpatialRouteId>>> = {
  solo_to_relic_nearest: 'solo_to_relic_farthest',
  flank_to_direct_enemy_wall: 'flank_to_direct_enemy_gate',
  flank_to_ally_flank_wall: 'flank_to_ally_flank_gate',
  flank_to_cross_enemy_wall: 'flank_to_cross_enemy_gate',
  flank_to_ally_pocket_wall: 'flank_to_ally_pocket_gate',
  flank_to_relic_nearest: 'flank_to_relic_farthest',
  pocket_to_ally_same_flank_wall: 'pocket_to_ally_same_flank_gate',
  pocket_to_ally_opposite_flank_wall: 'pocket_to_ally_opposite_flank_gate',
  pocket_to_ally_pocket_wall: 'pocket_to_ally_pocket_gate',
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

const ROUTES_3V3_POCKET: readonly MapSpatialRouteId[] = [
  'pocket_to_ally_same_flank_wall',
  'pocket_to_ally_opposite_flank_wall',
  'pocket_to_direct_enemy_pocket_wall',
  'pocket_to_same_enemy_flank_wall',
  'pocket_to_opposite_enemy_flank_wall',
  'pocket_to_relic_nearest',
];

const ROUTES_4V4_POCKET: readonly MapSpatialRouteId[] = [
  'pocket_to_ally_same_flank_wall',
  'pocket_to_ally_opposite_flank_wall',
  'pocket_to_ally_pocket_wall',
  'pocket_to_direct_enemy_pocket_wall',
  'pocket_to_same_enemy_flank_wall',
  'pocket_to_opposite_enemy_flank_wall',
  'pocket_to_relic_nearest',
];

const FOREST_ROUTES_1V1_SOLO: readonly MapSpatialRouteId[] = ['solo_to_enemy_choke', 'solo_to_relic_nearest'];

const FOREST_ROUTES_2V2_FLANK: readonly MapSpatialRouteId[] = [
  'flank_to_direct_enemy_choke',
  'flank_to_ally_flank_choke',
  'flank_to_cross_enemy_choke',
  'flank_to_relic_nearest',
];

const FOREST_ROUTES_34_FLANK: readonly MapSpatialRouteId[] = [
  'flank_to_direct_enemy_choke',
  'flank_to_ally_pocket_choke',
  'flank_to_relic_nearest',
];

const FOREST_ROUTES_3V3_POCKET: readonly MapSpatialRouteId[] = [
  'pocket_to_ally_same_flank_choke',
  'pocket_to_ally_opposite_flank_choke',
  'pocket_to_direct_enemy_pocket_choke',
  'pocket_to_same_enemy_flank_choke',
  'pocket_to_opposite_enemy_flank_choke',
  'pocket_to_relic_nearest',
];

const FOREST_ROUTES_4V4_POCKET: readonly MapSpatialRouteId[] = [
  'pocket_to_ally_same_flank_choke',
  'pocket_to_ally_opposite_flank_choke',
  'pocket_to_ally_pocket_choke',
  'pocket_to_direct_enemy_pocket_choke',
  'pocket_to_same_enemy_flank_choke',
  'pocket_to_opposite_enemy_flank_choke',
  'pocket_to_relic_nearest',
];

const ROUTE_SHORT_LABELS: Readonly<Partial<Record<MapSpatialRouteId, string>>> = {
  solo_to_enemy_choke: '对位敌家',
  solo_to_relic_nearest: '中场圣物',
  flank_to_direct_enemy_wall: '对位敌边',
  flank_to_direct_enemy_choke: '对位敌边',
  flank_to_ally_flank_wall: '己方另一边',
  flank_to_ally_flank_choke: '己方另一边',
  flank_to_cross_enemy_wall: '斜对敌边',
  flank_to_cross_enemy_choke: '斜对敌边',
  flank_to_ally_pocket_wall: '相邻己内',
  flank_to_ally_pocket_choke: '相邻己内',
  flank_to_relic_nearest: '中场圣物',
  pocket_to_ally_same_flank_wall: '同侧己边',
  pocket_to_ally_same_flank_choke: '同侧己边',
  pocket_to_ally_opposite_flank_wall: '异侧己边',
  pocket_to_ally_opposite_flank_choke: '异侧己边',
  pocket_to_ally_pocket_wall: '同队另一内家',
  pocket_to_ally_pocket_choke: '同队另一内家',
  pocket_to_direct_enemy_pocket_wall: '对位敌内',
  pocket_to_direct_enemy_pocket_choke: '对位敌内',
  pocket_to_same_enemy_flank_wall: '同侧敌边',
  pocket_to_same_enemy_flank_choke: '同侧敌边',
  pocket_to_opposite_enemy_flank_wall: '异侧敌边',
  pocket_to_opposite_enemy_flank_choke: '异侧敌边',
  pocket_to_relic_nearest: '中场圣物',
};

export function allowedPrimaryRoutesFor(
  size: MapMatchSize,
  role: MapPlayerRole,
  enclosedKind?: EnclosedKind,
): readonly MapSpatialRouteId[] {
  if (enclosedKind === 'forest_choke') {
    if (size === '1v1') return role === 'solo' ? FOREST_ROUTES_1V1_SOLO : [];
    if (size === '2v2') return role === 'flank' ? FOREST_ROUTES_2V2_FLANK : [];
    if (role === 'pocket') return size === '4v4' ? FOREST_ROUTES_4V4_POCKET : FOREST_ROUTES_3V3_POCKET;
    if (role === 'flank') return FOREST_ROUTES_34_FLANK;
    return [];
  }
  if (size === '1v1') return [];
  if (size === '2v2') return role === 'flank' ? ROUTES_2V2_FLANK : [];
  if (role === 'pocket') return size === '4v4' ? ROUTES_4V4_POCKET : ROUTES_3V3_POCKET;
  if (role === 'flank') return ROUTES_34_FLANK;
  return [];
}

export function defaultPrimaryRouteFor(
  size: MapMatchSize,
  role: MapPlayerRole,
  enclosedKind?: EnclosedKind,
): MapSpatialRouteId | null {
  if (enclosedKind === 'forest_choke') {
    if (size === '1v1') return 'solo_to_enemy_choke';
    if (role === 'pocket' && (size === '3v3' || size === '4v4')) return 'pocket_to_ally_same_flank_choke';
    return 'flank_to_direct_enemy_choke';
  }
  if (size === '1v1') return null;
  if (role === 'pocket' && (size === '3v3' || size === '4v4')) return 'pocket_to_ally_same_flank_wall';
  return 'flank_to_direct_enemy_wall';
}

export function normalizePrimaryRouteId(
  size: MapMatchSize,
  role: MapPlayerRole,
  rawRoute: string | null | undefined,
  enclosedKind?: EnclosedKind,
): MapSpatialRouteId | null {
  const fallback = defaultPrimaryRouteFor(size, role, enclosedKind);
  if (fallback === null) return null;
  const trimmed = rawRoute?.trim() ?? '';
  if (!trimmed) return fallback;
  const allowed = allowedPrimaryRoutesFor(size, role, enclosedKind);
  if (allowed.includes(trimmed as MapSpatialRouteId)) {
    return trimmed as MapSpatialRouteId;
  }
  const mappedPrimary = SECONDARY_TO_PRIMARY[trimmed];
  if (mappedPrimary && allowed.includes(mappedPrimary)) {
    return mappedPrimary;
  }
  return fallback;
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
    });
  }

  return cards;
}

export function buildForestChokeRouteCards(model: MapPhysicalModel, role: MapPlayerRole): readonly ForestChokeRouteCard[] {
  const primaryIds = allowedPrimaryRoutesFor(model.matchSize, role, 'forest_choke');
  const cards: ForestChokeRouteCard[] = [];

  for (const primaryRouteId of primaryIds) {
    const primaryRoute = getSpatialRoute(model, primaryRouteId, role);
    if (!primaryRoute) continue;
    const isRelic = primaryRoute.endpointKind === 'relic';
    const companionId = isRelic ? PRIMARY_TO_SECONDARY[primaryRouteId] : undefined;
    const companionRelicRoute = companionId ? (getSpatialRoute(model, companionId, role) ?? null) : null;
    const rel = relationMetaFor(primaryRoute.relationKind);
    const isDirectFrontChoke = primaryRouteId === 'solo_to_enemy_choke' || primaryRouteId === 'flank_to_direct_enemy_choke';
    const isAlly =
      primaryRoute.relationKind === 'ally_same_side' ||
      primaryRoute.relationKind === 'ally_opposite_side' ||
      primaryRoute.relationKind === 'ally_adjacent';

    cards.push({
      primaryRouteId,
      primaryRoute,
      companionRelicRoute,
      isRelic,
      isDirectFrontChoke,
      isAlly,
      shortLabelZh: ROUTE_SHORT_LABELS[primaryRouteId] ?? primaryRoute.labelZh,
      relationKind: primaryRoute.relationKind,
      relationBadgeZh: rel.badge,
      relationTone: rel.tone,
    });
  }

  return cards;
}

export function getSpatialRoleCaveat(size: MapMatchSize, role: MapPlayerRole): string | null {
  if (role !== 'pocket') return null;
  if (size === '3v3') {
    return '3v3 每队仅 1 名内家，两侧均有己边；下表以距本家 TC 较近的己边记为「同侧」，另一侧记为「异侧」。';
  }
  return null;
}
