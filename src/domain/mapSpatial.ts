/** 多规模地图角色规范化、空间路段查询引擎与无像素环列物理拓扑（零 CORE / 零 ECO / 零 React）。 */
import { getLoadedMapModel } from '../data/mapModelsLoader';
import { computeReplayMetricRange, getDefaultMatchSizeForMap, isMapMatchSize, isMapPlayerRole, MAP_MATCH_SIZES, MAP_RANKED_SIZE_SPECS } from './mapMatchSizeSpecs';
import type {
  MapMatchSize, MapPhysicalModel, MapPlayerRole, MapSpatialEndpointKind, MapSpatialRelationKind, MapSpatialRoute,
  MapSpatialRouteId, ResolvedSpatialDistance, ResolveSpatialDistanceInput, RingTopologyEdge, RingTopologyLayout, RingTopologySide, RingTopologySlot,
} from './mapModelTypes';
import { round2 } from './shared/formatNumbers';

export { computeReplayMetricRange, getDefaultMatchSizeForMap, isMapMatchSize, isMapPlayerRole, MAP_MATCH_SIZES, MAP_RANKED_SIZE_SPECS };

type SyncModelLookup = (mapId: string, matchSize: MapMatchSize) => MapPhysicalModel | undefined;
let syncModelLookup: SyncModelLookup | null = null;
/** 供 Node/Vitest 入口 src/data/mapModels.ts 注册全量同步查询；浏览器侧仅命中已加载缓存（issue 2624）。 */
export function registerMapModelSyncLookup(fn: SyncModelLookup | null): void {
  syncModelLookup = fn;
}
export function lookupMapModelSync(mapId: string, matchSize: MapMatchSize = '1v1'): MapPhysicalModel | undefined {
  return getLoadedMapModel(mapId, matchSize) ?? syncModelLookup?.(mapId, matchSize);
}

const TWO_PI = Math.PI * 2;
const DEFAULT_SPAWN_RING_RATIO = 0.38;
const EMPTY_ROUTES: readonly MapSpatialRoute[] = Object.freeze([]);

function normalizeAngleRad(rad: number): number {
  const mod = ((rad % TWO_PI) + TWO_PI) % TWO_PI;
  return Math.abs(mod - TWO_PI) < 1e-12 || Math.abs(mod) < 1e-12 ? 0 : mod;
}

function normalizeRole(allowed: readonly MapPlayerRole[], fallback: MapPlayerRole, rawRole: string | null | undefined): { readonly role: MapPlayerRole; readonly changed: boolean } {
  if (rawRole === undefined || rawRole === null || rawRole === '') return { role: fallback, changed: false };
  const trimmed = rawRole.trim();
  return isMapPlayerRole(trimmed) && allowed.includes(trimmed) ? { role: trimmed, changed: trimmed !== rawRole } : { role: fallback, changed: true };
}

export const getAvailableRolesForMatchSize = (matchSize: MapMatchSize): readonly MapPlayerRole[] => MAP_RANKED_SIZE_SPECS[matchSize].availableRoles;
export const hasRoleChoiceForMatchSize = (matchSize: MapMatchSize): boolean => MAP_RANKED_SIZE_SPECS[matchSize].availableRoles.length > 1;
export const defaultRoleForMatchSize = (matchSize: MapMatchSize): MapPlayerRole => MAP_RANKED_SIZE_SPECS[matchSize].defaultRole;
export const normalizeRoleForMatchSize = (matchSize: MapMatchSize, rawRole: string | null | undefined) =>
  normalizeRole(getAvailableRolesForMatchSize(matchSize), defaultRoleForMatchSize(matchSize), rawRole);

export const getAvailableRolesForModel = (model: MapPhysicalModel): readonly MapPlayerRole[] => model.teamLayout.availableRoles;
export const hasRoleChoiceForModel = (model: MapPhysicalModel): boolean => model.teamLayout.availableRoles.length > 1;
export const defaultRoleForModel = (model: MapPhysicalModel): MapPlayerRole => model.teamLayout.defaultRole;
export const normalizeRoleForModel = (model: MapPhysicalModel, rawRole: string | null | undefined) =>
  normalizeRole(getAvailableRolesForModel(model), defaultRoleForModel(model), rawRole);

