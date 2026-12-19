/** 标准游牧（Nomad · 环海陆岛）单幅 2D 统计拓扑纯布局引擎（零 React / 零 CORE / 零 ECO）。 */
import { formatMapTiles1 } from '../../domain/mapMetricFormat';
import type { DistanceTier, MapPhysicalModel } from '../../domain/mapModelTypes';
import { clamp } from '../../domain/shared/formatNumbers';
import { pickNomadQuantile } from './mapNomadFormat';
import {
  clampInsideEllipse,
  clampTopoPoint,
  makeTopoLabel,
  quadPathD,
  rectAround,
  resolveTopoLabelCollisions,
  TOPO_HALF,
  TOPO_TWO_PI,
  TOPO_VIEWBOX_SIZE,
  type TopoLabelBox,
  type TopoPoint,
  type TopoRect,
} from './mapTopologyShared';

export interface NomadTopologyLayout {
  readonly viewBoxSize: number;
  readonly actualGridDim: number;
  readonly pxPerTile: number;
  readonly scaleBar20Px: number;
  readonly islandCenter: TopoPoint;
  readonly islandRx: number;
  readonly islandRy: number;
  readonly coastalBandRx: number;
  readonly coastalBandRy: number;
  readonly nearCoastBandRx: number;
  readonly nearCoastBandRy: number;
  readonly deepFishRing: readonly TopoPoint[];
  readonly shoreFishPoints: readonly TopoPoint[];
  readonly forestGroves: readonly (TopoPoint & { readonly r: number })[];
  readonly villagers: readonly [TopoPoint, TopoPoint, TopoPoint];
  readonly ownTc: TopoPoint;
  readonly enemyTc: TopoPoint;
  readonly allyTc: TopoPoint | null;
  readonly secondaryTcs: readonly (TopoPoint & { readonly team: 'ally' | 'enemy' })[];
  readonly close18RadiusPx: number;
  readonly close25RadiusPx: number;
  readonly enemyWalkablePathD: string;
  readonly allyWalkablePathD: string | null;
  readonly dockPoint: TopoPoint;
  readonly dockFishTargets: readonly TopoPoint[];
  readonly labelBoxes: readonly TopoLabelBox[];
  readonly enemyStraightTiles: number;
  readonly enemyWalkableTiles: number;
  readonly allyWalkableTiles: number | null;
  readonly dockNearest1Tiles: number;
}

const MAP_DRAW_SPAN_PX = 368;
const FOREST_SEEDS: readonly (readonly [number, number, number])[] = [
  [-0.48, -0.45, 16], [0.08, -0.62, 15], [0.54, -0.32, 17],
  [0.42, 0.48, 16], [-0.12, 0.58, 14], [-0.62, 0.12, 13],
];
const SECONDARY_TC_SEEDS: readonly (readonly [number, number, 'ally' | 'enemy'])[] = [
  [0.52, 0.34, 'enemy'], [-0.14, -0.52, 'ally'], [0.26, -0.46, 'enemy'],
  [-0.36, 0.52, 'ally'], [0.64, -0.02, 'enemy'], [0.06, 0.42, 'ally'],
];

function curvedWalkablePath(a: TopoPoint, b: TopoPoint, bendSign: number, ratio: number): string {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.max(1, Math.hypot(dx, dy));
  const sag = clamp(len * clamp((ratio - 1) * 1.4 + 0.12, 0.12, 0.28), 10, 34);
  return quadPathD(a, { x: (a.x + b.x) / 2 + (-dy / len) * sag * bendSign, y: (a.y + b.y) / 2 + (dx / len) * sag * bendSign }, b);
}

