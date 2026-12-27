/**
 * 2D 战场 Canvas 单位图标 LRU(128) 图片缓存与 48×48 离屏预裁圆形缓存。
 * 复用站内 public/img/units/<pic>.webp，异步加载完成后回调重绘；加载失败静默退化几何标识。
 */
import type { Building, Unit } from '../../../domain/types';
import { img } from '../../../shared/ui/art';

const MAX_CACHE = 128;
const CIRCLE_SIZE = 48;

interface CacheEntry {
  readonly imgEl: HTMLImageElement;
  status: 'loading' | 'ready' | 'error';
  listeners: Set<() => void>;
  circle?: HTMLCanvasElement | null;
}

const cache = new Map<string, CacheEntry>();

function touch(key: string, entry: CacheEntry) {
  cache.delete(key);
  cache.set(key, entry);
  if (cache.size > MAX_CACHE) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
}

function buildCircularIcon(el: HTMLImageElement): HTMLCanvasElement | null {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
  const off = document.createElement('canvas');
  off.width = CIRCLE_SIZE;
  off.height = CIRCLE_SIZE;
  const c = off.getContext('2d');
  if (!c) return null;
  const half = CIRCLE_SIZE * 0.5;
  c.beginPath();
  c.arc(half, half, half, 0, Math.PI * 2);
  c.closePath();
  c.clip();
  c.drawImage(el, 0, 0, CIRCLE_SIZE, CIRCLE_SIZE);
  return off;
}

function getOrLoadEntry(ns: 'units' | 'buildings', pic: number | string | undefined | null, onReady?: () => void): CacheEntry | null {
  if (pic === undefined || pic === null || pic === '' || typeof Image === 'undefined') return null;
  const rawKey = String(pic);
  const key = `${ns === 'units' ? 'u' : 'b'}:${rawKey}`;
  const existing = cache.get(key);
  if (existing) {
    touch(key, existing);
    if (existing.status === 'ready') return existing;
    if (existing.status === 'loading' && onReady) existing.listeners.add(onReady);
    return null;
  }

  const el = new Image();
  el.decoding = 'async';
  const entry: CacheEntry = { imgEl: el, status: 'loading', listeners: new Set(onReady ? [onReady] : []) };
  touch(key, entry);

  el.onload = () => {
    entry.status = 'ready';
    const cbs = [...entry.listeners];
    entry.listeners.clear();
    for (const cb of cbs) cb();
  };
  el.onerror = () => {
    entry.status = 'error';
    entry.listeners.clear();
  };
  el.src = img(`${ns}/${rawKey}.webp`);
  if (el.complete && el.naturalWidth > 0) {
    entry.status = 'ready';
    return entry;
  }
  return null;
}

/** 返回已就绪的单位图标 HTMLImageElement；尚未加载时启动异步加载并在 onload 时回调 onReady。 */
export function getSim2dUnitIcon(pic: Unit['pic'] | undefined, onReady?: () => void): HTMLImageElement | null {
  return getOrLoadEntry('units', pic, onReady)?.imgEl ?? null;
}

/** 返回 48×48 离屏预裁圆形单位图标（消除放大态每单位每帧 save/clip/restore）。 */
export function getSim2dCircularUnitIcon(pic: Unit['pic'] | undefined, onReady?: () => void): HTMLCanvasElement | HTMLImageElement | null {
  const entry = getOrLoadEntry('units', pic, onReady);
  if (!entry) return null;
  if (entry.circle === undefined) entry.circle = buildCircularIcon(entry.imgEl);
  return entry.circle ?? entry.imgEl;
}

/** 返回已就绪的防御建筑图标 HTMLImageElement（独立 b: 命名空间防与单位 pic 冲突）。 */
export function getSim2dBuildingIcon(pic: Building['pic'] | Unit['pic'] | undefined, onReady?: () => void): HTMLImageElement | null {
  return getOrLoadEntry('buildings', pic, onReady)?.imgEl ?? null;
}

/** 从全部待加载图标的回调集合中移除指定画布级稳定监听（组件卸载或切换对局时调用）。 */
export function removeSim2dIconListener(listener: () => void): void {
  for (const entry of cache.values()) {
    entry.listeners.delete(listener);
  }
}
