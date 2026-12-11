/**
 * issue 2075：2D 战场 Canvas 防御建筑分层绘制模块（严守 20 项 SIM2D_PALETTE_TOKENS 纯令牌，零改 tokens.css）。
 * 覆盖：最大射程圈（受开关控制）、未点近射孔死角环（独立自动提亮）、圆角方座+城垛角标+图标+5px 厚血条+驻军/圣物徽章、
 * 碎石斜纹废墟方座、倒塌/弹兵特效（15/16）与爆塔弹出驻军绿虚环标识。
 */
import { SIM2D_EFFECT_KIND, SIM2D_UNIT_FRAME_STRIDE, SIM2D_UNIT_STATE } from '../../../domain/sim2d/types';
import type { Sim2dCamera } from './sim2dCanvasLayers';
import { getSim2dBuildingIcon } from './sim2dIconCache';
import type { Sim2dPalette } from './sim2dPalette';
import type { Sim2dReplayViewModel } from './sim2dViewModel';

const BUILDING_DEATH_FADE_SEC = 2.0;

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function buildingHalfPx(outlineRadius: number, scale: number): number {
  return Math.max(10, Math.min(38, outlineRadius * scale));
}

/** 地面覆盖层：建筑最大射程圈（受 showBuildingRanges 开关控制）+ 最小射程死角环（未点近射孔时常驻，敌入死角提亮）。 */
export function drawBuildingRangeRings(
  ctx: CanvasRenderingContext2D,
  vm: Sim2dReplayViewModel,
  frameIndex: number,
  cam: Sim2dCamera,
  palette: Sim2dPalette,
  showBuildingRanges: boolean,
): void {
  const { replay, blindUnitMask } = vm;
  const { units, unitCount, unitFrames } = replay;
  const frameBase = frameIndex * unitCount;

  for (let i = 0; i < unitCount; i++) {
    const u = units[i]!;
    if (u.entityKind !== 'building') continue;
    const off = (frameBase + i) * SIM2D_UNIT_FRAME_STRIDE;
    const st = unitFrames[off + 4];
    if (st === SIM2D_UNIT_STATE.Dead || st === SIM2D_UNIT_STATE.Unborn) continue;
    const sx = cam.toX(unitFrames[off]!);
    const sy = cam.toY(unitFrames[off + 1]!);
    const halfPx = buildingHalfPx(u.outlineRadius, cam.scale);

    if (showBuildingRanges && u.rng > 0) {
      const rangePx = Math.max(halfPx + 6, (u.rng + u.collisionRadius) * cam.scale);
      ctx.save();
      ctx.strokeStyle = u.side === 'a' ? palette.sideA : palette.sideB;
      ctx.globalAlpha = 0.24;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.arc(sx, sy, rangePx, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    const mr = u.minRange ?? 0;
    if (mr > 0 && u.rng > 0) {
      const activeBlind = blindUnitMask[frameBase + i] === 1;
      const blindPx = Math.max(halfPx + 3, (mr + u.collisionRadius) * cam.scale);
      ctx.save();
      ctx.fillStyle = palette.warnSoft;
      ctx.globalAlpha = activeBlind ? 0.3 : 0.18;
      ctx.beginPath();
      ctx.arc(sx, sy, blindPx, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = palette.hpWarn;
      ctx.globalAlpha = activeBlind ? 0.9 : 0.55;
      ctx.lineWidth = activeBlind ? 2.4 : 1.4;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.arc(sx, sy, blindPx, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }
}

/** 倒塌废墟方座（碎石斜纹 + 虚线外框 + 阵营叉号，0..2s 由 0.62 缓降至常驻 0.28）。 */
export function drawCollapsedBuilding(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  outlineRadius: number,
  side: 'a' | 'b',
  dtDead: number,
  cam: Sim2dCamera,
  palette: Sim2dPalette,
): void {
  const halfPx = buildingHalfPx(outlineRadius, cam.scale);
  const alpha = dtDead < BUILDING_DEATH_FADE_SEC ? 0.28 + 0.34 * (1 - dtDead / BUILDING_DEATH_FADE_SEC) : 0.28;
  const x = sx - halfPx;
  const y = sy - halfPx;
  const size = halfPx * 2;
  const r = Math.min(6, halfPx * 0.25);

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = palette.surface;
  roundRectPath(ctx, x, y, size, size, r);
  ctx.fill();

  // 碎石斜纹
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + 4, y + size - 5);
  ctx.lineTo(x + size - 5, y + 4);
  ctx.moveTo(x + 4, y + size * 0.55);
  ctx.lineTo(x + size * 0.55, y + 4);
  ctx.moveTo(x + size * 0.45, y + size - 4);
  ctx.lineTo(x + size - 4, y + size * 0.45);
  ctx.stroke();

  // 虚线外框
  ctx.lineWidth = 1.4;
  ctx.setLineDash([4, 3]);
  roundRectPath(ctx, x, y, size, size, r);
  ctx.stroke();
  ctx.setLineDash([]);

  // 中心阵营叉号
  const cross = Math.max(4, halfPx * 0.36);
  ctx.strokeStyle = side === 'a' ? palette.sideA : palette.sideB;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(sx - cross, sy - cross);
  ctx.lineTo(sx + cross, sy + cross);
  ctx.moveTo(sx + cross, sy - cross);
  ctx.lineTo(sx - cross, sy + cross);
  ctx.stroke();
  ctx.restore();
}

function drawFortressFallback(ctx: CanvasRenderingContext2D, sx: number, sy: number, halfPx: number, color: string) {
  const w = halfPx * 0.95;
  const h = halfPx * 0.8;
  ctx.save();
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.85;
  ctx.fillRect(sx - w * 0.5, sy - h * 0.25, w, h * 0.75);
  const merlon = w * 0.24;
  ctx.fillRect(sx - w * 0.5, sy - h * 0.55, merlon, h * 0.34);
  ctx.fillRect(sx - merlon * 0.5, sy - h * 0.55, merlon, h * 0.34);
  ctx.fillRect(sx + w * 0.5 - merlon, sy - h * 0.55, merlon, h * 0.34);
  ctx.restore();
}

/** 存活防御建筑主体层（按 y 升序绘制：圆角方座、阵营框与城垛角标、建筑图标、5px 厚血条与右下角驻军/圣物徽章）。 */
export function drawAliveBuildings(
  ctx: CanvasRenderingContext2D,
  vm: Sim2dReplayViewModel,
  frameIndex: number,
  cam: Sim2dCamera,
  palette: Sim2dPalette,
  onIconReady?: () => void,
): void {
  const { replay } = vm;
  const { units, unitCount, unitFrames } = replay;
  const frameBase = frameIndex * unitCount;
  const aliveIndices: number[] = [];

  for (let i = 0; i < unitCount; i++) {
    const u = units[i]!;
    if (u.entityKind !== 'building') continue;
    const st = unitFrames[(frameBase + i) * SIM2D_UNIT_FRAME_STRIDE + 4];
    if (st === SIM2D_UNIT_STATE.Dead || st === SIM2D_UNIT_STATE.Unborn) continue;
    aliveIndices.push(i);
  }
  aliveIndices.sort((a, b) => (unitFrames[(frameBase + a) * SIM2D_UNIT_FRAME_STRIDE + 1] ?? 0) - (unitFrames[(frameBase + b) * SIM2D_UNIT_FRAME_STRIDE + 1] ?? 0));

  for (const i of aliveIndices) {
    const u = units[i]!;
    const off = (frameBase + i) * SIM2D_UNIT_FRAME_STRIDE;
    const sx = cam.toX(unitFrames[off]!);
    const sy = cam.toY(unitFrames[off + 1]!);
    const hpRatio = Math.max(0, Math.min(1, unitFrames[off + 3] ?? 0));
    const halfPx = buildingHalfPx(u.outlineRadius, cam.scale);
    const x = sx - halfPx;
    const y = sy - halfPx;
    const size = halfPx * 2;
    const r = Math.min(6, halfPx * 0.25);
    const sideColor = u.side === 'a' ? palette.sideA : palette.sideB;
    const sideSoft = u.side === 'a' ? palette.sideASoft : palette.sideBSoft;

    ctx.save();
    // 底面与阵营轻洗底
    ctx.fillStyle = palette.surface;
    roundRectPath(ctx, x, y, size, size, r);
    ctx.fill();
    ctx.globalAlpha = 0.45;
    ctx.fillStyle = sideSoft;
    roundRectPath(ctx, x, y, size, size, r);
    ctx.fill();
    ctx.globalAlpha = 1;

    // 阵营色盲友好外框：A 方实线粗框 / B 方浅衬 + 双框
    if (u.side === 'a') {
      ctx.strokeStyle = sideColor;
      ctx.lineWidth = 2.4;
      roundRectPath(ctx, x, y, size, size, r);
      ctx.stroke();
    } else {
      ctx.strokeStyle = palette.surface;
      ctx.lineWidth = 3.8;
      roundRectPath(ctx, x, y, size, size, r);
      ctx.stroke();
      ctx.strokeStyle = sideColor;
      ctx.lineWidth = 2.0;
      roundRectPath(ctx, x, y, size, size, r);
      ctx.stroke();
    }

    // 建筑图标（内边距 3px 裁切）
    const icon = getSim2dBuildingIcon(u.pic, onIconReady);
    const pad = 3;
    const innerSize = Math.max(8, size - pad * 2);
    if (icon) {
      ctx.save();
      roundRectPath(ctx, x + pad, y + pad, innerSize, innerSize, Math.max(2, r - 1));
      ctx.clip();
      ctx.drawImage(icon, x + pad, y + pad, innerSize, innerSize);
      ctx.restore();
    } else {
      drawFortressFallback(ctx, sx, sy, halfPx, sideColor);
    }

    // 四角 4x4 堡垒城垛角标
    const cSz = 4;
    ctx.fillStyle = sideColor;
    ctx.fillRect(x - 1, y - 1, cSz, cSz);
    ctx.fillRect(x + size - cSz + 1, y - 1, cSz, cSz);
    ctx.fillRect(x - 1, y + size - cSz + 1, cSz, cSz);
    ctx.fillRect(x + size - cSz + 1, y + size - cSz + 1, cSz, cSz);

    // 独立 5px 厚血条
    const barW = Math.max(26, halfPx * 2.1);
    const barH = 5;
    const bx = sx - barW * 0.5;
    const by = y - 4 - barH;
    ctx.fillStyle = palette.control;
    ctx.fillRect(bx, by, barW, barH);
    ctx.fillStyle = hpRatio > 0.5 ? palette.hpGood : hpRatio > 0.25 ? palette.hpWarn : palette.hpBad;
    ctx.fillRect(bx, by, barW * hpRatio, barH);
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 0.9;
    ctx.strokeRect(bx, by, barW, barH);

    // 右下角高对比度驻军 / 圣物徽章
    const gCnt = u.initialGarrisonCount ?? 0;
    const rCnt = u.initialRelicCount ?? 0;
    if (gCnt > 0 || rCnt > 0) {
      const badge = gCnt > 0 && rCnt > 0 ? `驻${gCnt}+${rCnt}` : gCnt > 0 ? `驻${gCnt}` : `圣${rCnt}`;
      ctx.font = `700 10px ${palette.fontNum}`;
      const tw = ctx.measureText(badge).width;
      const bw = Math.ceil(tw + 7);
      const bh = 14;
      const rx = x + size - bw + 3;
      const ry = y + size - bh + 3;
      ctx.fillStyle = palette.text;
      roundRectPath(ctx, rx, ry, bw, bh, 3);
      ctx.fill();
      ctx.strokeStyle = palette.surface;
      ctx.lineWidth = 1;
      roundRectPath(ctx, rx, ry, bw, bh, 3);
      ctx.stroke();
      ctx.fillStyle = palette.surface;
      ctx.textBaseline = 'middle';
      ctx.fillText(badge, rx + 3.5, ry + bh * 0.5 + 0.5);
    }
    ctx.restore();
  }
}

/** 爆塔弹出驻军外圈绿色细虚环 + 顶角实心绿点（严禁受 unitSpecialFrames 门控）。 */
export function drawEjectedGarrisonMarker(ctx: CanvasRenderingContext2D, sx: number, sy: number, rPx: number, palette: Sim2dPalette): void {
  ctx.save();
  ctx.strokeStyle = palette.hpGood;
  ctx.globalAlpha = 0.88;
  ctx.lineWidth = 1.6;
  ctx.setLineDash([3, 2]);
  ctx.beginPath();
  ctx.arc(sx, sy, rPx + 2.4, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
  ctx.fillStyle = palette.hpGood;
  ctx.beginPath();
  ctx.arc(sx + rPx * 0.72, sy - rPx * 0.72, 2.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** 渲染建筑倒塌扩环（BuildingCollapse=15）与爆塔弹兵波纹（GarrisonEject=16）。 */
export function drawBuildingEffect(
  ctx: CanvasRenderingContext2D,
  ex: number,
  ey: number,
  radWorld: number,
  kindCode: number,
  ageRatio: number,
  cam: Sim2dCamera,
  palette: Sim2dPalette,
): boolean {
  if (kindCode === SIM2D_EFFECT_KIND.BuildingCollapse) {
    const baseR = Math.max(12, radWorld * cam.scale);
    const outerR = baseR * (0.55 + 0.85 * ageRatio);
    const innerR = baseR * (0.35 + 0.55 * ageRatio);
    ctx.globalAlpha = 0.85 * (1 - ageRatio);
    ctx.strokeStyle = palette.hpBad;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(ex, ey, outerR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = palette.hpWarn;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(ex, ey, innerR, 0, Math.PI * 2);
    ctx.stroke();
    return true;
  }
  if (kindCode === SIM2D_EFFECT_KIND.GarrisonEject) {
    const baseR = Math.max(14, radWorld * cam.scale);
    const r = baseR * (0.5 + 0.9 * ageRatio);
    ctx.globalAlpha = 0.9 * (1 - ageRatio);
    ctx.strokeStyle = palette.hpGood;
    ctx.lineWidth = 2.0;
    ctx.setLineDash([5, 3]);
    ctx.beginPath();
    ctx.arc(ex, ey, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    return true;
  }
  return false;
}
