import { civFormationContent, civFormationPlaybooks } from '../data/civFormations';
import type { Core } from '../data/core';
import { REPO } from '../shared/utils/dataInfo';
import { FUN_FORMATION_CIVS } from './civFormationLegacyRedirect';
import { entityCivLink } from './civRoute';
import type { ImperialGoldTierId } from './formationBatchAlloc';
import type { FormationGuidance, FormationReadiness } from './formationEconomics';
import { TREBUCHET_UNIT_ID } from './gameIds';
import { civZhOf } from './shared/formatNumbers';
import type { Trees } from './types';
import { unitAvailable } from './unitAvailability';

export type {
  BatchCostTechOption, BatchFreeUnlockInfo, BatchUnlockOption, BilledBatchRow, FormationBatchEvaluation,
  FormationBatchInPlaceError, FormationBatchPricingStatus, FormationCostTotals, FreeGoldTechHint, QuotedBatchUnitLine, SingleLineupQuote,
} from './formationBatch';
export type { BatchDuelAction, BatchDuelScaleAction, BatchProductionAction, BatchTrainTotalAction, FormationBatchProjection, ProductionRowSiteInfo } from './formationBatchActions';
export type { FormationManualTrialProjection, FormationManualTrialStatus } from './formationManualTrial';
export { resolveImperialFarmFood, resolveImperialFarmReseedAvailability, resolveImperialSteadyMaxSplit, resolveImperialSteadyPopCapMilli } from './formationImperialSteadyRules';
export type { FormalLineupOption, ImperialGoldTierId, ImperialGoldTierSlot, ImperialGoldTiersProjection } from './formationGoldTiers';
export type { FormationGuidance, FormationGuidanceView, FormationReadiness, FormationReadinessContinuation, FormationReadinessPrereq, FormationReadinessQueue, FormationReadinessView } from './formationEconomics';

export type FormationGoldTierGapKind = 'natural-gap' | 'not-curated';
export interface FormationGoldTierGap { kind: FormationGoldTierGapKind; reason: string }
export type FormationBatchRole = 'field' | 'field-heavy' | 'siege-field' | 'siege-burst' | 'siege-anchor-ranged' | 'siege-anchor-push';

export interface CivFormationCostTechGuidanceState {
  weaknessOff: string; weaknessOn: string; whenOff: string; whenOn: string;
}
export interface CivFormationCostTechGuidance {
  techId: number; states: CivFormationCostTechGuidanceState[];
}
export type FormationRouteStyle = 'standard' | 'fun';
export type FunFormationCategory = 'tower-push' | 'fort-tc-push' | 'mobile-quirk';
export interface FunFieldRowSpec { readonly uid: number; readonly qty: number }
export interface FunDuelBuildingGarrisonSpec { readonly uid: number; readonly qty: number; readonly entry?: 'deposit' }
export interface FunDuelBuildingSpec {
  readonly bid: number;
  readonly pos: 'front' | 'middle' | 'rear';
  readonly garrison?: readonly FunDuelBuildingGarrisonSpec[];
}
export interface FunFormationCollectionItem {
  readonly civ: string;
  readonly route: CivFormationRoute;
}

export interface CivFormationRoute {
  id: string; title: string; age: 2 | 3 | 4; units: { core: number[]; choices?: number[][] }; buildings?: number[]; techs?: number[];
  weakness: string; candidate?: true; goldTier?: ImperialGoldTierId; choiceGoldTiers?: ImperialGoldTierId[];
  choiceWeaknesses?: string[]; choiceWhens?: string[]; costTechGuidance?: CivFormationCostTechGuidance;
  batchRoleOverrides?: Readonly<Record<string, FormationBatchRole>>; playbook?: string; when?: string; keepOrStop?: string;
  next?: string; civNote?: string; priorTechs?: number[]; reviewIssue?: number;
  style?: 'fun'; funCategory?: FunFormationCategory; funFieldRows?: readonly FunFieldRowSpec[];
  duelBuildings?: readonly FunDuelBuildingSpec[]; sameTopicRouteId?: string;
}
export interface CivFormationContent { civ: string; goldTierGaps?: Partial<Record<ImperialGoldTierId, FormationGoldTierGap>>; routes: CivFormationRoute[] }
export interface CivFormationPlaybook { id: string; age: 2 | 3 | 4; label: string; when: string; keepOrStop: string; next: string; priorTechs?: number[]; reviewIssue?: number }
export interface FormationCatalog { core: Core; trees: Trees }
export interface FormationEntityLink { id: number; kind: 'unit' | 'building' | 'tech'; zh: string; href: string; unavailable?: boolean }
export interface FormationRouteView {
  route: CivFormationRoute; ageLabel: '封建时代' | '城堡时代' | '帝王时代'; candidate: boolean; selectedGroupIndex: number;
  activeUnits: FormationEntityLink[]; coreUnits: FormationEntityLink[]; choiceGroups: FormationEntityLink[][]; supportEntities: FormationEntityLink[];
  unavailable: boolean; readiness: FormationReadiness; guidance: FormationGuidance;
  presetUniqueTechs: { techId: number; label: string; href: string }[];
}
export type FormationPickResolution =
  | { ok: true; groupIndex: number; units: number[]; pick?: string }
  | { ok: false; reason: 'blank' | 'malformed' | 'duplicate' | 'partial' | 'no-choices' | 'not-found' };

