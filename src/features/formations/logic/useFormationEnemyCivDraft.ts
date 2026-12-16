import { useCallback, useEffect, useState } from 'react';
import type { useFormationsEnemyControls } from './useFormationsEnemyControls';

type EnemyControls = ReturnType<typeof useFormationsEnemyControls>;

interface UseFormationEnemyCivDraftOptions {
  readonly canEditEnemy: boolean;
  readonly confirmedEnemyCiv: string;
  readonly editorOpen: boolean;
  readonly enemyControls: EnemyControls;
  readonly locationSearch: string;
  readonly markEditorOpen: () => void;
}

export function useFormationEnemyCivDraft({
  canEditEnemy,
  confirmedEnemyCiv,
  editorOpen,
  enemyControls,
  locationSearch,
  markEditorOpen,
}: UseFormationEnemyCivDraftOptions) {
  const [draftState, setDraftState] = useState<{ search: string; civ: string } | null>(null);
  const draftActive = Boolean(draftState && draftState.search === locationSearch);
  const enemyPickerValue = draftActive ? draftState!.civ : confirmedEnemyCiv;
  const enemyDraftCiv = draftActive ? draftState!.civ : '';

  const handlePickEnemyCiv = useCallback(
    (nextEn: string) => {
      if (!canEditEnemy) return;
      if (!nextEn) {
        setDraftState(null);
        enemyControls.handleClearEnemy();
        return;
      }
      setDraftState({ search: locationSearch, civ: nextEn });
      if (!editorOpen) {
        markEditorOpen();
        enemyControls.handleOpenEnemyEditor();
      }
    },
    [canEditEnemy, editorOpen, enemyControls, locationSearch, markEditorOpen],
  );

  const handleCancelEnemyEditor = useCallback(() => {
    setDraftState(null);
    enemyControls.handleCancelEnemyEditor();
  }, [enemyControls]);

  const handleOpenEnemyEditor = useCallback(() => {
    if (!canEditEnemy) return;
    if (!enemyPickerValue) {
      document.getElementById('fm-enemy-civ')?.click();
      return;
    }
    markEditorOpen();
    enemyControls.handleOpenEnemyEditor();
  }, [canEditEnemy, enemyControls, enemyPickerValue, markEditorOpen]);

  useEffect(() => {
    if (!editorOpen) return;
    const onDocumentKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (document.querySelector('.cp-panel, .up-panel')) return;
      event.preventDefault();
      handleCancelEnemyEditor();
    };
    document.addEventListener('keydown', onDocumentKeyDown);
    return () => document.removeEventListener('keydown', onDocumentKeyDown);
  }, [editorOpen, handleCancelEnemyEditor]);

  return { enemyDraftCiv, enemyPickerValue, handleCancelEnemyEditor, handleOpenEnemyEditor, handlePickEnemyCiv };
}
