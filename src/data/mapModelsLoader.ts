/**
 * 16 档地图物理模型按需加载器（可订阅外部存储 + 并发去重 + 失败清缓存 + React hook，issue 2624）。
 * 每档对应独立 Rollup chunk（mapModel-<mapId>-<size>），绝不拉入完整 1.04 MiB mapModels.json。
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { MapMatchSize, MapPhysicalModel } from '../domain/mapModelTypes';
import { handleDynamicImportError } from '../shared/utils/chunkRecoveryBrowser';
import { hasMapModel } from './mapModelsIndex';

const LOADERS: Readonly<Record<string, () => Promise<{ default: unknown }>>> = {
  'arena:1v1': () => import('virtual:map-model/arena/1v1'),
  'arena:2v2': () => import('virtual:map-model/arena/2v2'),
  'arena:3v3': () => import('virtual:map-model/arena/3v3'),
  'arena:4v4': () => import('virtual:map-model/arena/4v4'),
  'arabia:1v1': () => import('virtual:map-model/arabia/1v1'),
  'arabia:2v2': () => import('virtual:map-model/arabia/2v2'),
  'arabia:3v3': () => import('virtual:map-model/arabia/3v3'),
  'arabia:4v4': () => import('virtual:map-model/arabia/4v4'),
  'nomad:1v1': () => import('virtual:map-model/nomad/1v1'),
  'nomad:2v2': () => import('virtual:map-model/nomad/2v2'),
  'nomad:3v3': () => import('virtual:map-model/nomad/3v3'),
  'nomad:4v4': () => import('virtual:map-model/nomad/4v4'),
  'black-forest:1v1': () => import('virtual:map-model/black-forest/1v1'),
  'black-forest:2v2': () => import('virtual:map-model/black-forest/2v2'),
  'black-forest:3v3': () => import('virtual:map-model/black-forest/3v3'),
  'black-forest:4v4': () => import('virtual:map-model/black-forest/4v4'),
};

const cache = new Map<string, MapPhysicalModel>();
const inFlight = new Map<string, Promise<MapPhysicalModel>>();
const listeners = new Set<() => void>();
let version = 0;

function emit(): void {
  version += 1;
  for (const listener of listeners) listener();
}

export function subscribeMapModels(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getMapModelsVersion(): number {
  return version;
}

export function getLoadedMapModel(mapId: string, matchSize: MapMatchSize = '1v1'): MapPhysicalModel | undefined {
  return cache.get(`${mapId}:${matchSize}`);
}

export function loadMapModel(mapId: string, matchSize: MapMatchSize = '1v1'): Promise<MapPhysicalModel> {
  const key = `${mapId}:${matchSize}`;
  const hit = cache.get(key);
  if (hit) return Promise.resolve(hit);
  const pending = inFlight.get(key);
  if (pending) return pending;
  const loader = LOADERS[key];
  if (!loader || !hasMapModel(mapId, matchSize)) {
    return Promise.reject(new Error(`未知地图物理模型切片：${key}`));
  }
  const promise = loader()
    .then((mod) => {
      const model = mod.default as MapPhysicalModel;
      cache.set(key, model);
      inFlight.delete(key);
      emit();
      return model;
    })
    .catch((err: unknown) => {
      inFlight.delete(key);
      throw err;
    });
  inFlight.set(key, promise);
  return promise;
}

/** 预热仅去重并清理失败缓存，绝不触发跨版重载。 */
export function preloadMapModel(mapId: string, matchSize: MapMatchSize = '1v1'): void {
  if (!hasMapModel(mapId, matchSize)) return;
  if (cache.has(`${mapId}:${matchSize}`) || inFlight.has(`${mapId}:${matchSize}`)) return;
  void loadMapModel(mapId, matchSize).catch(() => {
    // 悬停预热失败静默吞掉；真实激活时再由调用方走错误重试壳。
  });
}

/** 仅限单测隔离使用：重置缓存与在途映射。 */
export function resetMapModelsLoaderForTest(): void {
  cache.clear();
  inFlight.clear();
  emit();
}

export interface UseMapPhysicalModelResult {
  readonly model: MapPhysicalModel | undefined;
  readonly loading: boolean;
  readonly error: boolean;
  readonly retry: () => void;
}

/** 按 (mapId, matchSize) 响应式订阅并懒加载单档物理模型（支持手动重试与跨版探测）。 */
export function useMapPhysicalModel(mapId: string | null | undefined, matchSize: MapMatchSize = '1v1', enabled = true): UseMapPhysicalModelResult {
  const ver = useSyncExternalStore(subscribeMapModels, getMapModelsVersion, getMapModelsVersion);
  void ver;
  const targetKey = enabled && mapId && hasMapModel(mapId, matchSize) ? `${mapId}:${matchSize}` : null;
  const cached = targetKey && mapId ? cache.get(targetKey) : undefined;
  const [errorState, setErrorState] = useState<{ key: string; attempt: number } | null>(null);
  const [retrySeq, setRetrySeq] = useState(0);

  useEffect(() => {
    if (!targetKey || !mapId || cache.has(targetKey)) return;
    let live = true;
    const isManual = retrySeq > 0;
    loadMapModel(mapId, matchSize).catch((err: unknown) => {
      if (!live) return;
      handleDynamicImportError(
        err,
        () => {
          if (live) setErrorState({ key: targetKey, attempt: retrySeq });
        },
        { manual: isManual, shouldProceed: () => live },
      );
    });
    return () => {
      live = false;
    };
  }, [targetKey, mapId, matchSize, retrySeq]);

  const error = Boolean(targetKey && !cached && errorState?.key === targetKey);
  const loading = Boolean(targetKey && !cached && !error);
  const retry = () => {
    setErrorState(null);
    setRetrySeq((n) => n + 1);
  };
  return { model: cached, loading, error, retry };
}
