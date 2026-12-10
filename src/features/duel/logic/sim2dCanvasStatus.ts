/**
 * issue 2046：2D 战场画布轻量状态视觉反馈层（DoT 微滴、命中减速底弧、低血破盾外环与波纹、6 格格查回血圈、充能远程就绪弧/波纹）。
 * 纯复用既有 Sim2dPalette 20 项语义令牌，零硬编码色。
 */
import { SIM2D_EFFECT_KIND } from '../../../domain/sim2d/types';
import type { Sim2dCamera } from './sim2dCanvasLayers';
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
    ctx.fillStyle = palette.hpGood;
    ctx.globalAlpha = 0.08 * fade;
    ctx.beginPath();
    ctx.arc(ex, ey, rPx, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = palette.hpGood;
    ctx.globalAlpha = 0.55 * fade;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
    const arm = 4;
    ctx.globalAlpha = 0.85 * fade;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(ex - arm, ey);
    ctx.lineTo(ex + arm, ey);
    ctx.moveTo(ex, ey - arm);
    ctx.lineTo(ex, ey + arm);
    ctx.stroke();
    return true;
  }

  if (kindCode === SIM2D_EFFECT_KIND.LowHpTransform) {
    const rPx = Math.max(8, radWorld * cam.scale * (0.65 + 0.55 * ageRatio));
    ctx.strokeStyle = palette.hpWarn;
    ctx.globalAlpha = 0.9 * (1 - ageRatio);
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(ex, ey, rPx, 0, Math.PI * 2);
    ctx.stroke();
    return true;
  }

  if (kindCode === SIM2D_EFFECT_KIND.RangedChargeBurst) {
    const rPx = Math.max(7, radWorld * cam.scale * (0.6 + 0.5 * ageRatio));
    ctx.strokeStyle = palette.hpWarn;
    ctx.globalAlpha = 0.78 * (1 - ageRatio);
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(ex, ey, rPx, 0, Math.PI * 2);
    ctx.stroke();
    return true;
  }

  return false;
}

export function drawUnitStatusMarkers(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  rPx: number,
  statusFlags: number,
  palette: Sim2dPalette,
): void {
  if (!statusFlags) return;

  // 低血破盾变身（0x08）：琥珀实线外环
  if ((statusFlags & 0x08) !== 0) {
    ctx.save();
    ctx.strokeStyle = palette.hpWarn;
    ctx.globalAlpha = 0.92;
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    ctx.arc(sx, sy, rPx + 2.8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 命中减速（0x04）：脚下亮青虚线底弧
  if ((statusFlags & 0x04) !== 0) {
    ctx.save();
    ctx.strokeStyle = palette.shield;
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = 2.0;
    ctx.setLineDash([3, 2]);
    ctx.beginPath();
    ctx.arc(sx, sy, rPx + 3.4, Math.PI * 0.18, Math.PI * 0.82);
    ctx.stroke();
    ctx.restore();
  }

  // 充能远程就绪（0x10）：复用环顶短琥珀弧
  if ((statusFlags & 0x10) !== 0) {
    ctx.save();
    ctx.strokeStyle = palette.hpWarn;
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(sx, sy, rPx + 2.4, -Math.PI * 0.78, -Math.PI * 0.22);
    ctx.stroke();
    ctx.restore();
  }

  // 流血 / 箭毒 DoT（0x01 | 0x02）：肩侧 2 枚细小红色微滴
  if ((statusFlags & 0x03) !== 0) {
    const dx = rPx * 0.76 + 1.5;
    const dy = -rPx * 0.35;
    ctx.save();
    ctx.fillStyle = palette.hpBad;
    ctx.strokeStyle = palette.surface;
    ctx.lineWidth = 0.7;
    ctx.globalAlpha = 0.95;
    ctx.beginPath();
    ctx.arc(sx + dx, sy + dy, 2.0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(sx + dx + 2.4, sy + dy + 3.2, 1.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}
