import { useCallback, useRef, useState } from 'react';
import type { FormationBatchEvaluation } from '../../../domain/civFormations';
import {
  allocateFormationBatchBaseline,
  FORMATION_BATCH_DEFAULT_TOTAL,
  FORMATION_BATCH_MAX_TOTAL,
} from '../../../domain/formationBatchAlloc';
import {
  buildFormationsSearch,
  buildProductionTargetHref,
  type FormationQueueRowSpec,
  type FormationRosterPair,
  type FormationsSearchParams,
} from '../../../domain/formationRoute';
import {
  batchToSearchParams,
  enemyToSearchParams,
  queueToSearchParams,
  selectionToSearchParams,
} from './formationQueryParams';
import type { ProjectedFormationBundle } from './formationsLoader';
import type { NavigateReturnOptions } from './useFormationsReturn';

export interface PreAdoptBatchSnapshot {
  readonly scopeKey: string;
  readonly n: number;
  readonly locks?: readonly FormationRosterPair[];
  readonly unlockTechIds?: readonly number[];
  readonly costTechIds?: readonly number[];
  readonly queue?: readonly FormationQueueRowSpec[];
}

export interface LocalDraftError {
  readonly message: string;
  readonly suggestedValue?: number;
}

const POSITIVE_INT_RE = /^[1-9]\d*$/;

interface UseFormationsBatchControlsOptions {
  readonly search: string;
  readonly displayedBundle: ProjectedFormationBundle | null;
  readonly currentBaseParams: () => FormationsSearchParams;
  readonly navigateRouteParams: (params: FormationsSearchParams, replace?: boolean, state?: unknown, options?: { skipReplaceAnchor?: boolean }) => void;
  readonly navigateWithReturnSnapshot: (to: string, opts: NavigateReturnOptions) => void;
}

