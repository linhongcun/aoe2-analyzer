/** 开放图团战（2v2 / 3v3 / 4v4）无围墙 4/6/8 家 2D 开放拓扑纯几何与标牌避让引擎。 */
import { formatMapTiles1, resolveDualDistance } from '../../domain/mapMetricFormat';
import type { DistanceTier, MapMatchSize, MapPhysicalModel, MapPlayerRole, MapSpatialRouteId } from '../../domain/mapModelTypes';
import { getSpatialRoute } from '../../domain/mapSpatial';
import type { OpenElevationHalo, OpenForestPatch } from './mapOpenTopologyLayout';
import {
  buildCenterRelicPoints,
  buildRingSlotLabels,
  detectLabelOverlaps,
  DIRECTIONS_8,
  findExtremeRelics,
  makeTopoLabel,
  projectRingTopology,
  rectAround,
  resolveTopoLabelCollisions,
  TOPO_HALF,
  trimSegment,
  type RingSlotBase,
  type TopoLabelBox,
  type TopoPoint,
} from './mapTopologyShared';

export { detectLabelOverlaps };

const OPEN_SCALE_BAR_TILES = 20;
const TC_EDGE_OFFSET_PX = 14;

export interface OpenTeamSlotNode extends RingSlotBase {
  readonly roleChar: '边' | '内';
}

export interface OpenTeamRouteLine {
  readonly routeId: MapSpatialRouteId;
  readonly from: TopoPoint;
  readonly to: TopoPoint;
  readonly tone: 'enemy' | 'ally' | 'relic';
}

export interface OpenTeamInteractiveTarget {
  readonly routeId: MapSpatialRouteId;
  readonly kind: 'slot' | 'relic';
  readonly slotIndex: number | null;
}

export interface OpenTeamTopologyLayoutInput {
  readonly model: MapPhysicalModel;
  readonly role: MapPlayerRole;
  readonly activeRouteId: MapSpatialRouteId;
  readonly seed: DistanceTier;
}

export interface OpenTeamTopologyLayout {
  readonly pxPerTile: number;
  readonly ringRadiusPx: number;
  readonly ringRadiusTiles: number;
  readonly scaleBarTiles: number;
  readonly scaleBarPx: number;
  readonly selfSlotIndex: number;
  readonly activeTargetSlotIndex: number | null;
  readonly activeIsRelic: boolean;
  readonly activeIsAlly: boolean;
  readonly primaryLine: OpenTeamRouteLine | null;
  readonly referenceLines: readonly OpenTeamRouteLine[];
  readonly relicPrimaryRouteId: MapSpatialRouteId | null;
  readonly slots: readonly OpenTeamSlotNode[];
  readonly interactiveTargets: readonly OpenTeamInteractiveTarget[];
  readonly relics: readonly TopoPoint[];
  readonly forestPatches: readonly OpenForestPatch[];
  readonly elevationHalos: readonly OpenElevationHalo[];
  readonly labelBoxes: readonly TopoLabelBox[];
}

export const OPEN_TEAM_REFERENCE_TRIPLETS: Readonly<Record<'2v2_flank' | '34_flank' | '3v3_pocket' | '4v4_pocket', readonly MapSpatialRouteId[]>> = {
  '2v2_flank': ['flank_to_direct_enemy_tc', 'flank_to_ally_flank_tc', 'flank_to_relic_nearest'],
  '34_flank': ['flank_to_direct_enemy_tc', 'flank_to_ally_pocket_tc', 'flank_to_relic_nearest'],
  '3v3_pocket': ['pocket_to_ally_same_flank_tc', 'pocket_to_direct_enemy_pocket_tc', 'pocket_to_relic_nearest'],
  '4v4_pocket': ['pocket_to_ally_same_flank_tc', 'pocket_to_ally_pocket_tc', 'pocket_to_direct_enemy_pocket_tc'],
};

const referenceTripletFor = (size: MapMatchSize, role: MapPlayerRole): readonly MapSpatialRouteId[] =>
  size === '2v2'
    ? OPEN_TEAM_REFERENCE_TRIPLETS['2v2_flank']
    : role === 'pocket'
      ? OPEN_TEAM_REFERENCE_TRIPLETS[size === '4v4' ? '4v4_pocket' : '3v3_pocket']
      : OPEN_TEAM_REFERENCE_TRIPLETS['34_flank'];

const TEAM_ELEVATION_HALOS: readonly OpenElevationHalo[] = [
  { id: 'open-hill-nw', cx: 146, cy: 138, rx: 44, ry: 27, rotateDeg: -22 },
  { id: 'open-hill-ne', cx: 282, cy: 148, rx: 42, ry: 26, rotateDeg: 20 },
  { id: 'open-hill-se', cx: 268, cy: 282, rx: 46, ry: 28, rotateDeg: -15 },
  { id: 'open-hill-sw', cx: 140, cy: 274, rx: 38, ry: 24, rotateDeg: 18 },
];

const TEAM_FOREST_PATCHES: readonly OpenForestPatch[] = [
  { id: 'open-wood-nw', cx: 56, cy: 62, rx: 24, ry: 14, rotateDeg: -28 },
  { id: 'open-wood-ne', cx: 362, cy: 58, rx: 24, ry: 14, rotateDeg: 26 },
  { id: 'open-wood-sw', cx: 58, cy: 356, rx: 24, ry: 14, rotateDeg: 24 },
  { id: 'open-wood-se', cx: 362, cy: 344, rx: 22, ry: 13, rotateDeg: -24 },
  { id: 'open-wood-w', cx: 36, cy: 210, rx: 14, ry: 22, rotateDeg: 8 },
  { id: 'open-wood-e', cx: 384, cy: 210, rx: 14, ry: 22, rotateDeg: -8 },
];

