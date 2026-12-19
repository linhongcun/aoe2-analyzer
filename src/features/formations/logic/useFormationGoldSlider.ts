import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import type {
  CivFormationRoute,
  FormationCatalog,
  ImperialGoldTierId,
  ImperialGoldTierSlot,
  ImperialGoldTiersProjection,
} from '../../../domain/civFormations';
import { FORMATION_BATCH_DEFAULT_TOTAL } from '../../../domain/formationBatchAlloc';
import { buildFormationsSearch, type FormationsSearchParams } from '../../../domain/formationRoute';
import { batchToSearchParams, fmtVal, serializeBatchKey } from './formationQueryParams';
import { getCachedProjectedBundle, projectFormationBundleCached, type CivFormationsModule, type ProjectedFormationBundle } from './formationsLoader';

const TIER_SHORT_LABEL: Record<ImperialGoldTierId, string> = { low: '缺金', balanced: '常规', high: '充裕' };
type AvailableSlot = Extract<ImperialGoldTierSlot, { readonly status: 'available' }>;

interface GoldDragSnapshot {
  readonly pointerId: number;
  readonly captureEl: HTMLElement;
  readonly startTierId: ImperialGoldTierId | null;
  readonly startTotal: number;
  readonly startScrollY: number;
  readonly trackLeft: number;
  readonly trackWidth: number;
  previewTierId: ImperialGoldTierId | null;
}

interface PreviewState {
  readonly tierId: ImperialGoldTierId;
  readonly expectedSearch: string | null;
  readonly bundle: ProjectedFormationBundle;
}

