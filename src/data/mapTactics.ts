/**
 * Issue 1571：地图战术库按需懒加载入口。
 * 采用 ?url + fetch() + 预编译 Ajv standalone 校验器 + 领域引用完整性校验，
 * 仅由 MapTacticsLoader 动态导入，避免污染默认 #/maps（arabia）冷加载体积。
 */
import tacticsUrl from '../../data/content/map-tactics.json?url';
import validate from '../content/schema/compiled/map-tactics.mjs';
import { assertMapTacticsIntegrity, type MapTacticsCatalog } from '../domain/mapTactics';
import { readValidatedJson } from './validatedJson';

let pending: Promise<MapTacticsCatalog> | undefined;

export function loadMapTactics(reload = false): Promise<MapTacticsCatalog> {
  if (reload) pending = undefined;
  if (pending) return pending;
  const request = fetch(tacticsUrl)
    .then(async (response) => {
      if (!response.ok) throw new Error('地图战术库读取失败');
      const data = readValidatedJson(await response.json(), validate, '地图战术库');
      assertMapTacticsIntegrity(data);
      return data;
    })
    .catch((error: unknown) => {
      if (pending === request) pending = undefined;
      throw error;
    });
  pending = request;
  return pending;
}

/** 仅用于测试重置缓存。 */
export function resetMapTacticsCache(): void {
  pending = undefined;
}
