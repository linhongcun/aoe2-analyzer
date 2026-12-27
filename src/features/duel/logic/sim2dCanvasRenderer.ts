/**
 * 2D 战场 Canvas 纯渲染器主入口：
 * - 接入 Sim2dCameraRect 视口变换、子帧单位/弹道插值与视口 AABB 剔除；
 * - 紧凑单位采用离屏图章缓存（本体+单/双环单次 drawImage）+ 朝向箭头合批（消除 Skia 密集描边慢路径）；
 * - 窄口模式采用设备像素对齐的离屏条带合成替代主画布矢量 ctx.clip()，严守 0 越壁与独立血条层。
 */
import type { Sim2dCameraRect } from '../../../domain/sim2d/camera';
import { locateSim2dSample, sampleSim2dUnitsInto } from '../../../domain/sim2d/interpolation';
import {
  SIM2D_BATTLE_ENV_PHYSICS,
  SIM2D_UNIT_FRAME_STRIDE,
  SIM2D_UNIT_SPECIAL_STRIDE,
  SIM2D_UNIT_STATE,
} from '../../../domain/sim2d/types';
import { drawAliveBuildings, drawBuildingRangeRings, drawCollapsedBuilding, drawEjectedGarrisonMarker } from './sim2dCanvasBuildings';
import { drawChokepointWalls, drawEnvTerrainLayer, drawEnvTopBadges } from './sim2dCanvasEnv';
import {
  drawCanvasHud,
  drawCrossMark,
  drawEffectsAndProjectiles,
  isAliveUnitState,
  strokeArc,
  TWO_PI,
  type Sim2dCamera,
} from './sim2dCanvasLayers';
import {
  drawFacingMarkerClamped,
  drawHealthBarWithCasing,
  drawMixedUnitShape,
  HP_GAP_PX,
  ICON_MIN_R,
  positionChokeHpBar,
  WALL_HALF_STROKE_PX,
  type Sim2dShapeCounters,
} from './sim2dCanvasShapes';
import { drawHussiteCoverSectors, drawUnitAuraRings, drawUnitSpecialMarkers } from './sim2dCanvasSpecial';
import { getSim2dCircularUnitIcon } from './sim2dIconCache';
import type { Sim2dPalette } from './sim2dPalette';
import { getSim2dUnitStamp, recordShapeCounter } from './sim2dStampCache';
import type { Sim2dReplayViewModel } from './sim2dViewModel';

export interface Sim2dCanvasDrawParams {
  readonly ctx: CanvasRenderingContext2D;
  readonly width: number;
  readonly height: number;
  readonly dpr?: number;
  readonly vm: Sim2dReplayViewModel;
  readonly frameIndex: number;
  readonly palette: Sim2dPalette;
  readonly showBuildingRanges?: boolean;
  readonly onIconReady?: () => void;
  readonly cameraRect?: Sim2dCameraRect;
  readonly time?: number;
  readonly interpolate?: boolean;
  readonly stats?: Sim2dShapeCounters;
}

const DEATH_FADE_SEC = 2.0;
const MIN_WORLD_W = 8;
const MIN_WORLD_H = 5;

let sortedIndices = new Int32Array(0);
let sortedYs = new Float32Array(0);
let interpUnitsBuf = new Float32Array(0);
let hpIdxBuf = new Int32Array(0);
let hpSxBuf = new Float32Array(0);
let hpSyBuf = new Float32Array(0);
let hpRDrawBuf = new Float32Array(0);
let hpBarWBuf = new Float32Array(0);
let hpRatioBuf = new Float32Array(0);
let hpShowBarBuf = new Uint8Array(0);
let arrowTx = new Float32Array(0);
let arrowTy = new Float32Array(0);
let arrowB1x = new Float32Array(0);
let arrowB1y = new Float32Array(0);
let arrowB2x = new Float32Array(0);
let arrowB2y = new Float32Array(0);
let arrowSide = new Uint8Array(0);
let arrowCompact = new Uint8Array(0);

