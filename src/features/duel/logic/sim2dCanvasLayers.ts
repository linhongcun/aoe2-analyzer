/** 2D 战场 Canvas 绘制原语与特效/弹道/HUD 层（纯令牌、零 Unicode 箭头）。 */
import { sampleSim2dProjectile, type Sim2dSampledProjectile } from '../../../domain/sim2d/interpolation';
import {
  SIM2D_EFFECT_KIND,
  SIM2D_EFFECT_STRIDE,
  SIM2D_PROJ_KIND,
  SIM2D_UNIT_FRAME_STRIDE,
  SIM2D_UNIT_STATE,
  type Sim2dReplay,
  type Sim2dUnitMeta,
} from '../../../domain/sim2d/types';
import { drawBuildingEffect } from './sim2dCanvasBuildings';
import { drawStatusAndChargeEffect } from './sim2dCanvasStatus';
import type { Sim2dShapeCounters } from './sim2dCanvasShapes';
import type { Sim2dPalette } from './sim2dPalette';

export interface Sim2dCamera {
  readonly width: number;
  readonly height: number;
  readonly cx: number;
  readonly cy: number;
  readonly scale: number;
  readonly gridStep: number;
  readonly toX: (wx: number) => number;
  readonly toY: (wy: number) => number;
}

export const TWO_PI = Math.PI * 2;
export const isAliveUnitState = (st: number | undefined): boolean => st !== SIM2D_UNIT_STATE.Dead && st !== SIM2D_UNIT_STATE.Unborn;

export function strokeArc(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  start: number,
  end: number,
  color: string,
  lineWidth: number,
  alpha = 1,
  dash?: number[],
) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.globalAlpha = alpha;
  ctx.lineWidth = lineWidth;
  if (dash) ctx.setLineDash(dash);
  ctx.beginPath();
  ctx.arc(x, y, r, start, end);
  ctx.stroke();
  ctx.restore();
}

export function drawHealthBar(
  ctx: CanvasRenderingContext2D,
  bx: number,
  by: number,
  barW: number,
  barH: number,
  hpRatio: number,
  palette: Sim2dPalette,
  borderWidth = 0,
) {
  ctx.fillStyle = palette.control;
  ctx.fillRect(bx, by, barW, barH);
  ctx.fillStyle = hpRatio > 0.5 ? palette.hpGood : hpRatio > 0.25 ? palette.hpWarn : palette.hpBad;
  ctx.fillRect(bx, by, barW * hpRatio, barH);
  if (borderWidth > 0) {
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = borderWidth;
    ctx.strokeRect(bx, by, barW, barH);
  }
}

export function drawCrossMark(ctx: CanvasRenderingContext2D, sx: number, sy: number, half: number, color: string, lineWidth?: number) {
  ctx.strokeStyle = color;
  if (lineWidth !== undefined) ctx.lineWidth = lineWidth;
  ctx.beginPath();
  ctx.moveTo(sx - half, sy - half);
  ctx.lineTo(sx + half, sy + half);
  ctx.moveTo(sx + half, sy - half);
  ctx.lineTo(sx - half, sy + half);
  ctx.stroke();
}

export function drawCrossPlus(ctx: CanvasRenderingContext2D, cx: number, cy: number, arm: number, color: string, lineWidth: number, alpha = 1) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.globalAlpha = alpha;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  ctx.moveTo(cx - arm, cy);
  ctx.lineTo(cx + arm, cy);
  ctx.moveTo(cx, cy - arm);
  ctx.lineTo(cx, cy + arm);
  ctx.stroke();
  ctx.restore();
}

export function drawVectorArrow(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, head: number) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 1e-3) return;
  const ux = dx / len;
  const uy = dy / len;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.moveTo(x2 - ux * head - uy * head * 0.6, y2 - uy * head + ux * head * 0.6);
  ctx.lineTo(x2, y2);
  ctx.lineTo(x2 - ux * head + uy * head * 0.6, y2 - uy * head - ux * head * 0.6);
  ctx.stroke();
}

