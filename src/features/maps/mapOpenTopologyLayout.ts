/** 开放图（1v1）比例 2D 空间拓扑纯几何引擎（Issue 1958，零 React / 零 CORE / 零 ECO）。 */
import type { DistanceMetric, DistanceTier, MapPhysicalModel } from '../../domain/mapModelTypes';
import { DIRECTIONS_8, makeTopoLabel, resolveTopoLabelCollisions, TOPO_VIEWBOX_SIZE, type TopoLabelBox, type TopoPoint } from './mapTopologyShared';

const INNER_SPAN = TOPO_VIEWBOX_SIZE - 40;
const HALF = TOPO_VIEWBOX_SIZE / 2;
const TC_FOOTPRINT_TILES = 4;
const OPEN_SCALE_BAR_TILES = 20;
const AXIS_ANGLE_RAD = (-36 * Math.PI) / 180;
const U_X = Math.cos(AXIS_ANGLE_RAD);
const U_Y = Math.sin(AXIS_ANGLE_RAD);
const V_X = -U_Y;
const V_Y = U_X;

export interface OpenForestPatch {
  readonly id: string;
  readonly cx: number;
  readonly cy: number;
  readonly rx: number;
  readonly ry: number;
  readonly rotateDeg: number;
}

export interface OpenTopologyLayoutInput {
  readonly model: MapPhysicalModel;
  readonly seed: DistanceTier;
  readonly selfStartSummary?: string;
  readonly oppStartSummary?: string;
}

export interface OpenTopologyLayout {
  readonly pxPerTile: number;
  readonly tcEdgeTiles: number;
  readonly mainGoldTiles: number;
  readonly secondaryGoldTiles: number;
  readonly relocateTiles: number;
  readonly scaleBarTiles: number;
  readonly scaleBarPx: number;
  readonly ownTc: TopoPoint;
  readonly enemyTc: TopoPoint;
  readonly ownTcEdgeAnchor: TopoPoint;
  readonly enemyTcEdgeAnchor: TopoPoint;
  readonly ownMainGold: TopoPoint;
  readonly ownSecondaryGold: TopoPoint;
  readonly ownThirdGold: TopoPoint;
  readonly ownMainStone: TopoPoint;
  readonly ownSecondaryStone: TopoPoint;
  readonly ownBerries: TopoPoint;
  readonly ownHuntPoints: readonly TopoPoint[];
  readonly enemyMainGold: TopoPoint;
  readonly enemySecondaryGold: TopoPoint;
  readonly enemyMainStone: TopoPoint;
  readonly enemyFoodPoints: readonly TopoPoint[];
  readonly relics: readonly TopoPoint[];
  readonly forestPatches: readonly OpenForestPatch[];
  readonly relocateArcControl: TopoPoint;
  readonly labelBoxes: readonly TopoLabelBox[];
}

const addUV = (origin: TopoPoint, alongU: number, alongV: number): TopoPoint => ({
  x: origin.x + U_X * alongU + V_X * alongV,
  y: origin.y + U_Y * alongU + V_Y * alongV,
});
const clampPoint = (p: TopoPoint, pad = 28): TopoPoint => ({
  x: Math.max(pad, Math.min(TOPO_VIEWBOX_SIZE - pad, p.x)),
  y: Math.max(pad, Math.min(TOPO_VIEWBOX_SIZE - pad, p.y)),
});
const readKnownTiles = (metric: DistanceMetric | undefined, seed: DistanceTier, fallback: number): number =>
  metric?.status === 'known' && Number.isFinite(metric.range[seed]) ? metric.range[seed] : fallback;

