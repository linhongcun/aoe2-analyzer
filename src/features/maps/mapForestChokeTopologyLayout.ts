/**
 * 黑森林 1v1-4v4 树海与林间隘口 2D 拓扑图纯几何与 0 叠字避让引擎（Issue 1997）。
 * 零 React / 零 CORE / 零 ECO：支持 1v1 水平左/右防比例尺碰撞投影与 2v2-4v4 环列投影，全 25 路段 0 叠字。
 */
import type { MapCalibrationState } from '../../domain/mapCalibrationSummary';
import { formatMapTiles1, resolveDualDistance } from '../../domain/mapMetricFormat';
import type { DistanceTier, MapMatchSize, MapPhysicalModel, MapPlayerRole, MapSpatialRouteId, RingTopologySlot } from '../../domain/mapModelTypes';
import { generateRingTopologySlots, getSpatialRoute } from '../../domain/mapSpatial';
import { allowedPrimaryRoutesFor } from './mapSpatialUi';
import {
  detectLabelOverlaps,
  DIRECTIONS_8,
  makeTopoLabel,
  resolveTopoLabelCollisions,
  TOPO_VIEWBOX_SIZE,
  type TopoLabelBox,
  type TopoPoint,
  type TopoRect,
} from './mapTopologyShared';
import { resolveQuantileBand } from './mapWorkbenchFormat';

export { detectLabelOverlaps };

const HALF = TOPO_VIEWBOX_SIZE / 2;
const INNER_SPAN = TOPO_VIEWBOX_SIZE - 40;
const TWO_PI = Math.PI * 2;
const SCALE_BAR_TILES = 20;

const CLEARING_RADIUS_BY_SIZE: Readonly<Record<MapMatchSize, number>> = {
  '1v1': 52,
  '2v2': 40,
  '3v3': 34,
  '4v4': 30,
};

