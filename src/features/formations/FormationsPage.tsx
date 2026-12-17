import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import type { FormalLineupOption, ImperialGoldTierId } from '../../domain/civFormations';
import { FORMATION_BATCH_DEFAULT_TOTAL } from '../../domain/formationBatchAlloc';
import { buildFormationsSearch, formationAnchor, type FormationsSearchParams } from '../../domain/formationRoute';
import { Icon } from '../../shared/ui/Icon';
import { ToolPageHeader } from '../../shared/ui/ToolPageHeader';
import { FormationCopyLink } from './components/FormationCopyLink';
import { FormationsResultContent } from './components/FormationsResultContent';
import { InvalidBatchLinkBanner } from './components/FormationStateCards';
import { FormationTopControls } from './components/FormationTopControls';
import { batchToSearchParams, buildDisplayedFormationShareParams } from './logic/formationQueryParams';
import { findFirstImperialTierTarget, minTotalForRouteLineup } from './logic/formationsLoader';
import { useFormationAgeViewport } from './logic/useFormationAgeViewport';
import { useFormationGoldSlider } from './logic/useFormationGoldSlider';
import { useFormationsBatchControls } from './logic/useFormationsBatchControls';
import { useFormationsOrigin, type FormationAge } from './logic/useFormationsOrigin';
import { useFormationsProjection } from './logic/useFormationsProjection';
import { useFormationsReturn } from './logic/useFormationsReturn';
import './formations.css';
import './formations-slider.css';
import './formations-details.css';

function stripFocusRouteState(state: unknown): unknown {
  if (!state || typeof state !== 'object' || !('focusFormationRoute' in state)) return state;
  const rest = { ...(state as Record<string, unknown>) };
  delete rest.focusFormationRoute;
  return Object.keys(rest).length > 0 ? rest : null;
}

