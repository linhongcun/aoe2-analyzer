/**
 * 2D 战场 Canvas 密集混编 3 编组行 6 形状、窄口贴壁血条定位与 1px 护边血条绘制辅助模块。
 * - 第 1/2/3 编组行在 4.5 <= rPx < 9.0 且该侧 rowCount > 1 且 rowIndex >= 0 时呈现 6 形状；
 * - rPx < 4.5 或 rowIndex < 0（建筑/弹出驻军）显式退回单兵种 2 态（近战菱形 / 远程圆形）；
 * - 第 3 编组行远程采用倒三角，避免与圆形混淆。
 */
import type { Sim2dUnitMeta } from '../../../domain/sim2d/types';
import type { Sim2dPalette } from './sim2dPalette';

const TWO_PI = Math.PI * 2;
export const MIXED_SHAPE_MIN_R = 4.5;
export const ICON_MIN_R = 9.0;
export const WALL_HALF_STROKE_PX = 1.0;
export const HP_GAP_PX = 4;

export interface Sim2dShapeCounters {
  meleeRow0: number;
  meleeRow1: number;
  meleeRow2: number;
  rangedRow0: number;
  rangedRow1: number;
  rangedRow2: number;
  fallbackTwoState: number;
  icons: number;
  drawnUnits: number;
  culledUnits: number;
  drawnProjs: number;
  drawnHpBars: number;
  hpFlipped: number;
  hpClamped: number;
}

export function createSim2dShapeCounters(): Sim2dShapeCounters {
  return {
    meleeRow0: 0, meleeRow1: 0, meleeRow2: 0,
    rangedRow0: 0, rangedRow1: 0, rangedRow2: 0,
    fallbackTwoState: 0, icons: 0,
    drawnUnits: 0, culledUnits: 0, drawnProjs: 0,
    drawnHpBars: 0, hpFlipped: 0, hpClamped: 0,
  };
}

export interface ChokeHpBarPlacement {
  readonly topY: number;
  readonly barH: number;
  readonly pad: number;
  readonly flipped: boolean;
  readonly clamped: boolean;
}

/**
 * 窄口通道独立血条层定位纯函数（对齐 gap = denseMode ? 2 : 4, barH = denseMode ? 2.4 : rDrawPx >= 11 ? 4 : 3）。
 * 极窄通道（innerH < barH + 2*pad）先缩 pad 再缩 barH 并居中，确保零丢失、零压壁内缘。
 */
export function positionChokeHpBar(
  sy: number,
  rDrawPx: number,
  denseMode: boolean,
  isDark: boolean,
  wallInnerTopY: number,
  wallInnerBotY: number,
): ChokeHpBarPlacement {
  const baseBarH = denseMode ? 2.4 : rDrawPx >= 11 ? 4 : 3;
  const gap = denseMode ? 2 : HP_GAP_PX;
  const basePad = isDark ? 1 : 0;
  const innerH = Math.max(0, wallInnerBotY - wallInnerTopY);

  let pad = basePad;
  let barH = baseBarH;
  if (innerH < baseBarH + 2 * basePad) {
    if (innerH >= baseBarH) {
      pad = Math.max(0, (innerH - baseBarH) * 0.5);
    } else {
      pad = 0;
      barH = innerH;
    }
  }

  let topY = sy - rDrawPx - gap - barH;
  let flipped = false;
  let clamped = false;
  if (topY - pad < wallInnerTopY) {
    topY = sy + rDrawPx + gap;
    flipped = true;
  }
  const minTop = wallInnerTopY + pad;
  const maxTop = wallInnerBotY - barH - pad;
  if (minTop <= maxTop) {
    const nextTop = Math.max(minTop, Math.min(maxTop, topY));
    if (Math.abs(nextTop - topY) > 1e-6) clamped = true;
    topY = nextTop;
  } else {
    topY = wallInnerTopY + pad + Math.max(0, innerH - barH - 2 * pad) * 0.5;
    clamped = true;
  }
  return { topY, barH, pad, flipped, clamped };
}