const AGE_LABEL = { 2: '封建时代', 3: '城堡时代', 4: '帝王时代' } as const;
const unique = (ids: readonly number[]) => [...new Set(ids)];

export const isFunFormationRoute = (route: Pick<CivFormationRoute, 'style'>): boolean => route.style === 'fun';
export const allFormationRoutesFor = (civ: string): CivFormationRoute[] | null => civFormationContent.find((e) => e.civ === civ)?.routes ?? null;
export const standardFormationRoutesFor = (civ: string): CivFormationRoute[] | null => {
  const routes = allFormationRoutesFor(civ);
  return routes ? routes.filter((r) => r.style !== 'fun') : null;
};
/** 默认仅返常规路线（style !== 'fun'），确保既有全部调用方零污染（issue 2635）。 */
export const formationRoutesFor = (civ: string): CivFormationRoute[] | null => standardFormationRoutesFor(civ);
export const formationRoutesForAge = (civ: string, age: 2 | 3 | 4): CivFormationRoute[] => (standardFormationRoutesFor(civ) ?? []).filter((r) => r.age === age);
export const funFormationRoutesFor = (civ: string): CivFormationRoute[] => (allFormationRoutesFor(civ) ?? []).filter((r) => r.style === 'fun');
export function allFunFormationEntries(): FunFormationCollectionItem[] {
  const out: FunFormationCollectionItem[] = [];
  for (const civ of FUN_FORMATION_CIVS) {
    for (const route of funFormationRoutesFor(civ)) out.push({ civ, route });
  }
  return out;
}
/** 查同文明某条常规路线是否被趣味路线的 sameTopicRouteId 引用（反向互链）。 */
export const findFunRouteForStandardTopic = (civ: string, standardRouteId: string): CivFormationRoute | undefined =>
  funFormationRoutesFor(civ).find((r) => r.sameTopicRouteId === standardRouteId);
export const formationGoldTierGapsFor = (civ: string): CivFormationContent['goldTierGaps'] | undefined => civFormationContent.find((e) => e.civ === civ)?.goldTierGaps;
/** 按 ID 查全量（含趣味路线），确保直达 ?route=*-fun-* 与旧锚点立即命中并按 route.style 分轨。 */
export const findFormationRoute = (civ: string, routeId: string): CivFormationRoute | undefined => (allFormationRoutesFor(civ) ?? []).find((r) => r.id === routeId);
export const formationLineup = (route: CivFormationRoute): number[] => unique([...route.units.core, ...(route.units.choices?.[0] ?? [])]);

export function resolveFormationPick(route: CivFormationRoute, pick?: readonly number[]): { ok: true; groupIndex: number; units: number[] } | { ok: false; reason: 'no-choices' | 'not-found' };
export function resolveFormationPick(route: CivFormationRoute, rawPick: string | null): FormationPickResolution;
export function resolveFormationPick(route: CivFormationRoute, rawPick?: readonly number[] | string | null): FormationPickResolution {
  const groups = route.units.choices ?? [];
  if (rawPick === undefined || rawPick === null) return { ok: true, groupIndex: 0, units: formationLineup(route) };
  let ids: readonly number[];
  const isStr = typeof rawPick === 'string';
  if (isStr) {
    if (rawPick.trim() === '') return { ok: false, reason: 'blank' };
    if (!/^\d+(?:\.\d+)*$/.test(rawPick)) return { ok: false, reason: 'malformed' };
    ids = rawPick.split('.').map(Number);
    if (ids.some((id) => !Number.isSafeInteger(id) || id <= 0)) return { ok: false, reason: 'malformed' };
    if (new Set(ids).size !== ids.length) return { ok: false, reason: 'duplicate' };
  } else ids = rawPick;
  if (!groups.length) return { ok: false, reason: 'no-choices' };
  const idx = groups.findIndex((g) => g.length === ids.length && g.every((id, i) => id === ids[i]));
  if (idx >= 0) return { ok: true, groupIndex: idx, units: unique([...route.units.core, ...groups[idx]!]) };
  return { ok: false, reason: isStr && groups.some((g) => ids.length < g.length && ids.every((id, i) => g[i] === id)) ? 'partial' : 'not-found' };
}

