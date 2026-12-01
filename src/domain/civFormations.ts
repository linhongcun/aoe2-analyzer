import { civFormationContent } from '../data/civFormations';
import { DATA_SOURCES } from '../data/sources';
import type { Core } from '../data/core';
import { entityCivLink } from './civRoute';
import type { Trees } from './types';
import { unitAvailable } from './unitAvailability';

export interface CivFormationRoute {
  id: string;
  title: string;
  age: 2 | 3 | 4;
  units: { core: number[]; choices?: number[][] };
  buildings?: number[];
  techs?: number[];
  weakness: string;
  candidate?: true;
}
export interface CivFormationContent {
  civ: string;
  routes: CivFormationRoute[];
}
export interface FormationCatalog {
  core: Core;
  trees: Trees;
}
export interface FormationEntityLink {
  id: number;
  kind: 'unit' | 'building' | 'tech';
  zh: string;
  href: string;
  unavailable?: boolean;
}
export interface FormationRouteView {
  route: CivFormationRoute;
  ageLabel: '封建时代' | '城堡时代' | '帝王时代';
  candidate: boolean;
  coreUnits: FormationEntityLink[];
  choiceGroups: FormationEntityLink[][];
  supportEntities: FormationEntityLink[];
  unavailable: boolean;
  duelHref?: string;
  productionHref?: string;
  actionHint: string;
}

const AGE_LABEL = { 2: '封建时代', 3: '城堡时代', 4: '帝王时代' } as const;
const unique = (ids: readonly number[]) => [...new Set(ids)];

export function formationRoutesFor(civ: string): CivFormationRoute[] | null {
  return civFormationContent.find((entry) => entry.civ === civ)?.routes ?? null;
}

export function formationLineup(route: CivFormationRoute): number[] {
  return unique([...route.units.core, ...(route.units.choices?.[0] ?? [])]);
}

function activeLineup(civ: string, route: CivFormationRoute, catalog: FormationCatalog): number[] {
  return formationLineup(route).filter((id) => catalog.core.unitById[id] && unitAvailable(catalog, civ, id, route.age));
}

function combatLineup(ids: readonly number[]): number[] {
  const withoutTrebuchet = ids.filter((id) => id !== 331);
  return withoutTrebuchet.length ? withoutTrebuchet : [...ids];
}

function entity(kind: FormationEntityLink['kind'], id: number, civ: string, catalog: FormationCatalog): FormationEntityLink {
  const item = kind === 'unit' ? catalog.core.unitById[id] : kind === 'building' ? catalog.core.buildingById[id] : catalog.core.techById[id];
  return { id, kind, zh: item?.zh ?? String(id), href: entityCivLink(kind, id, civ), unavailable: !item };
}

function benchmarkSingle(civ: string, uid: number, age: 2 | 3 | 4): { civ: string; uid: number } {
  if (age === 4) return civ === 'Franks' && uid === 569 ? { civ: 'Japanese', uid: 359 } : { civ: 'Franks', uid: 569 };
  if (age === 3) return civ === 'Franks' && uid === 38 ? { civ: 'Japanese', uid: 38 } : { civ: 'Franks', uid: 38 };
  return civ === 'Britons' && uid === 4 ? { civ: 'Franks', uid: 4 } : { civ: 'Britons', uid: 4 };
}

function benchmarkMixed(civ: string, age: 2 | 3 | 4): { civ: string; rows: number[] } {
  if (age === 4) return civ === 'Franks' ? { civ: 'Japanese', rows: [283, 359] } : { civ: 'Franks', rows: [569, 359] };
  if (age === 3) return civ === 'Franks' ? { civ: 'Japanese', rows: [38, 24] } : { civ: 'Franks', rows: [38, 24] };
  return civ === 'Britons' ? { civ: 'Franks', rows: [4, 93] } : { civ: 'Britons', rows: [4, 93] };
}

function actionHint(route: CivFormationRoute, combatCount: number): string {
  if (route.units.choices?.length) return '默认带入「方案 1」主力，进页后可自由换兵与调量。';
  return combatCount === 1 ? '按本文明与当前时代带入主力单兵等资源 PK 与持续生产。' : '按本文明与当前时代带入主力混编 PK 与持续生产。';
}

