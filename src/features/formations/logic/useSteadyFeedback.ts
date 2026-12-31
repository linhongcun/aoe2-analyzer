import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormationSteadyMode } from '../../../domain/formationSteadyRoute';
import { fmtInt, fmtPopMilli, fmtPopValue, formatSteadyModeBadge } from './formationQueryParams';
import type { ProjectedFormationBundle } from './formationsLoader';

export type SteadyFocusTarget = 'auto' | 'mode' | 'pace-3' | 'split-input' | 'feit-input' | 'supply-toggle';

interface PendingFocusRequest {
  readonly token: number;
  readonly expectedSearch: string;
  readonly target: SteadyFocusTarget;
  readonly mode?: FormationSteadyMode;
}

const TRANSIENT_FOCUS_TEST_IDS = new Set([
  'fm-reset-default-imperial',
  'fm-steady-block-action',
  'fm-sc-jump-steady',
  'fm-steady-restore-draft',
]);

function isRecoverableFocus(el: Element | null): boolean {
  if (!el || el === document.body || el === document.documentElement) return true;
  if (el instanceof HTMLElement && el.hasAttribute('disabled')) return true;
  const tid = el.getAttribute('data-testid');
  return Boolean(tid && TRANSIENT_FOCUS_TEST_IDS.has(tid));
}

export function focusElementSafely(targetEl: HTMLElement) {
  targetEl.focus({ preventScroll: true });
  const topbarRect = document.querySelector('header.topbar')?.getBoundingClientRect();
  const topbarBottom = topbarRect && topbarRect.bottom > 0 && topbarRect.top <= 0 ? topbarRect.bottom : 0;
  const rect = targetEl.getBoundingClientRect();
  if (rect.top < topbarBottom + 16 || rect.bottom > window.innerHeight - 16) {
    window.scrollBy(0, rect.top - (topbarBottom + 16));
  }
}

let lastSteadyDetailsTrigger: HTMLElement | null = null;
export function rememberSteadyDetailsTrigger(el: HTMLElement | null) {
  lastSteadyDetailsTrigger = el;
}
export function consumeSteadyDetailsTrigger(fallbackEl?: HTMLElement | null): HTMLElement | null {
  const el = lastSteadyDetailsTrigger;
  lastSteadyDetailsTrigger = null;
  if (el) {
    if (el.isConnected && !el.hasAttribute('disabled')) return el;
    const fallback = document.querySelector<HTMLElement>('[data-testid="fm-steady-reseed-toggle"]');
    if (fallback && !fallback.hasAttribute('disabled')) return fallback;
  }
  return fallbackEl && fallbackEl.isConnected && !fallbackEl.hasAttribute('disabled') ? fallbackEl : null;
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
      if (
        steady.mode === 'split' ||
        (steady.blockReason && steady.blockReason !== 'building-insufficient-army' && steady.blockReason !== 'building-unreachable')
      ) {
        return '';
      }
      return `满产需 ${fmtInt(steady.villagers)} 名村民，稳态余军不足。`;
    }
    const modeLabel = formatSteadyModeBadge({
      mode: steady.mode,
      paceMinutes,
    });
    const autoLabel = ev.hasExplicitTotal ? `手动 ${fmtPopValue(ev.total)} 人口` : '自动';
    const armyPop = fmtPopMilli(steady.heroPopMilli + steady.remainingPopMilli);
    if (steady.farmReseed.kind === 'ok' && steady.farmReseed.isPasture) {
      const reseedCount = steady.farmReseedClosed ? steady.reseedVillagersApplied : steady.farmReseed.villagers;
      const reseedTag = steady.farmReseedClosed ? '已计入' : '另计';
      return `${fmtInt(steady.villagers)} 名村民，余军 ${armyPop} 人口，补种伐木工 ${fmtInt(reseedCount)} 名${reseedTag}`;
    }
    return `${modeLabel}，${autoLabel}，稳态余军 ${armyPop} 人口。`;
  }, [activeBundle, paceMinutes, pendingAnnounceSearch, projectionPending, search]);

  useEffect(() => {
    if (!pendingFocus || pendingFocus.expectedSearch !== search || !activeBundle || projectionPending) return;
    let cancelled = false;
    let attempts = 0;
    const req = pendingFocus;
    const resolveTarget = (): HTMLElement | null => {
      if (req.target === 'pace-3') return document.getElementById('fm-steady-pace-3');
      if (req.target === 'split-input') return document.getElementById('fm-steady-split-input');
      if (req.target === 'feit-input') return document.querySelector<HTMLElement>('[data-testid="fm-steady-feit-input"]');
      if (req.target === 'supply-toggle') return document.querySelector<HTMLElement>('[data-testid="fm-steady-supply-toggle"]');
      return document.querySelector<HTMLElement>(`[data-testid="fm-steady-mode-${req.mode ?? 'pace'}"]`);
    };
    const tick = () => {
      if (cancelled) return;
      const targetEl = resolveTarget();
      if (!targetEl || targetEl.hasAttribute('disabled')) {
        if ((req.target === 'feit-input' || req.target === 'split-input') && attempts < 10) {
          attempts += 1;
          frame = requestAnimationFrame(tick);
        }
        return;
      }
      setPendingFocus((cur) => (cur?.token === req.token ? null : cur));
      if (isRecoverableFocus(document.activeElement)) {
        focusElementSafely(targetEl);
        if ((req.target === 'split-input' || req.target === 'feit-input') && targetEl instanceof HTMLInputElement) {
          targetEl.select();
        }
      }
    };
    let frame = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [activeBundle, pendingFocus, projectionPending, search]);

  return { scheduleFocus, clearFocus, scheduleAnnounce, clearAnnounce, pendingAnnouncementText };
}