export function drawUnitShape(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  rPx: number,
  u: Sim2dUnitMeta,
  sideColor: string,
  surfaceColor: string,
  icon: HTMLImageElement | null,
  compact = false,
) {
  if (rPx >= 9 && icon) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(sx, sy, Math.max(2, rPx - 1.5), 0, TWO_PI);
    ctx.clip();
    ctx.drawImage(icon, sx - rPx, sy - rPx, rPx * 2, rPx * 2);
    ctx.restore();
    return;
  }
  ctx.fillStyle = sideColor;
  ctx.beginPath();
  if (u.ranged) {
    ctx.arc(sx, sy, Math.max(compact ? 2.3 : 3, rPx * 0.68), 0, TWO_PI);
  } else {
    const d = Math.max(compact ? 2.7 : 4, rPx * 0.78);
    ctx.moveTo(sx, sy - d);
    ctx.lineTo(sx + d, sy);
    ctx.lineTo(sx, sy + d);
    ctx.lineTo(sx - d, sy);
    ctx.closePath();
  }
  ctx.fill();
  if (u.side === 'b') {
    ctx.strokeStyle = surfaceColor;
    ctx.lineWidth = compact ? 0.9 : 1.2;
    ctx.stroke();
  }
}

export function drawFacingMarker(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  rPx: number,
  facing: number,
  side: 'a' | 'b',
  sideColor: string,
  surfaceColor: string,
  compact = false,
) {
  const cos = Math.cos(facing);
  const sin = Math.sin(facing);
  const tipOut = compact ? Math.max(2.4, rPx * 0.62) : 5.5;
  const baseOut = compact ? 0.6 : 1.2;
  const tx = sx + cos * (rPx + tipOut), ty = sy + sin * (rPx + tipOut);
  const bx = sx + cos * (rPx + baseOut), by = sy + sin * (rPx + baseOut);
  const halfW = Math.min(compact ? 2.8 : 4.2, Math.max(compact ? 1.6 : 2.6, rPx * 0.34));
  const px = -sin * halfW, py = cos * halfW;

  if (side === 'a') {
    ctx.strokeStyle = sideColor;
    ctx.lineWidth = compact ? 1.4 : 2.2;
    ctx.beginPath();
    ctx.arc(sx, sy, rPx, 0, TWO_PI);
    ctx.stroke();
    ctx.fillStyle = sideColor;
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(bx + px, by + py);
    ctx.lineTo(bx - px, by - py);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.strokeStyle = surfaceColor;
    ctx.lineWidth = compact ? 2.2 : 3.4;
    ctx.beginPath();
    ctx.arc(sx, sy, rPx, 0, TWO_PI);
    ctx.stroke();
    ctx.strokeStyle = sideColor;
    ctx.lineWidth = compact ? 1.3 : 2;
    ctx.beginPath();
    ctx.arc(sx, sy, rPx, 0, TWO_PI);
    ctx.stroke();
    ctx.lineWidth = compact ? 1.2 : 1.8;
    ctx.beginPath();
    ctx.moveTo(bx + px, by + py);
    ctx.lineTo(tx, ty);
    ctx.lineTo(bx - px, by - py);
    ctx.stroke();
  }
}

function hasNearbyEnemy(replay: Sim2dReplay, frameBase: number, sideCode: number, px: number, py: number): boolean {
  const { unitCount, units, unitFrames } = replay;
  for (let i = 0; i < unitCount; i++) {
    const u = units[i]!;
    if ((u.side === 'a' ? 0 : 1) === sideCode) continue;
    const off = (frameBase + i) * SIM2D_UNIT_FRAME_STRIDE;
    if (!isAliveUnitState(unitFrames[off + 4])) continue;
    if (Math.hypot(unitFrames[off]! - px, unitFrames[off + 1]! - py) <= 0.25 + u.outlineRadius) return true;
  }
  return false;
}

