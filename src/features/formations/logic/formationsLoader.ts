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

const projectionCache = new WeakMap<Core, WeakMap<Trees, Map<string, FormationRouteView[]>>>();

function civCacheFor(catalog: FormationCatalog): Map<string, FormationRouteView[]> {
  let byTrees = projectionCache.get(catalog.core);
  if (!byTrees) {
    byTrees = new WeakMap<Trees, Map<string, FormationRouteView[]>>();
    projectionCache.set(catalog.core, byTrees);
  }
  let byCiv = byTrees.get(catalog.trees);
  if (!byCiv) {
    byCiv = new Map<string, FormationRouteView[]>();
    byTrees.set(catalog.trees, byCiv);
  }
  return byCiv;
}

export function getCachedProjectedRoutes(civ: string, catalog: FormationCatalog): FormationRouteView[] | undefined {
  return civCacheFor(catalog).get(civ);
}

export function clearCachedProjectedRoutes(civ: string, catalog: FormationCatalog): void {
  civCacheFor(catalog).delete(civ);
}

export async function projectFormationRoutesCached(
  mod: CivFormationsModule,
  civ: string,
  routes: readonly CivFormationRoute[],
  catalog: FormationCatalog,
): Promise<FormationRouteView[]> {
  const cache = civCacheFor(catalog);
  const cached = cache.get(civ);
  if (cached) return cached;
  const views = await mod.projectFormationRoutes(civ, routes, catalog);
  cache.set(civ, views);
  return views;
}
