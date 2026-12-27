/**
 * issue 2047：2D 战场 Canvas 高地坡度高程区、下坡脊线箭头、窄口 4.0 格壁面斜纹与顶角环境胶囊渲染层。
 * 100% 读取 tokens.css 语义令牌（经 Sim2dPalette），零硬编码色值、零 Unicode 箭头。
 */
import { SIM2D_BATTLE_ENV_PHYSICS } from '../../../domain/sim2d/types';
import type { DuelBattleEnvView } from './duelEnvView';
import { drawVectorArrow, type Sim2dCamera } from './sim2dCanvasLayers';
import type { Sim2dPalette } from './sim2dPalette';

function drawCapsule(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  fill: string,
  border: string,
  textColor: string,
  font: string,
): number {
  ctx.save();
  ctx.font = font;
  const tw = ctx.measureText(text).width;
  const padX = 8;
  const w = tw + padX * 2;
  const h = 22;
  ctx.fillStyle = fill;
  ctx.globalAlpha = 0.94;
  ctx.fillRect(x, y, w, h);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = border;
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  ctx.fillStyle = textColor;
  ctx.fillText(text, x + padX, y + 15);
  ctx.restore();
  return w;
}

/** 地层环境叠加：高地坡区洗底/等高线/下坡脊线 + 窄口 ±2.0 格壁面与外侧 45 度暗纹。 */
export function drawChokepointWalls(
  ctx: CanvasRenderingContext2D,
  cam: Sim2dCamera,
  palette: Sim2dPalette,
): void {
  const { width, height, toY } = cam;
  const hw = SIM2D_BATTLE_ENV_PHYSICS.CHOKEPOINT_HALF_WIDTH;
  const topWallY = Math.max(0, Math.min(height, toY(-hw)));
  const botWallY = Math.max(0, Math.min(height, toY(hw)));

  const drawBlockedBand = (bandY: number, bandH: number) => {
    if (bandH <= 0.5) return;
    ctx.save();
    // 100% 不透明底色先遮盖壁外溢出像素（替代主画布矢量 ctx.clip() 与离屏条带 flush）
    ctx.globalAlpha = 1;
    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, bandY, width, bandH);
    ctx.fillStyle = palette.surface;
    ctx.globalAlpha = 0.76;
    ctx.fillRect(0, bandY, width, bandH);
    ctx.strokeStyle = palette.border;
    ctx.globalAlpha = 0.6;
    ctx.lineWidth = 1.1;
    const step = 12;
    ctx.beginPath();
    for (let x = -bandH; x < width + bandH; x += step) {
      const t0 = Math.max(0, -x / bandH);
      const t1 = Math.min(1, (width - x) / bandH);
      if (t1 > t0) {
        ctx.moveTo(x + t0 * bandH, bandY + t0 * bandH);
        ctx.lineTo(x + t1 * bandH, bandY + t1 * bandH);
      }
    }
    ctx.stroke();
    ctx.restore();
  };

  drawBlockedBand(0, topWallY);
  drawBlockedBand(botWallY, height - botWallY);

  ctx.save();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = palette.text2;
  ctx.lineWidth = 2;
  ctx.beginPath();
  if (topWallY > 0 && topWallY < height) {
    ctx.moveTo(0, topWallY);
    ctx.lineTo(width, topWallY);
  }
  if (botWallY > 0 && botWallY < height) {
    ctx.moveTo(0, botWallY);
    ctx.lineTo(width, botWallY);
  }
  ctx.stroke();
  ctx.restore();
}

