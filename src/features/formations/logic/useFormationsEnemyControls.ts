import { useCallback, type MutableRefObject } from 'react';
import type { DirectedActionSelection } from '../../../domain/civFormations';
import { FORMATION_BATCH_DEFAULT_TOTAL } from '../../../domain/formationBatchAlloc';
import type { EnemyIntel, EnemyThreatKind } from '../../../domain/formationEnemyCatalog';
import type { FormationsSearchParams } from '../../../domain/formationRoute';
import { batchToSearchParams, enemyToSearchParams, evaluationToBatchSearchParams, queueToSearchParams, selectionToSearchParams } from './formationQueryParams';
import type { ProjectedFormationBundle } from './formationsLoader';
import type { PreAdoptBatchSnapshot } from './useFormationsBatchControls';

export interface PendingFormationFocusRequest {
  readonly kind: 'advice' | 'enemy' | 'trigger';
  readonly source: HTMLElement | null;
}

function currentFocusSource(): HTMLElement | null {
  return document.activeElement instanceof HTMLElement ? document.activeElement : null;
}

interface UseFormationsEnemyControlsOptions {
  readonly displayedBundle: ProjectedFormationBundle | null;
  readonly actionSelection: DirectedActionSelection;
  readonly preAdoptSnapshotRef: MutableRefObject<PreAdoptBatchSnapshot | null>;
  readonly scopeKey: string;
  readonly currentBaseParams: () => FormationsSearchParams;
  readonly navigateRouteParams: (params: FormationsSearchParams, replace?: boolean, state?: unknown) => void;
  readonly pendingFocusRef: MutableRefObject<PendingFormationFocusRequest | null>;
  readonly editorSavedScrollYRef: MutableRefObject<number | null>;
  readonly setEditorOpen: (open: boolean) => void;
  readonly setAdviceAnnouncement: (text: string) => void;
}