const projSampleScratch: Sim2dSampledProjectile = { x: 0, y: 0, vx: 0, vy: 0, sideCode: 0, kindCode: 0, progress: 0, visible: true };

export function drawEffectsAndProjectiles(
  ctx: CanvasRenderingContext2D,
  replay: Sim2dReplay,
  f: number,
  cam: Sim2dCamera,
  palette: Sim2dPalette,
  sampleDt = 0,
  interpolate = false,
  stats?: Sim2dShapeCounters,
) {
  const effStart = replay.effectFrameOffsets[f] ?? 0;
  const effEnd = replay.effectFrameOffsets[f + 1] ?? effStart;
  for (let e = effStart; e < effEnd; e++) {
    const off = e * SIM2D_EFFECT_STRIDE;
    const ex = cam.toX(replay.effects[off]!);
    const ey = cam.toY(replay.effects[off + 1]!);
    const radWorld = replay.effects[off + 2]!;
    const effPad = Math.max(36, radWorld * cam.scale + 12);
    if (ex < -effPad || ex > cam.width + effPad || ey < -effPad || ey > cam.height + effPad) continue;
    const angle = replay.effects[off + 3]!;
    const kindCode = replay.effects[off + 4]!;
    const ageRatio = Math.max(0, Math.min(1, replay.effects[off + 5]!));
    const fade = 1 - ageRatio;
    const baseAlpha = Math.max(0.1, fade);
    ctx.save();
    ctx.globalAlpha = baseAlpha;
    if (kindCode === SIM2D_EFFECT_KIND.Trample || kindCode === SIM2D_EFFECT_KIND.Splash) {
      strokeArc(ctx, ex, ey, Math.max(6, radWorld * cam.scale * (0.55 + 0.45 * ageRatio)), 0, TWO_PI, kindCode === SIM2D_EFFECT_KIND.Splash ? palette.hpBad : palette.hpWarn, 2, baseAlpha);
    } else if (kindCode === SIM2D_EFFECT_KIND.PassThroughRay) {
      const lenPx = Math.max(10, radWorld * cam.scale);
      ctx.strokeStyle = palette.hpWarn;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(ex, ey);
      ctx.lineTo(ex + Math.cos(angle) * lenPx, ey + Math.sin(angle) * lenPx);
      ctx.stroke();
    } else if (kindCode === SIM2D_EFFECT_KIND.Death) {
      strokeArc(ctx, ex, ey, 5 + ageRatio * 9, 0, TWO_PI, palette.muted, 1.4, baseAlpha);
    } else if (kindCode === SIM2D_EFFECT_KIND.ShieldBlock) {
      strokeArc(ctx, ex, ey, Math.max(7, radWorld * cam.scale * (0.75 + 0.35 * ageRatio)), angle - 0.9, angle + 0.9, palette.shield, 2.4, 0.85 * fade);
    } else if (kindCode === SIM2D_EFFECT_KIND.Dismount) {
      strokeArc(ctx, ex, ey, Math.max(8, radWorld * cam.scale * (0.6 + 0.7 * ageRatio)), 0, TWO_PI, palette.hpGood, 1.8, 0.85 * fade, [4, 3]);
    } else if (kindCode === SIM2D_EFFECT_KIND.ChargeBurst) {
      const r1 = Math.max(8, radWorld * cam.scale * (0.55 + 0.45 * ageRatio));
      strokeArc(ctx, ex, ey, r1, angle - 0.85, angle + 0.85, palette.hpWarn, 2.4, 0.9 * fade);
      strokeArc(ctx, ex, ey, r1 + 4, angle - 0.65, angle + 0.65, palette.hpWarn, 1.5, 0.9 * fade);
    } else if (kindCode === SIM2D_EFFECT_KIND.ArmorStrip) {
      strokeArc(ctx, ex, ey, Math.max(6, radWorld * cam.scale), -Math.PI * 0.65, -Math.PI * 0.05, palette.hpWarn, 2, 0.9 * fade);
    } else if (kindCode === SIM2D_EFFECT_KIND.HussiteMitigate) {
      strokeArc(ctx, ex, ey, Math.max(7, radWorld * cam.scale * (0.7 + 0.35 * ageRatio)), angle - 0.85, angle + 0.85, palette.sideB, 2, 0.85 * fade);
    } else if (kindCode === SIM2D_EFFECT_KIND.MeleeShieldBlock) {
      const r1 = Math.max(8, radWorld * cam.scale * (0.7 + 0.45 * ageRatio));
      strokeArc(ctx, ex, ey, r1, angle - 0.85, angle + 0.85, palette.shield, 2.6, 0.92 * fade);
      strokeArc(ctx, ex, ey, r1 + 4.5, angle - 0.7, angle + 0.7, palette.shield, 1.6, 0.62 * fade);
    } else if (kindCode === SIM2D_EFFECT_KIND.MeleeReflect) {
      const lenPx = Math.max(10, Math.min(28, radWorld * cam.scale));
      const cos = Math.cos(angle), sin = Math.sin(angle);
      ctx.strokeStyle = palette.hpBad;
      ctx.globalAlpha = 0.92 * fade;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(ex, ey);
      ctx.lineTo(ex + cos * lenPx * 0.5 - sin * 3.5, ey + sin * lenPx * 0.5 + cos * 3.5);
      ctx.lineTo(ex + cos * lenPx, ey + sin * lenPx);
      ctx.stroke();
    } else if (kindCode === SIM2D_EFFECT_KIND.AuraLost) {
      strokeArc(ctx, ex, ey, Math.max(12, radWorld * cam.scale * (0.45 + 0.65 * ageRatio)), 0, TWO_PI, palette.muted, 1.8, 0.75 * fade, [5, 4]);
    } else if (!drawBuildingEffect(ctx, ex, ey, radWorld, kindCode, ageRatio, cam, palette)) {
      drawStatusAndChargeEffect(ctx, ex, ey, radWorld, kindCode, ageRatio, cam, palette);
    }
    ctx.restore();
  }

  const frameBase = f * replay.unitCount;
  const pStart = replay.projFrameOffsets[f] ?? 0;
  const pEnd = replay.projFrameOffsets[f + 1] ?? pStart;
  for (let p = pStart; p < pEnd; p++) {
    const ps = sampleSim2dProjectile(replay, p, sampleDt, interpolate, projSampleScratch);
    if (!ps.visible) continue;
    const wx = ps.x, wy = ps.y, vx = ps.vx, vy = ps.vy;
    const sideCode = ps.sideCode, kindCode = ps.kindCode;
    const progress = Math.max(0, Math.min(1, ps.progress));
    const sx = cam.toX(wx), sy = cam.toY(wy);
    if (sx < -28 || sx > cam.width + 28 || sy < -36 || sy > cam.height + 28) continue;
    if (stats) stats.drawnProjs++;
    const arcLift = kindCode === SIM2D_PROJ_KIND.Stone ? 18 : kindCode === SIM2D_PROJ_KIND.Bolt || kindCode === SIM2D_PROJ_KIND.Bullet ? 0 : 7;
    const liftPx = arcLift * Math.sin(Math.PI * progress);
    const color = sideCode === 0 ? palette.sideA : palette.sideB;
    const vLen = Math.hypot(vx, vy) || 1;
    const tailLen = kindCode === SIM2D_PROJ_KIND.Secondary ? 5.5 : kindCode === SIM2D_PROJ_KIND.Bolt || kindCode === SIM2D_PROJ_KIND.Bullet ? 11 : 8;

    ctx.save();
    if (kindCode === SIM2D_PROJ_KIND.Stone) {
      ctx.globalAlpha = 0.3;
      ctx.fillStyle = palette.muted;
      ctx.beginPath();
      ctx.ellipse(sx, sy, 4.5, 2.2, 0, 0, TWO_PI);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(sx, sy - liftPx, 3.6, 0, TWO_PI);
      ctx.fill();
    } else {
      const isSec = kindCode === SIM2D_PROJ_KIND.Secondary;
      ctx.strokeStyle = color;
      if (isSec) { ctx.globalAlpha = 0.88; ctx.setLineDash([2.5, 2]); }
      ctx.lineWidth = isSec ? 1.2 : kindCode === SIM2D_PROJ_KIND.Bullet ? 2.4 : 1.8;
      ctx.beginPath();
      ctx.moveTo(sx - (vx / vLen) * tailLen, sy - liftPx - (vy / vLen) * tailLen);
      ctx.lineTo(sx, sy - liftPx);
      ctx.stroke();
      if (isSec) ctx.setLineDash([]);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(sx, sy - liftPx, isSec ? 1.4 : 2, 0, TWO_PI);
      ctx.fill();
    }
    if (progress >= 0.88 && kindCode !== SIM2D_PROJ_KIND.Stone && !hasNearbyEnemy(replay, frameBase, sideCode, wx, wy)) {
      strokeArc(ctx, sx, sy, 4 + (progress - 0.88) * 35, 0, TWO_PI, palette.muted, 1.2, 0.55);
    }
    ctx.restore();
  }
}

