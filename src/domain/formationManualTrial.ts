/** 帝王时代独立单批试算投影（issue 2621）；与上方稳态主区彻底解耦，不污染主区编队与时长。 */
import type { FormationBatchRole, FormationCatalog } from './civFormations';
import {
  evaluateFormationBatch,
  type FormationBatchEvaluation,
} from './formationBatch';
import { FORMATION_BATCH_MAX_TOTAL } from './formationBatchAlloc';
import type { FormationTrialPopQuery } from './formationBatchRoute';
import { buildBatchTrainTotalAction } from './formationBatchTrainTotal';
import type { BatchDuelAction, BatchTrainTotalAction } from './formationBatchActions';

export type FormationManualTrialStatus = 'ready' | 'invalid-pop' | 'unlock-required';

export interface FormationManualTrialProjection {
  readonly status: FormationManualTrialStatus;
  readonly trialQuery: Exclude<FormationTrialPopQuery, { readonly kind: 'absent' }>;
  readonly activeTotal: number | null;
  readonly minTotal: number;
  readonly maxTotal: number;
  readonly errorMessage: string | null;
  readonly evaluation: FormationBatchEvaluation | null;
  readonly trainTotal: BatchTrainTotalAction | null;
  readonly duel: BatchDuelAction | null;
}

export function buildFormationManualTrialProjection({
  civ,
  effectiveUnitIds,
  catalog,
  mainEvaluation,
  trialPopQuery,
  batchRoleOverrides,
  buildDuelAction,
}: {
  readonly civ: string;
  readonly effectiveUnitIds: readonly number[];
  readonly catalog: FormationCatalog;
  readonly mainEvaluation: FormationBatchEvaluation;
  readonly trialPopQuery: Exclude<FormationTrialPopQuery, { readonly kind: 'absent' }>;
  readonly batchRoleOverrides?: Readonly<Record<string, FormationBatchRole>>;
  readonly buildDuelAction: (
    batch: FormationBatchEvaluation,
    catalog: FormationCatalog,
    steadyBlockReason?: string | null,
    isManualBatch?: boolean,
  ) => BatchDuelAction;
}): FormationManualTrialProjection {
  const minTotal = mainEvaluation.minTotal;
  const maxTotal = FORMATION_BATCH_MAX_TOTAL;

  if (mainEvaluation.pricingStatus === 'unlock-required') {
    return {
      status: 'unlock-required',
      trialQuery: trialPopQuery,
      activeTotal: trialPopQuery.kind === 'valid' ? trialPopQuery.total : null,
      minTotal,
      maxTotal,
      errorMessage: null,
      evaluation: null,
      trainTotal: null,
      duel: null,
    };
  }

  if (trialPopQuery.kind === 'invalid' || trialPopQuery.total < minTotal) {
    return {
      status: 'invalid-pop',
      trialQuery: trialPopQuery,
      activeTotal: null,
      minTotal,
      maxTotal,
      errorMessage: `请输入 ${minTotal} 至 ${maxTotal} 的整数人口。`,
      evaluation: null,
      trainTotal: null,
      duel: null,
    };
  }

  const stc = civ === 'Saxons' && mainEvaluation.saxonTcCastles ? mainEvaluation.saxonTcCastles : undefined;
  const trialEval = evaluateFormationBatch({
    civ,
    age: 4,
    effectiveOurUnits: effectiveUnitIds,
    catalog,
    batchQuery: {
      kind: 'valid',
      values: {
        hasExplicitTotal: true,
        total: trialPopQuery.total,
        ...(mainEvaluation.activePaidUnlockIds.length
          ? { unlockTechIds: mainEvaluation.activePaidUnlockIds }
          : {}),
        ...(mainEvaluation.activeCostTechIds.length
          ? { costTechIds: mainEvaluation.activeCostTechIds }
          : {}),
        ...(stc ? { saxonTcCastles: stc } : {}),
      },
    },
    batchRoleOverrides,
  });

  if (trialEval.linkError || trialEval.inPlaceError || !trialEval.rows) {
    return {
      status: 'invalid-pop',
      trialQuery: trialPopQuery,
      activeTotal: null,
      minTotal: trialEval.minTotal,
      maxTotal,
      errorMessage: `请输入 ${trialEval.minTotal} 至 ${maxTotal} 的整数人口。`,
      evaluation: null,
      trainTotal: null,
      duel: null,
    };
  }

  return {
    status: 'ready',
    trialQuery: trialPopQuery,
    activeTotal: trialPopQuery.total,
    minTotal: trialEval.minTotal,
    maxTotal,
    errorMessage: null,
    evaluation: trialEval,
    trainTotal: buildBatchTrainTotalAction(trialEval, null),
    duel: buildDuelAction(trialEval, catalog, null, true),
  };
}