interface ForestCanopyDot {
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

/** 编译期确定性树海有机树冠圆阵（零随机漂移，避开中心与外缘框线）。 */
export const FOREST_CANOPY_DOTS: readonly ForestCanopyDot[] = Object.freeze([
  { x: 38, y: 42, r: 20 },
  { x: 88, y: 34, r: 16 },
  { x: 146, y: 38, r: 22 },
  { x: 210, y: 32, r: 18 },
  { x: 274, y: 38, r: 22 },
  { x: 332, y: 34, r: 16 },
  { x: 382, y: 42, r: 20 },
  { x: 34, y: 102, r: 18 },
  { x: 386, y: 102, r: 18 },
  { x: 132, y: 112, r: 19 },
  { x: 288, y: 112, r: 19 },
  { x: 32, y: 168, r: 17 },
  { x: 388, y: 168, r: 17 },
  { x: 144, y: 168, r: 15 },
  { x: 276, y: 168, r: 15 },
  { x: 32, y: 252, r: 17 },
  { x: 388, y: 252, r: 17 },
  { x: 144, y: 252, r: 15 },
  { x: 276, y: 252, r: 15 },
  { x: 132, y: 308, r: 19 },
  { x: 288, y: 308, r: 19 },
  { x: 34, y: 318, r: 18 },
  { x: 386, y: 318, r: 18 },
  { x: 42, y: 374, r: 20 },
  { x: 104, y: 382, r: 18 },
  { x: 172, y: 376, r: 20 },
  { x: 248, y: 378, r: 17 },
  { x: 322, y: 372, r: 16 },
  { x: 378, y: 368, r: 18 },
]);

interface ForestChokeSlotNode {
  readonly slotIndex: number;
  readonly team: 'self' | 'enemy';
  readonly role: MapPlayerRole;
  readonly isSelf: boolean;
  readonly isSelectedTarget: boolean;
  readonly boundRouteId: MapSpatialRouteId | null;
  readonly shortLabel: string;
  readonly roleChar: '我' | '敌' | '边' | '内';
  readonly svgAngleRad: number;
  readonly tc: TopoPoint;
  readonly clearingRadiusPx: number;
}

interface ForestChokeCaliper {
  readonly center: TopoPoint;
  readonly p1: TopoPoint;
  readonly p2: TopoPoint;
  readonly tick1a: TopoPoint;
  readonly tick1b: TopoPoint;
  readonly tick2a: TopoPoint;
  readonly tick2b: TopoPoint;
}

interface ForestChokeTopologyInput {
  readonly model: MapPhysicalModel;
  readonly role: MapPlayerRole;
  readonly activeRouteId: MapSpatialRouteId;
  readonly seed: DistanceTier;
  readonly calibrationState: MapCalibrationState;
}

export interface ForestChokeTopologyLayout {
  readonly pxPerTile: number;
  readonly ringRadiusPx: number;
  readonly ringRadiusTiles: number;
  readonly scaleBarPx: number;
  readonly scaleBarTiles: number;
  readonly selfSlotIndex: number;
  readonly activeTargetSlotIndex: number | null;
  readonly activeIsRelic: boolean;
  readonly activeIsAlly: boolean;
  readonly activeIsDirectFrontChoke: boolean;
  readonly straightLine: { readonly from: TopoPoint; readonly to: TopoPoint } | null;
  readonly curvedPathD: string | null;
  readonly sideChannelPathD: string | null;
  readonly caliper: ForestChokeCaliper | null;
  readonly relicPrimaryRouteId: MapSpatialRouteId | null;
  readonly slots: readonly ForestChokeSlotNode[];
  readonly relics: readonly TopoPoint[];
  readonly labelBoxes: readonly TopoLabelBox[];
}

function normalizeAngle(rad: number): number {
  const mod = ((rad % TWO_PI) + TWO_PI) % TWO_PI;
  return Math.abs(mod) < 1e-12 || Math.abs(mod - TWO_PI) < 1e-12 ? 0 : mod;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function quadPoint(p0: TopoPoint, c: TopoPoint, p1: TopoPoint, t: number): TopoPoint {
  const u = 1 - t;
  return {
    x: u * u * p0.x + 2 * u * t * c.x + t * t * p1.x,
    y: u * u * p0.y + 2 * u * t * c.y + t * t * p1.y,
  };
}

function quadTangent(p0: TopoPoint, c: TopoPoint, p1: TopoPoint, t: number): TopoPoint {
  const u = 1 - t;
  return {
    x: 2 * u * (c.x - p0.x) + 2 * t * (p1.x - c.x),
    y: 2 * u * (c.y - p0.y) + 2 * t * (p1.y - c.y),
  };
}

function quadPathD(p0: TopoPoint, c: TopoPoint, p1: TopoPoint): string {
  return `M ${p0.x.toFixed(1)} ${p0.y.toFixed(1)} Q ${c.x.toFixed(1)} ${c.y.toFixed(1)} ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
}

const CHOKE_SLOT_SHORT_LABELS: Partial<Record<MapSpatialRouteId, string | ((size: MapMatchSize) => string)>> = {
  solo_to_enemy_choke: '敌·家',
  flank_to_direct_enemy_choke: (s) => (s === '2v2' ? '敌·边' : '敌·对'),
  flank_to_cross_enemy_choke: '敌·斜',
  flank_to_ally_flank_choke: '友·边',
  flank_to_ally_pocket_choke: '友·内',
  pocket_to_ally_same_flank_choke: (s) => (s === '3v3' ? '友·近' : '友·同'),
  pocket_to_ally_opposite_flank_choke: (s) => (s === '3v3' ? '友·远' : '友·异'),
  pocket_to_ally_pocket_choke: '友·内',
  pocket_to_direct_enemy_pocket_choke: '敌·内',
  pocket_to_same_enemy_flank_choke: '敌·同',
  pocket_to_opposite_enemy_flank_choke: '敌·异',
};

function resolveSlotShortLabel(slot: RingTopologySlot, boundRouteId: MapSpatialRouteId | null, size: MapMatchSize, selfRole: MapPlayerRole): string {
  if (slot.role === 'solo') return slot.isSelf ? '我方' : '敌·家';
  if (slot.isSelf) return slot.role === 'pocket' ? '我·内' : '我·边';
  const entry = boundRouteId ? CHOKE_SLOT_SHORT_LABELS[boundRouteId] : undefined;
  if (entry) return typeof entry === 'function' ? entry(size) : entry;
  if (slot.team === 'self') return slot.role === 'pocket' ? '友·内' : '友·边';
  if (size === '4v4' && selfRole === 'pocket' && slot.role === 'pocket') return '敌·另';
  return slot.role === 'pocket' ? '敌·内' : '敌·边';
}

function buildRelicPoints(count: number): TopoPoint[] {
  if (count <= 0) return [];
  if (count === 1) return [{ x: HALF, y: HALF }];
  if (count <= 10) {
    return [
      { x: HALF, y: HALF },
      ...Array.from({ length: count - 1 }, (_, i) => {
        const ang = -Math.PI / 2 + (TWO_PI * i) / (count - 1);
        return { x: HALF + 24 * Math.cos(ang), y: HALF + 24 * Math.sin(ang) };
      }),
    ];
  }
  const innerCount = 4;
  const outerCount = count - innerCount;
  return [
    ...Array.from({ length: innerCount }, (_, i) => {
      const ang = -Math.PI / 4 + (TWO_PI * i) / innerCount;
      return { x: HALF + 14 * Math.cos(ang), y: HALF + 14 * Math.sin(ang) };
    }),
    ...Array.from({ length: outerCount }, (_, i) => {
      const ang = -Math.PI / 2 + (TWO_PI * i) / outerCount;
      return { x: HALF + 32 * Math.cos(ang), y: HALF + 32 * Math.sin(ang) };
    }),
  ];
}

function buildCaliper(p0: TopoPoint, ctrl: TopoPoint, p1: TopoPoint, t: number): ForestChokeCaliper {
  const center = quadPoint(p0, ctrl, p1, t);
  const tan = quadTangent(p0, ctrl, p1, t);
  const tLen = Math.hypot(tan.x, tan.y) || 1;
  const tx = tan.x / tLen;
  const ty = tan.y / tLen;
  const nx = -ty;
  const ny = tx;
  const halfSpan = 9;
  const tickHalf = 4;
  const p1Pt = { x: center.x + nx * halfSpan, y: center.y + ny * halfSpan };
  const p2Pt = { x: center.x - nx * halfSpan, y: center.y - ny * halfSpan };
  return {
    center,
    p1: p1Pt,
    p2: p2Pt,
    tick1a: { x: p1Pt.x - tx * tickHalf, y: p1Pt.y - ty * tickHalf },
    tick1b: { x: p1Pt.x + tx * tickHalf, y: p1Pt.y + ty * tickHalf },
    tick2a: { x: p2Pt.x - tx * tickHalf, y: p2Pt.y - ty * tickHalf },
    tick2b: { x: p2Pt.x + tx * tickHalf, y: p2Pt.y + ty * tickHalf },
  };
}

export function computeForestChokeTopologyLayout(input: ForestChokeTopologyInput): ForestChokeTopologyLayout {
  const { model, role, activeRouteId, seed, calibrationState } = input;
  const ring = generateRingTopologySlots(model, { selfRole: role });
  const pxPerTile = INNER_SPAN / Math.max(1, model.topology.widthTiles);
  const ringRadiusPx = ring.ringRadiusTiles * pxPerTile;
  const scaleBarPx = SCALE_BAR_TILES * pxPerTile;
  const clearingRadiusPx = CLEARING_RADIUS_BY_SIZE[model.matchSize];

  const allowedUiRoutes = new Set(allowedPrimaryRoutesFor(model.matchSize, ring.selfRole, 'forest_choke'));
  const slotToPrimaryRoute = new Map<number, MapSpatialRouteId>();
  let relicPrimaryRouteId: MapSpatialRouteId | null = null;
  for (const edge of ring.edges) {
    if (!allowedUiRoutes.has(edge.routeId)) continue;
    if (edge.endpointKind === 'choke_corridor' && edge.toSlotIndex !== null && !slotToPrimaryRoute.has(edge.toSlotIndex)) {
      slotToPrimaryRoute.set(edge.toSlotIndex, edge.routeId);
    } else if (edge.endpointKind === 'relic' && edge.routeId.endsWith('_nearest')) {
      relicPrimaryRouteId = edge.routeId;
    }
  }

  const activeIsRelic = activeRouteId === relicPrimaryRouteId || activeRouteId.includes('_relic_');
  const activeTargetSlotIndex = activeIsRelic ? null : ([...slotToPrimaryRoute.entries()].find(([, rid]) => rid === activeRouteId)?.[0] ?? null);

  const slots: ForestChokeSlotNode[] = ring.slots.map((slot) => {
    const svgAngleRad = model.matchSize === '1v1' ? slot.angleRad : normalizeAngle(1.5 * Math.PI - slot.angleRad);
    const cosA = Math.cos(svgAngleRad);
    const sinA = Math.sin(svgAngleRad);
    const tc: TopoPoint = { x: HALF + ringRadiusPx * cosA, y: HALF + ringRadiusPx * sinA };
    const boundRouteId = slotToPrimaryRoute.get(slot.slotIndex) ?? null;
    const roleChar: ForestChokeSlotNode['roleChar'] =
      slot.role === 'solo' ? (slot.isSelf ? '我' : '敌') : slot.role === 'pocket' ? '内' : '边';
    return {
      slotIndex: slot.slotIndex,
      team: slot.team,
      role: slot.role,
      isSelf: slot.isSelf,
      isSelectedTarget: activeTargetSlotIndex === slot.slotIndex,
      boundRouteId,
      shortLabel: resolveSlotShortLabel(slot, boundRouteId, model.matchSize, ring.selfRole),
      roleChar,
      svgAngleRad,
      tc,
      clearingRadiusPx,
    };
  });

  const selfNode = slots[ring.selfSlotIndex] ?? slots[0]!;
  const targetNode = activeTargetSlotIndex !== null ? (slots[activeTargetSlotIndex] ?? null) : null;
  const activeIsAlly = Boolean(targetNode && targetNode.team === 'self');
  const activeIsDirectFrontChoke = activeRouteId === 'solo_to_enemy_choke' || activeRouteId === 'flank_to_direct_enemy_choke';
  const relics = buildRelicPoints(model.zones.center.relicCount);

  let straightLine: { readonly from: TopoPoint; readonly to: TopoPoint } | null = null;
  if (activeIsRelic && relics.length > 0) {
    let nearest = relics[0]!;
    let minDist = Infinity;
    for (const pt of relics) {
      const dist = Math.hypot(pt.x - selfNode.tc.x, pt.y - selfNode.tc.y);
      if (dist < minDist) {
        minDist = dist;
        nearest = pt;
      }
    }
    straightLine = { from: selfNode.tc, to: nearest };
  } else if (targetNode) {
    straightLine = { from: selfNode.tc, to: targetNode.tc };
  }

  const activeRoute = getSpatialRoute(model, activeRouteId, ring.selfRole);
  const activeDual = activeRoute ? resolveDualDistance(activeRoute.metric) : null;
  const cp = model.chokepointProfile;

  let curvedPathD: string | null = null;
  let sideChannelPathD: string | null = null;
  let caliper: ForestChokeCaliper | null = null;
  let badgeAnchor: TopoPoint | null = null;

  if (straightLine) {
    const { from, to } = straightLine;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dist = Math.hypot(dx, dy) || 1;
    let nx = -dy / dist;
    let ny = dx / dist;
    const mid: TopoPoint = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };

    // 优先朝外侧凸起避开中场圣物圆；水平对称时优先向上避让底栏比例尺。
    const candPos = { x: mid.x + nx * 36, y: mid.y + ny * 36 };
    const candNeg = { x: mid.x - nx * 36, y: mid.y - ny * 36 };
    const dPos = Math.hypot(candPos.x - HALF, candPos.y - HALF);
    const dNeg = Math.hypot(candNeg.x - HALF, candNeg.y - HALF);
    if (dNeg > dPos + 1 || (Math.abs(dNeg - dPos) <= 1 && candNeg.y < candPos.y)) {
      nx = -nx;
      ny = -ny;
    }

    const detourVal =
      activeDual?.detourQuantiles?.p50 ??
      (activeDual?.mode === 'walkable' && activeDual.primaryRange && activeDual.straightRange && activeDual.straightRange.typical > 0
        ? activeDual.primaryRange.typical / activeDual.straightRange.typical
        : cp?.detourRatio.p50 ?? 1.18);
    const h = clamp((detourVal - 1) * 140, 22, 54);
    const ctrl: TopoPoint = {
      x: clamp(mid.x + nx * h, 18, TOPO_VIEWBOX_SIZE - 18),
      y: clamp(mid.y + ny * h, 18, TOPO_VIEWBOX_SIZE - 34),
    };
    curvedPathD = quadPathD(from, ctrl, to);

    const peak = quadPoint(from, ctrl, to, 0.5);
    badgeAnchor = { x: peak.x + nx * 18, y: peak.y + ny * 18 };

    if (!activeIsRelic && !activeIsAlly && cp) {
      const biasT = activeIsDirectFrontChoke ? clamp(resolveQuantileBand(cp.chokePositionBias, seed, calibrationState).value, 0.35, 0.65) : 0.5;
      if (activeIsDirectFrontChoke) {
        caliper = buildCaliper(from, ctrl, to, biasT);
      }
      if (cp.extraChannelOccurrenceRatio.ratio > 0) {
        const sideCtrl: TopoPoint = {
          x: clamp(mid.x - nx * (0.85 * h), 18, TOPO_VIEWBOX_SIZE - 18),
          y: clamp(mid.y - ny * (0.85 * h), 18, TOPO_VIEWBOX_SIZE - 34),
        };
        sideChannelPathD = quadPathD(from, sideCtrl, to);
      }
    }
  }

  const rawLabels: TopoLabelBox[] = [];
  if (badgeAnchor && activeDual?.known && activeDual.primaryRange) {
    const w = activeDual.primaryRange[seed];
    const chokeWidth = cp ? resolveQuantileBand(cp.mainChokeWidthTiles, seed, calibrationState).value : null;
    const badgeText = activeIsRelic
      ? `近圣物 ${formatMapTiles1(w)} 格`
      : activeIsDirectFrontChoke && chokeWidth !== null
        ? `可走 ${formatMapTiles1(w)} · 隘口 ${formatMapTiles1(chokeWidth)} 格`
        : `可走 ${formatMapTiles1(w)} 格`;
    rawLabels.push(
      makeTopoLabel('route-badge', badgeText, badgeAnchor.x, badgeAnchor.y, 1, activeIsRelic ? 'accent' : activeIsAlly ? 'link' : 'accent', {
        padX: 12,
        padY: 8,
        centered: true,
      }),
    );
  }

  for (const node of slots) {
    const labelX = model.matchSize === '1v1' ? node.tc.x : node.tc.x + Math.cos(node.svgAngleRad) * 30;
    const labelY = model.matchSize === '1v1' ? node.tc.y - 34 : node.tc.y + Math.sin(node.svgAngleRad) * 30;
    rawLabels.push(
      makeTopoLabel(
        `slot-${node.slotIndex}`,
        node.shortLabel,
        labelX,
        labelY,
        node.isSelf || node.isSelectedTarget ? 2 : 3,
        node.isSelf ? 'accent' : node.isSelectedTarget ? 'link' : 'surface',
        { padX: 12, padY: 8, centered: true },
      ),
    );
  }

  const obstacles: TopoRect[] = [
    { x: 230, y: 392, width: 184, height: 24 },
    { x: 186, y: 186, width: 48, height: 48 },
    ...slots.map((n) => ({ x: n.tc.x - 16, y: n.tc.y - 16, width: 32, height: 32 })),
    ...(caliper ? [{ x: caliper.center.x - 10, y: caliper.center.y - 10, width: 20, height: 20 }] : []),
  ];

  const labelBoxes = resolveTopoLabelCollisions(rawLabels, obstacles, {
    dirs: DIRECTIONS_8,
    maxSteps: 36,
    stepPx: 6,
    obstacleGap: 4,
    labelGap: 4,
  });

  return {
    pxPerTile,
    ringRadiusPx,
    ringRadiusTiles: ring.ringRadiusTiles,
    scaleBarPx,
    scaleBarTiles: SCALE_BAR_TILES,
    selfSlotIndex: ring.selfSlotIndex,
    activeTargetSlotIndex,
    activeIsRelic,
    activeIsAlly,
    activeIsDirectFrontChoke,
    straightLine,
    curvedPathD,
    sideChannelPathD,
    caliper,
    relicPrimaryRouteId,
    slots,
    relics,
    labelBoxes,
  };
}
