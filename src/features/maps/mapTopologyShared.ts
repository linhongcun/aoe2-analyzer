/** 地图 2D 拓扑布局引擎公共几何、环列投影与标签避让原语（零 React / 零 CORE）。 */
import { clamp } from '../../domain/shared/formatNumbers';
import type {
  MapMatchSize,
  MapPhysicalModel,
  MapPlayerRole,
  MapSpatialRouteId,
  RingTopologySlot,
} from '../../domain/mapModelTypes';
import { generateRingTopologySlots } from '../../domain/mapSpatial';

export const TOPO_VIEWBOX_SIZE = 420;
export const TOPO_HALF = TOPO_VIEWBOX_SIZE / 2;
export const TOPO_INNER_SPAN = TOPO_VIEWBOX_SIZE - 40;
export const TOPO_TWO_PI = Math.PI * 2;
export const DEFAULT_STANDARD_START_SUMMARY = '1 TC · 3 农 · 1 斥候';

export interface TopoPoint {
  readonly x: number;
  readonly y: number;
}

export interface TopoRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface TopoLabelBox extends TopoRect {
  readonly id: string;
  readonly text: string;
  readonly priority: number;
  readonly tone: 'surface' | 'link' | 'accent';
  readonly fontSize: number;
}

export interface LabelOverlap {
  readonly a: string;
  readonly b: string;
}

export const DIRECTIONS_4: readonly (readonly [number, number])[] = [[0, -1], [0, 1], [1, 0], [-1, 0]];
export const DIRECTIONS_8: readonly (readonly [number, number])[] = [...DIRECTIONS_4, [1, -1], [-1, -1], [1, 1], [-1, 1]];

export const normalizeTopoAngle = (rad: number): number => {
  const mod = ((rad % TOPO_TWO_PI) + TOPO_TWO_PI) % TOPO_TWO_PI;
  return Math.abs(mod) < 1e-12 || Math.abs(mod - TOPO_TWO_PI) < 1e-12 ? 0 : mod;
};

export const clampTopoPoint = (p: TopoPoint, margin = 28): TopoPoint => ({
  x: clamp(p.x, margin, TOPO_VIEWBOX_SIZE - margin),
  y: clamp(p.y, margin, TOPO_VIEWBOX_SIZE - margin),
});

export function clampInsideEllipse(p: TopoPoint, cx: number, cy: number, rx: number, ry: number, inset = 12): TopoPoint {
  const erx = Math.max(18, rx - inset);
  const ery = Math.max(18, ry - inset);
  const dx = (p.x - cx) / erx;
  const dy = (p.y - cy) / ery;
  const norm = Math.hypot(dx, dy);
  return norm <= 1 ? p : { x: cx + (dx / norm) * erx, y: cy + (dy / norm) * ery };
}

export const rectAround = (p: TopoPoint, halfW: number, halfH = halfW): TopoRect => ({
  x: p.x - halfW,
  y: p.y - halfH,
  width: halfW * 2,
  height: halfH * 2,
});

export const createUvAdder = (ux: number, uy: number, vx: number, vy: number) => (origin: TopoPoint, alongU: number, alongV: number): TopoPoint => ({
  x: origin.x + ux * alongU + vx * alongV,
  y: origin.y + uy * alongU + vy * alongV,
});

