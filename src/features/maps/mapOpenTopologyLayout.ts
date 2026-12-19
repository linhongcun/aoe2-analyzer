/** 开放图（1v1）比例 2D 空间拓扑纯几何引擎（零 React / 零 CORE / 零 ECO）。 */
import { formatMapTiles1, resolveDualDistance } from '../../domain/mapMetricFormat';
import type { DistanceMetric, DistanceTier, MapPhysicalModel } from '../../domain/mapModelTypes';
import {
  clampTopoPoint,
  createUvAdder,
  DEFAULT_STANDARD_START_SUMMARY,
  DIRECTIONS_8,
  makeTopoLabel,
  rectAround,
  resolveTopoLabelCollisions,
  TOPO_HALF,
  TOPO_INNER_SPAN,
  type TopoLabelBox,
  type TopoPoint,
} from './mapTopologyShared';

const TC_FOOTPRINT_TILES = 4;
const OPEN_SCALE_BAR_TILES = 20;
const AXIS_ANGLE_RAD = (-36 * Math.PI) / 180;
const U_X = Math.cos(AXIS_ANGLE_RAD);
const U_Y = Math.sin(AXIS_ANGLE_RAD);
const addUV = createUvAdder(U_X, U_Y, -U_Y, U_X);

export interface OpenForestPatch {
  readonly id: string;
  readonly cx: number;
  readonly cy: number;
  readonly rx: number;
  readonly ry: number;
  readonly rotateDeg: number;
}

export type OpenElevationHalo = OpenForestPatch;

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
  readonly elevationHalos: readonly OpenElevationHalo[];
  readonly relocateArcControl: TopoPoint;
  readonly labelBoxes: readonly TopoLabelBox[];
}

const ELEVATION_HALOS_1V1: readonly OpenElevationHalo[] = [
  { id: 'hill-mid-west', cx: 162, cy: 142, rx: 46, ry: 30, rotateDeg: -18 },
  { id: 'hill-mid-east', cx: 266, cy: 274, rx: 48, ry: 30, rotateDeg: 16 },
  { id: 'hill-north', cx: 244, cy: 96, rx: 38, ry: 24, rotateDeg: 10 },
  { id: 'hill-south', cx: 142, cy: 326, rx: 40, ry: 25, rotateDeg: -14 },
];

function readPrimaryTiles(metric: DistanceMetric | undefined, seed: DistanceTier, fallback: number): { readonly val: number; readonly walkable: boolean } {
  const dual = resolveDualDistance(metric);
  return dual.known && dual.primaryRange && Number.isFinite(dual.primaryRange[seed])
    ? { val: dual.primaryRange[seed], walkable: dual.mode === 'walkable' }
    : { val: fallback, walkable: false };
}