function drawHudBox(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, palette: Sim2dPalette, alpha: number) {
  ctx.fillStyle = palette.surface;
  ctx.globalAlpha = alpha;
  ctx.fillRect(x, y, w, h);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
}

export function drawCanvasHud(ctx: CanvasRenderingContext2D, cam: Sim2dCamera, palette: Sim2dPalette, envWatermark = '开阔平地 2D') {
  const { width, height, gridStep, scale } = cam;
  const barPx = Math.max(24, Math.min(110, gridStep * scale));
  const hudY = height - 14;
  ctx.save();
  drawHudBox(ctx, 8, hudY - 18, barPx + 42, 22, palette, 0.88);
  ctx.strokeStyle = palette.text;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(14, hudY - 5);
  ctx.lineTo(14 + barPx, hudY - 5);
  ctx.moveTo(14, hudY - 9);
  ctx.lineTo(14, hudY - 3);
  ctx.moveTo(14 + barPx, hudY - 9);
  ctx.lineTo(14 + barPx, hudY - 3);
  ctx.stroke();

  ctx.fillStyle = palette.text;
  ctx.font = `600 11px ${palette.fontNum}`;
  ctx.fillText(`${gridStep} 格`, 19 + barPx, hudY - 3);

  ctx.font = `500 11px ${palette.fontSans}`;
  const midW = ctx.measureText(envWatermark).width;
  const totalHudW = midW + 106;
  const rx = Math.max(barPx + 58, width - totalHudW - 8);
  if (rx + totalHudW <= width - 4) {
    drawHudBox(ctx, rx, hudY - 18, totalHudW, 22, palette, 0.85);
    ctx.fillStyle = palette.sideA;
    ctx.fillText('A 侧', rx + 6, hudY - 3);
    ctx.strokeStyle = palette.sideA;
    ctx.lineWidth = 1.4;
    drawVectorArrow(ctx, rx + 30, hudY - 7, rx + 44, hudY - 7, 4);
    ctx.fillStyle = palette.muted;
    ctx.fillText(envWatermark, rx + 49, hudY - 3);
    const bArrX = rx + 54 + midW;
    ctx.strokeStyle = palette.sideB;
    drawVectorArrow(ctx, bArrX + 14, hudY - 7, bArrX, hudY - 7, 4);
    ctx.fillStyle = palette.sideB;
    ctx.fillText('B 侧', bArrX + 18, hudY - 3);
  } else {
    const compactW = midW + 16;
    const cx = Math.max(barPx + 56, width - compactW - 8);
    if (cx + compactW <= width - 4) {
      drawHudBox(ctx, cx, hudY - 18, compactW, 22, palette, 0.88);
      ctx.fillStyle = palette.text2;
      ctx.fillText(envWatermark, cx + 8, hudY - 3);
    }
  }
  ctx.restore();
}
