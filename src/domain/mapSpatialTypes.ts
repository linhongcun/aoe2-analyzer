/**
 * 多规模地图物理建模与空间距离引擎纯类型契约（Issue 1951）。
 * 零运行时代码，由 src/domain/mapModelTypes.ts 统一转出，供 mapModels / mapSpatial / mapAnalysis 共享。
 */
import type { DistanceMetric, MapPhysicalModel, Provenance } from './mapModelTypes';

export type MapMatchSize = '1v1' | '2v2' | '3v3' | '4v4';
export type MapSizePreset = 'tiny' | 'medium' | 'normal' | 'large';
export type MapPlayerRole = 'solo' | 'flank' | 'pocket';
export type MapSpatialTargetRole = MapPlayerRole | 'relic';

export type MapSpatialRelationKind = 'direct_enemy' | 'cross_enemy' | 'ally_same_side' | 'ally_opposite_side' | 'ally_adjacent' | 'relic';

export type MapSpawnLayoutKind = 'ring_team_positions' | 'scattered_nomad';

export type MapSpatialEndpointKind = 'wall_or_gate' | 'gate_only' | 'tc_edge' | 'choke_corridor' | 'tc_drop' | 'relic';

export type MapSpatialRouteId =
  | 'solo_to_enemy_wall'
  | 'solo_to_enemy_gate'
  | 'solo_to_relic_nearest'
  | 'solo_to_relic_farthest'
  | 'flank_to_direct_enemy_wall'
  | 'flank_to_direct_enemy_gate'
  | 'flank_to_ally_flank_wall'
  | 'flank_to_ally_flank_gate'
  | 'flank_to_cross_enemy_wall'
  | 'flank_to_cross_enemy_gate'
  | 'flank_to_ally_pocket_wall'
  | 'flank_to_ally_pocket_gate'
  | 'flank_to_relic_nearest'
  | 'flank_to_relic_farthest'
  | 'pocket_to_ally_same_flank_wall'
  | 'pocket_to_ally_same_flank_gate'
  | 'pocket_to_ally_opposite_flank_wall'
  | 'pocket_to_ally_opposite_flank_gate'
  | 'pocket_to_ally_pocket_wall'
  | 'pocket_to_ally_pocket_gate'
  | 'pocket_to_direct_enemy_pocket_wall'
  | 'pocket_to_direct_enemy_pocket_gate'
  | 'pocket_to_same_enemy_flank_wall'
  | 'pocket_to_same_enemy_flank_gate'
  | 'pocket_to_opposite_enemy_flank_wall'
  | 'pocket_to_opposite_enemy_flank_gate'
  | 'pocket_to_relic_nearest'
  | 'pocket_to_relic_farthest'
  | 'solo_to_enemy_tc'
  | 'flank_to_direct_enemy_tc'
  | 'flank_to_cross_enemy_tc'
  | 'flank_to_ally_flank_tc'
  | 'flank_to_ally_pocket_tc'
  | 'pocket_to_ally_same_flank_tc'
  | 'pocket_to_ally_opposite_flank_tc'
  | 'pocket_to_ally_pocket_tc'
  | 'pocket_to_direct_enemy_pocket_tc'
  | 'pocket_to_same_enemy_flank_tc'
  | 'pocket_to_opposite_enemy_flank_tc'
  | 'solo_to_enemy_choke'
  | 'flank_to_direct_enemy_choke'
  | 'flank_to_cross_enemy_choke'
  | 'flank_to_ally_flank_choke'
  | 'flank_to_ally_pocket_choke'
  | 'pocket_to_ally_same_flank_choke'
  | 'pocket_to_ally_opposite_flank_choke'
  | 'pocket_to_ally_pocket_choke'
  | 'pocket_to_direct_enemy_pocket_choke'
  | 'pocket_to_same_enemy_flank_choke'
  | 'pocket_to_opposite_enemy_flank_choke'
  | 'solo_to_nearest_enemy_tc_drop'
  | 'solo_to_nearest_ally_tc_drop';

export interface MapRankedSizeSpec {
  readonly matchSize: MapMatchSize;
  readonly playerCount: 2 | 4 | 6 | 8;
  readonly sizePreset: MapSizePreset;
  readonly sizePresetZh: string;
  readonly widthTiles: 120 | 168 | 200 | 220;
  readonly heightTiles: 120 | 168 | 200 | 220;
  readonly teamCount: 2;
  readonly playersPerTeam: 1 | 2 | 3 | 4;
  readonly flanksPerTeam: 0 | 2;
  readonly pocketsPerTeam: 0 | 1 | 2;
  readonly availableRoles: readonly MapPlayerRole[];
  readonly defaultRole: MapPlayerRole;
  readonly mapScaleSideFactor: 1.2 | 1.68 | 2 | 2.2;
}

export interface MapTeamLayout {
  readonly teamCount: 2;
  readonly playersPerTeam: 1 | 2 | 3 | 4;
  readonly flanksPerTeam: 0 | 2;
  readonly pocketsPerTeam: 0 | 1 | 2;
  readonly availableRoles: readonly MapPlayerRole[];
  readonly defaultRole: MapPlayerRole;
  readonly spawnLayoutKind?: MapSpawnLayoutKind;
  readonly mapScaleSideFactor: number;
  readonly nominalSpawnRingRadiusTiles?: number;
  readonly spawnRingCircleRadiusPct?: number;
  readonly provenance: Provenance;
}