function entity(kind: FormationEntityLink['kind'], id: number, civ: string, catalog: FormationCatalog): FormationEntityLink {
  const item = kind === 'unit' ? catalog.core.unitById[id] : kind === 'building' ? catalog.core.buildingById[id] : catalog.core.techById[id];
  return { id, kind, zh: item?.zh ?? String(id), href: entityCivLink(kind, id, civ), unavailable: !item };
}

function routeGuidance(civ: string, route: CivFormationRoute, selectedGroupIndex = 0, activeCostTechIds: readonly number[] = []): FormationGuidance {
  const pb = route.playbook ? civFormationPlaybooks.find((i) => i.id === route.playbook && i.age === route.age) : undefined;
  const issue = route.reviewIssue ?? pb?.reviewIssue ?? 2176;
  const groupCount = Math.max(1, route.units.choices?.length ?? 0);
  const groupIdx = Math.max(0, Math.min(selectedGroupIndex, groupCount - 1));
  const ctech = route.costTechGuidance;
  const ctechState = ctech ? (ctech.states[groupIdx] ?? ctech.states[0]) : undefined;
  const ctechOn = Boolean(ctech && activeCostTechIds.includes(ctech.techId));
  const weakness = (ctechState ? (ctechOn ? ctechState.weaknessOn : ctechState.weaknessOff) : undefined) ?? route.choiceWeaknesses?.[groupIdx] ?? route.weakness;
  const when = (ctechState ? (ctechOn ? ctechState.whenOn : ctechState.whenOff) : undefined) ?? route.choiceWhens?.[groupIdx] ?? route.when ?? pb?.when ?? '先确认当前资源和生产建筑，再按本路线投入。';
  return {
    weakness,
    when,
    keepOrStop: route.keepOrStop ?? pb?.keepOrStop ?? '保留仍能作战的旧兵，停止补给无法升级或不合战局的分线。',
    nextLabel: route.age === 2 ? '到城堡时代后' : route.age === 3 ? '到帝王时代后' : '换兵前再看',
    next: route.next ?? pb?.next ?? '升级或换兵前重新核对时代、科技、建筑与持续供给。',
    ...(pb ? { playbookLabel: pb.label } : {}),
    ...(route.civNote ? { civNote: route.civNote } : {}),
    strategyHref: `${REPO}/blob/main/role/game-strategy.md#${encodeURIComponent(civZhOf(civ))}`,
    reviewHref: `${REPO}/issues/${issue}`,
    reviewIssue: issue,
  };
}

async function loadProjectorModules() {
  const [simulator, economics] = await Promise.all([
    import('./simulator'), import('./formationEconomics'),
  ]);
  return { simulator, economics };
}

