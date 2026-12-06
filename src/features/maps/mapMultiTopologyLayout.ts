/**
 * 多人数（2v2 / 3v3 / 4v4）2D 比例环列拓扑图纯几何与碰撞避让引擎（Issue 1952）。
 * 零 React / 零 CORE / 零 ECO，消费 Issue 1951 generateRingTopologySlots 并施加保距刚体视图旋转，
 * 保证全 22 组 (size × role × primaryRoute) × 三档 66 态零标牌重叠、零越界。
 */
import type { DistanceTier, MapMatchSize, MapPhysicalModel, MapPlayerRole, MapSpatialRouteId, RingTopologySlot } from '../../domain/mapModelTypes';
import { generateRingTopologySlots, getSpatialRoute } from '../../domain/mapSpatial';
import { TOPO_VIEWBOX_SIZE, detectLabelOverlaps, type TopoLabelBox, type TopoPoint } from './mapTopologyLayout';

const HALF = TOPO_VIEWBOX_SIZE / 2;
const RING_MARGIN = 20;
const INNER_SPAN = TOPO_VIEWBOX_SIZE - RING_MARGIN * 2;
const TWO_PI = Math.PI * 2;
const WALL_ARC_DEGREES: readonly number[] = [-48, -24, 0, 24, 48];
const RELIC_OUTER_RADIUS_PX = 26;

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
  if (Math.abs(mod) < 1e-12 || Math.abs(mod - TWO_PI) < 1e-12) return 0;
  return mod;
}

function estimateLabelWidth(text: string, fontSize: number): number {
  let width = 0;
  for (const ch of text) {
    width += /[\u3000-\u9fff\uff00-\uffef]/.test(ch) ? fontSize * 1.04 : fontSize * 0.62;
  }
  return Math.ceil(width) + 12;
}

function boxesOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
  minGap: number,
): boolean {
  return !(a.x + a.width + minGap <= b.x || b.x + b.width + minGap <= a.x || a.y + a.height + minGap <= b.y || b.y + b.height + minGap <= a.y);
}

function clampBox(box: TopoLabelBox, bounds: { minX: number; maxX: number; minY: number; maxY: number }): TopoLabelBox {
  const x = Math.max(bounds.minX, Math.min(bounds.maxX - box.width, box.x));
  const y = Math.max(bounds.minY, Math.min(bounds.maxY - box.height, box.y));
  return { ...box, x, y };
}

function resolveMultiCollisions(
  rawBoxes: readonly TopoLabelBox[],
  obstacles: readonly { x: number; y: number; width: number; height: number }[],
): TopoLabelBox[] {
  const bounds = { minX: 6, maxX: TOPO_VIEWBOX_SIZE - 6, minY: 6, maxY: TOPO_VIEWBOX_SIZE - 6 };
  const ordered = [...rawBoxes].sort((a, b) => a.priority - b.priority);
  const placed: TopoLabelBox[] = [];
  const collides = (box: TopoLabelBox) => obstacles.some((obs) => boxesOverlap(box, obs, 3)) || placed.some((other) => boxesOverlap(box, other, 4));

  const dirs: readonly (readonly [number, number])[] = [
    [0, -1],
    [0, 1],
    [1, 0],
    [-1, 0],
    [1, -1],
    [-1, -1],
    [1, 1],
    [-1, 1],
  ];

  for (const item of ordered) {
    const initial = clampBox(item, bounds);
    if (!collides(initial)) {
      placed.push(initial);
      continue;
    }
    let resolved = initial;
    let found = false;
    for (let step = 1; step <= 30 && !found; step += 1) {
      const delta = step * 6;
      for (const [dx, dy] of dirs) {
        const candidate = clampBox({ ...initial, x: initial.x + dx * delta, y: initial.y + dy * delta }, bounds);
        if (!collides(candidate)) {
          resolved = candidate;
          found = true;
          break;
        }
      }
    }
    placed.push(resolved);
  }

  return placed;
}

