import { useEffect, type MutableRefObject, type RefObject } from 'react';
import type { PendingFormationFocusRequest } from './useFormationsEnemyControls';

interface UseFormationPendingFocusOptions {
  readonly activeBundle: unknown;
  readonly editorOpen: boolean;
  readonly locationSearch: string;
  readonly pendingFocusRef: MutableRefObject<PendingFormationFocusRequest | null>;
  readonly editorSavedScrollYRef: MutableRefObject<number | null>;
  readonly enemyTriggerRef: RefObject<HTMLButtonElement>;
  readonly adviceHeadingRef: RefObject<HTMLHeadingElement>;
  readonly enemyHeadingRef: RefObject<HTMLHeadingElement>;
}

export function useFormationPendingFocus({
  activeBundle,
  editorOpen,
  locationSearch,
  pendingFocusRef,
  editorSavedScrollYRef,
  enemyTriggerRef,
  adviceHeadingRef,
  enemyHeadingRef,
}: UseFormationPendingFocusOptions) {
  useEffect(() => {
    const focusRequest = pendingFocusRef.current;
    if (!focusRequest || editorOpen || !activeBundle) return;
    const frame = requestAnimationFrame(() => {
      pendingFocusRef.current = null;
      const active = document.activeElement;
      if (active instanceof HTMLElement && active !== document.body && active !== focusRequest.source) return;
      if (focusRequest.kind === 'trigger') {
        if (editorSavedScrollYRef.current !== null) {
          window.scrollTo(0, editorSavedScrollYRef.current);
          editorSavedScrollYRef.current = null;
        }
        enemyTriggerRef.current?.focus({ preventScroll: true });
        return;
      }
      if (focusRequest.kind === 'advice' && adviceHeadingRef.current) {
        adviceHeadingRef.current.focus({ preventScroll: true });
        return;
      }
      enemyHeadingRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [activeBundle, adviceHeadingRef, editorOpen, editorSavedScrollYRef, enemyHeadingRef, enemyTriggerRef, locationSearch, pendingFocusRef]);
}
