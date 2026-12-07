/** 1v1 比例 2D 封闭拓扑图纯几何引擎（issue 1867，零 React）。 */
import type { RangeCoverageStatus } from '../../domain/mapAnalysis';
import type { DistanceMetric, DistanceTier, MapEnemyGoldPosition, MapPhysicalModel } from '../../domain/mapModelTypes';
import {
  detectLabelOverlaps,
  DIRECTIONS_4,
  makeTopoLabel,
  resolveTopoLabelCollisions,
  TOPO_VIEWBOX_SIZE,
  type LabelOverlap,
  type TopoLabelBox,
  type TopoPoint,
} from './mapTopologyShared';
import type { MapOverlayBuilding, MapOverlayPosition } from './mapWorkbenchContract';

export { detectLabelOverlaps, TOPO_VIEWBOX_SIZE, type LabelOverlap, type TopoLabelBox, type TopoPoint };

const HALF = TOPO_VIEWBOX_SIZE / 2;
const U_X = Math.SQRT1_2;
const U_Y = -Math.SQRT1_2;
const V_X = Math.SQRT1_2;
const V_Y = Math.SQRT1_2;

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

const addUV = (origin: TopoPoint, alongU: number, alongV: number): TopoPoint => ({
  x: origin.x + U_X * alongU + V_X * alongV,
  y: origin.y + U_Y * alongU + V_Y * alongV,
});

function polarPoint(origin: TopoPoint, dirX: number, dirY: number, angleDeg: number, radiusPx: number): TopoPoint {
  const rad = (angleDeg * Math.PI) / 180,
    c = Math.cos(rad),
    s = Math.sin(rad);
  return { x: origin.x + (dirX * c - dirY * s) * radiusPx, y: origin.y + (dirX * s + dirY * c) * radiusPx };
}

const readTiles = (metric: DistanceMetric, seed: DistanceTier, fallback: number) =>
  metric.status === 'known' ? { value: metric.range[seed], known: true } : { value: fallback, known: false };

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
  const offenseAnchor = addUV(enemyGate, -wallThick * pxPerTile, 0);
  const defenseAnchor: TopoPoint = { x: ownGate.x, y: ownGate.y };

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

  const wallPoly = (gate: TopoPoint, sign: number): TopoPoint[] => [
    addUV(gate, sign * 16 * pxPerTile, -23 * pxPerTile),
    addUV(gate, 0, -11 * pxPerTile),
    gate,
    addUV(gate, 0, 11 * pxPerTile),
    addUV(gate, sign * 16 * pxPerTile, 23 * pxPerTile),
  ];
  const ownWallPoints = wallPoly(ownGate, -1);
  const enemyWallPoints = wallPoly(enemyGate, 1);

  const ownFoodPoints = [addUV(ownTc, 5 * pxPerTile, -6 * pxPerTile), addUV(ownTc, -6 * pxPerTile, -4 * pxPerTile)];
  const enemyFoodPoints = [addUV(enemyTc, -5 * pxPerTile, 6 * pxPerTile), addUV(enemyTc, 6 * pxPerTile, 4 * pxPerTile)];
  const outerGoldPoints = [addUV(ownGate, 6 * pxPerTile, 18 * pxPerTile), addUV(enemyGate, -6 * pxPerTile, -18 * pxPerTile)];
  const outerStonePoints = [addUV(ownGate, 4 * pxPerTile, -20 * pxPerTile), addUV(enemyGate, -4 * pxPerTile, 20 * pxPerTile)];

  const showOverlay = overlay !== 'none' && activeRangeTiles !== null && activeRangeTiles > 0;
  const activeAnchor = showOverlay ? (pos === 'offense' ? offenseAnchor : defenseAnchor) : null;
  const rangeRadiusPx = showOverlay && activeRangeTiles !== null ? activeRangeTiles * pxPerTile : null;

  const targetMarkers: TopoTargetMarker[] = [];
  if (showOverlay && targetStatuses) {
    const entries: readonly (readonly [TopoTargetMarker['id'], TopoPoint, number])[] =
      pos === 'offense'
        ? [['mainGold', enemyMainGold, 10], ['mainStone', enemyMainStone, 10], ['tc', enemyTc, 13]]
        : [['ownGoldDef', ownMainGold, 10], ['ownStoneDef', ownMainStone, 10], ['forwardWorkshop', forwardWorkshop, 10], ['nearestRelic', nearestRelic, 10]];
    for (const [id, point, radiusPx] of entries) {
      if (pos === 'offense' && id === 'mainGold' && goldpos === 'back') continue;
      const status = targetStatuses[id];
      if (!status) continue;
      targetMarkers.push({ id, point, status, radiusPx, ...(pos === 'offense' && id === 'mainGold' && goldpos === 'unknown' ? { conditional: true } : {}) });
    }
  }

  const wallDistLabel = wallDist.known ? `己门至敌墙/门 ${Math.round(wallDist.value)} 格` : '己门至敌墙/门 待补';
  const rawLabels: TopoLabelBox[] = [
    makeTopoLabel('ruler', wallDistLabel, 128, 198, 1, 'link'),
    makeTopoLabel('back-forest-opp', '背靠树林（封闭）', 292, 10, 2, 'surface'),
    makeTopoLabel('back-forest-self', '背靠树林（封闭）', 8, 390, 2, 'surface'),
    makeTopoLabel('opp-start', `对手：${oppStartSummary}`, 196, 36, 3, 'surface'),
    makeTopoLabel('self-start', `我方：${selfStartSummary}`, 8, 362, 3, 'surface'),
    makeTopoLabel('relics', `中场 ${model.zones.center.relicCount} 圣物`, 16, 132, 4, 'surface'),
  ];

  let rangeLeaderTarget: TopoPoint | null = null;
  if (showOverlay && activeAnchor && overlayLabel) {
    rawLabels.push(makeTopoLabel('range-badge', overlayLabel, pos === 'offense' ? 246 : 226, pos === 'offense' ? 236 : 338, 1, 'accent'));
    rangeLeaderTarget = activeAnchor;
  }

  const scaleBarTiles = model.topology.scriptWallRadiusTiles.value;
  const labelBoxes = resolveTopoLabelCollisions(rawLabels, [{ x: 214, y: 388, width: 200, height: 26 }], { dirs: DIRECTIONS_4, maxSteps: 28, stepPx: 8 });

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
