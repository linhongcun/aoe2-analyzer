/**
 * 曲线主动落定时的视口锚定与步骤清单占位补偿：
 * 动画页按提交前后残余视口差即时补滚；步骤页不改滚动位置，用网格底部临时占位抵消上方高度差。
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { SandboxReadingTab } from '../../../domain/sandboxTimelineContract';

interface CurveAnchorSnapshot {
  readonly mode: SandboxReadingTab;
  readonly rectTop: number;
  readonly docTop: number;
  readonly scrollY: number;
  iterations: number;
}

function readTimelineSvgAnchor() {
  const svg = document.querySelector<SVGSVGElement>('.cbo-result .tlc-svg');
  if (!svg) return null;
  const rect = svg.getBoundingClientRect();
  return { rectTop: rect.top, docTop: rect.top + window.scrollY, scrollY: window.scrollY, bottom: rect.bottom };
}

export function useCurveCommitAnchor(activeTab: SandboxReadingTab, resultGeneration: number) {
  const [curveCommitNonce, setCurveCommitNonce] = useState(0);
  const [stepsAnchorCompensation, setStepsAnchorCompensation] = useState(0);
  const curveAnchorPendingRef = useRef<CurveAnchorSnapshot | null>(null);
  const stepsAnchorCompensationRef = useRef(0);
  const animationAnchorRectTopRef = useRef<number | null>(null);
  const automaticScrollUntilRef = useRef(0);

  const releaseCurveAnchorCompensation = useCallback(() => {
    if (stepsAnchorCompensationRef.current === 0) return;
    stepsAnchorCompensationRef.current = 0;
    setStepsAnchorCompensation(0);
  }, []);

  const beginCurveCommit = useCallback(() => {
    const anchor = readTimelineSvgAnchor();
    automaticScrollUntilRef.current = performance.now() + 350;
    const rememberedTop = animationAnchorRectTopRef.current;
    const rectTop =
      activeTab === 'animation' && rememberedTop !== null && anchor && Math.abs(anchor.rectTop - rememberedTop) <= 1
        ? rememberedTop
        : anchor?.rectTop ?? 0;
    curveAnchorPendingRef.current =
      anchor && anchor.rectTop < window.innerHeight && anchor.bottom > 0
        ? { mode: activeTab, rectTop, docTop: anchor.docTop, scrollY: anchor.scrollY, iterations: 0 }
        : null;
    setCurveCommitNonce((n) => n + 1);
  }, [activeTab]);

  useLayoutEffect(() => {
    const pending = curveAnchorPendingRef.current;
    if (!pending) return;
    const anchor = readTimelineSvgAnchor();
    if (!anchor) {
      curveAnchorPendingRef.current = null;
      return;
    }
    if (pending.mode === 'steps') {
      const delta = pending.docTop - anchor.docTop;
      const currentCompensation = stepsAnchorCompensationRef.current;
      if (Math.abs(delta) > 0.5 && pending.iterations < 4) {
        const next = Math.max(0, Math.min(2400, currentCompensation + delta));
        if (Math.abs(next - currentCompensation) > 0.5) {
          pending.iterations += 1;
          stepsAnchorCompensationRef.current = next;
          setStepsAnchorCompensation(next);
          return;
        }
      }
      if (delta < -0.5 && currentCompensation <= 0.5) {
        const diff = anchor.rectTop - pending.rectTop;
        if (Math.abs(diff) > 0.5) {
          automaticScrollUntilRef.current = performance.now() + 350;
          window.scrollBy({ top: diff, left: 0, behavior: 'auto' });
        }
      } else if (Math.abs(window.scrollY - pending.scrollY) > 0.5) {
        window.scrollTo({ top: pending.scrollY, left: window.scrollX, behavior: 'auto' });
      }
      curveAnchorPendingRef.current = null;
      return;
    }

    curveAnchorPendingRef.current = null;
    const diff = anchor.rectTop - pending.rectTop;
    if (Math.abs(diff) > 0.5) {
      automaticScrollUntilRef.current = performance.now() + 350;
      window.scrollBy({ top: diff, left: 0, behavior: 'auto' });
    }
    animationAnchorRectTopRef.current = pending.rectTop;
  }, [curveCommitNonce, stepsAnchorCompensation]);

  useEffect(() => {
    const clearRememberedAnchor = () => {
      if (performance.now() >= automaticScrollUntilRef.current) animationAnchorRectTopRef.current = null;
    };
    const handleResize = () => {
      animationAnchorRectTopRef.current = null;
      releaseCurveAnchorCompensation();
    };
    window.addEventListener('scroll', clearRememberedAnchor, { passive: true });
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('scroll', clearRememberedAnchor);
      window.removeEventListener('resize', handleResize);
    };
  }, [releaseCurveAnchorCompensation]);

  useEffect(() => {
    animationAnchorRectTopRef.current = null;
    releaseCurveAnchorCompensation();
  }, [resultGeneration, activeTab, releaseCurveAnchorCompensation]);

  return {
    curveCommitNonce,
    stepsAnchorCompensation,
    beginCurveCommit,
    releaseCurveAnchorCompensation,
  };
}
