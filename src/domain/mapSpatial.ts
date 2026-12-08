/**
 * 多规模地图角色规范化、空间路段查询引擎与无像素环列物理拓扑（Issue 1951）。
 * 零 CORE、零 ECO、零 React、零循环依赖，供冷载入口、工作台与后续沙盘模块直接消费。
 */
import { getMapPhysicalModel } from '../data/mapModels';
import {
  computeReplayMetricRange,
  getDefaultMatchSizeForMap,
  isMapMatchSize,
  isMapPlayerRole,
  MAP_MATCH_SIZES,
  MAP_RANKED_SIZE_SPECS,
} from './mapMatchSizeSpecs';
import type {
  MapMatchSize,
  MapPhysicalModel,
  MapPlayerRole,
  MapSpatialEndpointKind,
  MapSpatialRelationKind,
  MapSpatialRoute,
  MapSpatialRouteId,
  ResolvedSpatialDistance,
  ResolveSpatialDistanceInput,
  RingTopologyEdge,
  RingTopologyLayout,
  RingTopologySide,
  RingTopologySlot,
} from './mapModelTypes';

export { computeReplayMetricRange, getDefaultMatchSizeForMap, isMapMatchSize, isMapPlayerRole, MAP_MATCH_SIZES, MAP_RANKED_SIZE_SPECS };

const TWO_PI = Math.PI * 2;
const DEFAULT_SPAWN_RING_RATIO = 0.38;
const EMPTY_ROUTES: readonly MapSpatialRoute[] = Object.freeze([]);

