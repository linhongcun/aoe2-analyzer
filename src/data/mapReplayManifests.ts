/**
 * 按图独立懒加载 30+ 局官方录像溯源清单入口（Issue 1994）。
 * 100% CORE-free & 零 ECO 静态可达；仅以 ?url&no-inline 注册静态清单 URL，零 JSON 正文打入主包。
 */
import { isMapMatchSize } from '../domain/mapMatchSizeSpecs';
import type { MapMatchSize, MapReplayManifest, MapReplayManifestSizeSlice } from '../domain/mapModelTypes';
import { MULTI_SEED_MIN_MATCHES } from './mapModelProfileValidators';

const ERR_PREFIX = '数据校验失败（地图录像溯源清单）：';
const SHA256_RE = /^[0-9a-f]{64}$/;
const DIGITS_RE = /^[0-9]+$/;
const LEADERBOARDS = new Set(['rm_1v1', 'rm_team', 'unranked']);
const REVEAL_MODES = new Set(['normal', 'explored']);

const RAW_MANIFEST_URLS = import.meta.glob<string>('../../data/game/map-replay-manifests/*.json', {
  eager: true,
  query: '?url&no-inline',
  import: 'default',
});

const DEFAULT_URL_BY_MAP_ID: Readonly<Record<string, string>> = Object.freeze(
  Object.fromEntries(
    Object.entries(RAW_MANIFEST_URLS)
      .map(([path, url]) => {
        const m = /\/([a-z0-9-]+)\.json$/.exec(path);
        return m?.[1] ? ([m[1], url] as const) : null;
      })
      .filter((entry): entry is readonly [string, string] => entry !== null),
  ),
);

function assertSizeSlice(slice: unknown, size: MapMatchSize, basePath: string): MapReplayManifestSizeSlice {
  if (!slice || typeof slice !== 'object' || Array.isArray(slice)) {
    throw new Error(`${ERR_PREFIX}${basePath} 规模分片无效`);
  }
  const s = slice as Record<string, unknown>;
  const sampleMatchCount = s.sampleMatchCount;
  const isMultiSeedCalibrated = s.isMultiSeedCalibrated;
  const entries = s.entries;
  const reveal = s.revealMapBreakdown as Record<string, unknown> | undefined;
  if (typeof sampleMatchCount !== 'number' || !Number.isInteger(sampleMatchCount) || sampleMatchCount < 0) {
    throw new Error(`${ERR_PREFIX}${basePath}/sampleMatchCount 须为非负整数`);
  }
  if (typeof isMultiSeedCalibrated !== 'boolean') {
    throw new Error(`${ERR_PREFIX}${basePath}/isMultiSeedCalibrated 须为布尔值`);
  }
  if (isMultiSeedCalibrated && sampleMatchCount < MULTI_SEED_MIN_MATCHES) {
    throw new Error(`${ERR_PREFIX}${basePath} 未满 ${MULTI_SEED_MIN_MATCHES} 局不可标为多种子校准`);
  }
  if (!Array.isArray(entries) || entries.length !== sampleMatchCount) {
    throw new Error(`${ERR_PREFIX}${basePath}/entries 长度须等于 sampleMatchCount (${sampleMatchCount})`);
  }
  if (
    !reveal ||
    typeof reveal !== 'object' ||
    typeof reveal.normalMatchCount !== 'number' ||
    typeof reveal.exploredMatchCount !== 'number' ||
    !Number.isInteger(reveal.normalMatchCount) ||
    !Number.isInteger(reveal.exploredMatchCount) ||
    reveal.normalMatchCount < 0 ||
    reveal.exploredMatchCount < 0 ||
    reveal.normalMatchCount + reveal.exploredMatchCount !== sampleMatchCount
  ) {
    throw new Error(`${ERR_PREFIX}${basePath}/revealMapBreakdown 求和须等于 sampleMatchCount (${sampleMatchCount})`);
  }
  const seenMatchIds = new Set<string>();
  let normalSeen = 0;
  let exploredSeen = 0;
  for (let i = 0; i < entries.length; i++) {
    const row = entries[i] as Record<string, unknown> | undefined;
    const rp = `${basePath}/entries/${i}`;
    if (!row || typeof row !== 'object' || Array.isArray(row)) {
      throw new Error(`${ERR_PREFIX}${rp} 条目无效`);
    }
    if (typeof row.matchId !== 'string' || !DIGITS_RE.test(row.matchId)) {
      throw new Error(`${ERR_PREFIX}${rp}/matchId 格式无效`);
    }
    if (seenMatchIds.has(row.matchId)) {
      throw new Error(`${ERR_PREFIX}${rp}/matchId 在 ${size} 分片内重复「${row.matchId}」`);
    }
    seenMatchIds.add(row.matchId);
    if (typeof row.profileId !== 'string' || !DIGITS_RE.test(row.profileId)) {
      throw new Error(`${ERR_PREFIX}${rp}/profileId 格式无效`);
    }
    if (typeof row.leaderboard !== 'string' || !LEADERBOARDS.has(row.leaderboard)) {
      throw new Error(`${ERR_PREFIX}${rp}/leaderboard 非法`);
    }
    if (typeof row.revealMap !== 'string' || !REVEAL_MODES.has(row.revealMap)) {
      throw new Error(`${ERR_PREFIX}${rp}/revealMap 非法`);
    }
    if (row.revealMap === 'normal') normalSeen++;
    else exploredSeen++;
    if (typeof row.replaySha256 !== 'string' || !SHA256_RE.test(row.replaySha256)) {
      throw new Error(`${ERR_PREFIX}${rp}/replaySha256 须为 64 位小写十六进制`);
    }
    if (typeof row.build !== 'number' || !Number.isInteger(row.build) || row.build < 1) {
      throw new Error(`${ERR_PREFIX}${rp}/build 须为正整数`);
    }
    if (typeof row.actualGridDim !== 'number' || !Number.isInteger(row.actualGridDim) || row.actualGridDim < 1) {
      throw new Error(`${ERR_PREFIX}${rp}/actualGridDim 须为正整数`);
    }
  }
  if (normalSeen !== reveal.normalMatchCount || exploredSeen !== reveal.exploredMatchCount) {
    throw new Error(`${ERR_PREFIX}${basePath}/revealMapBreakdown 与逐局 revealMap 统计不一致`);
  }
  return slice as MapReplayManifestSizeSlice;
}

