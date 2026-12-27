/**
 * 确定性战场镜头纯函数（V4 Fast + 严格镜像对称全并列代表点收集，零 React、零 DOM 依赖）。
 * - 双侧前沿目标盒 + 全并列最优键 (d2, |y|, y, |x|) 真实代表单位包含，消除扫描顺序偏置。
 * - 高斯零相位平滑 + 对称双向平移限速 (3.5 格/秒) + 联合全景壁限速 (3.5 格/秒，正交合速度 <= 4.95 < 6.0)。
 * - 热循环零 JS 对象/数组分配，全部使用预分配 Float32Array + TypedArray.sort。
 */
import { SIM2D_UNIT_FRAME_STRIDE, SIM2D_UNIT_STATE, type Sim2dReplay } from './types';

export const SIM2D_CAMERA_DEFAULTS = {
  MAX_AUTO_ZOOM: 3.0,
  MAX_MANUAL_ZOOM: 5.0,
  MIN_HALF_W: 5.0,
  SIGMA_SEC: 1.2,
  WINDOW_SEC: 3.6,
  MAX_PAN_SPEED: 3.5,
  MAX_WALL_SPEED: 3.5,
  MAX_LOG_ZOOM_RATE: 0.35,
  TIE_EPS: 1e-6,
  REP_PAD: 1.5,
} as const;

const EPS = 1e-9;

export type Sim2dCameraMode = 'focus' | 'overview' | 'manual';

export interface Sim2dCameraRect {
  readonly cx: number;
  readonly cy: number;
  readonly halfW: number;
  readonly halfH: number;
}

export interface Sim2dCameraTrajectory {
  readonly aspectRatio: number;
  readonly overview: Sim2dCameraRect;
  readonly cx: Float32Array;
  readonly cy: Float32Array;
  readonly halfW: Float32Array;
}

export type Sim2dCameraReplayInput = Pick<
  Sim2dReplay,
  'frameCount' | 'unitCount' | 'units' | 'unitFrames' | 'bounds' | 'times'
>;

function isAlive(st: number): boolean {
  return st !== SIM2D_UNIT_STATE.Dead && st !== SIM2D_UNIT_STATE.Unborn;
}

function isEngaged(st: number): boolean {
  return st === SIM2D_UNIT_STATE.Windup || st === SIM2D_UNIT_STATE.Attacking || st === SIM2D_UNIT_STATE.Kiting;
}

function compareMirrorTieKey(d2: number, x: number, y: number, bd2: number, bx: number, by: number): number {
  const eps = SIM2D_CAMERA_DEFAULTS.TIE_EPS;
  if (Math.abs(d2 - bd2) > eps) return d2 < bd2 ? -1 : 1;
  const ay = Math.abs(y), bay = Math.abs(by);
  if (Math.abs(ay - bay) > eps) return ay < bay ? -1 : 1;
  if (Math.abs(y - by) > eps) return y < by ? -1 : 1;
  const ax = Math.abs(x), bax = Math.abs(bx);
  if (Math.abs(ax - bax) > eps) return ax < bax ? -1 : 1;
  return 0;
}

function clampAxis(val: number, center: number, maxOffset: number): number {
  return Math.max(center - maxOffset, Math.min(center + maxOffset, val));
}

function computeOverview(replay: Pick<Sim2dCameraReplayInput, 'unitCount' | 'units' | 'bounds'>, ar: number): Sim2dCameraRect {
  let maxOutR = 0.25;
  for (let i = 0; i < replay.unitCount; i++) {
    const r = replay.units[i]!.outlineRadius;
    if (r > maxOutR) maxOutR = r;
  }
  const pad = Math.max(1.8, maxOutR * 3);
  const gMinX = replay.bounds.minX - pad, gMaxX = replay.bounds.maxX + pad;
  const gMinY = replay.bounds.minY - pad, gMaxY = replay.bounds.maxY + pad;
  const viewW = Math.max(8, gMaxX - gMinX, Math.max(5, gMaxY - gMinY) * ar);
  return { cx: (gMinX + gMaxX) * 0.5, cy: (gMinY + gMaxY) * 0.5, halfW: viewW * 0.5, halfH: (viewW / ar) * 0.5 };
}

