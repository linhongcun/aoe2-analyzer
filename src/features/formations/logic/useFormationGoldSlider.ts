import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import type {
  CivFormationRoute, FormationCatalog, ImperialGoldTierId, ImperialGoldTierSlot, ImperialGoldTiersProjection,
} from '../../../domain/civFormations';
import { FORMATION_AGE_DEFAULT_POP } from '../../../domain/formationBatchAlloc';
import { serializeTrialPopKey, type FormationTrialPopQuery } from '../../../domain/formationBatchRoute';
import { buildFormationsSearch, type FormationsSearchParams } from '../../../domain/formationRoute';
import { batchToSearchParams, fmtVal, serializeBatchKey, steadyToSearchParams } from './formationQueryParams';
import { serializeFormationSteadyKey, type FormationSteadyQuery } from '../../../domain/formationSteadyRoute';
import type { ProductionCalculateOptions } from '../../../domain/productionSupplyTypes';
import { formationMinPopForUnits, getCachedProjectedBundle, projectFormationBundleCached, type CivFormationsModule, type ProjectedFormationBundle } from './formationsLoader';
import { useScopedAnnouncement } from './useScopedAnnouncement';

const TIER_SHORT_LABEL: Record<ImperialGoldTierId, string> = { low: '缺金', balanced: '常规', high: '充裕' };
type AvailableSlot = Extract<ImperialGoldTierSlot, { readonly status: 'available' }>;

interface GoldDragSnapshot {
  readonly pointerId: number; readonly captureEl: HTMLElement; readonly startTierId: ImperialGoldTierId | null;
  readonly startTotal: number; readonly startScrollY: number; readonly trackLeft: number; readonly trackWidth: number;
  previewTierId: ImperialGoldTierId | null;
}
interface PreviewState { readonly tierId: ImperialGoldTierId; readonly expectedSearch: string | null; readonly bundle: ProjectedFormationBundle; }

