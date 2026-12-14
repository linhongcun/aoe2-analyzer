import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { civByEn, civs } from '../../data';
import { DATA_PATCH } from '../../data/sources';
import type { FormationRouteView } from '../../domain/civFormations';
import { buildFormationsSearch, formationAnchor, parseFormationsQuery } from '../../domain/formationRoute';
import { AgePicker, buildAgeOptions } from '../../shared/ui/AgePicker';
import { CivPicker } from '../../shared/ui/CivPicker';
import { ToolPageHeader } from '../../shared/ui/ToolPageHeader';
import { useCoreTrees, useLazyResource } from '../../shared/utils/useCoreTrees';
import { FormationCopyLink } from './components/FormationCopyLink';
import { FormationRoutePanel } from './components/FormationRoutePanel';
import { FormationRouteTabs } from './components/FormationRouteTabs';
import {
  CandidateOnlyState,
  EmptyFormationState,
  ErrorFormationState,
  InvalidAgeState,
  InvalidCivState,
  InvalidPickState,
  InvalidRouteState,
  LoadingFormationState,
  NoRoutesState,
} from './components/FormationStateCards';
import {
  civFormationsCache,
  clearCachedProjectedRoutes,
  formationProjectionKey,
  getCachedProjectedRoute,
  loadCivFormations,
  projectFormationRouteCached,
} from './logic/formationsLoader';
import { useFormationsReturn } from './logic/useFormationsReturn';
import './formations.css';

type FormationAge = 2 | 3 | 4;
const AGE_SHORT = { 2: '封建', 3: '城堡', 4: '帝王' } as const;
const AGE_FULL = { 2: '封建时代', 3: '城堡时代', 4: '帝王时代' } as const;
const AGE_OPTIONS = buildAgeOptions([2, 3, 4], { short: true });

interface ProjectionState {
  readonly key: string;
  readonly view: FormationRouteView | null;
  readonly error: boolean;
}

const INITIAL_PROJECTION: ProjectionState = { key: '', view: null, error: false };
const validQueryAge = (age: { kind: string; age?: number }): FormationAge | undefined =>
  age.kind === 'explicit' && (age.age === 2 || age.age === 3 || age.age === 4) ? age.age : undefined;