export function computeOpenTopologyLayout(input: OpenTopologyLayoutInput): OpenTopologyLayout {
  const { model, seed } = input;
  const selfStartSummary = input.selfStartSummary ?? '1 TC · 3 农 · 1 斥候';
  const oppStartSummary = input.oppStartSummary ?? '1 TC · 3 农 · 1 斥候';
  const pxPerTile = INNER_SPAN / Math.max(1, model.topology.widthTiles);
  const center: TopoPoint = { x: HALF, y: HALF };

  const tcEdgeTiles = readKnownTiles(model.distances.ownTcToEnemyTcTiles, seed, 68.07);
  const mainGoldTiles = readKnownTiles(model.distances.siteGoldFromTcTiles, seed, 9.0);
  const secondaryGoldTiles = readKnownTiles(model.distances.secondaryGoldFromTcTiles, seed, 18.99);
  const relocateTiles = readKnownTiles(model.distances.mainGoldToSecondaryGoldTiles, seed, 29.37);
  const stoneTiles = readKnownTiles(model.distances.siteStoneFromTcTiles, seed, 14.27);
  const berriesTiles = readKnownTiles(model.distances.siteBerriesFromTcTiles, seed, 8.16);
  const woodTiles = readKnownTiles(model.distances.siteWoodFromTcTiles, seed, 9.74);
  const boarTiles = readKnownTiles(model.distances.siteBoarFromTcTiles, seed, 15.31);

  const halfCenterPx = ((tcEdgeTiles + TC_FOOTPRINT_TILES) / 2) * pxPerTile;
  const ownTc = addUV(center, -halfCenterPx, 0);
  const enemyTc = addUV(center, halfCenterPx, 0);
  const halfFootprintPx = (TC_FOOTPRINT_TILES / 2) * pxPerTile;
  const ownTcEdgeAnchor = addUV(ownTc, halfFootprintPx, 0);
  const enemyTcEdgeAnchor = addUV(enemyTc, -halfFootprintPx, 0);

  const mainGoldRadiusPx = (mainGoldTiles + 2) * pxPerTile;
  const secGoldRadiusPx = (secondaryGoldTiles + 2) * pxPerTile;
  const ownMainGold = clampPoint(addUV(ownTc, mainGoldRadiusPx * 0.72, mainGoldRadiusPx * 0.69));
  const ownSecondaryGold = clampPoint(addUV(ownTc, -secGoldRadiusPx * 0.22, -secGoldRadiusPx * 0.97));
  const ownThirdGold = clampPoint(addUV(ownTc, 18 * pxPerTile, 24 * pxPerTile));
  const ownMainStone = clampPoint(addUV(ownTc, -stoneTiles * 0.55 * pxPerTile, stoneTiles * 0.84 * pxPerTile));
  const ownSecondaryStone = clampPoint(addUV(ownTc, 24 * pxPerTile, -16 * pxPerTile));
  const ownBerries = clampPoint(addUV(ownTc, -berriesTiles * 0.85 * pxPerTile, -berriesTiles * 0.52 * pxPerTile));
  const ownHuntPoints = [
    clampPoint(addUV(ownTc, boarTiles * 0.55 * pxPerTile, -boarTiles * 0.83 * pxPerTile)),
    clampPoint(addUV(ownTc, -boarTiles * 0.35 * pxPerTile, boarTiles * 0.92 * pxPerTile)),
  ];

  const enemyMainGold = clampPoint(addUV(enemyTc, -mainGoldRadiusPx * 0.72, -mainGoldRadiusPx * 0.69));
  const enemySecondaryGold = clampPoint(addUV(enemyTc, secGoldRadiusPx * 0.22, secGoldRadiusPx * 0.97));
  const enemyMainStone = clampPoint(addUV(enemyTc, stoneTiles * 0.55 * pxPerTile, -stoneTiles * 0.84 * pxPerTile));
  const enemyFoodPoints = [
    clampPoint(addUV(enemyTc, berriesTiles * 0.82 * pxPerTile, berriesTiles * 0.55 * pxPerTile)),
    clampPoint(addUV(enemyTc, -boarTiles * 0.55 * pxPerTile, boarTiles * 0.83 * pxPerTile)),
  ];

  const relics = [
    center,
    addUV(center, -4 * pxPerTile, -17 * pxPerTile),
    addUV(center, 4 * pxPerTile, 17 * pxPerTile),
    addUV(center, -11 * pxPerTile, 26 * pxPerTile),
    addUV(center, 11 * pxPerTile, -26 * pxPerTile),
  ].map((p) => clampPoint(p, 36));
  const ownNearWood = clampPoint(addUV(ownTc, -(woodTiles + 6) * pxPerTile, 4 * pxPerTile), 42);
  const forestPatches: OpenForestPatch[] = [
    { id: 'wood-self-near', cx: ownNearWood.x, cy: ownNearWood.y, rx: 24, ry: 16, rotateDeg: -22 },
    { id: 'wood-north-west', cx: 88, cy: 102, rx: 28, ry: 17, rotateDeg: 18 },
    { id: 'wood-south-east', cx: 332, cy: 318, rx: 28, ry: 17, rotateDeg: 20 },
    { id: 'wood-opp-flank', cx: 356, cy: 76, rx: 22, ry: 14, rotateDeg: -28 },
  ];

  const relocateArcControl = clampPoint(
    addUV({ x: (ownMainGold.x + ownSecondaryGold.x) / 2, y: (ownMainGold.y + ownSecondaryGold.y) / 2 }, 12 * pxPerTile, -4 * pxPerTile),
    30,
  );
  const rawLabels: TopoLabelBox[] = [
    makeTopoLabel('tc-ruler', `双 TC 边缘下界 ${tcEdgeTiles.toFixed(2)} 格`, 112, 198, 1, 'link'),
    makeTopoLabel('reloc-arc', `主金至备金 ${relocateTiles.toFixed(1)} 格`, 20, 224, 2, 'accent'),
    makeTopoLabel('opp-start', `对侧标准：${oppStartSummary}`, 196, 16, 2, 'surface'),
    makeTopoLabel('self-start', `己侧标准：${selfStartSummary}`, 10, 386, 2, 'surface'),
    makeTopoLabel('forest-label', '零散林团（非封闭）', 22, 62, 3, 'surface'),
    makeTopoLabel('relics', `中场 ${model.zones.center.relicCount} 圣物`, 258, 256, 4, 'surface'),
  ];
  const labelBoxes = resolveTopoLabelCollisions(
    rawLabels,
    [
      { x: 256, y: 390, width: 156, height: 24 },
      { x: ownTc.x - 14, y: ownTc.y - 14, width: 28, height: 28 },
      { x: enemyTc.x - 14, y: enemyTc.y - 14, width: 28, height: 28 },
    ],
    { dirs: DIRECTIONS_8, maxSteps: 44, stepPx: 6 },
  );

  return {
    pxPerTile,
    tcEdgeTiles,
    mainGoldTiles,
    secondaryGoldTiles,
    relocateTiles,
    scaleBarTiles: OPEN_SCALE_BAR_TILES,
    scaleBarPx: OPEN_SCALE_BAR_TILES * pxPerTile,
    ownTc,
    enemyTc,
    ownTcEdgeAnchor,
    enemyTcEdgeAnchor,
    ownMainGold,
    ownSecondaryGold,
    ownThirdGold,
    ownMainStone,
    ownSecondaryStone,
    ownBerries,
    ownHuntPoints,
    enemyMainGold,
    enemySecondaryGold,
    enemyMainStone,
    enemyFoodPoints,
    relics,
    forestPatches,
    relocateArcControl,
    labelBoxes,
  };
}
