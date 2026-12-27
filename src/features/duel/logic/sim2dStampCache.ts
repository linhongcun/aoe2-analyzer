/**
 * 紧凑单位形状与外环离屏图章缓存（消除每帧 240–480 次独立 Skia arc/stroke 慢路径）。
 * 按 (side, ranged, rowBucket, quantizedRadiusHalfPx, compact, ringOnly, sideColor, surfaceColor, dpr) 缓存，
 * 单次 drawImage 贴回主画布/离屏条带；最大 512 项 LRU，切换主题自动隔离或清空。
 */
import { drawMixedUnitShape, MIXED_SHAPE_MIN_R, type Sim2dShapeCounters } from './sim2dCanvasShapes';
import type { Sim2dUnitMeta } from '../../../domain/sim2d/types';

const TWO_PI = Math.PI * 2;
const MAX_STAMPS = 512;

export interface Sim2dUnitStamp {
  readonly canvas: HTMLCanvasElement;
  readonly sizeCss: number;
  readonly halfCss: number;
}

/** 唯一决定图章缓存键与绘制形状的判定函数（杜绝量化半径跨越 MIXED_SHAPE_MIN_R 引发二次分支污染）。 */
export function resolveSim2dStampShape(
  u: Pick<Sim2dUnitMeta, 'rowIndex'>,
  sideRowCount: number,
  rPx: number,
): { readonly useRowShape: boolean; readonly rowBucket: number } {
  const useRowShape = sideRowCount > 1 && u.rowIndex >= 0 && rPx >= MIXED_SHAPE_MIN_R;
  return { useRowShape, rowBucket: useRowShape ? Math.min(2, u.rowIndex) : -1 };
}

const stampCache = new Map<string, Sim2dUnitStamp>();

export function clearSim2dStampCache(): void {
  stampCache.clear();
}

function touchStamp(key: string, val: Sim2dUnitStamp): void {
  stampCache.delete(key);
  stampCache.set(key, val);
  if (stampCache.size > MAX_STAMPS) {
    const oldest = stampCache.keys().next().value;
    if (oldest !== undefined) stampCache.delete(oldest);
  }
}

/**
 * 获取预渲染的单位本体+外环（或仅外环）离屏图章。
 * 在 Node 无 document 环境下安全返回 null，调用方回退直接矢量绘制。
 */
export function getSim2dUnitStamp(
  u: Sim2dUnitMeta,
  sideRowCount: number,
  rPx: number,
  compact: boolean,
  ringOnly: boolean,
  sideColor: string,
  surfaceColor: string,
  dpr: number,
): Sim2dUnitStamp | null {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
  const qRad = Math.max(4, Math.round(rPx * 2));
  const { useRowShape, rowBucket } = resolveSim2dStampShape(u, sideRowCount, rPx);
  const dprKey = dpr >= 1.5 ? 2 : 1;
  const key = `${u.side}|${u.ranged ? 1 : 0}|${rowBucket}|${qRad}|${compact ? 1 : 0}|${ringOnly ? 1 : 0}|${sideColor}|${surfaceColor}|${dprKey}`;
  const hit = stampCache.get(key);
  if (hit) {
    touchStamp(key, hit);
    return hit;
  }

  const rad = qRad * 0.5;
  const pad = Math.ceil((compact ? 2.6 : 4.2) + 1);
  const halfCss = Math.ceil(rad + pad);
  const sizeCss = halfCss * 2;
  const off = document.createElement('canvas');
  off.width = Math.max(1, sizeCss * dprKey);
  off.height = Math.max(1, sizeCss * dprKey);
  const c = off.getContext('2d');
  if (!c) return null;
  c.setTransform(dprKey, 0, 0, dprKey, 0, 0);

  if (!ringOnly) {
    // 严格复用已锁定的 useRowShape，防止量化 rad >= 4.5 在 drawMixedUnitShape 内重启行形状分支
    drawMixedUnitShape(
      c,
      halfCss,
      halfCss,
      rad,
      useRowShape ? u : { ...u, rowIndex: -1 },
      useRowShape ? sideRowCount : 1,
      sideColor,
      surfaceColor,
      null,
      compact,
    );
  }
  if (u.side === 'a') {
    c.strokeStyle = sideColor;
    c.lineWidth = compact ? 1.4 : 2.2;
    c.beginPath();
    c.arc(halfCss, halfCss, rad, 0, TWO_PI);
    c.stroke();
  } else {
    c.strokeStyle = surfaceColor;
    c.lineWidth = compact ? 2.2 : 3.4;
    c.beginPath();
    c.arc(halfCss, halfCss, rad, 0, TWO_PI);
    c.stroke();
    c.strokeStyle = sideColor;
    c.lineWidth = compact ? 1.3 : 2;
    c.beginPath();
    c.arc(halfCss, halfCss, rad, 0, TWO_PI);
    c.stroke();
  }

  const stamp: Sim2dUnitStamp = { canvas: off, sizeCss, halfCss };
  touchStamp(key, stamp);
  return stamp;
}

/** 仅累计形状统计计数（配合图章路径保持 E2E 形状观测 100% 精确）。 */
export function recordShapeCounter(
  u: Sim2dUnitMeta,
  sideRowCount: number,
  rPx: number,
  stats: Sim2dShapeCounters,
): void {
  const { rowBucket } = resolveSim2dStampShape(u, sideRowCount, rPx);
  if (u.ranged) {
    if (rowBucket === 1) stats.rangedRow1++;
    else if (rowBucket === 2) stats.rangedRow2++;
    else if (rowBucket === 0) stats.rangedRow0++;
    else stats.fallbackTwoState++;
  } else {
    if (rowBucket === 1) stats.meleeRow1++;
    else if (rowBucket === 2) stats.meleeRow2++;
    else if (rowBucket === 0) stats.meleeRow0++;
    else stats.fallbackTwoState++;
  }
}
