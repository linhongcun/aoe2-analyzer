/**
 * issue 2016：2D 战场 Canvas 纯渲染器主入口（热路径零对象分配、双主题纯令牌、预留 4px 血条间距）。
 */
import { SIM2D_UNIT_FRAME_STRIDE, SIM2D_UNIT_SPECIAL_STRIDE, SIM2D_UNIT_STATE } from '../../../domain/sim2d/types';
import {
  drawAliveBuildings,
  drawBuildingRangeRings,
  drawCollapsedBuilding,
  drawEjectedGarrisonMarker,
} from './sim2dCanvasBuildings';
import { drawEnvTerrainLayer, drawEnvTopBadges } from './sim2dCanvasEnv';
import { drawCanvasHud, drawEffectsAndProjectiles, drawFacingMarker, drawUnitShape, type Sim2dCamera } from './sim2dCanvasLayers';
import { drawHussiteCoverSectors, drawUnitAuraRings, drawUnitSpecialMarkers } from './sim2dCanvasSpecial';
import { getSim2dUnitIcon } from './sim2dIconCache';
import type { Sim2dPalette } from './sim2dPalette';
import type { Sim2dReplayViewModel } from './sim2dViewModel';

export interface Sim2dCanvasDrawParams {
  readonly ctx: CanvasRenderingContext2D;
  readonly width: number;
  readonly height: number;
  readonly vm: Sim2dReplayViewModel;
  readonly frameIndex: number;
  readonly palette: Sim2dPalette;
  readonly showBuildingRanges?: boolean;
  readonly onIconReady?: () => void;
}

const DEATH_FADE_SEC = 2.0;
const MIN_WORLD_W = 8;
const MIN_WORLD_H = 5;
const HP_GAP_PX = 4; // 预留 issue 2017 机制徽标 4px 间距

let sortedIndices = new Int32Array(0);
let sortedYs = new Float32Array(0);

function ensureSortBuffers(n: number) {
  if (sortedIndices.length < n) {
    sortedIndices = new Int32Array(n);
    sortedYs = new Float32Array(n);
  }
}

