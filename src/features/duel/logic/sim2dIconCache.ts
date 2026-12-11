/**
 * issue 2016：2D 战场 Canvas 单位图标 LRU(128) 图片缓存。
 * 复用站内 public/img/units/<pic>.webp，异步加载完成后回调重绘；加载失败静默退化几何标识。
 */
import type { Building, Unit } from '../../../domain/types';
import { img } from '../../../shared/ui/art';

const MAX_CACHE = 128;

interface CacheEntry {
  readonly imgEl: HTMLImageElement;
  status: 'loading' | 'ready' | 'error';
  listeners: Set<() => void>;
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

function getCachedIcon(ns: 'units' | 'buildings', pic: number | string | undefined | null, onReady?: () => void): HTMLImageElement | null {
  if (pic === undefined || pic === null || pic === '' || typeof Image === 'undefined') return null;
  const rawKey = String(pic);
  const key = `${ns === 'units' ? 'u' : 'b'}:${rawKey}`;
  const existing = cache.get(key);
  if (existing) {
    touch(key, existing);
    if (existing.status === 'ready') return existing.imgEl;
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
  return el.complete && el.naturalWidth > 0 ? ((entry.status = 'ready'), el) : null;
}

/** 返回已就绪的单位图标 HTMLImageElement；尚未加载时启动异步加载并在 onload 时回调 onReady。 */
export function getSim2dUnitIcon(pic: Unit['pic'] | undefined, onReady?: () => void): HTMLImageElement | null {
  return getCachedIcon('units', pic, onReady);
}

/** 返回已就绪的防御建筑图标 HTMLImageElement（独立 b: 命名空间防与单位 pic 冲突）。 */
export function getSim2dBuildingIcon(pic: Building['pic'] | Unit['pic'] | undefined, onReady?: () => void): HTMLImageElement | null {
  return getCachedIcon('buildings', pic, onReady);
}
