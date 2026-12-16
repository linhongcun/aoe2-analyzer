import { civByEn } from '../data';
import { civFormationContent, civFormationPlaybooks } from '../data/civFormations';
import { DATA_SOURCES } from '../data/sources';
import type { Core } from '../data/core';
import { REPO } from '../shared/utils/dataInfo';
import { entityCivLink } from './civRoute';
import type { FormationGuidance, FormationReadiness } from './formationEconomics';
import type { Trees } from './types';
import { unitAvailable } from './unitAvailability';
import type { ImperialGoldTierId } from './formationBatchAlloc';

export type {
  BatchCostTechOption,
  BatchFreeUnlockInfo,
  BatchUnlockOption,
  BilledBatchRow,
  FormationBatchEvaluation,
  FormationBatchInPlaceError,
  FormationBatchPricingStatus,
  FormationCostTotals,
  FreeGoldTechHint,
  QuotedBatchUnitLine,
  SingleLineupQuote,
} from './formationBatch';
export type {
  BatchDuelAction,
  BatchProductionAction,
  BatchTrainTotalAction,
  FormationBatchProjection,
  ProductionRowSiteInfo,
} from './formationBatchActions';
export type {
  ImperialGoldTierCardState,
  ImperialGoldTierId,
  ImperialGoldTiersProjection,
  LowTierGoldWarning,
} from './formationGoldTiers';
export type {
  FormationGuidance,
  FormationGuidanceView,
  FormationReadiness,
  FormationReadinessContinuation,
  FormationReadinessPrereq,
  FormationReadinessQueue,
  FormationReadinessView,
} from './formationEconomics';
export type {
  CivFormationCountersData,
  CounterMatchInput,
  CounterMatchResult,
  CounterProposalSpec,
  DeclaredTechExceptionSpec,
  DirectedActionSelection,
  DirectedDuelResult,
  DirectedFormationProjection,
  EffectiveEnemySide,
  OptionalFieldDropSpec,
  ResolvedCounterProposal,
  SingleThreatOverride,
  SpecificMatchupRule,
} from './formationCounters';

export type FormationGoldTierGapKind = 'natural-gap' | 'not-curated';
export interface FormationGoldTierGap {
  kind: FormationGoldTierGapKind;
  reason: string;
}
export type FormationBatchRole = 'field' | 'field-heavy' | 'siege-field' | 'siege-burst' | 'siege-anchor-ranged' | 'siege-anchor-push';

export interface CivFormationRoute {
  id: string;
  title: string;
  age: 2 | 3 | 4;
  units: { core: number[]; choices?: number[][] };
  buildings?: number[];
  techs?: number[];
  weakness: string;
  candidate?: true;
  goldTier?: ImperialGoldTierId;
  choiceGoldTiers?: ImperialGoldTierId[];
  batchRoleOverrides?: Readonly<Record<string, FormationBatchRole>>;
  playbook?: string;
  when?: string;
  keepOrStop?: string;
  next?: string;
  civNote?: string;
  priorTechs?: number[];
  reviewIssue?: number;
}
export interface CivFormationContent {
  civ: string;
  goldTierGaps?: Partial<Record<ImperialGoldTierId, FormationGoldTierGap>>;
  routes: CivFormationRoute[];
}
export interface CivFormationPlaybook {
  id: string;
  age: 2 | 3 | 4;
  label: string;
  when: string;
  keepOrStop: string;
  next: string;
  priorTechs?: number[];
  reviewIssue?: number;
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
  selectedGroupIndex: number;
  activeUnits: FormationEntityLink[];
  coreUnits: FormationEntityLink[];
  choiceGroups: FormationEntityLink[][];
  supportEntities: FormationEntityLink[];
  unavailable: boolean;
  readiness: FormationReadiness;
  guidance: FormationGuidance;
  presetUniqueTechs: { techId: number; label: string; href: string }[];
  duelHref?: string;
  productionHref?: string;
  actionHint: string;
}
export type FormationPickResolution =
  | { ok: true; groupIndex: number; units: number[]; pick?: string }
  | { ok: false; reason: 'blank' | 'malformed' | 'duplicate' | 'partial' | 'no-choices' | 'not-found' };