interface UseFormationGoldSliderOptions {
  readonly civEn: string;
  readonly search: string;
  readonly disabled: boolean;
  readonly activeBundle: ProjectedFormationBundle | null;
  readonly projectionError: boolean;
  readonly goldTiers: ImperialGoldTiersProjection | null;
  readonly allRoutes: readonly CivFormationRoute[] | null;
  readonly formationsData: CivFormationsModule | null;
  readonly catalog: FormationCatalog | null;
  readonly onCommitNavigation: (params: FormationsSearchParams) => void;
  readonly onMinTotalLift: (nextSearch: string, minTotal: number, nextN: number) => void;
  readonly onClearMinTotalLift: () => void;
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

function formatPriceAnnouncement(slot: AvailableSlot, bundle: ProjectedFormationBundle | null): string {
  const ev = bundle?.batch.evaluation ?? slot.quote;
  const title = bundle?.batch.displayTitle ?? slot.displayTitle;
  const summary =
    ev.pricingStatus === 'exact' && ev.totals ? `训练用金 ${fmtVal(ev.totals.Gold)} 金`
    : ev.pricingStatus === 'unlock-required' ? `需先确认${ev.missingUnlocks.map((u) => u.zh).join('、')}`
    : ev.pricingStatus === 'estimate' ? '估算'
    : '当前搭配暂时无法核费';
  return `${TIER_SHORT_LABEL[slot.tierId]}，${title}，${ev.total} 名，${summary}`;
}

function releaseCapture(el: HTMLElement, pointerId: number): void {
  try {
    if (el.hasPointerCapture(pointerId)) el.releasePointerCapture(pointerId);
  } catch { /* ignore */ }
}

export function useFormationGoldSlider({
  civEn, search, disabled, activeBundle, projectionError, goldTiers, allRoutes,
  formationsData, catalog, onCommitNavigation, onMinTotalLift, onClearMinTotalLift,
}: UseFormationGoldSliderOptions) {
  const availableSlots: readonly AvailableSlot[] = useMemo(() => goldTiers?.availableSlots ?? [], [goldTiers]);
  const activeTierId = goldTiers?.activeTierId ?? null;
  const currentTotal = activeBundle?.batch.evaluation.total ?? FORMATION_BATCH_DEFAULT_TOTAL;

  const trackRef = useRef<HTMLDivElement>(null);
  const sliderRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<GoldDragSnapshot | null>(null);
  const previewSeqRef = useRef(0);
  const suppressClickRef = useRef(false);
  const cancellingRef = useRef(false);

  const [isDragging, setIsDragging] = useState(false);
  const [dragVisualPct, setDragVisualPct] = useState<number | null>(null);
  const [dragTierId, setDragTierId] = useState<ImperialGoldTierId | null>(null);
  const [previewState, setPreviewState] = useState<PreviewState | null>(null);
  const [sliderAnnouncement, setSliderAnnouncement] = useState('');

  const effectivePreview =
    previewState && !projectionError && (previewState.expectedSearch === null || (previewState.expectedSearch === search && !activeBundle))
      ? previewState
      : null;

  const slotForTier = useCallback((tierId: ImperialGoldTierId) => availableSlots.find((s) => s.tierId === tierId), [availableSlots]);
  const nearestSlot = useCallback(
    (p: number) => {
      if (!availableSlots.length) return undefined;
      if (availableSlots.length === 1) return availableSlots[0];
      return availableSlots[clamp(Math.round(clamp(p, 0, 1) * (availableSlots.length - 1)), 0, availableSlots.length - 1)];
    },
    [availableSlots],
  );

  const startPreviewForTier = useCallback(
    (tierId: ImperialGoldTierId, pointerId: number, startTotal: number) => {
      const slot = slotForTier(tierId);
      const targetRoute = slot && allRoutes ? allRoutes.find((r) => r.id === slot.targetRouteId) : null;
      if (!slot || !formationsData || !catalog || !targetRoute) return;
      const targetMin = slot.options[0]?.unitIds.length ?? slot.quote.minTotal;
      const previewTotal = startTotal >= targetMin ? startTotal : Math.max(FORMATION_BATCH_DEFAULT_TOTAL, targetMin);
      const batchQuery = { kind: 'valid' as const, values: { total: previewTotal, hasExplicitTotal: previewTotal !== FORMATION_BATCH_DEFAULT_TOTAL } };
      const batchKey = serializeBatchKey(batchQuery);
      const cached = getCachedProjectedBundle(civEn, 4, targetRoute.id, slot.targetPick, catalog, batchKey, 'default');
      const seq = ++previewSeqRef.current;
      if (cached) { setPreviewState({ tierId, expectedSearch: null, bundle: cached }); return; }
      void projectFormationBundleCached(
        formationsData, civEn, targetRoute, slot.targetPick, slot.targetPick || null,
        { batchKey, queueKey: 'default', batchQuery, queueQuery: { kind: 'default' } }, catalog,
      ).then(
        (bundle) => { if (dragRef.current?.pointerId === pointerId && previewSeqRef.current === seq) setPreviewState({ tierId, expectedSearch: null, bundle }); },
        () => { /* real navigation handles errors */ },
      );
    },
    [allRoutes, catalog, civEn, formationsData, slotForTier],
  );

  const commitTier = useCallback(
    (tierId: ImperialGoldTierId, fromTotal: number, focusSliderAfterCandidate = false) => {
      if (disabled) return;
      const slot = slotForTier(tierId);
      if (!slot) return;
      if (activeTierId === tierId && !goldTiers?.isCandidateView) { setPreviewState(null); return; }
      const firstOpt = slot.options[0];
      const targetRouteId = firstOpt?.routeId ?? slot.targetRouteId;
      const targetPick = firstOpt?.pick ?? slot.targetPick;
      const targetMin = firstOpt?.unitIds.length ?? slot.quote.minTotal;
      const lifted = fromTotal < targetMin;
      const nextTotal = lifted ? Math.max(FORMATION_BATCH_DEFAULT_TOTAL, targetMin) : fromTotal;
      const nextParams: FormationsSearchParams = { civ: civEn, age: 4, route: targetRouteId, ...(targetPick ? { pick: targetPick } : {}), ...batchToSearchParams({ total: nextTotal }) };
      const nextSearch = buildFormationsSearch(nextParams);
      if (lifted) onMinTotalLift(nextSearch, targetMin, nextTotal);
      else onClearMinTotalLift();
      setPreviewState((prev) => (prev && prev.tierId === tierId ? { ...prev, expectedSearch: nextSearch } : null));
      setSliderAnnouncement(formatPriceAnnouncement(slot, previewState?.tierId === tierId ? previewState.bundle : null));
      onCommitNavigation(nextParams);
      if (focusSliderAfterCandidate) requestAnimationFrame(() => sliderRef.current?.focus({ preventScroll: true }));
    },
    [activeTierId, civEn, disabled, goldTiers?.isCandidateView, onClearMinTotalLift, onCommitNavigation, onMinTotalLift, previewState, slotForTier],
  );

  const cancelDrag = useCallback(() => {
    const snap = dragRef.current;
    if (!snap) return;
    dragRef.current = null;
    previewSeqRef.current += 1;
    cancellingRef.current = true;
    releaseCapture(snap.captureEl, snap.pointerId);
    setDragVisualPct(null);
    setDragTierId(null);
    setPreviewState(null);
    setIsDragging(false);
    if (typeof window !== 'undefined' && Math.abs(window.scrollY - snap.startScrollY) > 1) window.scrollTo(0, snap.startScrollY);
    cancellingRef.current = false;
  }, []);

  useEffect(() => {
    if (!isDragging) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); cancelDrag(); } };
    document.addEventListener('keydown', onKeyDown, { capture: true });
    window.addEventListener('blur', cancelDrag);
    return () => { document.removeEventListener('keydown', onKeyDown, { capture: true }); window.removeEventListener('blur', cancelDrag); };
  }, [cancelDrag, isDragging]);

  const onHitPointerDown = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      if (!e.isPrimary || e.button !== 0 || dragRef.current || disabled || !availableSlots.length) return;
      const rect = trackRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return;
      e.preventDefault();
      sliderRef.current?.focus({ preventScroll: true });
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      const p = clamp((e.clientX - rect.left) / rect.width, 0, 1);
      const target = nearestSlot(p);
      const startTierId = goldTiers?.isCandidateView ? null : activeTierId;
      const snap: GoldDragSnapshot = {
        pointerId: e.pointerId, captureEl: e.currentTarget, startTierId, startTotal: currentTotal,
        startScrollY: typeof window !== 'undefined' ? window.scrollY : 0, trackLeft: rect.left, trackWidth: rect.width, previewTierId: target?.tierId ?? startTierId,
      };
      dragRef.current = snap;
      setIsDragging(true);
      setDragVisualPct(p * 100);
      setDragTierId(snap.previewTierId);
      if (target && target.tierId !== startTierId) startPreviewForTier(target.tierId, e.pointerId, currentTotal);
    },
    [activeTierId, availableSlots.length, currentTotal, disabled, goldTiers?.isCandidateView, nearestSlot, startPreviewForTier],
  );

  const onHitPointerMove = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      const snap = dragRef.current;
      if (!snap || snap.pointerId !== e.pointerId) return;
      const p = clamp((e.clientX - snap.trackLeft) / snap.trackWidth, 0, 1);
      setDragVisualPct(p * 100);
      const next = nearestSlot(p);
      if (!next || next.tierId === snap.previewTierId) return;
      snap.previewTierId = next.tierId;
      setDragTierId(next.tierId);
      if (next.tierId === snap.startTierId) { previewSeqRef.current += 1; setPreviewState(null); }
      else startPreviewForTier(next.tierId, e.pointerId, snap.startTotal);
    },
    [nearestSlot, startPreviewForTier],
  );

  const onHitPointerUp = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      const snap = dragRef.current;
      if (!snap || snap.pointerId !== e.pointerId) return;
      const finalSlot = nearestSlot(clamp((e.clientX - snap.trackLeft) / snap.trackWidth, 0, 1));
      dragRef.current = null;
      previewSeqRef.current += 1;
      cancellingRef.current = true;
      setDragVisualPct(null);
      setDragTierId(null);
      setIsDragging(false);
      if (!finalSlot || finalSlot.tierId === snap.startTierId) setPreviewState(null);
      else commitTier(finalSlot.tierId, snap.startTotal, snap.startTierId === null);
      releaseCapture(snap.captureEl, snap.pointerId);
      cancellingRef.current = false;
      suppressClickRef.current = true;
      requestAnimationFrame(() => { suppressClickRef.current = false; });
    },
    [commitTier, nearestSlot],
  );

  const onSliderKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      if (disabled || !availableSlots.length || goldTiers?.isCandidateView) return;
      const curIdx = availableSlots.findIndex((s) => s.tierId === activeTierId);
      if (curIdx < 0) return;
      const max = availableSlots.length - 1;
      const nextIdx =
        e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? Math.max(0, curIdx - 1)
        : e.key === 'ArrowRight' || e.key === 'ArrowUp' ? Math.min(max, curIdx + 1)
        : e.key === 'Home' ? 0
        : e.key === 'End' ? max
        : -1;
      if (nextIdx < 0) return;
      e.preventDefault();
      if (nextIdx !== curIdx && availableSlots[nextIdx]) commitTier(availableSlots[nextIdx]!.tierId, currentTotal, false);
    },
    [activeTierId, availableSlots, commitTier, currentTotal, disabled, goldTiers?.isCandidateView],
  );

  return {
    isDragging,
    dragVisualPct,
    previewBundle: effectivePreview?.bundle ?? null,
    previewTierId: effectivePreview?.tierId ?? (isDragging ? dragTierId : null),
    sliderAnnouncement,
    trackRef,
    sliderRef,
    onHitPointerDown,
    onHitPointerMove,
    onHitPointerUp,
    onHitPointerCancel: useCallback((e: PointerEvent<HTMLDivElement>) => { if (dragRef.current?.pointerId === e.pointerId) cancelDrag(); }, [cancelDrag]),
    onHitLostPointerCapture: useCallback((e: PointerEvent<HTMLDivElement>) => { if (!cancellingRef.current && dragRef.current?.pointerId === e.pointerId) cancelDrag(); }, [cancelDrag]),
    onHitClick: useCallback((e: MouseEvent<HTMLDivElement>) => { if (suppressClickRef.current) { e.preventDefault(); e.stopPropagation(); } }, []),
    onSliderKeyDown,
    onSelectTick: useCallback((tierId: ImperialGoldTierId) => { if (!disabled) commitTier(tierId, currentTotal, false); }, [commitTier, currentTotal, disabled]),
  };
}
