import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { useLastRouteTransition } from '../../shared/utils/navigationEntry';
import { useRouteScrollContext } from '../../shared/utils/routeScrollOwner';
import type { FormalLineupOption, ImperialGoldTierId } from '../../domain/civFormations';
import { FORMATION_AGE_DEFAULT_POP } from '../../domain/formationBatchAlloc';
import type { FormationBackfillReceipt } from '../../domain/formationProductionOrigin';
import type { SameCivSteadyAlternative } from '../../domain/formationSteadyAnalysis';
import { buildFormationsSearch, type FormationsSearchParams, type FunCategoryFilter } from '../../domain/formationRoute';
import { clampSaxonControlled } from '../../domain/frontlineRoute';
import { CivPicker } from '../../shared/ui/CivPicker';
import { Icon } from '../../shared/ui/Icon';
import { SupplySaxonsControlled } from '../../shared/ui/supply';
import { ToolPageHeader } from '../../shared/ui/ToolPageHeader';
import { FormationCopyLink } from './components/FormationCopyLink';
import { FormationDefaultBanner } from './components/FormationDefaultBanner';
import { FormationFunSection } from './components/FormationFunSection';
import { FormationModeBar } from './components/FormationModeBar';
import { FormationsResultContent } from './components/FormationsResultContent';
import { InvalidBatchLinkBanner, InvalidModeState } from './components/FormationStateCards';
import { FormationTopControls } from './components/FormationTopControls';
import {
  batchToSearchParams, buildDisplayedFormationShareParams, buildFunShareParams, queueToSearchParams, resolveTierSwitch,
  sanitizeSteadyValuesForLineupSwitch, steadyToSearchParams, stripBackfillReceiptState, stripFocusRouteState,
} from './logic/formationQueryParams';
import { findFirstImperialTierTarget, formationMinPopForUnits, minTotalForRouteLineup } from './logic/formationsLoader';
import { useFormationAgeViewport } from './logic/useFormationAgeViewport';
import { useFormationGoldSlider } from './logic/useFormationGoldSlider';
import { useFormationImperialTrial } from './logic/useFormationImperialTrial';
import { useFormationsBackfillFocus } from './logic/useFormationsBackfillFocus';
import { useFormationsBatchControls } from './logic/useFormationsBatchControls';
import { useFormationsOrigin, type FormationAge } from './logic/useFormationsOrigin';
import { useFormationsProjection } from './logic/useFormationsProjection';
import { useFormationsReturn } from './logic/useFormationsReturn';
import './formations.css';
import './formations-slider.css';
import './formations-details.css';
import './formations-steady.css';
import './formations-fun.css';

