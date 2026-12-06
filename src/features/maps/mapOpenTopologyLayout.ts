/**
 * 开放图（1v1）比例 2D 空间拓扑纯几何引擎（Issue 1958，零 React / 零 CORE / 零 ECO）。
 * 按 120×120 开放图比例计算对角双 TC 真实占地边缘下界间距、主金至备用金虚线转矿弧、
 * 零散林团与 5 圣物布局，并通过 8 方向确定性碰撞避让确保全部标牌在三档位下零重叠、零越界。
 */
import type { DistanceMetric, DistanceTier, MapPhysicalModel } from '../../domain/mapModelTypes';
import { TOPO_VIEWBOX_SIZE, type TopoLabelBox, type TopoPoint } from './mapTopologyLayout';

const MARGIN = 20;
const INNER_SPAN = TOPO_VIEWBOX_SIZE - MARGIN * 2;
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
  readonly selfStartSummary: string;
  readonly oppStartSummary: string;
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

function addUV(origin: TopoPoint, alongU: number, alongV: number): TopoPoint {
  return {
    x: origin.x + U_X * alongU + V_X * alongV,
    y: origin.y + U_Y * alongU + V_Y * alongV,
  };
}

function clampPoint(p: TopoPoint, pad = 28): TopoPoint {
  return {
    x: Math.max(pad, Math.min(TOPO_VIEWBOX_SIZE - pad, p.x)),
    y: Math.max(pad, Math.min(TOPO_VIEWBOX_SIZE - pad, p.y)),
  };
}

function readKnownTiles(metric: DistanceMetric | undefined, seed: DistanceTier, fallback: number): number {
  if (metric?.status === 'known' && Number.isFinite(metric.range[seed])) {
    return metric.range[seed];
  }
  return fallback;
}

function estimateLabelWidth(text: string, fontSize: number): number {
  let width = 0;
  for (const ch of text) {
    width += /[\u3000-\u9fff\uff00-\uffef]/.test(ch) ? fontSize * 1.04 : fontSize * 0.62;
  }
  return Math.ceil(width) + 14;
}