function createProjector(civ: string, catalog: FormationCatalog, mod: Awaited<ReturnType<typeof loadProjectorModules>>) {
  const simCtx = mod.simulator.makeSimContext(catalog.core.techs, catalog.trees);
  const combatTechIds = (sideCiv: string, age: number, ids: readonly number[]): number[] => {
    const selected = new Set<number>();
    for (const uid of ids) {
      const u = catalog.core.unitById[uid];
      if (u) for (const t of mod.simulator.presetUpTo(mod.simulator.simTechs(simCtx, u, sideCiv), age, sideCiv)) selected.add(t);
    }
    return [...selected].sort((a, b) => a - b);
  };
  return (route: CivFormationRoute, selectedGroupIndex = 0, activeCostTechIds: readonly number[] = []): FormationRouteView => {
    const selectedUnits = unique([...route.units.core, ...(route.units.choices?.[selectedGroupIndex] ?? route.units.choices?.[0] ?? [])]);
    const active = selectedUnits.filter((id) => catalog.core.unitById[id] && unitAvailable(catalog, civ, id, route.age));
    const withoutTreb = active.filter((id) => id !== TREBUCHET_UNIT_ID);
    const combat = withoutTreb.length ? withoutTreb : [...active];
    const unavailable = active.length !== selectedUnits.length || !active.length;
    const presetTechIds = combatTechIds(civ, route.age, combat);
    const presetUniqueTechs = presetTechIds.flatMap((techId) => {
      const t = catalog.core.techById[techId];
      return t?.type === 'UniqueTech' && t.civs.includes(civ) ? [{ techId, label: t.zh, href: entityCivLink('tech', techId, civ) }] : [];
    });
    const pb = route.playbook ? civFormationPlaybooks.find((i) => i.id === route.playbook && i.age === route.age) : undefined;
    const readiness = unavailable
      ? { status: 'unavailable' as const, unavailableReason: '阵容包含当前文明或时代不可用的单位', trainBatchCost: null, upgradeFromZeroCost: null, continuation: null, prerequisites: [], queues: [], repeatedBuildingIds: [], sustainPerMinute: {}, presetUniqueTechs: [] }
      : mod.economics.evaluateFormationReadiness({ civ, age: route.age, unitIds: active, ctx: catalog, priorTechIds: route.priorTechs ?? pb?.priorTechs, presetUniqueTechIds: presetTechIds });
    return {
      route, ageLabel: AGE_LABEL[route.age], candidate: route.candidate === true, selectedGroupIndex,
      activeUnits: selectedUnits.map((id) => entity('unit', id, civ, catalog)),
      coreUnits: route.units.core.map((id) => entity('unit', id, civ, catalog)),
      choiceGroups: (route.units.choices ?? []).map((g) => g.map((id) => entity('unit', id, civ, catalog))),
      supportEntities: [...(route.buildings ?? []).map((id) => entity('building', id, civ, catalog)), ...(route.techs ?? []).map((id) => entity('tech', id, civ, catalog))],
      unavailable, readiness, guidance: routeGuidance(civ, route, selectedGroupIndex, activeCostTechIds),
      presetUniqueTechs,
    };
  };
}

const resolvePickOption = (route: CivFormationRoute, pick?: string | readonly number[] | null) =>
  typeof pick === 'string' || pick == null ? resolveFormationPick(route, pick ?? null) : resolveFormationPick(route, pick);

export async function projectFormationBundle(
  civ: string, route: CivFormationRoute, catalog: FormationCatalog,
  options: {
    readonly pick?: string | readonly number[] | null;
    readonly groupIndex?: number;
    readonly batchQuery?: import('./formationBatchRoute').FormationBatchQuery;
    readonly queueQuery?: import('./formationBatchRoute').FormationQueueQuery;
    readonly steadyQuery?: import('./formationSteadyRoute').FormationSteadyQuery;
    readonly trialPopQuery?: import('./formationBatchRoute').FormationTrialPopQuery;
    readonly productionOptions?: import('./productionSupplyTypes').ProductionCalculateOptions;
    readonly relicBlocked?: boolean;
  } = {},
): Promise<{ readonly view: FormationRouteView; readonly batch: import('./formationBatchActions').FormationBatchProjection } | null> {
  if (route.style === 'fun') return null;
  const pick = resolvePickOption(route, options.pick);
  if (!pick.ok) return null;
  const selectedGroupIndex = options.groupIndex ?? pick.groupIndex;
  const group = route.units.choices?.[selectedGroupIndex];
  const { projectFormationBatch } = await import('./formationBatchActions');
  const batch = projectFormationBatch({
    civ, route, effectiveUnitIds: unique([...route.units.core, ...(group ?? route.units.choices?.[0] ?? [])]),
    activePick: selectedGroupIndex > 0 && group ? group.join('.') : '', catalog,
    batchQuery: options.batchQuery, queueQuery: options.queueQuery, steadyQuery: options.steadyQuery,
    trialPopQuery: options.trialPopQuery,
    ageRoutes: formationRoutesForAge(civ, route.age), goldTierGaps: formationGoldTierGapsFor(civ),
    productionOptions: options.productionOptions, relicBlocked: options.relicBlocked,
  });
  const activeCostTechIds = batch.evaluation.linkError
    ? []
    : batch.evaluation.costTechOptions
        .filter((opt) => opt.selected && batch.evaluation.activeCostTechIds.includes(opt.techId))
        .map((opt) => opt.techId);
  const view = createProjector(civ, catalog, await loadProjectorModules())(route, selectedGroupIndex, activeCostTechIds);
  return { view, batch };
}