export function drawSim2dCanvas({ ctx, width, height, vm, frameIndex, palette, showBuildingRanges = true, onIconReady }: Sim2dCanvasDrawParams): void {
  if (width <= 0 || height <= 0) return;
  const { replay, deathTimes, blindUnitMask, retreatCapLines } = vm;
  const f = Math.min(Math.max(0, frameIndex), Math.max(0, replay.frameCount - 1));
  const t = replay.times[f] ?? 0;
  const { bounds, units, unitCount, unitFrames } = replay;

  let maxOutR = 0.25;
  for (let i = 0; i < unitCount; i++) if (units[i]!.outlineRadius > maxOutR) maxOutR = units[i]!.outlineRadius;
  const padWorld = Math.max(1.8, maxOutR * 3);
  const worldW = Math.max(MIN_WORLD_W, bounds.maxX - bounds.minX + padWorld * 2);
  const worldH = Math.max(MIN_WORLD_H, bounds.maxY - bounds.minY + padWorld * 2);
  const cx = (bounds.minX + bounds.maxX) * 0.5;
  const cy = (bounds.minY + bounds.maxY) * 0.5;
  const scale = Math.min(width / worldW, height / worldH);
  const toX = (wx: number) => width * 0.5 + (wx - cx) * scale;
  const toY = (wy: number) => height * 0.5 + (wy - cy) * scale;
  const gridStep = scale * 2 >= 42 ? 2 : 5;
  const cam: Sim2dCamera = { width, height, cx, cy, scale, gridStep, toX, toY };
  const denseMode = unitCount > 120 || scale < 13;
  const compactMinR = scale < 12.5 ? 3.5 : scale < 16 ? 4.4 : 5.2;
  const compactMaxR = scale < 12.5 ? 6.5 : 18;
  const unitRadiusPx = (outlineR: number) =>
    denseMode ? Math.min(compactMaxR, Math.max(compactMinR, outlineR * scale)) : Math.min(18, Math.max(6, outlineR * scale));

  ctx.save();
  // 1. 地层：平地底色 + 阵营洗底 + 网格 + 中轴 + 40 格退距线 + 盲区环
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, width, height);

  const midScreenX = Math.min(width, Math.max(0, toX(0)));
  ctx.globalAlpha = 0.35;
  ctx.fillStyle = palette.sideASoft;
  ctx.fillRect(0, 0, midScreenX, height);
  ctx.fillStyle = palette.sideBSoft;
  ctx.fillRect(midScreenX, 0, width - midScreenX, height);
  ctx.globalAlpha = 1;

  const visMinX = cx - width / (2 * scale);
  const visMaxX = cx + width / (2 * scale);
  const visMinY = cy - height / (2 * scale);
  const visMaxY = cy + height / (2 * scale);
  ctx.strokeStyle = palette.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let gx = Math.floor(visMinX / gridStep) * gridStep; gx <= visMaxX; gx += gridStep) {
    const sx = Math.round(toX(gx)) + 0.5;
    ctx.moveTo(sx, 0);
    ctx.lineTo(sx, height);
  }
  for (let gy = Math.floor(visMinY / gridStep) * gridStep; gy <= visMaxY; gy += gridStep) {
    const sy = Math.round(toY(gy)) + 0.5;
    ctx.moveTo(0, sy);
    ctx.lineTo(width, sy);
  }
  ctx.stroke();

  if (vm.envView && !vm.envView.isDefault) {
    drawEnvTerrainLayer(ctx, cam, midScreenX, palette, vm.envView);
  }
  if (!vm.envView?.highSide) {
    ctx.save();
    ctx.strokeStyle = palette.border;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(midScreenX, 0);
    ctx.lineTo(midScreenX, height);
    ctx.stroke();
    ctx.restore();
  }

  const retreatLabelY = vm.envView?.highSide ? 38 : 16;
  for (const line of retreatCapLines) {
    const lx = toX(line.x);
    if (lx < -4 || lx > width + 4) continue;
    ctx.save();
    ctx.strokeStyle = line.hit ? palette.hpWarn : palette.muted;
    ctx.lineWidth = line.hit ? 1.8 : 1.2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(lx, 0);
    ctx.lineTo(lx, height);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = `600 11px ${palette.fontSans}`;
    ctx.fillStyle = line.hit ? palette.hpWarn : palette.muted;
    ctx.fillText(`${line.side.toUpperCase()} 40格`, Math.min(width - 48, Math.max(6, lx + 4)), retreatLabelY);
    ctx.restore();
  }

  const frameBase = f * unitCount;
  if (vm.hasBuildings) {
    drawBuildingRangeRings(ctx, vm, f, cam, palette, showBuildingRanges);
  }
  for (let i = 0; i < unitCount; i++) {
    if (units[i]!.entityKind === 'building') continue;
    if (blindUnitMask[frameBase + i] !== 1) continue;
    const mr = vm.unitMinRanges[i]!;
    if (mr <= 0) continue;
    const off = (frameBase + i) * SIM2D_UNIT_FRAME_STRIDE;
    ctx.save();
    ctx.strokeStyle = palette.hpWarn;
    ctx.lineWidth = 1.4;
    ctx.globalAlpha = 0.65;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.arc(toX(unitFrames[off]!), toY(unitFrames[off + 1]!), Math.max(8, mr * scale), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 1.5 外放光环范围圈与胡斯派战车后排 50% 掩护扇区（绘于单位底层，绝不遮挡图标）
  drawUnitAuraRings(ctx, replay, frameBase, cam, palette);
  drawHussiteCoverSectors(ctx, replay, frameBase, cam, palette);

  // 2. 阵亡/废墟淡出层（建筑绘碎石方座，其余绘幽灵环与叉号；严格跳过 Unborn）
  const restAlpha = denseMode ? 0.08 : 0.12;
  for (let i = 0; i < unitCount; i++) {
    const off = (frameBase + i) * SIM2D_UNIT_FRAME_STRIDE;
    if (unitFrames[off + 4] !== SIM2D_UNIT_STATE.Dead) continue;
    const u = units[i]!;
    const dtDead = deathTimes[i]! >= 0 ? Math.max(0, t - deathTimes[i]!) : DEATH_FADE_SEC;
    const sx = toX(unitFrames[off]!);
    const sy = toY(unitFrames[off + 1]!);
    if (u.entityKind === 'building') {
      drawCollapsedBuilding(ctx, sx, sy, u.outlineRadius, u.side, dtDead, cam, palette);
      continue;
    }
    const alpha = dtDead < DEATH_FADE_SEC ? restAlpha + 0.45 * (1 - dtDead / DEATH_FADE_SEC) : restAlpha;
    const rPx = unitRadiusPx(u.outlineRadius);
    const cross = Math.max(denseMode ? 2 : 3, rPx * 0.42);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.arc(sx, sy, rPx * 0.78, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = u.side === 'a' ? palette.sideA : palette.sideB;
    ctx.beginPath();
    ctx.moveTo(sx - cross, sy - cross);
    ctx.lineTo(sx + cross, sy + cross);
    ctx.moveTo(sx + cross, sy - cross);
    ctx.lineTo(sx - cross, sy + cross);
    ctx.stroke();
    ctx.restore();
  }

  // 3. 存活建筑主体层（位于废墟之上、可动单位之下）
  if (vm.hasBuildings) {
    drawAliveBuildings(ctx, vm, f, cam, palette, onIconReady);
  }

  // 4. 存活可移动单位层（跳过建筑，按 y 升序渲染）
  ensureSortBuffers(unitCount);
  let aliveCount = 0;
  for (let i = 0; i < unitCount; i++) {
    if (units[i]!.entityKind === 'building') continue;
    const off = (frameBase + i) * SIM2D_UNIT_FRAME_STRIDE;
    const st = unitFrames[off + 4];
    if (st === SIM2D_UNIT_STATE.Dead || st === SIM2D_UNIT_STATE.Unborn) continue;
    sortedIndices[aliveCount] = i;
    sortedYs[aliveCount] = unitFrames[off + 1]!;
    aliveCount++;
  }
  for (let i = 1; i < aliveCount; i++) {
    const keyIdx = sortedIndices[i]!;
    const keyY = sortedYs[i]!;
    let j = i - 1;
    while (j >= 0 && sortedYs[j]! > keyY) {
      sortedIndices[j + 1] = sortedIndices[j]!;
      sortedYs[j + 1] = sortedYs[j]!;
      j--;
    }
    sortedIndices[j + 1] = keyIdx;
    sortedYs[j + 1] = keyY;
  }

  for (let k = 0; k < aliveCount; k++) {
    const i = sortedIndices[k]!;
    const u = units[i]!;
    const off = (frameBase + i) * SIM2D_UNIT_FRAME_STRIDE;
    const sx = toX(unitFrames[off]!);
    const sy = toY(unitFrames[off + 1]!);
    const facing = unitFrames[off + 2]!;
    const hpRatio = Math.max(0, Math.min(1, unitFrames[off + 3]!));
    const stateCode = unitFrames[off + 4]!;
    const rPx = unitRadiusPx(u.outlineRadius);
    const compactUnit = denseMode && rPx < 5.6;
    const sideColor = u.side === 'a' ? palette.sideA : palette.sideB;
    const icon = rPx >= 9 ? getSim2dUnitIcon(u.pic, onIconReady) : null;

    drawUnitShape(ctx, sx, sy, rPx, u, sideColor, palette.surface, icon, compactUnit);
    drawFacingMarker(ctx, sx, sy, rPx, facing, u.side, sideColor, palette.surface, compactUnit);

    if (stateCode === SIM2D_UNIT_STATE.Windup) {
      ctx.save();
      ctx.strokeStyle = palette.hpWarn;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(sx, sy, rPx + 2.6, facing - 0.75, facing + 0.75);
      ctx.stroke();
      ctx.restore();
    }
    if (!u.ranged && stateCode === SIM2D_UNIT_STATE.Attacking) {
      ctx.save();
      ctx.strokeStyle = sideColor;
      ctx.lineWidth = 2.4;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.arc(sx, sy, rPx + 6, facing - 0.65, facing + 0.65);
      ctx.stroke();
      ctx.restore();
    }
    if (blindUnitMask[frameBase + i] === 1) {
      ctx.save();
      ctx.strokeStyle = palette.hpWarn;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([3, 2]);
      ctx.beginPath();
      ctx.arc(sx, sy, rPx + 4.2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // issue 2044：全场存活 > 120 且高密度模式下仅绘制受损单位血条，避免步/骑混编割裂
    const showHpBar = !(denseMode && aliveCount > 120) || hpRatio < 0.995;
    const barW = denseMode ? Math.max(7.5, Math.min(20, rPx * 1.9)) : Math.max(14, Math.min(34, rPx * 2.1));
    const barH = denseMode ? 2.4 : rPx >= 11 ? 4 : 3;
    const hpGap = denseMode ? 2 : HP_GAP_PX;
    const bx = sx - barW * 0.5;
    const by = sy - rPx - hpGap - barH;
    if (showHpBar) {
      ctx.fillStyle = palette.control;
      ctx.fillRect(bx, by, barW, barH);
      ctx.fillStyle = hpRatio > 0.5 ? palette.hpGood : hpRatio > 0.25 ? palette.hpWarn : palette.hpBad;
      ctx.fillRect(bx, by, barW * hpRatio, barH);
      if (!denseMode) {
        ctx.strokeStyle = palette.border;
        ctx.lineWidth = 0.8;
        ctx.strokeRect(bx, by, barW, barH);
      }
    }

    if (u.spawnKind === 'garrison') {
      drawEjectedGarrisonMarker(ctx, sx, sy, rPx, palette);
    }

    if (replay.unitSpecialFrames) {
      const spOff = (frameBase + i) * SIM2D_UNIT_SPECIAL_STRIDE;
      drawUnitSpecialMarkers(
        ctx,
        u,
        sx,
        sy,
        rPx,
        bx,
        by,
        barW,
        barH,
        hpRatio,
        replay.unitSpecialFrames[spOff] ?? 0,
        replay.unitSpecialFrames[spOff + 1] ?? 0,
        replay.unitSpecialFrames[spOff + 2] ?? 0,
        replay.unitSpecialFrames[spOff + 3] ?? 0,
        replay.unitSpecialFrames[spOff + 4] ?? 0,
        facing,
        palette,
      );
    }
  }

  // 5. 特效与弹道层 + 6. 顶角环境标注与 HUD 层
  drawEffectsAndProjectiles(ctx, replay, f, cam, palette);
  drawEnvTopBadges(ctx, cam, palette, vm.envView);
  const baseWatermark = vm.envView?.hudWatermark ?? '开阔平地 2D';
  const hudWatermark = vm.hasBuildings ? `${baseWatermark}${width < 420 ? ' ·建筑' : ' · 含阵地建筑'}` : baseWatermark;
  drawCanvasHud(ctx, cam, palette, hudWatermark);
  ctx.restore();
}