export function getSpatialRoutes(
  model: MapPhysicalModel,
  options?: { readonly role?: MapPlayerRole; readonly relationKind?: MapSpatialRelationKind; readonly endpointKind?: MapSpatialEndpointKind },
): readonly MapSpatialRoute[] {
  const routes = model.spatialRoutes;
  if (!routes?.length) return EMPTY_ROUTES;
  if (!options || (options.role === undefined && options.relationKind === undefined && options.endpointKind === undefined)) return routes;
  return routes.filter((r) =>
    (options.role === undefined || r.fromRole === options.role) &&
    (options.relationKind === undefined || r.relationKind === options.relationKind) &&
    (options.endpointKind === undefined || r.endpointKind === options.endpointKind),
  );
}

export const getSpatialRoute = (model: MapPhysicalModel, routeId: MapSpatialRouteId, role?: MapPlayerRole): MapSpatialRoute | undefined =>
  model.spatialRoutes?.find((r) => r.routeId === routeId && (role === undefined || r.fromRole === role));

export function resolveSpatialDistance(input: ResolveSpatialDistanceInput): ResolvedSpatialDistance {
  const targetSize = input.matchSize ?? '1v1';
  const validRole = input.role !== undefined && isMapPlayerRole(input.role) ? input.role : null;
  if (!isMapMatchSize(targetSize)) {
    return { status: 'missing_model', mapId: input.mapId, matchSize: targetSize, role: validRole, routeId: input.routeId, reason: `对局规模「${String(targetSize)}」无效，仅支持排位默认规模 1v1 / 2v2 / 3v3 / 4v4。` };
  }
  const model = input.model ?? lookupMapModelSync(input.mapId, targetSize);
  if (!model) return { status: 'missing_model', mapId: input.mapId, matchSize: targetSize, role: validRole, routeId: input.routeId, reason: `地图「${input.mapId}」暂无 ${targetSize} 物理模型数据。` };
  const allowedRoles = getAvailableRolesForModel(model);
  if (input.role !== undefined && (!isMapPlayerRole(input.role) || !allowedRoles.includes(input.role))) {
    return { status: 'invalid_role', mapId: input.mapId, matchSize: model.matchSize, role: input.role, allowedRoles, routeId: input.routeId, reason: `角色「${String(input.role)}」在 ${model.matchSize} 下不可用（允许角色：${allowedRoles.join(' / ')}）。` };
  }
  const effectiveRole = input.role ?? defaultRoleForModel(model);
  const route = getSpatialRoute(model, input.routeId, effectiveRole);
  if (!route) return { status: 'missing_route', mapId: input.mapId, matchSize: model.matchSize, role: effectiveRole, routeId: input.routeId, model, reason: `地图「${input.mapId}」（${model.matchSize} · ${effectiveRole}）未找到空间路线「${input.routeId}」。` };
  return { status: 'found', mapId: input.mapId, matchSize: model.matchSize, role: effectiveRole, routeId: input.routeId, model, route, metric: route.metric };
}

function resolveSlotSide(slotIndex: number, playerCount: number, playersPerTeam: number): RingTopologySide {
  const mirrorIdx = slotIndex < playersPerTeam ? slotIndex : playerCount - 1 - slotIndex;
  if (playersPerTeam % 2 === 1 && mirrorIdx === (playersPerTeam - 1) / 2) return 'center';
  return mirrorIdx < playersPerTeam / 2 ? 'same_side' : 'opposite_side';
}