function boxFromTyped(
  sortX: Float32Array,
  sortY: Float32Array,
  n: number,
  ovCx: number,
  ovCy: number,
  ovHalfW: number,
  minHalfW: number,
  ar: number,
): [number, number, number] {
  if (n === 0) return [ovCx, ovCy, ovHalfW];
  const trim = n >= 12 ? Math.floor(n * 0.05) : 0;
  let minX: number, maxX: number, minY: number, maxY: number;
  if (trim === 0) {
    minX = sortX[0]!; maxX = sortX[0]!; minY = sortY[0]!; maxY = sortY[0]!;
    for (let i = 1; i < n; i++) {
      const x = sortX[i]!, y = sortY[i]!;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  } else {
    sortX.subarray(0, n).sort();
    sortY.subarray(0, n).sort();
    minX = sortX[trim]!; maxX = sortX[n - 1 - trim]!;
    minY = sortY[trim]!; maxY = sortY[n - 1 - trim]!;
  }
  const spanW = Math.max(2, maxX - minX), spanH = Math.max(2, maxY - minY);
  const pad = Math.max(2.4, Math.max(spanW, spanH) * 0.18);
  const hw = Math.min(ovHalfW, Math.max(minHalfW, Math.max(spanW + pad * 2, (spanH + pad * 2) * ar) * 0.5));
  return [(minX + maxX) * 0.5, (minY + maxY) * 0.5, hw];
}

function pushSideFront(
  sortX: Float32Array,
  sortY: Float32Array,
  distTmp: Float32Array,
  eX: Float32Array,
  eY: Float32Array,
  nE: number,
  aX: Float32Array,
  aY: Float32Array,
  nA: number,
  oppSumX: number,
  oppSumY: number,
  nOpp: number,
  cursor: number,
): number {
  let nComb = cursor;
  if (nE > 0) {
    sortX.set(eX.subarray(0, nE), nComb);
    sortY.set(eY.subarray(0, nE), nComb);
    return nComb + nE;
  }
  if (nA === 0) return nComb;
  if (nOpp === 0 || nA <= 12) {
    sortX.set(aX.subarray(0, nA), nComb);
    sortY.set(aY.subarray(0, nA), nComb);
    return nComb + nA;
  }
  const ox = oppSumX / nOpp, oy = oppSumY / nOpp;
  for (let i = 0; i < nA; i++) {
    const dx = aX[i]! - ox, dy = aY[i]! - oy;
    distTmp[i] = dx * dx + dy * dy;
  }
  sortX.set(distTmp.subarray(0, nA), nComb);
  sortX.subarray(nComb, nComb + nA).sort();
  const thresh = sortX[nComb + Math.max(0, Math.ceil(nA * 0.5) - 1)]!;
  for (let i = 0; i < nA; i++) {
    if (distTmp[i]! <= thresh + SIM2D_CAMERA_DEFAULTS.TIE_EPS) {
      sortX[nComb] = aX[i]!;
      sortY[nComb] = aY[i]!;
      nComb++;
    }
  }
  return nComb;
}

function limitPanDir(
  times: Float64Array,
  gCx: Float32Array,
  gCy: Float32Array,
  outCx: Float32Array,
  outCy: Float32Array,
  start: number,
  end: number,
  step: 1 | -1,
  maxSpeed: number,
): void {
  outCx[start] = gCx[start]!;
  outCy[start] = gCy[start]!;
  for (let f = start + step; f !== end; f += step) {
    const prev = f - step;
    const maxD = maxSpeed * Math.max(0.05, Math.abs(times[f]! - times[prev]!));
    const dx = gCx[f]! - outCx[prev]!, dy = gCy[f]! - outCy[prev]!;
    const d = Math.hypot(dx, dy);
    if (d > maxD && d > EPS) {
      outCx[f] = outCx[prev]! + (dx / d) * maxD;
      outCy[f] = outCy[prev]! + (dy / d) * maxD;
    } else {
      outCx[f] = gCx[f]!;
      outCy[f] = gCy[f]!;
    }
  }
}

/**
 * 构建确定性零相位聚焦镜头轨迹（V4 Fast）。
 * 任意对称并列下均满足 (x, y) ↔ (-x, y) 镜像对称且合速度 <= 3.5 * sqrt(2) < 5.0 格/秒。
 */
export function buildSim2dCameraTrajectory(replay: Sim2dCameraReplayInput, aspectRatio: number): Sim2dCameraTrajectory {
  const ar = Number.isFinite(aspectRatio) && aspectRatio > 1e-6 ? aspectRatio : 16 / 9;
  const overview = computeOverview(replay, ar);
  const { frameCount, unitCount, units, unitFrames, times } = replay;
  if (frameCount <= 0) {
    return { aspectRatio: ar, overview, cx: new Float32Array(0), cy: new Float32Array(0), halfW: new Float32Array(0) };
  }

  const { cx: ovCx, cy: ovCy, halfW: ovHalfW, halfH: ovHalfH } = overview;
  const { MAX_AUTO_ZOOM, MIN_HALF_W, SIGMA_SEC, WINDOW_SEC, MAX_PAN_SPEED, MAX_WALL_SPEED, MAX_LOG_ZOOM_RATE, REP_PAD } = SIM2D_CAMERA_DEFAULTS;
  const minHalfW = Math.max(MIN_HALF_W, ovHalfW / MAX_AUTO_ZOOM);
  const maxHwRate = MAX_WALL_SPEED / Math.hypot(1, 1 / ar);

  const rawCx = new Float32Array(frameCount), rawCy = new Float32Array(frameCount), rawHw = new Float32Array(frameCount);
  const reqMinX = new Float32Array(frameCount), reqMaxX = new Float32Array(frameCount);
  const reqMinY = new Float32Array(frameCount), reqMaxY = new Float32Array(frameCount);
  const hasReq = new Uint8Array(frameCount);

  // 预分配复用缓冲：热循环零 JS 对象/数组分配
  const sideIsA = new Uint8Array(unitCount);
  for (let i = 0; i < unitCount; i++) sideIsA[i] = units[i]!.side === 'a' ? 1 : 0;
  const allAX = new Float32Array(unitCount), allAY = new Float32Array(unitCount);
  const allBX = new Float32Array(unitCount), allBY = new Float32Array(unitCount);
  const engAX = new Float32Array(unitCount), engAY = new Float32Array(unitCount);
  const engBX = new Float32Array(unitCount), engBY = new Float32Array(unitCount);
  const sortX = new Float32Array(unitCount), sortY = new Float32Array(unitCount), distTmp = new Float32Array(unitCount);

  for (let f = 0; f < frameCount; f++) {
    let nAllA = 0, nAllB = 0, nEngA = 0, nEngB = 0;
    let sumAX = 0, sumAY = 0, sumBX = 0, sumBY = 0, sumEngAX = 0, sumEngAY = 0, sumEngBX = 0, sumEngBY = 0;
    const base = f * unitCount;
    for (let i = 0; i < unitCount; i++) {
      const o = (base + i) * SIM2D_UNIT_FRAME_STRIDE;
      const st = unitFrames[o + 4]!;
      if (!isAlive(st)) continue;
      const x = unitFrames[o]!, y = unitFrames[o + 1]!, eng = isEngaged(st);
      if (sideIsA[i]) {
        allAX[nAllA] = x; allAY[nAllA] = y; nAllA++; sumAX += x; sumAY += y;
        if (eng) { engAX[nEngA] = x; engAY[nEngA] = y; nEngA++; sumEngAX += x; sumEngAY += y; }
      } else {
        allBX[nAllB] = x; allBY[nAllB] = y; nAllB++; sumBX += x; sumBY += y;
        if (eng) { engBX[nEngB] = x; engBY[nEngB] = y; nEngB++; sumEngBX += x; sumEngBY += y; }
      }
    }

    const nAll = nAllA + nAllB, nEng = nEngA + nEngB;
    if (nAll === 0) { rawCx[f] = ovCx; rawCy[f] = ovCy; rawHw[f] = ovHalfW; continue; }

    sortX.set(allAX.subarray(0, nAllA), 0); sortX.set(allBX.subarray(0, nAllB), nAllA);
    sortY.set(allAY.subarray(0, nAllA), 0); sortY.set(allBY.subarray(0, nAllB), nAllA);
    const [allCx, allCy, allHw] = boxFromTyped(sortX, sortY, nAll, ovCx, ovCy, ovHalfW, minHalfW, ar);

    if (nEng >= 1) {
      let nComb = pushSideFront(sortX, sortY, distTmp, engAX, engAY, nEngA, allAX, allAY, nAllA, sumBX, sumBY, nAllB, 0);
      nComb = pushSideFront(sortX, sortY, distTmp, engBX, engBY, nEngB, allBX, allBY, nAllB, sumAX, sumAY, nAllA, nComb);
      const [fCx, fCy, fHw] = boxFromTyped(sortX, sortY, nComb, ovCx, ovCy, ovHalfW, minHalfW, ar);
      const w = Math.min(1, Math.max(0.45, nEng / Math.max(2, Math.min(10, nAll * 0.35))));
      rawCx[f] = allCx * (1 - w) + fCx * w;
      rawCy[f] = allCy * (1 - w) + fCy * w;
      rawHw[f] = allHw * (1 - w) + fHw * w;
    } else {
      rawCx[f] = allCx; rawCy[f] = allCy; rawHw[f] = allHw;
    }

    const totCx = (sumAX + sumBX) / nAll, totCy = (sumAY + sumBY) / nAll;
    let rMinX = Infinity, rMaxX = -Infinity, rMinY = Infinity, rMaxY = -Infinity;
    const includePt = (px: number, py: number) => {
      if (px < rMinX) rMinX = px; if (px > rMaxX) rMaxX = px;
      if (py < rMinY) rMinY = py; if (py > rMaxY) rMaxY = py;
    };
    if (nAllA > 0) includePt(sumAX / nAllA, sumAY / nAllA);
    if (nAllB > 0) includePt(sumBX / nAllB, sumBY / nAllB);
    if (nEngA > 0) includePt(sumEngAX / nEngA, sumEngAY / nEngA);
    if (nEngB > 0) includePt(sumEngBX / nEngB, sumEngBY / nEngB);

    // 镜像稳定两遍扫描：纳入与全局最优键 (d2, |y|, y, |x|) 并列相等的全部单位，杜绝扫描顺序偏置
    const includeBest = (xsA: Float32Array, ysA: Float32Array, nA: number, xsB?: Float32Array, ysB?: Float32Array, nB = 0) => {
      let bd2 = Infinity, bx = 0, by = 0, found = false;
      const scanBest = (xs: Float32Array, ys: Float32Array, n: number) => {
        for (let i = 0; i < n; i++) {
          const x = xs[i]!, y = ys[i]!, dx = x - totCx, dy = y - totCy, d2 = dx * dx + dy * dy;
          if (!found || compareMirrorTieKey(d2, x, y, bd2, bx, by) < 0) { bd2 = d2; bx = x; by = y; found = true; }
        }
      };
      const scanEmit = (xs: Float32Array, ys: Float32Array, n: number) => {
        for (let i = 0; i < n; i++) {
          const x = xs[i]!, y = ys[i]!, dx = x - totCx, dy = y - totCy;
          if (compareMirrorTieKey(dx * dx + dy * dy, x, y, bd2, bx, by) === 0) includePt(x, y);
        }
      };
      scanBest(xsA, ysA, nA);
      if (xsB && ysB && nB > 0) scanBest(xsB, ysB, nB);
      if (!found) return;
      scanEmit(xsA, ysA, nA);
      if (xsB && ysB && nB > 0) scanEmit(xsB, ysB, nB);
    };
    includeBest(allAX, allAY, nAllA);
    includeBest(allBX, allBY, nAllB);
    if (nEng > 0) includeBest(engAX, engAY, nEngA, engBX, engBY, nEngB);

    hasReq[f] = 1;
    reqMinX[f] = rMinX - REP_PAD; reqMaxX[f] = rMaxX + REP_PAD;
    reqMinY[f] = rMinY - REP_PAD; reqMaxY[f] = rMaxY + REP_PAD;
  }

  // Pass 1：高斯零相位时间平滑
  const gCx = new Float32Array(frameCount), gCy = new Float32Array(frameCount), gHw = new Float32Array(frameCount);
  const inv2Sig2 = -0.5 / (SIGMA_SEC * SIGMA_SEC);
  for (let f = 0; f < frameCount; f++) {
    const tf = times[f]!;
    let wSum = 1, sCx = rawCx[f]!, sCy = rawCy[f]!, sHw = rawHw[f]!;
    for (let j = f - 1; j >= 0 && tf - times[j]! <= WINDOW_SEC; j--) {
      const dt = tf - times[j]!, w = Math.exp(dt * dt * inv2Sig2);
      wSum += w; sCx += rawCx[j]! * w; sCy += rawCy[j]! * w; sHw += rawHw[j]! * w;
    }
    for (let j = f + 1; j < frameCount && times[j]! - tf <= WINDOW_SEC; j++) {
      const dt = times[j]! - tf, w = Math.exp(dt * dt * inv2Sig2);
      wSum += w; sCx += rawCx[j]! * w; sCy += rawCy[j]! * w; sHw += rawHw[j]! * w;
    }
    gCx[f] = sCx / wSum; gCy[f] = sCy / wSum; gHw[f] = sHw / wSum;
  }

  // Pass 2：对称双向平移限速（MAX_PAN_SPEED = 3.5 格/秒）
  const panCx = new Float32Array(frameCount), panCy = new Float32Array(frameCount);
  const fCx = new Float32Array(frameCount), fCy = new Float32Array(frameCount);
  const bCx = new Float32Array(frameCount), bCy = new Float32Array(frameCount);
  limitPanDir(times, gCx, gCy, fCx, fCy, 0, frameCount, 1, MAX_PAN_SPEED);
  limitPanDir(times, gCx, gCy, bCx, bCy, frameCount - 1, -1, -1, MAX_PAN_SPEED);
  for (let f = 0; f < frameCount; f++) {
    panCx[f] = 0.5 * (fCx[f]! + bCx[f]!);
    panCy[f] = 0.5 * (fCy[f]! + bCy[f]!);
  }

  // Pass 3：2 步不动点求包含包络所需半宽 + 对称形态学上包络 + 全景框最终钳制
  const needHw = new Float32Array(frameCount);
  for (let f = 0; f < frameCount; f++) {
    let hw = Math.min(ovHalfW, Math.max(minHalfW, gHw[f]!));
    if (hasReq[f]) {
      for (let it = 0; it < 2; it++) {
        const hh = hw / ar;
        const cx = clampAxis(panCx[f]!, ovCx, Math.max(0, ovHalfW - hw));
        const cy = clampAxis(panCy[f]!, ovCy, Math.max(0, ovHalfH - hh));
        hw = Math.min(
          ovHalfW,
          Math.max(hw, Math.abs(reqMaxX[f]! - cx), Math.abs(cx - reqMinX[f]!), Math.abs(reqMaxY[f]! - cy) * ar, Math.abs(cy - reqMinY[f]!) * ar),
        );
      }
    }
    needHw[f] = hw;
  }

  const fHw = new Float32Array(frameCount), bHw = new Float32Array(frameCount);
  const smHalfW = new Float32Array(frameCount), smCx = new Float32Array(frameCount), smCy = new Float32Array(frameCount);
  const last = frameCount - 1;
  fHw[0] = needHw[0]!;
  for (let f = 1; f < frameCount; f++) {
    const dt = Math.max(0.05, times[f]! - times[f - 1]!);
    fHw[f] = Math.max(needHw[f]!, fHw[f - 1]! * Math.exp(-MAX_LOG_ZOOM_RATE * dt), fHw[f - 1]! - maxHwRate * dt);
  }
  bHw[last] = needHw[last]!;
  for (let f = last - 1; f >= 0; f--) {
    const dt = Math.max(0.05, times[f + 1]! - times[f]!);
    bHw[f] = Math.max(needHw[f]!, bHw[f + 1]! * Math.exp(-MAX_LOG_ZOOM_RATE * dt), bHw[f + 1]! - maxHwRate * dt);
  }
  for (let f = 0; f < frameCount; f++) {
    const hw = Math.min(ovHalfW, Math.max(minHalfW, fHw[f]!, bHw[f]!));
    smHalfW[f] = hw;
    smCx[f] = clampAxis(panCx[f]!, ovCx, Math.max(0, ovHalfW - hw));
    smCy[f] = clampAxis(panCy[f]!, ovCy, Math.max(0, ovHalfH - hw / ar));
  }
  return { aspectRatio: ar, overview, cx: smCx, cy: smCy, halfW: smHalfW };
}

/** 将手动镜头矩形钳制在 overview 框与最大手动缩放倍率之内。 */
export function clampManualOverride(manual: Sim2dCameraRect, overview: Sim2dCameraRect): Sim2dCameraRect {
  const ar = overview.halfH > EPS ? overview.halfW / overview.halfH : 16 / 9;
  const minHalfW = Math.max(Math.min(SIM2D_CAMERA_DEFAULTS.MIN_HALF_W, overview.halfW), overview.halfW / SIM2D_CAMERA_DEFAULTS.MAX_MANUAL_ZOOM);
  const rawHw = Number.isFinite(manual.halfW) && manual.halfW > 0 ? manual.halfW : overview.halfW;
  const halfW = Math.min(overview.halfW, Math.max(minHalfW, rawHw));
  const halfH = halfW / ar;
  const cx = clampAxis(Number.isFinite(manual.cx) ? manual.cx : overview.cx, overview.cx, Math.max(0, overview.halfW - halfW));
  const cy = clampAxis(Number.isFinite(manual.cy) ? manual.cy : overview.cy, overview.cy, Math.max(0, overview.halfH - halfH));
  return { cx, cy, halfW, halfH };
}

/** 采样给定时刻 t 的确定性镜头矩形。 */
export function sampleSim2dCamera(
  times: Float64Array,
  trajectory: Sim2dCameraTrajectory,
  t: number,
  mode: Sim2dCameraMode,
  manual?: Sim2dCameraRect | null,
): Sim2dCameraRect {
  if (mode === 'overview') return trajectory.overview;
  if (mode === 'manual' && manual) return clampManualOverride(manual, trajectory.overview);
  const n = Math.min(times.length, trajectory.halfW.length);
  if (n === 0) return trajectory.overview;
  const ov = trajectory.overview;
  let cx: number, cy: number, halfW: number;
  if (!Number.isFinite(t) || t <= times[0]!) {
    cx = trajectory.cx[0]!; cy = trajectory.cy[0]!; halfW = trajectory.halfW[0]!;
  } else if (t >= times[n - 1]!) {
    cx = trajectory.cx[n - 1]!; cy = trajectory.cy[n - 1]!; halfW = trajectory.halfW[n - 1]!;
  } else {
    let lo = 0, hi = n - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (times[mid]! <= t) lo = mid; else hi = mid;
    }
    const span = times[hi]! - times[lo]!;
    const a = span > EPS ? Math.max(0, Math.min(1, (t - times[lo]!) / span)) : 0;
    cx = trajectory.cx[lo]! + (trajectory.cx[hi]! - trajectory.cx[lo]!) * a;
    cy = trajectory.cy[lo]! + (trajectory.cy[hi]! - trajectory.cy[lo]!) * a;
    halfW = trajectory.halfW[lo]! + (trajectory.halfW[hi]! - trajectory.halfW[lo]!) * a;
  }
  halfW = Math.min(ov.halfW, halfW);
  const halfH = halfW / trajectory.aspectRatio;
  return { cx: clampAxis(cx, ov.cx, Math.max(0, ov.halfW - halfW)), cy: clampAxis(cy, ov.cy, Math.max(0, ov.halfH - halfH)), halfW, halfH };
}

