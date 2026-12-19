import { useCallback, useEffect, useRef } from 'react';
import type { RelicIncomeLoadState } from '../../shared/hooks/useRelicIncomeData';

export type RelicRetryOrigin = 'panel' | 'summary';

interface RetryFocusIntent {
  origin: RelicRetryOrigin;
  search: string;
  moved: boolean;
  focused: boolean;
  element: HTMLElement | null;
}

/** 记录重试按钮发起位置；成功后只在焦点未曾移开且仍是同一方案时按规格回焦。 */
export function useRelicRetryFocus({
  relic,
  expanded,
  search,
  summaryTitleId,
}: {
  relic: RelicIncomeLoadState;
  expanded: boolean;
  search: string;
  summaryTitleId: string;
}) {
  const intentRef = useRef<RetryFocusIntent | null>(null);

  const retryFrom = useCallback(
    (origin: RelicRetryOrigin, element: HTMLElement | null) => {
      if (relic.loading) return;
      intentRef.current = {
        origin,
        search,
        moved: false,
        focused: Boolean(element && typeof document !== 'undefined' && document.activeElement === element),
        element,
      };
      relic.retry();
    },
    [relic, search],
  );

  const noteRetryBlur = useCallback((origin: RelicRetryOrigin, element: HTMLElement | null) => {
    const intent = intentRef.current;
    if (!intent || intent.origin !== origin || intent.element !== element) return;
    queueMicrotask(() => {
      if (intentRef.current !== intent || !element) return;
      if (element.isConnected && document.activeElement !== element) {
        intent.focused = false;
        intent.moved = true;
      }
    });
  }, []);

  const noteRetryFocus = useCallback((origin: RelicRetryOrigin, element: HTMLElement | null) => {
    const intent = intentRef.current;
    if (!intent || intent.origin !== origin || intent.element !== element) return;
    intent.focused = true;
    intent.moved = false;
  }, []);

  useEffect(() => {
    if (relic.status !== 'ready') return;
    const intent = intentRef.current;
    if (!intent) return;
    intentRef.current = null;
    if (!intent.focused || intent.moved || intent.search !== search) return;
    const targetId = intent.origin === 'summary' ? summaryTitleId : expanded ? 'production-supply-relics' : 'production-supply-toggle';
    requestAnimationFrame(() => {
      document.getElementById(targetId)?.focus();
    });
  }, [expanded, relic.status, search, summaryTitleId]);

  return { retryFrom, noteRetryBlur, noteRetryFocus };
}