export default function FormationsPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const rootRef = useRef<HTMLElement>(null);

  const queryState = useMemo(() => parseFormationsQuery(location.search, civs), [location.search]);
  const ageInvalid = queryState.age.kind === 'invalid';
  const queryAge = validQueryAge(queryState.age);
  const activeCivEn = queryState.kind === 'civ' ? queryState.civ : '';
  const activeCiv = activeCivEn ? civByEn(activeCivEn) : undefined;
  const needsCanonicalize = queryState.kind === 'civ' && queryState.needsCanonicalize;
  const shouldLoad = Boolean(activeCivEn && activeCiv && !needsCanonicalize && !ageInvalid);

  useEffect(() => {
    if (queryState.kind !== 'civ' || !queryState.needsCanonicalize) return;
    navigate({ pathname: '/formations', search: queryState.canonicalSearch }, { replace: true, state: location.state });
  }, [location.state, navigate, queryState]);

  const { core: coreRes, trees: treesRes, retry: retryCoreTrees } = useCoreTrees(shouldLoad);
  const {
    data: formationsData,
    pending: formationsPending,
    error: formationsError,
    retry: retryFormationsMod,
  } = useLazyResource(civFormationsCache, loadCivFormations, shouldLoad);

  const { error: coreError, pending: corePending, retry: retryCore } = coreRes;
  const { error: treesError, pending: treesPending, retry: retryTrees } = treesRes;

  const prevCivRef = useRef<string>('');
  useEffect(() => {
    if (!shouldLoad || !activeCivEn) {
      prevCivRef.current = '';
      return;
    }
    const changed = prevCivRef.current !== '' && prevCivRef.current !== activeCivEn;
    prevCivRef.current = activeCivEn;
    if (!changed) return;
    if (coreError && !corePending) retryCore();
    if (treesError && !treesPending) retryTrees();
    if (formationsError && !formationsPending) retryFormationsMod();
  }, [
    activeCivEn,
    shouldLoad,
    coreError,
    corePending,
    retryCore,
    treesError,
    treesPending,
    retryTrees,
    formationsError,
    formationsPending,
    retryFormationsMod,
  ]);

  const catalog = useMemo(() => (coreRes.data && treesRes.data ? { core: coreRes.data, trees: treesRes.data } : null), [coreRes.data, treesRes.data]);

  const allRoutes = useMemo(
    () => (shouldLoad && formationsData ? formationsData.formationRoutesFor(activeCivEn) : null),
    [activeCivEn, formationsData, shouldLoad],
  );
  const explicitRouteId = queryState.kind === 'civ' && queryState.route.kind === 'explicit' ? queryState.route.routeId : undefined;
  const explicitRoute = explicitRouteId !== undefined ? (allRoutes?.find((route) => route.id === explicitRouteId) ?? null) : null;
  const routeInvalid = Boolean(
    formationsData && queryState.kind === 'civ' && (queryState.route.kind === 'invalid' || (explicitRouteId !== undefined && explicitRoute === null)),
  );

  const effectiveAge: FormationAge = explicitRoute?.age ?? queryAge ?? 2;
  const ageRoutes = useMemo(() => (allRoutes ?? []).filter((route) => route.age === effectiveAge), [allRoutes, effectiveAge]);
  const formalRoutes = useMemo(() => ageRoutes.filter((route) => route.candidate !== true), [ageRoutes]);
  const candidateRoutes = useMemo(() => ageRoutes.filter((route) => route.candidate === true), [ageRoutes]);
  const activeRoute = explicitRoute ?? formalRoutes[0] ?? null;
  const candidateOnly = Boolean(!routeInvalid && activeRoute === null && !formalRoutes.length && candidateRoutes.length);

  const pickQuery = useMemo(() => (queryState.kind === 'civ' ? queryState.pick : { kind: 'default' as const }), [queryState]);
  const pickResolution = useMemo(() => {
    if (!formationsData || !activeRoute || routeInvalid) return null;
    if (pickQuery.kind === 'invalid') return { ok: false as const };
    return formationsData.resolveFormationPick(activeRoute, pickQuery.kind === 'explicit' ? pickQuery.raw : null);
  }, [activeRoute, formationsData, pickQuery, routeInvalid]);
  const pickInvalid = Boolean(activeRoute && pickQuery.kind === 'invalid') || Boolean(pickResolution && !pickResolution.ok);
  const selectedGroupIndex = pickResolution?.ok ? pickResolution.groupIndex : 0;
  const selectedGroupIds = activeRoute?.units.choices?.[selectedGroupIndex] ?? [];
  const canonicalPick = selectedGroupIndex > 0 ? selectedGroupIds.join('.') : '';
  const rawPickForProjection = pickQuery.kind === 'explicit' ? pickQuery.raw : null;

  const projectionKey = activeRoute && !pickInvalid ? formationProjectionKey(activeCivEn, activeRoute.age, activeRoute.id, canonicalPick) : '';
  const cachedView = useMemo(
    () =>
      projectionKey && catalog && activeRoute ? (getCachedProjectedRoute(activeCivEn, activeRoute.age, activeRoute.id, canonicalPick, catalog) ?? null) : null,
    [activeCivEn, activeRoute, canonicalPick, catalog, projectionKey],
  );

  const [projection, setProjection] = useState<ProjectionState>(INITIAL_PROJECTION);
  const [projectionAttempt, setProjectionAttempt] = useState(0);
  const [retryingCiv, setRetryingCiv] = useState<string | null>(null);
  const projectionSeqRef = useRef(0);

  useEffect(() => {
    if (!shouldLoad || !activeCivEn || !formationsData || !catalog || !activeRoute || pickInvalid || !projectionKey) return;
    if (cachedView) return;
    let live = true;
    const seq = ++projectionSeqRef.current;
    projectFormationRouteCached(formationsData, activeCivEn, activeRoute, canonicalPick, rawPickForProjection, catalog).then(
      (view) => {
        if (!live || projectionSeqRef.current !== seq) return;
        setProjection({ key: projectionKey, view, error: false });
        setRetryingCiv(null);
      },
      () => {
        if (!live || projectionSeqRef.current !== seq) return;
        setProjection({ key: projectionKey, view: null, error: true });
        setRetryingCiv(null);
      },
    );
    return () => {
      live = false;
    };
  }, [
    activeCivEn,
    activeRoute,
    cachedView,
    canonicalPick,
    catalog,
    formationsData,
    pickInvalid,
    projectionAttempt,
    projectionKey,
    rawPickForProjection,
    shouldLoad,
  ]);

  const activeView = cachedView ?? (projection.key === projectionKey ? projection.view : null);
  const previousProjectionPrefix = activeCivEn && activeRoute ? `${activeCivEn}|${activeRoute.age}|${activeRoute.id}|` : '';
  const pendingSameRouteView =
    !activeView && projection.view && previousProjectionPrefix && projection.key.startsWith(previousProjectionPrefix) ? projection.view : null;
  const displayedView = activeView ?? pendingSameRouteView;
  const projectionError = Boolean(projectionKey && projection.key === projectionKey && projection.error);
  const anyResourcePending = corePending || treesPending || formationsPending;
  const anyResourceError = coreError || treesError || formationsError;
  const isRetrying = Boolean(retryingCiv === activeCivEn && (anyResourcePending || (!anyResourceError && !projectionError && !activeView)));

  const [costNotesState, setCostNotesState] = useState<{ key: string; open: boolean }>({ key: '', open: false });
  const costNotesOpen = costNotesState.key === projectionKey && projectionKey ? costNotesState.open : false;
  const setCostNotesOpen = useCallback((open: boolean) => setCostNotesState({ key: projectionKey, open }), [projectionKey]);
  const restoreCostNotes = setCostNotesOpen;

  const entityReturn = useFormationsReturn({
    rootRef,
    civ: activeCivEn,
    age: effectiveAge,
    pick: canonicalPick,
    explicitRouteId,
    activeRouteId: displayedView?.route.id ?? null,
    blocked: !displayedView,
    costNotesOpen,
    onRestoreCostNotes: restoreCostNotes,
  });

  const consumedFocusKeyRef = useRef<string | null>(null);
  const stateFocusRouteId = (location.state as { focusFormationRoute?: unknown } | null)?.focusFormationRoute;

  useEffect(() => {
    if (typeof stateFocusRouteId !== 'string' || !stateFocusRouteId) return;
    if (!displayedView || displayedView.route.id !== stateFocusRouteId) return;
    if (navigationType === 'POP' || entityReturn.ownsRestore || consumedFocusKeyRef.current === location.key) return;
    const frame = requestAnimationFrame(() => {
      consumedFocusKeyRef.current = location.key;
      const heading = document.getElementById(formationAnchor(stateFocusRouteId));
      if (!heading || !rootRef.current?.contains(heading)) return;
      heading.focus({ preventScroll: true });
      const topbarBottom = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
      const rect = heading.getBoundingClientRect();
      if (rect.top < topbarBottom + 16 || rect.bottom > window.innerHeight - 16) {
        window.scrollBy(0, rect.top - (topbarBottom + 16));
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [activeCivEn, displayedView, entityReturn.ownsRestore, location.key, navigationType, stateFocusRouteId]);

  const handleRetry = useCallback(() => {
    if (!activeCivEn) return;
    setRetryingCiv(activeCivEn);
    setProjection(INITIAL_PROJECTION);
    if (catalog) clearCachedProjectedRoutes(activeCivEn, catalog);
    if (anyResourceError) {
      retryCoreTrees();
      retryFormationsMod();
    } else {
      setProjectionAttempt((count) => count + 1);
    }
  }, [activeCivEn, anyResourceError, catalog, retryCoreTrees, retryFormationsMod]);

  const selectAge = useCallback(
    (nextAge: FormationAge, replace = false) => {
      if (!replace && nextAge === effectiveAge && !ageInvalid && !routeInvalid && !projectionError) return;
      navigate(`/formations${buildFormationsSearch({ ...(activeCivEn ? { civ: activeCivEn } : {}), age: nextAge })}`, { replace, state: location.state });
    },
    [activeCivEn, ageInvalid, effectiveAge, location.state, navigate, projectionError, routeInvalid],
  );

  const handleAgePickerChange = useCallback(
    (value: string) => {
      const nextAge = Number(value);
      if (nextAge === 2 || nextAge === 3 || nextAge === 4) selectAge(nextAge);
    },
    [selectAge],
  );

  const handleInvalidAgeRecovery = useCallback((nextAge: FormationAge) => selectAge(nextAge, true), [selectAge]);

  const handlePickCiv = useCallback(
    (nextEn: string) => {
      if (!nextEn) return;
      if (nextEn === activeCivEn) {
        if (anyResourceError || projectionError) handleRetry();
        return;
      }
      setRetryingCiv(null);
      navigate(`/formations${buildFormationsSearch({ civ: nextEn, age: effectiveAge })}`);
    },
    [activeCivEn, anyResourceError, effectiveAge, handleRetry, navigate, projectionError],
  );

  const handleSelectTab = useCallback(
    (nextId: string) => {
      if (!activeCivEn) return;
      navigate(`/formations${buildFormationsSearch({ civ: activeCivEn, route: nextId, age: effectiveAge })}`, {
        replace: true,
        state: { formationTabSwitch: true },
      });
    },
    [activeCivEn, effectiveAge, navigate],
  );

  const handleSelectRecoveryRoute = useCallback(
    (chosenId: string) => {
      if (!activeCivEn) return;
      navigate(`/formations${buildFormationsSearch({ civ: activeCivEn, route: chosenId })}`, {
        replace: true,
        state: { focusFormationRoute: chosenId },
      });
    },
    [activeCivEn, navigate],
  );

  const [pickAnnouncement, setPickAnnouncement] = useState('');
  const handleSelectGroup = useCallback(
    (groupIndex: number, unitIds: readonly number[], unitNames: string) => {
      if (!activeCivEn || !activeRoute) return;
      setPickAnnouncement(`已切换为方案 ${groupIndex + 1}：${unitNames}`);
      navigate(
        `/formations${buildFormationsSearch({
          civ: activeCivEn,
          route: activeRoute.id,
          age: activeRoute.age,
          ...(groupIndex > 0 ? { pick: unitIds.join('.') } : {}),
        })}`,
        { replace: true, state: location.state },
      );
    },
    [activeCivEn, activeRoute, location.state, navigate],
  );

  const handleResetPick = useCallback(() => {
    if (!activeCivEn || !activeRoute) return;
    navigate(`/formations${buildFormationsSearch({ civ: activeCivEn, route: activeRoute.id, age: activeRoute.age })}`, { replace: true });
  }, [activeCivEn, activeRoute, navigate]);

  const loadingRouteHint = useMemo(() => {
    if (explicitRouteId === undefined) return undefined;
    const matched = allRoutes?.find((route) => route.id === explicitRouteId);
    return matched?.title ?? explicitRouteId;
  }, [explicitRouteId, allRoutes]);

  const invalidPickGroupNames = useMemo(
    () => (activeRoute?.units.choices ?? []).map((group) => group.map((id) => catalog?.core.unitById[id]?.zh ?? `单位 ${id}`).join('＋')),
    [activeRoute, catalog],
  );

  const renderContent = () => {
    if (queryState.kind === 'empty') return <EmptyFormationState age={queryAge ?? 2} />;
    if (queryState.kind === 'invalid-civ') return <InvalidCivState />;
    if (ageInvalid) return <InvalidAgeState onSelectAge={handleInvalidAgeRecovery} />;
    if (!activeCiv || needsCanonicalize) {
      return activeCiv ? (
        <LoadingFormationState civZh={activeCiv.zh} ageLabel={AGE_FULL[effectiveAge]} routeHint={loadingRouteHint} retrying={false} />
      ) : (
        <InvalidCivState />
      );
    }
    if (formationsError && !formationsPending) {
      return <ErrorFormationState civEn={activeCiv.en} civZh={activeCiv.zh} ageLabel={AGE_FULL[effectiveAge]} retrying={isRetrying} onRetry={handleRetry} />;
    }
    if (!formationsData) {
      return <LoadingFormationState civZh={activeCiv.zh} ageLabel={AGE_FULL[effectiveAge]} routeHint={loadingRouteHint} retrying={isRetrying} />;
    }
    if (!allRoutes?.length) {
      return <NoRoutesState civEn={activeCiv.en} civZh={activeCiv.zh} age={effectiveAge} onSelectAge={handleInvalidAgeRecovery} />;
    }
    if (routeInvalid) {
      return <InvalidRouteState civZh={activeCiv.zh} routes={allRoutes} onSelectRoute={handleSelectRecoveryRoute} onSelectAge={handleInvalidAgeRecovery} />;
    }
    if (!ageRoutes.length) {
      return <NoRoutesState civEn={activeCiv.en} civZh={activeCiv.zh} age={effectiveAge} onSelectAge={handleInvalidAgeRecovery} />;
    }
    if (candidateOnly) {
      return (
        <CandidateOnlyState
          civZh={activeCiv.zh}
          age={effectiveAge}
          candidates={candidateRoutes}
          onSelectRoute={handleSelectRecoveryRoute}
          onSelectAge={handleInvalidAgeRecovery}
        />
      );
    }
    if (activeRoute && pickInvalid) {
      return (
        <InvalidPickState
          route={activeRoute}
          groupNames={invalidPickGroupNames}
          onResetPick={handleResetPick}
          onSelectGroup={(index) => {
            const group = activeRoute.units.choices?.[index] ?? [];
            handleSelectGroup(index, group, invalidPickGroupNames[index] ?? group.join('＋'));
          }}
        />
      );
    }
    if ((anyResourceError && !anyResourcePending) || projectionError) {
      return <ErrorFormationState civEn={activeCiv.en} civZh={activeCiv.zh} ageLabel={AGE_FULL[effectiveAge]} retrying={isRetrying} onRetry={handleRetry} />;
    }
    if (!catalog || !activeRoute) {
      return <LoadingFormationState civZh={activeCiv.zh} ageLabel={AGE_FULL[effectiveAge]} routeHint={loadingRouteHint} retrying={isRetrying} />;
    }

    const ageMismatch = queryState.kind === 'civ' && queryState.age.kind === 'explicit' && queryState.age.age !== activeRoute.age;
    return (
      <section className="formations-result-card ds-panel" data-testid="formations-result">
        <div className="formations-result-head">
          <div className="formations-result-title-group">
            <h2>{activeCiv.zh}配兵建议</h2>
            <span className="formations-route-count num nw">{ageRoutes.length} 条路线</span>
          </div>
          <FormationCopyLink
            key={`${activeCiv.en}:${activeRoute.age}:${activeRoute.id}:${canonicalPick ?? ''}`}
            civ={activeCiv.en}
            routeId={activeRoute.id}
            age={activeRoute.age}
            pick={canonicalPick}
          />
        </div>
        {ageMismatch && (
          <p className="formation-age-restore-note" role="status" data-testid="formation-age-restore-note">
            已按这条路线恢复到{AGE_SHORT[activeRoute.age]}时代。复制链接会保留这个时代。
          </p>
        )}
        <FormationRouteTabs
          routes={ageRoutes.map((route) => ({
            id: route.id,
            title: route.title,
            ageLabel: AGE_FULL[route.age],
            candidate: route.candidate === true,
          }))}
          activeId={activeRoute.id}
          onSelect={handleSelectTab}
        />
        {displayedView ? (
          <FormationRoutePanel
            key={`${activeCiv.en}:${activeRoute.id}`}
            view={displayedView}
            civ={activeCiv.en}
            catalog={catalog}
            multiRoute={ageRoutes.length > 1}
            onEntityClick={entityReturn.rememberEntityClick}
            onSelectGroup={handleSelectGroup}
            pickAnnouncement={pickAnnouncement}
            costNotesOpen={costNotesOpen}
            onCostNotesOpenChange={setCostNotesOpen}
          />
        ) : (
          <div className="formation-card formation-panel-loading" role="status">
            正在加载当前路线…
          </div>
        )}
      </section>
    );
  };

  const agePickerValue = ageInvalid ? '' : String(effectiveAge);
  return (
    <section className="pane formations-page" data-testid="formations-page" ref={rootRef}>
      <ToolPageHeader flush title="阵容推荐" description="按文明和时代选兵，看看何时升级、换兵或停补。建议适用于一对一常规陆战。" />
      <section className="formations-condition-card ds-panel" aria-label="选择文明和时代" data-testid="formations-condition-card">
        <div className="formations-condition-row">
          <div className="formations-picker-field">
            <label className="formations-field-label" htmlFor="formations-civ-picker">
              我方文明
            </label>
            <CivPicker
              id="formations-civ-picker"
              label="我方文明"
              value={activeCivEn}
              emptyText="选择文明"
              compactTrigger
              invalid={queryState.kind === 'invalid-civ'}
              onChange={handlePickCiv}
            />
          </div>
          <div className="formations-picker-field formations-age-field">
            <span className="formations-field-label" id="formations-age-label">
              我方时代
            </span>
            <AgePicker
              variant="inline"
              inlineStyle="segmented"
              label="我方时代"
              labelledBy="formations-age-label"
              value={agePickerValue}
              options={AGE_OPTIONS}
              invalid={ageInvalid}
              compact
              testId="formations-age-picker"
              onChange={handleAgePickerChange}
            />
          </div>
          <p className="formations-patch-meta">
            游戏数据{' '}
            <span className="num nw">
              DE {DATA_PATCH.build} {DATA_PATCH.date}
            </span>
          </p>
        </div>
      </section>
      {renderContent()}
    </section>
  );
}
