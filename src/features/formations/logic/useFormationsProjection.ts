import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { civByEn, civs } from '../../../data';
import { FORMATION_BATCH_DEFAULT_TOTAL } from '../../../domain/formationBatchAlloc';
import { parseFormationsQuery, type FormationBatchQuery, type FormationQueueQuery } from '../../../domain/formationRoute';
import { useCoreTrees, useLazyResource } from '../../../shared/utils/useCoreTrees';
import { serializeBatchKey, serializeQueueKey } from './formationQueryParams';
import {
  civFormationsCache,
  clearCachedProjectedRoutes,
  formationProjectionKey,
  getCachedProjectedBundle,
  getLastCachedAgeBundle,
  getLastCachedRouteBundle,
  loadCivFormations,
  projectFormationBundleCached,
  recordLastRouteBundle,
  type ProjectedFormationBundle,
} from './formationsLoader';
import type { FormationAge } from './useFormationsOrigin';

const DEFAULT_BATCH_QUERY: FormationBatchQuery = {
  kind: 'valid',
  values: {
    total: FORMATION_BATCH_DEFAULT_TOTAL,
    hasExplicitTotal: false,
  },
};
const DEFAULT_QUEUE_QUERY: FormationQueueQuery = { kind: 'default' };

interface ProjectionState {
  readonly key: string;
  readonly bundle: ProjectedFormationBundle | null;
  readonly error: boolean;
}

const INITIAL_PROJECTION: ProjectionState = { key: '', bundle: null, error: false };
const validQueryAge = (age: { kind: string; age?: number }): FormationAge | undefined =>
  age.kind === 'explicit' && (age.age === 2 || age.age === 3 || age.age === 4) ? age.age : undefined;

export function useFormationsProjection(search: string) {
  const queryState = useMemo(() => parseFormationsQuery(search, civs), [search]);
  const ageInvalid = queryState.age.kind === 'invalid';
  const queryAge = validQueryAge(queryState.age);
  const activeCivEn = queryState.kind === 'civ' ? queryState.civ : '';
  const activeCiv = activeCivEn ? civByEn(activeCivEn) : undefined;
  const needsCanonicalize = Boolean(queryState.needsCanonicalize);
  const shouldLoad = Boolean(activeCivEn && activeCiv && !needsCanonicalize && !ageInvalid);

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

  const effectiveAge: FormationAge = explicitRoute?.age ?? queryAge ?? 4;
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

  const batchQuery = useMemo(() => (queryState.kind === 'civ' ? queryState.batch : DEFAULT_BATCH_QUERY), [queryState]);
  const queueQuery = useMemo(() => (queryState.kind === 'civ' ? queryState.queue : DEFAULT_QUEUE_QUERY), [queryState]);

  const batchKey = serializeBatchKey(batchQuery);
  const queueKey = serializeQueueKey(queueQuery);
  const projectionKey =
    activeRoute && !pickInvalid ? formationProjectionKey(activeCivEn, activeRoute.age, activeRoute.id, canonicalPick, batchKey, queueKey) : '';

  const cachedBundle = useMemo(
    () =>
      projectionKey && catalog && activeRoute
        ? (getCachedProjectedBundle(activeCivEn, activeRoute.age, activeRoute.id, canonicalPick, catalog, batchKey, queueKey) ?? null)
        : null,
    [activeCivEn, activeRoute, batchKey, canonicalPick, catalog, projectionKey, queueKey],
  );

  const [projection, setProjection] = useState<ProjectionState>(INITIAL_PROJECTION);
  const [projectionAttempt, setProjectionAttempt] = useState(0);
  const [retryingCiv, setRetryingCiv] = useState<string | null>(null);
  const projectionSeqRef = useRef(0);

  useEffect(() => {
    if (!shouldLoad || !activeCivEn || !formationsData || !catalog || !activeRoute || pickInvalid || !projectionKey) return;
    if (cachedBundle) return;
    let live = true;
    const seq = ++projectionSeqRef.current;
    projectFormationBundleCached(
      formationsData,
      activeCivEn,
      activeRoute,
      canonicalPick,
      rawPickForProjection,
      { batchKey, queueKey, batchQuery, queueQuery },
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
    activeCivEn,
    activeRoute,
    batchKey,
    batchQuery,
    cachedBundle,
    canonicalPick,
    catalog,
    formationsData,
    pickInvalid,
    projectionAttempt,
    projectionKey,
    queueKey,
    queueQuery,
    rawPickForProjection,
    shouldLoad,
  ]);

  const activeBundle = cachedBundle ?? (projection.key === projectionKey ? projection.bundle : null);
  useEffect(() => {
    if (!activeBundle || !activeCivEn || !activeRoute || !catalog) return;
    recordLastRouteBundle(activeCivEn, activeRoute.age, activeRoute.id, activeBundle, catalog);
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
  const agePrefix = activeCivEn && activeRoute ? `${activeCivEn}|${activeRoute.age}|` : '';
  const pendingSameAgeBundle =
    !activeBundle && activeRoute && agePrefix
      ? projection.bundle && projection.key.startsWith(agePrefix)
        ? projection.bundle
        : catalog
          ? (getLastCachedAgeBundle(activeCivEn, activeRoute.age, catalog) ?? null)
          : null
      : null;
  const displayedBundle = activeBundle ?? pendingSameRouteBundle ?? pendingSameAgeBundle;
  const projectionPending = Boolean(!activeBundle && (pendingSameRouteBundle || pendingSameAgeBundle));
  const projectionError = Boolean(projectionKey && projection.key === projectionKey && projection.error);
  const anyResourcePending = corePending || treesPending || formationsPending;
  const anyResourceError = coreError || treesError || formationsError;
  const isRetrying = Boolean(retryingCiv === activeCivEn && (anyResourcePending || (!anyResourceError && !projectionError && !activeBundle)));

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

  const clearRetryingCiv = useCallback(() => setRetryingCiv(null), []);

  return {
    queryState,
    ageInvalid,
    queryAge,
    activeCivEn,
    activeCiv,
    needsCanonicalize,
    formationsData,
    formationsPending,
    formationsError,
    catalog,
    allRoutes,
    explicitRouteId,
    routeInvalid,
    effectiveAge,
    ageRoutes,
    formalRoutes,
    candidateRoutes,
    activeRoute,
    candidateOnly,
    pickInvalid,
    canonicalPick,
    batchQuery,
    queueQuery,
    batchKey,
    queueKey,
    activeBundle,
    displayedBundle,
    projectionPending,
    projectionError,
    anyResourcePending,
    anyResourceError,
    isRetrying,
    handleRetry,
    clearRetryingCiv,
  };
}
