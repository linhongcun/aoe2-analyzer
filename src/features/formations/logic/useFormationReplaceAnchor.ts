import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

const TOP_SAFE_GAP_PX = 12;
const PAGE_SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);

interface StepperReading {
  readonly top: number;
  readonly bottom: number;
  readonly fullyVisible: boolean;
}

interface PendingReplaceAnchor {
  readonly token: number;
  readonly search: string;
  readonly beforeTop: number;
  readonly editorBeforeTop: number | null;
  readonly scrollY: number;
}

interface UseFormationReplaceAnchorOptions {
  readonly rootRef: RefObject<HTMLElement>;
  readonly ageNoticeVisible: boolean;
  readonly editorOpen: boolean;
  readonly settled: boolean;
}

function readStepper(root: HTMLElement | null): StepperReading | null {
  const stepper = root?.querySelector<HTMLElement>('.fm-age-stepper');
  if (!stepper) return null;
  const rect = stepper.getBoundingClientRect();
  const topbarBottom = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
  return {
    top: rect.top,
    bottom: rect.bottom,
    fullyVisible: rect.top >= topbarBottom + TOP_SAFE_GAP_PX && rect.bottom <= window.innerHeight,
  };
}

export function useFormationReplaceAnchor({ rootRef, ageNoticeVisible, editorOpen, settled }: UseFormationReplaceAnchorOptions) {
  const location = useLocation();
  const navigationType = useNavigationType();
  const nextTokenRef = useRef(0);
  const pendingRef = useRef<PendingReplaceAnchor | null>(null);
  const editorBaselineRef = useRef<StepperReading | null>(null);
  const [pendingState, setPendingState] = useState<PendingReplaceAnchor | null>(null);

  const updatePending = useCallback((next: PendingReplaceAnchor | null) => {
    pendingRef.current = next;
    setPendingState(next);
  }, []);

  const markEditorOpen = useCallback(() => {
    editorBaselineRef.current = readStepper(rootRef.current);
  }, [rootRef]);

  const capture = useCallback(
    (nextSearch: string) => {
      if (!ageNoticeVisible) return;
      const current = readStepper(rootRef.current);
      if (!current) return;
      const baseline = editorOpen ? editorBaselineRef.current : null;
      if (!current.fullyVisible && !baseline?.fullyVisible) return;
      nextTokenRef.current += 1;
      updatePending({
        token: nextTokenRef.current,
        search: nextSearch,
        beforeTop: current.top,
        editorBeforeTop: baseline?.fullyVisible ? baseline.top : null,
        scrollY: window.scrollY,
      });
    },
    [ageNoticeVisible, editorOpen, rootRef, updatePending],
  );

  const pending = pendingState && pendingState.search === location.search && navigationType === 'REPLACE' ? pendingState : null;

  useEffect(() => {
    if (!pendingState || (pendingState.search === location.search && navigationType === 'REPLACE')) return;
    const frame = requestAnimationFrame(() => updatePending(null));
    return () => cancelAnimationFrame(frame);
  }, [location.search, navigationType, pendingState, updatePending]);

  const pendingToken = pending?.token ?? null;
  useEffect(() => {
    if (pendingToken === null) return;
    const cancel = () => {
      if (pendingRef.current?.token === pendingToken) updatePending(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (!PAGE_SCROLL_KEYS.has(event.key)) return;
      if (event.target instanceof HTMLElement && event.target.closest('button, a, input, select, textarea, [role="button"]')) return;
      cancel();
    };
    window.addEventListener('wheel', cancel, { passive: true });
    window.addEventListener('touchmove', cancel, { passive: true });
    window.addEventListener('pointerdown', cancel, { passive: true });
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', cancel);
    return () => {
      window.removeEventListener('wheel', cancel);
      window.removeEventListener('touchmove', cancel);
      window.removeEventListener('pointerdown', cancel);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', cancel);
    };
  }, [pendingToken, updatePending]);

  useLayoutEffect(() => {
    if (!pending || !settled) return;
    const current = readStepper(rootRef.current);
    if (!current) {
      updatePending(null);
      return;
    }
    const reachable = (desiredTop: number) => {
      const delta = current.top - desiredTop;
      const nextScrollY = window.scrollY + delta;
      return { delta, nextScrollY, ok: nextScrollY >= 0 && !(pending.scrollY > 0 && nextScrollY <= 0) };
    };
    let chosen = reachable(pending.beforeTop);
    if (!chosen.ok && pending.editorBeforeTop !== null) chosen = reachable(pending.editorBeforeTop);
    if (chosen.ok && Math.abs(chosen.delta) > 0.5) window.scrollBy({ top: chosen.delta, behavior: 'auto' });
    updatePending(null);
  }, [pending, rootRef, settled, updatePending]);

  return { capture, markEditorOpen };
}
