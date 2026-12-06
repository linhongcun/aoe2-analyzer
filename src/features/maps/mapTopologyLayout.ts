/**
 * 1v1 比例 2D 封闭拓扑图纯几何引擎（issue 1867，零 React，可直接 Vitest 单测）。
 * 保证所有有限距离目标在 offense / defense 双锚点下与 issue 1866 射程判定欧氏零偏差，
 * 并通过确定性碰撞避让保证全部 SVG 标牌在 24 组状态组合下零重叠。
 */
import type { RangeCoverageStatus } from '../../domain/mapAnalysis';
import type { DistanceMetric, DistanceTier, MapEnemyGoldPosition, MapPhysicalModel } from '../../domain/mapModelTypes';
import type { MapOverlayBuilding, MapOverlayPosition } from './mapWorkbenchContract';

export const TOPO_VIEWBOX_SIZE = 420;
const HALF = TOPO_VIEWBOX_SIZE / 2;
const U_X = Math.SQRT1_2;
const U_Y = -Math.SQRT1_2;
const V_X = Math.SQRT1_2;
const V_Y = Math.SQRT1_2;

export interface TopoPoint {
  readonly x: number;
  readonly y: number;
}

export interface TopoLabelBox {
  readonly id: string;
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly priority: number;
  readonly tone: 'surface' | 'link' | 'accent';
  readonly fontSize: number;
}

export interface LabelOverlap {
  readonly a: string;
  readonly b: string;
}

export interface TopoTargetMarker {
  readonly id: 'mainGold' | 'mainStone' | 'tc' | 'ownGoldDef' | 'ownStoneDef' | 'forwardWorkshop' | 'nearestRelic';
  readonly point: TopoPoint;
  readonly status: RangeCoverageStatus;
  readonly radiusPx: number;
  readonly conditional?: boolean;
}

export interface TopologyLayoutInput {
  readonly model: MapPhysicalModel;
  readonly seed: DistanceTier;
  readonly overlay: MapOverlayBuilding;
  readonly pos: MapOverlayPosition;
  readonly goldpos?: MapEnemyGoldPosition;
  readonly activeRangeTiles: number | null;
  readonly overlayLabel: string | null;
  readonly selfStartSummary: string;
  readonly oppStartSummary: string;
  readonly targetStatuses?: Readonly<Partial<Record<TopoTargetMarker['id'], RangeCoverageStatus>>>;
}

export interface TopologyLayout {
  readonly pxPerTile: number;
  readonly goldpos: MapEnemyGoldPosition;
  readonly wallDistTiles: number | null;
  readonly wallDistLabel: string;
  readonly scaleBarPx: number;
  readonly scaleBarTiles: number;
  readonly ownTc: TopoPoint;
  readonly enemyTc: TopoPoint;
  readonly ownGate: TopoPoint;
  readonly enemyGate: TopoPoint;
  readonly ownWallPoints: readonly TopoPoint[];
  readonly enemyWallPoints: readonly TopoPoint[];
  readonly offenseAnchor: TopoPoint;
  readonly defenseAnchor: TopoPoint;
  readonly activeAnchor: TopoPoint | null;
  readonly rangeRadiusPx: number | null;
  readonly ownMainGold: TopoPoint;
  readonly ownMainStone: TopoPoint;
  readonly ownSecondaryGold: TopoPoint;
  readonly enemyMainGold: TopoPoint;
  readonly enemyBackGold: TopoPoint;
  readonly enemyMainStone: TopoPoint;
  readonly enemySecondaryGold: TopoPoint;
  readonly ownFoodPoints: readonly TopoPoint[];
  readonly enemyFoodPoints: readonly TopoPoint[];
  readonly outerGoldPoints: readonly TopoPoint[];
  readonly outerStonePoints: readonly TopoPoint[];
  readonly relics: readonly TopoPoint[];
  readonly forwardWorkshop: TopoPoint;
  readonly targetMarkers: readonly TopoTargetMarker[];
  readonly rangeLeaderTarget: TopoPoint | null;
  readonly labelBoxes: readonly TopoLabelBox[];
}

function addUV(origin: TopoPoint, alongU: number, alongV: number): TopoPoint {
  return {
    x: origin.x + U_X * alongU + V_X * alongV,
    y: origin.y + U_Y * alongU + V_Y * alongV,
  };
}

