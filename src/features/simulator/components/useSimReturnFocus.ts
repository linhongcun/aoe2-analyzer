import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { NavigationType } from 'react-router-dom';

const RETURN_ANCHOR_PREFIX = 'aoe2-sim-return-anchor:';

interface ReturnAnchorRecord {
  href: string;
  index: number;
  viewportTop: number;
}

function saveDetailReturnAnchor(locationKey: string, el: HTMLElement | null) {
  if (!el || typeof window === 'undefined') return;
  const href = el.getAttribute('href');
  if (!href) return;
  const root = document.getElementById('simwork');
  if (!root) return;
  const matches = [...root.querySelectorAll<HTMLAnchorElement>(`a[href="${CSS.escape(href)}"]`)];
  const index = Math.max(0, matches.indexOf(el as HTMLAnchorElement));
  const record: ReturnAnchorRecord = { href, index, viewportTop: el.getBoundingClientRect().top };
  try {
    window.sessionStorage.setItem(`${RETURN_ANCHOR_PREFIX}${locationKey}`, JSON.stringify(record));
  } catch {
    // ignore storage errors
  }
}

function readDetailReturnAnchor(locationKey: string): ReturnAnchorRecord | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(`${RETURN_ANCHOR_PREFIX}${locationKey}`);
    if (!raw) return null;
    window.sessionStorage.removeItem(`${RETURN_ANCHOR_PREFIX}${locationKey}`);
    const parsed = JSON.parse(raw) as Partial<ReturnAnchorRecord>;
    if (typeof parsed.href !== 'string' || typeof parsed.index !== 'number' || typeof parsed.viewportTop !== 'number') return null;
    return { href: parsed.href, index: parsed.index, viewportTop: parsed.viewportTop };
  } catch {
    return null;
  }
}

/** Manages jump-to-result, jump-to-changed-target, return-to-selection, and cross-page detail anchor restoration. */
export function useSimReturnFocus({
  locationKey,
  navigationType,
  resultHeadingRef,
}: {
  locationKey: string;
  navigationType: NavigationType;
  resultHeadingRef: RefObject<HTMLHeadingElement>;
}) {
  const lastInteractedElRef = useRef<HTMLElement | null>(null);
  const returnPointRef = useRef<{ scrollY: number; el: HTMLElement | null } | null>(null);
  const [highlightTargetId, setHighlightTargetId] = useState<string | null>(null);

  useEffect(() => {
    if (navigationType !== 'POP') return;
    const anchor = readDetailReturnAnchor(locationKey);
    if (!anchor) return;

    let cancelled = false;
    const stop = () => {
      cancelled = true;
    };
    window.addEventListener('wheel', stop, { passive: true, once: true });
    window.addEventListener('touchstart', stop, { passive: true, once: true });
    window.addEventListener('pointerdown', stop, { passive: true, once: true });
    window.addEventListener('keydown', stop, { once: true });

    const align = () => {
      if (cancelled) return;
      const root = document.getElementById('simwork');
      if (!root) return;
      const matches = [...root.querySelectorAll<HTMLAnchorElement>(`a[href="${CSS.escape(anchor.href)}"]`)];
      const link = matches[anchor.index] ?? matches[0];
      if (!link) return;
      const delta = link.getBoundingClientRect().top - anchor.viewportTop;
      if (Math.abs(delta) > 1) {
        window.scrollBy(0, delta);
      }
      link.focus({ preventScroll: true });
    };

    const raf1 = window.requestAnimationFrame(() => {
      align();
      window.requestAnimationFrame(align);
    });
    const timer = window.setTimeout(align, 120);

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf1);
      window.clearTimeout(timer);
      window.removeEventListener('wheel', stop);
      window.removeEventListener('touchstart', stop);
      window.removeEventListener('pointerdown', stop);
      window.removeEventListener('keydown', stop);
    };
  }, [navigationType, locationKey]);

  const recordInteracted = useCallback((el?: HTMLElement | null) => {
    if (el) lastInteractedElRef.current = el;
  }, []);

  const captureReturnPoint = useCallback(() => {
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const preferred = lastInteractedElRef.current?.isConnected ? lastInteractedElRef.current : active;
    returnPointRef.current = { scrollY: window.scrollY, el: preferred };
  }, []);

  const handleJumpResult = useCallback(() => {
    const heading = resultHeadingRef.current;
    if (!heading) return;
    captureReturnPoint();
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    heading.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    heading.focus({ preventScroll: true });
  }, [captureReturnPoint, resultHeadingRef]);

  const handleJumpTarget = useCallback(
    (targetId: string) => {
      captureReturnPoint();
      setHighlightTargetId(targetId);
      const el = document.getElementById(targetId);
      if (el) {
        const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
        el.focus({ preventScroll: true });
      } else {
        handleJumpResult();
      }
    },
    [captureReturnPoint, handleJumpResult],
  );

  const handleReturnToSelection = useCallback(() => {
    setHighlightTargetId(null);
    const saved = returnPointRef.current;
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const fallbackEl = document.getElementById('simunit');
    const targetEl = saved?.el && saved.el.isConnected ? saved.el : fallbackEl;

    if (saved) {
      window.scrollTo({ top: saved.scrollY, behavior: reduced ? 'auto' : 'smooth' });
    }
    if (targetEl) {
      targetEl.focus({ preventScroll: true });
      const rect = targetEl.getBoundingClientRect();
      const topSafe = 120;
      const bottomSafe = window.innerHeight - 96;
      if (rect.top < topSafe) {
        window.scrollBy({ top: rect.top - topSafe - 8, behavior: 'auto' });
      } else if (rect.bottom > bottomSafe) {
        window.scrollBy({ top: rect.bottom - bottomSafe + 8, behavior: 'auto' });
      }
    }
  }, []);

  const handleBeforeDetailLink = useCallback(
    (el: HTMLElement | null) => {
      saveDetailReturnAnchor(locationKey, el);
    },
    [locationKey],
  );

  return {
    highlightTargetId,
    setHighlightTargetId,
    recordInteracted,
    handleJumpResult,
    handleJumpTarget,
    handleReturnToSelection,
    handleBeforeDetailLink,
  };
}
