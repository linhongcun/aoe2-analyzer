import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigationType } from 'react-router-dom';

interface SettledAnchorScrollOptions {
  targetId: string | null;
  key: string;
  enabled: boolean;
  resourcesReady: boolean;
  behavior?: ScrollBehavior;
  quietMs?: number;
  timeoutMs?: number;
}


interface AnchorActivationOptions {
  entityId: string | number | undefined;
  enabled: boolean;
  locationKey: string;
}

export function useAnchorActivation({ entityId, enabled, locationKey }: AnchorActivationOptions) {
  const navigationType = useNavigationType();
  const seqRef = useRef(0);
  const makeActivation = useCallback(
    (reason: string) => {
      seqRef.current += 1;
      return { key: `${reason}:${entityId ?? 'pending'}:${locationKey}:${seqRef.current}`, seq: seqRef.current };
    },
    [entityId, locationKey],
  );
  const [activation, setActivation] = useState<{ key: string; seq: number } | null>(() =>
    enabled ? { key: `initial:${entityId ?? 'pending'}:${locationKey}:0`, seq: 0 } : null,
  );
  const prevRef = useRef({ active: enabled, locationKey, entityId });

  useEffect(() => {
    const prev = prevRef.current;
    prevRef.current = { active: enabled, locationKey, entityId };
    const explicitReturn = navigationType === 'POP' && prev.locationKey !== locationKey;
    const shouldActivate = enabled && (!prev.active || prev.entityId !== entityId || explicitReturn);
    const timer = setTimeout(() => {
      if (!enabled) setActivation(null);
      else if (shouldActivate) setActivation(makeActivation('route'));
    }, 0);
    return () => clearTimeout(timer);
  }, [enabled, entityId, locationKey, makeActivation, navigationType]);

  const activate = useCallback(() => setActivation(makeActivation('chapter')), [makeActivation]);
  const clear = useCallback(() => setActivation(null), []);
  return { activation, activate, clear };
}

const PAGE_SCROLL_KEYS = new Set(['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', ' ']);
const ZOOM_KEYS = new Set(['+', '-', '=', '_', '0']);

function insideChapterNav(target: EventTarget | null): boolean {
  return target instanceof Element && !!target.closest('.detail-chapters');
}

function textEntryTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement || target.isContentEditable)
  );
}