/** Project one route into deterministic runtime duel/production links. Heavy calculators stay behind dynamic imports. */
export async function projectFormationRoutes(
  civ: string,
  routes: readonly CivFormationRoute[],
  catalog: FormationCatalog,
): Promise<FormationRouteView[]> {
  const [{ fmtSide }, { makeSimContext, simTechs, presetUpTo, baseStats }, { fighterFrom }, { mixedFighterError, MIXED_RULE }, mixedParams, production, unlocks] =
    await Promise.all([
      import('./duelState'),
      import('./simulator'),
      import('./duelFighter'),
      import('./mixedFight'),
      import('./mixedDuelParams'),
      import('./production'),
      import('./trainingUnlocks'),
    ]);
  const simCtx = makeSimContext(catalog.core.techs, catalog.trees);
  const combatTechs = (sideCiv: string, age: number, ids: readonly number[]): string[] => {
    const selected = new Set<number>();
    for (const uid of ids) {
      const unit = catalog.core.unitById[uid];
      if (!unit) continue;
      for (const tech of presetUpTo(simTechs(simCtx, unit, sideCiv), age, sideCiv)) selected.add(tech);
    }
    return [...selected].sort((a, b) => a - b).map(String);
  };
  const fighterError = (uid: number) => {
    const unit = catalog.core.unitById[uid];
    return unit ? mixedFighterError(fighterFrom(unit, baseStats(unit))) : 'missing unit';
  };
  const duelHref = (route: CivFormationRoute, ids: readonly number[]): string | undefined => {
    if (!ids.length) return undefined;
    const preset = route.age === 4 ? 'f' : 'c';
    if (ids.length === 1) {
      const uid = ids[0]!;
      const other = benchmarkSingle(civ, uid, route.age);
      if (fighterError(uid)) return `/duel?a=${uid}.${civ}.${route.age}.c.&m=1`;
      const a = fmtSide({ uid, civ, age: route.age, ageSet: true, techs: preset, team: [] });
      const b = fmtSide({ uid: other.uid, civ: other.civ, age: route.age, ageSet: true, techs: preset, team: [] });
      return `/duel?${new URLSearchParams({ a, b, m: 'r' }).toString()}`;
    }
    const valid = ids.filter((uid) => !fighterError(uid));
    if (valid.length === 1) return duelHref(route, valid);
    if (!valid.length) return '/duel';
    const other = benchmarkMixed(civ, route.age);
    const input = {
      rule: MIXED_RULE,
      data: mixedParams.mixedDataVersion(DATA_SOURCES),
      a: { civ, age: String(route.age), techs: combatTechs(civ, route.age, valid), team: [], rows: valid.map((uid) => ({ uid: String(uid), qty: '10' })) },
      b: {
        civ: other.civ,
        age: String(route.age),
        techs: combatTechs(other.civ, route.age, other.rows),
        team: [],
        rows: other.rows.map((uid) => ({ uid: String(uid), qty: '10' })),
      },
    };
    return `/duel?${mixedParams.encodeMixedDuel(input).toString()}`;
  };
  const productionHref = (route: CivFormationRoute, ids: readonly number[]): string => {
    const config = { civ, age: route.age, walk: 3, farm: 1, techs: [] as number[], rows: [] as { unit: number; building: number; count: string }[] };
    const candidates = new Set<number>();
    for (const uid of ids) {
      const unit = catalog.core.unitById[uid];
      if (!unit) continue;
      for (const tech of [unlocks.requiredTrainingUnlockTech(uid), unlocks.requiredTrainingUnlockTech(uid, unit.b)]) {
        if (tech !== undefined) candidates.add(tech);
      }
    }
    for (const tech of candidates) {
      const probe = { ...config, techs: [tech] };
      if (production.productionTechs(catalog, probe).some((item) => item.id === tech)) config.techs.push(tech);
    }
    for (const uid of ids) {
      const unit = catalog.core.unitById[uid];
      if (!unit) continue;
      const sites = production.productionBuildings(catalog, config, unit);
      if (sites.length) config.rows.push({ unit: uid, building: sites[0]!, count: '1' });
    }
    if (!config.rows.length) return `/production?civ=${encodeURIComponent(civ)}&age=${route.age}`;
    return `/production?${production.encodeProduction(config)}`;
  };

  return routes.map((route) => {
    const active = activeLineup(civ, route, catalog);
    const combat = combatLineup(active);
    const unavailable = active.length === 0;
    return {
      route,
      ageLabel: AGE_LABEL[route.age],
      candidate: route.candidate === true,
      coreUnits: route.units.core.map((id) => entity('unit', id, civ, catalog)),
      choiceGroups: (route.units.choices ?? []).map((group) => group.map((id) => entity('unit', id, civ, catalog))),
      supportEntities: [
        ...(route.buildings ?? []).map((id) => entity('building', id, civ, catalog)),
        ...(route.techs ?? []).map((id) => entity('tech', id, civ, catalog)),
      ],
      unavailable,
      duelHref: unavailable ? undefined : duelHref(route, combat),
      productionHref: unavailable ? undefined : productionHref(route, active),
      actionHint: actionHint(route, combat.length),
    };
  });
}