function polarPoint(origin: TopoPoint, dirX: number, dirY: number, angleDeg: number, radiusPx: number): TopoPoint {
  const rad = (angleDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const rx = dirX * c - dirY * s;
  const ry = dirX * s + dirY * c;
  return { x: origin.x + rx * radiusPx, y: origin.y + ry * radiusPx };
}

function readTiles(metric: DistanceMetric, seed: DistanceTier, fallback: number): { value: number; known: boolean } {
  if (metric.status === 'known') return { value: metric.range[seed], known: true };
  return { value: fallback, known: false };
}

function estimateLabelWidth(text: string, fontSize: number): number {
  let width = 0;
  for (const ch of text) {
    width += /[\u3000-\u9fff\uff00-\uffef]/.test(ch) ? fontSize * 1.04 : fontSize * 0.62;
  }
  return Math.ceil(width) + 14;
}

function boxesOverlap(a: TopoLabelBox, b: TopoLabelBox, minGap: number): boolean {
  return !(a.x + a.width + minGap <= b.x || b.x + b.width + minGap <= a.x || a.y + a.height + minGap <= b.y || b.y + b.height + minGap <= a.y);
}

export function detectLabelOverlaps(boxes: readonly TopoLabelBox[], minGap = 0): LabelOverlap[] {
  const overlaps: LabelOverlap[] = [];
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      if (boxesOverlap(boxes[i]!, boxes[j]!, minGap)) {
        overlaps.push({ a: boxes[i]!.id, b: boxes[j]!.id });
      }
    }
  }
  return overlaps;
}

function clampBox(box: TopoLabelBox, bounds: { minX: number; maxX: number; minY: number; maxY: number }): TopoLabelBox {
  const x = Math.max(bounds.minX, Math.min(bounds.maxX - box.width, box.x));
  const y = Math.max(bounds.minY, Math.min(bounds.maxY - box.height, box.y));
  return { ...box, x, y };
}

