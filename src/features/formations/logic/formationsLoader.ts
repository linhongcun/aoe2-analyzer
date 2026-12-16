import type { Core } from '../../../data/core';
import type {
  CivFormationRoute,
  DirectedActionSelection,
  DirectedFormationProjection,
  FormationBatchProjection,
  FormationCatalog,
  FormationRouteView,
} from '../../../domain/civFormations';
import type { FormationBatchQuery, FormationQueueQuery } from '../../../domain/formationRoute';
import type { EnemyIntel } from '../../../domain/formationEnemyCatalog';
import type { Trees } from '../../../domain/types';

export type CivFormationsModule = typeof import('../../../domain/civFormations');

export interface ProjectedFormationBundle {
  readonly view: FormationRouteView;
  readonly directed: DirectedFormationProjection;
  readonly batch?: FormationBatchProjection;
}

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

const projectionCache = new WeakMap<Core, WeakMap<Trees, Map<string, ProjectedFormationBundle>>>();
const lastRouteBundleCache = new WeakMap<Core, WeakMap<Trees, Map<string, ProjectedFormationBundle>>>();
const lastAgeBundleCache = new WeakMap<Core, WeakMap<Trees, Map<string, ProjectedFormationBundle>>>();

function civCacheFor(catalog: FormationCatalog): Map<string, ProjectedFormationBundle> {
  let byTrees = projectionCache.get(catalog.core);
  if (!byTrees) {
    byTrees = new WeakMap<Trees, Map<string, ProjectedFormationBundle>>();
    projectionCache.set(catalog.core, byTrees);
  }
  let byKey = byTrees.get(catalog.trees);
  if (!byKey) {
    byKey = new Map<string, ProjectedFormationBundle>();
    byTrees.set(catalog.trees, byKey);
  }
  return byKey;
}

function lastRouteCacheFor(catalog: FormationCatalog): Map<string, ProjectedFormationBundle> {
  let byTrees = lastRouteBundleCache.get(catalog.core);
  if (!byTrees) {
    byTrees = new WeakMap<Trees, Map<string, ProjectedFormationBundle>>();
    lastRouteBundleCache.set(catalog.core, byTrees);
  }
  let byRoute = byTrees.get(catalog.trees);
  if (!byRoute) {
    byRoute = new Map<string, ProjectedFormationBundle>();
    byTrees.set(catalog.trees, byRoute);
  }
  return byRoute;
}

function lastAgeCacheFor(catalog: FormationCatalog): Map<string, ProjectedFormationBundle> {
  let byTrees = lastAgeBundleCache.get(catalog.core);
  if (!byTrees) {
    byTrees = new WeakMap<Trees, Map<string, ProjectedFormationBundle>>();
    lastAgeBundleCache.set(catalog.core, byTrees);
  }
  let byAge = byTrees.get(catalog.trees);
  if (!byAge) {
    byAge = new Map<string, ProjectedFormationBundle>();
    byTrees.set(catalog.trees, byAge);
  }
  return byAge;
}

export function formationProjectionKey(
  civ: string,
  age: number,
  routeId: string,
  pickKey: string,
  enemyKey = '',
  actionKey = '',
  batchKey = '',
  queueKey = '',
): string {
  return `${civ}|${age}|${routeId}|${pickKey}|${enemyKey}|${actionKey}|${batchKey}|${queueKey}`;
}

export function getCachedProjectedBundle(
  civ: string,
  age: number,
  routeId: string,
  pickKey: string,
  enemyKey: string,
  actionKey: string,
  catalog: FormationCatalog,
  batchKey = '',
  queueKey = '',
): ProjectedFormationBundle | undefined {
  return civCacheFor(catalog).get(formationProjectionKey(civ, age, routeId, pickKey, enemyKey, actionKey, batchKey, queueKey));
}

export function recordLastRouteBundle(
  civ: string,
  age: number,
  routeId: string,
  bundle: ProjectedFormationBundle,
  catalog: FormationCatalog,
): void {
  lastRouteCacheFor(catalog).set(`${civ}|${age}|${routeId}|`, bundle);
  lastAgeCacheFor(catalog).set(`${civ}|${age}|`, bundle);
}

export function getLastCachedRouteBundle(
  civ: string,
  age: number,
  routeId: string,
  catalog: FormationCatalog,
): ProjectedFormationBundle | undefined {
  const prefix = `${civ}|${age}|${routeId}|`;
  const recorded = lastRouteCacheFor(catalog).get(prefix);
  if (recorded) return recorded;
  let last: ProjectedFormationBundle | undefined;
  for (const [key, bundle] of civCacheFor(catalog)) {
    if (key.startsWith(prefix)) last = bundle;
  }
  return last;
}

export function getLastCachedAgeBundle(civ: string, age: number, catalog: FormationCatalog): ProjectedFormationBundle | undefined {
  const prefix = `${civ}|${age}|`;
  const recorded = lastAgeCacheFor(catalog).get(prefix);
  if (recorded) return recorded;
  let last: ProjectedFormationBundle | undefined;
  for (const [key, bundle] of civCacheFor(catalog)) {
    if (key.startsWith(prefix)) last = bundle;
  }
  return last;
}

export function clearCachedProjectedRoutes(civ: string, catalog: FormationCatalog): void {
  const cache = civCacheFor(catalog);
  for (const key of [...cache.keys()]) if (key.startsWith(`${civ}|`)) cache.delete(key);
  const lastCache = lastRouteCacheFor(catalog);
  for (const key of [...lastCache.keys()]) if (key.startsWith(`${civ}|`)) lastCache.delete(key);
  const ageCache = lastAgeCacheFor(catalog);
  for (const key of [...ageCache.keys()]) if (key.startsWith(`${civ}|`)) ageCache.delete(key);
}

export async function projectFormationWithEnemyCached(
  mod: CivFormationsModule,
  civ: string,
  route: CivFormationRoute,
  pickKey: string,
  rawPick: string | null,
  enemyKey: string,
  actionKey: string,
  options: {
    enemy: EnemyIntel;
    enemySyntaxError?: string | null;
    actionSyntaxError?: string | null;
    selection?: DirectedActionSelection;
    batchKey?: string;
    queueKey?: string;
    batchQuery?: FormationBatchQuery;
    queueQuery?: FormationQueueQuery;
    includeBatch?: boolean;
  },
  catalog: FormationCatalog,
): Promise<ProjectedFormationBundle> {
  const cache = civCacheFor(catalog);
  const key = formationProjectionKey(
    civ,
    route.age,
    route.id,
    pickKey,
    enemyKey,
    actionKey,
    options.batchKey ?? '',
    options.queueKey ?? '',
  );
  const cached = cache.get(key);
  if (cached) return cached;
  const bundle = await mod.projectFormationWithEnemy(civ, route, catalog, {
    pick: rawPick,
    enemy: options.enemy,
    enemySyntaxError: options.enemySyntaxError,
    actionSyntaxError: options.actionSyntaxError,
    selection: options.selection,
    batchQuery: options.batchQuery,
    queueQuery: options.queueQuery,
    includeBatch: options.includeBatch,
  });
  if (!bundle) throw new Error('formation pick rejected');
  cache.set(key, bundle);
  return bundle;
}
