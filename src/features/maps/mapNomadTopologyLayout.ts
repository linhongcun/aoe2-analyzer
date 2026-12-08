/**
 * 标准游牧（Nomad · 环海陆岛）单幅 2D 统计拓扑纯布局引擎（Issue 1998）。
 * 零 React / 零 CORE / 零 ECO；固定 420×420 viewBox，贴脸圈与 20 格比例尺严格等比缩放，
 * 全实体与比例尺传入 resolveTopoLabelCollisions 保障 4 规模 × 3 分位 = 12 组 0 叠字 0 出界。
 */
import { formatMapTiles1 } from '../../domain/mapMetricFormat';
import type { DistanceTier, MapPhysicalModel } from '../../domain/mapModelTypes';
import { pickNomadQuantile } from './mapNomadFormat';
import { makeTopoLabel, resolveTopoLabelCollisions, TOPO_VIEWBOX_SIZE, type TopoLabelBox, type TopoPoint, type TopoRect } from './mapTopologyShared';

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

const CENTER = TOPO_VIEWBOX_SIZE / 2;
const MAP_DRAW_SPAN_PX = 368;

function clampPoint(p: TopoPoint, margin = 22): TopoPoint {
  return {
    x: Math.max(margin, Math.min(TOPO_VIEWBOX_SIZE - margin, p.x)),
    y: Math.max(margin, Math.min(TOPO_VIEWBOX_SIZE - margin, p.y)),
  };
}

function clampInsideEllipse(p: TopoPoint, cx: number, cy: number, rx: number, ry: number, inset = 12): TopoPoint {
  const erx = Math.max(18, rx - inset);
  const ery = Math.max(18, ry - inset);
  const dx = (p.x - cx) / erx;
  const dy = (p.y - cy) / ery;
  const norm = Math.hypot(dx, dy);
  if (norm <= 1) return p;
  return { x: cx + (dx / norm) * erx, y: cy + (dy / norm) * ery };
}