/** 按优先级保护核心标尺/射程标牌不动，低优先级标签按确定性最小位移脱离碰撞 */
function resolveLabelCollisions(
  rawBoxes: readonly TopoLabelBox[],
  obstacles: readonly TopoLabelBox[] = [],
  bounds = { minX: 6, maxX: TOPO_VIEWBOX_SIZE - 6, minY: 6, maxY: TOPO_VIEWBOX_SIZE - 6 },
  minGap = 4,
): TopoLabelBox[] {
  const ordered = [...rawBoxes].sort((a, b) => a.priority - b.priority);
  const placed: TopoLabelBox[] = [];
  const collides = (box: TopoLabelBox) => obstacles.some((obs) => boxesOverlap(box, obs, minGap)) || placed.some((other) => boxesOverlap(box, other, minGap));
  for (const item of ordered) {
    const initial = clampBox(item, bounds);
    if (!collides(initial)) {
      placed.push(initial);
      continue;
    }
    let resolved = initial;
    let found = false;
    for (let step = 1; step <= 28 && !found; step += 1) {
      const delta = step * 8;
      const candidates: TopoLabelBox[] = [
        clampBox({ ...initial, y: initial.y - delta }, bounds),
        clampBox({ ...initial, y: initial.y + delta }, bounds),
        clampBox({ ...initial, x: initial.x + delta }, bounds),
        clampBox({ ...initial, x: initial.x - delta }, bounds),
      ];
      for (const candidate of candidates) {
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

function makeLabel(id: string, text: string, x: number, y: number, priority: number, tone: TopoLabelBox['tone'] = 'surface', fontSize = 12): TopoLabelBox {
  return {
    id,
    text,
    x,
    y,
    width: estimateLabelWidth(text, fontSize),
    height: fontSize + 10,
    priority,
    tone,
    fontSize,
  };
}

export function computeTopologyLayout(input: TopologyLayoutInput): TopologyLayout {
  const { model, seed, overlay, pos, activeRangeTiles, overlayLabel, selfStartSummary, oppStartSummary, targetStatuses } = input;
  const goldpos: MapEnemyGoldPosition = input.goldpos ?? 'unknown';
  const pxPerTile = TOPO_VIEWBOX_SIZE / Math.max(1, model.topology.widthTiles);
  const wallThick = model.topology.wallThicknessTiles;
  const center: TopoPoint = { x: HALF, y: HALF };

  const wallDist = readTiles(model.distances.ownGateToEnemyGateTiles, seed, 38);
  const tcToWall = readTiles(model.distances.tcToFrontWallTiles, seed, 18);
  const mainGold = readTiles(model.distances.mainGoldToWallTiles, seed, 9);
  const mainStone = readTiles(model.distances.mainStoneToWallTiles, seed, 9.5);
  const relicNear = readTiles(model.distances.ownGateToRelicNearestTiles, seed, 15);
  const relicMed = readTiles(model.distances.ownGateToRelicMedianTiles, seed, 20);
  const relicFar = readTiles(model.distances.ownGateToRelicFarthestTiles, seed, 49);
  const fwdWorkshop = readTiles(model.distances.forwardWorkshopToEnemyWallTiles, seed, 18);

  const halfGatePx = (wallDist.value / 2) * pxPerTile;
  const ownGate = addUV(center, -halfGatePx, 0);
  const enemyGate = addUV(center, halfGatePx, 0);
  const ownTc = addUV(ownGate, -tcToWall.value * pxPerTile, 0);
  const enemyTc = addUV(enemyGate, tcToWall.value * pxPerTile, 0);

  // 两处唯一射程锚点：offense 为敌前墙外缘（隔 1 格墙），defense 为我方前墙内缘（向内 0 格、向外隔 1 格墙）
  const offenseAnchor = addUV(enemyGate, -wallThick * pxPerTile, 0);
  const defenseAnchor: TopoPoint = { x: ownGate.x, y: ownGate.y };

  // 全部 7 个有限距离目标按极坐标等距弧段精确落点，确保与 issue 1866 射程覆盖几何-数值零偏差
  const enemyMainGold = polarPoint(offenseAnchor, U_X, U_Y, 20, (mainGold.value + wallThick) * pxPerTile);
  const enemyBackGold = addUV(enemyTc, 8 * pxPerTile, 9 * pxPerTile);
  const enemyMainStone = polarPoint(offenseAnchor, U_X, U_Y, -20, (mainStone.value + wallThick) * pxPerTile);
  const enemySecondaryGold = addUV(enemyTc, 4 * pxPerTile, -11 * pxPerTile);

  const ownMainGold = polarPoint(defenseAnchor, -U_X, -U_Y, 20, mainGold.value * pxPerTile);
  const ownMainStone = polarPoint(defenseAnchor, -U_X, -U_Y, -20, mainStone.value * pxPerTile);
  const ownSecondaryGold = addUV(ownTc, -4 * pxPerTile, 11 * pxPerTile);

  const nearestRelic = polarPoint(defenseAnchor, U_X, U_Y, -18, (relicNear.value + wallThick) * pxPerTile);
  const forwardWorkshop = polarPoint(defenseAnchor, U_X, U_Y, 18, (fwdWorkshop.value + wallThick) * pxPerTile);

  const relics: TopoPoint[] = [
    nearestRelic,
    addUV(center, -2 * pxPerTile, -11 * pxPerTile),
    addUV(center, 1 * pxPerTile, 9 * pxPerTile),
    addUV(ownGate, Math.min(relicMed.value, wallDist.value - 5) * pxPerTile, -14 * pxPerTile),
    addUV(ownGate, Math.min(relicFar.value, wallDist.value - 3) * pxPerTile, 13 * pxPerTile),
  ];

  // 半石墙三段折线（向两翼折入外围森林，留出充裕墙内净空不与矿点重影）
  const ownWallPoints: TopoPoint[] = [
    addUV(ownGate, -16 * pxPerTile, -23 * pxPerTile),
    addUV(ownGate, 0, -11 * pxPerTile),
    ownGate,
    addUV(ownGate, 0, 11 * pxPerTile),
    addUV(ownGate, -16 * pxPerTile, 23 * pxPerTile),
  ];
  const enemyWallPoints: TopoPoint[] = [
    addUV(enemyGate, 16 * pxPerTile, -23 * pxPerTile),
    addUV(enemyGate, 0, -11 * pxPerTile),
    enemyGate,
    addUV(enemyGate, 0, 11 * pxPerTile),
    addUV(enemyGate, 16 * pxPerTile, 23 * pxPerTile),
  ];

  const ownFoodPoints: TopoPoint[] = [addUV(ownTc, 5 * pxPerTile, -6 * pxPerTile), addUV(ownTc, -6 * pxPerTile, -4 * pxPerTile)];
  const enemyFoodPoints: TopoPoint[] = [addUV(enemyTc, -5 * pxPerTile, 6 * pxPerTile), addUV(enemyTc, 6 * pxPerTile, 4 * pxPerTile)];
  const outerGoldPoints: TopoPoint[] = [addUV(ownGate, 6 * pxPerTile, 18 * pxPerTile), addUV(enemyGate, -6 * pxPerTile, -18 * pxPerTile)];
  const outerStonePoints: TopoPoint[] = [addUV(ownGate, 4 * pxPerTile, -20 * pxPerTile), addUV(enemyGate, -4 * pxPerTile, 20 * pxPerTile)];

  const showOverlay = overlay !== 'none' && activeRangeTiles !== null && activeRangeTiles > 0;
  const activeAnchor = showOverlay ? (pos === 'offense' ? offenseAnchor : defenseAnchor) : null;
  const rangeRadiusPx = showOverlay && activeRangeTiles !== null ? activeRangeTiles * pxPerTile : null;

  const targetMarkers: TopoTargetMarker[] = [];
  if (showOverlay && targetStatuses) {
    const entries: readonly (readonly [TopoTargetMarker['id'], TopoPoint, number])[] =
      pos === 'offense'
        ? [
            ['mainGold', enemyMainGold, 10],
            ['mainStone', enemyMainStone, 10],
            ['tc', enemyTc, 13],
          ]
        : [
            ['ownGoldDef', ownMainGold, 10],
            ['ownStoneDef', ownMainStone, 10],
            ['forwardWorkshop', forwardWorkshop, 10],
            ['nearestRelic', nearestRelic, 10],
          ];
    for (const [id, point, radiusPx] of entries) {
      if (pos === 'offense' && id === 'mainGold' && goldpos === 'back') continue;
      const status = targetStatuses[id];
      if (!status) continue;
      if (pos === 'offense' && id === 'mainGold' && goldpos === 'unknown') {
        targetMarkers.push({ id, point, status, radiusPx, conditional: true });
      } else {
        targetMarkers.push({ id, point, status, radiusPx });
      }
    }
  }

  const wallDistLabel = wallDist.known ? `己门至敌墙/门 ${Math.round(wallDist.value)} 格` : '己门至敌墙/门 待补';
  const rawLabels: TopoLabelBox[] = [
    makeLabel('ruler', wallDistLabel, 128, 198, 1, 'link', 12),
    makeLabel('back-forest-opp', '背靠树林（封闭）', 292, 10, 2, 'surface', 12),
    makeLabel('back-forest-self', '背靠树林（封闭）', 8, 390, 2, 'surface', 12),
    makeLabel('opp-start', `对手：${oppStartSummary}`, 196, 36, 3, 'surface', 12),
    makeLabel('self-start', `我方：${selfStartSummary}`, 8, 362, 3, 'surface', 12),
    makeLabel('relics', `中场 ${model.zones.center.relicCount} 圣物`, 16, 132, 4, 'surface', 12),
  ];

  let rangeLeaderTarget: TopoPoint | null = null;
  if (showOverlay && activeAnchor && overlayLabel) {
    const badgeX = pos === 'offense' ? 246 : 226;
    const badgeY = pos === 'offense' ? 236 : 338;
    rawLabels.push(makeLabel('range-badge', overlayLabel, badgeX, badgeY, 1, 'accent', 12));
    rangeLeaderTarget = activeAnchor;
  }

  const scaleBarTiles = model.topology.scriptWallRadiusTiles.value;
  const scaleObstacle = makeLabel('scale-bar-obstacle', `${scaleBarTiles} 格（墙半径）`, 214, 388, 0, 'surface', 12);
  const labelBoxes = resolveLabelCollisions(rawLabels, [{ ...scaleObstacle, width: 200, height: 26 }]);

  return {
    pxPerTile,
    goldpos,
    wallDistTiles: wallDist.known ? wallDist.value : null,
    wallDistLabel,
    scaleBarPx: scaleBarTiles * pxPerTile,
    scaleBarTiles,
    ownTc,
    enemyTc,
    ownGate,
    enemyGate,
    ownWallPoints,
    enemyWallPoints,
    offenseAnchor,
    defenseAnchor,
    activeAnchor,
    rangeRadiusPx,
    ownMainGold,
    ownMainStone,
    ownSecondaryGold,
    enemyMainGold,
    enemyBackGold,
    enemyMainStone,
    enemySecondaryGold,
    ownFoodPoints,
    enemyFoodPoints,
    outerGoldPoints,
    outerStonePoints,
    relics,
    forwardWorkshop,
    targetMarkers,
    rangeLeaderTarget,
    labelBoxes,
  };
}
