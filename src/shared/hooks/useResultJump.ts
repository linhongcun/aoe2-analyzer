import { useCallback, useEffect, useState } from 'react';

export interface ResultJumpOptions {
  readonly direction?: 'down' | 'up';
  readonly editSelector?: string;
}

export function useResultJump(targetId: string, criticalSelector: string, options?: ResultJumpOptions) {
  const direction = options?.direction ?? 'down';
  const editSelector = options?.editSelector;
  const [needed, setNeeded] = useState(false);

  useEffect(() => {
    let frame = 0;
    const evaluate = () => {
      frame = 0;
      const target = document.getElementById(targetId);
      if (!target) {
        setNeeded(false);
        return;
      }
      const critical = document.querySelector<HTMLElement>(criticalSelector) ?? target;
      const dock = document.querySelector<HTMLElement>('.calc-dock');
      const bar = dock?.closest<HTMLElement>('.tool-head-actions') ?? dock;
      const barRect = bar?.getBoundingClientRect();
      const fixedBar = bar?.isConnected && barRect && barRect.height > 0 && getComputedStyle(bar).position === 'fixed' ? barRect.top : window.innerHeight;
      const visibleBottom = Math.max(0, fixedBar - 8);
      const targetRect = target.getBoundingClientRect();
      const criticalRect = critical.getBoundingClientRect();
      const criticalVisible = criticalRect.top >= 0 && criticalRect.bottom <= visibleBottom;
      if (direction === 'up') {
        const editEl = editSelector ? document.querySelector<HTMLElement>(editSelector) : null;
        const editRect = editEl?.getBoundingClientRect();
        const editVisible = editRect ? editRect.top < visibleBottom && editRect.bottom > 0 : true;
        setNeeded(targetRect.top <= -8 && editVisible && !criticalVisible);
        return;
      }
      const beforeOrAtTarget = targetRect.top > -8;
      setNeeded(beforeOrAtTarget && !criticalVisible);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(evaluate);
    };
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true });
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    schedule();
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [criticalSelector, direction, editSelector, targetId]);

  const jump = useCallback(() => {
    const target = document.getElementById(targetId);
    if (!target) return;
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    target.focus({ preventScroll: true });
  }, [targetId]);

  return { needed, jump };
}
