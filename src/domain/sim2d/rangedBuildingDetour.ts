/**
 * 远程单位遇静态建筑的确定性局部侧向绕行几何求解器。
 * 纯领域模块：仅读取运行时实体坐标与碰撞半径，不依赖 React、目录数据、阵型序号或空间网格扫描顺序。
 */
import type { Sim2dRuntimeUnit } from './types';

const EPS = 1e-9;

export const RANGED_DETOUR_CONSTANTS = {
  /** 路径段阻挡检测的微小安全垫（格）：小于手推炮穿双堡 0.10 格单侧余量，避免擦边碰撞 */
  BLOCK_PAD: 0.02,
  /** C-space 连通分量合并安全垫（格）：间隙小于单位可通过直径加该垫时合并阻挡团 */
  CLUSTER_PAD: 0.02,
  /** 外切线绕行目标半径安全垫（格）：消除硬碰撞推回抖动 */
  DETOUR_PAD: 0.03,
  /** 共线/等距选边平手容差（格） */
  TIE_EPS: 1e-6,
  /** 绕行最大偏转角（弧度）：允许凹槽脱困，同时防止完全倒车震荡 */
  MAX_DETOUR_ANGLE: Math.PI * 0.72,
} as const;

interface DetourCandidate {
  readonly b: Sim2dRuntimeUnit;
  readonly proj: number;
  readonly lat: number;
  readonly rHard: number;
  readonly blocks: boolean;
  readonly tEntry: number;
  readonly sameSideRank: number;
}

function compareCandidateOrder(a: DetourCandidate, b: DetourCandidate): number {
  if (Math.abs(a.proj - b.proj) > EPS) return a.proj - b.proj;
  const ay = Math.abs(a.b.y);
  const by = Math.abs(b.b.y);
  if (Math.abs(ay - by) > EPS) return ay - by;
  if (Math.abs(a.b.y - b.b.y) > EPS) return a.b.y - b.b.y;
  if (Math.abs(a.b.combatRadius - b.b.combatRadius) > EPS) return b.b.combatRadius - a.b.combatRadius;
  if (a.sameSideRank !== b.sameSideRank) return a.sameSideRank - b.sameSideRank;
  const alat = Math.abs(a.lat);
  const blat = Math.abs(b.lat);
  if (Math.abs(alat - blat) > EPS) return alat - blat;
  if (Math.abs(a.lat - b.lat) > EPS) return a.lat - b.lat;
  return 0;
}

/**
 * 计算远程单位朝目标直线推进时的静态建筑绕行方向。
 * edgeDist 必须与调用方停步判定使用同一份轮廓边到边距离；无阻挡时原方向逐比特返回。
 */
