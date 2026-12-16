import type { CivFormationRoute, DirectedActionSelection, FormationBatchEvaluation } from '../../../domain/civFormations';
import { FORMATION_BATCH_DEFAULT_SHIFT, FORMATION_BATCH_DEFAULT_TOTAL, type FormationGoldTierId } from '../../../domain/formationBatchAlloc';
import type { EnemyIntel } from '../../../domain/formationEnemyCatalog';
import {
  formatQueueParam,
  formatRosterParam,
  type FormationActionQuery,
  type FormationBatchQuery,
  type FormationEnemyQuery,
  type FormationQueueQuery,
  type FormationQueueRowSpec,
  type FormationRosterPair,
  type FormationsSearchParams,
} from '../../../domain/formationRoute';
import type { ProjectedFormationBundle } from './formationsLoader';

export const DEFAULT_BATCH_SERIALIZED_KEY = `v:${FORMATION_BATCH_DEFAULT_TOTAL}|${FORMATION_BATCH_DEFAULT_SHIFT}|base||||`;

export function enemyToSearchParams(enemy: EnemyIntel): Partial<FormationsSearchParams> {
  if (enemy.mode === 'none') return {};
  if (enemy.mode === 'kind') {
    return {
      kind: enemy.kind,
      ...(enemy.wing ? { wing: enemy.wing } : {}),
      ...(enemy.exampleActive && !enemy.wing ? { eg: '1' as const } : {}),
    };
  }
  const enemyIds = enemy.partnerMode === 'known' && enemy.partnerUnitId !== undefined ? `${enemy.mainUnitId}.${enemy.partnerUnitId}` : String(enemy.mainUnitId);
  return {
    ec: enemy.civ,
    ea: enemy.age,
    enemy: enemyIds,
    partner: enemy.partnerMode,
    ...(enemy.partnerMode === 'unknown' && enemy.testSeenOnly ? { seen: '1' as const } : {}),
  };
}

export function selectionToSearchParams(selection: DirectedActionSelection): Partial<FormationsSearchParams> {
  return {
    ...(selection.tight ? { tight: '1' as const } : {}),
    ...(selection.act?.length ? { act: selection.act.join('.') } : {}),
    ...(selection.field ? { field: '1' as const } : {}),
    ...(selection.hold?.length ? { hold: selection.hold.join('.') } : {}),
    ...(selection.tech?.length ? { tech: selection.tech.join('.') } : {}),
  };
}

export interface BatchSearchInput {
  readonly total: number;
  readonly shift: number;
  readonly tier: FormationGoldTierId;
  readonly roster?: readonly FormationRosterPair[];
  readonly locks?: readonly FormationRosterPair[];
  readonly unlockTechIds?: readonly number[];
  readonly costTechIds?: readonly number[];
}

export function batchToSearchParams(input: BatchSearchInput, options: { readonly fullShare?: boolean } = {}): Partial<FormationsSearchParams> {
  const full = options.fullShare === true;
  const out: Partial<FormationsSearchParams> = {};
  const includeN = full || input.total !== FORMATION_BATCH_DEFAULT_TOTAL;
  const includeK = full || input.shift !== FORMATION_BATCH_DEFAULT_SHIFT;
  const includeTier = full || input.tier !== 'base';
  const includeRoster = Boolean(input.roster?.length && (full || input.tier !== 'base'));

  return {
    ...out,
    ...(includeN ? { n: input.total } : {}),
    ...(includeK ? { k: input.shift } : {}),
    ...(includeTier ? { tier: input.tier } : {}),
    ...(includeRoster && input.roster ? { roster: formatRosterParam(input.roster) } : {}),
    ...(input.locks?.length ? { lock: formatRosterParam(input.locks) } : {}),
    ...(input.unlockTechIds?.length ? { unlock: [...input.unlockTechIds].sort((a, b) => a - b).join('.') } : {}),
    ...(input.costTechIds?.length ? { ctech: [...input.costTechIds].sort((a, b) => a - b).join('.') } : {}),
  };
}

export function evaluationToBatchSearchParams(
  evaluation: FormationBatchEvaluation,
  options: { readonly fullShare?: boolean } = {},
): Partial<FormationsSearchParams> {
  const roster = evaluation.activeTier ? evaluation.activeTier.rows.map((r) => ({ uid: r.unitId, qty: r.qty })) : undefined;
  return batchToSearchParams(
    {
      total: evaluation.total,
      shift: evaluation.shift,
      tier: evaluation.selectedTierId,
      roster,
      locks: evaluation.activeLocks,
      unlockTechIds: evaluation.activePaidUnlockIds,
      costTechIds: evaluation.activeCostTechIds,
    },
    options,
  );
}

