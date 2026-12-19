/** 2D 战场 Canvas 防御建筑分层绘制模块（严守 20 项 SIM2D_PALETTE_TOKENS 纯令牌，零改 tokens.css）。 */
import { SIM2D_EFFECT_KIND, SIM2D_UNIT_FRAME_STRIDE } from '../../../domain/sim2d/types';
import { drawCrossMark, drawHealthBar, isAliveUnitState, strokeArc, TWO_PI, type Sim2dCamera } from './sim2dCanvasLayers';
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

const buildingHalfPx = (outlineRadius: number, scale: number) => Math.max(10, Math.min(38, outlineRadius * scale));

/** 地面覆盖层：建筑最大射程圈（受 showBuildingRanges 开关控制）+ 最小射程死角环。 */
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
    if (!isAliveUnitState(unitFrames[off + 4])) continue;
    const sx = cam.toX(unitFrames[off]!), sy = cam.toY(unitFrames[off + 1]!);
    const halfPx = buildingHalfPx(u.outlineRadius, cam.scale);

    if (showBuildingRanges && u.rng > 0) {
      strokeArc(ctx, sx, sy, Math.max(halfPx + 6, (u.rng + u.collisionRadius) * cam.scale), 0, TWO_PI, u.side === 'a' ? palette.sideA : palette.sideB, 1.2, 0.24, [6, 4]);
    }
    const mr = u.minRange ?? 0;
    if (mr > 0 && u.rng > 0) {
      const activeBlind = blindUnitMask[frameBase + i] === 1;
      const blindPx = Math.max(halfPx + 3, (mr + u.collisionRadius) * cam.scale);
      ctx.save();
      ctx.fillStyle = palette.warnSoft;
      ctx.globalAlpha = activeBlind ? 0.3 : 0.18;
      ctx.beginPath();
      ctx.arc(sx, sy, blindPx, 0, TWO_PI);
      ctx.fill();
      ctx.restore();
      strokeArc(ctx, sx, sy, blindPx, 0, TWO_PI, palette.hpWarn, activeBlind ? 2.4 : 1.4, activeBlind ? 0.9 : 0.55, [4, 3]);
    }
  }
}

/** 倒塌废墟方座（碎石斜纹 + 虚线外框 + 阵营叉号）。 */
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
  const x = sx - halfPx, y = sy - halfPx, size = halfPx * 2, r = Math.min(6, halfPx * 0.25);

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = palette.surface;
  roundRectPath(ctx, x, y, size, size, r);
  ctx.fill();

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

  ctx.lineWidth = 1.4;
  ctx.setLineDash([4, 3]);
  roundRectPath(ctx, x, y, size, size, r);
  ctx.stroke();
  ctx.setLineDash([]);
  drawCrossMark(ctx, sx, sy, Math.max(4, halfPx * 0.36), side === 'a' ? palette.sideA : palette.sideB, 1.8);
  ctx.restore();
}

function drawFortressFallback(ctx: CanvasRenderingContext2D, sx: number, sy: number, halfPx: number, color: string) {
  const w = halfPx * 0.95, h = halfPx * 0.8, merlon = w * 0.24;
  ctx.save();
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.85;
  ctx.fillRect(sx - w * 0.5, sy - h * 0.25, w, h * 0.75);
  ctx.fillRect(sx - w * 0.5, sy - h * 0.55, merlon, h * 0.34);
  ctx.fillRect(sx - merlon * 0.5, sy - h * 0.55, merlon, h * 0.34);
  ctx.fillRect(sx + w * 0.5 - merlon, sy - h * 0.55, merlon, h * 0.34);
  ctx.restore();
}