export function useFormationsEnemyControls({
  displayedBundle,
  actionSelection,
  preAdoptSnapshotRef,
  scopeKey,
  currentBaseParams,
  navigateRouteParams,
  pendingFocusRef,
  editorSavedScrollYRef,
  setEditorOpen,
  setAdviceAnnouncement,
}: UseFormationsEnemyControlsOptions) {
  const nextHoldOnTransition = useCallback((): string | undefined => {
    const dir = displayedBundle?.directed;
    if (!dir || dir.adjustmentError) return undefined;
    const changed = dir.effectiveOurUnits.length !== dir.defaultUnits.length || dir.effectiveOurUnits.some((id, idx) => id !== dir.defaultUnits[idx]);
    return changed ? dir.effectiveOurUnits.join('.') : undefined;
  }, [displayedBundle]);

  /**
   * 换敌或清空敌情时保留合法我方批次参数：
   * - 无锁定且链接正常：完整保留 n/k/tier/roster/unlock/ctech/queue（支持清空敌情保留 10+15+5）。
   * - 存在独立小队锁定时（失去独立小队依据）：导航前预剥失效 lock，并同步剥离旧 roster、复归 tier 省略态，避免触发坏链横幅。
   */
  const preservedBatchOnEnemyTransition = useCallback((): Partial<FormationsSearchParams> => {
    const ev = displayedBundle?.batch?.evaluation;
    const prod = displayedBundle?.batch?.production;
    if (!ev || ev.linkError) return {};
    const queuePart = prod && !prod.queueError && prod.isCustomQueue ? queueToSearchParams(prod.activeQueue, prod.defaultQueue) : {};
    if (ev.activeLocks.length > 0) {
      return {
        ...batchToSearchParams({
          total: ev.total,
          shift: ev.shift,
          tier: 'base',
          unlockTechIds: ev.activePaidUnlockIds,
          costTechIds: ev.activeCostTechIds,
        }),
        ...queuePart,
      };
    }
    return {
      ...evaluationToBatchSearchParams(ev),
      ...queuePart,
    };
  }, [displayedBundle]);

  /** 仅保留当前合法总兵量 n（成员变化时用于重建均衡基准）。 */
  const preservedTotalOnly = useCallback((): Partial<FormationsSearchParams> => {
    const ev = displayedBundle?.batch?.evaluation;
    if (!ev || ev.linkError || ev.total === FORMATION_BATCH_DEFAULT_TOTAL) return {};
    return { n: ev.total };
  }, [displayedBundle]);

  /** 不改我方成员的开关（声明科技、示例、仅测所见）保留完整有效批次与队列。 */
  const preservedFullBatch = useCallback((): Partial<FormationsSearchParams> => {
    const ev = displayedBundle?.batch?.evaluation;
    const prod = displayedBundle?.batch?.production;
    if (!ev || ev.linkError) return {};
    return {
      ...evaluationToBatchSearchParams(ev),
      ...(prod && !prod.queueError && prod.isCustomQueue ? queueToSearchParams(prod.activeQueue, prod.defaultQueue) : {}),
    };
  }, [displayedBundle]);

  const handleOpenEnemyEditor = useCallback(() => {
    editorSavedScrollYRef.current = window.scrollY;
    setEditorOpen(true);
  }, [editorSavedScrollYRef, setEditorOpen]);

  const handleCancelEnemyEditor = useCallback(() => {
    pendingFocusRef.current = { kind: 'trigger', source: currentFocusSource() };
    setEditorOpen(false);
  }, [pendingFocusRef, setEditorOpen]);

  const handleSubmitKind = useCallback(
    (kind: EnemyThreatKind, wing?: EnemyThreatKind) => {
      preAdoptSnapshotRef.current = null;
      const hold = nextHoldOnTransition();
      pendingFocusRef.current = { kind: 'advice', source: currentFocusSource() };
      setEditorOpen(false);
      navigateRouteParams({
        ...currentBaseParams(),
        kind,
        ...(wing ? { wing } : {}),
        ...(hold ? { hold } : {}),
        ...preservedBatchOnEnemyTransition(),
      });
    },
    [currentBaseParams, navigateRouteParams, nextHoldOnTransition, pendingFocusRef, preAdoptSnapshotRef, preservedBatchOnEnemyTransition, setEditorOpen],
  );

  const handleSubmitSpecific = useCallback(
    (enemy: Extract<EnemyIntel, { readonly mode: 'specific' }>) => {
      preAdoptSnapshotRef.current = null;
      const hold = nextHoldOnTransition();
      pendingFocusRef.current = { kind: 'advice', source: currentFocusSource() };
      setEditorOpen(false);
      navigateRouteParams({
        ...currentBaseParams(),
        ...enemyToSearchParams(enemy),
        ...(hold ? { hold } : {}),
        ...preservedBatchOnEnemyTransition(),
      });
    },
    [currentBaseParams, navigateRouteParams, nextHoldOnTransition, pendingFocusRef, preAdoptSnapshotRef, preservedBatchOnEnemyTransition, setEditorOpen],
  );

  const handleClearEnemy = useCallback(() => {
    preAdoptSnapshotRef.current = null;
    const hold = nextHoldOnTransition();
    pendingFocusRef.current = { kind: 'enemy', source: currentFocusSource() };
    setEditorOpen(false);
    navigateRouteParams({
      ...currentBaseParams(),
      ...(hold ? { hold } : {}),
      ...preservedBatchOnEnemyTransition(),
    });
  }, [currentBaseParams, navigateRouteParams, nextHoldOnTransition, pendingFocusRef, preAdoptSnapshotRef, preservedBatchOnEnemyTransition, setEditorOpen]);

  const handleClearInvalidEnemy = useCallback(() => {
    preAdoptSnapshotRef.current = null;
    pendingFocusRef.current = { kind: 'enemy', source: currentFocusSource() };
    setEditorOpen(false);
    navigateRouteParams({
      ...currentBaseParams(),
      ...(actionSelection.hold?.length ? { hold: actionSelection.hold.join('.') } : {}),
      ...preservedBatchOnEnemyTransition(),
    });
  }, [actionSelection.hold, currentBaseParams, navigateRouteParams, pendingFocusRef, preAdoptSnapshotRef, preservedBatchOnEnemyTransition, setEditorOpen]);

  const handleRestoreOriginal = useCallback(() => {
    preAdoptSnapshotRef.current = null;
    const validEnemyParams = displayedBundle?.directed && !displayedBundle.directed.enemyError ? enemyToSearchParams(displayedBundle.directed.enemy) : {};
    pendingFocusRef.current = { kind: Object.keys(validEnemyParams).length ? 'advice' : 'enemy', source: currentFocusSource() };
    setAdviceAnnouncement('已还原原组合');
    navigateRouteParams({
      ...currentBaseParams(),
      ...validEnemyParams,
      ...preservedTotalOnly(),
    });
  }, [currentBaseParams, displayedBundle, navigateRouteParams, pendingFocusRef, preAdoptSnapshotRef, preservedTotalOnly, setAdviceAnnouncement]);

  const handleAdoptProposal = useCallback(() => {
    const dir = displayedBundle?.directed;
    const proposed = dir?.match?.proposal?.proposedUnits;
    if (!dir || !proposed?.length) return;
    const ev = displayedBundle?.batch?.evaluation;
    const prod = displayedBundle?.batch?.production;
    if (ev && !ev.linkError && !ev.inPlaceError) {
      preAdoptSnapshotRef.current = {
        scopeKey,
        n: ev.total,
        k: ev.shift,
        tier: ev.selectedTierId,
        roster: ev.selectedTierId !== 'base' && ev.activeTier ? ev.activeTier.rows.map((r) => ({ uid: r.unitId, qty: r.qty })) : undefined,
        locks: ev.activeLocks.length ? ev.activeLocks : undefined,
        unlockTechIds: ev.activePaidUnlockIds.length ? ev.activePaidUnlockIds : undefined,
        costTechIds: ev.activeCostTechIds.length ? ev.activeCostTechIds : undefined,
        queue: prod && !prod.queueError && prod.isCustomQueue ? prod.activeQueue : undefined,
      };
    }
    setAdviceAnnouncement('已选用建议调整');
    navigateRouteParams({
      ...currentBaseParams(),
      ...enemyToSearchParams(dir.enemy),
      ...(actionSelection.hold?.length ? { hold: actionSelection.hold.join('.') } : {}),
      act: proposed.join('.'),
      ...preservedTotalOnly(),
    });
  }, [actionSelection.hold, currentBaseParams, displayedBundle, navigateRouteParams, preAdoptSnapshotRef, preservedTotalOnly, scopeKey, setAdviceAnnouncement]);

  const handleUndoProposal = useCallback(() => {
    const dir = displayedBundle?.directed;
    if (!dir) return;
    const snap = preAdoptSnapshotRef.current;
    preAdoptSnapshotRef.current = null;
    pendingFocusRef.current = { kind: 'advice', source: currentFocusSource() };
    setAdviceAnnouncement('已撤销调整，保留本次敌情。');
    const restoredBatch: Partial<FormationsSearchParams> =
      snap && snap.scopeKey === scopeKey
        ? {
            ...batchToSearchParams({
              total: snap.n,
              shift: snap.k,
              tier: snap.tier,
              roster: snap.roster,
              locks: snap.locks,
              unlockTechIds: snap.unlockTechIds,
              costTechIds: snap.costTechIds,
            }),
            ...(snap.queue?.length ? queueToSearchParams(snap.queue) : {}),
          }
        : preservedTotalOnly();
    navigateRouteParams({
      ...currentBaseParams(),
      ...enemyToSearchParams(dir.enemy),
      ...(actionSelection.hold?.length ? { hold: actionSelection.hold.join('.') } : {}),
      ...restoredBatch,
    });
  }, [
    actionSelection.hold,
    currentBaseParams,
    displayedBundle,
    navigateRouteParams,
    pendingFocusRef,
    preAdoptSnapshotRef,
    preservedTotalOnly,
    scopeKey,
    setAdviceAnnouncement,
  ]);

  const handleToggleTight = useCallback(() => {
    const dir = displayedBundle?.directed;
    if (!dir) return;
    const nextTight = !dir.tightActive;
    const keepField = dir.fieldDropActive && !dir.match?.proposal?.optionalFieldDrop?.requireAdopted;
    setAdviceAnnouncement(nextTight ? '已切换至金紧退守建议' : '已恢复常规调整提案');
    navigateRouteParams({
      ...currentBaseParams(),
      ...enemyToSearchParams(dir.enemy),
      ...(actionSelection.hold?.length ? { hold: actionSelection.hold.join('.') } : {}),
      ...(nextTight ? { tight: '1' } : {}),
      ...(nextTight && keepField ? { field: '1' } : {}),
      ...preservedTotalOnly(),
    });
  }, [actionSelection.hold, currentBaseParams, displayedBundle, navigateRouteParams, preservedTotalOnly, setAdviceAnnouncement]);

  const handleToggleFieldDrop = useCallback(() => {
    const dir = displayedBundle?.directed;
    if (!dir) return;
    const nextField = !dir.fieldDropActive;
    const dropUnitId = dir.match?.proposal?.optionalFieldDrop?.unitId;
    const unitName = dropUnitId ? (displayedBundle?.directed.effectiveOurEntities.find((e) => e.id === dropUnitId)?.zh ?? '拆防单位') : '拆防单位';
    setAdviceAnnouncement(nextField ? `已单独停补${unitName}` : `已恢复${unitName}`);
    navigateRouteParams({
      ...currentBaseParams(),
      ...enemyToSearchParams(dir.enemy),
      ...selectionToSearchParams({ ...actionSelection, field: nextField }),
      ...preservedTotalOnly(),
    });
  }, [actionSelection, currentBaseParams, displayedBundle, navigateRouteParams, preservedTotalOnly, setAdviceAnnouncement]);

  const handleToggleDeclaredTech = useCallback(() => {
    const dir = displayedBundle?.directed;
    const spec = dir?.match?.proposal?.declaredTechException;
    if (!dir || !spec) return;
    const has = dir.activeTechIds.includes(spec.techId);
    setAdviceAnnouncement(has ? `已取消${spec.toggleLabel}` : `已勾选${spec.toggleLabel}`);
    navigateRouteParams({
      ...currentBaseParams(),
      ...enemyToSearchParams(dir.enemy),
      ...selectionToSearchParams({ ...actionSelection, tech: has ? [] : [spec.techId] }),
      ...preservedFullBatch(),
    });
  }, [actionSelection, currentBaseParams, displayedBundle, navigateRouteParams, preservedFullBatch, setAdviceAnnouncement]);

  const handleToggleSeenOnly = useCallback(() => {
    const dir = displayedBundle?.directed;
    if (!dir || dir.enemy.mode !== 'specific' || dir.enemy.partnerMode !== 'unknown') return;
    const nextSeen = !dir.enemy.testSeenOnly;
    setAdviceAnnouncement(nextSeen ? '已开启只测所见主力' : '已关闭只测所见主力');
    navigateRouteParams({
      ...currentBaseParams(),
      ...enemyToSearchParams({ ...dir.enemy, testSeenOnly: nextSeen }),
      ...selectionToSearchParams(actionSelection),
      ...preservedFullBatch(),
    });
  }, [actionSelection, currentBaseParams, displayedBundle, navigateRouteParams, preservedFullBatch, setAdviceAnnouncement]);

  const handleToggleExample = useCallback(() => {
    const dir = displayedBundle?.directed;
    if (!dir || dir.enemy.mode !== 'kind' || dir.enemy.wing !== undefined) return;
    const nextEg = !dir.enemy.exampleActive;
    setAdviceAnnouncement(nextEg ? '已选用示例对手' : '已移除示例对手');
    navigateRouteParams({
      ...currentBaseParams(),
      ...enemyToSearchParams({ ...dir.enemy, exampleActive: nextEg }),
      ...selectionToSearchParams(actionSelection),
      ...preservedFullBatch(),
    });
  }, [actionSelection, currentBaseParams, displayedBundle, navigateRouteParams, preservedFullBatch, setAdviceAnnouncement]);

  return {
    handleOpenEnemyEditor,
    handleCancelEnemyEditor,
    handleSubmitKind,
    handleSubmitSpecific,
    handleClearEnemy,
    handleClearInvalidEnemy,
    handleRestoreOriginal,
    handleAdoptProposal,
    handleUndoProposal,
    handleToggleTight,
    handleToggleFieldDrop,
    handleToggleDeclaredTech,
    handleToggleSeenOnly,
    handleToggleExample,
  };
}