export function computeOpenTeamTopologyLayout(input: OpenTeamTopologyLayoutInput): OpenTeamTopologyLayout {
  const { model, role, activeRouteId, seed } = input;
  const proj = projectRingTopology(model, role, activeRouteId, { endpointKind: 'tc_edge', maxRingRadiusPx: 132 });
  const slots: OpenTeamSlotNode[] = proj.baseSlots.map((slot) => ({ ...slot, roleChar: slot.role === 'pocket' ? '内' : '边' }));
  const selfNode = slots[proj.ring.selfSlotIndex] ?? slots[0]!;
  const relics = buildCenterRelicPoints(model.zones.center.relicCount, 24);
  const nearestRelicPt = findExtremeRelics(selfNode.tc, relics)?.nearest ?? { x: TOPO_HALF, y: TOPO_HALF };

  const buildLineForRoute = (rid: MapSpatialRouteId): OpenTeamRouteLine | null => {
    if (rid.includes('_relic_')) {
      return { routeId: rid, ...trimSegment(selfNode.tc, nearestRelicPt, TC_EDGE_OFFSET_PX, 7), tone: 'relic' };
    }
    const targetIdx = proj.routeToSlot.get(rid);
    const target = targetIdx !== undefined ? slots[targetIdx] : undefined;
    return target
      ? { routeId: rid, ...trimSegment(selfNode.tc, target.tc, TC_EDGE_OFFSET_PX, TC_EDGE_OFFSET_PX), tone: target.team === 'self' ? 'ally' : 'enemy' }
      : null;
  };

  const primaryLine = buildLineForRoute(activeRouteId);
  const activeIsAlly = primaryLine?.tone === 'ally';
  const referenceLines: OpenTeamRouteLine[] = [];
  for (const rid of referenceTripletFor(model.matchSize, proj.ring.selfRole)) {
    if (rid === activeRouteId || getSpatialRoute(model, rid, proj.ring.selfRole) === undefined) continue;
    const line = buildLineForRoute(rid);
    if (line) referenceLines.push(line);
    if (referenceLines.length >= 2) break;
  }

  const interactiveTargets: OpenTeamInteractiveTarget[] = slots
    .filter((s) => s.boundRouteId !== null)
    .map((s) => ({ routeId: s.boundRouteId!, kind: 'slot' as const, slotIndex: s.slotIndex }));
  if (proj.relicPrimaryRouteId) {
    interactiveTargets.push({ routeId: proj.relicPrimaryRouteId, kind: 'relic', slotIndex: null });
  }

  const rawLabels: TopoLabelBox[] = [];
  const activeRoute = getSpatialRoute(model, activeRouteId, proj.ring.selfRole);
  const activeDual = activeRoute ? resolveDualDistance(activeRoute.metric) : null;
  if (primaryLine && activeDual?.known && activeDual.primaryRange) {
    const val = activeDual.primaryRange[seed];
    const prefix = activeDual.mode === 'walkable' ? (proj.activeIsRelic ? '近可走 ' : '可走 ') : proj.activeIsRelic ? '近 ' : '';
    rawLabels.push(
      makeTopoLabel(
        'route-badge',
        `${prefix}${formatMapTiles1(val)} 格`,
        (primaryLine.from.x + primaryLine.to.x) / 2,
        (primaryLine.from.y + primaryLine.to.y) / 2,
        1,
        proj.activeIsRelic ? 'accent' : activeIsAlly ? 'link' : 'accent',
        { padX: 12, padY: 8, centered: true },
      ),
    );
  }
  rawLabels.push(...buildRingSlotLabels(slots));
  if (relics.length > 0) {
    rawLabels.push(makeTopoLabel('relics', `中场 ${model.zones.center.relicCount} 圣物`, TOPO_HALF, TOPO_HALF + 40, 4, 'surface', { padX: 10, padY: 6, centered: true }));
  }

  const labelBoxes = resolveTopoLabelCollisions(
    rawLabels,
    [{ x: 256, y: 390, width: 156, height: 24 }, rectAround({ x: TOPO_HALF, y: TOPO_HALF }, 26), ...slots.map((n) => rectAround(n.tc, 16))],
    { dirs: DIRECTIONS_8, maxSteps: 44, stepPx: 6, obstacleGap: 3, labelGap: 4 },
  );

  return {
    pxPerTile: proj.pxPerTile,
    ringRadiusPx: proj.ringRadiusPx,
    ringRadiusTiles: proj.ring.ringRadiusTiles,
    scaleBarTiles: OPEN_SCALE_BAR_TILES,
    scaleBarPx: OPEN_SCALE_BAR_TILES * proj.pxPerTile,
    selfSlotIndex: proj.ring.selfSlotIndex,
    activeTargetSlotIndex: proj.activeTargetSlotIndex,
    activeIsRelic: proj.activeIsRelic,
    activeIsAlly,
    primaryLine,
    referenceLines,
    relicPrimaryRouteId: proj.relicPrimaryRouteId,
    slots,
    interactiveTargets,
    relics,
    forestPatches: TEAM_FOREST_PATCHES,
    elevationHalos: TEAM_ELEVATION_HALOS,
    labelBoxes,
  };
}
