import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { civByEn, civs } from '../../data';
import type { DirectedActionSelection } from '../../domain/civFormations';
import type { EnemyIntel } from '../../domain/formationEnemyCatalog';
import { buildFormationsSearch, formationAnchor, parseFormationsQuery, type FormationsSearchParams } from '../../domain/formationRoute';
import { ToolPageHeader } from '../../shared/ui/ToolPageHeader';
import { useCoreTrees, useLazyResource } from '../../shared/utils/useCoreTrees';
import { FormationCopyLink } from './components/FormationCopyLink';
import { FormationsConditionBar } from './components/FormationsConditionBar';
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
import { enemyToSearchParams, selectionToSearchParams, serializeActionKey, serializeEnemyKey } from './logic/formationQueryParams';
import {
  civFormationsCache,
  clearCachedProjectedRoutes,
  formationProjectionKey,
  getCachedProjectedBundle,
  getLastCachedRouteBundle,
  loadCivFormations,
  projectFormationWithEnemyCached,
  recordLastRouteBundle,
  type ProjectedFormationBundle,
} from './logic/formationsLoader';
import { useFormationsEnemyControls } from './logic/useFormationsEnemyControls';
import { useFormationsReturn } from './logic/useFormationsReturn';
import './formations.css';
import './formations-enemy.css';

type FormationAge = 2 | 3 | 4;
const AGE_SHORT = { 2: '封建', 3: '城堡', 4: '帝王' } as const;
const AGE_FULL = { 2: '封建时代', 3: '城堡时代', 4: '帝王时代' } as const;
const NO_ENEMY: EnemyIntel = { mode: 'none' };

interface ProjectionState {
  readonly key: string;
  readonly bundle: ProjectedFormationBundle | null;
  readonly error: boolean;
}

const INITIAL_PROJECTION: ProjectionState = { key: '', bundle: null, error: false };
const validQueryAge = (age: { kind: string; age?: number }): FormationAge | undefined =>
  age.kind === 'explicit' && (age.age === 2 || age.age === 3 || age.age === 4) ? age.age : undefined;