/** 存活防御建筑主体层（按 y 升序绘制：圆角方座、阵营框与城垛角标、建筑图标、5px 厚血条与驻军/圣物徽章）。 */
export function drawAliveBuildings(
  ctx: CanvasRenderingContext2D,
  vm: Sim2dReplayViewModel,
  frameIndex: number,
  cam: Sim2dCamera,
  palette: Sim2dPalette,
  onIconReady?: () => void,
): void {
  const { units, unitCount, unitFrames } = vm.replay;
  const frameBase = frameIndex * unitCount;
  const aliveIndices: number[] = [];

  for (let i = 0; i < unitCount; i++) {
    if (units[i]!.entityKind === 'building' && isAliveUnitState(unitFrames[(frameBase + i) * SIM2D_UNIT_FRAME_STRIDE + 4])) aliveIndices.push(i);
  }
  aliveIndices.sort((a, b) => (unitFrames[(frameBase + a) * SIM2D_UNIT_FRAME_STRIDE + 1] ?? 0) - (unitFrames[(frameBase + b) * SIM2D_UNIT_FRAME_STRIDE + 1] ?? 0));

  for (const i of aliveIndices) {
    const u = units[i]!;
    const off = (frameBase + i) * SIM2D_UNIT_FRAME_STRIDE;
    const sx = cam.toX(unitFrames[off]!), sy = cam.toY(unitFrames[off + 1]!);
    const hpRatio = Math.max(0, Math.min(1, unitFrames[off + 3] ?? 0));
    const halfPx = buildingHalfPx(u.outlineRadius, cam.scale);
    const x = sx - halfPx, y = sy - halfPx, size = halfPx * 2, r = Math.min(6, halfPx * 0.25);
    const sideColor = u.side === 'a' ? palette.sideA : palette.sideB;

    ctx.save();
    ctx.fillStyle = palette.surface;
    roundRectPath(ctx, x, y, size, size, r);
    ctx.fill();
    ctx.globalAlpha = 0.45;
    ctx.fillStyle = u.side === 'a' ? palette.sideASoft : palette.sideBSoft;
    roundRectPath(ctx, x, y, size, size, r);
    ctx.fill();
    ctx.globalAlpha = 1;

    if (u.side === 'b') {
      ctx.strokeStyle = palette.surface;
      ctx.lineWidth = 3.8;
      roundRectPath(ctx, x, y, size, size, r);
      ctx.stroke();
    }
    ctx.strokeStyle = sideColor;
    ctx.lineWidth = u.side === 'a' ? 2.4 : 2.0;
    roundRectPath(ctx, x, y, size, size, r);
    ctx.stroke();

    const icon = getSim2dBuildingIcon(u.pic, onIconReady);
    const innerSize = Math.max(8, size - 6);
    if (icon) {
      ctx.save();
      roundRectPath(ctx, x + 3, y + 3, innerSize, innerSize, Math.max(2, r - 1));
      ctx.clip();
      ctx.drawImage(icon, x + 3, y + 3, innerSize, innerSize);
      ctx.restore();
    } else {
      drawFortressFallback(ctx, sx, sy, halfPx, sideColor);
    }

    ctx.fillStyle = sideColor;
    ctx.fillRect(x - 1, y - 1, 4, 4);
    ctx.fillRect(x + size - 3, y - 1, 4, 4);
    ctx.fillRect(x - 1, y + size - 3, 4, 4);
    ctx.fillRect(x + size - 3, y + size - 3, 4, 4);

    const barW = Math.max(26, halfPx * 2.1);
    drawHealthBar(ctx, sx - barW * 0.5, y - 9, barW, 5, hpRatio, palette, 0.9);

    const gCnt = u.initialGarrisonCount ?? 0, rCnt = u.initialRelicCount ?? 0;
    if (gCnt > 0 || rCnt > 0) {
      const badge = gCnt > 0 && rCnt > 0 ? `驻${gCnt}+${rCnt}` : gCnt > 0 ? `驻${gCnt}` : `圣${rCnt}`;
      ctx.font = `700 10px ${palette.fontNum}`;
      const bw = Math.ceil(ctx.measureText(badge).width + 7), bh = 14;
      const rx = x + size - bw + 3, ry = y + size - bh + 3;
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

/** 爆塔弹出驻军外圈绿色细虚环 + 顶角实心绿点。 */
export function drawEjectedGarrisonMarker(ctx: CanvasRenderingContext2D, sx: number, sy: number, rPx: number, palette: Sim2dPalette): void {
  strokeArc(ctx, sx, sy, rPx + 2.4, 0, TWO_PI, palette.hpGood, 1.6, 0.88, [3, 2]);
  ctx.save();
  ctx.fillStyle = palette.hpGood;
  ctx.beginPath();
  ctx.arc(sx + rPx * 0.72, sy - rPx * 0.72, 2.6, 0, TWO_PI);
  ctx.fill();
  ctx.restore();
}

/** 渲染建筑倒塌扩环与爆塔弹兵波纹。 */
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
    const alpha = 0.85 * (1 - ageRatio);
    strokeArc(ctx, ex, ey, baseR * (0.55 + 0.85 * ageRatio), 0, TWO_PI, palette.hpBad, 2.4, alpha);
    strokeArc(ctx, ex, ey, baseR * (0.35 + 0.55 * ageRatio), 0, TWO_PI, palette.hpWarn, 1.6, alpha);
    return true;
  }
  if (kindCode === SIM2D_EFFECT_KIND.GarrisonEject) {
    strokeArc(ctx, ex, ey, Math.max(14, radWorld * cam.scale) * (0.5 + 0.9 * ageRatio), 0, TWO_PI, palette.hpGood, 2.0, 0.9 * (1 - ageRatio), [5, 3]);
    return true;
  }
  return false;
}