/** 释放渲染器可选临时缓存（窄口已改用壁面覆层遮挡，保留导出以维持调用方生命周期稳定）。 */
export function releaseSim2dRendererBuffers(): void {
  // 当前主路径无持久化离屏条带缓存
}

function ensureBuffers(n: number) {
  if (sortedIndices.length < n) {
    sortedIndices = new Int32Array(n);
    sortedYs = new Float32Array(n);
    hpIdxBuf = new Int32Array(n);
    hpSxBuf = new Float32Array(n);
    hpSyBuf = new Float32Array(n);
    hpRDrawBuf = new Float32Array(n);
    hpBarWBuf = new Float32Array(n);
    hpRatioBuf = new Float32Array(n);
    hpShowBarBuf = new Uint8Array(n);
    arrowTx = new Float32Array(n);
    arrowTy = new Float32Array(n);
    arrowB1x = new Float32Array(n);
    arrowB1y = new Float32Array(n);
    arrowB2x = new Float32Array(n);
    arrowB2y = new Float32Array(n);
    arrowSide = new Uint8Array(n);
    arrowCompact = new Uint8Array(n);
  }
  const neededFloats = n * SIM2D_UNIT_FRAME_STRIDE;
  if (interpUnitsBuf.length < neededFloats) interpUnitsBuf = new Float32Array(neededFloats);
}

/** 根据 Sim2dCameraRect 或全局包围盒生成世界↔屏幕坐标变换器。 */
export function buildSim2dScreenCamera(
  width: number,
  height: number,
  bounds: { readonly minX: number; readonly maxX: number; readonly minY: number; readonly maxY: number },
  maxOutR: number,
  cameraRect?: Sim2dCameraRect,
): Sim2dCamera {
  let cx: number, cy: number, scale: number;
  if (cameraRect && cameraRect.halfW > 1e-6) {
    cx = cameraRect.cx;
    cy = cameraRect.cy;
    scale = width / (cameraRect.halfW * 2);
  } else {
    const padWorld = Math.max(1.8, maxOutR * 3);
    const worldW = Math.max(MIN_WORLD_W, bounds.maxX - bounds.minX + padWorld * 2);
    const worldH = Math.max(MIN_WORLD_H, bounds.maxY - bounds.minY + padWorld * 2);
    cx = (bounds.minX + bounds.maxX) * 0.5;
    cy = (bounds.minY + bounds.maxY) * 0.5;
    scale = Math.min(width / worldW, height / worldH);
  }
  const gridStep = scale * 2 >= 42 ? 2 : 5;
  return {
    width, height, cx, cy, scale, gridStep,
    toX: (wx: number) => width * 0.5 + (wx - cx) * scale,
    toY: (wy: number) => height * 0.5 + (wy - cy) * scale,
  };
}

function flushArrowBatches(uCtx: CanvasRenderingContext2D, count: number, palette: Sim2dPalette): void {
  if (count === 0) return;
  // A 侧实心三角单次 fill()
  uCtx.fillStyle = palette.sideA;
  uCtx.beginPath();
  let hasA = false;
  for (let i = 0; i < count; i++) {
    if (arrowSide[i] !== 0) continue;
    hasA = true;
    uCtx.moveTo(arrowTx[i]!, arrowTy[i]!);
    uCtx.lineTo(arrowB1x[i]!, arrowB1y[i]!);
    uCtx.lineTo(arrowB2x[i]!, arrowB2y[i]!);
    uCtx.closePath();
  }
  if (hasA) uCtx.fill();

  // B 侧镂空 V 形按 compact / normal 各 1 次 stroke()
  uCtx.strokeStyle = palette.sideB;
  uCtx.lineJoin = 'round';
  for (const isComp of [1, 0]) {
    uCtx.lineWidth = isComp ? 1.2 : 1.8;
    uCtx.beginPath();
    let hasB = false;
    for (let i = 0; i < count; i++) {
      if (arrowSide[i] !== 1 || arrowCompact[i] !== isComp) continue;
      hasB = true;
      uCtx.moveTo(arrowB1x[i]!, arrowB1y[i]!);
      uCtx.lineTo(arrowTx[i]!, arrowTy[i]!);
      uCtx.lineTo(arrowB2x[i]!, arrowB2y[i]!);
    }
    if (hasB) uCtx.stroke();
  }
}

