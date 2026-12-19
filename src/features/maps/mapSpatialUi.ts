/** 多规模地图物理工作台纯 UI 适配层（零 React / 零 CORE / 零 ECO），支持封闭图、开放图与林道隘口图三路线族。 */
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

const FAMILY_SUFFIX: Readonly<Record<MapSpatialRouteFamily, 'wall' | 'tc' | 'choke'>> = {
  closed_wall: 'wall',
  open_tc: 'tc',
  forest_choke: 'choke',
};

const ROUTE_STEMS_2V2_FLANK = ['flank_to_direct_enemy', 'flank_to_ally_flank', 'flank_to_cross_enemy'] as const;
const ROUTE_STEMS_34_FLANK_BASE = ['flank_to_direct_enemy', 'flank_to_ally_pocket'] as const;
const ROUTE_STEMS_34_FLANK_OPEN = ['flank_to_direct_enemy', 'flank_to_ally_pocket', 'flank_to_ally_flank', 'flank_to_cross_enemy'] as const;
const ROUTE_STEMS_3V3_POCKET = [
  'pocket_to_ally_same_flank',
  'pocket_to_ally_opposite_flank',
  'pocket_to_direct_enemy_pocket',
  'pocket_to_same_enemy_flank',
  'pocket_to_opposite_enemy_flank',
] as const;
const ROUTE_STEMS_4V4_POCKET_BASE = [
  'pocket_to_ally_same_flank',
  'pocket_to_ally_opposite_flank',
  'pocket_to_ally_pocket',
  'pocket_to_direct_enemy_pocket',
  'pocket_to_same_enemy_flank',
  'pocket_to_opposite_enemy_flank',
] as const;
const ROUTE_STEMS_4V4_POCKET_OPEN = [
  'pocket_to_ally_same_flank',
  'pocket_to_ally_pocket',
  'pocket_to_ally_opposite_flank',
  'pocket_to_direct_enemy_pocket',
  'pocket_to_same_enemy_flank',
  'pocket_to_opposite_enemy_flank',
] as const;

const withSuffixAndRelic = (stems: readonly string[], suffix: string, relicId: MapSpatialRouteId): readonly MapSpatialRouteId[] => [
  ...stems.map((s) => `${s}_${suffix}` as MapSpatialRouteId),
  relicId,
];

const STEM_SHORT_LABELS: Readonly<Record<string, string>> = {
  solo_to_enemy: '对位敌家',
  flank_to_direct_enemy: '对位敌边',
  flank_to_ally_flank: '己方另一边',
  flank_to_cross_enemy: '斜对敌边',
  flank_to_ally_pocket: '相邻己内',
  pocket_to_ally_same_flank: '同侧己边',
  pocket_to_ally_opposite_flank: '异侧己边',
  pocket_to_ally_pocket: '同队另一内家',
  pocket_to_direct_enemy_pocket: '对位敌内',
  pocket_to_same_enemy_flank: '同侧敌边',
  pocket_to_opposite_enemy_flank: '异侧敌边',
};

function shortLabelForRoute(routeId: MapSpatialRouteId, family: MapSpatialRouteFamily, fallback: string): string {
  if (routeId.endsWith('_relic_nearest')) return '中场圣物';
  if (family === 'open_tc' && routeId === 'flank_to_ally_pocket_tc') return '同侧相邻己内';
  const stem = routeId.replace(/_(?:wall|tc|choke)$/, '');
  return STEM_SHORT_LABELS[stem] ?? fallback;
}

function primaryToSecondaryId(primaryId: MapSpatialRouteId, family: MapSpatialRouteFamily): MapSpatialRouteId | null {
  if (primaryId.endsWith('_relic_nearest')) return primaryId.replace(/_nearest$/, '_farthest') as MapSpatialRouteId;
  if (family === 'closed_wall' && primaryId.endsWith('_wall')) return primaryId.replace(/_wall$/, '_gate') as MapSpatialRouteId;
  return null;
}

