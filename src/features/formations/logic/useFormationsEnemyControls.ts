import { useCallback, type MutableRefObject } from 'react';
import type { DirectedActionSelection } from '../../../domain/civFormations';
import type { EnemyIntel, EnemyThreatKind } from '../../../domain/formationEnemyCatalog';
import type { FormationsSearchParams } from '../../../domain/formationRoute';
import { enemyToSearchParams, selectionToSearchParams } from './formationQueryParams';
import type { ProjectedFormationBundle } from './formationsLoader';

interface UseFormationsEnemyControlsOptions {
  readonly displayedBundle: ProjectedFormationBundle | null;
  readonly actionSelection: DirectedActionSelection;
  readonly currentBaseParams: () => FormationsSearchParams;
  readonly navigateRouteParams: (params: FormationsSearchParams, replace?: boolean, state?: unknown) => void;
  readonly pendingFocusRef: MutableRefObject<'advice' | 'enemy' | 'trigger' | null>;
  readonly editorSavedScrollYRef: MutableRefObject<number | null>;
  readonly setEditorOpen: (open: boolean) => void;
  readonly setSetupExpanded: (open: boolean) => void;
  readonly setAdviceAnnouncement: (text: string) => void;
}

export function useFormationsEnemyControls({
  displayedBundle,
  actionSelection,
  currentBaseParams,
  navigateRouteParams,
  pendingFocusRef,
  editorSavedScrollYRef,
  setEditorOpen,
  setSetupExpanded,
  setAdviceAnnouncement,
}: UseFormationsEnemyControlsOptions) {
  const nextHoldOnTransition = useCallback((): string | undefined => {
    const dir = displayedBundle?.directed;
    if (!dir || dir.adjustmentError) return undefined;
    const changed =
      dir.effectiveOurUnits.length !== dir.defaultUnits.length ||
      dir.effectiveOurUnits.some((id, idx) => id !== dir.defaultUnits[idx]);
    return changed ? dir.effectiveOurUnits.join('.') : undefined;
  }, [displayedBundle]);

  const handleOpenEnemyEditor = useCallback(() => {
    editorSavedScrollYRef.current = window.scrollY;
    setEditorOpen(true);
  }, [editorSavedScrollYRef, setEditorOpen]);

  const handleCancelEnemyEditor = useCallback(() => {
    pendingFocusRef.current = 'trigger';
    setEditorOpen(false);
  }, [pendingFocusRef, setEditorOpen]);

  const handleSubmitKind = useCallback(
    (kind: EnemyThreatKind, wing?: EnemyThreatKind) => {
      const hold = nextHoldOnTransition();
      pendingFocusRef.current = 'advice';
      setEditorOpen(false);
      setSetupExpanded(false);
      navigateRouteParams({
        ...currentBaseParams(),
        kind,
        ...(wing ? { wing } : {}),
        ...(hold ? { hold } : {}),
      });
    },
    [currentBaseParams, navigateRouteParams, nextHoldOnTransition, pendingFocusRef, setEditorOpen, setSetupExpanded],
  );

  const handleSubmitSpecific = useCallback(
    (enemy: Extract<EnemyIntel, { readonly mode: 'specific' }>) => {
      const hold = nextHoldOnTransition();
      pendingFocusRef.current = 'advice';
      setEditorOpen(false);
      setSetupExpanded(false);
      navigateRouteParams({
        ...currentBaseParams(),
        ...enemyToSearchParams(enemy),
        ...(hold ? { hold } : {}),
      });
    },
    [currentBaseParams, navigateRouteParams, nextHoldOnTransition, pendingFocusRef, setEditorOpen, setSetupExpanded],
  );

  const handleClearEnemy = useCallback(() => {
    const hold = nextHoldOnTransition();
    pendingFocusRef.current = 'enemy';
    setEditorOpen(false);
    setSetupExpanded(false);
    navigateRouteParams({
      ...currentBaseParams(),
      ...(hold ? { hold } : {}),
    });
  }, [currentBaseParams, navigateRouteParams, nextHoldOnTransition, pendingFocusRef, setEditorOpen, setSetupExpanded]);

  const handleClearInvalidEnemy = useCallback(() => {
    pendingFocusRef.current = 'enemy';
    setEditorOpen(false);
    navigateRouteParams({
      ...currentBaseParams(),
      ...(actionSelection.hold?.length ? { hold: actionSelection.hold.join('.') } : {}),
    });
  }, [actionSelection.hold, currentBaseParams, navigateRouteParams, pendingFocusRef, setEditorOpen]);

  const handleRestoreOriginal = useCallback(() => {
    const validEnemyParams = displayedBundle?.directed && !displayedBundle.directed.enemyError ? enemyToSearchParams(displayedBundle.directed.enemy) : {};
    pendingFocusRef.current = Object.keys(validEnemyParams).length ? 'advice' : 'enemy';
    setAdviceAnnouncement('已还原原组合');
    navigateRouteParams({
      ...currentBaseParams(),
      ...validEnemyParams,
    });
  }, [currentBaseParams, displayedBundle, navigateRouteParams, pendingFocusRef, setAdviceAnnouncement]);

  const handleAdoptProposal = useCallback(() => {
    const dir = displayedBundle?.directed;
    const proposed = dir?.match?.proposal?.proposedUnits;
    if (!dir || !proposed?.length) return;
    setAdviceAnnouncement('已选用建议调整');
    navigateRouteParams({
      ...currentBaseParams(),
      ...enemyToSearchParams(dir.enemy),
      ...(actionSelection.hold?.length ? { hold: actionSelection.hold.join('.') } : {}),
      act: proposed.join('.'),
    });
  }, [actionSelection.hold, currentBaseParams, displayedBundle, navigateRouteParams, setAdviceAnnouncement]);

  const handleUndoProposal = useCallback(() => {
    const dir = displayedBundle?.directed;
    if (!dir) return;
    pendingFocusRef.current = 'advice';
    setAdviceAnnouncement('已撤销调整');
    navigateRouteParams({
      ...currentBaseParams(),
      ...enemyToSearchParams(dir.enemy),
      ...(actionSelection.hold?.length ? { hold: actionSelection.hold.join('.') } : {}),
    });
  }, [actionSelection.hold, currentBaseParams, displayedBundle, navigateRouteParams, pendingFocusRef, setAdviceAnnouncement]);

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
    });
  }, [actionSelection.hold, currentBaseParams, displayedBundle, navigateRouteParams, setAdviceAnnouncement]);

  const handleToggleFieldDrop = useCallback(() => {
    const dir = displayedBundle?.directed;
    if (!dir) return;
    const nextField = !dir.fieldDropActive;
    setAdviceAnnouncement(nextField ? '已单独停补拆防单位' : '已恢复拆防单位');
    navigateRouteParams({
      ...currentBaseParams(),
      ...enemyToSearchParams(dir.enemy),
      ...selectionToSearchParams({ ...actionSelection, field: nextField }),
    });
  }, [actionSelection, currentBaseParams, displayedBundle, navigateRouteParams, setAdviceAnnouncement]);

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
    });
  }, [actionSelection, currentBaseParams, displayedBundle, navigateRouteParams, setAdviceAnnouncement]);

  const handleToggleSeenOnly = useCallback(() => {
    const dir = displayedBundle?.directed;
    if (!dir || dir.enemy.mode !== 'specific' || dir.enemy.partnerMode !== 'unknown') return;
    const nextSeen = !dir.enemy.testSeenOnly;
    setAdviceAnnouncement(nextSeen ? '已开启只测所见主力' : '已关闭只测所见主力');
    navigateRouteParams({
      ...currentBaseParams(),
      ...enemyToSearchParams({ ...dir.enemy, testSeenOnly: nextSeen }),
      ...selectionToSearchParams(actionSelection),
    });
  }, [actionSelection, currentBaseParams, displayedBundle, navigateRouteParams, setAdviceAnnouncement]);

  const handleToggleExample = useCallback(() => {
    const dir = displayedBundle?.directed;
    if (!dir || dir.enemy.mode !== 'kind' || dir.enemy.wing !== undefined) return;
    const nextEg = !dir.enemy.exampleActive;
    setAdviceAnnouncement(nextEg ? '已选用示例对手' : '已移除示例对手');
    navigateRouteParams({
      ...currentBaseParams(),
      ...enemyToSearchParams({ ...dir.enemy, exampleActive: nextEg }),
      ...selectionToSearchParams(actionSelection),
    });
  }, [actionSelection, currentBaseParams, displayedBundle, navigateRouteParams, setAdviceAnnouncement]);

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
