import { clamp, horizonDotThreshold, projectPointPure, unitVec3ToLatLng } from './math';
import type { CameraPose, ClusterPinLayout, GlobeCivItem, GlobeMarkerLayout, ProjectedPoint, SinglePinLayout, StageMetrics, Vec3 } from './types';

export const CLUSTER_ALTITUDE_THRESHOLD = 1.48;
const PIN_MIN_W = 48;
const PIN_MIN_H = 48;
const LEADER_THRESHOLD_PX = 8;

const COLLISION_MAX_ITERS = 40;
const GOLDEN_ANGLE = 2.399963229728653;
const VIEW_CLIP_MARGIN = 24;

interface WorkingNode {
  x: number;
  y: number;
}

function resolveBounds(stage: StageMetrics): { minX: number; maxX: number; minY: number; maxY: number } {
  const padX = stage.padX ?? 28;
  const defaultTop = stage.height < 460 ? 34 : 52;
  const defaultBottom = stage.height < 460 ? 44 : 104;
  const padTop = stage.padTop ?? defaultTop;
  const padBottom = stage.padBottom ?? defaultBottom;

  const minX = Math.min(padX, stage.width * 0.2);
  const maxX = Math.max(minX, stage.width - minX);
  const minY = Math.min(padTop, stage.height * 0.2);
  const maxY = Math.max(minY, stage.height - Math.min(padBottom, stage.height * 0.25));
  return { minX, maxX, minY, maxY };
}

function separateNodesAABB<T extends WorkingNode>(nodes: T[], stage: StageMetrics, minW = PIN_MIN_W, minH = PIN_MIN_H, maxIters = COLLISION_MAX_ITERS): void {
  const { minX, maxX, minY, maxY } = resolveBounds(stage);
  const count = nodes.length;
  if (count <= 1) {
    if (count === 1) {
      const only = nodes[0]!;
      only.x = clamp(only.x, minX, maxX);
      only.y = clamp(only.y, minY, maxY);
    }
    return;
  }

  for (let iter = 0; iter < maxIters; iter++) {
    let moved = false;
    for (let i = 0; i < count; i++) {
      const a = nodes[i]!;
      for (let j = i + 1; j < count; j++) {
        const b = nodes[j]!;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        if (Math.abs(dx) < 1e-3 && Math.abs(dy) < 1e-3) {
          const ang = (i * 17 + j) * GOLDEN_ANGLE;
          dx = Math.cos(ang) * 0.5;
          dy = Math.sin(ang) * 0.5;
        }
        const ox = minW - Math.abs(dx);
        const oy = minH - Math.abs(dy);
        if (ox > 0 && oy > 0) {
          if (ox <= oy) {
            const push = ox * 0.52 * (dx >= 0 ? 1 : -1);
            a.x -= push;
            b.x += push;
          } else {
            const push = oy * 0.52 * (dy >= 0 ? 1 : -1);
            a.y -= push;
            b.y += push;
          }
          moved = true;
        }
      }
    }
    for (let i = 0; i < count; i++) {
      const node = nodes[i]!;
      node.x = clamp(node.x, minX, maxX);
      node.y = clamp(node.y, minY, maxY);
    }
    if (!moved) break;
  }
}

/**
 * 近景全展开 AABB 48x48 最小穿透轴迭代分离避让算法。
 * 确保全部 44x44 点击盒 0 重叠，并在位移超过 8px 时标记绘制引线。
 */
export function resolvePinCollisions(pins: readonly SinglePinLayout[], stage: StageMetrics): SinglePinLayout[] {
  const working: SinglePinLayout[] = pins.map((pin) => ({ ...pin }));
  separateNodesAABB(working, stage, PIN_MIN_W, PIN_MIN_H, COLLISION_MAX_ITERS);
  for (const pin of working) {
    pin.leader = Math.hypot(pin.x - pin.anchorX, pin.y - pin.anchorY) > LEADER_THRESHOLD_PX;
  }
  return working;
}

interface VisibleCandidate {
  item: GlobeCivItem;
  x: number;
  y: number;
  dot: number;
  matched: boolean;
  selected: boolean;
}

interface RawCluster {
  members: VisibleCandidate[];
  sumX: number;
  sumY: number;
  sumVecX: number;
  sumVecY: number;
  sumVecZ: number;
}

