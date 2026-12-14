import { useCallback, useRef, useState } from 'react';
import type { FormationBatchEvaluation, FormationGoldTierOption } from '../../../domain/civFormations';
import {
  allocateFormationBatchBaseline,
  FORMATION_BATCH_DEFAULT_SHIFT,
  FORMATION_BATCH_DEFAULT_TOTAL,
  FORMATION_BATCH_MAX_TOTAL,
  type FormationBatchRowConstraint,
  type FormationGoldTierId,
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
  readonly k: number;
  readonly tier: FormationGoldTierId;
  readonly roster?: readonly FormationRosterPair[];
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

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function goldForQtys(
  quotedLines: FormationBatchEvaluation['quotedLines'],
  qtys: readonly number[],
): number {
  let gold = 0;
  for (let i = 0; i < quotedLines.length; i += 1) {
    const line = quotedLines[i]!;
    const qty = qtys[i] ?? 0;
    const batches = qty > 0 ? Math.ceil(qty / Math.max(1, line.trainCount)) : 0;
    gold = round3(gold + (line.cost?.Gold ?? 0) * batches);
  }
  return gold;
}

function predictPreservedTier(
  evaluation: FormationBatchEvaluation,
  nextConstraints: readonly FormationBatchRowConstraint[],
  nextTotal: number,
  nextShift: number,
  prevTier: FormationGoldTierOption | null,
): {
  readonly tier: FormationGoldTierId;
  readonly roster?: readonly FormationRosterPair[];
  readonly fellBack: boolean;
} {
  if (!prevTier || prevTier.id === 'base') {
    return { tier: 'base', fellBack: false };
  }
  if (evaluation.pricingStatus !== 'exact') {
    return { tier: 'base', fellBack: true };
  }
  const alloc = allocateFormationBatchBaseline(nextConstraints, nextTotal);
  if (!alloc.ok || alloc.maxShift < 1 || nextShift > alloc.maxShift) {
    return { tier: 'base', fellBack: true };
  }
  const baseQtys = alloc.qtys;
  const baseGold = goldForQtys(evaluation.quotedLines, baseQtys);
  const seen = new Set<string>([baseQtys.join(',')]);
  let best: { qtys: number[]; gold: number; donorUnitId: number; receiverUnitId: number } | null = null;

  for (const donorIdx of alloc.adjustableIndices) {
    if (baseQtys[donorIdx]! - nextShift < nextConstraints[donorIdx]!.minQty) continue;
    for (const receiverIdx of alloc.adjustableIndices) {
      if (receiverIdx === donorIdx) continue;
      const cand = [...baseQtys];
      cand[donorIdx] = cand[donorIdx]! - nextShift;
      cand[receiverIdx] = cand[receiverIdx]! + nextShift;
      const key = cand.join(',');
      if (seen.has(key)) continue;
      seen.add(key);
      const gold = goldForQtys(evaluation.quotedLines, cand);
      if (prevTier.id === 'high' && gold > baseGold && (!best || gold > best.gold)) {
        best = {
          qtys: cand,
          gold,
          donorUnitId: evaluation.unitIds[donorIdx]!,
          receiverUnitId: evaluation.unitIds[receiverIdx]!,
        };
      } else if (prevTier.id === 'low' && gold < baseGold && (!best || gold < best.gold)) {
        best = {
          qtys: cand,
          gold,
          donorUnitId: evaluation.unitIds[donorIdx]!,
          receiverUnitId: evaluation.unitIds[receiverIdx]!,
        };
      }
    }
  }

  if (best && best.donorUnitId === prevTier.donorUnitId && best.receiverUnitId === prevTier.receiverUnitId) {
    return {
      tier: prevTier.id,
      roster: evaluation.unitIds.map((uid, idx) => ({ uid, qty: best!.qtys[idx]! })),
      fellBack: false,
    };
  }
  return { tier: 'base', fellBack: true };
}

interface UseFormationsBatchControlsOptions {
  readonly search: string;
  readonly baseRouteKey: string;
  readonly displayedBundle: ProjectedFormationBundle | null;
  readonly currentBaseParams: () => FormationsSearchParams;
  readonly navigateRouteParams: (params: FormationsSearchParams, replace?: boolean, state?: unknown) => void;
  readonly navigateWithReturnSnapshot: (to: string, opts: NavigateReturnOptions) => void;
}

export function useFormationsBatchControls({
  search,
  baseRouteKey,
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
  const [batchCostState, setBatchCostState] = useState<{ key: string; open: boolean }>({ key: '', open: false });
  const batchCostOpen = batchCostState.key === baseRouteKey && baseRouteKey ? batchCostState.open : false;
  const setBatchCostOpen = useCallback((open: boolean) => setBatchCostState({ key: baseRouteKey, open }), [baseRouteKey]);

  const [modalState, setModalState] = useState<{ key: string; open: boolean }>({ key: '', open: false });
  const productionModalOpen = modalState.key === search && modalState.open;
  const setProductionModalOpen = useCallback((open: boolean) => setModalState({ key: search, open }), [search]);

  const [totalDraftState, setTotalDraftState] = useState<{ search: string; value: string } | null>(null);
  const [shiftDraftState, setShiftDraftState] = useState<{ search: string; value: string } | null>(null);

  const batchProj = displayedBundle?.batch;
  const evaluation = batchProj?.evaluation ?? null;

  const totalDraft = totalDraftState && totalDraftState.search === search ? totalDraftState.value : String(evaluation?.total ?? FORMATION_BATCH_DEFAULT_TOTAL);
  const shiftDraft = shiftDraftState && shiftDraftState.search === search ? shiftDraftState.value : String(evaluation?.shift ?? FORMATION_BATCH_DEFAULT_SHIFT);

  // 计算一类本地草稿错误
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

  let shiftDraftError: LocalDraftError | null = null;
  if (shiftDraftState && shiftDraftState.search === search && evaluation && evaluation.maxShift > 0) {
    const trimmed = shiftDraftState.value.trim();
    const parsed = POSITIVE_INT_RE.test(trimmed) ? Number(trimmed) : Number.NaN;
    if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > evaluation.maxShift) {
      shiftDraftError = {
        message: `可试换 1–${evaluation.maxShift} 名。`,
        suggestedValue: 1,
      };
    }
  }

  const hasLocalDraftError = Boolean(totalDraftError || shiftDraftError);

  const buildUpstreamParams = useCallback((): FormationsSearchParams => {
    const rawBase = currentBaseParams();
    const curSearch = new URLSearchParams(search);
    const base: FormationsSearchParams =
      !curSearch.has('age') && curSearch.has('route') ? { ...rawBase, age: undefined } : rawBase;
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
      const clampedShift = evaluation.shift;
      const predicted = predictPreservedTier(evaluation, evaluation.constraints, nextTotal, clampedShift, evaluation.activeTier);
      if (predicted.fellBack) setBatchAnnouncement('原档已不适用，已回到均衡档。');
      setTotalDraftState(null);
      navigateRouteParams({
        ...buildUpstreamParams(),
        ...batchToSearchParams({
          total: nextTotal,
          shift: clampedShift,
          tier: predicted.tier,
          roster: predicted.roster,
          locks: evaluation.activeLocks,
          unlockTechIds: evaluation.activePaidUnlockIds,
          costTechIds: evaluation.activeCostTechIds,
        }),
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
      const current = totalDraftError ? evaluation.total : evaluation.total;
      const next = Math.max(evaluation.minTotal, Math.min(FORMATION_BATCH_MAX_TOTAL, current + delta));
      if (next === evaluation.total && !totalDraftError) return;
      commitTotal(next);
    },
    [commitTotal, evaluation, totalDraftError],
  );

  const commitShift = useCallback(
    (nextShift: number) => {
      if (!evaluation) return;
      const predicted = predictPreservedTier(evaluation, evaluation.constraints, evaluation.total, nextShift, evaluation.activeTier);
      if (predicted.fellBack) setBatchAnnouncement('原档已不适用，已回到均衡档。');
      setShiftDraftState(null);
      navigateRouteParams({
        ...buildUpstreamParams(),
        ...batchToSearchParams({
          total: evaluation.total,
          shift: nextShift,
          tier: predicted.tier,
          roster: predicted.roster,
          locks: evaluation.activeLocks,
          unlockTechIds: evaluation.activePaidUnlockIds,
          costTechIds: evaluation.activeCostTechIds,
        }),
        ...currentQueueParams(),
      });
    },
    [buildUpstreamParams, currentQueueParams, evaluation, navigateRouteParams],
  );

  const handleShiftInputChange = useCallback(
    (raw: string) => {
      setShiftDraftState({ search, value: raw });
      if (!evaluation || evaluation.maxShift < 1) return;
      const trimmed = raw.trim();
      if (!POSITIVE_INT_RE.test(trimmed)) return;
      const parsed = Number(trimmed);
      if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > evaluation.maxShift) return;
      commitShift(parsed);
    },
    [commitShift, evaluation, search],
  );

  const handleStepShift = useCallback(
    (delta: number) => {
      if (!evaluation || evaluation.maxShift < 1) return;
      const next = Math.max(1, Math.min(evaluation.maxShift, evaluation.shift + delta));
      if (next === evaluation.shift && !shiftDraftError) return;
      commitShift(next);
    },
    [commitShift, evaluation, shiftDraftError],
  );

  const handleSelectTier = useCallback(
    (tierId: FormationGoldTierId) => {
      if (!evaluation) return;
      const target = evaluation.tiers.find((t) => t.id === tierId);
      if (!target) return;
      const roster = target.rows.map((r) => ({ uid: r.unitId, qty: r.qty }));
      setBatchAnnouncement(`已选${target.shortLabel}档，${evaluation.total} 名，${target.total.Gold} 金。`);
      navigateRouteParams({
        ...buildUpstreamParams(),
        ...batchToSearchParams({
          total: evaluation.total,
          shift: evaluation.shift,
          tier: tierId,
          roster: tierId === 'base' ? undefined : roster,
          locks: evaluation.activeLocks,
          unlockTechIds: evaluation.activePaidUnlockIds,
          costTechIds: evaluation.activeCostTechIds,
        }),
        ...currentQueueParams(),
      });
    },
    [buildUpstreamParams, currentQueueParams, evaluation, navigateRouteParams],
  );

  const handleApplySquadLock = useCallback(
    (unitId: number, lockedQty: number, unitZh: string, restoreFromFieldDrop = false) => {
      if (!evaluation) return;
      const upstream = buildUpstreamParams();
      if (restoreFromFieldDrop) delete (upstream as Record<string, unknown>).field;
      const nextLocks = [...evaluation.activeLocks.filter((l) => l.uid !== unitId), { uid: unitId, qty: lockedQty }];
      setTotalDraftState(null);
      setShiftDraftState(null);
      setBatchAnnouncement(restoreFromFieldDrop ? `已恢复${unitZh}并锁定 ${lockedQty} 名` : `已锁定${unitZh} ${lockedQty} 名`);
      navigateRouteParams({
        ...upstream,
        ...batchToSearchParams({
          total: evaluation.total,
          shift: Math.min(evaluation.shift, Math.max(1, evaluation.total - lockedQty - 1)),
          tier: 'base',
          locks: nextLocks,
          unlockTechIds: evaluation.activePaidUnlockIds,
          costTechIds: evaluation.activeCostTechIds,
        }),
        ...(restoreFromFieldDrop ? {} : currentQueueParams()),
      });
    },
    [buildUpstreamParams, currentQueueParams, evaluation, navigateRouteParams],
  );

  const handleUnlockSquad = useCallback(
    (unitId: number, unitZh: string) => {
      if (!evaluation) return;
      const nextLocks = evaluation.activeLocks.filter((l) => l.uid !== unitId);
      setTotalDraftState(null);
      setBatchAnnouncement(`已取消锁定${unitZh}`);
      navigateRouteParams({
        ...buildUpstreamParams(),
        ...batchToSearchParams({
          total: evaluation.total,
          shift: evaluation.shift,
          tier: 'base',
          locks: nextLocks,
          unlockTechIds: evaluation.activePaidUnlockIds,
          costTechIds: evaluation.activeCostTechIds,
        }),
        ...currentQueueParams(),
      });
    },
    [buildUpstreamParams, currentQueueParams, evaluation, navigateRouteParams],
  );

  const handleToggleUnlockTech = useCallback(
    (techId: number, zh: string) => {
      if (!evaluation) return;
      const has = evaluation.activePaidUnlockIds.includes(techId);
      const nextUnlocks = has
        ? evaluation.activePaidUnlockIds.filter((id) => id !== techId)
        : [...evaluation.activePaidUnlockIds, techId].sort((a, b) => a - b);
      setBatchAnnouncement(has ? `已取消假设研究${zh}` : `已假设研究${zh}`);
      navigateRouteParams({
        ...buildUpstreamParams(),
        ...batchToSearchParams({
          total: evaluation.total,
          shift: evaluation.shift,
          tier: 'base',
          locks: evaluation.activeLocks,
          unlockTechIds: nextUnlocks,
          costTechIds: evaluation.activeCostTechIds,
        }),
        ...currentQueueParams(),
      });
    },
    [buildUpstreamParams, currentQueueParams, evaluation, navigateRouteParams],
  );

  const handleToggleCostTech = useCallback(
    (techId: number, zh: string) => {
      if (!evaluation) return;
      const has = evaluation.activeCostTechIds.includes(techId);
      const nextCostTechs = has
        ? evaluation.activeCostTechIds.filter((id) => id !== techId)
        : [...evaluation.activeCostTechIds, techId].sort((a, b) => a - b);
      setBatchAnnouncement(has ? `已取消${zh}` : `已计入${zh}`);
      navigateRouteParams({
        ...buildUpstreamParams(),
        ...batchToSearchParams({
          total: evaluation.total,
          shift: evaluation.shift,
          tier: 'base',
          locks: evaluation.activeLocks,
          unlockTechIds: evaluation.activePaidUnlockIds,
          costTechIds: nextCostTechs,
        }),
        ...currentQueueParams(),
      });
    },
    [buildUpstreamParams, currentQueueParams, evaluation, navigateRouteParams],
  );

  const handleResetBadBatchLink = useCallback(() => {
    setTotalDraftState(null);
    setShiftDraftState(null);
    setBatchAnnouncement('已重设为 30 名均衡档。');
    navigateRouteParams({ ...buildUpstreamParams() });
  }, [buildUpstreamParams, navigateRouteParams]);

  const handleResetTotalTo = useCallback(
    (target: number) => {
      commitTotal(target);
    },
    [commitTotal],
  );

  const handleResetShiftToOne = useCallback(() => {
    commitShift(FORMATION_BATCH_DEFAULT_SHIFT);
  }, [commitShift]);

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
            ...batchToSearchParams({
              total: evaluation.total,
              shift: evaluation.shift,
              tier: evaluation.selectedTierId,
              roster:
                evaluation.selectedTierId === 'base' || !evaluation.activeTier
                  ? undefined
                  : evaluation.activeTier.rows.map((r) => ({ uid: r.unitId, qty: r.qty })),
              locks: evaluation.activeLocks,
              unlockTechIds: evaluation.activePaidUnlockIds,
              costTechIds: evaluation.activeCostTechIds,
            }),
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

  return {
    preAdoptSnapshotRef,
    clearPreAdoptSnapshot,
    batchAnnouncement,
    setBatchAnnouncement,
    batchCostOpen,
    setBatchCostOpen,
    productionModalOpen,
    setProductionModalOpen,
    totalDraft,
    shiftDraft,
    totalDraftError,
    shiftDraftError,
    hasLocalDraftError,
    handleTotalInputChange,
    handleStepTotal,
    handleShiftInputChange,
    handleStepShift,
    handleSelectTier,
    handleApplySquadLock,
    handleUnlockSquad,
    handleToggleUnlockTech,
    handleToggleCostTech,
    handleResetBadBatchLink,
    handleResetTotalTo,
    handleResetShiftToOne,
    handleConfirmProduction,
  };
}