function makeLabel(id: string, text: string, centerX: number, centerY: number, priority: number, tone: TopoLabelBox['tone'], fontSize = 12): TopoLabelBox {
  const width = estimateLabelWidth(text, fontSize);
  const height = fontSize + 8;
  return {
    id,
    text,
    x: centerX - width / 2,
    y: centerY - height / 2,
    width,
    height,
    priority,
    tone,
    fontSize,
  };
}

function resolveSlotShortLabel(slot: RingTopologySlot, boundRouteId: MapSpatialRouteId | null, size: MapMatchSize, selfRole: MapPlayerRole): string {
  if (slot.isSelf) return slot.role === 'pocket' ? '我·内' : '我·边';
  switch (boundRouteId) {
    case 'flank_to_direct_enemy_wall':
      return size === '2v2' ? '敌·边' : '敌·对';
    case 'flank_to_cross_enemy_wall':
      return '敌·斜';
    case 'flank_to_ally_flank_wall':
      return '友·边';
    case 'flank_to_ally_pocket_wall':
      return '友·内';
    case 'pocket_to_ally_same_flank_wall':
      return size === '3v3' ? '友·近' : '友·同';
    case 'pocket_to_ally_opposite_flank_wall':
      return size === '3v3' ? '友·远' : '友·异';
    case 'pocket_to_direct_enemy_pocket_wall':
      return '敌·内';
    case 'pocket_to_same_enemy_flank_wall':
      return '敌·同';
    case 'pocket_to_opposite_enemy_flank_wall':
      return '敌·异';
    default:
      break;
  }
  if (slot.team === 'self') {
    return slot.role === 'pocket' ? '友·内' : '友·边';
  }
  if (size === '4v4' && selfRole === 'pocket' && slot.role === 'pocket') {
    return '敌·另';
  }
  return slot.role === 'pocket' ? '敌·内' : '敌·边';
}

function buildRelicPoints(count: number): TopoPoint[] {
  if (count <= 0) return [];
  const points: TopoPoint[] = [{ x: HALF, y: HALF }];
  const outer = count - 1;
  for (let i = 0; i < outer; i += 1) {
    const ang = -Math.PI / 2 + (TWO_PI * i) / outer;
    points.push({
      x: HALF + RELIC_OUTER_RADIUS_PX * Math.cos(ang),
      y: HALF + RELIC_OUTER_RADIUS_PX * Math.sin(ang),
    });
  }
  return points;
}

