/**
 * 回放子帧插值纯函数（零 React、零 DOM 依赖）。
 * - 单位：仅存活可插值态（Idle/Moving/Windup/Attacking/Kiting）在位移未超阈值时插值位置与朝向；hpRatio/state 严格取 f0。
 * - 弹道：使用沿速度方向的有符号剩余距离 signedRem，杜绝回扫命中点过冲；缺失 projEndPos 时停在录制帧不外推。
 */
import {
  SIM2D_PROJ_END_STRIDE,
  SIM2D_PROJ_STRIDE,
  SIM2D_UNIT_FRAME_STRIDE,
  SIM2D_UNIT_STATE,
  type Sim2dReplay,
} from './types';

const EPS = 1e-9;
const SIGNED_REM_EPS = 1e-4;
const DEFAULT_INTERP_SPEED = 2.2;
const SPEED_STEP_MARGIN = 1.65;
const BASE_STEP_PAD = 0.35;
const MIN_STEP_PAD = 0.5;
const STOP_SPEED_EPS = 1e-6;

export interface Sim2dSampleCursor {
  readonly f0: number;
  readonly f1: number;
  readonly alpha: number;
  readonly dt: number;
  readonly dtSpan: number;
}

export interface Sim2dSampledProjectile {
  x: number;
  y: number;
  vx: number;
  vy: number;
  sideCode: number;
  kindCode: number;
  progress: number;
  visible: boolean;
}

export type Sim2dInterpolatableReplay = Pick<
  Sim2dReplay,
  'frameCount' | 'unitCount' | 'units' | 'unitFrames' | 'times' | 'projFrameOffsets' | 'projectiles' | 'projEndPos'
>;

function isAliveState(st: number): boolean {
  return st !== SIM2D_UNIT_STATE.Dead && st !== SIM2D_UNIT_STATE.Unborn;
}

function lerpShortestAngle(a: number, b: number, alpha: number): number {
  const delta = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + delta * alpha;
}

/** 二分定位时间 t 所在的快照帧区间及子帧插值参数。 */
export function locateSim2dSample(times: Float64Array, t: number, interpolate: boolean): Sim2dSampleCursor {
  const n = times.length;
  if (n === 0) return { f0: 0, f1: 0, alpha: 0, dt: 0, dtSpan: 0 };
  const firstT = times[0]!;
  if (!Number.isFinite(t) || t <= firstT) return { f0: 0, f1: 0, alpha: 0, dt: 0, dtSpan: 0 };
  const lastIdx = n - 1;
  if (t >= times[lastIdx]!) return { f0: lastIdx, f1: lastIdx, alpha: 0, dt: 0, dtSpan: 0 };

  let lo = 0;
  let hi = lastIdx;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid]! <= t) lo = mid;
    else hi = mid;
  }
  const f0 = lo;
  const f1 = f0 + 1;
  const t0 = times[f0]!;
  const dtSpan = times[f1]! - t0;
  const dt = Math.max(0, t - t0);
  if (!interpolate || dtSpan <= EPS || dt <= EPS) {
    return { f0, f1, alpha: 0, dt: 0, dtSpan: Math.max(0, dtSpan) };
  }
  const alpha = Math.min(1, dt / dtSpan);
  return { f0, f1, alpha, dt, dtSpan };
}

/**
 * 将 sample 时刻的全部单位采样写入预分配 Float32Array（stride = SIM2D_UNIT_FRAME_STRIDE）。
 * hpRatio 与 state 严格取 f0；Dead(5)/Unborn(6)、建筑与超速跳变帧均离散保持 f0。
 */