function makeLabel(id: string, text: string, x: number, y: number, priority: number, tone: TopoLabelBox['tone'], fontSize = 12): TopoLabelBox {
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

function boxesOverlap(a: TopoLabelBox, b: TopoLabelBox, minGap: number): boolean {
  return !(a.x + a.width + minGap <= b.x || b.x + b.width + minGap <= a.x || a.y + a.height + minGap <= b.y || b.y + b.height + minGap <= a.y);
}

function clampBox(box: TopoLabelBox, bounds: { minX: number; maxX: number; minY: number; maxY: number }): TopoLabelBox {
  const x = Math.max(bounds.minX, Math.min(bounds.maxX - box.width, box.x));
  const y = Math.max(bounds.minY, Math.min(bounds.maxY - box.height, box.y));
  return { ...box, x, y };
}

const DIRECTIONS_8: readonly (readonly [number, number])[] = [
  [0, -1],
  [0, 1],
  [1, 0],
  [-1, 0],
  [1, -1],
  [-1, -1],
  [1, 1],
  [-1, 1],
];

function resolveOpenLabelCollisions(rawBoxes: readonly TopoLabelBox[], obstacles: readonly TopoLabelBox[]): TopoLabelBox[] {
  const bounds = { minX: 6, maxX: TOPO_VIEWBOX_SIZE - 6, minY: 6, maxY: TOPO_VIEWBOX_SIZE - 6 };
  const minGap = 4;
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
    for (let step = 1; step <= 44 && !found; step += 1) {
      const delta = step * 6;
      for (const [dx, dy] of DIRECTIONS_8) {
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

export function computeOpenTopologyLayout(input: OpenTopologyLayoutInput): OpenTopologyLayout {
  const { model, seed, selfStartSummary, oppStartSummary } = input;
  const widthTiles = Math.max(1, model.topology.widthTiles);
  const pxPerTile = INNER_SPAN / widthTiles;
  const center: TopoPoint = { x: HALF, y: HALF };

  const tcEdgeTiles = readKnownTiles(model.distances.ownTcToEnemyTcTiles, seed, 68.07);
  const mainGoldTiles = readKnownTiles(model.distances.siteGoldFromTcTiles, seed, 9.0);
  const secondaryGoldTiles = readKnownTiles(model.distances.secondaryGoldFromTcTiles, seed, 18.99);
  const relocateTiles = readKnownTiles(model.distances.mainGoldToSecondaryGoldTiles, seed, 29.37);
  const stoneTiles = readKnownTiles(model.distances.siteStoneFromTcTiles, seed, 14.27);
  const berriesTiles = readKnownTiles(model.distances.siteBerriesFromTcTiles, seed, 8.16);
  const woodTiles = readKnownTiles(model.distances.siteWoodFromTcTiles, seed, 9.74);
  const boarTiles = readKnownTiles(model.distances.siteBoarFromTcTiles, seed, 15.31);

  // 两座 4×4 TC 中心距 = (边缘净距 + 4) * pxPerTile，确保外缘净距与当前档位严格等比
  const halfCenterPx = ((tcEdgeTiles + TC_FOOTPRINT_TILES) / 2) * pxPerTile;
  const ownTc = addUV(center, -halfCenterPx, 0);
  const enemyTc = addUV(center, halfCenterPx, 0);
  const halfFootprintPx = (TC_FOOTPRINT_TILES / 2) * pxPerTile;
  const ownTcEdgeAnchor = addUV(ownTc, halfFootprintPx, 0);
  const enemyTcEdgeAnchor = addUV(enemyTc, -halfFootprintPx, 0);

  // 我方主金、备用金与三金按实测距离比例布点，使主金至备金转矿弧绕开 TC 标牌
  const mainGoldRadiusPx = (mainGoldTiles + 2) * pxPerTile;
  const secGoldRadiusPx = (secondaryGoldTiles + 2) * pxPerTile;
  const ownMainGold = clampPoint(addUV(ownTc, mainGoldRadiusPx * 0.72, mainGoldRadiusPx * 0.69));
  const ownSecondaryGold = clampPoint(addUV(ownTc, -secGoldRadiusPx * 0.22, -secGoldRadiusPx * 0.97));
  const ownThirdGold = clampPoint(addUV(ownTc, 18 * pxPerTile, 24 * pxPerTile));
  const ownMainStone = clampPoint(addUV(ownTc, -stoneTiles * 0.55 * pxPerTile, stoneTiles * 0.84 * pxPerTile));
  const ownSecondaryStone = clampPoint(addUV(ownTc, 24 * pxPerTile, -16 * pxPerTile));
  const ownBerries = clampPoint(addUV(ownTc, -berriesTiles * 0.85 * pxPerTile, -berriesTiles * 0.52 * pxPerTile));
  const ownHuntPoints: TopoPoint[] = [
    clampPoint(addUV(ownTc, boarTiles * 0.55 * pxPerTile, -boarTiles * 0.83 * pxPerTile)),
    clampPoint(addUV(ownTc, -boarTiles * 0.35 * pxPerTile, boarTiles * 0.92 * pxPerTile)),
  ];

  // 对手侧代表性对称示意
  const enemyMainGold = clampPoint(addUV(enemyTc, -mainGoldRadiusPx * 0.72, -mainGoldRadiusPx * 0.69));
  const enemySecondaryGold = clampPoint(addUV(enemyTc, secGoldRadiusPx * 0.22, secGoldRadiusPx * 0.97));
  const enemyMainStone = clampPoint(addUV(enemyTc, stoneTiles * 0.55 * pxPerTile, -stoneTiles * 0.84 * pxPerTile));
  const enemyFoodPoints: TopoPoint[] = [
    clampPoint(addUV(enemyTc, berriesTiles * 0.82 * pxPerTile, berriesTiles * 0.55 * pxPerTile)),
    clampPoint(addUV(enemyTc, -boarTiles * 0.55 * pxPerTile, boarTiles * 0.83 * pxPerTile)),
  ];

  // 中场 5 圣物沿垂直中线散落分布
  const relics: TopoPoint[] = [
    center,
    addUV(center, -4 * pxPerTile, -17 * pxPerTile),
    addUV(center, 4 * pxPerTile, 17 * pxPerTile),
    addUV(center, -11 * pxPerTile, 26 * pxPerTile),
    addUV(center, 11 * pxPerTile, -26 * pxPerTile),
  ].map((p) => clampPoint(p, 36));

  // 4 块零散开放林团（非环绕封闭背林）
  const ownNearWood = clampPoint(addUV(ownTc, -(woodTiles + 6) * pxPerTile, 4 * pxPerTile), 42);
  const forestPatches: OpenForestPatch[] = [
    { id: 'wood-self-near', cx: ownNearWood.x, cy: ownNearWood.y, rx: 24, ry: 16, rotateDeg: -22 },
    { id: 'wood-north-west', cx: 88, cy: 102, rx: 28, ry: 17, rotateDeg: 18 },
    { id: 'wood-south-east', cx: 332, cy: 318, rx: 28, ry: 17, rotateDeg: 20 },
    { id: 'wood-opp-flank', cx: 356, cy: 76, rx: 22, ry: 14, rotateDeg: -28 },
  ];

  // 主金至备用金虚线转矿弧控制点（向外侧微拱，避让己方 TC 实体）
  const arcMid = {
    x: (ownMainGold.x + ownSecondaryGold.x) / 2,
    y: (ownMainGold.y + ownSecondaryGold.y) / 2,
  };
  const relocateArcControl = clampPoint(addUV(arcMid, 12 * pxPerTile, -4 * pxPerTile), 30);

  const rawLabels: TopoLabelBox[] = [
    makeLabel('tc-ruler', `双 TC 边缘下界 ${tcEdgeTiles.toFixed(2)} 格`, 112, 198, 1, 'link', 12),
    makeLabel('reloc-arc', `主金至备金 ${relocateTiles.toFixed(1)} 格`, 20, 224, 2, 'accent', 12),
    makeLabel('opp-start', `对手：${oppStartSummary}`, 196, 16, 2, 'surface', 12),
    makeLabel('self-start', `我方：${selfStartSummary}`, 10, 386, 2, 'surface', 12),
    makeLabel('forest-label', '零散林团（非封闭）', 22, 62, 3, 'surface', 12),
    makeLabel('relics', `中场 ${model.zones.center.relicCount} 圣物`, 258, 256, 4, 'surface', 12),
  ];

  const scaleObstacle: TopoLabelBox = {
    id: 'scale-bar-obstacle',
    text: '',
    x: 256,
    y: 390,
    width: 156,
    height: 24,
    priority: 0,
    tone: 'surface',
    fontSize: 12,
  };
  const tcObstacles: TopoLabelBox[] = [
    { id: 'own-tc-obstacle', text: '', x: ownTc.x - 14, y: ownTc.y - 14, width: 28, height: 28, priority: 0, tone: 'surface', fontSize: 12 },
    { id: 'enemy-tc-obstacle', text: '', x: enemyTc.x - 14, y: enemyTc.y - 14, width: 28, height: 28, priority: 0, tone: 'surface', fontSize: 12 },
  ];
  const labelBoxes = resolveOpenLabelCollisions(rawLabels, [scaleObstacle, ...tcObstacles]);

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