export function polarPoint(origin: TopoPoint, dirX: number, dirY: number, angleDeg: number, radiusPx: number): TopoPoint {
  const rad = (angleDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return { x: origin.x + (dirX * c - dirY * s) * radiusPx, y: origin.y + (dirX * s + dirY * c) * radiusPx };
}

export function trimSegment(from: TopoPoint, to: TopoPoint, startPad: number, endPad: number): { readonly from: TopoPoint; readonly to: TopoPoint } {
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

export const quadPoint = (p0: TopoPoint, c: TopoPoint, p1: TopoPoint, t: number): TopoPoint => {
  const u = 1 - t;
  return { x: u * u * p0.x + 2 * u * t * c.x + t * t * p1.x, y: u * u * p0.y + 2 * u * t * c.y + t * t * p1.y };
};

export const quadTangent = (p0: TopoPoint, c: TopoPoint, p1: TopoPoint, t: number): TopoPoint => {
  const u = 1 - t;
  return { x: 2 * u * (c.x - p0.x) + 2 * t * (p1.x - c.x), y: 2 * u * (c.y - p0.y) + 2 * t * (p1.y - c.y) };
};

export const quadPathD = (p0: TopoPoint, c: TopoPoint, p1: TopoPoint): string =>
  `M ${p0.x.toFixed(1)} ${p0.y.toFixed(1)} Q ${c.x.toFixed(1)} ${c.y.toFixed(1)} ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;

export function buildCenterRelicPoints(count: number, radius = 24, splitOuterAt?: number): TopoPoint[] {
  if (count <= 0) return [];
  if (count === 1) return [{ x: TOPO_HALF, y: TOPO_HALF }];
  if (splitOuterAt !== undefined && count > splitOuterAt) {
    const innerCount = 4;
    const outerCount = count - innerCount;
    return [
      ...Array.from({ length: innerCount }, (_, i) => {
        const ang = -Math.PI / 4 + (TOPO_TWO_PI * i) / innerCount;
        return { x: TOPO_HALF + 14 * Math.cos(ang), y: TOPO_HALF + 14 * Math.sin(ang) };
      }),
      ...Array.from({ length: outerCount }, (_, i) => {
        const ang = -Math.PI / 2 + (TOPO_TWO_PI * i) / outerCount;
        return { x: TOPO_HALF + 32 * Math.cos(ang), y: TOPO_HALF + 32 * Math.sin(ang) };
      }),
    ];
  }
  return [
    { x: TOPO_HALF, y: TOPO_HALF },
    ...Array.from({ length: count - 1 }, (_, i) => {
      const ang = -Math.PI / 2 + (TOPO_TWO_PI * i) / (count - 1);
      return { x: TOPO_HALF + radius * Math.cos(ang), y: TOPO_HALF + radius * Math.sin(ang) };
    }),
  ];
}

export function findExtremeRelics(origin: TopoPoint, relics: readonly TopoPoint[]): { nearest: TopoPoint; farthest: TopoPoint } | null {
  if (relics.length === 0) return null;
  let nearest = relics[0]!;
  let farthest = relics[0]!;
  let minDist = Infinity;
  let maxDist = -Infinity;
  for (const pt of relics) {
    const dist = Math.hypot(pt.x - origin.x, pt.y - origin.y);
    if (dist < minDist) { minDist = dist; nearest = pt; }
    if (dist > maxDist) { maxDist = dist; farthest = pt; }
  }
  return { nearest, farthest };
}

const RING_SLOT_STEM_LABELS: Readonly<Record<string, string | ((size: MapMatchSize) => string)>> = {
  solo_to_enemy: '敌·家',
  flank_to_direct_enemy: (s) => (s === '2v2' ? '敌·边' : '敌·对'),
  flank_to_cross_enemy: '敌·斜',
  flank_to_ally_flank: '友·边',
  flank_to_ally_pocket: '友·内',
  pocket_to_ally_same_flank: (s) => (s === '3v3' ? '友·近' : '友·同'),
  pocket_to_ally_opposite_flank: (s) => (s === '3v3' ? '友·远' : '友·异'),
  pocket_to_ally_pocket: '友·内',
  pocket_to_direct_enemy_pocket: '敌·内',
  pocket_to_same_enemy_flank: '敌·同',
  pocket_to_opposite_enemy_flank: '敌·异',
};

export function resolveRingSlotShortLabel(
  slot: RingTopologySlot,
  boundRouteId: MapSpatialRouteId | null,
  size: MapMatchSize,
  selfRole: MapPlayerRole,
): string {
  if (slot.role === 'solo') return slot.isSelf ? '我方' : '敌·家';
  if (slot.isSelf) return slot.role === 'pocket' ? '我·内' : '我·边';
  const stem = boundRouteId ? boundRouteId.replace(/_(?:wall|tc|choke)$/, '') : '';
  const entry = stem ? RING_SLOT_STEM_LABELS[stem] : undefined;
  if (entry) return typeof entry === 'function' ? entry(size) : entry;
  if (slot.team === 'self') return slot.role === 'pocket' ? '友·内' : '友·边';
  if (size === '4v4' && selfRole === 'pocket' && slot.role === 'pocket') return '敌·另';
  return slot.role === 'pocket' ? '敌·内' : '敌·边';
}

export interface RingSlotBase {
  readonly slotIndex: number;
  readonly team: 'self' | 'enemy';
  readonly role: MapPlayerRole;
  readonly isSelf: boolean;
  readonly isSelectedTarget: boolean;
  readonly boundRouteId: MapSpatialRouteId | null;
  readonly shortLabel: string;
  readonly svgAngleRad: number;
  readonly tc: TopoPoint;
}

export function projectRingTopology(
  model: MapPhysicalModel,
  role: MapPlayerRole,
  activeRouteId: MapSpatialRouteId,
  opts: {
    endpointKind: 'wall_or_gate' | 'tc_edge' | 'choke_corridor';
    allowedRoutes?: ReadonlySet<MapSpatialRouteId>;
    maxRingRadiusPx?: number;
    preserve1v1Angle?: boolean;
  },
) {
  const ring = generateRingTopologySlots(model, { selfRole: role });
  const pxPerTile = TOPO_INNER_SPAN / Math.max(1, model.topology.widthTiles);
  const rawRingPx = ring.ringRadiusTiles * pxPerTile;
  const ringRadiusPx = opts.maxRingRadiusPx !== undefined ? Math.min(opts.maxRingRadiusPx, rawRingPx) : rawRingPx;

  const slotToPrimaryRoute = new Map<number, MapSpatialRouteId>();
  const routeToSlot = new Map<MapSpatialRouteId, number>();
  let relicPrimaryRouteId: MapSpatialRouteId | null = null;
  for (const edge of ring.edges) {
    if (opts.allowedRoutes && !opts.allowedRoutes.has(edge.routeId)) continue;
    if (edge.endpointKind === opts.endpointKind && edge.toSlotIndex !== null && !slotToPrimaryRoute.has(edge.toSlotIndex)) {
      slotToPrimaryRoute.set(edge.toSlotIndex, edge.routeId);
      routeToSlot.set(edge.routeId, edge.toSlotIndex);
    } else if (edge.endpointKind === 'relic' && edge.routeId.endsWith('_nearest')) {
      relicPrimaryRouteId = edge.routeId;
    }
  }

  const activeIsRelic = activeRouteId === relicPrimaryRouteId || activeRouteId.includes('_relic_');
  const activeTargetSlotIndex = activeIsRelic ? null : (routeToSlot.get(activeRouteId) ?? null);

  const baseSlots: RingSlotBase[] = ring.slots.map((slot) => {
    const svgAngleRad = opts.preserve1v1Angle && model.matchSize === '1v1' ? slot.angleRad : normalizeTopoAngle(1.5 * Math.PI - slot.angleRad);
    const boundRouteId = slotToPrimaryRoute.get(slot.slotIndex) ?? null;
    return {
      slotIndex: slot.slotIndex,
      team: slot.team,
      role: slot.role,
      isSelf: slot.isSelf,
      isSelectedTarget: activeTargetSlotIndex === slot.slotIndex,
      boundRouteId,
      shortLabel: resolveRingSlotShortLabel(slot, boundRouteId, model.matchSize, ring.selfRole),
      svgAngleRad,
      tc: { x: TOPO_HALF + ringRadiusPx * Math.cos(svgAngleRad), y: TOPO_HALF + ringRadiusPx * Math.sin(svgAngleRad) },
    };
  });

  return { ring, pxPerTile, ringRadiusPx, routeToSlot, relicPrimaryRouteId, activeIsRelic, activeTargetSlotIndex, baseSlots };
}

export function buildRingSlotLabels(slots: readonly RingSlotBase[], is1v1TopOffset = false): TopoLabelBox[] {
  return slots.map((node) =>
    makeTopoLabel(
      `slot-${node.slotIndex}`,
      node.shortLabel,
      is1v1TopOffset ? node.tc.x : node.tc.x + Math.cos(node.svgAngleRad) * 30,
      is1v1TopOffset ? node.tc.y - 34 : node.tc.y + Math.sin(node.svgAngleRad) * 30,
      node.isSelf || node.isSelectedTarget ? 2 : 3,
      node.isSelf ? 'accent' : node.isSelectedTarget ? 'link' : 'surface',
      { padX: 12, padY: 8, centered: true },
    ),
  );
}

export function estimateLabelWidth(text: string, fontSize: number, padding = 14): number {
  let width = 0;
  for (const ch of text) width += /[\u3000-\u9fff\uff00-\uffef]/.test(ch) ? fontSize * 1.04 : fontSize * 0.62;
  return Math.ceil(width) + padding;
}

export function boxesOverlap(a: TopoRect, b: TopoRect, minGap: number): boolean {
  return !(a.x + a.width + minGap <= b.x || b.x + b.width + minGap <= a.x || a.y + a.height + minGap <= b.y || b.y + b.height + minGap <= a.y);
}

export function detectLabelOverlaps(boxes: readonly TopoLabelBox[], minGap = 0): LabelOverlap[] {
  const overlaps: LabelOverlap[] = [];
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      if (boxesOverlap(boxes[i]!, boxes[j]!, minGap)) overlaps.push({ a: boxes[i]!.id, b: boxes[j]!.id });
    }
  }
  return overlaps;
}

export function clampLabelBox(box: TopoLabelBox, bounds: { minX: number; maxX: number; minY: number; maxY: number }): TopoLabelBox {
  return {
    ...box,
    x: clamp(box.x, bounds.minX, bounds.maxX - box.width),
    y: clamp(box.y, bounds.minY, bounds.maxY - box.height),
  };
}

export function makeTopoLabel(
  id: string,
  text: string,
  x: number,
  y: number,
  priority: number,
  tone: TopoLabelBox['tone'] = 'surface',
  opts: { fontSize?: number; padX?: number; padY?: number; centered?: boolean } = {},
): TopoLabelBox {
  const fontSize = opts.fontSize ?? 12;
  const width = estimateLabelWidth(text, fontSize, opts.padX ?? 14);
  const height = fontSize + (opts.padY ?? 10);
  return { id, text, x: opts.centered ? x - width / 2 : x, y: opts.centered ? y - height / 2 : y, width, height, priority, tone, fontSize };
}

export function resolveTopoLabelCollisions(
  rawBoxes: readonly TopoLabelBox[],
  obstacles: readonly TopoRect[] = [],
  opts: { dirs?: readonly (readonly [number, number])[]; maxSteps?: number; stepPx?: number; obstacleGap?: number; labelGap?: number } = {},
): TopoLabelBox[] {
  const bounds = { minX: 6, maxX: TOPO_VIEWBOX_SIZE - 6, minY: 6, maxY: TOPO_VIEWBOX_SIZE - 6 };
  const dirs = opts.dirs ?? DIRECTIONS_8;
  const maxSteps = opts.maxSteps ?? 30;
  const stepPx = opts.stepPx ?? 6;
  const obsGap = opts.obstacleGap ?? 4;
  const lblGap = opts.labelGap ?? 4;
  const ordered = [...rawBoxes].sort((a, b) => a.priority - b.priority);
  const placed: TopoLabelBox[] = [];
  const collides = (box: TopoLabelBox) => obstacles.some((obs) => boxesOverlap(box, obs, obsGap)) || placed.some((other) => boxesOverlap(box, other, lblGap));

  for (const item of ordered) {
    const initial = clampLabelBox(item, bounds);
    if (!collides(initial)) { placed.push(initial); continue; }
    let resolved = initial;
    let found = false;
    for (let step = 1; step <= maxSteps && !found; step += 1) {
      const delta = step * stepPx;
      for (const [dx, dy] of dirs) {
        const candidate = clampLabelBox({ ...initial, x: initial.x + dx * delta, y: initial.y + dy * delta }, bounds);
        if (!collides(candidate)) { resolved = candidate; found = true; break; }
      }
    }
    placed.push(resolved);
  }
  return placed;
}
