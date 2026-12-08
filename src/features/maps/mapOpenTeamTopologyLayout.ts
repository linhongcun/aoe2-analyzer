/**
 * 开放图团战（2v2 / 3v3 / 4v4）无围墙 4/6/8 家 2D 开放拓扑纯几何与标牌避让引擎（Issue 1996）。
 * 零 React / 零 CORE / 零 ECO：默认呈现 1 条主高亮推进轴 + 至多 2 条弱化参考轴（总连线 <= 3），
 * 零石墙弧线、零城门圆点、右下角 20 格比例尺障碍框避让与 [6, 414] 视框钳位。
 */
import { formatMapTiles1, resolveDualDistance } from '../../domain/mapMetricFormat';
import type { DistanceTier, MapMatchSize, MapPhysicalModel, MapPlayerRole, MapSpatialRouteId, RingTopologySlot } from '../../domain/mapModelTypes';
import { generateRingTopologySlots, getSpatialRoute } from '../../domain/mapSpatial';
import type { OpenElevationHalo, OpenForestPatch } from './mapOpenTopologyLayout';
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
const OPEN_SCALE_BAR_TILES = 20;
const TC_EDGE_OFFSET_PX = 14;

export interface OpenTeamSlotNode {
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

function normalizeAngle(rad: number): number {
  const mod = ((rad % TWO_PI) + TWO_PI) % TWO_PI;
  return Math.abs(mod) < 1e-12 || Math.abs(mod - TWO_PI) < 1e-12 ? 0 : mod;
}

function trimSegment(from: TopoPoint, to: TopoPoint, startPad: number, endPad: number): { readonly from: TopoPoint; readonly to: TopoPoint } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy);
  if (len <= startPad + endPad + 1) return { from, to };
  const ux = dx / len;
  const uy = dy / len;
  return {
    from: { x: from.x + ux * startPad, y: from.y + uy * startPad },
    to: { x: to.x - ux * endPad, y: to.y - uy * endPad },
  };
}

const OPEN_ROUTE_SHORT_LABELS: Partial<Record<MapSpatialRouteId, string | ((size: MapMatchSize) => string)>> = {
  flank_to_direct_enemy_tc: (s) => (s === '2v2' ? '敌·边' : '敌·对'),
  flank_to_cross_enemy_tc: '敌·斜',
  flank_to_ally_flank_tc: '友·边',
  flank_to_ally_pocket_tc: '友·内',
  pocket_to_ally_same_flank_tc: (s) => (s === '3v3' ? '友·近' : '友·同'),
  pocket_to_ally_opposite_flank_tc: (s) => (s === '3v3' ? '友·远' : '友·异'),
  pocket_to_ally_pocket_tc: '友·内',
  pocket_to_direct_enemy_pocket_tc: '敌·内',
  pocket_to_same_enemy_flank_tc: '敌·同',
  pocket_to_opposite_enemy_flank_tc: '敌·异',
};

export const OPEN_TEAM_REFERENCE_TRIPLETS: Readonly<Record<'2v2_flank' | '34_flank' | '3v3_pocket' | '4v4_pocket', readonly MapSpatialRouteId[]>> = {
  '2v2_flank': ['flank_to_direct_enemy_tc', 'flank_to_ally_flank_tc', 'flank_to_relic_nearest'],
  '34_flank': ['flank_to_direct_enemy_tc', 'flank_to_ally_pocket_tc', 'flank_to_relic_nearest'],
  '3v3_pocket': ['pocket_to_ally_same_flank_tc', 'pocket_to_direct_enemy_pocket_tc', 'pocket_to_relic_nearest'],
  '4v4_pocket': ['pocket_to_ally_same_flank_tc', 'pocket_to_ally_pocket_tc', 'pocket_to_direct_enemy_pocket_tc'],
};