export function sampleSim2dUnitsInto(
  replay: Pick<Sim2dReplay, 'unitCount' | 'units' | 'unitFrames'>,
  sample: Sim2dSampleCursor,
  out: Float32Array,
): void {
  const { unitCount, units, unitFrames } = replay;
  const base0 = sample.f0 * unitCount * SIM2D_UNIT_FRAME_STRIDE;
  const base1 = sample.f1 * unitCount * SIM2D_UNIT_FRAME_STRIDE;
  const canInterp = sample.alpha > 0 && sample.f1 !== sample.f0;
  const alpha = sample.alpha;
  const dtSpan = sample.dtSpan;

  for (let i = 0; i < unitCount; i++) {
    const offset = i * SIM2D_UNIT_FRAME_STRIDE;
    const o0 = base0 + offset;
    const x0 = unitFrames[o0]!;
    const y0 = unitFrames[o0 + 1]!;
    const ang0 = unitFrames[o0 + 2]!;
    const hp0 = unitFrames[o0 + 3]!;
    const st0 = unitFrames[o0 + 4]!;

    out[offset + 3] = hp0;
    out[offset + 4] = st0;

    if (!canInterp || !isAliveState(st0)) {
      out[offset] = x0;
      out[offset + 1] = y0;
      out[offset + 2] = ang0;
      continue;
    }

    const u = units[i]!;
    if (u.entityKind === 'building') {
      out[offset] = x0;
      out[offset + 1] = y0;
      out[offset + 2] = ang0;
      continue;
    }

    const o1 = base1 + offset;
    const st1 = unitFrames[o1 + 4]!;
    if (!isAliveState(st1)) {
      out[offset] = x0;
      out[offset + 1] = y0;
      out[offset + 2] = ang0;
      continue;
    }

    const x1 = unitFrames[o1]!;
    const y1 = unitFrames[o1 + 1]!;
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const maxStep = Math.max((u.speed ?? DEFAULT_INTERP_SPEED) * SPEED_STEP_MARGIN * dtSpan + BASE_STEP_PAD, MIN_STEP_PAD);
    if (dist > maxStep) {
      out[offset] = x0;
      out[offset + 1] = y0;
      out[offset + 2] = ang0;
      continue;
    }

    const ang1 = unitFrames[o1 + 2]!;
    out[offset] = x0 + (x1 - x0) * alpha;
    out[offset + 1] = y0 + (y1 - y0) * alpha;
    out[offset + 2] = lerpShortestAngle(ang0, ang1, alpha);
  }
}

/**
 * 按有符号剩余距离采样单条弹道：
 * - 若缺失 projEndPos 可选通道，直接停在录制帧 (x0, y0, p0, visible: true)，绝不外推。
 * - 若 projEndPos 存在且 signedRem < -1e-4（回扫命中点已在快照后方）或 interpolate 下 speed*dt > signedRem + 1e-4，置 visible = false。
 */
export function sampleSim2dProjectile(
  replay: Pick<Sim2dReplay, 'projectiles' | 'projEndPos'>,
  projIndex: number,
  dt: number,
  interpolate: boolean,
  out: Sim2dSampledProjectile,
): Sim2dSampledProjectile {
  const { projectiles, projEndPos } = replay;
  const o = projIndex * SIM2D_PROJ_STRIDE;
  const x0 = projectiles[o]!;
  const y0 = projectiles[o + 1]!;
  const vx = projectiles[o + 2]!;
  const vy = projectiles[o + 3]!;
  const sideCode = projectiles[o + 4]!;
  const kindCode = projectiles[o + 5]!;
  const p0 = projectiles[o + 6]!;

  out.vx = vx;
  out.vy = vy;
  out.sideCode = sideCode;
  out.kindCode = kindCode;

  if (!projEndPos) {
    out.x = x0;
    out.y = y0;
    out.progress = p0;
    out.visible = true;
    return out;
  }

  const eo = projIndex * SIM2D_PROJ_END_STRIDE;
  const ex = projEndPos[eo]!;
  const ey = projEndPos[eo + 1]!;
  if (!Number.isFinite(ex) || !Number.isFinite(ey)) {
    out.x = x0;
    out.y = y0;
    out.progress = p0;
    out.visible = true;
    return out;
  }

  const speed = Math.hypot(vx, vy);
  if (speed <= STOP_SPEED_EPS) {
    out.x = x0;
    out.y = y0;
    out.progress = p0;
    out.visible = true;
    return out;
  }

  const signedRem = ((ex - x0) * vx + (ey - y0) * vy) / speed;
  if (signedRem < -SIGNED_REM_EPS) {
    out.x = x0;
    out.y = y0;
    out.progress = p0;
    out.visible = false;
    return out;
  }

  if (!interpolate || dt <= 0) {
    out.x = x0;
    out.y = y0;
    out.progress = p0;
    out.visible = true;
    return out;
  }

  const travel = speed * dt;
  if (travel > signedRem + SIGNED_REM_EPS) {
    out.x = ex;
    out.y = ey;
    out.progress = 1;
    out.visible = false;
    return out;
  }

  out.x = x0 + vx * dt;
  out.y = y0 + vy * dt;
  out.progress = Math.min(1, p0 + (1 - p0) * (travel / Math.max(signedRem, SIGNED_REM_EPS)));
  out.visible = true;
  return out;
}
