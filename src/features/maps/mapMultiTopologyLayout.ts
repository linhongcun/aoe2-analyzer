/** 多人数（2v2 / 3v3 / 4v4）2D 比例环列拓扑图纯几何与碰撞避让引擎（Issue 1952 / Issue 1995）。 */
import { formatMapTiles1, resolveDualDistance } from '../../domain/mapMetricFormat';
import type { DistanceTier, MapMatchSize, MapPhysicalModel, MapPlayerRole, MapSpatialRouteId, RingTopologySlot } from '../../domain/mapModelTypes';
import { generateRingTopologySlots, getSpatialRoute } from '../../domain/mapSpatial';
import {
  detectLabelOverlaps,
  DIRECTIONS_8,
  makeTopoLabel,
  resolveTopoLabelCollisions,
  TOPO_VIEWBOX_SIZE,
  type TopoLabelBox,
  type TopoPoint,
} from './mapTopologyShared';

export { detectLabelOverlaps };

const HALF = TOPO_VIEWBOX_SIZE / 2;
const INNER_SPAN = TOPO_VIEWBOX_SIZE - 40;
const TWO_PI = Math.PI * 2;
const WALL_ARC_DEGREES = [-48, -24, 0, 24, 48] as const;

export interface MultiTopologySlotNode {
  readonly slotIndex: number;
  readonly team: 'self' | 'enemy';
  readonly role: MapPlayerRole;
  readonly isSelf: boolean;
  readonly isSelectedTarget: boolean;
  readonly boundRouteId: MapSpatialRouteId | null;
  readonly shortLabel: string;
  readonly roleChar: '边' | '内';
  readonly svgAngleRad: number;
  readonly tc: TopoPoint;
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

function normalizeAngle(rad: number): number {
  const mod = ((rad % TWO_PI) + TWO_PI) % TWO_PI;
  return Math.abs(mod) < 1e-12 || Math.abs(mod - TWO_PI) < 1e-12 ? 0 : mod;
}

const ROUTE_SHORT_LABELS: Partial<Record<MapSpatialRouteId, string | ((size: MapMatchSize) => string)>> = {
  flank_to_direct_enemy_wall: (s) => (s === '2v2' ? '敌·边' : '敌·对'),
  flank_to_cross_enemy_wall: '敌·斜',
  flank_to_ally_flank_wall: '友·边',
  flank_to_ally_pocket_wall: '友·内',
  pocket_to_ally_same_flank_wall: (s) => (s === '3v3' ? '友·近' : '友·同'),
  pocket_to_ally_opposite_flank_wall: (s) => (s === '3v3' ? '友·远' : '友·异'),
  pocket_to_ally_pocket_wall: '友·内',
  pocket_to_direct_enemy_pocket_wall: '敌·内',
  pocket_to_same_enemy_flank_wall: '敌·同',
  pocket_to_opposite_enemy_flank_wall: '敌·异',
};

function resolveSlotShortLabel(slot: RingTopologySlot, boundRouteId: MapSpatialRouteId | null, size: MapMatchSize, selfRole: MapPlayerRole): string {
  if (slot.isSelf) return slot.role === 'pocket' ? '我·内' : '我·边';
  const entry = boundRouteId ? ROUTE_SHORT_LABELS[boundRouteId] : undefined;
  if (entry) return typeof entry === 'function' ? entry(size) : entry;
  if (slot.team === 'self') return slot.role === 'pocket' ? '友·内' : '友·边';
  if (size === '4v4' && selfRole === 'pocket' && slot.role === 'pocket') return '敌·另';
  return slot.role === 'pocket' ? '敌·内' : '敌·边';
}

function buildRelicPoints(count: number): TopoPoint[] {
  if (count <= 0) return [];
  return [
    { x: HALF, y: HALF },
    ...Array.from({ length: count - 1 }, (_, i) => {
      const ang = -Math.PI / 2 + (TWO_PI * i) / (count - 1);
      return { x: HALF + 26 * Math.cos(ang), y: HALF + 26 * Math.sin(ang) };
    }),
  ];
}

export function computeMultiTopologyLayout(input: MultiTopologyLayoutInput): MultiTopologyLayout {
  const { model, role, activeRouteId, seed } = input;
  const ring = generateRingTopologySlots(model, { selfRole: role });
  const pxPerTile = INNER_SPAN / Math.max(1, model.topology.widthTiles);
  const ringRadiusPx = ring.ringRadiusTiles * pxPerTile;
  const scaleBarTiles = model.topology.scriptWallRadiusTiles.value;
  const wallRadiusPx = scaleBarTiles * pxPerTile;

  const slotToPrimaryRoute = new Map<number, MapSpatialRouteId>();
  let relicPrimaryRouteId: MapSpatialRouteId | null = null;
  for (const edge of ring.edges) {
    if (edge.endpointKind === 'wall_or_gate' && edge.toSlotIndex !== null && !slotToPrimaryRoute.has(edge.toSlotIndex)) {
      slotToPrimaryRoute.set(edge.toSlotIndex, edge.routeId);
    } else if (edge.endpointKind === 'relic' && edge.routeId.endsWith('_nearest')) {
      relicPrimaryRouteId = edge.routeId;
    }
  }

  const activeIsRelic = activeRouteId === relicPrimaryRouteId || activeRouteId.includes('_relic_');
  const activeTargetSlotIndex = activeIsRelic ? null : ([...slotToPrimaryRoute.entries()].find(([, rid]) => rid === activeRouteId)?.[0] ?? null);

  const slots: MultiTopologySlotNode[] = ring.slots.map((slot) => {
    const svgAngleRad = normalizeAngle(1.5 * Math.PI - slot.angleRad);
    const cosA = Math.cos(svgAngleRad),
      sinA = Math.sin(svgAngleRad);
    const tc: TopoPoint = { x: HALF + ringRadiusPx * cosA, y: HALF + ringRadiusPx * sinA };
    const inwardAngle = Math.atan2(-sinA, -cosA);
    const gate: TopoPoint = { x: tc.x - wallRadiusPx * cosA, y: tc.y - wallRadiusPx * sinA };
    const wallPoints = WALL_ARC_DEGREES.map((deg) => {
      const a = inwardAngle + (deg * Math.PI) / 180;
      return { x: tc.x + wallRadiusPx * Math.cos(a), y: tc.y + wallRadiusPx * Math.sin(a) };
    });
    const boundRouteId = slotToPrimaryRoute.get(slot.slotIndex) ?? null;
    return {
      slotIndex: slot.slotIndex,
      team: slot.team,
      role: slot.role,
      isSelf: slot.isSelf,
      isSelectedTarget: activeTargetSlotIndex === slot.slotIndex,
      boundRouteId,
      shortLabel: resolveSlotShortLabel(slot, boundRouteId, model.matchSize, ring.selfRole),
      roleChar: slot.role === 'pocket' ? '内' : '边',
      svgAngleRad,
      tc,
      gate,
      wallPoints,
    };
  });

  const selfNode = slots[ring.selfSlotIndex] ?? slots[0]!;
  const targetNode = activeTargetSlotIndex !== null ? (slots[activeTargetSlotIndex] ?? null) : null;
  const activeIsAlly = Boolean(targetNode && targetNode.team === 'self');
  const relics = buildRelicPoints(model.zones.center.relicCount);

  let routeLine: { readonly from: TopoPoint; readonly to: TopoPoint } | null = null;
  let farthestRelicLine: { readonly from: TopoPoint; readonly to: TopoPoint } | null = null;
  if (activeIsRelic && relics.length > 0) {
    let nearest = relics[0]!,
      farthest = relics[0]!,
      minDist = Infinity,
      maxDist = -Infinity;
    for (const pt of relics) {
      const dist = Math.hypot(pt.x - selfNode.gate.x, pt.y - selfNode.gate.y);
      if (dist < minDist) {
        minDist = dist;
        nearest = pt;
      }
      if (dist > maxDist) {
        maxDist = dist;
        farthest = pt;
      }
    }
    routeLine = { from: selfNode.gate, to: nearest };
    farthestRelicLine = { from: selfNode.gate, to: farthest };
  } else if (targetNode) {
    routeLine = { from: selfNode.gate, to: targetNode.gate };
  }

  const rawLabels: TopoLabelBox[] = [];
  const activeRoute = getSpatialRoute(model, activeRouteId, ring.selfRole);
  const activeDual = activeRoute ? resolveDualDistance(activeRoute.metric) : null;
  if (routeLine && activeDual?.known && activeDual.primaryRange) {
    const val = activeDual.primaryRange[seed];
    const badgeText = activeIsRelic ? `近 ${formatMapTiles1(val)} 格` : `${formatMapTiles1(val)} 格`;
    rawLabels.push(
      makeTopoLabel('route-badge', badgeText, (routeLine.from.x + routeLine.to.x) / 2, (routeLine.from.y + routeLine.to.y) / 2, 1, activeIsRelic ? 'accent' : activeIsAlly ? 'link' : 'accent', {
        padX: 12,
        padY: 8,
        centered: true,
      }),
    );
  }
  for (const node of slots) {
    rawLabels.push(
      makeTopoLabel(`slot-${node.slotIndex}`, node.shortLabel, node.tc.x + Math.cos(node.svgAngleRad) * 30, node.tc.y + Math.sin(node.svgAngleRad) * 30, node.isSelf || node.isSelectedTarget ? 2 : 3, node.isSelf ? 'accent' : node.isSelectedTarget ? 'link' : 'surface', {
        padX: 12,
        padY: 8,
        centered: true,
      }),
    );
  }

  const labelBoxes = resolveTopoLabelCollisions(
    rawLabels,
    [{ x: 230, y: 392, width: 184, height: 24 }, ...slots.map((n) => ({ x: n.tc.x - 14, y: n.tc.y - 14, width: 28, height: 28 }))],
    { dirs: DIRECTIONS_8, maxSteps: 30, stepPx: 6, obstacleGap: 3, labelGap: 4 },
  );

  return {
    pxPerTile,
    ringRadiusPx,
    ringRadiusTiles: ring.ringRadiusTiles,
    scaleBarPx: wallRadiusPx,
    scaleBarTiles,
    selfSlotIndex: ring.selfSlotIndex,
    activeTargetSlotIndex,
    activeIsRelic,
    activeIsAlly,
    routeLine,
    farthestRelicLine,
    relicPrimaryRouteId,
    slots,
    relics,
    labelBoxes,
  };
}