export default function FormationsPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const rootRef = useRef<HTMLElement>(null);
  const enemyHeadingRef = useRef<HTMLHeadingElement>(null);
  const enemyTriggerRef = useRef<HTMLButtonElement>(null);
  const adviceHeadingRef = useRef<HTMLHeadingElement>(null);
  const pendingFocusRef = useRef<'advice' | 'enemy' | 'trigger' | null>(null);
  const editorSavedScrollYRef = useRef<number | null>(null);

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
  }, [activeCivEn, shouldLoad, coreError, corePending, retryCore, treesError, treesPending, retryTrees, formationsError, formationsPending, retryFormationsMod]);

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

  const enemyQuery = useMemo(() => (queryState.kind === 'civ' ? queryState.enemy : { kind: 'none' as const }), [queryState]);
  const actionQuery = useMemo(
    () => (queryState.kind === 'civ' ? queryState.action : { kind: 'valid' as const, values: { tight: false, field: false } }),
    [queryState],
  );
  const enemyIntel: EnemyIntel = useMemo(() => (enemyQuery.kind === 'valid' ? enemyQuery.intel : NO_ENEMY), [enemyQuery]);
  const enemySyntaxError = enemyQuery.kind === 'invalid' ? enemyQuery.reason : null;
  const actionSyntaxError = actionQuery.kind === 'invalid' ? actionQuery.reason : null;
  const actionSelection: DirectedActionSelection = useMemo(() => (actionQuery.kind === 'valid' ? actionQuery.values : {}), [actionQuery]);

  const enemyKey = serializeEnemyKey(enemyQuery);
  const actionKey = serializeActionKey(actionQuery);
  const projectionKey =
    activeRoute && !pickInvalid ? formationProjectionKey(activeCivEn, activeRoute.age, activeRoute.id, canonicalPick, enemyKey, actionKey) : '';

  const cachedBundle = useMemo(
    () =>
      projectionKey && catalog && activeRoute
        ? (getCachedProjectedBundle(activeCivEn, activeRoute.age, activeRoute.id, canonicalPick, enemyKey, actionKey, catalog) ?? null)
        : null,
    [actionKey, activeCivEn, activeRoute, canonicalPick, catalog, enemyKey, projectionKey],
  );

  const [projection, setProjection] = useState<ProjectionState>(INITIAL_PROJECTION);
  const [projectionAttempt, setProjectionAttempt] = useState(0);
  const [retryingCiv, setRetryingCiv] = useState<string | null>(null);
  const [editorState, setEditorState] = useState<{ search: string; open: boolean }>({ search: '', open: false });
  const editorOpen = editorState.search === location.search && editorState.open;
  const setEditorOpen = useCallback((open: boolean) => setEditorState({ search: location.search, open }), [location.search]);
  const [setupExpanded, setSetupExpanded] = useState(false);
  const [pickAnnouncement, setPickAnnouncement] = useState('');
  const [adviceAnnouncement, setAdviceAnnouncement] = useState('');
  const projectionSeqRef = useRef(0);

  useEffect(() => {
    if (!shouldLoad || !activeCivEn || !formationsData || !catalog || !activeRoute || pickInvalid || !projectionKey) return;
    if (cachedBundle) return;
    let live = true;
    const seq = ++projectionSeqRef.current;
    projectFormationWithEnemyCached(
      formationsData,
      activeCivEn,
      activeRoute,
      canonicalPick,
      rawPickForProjection,
      enemyKey,
      actionKey,
      { enemy: enemyIntel, enemySyntaxError, actionSyntaxError, selection: actionSelection },
      catalog,
    ).then(
      (bundle) => {
        if (!live || projectionSeqRef.current !== seq) return;
        setProjection({ key: projectionKey, bundle, error: false });
        setRetryingCiv(null);
      },
      () => {
        if (!live || projectionSeqRef.current !== seq) return;
        setProjection({ key: projectionKey, bundle: null, error: true });
        setRetryingCiv(null);
      },
    );
    return () => {
      live = false;
    };
  }, [
    actionKey,
    actionSelection,
    actionSyntaxError,
    activeCivEn,
    activeRoute,
    cachedBundle,
    canonicalPick,
    catalog,
    enemyIntel,
    enemyKey,
    enemySyntaxError,
    formationsData,
    pickInvalid,
    projectionAttempt,
    projectionKey,
    rawPickForProjection,
    shouldLoad,
  ]);

  const activeBundle = cachedBundle ?? (projection.key === projectionKey ? projection.bundle : null);
  useEffect(() => {
    if (activeBundle && activeCivEn && activeRoute && catalog) {
      recordLastRouteBundle(activeCivEn, activeRoute.age, activeRoute.id, activeBundle, catalog);
    }
  }, [activeBundle, activeCivEn, activeRoute, catalog]);
  const previousPrefix = activeCivEn && activeRoute ? `${activeCivEn}|${activeRoute.age}|${activeRoute.id}|` : '';
  const pendingSameRouteBundle =
    !activeBundle && previousPrefix
      ? projection.bundle && projection.key.startsWith(previousPrefix)
        ? projection.bundle
        : catalog && activeRoute
          ? (getLastCachedRouteBundle(activeCivEn, activeRoute.age, activeRoute.id, catalog) ?? null)
          : null
      : null;
  const displayedBundle = activeBundle ?? pendingSameRouteBundle;
  const projectionPending = Boolean(!activeBundle && pendingSameRouteBundle);
  const projectionError = Boolean(projectionKey && projection.key === projectionKey && projection.error);
  const anyResourcePending = corePending || treesPending || formationsPending;
  const anyResourceError = coreError || treesError || formationsError;
  const isRetrying = Boolean(retryingCiv === activeCivEn && (anyResourcePending || (!anyResourceError && !projectionError && !activeBundle)));

  const baseRouteKey = activeCivEn && activeRoute ? `${activeCivEn}|${activeRoute.age}|${activeRoute.id}|${canonicalPick}` : '';
  const [costNotesState, setCostNotesState] = useState<{ key: string; open: boolean }>({ key: '', open: false });
  const costNotesOpen = costNotesState.key === baseRouteKey && baseRouteKey ? costNotesState.open : false;
  const setCostNotesOpen = useCallback((open: boolean) => setCostNotesState({ key: baseRouteKey, open }), [baseRouteKey]);

  const entityReturn = useFormationsReturn({
    rootRef,
    civ: activeCivEn,
    age: effectiveAge,
    explicitRouteId,
    activeRouteId: displayedBundle?.view.route.id ?? null,
    blocked: !displayedBundle,
    costNotesOpen,
    onRestoreCostNotes: setCostNotesOpen,
  });

  useEffect(() => {
    const targetKind = pendingFocusRef.current;
    if (!targetKind || editorOpen || !activeBundle) return;
    const frame = requestAnimationFrame(() => {
      pendingFocusRef.current = null;
      if (targetKind === 'trigger') {
        if (editorSavedScrollYRef.current !== null) {
          window.scrollTo(0, editorSavedScrollYRef.current);
          editorSavedScrollYRef.current = null;
        }
        enemyTriggerRef.current?.focus({ preventScroll: true });
        return;
      }
      if (targetKind === 'advice' && adviceHeadingRef.current) {
        adviceHeadingRef.current.focus({ preventScroll: true });
        return;
      }
      enemyHeadingRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [activeBundle, editorOpen, location.search]);

  const consumedFocusKeyRef = useRef<string | null>(null);
  const stateFocusRouteId = (location.state as { focusFormationRoute?: unknown } | null)?.focusFormationRoute;
  useEffect(() => {
    if (typeof stateFocusRouteId !== 'string' || !stateFocusRouteId) return;
    if (!displayedBundle || displayedBundle.view.route.id !== stateFocusRouteId) return;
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
  }, [displayedBundle, entityReturn.ownsRestore, location.key, navigationType, stateFocusRouteId]);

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

  const enemyControls = useFormationsEnemyControls({
    displayedBundle,
    actionSelection,
    currentBaseParams,
    navigateRouteParams,
    pendingFocusRef,
    editorSavedScrollYRef,
    setEditorOpen,
    setSetupExpanded,
    setAdviceAnnouncement,
  });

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
      setEditorOpen(false);
      setSetupExpanded(false);
      navigate(`/formations${buildFormationsSearch({ ...(activeCivEn ? { civ: activeCivEn } : {}), age: nextAge })}`, { replace, state: location.state });
    },
    [activeCivEn, ageInvalid, effectiveAge, location.state, navigate, projectionError, routeInvalid, setEditorOpen],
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
      setEditorOpen(false);
      setSetupExpanded(false);
      navigate(`/formations${buildFormationsSearch({ civ: nextEn, age: effectiveAge })}`);
    },
    [activeCivEn, anyResourceError, effectiveAge, handleRetry, navigate, projectionError, setEditorOpen],
  );

  const handleSelectTab = useCallback(
    (nextId: string) => {
      if (!activeCivEn) return;
      setEditorOpen(false);
      const validEnemyParams = displayedBundle?.directed && !displayedBundle.directed.enemyError ? enemyToSearchParams(displayedBundle.directed.enemy) : {};
      navigateRouteParams({ civ: activeCivEn, route: nextId, age: effectiveAge, ...validEnemyParams }, true, { formationTabSwitch: true });
    },
    [activeCivEn, displayedBundle, effectiveAge, navigateRouteParams, setEditorOpen],
  );

  const handleSelectRecoveryRoute = useCallback(
    (chosenId: string) => {
      if (!activeCivEn) return;
      setEditorOpen(false);
      navigateRouteParams({ civ: activeCivEn, route: chosenId }, true, { focusFormationRoute: chosenId });
    },
    [activeCivEn, navigateRouteParams, setEditorOpen],
  );

  const handleSelectGroup = useCallback(
    (groupIndex: number, unitIds: readonly number[], unitNames: string) => {
      if (!activeCivEn || !activeRoute) return;
      setPickAnnouncement(`已切换为方案 ${groupIndex + 1}：${unitNames}`);
      const validEnemyParams = displayedBundle?.directed && !displayedBundle.directed.enemyError ? enemyToSearchParams(displayedBundle.directed.enemy) : {};
      navigateRouteParams(
        {
          civ: activeCivEn,
          route: activeRoute.id,
          age: activeRoute.age,
          ...(groupIndex > 0 ? { pick: unitIds.join('.') } : {}),
          ...validEnemyParams,
        },
        true,
      );
    },
    [activeCivEn, activeRoute, displayedBundle, navigateRouteParams],
  );

  const handleResetPick = useCallback(() => {
    if (!activeCivEn || !activeRoute) return;
    navigateRouteParams({ civ: activeCivEn, route: activeRoute.id, age: activeRoute.age }, true);
  }, [activeCivEn, activeRoute, navigateRouteParams]);

  const loadingRouteHint = useMemo(() => {
    if (explicitRouteId === undefined) return undefined;
    return allRoutes?.find((route) => route.id === explicitRouteId)?.title ?? explicitRouteId;
  }, [explicitRouteId, allRoutes]);

  const invalidPickGroupNames = useMemo(
    () => (activeRoute?.units.choices ?? []).map((group) => group.map((id) => catalog?.core.unitById[id]?.zh ?? `单位 ${id}`).join('＋')),
    [activeRoute, catalog],
  );

  const hasValidEnemy = Boolean(displayedBundle && displayedBundle.directed.enemy.mode !== 'none' && !displayedBundle.directed.enemyError);
  const hasConflict = Boolean(displayedBundle && (displayedBundle.directed.enemyError || displayedBundle.directed.adjustmentError));

  const shareParams: FormationsSearchParams = useMemo(() => {
    if (!activeCiv || !activeRoute || !displayedBundle) return {};
    const dir = displayedBundle.directed;
    return {
      civ: activeCiv.en,
      age: activeRoute.age,
      route: activeRoute.id,
      ...(canonicalPick ? { pick: canonicalPick } : {}),
      ...enemyToSearchParams(dir.enemy),
      ...selectionToSearchParams({
        tight: dir.tightActive,
        act: dir.adopted ? dir.match?.proposal?.proposedUnits : undefined,
        field: dir.fieldDropActive,
        hold: dir.holdActive ? actionSelection.hold : undefined,
        tech: dir.activeTechIds.length ? dir.activeTechIds : undefined,
      }),
    };
  }, [actionSelection.hold, activeCiv, activeRoute, canonicalPick, displayedBundle]);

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
          {!editorOpen && (
            <FormationCopyLink
              key={location.search}
              shareParams={shareParams}
              disabled={hasConflict}
              disabledHint="当前存在冲突参数，请先更正后再复制链接"
            />
          )}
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
        {displayedBundle ? (
          <FormationRoutePanel
            key={`${activeCiv.en}:${activeRoute.id}`}
            view={displayedBundle.view}
            directed={displayedBundle.directed}
            civ={activeCiv.en}
            catalog={catalog}
            multiRoute={ageRoutes.length > 1}
            editorOpen={editorOpen}
            projectionPending={projectionPending}
            enemyHeadingRef={enemyHeadingRef}
            enemyTriggerRef={enemyTriggerRef}
            adviceHeadingRef={adviceHeadingRef}
            pickAnnouncement={pickAnnouncement}
            adviceAnnouncement={adviceAnnouncement}
            costNotesOpen={costNotesOpen}
            onCostNotesOpenChange={setCostNotesOpen}
            onEntityClick={entityReturn.rememberEntityClick}
            onSelectGroup={handleSelectGroup}
            onOpenEnemyEditor={enemyControls.handleOpenEnemyEditor}
            onCancelEnemyEditor={enemyControls.handleCancelEnemyEditor}
            onSubmitKind={enemyControls.handleSubmitKind}
            onSubmitSpecific={enemyControls.handleSubmitSpecific}
            onClearEnemy={enemyControls.handleClearEnemy}
            onClearInvalidEnemy={enemyControls.handleClearInvalidEnemy}
            onRestoreOriginal={enemyControls.handleRestoreOriginal}
            onAdoptProposal={enemyControls.handleAdoptProposal}
            onUndoProposal={enemyControls.handleUndoProposal}
            onToggleTight={enemyControls.handleToggleTight}
            onToggleFieldDrop={enemyControls.handleToggleFieldDrop}
            onToggleDeclaredTech={enemyControls.handleToggleDeclaredTech}
            onToggleSeenOnly={enemyControls.handleToggleSeenOnly}
            onToggleExample={enemyControls.handleToggleExample}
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
      <ToolPageHeader flush title="阵容推荐" description="按时代选兵，侦察后再调整。适用于一对一常规陆战。" />
      <FormationsConditionBar
        activeCivEn={activeCivEn}
        activeCivZh={activeCiv?.zh}
        effectiveAge={effectiveAge}
        agePickerValue={agePickerValue}
        civInvalid={queryState.kind === 'invalid-civ'}
        ageInvalid={ageInvalid}
        hasValidEnemy={hasValidEnemy}
        setupExpanded={setupExpanded}
        onExpandSetup={setSetupExpanded}
        onPickCiv={handlePickCiv}
        onAgeChange={handleAgePickerChange}
      />
      {renderContent()}
    </section>
  );
}
