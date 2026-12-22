import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormationSteadyMode } from '../../../domain/formationSteadyRoute';
import { fmtInt, fmtPopMilli, fmtPopValue, formatSteadyModeBadge } from './formationQueryParams';
import type { ProjectedFormationBundle } from './formationsLoader';

export type SteadyFocusTarget = 'auto' | 'mode' | 'pace-3';

interface PendingFocusRequest {
  readonly token: number;
  readonly expectedSearch: string;
  readonly target: SteadyFocusTarget;
  readonly mode?: FormationSteadyMode;
}

const TRANSIENT_FOCUS_IDS = new Set(['fm-restore-auto', 'fm-pop-auto']);
const TRANSIENT_FOCUS_TEST_IDS = new Set(['fm-apply-steady-army', 'fm-reset-default-imperial']);

function isRecoverableFocus(el: Element | null): boolean {
  if (!el || el === document.body || el === document.documentElement) return true;
  if (el instanceof HTMLElement && el.hasAttribute('disabled')) return true;
  if (TRANSIENT_FOCUS_IDS.has(el.id)) return true;
  const tid = el.getAttribute('data-testid');
  return Boolean(tid && TRANSIENT_FOCUS_TEST_IDS.has(tid));
}

function focusElementSafely(targetEl: HTMLElement) {
  targetEl.focus({ preventScroll: true });
  const topbarBottom = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
  const rect = targetEl.getBoundingClientRect();
  if (rect.top < topbarBottom + 16 || rect.bottom > window.innerHeight - 16) {
    window.scrollBy(0, rect.top - (topbarBottom + 16));
  }
}

export function useSteadyFeedback(options: {
  readonly search: string;
  readonly activeBundle: ProjectedFormationBundle | null;
  readonly projectionPending: boolean;
  readonly paceMinutes: 4.5 | 3 | 2;
}) {
  const { search, activeBundle, projectionPending, paceMinutes } = options;
  const tokenRef = useRef(0);
  const [pendingFocus, setPendingFocus] = useState<PendingFocusRequest | null>(null);
  const [pendingAnnounceSearch, setPendingAnnounceSearch] = useState<string | null>(null);

  useEffect(() => {
    const clearPending = () => {
      setPendingFocus(null);
      setPendingAnnounceSearch(null);
    };
    window.addEventListener('hashchange', clearPending);
    window.addEventListener('popstate', clearPending);
    return () => {
      window.removeEventListener('hashchange', clearPending);
      window.removeEventListener('popstate', clearPending);
    };
  }, []);

  const scheduleFocus = useCallback((expectedSearch: string, target: SteadyFocusTarget, mode?: FormationSteadyMode) => {
    tokenRef.current += 1;
    setPendingFocus({ token: tokenRef.current, expectedSearch, target, mode });
  }, []);

  const clearFocus = useCallback(() => setPendingFocus(null), []);
  const scheduleAnnounce = useCallback((expectedSearch: string) => setPendingAnnounceSearch(expectedSearch), []);
  const clearAnnounce = useCallback(() => setPendingAnnounceSearch(null), []);

  const pendingAnnouncementText = useMemo(() => {
    if (!pendingAnnounceSearch || pendingAnnounceSearch !== search || !activeBundle || projectionPending) return '';
    const steady = activeBundle.batch.production.steady;
    const ev = activeBundle.batch.evaluation;
    if (!steady?.ok || ev.age !== 4) return '';
    if (steady.status === 'hero-only') return '仅有固定英雄，无需持续补兵。';
    if (steady.status === 'unreachable' || steady.status === 'insufficient-army') {
      return `满产需 ${fmtInt(steady.villagers)} 名村民，稳态余军不足。`;
    }
    const modeLabel = formatSteadyModeBadge({
      mode: steady.mode,
      paceMinutes,
      splitVillagerPop: 100,
      sites: [],
      walk: 3,
      farm: 1,
      requiresQueue: steady.mode === 'bldg',
    });
    const autoLabel = ev.hasExplicitTotal ? `手动 ${fmtPopValue(ev.total)} 人口` : '自动';
    const armyPop = fmtPopMilli(steady.heroPopMilli + steady.remainingPopMilli);
    return `${modeLabel}，${autoLabel}，稳态余军 ${armyPop} 人口。`;
  }, [activeBundle, paceMinutes, pendingAnnounceSearch, projectionPending, search]);

  useEffect(() => {
    if (!pendingFocus || pendingFocus.expectedSearch !== search || !activeBundle || projectionPending) return;
    let cancelled = false;
    const req = pendingFocus;
    const resolveTarget = (): HTMLElement | null => {
      if (req.target === 'auto') return document.getElementById('fm-pop-auto');
      if (req.target === 'pace-3') return document.getElementById('fm-steady-pace-3');
      return document.querySelector<HTMLElement>(`[data-testid="fm-steady-mode-${req.mode ?? 'pace'}"]`);
    };
    const frame = requestAnimationFrame(() => {
      if (cancelled) return;
      const targetEl = resolveTarget();
      if (!targetEl || targetEl.hasAttribute('disabled')) return;
      setPendingFocus((cur) => (cur?.token === req.token ? null : cur));
      if (isRecoverableFocus(document.activeElement)) {
        focusElementSafely(targetEl);
      }
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [activeBundle, pendingFocus, projectionPending, search]);

  return { scheduleFocus, clearFocus, scheduleAnnounce, clearAnnounce, pendingAnnouncementText };
}
