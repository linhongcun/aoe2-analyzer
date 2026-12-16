import { useCallback, useEffect, useRef, useState } from 'react';
import type { ImperialGoldTierCardState } from '../../../domain/civFormations';
import { buildFormationsSearch, type FormationsSearchParams } from '../../../domain/formationRoute';
import { enemyToSearchParams } from './formationQueryParams';
import type { ProjectedFormationBundle } from './formationsLoader';

export interface GoldTierReceiptState {
  readonly search: string;
  readonly lines: readonly string[];
}

interface UseFormationGoldTierSwitchOptions {
  readonly search: string;
  readonly locationState: unknown;
  readonly navigationType: string;
  readonly displayedBundle: ProjectedFormationBundle | null;
  readonly activeBundle: ProjectedFormationBundle | null;
  readonly projectionPending: boolean;
  readonly editorOpen: boolean;
  readonly hasTotalError: boolean;
  readonly clearPreAdoptSnapshot: () => void;
  readonly clearTotalDraft: () => void;
  readonly setBatchAnnouncement: (text: string) => void;
  readonly navigateRouteParams: (params: FormationsSearchParams, replace?: boolean, state?: unknown, options?: { skipReplaceAnchor?: boolean }) => void;
}

function fmtGold(value: number): string {
  return value.toLocaleString('zh-CN', { maximumFractionDigits: 3 });
}

/** 帝王黄金档位单次原子 replace 切换、短回执与独立稳焦。 */
export function useFormationGoldTierSwitch({
  search,
  locationState,
  navigationType,
  displayedBundle,
  activeBundle,
  projectionPending,
  editorOpen,
  hasTotalError,
  clearPreAdoptSnapshot,
  clearTotalDraft,
  setBatchAnnouncement,
  navigateRouteParams,
}: UseFormationGoldTierSwitchOptions) {
  const [receiptState, setReceiptState] = useState<GoldTierReceiptState | null>(null);
  const focusRequestRef = useRef<{ search: string; tierId: string; routeId: string; top: number; cancelled: boolean } | null>(null);

  const handleSelectTier = useCallback(
    (card: Extract<ImperialGoldTierCardState, { readonly status: 'available' }>) => {
      const bundle = displayedBundle;
      const evaluation = bundle?.batch?.evaluation;
      const directed = bundle?.directed;
      if (!bundle || !evaluation || !directed) return;
      if (card.active || editorOpen || projectionPending || hasTotalError || evaluation.linkError) return;

      const currentN = evaluation.total;
      const nextN = currentN >= card.quote.minTotal ? currentN : Math.max(30, card.quote.minTotal);
      const enemyParams = !directed.enemyError && directed.enemy.mode !== 'none' ? enemyToSearchParams(directed.enemy) : {};
      const nextParams: FormationsSearchParams = {
        civ: directed.ourCiv,
        age: 4,
        route: card.targetRouteId,
        ...(card.targetPick ? { pick: card.targetPick } : {}),
        ...enemyParams,
        ...(nextN !== 30 ? { n: nextN } : {}),
      };

      const hadTemporaryState = Boolean(
        directed.adopted ||
        directed.tightActive ||
        directed.fieldDropActive ||
        directed.holdActive ||
        directed.activeTechIds.length ||
        evaluation.activeLocks.length ||
        evaluation.activePaidUnlockIds.length ||
        evaluation.activeCostTechIds.length ||
        bundle.batch?.production.isCustomQueue,
      );
      const receipts: string[] = [];
      if (directed.enemy.mode !== 'none') receipts.push('已保留对手主力，建议已更新。');
      if (hadTemporaryState) receipts.push('已清除上条路线的临时设置。');
      if (nextN !== currentN) receipts.push(`原兵量不足，已改为 ${nextN} 名。`);

      const source = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      focusRequestRef.current = {
        search: '',
        tierId: card.tierId,
        routeId: card.targetRouteId,
        top: source?.getBoundingClientRect().top ?? 0,
        cancelled: false,
      };
      clearPreAdoptSnapshot();
      clearTotalDraft();
      focusRequestRef.current.search = buildFormationsSearch(nextParams);
      setReceiptState({ search: focusRequestRef.current.search, lines: receipts });
      const priceText =
        card.quote.pricingStatus === 'exact' && card.quote.totals
          ? `${fmtGold(card.quote.totals.Gold)} 金`
          : card.quote.pricingStatus === 'unlock-required'
            ? '需确认解锁'
            : card.quote.pricingStatus === 'estimate'
              ? '估算'
              : '暂无法核费';
      setBatchAnnouncement(`已切换至${card.label}，${card.displayTitle}，${nextN} 名，${priceText}。${receipts.join('')}`);
      navigateRouteParams(nextParams, true, locationState, { skipReplaceAnchor: true });
    },
    [
      clearPreAdoptSnapshot,
      clearTotalDraft,
      displayedBundle,
      editorOpen,
      hasTotalError,
      locationState,
      navigateRouteParams,
      projectionPending,
      setBatchAnnouncement,
    ],
  );

  useEffect(() => {
    const request = focusRequestRef.current;
    if (!request || request.cancelled || request.search !== search || navigationType === 'POP' || projectionPending) return;
    if (!activeBundle || activeBundle.view.route.id !== request.routeId) return;
    let cancelled = false;
    const cancel = () => {
      cancelled = true;
      request.cancelled = true;
    };
    const frame = requestAnimationFrame(() => {
      if (cancelled || focusRequestRef.current !== request) return;
      focusRequestRef.current = null;
      const active = document.activeElement;
      if (active instanceof HTMLElement && active !== document.body && !active.dataset.testid?.startsWith('fm-tier-card-')) return;
      const target = document.querySelector<HTMLButtonElement>(`[data-testid="fm-tier-card-${request.tierId}"]`);
      if (!target) return;
      target.focus({ preventScroll: true });
      const rect = target.getBoundingClientRect();
      const delta = rect.top - request.top;
      const topbarBottom = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
      if (rect.top < topbarBottom + 8 || Math.abs(delta) > 2) window.scrollBy(0, delta);
    });
    window.addEventListener('wheel', cancel, { passive: true, once: true });
    window.addEventListener('touchmove', cancel, { passive: true, once: true });
    window.addEventListener('pointerdown', cancel, { passive: true, once: true });
    window.addEventListener('keydown', cancel, { once: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('wheel', cancel);
      window.removeEventListener('touchmove', cancel);
      window.removeEventListener('pointerdown', cancel);
      window.removeEventListener('keydown', cancel);
    };
  }, [activeBundle, navigationType, projectionPending, search]);

  return {
    handleSelectTier,
    tierReceipts: receiptState && receiptState.search === search ? receiptState.lines : [],
  };
}