export function drawEnvTerrainLayer(
  ctx: CanvasRenderingContext2D,
  cam: Sim2dCamera,
  midScreenX: number,
  palette: Sim2dPalette,
  envView?: DuelBattleEnvView,
  deferChokeWalls = false,
): void {
  if (!envView || envView.isDefault) return;
  const { width, height } = cam;

  // 高地坡度视觉层
  if (envView.highSide) {
    const isA = envView.highSide === 'a';
    const highX = isA ? 0 : midScreenX;
    const highW = isA ? midScreenX : width - midScreenX;
    const lowX = isA ? midScreenX : 0;
    const lowW = isA ? width - midScreenX : midScreenX;
    const ridgeColor = envView.hasAnyCivPassive ? palette.hpGood : isA ? palette.sideA : palette.sideB;
    const highWash = envView.hasAnyCivPassive ? palette.goodSoft : isA ? palette.sideASoft : palette.sideBSoft;

    ctx.save();
    // 高地侧柔和抬升底色 + 低地侧轻度暗衬
    ctx.fillStyle = highWash;
    ctx.globalAlpha = 0.42;
    ctx.fillRect(highX, 0, highW, height);
    ctx.fillStyle = palette.control;
    ctx.globalAlpha = 0.22;
    ctx.fillRect(lowX, 0, lowW, height);

    // 内侧虚线等高步阶
    ctx.globalAlpha = 0.45;
    ctx.strokeStyle = ridgeColor;
    ctx.lineWidth = 1;
    ctx.setLineDash([6, 6]);
    for (const offset of [28, 56]) {
      const cx = isA ? midScreenX - offset : midScreenX + offset;
      if (cx > 4 && cx < width - 4) {
        ctx.beginPath();
        ctx.moveTo(cx + 0.5, 0);
        ctx.lineTo(cx + 0.5, height);
        ctx.stroke();
      }
    }
    ctx.setLineDash([]);

    // 中轴实线脊线与指向低地的下坡矢量箭头
    ctx.globalAlpha = 0.88;
    ctx.strokeStyle = ridgeColor;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(midScreenX, 0);
    ctx.lineTo(midScreenX, height);
    ctx.stroke();

    const dir = isA ? 1 : -1;
    ctx.lineWidth = 1.6;
    ctx.globalAlpha = 0.78;
    for (const frac of [0.24, 0.5, 0.76]) {
      const ay = height * frac;
      drawVectorArrow(ctx, midScreenX + dir * 2, ay, midScreenX + dir * 15, ay, 4.5);
    }
    ctx.restore();
  }

  // 窄口隘口 ±2.0 格对称壁面与外侧不可通行 45 度斜纹（支持延后到单位层之上遮盖，零越壁且零 clip 开销）
  if (!deferChokeWalls && envView.effectiveTerrain === 'chokepoint') {
    drawChokepointWalls(ctx, cam, palette);
  }
}

/** 顶角高地倍率胶囊与窄口顶部居中通道宽胶囊（自适应窄屏防撞字）。 */
export function drawEnvTopBadges(
  ctx: CanvasRenderingContext2D,
  cam: Sim2dCamera,
  palette: Sim2dPalette,
  envView?: DuelBattleEnvView,
): void {
  if (!envView || envView.isDefault) return;
  const { width } = cam;
  const compact = width < 520;
  const font = `600 11px ${palette.fontSans}`;

  if (envView.highSide) {
    const isA = envView.highSide === 'a';
    const highText = compact ? envView.canvasTopHighCompact : envView.canvasTopHighDesktop;
    const lowText = compact ? envView.canvasTopLowCompact : envView.canvasTopLowDesktop;
    const highFill = envView.hasAnyCivPassive ? palette.goodSoft : isA ? palette.sideASoft : palette.sideBSoft;
    const highBorder = envView.hasAnyCivPassive ? palette.hpGood : isA ? palette.sideA : palette.sideB;

    ctx.save();
    ctx.font = font;
    const highW = ctx.measureText(highText).width + 16;
    const lowW = ctx.measureText(lowText).width + 16;
    ctx.restore();

    if (isA) {
      drawCapsule(ctx, 8, 8, highText, highFill, highBorder, palette.text, font);
      if (8 + highW + 8 + lowW <= width - 8) {
        drawCapsule(ctx, width - lowW - 8, 8, lowText, palette.surface, palette.border, palette.text2, font);
      }
    } else {
      drawCapsule(ctx, width - highW - 8, 8, highText, highFill, highBorder, palette.text, font);
      if (8 + lowW + 8 + highW <= width - 8) {
        drawCapsule(ctx, 8, 8, lowText, palette.surface, palette.border, palette.text2, font);
      }
    }
  }

  if (envView.effectiveTerrain === 'chokepoint') {
    const chokeText = compact ? '窄口 4.0 格' : '窄口隘口 · 通道宽 4.0 格';
    ctx.save();
    ctx.font = font;
    const cw = ctx.measureText(chokeText).width + 16;
    ctx.restore();
    const cy = envView.highSide ? 34 : 8;
    const cx = Math.max(8, Math.min(width - cw - 8, Math.round((width - cw) * 0.5)));
    drawCapsule(ctx, cx, cy, chokeText, palette.surface, palette.border, palette.text, font);
  }
}
