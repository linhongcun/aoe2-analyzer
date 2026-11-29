/**
 * Issue 1571 / 1681：地图战术库按图分片懒加载入口。
 * 每片仍是完整 MapTacticsCatalog 文档；按 mapId 独立缓存，失败重试不影响其他地图。
 * 仅由 MapTacticsLoader 动态导入，避免污染默认 #/maps 冷加载体积。
 */
import arenaTacticsUrl from '../../data/content/map-tactics-arena.json?url';
import arabiaTacticsUrl from '../../data/content/map-tactics-arabia.json?url';
import nomadTacticsUrl from '../../data/content/map-tactics-nomad.json?url';
import blackForestTacticsUrl from '../../data/content/map-tactics-black-forest.json?url';
import validate from '../content/schema/compiled/map-tactics.mjs';
import { assertMapTacticsIntegrity, type MapTacticsCatalog } from '../domain/mapTactics';
import { readValidatedJson } from './validatedJson';

const TACTICS_URLS: Readonly<Record<string, string>> = Object.freeze({
  arena: arenaTacticsUrl,
  arabia: arabiaTacticsUrl,
  nomad: nomadTacticsUrl,
  'black-forest': blackForestTacticsUrl,
});

const pendingByMap = new Map<string, Promise<MapTacticsCatalog>>();

function assertShardMatchesMap(data: MapTacticsCatalog, mapId: string): void {
  const keys = Object.keys(data.maps);
  if (keys.length !== 1 || keys[0] !== mapId || data.maps[mapId]?.mapId !== mapId) {
    throw new Error(`地图战术库分片与目标地图不匹配：${mapId}`);
  }
}

export function hasMapTacticsShard(mapId: string): boolean {
  return Object.hasOwn(TACTICS_URLS, mapId);
}

export function loadMapTactics(mapId: string, reload = false): Promise<MapTacticsCatalog> {
  const url = TACTICS_URLS[mapId];
  if (!url) return Promise.reject(new Error(`未知地图战术库分片：${mapId}`));
  if (reload) pendingByMap.delete(mapId);
  const cached = pendingByMap.get(mapId);
  if (cached) return cached;
  const request = fetch(url)
    .then(async (response) => {
      if (!response.ok) throw new Error('地图战术库读取失败');
      const data = readValidatedJson(await response.json(), validate, '地图战术库');
      assertShardMatchesMap(data, mapId);
      assertMapTacticsIntegrity(data);
      return data;
    })
    .catch((error: unknown) => {
      if (pendingByMap.get(mapId) === request) pendingByMap.delete(mapId);
      throw error;
    });
  pendingByMap.set(mapId, request);
  return request;
}

/** 仅用于测试重置缓存；传 mapId 时只清当前图。 */
export function resetMapTacticsCache(mapId?: string): void {
  if (mapId) pendingByMap.delete(mapId);
  else pendingByMap.clear();
}
