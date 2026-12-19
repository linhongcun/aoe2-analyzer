/** 2D 战场 Canvas 7 类特色战斗机制轻量矢量绘制层（纯语义令牌，零硬编码色）。 */
import { SIM2D_UNIT_FRAME_STRIDE, SIM2D_UNIT_SPECIAL_STRIDE, type Sim2dReplay, type Sim2dUnitMeta } from '../../../domain/sim2d/types';
import { drawCrossPlus, isAliveUnitState, strokeArc, TWO_PI, type Sim2dCamera } from './sim2dCanvasLayers';
import { drawUnitStatusMarkers } from './sim2dCanvasStatus';
import type { Sim2dPalette } from './sim2dPalette';

/** 底层绘制外放光环范围圈（仅 auraSourceActive bit 6 置位时绘制，零画布叠字）。 */
export function drawUnitAuraRings(ctx: CanvasRenderingContext2D, replay: Sim2dReplay, frameBase: number, cam: Sim2dCamera, palette: Sim2dPalette) {
  const spFrames = replay.unitSpecialFrames;
  if (!spFrames) return;
  const { unitCount, units, unitFrames } = replay;
  for (let i = 0; i < unitCount; i++) {
    const u = units[i]!;
    if (!u.auraRange || u.auraRange <= 0) continue;
    const uOff = (frameBase + i) * SIM2D_UNIT_FRAME_STRIDE;
    if (!isAliveUnitState(unitFrames[uOff + 4]) || ((spFrames[(frameBase + i) * SIM2D_UNIT_SPECIAL_STRIDE + 3] ?? 0) & 0x40) === 0) continue;
    const sx = cam.toX(unitFrames[uOff]!), sy = cam.toY(unitFrames[uOff + 1]!), rPx = Math.max(18, u.auraRange * cam.scale);
    ctx.save();
    ctx.fillStyle = palette.hpGood;
    ctx.globalAlpha = 0.08;
    ctx.beginPath();
    ctx.arc(sx, sy, rPx, 0, TWO_PI);
    ctx.fill();
    ctx.restore();
    strokeArc(ctx, sx, sy, rPx, 0, TWO_PI, palette.hpGood, 1.4, 0.45, [6, 4]);
  }
}

/** 底层绘制胡斯派战车后排 50% 远程减伤掩护扇区（仅 hussiteActive bit 5 置位时绘制）。 */
export function drawHussiteCoverSectors(ctx: CanvasRenderingContext2D, replay: Sim2dReplay, frameBase: number, cam: Sim2dCamera, palette: Sim2dPalette) {
  const spFrames = replay.unitSpecialFrames;
  if (!spFrames) return;
  const { unitCount, units, unitFrames } = replay;
  for (let i = 0; i < unitCount; i++) {
    const u = units[i]!;
    if (!u.hasHussiteCover) continue;
    const uOff = (frameBase + i) * SIM2D_UNIT_FRAME_STRIDE;
    if (!isAliveUnitState(unitFrames[uOff + 4]) || ((spFrames[(frameBase + i) * SIM2D_UNIT_SPECIAL_STRIDE + 3] ?? 0) & 0x20) === 0) continue;
    const sx = cam.toX(unitFrames[uOff]!), sy = cam.toY(unitFrames[uOff + 1]!);
    const backAngle = u.side === 'a' ? Math.PI : 0;
    const sectorR = Math.max(24, Math.min(72, 2.8 * cam.scale));
    ctx.save();
    ctx.fillStyle = palette.sideB;
    ctx.globalAlpha = 0.11;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.arc(sx, sy, sectorR, backAngle - 0.52, backAngle + 0.52);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = palette.sideB;
    ctx.globalAlpha = 0.42;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 3]);
    ctx.stroke();
    ctx.restore();
  }
}

/** 单兵级 7 类轻量机制矢量反馈。 */
export function drawUnitSpecialMarkers(
  ctx: CanvasRenderingContext2D,
  u: Sim2dUnitMeta,
  sx: number,
  sy: number,
  rPx: number,
  bx: number,
  by: number,
  barW: number,
  barH: number,
  hpRatio: number,
  chargePct: number,
  shieldLeft: number,
  armorStrip: number,
  flags: number,
  statusFlags: number,
  facing: number,
  palette: Sim2dPalette,
) {
  if ((flags & 0x80) !== 0) strokeArc(ctx, sx, sy, rPx + 2.8, Math.PI * 0.22, Math.PI * 0.78, palette.hpGood, 2.0, 0.85);
  if (u.spawnKind === 'dismount') strokeArc(ctx, sx, sy, rPx + 2.4, 0, TWO_PI, palette.hpGood, 1.6, 0.85, [3, 2]);
  if (u.shieldMax && u.shieldMax > 0 && shieldLeft > 0) {
    const span = Math.PI * 1.5 * Math.min(1, shieldLeft / u.shieldMax);
    const start = -Math.PI * 0.5 - span * 0.5;
    strokeArc(ctx, sx, sy, rPx + 3.5, start, start + span, palette.shield, 2.2, 0.92);
  }
  if (u.hasMeleeShield && shieldLeft > 0) strokeArc(ctx, sx, sy, rPx + 3.8, facing - 0.65, facing + 0.65, palette.shield, 2.5, 0.94);
  if (u.hasCharge && chargePct >= 99) strokeArc(ctx, sx, sy, rPx + 2.4, -Math.PI * 0.78, -Math.PI * 0.22, palette.hpWarn, 2.2, 0.9);

  if (armorStrip > 0) {
    ctx.save();
    ctx.fillStyle = palette.hpWarn;
    if (rPx >= 9) {
      ctx.font = `700 10px ${palette.fontNum}`;
      ctx.fillText(`-${armorStrip}`, bx + barW + 2.5, by + barH + 1);
    } else {
      ctx.beginPath();
      ctx.arc(bx + barW + 3, by + barH * 0.5, 2.2, 0, TWO_PI);
      ctx.fill();
    }
    ctx.restore();
  }

  if ((flags & 0x10) !== 0 && hpRatio < 0.999) {
    drawCrossPlus(ctx, sx - rPx * 0.72, sy + rPx * 0.72, 2.8, palette.hpGood, 1.6, 0.9);
  }

  const killStacks = flags & 0x0f;
  if (u.killScaleMax && killStacks > 0) {
    const dots = Math.min(u.killScaleMax, killStacks);
    ctx.save();
    ctx.fillStyle = palette.killStack;
    ctx.strokeStyle = palette.surface;
    ctx.lineWidth = 0.8;
    ctx.globalAlpha = 0.95;
    for (let d = 0; d < dots; d++) {
      ctx.beginPath();
      ctx.arc(bx - 3.5 - d * 4.2, by + barH * 0.5, 1.9, 0, TWO_PI);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }
  drawUnitStatusMarkers(ctx, sx, sy, rPx, statusFlags, palette);
}