export function queueToSearchParams(
  rows: readonly FormationQueueRowSpec[] | undefined,
  defaultRows?: readonly FormationQueueRowSpec[],
): Partial<FormationsSearchParams> {
  if (!rows?.length) return {};
  if (
    defaultRows &&
    defaultRows.length === rows.length &&
    rows.every((r, idx) => r.unit === defaultRows[idx]?.unit && r.building === defaultRows[idx]?.building && r.count === defaultRows[idx]?.count)
  ) {
    return {};
  }
  return { queue: formatQueueParam(rows) };
}

export function serializeEnemyKey(query: FormationEnemyQuery): string {
  if (query.kind === 'none') return 'none';
  if (query.kind === 'invalid') return `invalid:${query.reason}`;
  const intel = query.intel;
  if (intel.mode === 'kind') return `k:${intel.kind}:${intel.wing ?? ''}:${intel.exampleActive ? 1 : 0}`;
  return `s:${intel.civ}:${intel.age}:${intel.mainUnitId}:${intel.partnerMode}:${intel.partnerUnitId ?? ''}:${intel.testSeenOnly ? 1 : 0}`;
}

export function serializeActionKey(query: FormationActionQuery): string {
  if (query.kind === 'invalid') return `invalid:${query.reason}`;
  const v = query.values;
  return `${v.tight ? 1 : 0}|${v.act?.join('.') ?? ''}|${v.field ? 1 : 0}|${v.hold?.join('.') ?? ''}|${v.tech?.join('.') ?? ''}`;
}

export function serializeBatchKey(query: FormationBatchQuery): string {
  if (query.kind === 'invalid') return `invalid:${query.reason}`;
  const v = query.values;
  const roster = v.roster?.map((p) => `${p.uid}:${p.qty}`).join(',') ?? '';
  const locks = v.locks?.map((p) => `${p.uid}:${p.qty}`).join(',') ?? '';
  const unlocks = v.unlockTechIds?.join('.') ?? '';
  const ctechs = v.costTechIds?.join('.') ?? '';
  return `v:${v.total}|${v.shift}|${v.tier}|${roster}|${locks}|${unlocks}|${ctechs}`;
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
  readonly actionSelection: DirectedActionSelection;
}): FormationsSearchParams {
  const { activeCiv, activeRoute, canonicalPick, displayedBundle, actionSelection } = input;
  if (!activeCiv || !activeRoute || !displayedBundle) return {};
  const dir = displayedBundle.directed;
  return buildFormationShareParams({
    civEn: activeCiv.en,
    age: activeRoute.age,
    routeId: activeRoute.id,
    canonicalPick,
    enemy: dir.enemy,
    selection: {
      tight: dir.tightActive,
      act: dir.adopted ? dir.match?.proposal?.proposedUnits : undefined,
      field: dir.fieldDropActive,
      hold: dir.holdActive ? actionSelection.hold : undefined,
      tech: dir.activeTechIds.length ? dir.activeTechIds : undefined,
    },
    evaluation: displayedBundle.batch?.evaluation,
    activeQueue: displayedBundle.batch?.production.isCustomQueue ? displayedBundle.batch.production.activeQueue : undefined,
    defaultQueue: displayedBundle.batch?.production.defaultQueue,
    queueInvalid: Boolean(displayedBundle.batch?.production.queueError),
  });
}

export function buildFormationShareParams(input: {
  readonly civEn: string;
  readonly age: 2 | 3 | 4;
  readonly routeId: string;
  readonly canonicalPick: string;
  readonly enemy: EnemyIntel;
  readonly selection: DirectedActionSelection;
  readonly evaluation?: FormationBatchEvaluation;
  readonly activeQueue?: readonly FormationQueueRowSpec[];
  readonly defaultQueue?: readonly FormationQueueRowSpec[];
  readonly queueInvalid?: boolean;
}): FormationsSearchParams {
  return {
    civ: input.civEn,
    age: input.age,
    route: input.routeId,
    ...(input.canonicalPick ? { pick: input.canonicalPick } : {}),
    ...enemyToSearchParams(input.enemy),
    ...selectionToSearchParams(input.selection),
    ...(input.evaluation && !input.evaluation.linkError ? evaluationToBatchSearchParams(input.evaluation, { fullShare: true }) : {}),
    ...(!input.queueInvalid && input.activeQueue?.length ? queueToSearchParams(input.activeQueue, input.defaultQueue) : {}),
  };
}