export interface MapSpatialRoute {
  readonly routeId: MapSpatialRouteId;
  readonly fromRole: MapPlayerRole;
  readonly toRole: MapSpatialTargetRole;
  readonly relationKind: MapSpatialRelationKind;
  readonly endpointKind: MapSpatialEndpointKind;
  readonly labelZh: string;
  readonly metric: DistanceMetric;
}

export interface ClosedMapGoldPositionSample {
  readonly slot: string;
  readonly role: MapPlayerRole;
  readonly referenceOpponentSlot: string;
  readonly centroid: { readonly x: number; readonly y: number };
  readonly axialProjectionTiles: number;
  readonly classification: 'forward' | 'back';
  readonly nearestOwnWallOrGateTiles: number;
  readonly enemyFacingGateWallTiles: number;
  readonly nearestOwnWallOrGateAcrossTiles: number;
  readonly enemyFacingGateWallAcrossTiles: number;
}

export interface OpenMapGoldPositionSample {
  readonly matchId: string;
  readonly slot: string;
  readonly role: MapPlayerRole;
  readonly referenceOpponentSlot: string;
  readonly centroid?: { readonly x: number; readonly y: number };
  readonly axialProjectionTiles: number;
  readonly classification: 'forward' | 'back';
}

export type MapGoldPositionSample = ClosedMapGoldPositionSample | OpenMapGoldPositionSample;

export interface ClosedMapGoldPositionReferenceGroup {
  readonly status: 'unknown';
  readonly unit: 'tiles';
  readonly wallThicknessTiles: number;
  readonly version: string;
  readonly matchId: string;
  readonly matchIds?: never;
  readonly sampleMatchCount: number;
  readonly isMultiSeedCalibrated: boolean;
  readonly reason: string;
  readonly axisNoteZh: string;
  readonly samples: readonly ClosedMapGoldPositionSample[];
  readonly provenance: Provenance & { kind: 'unknown' };
}

export interface OpenMapGoldPositionReferenceGroup {
  readonly status: 'unknown';
  readonly unit: 'tiles';
  readonly wallThicknessTiles: 0;
  readonly version: string;
  readonly matchId?: never;
  readonly matchIds: readonly string[];
  readonly sampleMatchCount: number;
  readonly isMultiSeedCalibrated: boolean;
  readonly reason: string;
  readonly axisNoteZh: string;
  readonly samples: readonly OpenMapGoldPositionSample[];
  readonly provenance: Provenance & { kind: 'unknown' };
}

export type MapGoldPositionReferenceGroup = ClosedMapGoldPositionReferenceGroup | OpenMapGoldPositionReferenceGroup;

export interface ResolveSpatialDistanceInput {
  readonly mapId: string;
  readonly matchSize?: MapMatchSize;
  readonly role?: MapPlayerRole;
  readonly routeId: MapSpatialRouteId;
}

export type ResolvedSpatialDistance =
  | {
      readonly status: 'found';
      readonly mapId: string;
      readonly matchSize: MapMatchSize;
      readonly role: MapPlayerRole;
      readonly routeId: MapSpatialRouteId;
      readonly model: MapPhysicalModel;
      readonly route: MapSpatialRoute;
      readonly metric: DistanceMetric;
    }
  | {
      readonly status: 'missing_model';
      readonly mapId: string;
      readonly matchSize: MapMatchSize;
      readonly role: MapPlayerRole | null;
      readonly routeId: MapSpatialRouteId;
      readonly reason: string;
    }
  | {
      readonly status: 'invalid_role';
      readonly mapId: string;
      readonly matchSize: MapMatchSize;
      readonly role: MapPlayerRole;
      readonly allowedRoles: readonly MapPlayerRole[];
      readonly routeId: MapSpatialRouteId;
      readonly reason: string;
    }
  | {
      readonly status: 'missing_route';
      readonly mapId: string;
      readonly matchSize: MapMatchSize;
      readonly role: MapPlayerRole;
      readonly routeId: MapSpatialRouteId;
      readonly model: MapPhysicalModel;
      readonly reason: string;
    };

export type RingTopologySide = 'center' | 'same_side' | 'opposite_side';

export interface RingTopologySlot {
  readonly slotIndex: number;
  readonly team: 'self' | 'enemy';
  readonly teamSlotIndex: number;
  readonly role: MapPlayerRole;
  readonly isSelf: boolean;
  readonly side: RingTopologySide;
  readonly angleRad: number;
  readonly nominalCenterTiles: { readonly x: number; readonly y: number };
}

export interface RingTopologyEdge {
  readonly routeId: MapSpatialRouteId;
  readonly fromSlotIndex: number;
  /** 目标槽位索引；圣物路线指向地图中场时为 null */
  readonly toSlotIndex: number | null;
  readonly relationKind: MapSpatialRelationKind;
  readonly endpointKind: MapSpatialEndpointKind;
  readonly labelZh: string;
}

export interface RingTopologyLayout {
  readonly mapId: string;
  readonly matchSize: MapMatchSize;
  readonly widthTiles: number;
  readonly heightTiles: number;
  readonly centerTiles: { readonly x: number; readonly y: number };
  readonly ringRadiusTiles: number;
  readonly selfRole: MapPlayerRole;
  readonly selfSlotIndex: number;
  readonly slots: readonly RingTopologySlot[];
  readonly edges: readonly RingTopologyEdge[];
}
