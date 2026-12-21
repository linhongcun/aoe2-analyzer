import type { CivFormationRoute, FormationBatchEvaluation } from '../../../domain/civFormations';
import { FORMATION_AGE_DEFAULT_POP } from '../../../domain/formationBatchAlloc';
import {
  formatQueueParam,
  type FormationBatchQuery,
  type FormationQueueQuery,
  type FormationQueueRowSpec,
  type FormationsSearchParams,
} from '../../../domain/formationRoute';
import { formatFormationSteadySites, type FormationSteadyQuery } from '../../../domain/formationSteadyRoute';
import type { ProjectedFormationBundle } from './formationsLoader';

export function fmtVal(value: number): string {
  return value.toLocaleString('zh-CN', { maximumFractionDigits: 3 });
}

export interface BatchSearchInput {
  readonly total: number;
  readonly age?: 2 | 3 | 4;
  readonly unlockTechIds?: readonly number[];
  readonly costTechIds?: readonly number[];
  readonly explicitTotal?: boolean;
}

export function batchToSearchParams(input: BatchSearchInput, options: { readonly fullShare?: boolean } = {}): Partial<FormationsSearchParams> {
  const full = options.fullShare === true;
  const defaultTotal = FORMATION_AGE_DEFAULT_POP[input.age ?? 4];
  const includeN = input.age === 4
    ? input.explicitTotal === true || (input.explicitTotal === undefined && input.total !== defaultTotal)
    : full || input.explicitTotal === true || input.total !== defaultTotal;
  return {
    ...(includeN ? { n: input.total } : {}),
    ...(input.unlockTechIds?.length ? { unlock: [...input.unlockTechIds].sort((a, b) => a - b).join('.') } : {}),
    ...(input.costTechIds?.length ? { ctech: [...input.costTechIds].sort((a, b) => a - b).join('.') } : {}),
  };
}

export function evaluationToBatchSearchParams(
  evaluation: FormationBatchEvaluation,
  options: { readonly fullShare?: boolean } = {},
): Partial<FormationsSearchParams> {
  return batchToSearchParams(
    {
      total: evaluation.total,
      age: evaluation.age,
      unlockTechIds: evaluation.activePaidUnlockIds,
      costTechIds: evaluation.activeCostTechIds,
      explicitTotal: evaluation.hasExplicitTotal,
    },
    options,
  );
}

export function queueToSearchParams(
  rows: readonly FormationQueueRowSpec[] | undefined,
  defaultRows?: readonly FormationQueueRowSpec[],
  options: { readonly force?: boolean } = {},
): Partial<FormationsSearchParams> {
  if (!rows?.length) return {};
  if (options.force === true) return { queue: formatQueueParam(rows) };
  if (
    defaultRows &&
    defaultRows.length === rows.length &&
    rows.every((r, idx) => r.unit === defaultRows[idx]?.unit && r.building === defaultRows[idx]?.building && r.count === defaultRows[idx]?.count)
  ) {
    return {};
  }
  return { queue: formatQueueParam(rows) };
}

export function steadyToSearchParams(query: FormationSteadyQuery): Partial<FormationsSearchParams> {
  if (query.kind !== 'valid') return {};
  const v = query.values;
  return {
    ...(v.mode !== 'pace' ? { sm: v.mode } : {}),
    ...(v.mode === 'pace' && v.paceMinutes !== 3 ? { pace: String(v.paceMinutes) } : {}),
    ...(v.mode === 'split' && v.splitVillagerPop !== 100 ? { sv: v.splitVillagerPop } : {}),
    ...(v.sites.length ? { sites: formatFormationSteadySites(v.sites) } : {}),
    ...(v.walk !== 3 ? { sw: v.walk } : {}),
    ...(v.farm !== 1 ? { sf: v.farm } : {}),
    ...(v.stech !== undefined ? { stech: v.stech === 'none' ? 'none' : v.stech.join('.') } : {}),
    ...(v.mahayana === false ? { maha: '0' } : {}),
  };
}

export function serializeBatchKey(query: FormationBatchQuery): string {
  if (query.kind === 'invalid') return `invalid:${query.reason}`;
  const v = query.values;
  const unlocks = v.unlockTechIds?.join('.') ?? '';
  const ctechs = v.costTechIds?.join('.') ?? '';
  return `v:${v.hasExplicitTotal ? `explicit:${v.total ?? 'missing'}` : 'auto-or-default'}|${unlocks}|${ctechs}`;
}

export function serializeQueueKey(query: FormationQueueQuery): string {
  if (query.kind === 'default') return 'default';
  if (query.kind === 'invalid') return `invalid:${query.reason}`;
  return `q:${formatQueueParam(query.rows)}`;
}

export function buildDisplayedFormationShareParams(input: {
  readonly activeCiv?: { readonly en: string };
  readonly activeRoute?: Pick<CivFormationRoute, 'age' | 'id'> | null;
  readonly canonicalPick: string;
  readonly displayedBundle: ProjectedFormationBundle | null;
  readonly steadyQuery?: FormationSteadyQuery;
}): FormationsSearchParams {
  const { activeCiv, activeRoute, canonicalPick, displayedBundle, steadyQuery } = input;
  if (!activeCiv || !activeRoute || !displayedBundle) return {};
  const prod = displayedBundle.batch.production;
  const activeQueue = prod.steady?.ok && prod.steady.mode === 'bldg' ? prod.activeQueue : prod.isCustomQueue ? prod.activeQueue : undefined;
  return buildFormationShareParams({
    civEn: activeCiv.en,
    age: activeRoute.age,
    routeId: activeRoute.id,
    canonicalPick,
    evaluation: displayedBundle.batch.evaluation,
    activeQueue,
    defaultQueue: displayedBundle.batch.production.defaultQueue,
    queueInvalid: Boolean(displayedBundle.batch.production.queueError),
    ...(steadyQuery ? { steadyQuery } : {}),
  });
}

export function buildFormationShareParams(input: {
  readonly civEn: string;
  readonly age: 2 | 3 | 4;
  readonly routeId: string;
  readonly canonicalPick: string;
  readonly evaluation?: FormationBatchEvaluation;
  readonly activeQueue?: readonly FormationQueueRowSpec[];
  readonly defaultQueue?: readonly FormationQueueRowSpec[];
  readonly queueInvalid?: boolean;
  readonly steadyQuery?: FormationSteadyQuery;
}): FormationsSearchParams {
  return {
    civ: input.civEn,
    age: input.age,
    route: input.routeId,
    ...(input.canonicalPick ? { pick: input.canonicalPick } : {}),
    ...(input.evaluation && !input.evaluation.linkError ? evaluationToBatchSearchParams(input.evaluation, { fullShare: true }) : {}),
    ...(!input.queueInvalid && input.activeQueue?.length ? queueToSearchParams(input.activeQueue, input.defaultQueue, { force: input.steadyQuery?.kind === 'valid' && input.steadyQuery.values.mode === 'bldg' }) : {}),
    ...(input.steadyQuery && input.evaluation?.age === 4 ? steadyToSearchParams(input.steadyQuery) : {}),
  };
}