export function computeRangedBuildingDetour(
  u: Sim2dRuntimeUnit,
  target: Sim2dRuntimeUnit,
  dirX: number,
  dirY: number,
  edgeDist: number,
  fireStopDist: number,
  aliveBuildings: readonly Sim2dRuntimeUnit[],
  chokeHalfWidth?: number,
  out?: [number, number],
): [number, number] {
  const result: [number, number] = out ?? [0, 0];
  result[0] = dirX;
  result[1] = dirY;
  if (aliveBuildings.length === 0) return result;

  const travelDist = Math.max(0, edgeDist - fireStopDist);
  if (travelDist <= 1e-6) return result;

  const lx = -u.sideSign * dirY;
  const ly = u.sideSign * dirX;

  let anyBlocked = false;
  for (let i = 0; i < aliveBuildings.length; i++) {
    const b = aliveBuildings[i]!;
    if (!b.alive || b.entityKind !== 'building' || b.id === target.id) continue;
    const ox = b.x - u.x;
    const oy = b.y - u.y;
    const proj = ox * dirX + oy * dirY;
    if (proj <= 1e-6) continue;
    const lat = ox * lx + oy * ly;
    const rHard = u.combatRadius + b.combatRadius;
    const rBlock = rHard + RANGED_DETOUR_CONSTANTS.BLOCK_PAD;
    const tClosest = Math.min(travelDist, proj);
    const dProj = proj - tClosest;
    const segDist2 = dProj * dProj + lat * lat;
    if (segDist2 < rBlock * rBlock) {
      anyBlocked = true;
      break;
    }
  }
  if (!anyBlocked) return result;

  const cands: DetourCandidate[] = [];
  for (let i = 0; i < aliveBuildings.length; i++) {
    const b = aliveBuildings[i]!;
    if (!b.alive || b.entityKind !== 'building' || b.id === target.id) continue;
    const ox = b.x - u.x;
    const oy = b.y - u.y;
    const proj = ox * dirX + oy * dirY;
    const lat = ox * lx + oy * ly;
    const rHard = u.combatRadius + b.combatRadius;
    const rBlock = rHard + RANGED_DETOUR_CONSTANTS.BLOCK_PAD;
    let blocks = false;
    let tEntry = Number.POSITIVE_INFINITY;
    if (proj > 1e-6) {
      const tClosest = Math.min(travelDist, proj);
      const dProj = proj - tClosest;
      const segDist2 = dProj * dProj + lat * lat;
      if (segDist2 < rBlock * rBlock) {
        blocks = true;
        const chordHalf = Math.sqrt(Math.max(0, rBlock * rBlock - lat * lat));
        tEntry = Math.max(0, proj - chordHalf);
      }
    }
    cands.push({ b, proj, lat, rHard, blocks, tEntry, sameSideRank: b.side === u.side ? 0 : 1 });
  }
  if (cands.length === 0) return result;
  if (cands.length > 1) cands.sort(compareCandidateOrder);

  let primaryIdx = -1;
  for (let i = 0; i < cands.length; i++) {
    const c = cands[i]!;
    if (!c.blocks) continue;
    if (primaryIdx < 0 || c.tEntry < cands[primaryIdx]!.tEntry - EPS) primaryIdx = i;
  }
  if (primaryIdx < 0) return result;

  const inCluster = new Array<boolean>(cands.length).fill(false);
  inCluster[primaryIdx] = true;
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < cands.length; i++) {
      if (inCluster[i]) continue;
      const ci = cands[i]!;
      for (let j = 0; j < cands.length; j++) {
        if (!inCluster[j]) continue;
        const cj = cands[j]!;
        if (Math.hypot(ci.b.x - cj.b.x, ci.b.y - cj.b.y) < ci.rHard + cj.rHard + RANGED_DETOUR_CONSTANTS.CLUSTER_PAD) {
          inCluster[i] = true;
          changed = true;
          break;
        }
      }
    }
  }

  let minLat = Number.POSITIVE_INFINITY;
  let maxLat = Number.NEGATIVE_INFINITY;
  let clusterMinY = Number.POSITIVE_INFINITY;
  let clusterMaxY = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < cands.length; i++) {
    if (!inCluster[i]) continue;
    const c = cands[i]!;
    if (c.lat - c.rHard < minLat) minLat = c.lat - c.rHard;
    if (c.lat + c.rHard > maxLat) maxLat = c.lat + c.rHard;
    if (c.b.y - c.rHard < clusterMinY) clusterMinY = c.b.y - c.rHard;
    if (c.b.y + c.rHard > clusterMaxY) clusterMaxY = c.b.y + c.rHard;
  }
  const clearPlus = Math.max(0, maxLat);
  const clearMinus = Math.max(0, -minLat);

  let canPassPlus = true;
  let canPassMinus = true;
  let maxY = Number.POSITIVE_INFINITY;
  if (chokeHalfWidth !== undefined) {
    maxY = Math.max(0, chokeHalfWidth - u.collisionRadius);
    const canPassTop = clusterMaxY <= maxY + 1e-6;
    const canPassBot = clusterMinY >= -maxY - 1e-6;
    if (Math.abs(ly) > 1e-6) {
      canPassPlus = ly > 0 ? canPassTop : canPassBot;
      canPassMinus = ly > 0 ? canPassBot : canPassTop;
    }
  }
  if (!canPassPlus && !canPassMinus) return result;

  let sideDir: 1 | -1;
  if (canPassPlus && !canPassMinus) sideDir = 1;
  else if (!canPassPlus && canPassMinus) sideDir = -1;
  else if (Math.abs(clearPlus - clearMinus) > RANGED_DETOUR_CONSTANTS.TIE_EPS) sideDir = clearPlus < clearMinus ? 1 : -1;
  else sideDir = 1;

  let reqTheta = 0;
  for (let i = 0; i < cands.length; i++) {
    if (!inCluster[i]) continue;
    const c = cands[i]!;
    const sideLat = sideDir * c.lat;
    if (c.proj <= -EPS && sideLat <= EPS) continue;
    if (c.proj <= -c.rHard) continue;

    let pad: number = RANGED_DETOUR_CONSTANTS.DETOUR_PAD;
    if (chokeHalfWidth !== undefined && Math.abs(ly) > 1e-6) {
      const goingTop = (ly > 0 ? sideDir : -sideDir) > 0;
      const wallMargin = goingTop ? maxY - (c.b.y + c.rHard) : c.b.y - c.rHard + maxY;
      pad = Math.max(0, Math.min(RANGED_DETOUR_CONSTANTS.DETOUR_PAD, wallMargin * 0.5));
    }
    const rSteer = c.rHard + pad;
    const distC = Math.hypot(c.proj, c.lat);
    if (distC <= EPS) {
      reqTheta = Math.max(reqTheta, Math.PI / 2);
      continue;
    }
    const centerAngle = Math.atan2(sideLat, c.proj);
    let halfAngle: number;
    if (distC > rSteer) {
      halfAngle = Math.asin(Math.min(1, rSteer / distC));
    } else {
      const penetration = (rSteer - distC) / Math.max(EPS, rSteer);
      halfAngle = Math.PI / 2 + Math.min(0.25, penetration * 0.5);
    }
    const angleNeeded = centerAngle + halfAngle;
    if (angleNeeded > reqTheta) reqTheta = angleNeeded;
  }

  if (reqTheta <= 1e-6) return result;
  const theta = Math.min(RANGED_DETOUR_CONSTANTS.MAX_DETOUR_ANGLE, reqTheta);
  const cosT = Math.cos(theta);
  const sinT = Math.sin(theta) * sideDir;
  const mx = cosT * dirX + sinT * lx;
  const my = cosT * dirY + sinT * ly;
  const norm = Math.hypot(mx, my);
  if (norm <= EPS) return result;
  result[0] = mx / norm;
  result[1] = my / norm;
  return result;
}