export default function FormationsPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const rootRef = useRef<HTMLElement>(null);

  const proj = useFormationsProjection(location.search);
  const {
    queryState, ageInvalid, queryAge, activeCivEn, activeCiv, formationsData, catalog, allRoutes,
    explicitRouteId, routeInvalid, effectiveAge, formalRoutes, activeRoute, canonicalPick,
    activeBundle, displayedBundle, projectionPending, projectionError, anyResourceError, handleRetry, clearRetryingCiv,
  } = proj;

  useEffect(() => {
    if (!queryState.needsCanonicalize || queryState.canonicalSearch === undefined) return;
    navigate({ pathname: '/formations', search: queryState.canonicalSearch }, { replace: true, state: location.state });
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
  const [detailsState, setDetailsState] = useState<{ key: string; open: boolean }>({ key: '', open: false });
  const detailsOpen = detailsState.key === baseRouteKey && baseRouteKey ? detailsState.open : false;
  const setDetailsOpen = useCallback((open: boolean) => setDetailsState({ key: baseRouteKey, open }), [baseRouteKey]);

  const entityReturn = useFormationsReturn({
    rootRef,
    civ: activeCivEn,
    age: effectiveAge,
    explicitRouteId,
    activeRouteId: activeBundle?.view.route.id ?? null,
    blocked: !activeBundle,
    detailsOpen,
    onRestoreDetailsOpen: setDetailsOpen,
  });

  const originState = useFormationsOrigin(activeCivEn);

  const ageViewport = useFormationAgeViewport({
    rootRef,
    civ: activeCivEn,
    effectiveAge,
    ready: Boolean(activeBundle),
    failed: Boolean(anyResourceError || projectionError),
  });
  const { begin: beginAgeViewport, pending: pendingAgeTransition, resumeAfterError: resumeAgeViewportAfterError, shouldSkipScrollTop: shouldSkipAgeScrollTop } = ageViewport;

  const effectiveDisplayedBundle = pendingAgeTransition ? activeBundle : displayedBundle;
  const effectiveProjectionPending = pendingAgeTransition ? false : projectionPending;
  const resultProj = pendingAgeTransition ? { ...proj, displayedBundle: effectiveDisplayedBundle, projectionPending: false } : proj;

  const stateFocusRouteId = (location.state as { focusFormationRoute?: unknown } | null)?.focusFormationRoute;
  const lastScrollTopKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (navigationType !== 'PUSH' || entityReturn.ownsRestore || shouldSkipAgeScrollTop(location.search) || (typeof stateFocusRouteId === 'string' && stateFocusRouteId)) return;
    if (lastScrollTopKeyRef.current === location.key) return;
    lastScrollTopKeyRef.current = location.key;
    window.scrollTo(0, 0);
  }, [entityReturn.ownsRestore, location.key, location.search, navigationType, shouldSkipAgeScrollTop, stateFocusRouteId]);

  const consumedFocusKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (typeof stateFocusRouteId !== 'string' || !stateFocusRouteId || !effectiveDisplayedBundle || effectiveDisplayedBundle.view.route.id !== stateFocusRouteId) return;
    if (navigationType === 'POP' || entityReturn.ownsRestore || consumedFocusKeyRef.current === location.key) return;
    const frame = requestAnimationFrame(() => {
      consumedFocusKeyRef.current = location.key;
      const heading = document.getElementById(formationAnchor(stateFocusRouteId));
      if (!heading || !rootRef.current?.contains(heading)) return;
      heading.focus({ preventScroll: true });
      const topbarBottom = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
      const rect = heading.getBoundingClientRect();
      if (rect.top < topbarBottom + 16 || rect.bottom > window.innerHeight - 16) window.scrollBy(0, rect.top - (topbarBottom + 16));
    });
    return () => cancelAnimationFrame(frame);
  }, [effectiveDisplayedBundle, entityReturn.ownsRestore, location.key, navigationType, stateFocusRouteId]);

  const navigateRouteParams = useCallback(
    (params: FormationsSearchParams, replace = true, state: unknown = location.state) => {
      navigate(`/formations${buildFormationsSearch(params)}`, { replace, state });
    },
    [location.state, navigate],
  );

  const currentBaseParams = useCallback((): FormationsSearchParams => {
    if (!activeCivEn || !activeRoute) return {};
    return { civ: activeCivEn, age: activeRoute.age, route: activeRoute.id, ...(canonicalPick ? { pick: canonicalPick } : {}) };
  }, [activeCivEn, activeRoute, canonicalPick]);

  const batchControls = useFormationsBatchControls({
    search: location.search,
    displayedBundle: effectiveDisplayedBundle,
    currentBaseParams,
    navigateRouteParams,
    navigateWithReturnSnapshot: entityReturn.navigateWithReturnSnapshot,
  });

  const currentValidTotal = useCallback((): number => {
    const ev = effectiveDisplayedBundle?.batch.evaluation;
    return !ev || ev.linkError || ev.inPlaceError ? FORMATION_BATCH_DEFAULT_TOTAL : ev.total;
  }, [effectiveDisplayedBundle]);

  const commitSwitchWithTotal = useCallback(
    (opts: {
      readonly civ?: string;
      readonly age?: FormationAge;
      readonly routeId?: string;
      readonly pick?: string;
      readonly minTotal: number;
      readonly fromTotal?: number;
      readonly replace?: boolean;
      readonly state?: unknown;
      readonly withTotal?: boolean;
    }): string => {
      const baseTotal = opts.fromTotal ?? currentValidTotal();
      const applyTotal = opts.withTotal !== false && Boolean(opts.civ);
      const lifted = applyTotal && baseTotal < opts.minTotal;
      const nextTotal = lifted ? Math.max(FORMATION_BATCH_DEFAULT_TOTAL, opts.minTotal) : baseTotal;
      const nextParams: FormationsSearchParams = {
        ...(opts.civ ? { civ: opts.civ } : {}),
        ...(opts.age !== undefined ? { age: opts.age } : {}),
        ...(opts.routeId ? { route: opts.routeId } : {}),
        ...(opts.pick ? { pick: opts.pick } : {}),
        ...(applyTotal ? batchToSearchParams({ total: nextTotal }) : {}),
      };
      const nextSearch = buildFormationsSearch(nextParams);
      if (lifted) batchControls.recordMinTotalLift(nextSearch, opts.minTotal, nextTotal);
      else batchControls.clearMinTotalLift();
      navigate(`/formations${nextSearch}`, { replace: opts.replace ?? true, state: opts.state ?? location.state });
      return nextSearch;
    },
    [batchControls, currentValidTotal, location.state, navigate],
  );

  const goldSlider = useFormationGoldSlider({
    civEn: activeCivEn,
    search: location.search,
    disabled: Boolean(effectiveProjectionPending || batchControls.hasLocalDraftError || projectionError || anyResourceError),
    activeBundle,
    projectionError: Boolean(projectionError || anyResourceError),
    goldTiers: effectiveDisplayedBundle?.batch.goldTiers ?? null,
    allRoutes,
    formationsData,
    catalog,
    onCommitNavigation: (params) => {
      batchControls.clearTotalDraft();
      navigateRouteParams(params, true);
    },
    onMinTotalLift: batchControls.recordMinTotalLift,
    onClearMinTotalLift: batchControls.clearMinTotalLift,
  });

  useEffect(() => {
    const pending = pendingCivTierRef.current;
    if (!pending || pending.civ !== activeCivEn || effectiveAge !== 4 || !allRoutes) return;
    pendingCivTierRef.current = null;
    const target = findFirstImperialTierTarget(allRoutes, pending.tier);
    if (!target) return;
    const firstFormal = allRoutes.find((r) => r.age === 4 && r.candidate !== true);
    if (firstFormal && target.routeId === firstFormal.id && !target.pick) return;
    commitSwitchWithTotal({ civ: activeCivEn, age: 4, routeId: target.routeId, pick: target.pick, minTotal: target.minTotal, fromTotal: pending.fromTotal, replace: true });
  }, [activeCivEn, allRoutes, commitSwitchWithTotal, effectiveAge]);

  const selectAge = useCallback(
    (nextAge: FormationAge, replace = false) => {
      if (!replace && nextAge === effectiveAge && !ageInvalid && !routeInvalid) return;
      batchControls.clearTotalDraft();
      let routeId: string | undefined;
      let pick: string | undefined;
      let minTotal = 1;
      if (activeCivEn && allRoutes) {
        if (nextAge === 4) {
          const remembered = lastFormalTierByCivRef.current[activeCivEn] ?? lastFormalTierRef.current;
          const target = remembered ? findFirstImperialTierTarget(allRoutes, remembered) : null;
          if (target) {
            routeId = target.routeId;
            pick = target.pick || undefined;
            minTotal = target.minTotal;
          } else {
            minTotal = minTotalForRouteLineup(allRoutes.find((r) => r.age === 4 && r.candidate !== true));
          }
        } else {
          minTotal = minTotalForRouteLineup(allRoutes.find((r) => r.age === nextAge && r.candidate !== true));
        }
      }
      const nextSearch = commitSwitchWithTotal({
        civ: activeCivEn || undefined,
        age: nextAge,
        routeId,
        pick,
        minTotal,
        replace,
        state: stripFocusRouteState(location.state),
      });
      if (activeCivEn && !replace) beginAgeViewport(nextAge, nextSearch);
    },
    [activeCivEn, ageInvalid, allRoutes, batchControls, beginAgeViewport, commitSwitchWithTotal, effectiveAge, location.state, routeInvalid],
  );

  const handleInvalidAgeRecovery = useCallback((nextAge: FormationAge) => selectAge(nextAge, true), [selectAge]);
  const handleSelectAge = useCallback((nextAge: FormationAge) => selectAge(nextAge, false), [selectAge]);
  const handleAgeRetry = useCallback(() => {
    resumeAgeViewportAfterError();
    handleRetry();
  }, [handleRetry, resumeAgeViewportAfterError]);

  const handlePickCiv = useCallback(
    (nextEn: string) => {
      if (!nextEn) return;
      if (nextEn === activeCivEn) {
        if (anyResourceError || projectionError) handleRetry();
        return;
      }
      batchControls.clearTotalDraft();
      clearRetryingCiv();
      if (!activeCivEn) {
        navigate(`/formations${buildFormationsSearch({ civ: nextEn, ...(queryAge !== undefined ? { age: queryAge } : {}) })}`);
        return;
      }
      const prevTier = activeTierId ?? lastFormalTierRef.current;
      let routeId: string | undefined;
      let pick: string | undefined;
      let minTotal = 1;
      if (effectiveAge === 4 && prevTier) {
        const nextRoutes = formationsData?.formationRoutesFor(nextEn) ?? null;
        if (nextRoutes) {
          const target = findFirstImperialTierTarget(nextRoutes, prevTier);
          if (target) {
            routeId = target.routeId;
            pick = target.pick || undefined;
            minTotal = target.minTotal;
          } else {
            minTotal = minTotalForRouteLineup(nextRoutes.find((r) => r.age === 4 && r.candidate !== true));
          }
        } else {
          pendingCivTierRef.current = { civ: nextEn, tier: prevTier, fromTotal: currentValidTotal() };
        }
      } else if (formationsData) {
        const nextRoutes = formationsData.formationRoutesFor(nextEn) ?? [];
        minTotal = minTotalForRouteLineup(nextRoutes.find((r) => r.age === effectiveAge && r.candidate !== true));
      }
      commitSwitchWithTotal({ civ: nextEn, age: effectiveAge, routeId, pick, minTotal, replace: false });
    },
    [activeCivEn, activeTierId, anyResourceError, batchControls, clearRetryingCiv, commitSwitchWithTotal, currentValidTotal, effectiveAge, formationsData, handleRetry, navigate, projectionError, queryAge],
  );

  const handleSelectLineupOption = useCallback(
    (option: FormalLineupOption) => {
      if (!activeCivEn || !activeRoute) return;
      if (option.routeId === activeRoute.id && option.pick === canonicalPick) return;
      batchControls.clearTotalDraft();
      commitSwitchWithTotal({ civ: activeCivEn, age: option.age, routeId: option.routeId, pick: option.pick, minTotal: option.unitIds.length, replace: true });
    },
    [activeCivEn, activeRoute, batchControls, canonicalPick, commitSwitchWithTotal],
  );

  const handleOpenCandidate = useCallback(
    (candidateRouteId: string) => {
      if (!activeCivEn || !activeRoute) return;
      lastFormalRouteByScopeRef.current[`${activeCivEn}|${effectiveAge}`] = { routeId: activeRoute.id, pick: canonicalPick };
      batchControls.clearTotalDraft();
      const candRoute = allRoutes?.find((r) => r.id === candidateRouteId);
      commitSwitchWithTotal({ civ: activeCivEn, age: effectiveAge, routeId: candidateRouteId, minTotal: minTotalForRouteLineup(candRoute), replace: true });
      requestAnimationFrame(() => rootRef.current?.querySelector<HTMLButtonElement>('[data-testid="fm-back-to-formal-route"]')?.focus({ preventScroll: true }));
    },
    [activeCivEn, activeRoute, allRoutes, batchControls, canonicalPick, commitSwitchWithTotal, effectiveAge],
  );

  const handleBackToFormal = useCallback(() => {
    if (!activeCivEn) return;
    const saved = lastFormalRouteByScopeRef.current[`${activeCivEn}|${effectiveAge}`];
    const targetRouteId = saved?.routeId ?? formalRoutes[0]?.id;
    const targetPick = saved ? saved.pick : '';
    if (!targetRouteId) return;
    batchControls.clearTotalDraft();
    const targetRoute = allRoutes?.find((r) => r.id === targetRouteId);
    commitSwitchWithTotal({ civ: activeCivEn, age: effectiveAge, routeId: targetRouteId, pick: targetPick, minTotal: minTotalForRouteLineup(targetRoute, targetPick), replace: true });
    requestAnimationFrame(() => rootRef.current?.querySelector<HTMLButtonElement>('[data-testid^="fm-open-candidate-"]')?.focus({ preventScroll: true }));
  }, [activeCivEn, allRoutes, batchControls, commitSwitchWithTotal, effectiveAge, formalRoutes]);

  const handleSelectRecoveryRoute = useCallback(
    (chosenId: string) => {
      if (!activeCivEn) return;
      batchControls.clearTotalDraft();
      navigateRouteParams({ civ: activeCivEn, route: chosenId }, true, { focusFormationRoute: chosenId });
    },
    [activeCivEn, batchControls, navigateRouteParams],
  );

  const handleSelectGroup = useCallback(
    (groupIndex: number, unitIds: readonly number[]) => {
      if (!activeCivEn || !activeRoute) return;
      batchControls.clearTotalDraft();
      navigateRouteParams({ civ: activeCivEn, route: activeRoute.id, age: activeRoute.age, ...(groupIndex > 0 ? { pick: unitIds.join('.') } : {}), ...batchToSearchParams({ total: currentValidTotal() }) }, true);
    },
    [activeCivEn, activeRoute, batchControls, currentValidTotal, navigateRouteParams],
  );

  const handleResetPick = useCallback(() => {
    if (!activeCivEn || !activeRoute) return;
    navigateRouteParams({ civ: activeCivEn, route: activeRoute.id, age: activeRoute.age }, true);
  }, [activeCivEn, activeRoute, navigateRouteParams]);

  const handleNavigateTool = useCallback(
    (href: string, domId: string) => {
      if (!activeCivEn || !activeRoute) return;
      entityReturn.navigateWithReturnSnapshot(href, { civ: activeCivEn, routeId: activeRoute.id, domId });
    },
    [activeCivEn, activeRoute, entityReturn],
  );

  const loadingRouteHint = useMemo(() => (explicitRouteId === undefined ? undefined : (allRoutes?.find((r) => r.id === explicitRouteId)?.title ?? explicitRouteId)), [explicitRouteId, allRoutes]);
  const invalidPickGroupNames = useMemo(
    () => (activeRoute?.units.choices ?? []).map((group) => group.map((id) => catalog?.core.unitById[id]?.zh ?? `单位 ${id}`).join('＋')),
    [activeRoute, catalog],
  );

  const batchEval = effectiveDisplayedBundle?.batch.evaluation;
  const batchProd = effectiveDisplayedBundle?.batch.production;
  const hasConflict = Boolean(batchEval?.linkError || batchEval?.inPlaceError || batchProd?.queueError);
  const isSliderPreviewing = goldSlider.isDragging || Boolean(goldSlider.previewBundle);
  const showCopyLink = queryState.kind !== 'empty' && Boolean(activeCiv);
  const shareParams = useMemo(() => buildDisplayedFormationShareParams({ activeCiv, activeRoute, canonicalPick, displayedBundle: effectiveDisplayedBundle }), [activeCiv, activeRoute, canonicalPick, effectiveDisplayedBundle]);
  const copyDisabled = Boolean(!activeCiv || !activeRoute || !effectiveDisplayedBundle || hasConflict || batchControls.hasLocalDraftError || effectiveProjectionPending || isSliderPreviewing);
  const copyDisabledHint = isSliderPreviewing
    ? '松手确认档位后再复制链接'
    : effectiveProjectionPending
      ? '正在核对兵种和训练费，完成后再复制链接'
      : !activeCiv || !activeRoute || !effectiveDisplayedBundle
        ? '请先选择有效路线'
        : '当前存在冲突或越界参数，请先更正后再复制链接';

  return (
    <section className="pane formations-page" data-testid="formations-page" ref={rootRef}>
      <ToolPageHeader
        flush
        title="阵容推荐"
        dock={
          <div className="fm-tool-dock-actions">
            <button type="button" className="fm-help-toggle" data-testid="fm-help-toggle" aria-expanded={helpOpen} aria-controls="fm-help-panel" onClick={() => setHelpOpen((open) => !open)}>
              <Icon name="circle-help" />
              <span>怎么用</span>
            </button>
            {showCopyLink && <FormationCopyLink key={location.search} shareParams={shareParams} disabled={copyDisabled} disabledHint={copyDisabledHint} />}
          </div>
        }
      />

      {helpOpen && (
        <section id="fm-help-panel" className="fm-help-panel ds-panel" data-testid="fm-help-panel" aria-label="使用说明">
          <p>选择我方文明和时代。帝王时代可拖动黄金滑杆切换整套阵容。调整总兵量后，查看配兵人数和训练总费。</p>
        </section>
      )}

      {activeCiv && (
        <FormationTopControls
          activeCivEn={activeCivEn}
          activeCiv={activeCiv}
          effectiveAge={effectiveAge}
          ageInvalid={ageInvalid}
          isFromMatchingCivDetail={originState.isFromMatchingCivDetail}
          disabled={Boolean(batchControls.hasLocalDraftError)}
          onPickCiv={handlePickCiv}
          onSelectAge={handleSelectAge}
          onBackToCivDetail={originState.handleBackToCivDetail}
        />
      )}

      {effectiveDisplayedBundle?.batch.evaluation.linkError && (
        <InvalidBatchLinkBanner reason={effectiveDisplayedBundle.batch.evaluation.linkError} onReset={batchControls.handleResetBadBatchLink} />
      )}

      <FormationsResultContent
        proj={resultProj}
        detailsOpen={detailsOpen}
        invalidPickGroupNames={invalidPickGroupNames}
        loadingRouteHint={loadingRouteHint}
        ageTransitionActive={Boolean(pendingAgeTransition)}
        agePanelMinHeight={pendingAgeTransition?.panelHeight}
        batchControls={batchControls}
        goldSlider={goldSlider}
        onPickCiv={handlePickCiv}
        onAgeRetry={handleAgeRetry}
        onDetailsOpenChange={setDetailsOpen}
        onEntityClick={entityReturn.rememberEntityClick}
        onRecoverAge={handleInvalidAgeRecovery}
        onSelectRecoveryRoute={handleSelectRecoveryRoute}
        onResetPick={handleResetPick}
        onSelectGroup={handleSelectGroup}
        onSelectLineupOption={handleSelectLineupOption}
        onOpenCandidate={handleOpenCandidate}
        onBackToFormal={handleBackToFormal}
        onNavigateTool={handleNavigateTool}
      />
    </section>
  );
}
