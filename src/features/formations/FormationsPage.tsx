import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { useLastRouteTransition } from '../../shared/utils/navigationEntry';
import { useRouteScrollContext } from '../../shared/utils/routeScrollOwner';
import type { CivFormationRoute, FormalLineupOption, ImperialGoldTierId } from '../../domain/civFormations';
import { FORMATION_AGE_DEFAULT_POP } from '../../domain/formationBatchAlloc';
import type { FormationBackfillReceipt } from '../../domain/formationProductionOrigin';
import type { SameCivSteadyAlternative } from '../../domain/formationSteadyAnalysis';
import { buildFormationsSearch, formationAnchor, type FormationsSearchParams } from '../../domain/formationRoute';
import { Icon } from '../../shared/ui/Icon';
import { ToolPageHeader } from '../../shared/ui/ToolPageHeader';
import { FormationCopyLink } from './components/FormationCopyLink';
import { FormationsResultContent } from './components/FormationsResultContent';
import { InvalidBatchLinkBanner } from './components/FormationStateCards';
import { FormationTopControls } from './components/FormationTopControls';
import { batchToSearchParams, buildDisplayedFormationShareParams, sanitizeSteadyValuesForLineupSwitch, steadyToSearchParams } from './logic/formationQueryParams';
import { findFirstImperialTierTarget, formationMinPopForUnits, minTotalForRouteLineup } from './logic/formationsLoader';
import { useFormationAgeViewport } from './logic/useFormationAgeViewport';
import { useFormationGoldSlider } from './logic/useFormationGoldSlider';
import { useFormationsBatchControls } from './logic/useFormationsBatchControls';
import { useFormationsOrigin, type FormationAge } from './logic/useFormationsOrigin';
import { useFormationsProjection } from './logic/useFormationsProjection';
import { useFormationsReturn } from './logic/useFormationsReturn';
import './formations.css';
import './formations-slider.css';
import './formations-details.css';
import './formations-steady.css';

const AGE_FULL_ZH = { 2: '封建时代', 3: '城堡时代', 4: '帝王时代' } as const;
function stripStateKeys(state: unknown, keys: readonly string[]): unknown {
  if (!state || typeof state !== 'object') return state;
  const obj = state as Record<string, unknown>;
  if (!keys.some((k) => k in obj)) return state;
  const rest = { ...obj };
  for (const k of keys) delete rest[k];
  return Object.keys(rest).length > 0 ? rest : null;
}
const stripFocusRouteState = (state: unknown) => stripStateKeys(state, ['focusFormationRoute', 'focusUnlockTechId']);
const stripBackfillReceiptState = (state: unknown) => stripStateKeys(state, ['formationBackfillReceipt']);

function resolveTierSwitch(routes: readonly CivFormationRoute[], age: FormationAge, rememberedTier: ImperialGoldTierId | null, catalog: ReturnType<typeof useFormationsProjection>['catalog']) {
  if (age === 4 && rememberedTier) {
    const target = findFirstImperialTierTarget(routes, rememberedTier, catalog);
    if (target) return { routeId: target.routeId, pick: target.pick || undefined, minTotal: target.minTotal };
  }
  return { routeId: undefined, pick: undefined, minTotal: minTotalForRouteLineup(routes.find((r) => r.age === age && r.candidate !== true), '', catalog) };
}