export function drawSim2dCanvas({
  ctx, width, height, dpr = 1, vm, frameIndex, palette, showBuildingRanges = true, onIconReady, cameraRect, time, interpolate = false, stats,
}: Sim2dCanvasDrawParams): void {
  if (width <= 0 || height <= 0) return;
  const effDpr = Math.max(1, Math.min(2, dpr));
  const { replay, deathTimes, blindUnitMask, retreatCapLines } = vm;
  const { bounds, units, unitCount, aRowCount, bRowCount } = replay;
  const maxFrameIdx = Math.max(0, replay.frameCount - 1);
  const sample = time !== undefined
    ? locateSim2dSample(replay.times, time, interpolate)
    : { f0: Math.min(Math.max(0, frameIndex), maxFrameIdx), f1: Math.min(Math.max(0, frameIndex), maxFrameIdx), alpha: 0, dt: 0, dtSpan: 0 };
  const f = sample.f0;
  const t = time ?? (replay.times[f] ?? 0);

  ensureBuffers(unitCount);
  sampleSim2dUnitsInto(replay, sample, interpUnitsBuf);

  let maxOutR = 0.25;
  for (let i = 0; i < unitCount; i++) if (units[i]!.outlineRadius > maxOutR) maxOutR = units[i]!.outlineRadius;
  const cam = buildSim2dScreenCamera(width, height, bounds, maxOutR, cameraRect);
  const { cx, cy, scale, gridStep, toX, toY } = cam;

  const denseMode = unitCount > 120 || scale < 13;
  const compactMinR = scale < 12.5 ? 3.5 : scale < 16 ? 4.4 : 5.2;
  const compactMaxR = scale < 12.5 ? 6.5 : 18;
  const unitRadiusPx = (outlineR: number) =>
    denseMode ? Math.min(compactMaxR, Math.max(compactMinR, outlineR * scale)) : Math.min(18, Math.max(6, outlineR * scale));

  const isChoke = vm.envView?.effectiveTerrain === 'chokepoint';
  const chokeHalfW = SIM2D_BATTLE_ENV_PHYSICS.CHOKEPOINT_HALF_WIDTH;
  const wallInnerTopY = isChoke ? toY(-chokeHalfW) + WALL_HALF_STROKE_PX : 0;
  const wallInnerBotY = isChoke ? toY(chokeHalfW) - WALL_HALF_STROKE_PX : height;

  ctx.save();
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, width, height);

  const midScreenX = Math.min(width, Math.max(0, toX(0)));
  ctx.globalAlpha = 0.35;
  ctx.fillStyle = palette.sideASoft;
  ctx.fillRect(0, 0, midScreenX, height);
  ctx.fillStyle = palette.sideBSoft;
  ctx.fillRect(midScreenX, 0, width - midScreenX, height);
  ctx.globalAlpha = 1;

  const visMinX = cx - width / (2 * scale), visMaxX = cx + width / (2 * scale);
  const visMinY = cy - height / (2 * scale), visMaxY = cy + height / (2 * scale);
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

  if (vm.envView && !vm.envView.isDefault) drawEnvTerrainLayer(ctx, cam, midScreenX, palette, vm.envView, isChoke);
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

  const frameBase = f * unitCount;
  if (vm.hasBuildings) drawBuildingRangeRings(ctx, vm, f, cam, palette, showBuildingRanges);
  for (let i = 0; i < unitCount; i++) {
    if (units[i]!.entityKind === 'building' || blindUnitMask[frameBase + i] !== 1) continue;
    const mr = vm.unitMinRanges[i]!;
    if (mr <= 0) continue;
    const off = i * SIM2D_UNIT_FRAME_STRIDE;
    strokeArc(ctx, toX(interpUnitsBuf[off]!), toY(interpUnitsBuf[off + 1]!), Math.max(8, mr * scale), 0, TWO_PI, palette.hpWarn, 1.4, 0.65, [4, 3]);
  }
  drawUnitAuraRings(ctx, replay, frameBase, cam, palette);
  drawHussiteCoverSectors(ctx, replay, frameBase, cam, palette);

  // 直接在主画布绘制尸体/单位/箭头；窄口随后以 100% 不透明壁外覆层与壁线遮盖（零 ctx.clip()、零离屏 flush、零越壁）
  const uCtx = ctx;

  const restAlpha = denseMode ? 0.08 : 0.12;
  const cullPad = 32;
  for (let i = 0; i < unitCount; i++) {
    const off = i * SIM2D_UNIT_FRAME_STRIDE;
    if (interpUnitsBuf[off + 4] !== SIM2D_UNIT_STATE.Dead) continue;
    const u = units[i]!;
    const sx = toX(interpUnitsBuf[off]!), sy = toY(interpUnitsBuf[off + 1]!);
    if (u.entityKind === 'building') {
      if (sx < -60 || sx > width + 60 || sy < -60 || sy > height + 60) continue;
      drawCollapsedBuilding(uCtx, sx, sy, u.outlineRadius, u.side, deathTimes[i]! >= 0 ? Math.max(0, t - deathTimes[i]!) : DEATH_FADE_SEC, cam, palette);
      continue;
    }
    if (sx < -cullPad || sx > width + cullPad || sy < -cullPad || sy > height + cullPad) continue;
    const dtDead = deathTimes[i]! >= 0 ? Math.max(0, t - deathTimes[i]!) : DEATH_FADE_SEC;
    const alpha = dtDead < DEATH_FADE_SEC ? restAlpha + 0.45 * (1 - dtDead / DEATH_FADE_SEC) : restAlpha;
    const rPx = unitRadiusPx(u.outlineRadius);
    uCtx.globalAlpha = alpha;
    drawCrossMark(uCtx, sx, sy, Math.max(denseMode ? 2 : 3, rPx * 0.42), u.side === 'a' ? palette.sideA : palette.sideB, 1.2);
    uCtx.globalAlpha = 1;
  }

  if (vm.hasBuildings) drawAliveBuildings(uCtx, vm, f, cam, palette, onIconReady);

  let aliveCount = 0;
  for (let i = 0; i < unitCount; i++) {
    if (units[i]!.entityKind === 'building') continue;
    const off = i * SIM2D_UNIT_FRAME_STRIDE;
    if (!isAliveUnitState(interpUnitsBuf[off + 4])) continue;
    sortedIndices[aliveCount] = i;
    sortedYs[aliveCount] = interpUnitsBuf[off + 1]!;
    aliveCount++;
  }
  for (let i = 1; i < aliveCount; i++) {
    const keyIdx = sortedIndices[i]!, keyY = sortedYs[i]!;
    let j = i - 1;
    while (j >= 0 && sortedYs[j]! > keyY) {
      sortedIndices[j + 1] = sortedIndices[j]!;
      sortedYs[j + 1] = sortedYs[j]!;
      j--;
    }
    sortedIndices[j + 1] = keyIdx;
    sortedYs[j + 1] = keyY;
  }

  const hideFullHpBar = denseMode && aliveCount > 120;
  let hpCount = 0;
  let arrowCount = 0;
  for (let k = 0; k < aliveCount; k++) {
    const i = sortedIndices[k]!, u = units[i]!;
    const off = i * SIM2D_UNIT_FRAME_STRIDE;
    const sx = toX(interpUnitsBuf[off]!), sy = toY(interpUnitsBuf[off + 1]!);
    if (sx < -cullPad || sx > width + cullPad || sy < -cullPad || sy > height + cullPad) {
      if (stats) stats.culledUnits++;
      continue;
    }
    if (stats) stats.drawnUnits++;

    const facing = interpUnitsBuf[off + 2]!;
    const hpRatio = Math.max(0, Math.min(1, interpUnitsBuf[off + 3]!));
    const stateCode = interpUnitsBuf[off + 4]!;
    const rPx = unitRadiusPx(u.outlineRadius);
    const compactUnit = denseMode && rPx < 5.6;
    const strokePad = u.side === 'b' ? (compactUnit ? 1.1 : 1.7) : (compactUnit ? 0.7 : 1.1);
    const rDrawPx = isChoke ? Math.min(rPx, Math.max(2.0, Math.max(0, Math.min(sy - wallInnerTopY, wallInnerBotY - sy)) - strokePad)) : rPx;
    const sideColor = u.side === 'a' ? palette.sideA : palette.sideB;
    const sideRowCount = u.side === 'a' ? aRowCount : bRowCount;
    const icon = rDrawPx >= ICON_MIN_R ? getSim2dCircularUnitIcon(u.pic, onIconReady) : null;

    let drewStampedRing = false;
    if (rDrawPx >= ICON_MIN_R && icon) {
      uCtx.drawImage(icon, sx - rDrawPx, sy - rDrawPx, rDrawPx * 2, rDrawPx * 2);
      if (stats) stats.icons++;
      const ringStamp = getSim2dUnitStamp(u, sideRowCount, rDrawPx, compactUnit, true, sideColor, palette.surface, effDpr);
      if (ringStamp) {
        uCtx.drawImage(ringStamp.canvas, sx - ringStamp.halfCss, sy - ringStamp.halfCss, ringStamp.sizeCss, ringStamp.sizeCss);
        drewStampedRing = true;
      }
    } else {
      const stamp = getSim2dUnitStamp(u, sideRowCount, rDrawPx, compactUnit, false, sideColor, palette.surface, effDpr);
      if (stamp) {
        uCtx.drawImage(stamp.canvas, sx - stamp.halfCss, sy - stamp.halfCss, stamp.sizeCss, stamp.sizeCss);
        if (stats) recordShapeCounter(u, sideRowCount, rDrawPx, stats);
        drewStampedRing = true;
      } else {
        drawMixedUnitShape(uCtx, sx, sy, rDrawPx, u, sideRowCount, sideColor, palette.surface, null, compactUnit, stats);
      }
    }

    if (drewStampedRing) {
      const cos = Math.cos(facing), sin = Math.sin(facing);
      let tipOut = compactUnit ? Math.max(2.4, rDrawPx * 0.62) : 5.5;
      const baseOut = compactUnit ? 0.6 : 1.2;
      if (isChoke) {
        const pad = u.side === 'b' ? 1.1 : 0.7;
        if (sin > 1e-4) tipOut = Math.min(tipOut, Math.max(0, (wallInnerBotY - pad - sy) / sin - rDrawPx));
        else if (sin < -1e-4) tipOut = Math.min(tipOut, Math.max(0, (wallInnerTopY + pad - sy) / sin - rDrawPx));
      }
      const bx = sx + cos * (rDrawPx + baseOut), by = sy + sin * (rDrawPx + baseOut);
      const halfW = Math.min(compactUnit ? 2.8 : 4.2, Math.max(compactUnit ? 1.6 : 2.6, rDrawPx * 0.34));
      arrowTx[arrowCount] = sx + cos * (rDrawPx + tipOut);
      arrowTy[arrowCount] = sy + sin * (rDrawPx + tipOut);
      arrowB1x[arrowCount] = bx - sin * halfW;
      arrowB1y[arrowCount] = by + cos * halfW;
      arrowB2x[arrowCount] = bx + sin * halfW;
      arrowB2y[arrowCount] = by - cos * halfW;
      arrowSide[arrowCount] = u.side === 'a' ? 0 : 1;
      arrowCompact[arrowCount] = compactUnit ? 1 : 0;
      arrowCount++;
    } else {
      drawFacingMarkerClamped(
        uCtx, sx, sy, rDrawPx, facing, u.side, sideColor, palette.surface, compactUnit,
        isChoke ? wallInnerTopY : undefined, isChoke ? wallInnerBotY : undefined,
      );
    }

    if (stateCode === SIM2D_UNIT_STATE.Windup) strokeArc(uCtx, sx, sy, rDrawPx + 2.6, facing - 0.75, facing + 0.75, palette.hpWarn, 2.2);
    if (!u.ranged && stateCode === SIM2D_UNIT_STATE.Attacking) strokeArc(uCtx, sx, sy, rDrawPx + 6, facing - 0.65, facing + 0.65, sideColor, 2.4, 0.85);
    if (blindUnitMask[frameBase + i] === 1) strokeArc(uCtx, sx, sy, rDrawPx + 4.2, 0, TWO_PI, palette.hpWarn, 1.6, 1, [3, 2]);
    if (u.spawnKind === 'garrison') drawEjectedGarrisonMarker(uCtx, sx, sy, rDrawPx, palette);

    const showBar = !hideFullHpBar || hpRatio < 0.995;
    if (showBar || replay.unitSpecialFrames) {
      hpIdxBuf[hpCount] = i;
      hpSxBuf[hpCount] = sx;
      hpSyBuf[hpCount] = sy;
      hpRDrawBuf[hpCount] = rDrawPx;
      hpBarWBuf[hpCount] = denseMode ? Math.max(7.5, Math.min(20, rDrawPx * 1.9)) : Math.max(14, Math.min(34, rDrawPx * 2.1));
      hpRatioBuf[hpCount] = hpRatio;
      hpShowBarBuf[hpCount] = showBar ? 1 : 0;
      hpCount++;
    }
  }
  flushArrowBatches(uCtx, arrowCount, palette);

  // 窄口壁外不透明遮罩与壁线覆层（物理阻断任意描边/斜接越壁，且无需主画布 ctx.clip() 或离屏 flush）
  if (isChoke) drawChokepointWalls(ctx, cam, palette);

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

  // 独立血条与特殊标记层（裁剪外，窄口下贴顶翻转并钳制于壁内缘安全带）
  const borderW = denseMode ? 0 : 0.8;
  for (let h = 0; h < hpCount; h++) {
    const i = hpIdxBuf[h]!, u = units[i]!, sx = hpSxBuf[h]!, sy = hpSyBuf[h]!, rDrawPx = hpRDrawBuf[h]!, barW = hpBarWBuf[h]!, hpRatio = hpRatioBuf[h]!;
    const bx = sx - barW * 0.5;
    let by: number, barH: number, casingPad: number;
    if (isChoke) {
      const pos = positionChokeHpBar(sy, rDrawPx, denseMode, palette.isDark, wallInnerTopY, wallInnerBotY);
      by = pos.topY; barH = pos.barH; casingPad = pos.pad;
      if (stats) { if (pos.flipped) stats.hpFlipped++; if (pos.clamped) stats.hpClamped++; }
    } else {
      barH = denseMode ? 2.4 : rDrawPx >= 11 ? 4 : 3;
      by = sy - rDrawPx - (denseMode ? 2 : HP_GAP_PX) - barH;
      casingPad = palette.isDark ? 1 : 0;
    }
    if (hpShowBarBuf[h] === 1) {
      drawHealthBarWithCasing(ctx, bx, by, barW, barH, hpRatio, palette, borderW, casingPad);
      if (stats) stats.drawnHpBars++;
    }
    if (replay.unitSpecialFrames) {
      const spOff = (frameBase + i) * SIM2D_UNIT_SPECIAL_STRIDE;
      drawUnitSpecialMarkers(
        ctx, u, sx, sy, rDrawPx, bx, by, barW, barH, hpRatio,
        replay.unitSpecialFrames[spOff] ?? 0, replay.unitSpecialFrames[spOff + 1] ?? 0, replay.unitSpecialFrames[spOff + 2] ?? 0,
        replay.unitSpecialFrames[spOff + 3] ?? 0, replay.unitSpecialFrames[spOff + 4] ?? 0, interpUnitsBuf[i * SIM2D_UNIT_FRAME_STRIDE + 2]!, palette,
      );
    }
  }

  drawEffectsAndProjectiles(ctx, replay, f, cam, palette, sample.dt, interpolate, stats);
  drawEnvTopBadges(ctx, cam, palette, vm.envView);
  const baseWatermark = vm.envView?.hudWatermark ?? '开阔平地 2D';
  drawCanvasHud(ctx, cam, palette, vm.hasBuildings ? `${baseWatermark}${width < 420 ? ' ·建筑' : ' · 含阵地建筑'}` : baseWatermark);
  ctx.restore();
}
