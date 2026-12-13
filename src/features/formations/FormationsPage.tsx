import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { civByEn, civs } from '../../data';
import { DATA_PATCH } from '../../data/sources';
import type { FormationRouteView } from '../../domain/civFormations';
import { buildFormationsSearch, formationAnchor, parseFormationsQuery } from '../../domain/formationRoute';
import { CivPicker } from '../../shared/ui/CivPicker';
import { ToolPageHeader } from '../../shared/ui/ToolPageHeader';
import { useCoreTrees, useLazyResource } from '../../shared/utils/useCoreTrees';
import { FormationCopyLink } from './components/FormationCopyLink';
import { FormationRoutePanel } from './components/FormationRoutePanel';
import { FormationRouteTabs } from './components/FormationRouteTabs';
import {
  EmptyFormationState,
  ErrorFormationState,
  InvalidCivState,
  InvalidRouteState,
  LoadingFormationState,
  NoRoutesState,
} from './components/FormationStateCards';
import {
  civFormationsCache,
  clearCachedProjectedRoutes,
  getCachedProjectedRoutes,
  loadCivFormations,
  projectFormationRoutesCached,
} from './logic/formationsLoader';
import { useFormationsReturn } from './logic/useFormationsReturn';
import './formations.css';

interface ProjectionState {
  readonly civ: string;
  readonly requestId: number;
  readonly views: FormationRouteView[] | null;
  readonly error: boolean;
}

const INITIAL_PROJECTION: ProjectionState = { civ: '', requestId: 0, views: null, error: false };