export default function FormationsPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const lastTransition = useLastRouteTransition();
  const { transitionSeq, isTransitionCancelled, subscribeTransitionCancel, claimOwner, completeOwnerScroll } = useRouteScrollContext();
  const rootRef = useRef<HTMLElement>(null);
  const [initialLocationKey] = useState(() => location.key);
  const [enteredFromProductionReturn] = useState(() =>
    Boolean(
      lastTransition?.navType === 'PUSH' &&
      lastTransition.from?.pathname === '/production' &&
      lastTransition.from.search &&
      new URLSearchParams(lastTransition.from.search).has('fm'),
    ),
  );

  const rawBackfillForRelic = (location.state as { formationBackfillReceipt?: FormationBackfillReceipt } | null)?.formationBackfillReceipt ?? null;
  const [supplyPanelOpenByScope, setSupplyPanelOpenByScope] = useState<Record<string, boolean>>({});
  const [seenAutoOpenKey, setSeenAutoOpenKey] = useState('');
  const isSupplyOpenForScope = useCallback(
    (scope: string) => Boolean(scope && (supplyPanelOpenByScope[scope] || rawBackfillForRelic?.hasSupplyChanges)),
    [rawBackfillForRelic?.hasSupplyChanges, supplyPanelOpenByScope],
  );
  const proj = useFormationsProjection(location.search, isSupplyOpenForScope);
  const {
    queryState, ageInvalid, queryAge, activeCivEn, activeCiv, formationsData, catalog, allRoutes,
    explicitRouteId, routeInvalid, effectiveAge, formalRoutes, activeRoute, canonicalPick,
    activeBundle, displayedBundle, projectionPending, projectionError, anyResourceError, handleRetry, clearRetryingCiv, steadyQuery,
    supplyScopeKey,
  } = proj;
  const receiptAutoOpenKey = supplyScopeKey && rawBackfillForRelic?.hasSupplyChanges ? `${supplyScopeKey}|${rawBackfillForRelic.receiptId ?? 'rs'}` : '';
  if (receiptAutoOpenKey && receiptAutoOpenKey !== seenAutoOpenKey) {
    setSeenAutoOpenKey(receiptAutoOpenKey);
    setSupplyPanelOpenByScope((prev) => (prev[supplyScopeKey] ? prev : { ...prev, [supplyScopeKey]: true }));
  }
  const supplyPanelOpen = Boolean(supplyScopeKey && supplyPanelOpenByScope[supplyScopeKey]);
  const [supplyDraftErrState, setSupplyDraftErrState] = useState<{ scope: string; hasError: boolean }>({ scope: '', hasError: false });
  const hasSupplyDraftError = Boolean(supplyScopeKey && supplyDraftErrState.scope === supplyScopeKey && supplyDraftErrState.hasError);
  const setHasSupplyDraftError = useCallback(
    (hasError: boolean) => setSupplyDraftErrState((prev) => (prev.scope === supplyScopeKey && prev.hasError === hasError ? prev : { scope: supplyScopeKey, hasError })),
    [supplyScopeKey],
  );

  useEffect(() => {
    if (queryState.needsCanonicalize && queryState.canonicalSearch !== undefined) {
      navigate({ pathname: '/formations', search: queryState.canonicalSearch }, { replace: true, state: location.state });
    }
  }, [location.state, navigate, queryState]);

  const [helpOpen, setHelpOpen] = useState(false);
  const lastFormalTierByCivRef = useRef<Record<string, ImperialGoldTierId>>({});
  const lastFormalTierRef = useRef<ImperialGoldTierId | null>(null);
  const lastFormalRouteByScopeRef = useRef<Record<string, { routeId: string; pick: string }>>({});
  const pendingCivTierRef = useRef<{ civ: string; tier: ImperialGoldTierId; fromTotal: number } | null>(null);

  const activeTierId = activeBundle?.batch.goldTiers?.activeTierId ?? null;
  useEffect(() => {
    if (!activeCivEn || effectiveAge !== 4 || !activeTierId) return;
    lastFormalTierByCivRef.current[activeCivEn] = activeTierId;
    lastFormalTierRef.current = activeTierId;
  }, [activeCivEn, activeTierId, effectiveAge]);

  const baseRouteKey = activeCivEn && activeRoute ? `${activeCivEn}|${activeRoute.age}|${activeRoute.id}|${canonicalPick}` : '';
  const [detailsState, setDetailsState] = useState({ key: '', open: false });
  const detailsOpen = detailsState.key === baseRouteKey && Boolean(baseRouteKey) && detailsState.open;
  const setDetailsOpen = useCallback((open: boolean) => setDetailsState({ key: baseRouteKey, open }), [baseRouteKey]);

  const entityReturn = useFormationsReturn({
    rootRef, civ: activeCivEn, age: effectiveAge, explicitRouteId,
    activeRouteId: activeBundle?.view.route.id ?? null, blocked: !activeBundle, detailsOpen, onRestoreDetailsOpen: setDetailsOpen,
  });
  const originState = useFormationsOrigin(activeCivEn);
  const ageViewport = useFormationAgeViewport({
    rootRef, civ: activeCivEn, effectiveAge, ready: Boolean(activeBundle), failed: Boolean(anyResourceError || projectionError),
  });
  const { begin: beginAgeViewport, pending: pendingAgeTransition, resumeAfterError: resumeAgeViewportAfterError, shouldSkipScrollTop: shouldSkipAgeScrollTop } = ageViewport;

  const effectiveDisplayedBundle = pendingAgeTransition ? activeBundle : displayedBundle;
  const effectiveProjectionPending = pendingAgeTransition ? false : projectionPending;
  const resultProj = pendingAgeTransition ? { ...proj, displayedBundle: effectiveDisplayedBundle, projectionPending: false } : proj;

  const stateFocusRouteId = (location.state as { focusFormationRoute?: unknown } | null)?.focusFormationRoute;
  const stateFocusUnlockTechId = (location.state as { focusUnlockTechId?: unknown } | null)?.focusUnlockTechId;
  const rawBackfillReceipt = (location.state as { formationBackfillReceipt?: FormationBackfillReceipt } | null)?.formationBackfillReceipt ?? null;
  const consumedFocusKeyRef = useRef<string | null>(null);
  const consumedProdReturnKeyRef = useRef<string | null>(null);
  const focusedReceiptTokenRef = useRef<string | null>(null);
  const [dismissedReceiptToken, setDismissedReceiptToken] = useState<string | null>(null);
  const receiptToken = useMemo(() => {
    if (!rawBackfillReceipt) return null;
    if (rawBackfillReceipt.receiptId) return rawBackfillReceipt.receiptId;
    return [
      rawBackfillReceipt.civ, rawBackfillReceipt.route, rawBackfillReceipt.pick ?? '',
      rawBackfillReceipt.changes.join(';'), rawBackfillReceipt.ignoredExternalSupplies.join(';'),
      rawBackfillReceipt.removedUnits.join(';'), rawBackfillReceipt.extraUnits.join(';'),
      rawBackfillReceipt.missingPaidUnlocks.join(';'),
    ].join('|');
  }, [rawBackfillReceipt]);
  const activeBackfillReceipt = useMemo(() => {
    if (!rawBackfillReceipt || !receiptToken || dismissedReceiptToken === receiptToken) return null;
    if (!activeCivEn || !activeRoute || activeRoute.age !== 4) return null;
    if (rawBackfillReceipt.civ !== activeCivEn || rawBackfillReceipt.route !== activeRoute.id) return null;
    if ((rawBackfillReceipt.pick ?? '') !== canonicalPick) return null;
    return rawBackfillReceipt;
  }, [activeCivEn, activeRoute, canonicalPick, dismissedReceiptToken, rawBackfillReceipt, receiptToken]);
  useLayoutEffect(() => {
    if (navigationType === 'POP' || entityReturn.ownsRestore) return;
    const hasEligibleFocus = typeof stateFocusRouteId === 'string' && stateFocusRouteId && consumedFocusKeyRef.current !== location.key;
    const hasEligibleReceipt = Boolean(activeBackfillReceipt && receiptToken && focusedReceiptTokenRef.current !== receiptToken);
    const hasEligibleProdReturn = Boolean(
      enteredFromProductionReturn &&
        location.key === initialLocationKey &&
        !rawBackfillReceipt &&
        !(typeof stateFocusRouteId === 'string' && stateFocusRouteId) &&
        !shouldSkipAgeScrollTop(location.search) &&
        consumedProdReturnKeyRef.current !== location.key,
    );
    if (hasEligibleFocus || hasEligibleReceipt || hasEligibleProdReturn) claimOwner('formations-focus', transitionSeq);
  }, [activeBackfillReceipt, claimOwner, enteredFromProductionReturn, entityReturn.ownsRestore, initialLocationKey, location.key, location.search, navigationType, rawBackfillReceipt, receiptToken, shouldSkipAgeScrollTop, stateFocusRouteId, transitionSeq]);

  useEffect(() => {
    if (typeof stateFocusRouteId !== 'string' || !stateFocusRouteId || !effectiveDisplayedBundle || effectiveDisplayedBundle.view.route.id !== stateFocusRouteId) return;
    if (navigationType === 'POP' || entityReturn.ownsRestore || consumedFocusKeyRef.current === location.key) return;
    if (isTransitionCancelled(transitionSeq)) {
      consumedFocusKeyRef.current = location.key;
      completeOwnerScroll('formations-focus', transitionSeq);
      return;
    }
    let cancelled = false;
    let frame = 0;
    const unsubscribe = subscribeTransitionCancel(transitionSeq, () => {
      cancelled = true;
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      consumedFocusKeyRef.current = location.key;
      completeOwnerScroll('formations-focus', transitionSeq);
    });
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (cancelled || isTransitionCancelled(transitionSeq)) return;
      consumedFocusKeyRef.current = location.key;
      const unlockTarget =
        typeof stateFocusUnlockTechId === 'number' && Number.isSafeInteger(stateFocusUnlockTechId) && stateFocusUnlockTechId > 0
          ? document.querySelector<HTMLElement>(`[data-testid="fm-assume-unlock-${stateFocusUnlockTechId}"]`)
          : null;
      const target = unlockTarget ?? document.getElementById(formationAnchor(stateFocusRouteId));
      if (target && rootRef.current?.contains(target)) {
        target.focus({ preventScroll: true });
        const topbarBottom = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
        const rect = target.getBoundingClientRect();
        if (rect.top < topbarBottom + 16 || rect.bottom > window.innerHeight - 16) window.scrollBy(0, rect.top - (topbarBottom + 16));
      }
      completeOwnerScroll('formations-focus', transitionSeq);
    });
    return () => {
      cancelled = true;
      if (frame) cancelAnimationFrame(frame);
      unsubscribe();
    };
  }, [completeOwnerScroll, effectiveDisplayedBundle, entityReturn.ownsRestore, isTransitionCancelled, location.key, navigationType, stateFocusRouteId, stateFocusUnlockTechId, subscribeTransitionCancel, transitionSeq]);

  useEffect(() => {
    if (!enteredFromProductionReturn || location.key !== initialLocationKey || !effectiveDisplayedBundle) return;
    if (navigationType === 'POP' || entityReturn.ownsRestore || rawBackfillReceipt || (typeof stateFocusRouteId === 'string' && stateFocusRouteId) || shouldSkipAgeScrollTop(location.search)) return;
    if (consumedProdReturnKeyRef.current === location.key) return;
    if (isTransitionCancelled(transitionSeq)) {
      consumedProdReturnKeyRef.current = location.key;
      completeOwnerScroll('formations-focus', transitionSeq);
      return;
    }
    let cancelled = false;
    let frame = 0;
    const unsubscribe = subscribeTransitionCancel(transitionSeq, () => {
      cancelled = true;
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      consumedProdReturnKeyRef.current = location.key;
      completeOwnerScroll('formations-focus', transitionSeq);
    });
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (cancelled || isTransitionCancelled(transitionSeq)) return;
      consumedProdReturnKeyRef.current = location.key;
      const active = document.activeElement;
      if (!active || active === document.body || active === document.documentElement) {
        const target =
          rootRef.current?.querySelector<HTMLElement>('#fm-steady-conclusion') ??
          document.getElementById(formationAnchor(effectiveDisplayedBundle.view.route.id));
        if (target && rootRef.current?.contains(target)) {
          target.focus({ preventScroll: true });
          const topbarBottom = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
          const rect = target.getBoundingClientRect();
          if (rect.top < topbarBottom + 16 || rect.bottom > window.innerHeight - 16) {
            window.scrollBy(0, rect.top - (topbarBottom + 16));
          }
        }
      }
      completeOwnerScroll('formations-focus', transitionSeq);
    });
    return () => {
      cancelled = true;
      if (frame) cancelAnimationFrame(frame);
      unsubscribe();
    };
  }, [completeOwnerScroll, effectiveDisplayedBundle, enteredFromProductionReturn, entityReturn.ownsRestore, initialLocationKey, isTransitionCancelled, location.key, location.search, navigationType, rawBackfillReceipt, shouldSkipAgeScrollTop, stateFocusRouteId, subscribeTransitionCancel, transitionSeq]);

  const navigateRouteParams = useCallback(
    (params: FormationsSearchParams, replace = true, state?: unknown) =>
      navigate(`/formations${buildFormationsSearch(params)}`, {
        replace,
        state: state === 'preserve' ? location.state : state !== undefined ? state : stripBackfillReceiptState(location.state),
      }),
    [location.state, navigate],
  );
  const currentBaseParams = useCallback((): FormationsSearchParams => {
    if (!activeCivEn || !activeRoute) return {};
    return { civ: activeCivEn, age: activeRoute.age, route: activeRoute.id, ...(canonicalPick ? { pick: canonicalPick } : {}) };
  }, [activeCivEn, activeRoute, canonicalPick]);

  const [announcementOwner, setAnnouncementOwner] = useState<'gold' | 'batch' | null>(null);
  const announceBatch = useCallback(() => setAnnouncementOwner('batch'), []);
  const announceGold = useCallback(() => setAnnouncementOwner('gold'), []);
  const clearAnnouncements = useCallback(() => setAnnouncementOwner(null), []);
  const batchControls = useFormationsBatchControls({
    search: location.search, locationKey: location.key, steadyQuery, activeBundle, displayedBundle: effectiveDisplayedBundle, projectionPending: effectiveProjectionPending,
    announcementSuppressed: announcementOwner !== 'batch', onAnnounce: announceBatch, onClearAnnouncement: clearAnnouncements,
    currentBaseParams, navigateRouteParams, navigateWithReturnSnapshot: entityReturn.navigateWithReturnSnapshot,
  });

  const currentValidTotal = useCallback(() => {
    const ev = effectiveDisplayedBundle?.batch.evaluation;
    return !ev || ev.linkError || ev.inPlaceError ? FORMATION_AGE_DEFAULT_POP[ev?.age ?? effectiveAge] : ev.total;
  }, [effectiveAge, effectiveDisplayedBundle]);

  const commitSwitchWithTotal = useCallback(
    (opts: { civ?: string; age?: FormationAge; routeId?: string; pick?: string; minTotal: number; fromTotal?: number; replace?: boolean; state?: unknown; withTotal?: boolean }) => {
      clearAnnouncements();
      const baseTotal = opts.fromTotal ?? currentValidTotal();
      const targetAge = opts.age ?? effectiveAge;
      const ageChanged = Boolean(opts.civ && opts.age !== undefined && opts.civ === activeCivEn && opts.age !== effectiveAge);
      const ev = effectiveDisplayedBundle?.batch.evaluation;
      const explicitImperialManual = targetAge === 4 && !ageChanged && ev?.age === 4 && ev.hasExplicitTotal;
      const keepImperialAuto = targetAge === 4 && !ageChanged && !explicitImperialManual && opts.withTotal !== false && Boolean(opts.civ);
      const civChanged = Boolean(opts.civ && opts.civ !== activeCivEn);
      const nextRouteId = opts.routeId ?? '';
      const nextPick = opts.pick ?? '';
      const routeChanged = Boolean(nextRouteId && nextRouteId !== (activeRoute?.id ?? ''));
      const pickChanged = opts.pick !== undefined && nextPick !== canonicalPick;
      const lineupChanged = civChanged || routeChanged || pickChanged;
      const keepSteadyParams: Partial<FormationsSearchParams> =
        targetAge === 4 && !ageChanged && ev?.age === 4 && !ev.linkError && steadyQuery.kind === 'valid' && (keepImperialAuto || lineupChanged)
          ? steadyToSearchParams({
              kind: 'valid',
              values: sanitizeSteadyValuesForLineupSwitch(steadyQuery.values, { civChanged, nextCiv: opts.civ, lineupChanged }),
            })
          : {};
      const applyTotal = opts.withTotal !== false && Boolean(opts.civ) && !ageChanged && !keepImperialAuto;
      const lifted = applyTotal && baseTotal < opts.minTotal;
      const nextTotal = lifted ? Math.max(FORMATION_AGE_DEFAULT_POP[targetAge], opts.minTotal) : baseTotal;
      const nextSearch = buildFormationsSearch({
        ...(opts.civ ? { civ: opts.civ } : {}),
        ...(opts.age !== undefined ? { age: opts.age } : {}),
        ...(opts.routeId ? { route: opts.routeId } : {}),
        ...(opts.pick ? { pick: opts.pick } : {}),
        ...(applyTotal ? batchToSearchParams({ total: nextTotal, age: targetAge, ...(targetAge === 4 ? { explicitTotal: true } : {}) }) : {}),
        ...keepSteadyParams,
      });
      if (ageChanged && baseTotal !== FORMATION_AGE_DEFAULT_POP[effectiveAge]) {
        batchControls.recordBudgetNotice(
          nextSearch,
          targetAge === 4
            ? '已切换到帝王时代，编队与费用自动跟随稳态余军。'
            : `已切换到${AGE_FULL_ZH[targetAge]}，军队人口已重设为 ${FORMATION_AGE_DEFAULT_POP[targetAge]} 人口。`,
        );
      } else if (lifted) batchControls.recordMinTotalLift(nextSearch, opts.minTotal, nextTotal);
      else batchControls.clearMinTotalLift();
      navigate(`/formations${nextSearch}`, { replace: opts.replace ?? true, state: opts.state ?? location.state });
      return nextSearch;
    },
    [activeCivEn, activeRoute?.id, batchControls, canonicalPick, clearAnnouncements, currentValidTotal, effectiveAge, effectiveDisplayedBundle, location.state, navigate, steadyQuery],
  );

  const goldSlider = useFormationGoldSlider({
    civEn: activeCivEn, search: location.search,
    disabled: Boolean(effectiveProjectionPending || batchControls.hasLocalDraftError || hasSupplyDraftError || proj.relicBlocked || projectionError || anyResourceError),
    activeBundle, projectionPending: effectiveProjectionPending, projectionError: Boolean(projectionError || anyResourceError),
    goldTiers: effectiveDisplayedBundle?.batch.goldTiers ?? null, allRoutes, formationsData, catalog, steadyQuery,
    relicKey: proj.relicKey, productionOptions: proj.productionOptions, relicBlocked: proj.relicBlocked,
    announcementSuppressed: announcementOwner !== 'gold', onAnnounce: announceGold,
    onCommitNavigation: (params) => { batchControls.clearTotalDraft(); navigateRouteParams(params, true); },
    onMinTotalLift: batchControls.recordMinTotalLift, onClearMinTotalLift: batchControls.clearMinTotalLift,
  });

  useEffect(() => {
    const pending = pendingCivTierRef.current;
    if (!pending || pending.civ !== activeCivEn || effectiveAge !== 4 || !allRoutes) return;
    pendingCivTierRef.current = null;
    const target = findFirstImperialTierTarget(allRoutes, pending.tier, catalog);
    const firstFormal = allRoutes.find((r) => r.age === 4 && r.candidate !== true);
    if (!target || (firstFormal && target.routeId === firstFormal.id && !target.pick)) return;
    commitSwitchWithTotal({ civ: activeCivEn, age: 4, routeId: target.routeId, pick: target.pick, minTotal: target.minTotal, fromTotal: pending.fromTotal, replace: true });
  }, [activeCivEn, allRoutes, catalog, commitSwitchWithTotal, effectiveAge]);

  const selectAge = useCallback(
    (nextAge: FormationAge, replace = false) => {
      if (!replace && nextAge === effectiveAge && !ageInvalid && !routeInvalid) return;
      batchControls.clearTotalDraft();
      const remembered = activeCivEn ? (lastFormalTierByCivRef.current[activeCivEn] ?? lastFormalTierRef.current) : null;
      const target = activeCivEn && allRoutes ? resolveTierSwitch(allRoutes, nextAge, remembered, catalog) : { routeId: undefined, pick: undefined, minTotal: 1 };
      const nextSearch = commitSwitchWithTotal({ civ: activeCivEn || undefined, age: nextAge, ...target, replace, state: stripFocusRouteState(location.state) });
      if (activeCivEn && !replace) beginAgeViewport(nextAge, nextSearch);
    },
    [activeCivEn, ageInvalid, allRoutes, batchControls, beginAgeViewport, catalog, commitSwitchWithTotal, effectiveAge, location.state, routeInvalid],
  );

  const handlePickCiv = useCallback(
    (nextEn: string) => {
      if (!nextEn) return;
      if (nextEn === activeCivEn) { if (anyResourceError || projectionError) handleRetry(); return; }
      batchControls.clearTotalDraft();
      clearRetryingCiv();
      if (!activeCivEn) { navigate(`/formations${buildFormationsSearch({ civ: nextEn, ...(queryAge !== undefined ? { age: queryAge } : {}) })}`); return; }
      const prevTier = activeTierId ?? lastFormalTierRef.current;
      const nextRoutes = formationsData?.formationRoutesFor(nextEn) ?? null;
      let target: { routeId?: string; pick?: string; minTotal: number } = { minTotal: 1 };
      if (nextRoutes) target = resolveTierSwitch(nextRoutes, effectiveAge, prevTier, catalog);
      else if (effectiveAge === 4 && prevTier) pendingCivTierRef.current = { civ: nextEn, tier: prevTier, fromTotal: currentValidTotal() };
      commitSwitchWithTotal({ civ: nextEn, age: effectiveAge, ...target, replace: false });
    },
    [activeCivEn, activeTierId, anyResourceError, batchControls, catalog, clearRetryingCiv, commitSwitchWithTotal, currentValidTotal, effectiveAge, formationsData, handleRetry, navigate, projectionError, queryAge],
  );

  const handleSelectLineupOption = useCallback(
    (opt: FormalLineupOption) => {
      if (!activeCivEn || !activeRoute || (opt.routeId === activeRoute.id && opt.pick === canonicalPick)) return;
      batchControls.clearTotalDraft();
      const targetRoute = allRoutes?.find((r) => r.id === opt.routeId);
      commitSwitchWithTotal({ civ: activeCivEn, age: opt.age, routeId: opt.routeId, pick: opt.pick, minTotal: formationMinPopForUnits(catalog, opt.unitIds, targetRoute?.batchRoleOverrides), replace: true });
    },
    [activeCivEn, activeRoute, allRoutes, batchControls, canonicalPick, catalog, commitSwitchWithTotal],
  );

  const handleOpenCandidate = useCallback(
    (candidateRouteId: string) => {
      if (!activeCivEn || !activeRoute) return;
      lastFormalRouteByScopeRef.current[`${activeCivEn}|${effectiveAge}`] = { routeId: activeRoute.id, pick: canonicalPick };
      batchControls.clearTotalDraft();
      commitSwitchWithTotal({ civ: activeCivEn, age: effectiveAge, routeId: candidateRouteId, minTotal: minTotalForRouteLineup(allRoutes?.find((r) => r.id === candidateRouteId), '', catalog), replace: true });
      requestAnimationFrame(() => rootRef.current?.querySelector<HTMLButtonElement>('[data-testid="fm-back-to-formal-route"]')?.focus({ preventScroll: true }));
    },
    [activeCivEn, activeRoute, allRoutes, batchControls, canonicalPick, catalog, commitSwitchWithTotal, effectiveAge],
  );

  const handleBackToFormal = useCallback(() => {
    if (!activeCivEn) return;
    const saved = lastFormalRouteByScopeRef.current[`${activeCivEn}|${effectiveAge}`];
    const targetRouteId = saved?.routeId ?? formalRoutes[0]?.id;
    const targetPick = saved ? saved.pick : '';
    if (!targetRouteId) return;
    batchControls.clearTotalDraft();
    commitSwitchWithTotal({ civ: activeCivEn, age: effectiveAge, routeId: targetRouteId, pick: targetPick, minTotal: minTotalForRouteLineup(allRoutes?.find((r) => r.id === targetRouteId), targetPick, catalog), replace: true });
    requestAnimationFrame(() => rootRef.current?.querySelector<HTMLButtonElement>('[data-testid^="fm-open-candidate-"]')?.focus({ preventScroll: true }));
  }, [activeCivEn, allRoutes, batchControls, catalog, commitSwitchWithTotal, effectiveAge, formalRoutes]);

  const loadingRouteHint = useMemo(() => (explicitRouteId === undefined ? undefined : (allRoutes?.find((r) => r.id === explicitRouteId)?.title ?? explicitRouteId)), [explicitRouteId, allRoutes]);
  const invalidPickGroupNames = useMemo(() => (activeRoute?.units.choices ?? []).map((g) => g.map((id) => catalog?.core.unitById[id]?.zh ?? `单位 ${id}`).join('＋')), [activeRoute, catalog]);

  useEffect(() => {
    if (!activeBackfillReceipt || !receiptToken || !activeBundle || focusedReceiptTokenRef.current === receiptToken) return;
    if (navigationType === 'POP' || entityReturn.ownsRestore) {
      if (document.querySelector('[data-testid="fm-backfill-summary"]')) focusedReceiptTokenRef.current = receiptToken;
      return;
    }
    if (isTransitionCancelled(transitionSeq)) {
      focusedReceiptTokenRef.current = receiptToken;
      completeOwnerScroll('formations-focus', transitionSeq);
      return;
    }
    let cancelled = false;
    let frame = 0;
    const unsubscribe = subscribeTransitionCancel(transitionSeq, () => {
      cancelled = true;
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      focusedReceiptTokenRef.current = receiptToken;
      completeOwnerScroll('formations-focus', transitionSeq);
    });
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (cancelled || isTransitionCancelled(transitionSeq)) return;
      const el = document.querySelector<HTMLElement>('[data-testid="fm-backfill-summary"]');
      if (el) {
        focusedReceiptTokenRef.current = receiptToken;
        el.focus({ preventScroll: true });
        const topbarBottom = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
        const rect = el.getBoundingClientRect();
        if (rect.top < topbarBottom + 16 || rect.bottom > window.innerHeight - 16) window.scrollBy(0, rect.top - (topbarBottom + 16));
      }
      completeOwnerScroll('formations-focus', transitionSeq);
    });
    return () => { cancelled = true; if (frame) cancelAnimationFrame(frame); unsubscribe(); };
  }, [activeBackfillReceipt, activeBundle, completeOwnerScroll, entityReturn.ownsRestore, isTransitionCancelled, navigationType, receiptToken, subscribeTransitionCancel, transitionSeq]);

  const handleDismissBackfillReceipt = useCallback(() => {
    if (receiptToken) setDismissedReceiptToken(receiptToken);
    navigate({ pathname: '/formations', search: location.search }, { replace: true, state: stripBackfillReceiptState(location.state) });
    requestAnimationFrame(() => document.getElementById('fm-steady-heading')?.focus({ preventScroll: true }));
  }, [location.search, location.state, navigate, receiptToken]);

  const handleToggleSupplyPanel = useCallback(() => {
    const nextOpen = !supplyPanelOpen;
    setSupplyPanelOpenByScope((prev) => ({ ...prev, [supplyScopeKey]: nextOpen }));
    if (!nextOpen) setSupplyDraftErrState({ scope: supplyScopeKey, hasError: false });
  }, [supplyPanelOpen, supplyScopeKey]);

  const handleOpenSteadyDetails = useCallback(() => {
    setDetailsOpen(true);
    requestAnimationFrame(() => {
      const el = document.getElementById('fm-details-steady');
      if (el) { el.focus({ preventScroll: true }); el.scrollIntoView({ behavior: 'auto', block: 'start' }); }
    });
  }, [setDetailsOpen]);

  const handleSwitchAlternative = useCallback((alt: SameCivSteadyAlternative) => {
    if (!activeCivEn || steadyQuery.kind !== 'valid') return;
    batchControls.clearTotalDraft();
    if (receiptToken) setDismissedReceiptToken(receiptToken);
    const curUnlocks = effectiveDisplayedBundle?.batch.evaluation.activePaidUnlockIds ?? [];
    const keptUnlocks = curUnlocks.filter((id) => alt.requiredPaidUnlockIds.includes(id));
    const v = steadyQuery.values;
    const nextSteadyParams = steadyToSearchParams({
      kind: 'valid',
      values: {
        ...v,
        mode: 'pace',
        sites: [],
        ...(alt.preservedStech !== undefined ? { stech: alt.preservedStech } : {}),
        requiresQueue: false,
      },
    });
    if (alt.preservedStech === undefined) delete (nextSteadyParams as { stech?: string }).stech;
    const nextParams: FormationsSearchParams = {
      civ: activeCivEn, age: 4, route: alt.routeId,
      ...(alt.pick ? { pick: alt.pick } : {}),
      ...(keptUnlocks.length ? { unlock: keptUnlocks.join('.') } : {}),
      ...(alt.preservedCostTechIds.length ? { ctech: alt.preservedCostTechIds.join('.') } : {}),
      ...nextSteadyParams,
    };
    navigateRouteParams(nextParams, false, {
      focusFormationRoute: alt.routeId,
      ...(alt.missingUnlockIds.length > 0 ? { focusUnlockTechId: alt.missingUnlockIds[0] } : {}),
    });
  }, [activeCivEn, batchControls, effectiveDisplayedBundle, navigateRouteParams, receiptToken, steadyQuery]);

  const handleResetDefaultImperial = useCallback(() => {
    if (receiptToken) setDismissedReceiptToken(receiptToken);
    batchControls.handleResetDefaultImperial(stripBackfillReceiptState(location.state));
  }, [batchControls, location.state, receiptToken]);

  const batchEval = effectiveDisplayedBundle?.batch.evaluation;
  const hasConflict = Boolean(batchEval?.linkError || batchEval?.inPlaceError || effectiveDisplayedBundle?.batch.production.queueError);
  const isSliderPreviewing = goldSlider.isDragging || Boolean(goldSlider.previewBundle);
  const shareParams = useMemo(() => buildDisplayedFormationShareParams({ activeCiv, activeRoute, canonicalPick, displayedBundle: effectiveDisplayedBundle, steadyQuery }), [activeCiv, activeRoute, canonicalPick, effectiveDisplayedBundle, steadyQuery]);
  const copyDisabled = Boolean(!activeCiv || !activeRoute || !effectiveDisplayedBundle || hasConflict || batchControls.hasLocalDraftError || hasSupplyDraftError || proj.relicBlocked || effectiveProjectionPending || isSliderPreviewing);
  const copyDisabledHint = isSliderPreviewing ? '松手确认档位后再复制链接' : effectiveProjectionPending ? '正在核对兵种和训练费，完成后再复制链接' : !activeCiv || !activeRoute || !effectiveDisplayedBundle ? '请先选择有效路线' : '当前存在冲突或越界参数，请先更正后再复制链接';

  return (
    <section className="pane formations-page" data-testid="formations-page" ref={rootRef}>
      <ToolPageHeader
        mobileDock="inline"
        title="阵容推荐"
        dock={
          <div className="fm-tool-dock-actions ds-inline-wrap">
            <button type="button" className="fm-help-toggle" data-testid="fm-help-toggle" aria-expanded={helpOpen} aria-controls="fm-help-panel" onClick={() => setHelpOpen((o) => !o)}>
              <Icon name="circle-help" /><span>怎么用</span>
            </button>
            {queryState.kind !== 'empty' && Boolean(activeCiv) && <FormationCopyLink key={location.search} shareParams={shareParams} disabled={copyDisabled} disabledHint={copyDisabledHint} />}
          </div>
        }
      />

      {helpOpen && (
        <section id="fm-help-panel" className="fm-help-panel ds-panel" data-testid="fm-help-panel" aria-label="使用说明">
          <p>选择我方文明和时代。帝王时代可拖动黄金滑杆切换整套阵容。调整人口预算后，查看实编数量、占用人口和训练总费。</p>
        </section>
      )}

      {activeCiv && (
        <FormationTopControls
          activeCivEn={activeCivEn} activeCiv={activeCiv} effectiveAge={effectiveAge} ageInvalid={ageInvalid}
          isFromMatchingCivDetail={originState.isFromMatchingCivDetail} disabled={Boolean(batchControls.hasLocalDraftError)}
          onPickCiv={handlePickCiv} onSelectAge={(a) => selectAge(a, false)} onBackToCivDetail={originState.handleBackToCivDetail}
        />
      )}

      {effectiveDisplayedBundle?.batch.evaluation.linkError && (
        <InvalidBatchLinkBanner
          reason={effectiveDisplayedBundle.batch.evaluation.linkError}
          defaultPop={FORMATION_AGE_DEFAULT_POP[effectiveDisplayedBundle.batch.evaluation.age]}
          resetLabel={effectiveDisplayedBundle.batch.evaluation.age === 4 && !new URLSearchParams(location.search).has('n') ? '重设为常规 3 分' : undefined}
          onReset={batchControls.handleResetBadBatchLink}
        />
      )}

      <FormationsResultContent
        proj={resultProj} detailsOpen={detailsOpen} invalidPickGroupNames={invalidPickGroupNames} loadingRouteHint={loadingRouteHint}
        ageTransitionActive={Boolean(pendingAgeTransition)} agePanelMinHeight={pendingAgeTransition?.panelHeight}
        batchControls={batchControls} steadyQuery={steadyQuery} backfillReceipt={activeBackfillReceipt}
        onResetDefaultImperial={handleResetDefaultImperial} onDismissBackfillReceipt={handleDismissBackfillReceipt}
        supplyPanelOpen={supplyPanelOpen} hasSupplyDraftError={hasSupplyDraftError}
        hasBackfillRelicSource={Boolean(activeBackfillReceipt && (activeBackfillReceipt.hasSupplyChanges || (activeBackfillReceipt.carriedSupplies?.length ?? 0) > 0))}
        onToggleSupplyPanel={handleToggleSupplyPanel} onSupplyDraftErrorChange={setHasSupplyDraftError}
        onSwitchAlternative={handleSwitchAlternative} onOpenSteadyDetails={handleOpenSteadyDetails}
        goldSlider={goldSlider} onPickCiv={handlePickCiv}
        onAgeRetry={() => { resumeAgeViewportAfterError(); handleRetry(); }} onDetailsOpenChange={setDetailsOpen}
        onEntityClick={entityReturn.rememberEntityClick} onRecoverAge={(a) => selectAge(a, true)}
        onSelectRecoveryRoute={(id) => { if (!activeCivEn) return; batchControls.clearTotalDraft(); navigateRouteParams({ civ: activeCivEn, route: id }, true, { focusFormationRoute: id }); }}
        onResetPick={() => { if (activeCivEn && activeRoute) navigateRouteParams({ civ: activeCivEn, route: activeRoute.id, age: activeRoute.age }, true); }}
        onSelectGroup={(idx, ids) => {
          if (!activeCivEn || !activeRoute) return;
          batchControls.clearTotalDraft();
          navigateRouteParams({
            civ: activeCivEn,
            route: activeRoute.id,
            age: activeRoute.age,
            ...(idx > 0 ? { pick: ids.join('.') } : {}),
            ...(activeRoute.age === 4 && effectiveDisplayedBundle?.batch.evaluation.hasExplicitTotal !== true
              ? (steadyQuery.kind === 'valid'
                  ? steadyToSearchParams({
                      kind: 'valid',
                      values: sanitizeSteadyValuesForLineupSwitch(steadyQuery.values, { civChanged: false, lineupChanged: true }),
                    })
                  : {})
              : batchToSearchParams({ total: currentValidTotal(), age: activeRoute.age })),
          }, true);
        }}
        onSelectLineupOption={handleSelectLineupOption}
        onOpenCandidate={handleOpenCandidate}
        onBackToFormal={handleBackToFormal}
        onNavigateTool={(href, domId) => { if (activeCivEn && activeRoute) entityReturn.navigateWithReturnSnapshot(href, { civ: activeCivEn, routeId: activeRoute.id, domId }); }}
      />
    </section>
  );
}