/** 带暗色 1px hpCasing 护边的健康血条绘制（零 save/restore）。 */
export function drawHealthBarWithCasing(
  ctx: CanvasRenderingContext2D,
  bx: number,
  by: number,
  barW: number,
  barH: number,
  hpRatio: number,
  palette: Sim2dPalette,
  borderWidth = 0,
  casingPad = 0,
): void {
  if (casingPad > 0 && palette.hpCasing) {
    ctx.fillStyle = palette.hpCasing;
    ctx.fillRect(bx - casingPad, by - casingPad, barW + casingPad * 2, barH + casingPad * 2);
  }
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

function traceShieldPentagon(ctx: CanvasRenderingContext2D, sx: number, sy: number, d: number): void {
  ctx.moveTo(sx - d * 0.82, sy - d * 0.78);
  ctx.lineTo(sx + d * 0.82, sy - d * 0.78);
  ctx.lineTo(sx + d * 0.82, sy + d * 0.08);
  ctx.lineTo(sx, sy + d);
  ctx.lineTo(sx - d * 0.82, sy + d * 0.08);
  ctx.closePath();
}

function traceUpTriangle(ctx: CanvasRenderingContext2D, sx: number, sy: number, d: number): void {
  ctx.moveTo(sx, sy - d);
  ctx.lineTo(sx + d * 0.96, sy + d * 0.72);
  ctx.lineTo(sx - d * 0.96, sy + d * 0.72);
  ctx.closePath();
}

function traceDownTriangle(ctx: CanvasRenderingContext2D, sx: number, sy: number, d: number): void {
  ctx.moveTo(sx - d * 0.96, sy - d * 0.72);
  ctx.lineTo(sx + d * 0.96, sy - d * 0.72);
  ctx.lineTo(sx, sy + d);
  ctx.closePath();
}

/**
 * 绘制单位主体形状（优先 48×48 预裁圆图，无 save/clip/restore；混编中密态 6 形状；极密/非编组退 2 态）。
 */
export function drawMixedUnitShape(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  rPx: number,
  u: Sim2dUnitMeta,
  sideRowCount: number,
  sideColor: string,
  surfaceColor: string,
  icon: HTMLCanvasElement | HTMLImageElement | null,
  compact: boolean,
  stats?: Sim2dShapeCounters,
): void {
  if (rPx >= ICON_MIN_R && icon) {
    ctx.drawImage(icon, sx - rPx, sy - rPx, rPx * 2, rPx * 2);
    if (stats) stats.icons++;
    return;
  }

  const useRowShape = sideRowCount > 1 && u.rowIndex >= 0 && rPx >= MIXED_SHAPE_MIN_R;
  const rowBucket = useRowShape ? Math.min(2, u.rowIndex) : -1;
  ctx.fillStyle = sideColor;
  ctx.beginPath();
  if (u.ranged) {
    const rad = Math.max(compact ? 2.3 : 3, rPx * 0.68);
    if (rowBucket === 1) {
      traceUpTriangle(ctx, sx, sy, rad * 1.12);
      if (stats) stats.rangedRow1++;
    } else if (rowBucket === 2) {
      traceDownTriangle(ctx, sx, sy, rad * 1.12);
      if (stats) stats.rangedRow2++;
    } else {
      ctx.arc(sx, sy, rad, 0, TWO_PI);
      if (stats) {
        if (rowBucket === 0) stats.rangedRow0++;
        else stats.fallbackTwoState++;
      }
    }
  } else {
    const d = Math.max(compact ? 2.7 : 4, rPx * 0.78);
    if (rowBucket === 1) {
      const hs = d * 0.78;
      ctx.rect(sx - hs, sy - hs, hs * 2, hs * 2);
      if (stats) stats.meleeRow1++;
    } else if (rowBucket === 2) {
      traceShieldPentagon(ctx, sx, sy, d);
      if (stats) stats.meleeRow2++;
    } else {
      ctx.moveTo(sx, sy - d);
      ctx.lineTo(sx + d, sy);
      ctx.lineTo(sx, sy + d);
      ctx.lineTo(sx - d, sy);
      ctx.closePath();
      if (stats) {
        if (rowBucket === 0) stats.meleeRow0++;
        else stats.fallbackTwoState++;
      }
    }
  }
  ctx.fill();
  if (u.side === 'b') {
    ctx.strokeStyle = surfaceColor;
    ctx.lineWidth = compact ? 0.9 : 1.2;
    ctx.stroke();
  }
  if (u.ranged && rowBucket >= 0) {
    ctx.fillStyle = surfaceColor;
    ctx.beginPath();
    ctx.arc(sx, sy + (rowBucket === 1 ? rPx * 0.08 : rowBucket === 2 ? -rPx * 0.08 : 0), 1.15, 0, TWO_PI);
    ctx.fill();
  }
}

/** 绘制朝向箭头（B 方 V 形显式设 lineJoin='round'，窄口模式下钳制箭头外伸不超过壁内缘）。 */
export function drawFacingMarkerClamped(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  rPx: number,
  facing: number,
  side: 'a' | 'b',
  sideColor: string,
  surfaceColor: string,
  compact: boolean,
  chokeTopY?: number,
  chokeBotY?: number,
): void {
  const cos = Math.cos(facing);
  const sin = Math.sin(facing);
  let tipOut = compact ? Math.max(2.4, rPx * 0.62) : 5.5;
  const baseOut = compact ? 0.6 : 1.2;
  if (chokeTopY !== undefined && chokeBotY !== undefined) {
    const pad = side === 'b' ? 1.1 : 0.7;
    if (sin > 1e-4) tipOut = Math.min(tipOut, Math.max(0, (chokeBotY - pad - sy) / sin - rPx));
    else if (sin < -1e-4) tipOut = Math.min(tipOut, Math.max(0, (chokeTopY + pad - sy) / sin - rPx));
  }
  const tx = sx + cos * (rPx + tipOut);
  const ty = sy + sin * (rPx + tipOut);
  const bx = sx + cos * (rPx + baseOut);
  const by = sy + sin * (rPx + baseOut);
  const halfW = Math.min(compact ? 2.8 : 4.2, Math.max(compact ? 1.6 : 2.6, rPx * 0.34));
  const px = -sin * halfW;
  const py = cos * halfW;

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
    ctx.lineJoin = 'round';
    ctx.lineWidth = compact ? 1.2 : 1.8;
    ctx.beginPath();
    ctx.moveTo(bx + px, by + py);
    ctx.lineTo(tx, ty);
    ctx.lineTo(bx - px, by - py);
    ctx.stroke();
  }
}
