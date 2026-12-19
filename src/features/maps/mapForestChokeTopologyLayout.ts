/** 黑森林 1v1-4v4 树海与林间隘口 2D 拓扑图纯几何与 0 叠字避让引擎（零 React / 零 CORE / 零 ECO）。 */
import type { MapCalibrationState } from '../../domain/mapCalibrationSummary';
import { formatMapTiles1, resolveDualDistance } from '../../domain/mapMetricFormat';
import type { DistanceTier, MapMatchSize, MapPhysicalModel, MapPlayerRole, MapSpatialRouteId } from '../../domain/mapModelTypes';
import { getSpatialRoute } from '../../domain/mapSpatial';
import { clamp } from '../../domain/shared/formatNumbers';
import { allowedPrimaryRoutesFor } from './mapSpatialUi';
import {
  buildCenterRelicPoints,
  buildRingSlotLabels,
  detectLabelOverlaps,
  DIRECTIONS_8,
  findExtremeRelics,
  makeTopoLabel,
  projectRingTopology,
  quadPathD,
  quadPoint,
  quadTangent,
  rectAround,
  resolveTopoLabelCollisions,
  TOPO_HALF,
  TOPO_VIEWBOX_SIZE,
  type RingSlotBase,
  type TopoLabelBox,
  type TopoPoint,
  type TopoRect,
} from './mapTopologyShared';
import { resolveQuantileBand } from './mapWorkbenchFormat';

export { detectLabelOverlaps };

const SCALE_BAR_TILES = 20;
const CLEARING_RADIUS_BY_SIZE: Readonly<Record<MapMatchSize, number>> = { '1v1': 52, '2v2': 40, '3v3': 34, '4v4': 30 };

