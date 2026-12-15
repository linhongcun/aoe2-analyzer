/** 盈亏平衡一键打开后的战场滚动与焦点落位；只在主面板发起的跳转后短暂观察，超时静默放弃。 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { SIM2D_DEFAULT_RUN_TIMEOUT_MS } from '../../../domain/sim2d/types';

export interface UseBreakEvenStageScrollFocusParams {
  readonly mode: string;
  readonly currentNa: number | null;
  readonly nb: number | null;
}

interface PendingOpenTarget {
  readonly na: number;
  readonly nb: number;
}

/** 返回一键打开调度器；后续 URL 人数/模式与请求一致且启动占位消失后，滚动战场并把焦点放到结果标题。 */
export function useBreakEvenStageScrollFocus({ mode, currentNa, nb }: UseBreakEvenStageScrollFocusParams): (na: number, nb: number) => void {
  const pendingRef = useRef<PendingOpenTarget | null>(null);
  const [tick, setTick] = useState(0);

  const scheduleOpenFocus = useCallback((na: number, targetNb: number) => {
    pendingRef.current = { na, nb: targetNb };
    setTick((x) => x + 1);
  }, []);

  useEffect(() => {
    if (!pendingRef.current) return;
    let observer: MutationObserver | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let done = false;

    const stop = (clearPending: boolean) => {
      if (done) return;
      done = true;
      if (clearPending) pendingRef.current = null;
      observer?.disconnect();
      if (timer !== null) clearTimeout(timer);
    };

    const attempt = () => {
      const pending = pendingRef.current;
      if (done || !pending) return;
      if (mode !== 'n' || currentNa !== pending.na || nb !== pending.nb) return;
      if (document.querySelector('#duel [data-t="duel-sim2d-boot"]')) return;
      const heading = document.querySelector<HTMLElement>('#duel-res h2[tabindex="-1"]');
      if (!heading) return;
      const reduceMotion = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      document.getElementById('duel-res')?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
      const active = document.activeElement;
      const beRoot = document.getElementById('duel-be');
      if (active === document.body || active === document.documentElement || (active instanceof HTMLElement && beRoot?.contains(active))) {
        heading.focus({ preventScroll: true });
      }
      stop(true);
    };

    attempt();
    if (!done) {
      const root = document.getElementById('duel');
      if (root) {
        observer = new MutationObserver(attempt);
        observer.observe(root, { subtree: true, childList: true, attributes: true });
      }
      timer = setTimeout(() => stop(true), SIM2D_DEFAULT_RUN_TIMEOUT_MS);
    }
    return () => stop(false);
  }, [tick, mode, currentNa, nb]);

  return scheduleOpenFocus;
}