export function computeGlobeMarkers(
  items: readonly GlobeCivItem[],
  pose: CameraPose,
  stage: StageMetrics,
  matchedSet: ReadonlySet<string>,
  filterActive: boolean,
  selectedEn: string | null,
  projectFn?: (point: Vec3) => ProjectedPoint,
): GlobeMarkerLayout[] {
  if (stage.width < 60 || stage.height < 60) return [];
  const threshold = horizonDotThreshold(pose.altitude);
  const project = projectFn ?? ((point: Vec3) => projectPointPure(point, pose, stage.width, stage.height));

  const visible: VisibleCandidate[] = [];
  for (const item of items) {
    const projected = project(item.unitVec);
    if (projected.dot <= threshold) continue;
    if (projected.ndcZ > 1) continue;
    if (
      projected.x < VIEW_CLIP_MARGIN ||
      projected.x > stage.width - VIEW_CLIP_MARGIN ||
      projected.y < VIEW_CLIP_MARGIN ||
      projected.y > stage.height - VIEW_CLIP_MARGIN
    ) {
      continue;
    }
    const en = item.civ.en;
    visible.push({
      item,
      x: projected.x,
      y: projected.y,
      dot: projected.dot,
      matched: !filterActive || matchedSet.has(en),
      selected: selectedEn === en,
    });
  }

  if (pose.altitude <= CLUSTER_ALTITUDE_THRESHOLD) {
    const singles: SinglePinLayout[] = visible.map((c) => ({
      kind: 'pin',
      id: c.item.civ.en,
      en: c.item.civ.en,
      anchorX: c.x,
      anchorY: c.y,
      x: c.x,
      y: c.y,
      matched: c.matched,
      selected: c.selected,
      leader: false,
    }));
    return resolvePinCollisions(singles, stage);
  }

  // 远景动态聚合：按优先级排种（已选中 -> 筛选命中 -> 靠近球面正中）
  const sorted = [...visible].sort((a, b) => {
    if (a.selected !== b.selected) return a.selected ? -1 : 1;
    if (filterActive && a.matched !== b.matched) return a.matched ? -1 : 1;
    return b.dot - a.dot || a.item.civ.en.localeCompare(b.item.civ.en, 'en');
  });

  const clusterRadius = clamp(42 + (pose.altitude - CLUSTER_ALTITUDE_THRESHOLD) * 18, 42, 64);
  const clusters: RawCluster[] = [];

  for (const cand of sorted) {
    // 唯一筛选命中或已选中文明保持独立可点，不被吞入非目标聚合簇
    const forceSolo = cand.selected || (filterActive && matchedSet.size === 1 && cand.matched);
    let target: RawCluster | null = null;
    if (!forceSolo) {
      let bestDist = clusterRadius;
      for (const cluster of clusters) {
        const leader = cluster.members[0]!;
        if (leader.selected || (filterActive && matchedSet.size === 1 && leader.matched)) continue;
        const cx = cluster.sumX / cluster.members.length;
        const cy = cluster.sumY / cluster.members.length;
        const dist = Math.hypot(cand.x - cx, cand.y - cy);
        if (dist <= bestDist) {
          bestDist = dist;
          target = cluster;
        }
      }
    }
    if (target) {
      target.members.push(cand);
      target.sumX += cand.x;
      target.sumY += cand.y;
      target.sumVecX += cand.item.unitVec.x;
      target.sumVecY += cand.item.unitVec.y;
      target.sumVecZ += cand.item.unitVec.z;
    } else {
      clusters.push({
        members: [cand],
        sumX: cand.x,
        sumY: cand.y,
        sumVecX: cand.item.unitVec.x,
        sumVecY: cand.item.unitVec.y,
        sumVecZ: cand.item.unitVec.z,
      });
    }
  }

  const markers: GlobeMarkerLayout[] = clusters.map((cluster) => {
    if (cluster.members.length === 1) {
      const only = cluster.members[0]!;
      return {
        kind: 'pin',
        id: only.item.civ.en,
        en: only.item.civ.en,
        anchorX: only.x,
        anchorY: only.y,
        x: only.x,
        y: only.y,
        matched: only.matched,
        selected: only.selected,
        leader: false,
      } satisfies SinglePinLayout;
    }
    const membersSorted = [...cluster.members].sort((a, b) => a.item.civ.en.localeCompare(b.item.civ.en, 'en'));
    const rep = cluster.members[0]!;
    const matchedCount = cluster.members.reduce((acc, item) => acc + (item.matched ? 1 : 0), 0);
    const centroid = unitVec3ToLatLng({ x: cluster.sumVecX, y: cluster.sumVecY, z: cluster.sumVecZ });
    return {
      kind: 'cluster',
      id: `cluster:${membersSorted.map((m) => m.item.civ.en).join(',')}`,
      representativeEn: rep.item.civ.en,
      members: membersSorted.map((m) => m.item.civ.en),
      matchedCount,
      totalCount: cluster.members.length,
      x: cluster.sumX / cluster.members.length,
      y: cluster.sumY / cluster.members.length,
      lat: centroid.lat,
      lng: centroid.lng,
    } satisfies ClusterPinLayout;
  });

  // 远景轻度分离，防止聚合胶囊与独立盾牌发生贴边碰撞
  separateNodesAABB(markers, stage, 46, 46, 12);
  for (const marker of markers) {
    if (marker.kind === 'pin') {
      marker.leader = Math.hypot(marker.x - marker.anchorX, marker.y - marker.anchorY) > LEADER_THRESHOLD_PX;
    }
  }
  return markers;
}