function referenceTripletFor(size: MapMatchSize, role: MapPlayerRole): readonly MapSpatialRouteId[] {
  if (size === '2v2') return OPEN_TEAM_REFERENCE_TRIPLETS['2v2_flank'];
  if (role === 'pocket') return size === '4v4' ? OPEN_TEAM_REFERENCE_TRIPLETS['4v4_pocket'] : OPEN_TEAM_REFERENCE_TRIPLETS['3v3_pocket'];
  return OPEN_TEAM_REFERENCE_TRIPLETS['34_flank'];
}

function resolveSlotShortLabel(slot: RingTopologySlot, boundRouteId: MapSpatialRouteId | null, size: MapMatchSize, selfRole: MapPlayerRole): string {
  if (slot.isSelf) return slot.role === 'pocket' ? '我·内' : '我·边';
  const entry = boundRouteId ? OPEN_ROUTE_SHORT_LABELS[boundRouteId] : undefined;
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
      return { x: HALF + 24 * Math.cos(ang), y: HALF + 24 * Math.sin(ang) };
    }),
  ];
}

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
  const ring = generateRingTopologySlots(model, { selfRole: role });
  const pxPerTile = INNER_SPAN / Math.max(1, model.topology.widthTiles);
  const ringRadiusPx = Math.min(132, ring.ringRadiusTiles * pxPerTile);
  const scaleBarPx = OPEN_SCALE_BAR_TILES * pxPerTile;

  const slotToPrimaryRoute = new Map<number, MapSpatialRouteId>();
  const routeToSlot = new Map<MapSpatialRouteId, number>();
  let relicPrimaryRouteId: MapSpatialRouteId | null = null;
  for (const edge of ring.edges) {
    if (edge.endpointKind === 'tc_edge' && edge.toSlotIndex !== null && !slotToPrimaryRoute.has(edge.toSlotIndex)) {
      slotToPrimaryRoute.set(edge.toSlotIndex, edge.routeId);
      routeToSlot.set(edge.routeId, edge.toSlotIndex);
    } else if (edge.endpointKind === 'relic' && edge.routeId.endsWith('_nearest')) {
      relicPrimaryRouteId = edge.routeId;
    }
  }

  const activeIsRelic = activeRouteId === relicPrimaryRouteId || activeRouteId.includes('_relic_');
  const activeTargetSlotIndex = activeIsRelic ? null : (routeToSlot.get(activeRouteId) ?? null);

  const slots: OpenTeamSlotNode[] = ring.slots.map((slot) => {
    const svgAngleRad = normalizeAngle(1.5 * Math.PI - slot.angleRad);
    const tc: TopoPoint = {
      x: HALF + ringRadiusPx * Math.cos(svgAngleRad),
      y: HALF + ringRadiusPx * Math.sin(svgAngleRad),
    };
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
    };
  });

  const selfNode = slots[ring.selfSlotIndex] ?? slots[0]!;
  const relics = buildRelicPoints(model.zones.center.relicCount);

  const findNearestRelic = (): TopoPoint => {
    if (relics.length === 0) return { x: HALF, y: HALF };
    let nearest = relics[0]!;
    let minDist = Infinity;
    for (const pt of relics) {
      const dist = Math.hypot(pt.x - selfNode.tc.x, pt.y - selfNode.tc.y);
      if (dist < minDist) {
        minDist = dist;
        nearest = pt;
      }
    }
    return nearest;
  };
  const nearestRelicPt = findNearestRelic();

  const buildLineForRoute = (rid: MapSpatialRouteId): OpenTeamRouteLine | null => {
    if (rid.includes('_relic_')) {
      const seg = trimSegment(selfNode.tc, nearestRelicPt, TC_EDGE_OFFSET_PX, 7);
      return { routeId: rid, from: seg.from, to: seg.to, tone: 'relic' };
    }
    const targetIdx = routeToSlot.get(rid);
    if (targetIdx === undefined) return null;
    const target = slots[targetIdx];
    if (!target) return null;
    const seg = trimSegment(selfNode.tc, target.tc, TC_EDGE_OFFSET_PX, TC_EDGE_OFFSET_PX);
    return { routeId: rid, from: seg.from, to: seg.to, tone: target.team === 'self' ? 'ally' : 'enemy' };
  };

  const primaryLine = buildLineForRoute(activeRouteId);
  const activeIsAlly = primaryLine?.tone === 'ally';

  const referenceLines: OpenTeamRouteLine[] = [];
  for (const rid of referenceTripletFor(model.matchSize, ring.selfRole)) {
    if (rid === activeRouteId) continue;
    if (getSpatialRoute(model, rid, ring.selfRole) === undefined) continue;
    const line = buildLineForRoute(rid);
    if (line) referenceLines.push(line);
    if (referenceLines.length >= 2) break;
  }

  const interactiveTargets: OpenTeamInteractiveTarget[] = slots
    .filter((s) => s.boundRouteId !== null)
    .map((s) => ({ routeId: s.boundRouteId!, kind: 'slot' as const, slotIndex: s.slotIndex }));
  if (relicPrimaryRouteId) {
    interactiveTargets.push({ routeId: relicPrimaryRouteId, kind: 'relic', slotIndex: null });
  }

  const rawLabels: TopoLabelBox[] = [];
  const activeRoute = getSpatialRoute(model, activeRouteId, ring.selfRole);
  const activeDual = activeRoute ? resolveDualDistance(activeRoute.metric) : null;
  if (primaryLine && activeDual?.known && activeDual.primaryRange) {
    const val = activeDual.primaryRange[seed];
    const badgeText =
      activeDual.mode === 'walkable'
        ? activeIsRelic
          ? `近可走 ${formatMapTiles1(val)} 格`
          : `可走 ${formatMapTiles1(val)} 格`
        : activeIsRelic
          ? `近 ${formatMapTiles1(val)} 格`
          : `${formatMapTiles1(val)} 格`;
    rawLabels.push(
      makeTopoLabel(
        'route-badge',
        badgeText,
        (primaryLine.from.x + primaryLine.to.x) / 2,
        (primaryLine.from.y + primaryLine.to.y) / 2,
        1,
        activeIsRelic ? 'accent' : activeIsAlly ? 'link' : 'accent',
        { padX: 12, padY: 8, centered: true },
      ),
    );
  }
  for (const node of slots) {
    rawLabels.push(
      makeTopoLabel(
        `slot-${node.slotIndex}`,
        node.shortLabel,
        node.tc.x + Math.cos(node.svgAngleRad) * 30,
        node.tc.y + Math.sin(node.svgAngleRad) * 30,
        node.isSelf || node.isSelectedTarget ? 2 : 3,
        node.isSelf ? 'accent' : node.isSelectedTarget ? 'link' : 'surface',
        { padX: 12, padY: 8, centered: true },
      ),
    );
  }
  if (relics.length > 0) {
    rawLabels.push(
      makeTopoLabel('relics', `中场 ${model.zones.center.relicCount} 圣物`, HALF, HALF + 40, 4, 'surface', {
        padX: 10,
        padY: 6,
        centered: true,
      }),
    );
  }

  const labelBoxes = resolveTopoLabelCollisions(
    rawLabels,
    [
      { x: 256, y: 390, width: 156, height: 24 },
      { x: HALF - 26, y: HALF - 26, width: 52, height: 52 },
      ...slots.map((n) => ({ x: n.tc.x - 16, y: n.tc.y - 16, width: 32, height: 32 })),
    ],
    { dirs: DIRECTIONS_8, maxSteps: 44, stepPx: 6, obstacleGap: 3, labelGap: 4 },
  );

  return {
    pxPerTile,
    ringRadiusPx,
    ringRadiusTiles: ring.ringRadiusTiles,
    scaleBarTiles: OPEN_SCALE_BAR_TILES,
    scaleBarPx,
    selfSlotIndex: ring.selfSlotIndex,
    activeTargetSlotIndex,
    activeIsRelic,
    activeIsAlly,
    primaryLine,
    referenceLines,
    relicPrimaryRouteId,
    slots,
    interactiveTargets,
    relics,
    forestPatches: TEAM_FOREST_PATCHES,
    elevationHalos: TEAM_ELEVATION_HALOS,
    labelBoxes,
  };
}