function currentBatchParams(evaluation: FormationBatchEvaluation, overrides: Partial<{ total: number; locks: readonly FormationRosterPair[]; unlockTechIds: readonly number[]; costTechIds: readonly number[] }> = {}) {
  return batchToSearchParams({
    total: overrides.total ?? evaluation.total,
    locks: overrides.locks ?? evaluation.activeLocks,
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
  const preAdoptSnapshotRef = useRef<PreAdoptBatchSnapshot | null>(null);
  const clearPreAdoptSnapshot = useCallback(() => {
    preAdoptSnapshotRef.current = null;
  }, []);
  const [batchAnnouncement, setBatchAnnouncement] = useState('');
  const [modalState, setModalState] = useState<{ key: string; open: boolean }>({ key: '', open: false });
  const productionModalOpen = modalState.key === search && modalState.open;
  const setProductionModalOpen = useCallback((open: boolean) => setModalState({ key: search, open }), [search]);
  const [totalDraftState, setTotalDraftState] = useState<{ search: string; value: string } | null>(null);

  const evaluation = displayedBundle?.batch?.evaluation ?? null;
  const totalDraft = totalDraftState && totalDraftState.search === search ? totalDraftState.value : String(evaluation?.total ?? FORMATION_BATCH_DEFAULT_TOTAL);

  let totalDraftError: LocalDraftError | null = null;
  if (totalDraftState && totalDraftState.search === search && evaluation) {
    const trimmed = totalDraftState.value.trim();
    if (!POSITIVE_INT_RE.test(trimmed)) {
      totalDraftError = {
        message: `总兵量须为 ${evaluation.minTotal}–${FORMATION_BATCH_MAX_TOTAL} 的整数。`,
        suggestedValue: Math.max(evaluation.minTotal, Math.min(FORMATION_BATCH_MAX_TOTAL, FORMATION_BATCH_DEFAULT_TOTAL)),
      };
    } else {
      const parsed = Number(trimmed);
      if (!Number.isSafeInteger(parsed) || parsed < evaluation.minTotal || parsed > FORMATION_BATCH_MAX_TOTAL) {
        const probe = allocateFormationBatchBaseline(evaluation.constraints, parsed);
        totalDraftError = {
          message: !probe.ok ? probe.message : `总兵量须为 ${evaluation.minTotal}–${FORMATION_BATCH_MAX_TOTAL} 的整数。`,
          suggestedValue: !probe.ok ? probe.suggestedTotal : evaluation.minTotal,
        };
      }
    }
  }
  const hasLocalDraftError = Boolean(totalDraftError);

  const buildUpstreamParams = useCallback((): FormationsSearchParams => {
    const rawBase = currentBaseParams();
    const curSearch = new URLSearchParams(search);
    const base: FormationsSearchParams = !curSearch.has('age') && curSearch.has('route') ? { ...rawBase, age: undefined } : rawBase;
    const dir = displayedBundle?.directed;
    if (!dir) return base;
    return {
      ...base,
      ...(!dir.enemyError ? enemyToSearchParams(dir.enemy) : {}),
      ...(!dir.adjustmentError
        ? selectionToSearchParams({
            tight: dir.tightActive,
            act: dir.adopted ? dir.match?.proposal?.proposedUnits : undefined,
            field: dir.fieldDropActive,
            hold: dir.holdActive ? dir.baseUnits : undefined,
            tech: dir.activeTechIds.length ? dir.activeTechIds : undefined,
          })
        : {}),
    };
  }, [currentBaseParams, displayedBundle, search]);

  const currentQueueParams = useCallback((): Partial<FormationsSearchParams> => {
    const prod = displayedBundle?.batch?.production;
    if (!prod || prod.queueError || !prod.isCustomQueue) return {};
    return queueToSearchParams(prod.activeQueue, prod.defaultQueue);
  }, [displayedBundle]);

  const commitTotal = useCallback(
    (nextTotal: number) => {
      if (!evaluation) return;
      setTotalDraftState(null);
      navigateRouteParams({
        ...buildUpstreamParams(),
        ...currentBatchParams(evaluation, { total: nextTotal }),
        ...currentQueueParams(),
      });
    },
    [buildUpstreamParams, currentBatchParams, currentQueueParams, evaluation, navigateRouteParams],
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

  const handleApplySquadLock = useCallback(
    (unitId: number, lockedQty: number, unitZh: string, restoreFromFieldDrop = false) => {
      if (!evaluation) return;
      const upstream = buildUpstreamParams();
      if (restoreFromFieldDrop) delete (upstream as Record<string, unknown>).field;
      const nextLocks = [...evaluation.activeLocks.filter((lock) => lock.uid !== unitId), { uid: unitId, qty: lockedQty }];
      setTotalDraftState(null);
      setBatchAnnouncement(restoreFromFieldDrop ? `已恢复${unitZh}并锁定 ${lockedQty} 名` : `已锁定${unitZh} ${lockedQty} 名`);
      navigateRouteParams({
        ...upstream,
        ...currentBatchParams(evaluation, { locks: nextLocks }),
        ...(restoreFromFieldDrop ? {} : currentQueueParams()),
      });
    },
    [buildUpstreamParams, currentQueueParams, evaluation, navigateRouteParams],
  );

  const handleUnlockSquad = useCallback(
    (unitId: number, unitZh: string) => {
      if (!evaluation) return;
      const nextLocks = evaluation.activeLocks.filter((lock) => lock.uid !== unitId);
      setTotalDraftState(null);
      setBatchAnnouncement(`已取消锁定${unitZh}`);
      navigateRouteParams({
        ...buildUpstreamParams(),
        ...currentBatchParams(evaluation, { locks: nextLocks }),
        ...currentQueueParams(),
      });
    },
    [buildUpstreamParams, currentQueueParams, evaluation, navigateRouteParams],
  );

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
      if (!displayedBundle?.batch || !evaluation) return;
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
    preAdoptSnapshotRef,
    clearPreAdoptSnapshot,
    batchAnnouncement,
    setBatchAnnouncement,
    productionModalOpen,
    setProductionModalOpen,
    totalDraft,
    totalDraftError,
    hasLocalDraftError,
    clearTotalDraft,
    handleTotalInputChange,
    handleStepTotal,
    handleApplySquadLock,
    handleUnlockSquad,
    handleToggleUnlockTech,
    handleToggleCostTech,
    handleResetBadBatchLink,
    handleResetTotalTo,
    handleConfirmProduction,
  };
}
