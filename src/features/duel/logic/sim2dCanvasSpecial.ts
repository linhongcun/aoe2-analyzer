/**
 * issue 2017：2D 战场 Canvas 7 类特色战斗机制轻量矢量绘制层（纯语义令牌，零硬编码色，严守 killScaleMax 门控与窄屏防叠字退化）。
 */
import { SIM2D_UNIT_FRAME_STRIDE, SIM2D_UNIT_SPECIAL_STRIDE, SIM2D_UNIT_STATE, type Sim2dReplay, type Sim2dUnitMeta } from '../../../domain/sim2d/types';
import type { Sim2dCamera } from './sim2dCanvasLayers';
import { drawUnitStatusMarkers } from './sim2dCanvasStatus';
import type { Sim2dPalette } from './sim2dPalette';

/** issue 2045：底层绘制外放光环范围圈（仅 auraSourceActive bit 6 置位即实际覆盖 >= 1 名友军时绘制，零画布叠字）。 */
export function drawUnitAuraRings(ctx: CanvasRenderingContext2D, replay: Sim2dReplay, frameBase: number, cam: Sim2dCamera, palette: Sim2dPalette) {
  const spFrames = replay.unitSpecialFrames;
  if (!spFrames) return;
  const { unitCount, units, unitFrames } = replay;
  for (let i = 0; i < unitCount; i++) {
    const u = units[i]!;
    if (!u.auraRange || u.auraRange <= 0) continue;
    const uOff = (frameBase + i) * SIM2D_UNIT_FRAME_STRIDE;
    const st = unitFrames[uOff + 4];
    if (st === SIM2D_UNIT_STATE.Dead || st === SIM2D_UNIT_STATE.Unborn) continue;
    const flags = spFrames[(frameBase + i) * SIM2D_UNIT_SPECIAL_STRIDE + 3] ?? 0;
    if ((flags & 0x40) === 0) continue;

    const sx = cam.toX(unitFrames[uOff]!);
    const sy = cam.toY(unitFrames[uOff + 1]!);
    const rPx = Math.max(18, u.auraRange * cam.scale);
    ctx.save();
    ctx.fillStyle = palette.hpGood;
    ctx.globalAlpha = 0.08;
    ctx.beginPath();
    ctx.arc(sx, sy, rPx, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = palette.hpGood;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 1.4;
    ctx.setLineDash([6, 4]);
    ctx.stroke();
    ctx.restore();
  }
}

/** 底层绘制胡斯派战车后排 50% 远程减伤掩护扇区（仅 hussiteActive bit 5 置位时绘制，绝不遮挡图标）。 */
export function drawHussiteCoverSectors(ctx: CanvasRenderingContext2D, replay: Sim2dReplay, frameBase: number, cam: Sim2dCamera, palette: Sim2dPalette) {
  const spFrames = replay.unitSpecialFrames;
  if (!spFrames) return;
  const { unitCount, units, unitFrames } = replay;
  for (let i = 0; i < unitCount; i++) {
    const u = units[i]!;
    if (!u.hasHussiteCover) continue;
    const uOff = (frameBase + i) * SIM2D_UNIT_FRAME_STRIDE;
    const st = unitFrames[uOff + 4];
    if (st === SIM2D_UNIT_STATE.Dead || st === SIM2D_UNIT_STATE.Unborn) continue;
    const flags = spFrames[(frameBase + i) * SIM2D_UNIT_SPECIAL_STRIDE + 3] ?? 0;
    if ((flags & 0x20) === 0) continue;

    const sx = cam.toX(unitFrames[uOff]!);
    const sy = cam.toY(unitFrames[uOff + 1]!);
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
  // issue 2045：编队实时增益底部柔和绿弧（bit 7，45+ 步兵同屏不叠字）
  if ((flags & 0x80) !== 0) {
    ctx.save();
    ctx.strokeStyle = palette.hpGood;
    ctx.globalAlpha = 0.85;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.arc(sx, sy, rPx + 2.8, Math.PI * 0.22, Math.PI * 0.78);
    ctx.stroke();
    ctx.restore();
  }

  // 下马步兵持续绿色细虚环
  if (u.spawnKind === 'dismount') {
    ctx.save();
    ctx.strokeStyle = palette.hpGood;
    ctx.globalAlpha = 0.85;
    ctx.lineWidth = 1.6;
    ctx.setLineDash([3, 2]);
    ctx.beginPath();
    ctx.arc(sx, sy, rPx + 2.4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 躲箭护盾分段弧（亮青 --color-tree-tech-rg）
  if (u.shieldMax && u.shieldMax > 0 && shieldLeft > 0) {
    const ratio = Math.min(1, shieldLeft / u.shieldMax);
    const span = Math.PI * 1.5 * ratio;
    const start = -Math.PI * 0.5 - span * 0.5;
    ctx.save();
    ctx.strokeStyle = palette.shield;
    ctx.globalAlpha = 0.92;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(sx, sy, rPx + 3.5, start, start + span);
    ctx.stroke();
    ctx.restore();
  }

  // issue 2045：女真铁浮屠前向亮青短实弧（位置区分躲箭盾顶部弧）
  if (u.hasMeleeShield && shieldLeft > 0) {
    ctx.save();
    ctx.strokeStyle = palette.shield;
    ctx.globalAlpha = 0.94;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(sx, sy, rPx + 3.8, facing - 0.65, facing + 0.65);
    ctx.stroke();
    ctx.restore();
  }

  // 蓄力就绪短琥珀弧（环顶与血条间）
  if (u.hasCharge && chargePct >= 99) {
    ctx.save();
    ctx.strokeStyle = palette.hpWarn;
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(sx, sy, rPx + 2.4, -Math.PI * 0.78, -Math.PI * 0.22);
    ctx.stroke();
    ctx.restore();
  }

  // 撕裂护甲：血条右侧 -N 微标（高密度/极窄屏 rPx < 9 退化为 3px 琥珀圆点防叠字）
  if (armorStrip > 0) {
    ctx.save();
    ctx.fillStyle = palette.hpWarn;
    if (rPx >= 9) {
      ctx.font = `700 10px ${palette.fontNum}`;
      ctx.fillText(`-${armorStrip}`, bx + barW + 2.5, by + barH + 1);
    } else {
      ctx.beginPath();
      ctx.arc(bx + barW + 3, by + barH * 0.5, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 战斗回血：左下角克制矢量细十字（零 emoji）
  if ((flags & 0x10) !== 0 && hpRatio < 0.999) {
    const cx = sx - rPx * 0.72;
    const cy = sy + rPx * 0.72;
    const arm = 2.8;
    ctx.save();
    ctx.strokeStyle = palette.hpGood;
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx - arm, cy);
    ctx.lineTo(cx + arm, cy);
    ctx.moveTo(cx, cy - arm);
    ctx.lineTo(cx, cy + arm);
    ctx.stroke();
    ctx.restore();
  }

  // 击杀成长：严格门控 u.killScaleMax && killStacks > 0（P0-1），血条左侧叠绘 1–4 紫色圆点
  const killStacks = flags & 0x0f;
  if (u.killScaleMax && killStacks > 0) {
    const dots = Math.min(u.killScaleMax, killStacks);
    ctx.save();
    ctx.fillStyle = palette.killStack;
    ctx.strokeStyle = palette.surface;
    ctx.lineWidth = 0.8;
    ctx.globalAlpha = 0.95;
    for (let d = 0; d < dots; d++) {
      const dx = bx - 3.5 - d * 4.2;
      const dy = by + barH * 0.5;
      ctx.beginPath();
      ctx.arc(dx, dy, 1.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  // issue 2046：命中 DoT 微滴、减速底弧、低血破盾外环与充能远程就绪弧
  drawUnitStatusMarkers(ctx, sx, sy, rPx, statusFlags, palette);
}