export function parseMapReplayManifest(value: unknown, expectedMapId?: string): MapReplayManifest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${ERR_PREFIX}顶层结构无效`);
  }
  const v = value as Record<string, unknown>;
  if (v.schemaVersion !== 1 || typeof v.mapId !== 'string' || !/^[a-z0-9-]+$/.test(v.mapId)) {
    throw new Error(`${ERR_PREFIX}schemaVersion 或 mapId 无效`);
  }
  if (expectedMapId !== undefined && v.mapId !== expectedMapId) {
    throw new Error(`${ERR_PREFIX}清单 mapId「${v.mapId}」与预期「${expectedMapId}」不一致`);
  }
  if (typeof v.targetBuild !== 'number' || !Number.isInteger(v.targetBuild) || v.targetBuild < 1) {
    throw new Error(`${ERR_PREFIX}targetBuild 无效`);
  }
  if (!v.sizes || typeof v.sizes !== 'object' || Array.isArray(v.sizes)) {
    throw new Error(`${ERR_PREFIX}sizes 结构无效`);
  }
  const sizeEntries = Object.entries(v.sizes as Record<string, unknown>);
  if (sizeEntries.length === 0) {
    throw new Error(`${ERR_PREFIX}sizes 不能为空`);
  }
  for (const [sizeKey, slice] of sizeEntries) {
    if (!isMapMatchSize(sizeKey)) {
      throw new Error(`${ERR_PREFIX}sizes 含非法规模键「${sizeKey}」`);
    }
    assertSizeSlice(slice, sizeKey, `/sizes/${sizeKey}`);
  }
  return value as MapReplayManifest;
}

export interface MapReplayManifestStore {
  has(mapId: string): boolean;
  getUrl(mapId: string): string | null;
  peek(mapId: string): MapReplayManifest | null;
  load(mapId: string, options?: { readonly reload?: boolean; readonly fetcher?: typeof fetch }): Promise<MapReplayManifest | null>;
  clear(mapId?: string): void;
}

export function createMapReplayManifestStore(urlByMapId: Readonly<Record<string, string>>): MapReplayManifestStore {
  const loaded = new Map<string, MapReplayManifest>();
  const pending = new Map<string, Promise<MapReplayManifest | null>>();

  const getUrl = (mapId: string): string | null => (Object.hasOwn(urlByMapId, mapId) ? urlByMapId[mapId]! : null);

  return {
    has: (mapId) => getUrl(mapId) !== null,
    getUrl,
    peek: (mapId) => loaded.get(mapId) ?? null,
    clear: (mapId) => {
      if (mapId === undefined) {
        loaded.clear();
        pending.clear();
      } else {
        loaded.delete(mapId);
        pending.delete(mapId);
      }
    },
    load: (mapId, options) => {
      const url = getUrl(mapId);
      if (!url) return Promise.resolve(null);
      if (!options?.reload) {
        const hit = loaded.get(mapId);
        if (hit) return Promise.resolve(hit);
        const inflight = pending.get(mapId);
        if (inflight) return inflight;
      } else {
        loaded.delete(mapId);
        pending.delete(mapId);
      }
      const fetchFn = options?.fetcher ?? fetch;
      const promise = (async () => {
        const res = await fetchFn(url);
        if (!res.ok) {
          throw new Error(`加载地图录像溯源清单失败（${mapId}）：HTTP ${res.status}`);
        }
        const json: unknown = await res.json();
        const parsed = parseMapReplayManifest(json, mapId);
        loaded.set(mapId, parsed);
        return parsed;
      })().finally(() => {
        if (pending.get(mapId) === promise) pending.delete(mapId);
      });
      pending.set(mapId, promise);
      return promise;
    },
  };
}

const DEFAULT_STORE = createMapReplayManifestStore(DEFAULT_URL_BY_MAP_ID);

export function hasMapReplayManifest(mapId: string): boolean {
  return DEFAULT_STORE.has(mapId);
}

export function getMapReplayManifestUrl(mapId: string): string | null {
  return DEFAULT_STORE.getUrl(mapId);
}

export function peekMapReplayManifest(mapId: string): MapReplayManifest | null {
  return DEFAULT_STORE.peek(mapId);
}

export function loadMapReplayManifest(
  mapId: string,
  options?: { readonly reload?: boolean; readonly fetcher?: typeof fetch },
): Promise<MapReplayManifest | null> {
  return DEFAULT_STORE.load(mapId, options);
}

export function clearMapReplayManifestCache(mapId?: string): void {
  DEFAULT_STORE.clear(mapId);
}