function round2(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

function normalizeAngleRad(rad: number): number {
  const mod = ((rad % TWO_PI) + TWO_PI) % TWO_PI;
  if (Math.abs(mod - TWO_PI) < 1e-12 || Math.abs(mod) < 1e-12) return 0;
  return mod;
}

export function getAvailableRolesForMatchSize(matchSize: MapMatchSize): readonly MapPlayerRole[] {
  return MAP_RANKED_SIZE_SPECS[matchSize].availableRoles;
}

export function hasRoleChoiceForMatchSize(matchSize: MapMatchSize): boolean {
  return MAP_RANKED_SIZE_SPECS[matchSize].availableRoles.length > 1;
}

export function defaultRoleForMatchSize(matchSize: MapMatchSize): MapPlayerRole {
  return MAP_RANKED_SIZE_SPECS[matchSize].defaultRole;
}

export function normalizeRoleForMatchSize(
  matchSize: MapMatchSize,
  rawRole: string | null | undefined,
): { readonly role: MapPlayerRole; readonly changed: boolean } {
  const fallback = defaultRoleForMatchSize(matchSize);
  if (rawRole === undefined || rawRole === null || rawRole === '') {
    return { role: fallback, changed: false };
  }
  const trimmed = rawRole.trim();
  if (isMapPlayerRole(trimmed) && getAvailableRolesForMatchSize(matchSize).includes(trimmed)) {
    return { role: trimmed, changed: trimmed !== rawRole };
  }
  return { role: fallback, changed: true };
}

export function getAvailableRolesForModel(model: MapPhysicalModel): readonly MapPlayerRole[] {
  return model.teamLayout.availableRoles;
}

export function hasRoleChoiceForModel(model: MapPhysicalModel): boolean {
  return model.teamLayout.availableRoles.length > 1;
}

export function defaultRoleForModel(model: MapPhysicalModel): MapPlayerRole {
  return model.teamLayout.defaultRole;
}

export function normalizeRoleForModel(
  model: MapPhysicalModel,
  rawRole: string | null | undefined,
): { readonly role: MapPlayerRole; readonly changed: boolean } {
  const fallback = defaultRoleForModel(model);
  if (rawRole === undefined || rawRole === null || rawRole === '') {
    return { role: fallback, changed: false };
  }
  const trimmed = rawRole.trim();
  if (isMapPlayerRole(trimmed) && getAvailableRolesForModel(model).includes(trimmed)) {
    return { role: trimmed, changed: trimmed !== rawRole };
  }
  return { role: fallback, changed: true };
}

export function getSpatialRoutes(
  model: MapPhysicalModel,
  options?: {
    readonly role?: MapPlayerRole;
    readonly relationKind?: MapSpatialRelationKind;
    readonly endpointKind?: MapSpatialEndpointKind;
  },
): readonly MapSpatialRoute[] {
  const routes = model.spatialRoutes;
  if (!routes || routes.length === 0) return EMPTY_ROUTES;
  if (!options || (options.role === undefined && options.relationKind === undefined && options.endpointKind === undefined)) {
    return routes;
  }
  return routes.filter((route) => {
    if (options.role !== undefined && route.fromRole !== options.role) return false;
    if (options.relationKind !== undefined && route.relationKind !== options.relationKind) return false;
    if (options.endpointKind !== undefined && route.endpointKind !== options.endpointKind) return false;
    return true;
  });
}

export function getSpatialRoute(model: MapPhysicalModel, routeId: MapSpatialRouteId, role?: MapPlayerRole): MapSpatialRoute | undefined {
  const routes = model.spatialRoutes;
  if (!routes || routes.length === 0) return undefined;
  return routes.find((route) => route.routeId === routeId && (role === undefined || route.fromRole === role));
}

export function resolveSpatialDistance(input: ResolveSpatialDistanceInput): ResolvedSpatialDistance {
  const targetSize = input.matchSize === undefined ? '1v1' : input.matchSize;
  if (!isMapMatchSize(targetSize)) {
    return {
      status: 'missing_model',
      mapId: input.mapId,
      matchSize: targetSize,
      role: input.role !== undefined && isMapPlayerRole(input.role) ? input.role : null,
      routeId: input.routeId,
      reason: `对局规模「${String(targetSize)}」无效，仅支持排位默认规模 1v1 / 2v2 / 3v3 / 4v4。`,
    };
  }
  const model = getMapPhysicalModel(input.mapId, targetSize);
  if (!model) {
    return {
      status: 'missing_model',
      mapId: input.mapId,
      matchSize: targetSize,
      role: input.role !== undefined && isMapPlayerRole(input.role) ? input.role : null,
      routeId: input.routeId,
      reason: `地图「${input.mapId}」暂无 ${targetSize} 物理模型数据。`,
    };
  }
  const allowedRoles = getAvailableRolesForModel(model);
  if (input.role !== undefined && (!isMapPlayerRole(input.role) || !allowedRoles.includes(input.role))) {
    return {
      status: 'invalid_role',
      mapId: input.mapId,
      matchSize: model.matchSize,
      role: input.role,
      allowedRoles,
      routeId: input.routeId,
      reason: `角色「${String(input.role)}」在 ${model.matchSize} 下不可用（允许角色：${allowedRoles.join(' / ')}）。`,
    };
  }
  const effectiveRole = input.role ?? defaultRoleForModel(model);
  const route = getSpatialRoute(model, input.routeId, effectiveRole);
  if (!route) {
    return {
      status: 'missing_route',
      mapId: input.mapId,
      matchSize: model.matchSize,
      role: effectiveRole,
      routeId: input.routeId,
      model,
      reason: `地图「${input.mapId}」（${model.matchSize} · ${effectiveRole}）未找到空间路线「${input.routeId}」。`,
    };
  }
  return {
    status: 'found',
    mapId: input.mapId,
    matchSize: model.matchSize,
    role: effectiveRole,
    routeId: input.routeId,
    model,
    route,
    metric: route.metric,
  };
}

function resolveSlotSide(slotIndex: number, playerCount: number, playersPerTeam: number): RingTopologySide {
  const mirrorIdx = slotIndex < playersPerTeam ? slotIndex : playerCount - 1 - slotIndex;
  if (playersPerTeam % 2 === 1 && mirrorIdx === (playersPerTeam - 1) / 2) {
    return 'center';
  }
  return mirrorIdx < playersPerTeam / 2 ? 'same_side' : 'opposite_side';
}

function resolveEdgeTargetSlot(routeId: MapSpatialRouteId, playerCount: number, playersPerTeam: number): number | null {
  switch (routeId) {
    case 'solo_to_enemy_wall':
    case 'solo_to_enemy_gate':
    case 'solo_to_enemy_tc':
    case 'solo_to_enemy_choke':
      return 1;
    case 'solo_to_nearest_enemy_tc_drop':
      return playersPerTeam;
    case 'solo_to_nearest_ally_tc_drop':
      return playersPerTeam > 1 ? 1 : null;
    case 'flank_to_direct_enemy_wall':
    case 'flank_to_direct_enemy_gate':
    case 'flank_to_direct_enemy_tc':
    case 'flank_to_direct_enemy_choke':
      return playerCount - 1;
    case 'flank_to_ally_flank_wall':
    case 'flank_to_ally_flank_gate':
    case 'flank_to_ally_flank_tc':
    case 'flank_to_ally_flank_choke':
      return playersPerTeam - 1;
    case 'flank_to_cross_enemy_wall':
    case 'flank_to_cross_enemy_gate':
    case 'flank_to_cross_enemy_tc':
    case 'flank_to_cross_enemy_choke':
      return playersPerTeam;
    case 'flank_to_ally_pocket_wall':
    case 'flank_to_ally_pocket_gate':
    case 'flank_to_ally_pocket_tc':
    case 'flank_to_ally_pocket_choke':
      return playersPerTeam >= 3 ? 1 : null;
    case 'pocket_to_ally_same_flank_wall':
    case 'pocket_to_ally_same_flank_gate':
    case 'pocket_to_ally_same_flank_tc':
    case 'pocket_to_ally_same_flank_choke':
      return 0;
    case 'pocket_to_ally_opposite_flank_wall':
    case 'pocket_to_ally_opposite_flank_gate':
    case 'pocket_to_ally_opposite_flank_tc':
    case 'pocket_to_ally_opposite_flank_choke':
      return playersPerTeam - 1;
    case 'pocket_to_ally_pocket_wall':
    case 'pocket_to_ally_pocket_gate':
    case 'pocket_to_ally_pocket_tc':
    case 'pocket_to_ally_pocket_choke':
      return playersPerTeam >= 4 ? 2 : null;
    case 'pocket_to_direct_enemy_pocket_wall':
    case 'pocket_to_direct_enemy_pocket_gate':
    case 'pocket_to_direct_enemy_pocket_tc':
    case 'pocket_to_direct_enemy_pocket_choke':
      return playerCount - 2;
    case 'pocket_to_same_enemy_flank_wall':
    case 'pocket_to_same_enemy_flank_gate':
    case 'pocket_to_same_enemy_flank_tc':
    case 'pocket_to_same_enemy_flank_choke':
      return playerCount - 1;
    case 'pocket_to_opposite_enemy_flank_wall':
    case 'pocket_to_opposite_enemy_flank_gate':
    case 'pocket_to_opposite_enemy_flank_tc':
    case 'pocket_to_opposite_enemy_flank_choke':
      return playersPerTeam;
    case 'solo_to_relic_nearest':
    case 'solo_to_relic_farthest':
    case 'flank_to_relic_nearest':
    case 'flank_to_relic_farthest':
    case 'pocket_to_relic_nearest':
    case 'pocket_to_relic_farthest':
      return null;
    default: {
      const exhaustive: never = routeId;
      return exhaustive;
    }
  }
}

export function generateRingTopologySlots(model: MapPhysicalModel, options?: { readonly selfRole?: MapPlayerRole }): RingTopologyLayout {
  const playerCount = model.playerCount;
  const playersPerTeam = playerCount / 2;
  const widthTiles = model.topology.widthTiles;
  const heightTiles = model.topology.heightTiles;
  const centerX = widthTiles / 2;
  const centerY = heightTiles / 2;
  const minSide = Math.min(widthTiles, heightTiles);
  const rawRadius = model.teamLayout.nominalSpawnRingRadiusTiles ?? round2(minSide * DEFAULT_SPAWN_RING_RATIO);
  const ringRadiusTiles = Math.min(rawRadius, minSide / 2);

  const isScatteredNomad = (model.teamLayout.spawnLayoutKind ?? 'ring_team_positions') === 'scattered_nomad';
  const selfRole = normalizeRoleForModel(model, options?.selfRole).role;
  const selfSlotIndex = selfRole === 'pocket' ? 1 : 0;

  const stepRad = TWO_PI / playerCount;
  const startRad = Math.PI - ((playersPerTeam - 1) / 2) * stepRad;
  const slots: RingTopologySlot[] = [];

  for (let k = 0; k < playerCount; k++) {
    const team: 'self' | 'enemy' = k < playersPerTeam ? 'self' : 'enemy';
    const teamSlotIndex = k < playersPerTeam ? k : k - playersPerTeam;
    const role: MapPlayerRole =
      isScatteredNomad || playersPerTeam === 1 ? 'solo' : teamSlotIndex === 0 || teamSlotIndex === playersPerTeam - 1 ? 'flank' : 'pocket';
    const angleRad = normalizeAngleRad(startRad + k * stepRad);
    const x = round2(centerX + ringRadiusTiles * Math.cos(angleRad));
    const y = round2(centerY + ringRadiusTiles * Math.sin(angleRad));
    slots.push(
      Object.freeze({
        slotIndex: k,
        team,
        teamSlotIndex,
        role,
        isSelf: k === selfSlotIndex,
        side: resolveSlotSide(k, playerCount, playersPerTeam),
        angleRad,
        nominalCenterTiles: Object.freeze({ x, y }),
      }),
    );
  }

  const edges: RingTopologyEdge[] = getSpatialRoutes(model, { role: selfRole }).map((route) =>
    Object.freeze({
      routeId: route.routeId,
      fromSlotIndex: selfSlotIndex,
      toSlotIndex: resolveEdgeTargetSlot(route.routeId, playerCount, playersPerTeam),
      relationKind: route.relationKind,
      endpointKind: route.endpointKind,
      labelZh: route.labelZh,
    }),
  );

  return Object.freeze({
    mapId: model.mapId,
    matchSize: model.matchSize,
    widthTiles,
    heightTiles,
    centerTiles: Object.freeze({ x: centerX, y: centerY }),
    ringRadiusTiles,
    selfRole,
    selfSlotIndex,
    slots: Object.freeze(slots),
    edges: Object.freeze(edges),
  });
}