function resolveEdgeTargetSlot(routeId: MapSpatialRouteId, playerCount: number, playersPerTeam: number): number | null {
  switch (routeId) {
    case 'solo_to_enemy_wall': case 'solo_to_enemy_gate': case 'solo_to_enemy_tc': case 'solo_to_enemy_choke': return 1;
    case 'solo_to_nearest_enemy_tc_drop': return playersPerTeam;
    case 'solo_to_nearest_ally_tc_drop': return playersPerTeam > 1 ? 1 : null;
    case 'flank_to_direct_enemy_wall': case 'flank_to_direct_enemy_gate': case 'flank_to_direct_enemy_tc': case 'flank_to_direct_enemy_choke':
    case 'pocket_to_same_enemy_flank_wall': case 'pocket_to_same_enemy_flank_gate': case 'pocket_to_same_enemy_flank_tc': case 'pocket_to_same_enemy_flank_choke': return playerCount - 1;
    case 'flank_to_ally_flank_wall': case 'flank_to_ally_flank_gate': case 'flank_to_ally_flank_tc': case 'flank_to_ally_flank_choke':
    case 'pocket_to_ally_opposite_flank_wall': case 'pocket_to_ally_opposite_flank_gate': case 'pocket_to_ally_opposite_flank_tc': case 'pocket_to_ally_opposite_flank_choke': return playersPerTeam - 1;
    case 'flank_to_cross_enemy_wall': case 'flank_to_cross_enemy_gate': case 'flank_to_cross_enemy_tc': case 'flank_to_cross_enemy_choke':
    case 'pocket_to_opposite_enemy_flank_wall': case 'pocket_to_opposite_enemy_flank_gate': case 'pocket_to_opposite_enemy_flank_tc': case 'pocket_to_opposite_enemy_flank_choke': return playersPerTeam;
    case 'flank_to_ally_pocket_wall': case 'flank_to_ally_pocket_gate': case 'flank_to_ally_pocket_tc': case 'flank_to_ally_pocket_choke': return playersPerTeam >= 3 ? 1 : null;
    case 'pocket_to_ally_same_flank_wall': case 'pocket_to_ally_same_flank_gate': case 'pocket_to_ally_same_flank_tc': case 'pocket_to_ally_same_flank_choke': return 0;
    case 'pocket_to_ally_pocket_wall': case 'pocket_to_ally_pocket_gate': case 'pocket_to_ally_pocket_tc': case 'pocket_to_ally_pocket_choke': return playersPerTeam >= 4 ? 2 : null;
    case 'pocket_to_direct_enemy_pocket_wall': case 'pocket_to_direct_enemy_pocket_gate': case 'pocket_to_direct_enemy_pocket_tc': case 'pocket_to_direct_enemy_pocket_choke': return playerCount - 2;
    case 'solo_to_relic_nearest': case 'solo_to_relic_farthest': case 'flank_to_relic_nearest': case 'flank_to_relic_farthest':
    case 'pocket_to_relic_nearest': case 'pocket_to_relic_farthest': return null;
    default: { const exhaustive: never = routeId; return exhaustive; }
  }
}

export function generateRingTopologySlots(model: MapPhysicalModel, options?: { readonly selfRole?: MapPlayerRole }): RingTopologyLayout {
  const playerCount = model.playerCount, playersPerTeam = playerCount / 2;
  const { widthTiles, heightTiles } = model.topology;
  const centerX = widthTiles / 2, centerY = heightTiles / 2, minSide = Math.min(widthTiles, heightTiles);
  const ringRadiusTiles = Math.min(model.teamLayout.nominalSpawnRingRadiusTiles ?? round2(minSide * DEFAULT_SPAWN_RING_RATIO), minSide / 2);
  const isScatteredNomad = (model.teamLayout.spawnLayoutKind ?? 'ring_team_positions') === 'scattered_nomad';
  const selfRole = normalizeRoleForModel(model, options?.selfRole).role;
  const selfSlotIndex = selfRole === 'pocket' ? 1 : 0;
  const stepRad = TWO_PI / playerCount, startRad = Math.PI - ((playersPerTeam - 1) / 2) * stepRad;

  const slots: RingTopologySlot[] = Array.from({ length: playerCount }, (_, k) => {
    const team: 'self' | 'enemy' = k < playersPerTeam ? 'self' : 'enemy';
    const teamSlotIndex = k < playersPerTeam ? k : k - playersPerTeam;
    const role: MapPlayerRole = isScatteredNomad || playersPerTeam === 1 ? 'solo' : teamSlotIndex === 0 || teamSlotIndex === playersPerTeam - 1 ? 'flank' : 'pocket';
    const angleRad = normalizeAngleRad(startRad + k * stepRad);
    return Object.freeze({
      slotIndex: k, team, teamSlotIndex, role, isSelf: k === selfSlotIndex,
      side: resolveSlotSide(k, playerCount, playersPerTeam), angleRad,
      nominalCenterTiles: Object.freeze({ x: round2(centerX + ringRadiusTiles * Math.cos(angleRad)), y: round2(centerY + ringRadiusTiles * Math.sin(angleRad)) }),
    });
  });

  const edges: RingTopologyEdge[] = getSpatialRoutes(model, { role: selfRole }).map((r) =>
    Object.freeze({ routeId: r.routeId, fromSlotIndex: selfSlotIndex, toSlotIndex: resolveEdgeTargetSlot(r.routeId, playerCount, playersPerTeam), relationKind: r.relationKind, endpointKind: r.endpointKind, labelZh: r.labelZh }),
  );
  return Object.freeze({
    mapId: model.mapId, matchSize: model.matchSize, widthTiles, heightTiles,
    centerTiles: Object.freeze({ x: centerX, y: centerY }), ringRadiusTiles, selfRole, selfSlotIndex,
    slots: Object.freeze(slots), edges: Object.freeze(edges),
  });
}
