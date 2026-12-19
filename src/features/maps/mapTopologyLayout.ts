/** 1v1 比例 2D 封闭拓扑图纯几何引擎（零 React / 零策略态）。 */
import { formatMapTiles1, resolveDualDistance } from '../../domain/mapMetricFormat';
import type { DistanceMetric, DistanceTier, MapPhysicalModel } from '../../domain/mapModelTypes';
import {
  createUvAdder,
  DEFAULT_STANDARD_START_SUMMARY,
  detectLabelOverlaps,
  DIRECTIONS_4,
  makeTopoLabel,
  polarPoint,
  resolveTopoLabelCollisions,
  TOPO_HALF,
  TOPO_VIEWBOX_SIZE,
  type LabelOverlap,
  type TopoLabelBox,
  type TopoPoint,
} from './mapTopologyShared';

export { DEFAULT_STANDARD_START_SUMMARY, detectLabelOverlaps, TOPO_VIEWBOX_SIZE, type LabelOverlap, type TopoLabelBox, type TopoPoint };

const U_X = Math.SQRT1_2;
const U_Y = -Math.SQRT1_2;
const addUV = createUvAdder(U_X, U_Y, Math.SQRT1_2, Math.SQRT1_2);

export interface TopologyLayoutInput {
  readonly model: MapPhysicalModel;
  readonly seed: DistanceTier;
  readonly selfStartSummary?: string;
  readonly oppStartSummary?: string;
}

export interface TopologyLayout {
  readonly pxPerTile: number;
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
  readonly labelBoxes: readonly TopoLabelBox[];
}

const readTiles = (metric: DistanceMetric, seed: DistanceTier, fallback: number) =>
  metric.status === 'known' ? { value: metric.range[seed], known: true } : { value: fallback, known: false };

