/**
 * issue 2016：2D 战场 Canvas 单位图标 LRU(128) 图片缓存。
 * 复用站内 public/img/units/<pic>.webp，异步加载完成后回调重绘；加载失败静默退化几何标识。
 */
import type { Unit } from '../../../domain/types';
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

/** 返回已就绪的单位图标 HTMLImageElement；尚未加载时启动异步加载并在 onload 时回调 onReady。 */
export function getSim2dUnitIcon(pic: Unit['pic'] | undefined, onReady?: () => void): HTMLImageElement | null {
  if (pic === undefined || pic === null || pic === '' || typeof Image === 'undefined') return null;
  const key = String(pic);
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
  el.src = img(`units/${key}.webp`);
  return el.complete && el.naturalWidth > 0 ? ((entry.status = 'ready'), el) : null;
}
