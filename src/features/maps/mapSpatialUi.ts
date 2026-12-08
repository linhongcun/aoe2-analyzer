/**
 * 多规模地图物理工作台纯 UI 适配层（Issue 1952 / Issue 1995 / Issue 1996 / Issue 1997，零 React / 零 CORE / 零 ECO）。
 * 100% 消费 mapSpatial 与 mapMetricFormat 公开契约，支持封闭图（closed_wall）、开放图（open_tc）与林道隘口图（forest_choke）三路线族。
 */
import { formatMapTiles1, resolveDualDistance } from '../../domain/mapMetricFormat';
import type {
  DistanceTier,
  EnclosedKind,
  MapMatchSize,
  MapPhysicalModel,
  MapPlayerRole,
  MapSpatialRelationKind,
  MapSpatialRoute,
  MapSpatialRouteId,
} from '../../domain/mapModelTypes';
import { getSpatialRoute } from '../../domain/mapSpatial';

export type MapSpatialRouteFamily = 'closed_wall' | 'open_tc' | 'forest_choke';
type MapSpatialRouteScope = MapSpatialRouteFamily | EnclosedKind;

export interface SpatialRoutePairCard {
  readonly primaryRouteId: MapSpatialRouteId;
  readonly secondaryRouteId: MapSpatialRouteId | null;
  readonly primaryRoute: MapSpatialRoute;
  readonly secondaryRoute: MapSpatialRoute | null;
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

export interface FlankPairedComparison {
  readonly directEnemyRoute: MapSpatialRoute;
  readonly allyPocketRoute: MapSpatialRoute;
  readonly directEnemyTiles: number;
  readonly allyPocketTiles: number;
  readonly deltaTiles: number;
  readonly badgeText: string;
  readonly tone: 'good' | 'warn' | 'neutral';
}

const CLOSED_PRIMARY_TO_SECONDARY: Readonly<Partial<Record<MapSpatialRouteId, MapSpatialRouteId>>> = {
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

const CLOSED_SECONDARY_TO_PRIMARY: Readonly<Record<string, MapSpatialRouteId>> = Object.fromEntries(
  Object.entries(CLOSED_PRIMARY_TO_SECONDARY).map(([primary, secondary]) => [secondary, primary as MapSpatialRouteId]),
);

const OPEN_PRIMARY_TO_SECONDARY: Readonly<Partial<Record<MapSpatialRouteId, MapSpatialRouteId>>> = {
  flank_to_relic_nearest: 'flank_to_relic_farthest',
  pocket_to_relic_nearest: 'pocket_to_relic_farthest',
};

const OPEN_SECONDARY_TO_PRIMARY: Readonly<Record<string, MapSpatialRouteId>> = Object.fromEntries(
  Object.entries(OPEN_PRIMARY_TO_SECONDARY).map(([primary, secondary]) => [secondary, primary as MapSpatialRouteId]),
);

const CLOSED_ROUTES_2V2_FLANK: readonly MapSpatialRouteId[] = [
  'flank_to_direct_enemy_wall',
  'flank_to_ally_flank_wall',
  'flank_to_cross_enemy_wall',
  'flank_to_relic_nearest',
];

const CLOSED_ROUTES_34_FLANK: readonly MapSpatialRouteId[] = [
  'flank_to_direct_enemy_wall',
  'flank_to_ally_pocket_wall',
  'flank_to_relic_nearest',
];

const CLOSED_ROUTES_3V3_POCKET: readonly MapSpatialRouteId[] = [
  'pocket_to_ally_same_flank_wall',
  'pocket_to_ally_opposite_flank_wall',
  'pocket_to_direct_enemy_pocket_wall',
  'pocket_to_same_enemy_flank_wall',
  'pocket_to_opposite_enemy_flank_wall',
  'pocket_to_relic_nearest',
];

const CLOSED_ROUTES_4V4_POCKET: readonly MapSpatialRouteId[] = [
  'pocket_to_ally_same_flank_wall',
  'pocket_to_ally_opposite_flank_wall',
  'pocket_to_ally_pocket_wall',
  'pocket_to_direct_enemy_pocket_wall',
  'pocket_to_same_enemy_flank_wall',
  'pocket_to_opposite_enemy_flank_wall',
  'pocket_to_relic_nearest',
];

const FOREST_PRIMARY_TO_SECONDARY: Readonly<Partial<Record<MapSpatialRouteId, MapSpatialRouteId>>> = {
  solo_to_relic_nearest: 'solo_to_relic_farthest',
  flank_to_relic_nearest: 'flank_to_relic_farthest',
  pocket_to_relic_nearest: 'pocket_to_relic_farthest',
};

const FOREST_SECONDARY_TO_PRIMARY: Readonly<Record<string, MapSpatialRouteId>> = Object.fromEntries(
  Object.entries(FOREST_PRIMARY_TO_SECONDARY).map(([primary, secondary]) => [secondary, primary as MapSpatialRouteId]),
);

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

const OPEN_ROUTES_2V2_FLANK: readonly MapSpatialRouteId[] = [
  'flank_to_direct_enemy_tc',
  'flank_to_ally_flank_tc',
  'flank_to_cross_enemy_tc',
  'flank_to_relic_nearest',
];
const OPEN_ROUTES_34_FLANK: readonly MapSpatialRouteId[] = [
  'flank_to_direct_enemy_tc',
  'flank_to_ally_pocket_tc',
  'flank_to_ally_flank_tc',
  'flank_to_cross_enemy_tc',
  'flank_to_relic_nearest',
];
const OPEN_ROUTES_3V3_POCKET: readonly MapSpatialRouteId[] = [
  'pocket_to_ally_same_flank_tc',
  'pocket_to_ally_opposite_flank_tc',
  'pocket_to_direct_enemy_pocket_tc',
  'pocket_to_same_enemy_flank_tc',
  'pocket_to_opposite_enemy_flank_tc',
  'pocket_to_relic_nearest',
];
const OPEN_ROUTES_4V4_POCKET: readonly MapSpatialRouteId[] = [
  'pocket_to_ally_same_flank_tc',
  'pocket_to_ally_pocket_tc',
  'pocket_to_ally_opposite_flank_tc',
  'pocket_to_direct_enemy_pocket_tc',
  'pocket_to_same_enemy_flank_tc',
  'pocket_to_opposite_enemy_flank_tc',
  'pocket_to_relic_nearest',
];

const CLOSED_ROUTE_SHORT_LABELS: Readonly<Partial<Record<MapSpatialRouteId, string>>> = {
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

const OPEN_ROUTE_SHORT_LABELS: Readonly<Partial<Record<MapSpatialRouteId, string>>> = {
  flank_to_direct_enemy_tc: '对位敌边',
  flank_to_ally_flank_tc: '己方另一边',
  flank_to_cross_enemy_tc: '斜对敌边',
  flank_to_ally_pocket_tc: '同侧相邻己内',
  flank_to_relic_nearest: '中场圣物',
  pocket_to_ally_same_flank_tc: '同侧己边',
  pocket_to_ally_pocket_tc: '同队另一内家',
  pocket_to_ally_opposite_flank_tc: '异侧己边',
  pocket_to_direct_enemy_pocket_tc: '对位敌内',
  pocket_to_same_enemy_flank_tc: '同侧敌边',
  pocket_to_opposite_enemy_flank_tc: '异侧敌边',
  pocket_to_relic_nearest: '中场圣物',
};

function toRouteFamily(scope?: MapSpatialRouteScope): MapSpatialRouteFamily {
  if (scope === 'forest_choke') return 'forest_choke';
  if (scope === 'open_tc' || scope === 'open') return 'open_tc';
  return 'closed_wall';
}

export function resolveRouteFamilyForModel(
  model?: Pick<MapPhysicalModel, 'topology'> | null,
  isOpenMap?: boolean,
  enclosedKind?: EnclosedKind,
): MapSpatialRouteFamily {
  const kind = enclosedKind ?? model?.topology.enclosedKind;
  if (kind === 'forest_choke') return 'forest_choke';
  const open = isOpenMap ?? kind === 'open';
  return open ? 'open_tc' : 'closed_wall';
}

export function allowedPrimaryRoutesFor(
  size: MapMatchSize,
  role: MapPlayerRole,
  routeFamilyOrKind: MapSpatialRouteScope = 'closed_wall',
  model?: MapPhysicalModel,
): readonly MapSpatialRouteId[] {
  const routeFamily = toRouteFamily(routeFamilyOrKind);
  let base: readonly MapSpatialRouteId[];
  if (routeFamily === 'forest_choke') {
    if (size === '1v1') base = role === 'solo' ? FOREST_ROUTES_1V1_SOLO : [];
    else if (size === '2v2') base = role === 'flank' ? FOREST_ROUTES_2V2_FLANK : [];
    else if (role === 'pocket') base = size === '4v4' ? FOREST_ROUTES_4V4_POCKET : FOREST_ROUTES_3V3_POCKET;
    else if (role === 'flank') base = FOREST_ROUTES_34_FLANK;
    else base = [];
  } else if (size === '1v1' || role === 'solo') {
    return [];
  } else if (routeFamily === 'open_tc') {
    if (size === '2v2') base = role === 'flank' ? OPEN_ROUTES_2V2_FLANK : [];
    else if (role === 'pocket') base = size === '4v4' ? OPEN_ROUTES_4V4_POCKET : OPEN_ROUTES_3V3_POCKET;
    else if (role === 'flank') base = OPEN_ROUTES_34_FLANK;
    else base = [];
  } else {
    if (size === '2v2') base = role === 'flank' ? CLOSED_ROUTES_2V2_FLANK : [];
    else if (role === 'pocket') base = size === '4v4' ? CLOSED_ROUTES_4V4_POCKET : CLOSED_ROUTES_3V3_POCKET;
    else if (role === 'flank') base = CLOSED_ROUTES_34_FLANK;
    else base = [];
  }
  if (model?.spatialRoutes && model.spatialRoutes.length > 0) {
    return base.filter((id) => getSpatialRoute(model, id) !== undefined);
  }
  return base;
}

export function defaultPrimaryRouteFor(
  size: MapMatchSize,
  role: MapPlayerRole,
  routeFamilyOrKind: MapSpatialRouteScope = 'closed_wall',
): MapSpatialRouteId | null {
  const routeFamily = toRouteFamily(routeFamilyOrKind);
  if (routeFamily === 'forest_choke') {
    if (size === '1v1') return 'solo_to_enemy_choke';
    if (role === 'pocket' && (size === '3v3' || size === '4v4')) return 'pocket_to_ally_same_flank_choke';
    return 'flank_to_direct_enemy_choke';
  }
  if (size === '1v1' || role === 'solo') return null;
  if (routeFamily === 'open_tc') {
    if (role === 'pocket' && (size === '3v3' || size === '4v4')) return 'pocket_to_ally_same_flank_tc';
    return 'flank_to_direct_enemy_tc';
  }
  if (role === 'pocket' && (size === '3v3' || size === '4v4')) return 'pocket_to_ally_same_flank_wall';
  return 'flank_to_direct_enemy_wall';
}

export function normalizePrimaryRouteId(
  size: MapMatchSize,
  role: MapPlayerRole,
  rawRoute: string | null | undefined,
  routeFamilyOrKind: MapSpatialRouteScope = 'closed_wall',
  model?: MapPhysicalModel,
): MapSpatialRouteId | null {
  const routeFamily = toRouteFamily(routeFamilyOrKind);
  const defaultRoute = defaultPrimaryRouteFor(size, role, routeFamily);
  if (defaultRoute === null) return null;
  const allowed = allowedPrimaryRoutesFor(size, role, routeFamily, model);
  const fallback = allowed.length === 0 || allowed.includes(defaultRoute) ? defaultRoute : (allowed[0] ?? null);
  if (fallback === null) return null;
  const trimmed = rawRoute?.trim() ?? '';
  if (!trimmed) return fallback;
  if (allowed.includes(trimmed as MapSpatialRouteId)) {
    return trimmed as MapSpatialRouteId;
  }
  const secondaryMap =
    routeFamily === 'forest_choke'
      ? FOREST_SECONDARY_TO_PRIMARY
      : routeFamily === 'open_tc'
        ? OPEN_SECONDARY_TO_PRIMARY
        : CLOSED_SECONDARY_TO_PRIMARY;
  const mappedPrimary = secondaryMap[trimmed];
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
  const routeFamily = resolveRouteFamilyForModel(model);
  const primaryIds = allowedPrimaryRoutesFor(model.matchSize, role, routeFamily, model);
  const cards: SpatialRoutePairCard[] = [];

  for (const primaryRouteId of primaryIds) {
    const primaryRoute = getSpatialRoute(model, primaryRouteId, role);
    if (!primaryRoute) continue;

    let secondaryRouteId: MapSpatialRouteId | null = null;
    let secondaryRoute: MapSpatialRoute | null = null;
    if (routeFamily === 'closed_wall') {
      const pairedId = CLOSED_PRIMARY_TO_SECONDARY[primaryRouteId];
      if (!pairedId) continue;
      const paired = getSpatialRoute(model, pairedId, role);
      if (!paired) continue;
      secondaryRouteId = pairedId;
      secondaryRoute = paired;
    } else {
      const pairedId = OPEN_PRIMARY_TO_SECONDARY[primaryRouteId] ?? null;
      if (pairedId) {
        secondaryRouteId = pairedId;
        secondaryRoute = getSpatialRoute(model, pairedId, role) ?? null;
      }
    }

    const rel = relationMetaFor(primaryRoute.relationKind);
    const isRelic = primaryRoute.endpointKind === 'relic';
    const shortLabels = routeFamily === 'open_tc' ? OPEN_ROUTE_SHORT_LABELS : CLOSED_ROUTE_SHORT_LABELS;

    cards.push({
      primaryRouteId,
      secondaryRouteId,
      primaryRoute,
      secondaryRoute,
      isRelic,
      shortLabelZh: shortLabels[primaryRouteId] ?? primaryRoute.labelZh,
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
    const companionId = isRelic ? FOREST_PRIMARY_TO_SECONDARY[primaryRouteId] : undefined;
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
      shortLabelZh: CLOSED_ROUTE_SHORT_LABELS[primaryRouteId] ?? primaryRoute.labelZh,
      relationKind: primaryRoute.relationKind,
      relationBadgeZh: rel.badge,
      relationTone: rel.tone,
    });
  }

  return cards;
}

export function resolveFlankPairedComparison(model: MapPhysicalModel, seed: DistanceTier): FlankPairedComparison | null {
  const directEnemyRoute = getSpatialRoute(model, 'flank_to_direct_enemy_tc', 'flank');
  const allyPocketRoute = getSpatialRoute(model, 'flank_to_ally_pocket_tc', 'flank');
  if (!directEnemyRoute || !allyPocketRoute) return null;

  const directDual = resolveDualDistance(directEnemyRoute.metric);
  const allyDual = resolveDualDistance(allyPocketRoute.metric);
  if (!directDual.known || !directDual.primaryRange || !allyDual.known || !allyDual.primaryRange) return null;

  const directEnemyTiles = directDual.primaryRange[seed];
  const allyPocketTiles = allyDual.primaryRange[seed];
  const deltaTiles = directEnemyTiles - allyPocketTiles;

  let badgeText: string;
  let tone: FlankPairedComparison['tone'];
  if (deltaTiles > 0.05) {
    badgeText = `己内近 ${formatMapTiles1(deltaTiles)} 格`;
    tone = 'good';
  } else if (deltaTiles < -0.05) {
    badgeText = `敌边近 ${formatMapTiles1(Math.abs(deltaTiles))} 格`;
    tone = 'warn';
  } else {
    badgeText = '两路持平';
    tone = 'neutral';
  }

  return {
    directEnemyRoute,
    allyPocketRoute,
    directEnemyTiles,
    allyPocketTiles,
    deltaTiles,
    badgeText,
    tone,
  };
}

export function getSpatialRoleCaveat(size: MapMatchSize, role: MapPlayerRole): string | null {
  if (role !== 'pocket') return null;
  if (size === '3v3') {
    return '3v3 每队仅 1 名内家，两侧均有己边；下表以距本家 TC 较近的己边记为「同侧」，另一侧记为「异侧」。';
  }
  return null;
}