interface UseFormationGoldSliderOptions {
  readonly civEn: string; readonly search: string; readonly disabled: boolean;
  readonly activeBundle: ProjectedFormationBundle | null; readonly projectionPending: boolean; readonly projectionError: boolean;
  readonly goldTiers: ImperialGoldTiersProjection | null; readonly allRoutes: readonly CivFormationRoute[] | null;
  readonly formationsData: CivFormationsModule | null; readonly catalog: FormationCatalog | null;
  readonly steadyQuery: FormationSteadyQuery;
  readonly trialPopQuery?: FormationTrialPopQuery;
  readonly relicKey?: string;
  readonly productionOptions?: ProductionCalculateOptions;
  readonly relicBlocked?: boolean;
  readonly announcementSuppressed: boolean;
  readonly onAnnounce: () => void;
  readonly onCommitNavigation: (params: FormationsSearchParams) => void;
  readonly onMinTotalLift: (nextSearch: string, minTotal: number, nextN: number, fromTotal?: number) => void;
  readonly onClearMinTotalLift: () => void;
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

function formatPriceAnnouncement(slot: AvailableSlot, bundle: ProjectedFormationBundle | null): string {
  const ev = bundle?.batch.evaluation ?? slot.quote;
  const summary =
    ev.pricingStatus === 'exact' && ev.totals ? `训练用金 ${fmtVal(ev.totals.Gold)} 金`
    : ev.pricingStatus === 'unlock-required' ? `需先确认${ev.missingUnlocks.map((u) => u.zh).join('、')}`
    : ev.pricingStatus === 'estimate' ? '估算' : '当前搭配暂时无法核费';
  return `${TIER_SHORT_LABEL[slot.tierId]}，${bundle?.batch.displayTitle ?? slot.displayTitle}，${ev.total} 人口，${summary}`;
}

function releaseCapture(el: HTMLElement, pointerId: number): void {
  try { if (el.hasPointerCapture(pointerId)) el.releasePointerCapture(pointerId); } catch { /* ignore */ }
}

export function useFormationGoldSlider({
  civEn, search, disabled, activeBundle, projectionPending, projectionError, goldTiers, allRoutes,
  formationsData, catalog, steadyQuery, trialPopQuery, relicKey = 'relic:none', productionOptions, relicBlocked = false,
  announcementSuppressed, onAnnounce, onCommitNavigation, onMinTotalLift, onClearMinTotalLift,
}: UseFormationGoldSliderOptions) {
  const availableSlots: readonly AvailableSlot[] = useMemo(() => goldTiers?.availableSlots ?? [], [goldTiers]);
  const activeTierId = goldTiers?.activeTierId ?? null;
  const activeTrialTotal = trialPopQuery?.kind === 'valid' ? trialPopQuery.total : undefined;
  const currentTotal = activeTrialTotal ?? FORMATION_AGE_DEFAULT_POP[4];
  const transitionSteadyQuery = useMemo<FormationSteadyQuery>(() => {
    if (steadyQuery.kind !== 'valid' || steadyQuery.values.mode !== 'bldg') return steadyQuery;
    const v = steadyQuery.values;
    return {
      kind: 'valid',
      values: {
        ...v,
        mode: 'pace',
        paceMinutes: 3,
        sites: [],
        requiresQueue: false,
      },
    };
  }, [steadyQuery]);
  const transitionSteadyKey = useMemo(() => serializeFormationSteadyKey(transitionSteadyQuery), [transitionSteadyQuery]);
  const transitionSteadyParams = useMemo(() => steadyToSearchParams(transitionSteadyQuery, civEn), [civEn, transitionSteadyQuery]);

  const trackRef = useRef<HTMLDivElement>(null), sliderRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<GoldDragSnapshot | null>(null);
  const previewSeqRef = useRef(0), suppressClickRef = useRef(false), cancellingRef = useRef(false);

  const [isDragging, setIsDragging] = useState(false);
  const [dragVisualPct, setDragVisualPct] = useState<number | null>(null);
  const [dragTierId, setDragTierId] = useState<ImperialGoldTierId | null>(null);
  const [previewState, setPreviewState] = useState<PreviewState | null>(null);
  const { activePayload: announcedTierId, announce: announceTier, clear: clearGoldAnnouncement } = useScopedAnnouncement<ImperialGoldTierId>(search);

  const effectivePreview = previewState && !projectionError && (previewState.expectedSearch === null || (previewState.expectedSearch === search && !activeBundle)) ? previewState : null;
  const slotForTier = useCallback((tierId: ImperialGoldTierId) => availableSlots.find((s) => s.tierId === tierId), [availableSlots]);
  const announcementSlot = announcedTierId && !announcementSuppressed && activeBundle && !projectionPending && !projectionError && activeTierId === announcedTierId
    ? slotForTier(announcedTierId)
    : undefined;
  const sliderAnnouncement = announcementSlot && activeBundle ? formatPriceAnnouncement(announcementSlot, activeBundle) : '';
  const nearestSlot = useCallback((p: number) =>
    !availableSlots.length ? undefined : availableSlots.length === 1 ? availableSlots[0] : availableSlots[clamp(Math.round(clamp(p, 0, 1) * (availableSlots.length - 1)), 0, availableSlots.length - 1)],
  [availableSlots]);

  const startPreviewForTier = useCallback((tierId: ImperialGoldTierId, pointerId: number, startTotal: number) => {
    if (relicBlocked) return;
    const slot = slotForTier(tierId);
    const targetRoute = slot && allRoutes ? allRoutes.find((r) => r.id === slot.targetRouteId) : null;
    if (!slot || !formationsData || !catalog || !targetRoute) return;
    const targetUnits = slot.options[0]?.unitIds ?? [];
    const targetMin = targetUnits.length ? formationMinPopForUnits(catalog, targetUnits, targetRoute.batchRoleOverrides) : slot.quote.minTotal;
    const batchQuery = { kind: 'valid' as const, values: { hasExplicitTotal: false as const } };
    const previewTrialPopQuery: FormationTrialPopQuery = activeTrialTotal !== undefined
      ? { kind: 'valid', total: Math.max(startTotal, targetMin) }
      : { kind: 'absent' };
    const batchKey = `${serializeBatchKey(batchQuery)}|${serializeTrialPopKey(previewTrialPopQuery)}`;
    const cached = getCachedProjectedBundle(civEn, 4, targetRoute.id, slot.targetPick, catalog, batchKey, 'default', transitionSteadyKey, relicKey);
    const seq = ++previewSeqRef.current;
    if (cached) { setPreviewState({ tierId, expectedSearch: null, bundle: cached }); return; }
    void projectFormationBundleCached(
      formationsData, civEn, targetRoute, slot.targetPick, slot.targetPick || null,
      { batchKey, queueKey: 'default', steadyKey: transitionSteadyKey, relicKey, batchQuery, queueQuery: { kind: 'default' }, steadyQuery: transitionSteadyQuery, trialPopQuery: previewTrialPopQuery, productionOptions, relicBlocked },
      catalog,
    ).then(
      (bundle) => { if (dragRef.current?.pointerId === pointerId && previewSeqRef.current === seq) setPreviewState({ tierId, expectedSearch: null, bundle }); },
      () => {},
    );
  }, [activeTrialTotal, allRoutes, catalog, civEn, formationsData, productionOptions, relicBlocked, relicKey, slotForTier, transitionSteadyKey, transitionSteadyQuery]);

  const commitTier = useCallback((tierId: ImperialGoldTierId, fromTotal: number, focusSliderAfterCandidate = false) => {
    if (disabled || relicBlocked) return;
    const slot = slotForTier(tierId);
    if (!slot) return;
    if (activeTierId === tierId && !goldTiers?.isCandidateView) { setPreviewState(null); return; }
    const firstOpt = slot.options[0];
    const targetRouteId = firstOpt?.routeId ?? slot.targetRouteId, targetPick = firstOpt?.pick ?? slot.targetPick;
    const targetRoute = allRoutes?.find((r) => r.id === targetRouteId);
    const targetMin = firstOpt && catalog ? formationMinPopForUnits(catalog, firstOpt.unitIds, targetRoute?.batchRoleOverrides) : slot.quote.minTotal;
    const manual = activeTrialTotal !== undefined;
    const lifted = manual && fromTotal < targetMin;
    const nextTotal = lifted ? targetMin : fromTotal;
    const nextParams: FormationsSearchParams = {
      civ: civEn, age: 4, route: targetRouteId, ...(targetPick ? { pick: targetPick } : {}),
      ...(manual ? batchToSearchParams({ total: nextTotal, age: 4, explicitTotal: true }) : {}),
      ...transitionSteadyParams,
    };
    const nextSearch = buildFormationsSearch(nextParams);
    if (lifted) onMinTotalLift(nextSearch, targetMin, nextTotal, fromTotal); else onClearMinTotalLift();
    setPreviewState((prev) => (prev && prev.tierId === tierId ? { ...prev, expectedSearch: nextSearch } : null));
    announceTier(nextSearch, tierId);
    onAnnounce();
    onCommitNavigation(nextParams);
    if (focusSliderAfterCandidate) requestAnimationFrame(() => sliderRef.current?.focus({ preventScroll: true }));
  }, [activeTierId, activeTrialTotal, allRoutes, announceTier, catalog, civEn, disabled, goldTiers?.isCandidateView, onAnnounce, onClearMinTotalLift, onCommitNavigation, onMinTotalLift, relicBlocked, slotForTier, transitionSteadyParams]);

  const cancelDrag = useCallback(() => {
    const snap = dragRef.current;
    if (!snap) return;
    dragRef.current = null; previewSeqRef.current += 1; cancellingRef.current = true;
    releaseCapture(snap.captureEl, snap.pointerId);
    setDragVisualPct(null); setDragTierId(null); setPreviewState(null); setIsDragging(false);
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

  const onHitPointerDown = useCallback((e: PointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary || e.button !== 0 || dragRef.current || disabled || !availableSlots.length) return;
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    e.preventDefault();
    sliderRef.current?.focus({ preventScroll: true });
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    const p = clamp((e.clientX - rect.left) / rect.width, 0, 1);
    const target = nearestSlot(p);
    const startTierId = goldTiers?.isCandidateView ? null : activeTierId;
    dragRef.current = { pointerId: e.pointerId, captureEl: e.currentTarget, startTierId, startTotal: currentTotal, startScrollY: typeof window !== 'undefined' ? window.scrollY : 0, trackLeft: rect.left, trackWidth: rect.width, previewTierId: target?.tierId ?? startTierId };
    setIsDragging(true); setDragVisualPct(p * 100); setDragTierId(dragRef.current.previewTierId);
    if (target && target.tierId !== startTierId) startPreviewForTier(target.tierId, e.pointerId, currentTotal);
  }, [activeTierId, availableSlots.length, currentTotal, disabled, goldTiers?.isCandidateView, nearestSlot, startPreviewForTier]);

  const onHitPointerMove = useCallback((e: PointerEvent<HTMLDivElement>) => {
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
  }, [nearestSlot, startPreviewForTier]);

  const onHitPointerUp = useCallback((e: PointerEvent<HTMLDivElement>) => {
    const snap = dragRef.current;
    if (!snap || snap.pointerId !== e.pointerId) return;
    const finalSlot = nearestSlot(clamp((e.clientX - snap.trackLeft) / snap.trackWidth, 0, 1));
    dragRef.current = null; previewSeqRef.current += 1; cancellingRef.current = true;
    setDragVisualPct(null); setDragTierId(null); setIsDragging(false);
    if (!finalSlot || finalSlot.tierId === snap.startTierId) setPreviewState(null);
    else commitTier(finalSlot.tierId, snap.startTotal, snap.startTierId === null);
    releaseCapture(snap.captureEl, snap.pointerId);
    cancellingRef.current = false; suppressClickRef.current = true;
    requestAnimationFrame(() => { suppressClickRef.current = false; });
  }, [commitTier, nearestSlot]);

  const onSliderKeyDown = useCallback((e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled || !availableSlots.length || goldTiers?.isCandidateView) return;
    const curIdx = availableSlots.findIndex((s) => s.tierId === activeTierId);
    if (curIdx < 0) return;
    const max = availableSlots.length - 1;
    const nextIdx = e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? Math.max(0, curIdx - 1)
      : e.key === 'ArrowRight' || e.key === 'ArrowUp' ? Math.min(max, curIdx + 1)
      : e.key === 'Home' ? 0 : e.key === 'End' ? max : -1;
    if (nextIdx < 0) return;
    e.preventDefault();
    if (nextIdx !== curIdx && availableSlots[nextIdx]) commitTier(availableSlots[nextIdx]!.tierId, currentTotal, false);
  }, [activeTierId, availableSlots, commitTier, currentTotal, disabled, goldTiers?.isCandidateView]);

  return {
    isDragging, dragVisualPct, previewBundle: effectivePreview?.bundle ?? null, previewTierId: effectivePreview?.tierId ?? (isDragging ? dragTierId : null),
    sliderAnnouncement, clearGoldAnnouncement, trackRef, sliderRef, onHitPointerDown, onHitPointerMove, onHitPointerUp,
    onHitPointerCancel: useCallback((e: PointerEvent<HTMLDivElement>) => { if (dragRef.current?.pointerId === e.pointerId) cancelDrag(); }, [cancelDrag]),
    onHitLostPointerCapture: useCallback((e: PointerEvent<HTMLDivElement>) => { if (!cancellingRef.current && dragRef.current?.pointerId === e.pointerId) cancelDrag(); }, [cancelDrag]),
    onHitClick: useCallback((e: MouseEvent<HTMLDivElement>) => { if (suppressClickRef.current) { e.preventDefault(); e.stopPropagation(); } }, []),
    onSliderKeyDown,
    onSelectTick: useCallback((tierId: ImperialGoldTierId) => { if (!disabled) commitTier(tierId, currentTotal, false); }, [commitTier, currentTotal, disabled]),
  };
}