function secondaryToPrimaryId(rawRoute: string, family: MapSpatialRouteFamily): MapSpatialRouteId | null {
  if (rawRoute.endsWith('_relic_farthest')) return rawRoute.replace(/_farthest$/, '_nearest') as MapSpatialRouteId;
  if (family === 'closed_wall' && rawRoute.endsWith('_gate')) return rawRoute.replace(/_gate$/, '_wall') as MapSpatialRouteId;
  return null;
}

const toRouteFamily = (scope?: MapSpatialRouteScope): MapSpatialRouteFamily =>
  scope === 'forest_choke' ? 'forest_choke' : scope === 'open_tc' || scope === 'open' ? 'open_tc' : 'closed_wall';

export function resolveRouteFamilyForModel(
  model?: Pick<MapPhysicalModel, 'topology'> | null,
  isOpenMap?: boolean,
  enclosedKind?: EnclosedKind,
): MapSpatialRouteFamily {
  const kind = enclosedKind ?? model?.topology.enclosedKind;
  if (kind === 'forest_choke') return 'forest_choke';
  return (isOpenMap ?? kind === 'open') ? 'open_tc' : 'closed_wall';
}

export function allowedPrimaryRoutesFor(
  size: MapMatchSize,
  role: MapPlayerRole,
  routeFamilyOrKind: MapSpatialRouteScope = 'closed_wall',
  model?: MapPhysicalModel,
): readonly MapSpatialRouteId[] {
  const family = toRouteFamily(routeFamilyOrKind);
  const suffix = FAMILY_SUFFIX[family];
  let base: readonly MapSpatialRouteId[] = [];
  if (size === '1v1' || role === 'solo') {
    base = family === 'forest_choke' && size === '1v1' && role === 'solo' ? ['solo_to_enemy_choke', 'solo_to_relic_nearest'] : [];
  } else if (size === '2v2') {
    base = role === 'flank' ? withSuffixAndRelic(ROUTE_STEMS_2V2_FLANK, suffix, 'flank_to_relic_nearest') : [];
  } else if (role === 'pocket') {
    const stems = size === '4v4' ? (family === 'open_tc' ? ROUTE_STEMS_4V4_POCKET_OPEN : ROUTE_STEMS_4V4_POCKET_BASE) : ROUTE_STEMS_3V3_POCKET;
    base = withSuffixAndRelic(stems, suffix, 'pocket_to_relic_nearest');
  } else if (role === 'flank') {
    const stems = family === 'open_tc' ? ROUTE_STEMS_34_FLANK_OPEN : ROUTE_STEMS_34_FLANK_BASE;
    base = withSuffixAndRelic(stems, suffix, 'flank_to_relic_nearest');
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
  const family = toRouteFamily(routeFamilyOrKind);
  const suffix = FAMILY_SUFFIX[family];
  if (size === '1v1' || role === 'solo') return family === 'forest_choke' && size === '1v1' ? 'solo_to_enemy_choke' : null;
  if (role === 'pocket' && (size === '3v3' || size === '4v4')) return `pocket_to_ally_same_flank_${suffix}` as MapSpatialRouteId;
  return `flank_to_direct_enemy_${suffix}` as MapSpatialRouteId;
}

export function normalizePrimaryRouteId(
  size: MapMatchSize,
  role: MapPlayerRole,
  rawRoute: string | null | undefined,
  routeFamilyOrKind: MapSpatialRouteScope = 'closed_wall',
  model?: MapPhysicalModel,
): MapSpatialRouteId | null {
  const family = toRouteFamily(routeFamilyOrKind);
  const defaultRoute = defaultPrimaryRouteFor(size, role, family);
  if (defaultRoute === null) return null;
  const allowed = allowedPrimaryRoutesFor(size, role, family, model);
  const fallback = allowed.length === 0 || allowed.includes(defaultRoute) ? defaultRoute : (allowed[0] ?? null);
  if (fallback === null) return null;
  const trimmed = rawRoute?.trim() ?? '';
  if (!trimmed) return fallback;
  if (allowed.includes(trimmed as MapSpatialRouteId)) return trimmed as MapSpatialRouteId;
  const mappedPrimary = secondaryToPrimaryId(trimmed, family);
  return mappedPrimary && allowed.includes(mappedPrimary) ? mappedPrimary : fallback;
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
  const family = resolveRouteFamilyForModel(model);
  const cards: SpatialRoutePairCard[] = [];
  for (const primaryRouteId of allowedPrimaryRoutesFor(model.matchSize, role, family, model)) {
    const primaryRoute = getSpatialRoute(model, primaryRouteId, role);
    if (!primaryRoute) continue;
    const pairedId = primaryToSecondaryId(primaryRouteId, family);
    const paired = pairedId ? (getSpatialRoute(model, pairedId, role) ?? null) : null;
    if (family === 'closed_wall' && (!pairedId || !paired)) continue;
    const rel = relationMetaFor(primaryRoute.relationKind);
    cards.push({
      primaryRouteId,
      secondaryRouteId: paired ? pairedId : null,
      primaryRoute,
      secondaryRoute: paired,
      isRelic: primaryRoute.endpointKind === 'relic',
      shortLabelZh: shortLabelForRoute(primaryRouteId, family, primaryRoute.labelZh),
      relationKind: primaryRoute.relationKind,
      relationBadgeZh: rel.badge,
      relationTone: rel.tone,
    });
  }
  return cards;
}

export function buildForestChokeRouteCards(model: MapPhysicalModel, role: MapPlayerRole): readonly ForestChokeRouteCard[] {
  const cards: ForestChokeRouteCard[] = [];
  for (const primaryRouteId of allowedPrimaryRoutesFor(model.matchSize, role, 'forest_choke')) {
    const primaryRoute = getSpatialRoute(model, primaryRouteId, role);
    if (!primaryRoute) continue;
    const isRelic = primaryRoute.endpointKind === 'relic';
    const companionId = isRelic ? primaryToSecondaryId(primaryRouteId, 'forest_choke') : null;
    const rel = relationMetaFor(primaryRoute.relationKind);
    cards.push({
      primaryRouteId,
      primaryRoute,
      companionRelicRoute: companionId ? (getSpatialRoute(model, companionId, role) ?? null) : null,
      isRelic,
      isDirectFrontChoke: primaryRouteId === 'solo_to_enemy_choke' || primaryRouteId === 'flank_to_direct_enemy_choke',
      isAlly:
        primaryRoute.relationKind === 'ally_same_side' ||
        primaryRoute.relationKind === 'ally_opposite_side' ||
        primaryRoute.relationKind === 'ally_adjacent',
      shortLabelZh: shortLabelForRoute(primaryRouteId, 'forest_choke', primaryRoute.labelZh),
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
  const [badgeText, tone]: [string, FlankPairedComparison['tone']] =
    deltaTiles > 0.05
      ? [`己内近 ${formatMapTiles1(deltaTiles)} 格`, 'good']
      : deltaTiles < -0.05
        ? [`敌边近 ${formatMapTiles1(Math.abs(deltaTiles))} 格`, 'warn']
        : ['两路持平', 'neutral'];
  return { directEnemyRoute, allyPocketRoute, directEnemyTiles, allyPocketTiles, deltaTiles, badgeText, tone };
}

export function getSpatialRoleCaveat(size: MapMatchSize, role: MapPlayerRole): string | null {
  return role === 'pocket' && size === '3v3'
    ? '3v3 每队仅 1 名内家，两侧均有己边；下表以距本家 TC 较近的己边记为「同侧」，另一侧记为「异侧」。'
    : null;
}
