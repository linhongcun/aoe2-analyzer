import type { CameraPose, GeoRegion, ProjectedPoint, Vec3 } from './types';

export const GLOBE_FOV_DEG = 42;
export const MIN_ALTITUDE = 0.72;
export const MAX_ALTITUDE = 3.1;
const MIN_LAT = -72;
const MAX_LAT = 76;
const HORIZON_MARGIN = 0.04;

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const CAMERA_NEAR = 0.1;
const CAMERA_FAR = 100;

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function normalizeLng(lng: number): number {
  let wrapped = ((((lng + 180) % 360) + 360) % 360) - 180;
  if (wrapped === -180) wrapped = 180;
  return wrapped;
}

function shortestLngDelta(fromLng: number, toLng: number): number {
  let delta = normalizeLng(toLng) - normalizeLng(fromLng);
  if (delta > 180) delta -= 360;
  if (delta < -180) delta += 360;
  return delta;
}

export function clampPose(pose: CameraPose): CameraPose {
  return {
    lat: clamp(pose.lat, MIN_LAT, MAX_LAT),
    lng: normalizeLng(pose.lng),
    altitude: clamp(pose.altitude, MIN_ALTITUDE, MAX_ALTITUDE),
  };
}

/**
 * 将经纬度转换为与 Three.js SphereGeometry UV 严格对齐的单位球面坐标。
 * 基准点：(0, 0) -> (+1, 0, 0)；(0, +90E) -> (0, 0, -1)；(0, -90W) -> (0, 0, +1)；(+90N, 0) -> (0, +1, 0)。
 */
export function latLngToUnitVec3(lat: number, lng: number): Vec3 {
  const phi = (90 - lat) * DEG2RAD;
  const theta = (lng + 180) * DEG2RAD;
  const sinPhi = Math.sin(phi);
  return {
    x: -sinPhi * Math.cos(theta),
    y: Math.cos(phi),
    z: sinPhi * Math.sin(theta),
  };
}

export function unitVec3ToLatLng(vec: Vec3): { lat: number; lng: number } {
  const len = Math.hypot(vec.x, vec.y, vec.z) || 1;
  const x = vec.x / len;
  const y = clamp(vec.y / len, -1, 1);
  const z = vec.z / len;
  const lat = Math.asin(y) * RAD2DEG;
  const theta = Math.atan2(z, -x);
  const lng = normalizeLng(theta * RAD2DEG - 180);
  return { lat, lng };
}

export function dotVec3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function crossVec3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function normalizeVec3(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

/** 单位球在相机距离 d = 1 + altitude 处的精确透视地平线余弦阈值。 */
export function horizonDotThreshold(altitude: number, margin = HORIZON_MARGIN): number {
  return 1 / (1 + altitude) + margin;
}

export function cameraPositionFromPose(pose: CameraPose): Vec3 {
  const unit = latLngToUnitVec3(pose.lat, pose.lng);
  const dist = 1 + pose.altitude;
  return { x: unit.x * dist, y: unit.y * dist, z: unit.z * dist };
}

/** 与 Three.js PerspectiveCamera(42, w/h, 0.1, 100) 对齐的纯函数投影器，供测试与渲染共用。 */
export function projectPointPure(point: Vec3, pose: CameraPose, width: number, height: number, fovDeg = GLOBE_FOV_DEG): ProjectedPoint {
  const camUnit = latLngToUnitVec3(pose.lat, pose.lng);
  const dist = 1 + pose.altitude;
  const camPos = { x: camUnit.x * dist, y: camUnit.y * dist, z: camUnit.z * dist };
  const forward = { x: -camUnit.x, y: -camUnit.y, z: -camUnit.z };
  const right = normalizeVec3(crossVec3(forward, { x: 0, y: 1, z: 0 }));
  const up = crossVec3(right, forward);

  const rel = { x: point.x - camPos.x, y: point.y - camPos.y, z: point.z - camPos.z };
  const vx = dotVec3(rel, right);
  const vy = dotVec3(rel, up);
  const vz = dotVec3(rel, forward);

  const safeVz = vz > 1e-4 ? vz : 1e-4;
  const f = 1 / Math.tan((fovDeg * DEG2RAD) / 2);
  const aspect = Math.max(1, width) / Math.max(1, height);
  const ndcX = (vx * (f / aspect)) / safeVz;
  const ndcY = (vy * f) / safeVz;
  const ndcZ = vz <= 0 ? 2 : ((CAMERA_FAR + CAMERA_NEAR) * vz - 2 * CAMERA_FAR * CAMERA_NEAR) / ((CAMERA_FAR - CAMERA_NEAR) * vz);

  return {
    x: (ndcX * 0.5 + 0.5) * width,
    y: (-ndcY * 0.5 + 0.5) * height,
    ndcZ,
    dot: dotVec3(point, camUnit),
  };
}

export function interpolatePose(from: CameraPose, to: CameraPose, progress: number): CameraPose {
  const t = clamp(progress, 0, 1);
  const eased = 1 - Math.pow(1 - t, 3);
  const dLng = shortestLngDelta(from.lng, to.lng);
  const arcBoost = Math.sin(Math.PI * eased) * Math.min(0.45, Math.hypot(to.lat - from.lat, dLng) / 220);
  return clampPose({
    lat: from.lat + (to.lat - from.lat) * eased,
    lng: from.lng + dLng * eased,
    altitude: from.altitude + (to.altitude - from.altitude) * eased + arcBoost,
  });
}

function angularDistanceDeg(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const va = latLngToUnitVec3(aLat, aLng);
  const vb = latLngToUnitVec3(bLat, bLng);
  return Math.acos(clamp(dotVec3(va, vb), -1, 1)) * RAD2DEG;
}

/** 选中文明时略微偏移镜头，确保桌面右侧探索浮卡或手机底部抽屉不遮挡目标盾牌。 */
export function focusPoseForCard(lat: number, lng: number, isMobile: boolean, altitude = 1.24): CameraPose {
  if (isMobile) {
    return clampPose({
      lat: lat - 11.5,
      lng,
      altitude: Math.min(altitude, 1.32),
    });
  }
  return clampPose({
    lat,
    lng: lng + 7.5,
    altitude: Math.min(altitude, 1.24),
  });
}

export function findMatchingRegion(pose: CameraPose, regions: readonly GeoRegion[]): GeoRegion | null {
  let best: GeoRegion | null = null;
  let bestDist = Infinity;
  for (const region of regions) {
    const dist = angularDistanceDeg(pose.lat, pose.lng, region.camera.lat, region.camera.lng);
    const altDiff = Math.abs(pose.altitude - region.camera.altitude);
    if (dist <= 11 && altDiff <= 0.25 && dist < bestDist) {
      best = region;
      bestDist = dist;
    }
  }
  return best;
}