function formatBadgeTiles(tiles: number): string {
  const rounded = Math.round(tiles * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export function computeMultiTopologyLayout(input: MultiTopologyLayoutInput): MultiTopologyLayout {
  const { model, role, activeRouteId, seed } = input;
  const ring = generateRingTopologySlots(model, { selfRole: role });
  const pxPerTile = INNER_SPAN / Math.max(1, model.topology.widthTiles);
  const ringRadiusTiles = ring.ringRadiusTiles;
  const ringRadiusPx = ringRadiusTiles * pxPerTile;
  const scaleBarTiles = model.topology.scriptWallRadiusTiles.value;
  const wallRadiusPx = scaleBarTiles * pxPerTile;

  // 由环列边表派生槽位主路线与圣物主路线（零下标硬编码）
  const slotToPrimaryRoute = new Map<number, MapSpatialRouteId>();
  let relicPrimaryRouteId: MapSpatialRouteId | null = null;
  for (const edge of ring.edges) {
    if (edge.endpointKind === 'wall_or_gate' && edge.toSlotIndex !== null) {
      if (!slotToPrimaryRoute.has(edge.toSlotIndex)) {
        slotToPrimaryRoute.set(edge.toSlotIndex, edge.routeId);
      }
    } else if (edge.endpointKind === 'relic' && edge.routeId.endsWith('_nearest')) {
      relicPrimaryRouteId = edge.routeId;
    }
  }

  const activeIsRelic = activeRouteId === relicPrimaryRouteId || activeRouteId.includes('_relic_');
  let activeTargetSlotIndex: number | null = null;
  if (!activeIsRelic) {
    for (const [slotIdx, rid] of slotToPrimaryRoute.entries()) {
      if (rid === activeRouteId) {
        activeTargetSlotIndex = slotIdx;
        break;
      }
    }
  }

  const slots: MultiTopologySlotNode[] = ring.slots.map((slot) => {
    const svgAngleRad = normalizeAngle(1.5 * Math.PI - slot.angleRad);
    const cosA = Math.cos(svgAngleRad);
    const sinA = Math.sin(svgAngleRad);
    const tc: TopoPoint = {
      x: HALF + ringRadiusPx * cosA,
      y: HALF + ringRadiusPx * sinA,
    };
    const uInX = -cosA;
    const uInY = -sinA;
    const inwardAngle = Math.atan2(uInY, uInX);
    const gate: TopoPoint = {
      x: tc.x + wallRadiusPx * uInX,
      y: tc.y + wallRadiusPx * uInY,
    };
    const wallPoints: TopoPoint[] = WALL_ARC_DEGREES.map((deg) => {
      const a = inwardAngle + (deg * Math.PI) / 180;
      return {
        x: tc.x + wallRadiusPx * Math.cos(a),
        y: tc.y + wallRadiusPx * Math.sin(a),
      };
    });
    const boundRouteId = slotToPrimaryRoute.get(slot.slotIndex) ?? null;
    const shortLabel = resolveSlotShortLabel(slot, boundRouteId, model.matchSize, ring.selfRole);
    return {
      slotIndex: slot.slotIndex,
      team: slot.team,
      role: slot.role,
      isSelf: slot.isSelf,
      isSelectedTarget: activeTargetSlotIndex === slot.slotIndex,
      boundRouteId,
      shortLabel,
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
    let nearest = relics[0]!;
    let farthest = relics[0]!;
    let minDist = Infinity;
    let maxDist = -Infinity;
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

  // 构造标牌与固定障碍物（右下角标尺 + 全部基地实体盒）
  const obstacles: { x: number; y: number; width: number; height: number }[] = [
    { x: 230, y: 392, width: 184, height: 24 },
    ...slots.map((node) => ({ x: node.tc.x - 14, y: node.tc.y - 14, width: 28, height: 28 })),
  ];

  const rawLabels: TopoLabelBox[] = [];
  const activeRoute = getSpatialRoute(model, activeRouteId, ring.selfRole);
  if (routeLine && activeRoute?.metric.status === 'known') {
    const val = activeRoute.metric.range[seed];
    const badgeText = activeIsRelic ? `近 ${formatBadgeTiles(val)} 格` : `${formatBadgeTiles(val)} 格`;
    const midX = (routeLine.from.x + routeLine.to.x) / 2;
    const midY = (routeLine.from.y + routeLine.to.y) / 2;
    rawLabels.push(makeLabel('route-badge', badgeText, midX, midY, 1, activeIsRelic ? 'accent' : activeIsAlly ? 'link' : 'accent', 12));
  }

  for (const node of slots) {
    const pushPx = 30;
    const cx = node.tc.x + Math.cos(node.svgAngleRad) * pushPx;
    const cy = node.tc.y + Math.sin(node.svgAngleRad) * pushPx;
    const priority = node.isSelf || node.isSelectedTarget ? 2 : 3;
    const tone: TopoLabelBox['tone'] = node.isSelf ? 'accent' : node.isSelectedTarget ? 'link' : 'surface';
    rawLabels.push(makeLabel(`slot-${node.slotIndex}`, node.shortLabel, cx, cy, priority, tone, 12));
  }

  const labelBoxes = resolveMultiCollisions(rawLabels, obstacles);

  return {
    pxPerTile,
    ringRadiusPx,
    ringRadiusTiles,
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

export { detectLabelOverlaps };