interface ForestCanopyDot {
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

/** 编译期确定性树海有机树冠圆阵（零随机漂移，避开中心与外缘框线）。 */
export const FOREST_CANOPY_DOTS: readonly ForestCanopyDot[] = Object.freeze(
  (
    [
      [38, 42, 20], [88, 34, 16], [146, 38, 22], [210, 32, 18], [274, 38, 22], [332, 34, 16], [382, 42, 20],
      [34, 102, 18], [386, 102, 18], [132, 112, 19], [288, 112, 19], [32, 168, 17], [388, 168, 17],
      [144, 168, 15], [276, 168, 15], [32, 252, 17], [388, 252, 17], [144, 252, 15], [276, 252, 15],
      [132, 308, 19], [288, 308, 19], [34, 318, 18], [386, 318, 18], [42, 374, 20], [104, 382, 18],
      [172, 376, 20], [248, 378, 17], [322, 372, 16], [378, 368, 18],
    ] as const
  ).map(([x, y, r]) => ({ x, y, r })),
);

interface ForestChokeSlotNode extends RingSlotBase {
  readonly roleChar: '我' | '敌' | '边' | '内';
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

function buildCaliper(p0: TopoPoint, ctrl: TopoPoint, p1: TopoPoint, t: number): ForestChokeCaliper {
  const center = quadPoint(p0, ctrl, p1, t);
  const tan = quadTangent(p0, ctrl, p1, t);
  const tLen = Math.hypot(tan.x, tan.y) || 1;
  const tx = tan.x / tLen;
  const ty = tan.y / tLen;
  const nx = -ty;
  const ny = tx;
  const p1Pt = { x: center.x + nx * 9, y: center.y + ny * 9 };
  const p2Pt = { x: center.x - nx * 9, y: center.y - ny * 9 };
  return {
    center,
    p1: p1Pt,
    p2: p2Pt,
    tick1a: { x: p1Pt.x - tx * 4, y: p1Pt.y - ty * 4 },
    tick1b: { x: p1Pt.x + tx * 4, y: p1Pt.y + ty * 4 },
    tick2a: { x: p2Pt.x - tx * 4, y: p2Pt.y - ty * 4 },
    tick2b: { x: p2Pt.x + tx * 4, y: p2Pt.y + ty * 4 },
  };
}

export function computeForestChokeTopologyLayout(input: ForestChokeTopologyInput): ForestChokeTopologyLayout {
  const { model, role, activeRouteId, seed, calibrationState } = input;
  const effectiveRole: MapPlayerRole = model.matchSize === '1v1' ? 'solo' : model.matchSize === '2v2' ? 'flank' : role;
  const allowedUiRoutes = new Set(allowedPrimaryRoutesFor(model.matchSize, effectiveRole, 'forest_choke'));
  const proj = projectRingTopology(model, role, activeRouteId, {
    endpointKind: 'choke_corridor',
    allowedRoutes: allowedUiRoutes,
    preserve1v1Angle: true,
  });
  const clearingRadiusPx = CLEARING_RADIUS_BY_SIZE[model.matchSize];
  const slots: ForestChokeSlotNode[] = proj.baseSlots.map((slot) => ({
    ...slot,
    roleChar: slot.role === 'solo' ? (slot.isSelf ? '我' : '敌') : slot.role === 'pocket' ? '内' : '边',
    clearingRadiusPx,
  }));

  const selfNode = slots[proj.ring.selfSlotIndex] ?? slots[0]!;
  const targetNode = proj.activeTargetSlotIndex !== null ? (slots[proj.activeTargetSlotIndex] ?? null) : null;
  const activeIsAlly = Boolean(targetNode && targetNode.team === 'self');
  const activeIsDirectFrontChoke = activeRouteId === 'solo_to_enemy_choke' || activeRouteId === 'flank_to_direct_enemy_choke';
  const relics = buildCenterRelicPoints(model.zones.center.relicCount, 24, 10);

  let straightLine: { readonly from: TopoPoint; readonly to: TopoPoint } | null = null;
  if (proj.activeIsRelic) {
    const ext = findExtremeRelics(selfNode.tc, relics);
    if (ext) straightLine = { from: selfNode.tc, to: ext.nearest };
  } else if (targetNode) {
    straightLine = { from: selfNode.tc, to: targetNode.tc };
  }

  const activeRoute = getSpatialRoute(model, activeRouteId, proj.ring.selfRole);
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
    const candPos = { x: mid.x + nx * 36, y: mid.y + ny * 36 };
    const candNeg = { x: mid.x - nx * 36, y: mid.y - ny * 36 };
    const dPos = Math.hypot(candPos.x - TOPO_HALF, candPos.y - TOPO_HALF);
    const dNeg = Math.hypot(candNeg.x - TOPO_HALF, candNeg.y - TOPO_HALF);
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
    const ctrl: TopoPoint = { x: clamp(mid.x + nx * h, 18, TOPO_VIEWBOX_SIZE - 18), y: clamp(mid.y + ny * h, 18, TOPO_VIEWBOX_SIZE - 34) };
    curvedPathD = quadPathD(from, ctrl, to);
    const peak = quadPoint(from, ctrl, to, 0.5);
    badgeAnchor = { x: peak.x + nx * 18, y: peak.y + ny * 18 };

    if (!proj.activeIsRelic && !activeIsAlly && cp) {
      if (activeIsDirectFrontChoke) {
        caliper = buildCaliper(from, ctrl, to, clamp(resolveQuantileBand(cp.chokePositionBias, seed, calibrationState).value, 0.35, 0.65));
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
    const badgeText = proj.activeIsRelic
      ? `近圣物 ${formatMapTiles1(w)} 格`
      : activeIsDirectFrontChoke && chokeWidth !== null
        ? `可走 ${formatMapTiles1(w)} · 隘口 ${formatMapTiles1(chokeWidth)} 格`
        : `可走 ${formatMapTiles1(w)} 格`;
    rawLabels.push(
      makeTopoLabel('route-badge', badgeText, badgeAnchor.x, badgeAnchor.y, 1, proj.activeIsRelic ? 'accent' : activeIsAlly ? 'link' : 'accent', {
        padX: 12,
        padY: 8,
        centered: true,
      }),
    );
  }
  rawLabels.push(...buildRingSlotLabels(slots, model.matchSize === '1v1'));

  const obstacles: TopoRect[] = [
    { x: 230, y: 392, width: 184, height: 24 },
    { x: 186, y: 186, width: 48, height: 48 },
    ...slots.map((n) => rectAround(n.tc, 16)),
    ...(caliper ? [rectAround(caliper.center, 10)] : []),
  ];

  return {
    pxPerTile: proj.pxPerTile,
    ringRadiusPx: proj.ringRadiusPx,
    ringRadiusTiles: proj.ring.ringRadiusTiles,
    scaleBarPx: SCALE_BAR_TILES * proj.pxPerTile,
    scaleBarTiles: SCALE_BAR_TILES,
    selfSlotIndex: proj.ring.selfSlotIndex,
    activeTargetSlotIndex: proj.activeTargetSlotIndex,
    activeIsRelic: proj.activeIsRelic,
    activeIsAlly,
    activeIsDirectFrontChoke,
    straightLine,
    curvedPathD,
    sideChannelPathD,
    caliper,
    relicPrimaryRouteId: proj.relicPrimaryRouteId,
    slots,
    relics,
    labelBoxes: resolveTopoLabelCollisions(rawLabels, obstacles, { dirs: DIRECTIONS_8, maxSteps: 36, stepPx: 6, obstacleGap: 4, labelGap: 4 }),
  };
}