/** 以归一化视口坐标 (normX, normY) ∈ [0, 1]^2 为锚点缩放（zoomFactor > 1 放大，< 1 缩小），结果严格钳制在 overview 内。 */
export function applyCameraZoomAt(rect: Sim2dCameraRect, overview: Sim2dCameraRect, zoomFactor: number, normX: number, normY: number): Sim2dCameraRect {
  const safeZoom = Number.isFinite(zoomFactor) && zoomFactor > EPS ? zoomFactor : 1;
  const fx = Number.isFinite(normX) ? normX - 0.5 : 0;
  const fy = Number.isFinite(normY) ? normY - 0.5 : 0;
  const ar = overview.halfH > EPS ? overview.halfW / overview.halfH : 16 / 9;
  const minHalfW = Math.max(Math.min(SIM2D_CAMERA_DEFAULTS.MIN_HALF_W, overview.halfW), overview.halfW / SIM2D_CAMERA_DEFAULTS.MAX_MANUAL_ZOOM);
  const anchorX = rect.cx + fx * 2 * rect.halfW, anchorY = rect.cy + fy * 2 * rect.halfH;
  const nextHalfW = Math.min(overview.halfW, Math.max(minHalfW, rect.halfW / safeZoom));
  const nextHalfH = nextHalfW / ar;
  return clampManualOverride({ cx: anchorX - fx * 2 * nextHalfW, cy: anchorY - fy * 2 * nextHalfH, halfW: nextHalfW, halfH: nextHalfH }, overview);
}