const AGE_FULL_ZH = { 2: '封建时代', 3: '城堡时代', 4: '帝王时代' } as const;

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
    isDefaultExample, isFunView, isInvalidMode, funViewKind, funCategory, funCategoryInvalid,
    allFunEntries, activeFunRoute, funPreview, funPreviewPending, sameTopicStandardRoute, rawNParam,
    ageInvalid, queryAge, activeCivEn, activeCiv, needsCanonicalize, canonicalSearch, formationsData, catalog, allRoutes,
    explicitRouteId, routeInvalid, effectiveAge, formalRoutes, activeRoute, canonicalPick,
    activeBundle, displayedBundle, projectionPending, projectionError, anyResourceError, handleRetry, clearRetryingCiv,
    steadyQuery, trialPopQuery, supplyScopeKey,
  } = proj;
  const [funDraftValid, setFunDraftValid] = useState(true);
  const receiptAutoOpenKey = supplyScopeKey && rawBackfillForRelic?.hasSupplyChanges ? `${supplyScopeKey}|${rawBackfillForRelic.receiptId ?? 'rs'}` : '';
  if (receiptAutoOpenKey && receiptAutoOpenKey !== seenAutoOpenKey) {
    setSeenAutoOpenKey(receiptAutoOpenKey);
    setSupplyPanelOpenByScope((prev) => (prev[supplyScopeKey] ? prev : { ...prev, [supplyScopeKey]: true }));
  }
  const supplyPanelOpen = Boolean(supplyScopeKey && supplyPanelOpenByScope[supplyScopeKey]);
  const [supplyDraftErrState, setSupplyDraftErrState] = useState<{ scope: string; hasError: boolean }>({ scope: '', hasError: false });
  const [flErrState, setFlErrState] = useState<{ scope: string; hasError: boolean }>({ scope: '', hasError: false });
  const hasSupplyDraftError = Boolean(supplyScopeKey && supplyDraftErrState.scope === supplyScopeKey && supplyDraftErrState.hasError);
  const hasFrontlineError = Boolean((steadyQuery.kind === 'valid' && steadyQuery.values.frontlineError) || (supplyScopeKey && flErrState.scope === supplyScopeKey && flErrState.hasError));
  const setHasSupplyDraftError = useCallback(
    (hasError: boolean) => setSupplyDraftErrState((prev) => (prev.scope === supplyScopeKey && prev.hasError === hasError ? prev : { scope: supplyScopeKey, hasError })),
    [supplyScopeKey],
  );
  const setHasFrontlineError = useCallback(
    (hasError: boolean) => setFlErrState((prev) => (prev.scope === supplyScopeKey && prev.hasError === hasError ? prev : { scope: supplyScopeKey, hasError })),
    [supplyScopeKey],
  );

  useEffect(() => {
    if (needsCanonicalize && canonicalSearch !== undefined) {
      navigate({ pathname: '/formations', search: canonicalSearch }, { replace: true, state: location.state });
    }
  }, [canonicalSearch, location.state, navigate, needsCanonicalize]);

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
    activeRouteId: activeBundle?.view.route.id ?? null,
    blocked: isFunView ? (funViewKind === 'detail' ? !funPreview : !allFunEntries.length) : !activeBundle,
    detailsOpen, onRestoreDetailsOpen: setDetailsOpen,
    isFunCollection: isFunView && (funViewKind === 'collection' || funViewKind === 'uncollected'),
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

  useFormationsBackfillFocus({
    rootRef, locationKey: location.key, locationSearch: location.search, initialLocationKey, navigationType,
    enteredFromProductionReturn, ownsEntityRestore: entityReturn.ownsRestore, shouldSkipAgeScrollTop,
    transitionSeq, isTransitionCancelled, subscribeTransitionCancel, claimOwner, completeOwnerScroll,
    stateFocusRouteId, stateFocusUnlockTechId, rawBackfillReceipt, activeBackfillReceipt, receiptToken,
    activeBundle, effectiveDisplayedBundle,
    funReadyRouteId: isFunView && funPreview ? funPreview.route.id : null,
  });

  const navigateRawSearch = useCallback(
    (nextSearch: string, replace = true, state?: unknown) =>
      navigate(`/formations${nextSearch}`, { replace, state: state === 'preserve' ? location.state : state !== undefined ? state : stripBackfillReceiptState(location.state) }),
    [location.state, navigate],
  );
  const navigateRouteParams = useCallback(
    (params: FormationsSearchParams, replace = true, state?: unknown) => navigateRawSearch(buildFormationsSearch(params), replace, state),
    [navigateRawSearch],
  );
  const currentBaseParams = useCallback((): FormationsSearchParams => {
    if (!activeCivEn || !activeRoute) return {};
    return { civ: activeCivEn, age: activeRoute.age, route: activeRoute.id, ...(canonicalPick ? { pick: canonicalPick } : {}) };
  }, [activeCivEn, activeRoute, canonicalPick]);

  const steadyMaxSplit = useMemo(() => {
    const s = effectiveDisplayedBundle?.batch.production.steady;
    if (s?.ok) return Math.max(20, Math.floor(s.popCapMilli / 1000) - 20);
    if (activeCivEn && formationsData) return formationsData.resolveImperialSteadyMaxSplit(activeCivEn);
    return 180;
  }, [activeCivEn, effectiveDisplayedBundle, formationsData]);

  const [announcementOwner, setAnnouncementOwner] = useState<'gold' | 'batch' | null>(null);
  const announceBatch = useCallback(() => setAnnouncementOwner('batch'), []);
  const announceGold = useCallback(() => setAnnouncementOwner('gold'), []);
  const clearAnnouncements = useCallback(() => setAnnouncementOwner(null), []);
  const batchControls = useFormationsBatchControls({
    search: location.search, locationKey: location.key, steadyQuery, trialPopQuery, steadyMaxSplit,
    activeBundle, displayedBundle: effectiveDisplayedBundle, projectionPending: effectiveProjectionPending,
    announcementSuppressed: announcementOwner !== 'batch', onAnnounce: announceBatch, onClearAnnouncement: clearAnnouncements,
    currentBaseParams, navigateRouteParams, navigateRawSearch, navigateWithReturnSnapshot: entityReturn.navigateWithReturnSnapshot,
  });

  const currentSteadyAndQueueParams = useCallback((): Partial<FormationsSearchParams> => {
    const ev = effectiveDisplayedBundle?.batch.evaluation;
    const prod = effectiveDisplayedBundle?.batch.production;
    const steadyPart = ev?.age === 4 && steadyQuery.kind === 'valid' ? steadyToSearchParams(steadyQuery, ev.civ) : {};
    if (!prod || prod.queueError) return steadyPart;
    const force = ev?.age === 4 && steadyQuery.kind === 'valid' && steadyQuery.values.mode === 'bldg';
    const queuePart = force || prod.isCustomQueue ? queueToSearchParams(prod.activeQueue, prod.defaultQueue, { force }) : {};
    return { ...steadyPart, ...queuePart };
  }, [effectiveDisplayedBundle, steadyQuery]);

  const imperialTrial = useFormationImperialTrial({
    search: location.search,
    isImperial: effectiveAge === 4,
    isDefaultExample,
    activeCivEn,
    activeRouteId: activeRoute?.id,
    canonicalPick,
    trialPopQuery,
    evaluation: effectiveDisplayedBundle?.batch.evaluation ?? null,
    currentUpstreamParams: () => {
      const rawBase = currentBaseParams();
      const cur = new URLSearchParams(location.search);
      return !cur.has('age') && cur.has('route') ? { ...rawBase, age: undefined } : rawBase;
    },
    currentSteadyAndQueueParams,
    navigateRouteParams,
    disabled: projectionPending,
  });

  const activeTrialTotal = trialPopQuery?.kind === 'valid' ? trialPopQuery.total : undefined;
  const currentValidTotal = useCallback(() => {
    const ev = effectiveDisplayedBundle?.batch.evaluation;
    if (effectiveAge === 4) return activeTrialTotal ?? FORMATION_AGE_DEFAULT_POP[4];
    return !ev || ev.linkError || ev.inPlaceError ? FORMATION_AGE_DEFAULT_POP[ev?.age ?? effectiveAge] : ev.total;
  }, [activeTrialTotal, effectiveAge, effectiveDisplayedBundle]);

  const commitSwitchWithTotal = useCallback(
    (opts: { civ?: string; age?: FormationAge; routeId?: string; pick?: string; minTotal: number; fromTotal?: number; replace?: boolean; state?: unknown; withTotal?: boolean }) => {
      clearAnnouncements();
      const targetAge = opts.age ?? effectiveAge;
      const ageChanged = Boolean(opts.civ && opts.age !== undefined && opts.civ === activeCivEn && opts.age !== effectiveAge);
      const ev = effectiveDisplayedBundle?.batch.evaluation;
      const civChanged = Boolean(opts.civ && opts.civ !== activeCivEn);
      const nextRouteId = opts.routeId ?? '';
      const nextPick = opts.pick ?? '';
      const routeChanged = Boolean(nextRouteId && nextRouteId !== (activeRoute?.id ?? ''));
      const pickChanged = opts.pick !== undefined && nextPick !== canonicalPick;
      const lineupChanged = civChanged || routeChanged || pickChanged;
      const nextMaxSplit = opts.civ && formationsData ? formationsData.resolveImperialSteadyMaxSplit(opts.civ) : 180;
      const keepSteadyParams: Partial<FormationsSearchParams> =
        targetAge === 4 && !ageChanged && ev?.age === 4 && !ev.linkError && steadyQuery.kind === 'valid'
          ? steadyToSearchParams({
              kind: 'valid',
              values: sanitizeSteadyValuesForLineupSwitch(steadyQuery.values, { civChanged, nextCiv: opts.civ, lineupChanged, nextMaxSplit }),
            }, opts.civ ?? activeCivEn)
          : {};
      const keepImperialTrial = targetAge === 4 && !ageChanged && activeTrialTotal !== undefined && opts.withTotal !== false && Boolean(opts.civ);
      const baseTotal = targetAge === 4 ? (opts.fromTotal ?? activeTrialTotal ?? FORMATION_AGE_DEFAULT_POP[4]) : (opts.fromTotal ?? currentValidTotal());
      const applyNonImperialTotal = targetAge !== 4 && opts.withTotal !== false && Boolean(opts.civ) && !ageChanged;
      const applyTotal = keepImperialTrial || applyNonImperialTotal;
      const lifted = applyTotal && baseTotal < opts.minTotal;
      const nextTotal = lifted ? opts.minTotal : baseTotal;
      const nextSearch = buildFormationsSearch({
        ...(opts.civ ? { civ: opts.civ } : {}),
        ...(opts.age !== undefined ? { age: opts.age } : {}),
        ...(opts.routeId ? { route: opts.routeId } : {}),
        ...(opts.pick ? { pick: opts.pick } : {}),
        ...(applyTotal ? batchToSearchParams({ total: nextTotal, age: targetAge, ...(targetAge === 4 ? { explicitTotal: true } : {}) }) : {}),
        ...(opts.civ === 'Saxons' && !civChanged && ev?.saxonTcCastles ? { stc: ev.saxonTcCastles } : {}),
        ...keepSteadyParams,
      });
      if (ageChanged && (targetAge === 4 ? activeTrialTotal !== undefined : baseTotal !== FORMATION_AGE_DEFAULT_POP[effectiveAge])) {
        batchControls.recordBudgetNotice(
          nextSearch,
          targetAge === 4
            ? '已切换到帝王时代，编队与费用自动跟随稳态余军。'
            : `已切换到${AGE_FULL_ZH[targetAge]}，军队人口已重设为 ${FORMATION_AGE_DEFAULT_POP[targetAge]} 人口。`,
        );
      } else if (lifted) batchControls.recordMinTotalLift(nextSearch, opts.minTotal, nextTotal, keepImperialTrial ? baseTotal : undefined);
      else batchControls.clearMinTotalLift();
      imperialTrial.clearDraft();
      navigate(`/formations${nextSearch}`, { replace: opts.replace ?? true, state: opts.state ?? location.state });
      return nextSearch;
    },
    [activeCivEn, activeRoute?.id, activeTrialTotal, batchControls, canonicalPick, clearAnnouncements, currentValidTotal, effectiveAge, effectiveDisplayedBundle, formationsData, imperialTrial, location.state, navigate, steadyQuery],
  );

  const goldSlider = useFormationGoldSlider({
    civEn: activeCivEn, search: location.search,
    disabled: Boolean(effectiveProjectionPending || batchControls.hasTotalDraftError || hasSupplyDraftError || proj.relicBlocked || projectionError || anyResourceError),
    activeBundle, projectionPending: effectiveProjectionPending, projectionError: Boolean(projectionError || anyResourceError),
    goldTiers: effectiveDisplayedBundle?.batch.goldTiers ?? null, allRoutes, formationsData, catalog, steadyQuery, trialPopQuery,
    relicKey: proj.relicKey, productionOptions: proj.productionOptions, relicBlocked: proj.relicBlocked,
    announcementSuppressed: announcementOwner !== 'gold', onAnnounce: announceGold,
    onCommitNavigation: (params) => { batchControls.clearTotalDraft(); imperialTrial.clearDraft(); navigateRouteParams(params, true); },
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
      // P1-4：从趣味模式的坏时代恢复到帝王时保留 mode=fun；切封建/城堡则走常规时代。
      if (ageInvalid && activeCivEn && nextAge === 4 && new URLSearchParams(location.search).get('mode') === 'fun') {
        navigate(`/formations${buildFormationsSearch({ civ: activeCivEn, mode: 'fun' })}`, { replace, state: stripFocusRouteState(location.state) });
        return;
      }
      const remembered = activeCivEn ? (lastFormalTierByCivRef.current[activeCivEn] ?? lastFormalTierRef.current) : null;
      const target = activeCivEn && allRoutes ? resolveTierSwitch(allRoutes, nextAge, remembered, catalog) : { routeId: undefined, pick: undefined, minTotal: 1 };
      const nextSearch = commitSwitchWithTotal({ civ: activeCivEn || undefined, age: nextAge, ...target, replace, state: stripFocusRouteState(location.state) });
      if (activeCivEn && !replace) beginAgeViewport(nextAge, nextSearch);
    },
    [activeCivEn, ageInvalid, allRoutes, batchControls, beginAgeViewport, catalog, commitSwitchWithTotal, effectiveAge, location.search, location.state, navigate, routeInvalid],
  );

  const handlePickCiv = useCallback(
    (nextEn: string) => {
      if (!nextEn) return;
      if (isFunView) {
        if (nextEn === activeCivEn) { if (anyResourceError || projectionError) handleRetry(); return; }
        clearRetryingCiv();
        navigate(`/formations${buildFormationsSearch({ civ: nextEn, mode: 'fun' })}`, { replace: false });
        return;
      }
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
    [activeCivEn, activeTierId, anyResourceError, batchControls, catalog, clearRetryingCiv, commitSwitchWithTotal, currentValidTotal, effectiveAge, formationsData, handleRetry, isFunView, navigate, projectionError, queryAge],
  );

  const handleSelectFunFilter = useCallback(
    (nextFilter: FunCategoryFilter) => {
      navigate(`/formations${buildFormationsSearch({ ...(activeCivEn ? { civ: activeCivEn } : {}), mode: 'fun', funCategory: nextFilter })}`, { replace: true });
    },
    [activeCivEn, navigate],
  );

  const handleCommitFunFieldCount = useCallback(
    (nextN: number | null) => {
      if (!activeCivEn || !activeFunRoute) return;
      navigate(`/formations${buildFormationsSearch({ civ: activeCivEn, mode: 'fun', route: activeFunRoute.id, ...(nextN !== null ? { n: nextN } : {}) })}`, { replace: true });
    },
    [activeCivEn, activeFunRoute, navigate],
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

  const handleDismissBackfillReceipt = useCallback(() => {
    if (receiptToken) setDismissedReceiptToken(receiptToken);
    navigate({ pathname: '/formations', search: location.search }, { replace: true, state: stripBackfillReceiptState(location.state) });
    requestAnimationFrame(() => document.getElementById('fm-steady-heading')?.focus({ preventScroll: true }));
  }, [location.search, location.state, navigate, receiptToken]);

  const handleOpenSupplyPanel = useCallback(() => {
    if (!supplyScopeKey) return;
    setSupplyPanelOpenByScope((prev) => (prev[supplyScopeKey] ? prev : { ...prev, [supplyScopeKey]: true }));
  }, [supplyScopeKey]);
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
    imperialTrial.clearDraft();
    if (receiptToken) setDismissedReceiptToken(receiptToken);
    const curUnlocks = effectiveDisplayedBundle?.batch.evaluation.activePaidUnlockIds ?? [];
    const keptUnlocks = curUnlocks.filter((id) => alt.requiredPaidUnlockIds.includes(id));
    const v = steadyQuery.values;
    const nextSteadyParams = steadyToSearchParams({
      kind: 'valid',
      values: { ...v, mode: 'pace', sites: [], ...(alt.preservedStech !== undefined ? { stech: alt.preservedStech } : {}), requiresQueue: false },
    }, activeCivEn);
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
  }, [activeCivEn, batchControls, effectiveDisplayedBundle, imperialTrial, navigateRouteParams, receiptToken, steadyQuery]);

  const handleResetDefaultImperial = useCallback(() => {
    if (receiptToken) setDismissedReceiptToken(receiptToken);
    batchControls.handleResetDefaultImperial(stripBackfillReceiptState(location.state));
  }, [batchControls, location.state, receiptToken]);

  const batchEval = effectiveDisplayedBundle?.batch.evaluation;
  const hasConflict = Boolean(batchEval?.linkError || batchEval?.inPlaceError || effectiveDisplayedBundle?.batch.production.queueError);
  const isSliderPreviewing = goldSlider.isDragging || Boolean(goldSlider.previewBundle);
  const funShareParams = useMemo(
    () => buildFunShareParams({ civEn: activeCivEn, isDetail: funViewKind === 'detail', routeId: activeFunRoute?.id, isScaled: Boolean(funPreview?.isScaledFromDefault), targetFieldTotal: funPreview?.targetFieldTotal, funCategory }),
    [activeCivEn, activeFunRoute, funCategory, funPreview, funViewKind],
  );
  const shareParams = useMemo(
    () => (isFunView ? funShareParams : buildDisplayedFormationShareParams({ activeCiv, activeRoute, canonicalPick, displayedBundle: effectiveDisplayedBundle, steadyQuery, trialPopQuery })),
    [activeCiv, activeRoute, canonicalPick, effectiveDisplayedBundle, funShareParams, isFunView, steadyQuery, trialPopQuery],
  );
  const imperialBlocked = Boolean(effectiveAge === 4 && effectiveDisplayedBundle && !effectiveDisplayedBundle.batch.mainResultUsable);
  const copyDisabled = isFunView
    ? Boolean(funViewKind === 'detail' && (!funPreview || funPreviewPending || !funDraftValid || routeInvalid))
    : Boolean(ageInvalid || !activeCiv || !activeRoute || !effectiveDisplayedBundle || hasConflict || batchControls.hasLocalDraftError || hasSupplyDraftError || hasFrontlineError || proj.relicBlocked || effectiveProjectionPending || isSliderPreviewing || imperialBlocked);
  const copyDisabledHint = isFunView ? '请先输入合法的野战人数后再复制链接' : isSliderPreviewing ? '松手确认档位后再复制链接' : effectiveProjectionPending ? '正在核对兵种和训练费，完成后再复制链接' : hasFrontlineError ? '前线建筑存在错误，请先修正或删除后再复制链接' : !activeCiv || !activeRoute || !effectiveDisplayedBundle ? '请先选择有效路线' : '当前存在冲突或越界参数，请先更正后再复制链接';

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
            {(Boolean(activeCiv) || isFunView) && !isInvalidMode && <FormationCopyLink key={location.search} shareParams={shareParams} disabled={copyDisabled} disabledHint={copyDisabledHint} />}
          </div>
        }
      />

      {helpOpen && (
        <section id="fm-help-panel" className="fm-help-panel ds-panel" data-testid="fm-help-panel" aria-label="使用说明">
          <p>{isFunView ? '浏览跨文明趣味阵地或查看单国推荐编队。调整野战规模仅缩放野战部队，建筑、驻军与圣物保持固定，点击即可仅带我方进入单位 PK。' : '选择我方文明和时代。帝王时代可拖动黄金滑杆切换整套阵容，默认按稳态余军统一配兵与核费；如需测算战损补兵，可展开「按指定人数单批试算」。'}</p>
        </section>
      )}

      {!isInvalidMode && <FormationModeBar activeMode={isFunView ? 'fun' : 'standard'} activeCivEn={activeCivEn || undefined} />}

      {isInvalidMode ? (
        <InvalidModeState />
      ) : isFunView ? (
        <>
          {activeCiv && (
            <div className="fm-top-controls ds-row-wrap-between" data-testid="fm-fun-top-controls">
              <div className="fm-top-civ-pair">
                <CivPicker id="formations-civ-picker" label="我方文明" value={activeCivEn} emptyText="选择文明" compactTrigger onChange={handlePickCiv} />
              </div>
              <span className="fm-fun-meta">帝王时代（只读）</span>
            </div>
          )}
          <FormationFunSection
            viewKind={funViewKind}
            activeCivEn={activeCivEn}
            activeCivZh={activeCiv?.zh ?? activeCivEn}
            funEntries={allFunEntries}
            catalog={catalog}
            activeFilter={funCategory}
            filterInvalid={funCategoryInvalid}
            loading={proj.anyResourcePending}
            error={Boolean(proj.anyResourceError && !proj.anyResourcePending)}
            retrying={proj.isRetrying}
            routeInvalid={routeInvalid}
            allCivRoutes={allRoutes ?? []}
            preview={funPreview}
            previewPending={funPreviewPending}
            sameTopicRoute={sameTopicStandardRoute}
            rawNParam={rawNParam}
            onRetry={handleRetry}
            onSelectFilter={handleSelectFunFilter}
            onSelectCard={(item, domId, href) => entityReturn.rememberFunCardClick(href, domId, item.route.id)}
            onCommitFieldCount={handleCommitFunFieldCount}
            onDraftValidityChange={setFunDraftValid}
            onSelectRecoveryRoute={(id) => { if (activeCivEn) navigateRouteParams({ civ: activeCivEn, route: id }, true, { focusFormationRoute: id }); }}
            onRecoverAge={(a) => selectAge(a, true)}
          />
        </>
      ) : (
        <>
          {activeCiv && (
            <FormationTopControls
              activeCivEn={activeCivEn} activeCiv={activeCiv} effectiveAge={effectiveAge} ageInvalid={ageInvalid}
              isFromMatchingCivDetail={originState.isFromMatchingCivDetail} disabled={Boolean(batchControls.hasTotalDraftError)}
              onPickCiv={handlePickCiv} onSelectAge={(a) => selectAge(a, false)} onBackToCivDetail={originState.handleBackToCivDetail}
            />
          )}

          {activeCivEn === 'Saxons' && (
            <SupplySaxonsControlled
              idPrefix="fm"
              variant="compact"
              value={clampSaxonControlled(effectiveDisplayedBundle?.batch.evaluation.saxonTcCastles)}
              disabled={Boolean(batchControls.hasTotalDraftError)}
              onChange={batchControls.handleChangeSaxonControlled}
            />
          )}

          {isDefaultExample && activeCiv && catalog && effectiveDisplayedBundle && !effectiveDisplayedBundle.batch.evaluation.linkError && !effectiveDisplayedBundle.batch.evaluation.inPlaceError && !effectiveProjectionPending && (
            <FormationDefaultBanner civZh={activeCiv.zh} age={effectiveAge} evaluation={effectiveDisplayedBundle.batch.evaluation} catalog={catalog} steadyQuery={steadyQuery} />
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
        batchControls={batchControls} imperialTrial={imperialTrial} steadyQuery={steadyQuery} backfillReceipt={activeBackfillReceipt}
        onResetDefaultImperial={handleResetDefaultImperial} onDismissBackfillReceipt={handleDismissBackfillReceipt}
        supplyPanelOpen={supplyPanelOpen} hasSupplyDraftError={hasSupplyDraftError} hasFrontlineError={hasFrontlineError}
        hasBackfillRelicSource={Boolean(activeBackfillReceipt && (activeBackfillReceipt.hasSupplyChanges || (activeBackfillReceipt.carriedSupplies?.length ?? 0) > 0))}
        onToggleSupplyPanel={handleToggleSupplyPanel} onOpenSupplyPanel={handleOpenSupplyPanel} onSupplyDraftErrorChange={setHasSupplyDraftError} onFrontlineErrorChange={setHasFrontlineError}
        onSwitchAlternative={handleSwitchAlternative} onOpenSteadyDetails={handleOpenSteadyDetails}
        goldSlider={goldSlider} onPickCiv={handlePickCiv}
        onAgeRetry={() => { resumeAgeViewportAfterError(); handleRetry(); }} onDetailsOpenChange={setDetailsOpen}
        onEntityClick={entityReturn.rememberEntityClick} onRecoverAge={(a) => selectAge(a, true)}
        onSelectRecoveryRoute={(id) => { if (!activeCivEn) return; batchControls.clearTotalDraft(); navigateRouteParams({ civ: activeCivEn, route: id }, true, { focusFormationRoute: id }); }}
        onResetPick={() => { if (activeCivEn && activeRoute) navigateRouteParams({ civ: activeCivEn, route: activeRoute.id, age: activeRoute.age }, true); }}
        onSelectGroup={(idx, ids) => {
          if (!activeCivEn || !activeRoute) return;
          batchControls.clearTotalDraft();
          const targetRoute = allRoutes?.find((r) => r.id === activeRoute.id);
          const groupUnits = targetRoute ? [...new Set([...targetRoute.units.core, ...ids])] : [];
          const nextMin = targetRoute && catalog ? formationMinPopForUnits(catalog, groupUnits, targetRoute.batchRoleOverrides) : 1;
          commitSwitchWithTotal({ civ: activeCivEn, age: activeRoute.age, routeId: activeRoute.id, pick: idx > 0 ? ids.join('.') : '', minTotal: nextMin, replace: true });
        }}
        onSelectLineupOption={handleSelectLineupOption}
        onOpenCandidate={handleOpenCandidate}
        onBackToFormal={handleBackToFormal}
        onNavigateTool={(href, domId) => { if (activeCivEn && activeRoute) entityReturn.navigateWithReturnSnapshot(href, { civ: activeCivEn, routeId: activeRoute.id, domId }); }}
      />
        </>
      )}
    </section>
  );
}
