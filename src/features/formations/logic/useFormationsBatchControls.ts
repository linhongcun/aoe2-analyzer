import { useCallback, useState, type RefObject } from 'react';
import type { FormationBatchEvaluation } from '../../../domain/civFormations';
import {
  FORMATION_BATCH_DEFAULT_TOTAL,
  FORMATION_BATCH_MAX_TOTAL,
} from '../../../domain/formationBatchAlloc';
import {
  buildFormationsSearch,
  buildProductionTargetHref,
  type FormationQueueRowSpec,
  type FormationsSearchParams,
} from '../../../domain/formationRoute';
import { batchToSearchParams, queueToSearchParams } from './formationQueryParams';
import type { ProjectedFormationBundle } from './formationsLoader';
import type { NavigateReturnOptions } from './useFormationsReturn';

export interface LocalDraftError {
  readonly message: string;
  readonly restoreTotal: number;
}

const POSITIVE_INT_RE = /^[1-9]\d*$/;

interface UseFormationsBatchControlsOptions {
  readonly search: string;
  readonly displayedBundle: ProjectedFormationBundle | null;
  readonly currentBaseParams: () => FormationsSearchParams;
  readonly navigateRouteParams: (params: FormationsSearchParams, replace?: boolean, state?: unknown) => void;
  readonly navigateWithReturnSnapshot: (to: string, opts: NavigateReturnOptions) => void;
}

function currentBatchParams(
  evaluation: FormationBatchEvaluation,
  overrides: Partial<{ total: number; unlockTechIds: readonly number[]; costTechIds: readonly number[] }> = {},
) {
  return batchToSearchParams({
    total: overrides.total ?? evaluation.total,
    unlockTechIds: overrides.unlockTechIds ?? evaluation.activePaidUnlockIds,
    costTechIds: overrides.costTechIds ?? evaluation.activeCostTechIds,
  });
}

