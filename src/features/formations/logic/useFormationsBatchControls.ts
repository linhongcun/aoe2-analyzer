import { useCallback, useState } from 'react';
import type { FormationBatchEvaluation } from '../../../domain/civFormations';
import { FORMATION_AGE_DEFAULT_POP, FORMATION_BATCH_MAX_TOTAL } from '../../../domain/formationBatchAlloc';
import { buildFormationsSearch, buildProductionTargetHref, type FormationQueueRowSpec, type FormationsSearchParams } from '../../../domain/formationRoute';
import { batchToSearchParams, queueToSearchParams } from './formationQueryParams';
import type { ProjectedFormationBundle } from './formationsLoader';
import type { NavigateReturnOptions } from './useFormationsReturn';
import { useScopedAnnouncement } from './useScopedAnnouncement';

export interface LocalDraftError {
  readonly message: string;
  readonly restoreTotal: number;
  readonly requiresCommit: boolean;
}

const POSITIVE_INT_RE = /^[1-9]\d*$/;

interface UseFormationsBatchControlsOptions {
  readonly search: string;
  readonly activeBundle: ProjectedFormationBundle | null;
  readonly displayedBundle: ProjectedFormationBundle | null;
  readonly projectionPending: boolean;
  readonly announcementSuppressed: boolean;
  readonly onAnnounce: () => void;
  readonly onClearAnnouncement: () => void;
  readonly currentBaseParams: () => FormationsSearchParams;
  readonly navigateRouteParams: (params: FormationsSearchParams, replace?: boolean, state?: unknown) => void;
  readonly navigateWithReturnSnapshot: (to: string, opts: NavigateReturnOptions) => void;
}

const currentBatchParams = (
  ev: FormationBatchEvaluation,
  overrides: Partial<{ total: number; unlockTechIds: readonly number[]; costTechIds: readonly number[] }> = {},
) =>
  batchToSearchParams({
    total: overrides.total ?? ev.total,
    age: ev.age,
    unlockTechIds: overrides.unlockTechIds ?? ev.activePaidUnlockIds,
    costTechIds: overrides.costTechIds ?? ev.activeCostTechIds,
  });

const toggleId = (ids: readonly number[], id: number) =>
  ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id].sort((a, b) => a - b);

