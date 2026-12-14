import type { Core } from '../../../data/core';
import type { CivFormationRoute, FormationCatalog, FormationRouteView } from '../../../domain/civFormations';
import type { Trees } from '../../../domain/types';

export type CivFormationsModule = typeof import('../../../domain/civFormations');

export let civFormationsCache: CivFormationsModule | null = null;
let civFormationsPromise: Promise<CivFormationsModule> | null = null;

/** 单一懒加载入口：动态导入阵容数据与投影模块，失败清空 promise 供重试。 */
export function loadCivFormations(): Promise<CivFormationsModule> {
  if (civFormationsCache) return Promise.resolve(civFormationsCache);
  if (!civFormationsPromise) {
    civFormationsPromise = import('../../../domain/civFormations').then(
      (mod) => {
        civFormationsCache = mod;
        return mod;
      },
      (error: unknown) => {
        civFormationsPromise = null;
        throw error;
      },
    );
  }
  return civFormationsPromise;
}

const projectionCache = new WeakMap<Core, WeakMap<Trees, Map<string, FormationRouteView>>>();

function civCacheFor(catalog: FormationCatalog): Map<string, FormationRouteView> {
  let byTrees = projectionCache.get(catalog.core);
  if (!byTrees) {
    byTrees = new WeakMap<Trees, Map<string, FormationRouteView>>();
    projectionCache.set(catalog.core, byTrees);
  }
  let byKey = byTrees.get(catalog.trees);
  if (!byKey) {
    byKey = new Map<string, FormationRouteView>();
    byTrees.set(catalog.trees, byKey);
  }
  return byKey;
}

export function formationProjectionKey(civ: string, age: number, routeId: string, pickKey: string): string {
  return `${civ}|${age}|${routeId}|${pickKey}`;
}

export function getCachedProjectedRoute(civ: string, age: number, routeId: string, pickKey: string, catalog: FormationCatalog): FormationRouteView | undefined {
  return civCacheFor(catalog).get(formationProjectionKey(civ, age, routeId, pickKey));
}

export function clearCachedProjectedRoutes(civ: string, catalog: FormationCatalog): void {
  const cache = civCacheFor(catalog);
  for (const key of [...cache.keys()]) if (key.startsWith(`${civ}|`)) cache.delete(key);
}

export async function projectFormationRouteCached(
  mod: CivFormationsModule,
  civ: string,
  route: CivFormationRoute,
  pickKey: string,
  rawPick: string | null,
  catalog: FormationCatalog,
): Promise<FormationRouteView> {
  const cache = civCacheFor(catalog);
  const key = formationProjectionKey(civ, route.age, route.id, pickKey);
  const cached = cache.get(key);
  if (cached) return cached;
  const view = await mod.projectFormationRoute(civ, route, catalog, { pick: rawPick });
  if (!view) throw new Error('formation pick rejected');
  cache.set(key, view);
  return view;
}