export function computeOpenTopologyLayout(input: OpenTopologyLayoutInput): OpenTopologyLayout {
  const { model, seed } = input;
  const selfStartSummary = input.selfStartSummary ?? DEFAULT_STANDARD_START_SUMMARY;
  const oppStartSummary = input.oppStartSummary ?? DEFAULT_STANDARD_START_SUMMARY;
  const pxPerTile = TOPO_INNER_SPAN / Math.max(1, model.topology.widthTiles);
  const center: TopoPoint = { x: TOPO_HALF, y: TOPO_HALF };
  const d = model.distances;

  const tcDual = readPrimaryTiles(d.ownTcToEnemyTcTiles, seed, 68.07);
  const tcStraightTiles =
    d.ownTcToEnemyTcTiles?.status === 'known' && Number.isFinite(d.ownTcToEnemyTcTiles.range[seed])
      ? d.ownTcToEnemyTcTiles.range[seed]
      : tcDual.val;
  const tcEdgeTiles = tcDual.val;
  const mainGoldTiles = readPrimaryTiles(d.siteGoldFromTcTiles, seed, 9.0).val;
  const secondaryGoldTiles = readPrimaryTiles(d.secondaryGoldFromTcTiles, seed, 18.99).val;
  const relocateTiles = readPrimaryTiles(d.mainGoldToSecondaryGoldTiles, seed, 29.37).val;
  const stoneTiles = readPrimaryTiles(d.siteStoneFromTcTiles, seed, 14.27).val;
  const berriesTiles = readPrimaryTiles(d.siteBerriesFromTcTiles, seed, 8.16).val;
  const woodTiles = readPrimaryTiles(d.siteWoodFromTcTiles, seed, 9.74).val;
  const boarTiles = readPrimaryTiles(d.siteBoarFromTcTiles, seed, 15.31).val;

  const halfCenterPx = Math.min(TOPO_INNER_SPAN * 0.41, ((tcStraightTiles + TC_FOOTPRINT_TILES) / 2) * pxPerTile);
  const ownTc = addUV(center, -halfCenterPx, 0);
  const enemyTc = addUV(center, halfCenterPx, 0);
  const halfFootprintPx = (TC_FOOTPRINT_TILES / 2) * pxPerTile;
  const mainGoldR = (mainGoldTiles + 2) * pxPerTile;
  const secGoldR = (secondaryGoldTiles + 2) * pxPerTile;
  const ownMainGold = clampTopoPoint(addUV(ownTc, mainGoldR * 0.72, mainGoldR * 0.69));
  const ownSecondaryGold = clampTopoPoint(addUV(ownTc, -secGoldR * 0.22, -secGoldR * 0.97));
  const ownNearWood = clampTopoPoint(addUV(ownTc, -(woodTiles + 6) * pxPerTile, 4 * pxPerTile), 42);

  const labelBoxes = resolveTopoLabelCollisions(
    [
      makeTopoLabel('tc-ruler', `双 TC ${tcDual.walkable ? '可走' : '直线'} ${formatMapTiles1(tcEdgeTiles)} 格`, 118, 198, 1, 'link'),
      makeTopoLabel('reloc-arc', `主金至备金 ${formatMapTiles1(relocateTiles)} 格`, 20, 224, 2, 'accent'),
      makeTopoLabel('opp-start', `对侧标准：${oppStartSummary}`, 196, 16, 2, 'surface'),
      makeTopoLabel('self-start', `己侧标准：${selfStartSummary}`, 10, 386, 2, 'surface'),
      makeTopoLabel('forest-label', '零散林团（非封闭）', 22, 62, 3, 'surface'),
      makeTopoLabel('relics', `中场 ${model.zones.center.relicCount} 圣物`, 258, 256, 4, 'surface'),
    ],
    [{ x: 256, y: 390, width: 156, height: 24 }, rectAround(ownTc, 14), rectAround(enemyTc, 14)],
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
    ownTcEdgeAnchor: addUV(ownTc, halfFootprintPx, 0),
    enemyTcEdgeAnchor: addUV(enemyTc, -halfFootprintPx, 0),
    ownMainGold,
    ownSecondaryGold,
    ownThirdGold: clampTopoPoint(addUV(ownTc, 18 * pxPerTile, 24 * pxPerTile)),
    ownMainStone: clampTopoPoint(addUV(ownTc, -stoneTiles * 0.55 * pxPerTile, stoneTiles * 0.84 * pxPerTile)),
    ownSecondaryStone: clampTopoPoint(addUV(ownTc, 24 * pxPerTile, -16 * pxPerTile)),
    ownBerries: clampTopoPoint(addUV(ownTc, -berriesTiles * 0.85 * pxPerTile, -berriesTiles * 0.52 * pxPerTile)),
    ownHuntPoints: [
      clampTopoPoint(addUV(ownTc, boarTiles * 0.55 * pxPerTile, -boarTiles * 0.83 * pxPerTile)),
      clampTopoPoint(addUV(ownTc, -boarTiles * 0.35 * pxPerTile, boarTiles * 0.92 * pxPerTile)),
    ],
    enemyMainGold: clampTopoPoint(addUV(enemyTc, -mainGoldR * 0.72, -mainGoldR * 0.69)),
    enemySecondaryGold: clampTopoPoint(addUV(enemyTc, secGoldR * 0.22, secGoldR * 0.97)),
    enemyMainStone: clampTopoPoint(addUV(enemyTc, stoneTiles * 0.55 * pxPerTile, -stoneTiles * 0.84 * pxPerTile)),
    enemyFoodPoints: [
      clampTopoPoint(addUV(enemyTc, berriesTiles * 0.82 * pxPerTile, berriesTiles * 0.55 * pxPerTile)),
      clampTopoPoint(addUV(enemyTc, -boarTiles * 0.55 * pxPerTile, boarTiles * 0.83 * pxPerTile)),
    ],
    relics: [
      center,
      addUV(center, -4 * pxPerTile, -17 * pxPerTile),
      addUV(center, 4 * pxPerTile, 17 * pxPerTile),
      addUV(center, -11 * pxPerTile, 26 * pxPerTile),
      addUV(center, 11 * pxPerTile, -26 * pxPerTile),
    ].map((p) => clampTopoPoint(p, 36)),
    forestPatches: [
      { id: 'wood-self-near', cx: ownNearWood.x, cy: ownNearWood.y, rx: 24, ry: 16, rotateDeg: -22 },
      { id: 'wood-north-west', cx: 88, cy: 102, rx: 28, ry: 17, rotateDeg: 18 },
      { id: 'wood-south-east', cx: 332, cy: 318, rx: 28, ry: 17, rotateDeg: 20 },
      { id: 'wood-opp-flank', cx: 356, cy: 76, rx: 22, ry: 14, rotateDeg: -28 },
    ],
    elevationHalos: ELEVATION_HALOS_1V1,
    relocateArcControl: clampTopoPoint(
      addUV({ x: (ownMainGold.x + ownSecondaryGold.x) / 2, y: (ownMainGold.y + ownSecondaryGold.y) / 2 }, 12 * pxPerTile, -4 * pxPerTile),
      30,
    ),
    labelBoxes,
  };
}