export function useFormationsBatchControls({
  search,
  activeBundle,
  displayedBundle,
  projectionPending,
  announcementSuppressed,
  onAnnounce,
  onClearAnnouncement,
  currentBaseParams,
  navigateRouteParams,
  navigateWithReturnSnapshot,
}: UseFormationsBatchControlsOptions) {
  const { activePayload: activeBatchText, announce: announceBatchText, clear: clearBatchAnnouncement } = useScopedAnnouncement<string>(search);
  const batchAnnouncement = !announcementSuppressed && activeBatchText && activeBundle && !projectionPending ? activeBatchText : '';
  const [modalState, setModalState] = useState({ key: '', open: false });
  const productionModalOpen = modalState.key === search && modalState.open;
  const setProductionModalOpen = useCallback((open: boolean) => setModalState({ key: search, open }), [search]);
  const [totalDraftState, setTotalDraftState] = useState<{ search: string; value: string } | null>(null);
  const [liftNoticeState, setLiftNoticeState] = useState<{ search: string; text: string } | null>(null);
  const [resetFocusRequest, setResetFocusRequest] = useState<{ token: number; scope: string; total: number } | null>(null);

  const evaluation = displayedBundle?.batch.evaluation ?? null;
  const totalDraft = totalDraftState && totalDraftState.search === search ? totalDraftState.value : String(evaluation?.total ?? FORMATION_AGE_DEFAULT_POP[4]);
  const minTotalLiftNotice = liftNoticeState && liftNoticeState.search === search ? liftNoticeState.text : null;

  const hasValidTotal = Boolean(
    evaluation &&
      !evaluation.inPlaceError &&
      evaluation.allocation.ok &&
      evaluation.total >= evaluation.minTotal &&
      evaluation.total <= FORMATION_BATCH_MAX_TOTAL,
  );

  let totalDraftError: LocalDraftError | null = null;
  if (totalDraftState && totalDraftState.search === search && evaluation) {
    const trimmed = totalDraftState.value.trim();
    const parsed = POSITIVE_INT_RE.test(trimmed) ? Number(trimmed) : NaN;
    if (!Number.isSafeInteger(parsed) || parsed < evaluation.minTotal || parsed > FORMATION_BATCH_MAX_TOTAL) {
      totalDraftError = hasValidTotal
        ? {
            message: `请输入 ${evaluation.minTotal} 至 ${FORMATION_BATCH_MAX_TOTAL} 的整数人口。仍按 ${evaluation.total} 人口计算。`,
            restoreTotal: evaluation.total,
            requiresCommit: false,
          }
        : {
            message: `请输入 ${evaluation.minTotal} 至 ${FORMATION_BATCH_MAX_TOTAL} 的整数人口。`,
            restoreTotal: evaluation.inPlaceError?.suggestedTotal ?? evaluation.minTotal,
            requiresCommit: true,
          };
    }
  }

  const recordBudgetNotice = useCallback((nextSearch: string, text: string) => {
    setLiftNoticeState({ search: nextSearch, text });
  }, []);
  const recordMinTotalLift = useCallback((nextSearch: string, minTotal: number, nextN: number) => {
    recordBudgetNotice(nextSearch, `新搭配至少需要 ${minTotal} 人口，已按 ${nextN} 人口显示。`);
  }, [recordBudgetNotice]);
  const clearMinTotalLift = useCallback(() => setLiftNoticeState(null), []);
  const clearTotalDraft = useCallback(() => setTotalDraftState(null), []);

  const buildUpstreamParams = useCallback((): FormationsSearchParams => {
    const rawBase = currentBaseParams();
    const cur = new URLSearchParams(search);
    return !cur.has('age') && cur.has('route') ? { ...rawBase, age: undefined } : rawBase;
  }, [currentBaseParams, search]);

  const currentQueueParams = useCallback((): Partial<FormationsSearchParams> => {
    const prod = displayedBundle?.batch.production;
    return !prod || prod.queueError || !prod.isCustomQueue ? {} : queueToSearchParams(prod.activeQueue, prod.defaultQueue);
  }, [displayedBundle]);

  const commitTotal = useCallback(
    (nextTotal: number) => {
      if (!evaluation || evaluation.linkError) return;
      clearBatchAnnouncement();
      onClearAnnouncement();
      setTotalDraftState(null);
      setLiftNoticeState(null);
      setResetFocusRequest(null);
      navigateRouteParams({ ...buildUpstreamParams(), ...currentBatchParams(evaluation, { total: nextTotal }), ...currentQueueParams() });
    },
    [buildUpstreamParams, clearBatchAnnouncement, currentQueueParams, evaluation, navigateRouteParams, onClearAnnouncement],
  );

  const handleTotalInputChange = useCallback(
    (raw: string) => {
      if (!evaluation || evaluation.linkError) return;
      setResetFocusRequest(null);
      setTotalDraftState({ search, value: raw });
      const trimmed = raw.trim();
      if (!POSITIVE_INT_RE.test(trimmed)) return;
      const parsed = Number(trimmed);
      if (Number.isSafeInteger(parsed) && parsed >= evaluation.minTotal && parsed <= FORMATION_BATCH_MAX_TOTAL) commitTotal(parsed);
    },
    [commitTotal, evaluation, search],
  );

  const handleStepTotal = useCallback(
    (delta: number) => {
      if (!evaluation || evaluation.linkError) return;
      const next = Math.max(evaluation.minTotal, Math.min(FORMATION_BATCH_MAX_TOTAL, evaluation.total + delta));
      if (next !== evaluation.total || totalDraftError) commitTotal(next);
    },
    [commitTotal, evaluation, totalDraftError],
  );

  const handleRestoreValidTotal = useCallback(() => {
    setTotalDraftState(null);
  }, []);

  const handleToggleUnlockTech = useCallback(
    (techId: number, zh: string) => {
      if (!evaluation || evaluation.linkError) return;
      const has = evaluation.activePaidUnlockIds.includes(techId);
      const nextParams = { ...buildUpstreamParams(), ...currentBatchParams(evaluation, { unlockTechIds: toggleId(evaluation.activePaidUnlockIds, techId) }), ...currentQueueParams() };
      announceBatchText(buildFormationsSearch(nextParams), has ? `已取消假设研究${zh}` : `已假设研究${zh}`);
      onAnnounce();
      navigateRouteParams(nextParams);
    },
    [announceBatchText, buildUpstreamParams, currentQueueParams, evaluation, navigateRouteParams, onAnnounce],
  );

  const handleToggleCostTech = useCallback(
    (techId: number, zh: string) => {
      if (!evaluation || evaluation.linkError) return;
      const has = evaluation.activeCostTechIds.includes(techId);
      const nextParams = { ...buildUpstreamParams(), ...currentBatchParams(evaluation, { costTechIds: toggleId(evaluation.activeCostTechIds, techId) }), ...currentQueueParams() };
      announceBatchText(buildFormationsSearch(nextParams), has ? `已取消${zh}` : `已计入${zh}`);
      onAnnounce();
      navigateRouteParams(nextParams);
    },
    [announceBatchText, buildUpstreamParams, currentQueueParams, evaluation, navigateRouteParams, onAnnounce],
  );

  const handleResetBadBatchLink = useCallback(() => {
    setTotalDraftState(null);
    setLiftNoticeState(null);
    const nextAge = evaluation?.age ?? 4;
    const nextTotal = FORMATION_AGE_DEFAULT_POP[nextAge];
    const nextParams = { ...buildUpstreamParams() };
    setResetFocusRequest((prev) => ({ token: (prev?.token ?? 0) + 1, scope: `${evaluation?.civ ?? ''}|${nextAge}`, total: nextTotal }));
    announceBatchText(buildFormationsSearch(nextParams), `已重设为 ${nextTotal} 人口。`);
    onAnnounce();
    navigateRouteParams(nextParams);
  }, [announceBatchText, buildUpstreamParams, evaluation?.age, evaluation?.civ, navigateRouteParams, onAnnounce]);

  const consumeResetFocus = useCallback(() => setResetFocusRequest(null), []);

  const handleConfirmProduction = useCallback(
    (rows: readonly FormationQueueRowSpec[]) => {
      if (!displayedBundle || !evaluation) return;
      const prod = displayedBundle.batch.production;
      const nextQueue = queueToSearchParams(rows, prod.defaultQueue);
      const queueChanged = Boolean(prod.queueError) || nextQueue.queue !== currentQueueParams().queue;
      const replaceSearch = queueChanged ? buildFormationsSearch({ ...buildUpstreamParams(), ...currentBatchParams(evaluation), ...nextQueue }) : undefined;
      const targetHref = buildProductionTargetHref(evaluation.civ, evaluation.age, prod.techIds, rows);
      setProductionModalOpen(false);
      navigateWithReturnSnapshot(targetHref, { civ: evaluation.civ, routeId: displayedBundle.view.route.id, domId: 'fm-production-confirm', ...(replaceSearch ? { replaceSearch } : {}) });
    },
    [buildUpstreamParams, currentQueueParams, displayedBundle, evaluation, navigateWithReturnSnapshot, setProductionModalOpen],
  );

  return {
    batchAnnouncement,
    clearBatchAnnouncement,
    productionModalOpen,
    setProductionModalOpen,
    totalDraft,
    totalDraftError,
    hasLocalDraftError: Boolean(totalDraftError),
    minTotalLiftNotice,
    recordMinTotalLift,
    recordBudgetNotice,
    clearMinTotalLift,
    clearTotalDraft,
    handleTotalInputChange,
    handleStepTotal,
    handleRestoreValidTotal,
    handleToggleUnlockTech,
    handleToggleCostTech,
    handleResetBadBatchLink,
    resetFocusRequest,
    consumeResetFocus,
    handleResetTotalTo: commitTotal,
    handleConfirmProduction,
  };
}