export function computeTopologyLayout(input: TopologyLayoutInput): TopologyLayout {
  const { model, seed } = input;
  const selfStartSummary = input.selfStartSummary ?? DEFAULT_STANDARD_START_SUMMARY;
  const oppStartSummary = input.oppStartSummary ?? DEFAULT_STANDARD_START_SUMMARY;
  const pxPerTile = TOPO_VIEWBOX_SIZE / Math.max(1, model.topology.widthTiles);
  const wallThick = model.topology.wallThicknessTiles;
  const center: TopoPoint = { x: TOPO_HALF, y: TOPO_HALF };

  const wallDual = resolveDualDistance(model.distances.ownGateToEnemyGateTiles);
  const wallDist = { value: wallDual.primaryRange?.[seed] ?? 38, known: wallDual.known };
  const tcToWall = readTiles(model.distances.tcToFrontWallTiles, seed, 18);
  const mainGold = readTiles(model.distances.mainGoldToWallTiles, seed, 9);
  const mainStone = readTiles(model.distances.mainStoneToWallTiles, seed, 9.5);
  const relicNear = readTiles(model.distances.ownGateToRelicNearestTiles, seed, 15);
  const relicMed = readTiles(model.distances.ownGateToRelicMedianTiles, seed, 20);
  const relicFar = readTiles(model.distances.ownGateToRelicFarthestTiles, seed, 49);

  const halfGatePx = (wallDist.value / 2) * pxPerTile;
  const ownGate = addUV(center, -halfGatePx, 0);
  const enemyGate = addUV(center, halfGatePx, 0);
  const ownTc = addUV(ownGate, -tcToWall.value * pxPerTile, 0);
  const enemyTc = addUV(enemyGate, tcToWall.value * pxPerTile, 0);
  const enemyWallInner = addUV(enemyGate, -wallThick * pxPerTile, 0);

  const wallPoly = (gate: TopoPoint, sign: number): TopoPoint[] => [
    addUV(gate, sign * 16 * pxPerTile, -23 * pxPerTile),
    addUV(gate, 0, -11 * pxPerTile),
    gate,
    addUV(gate, 0, 11 * pxPerTile),
    addUV(gate, sign * 16 * pxPerTile, 23 * pxPerTile),
  ];

  const wallDistLabel = wallDual.known && wallDual.primaryRange
    ? `${wallDual.mode === 'walkable' ? '己门至敌墙可走' : '己门至敌墙/门'} ${formatMapTiles1(wallDual.primaryRange[seed])} 格`
    : '己门至敌墙/门 待校准';
  const scaleBarTiles = model.topology.scriptWallRadiusTiles.value;
  const labelBoxes = resolveTopoLabelCollisions(
    [
      makeTopoLabel('ruler', wallDistLabel, 128, 198, 1, 'link'),
      makeTopoLabel('back-forest-opp', '背靠树林（封闭）', 292, 10, 2, 'surface'),
      makeTopoLabel('back-forest-self', '背靠树林（封闭）', 8, 390, 2, 'surface'),
      makeTopoLabel('opp-start', `对侧标准：${oppStartSummary}`, 176, 36, 3, 'surface'),
      makeTopoLabel('self-start', `己侧标准：${selfStartSummary}`, 8, 362, 3, 'surface'),
      makeTopoLabel('relics', `中场 ${model.zones.center.relicCount} 圣物`, 16, 132, 4, 'surface'),
    ],
    [{ x: 214, y: 388, width: 200, height: 26 }],
    { dirs: DIRECTIONS_4, maxSteps: 28, stepPx: 8 },
  );

  return {
    pxPerTile,
    wallDistTiles: wallDist.known ? wallDist.value : null,
    wallDistLabel,
    scaleBarPx: scaleBarTiles * pxPerTile,
    scaleBarTiles,
    ownTc,
    enemyTc,
    ownGate,
    enemyGate,
    ownWallPoints: wallPoly(ownGate, -1),
    enemyWallPoints: wallPoly(enemyGate, 1),
    ownMainGold: polarPoint(ownGate, -U_X, -U_Y, 20, mainGold.value * pxPerTile),
    ownMainStone: polarPoint(ownGate, -U_X, -U_Y, -20, mainStone.value * pxPerTile),
    ownSecondaryGold: addUV(ownTc, -4 * pxPerTile, 11 * pxPerTile),
    enemyMainGold: polarPoint(enemyWallInner, U_X, U_Y, 20, (mainGold.value + wallThick) * pxPerTile),
    enemyBackGold: addUV(enemyTc, 8 * pxPerTile, 9 * pxPerTile),
    enemyMainStone: polarPoint(enemyWallInner, U_X, U_Y, -20, (mainStone.value + wallThick) * pxPerTile),
    enemySecondaryGold: addUV(enemyTc, 4 * pxPerTile, -11 * pxPerTile),
    ownFoodPoints: [addUV(ownTc, 5 * pxPerTile, -6 * pxPerTile), addUV(ownTc, -6 * pxPerTile, -4 * pxPerTile)],
    enemyFoodPoints: [addUV(enemyTc, -5 * pxPerTile, 6 * pxPerTile), addUV(enemyTc, 6 * pxPerTile, 4 * pxPerTile)],
    outerGoldPoints: [addUV(ownGate, 6 * pxPerTile, 18 * pxPerTile), addUV(enemyGate, -6 * pxPerTile, -18 * pxPerTile)],
    outerStonePoints: [addUV(ownGate, 4 * pxPerTile, -20 * pxPerTile), addUV(enemyGate, -4 * pxPerTile, 20 * pxPerTile)],
    relics: [
      polarPoint(ownGate, U_X, U_Y, -18, (relicNear.value + wallThick) * pxPerTile),
      addUV(center, -2 * pxPerTile, -11 * pxPerTile),
      addUV(center, 1 * pxPerTile, 9 * pxPerTile),
      addUV(ownGate, Math.min(relicMed.value, wallDist.value - 5) * pxPerTile, -14 * pxPerTile),
      addUV(ownGate, Math.min(relicFar.value, wallDist.value - 3) * pxPerTile, 13 * pxPerTile),
    ],
    labelBoxes,
  };
}