export function useFormationsBatchControls({
  search,
  displayedBundle,
  currentBaseParams,
  navigateRouteParams,
  navigateWithReturnSnapshot,
}: UseFormationsBatchControlsOptions) {
  const [batchAnnouncement, setBatchAnnouncement] = useState('');
  const [modalState, setModalState] = useState<{ key: string; open: boolean }>({ key: '', open: false });
  const productionModalOpen = modalState.key === search && modalState.open;
  const setProductionModalOpen = useCallback((open: boolean) => setModalState({ key: search, open }), [search]);
  const [totalDraftState, setTotalDraftState] = useState<{ search: string; value: string } | null>(null);
  const [liftNoticeState, setLiftNoticeState] = useState<{ search: string; text: string } | null>(null);

  const evaluation = displayedBundle?.batch.evaluation ?? null;
  const totalDraft = totalDraftState && totalDraftState.search === search ? totalDraftState.value : String(evaluation?.total ?? FORMATION_BATCH_DEFAULT_TOTAL);
  const minTotalLiftNotice = liftNoticeState && liftNoticeState.search === search ? liftNoticeState.text : null;

  let totalDraftError: LocalDraftError | null = null;
  if (totalDraftState && totalDraftState.search === search && evaluation) {
    const trimmed = totalDraftState.value.trim();
    const validInt = POSITIVE_INT_RE.test(trimmed);
    const parsed = validInt ? Number(trimmed) : NaN;
    if (!validInt || !Number.isSafeInteger(parsed) || parsed < evaluation.minTotal || parsed > FORMATION_BATCH_MAX_TOTAL) {
      totalDraftError = {
        message: `请输入 ${evaluation.minTotal} 至 ${FORMATION_BATCH_MAX_TOTAL} 的整数。仍按 ${evaluation.total} 名计算。`,
        restoreTotal: evaluation.total,
      };
    }
  }
  const hasLocalDraftError = Boolean(totalDraftError);

  const recordMinTotalLift = useCallback((nextSearch: string, minTotal: number, nextN: number) => {
    setLiftNoticeState({
      search: nextSearch,
      text: `新搭配至少需要 ${minTotal} 名，已按 ${nextN} 名显示。`,
    });
  }, []);

  const clearMinTotalLift = useCallback(() => setLiftNoticeState(null), []);

  const buildUpstreamParams = useCallback((): FormationsSearchParams => {
    const rawBase = currentBaseParams();
    const curSearch = new URLSearchParams(search);
    return !curSearch.has('age') && curSearch.has('route') ? { ...rawBase, age: undefined } : rawBase;
  }, [currentBaseParams, search]);

  const currentQueueParams = useCallback((): Partial<FormationsSearchParams> => {
    const prod = displayedBundle?.batch.production;
    if (!prod || prod.queueError || !prod.isCustomQueue) return {};
    return queueToSearchParams(prod.activeQueue, prod.defaultQueue);
  }, [displayedBundle]);

  const commitTotal = useCallback(
    (nextTotal: number) => {
      if (!evaluation) return;
      setTotalDraftState(null);
      setLiftNoticeState(null);
      navigateRouteParams({
        ...buildUpstreamParams(),
        ...currentBatchParams(evaluation, { total: nextTotal }),
        ...currentQueueParams(),
      });
    },
    [buildUpstreamParams, currentQueueParams, evaluation, navigateRouteParams],
  );

  const handleTotalInputChange = useCallback(
    (raw: string) => {
      setTotalDraftState({ search, value: raw });
      if (!evaluation) return;
      const trimmed = raw.trim();
      if (!POSITIVE_INT_RE.test(trimmed)) return;
      const parsed = Number(trimmed);
      if (!Number.isSafeInteger(parsed) || parsed < evaluation.minTotal || parsed > FORMATION_BATCH_MAX_TOTAL) return;
      commitTotal(parsed);
    },
    [commitTotal, evaluation, search],
  );

  const handleStepTotal = useCallback(
    (delta: number) => {
      if (!evaluation) return;
      const next = Math.max(evaluation.minTotal, Math.min(FORMATION_BATCH_MAX_TOTAL, evaluation.total + delta));
      if (next === evaluation.total && !totalDraftError) return;
      commitTotal(next);
    },
    [commitTotal, evaluation, totalDraftError],
  );

  const handleRestoreValidTotal = useCallback((inputRef?: RefObject<HTMLInputElement>) => {
    setTotalDraftState(null);
    requestAnimationFrame(() => {
      inputRef?.current?.focus({ preventScroll: true });
    });
  }, []);

  const handleToggleUnlockTech = useCallback(
    (techId: number, zh: string) => {
      if (!evaluation) return;
      const has = evaluation.activePaidUnlockIds.includes(techId);
      const nextUnlocks = has ? evaluation.activePaidUnlockIds.filter((id) => id !== techId) : [...evaluation.activePaidUnlockIds, techId].sort((a, b) => a - b);
      setBatchAnnouncement(has ? `已取消假设研究${zh}` : `已假设研究${zh}`);
      navigateRouteParams({
        ...buildUpstreamParams(),
        ...currentBatchParams(evaluation, { unlockTechIds: nextUnlocks }),
        ...currentQueueParams(),
      });
    },
    [buildUpstreamParams, currentQueueParams, evaluation, navigateRouteParams],
  );

  const handleToggleCostTech = useCallback(
    (techId: number, zh: string) => {
      if (!evaluation) return;
      const has = evaluation.activeCostTechIds.includes(techId);
      const nextCostTechs = has ? evaluation.activeCostTechIds.filter((id) => id !== techId) : [...evaluation.activeCostTechIds, techId].sort((a, b) => a - b);
      setBatchAnnouncement(has ? `已取消${zh}` : `已计入${zh}`);
      navigateRouteParams({
        ...buildUpstreamParams(),
        ...currentBatchParams(evaluation, { costTechIds: nextCostTechs }),
        ...currentQueueParams(),
      });
    },
    [buildUpstreamParams, currentQueueParams, evaluation, navigateRouteParams],
  );

  const handleResetBadBatchLink = useCallback(() => {
    setTotalDraftState(null);
    setLiftNoticeState(null);
    setBatchAnnouncement('已重设为 30 名。');
    navigateRouteParams({ ...buildUpstreamParams() });
  }, [buildUpstreamParams, navigateRouteParams]);

  const handleResetTotalTo = useCallback(
    (target: number) => {
      commitTotal(target);
    },
    [commitTotal],
  );

  const handleConfirmProduction = useCallback(
    (rows: readonly FormationQueueRowSpec[]) => {
      if (!displayedBundle || !evaluation) return;
      const prod = displayedBundle.batch.production;
      const nextQueue = queueToSearchParams(rows, prod.defaultQueue);
      const prevQueue = currentQueueParams();
      const queueChanged = Boolean(prod.queueError) || nextQueue.queue !== prevQueue.queue;
      const replaceSearch = queueChanged
        ? buildFormationsSearch({
            ...buildUpstreamParams(),
            ...currentBatchParams(evaluation),
            ...nextQueue,
          })
        : undefined;
      const targetHref = buildProductionTargetHref(evaluation.civ, evaluation.age, prod.techIds, rows);
      setProductionModalOpen(false);
      navigateWithReturnSnapshot(targetHref, {
        civ: evaluation.civ,
        routeId: displayedBundle.view.route.id,
        domId: 'fm-production-confirm',
        ...(replaceSearch ? { replaceSearch } : {}),
      });
    },
    [buildUpstreamParams, currentQueueParams, displayedBundle, evaluation, navigateWithReturnSnapshot, setProductionModalOpen],
  );

  const clearTotalDraft = useCallback(() => setTotalDraftState(null), []);

  return {
    batchAnnouncement,
    setBatchAnnouncement,
    productionModalOpen,
    setProductionModalOpen,
    totalDraft,
    totalDraftError,
    hasLocalDraftError,
    minTotalLiftNotice,
    recordMinTotalLift,
    clearMinTotalLift,
    clearTotalDraft,
    handleTotalInputChange,
    handleStepTotal,
    handleRestoreValidTotal,
    handleToggleUnlockTech,
    handleToggleCostTech,
    handleResetBadBatchLink,
    handleResetTotalTo,
    handleConfirmProduction,
  };
}