export function buildNomadTopologyLayout(model: MapPhysicalModel, seed: DistanceTier): NomadTopologyLayout | null {
  const np = model.nomadProfile;
  if (!np) return null;

  const actualGridDim = np.actualGridDimensionTiles;
  const pxPerTile = MAP_DRAW_SPAN_PX / actualGridDim;
  const scaleBar20Px = 20 * pxPerTile;
  const close18RadiusPx = 18 * pxPerTile;
  const close25RadiusPx = 25 * pxPerTile;

  const seaRatio = clamp(pickNomadQuantile(np.seaAreaRatio, seed), 0.18, 0.55);
  const islandRx = Math.round(clamp((MAP_DRAW_SPAN_PX / 2) * Math.sqrt(1 - seaRatio) * 0.98, 118, 156));
  const islandRy = Math.round(islandRx * 0.93);
  const clampIsland = (p: TopoPoint, inset = 18) => clampInsideEllipse(p, TOPO_HALF, TOPO_HALF, islandRx, islandRy, inset);

  const deepFishRing: TopoPoint[] = Array.from({ length: 14 }, (_, i) => {
    const ang = (i / 14) * TOPO_TWO_PI + 0.18;
    const rx = Math.min(194, islandRx + 24 + (i % 2) * 10);
    const ry = Math.min(192, islandRy + 22 + ((i + 1) % 2) * 10);
    return clampTopoPoint({ x: TOPO_HALF + Math.cos(ang) * rx, y: TOPO_HALF + Math.sin(ang) * ry }, 16);
  });
  const shoreFishPoints: TopoPoint[] = Array.from({ length: 10 }, (_, i) => {
    const ang = (i / 10) * TOPO_TWO_PI + 0.35;
    return { x: TOPO_HALF + Math.cos(ang) * (islandRx + 6), y: TOPO_HALF + Math.sin(ang) * (islandRy + 6) };
  });

  const ownAng = Math.PI * 0.95;
  const insetPx = clamp(pickNomadQuantile(np.tcToCoastlineTiles, seed) * pxPerTile, 16, islandRx * 0.62);
  const ownTc = clampIsland({
    x: TOPO_HALF + Math.cos(ownAng) * (islandRx - insetPx),
    y: TOPO_HALF + Math.sin(ownAng) * (islandRy - insetPx),
  });

  const spreadMid = pickNomadQuantile(np.villagerSpreadTiles.midEdge, seed);
  const spreadMax = pickNomadQuantile(np.villagerSpreadTiles.maxEdge, seed);
  const vRadius = clamp(spreadMid * 0.48 * pxPerTile, 24, islandRx * 0.44);
  const vFar = clamp(spreadMax * 0.46 * pxPerTile, 32, islandRx * 0.56);
  const v1 = clampIsland({ x: ownTc.x - vRadius * 0.45, y: ownTc.y - vRadius * 0.85 }, 14);
  const v2 = clampIsland({ x: ownTc.x + vRadius * 0.62, y: ownTc.y - vRadius * 0.52 }, 14);
  const v3 = clampIsland({ x: ownTc.x - vFar * 0.22, y: ownTc.y + vFar * 0.72 }, 14);
  const villagers: readonly [TopoPoint, TopoPoint, TopoPoint] = [v1, v2, v3];

  const enemyStraightTiles = pickNomadQuantile(np.nearestEnemyTcTiles, seed);
  const enemyWalkableTiles = pickNomadQuantile(np.nearestEnemyTcWalkableTiles, seed);
  const enemyPx = clamp(enemyStraightTiles * pxPerTile, 28, islandRx * 1.38);
  const enemyTc = clampIsland({ x: ownTc.x + Math.cos(-0.22) * enemyPx, y: ownTc.y + Math.sin(-0.22) * enemyPx });
  const enemyWalkablePathD = curvedWalkablePath(ownTc, enemyTc, -1, enemyWalkableTiles / Math.max(1, enemyStraightTiles));

  let allyTc: TopoPoint | null = null;
  let allyWalkablePathD: string | null = null;
  let allyWalkableTiles: number | null = null;
  if (model.matchSize !== '1v1' && np.nearestAllyTcTiles && np.nearestAllyTcWalkableTiles) {
    const allyStraightTiles = pickNomadQuantile(np.nearestAllyTcTiles, seed);
    allyWalkableTiles = pickNomadQuantile(np.nearestAllyTcWalkableTiles, seed);
    const allyPx = clamp(allyStraightTiles * pxPerTile, 28, islandRx * 1.15);
    allyTc = clampIsland({ x: ownTc.x + Math.cos(0.72) * allyPx, y: ownTc.y + Math.sin(0.72) * allyPx });
    allyWalkablePathD = curvedWalkablePath(ownTc, allyTc, 1, allyWalkableTiles / Math.max(1, allyStraightTiles));
  }

  const secondaryTcs = SECONDARY_TC_SEEDS.slice(0, Math.max(0, model.playerCount - (allyTc ? 3 : 2))).map(([fx, fy, team]) => ({
    ...clampIsland({ x: TOPO_HALF + fx * islandRx, y: TOPO_HALF + fy * islandRy }),
    team,
  }));

  const dockAng = Math.PI * 0.74;
  const dockPoint: TopoPoint = { x: TOPO_HALF + Math.cos(dockAng) * (islandRx + 2), y: TOPO_HALF + Math.sin(dockAng) * (islandRy + 2) };
  const dockNearest1Tiles = pickNomadQuantile(np.dockToDeepFishWaterTiles.nearest1, seed);
  const dockFishTargets = [...deepFishRing]
    .sort((a, b) => Math.hypot(a.x - dockPoint.x, a.y - dockPoint.y) - Math.hypot(b.x - dockPoint.x, b.y - dockPoint.y))
    .slice(0, 3);

  const obstacles: TopoRect[] = [
    rectAround(ownTc, 14),
    rectAround(enemyTc, 14),
    rectAround(dockPoint, 13),
    ...villagers.map((v) => rectAround(v, 9)),
    ...secondaryTcs.map((t) => rectAround(t, 10)),
    { x: TOPO_VIEWBOX_SIZE - 14 - scaleBar20Px - 58, y: TOPO_VIEWBOX_SIZE - 34, width: scaleBar20Px + 66, height: 28 },
    ...(allyTc ? [rectAround(allyTc, 14)] : []),
  ];
  const rawLabels: TopoLabelBox[] = [
    makeTopoLabel('enemy-tc', `近敌TC 可走 ${formatMapTiles1(enemyWalkableTiles)} 格`, (ownTc.x + enemyTc.x) / 2, Math.min(ownTc.y, enemyTc.y) - 34, 1, 'link', { centered: true }),
    makeTopoLabel('villager-span', `3 散民中边 ${formatMapTiles1(spreadMid)} 格`, (v1.x + v2.x) / 2, Math.min(v1.y, v2.y) - 24, 2, 'surface', { centered: true }),
    makeTopoLabel('dock-fish', `首坞至深海鱼 ${formatMapTiles1(dockNearest1Tiles)} 格`, dockPoint.x - 10, dockPoint.y + 34, 3, 'accent', { centered: true }),
    makeTopoLabel('close-ring', '贴脸圈 <18 / <25 格', ownTc.x + 8, ownTc.y + close25RadiusPx + 14, 4, 'surface', { centered: true }),
    ...(allyTc && allyWalkableTiles !== null
      ? [makeTopoLabel('ally-tc', `近友TC 可走 ${formatMapTiles1(allyWalkableTiles)} 格`, (ownTc.x + allyTc.x) / 2 + 24, (ownTc.y + allyTc.y) / 2 + 24, 2, 'link', { centered: true })]
      : []),
  ];

  return {
    viewBoxSize: TOPO_VIEWBOX_SIZE,
    actualGridDim,
    pxPerTile,
    scaleBar20Px,
    islandCenter: { x: TOPO_HALF, y: TOPO_HALF },
    islandRx,
    islandRy,
    coastalBandRx: Math.max(40, islandRx - 8 * pxPerTile),
    coastalBandRy: Math.max(36, islandRy - 8 * pxPerTile),
    nearCoastBandRx: Math.max(24, islandRx - 15 * pxPerTile),
    nearCoastBandRy: Math.max(22, islandRy - 15 * pxPerTile),
    deepFishRing,
    shoreFishPoints,
    forestGroves: FOREST_SEEDS.map(([fx, fy, r]) => ({ x: TOPO_HALF + fx * islandRx, y: TOPO_HALF + fy * islandRy, r })),
    villagers,
    ownTc,
    enemyTc,
    allyTc,
    secondaryTcs,
    close18RadiusPx,
    close25RadiusPx,
    enemyWalkablePathD,
    allyWalkablePathD,
    dockPoint,
    dockFishTargets,
    labelBoxes: resolveTopoLabelCollisions(rawLabels, obstacles, { maxSteps: 40, stepPx: 6, obstacleGap: 5, labelGap: 5 }),
    enemyStraightTiles,
    enemyWalkableTiles,
    allyWalkableTiles,
    dockNearest1Tiles,
  };
}
