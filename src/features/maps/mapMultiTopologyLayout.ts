/** 多人数（2v2 / 3v3 / 4v4）2D 比例环列拓扑图纯几何与碰撞避让引擎。 */
import { formatMapTiles1, resolveDualDistance } from '../../domain/mapMetricFormat';
import type { DistanceTier, MapPhysicalModel, MapPlayerRole, MapSpatialRouteId } from '../../domain/mapModelTypes';
import { getSpatialRoute } from '../../domain/mapSpatial';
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
  type RingSlotBase,
  type TopoLabelBox,
  type TopoPoint,
} from './mapTopologyShared';

export { detectLabelOverlaps };

const WALL_ARC_DEGREES = [-48, -24, 0, 24, 48] as const;

export interface MultiTopologySlotNode extends RingSlotBase {
  readonly roleChar: '边' | '内';
  readonly gate: TopoPoint;
  readonly wallPoints: readonly TopoPoint[];
}

export interface MultiTopologyLayoutInput {
  readonly model: MapPhysicalModel;
  readonly role: MapPlayerRole;
  readonly activeRouteId: MapSpatialRouteId;
  readonly seed: DistanceTier;
}

export interface MultiTopologyLayout {
  readonly pxPerTile: number;
  readonly ringRadiusPx: number;
  readonly ringRadiusTiles: number;
  readonly scaleBarPx: number;
  readonly scaleBarTiles: number;
  readonly selfSlotIndex: number;
  readonly activeTargetSlotIndex: number | null;
  readonly activeIsRelic: boolean;
  readonly activeIsAlly: boolean;
  readonly routeLine: { readonly from: TopoPoint; readonly to: TopoPoint } | null;
  readonly farthestRelicLine: { readonly from: TopoPoint; readonly to: TopoPoint } | null;
  readonly relicPrimaryRouteId: MapSpatialRouteId | null;
  readonly slots: readonly MultiTopologySlotNode[];
  readonly relics: readonly TopoPoint[];
  readonly labelBoxes: readonly TopoLabelBox[];
}

export function computeMultiTopologyLayout(input: MultiTopologyLayoutInput): MultiTopologyLayout {
  const { model, role, activeRouteId, seed } = input;
  const proj = projectRingTopology(model, role, activeRouteId, { endpointKind: 'wall_or_gate' });
  const scaleBarTiles = model.topology.scriptWallRadiusTiles.value;
  const wallRadiusPx = scaleBarTiles * proj.pxPerTile;

  const slots: MultiTopologySlotNode[] = proj.baseSlots.map((slot) => {
    const cosA = Math.cos(slot.svgAngleRad);
    const sinA = Math.sin(slot.svgAngleRad);
    const inwardAngle = Math.atan2(-sinA, -cosA);
    return {
      ...slot,
      roleChar: slot.role === 'pocket' ? '内' : '边',
      gate: { x: slot.tc.x - wallRadiusPx * cosA, y: slot.tc.y - wallRadiusPx * sinA },
      wallPoints: WALL_ARC_DEGREES.map((deg) => {
        const a = inwardAngle + (deg * Math.PI) / 180;
        return { x: slot.tc.x + wallRadiusPx * Math.cos(a), y: slot.tc.y + wallRadiusPx * Math.sin(a) };
      }),
    };
  });

  const selfNode = slots[proj.ring.selfSlotIndex] ?? slots[0]!;
  const targetNode = proj.activeTargetSlotIndex !== null ? (slots[proj.activeTargetSlotIndex] ?? null) : null;
  const activeIsAlly = Boolean(targetNode && targetNode.team === 'self');
  const relics = buildCenterRelicPoints(model.zones.center.relicCount, 26);

  let routeLine: { readonly from: TopoPoint; readonly to: TopoPoint } | null = null;
  let farthestRelicLine: { readonly from: TopoPoint; readonly to: TopoPoint } | null = null;
  if (proj.activeIsRelic) {
    const ext = findExtremeRelics(selfNode.gate, relics);
    if (ext) {
      routeLine = { from: selfNode.gate, to: ext.nearest };
      farthestRelicLine = { from: selfNode.gate, to: ext.farthest };
    }
  } else if (targetNode) {
    routeLine = { from: selfNode.gate, to: targetNode.gate };
  }

  const rawLabels: TopoLabelBox[] = [];
  const activeRoute = getSpatialRoute(model, activeRouteId, proj.ring.selfRole);
  const activeDual = activeRoute ? resolveDualDistance(activeRoute.metric) : null;
  if (routeLine && activeDual?.known && activeDual.primaryRange) {
    const val = activeDual.primaryRange[seed];
    const badgeText = proj.activeIsRelic ? `近 ${formatMapTiles1(val)} 格` : `${formatMapTiles1(val)} 格`;
    rawLabels.push(
      makeTopoLabel('route-badge', badgeText, (routeLine.from.x + routeLine.to.x) / 2, (routeLine.from.y + routeLine.to.y) / 2, 1, proj.activeIsRelic ? 'accent' : activeIsAlly ? 'link' : 'accent', {
        padX: 12,
        padY: 8,
        centered: true,
      }),
    );
  }
  rawLabels.push(...buildRingSlotLabels(slots));

  const labelBoxes = resolveTopoLabelCollisions(
    rawLabels,
    [{ x: 230, y: 392, width: 184, height: 24 }, ...slots.map((n) => rectAround(n.tc, 14))],
    { dirs: DIRECTIONS_8, maxSteps: 30, stepPx: 6, obstacleGap: 3, labelGap: 4 },
  );

  return {
    pxPerTile: proj.pxPerTile,
    ringRadiusPx: proj.ringRadiusPx,
    ringRadiusTiles: proj.ring.ringRadiusTiles,
    scaleBarPx: wallRadiusPx,
    scaleBarTiles,
    selfSlotIndex: proj.ring.selfSlotIndex,
    activeTargetSlotIndex: proj.activeTargetSlotIndex,
    activeIsRelic: proj.activeIsRelic,
    activeIsAlly,
    routeLine,
    farthestRelicLine,
    relicPrimaryRouteId: proj.relicPrimaryRouteId,
    slots,
    relics,
    labelBoxes,
  };
}