function curvedWalkablePath(a: TopoPoint, b: TopoPoint, bendSign: number, ratio: number): string {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.max(1, Math.hypot(dx, dy));
  const nx = -dy / len;
  const ny = dx / len;
  const sag = Math.min(34, Math.max(10, len * Math.min(0.28, Math.max(0.12, (ratio - 1) * 1.4 + 0.12))));
  const cx = mx + nx * sag * bendSign;
  const cy = my + ny * sag * bendSign;
  return `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
}

function rectAround(p: TopoPoint, halfW: number, halfH = halfW): TopoRect {
  return { x: p.x - halfW, y: p.y - halfH, width: halfW * 2, height: halfH * 2 };
}

export function buildNomadTopologyLayout(model: MapPhysicalModel, seed: DistanceTier): NomadTopologyLayout | null {
  const np = model.nomadProfile;
  if (!np) return null;

  const actualGridDim = np.actualGridDimensionTiles;
  const pxPerTile = MAP_DRAW_SPAN_PX / actualGridDim;
  const scaleBar20Px = 20 * pxPerTile;
  const close18RadiusPx = 18 * pxPerTile;
  const close25RadiusPx = 25 * pxPerTile;

  const seaRatio = Math.max(0.18, Math.min(0.55, pickNomadQuantile(np.seaAreaRatio, seed)));
  const landRadiusFactor = Math.sqrt(1 - seaRatio);
  const islandRx = Math.round(Math.min(156, Math.max(118, (MAP_DRAW_SPAN_PX / 2) * landRadiusFactor * 0.98)));
  const islandRy = Math.round(islandRx * 0.93);
  const islandCenter: TopoPoint = { x: CENTER, y: CENTER };

  const coastalBandRx = Math.max(40, islandRx - 8 * pxPerTile);
  const coastalBandRy = Math.max(36, islandRy - 8 * pxPerTile);
  const nearCoastBandRx = Math.max(24, islandRx - 15 * pxPerTile);
  const nearCoastBandRy = Math.max(22, islandRy - 15 * pxPerTile);

  // Outer deep fish ring (14 points in outer sea)
  const deepFishRing: TopoPoint[] = [];
  for (let i = 0; i < 14; i++) {
    const ang = (i / 14) * Math.PI * 2 + 0.18;
    const rx = Math.min(194, islandRx + 24 + (i % 2) * 10);
    const ry = Math.min(192, islandRy + 22 + ((i + 1) % 2) * 10);
    deepFishRing.push(clampPoint({ x: CENTER + Math.cos(ang) * rx, y: CENTER + Math.sin(ang) * ry }, 16));
  }

  // Shore fish hugging the coastline (10 points)
  const shoreFishPoints: TopoPoint[] = [];
  for (let i = 0; i < 10; i++) {
    const ang = (i / 10) * Math.PI * 2 + 0.35;
    shoreFishPoints.push({
      x: CENTER + Math.cos(ang) * (islandRx + 6),
      y: CENTER + Math.sin(ang) * (islandRy + 6),
    });
  }

  // Scattered interior forest groves (zero walls / zero gates)
  const forestSeeds: readonly (readonly [number, number, number])[] = [
    [-0.48, -0.45, 16],
    [0.08, -0.62, 15],
    [0.54, -0.32, 17],
    [0.42, 0.48, 16],
    [-0.12, 0.58, 14],
    [-0.62, 0.12, 13],
  ];
  const forestGroves = forestSeeds.map(([fx, fy, r]) => ({
    x: CENTER + fx * islandRx,
    y: CENTER + fy * islandRy,
    r,
  }));

  // Own TC positioned using tcToCoastlineTiles inset from WNW coastline
  const tcCoastTiles = pickNomadQuantile(np.tcToCoastlineTiles, seed);
  const ownAng = Math.PI * 0.95;
  const coastOwnX = CENTER + Math.cos(ownAng) * islandRx;
  const coastOwnY = CENTER + Math.sin(ownAng) * islandRy;
  const insetPx = Math.min(islandRx * 0.62, Math.max(16, tcCoastTiles * pxPerTile));
  const ownTc = clampInsideEllipse(
    { x: coastOwnX - Math.cos(ownAng) * insetPx, y: coastOwnY - Math.sin(ownAng) * insetPx },
    CENTER,
    CENTER,
    islandRx,
    islandRy,
    18,
  );

  // 3 scattered villagers triangle scaled from villagerSpreadTiles
  const spreadMid = pickNomadQuantile(np.villagerSpreadTiles.midEdge, seed);
  const spreadMax = pickNomadQuantile(np.villagerSpreadTiles.maxEdge, seed);
  const vRadius = Math.min(islandRx * 0.44, Math.max(24, (spreadMid * 0.48) * pxPerTile));
  const vFar = Math.min(islandRx * 0.56, Math.max(32, (spreadMax * 0.46) * pxPerTile));
  const v1 = clampInsideEllipse({ x: ownTc.x - vRadius * 0.45, y: ownTc.y - vRadius * 0.85 }, CENTER, CENTER, islandRx, islandRy, 14);
  const v2 = clampInsideEllipse({ x: ownTc.x + vRadius * 0.62, y: ownTc.y - vRadius * 0.52 }, CENTER, CENTER, islandRx, islandRy, 14);
  const v3 = clampInsideEllipse({ x: ownTc.x - vFar * 0.22, y: ownTc.y + vFar * 0.72 }, CENTER, CENTER, islandRx, islandRy, 14);
  const villagers: readonly [TopoPoint, TopoPoint, TopoPoint] = [v1, v2, v3];

  // Nearest enemy TC positioned along ENE axis by straight distance
  const enemyStraightTiles = pickNomadQuantile(np.nearestEnemyTcTiles, seed);
  const enemyWalkableTiles = pickNomadQuantile(np.nearestEnemyTcWalkableTiles, seed);
  const enemyPx = Math.min(islandRx * 1.38, Math.max(28, enemyStraightTiles * pxPerTile));
  const enemyAng = -0.22;
  const enemyTc = clampInsideEllipse(
    { x: ownTc.x + Math.cos(enemyAng) * enemyPx, y: ownTc.y + Math.sin(enemyAng) * enemyPx },
    CENTER,
    CENTER,
    islandRx,
    islandRy,
    18,
  );
  const enemyWalkablePathD = curvedWalkablePath(ownTc, enemyTc, -1, enemyWalkableTiles / Math.max(1, enemyStraightTiles));

  // Nearest ally TC for 2v2-4v4
  let allyTc: TopoPoint | null = null;
  let allyWalkablePathD: string | null = null;
  let allyWalkableTiles: number | null = null;
  if (model.matchSize !== '1v1' && np.nearestAllyTcTiles && np.nearestAllyTcWalkableTiles) {
    const allyStraightTiles = pickNomadQuantile(np.nearestAllyTcTiles, seed);
    allyWalkableTiles = pickNomadQuantile(np.nearestAllyTcWalkableTiles, seed);
    const allyPx = Math.min(islandRx * 1.15, Math.max(28, allyStraightTiles * pxPerTile));
    const allyAng = 0.72;
    allyTc = clampInsideEllipse(
      { x: ownTc.x + Math.cos(allyAng) * allyPx, y: ownTc.y + Math.sin(allyAng) * allyPx },
      CENTER,
      CENTER,
      islandRx,
      islandRy,
      18,
    );
    allyWalkablePathD = curvedWalkablePath(ownTc, allyTc, 1, allyWalkableTiles / Math.max(1, allyStraightTiles));
  }

  // Irregular scattered secondary TCs for team games (strictly non-ring)
  const secondarySeeds: readonly (readonly [number, number, 'ally' | 'enemy'])[] = [
    [0.52, 0.34, 'enemy'],
    [-0.14, -0.52, 'ally'],
    [0.26, -0.46, 'enemy'],
    [-0.36, 0.52, 'ally'],
    [0.64, -0.02, 'enemy'],
    [0.06, 0.42, 'ally'],
  ];
  const extraCount = Math.max(0, model.playerCount - (allyTc ? 3 : 2));
  const secondaryTcs = secondarySeeds.slice(0, extraCount).map(([fx, fy, team]) => ({
    ...clampInsideEllipse({ x: CENTER + fx * islandRx, y: CENTER + fy * islandRy }, CENTER, CENTER, islandRx, islandRy, 18),
    team,
  }));

  // Southwest dock on shoreline + water lines to nearest 1-3 deep fish
  const dockAng = Math.PI * 0.74;
  const dockPoint: TopoPoint = {
    x: CENTER + Math.cos(dockAng) * (islandRx + 2),
    y: CENTER + Math.sin(dockAng) * (islandRy + 2),
  };
  const dockNearest1Tiles = pickNomadQuantile(np.dockToDeepFishWaterTiles.nearest1, seed);
  const dockFishTargets = [...deepFishRing]
    .sort((a, b) => Math.hypot(a.x - dockPoint.x, a.y - dockPoint.y) - Math.hypot(b.x - dockPoint.x, b.y - dockPoint.y))
    .slice(0, 3);

  // Obstacles: TCs, villagers, dock, scale bar, secondary TCs
  const obstacles: TopoRect[] = [
    rectAround(ownTc, 14),
    rectAround(enemyTc, 14),
    rectAround(dockPoint, 13),
    ...villagers.map((v) => rectAround(v, 9)),
    ...secondaryTcs.map((t) => rectAround(t, 10)),
    { x: TOPO_VIEWBOX_SIZE - 14 - scaleBar20Px - 58, y: TOPO_VIEWBOX_SIZE - 34, width: scaleBar20Px + 66, height: 28 },
  ];
  if (allyTc) obstacles.push(rectAround(allyTc, 14));

  // Strictly 4-5 concise focused pills (Chinese 至, zero →)
  const rawLabels: TopoLabelBox[] = [
    makeTopoLabel(
      'enemy-tc',
      `近敌TC 可走 ${formatMapTiles1(enemyWalkableTiles)} 格`,
      (ownTc.x + enemyTc.x) / 2,
      Math.min(ownTc.y, enemyTc.y) - 34,
      1,
      'link',
      { centered: true },
    ),
    makeTopoLabel(
      'villager-span',
      `3 散民中边 ${formatMapTiles1(spreadMid)} 格`,
      (v1.x + v2.x) / 2,
      Math.min(v1.y, v2.y) - 24,
      2,
      'surface',
      { centered: true },
    ),
    makeTopoLabel(
      'dock-fish',
      `首坞至深海鱼 ${formatMapTiles1(dockNearest1Tiles)} 格`,
      dockPoint.x - 10,
      dockPoint.y + 34,
      3,
      'accent',
      { centered: true },
    ),
    makeTopoLabel(
      'close-ring',
      '贴脸圈 <18 / <25 格',
      ownTc.x + 8,
      ownTc.y + close25RadiusPx + 14,
      4,
      'surface',
      { centered: true },
    ),
  ];
  if (allyTc && allyWalkableTiles !== null) {
    rawLabels.push(
      makeTopoLabel(
        'ally-tc',
        `近友TC 可走 ${formatMapTiles1(allyWalkableTiles)} 格`,
        (ownTc.x + allyTc.x) / 2 + 24,
        (ownTc.y + allyTc.y) / 2 + 24,
        2,
        'link',
        { centered: true },
      ),
    );
  }

  const labelBoxes = resolveTopoLabelCollisions(rawLabels, obstacles, {
    maxSteps: 40,
    stepPx: 6,
    obstacleGap: 5,
    labelGap: 5,
  });

  return {
    viewBoxSize: TOPO_VIEWBOX_SIZE,
    actualGridDim,
    pxPerTile,
    scaleBar20Px,
    islandCenter,
    islandRx,
    islandRy,
    coastalBandRx,
    coastalBandRy,
    nearCoastBandRx,
    nearCoastBandRy,
    deepFishRing,
    shoreFishPoints,
    forestGroves,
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
    labelBoxes,
    enemyStraightTiles,
    enemyWalkableTiles,
    allyWalkableTiles,
    dockNearest1Tiles,
  };
}
