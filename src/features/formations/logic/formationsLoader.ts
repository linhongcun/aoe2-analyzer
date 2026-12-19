import type { Core } from '../../../data/core';
import type {
  CivFormationRoute,
  FormationBatchProjection,
  FormationCatalog,
  FormationRouteView,
  ImperialGoldTierId,
} from '../../../domain/civFormations';
import type { FormationBatchQuery, FormationQueueQuery } from '../../../domain/formationRoute';
import type { Trees } from '../../../domain/types';

export type CivFormationsModule = typeof import('../../../domain/civFormations');

export interface ProjectedFormationBundle {
  readonly view: FormationRouteView;
  readonly batch: FormationBatchProjection;
}

export let civFormationsCache: CivFormationsModule | null = null;
let civFormationsPromise: Promise<CivFormationsModule> | null = null;

/** 单一懒加载入口：动态导入阵容数据与投影模块，失败清空 promise 供重试。 */
export function loadCivFormations(): Promise<CivFormationsModule> {
  if (civFormationsCache) return Promise.resolve(civFormationsCache);
  civFormationsPromise ??= import('../../../domain/civFormations').then(
    (mod) => {
      civFormationsCache = mod;
      return mod;
    },
    (error: unknown) => {
      civFormationsPromise = null;
      throw error;
    },
  );
  return civFormationsPromise;
}

function createCatalogCache<V>() {
  const store = new WeakMap<Core, WeakMap<Trees, Map<string, V>>>();
  return (catalog: FormationCatalog): Map<string, V> => {
    let byTrees = store.get(catalog.core);
    if (!byTrees) {
      byTrees = new WeakMap();
      store.set(catalog.core, byTrees);
    }
    let map = byTrees.get(catalog.trees);
    if (!map) {
      map = new Map();
      byTrees.set(catalog.trees, map);
    }
    return map;
  };
}

const civCacheFor = createCatalogCache<ProjectedFormationBundle>();
const lastRouteCacheFor = createCatalogCache<ProjectedFormationBundle>();
const lastAgeCacheFor = createCatalogCache<ProjectedFormationBundle>();

export const formationProjectionKey = (civ: string, age: number, routeId: string, pickKey: string, batchKey = '', queueKey = ''): string =>
  `${civ}|${age}|${routeId}|${pickKey}|${batchKey}|${queueKey}`;

export function getCachedProjectedBundle(
  civ: string,
  age: number,
  routeId: string,
  pickKey: string,
  catalog: FormationCatalog,
  batchKey = '',
  queueKey = '',
): ProjectedFormationBundle | undefined {
  return civCacheFor(catalog).get(formationProjectionKey(civ, age, routeId, pickKey, batchKey, queueKey));
}

export function recordLastRouteBundle(civ: string, age: number, routeId: string, bundle: ProjectedFormationBundle, catalog: FormationCatalog): void {
  lastRouteCacheFor(catalog).set(`${civ}|${age}|${routeId}|`, bundle);
  lastAgeCacheFor(catalog).set(`${civ}|${age}|`, bundle);
}

function lastByPrefix(
  recordedCache: Map<string, ProjectedFormationBundle>,
  allCache: Map<string, ProjectedFormationBundle>,
  prefix: string,
): ProjectedFormationBundle | undefined {
  const recorded = recordedCache.get(prefix);
  if (recorded) return recorded;
  let last: ProjectedFormationBundle | undefined;
  for (const [key, bundle] of allCache) if (key.startsWith(prefix)) last = bundle;
  return last;
}

export const getLastCachedRouteBundle = (civ: string, age: number, routeId: string, catalog: FormationCatalog) =>
  lastByPrefix(lastRouteCacheFor(catalog), civCacheFor(catalog), `${civ}|${age}|${routeId}|`);

export const getLastCachedAgeBundle = (civ: string, age: number, catalog: FormationCatalog) =>
  lastByPrefix(lastAgeCacheFor(catalog), civCacheFor(catalog), `${civ}|${age}|`);

export function clearCachedProjectedRoutes(civ: string, catalog: FormationCatalog): void {
  const prefix = `${civ}|`;
  for (const cache of [civCacheFor(catalog), lastRouteCacheFor(catalog), lastAgeCacheFor(catalog)]) {
    for (const key of [...cache.keys()]) if (key.startsWith(prefix)) cache.delete(key);
  }
}

export async function projectFormationBundleCached(
  mod: CivFormationsModule,
  civ: string,
  route: CivFormationRoute,
  pickKey: string,
  rawPick: string | null,
  options: { readonly batchKey?: string; readonly queueKey?: string; readonly batchQuery?: FormationBatchQuery; readonly queueQuery?: FormationQueueQuery },
  catalog: FormationCatalog,
): Promise<ProjectedFormationBundle> {
  const cache = civCacheFor(catalog);
  const key = formationProjectionKey(civ, route.age, route.id, pickKey, options.batchKey ?? '', options.queueKey ?? '');
  const cached = cache.get(key);
  if (cached) return cached;
  const bundle = await mod.projectFormationBundle(civ, route, catalog, { pick: rawPick, batchQuery: options.batchQuery, queueQuery: options.queueQuery });
  if (!bundle) throw new Error('formation pick rejected');
  cache.set(key, bundle);
  return bundle;
}

/** 纯内存查找某文明帝王时代指定黄金档的首套正式搭配（零 CORE 依赖）。 */
export function findFirstImperialTierTarget(
  routes: readonly CivFormationRoute[] | null,
  tierId: ImperialGoldTierId,
): { readonly routeId: string; readonly pick: string; readonly minTotal: number } | null {
  if (!routes) return null;
  for (const route of routes) {
    if (route.age !== 4 || route.candidate === true) continue;
    const count = Math.max(1, route.units.choices?.length ?? 0);
    for (let i = 0; i < count; i += 1) {
      if ((route.choiceGoldTiers?.[i] ?? route.goldTier) !== tierId) continue;
      const group = route.units.choices?.[i];
      return {
        routeId: route.id,
        pick: i > 0 && group ? group.join('.') : '',
        minTotal: new Set([...route.units.core, ...(group ?? [])]).size,
      };
    }
  }
  return null;
}

/** 查指定路线的最小合法兵量（去重单位数）。 */
export function minTotalForRouteLineup(route: CivFormationRoute | undefined, pick = ''): number {
  if (!route) return 1;
  const groups = route.units.choices ?? [];
  const group = pick ? groups.find((g) => g.join('.') === pick) : groups[0];
  return new Set([...route.units.core, ...(group ?? [])]).size || 1;
}