const AGE_LABEL = { 2: '封建时代', 3: '城堡时代', 4: '帝王时代' } as const;
const unique = (ids: readonly number[]) => [...new Set(ids)];

export function formationRoutesFor(civ: string): CivFormationRoute[] | null {
  return civFormationContent.find((entry) => entry.civ === civ)?.routes ?? null;
}

export function formationRoutesForAge(civ: string, age: 2 | 3 | 4): CivFormationRoute[] {
  return (formationRoutesFor(civ) ?? []).filter((route) => route.age === age);
}

export function formationGoldTierGapsFor(civ: string): CivFormationContent['goldTierGaps'] | undefined {
  return civFormationContent.find((entry) => entry.civ === civ)?.goldTierGaps;
}

export function findFormationRoute(civ: string, routeId: string): CivFormationRoute | undefined {
  return (formationRoutesFor(civ) ?? []).find((route) => route.id === routeId);
}

export function formationLineup(route: CivFormationRoute): number[] {
  return unique([...route.units.core, ...(route.units.choices?.[0] ?? [])]);
}

/** Resolve an ordered complete choice-group pick. Explicit picks never silently fall back to another group. */
export function resolveFormationPick(
  route: CivFormationRoute,
  pick?: readonly number[],
): { ok: true; groupIndex: number; units: number[] } | { ok: false; reason: 'no-choices' | 'not-found' };
export function resolveFormationPick(route: CivFormationRoute, rawPick: string | null): FormationPickResolution;
export function resolveFormationPick(route: CivFormationRoute, rawPick?: readonly number[] | string | null): FormationPickResolution {
  const groups = route.units.choices ?? [];
  if (rawPick === undefined || rawPick === null) {
    return { ok: true, groupIndex: 0, units: formationLineup(route) };
  }
  if (typeof rawPick !== 'string') {
    if (!groups.length) return { ok: false, reason: 'no-choices' };
    const index = groups.findIndex((group) => group.length === rawPick.length && group.every((id, position) => id === rawPick[position]));
    return index >= 0 ? { ok: true, groupIndex: index, units: unique([...route.units.core, ...groups[index]!]) } : { ok: false, reason: 'not-found' };
  }
  if (rawPick.trim() === '') return { ok: false, reason: 'blank' };
  if (!/^\d+(?:\.\d+)*$/.test(rawPick)) return { ok: false, reason: 'malformed' };
  const ids = rawPick.split('.').map(Number);
  if (ids.some((id) => !Number.isSafeInteger(id) || id <= 0)) return { ok: false, reason: 'malformed' };
  if (new Set(ids).size !== ids.length) return { ok: false, reason: 'duplicate' };
  if (!groups.length) return { ok: false, reason: 'no-choices' };
  const index = groups.findIndex((group) => group.length === ids.length && group.every((id, position) => id === ids[position]));
  if (index >= 0) return { ok: true, groupIndex: index, units: unique([...route.units.core, ...groups[index]!]) };
  const orderedPrefix = groups.some((group) => ids.length < group.length && ids.every((id, position) => group[position] === id));
  return { ok: false, reason: orderedPrefix ? 'partial' : 'not-found' };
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

function actionHint(route: CivFormationRoute, combatCount: number, selectedGroupIndex: number): string {
  if (route.units.choices?.length) return `当前带入「方案 ${selectedGroupIndex + 1}」主力，进页后可自由换兵与调量。`;
  return combatCount === 1 ? '按本文明与当前时代带入主力单兵等资源 PK 与持续生产。' : '按本文明与当前时代带入主力混编 PK 与持续生产。';
}

function combatLineup(ids: readonly number[]): number[] {
  const withoutTrebuchet = ids.filter((id) => id !== 331);
  return withoutTrebuchet.length ? withoutTrebuchet : [...ids];
}

function routeGuidance(civ: string, route: CivFormationRoute): FormationGuidance {
  const playbook = route.playbook ? civFormationPlaybooks.find((item) => item.id === route.playbook && item.age === route.age) : undefined;
  const zh = civByEn(civ)?.zh ?? civ;
  const issue = route.reviewIssue ?? playbook?.reviewIssue ?? 2176;
  return {
    when: route.when ?? playbook?.when ?? '先确认当前资源、生产建筑与敌军组成，再按本路线投入。',
    keepOrStop: route.keepOrStop ?? playbook?.keepOrStop ?? '保留仍能作战的旧兵，停止补给无法升级或不合战局的分线。',
    nextLabel: route.age === 2 ? '到城堡时代后' : route.age === 3 ? '到帝王时代后' : '换兵前再看',
    next: route.next ?? playbook?.next ?? '升级或换兵前重新核对时代、科技、建筑与持续供给。',
    ...(playbook ? { playbookLabel: playbook.label } : {}),
    ...(route.civNote ? { civNote: route.civNote } : {}),
    strategyHref: `${REPO}/blob/main/role/game-strategy.md#${encodeURIComponent(zh)}`,
    reviewHref: `${REPO}/issues/${issue}`,
    reviewIssue: issue,
  };
}

interface ProjectorModules {
  fmtSide: typeof import('./duelState').fmtSide;
  makeSimContext: typeof import('./simulator').makeSimContext;
  simTechs: typeof import('./simulator').simTechs;
  presetUpTo: typeof import('./simulator').presetUpTo;
  baseStats: typeof import('./simulator').baseStats;
  fighterFrom: typeof import('./duelFighter').fighterFrom;
  mixedFighterError: typeof import('./mixedFight').mixedFighterError;
  MIXED_RULE: typeof import('./mixedFight').MIXED_RULE;
  mixedParams: typeof import('./mixedDuelParams');
  economics: typeof import('./formationEconomics');
}

async function loadProjectorModules(): Promise<ProjectorModules> {
  const [duelState, simulator, duelFighter, mixedFight, mixedParams, economics] = await Promise.all([
    import('./duelState'),
    import('./simulator'),
    import('./duelFighter'),
    import('./mixedFight'),
    import('./mixedDuelParams'),
    import('./formationEconomics'),
  ]);
  return {
    fmtSide: duelState.fmtSide,
    makeSimContext: simulator.makeSimContext,
    simTechs: simulator.simTechs,
    presetUpTo: simulator.presetUpTo,
    baseStats: simulator.baseStats,
    fighterFrom: duelFighter.fighterFrom,
    mixedFighterError: mixedFight.mixedFighterError,
    MIXED_RULE: mixedFight.MIXED_RULE,
    mixedParams,
    economics,
  };
}

function createProjector(civ: string, catalog: FormationCatalog, mod: ProjectorModules) {
  const simCtx = mod.makeSimContext(catalog.core.techs, catalog.trees);
  const combatTechIds = (sideCiv: string, age: number, ids: readonly number[]): number[] => {
    const selected = new Set<number>();
    for (const uid of ids) {
      const unit = catalog.core.unitById[uid];
      if (!unit) continue;
      for (const tech of mod.presetUpTo(mod.simTechs(simCtx, unit, sideCiv), age, sideCiv)) selected.add(tech);
    }
    return [...selected].sort((a, b) => a - b);
  };
  const combatTechs = (sideCiv: string, age: number, ids: readonly number[]): string[] => combatTechIds(sideCiv, age, ids).map(String);
  const fighterError = (uid: number) => {
    const unit = catalog.core.unitById[uid];
    return unit ? mod.mixedFighterError(mod.fighterFrom(unit, mod.baseStats(unit))) : 'missing unit';
  };
  const duelHref = (route: CivFormationRoute, ids: readonly number[]): string | undefined => {
    if (!ids.length) return undefined;
    const preset = route.age === 4 ? 'f' : 'c';
    if (ids.length === 1) {
      const uid = ids[0]!;
      const other = benchmarkSingle(civ, uid, route.age);
      if (fighterError(uid)) return `/duel?a=${mod.fmtSide({ uid, civ, age: route.age, ageSet: true, techs: 'c' })}&m=1`;
      const a = mod.fmtSide({ uid, civ, age: route.age, ageSet: true, techs: preset });
      const b = mod.fmtSide({ uid: other.uid, civ: other.civ, age: route.age, ageSet: true, techs: preset });
      return `/duel?${new URLSearchParams({ a, b, m: 'r' }).toString()}`;
    }
    const valid = ids.filter((uid) => !fighterError(uid));
    if (valid.length === 1) return duelHref(route, valid);
    if (!valid.length) return '/duel';
    const other = benchmarkMixed(civ, route.age);
    const input = {
      rule: mod.MIXED_RULE,
      data: mod.mixedParams.mixedDataVersion(DATA_SOURCES),
      a: { civ, age: String(route.age), techs: combatTechs(civ, route.age, valid), rows: valid.map((uid) => ({ uid: String(uid), qty: '10' })) },
      b: {
        civ: other.civ,
        age: String(route.age),
        techs: combatTechs(other.civ, route.age, other.rows),
        rows: other.rows.map((uid) => ({ uid: String(uid), qty: '10' })),
      },
    };
    return `/duel?${mod.mixedParams.encodeMixedDuel(input).toString()}`;
  };
  const productionHref = (route: CivFormationRoute, ids: readonly number[]): string => {
    const config = mod.economics.buildFormationProductionConfig(civ, route.age, ids, catalog);
    if (!config.rows.length) return `/production?civ=${encodeURIComponent(civ)}&age=${route.age}`;
    return mod.economics.encodeFormationProduction(config);
  };

  return (route: CivFormationRoute, selectedGroupIndex = 0): FormationRouteView => {
    const selectedUnits = unique([...route.units.core, ...(route.units.choices?.[selectedGroupIndex] ?? route.units.choices?.[0] ?? [])]);
    const active = selectedUnits.filter((id) => catalog.core.unitById[id] && unitAvailable(catalog, civ, id, route.age));
    const combat = combatLineup(active);
    const unavailable = active.length !== selectedUnits.length || active.length === 0;
    const presetTechIds = combatTechIds(civ, route.age, combat);
    const presetUniqueTechs = presetTechIds.flatMap((techId) => {
      const tech = catalog.core.techById[techId];
      return tech?.type === 'UniqueTech' && tech.civs.includes(civ) ? [{ techId, label: tech.zh, href: entityCivLink('tech', techId, civ) }] : [];
    });
    const playbook = route.playbook ? civFormationPlaybooks.find((item) => item.id === route.playbook && item.age === route.age) : undefined;
    const priorTechIds = route.priorTechs ?? playbook?.priorTechs;
    const readiness = unavailable
      ? {
          status: 'unavailable' as const,
          unavailableReason: '阵容包含当前文明或时代不可用的单位',
          trainBatchCost: null,
          upgradeFromZeroCost: null,
          continuation: null,
          prerequisites: [],
          queues: [],
          repeatedBuildingIds: [],
          sustainPerMinute: {},
          presetUniqueTechs: [],
        }
      : mod.economics.evaluateFormationReadiness({ civ, age: route.age, unitIds: active, ctx: catalog, priorTechIds, presetUniqueTechIds: presetTechIds });
    const href = unavailable ? undefined : productionHref(route, active);
    return {
      route,
      ageLabel: AGE_LABEL[route.age],
      candidate: route.candidate === true,
      selectedGroupIndex,
      activeUnits: selectedUnits.map((id) => entity('unit', id, civ, catalog)),
      coreUnits: route.units.core.map((id) => entity('unit', id, civ, catalog)),
      choiceGroups: (route.units.choices ?? []).map((group) => group.map((id) => entity('unit', id, civ, catalog))),
      supportEntities: [
        ...(route.buildings ?? []).map((id) => entity('building', id, civ, catalog)),
        ...(route.techs ?? []).map((id) => entity('tech', id, civ, catalog)),
      ],
      unavailable,
      readiness: { ...readiness, ...(href ? { productionHref: href } : {}) },
      guidance: routeGuidance(civ, route),
      presetUniqueTechs,
      duelHref: unavailable ? undefined : duelHref(route, combat),
      productionHref: href,
      actionHint: actionHint(route, combat.length, selectedGroupIndex),
    };
  };
}

/** Project one route/pick combination into deterministic runtime links, readiness economics and guidance. */
export async function projectFormationRoute(
  civ: string,
  route: CivFormationRoute,
  catalog: FormationCatalog,
  options: { pick?: string | readonly number[] | null; groupIndex?: number } = {},
): Promise<FormationRouteView | null> {
  const pick =
    typeof options.pick === 'string' || options.pick == null
      ? resolveFormationPick(route, options.pick ?? null)
      : resolveFormationPick(route, options.pick);
  if (!pick.ok) return null;
  const mod = await loadProjectorModules();
  return createProjector(civ, catalog, mod)(route, options.groupIndex ?? pick.groupIndex);
}

/** Independent readiness entry for future directed-enemy work; it never falls back to partial lineups. */
export async function projectFormationReadiness(
  civ: string,
  age: 2 | 3 | 4,
  units: readonly number[],
  catalog: FormationCatalog,
  options: {
    priorTechs?: readonly number[];
    completedTechIds?: readonly number[];
    includePresetUniqueProbe?: boolean;
    priorTechIds?: readonly number[];
    presetUniqueTechIds?: readonly number[];
  } = {},
): Promise<FormationReadiness> {
  const { evaluateFormationReadiness } = await import('./formationEconomics');
  let presetUniqueTechIds = options.presetUniqueTechIds ?? [];
  if (options.includePresetUniqueProbe) {
    const simulator = await import('./simulator');
    const simCtx = simulator.makeSimContext(catalog.core.techs, catalog.trees);
    const selected = new Set(presetUniqueTechIds);
    for (const uid of unique(units)) {
      const unit = catalog.core.unitById[uid];
      if (!unit) continue;
      for (const tech of simulator.presetUpTo(simulator.simTechs(simCtx, unit, civ), age, civ)) selected.add(tech);
    }
    presetUniqueTechIds = [...selected];
  }
  return evaluateFormationReadiness({
    civ,
    age,
    unitIds: units,
    ctx: catalog,
    priorTechIds: options.priorTechIds ?? options.priorTechs,
    completedTechIds: options.completedTechIds,
    presetUniqueTechIds,
  });
}

/** 统一异步投影入口：将对敌匹配、同兵量比价与三工具定向实算保持在 civFormations 唯一动态分包子树内。 */
export async function projectFormationWithEnemy(
  civ: string,
  route: CivFormationRoute,
  catalog: FormationCatalog,
  options: {
    pick?: string | readonly number[] | null;
    groupIndex?: number;
    enemy?: import('./formationEnemyCatalog').EnemyIntel;
    enemySyntaxError?: string | null;
    actionSyntaxError?: string | null;
    selection?: import('./formationCounters').DirectedActionSelection;
    batchQuery?: import('./formationBatchRoute').FormationBatchQuery;
    queueQuery?: import('./formationBatchRoute').FormationQueueQuery;
    includeBatch?: boolean;
  } = {},
): Promise<{
  readonly view: FormationRouteView;
  readonly directed: import('./formationCounters').DirectedFormationProjection;
  readonly batch?: import('./formationBatchActions').FormationBatchProjection;
} | null> {
  const view = await projectFormationRoute(civ, route, catalog, { pick: options.pick, groupIndex: options.groupIndex });
  if (!view) return null;
  const { projectDirectedFormationActions } = await import('./formationCounters');
  const directed = projectDirectedFormationActions({
    view,
    ourCiv: civ,
    enemy: options.enemy ?? { mode: 'none' },
    enemySyntaxError: options.enemySyntaxError ?? null,
    actionSyntaxError: options.actionSyntaxError ?? null,
    selection: options.selection ?? {},
    catalog,
  });
  if (options.includeBatch || options.batchQuery !== undefined || options.queueQuery !== undefined) {
    const { projectFormationBatch } = await import('./formationBatchActions');
    const batch = projectFormationBatch({
      directed,
      catalog,
      batchQuery: options.batchQuery,
      queueQuery: options.queueQuery,
      imperialRoutes: formationRoutesForAge(civ, 4),
      goldTierGaps: formationGoldTierGapsFor(civ),
    });
    return { view, directed, batch };
  }
  return { view, directed };
}

/** Project default first-group routes. Heavy calculators stay behind dynamic imports. */
export async function projectFormationRoutes(civ: string, routes: readonly CivFormationRoute[], catalog: FormationCatalog): Promise<FormationRouteView[]> {
  const mod = await loadProjectorModules();
  const project = createProjector(civ, catalog, mod);
  return routes.map((route) => project(route, 0));
}
