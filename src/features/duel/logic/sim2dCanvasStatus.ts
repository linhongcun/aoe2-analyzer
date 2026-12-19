/** 2D 战场画布轻量状态视觉反馈层（纯复用既有 Sim2dPalette 语义令牌，零硬编码色）。 */
import { SIM2D_EFFECT_KIND } from '../../../domain/sim2d/types';
import { drawCrossPlus, strokeArc, TWO_PI, type Sim2dCamera } from './sim2dCanvasLayers';
import type { Sim2dPalette } from './sim2dPalette';

export function drawStatusAndChargeEffect(
  ctx: CanvasRenderingContext2D,
  ex: number,
  ey: number,
  radWorld: number,
  kindCode: number,
  ageRatio: number,
  cam: Sim2dCamera,
  palette: Sim2dPalette,
): boolean {
  if (kindCode === SIM2D_EFFECT_KIND.DeathHealZone) {
    const rPx = Math.max(16, radWorld * cam.scale);
    const fade = Math.max(0.25, 1 - ageRatio * 0.65);
    ctx.save();
    ctx.fillStyle = palette.hpGood;
    ctx.globalAlpha = 0.08 * fade;
    ctx.beginPath();
    ctx.arc(ex, ey, rPx, 0, TWO_PI);
    ctx.fill();
    ctx.restore();
    strokeArc(ctx, ex, ey, rPx, 0, TWO_PI, palette.hpGood, 1.5, 0.55 * fade, [5, 4]);
    drawCrossPlus(ctx, ex, ey, 4, palette.hpGood, 1.8, 0.85 * fade);
    return true;
  }
  if (kindCode === SIM2D_EFFECT_KIND.LowHpTransform) {
    strokeArc(ctx, ex, ey, Math.max(8, radWorld * cam.scale * (0.65 + 0.55 * ageRatio)), 0, TWO_PI, palette.hpWarn, 2.2, 0.9 * (1 - ageRatio));
    return true;
  }
  if (kindCode === SIM2D_EFFECT_KIND.RangedChargeBurst) {
    strokeArc(ctx, ex, ey, Math.max(7, radWorld * cam.scale * (0.6 + 0.5 * ageRatio)), 0, TWO_PI, palette.hpWarn, 1.8, 0.78 * (1 - ageRatio));
    return true;
  }
  return false;
}

export function drawUnitStatusMarkers(ctx: CanvasRenderingContext2D, sx: number, sy: number, rPx: number, statusFlags: number, palette: Sim2dPalette): void {
  if (!statusFlags) return;
  if ((statusFlags & 0x08) !== 0) strokeArc(ctx, sx, sy, rPx + 2.8, 0, TWO_PI, palette.hpWarn, 2.1, 0.92);
  if ((statusFlags & 0x04) !== 0) strokeArc(ctx, sx, sy, rPx + 3.4, Math.PI * 0.18, Math.PI * 0.82, palette.shield, 2.0, 0.9, [3, 2]);
  if ((statusFlags & 0x10) !== 0) strokeArc(ctx, sx, sy, rPx + 2.4, -Math.PI * 0.78, -Math.PI * 0.22, palette.hpWarn, 2.2, 0.9);
  if ((statusFlags & 0x03) !== 0) {
    const dx = rPx * 0.76 + 1.5, dy = -rPx * 0.35;
    ctx.save();
    ctx.fillStyle = palette.hpBad;
    ctx.strokeStyle = palette.surface;
    ctx.lineWidth = 0.7;
    ctx.globalAlpha = 0.95;
    for (const [ox, oy, rad] of [[dx, dy, 2.0], [dx + 2.4, dy + 3.2, 1.6]] as const) {
      ctx.beginPath();
      ctx.arc(sx + ox, sy + oy, rad, 0, TWO_PI);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }
}