/**
 * 双指同时缩放与平移：先以 current 和上一帧中点 prevAnchorNorm 取世界锚点，
 * 按 zoomFactor 缩放后反算中心使该世界锚点精确落在 nextAnchorNorm，最后统一钳制在 overview 内。
 */
export function applyCameraPinch(
  current: Sim2dCameraRect,
  overview: Sim2dCameraRect,
  zoomFactor: number,
  prevAnchorNormX: number,
  prevAnchorNormY: number,
  nextAnchorNormX: number,
  nextAnchorNormY: number,
): Sim2dCameraRect {
  const safeZoom = Number.isFinite(zoomFactor) && zoomFactor > EPS ? zoomFactor : 1;
  const pfx = Number.isFinite(prevAnchorNormX) ? prevAnchorNormX - 0.5 : 0;
  const pfy = Number.isFinite(prevAnchorNormY) ? prevAnchorNormY - 0.5 : 0;
  const nfx = Number.isFinite(nextAnchorNormX) ? nextAnchorNormX - 0.5 : 0;
  const nfy = Number.isFinite(nextAnchorNormY) ? nextAnchorNormY - 0.5 : 0;
  const ar = overview.halfH > EPS ? overview.halfW / overview.halfH : 16 / 9;
  const minHalfW = Math.max(Math.min(SIM2D_CAMERA_DEFAULTS.MIN_HALF_W, overview.halfW), overview.halfW / SIM2D_CAMERA_DEFAULTS.MAX_MANUAL_ZOOM);
  const anchorWx = current.cx + pfx * 2 * current.halfW;
  const anchorWy = current.cy + pfy * 2 * current.halfH;
  const nextHalfW = Math.min(overview.halfW, Math.max(minHalfW, current.halfW / safeZoom));
  const nextHalfH = nextHalfW / ar;
  return clampManualOverride({ cx: anchorWx - nfx * 2 * nextHalfW, cy: anchorWy - nfy * 2 * nextHalfH, halfW: nextHalfW, halfH: nextHalfH }, overview);
}

/** 按世界坐标偏移平移手动镜头并钳制在 overview 内。 */
export function applyCameraPan(rect: Sim2dCameraRect, overview: Sim2dCameraRect, deltaWorldX: number, deltaWorldY: number): Sim2dCameraRect {
  const dx = Number.isFinite(deltaWorldX) ? deltaWorldX : 0;
  const dy = Number.isFinite(deltaWorldY) ? deltaWorldY : 0;
  return clampManualOverride({ cx: rect.cx + dx, cy: rect.cy + dy, halfW: rect.halfW, halfH: rect.halfH }, overview);
}