export function useSettledAnchorScroll({
  targetId,
  key,
  enabled,
  resourcesReady,
  behavior = 'auto',
  quietMs = 250,
  timeoutMs = 5000,
}: SettledAnchorScrollOptions) {
  const resourcesReadyRef = useRef(resourcesReady);
  const controlRef = useRef<{ readyChanged: () => void } | null>(null);

  useEffect(() => {
    resourcesReadyRef.current = resourcesReady;
    controlRef.current?.readyChanged();
  }, [resourcesReady]);

  useEffect(() => {
    controlRef.current = null;
    if (!enabled || !targetId || typeof window === 'undefined' || typeof document === 'undefined') return;

    let cancelled = false;
    let settled = false;
    let observing = false;
    let resizeObserver: ResizeObserver | undefined;
    let mutationObserver: MutationObserver | undefined;
    let frame = 0;
    let quietTimer = 0;
    let timeoutTimer = 0;
    let lastHeight = 0;
    let fontsReady = true;

    const target = () => document.getElementById(targetId);
    const stableInputsReady = () => resourcesReadyRef.current && fontsReady;

    const clearQuiet = () => {
      if (quietTimer) window.clearTimeout(quietTimer);
      quietTimer = 0;
    };
    const clearFrame = () => {
      if (frame) window.cancelAnimationFrame(frame);
      frame = 0;
    };
    const disconnectCorrection = () => {
      resizeObserver?.disconnect();
      resizeObserver = undefined;
      mutationObserver?.disconnect();
      mutationObserver = undefined;
      observing = false;
      clearQuiet();
      clearFrame();
    };
    const removeIntentListeners = () => {
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('resize', onWindowResize);
      window.removeEventListener('scroll', onWindowScroll);
    };
    const installIntentListeners = () => {
      removeIntentListeners();
      if (cancelled) return;
      if (!settled) {
        window.addEventListener('wheel', onWheel, { passive: true });
        window.addEventListener('touchmove', onTouchMove, { passive: true });
        window.addEventListener('keydown', onKeyDown);
        window.addEventListener('pointerdown', onPointerDown, { passive: true });
        window.addEventListener('resize', onWindowResize);
      }
      window.addEventListener('scroll', onWindowScroll, { passive: true });
    };
    const armTimeout = () => {
      if (timeoutTimer) window.clearTimeout(timeoutTimer);
      timeoutTimer = window.setTimeout(finish, timeoutMs);
    };
    const cancel = () => {
      if (cancelled) return;
      cancelled = true;
      disconnectCorrection();
      removeIntentListeners();
    };
    const finish = () => {
      if (cancelled || settled) return;
      settled = true;
      if (timeoutTimer) window.clearTimeout(timeoutTimer);
      timeoutTimer = 0;
      disconnectCorrection();
      installIntentListeners();
    };
    const scrollTarget = () => {
      clearFrame();
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        if (!cancelled && !settled) target()?.scrollIntoView({ block: 'start', behavior });
      });
    };
    const scheduleSettle = () => {
      clearQuiet();
      if (cancelled || settled || !stableInputsReady()) return;
      quietTimer = window.setTimeout(finish, quietMs);
    };
    const startObserving = () => {
      if (cancelled || settled || observing) return;
      const el = target();
      if (!el) return;
      const root = (el.closest('.pane') as HTMLElement | null) ?? document.body;
      lastHeight = root.getBoundingClientRect().height;
      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(() => {
          if (cancelled || settled) return;
          const nextHeight = root.getBoundingClientRect().height;
          if (Math.abs(nextHeight - lastHeight) < 1) return;
          lastHeight = nextHeight;
          scrollTarget();
          scheduleSettle();
        });
        resizeObserver.observe(root);
      }
      observing = true;
      scrollTarget();
      scheduleSettle();
    };
    const prime = () => {
      if (cancelled || settled) return;
      if (target()) {
        mutationObserver?.disconnect();
        mutationObserver = undefined;
        startObserving();
        return;
      }
      if (!mutationObserver && typeof MutationObserver !== 'undefined') {
        mutationObserver = new MutationObserver(() => prime());
        mutationObserver.observe(document.body, { childList: true, subtree: true });
      }
    };
    const readyChanged = () => {
      if (cancelled) return;
      if (!stableInputsReady()) {
        clearQuiet();
        if (settled) {
          settled = false;
          installIntentListeners();
          armTimeout();
          startObserving();
        }
        return;
      }
      scheduleSettle();
    };

    function onWheel(event: WheelEvent) {
      if (!insideChapterNav(event.target)) cancel();
    }
    function onTouchMove(event: TouchEvent) {
      if (!insideChapterNav(event.target)) cancel();
    }
    function onKeyDown(event: KeyboardEvent) {
      const inChapters = insideChapterNav(event.target);
      const modified = event.ctrlKey || event.metaKey || event.altKey || event.shiftKey;
      if ((inChapters && !modified && (event.key === 'Home' || event.key === 'End')) || textEntryTarget(event.target)) return;
      if ((event.ctrlKey || event.metaKey) && ZOOM_KEYS.has(event.key)) {
        cancel();
        return;
      }
      if (!PAGE_SCROLL_KEYS.has(event.key)) return;
      if (event.key === ' ' && !modified && event.target instanceof HTMLElement && event.target.closest('button,[role="button"]')) return;
      cancel();
    }
    function onPointerDown(event: PointerEvent) {
      if (insideChapterNav(event.target)) return;
      const nearVerticalScrollbar = event.clientX >= window.innerWidth - 18;
      const nearHorizontalScrollbar = event.clientY >= window.innerHeight - 18;
      if (nearVerticalScrollbar || nearHorizontalScrollbar) cancel();
    }
    function onWindowResize() {
      cancel();
    }
    function onWindowScroll() {
      if (settled) cancel();
    }

    controlRef.current = { readyChanged };
    const fontSet = typeof document.fonts === 'undefined' ? null : document.fonts;
    if (fontSet && fontSet.status !== 'loaded') {
      fontsReady = false;
      void fontSet.ready.then(
        () => {
          fontsReady = true;
          readyChanged();
        },
        () => {
          fontsReady = true;
          readyChanged();
        },
      );
    }

    installIntentListeners();
    armTimeout();
    prime();

    return () => {
      cancelled = true;
      controlRef.current = null;
      if (timeoutTimer) window.clearTimeout(timeoutTimer);
      disconnectCorrection();
      removeIntentListeners();
    };
  }, [enabled, targetId, key, behavior, quietMs, timeoutMs]);
}