export default function FormationsPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const rootRef = useRef<HTMLElement>(null);

  const queryState = useMemo(() => parseFormationsQuery(location.search, civs), [location.search]);
  const activeCivEn = queryState.kind === 'civ' ? queryState.civ : '';
  const activeCiv = activeCivEn ? civByEn(activeCivEn) : undefined;
  const needsCanonicalize = queryState.kind === 'civ' && queryState.needsCanonicalize;
  const shouldLoad = Boolean(activeCivEn && activeCiv && !needsCanonicalize);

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

  const routes = useMemo(
    () => (shouldLoad && formationsData ? formationsData.formationRoutesFor(activeCivEn) : null),
    [activeCivEn, formationsData, shouldLoad],
  );
  const catalog = useMemo(
    () => (coreRes.data && treesRes.data ? { core: coreRes.data, trees: treesRes.data } : null),
    [coreRes.data, treesRes.data],
  );
  const cachedViews = useMemo(
    () => (shouldLoad && catalog && routes?.length ? (getCachedProjectedRoutes(activeCivEn, catalog) ?? null) : null),
    [activeCivEn, catalog, routes, shouldLoad],
  );

  const [projection, setProjection] = useState<ProjectionState>(INITIAL_PROJECTION);
  const [projectionAttempt, setProjectionAttempt] = useState(0);
  const [retryingCiv, setRetryingCiv] = useState<string | null>(null);
  const projectionSeqRef = useRef(0);

  useEffect(() => {
    if (!shouldLoad || !activeCivEn || !formationsData || !catalog || !routes?.length) return;
    if (getCachedProjectedRoutes(activeCivEn, catalog)) return;
    let live = true;
    const seq = ++projectionSeqRef.current;
    projectFormationRoutesCached(formationsData, activeCivEn, routes, catalog).then(
      (views) => {
        if (!live || projectionSeqRef.current !== seq) return;
        setProjection({ civ: activeCivEn, requestId: seq, views, error: false });
        setRetryingCiv(null);
      },
      () => {
        if (!live || projectionSeqRef.current !== seq) return;
        setProjection({ civ: activeCivEn, requestId: seq, views: null, error: true });
        setRetryingCiv(null);
      },
    );
    return () => {
      live = false;
    };
  }, [activeCivEn, catalog, formationsData, projectionAttempt, routes, shouldLoad]);

  const anyResourcePending = corePending || treesPending || formationsPending;
  const anyResourceError = coreError || treesError || formationsError;

  const views = cachedViews ?? (projection.civ === activeCivEn ? projection.views : null);
  const projectionError = !cachedViews && projection.civ === activeCivEn && projection.error;
  const isRetrying = Boolean(
    retryingCiv === activeCivEn && (anyResourcePending || (!anyResourceError && !projectionError && !views)),
  );

  const explicitRouteId = queryState.kind === 'civ' && queryState.route.kind === 'explicit' ? queryState.route.routeId : undefined;
  const routeInvalid =
    queryState.kind === 'civ' &&
    Boolean(routes?.length) &&
    (queryState.route.kind === 'invalid' ||
      (explicitRouteId !== undefined && !routes!.some((route) => route.id === explicitRouteId)));

  const activeView = useMemo(() => {
    if (queryState.kind !== 'civ' || !views?.length || routeInvalid) return null;
    if (explicitRouteId !== undefined) {
      return views.find((view) => view.route.id === explicitRouteId) ?? null;
    }
    return views[0] ?? null;
  }, [explicitRouteId, queryState.kind, routeInvalid, views]);

  const entityReturn = useFormationsReturn({
    rootRef,
    civ: activeCivEn,
    explicitRouteId,
    activeRouteId: activeView?.route.id ?? null,
    blocked: !activeView,
  });

  const consumedFocusKeyRef = useRef<string | null>(null);
  const stateFocusRouteId = (location.state as { focusFormationRoute?: unknown } | null)?.focusFormationRoute;

  useEffect(() => {
    if (typeof stateFocusRouteId !== 'string' || !stateFocusRouteId) return;
    if (!activeView || activeView.route.id !== stateFocusRouteId) return;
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
  }, [activeCivEn, activeView, entityReturn.ownsRestore, location.key, navigationType, stateFocusRouteId]);

  const handleRetry = useCallback(() => {
    if (!activeCivEn) return;
    setRetryingCiv(activeCivEn);
    if (catalog) clearCachedProjectedRoutes(activeCivEn, catalog);
    if (anyResourceError) {
      retryCoreTrees();
      retryFormationsMod();
    } else {
      setProjection(INITIAL_PROJECTION);
      setProjectionAttempt((count) => count + 1);
    }
  }, [activeCivEn, anyResourceError, catalog, retryCoreTrees, retryFormationsMod]);

  const handlePickCiv = useCallback(
    (nextEn: string) => {
      if (!nextEn) return;
      if (nextEn === activeCivEn) {
        if (anyResourceError || projectionError) {
          handleRetry();
          return;
        }
        if (routeInvalid || (queryState.kind === 'civ' && queryState.route.kind === 'invalid')) {
          navigate(`/formations${buildFormationsSearch({ civ: nextEn })}`);
        }
        return;
      }
      setRetryingCiv(null);
      navigate(`/formations${buildFormationsSearch({ civ: nextEn })}`);
    },
    [activeCivEn, anyResourceError, handleRetry, navigate, projectionError, queryState, routeInvalid],
  );

  const handleSelectTab = useCallback(
    (nextId: string) => {
      if (!activeCivEn) return;
      navigate(`/formations${buildFormationsSearch({ civ: activeCivEn, route: nextId })}`, {
        replace: true,
        state: { formationTabSwitch: true },
      });
    },
    [activeCivEn, navigate],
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

  const loadingRouteHint = useMemo(() => {
    if (explicitRouteId === undefined) return undefined;
    const matched = routes?.find((route) => route.id === explicitRouteId);
    return matched?.title ?? explicitRouteId;
  }, [explicitRouteId, routes]);

  const renderContent = () => {
    if (queryState.kind === 'empty') return <EmptyFormationState />;
    if (queryState.kind === 'invalid-civ') return <InvalidCivState />;
    if (!activeCiv || needsCanonicalize) {
      return activeCiv ? <LoadingFormationState civZh={activeCiv.zh} routeHint={loadingRouteHint} retrying={false} /> : <InvalidCivState />;
    }
    if ((anyResourceError && !anyResourcePending) || projectionError) {
      return <ErrorFormationState civEn={activeCiv.en} civZh={activeCiv.zh} retrying={isRetrying} onRetry={handleRetry} />;
    }
    if (!formationsData) {
      return <LoadingFormationState civZh={activeCiv.zh} routeHint={loadingRouteHint} retrying={isRetrying} />;
    }
    if (!routes?.length) {
      return <NoRoutesState civEn={activeCiv.en} civZh={activeCiv.zh} />;
    }
    if (routeInvalid) {
      return <InvalidRouteState civZh={activeCiv.zh} routes={routes} onSelectRoute={handleSelectRecoveryRoute} />;
    }
    if (!catalog || !views || !activeView) {
      return <LoadingFormationState civZh={activeCiv.zh} routeHint={loadingRouteHint} retrying={isRetrying} />;
    }

    return (
      <section className="formations-result-card ds-panel" data-testid="formations-result">
        <div className="formations-result-head">
          <div className="formations-result-title-group">
            <h2>{activeCiv.zh}配兵建议</h2>
            <span className="formations-route-count num nw">{views.length} 条路线</span>
          </div>
          <FormationCopyLink civ={activeCiv.en} routeId={activeView.route.id} />
        </div>
        <FormationRouteTabs
          routes={views.map((view) => ({
            id: view.route.id,
            title: view.route.title,
            ageLabel: view.ageLabel,
            candidate: view.candidate,
          }))}
          activeId={activeView.route.id}
          onSelect={handleSelectTab}
        />
        <FormationRoutePanel
          key={`${activeCiv.en}:${activeView.route.id}`}
          view={activeView}
          civ={activeCiv.en}
          catalog={catalog}
          multiRoute={views.length > 1}
          onEntityClick={entityReturn.rememberEntityClick}
        />
      </section>
    );
  };

  return (
    <section className="pane formations-page" data-testid="formations-page" ref={rootRef}>
      <ToolPageHeader flush title="阵容推荐" description="按文明查看配兵建议。选择时还要考虑敌军、地形和资源。" />
      <section className="formations-condition-card ds-panel" aria-label="选择文明" data-testid="formations-condition-card">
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
          <p className="formations-patch-meta">
            游戏数据 <span className="num nw">DE {DATA_PATCH.build} {DATA_PATCH.date}</span>
          </p>
        </div>
      </section>
      {renderContent()}
    </section>
  );
}
