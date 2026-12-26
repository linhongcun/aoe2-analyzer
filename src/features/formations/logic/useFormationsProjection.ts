import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { civByEn, civs } from '../../../data';
import {
  parseBatchTechOnlyParams,
  parseTrialPopParam,
  serializeTrialPopKey,
  type FormationTrialPopQuery,
} from '../../../domain/formationBatchRoute';
import {
  canonicalizeFunSearch,
  DEFAULT_FORMATIONS_CIV,
  isStandardKeyLeakedIntoFun,
  parseFormationsQuery,
  stripFunQueryKeys,
  type FormationBatchQuery,
  type FormationQueueQuery,
  type FunCategoryFilter,
} from '../../../domain/formationRoute';
import type { FunFormationPreview } from '../../../domain/formationFunDuel';
import { useRelicIncomeData } from '../../../shared/hooks/useRelicIncomeData';
import { useCoreTrees, useLazyResource } from '../../../shared/utils/useCoreTrees';
import { resolveFormationSupplyScopeKey, serializeBatchKey, serializeQueueKey } from './formationQueryParams';
import { defaultFormationSteadyValues, serializeFormationSteadyKey, type FormationSteadyQuery } from '../../../domain/formationSteadyRoute';
import type { ProductionCalculateOptions } from '../../../domain/productionSupplyTypes';
import {
  civFormationsCache, clearCachedProjectedRoutes, formationProjectionKey, funDuelModuleCache, getCachedProjectedBundle,
  getLastCachedAgeBundle, getLastCachedRouteBundle, loadCivFormations, loadFormationFunDuel, projectFormationBundleCached,
  recordLastRouteBundle, type ProjectedFormationBundle,
} from './formationsLoader';
import type { FormationAge } from './useFormationsOrigin';

const DEFAULT_BATCH_QUERY: FormationBatchQuery = { kind: 'valid', values: { hasExplicitTotal: false } };
const DEFAULT_QUEUE_QUERY: FormationQueueQuery = { kind: 'default' };
const DEFAULT_STEADY_QUERY: FormationSteadyQuery = { kind: 'valid', values: defaultFormationSteadyValues(false) };
const INITIAL_PROJECTION: { readonly key: string; readonly bundle: ProjectedFormationBundle | null; readonly error: boolean } = { key: '', bundle: null, error: false };
const INITIAL_FUN_PROJECTION: { readonly key: string; readonly preview: FunFormationPreview | null; readonly error: boolean } = { key: '', preview: null, error: false };
const validQueryAge = (age: { kind: string; age?: number }): FormationAge | undefined =>
  age.kind === 'explicit' && (age.age === 2 || age.age === 3 || age.age === 4) ? age.age : undefined;

export function useFormationsProjection(search: string, supplyPanelOpen: boolean | ((scopeKey: string) => boolean) = false) {
  const rawQueryState = useMemo(() => parseFormationsQuery(search, civs), [search]);
  const isDefaultExample = rawQueryState.kind === 'empty';
  const isFunCollectionQuery = rawQueryState.kind === 'fun-collection';
  const isInvalidMode = rawQueryState.kind === 'invalid-mode';
  const ageInvalid = rawQueryState.kind !== 'fun-collection' && rawQueryState.kind !== 'invalid-mode' && rawQueryState.age.kind === 'invalid';
  const queryAge = rawQueryState.kind !== 'fun-collection' && rawQueryState.kind !== 'invalid-mode' ? validQueryAge(rawQueryState.age) : undefined;
  const activeCivEn = rawQueryState.kind === 'civ' ? rawQueryState.civ : isDefaultExample ? DEFAULT_FORMATIONS_CIV : '';
  const activeCiv = activeCivEn ? civByEn(activeCivEn) : undefined;
  const baseNeedsCanonicalize = Boolean(rawQueryState.needsCanonicalize);
  const rawCivFunConflict = rawQueryState.kind === 'civ' && rawQueryState.mode.kind === 'fun' && rawQueryState.route.kind === 'explicit';
  // P1-4：ageInvalid 严守硬错零加载，绝不分流趣味未收录或静默剥掉坏 age；
  // P2-2：显式路线冲突链接即使伴随退役键也先加载 formationsData，便于步骤 3/4 合并为单次 REPLACE。
  const shouldLoad = !isInvalidMode && !ageInvalid && (isFunCollectionQuery || Boolean(activeCivEn && activeCiv && (!baseNeedsCanonicalize || rawCivFunConflict)));

  const { core: coreRes, trees: treesRes, retry: retryCoreTrees } = useCoreTrees(shouldLoad);
  const { data: formationsData, pending: formationsPending, error: formationsError, retry: retryFormationsMod } = useLazyResource(civFormationsCache, loadCivFormations, shouldLoad);
  const maxSplitResolver = formationsData?.resolveImperialSteadyMaxSplit ?? civFormationsCache?.resolveImperialSteadyMaxSplit;
  const queryState = useMemo(
    () => (maxSplitResolver ? parseFormationsQuery(search, civs, { resolveMaxSplit: maxSplitResolver }) : rawQueryState),
    [search, maxSplitResolver, rawQueryState],
  );
  const { error: coreError, pending: corePending, retry: retryCore } = coreRes;
  const { error: treesError, pending: treesPending, retry: retryTrees } = treesRes;

  const prevCivRef = useRef<string>('');
  useEffect(() => {
    if (!shouldLoad || !activeCivEn) { prevCivRef.current = ''; return; }
    const changed = prevCivRef.current !== '' && prevCivRef.current !== activeCivEn;
    prevCivRef.current = activeCivEn;
    if (!changed) return;
    if (coreError && !corePending) retryCore();
    if (treesError && !treesPending) retryTrees();
    if (formationsError && !formationsPending) retryFormationsMod();
  }, [activeCivEn, shouldLoad, coreError, corePending, retryCore, treesError, treesPending, retryTrees, formationsError, formationsPending, retryFormationsMod]);

  const catalog = useMemo(() => (coreRes.data && treesRes.data ? { core: coreRes.data, trees: treesRes.data } : null), [coreRes.data, treesRes.data]);
  const allRoutes = useMemo(() => (shouldLoad && activeCivEn && formationsData ? formationsData.formationRoutesFor(activeCivEn) : null), [activeCivEn, formationsData, shouldLoad]);
  const funRoutesForCiv = useMemo(() => (shouldLoad && activeCivEn && formationsData ? formationsData.funFormationRoutesFor(activeCivEn) : []), [activeCivEn, formationsData, shouldLoad]);
  const allFunEntries = useMemo(() => (shouldLoad && formationsData ? formationsData.allFunFormationEntries() : []), [formationsData, shouldLoad]);
  const explicitRouteId = queryState.kind === 'civ' && queryState.route.kind === 'explicit' ? queryState.route.routeId : undefined;
  // 步骤 3：查全量 findFormationRoute（含趣味），按 route.style 判定目标视图！
  const explicitAnyRoute = explicitRouteId !== undefined && formationsData && activeCivEn
    ? (formationsData.findFormationRoute(activeCivEn, explicitRouteId) ?? null)
    : null;
  const explicitIsFun = explicitAnyRoute?.style === 'fun';
  const explicitIsStandard = Boolean(explicitAnyRoute && explicitAnyRoute.style !== 'fun');
  const routeInvalid = Boolean(formationsData && queryState.kind === 'civ' && (queryState.route.kind === 'invalid' || (explicitRouteId !== undefined && explicitAnyRoute === null)));
  const isCivFunRequested = queryState.kind === 'civ' && queryState.mode.kind === 'fun';
  const isFunView = !isInvalidMode && !ageInvalid && (isFunCollectionQuery || explicitIsFun || (isCivFunRequested && !explicitIsStandard));
  const funViewKind: 'collection' | 'uncollected' | 'detail' = isFunCollectionQuery
    ? 'collection'
    : funRoutesForCiv.length === 0 && !explicitIsFun
      ? 'uncollected'
      : 'detail';
  const activeFunRoute = isFunView && funViewKind === 'detail'
    ? (explicitIsFun ? explicitAnyRoute : (funRoutesForCiv[0] ?? null))
    : null;
  const funCategory: FunCategoryFilter =
    queryState.kind === 'fun-collection' || queryState.kind === 'civ' ? queryState.funCategory : 'all';
  const funCategoryInvalid =
    queryState.kind === 'fun-collection' || queryState.kind === 'civ' ? queryState.funCategoryInvalid : false;

  // 步骤 4：按最终目标视图单次 REPLACE 规范化（不提前剥离显式常规冲突参数；ageInvalid 严禁规范化剥除！）
  let needsCanonicalize = ageInvalid ? false : baseNeedsCanonicalize;
  let canonicalSearch = rawQueryState.canonicalSearch;
  if (rawCivFunConflict && !formationsData && !ageInvalid && !isInvalidMode) {
    // 等待 formationsData 就绪后再合并退役键与 mode=fun 为单次 REPLACE（P2-2）
    needsCanonicalize = false;
  }
  if (!ageInvalid && formationsData && queryState.kind === 'civ' && !routeInvalid) {
    if (isFunView && (queryState.mode.kind !== 'fun' || isStandardKeyLeakedIntoFun(search))) {
      const targetSearch = canonicalizeFunSearch(search, activeCivEn, activeFunRoute?.id, funViewKind === 'uncollected' && !funCategoryInvalid ? funCategory : undefined);
      if (targetSearch !== search) { needsCanonicalize = true; canonicalSearch = targetSearch; }
    } else if (!isFunView && queryState.mode.kind === 'fun') {
      const cleaned = stripFunQueryKeys(rawQueryState.canonicalSearch ?? search);
      if (cleaned !== search) { needsCanonicalize = true; canonicalSearch = cleaned; }
    }
  }

  const explicitRoute = explicitIsStandard ? explicitAnyRoute : null;
  const effectiveAge: FormationAge = explicitRoute?.age ?? queryAge ?? 4;
  const ageRoutes = useMemo(() => (allRoutes ?? []).filter((route) => route.age === effectiveAge), [allRoutes, effectiveAge]);
  const formalRoutes = useMemo(() => ageRoutes.filter((route) => route.candidate !== true), [ageRoutes]);
  const candidateRoutes = useMemo(() => ageRoutes.filter((route) => route.candidate === true), [ageRoutes]);
  const activeRoute = !isFunView ? (explicitRoute ?? formalRoutes[0] ?? null) : null;
  const candidateOnly = Boolean(!isFunView && !routeInvalid && activeRoute === null && !formalRoutes.length && candidateRoutes.length);
  const funTopicRoute = useMemo(
    () => (!isFunView && formationsData && activeCivEn && activeRoute ? formationsData.findFunRouteForStandardTopic(activeCivEn, activeRoute.id) : undefined),
    [activeCivEn, activeRoute, formationsData, isFunView],
  );
  const sameTopicStandardRoute = useMemo(
    () => (activeFunRoute?.sameTopicRouteId && allRoutes ? allRoutes.find((r) => r.id === activeFunRoute.sameTopicRouteId) : undefined),
    [activeFunRoute, allRoutes],
  );

  const searchParams = useMemo(() => new URLSearchParams(search), [search]);
  const rawNParam = isFunView && searchParams.has('n') ? searchParams.get('n') : null;
  const needsFunDuelLoad = Boolean(isFunView && funViewKind === 'detail' && activeFunRoute && !routeInvalid && shouldLoad);
  const { data: funDuelMod, error: funDuelError, pending: funDuelPending, retry: retryFunDuel } = useLazyResource(funDuelModuleCache, loadFormationFunDuel, needsFunDuelLoad);
  const requestedFunN = useMemo(() => {
    if (!funDuelMod || !activeFunRoute) return null;
    const min = (activeFunRoute.funFieldRows ?? activeFunRoute.units.core).length;
    const p = funDuelMod.parseFunFieldCountDraft(rawNParam, min);
    // P1-2：> 200 草稿（overMax）也透传给 projectFunFormation 生成准确 scalePlan（仅限缩编，绝不提交原草稿）
    if (p.overMax) return p.value;
    return p.valid ? p.value : null;
  }, [activeFunRoute, funDuelMod, rawNParam]);
  const funProjectionKey = activeFunRoute && catalog && funDuelMod ? `${activeCivEn}|${activeFunRoute.id}|${requestedFunN ?? 'default'}` : '';
  const [funProjection, setFunProjection] = useState(INITIAL_FUN_PROJECTION);
  const [funAttempt, setFunAttempt] = useState(0);
  const funSeqRef = useRef(0);

  useEffect(() => {
    if (!needsFunDuelLoad || !activeCivEn || !activeFunRoute || !catalog || !funDuelMod || !funProjectionKey) return;
    let live = true;
    const seq = ++funSeqRef.current;
    funDuelMod.projectFunFormation(activeCivEn, activeFunRoute, catalog, requestedFunN).then(
      (preview) => { if (live && funSeqRef.current === seq) setFunProjection({ key: funProjectionKey, preview, error: false }); },
      () => { if (live && funSeqRef.current === seq) setFunProjection({ key: funProjectionKey, preview: null, error: true }); },
    );
    return () => { live = false; };
  }, [activeCivEn, activeFunRoute, catalog, funAttempt, funDuelMod, funProjectionKey, needsFunDuelLoad, requestedFunN]);

  // P1-1：同文明同路线重算期间保留上一个 preview，避免卸载详情卡导致逐键输入打断与失焦；同时标 pending 禁用旧 PK 链接。
  const funPreviewExact = funProjection.key === funProjectionKey ? funProjection.preview : null;
  const funRoutePrefix = activeFunRoute ? `${activeCivEn}|${activeFunRoute.id}|` : '';
  const funPreview = funPreviewExact ?? (funRoutePrefix && funProjection.key.startsWith(funRoutePrefix) ? funProjection.preview : null);
  const funPreviewPending = Boolean(needsFunDuelLoad && funProjectionKey && !funPreviewExact && funPreview);
  const funProjectionError = Boolean(funDuelError || (funProjectionKey && funProjection.key === funProjectionKey && funProjection.error));

  const pickQuery = useMemo(() => (queryState.kind === 'civ' ? queryState.pick : { kind: 'default' as const }), [queryState]);
  const pickResolution = useMemo(() => {
    if (!formationsData || !activeRoute || routeInvalid) return null;
    return pickQuery.kind === 'invalid' ? { ok: false as const } : formationsData.resolveFormationPick(activeRoute, pickQuery.kind === 'explicit' ? pickQuery.raw : null);
  }, [activeRoute, formationsData, pickQuery, routeInvalid]);
  const pickInvalid = Boolean(activeRoute && pickQuery.kind === 'invalid') || Boolean(pickResolution && !pickResolution.ok);
  const selectedGroupIndex = pickResolution?.ok ? pickResolution.groupIndex : 0;
  const canonicalPick = selectedGroupIndex > 0 ? (activeRoute?.units.choices?.[selectedGroupIndex] ?? []).join('.') : '';
  const rawPickForProjection = pickQuery.kind === 'explicit' ? pickQuery.raw : null;

  const trialPopQuery = useMemo<FormationTrialPopQuery | undefined>(
    () => (effectiveAge === 4 && !isFunView ? parseTrialPopParam(searchParams) : undefined),
    [effectiveAge, isFunView, searchParams],
  );
  const batchQuery = useMemo<FormationBatchQuery>(() => {
    if (effectiveAge === 4) return parseBatchTechOnlyParams(searchParams);
    return queryState.kind === 'civ' ? queryState.batch : DEFAULT_BATCH_QUERY;
  }, [effectiveAge, queryState, searchParams]);
  const queueQuery = useMemo(() => (queryState.kind === 'civ' ? queryState.queue : DEFAULT_QUEUE_QUERY), [queryState]);
  const steadyQuery = useMemo(
    () => (queryState.kind === 'civ' ? queryState.steady : queryState.kind === 'empty' && queryState.steady ? queryState.steady : DEFAULT_STEADY_QUERY),
    [queryState],
  );
  const supplyScopeKey = resolveFormationSupplyScopeKey(activeCivEn, effectiveAge, activeRoute?.id);
  const resolvedSupplyOpen = typeof supplyPanelOpen === 'function' ? supplyPanelOpen(supplyScopeKey) : supplyPanelOpen;
  const needsRelicData = Boolean(shouldLoad && !isFunView && effectiveAge === 4 && steadyQuery.kind === 'valid' && steadyQuery.values.relics > 0);
  const relic = useRelicIncomeData(Boolean(shouldLoad && !isFunView && effectiveAge === 4 && (resolvedSupplyOpen || needsRelicData)));
  const relicBlocked = Boolean(needsRelicData && !relic.data);
  const relicKey = !needsRelicData ? 'relic:none' : relic.data ? 'relic:ready' : relic.error ? 'relic:error' : 'relic:loading';
  const productionOptions = useMemo<ProductionCalculateOptions | undefined>(
    () => (relic.data ? { relicData: relic.data } : relic.error ? { relicLoadError: true } : undefined),
    [relic.data, relic.error],
  );
  const batchKey = effectiveAge === 4 ? `${serializeBatchKey(batchQuery)}|${serializeTrialPopKey(trialPopQuery)}` : serializeBatchKey(batchQuery);
  const queueKey = serializeQueueKey(queueQuery);
  const steadyKey = serializeFormationSteadyKey(steadyQuery);
  const projectionKey = !isFunView && activeRoute && !pickInvalid ? formationProjectionKey(activeCivEn, activeRoute.age, activeRoute.id, canonicalPick, batchKey, queueKey, steadyKey, relicKey) : '';

  const cachedBundle = useMemo(
    () => (projectionKey && catalog && activeRoute ? (getCachedProjectedBundle(activeCivEn, activeRoute.age, activeRoute.id, canonicalPick, catalog, batchKey, queueKey, steadyKey, relicKey) ?? null) : null),
    [activeCivEn, activeRoute, batchKey, canonicalPick, catalog, projectionKey, queueKey, relicKey, steadyKey],
  );

  const [projection, setProjection] = useState(INITIAL_PROJECTION);
  const [projectionAttempt, setProjectionAttempt] = useState(0);
  const [retryingCiv, setRetryingCiv] = useState<string | null>(null);
  const projectionSeqRef = useRef(0);

  useEffect(() => {
    if (!shouldLoad || isFunView || !activeCivEn || !formationsData || !catalog || !activeRoute || pickInvalid || !projectionKey || cachedBundle) return;
    let live = true;
    const seq = ++projectionSeqRef.current;
    projectFormationBundleCached(
      formationsData, activeCivEn, activeRoute, canonicalPick, rawPickForProjection,
      { batchKey, queueKey, steadyKey, relicKey, batchQuery, queueQuery, steadyQuery, trialPopQuery, productionOptions, relicBlocked },
      catalog,
    ).then(
      (bundle) => { if (live && projectionSeqRef.current === seq) { setProjection({ key: projectionKey, bundle, error: false }); setRetryingCiv(null); } },
      () => { if (live && projectionSeqRef.current === seq) { setProjection({ key: projectionKey, bundle: null, error: true }); setRetryingCiv(null); } },
    );
    return () => { live = false; };
  }, [activeCivEn, activeRoute, batchKey, batchQuery, cachedBundle, canonicalPick, catalog, formationsData, isFunView, pickInvalid, productionOptions, projectionAttempt, projectionKey, queueKey, queueQuery, rawPickForProjection, relicBlocked, relicKey, shouldLoad, steadyKey, steadyQuery, trialPopQuery]);

  const activeBundle = cachedBundle ?? (projection.key === projectionKey ? projection.bundle : null);
  useEffect(() => {
    if (activeBundle && !relicBlocked && activeCivEn && activeRoute && catalog) recordLastRouteBundle(activeCivEn, activeRoute.age, activeRoute.id, activeBundle, catalog);
  }, [activeBundle, activeCivEn, activeRoute, catalog, relicBlocked]);

  const fallbackBundle = (prefix: string, cached: ProjectedFormationBundle | undefined) =>
    !activeBundle && !relicBlocked && prefix ? (cached ?? (projection.bundle && projection.key.startsWith(prefix) ? projection.bundle : null)) : null;
  const pendingSameRouteBundle = activeCivEn && activeRoute
    ? fallbackBundle(`${activeCivEn}|${activeRoute.age}|${activeRoute.id}|`, catalog ? getLastCachedRouteBundle(activeCivEn, activeRoute.age, activeRoute.id, catalog) : undefined)
    : null;
  const pendingSameAgeBundle = activeCivEn && activeRoute
    ? fallbackBundle(`${activeCivEn}|${activeRoute.age}|`, catalog ? getLastCachedAgeBundle(activeCivEn, activeRoute.age, catalog) : undefined)
    : null;
  const displayedBundle = relicBlocked ? activeBundle : (activeBundle ?? pendingSameRouteBundle ?? pendingSameAgeBundle);
  const projectionPending = Boolean(!activeBundle && (pendingSameRouteBundle || pendingSameAgeBundle));
  const projectionError = Boolean(projectionKey && projection.key === projectionKey && projection.error);
  const anyResourcePending = corePending || treesPending || formationsPending || funDuelPending;
  const anyResourceError = coreError || treesError || formationsError || funProjectionError;
  const isRetrying = Boolean(retryingCiv === (activeCivEn || 'fun') && (anyResourcePending || (!anyResourceError && !projectionError && (isFunView ? !funPreview : !activeBundle))));

  const handleRetry = useCallback(() => {
    setRetryingCiv(activeCivEn || 'fun');
    if (isFunView) {
      setFunProjection(INITIAL_FUN_PROJECTION);
      if (coreError || treesError) retryCoreTrees();
      if (formationsError) retryFormationsMod();
      if (funDuelError) retryFunDuel();
      else setFunAttempt((count) => count + 1);
      return;
    }
    if (!activeCivEn) return;
    setProjection(INITIAL_PROJECTION);
    if (catalog) clearCachedProjectedRoutes(activeCivEn, catalog);
    if (coreError || treesError || formationsError) { retryCoreTrees(); retryFormationsMod(); }
    else setProjectionAttempt((count) => count + 1);
  }, [activeCivEn, catalog, coreError, formationsError, funDuelError, isFunView, retryCoreTrees, retryFormationsMod, retryFunDuel, treesError]);

  const clearRetryingCiv = useCallback(() => setRetryingCiv(null), []);

  return {
    queryState, isDefaultExample, isFunView, isInvalidMode, funViewKind, funCategory, funCategoryInvalid,
    allFunEntries, activeFunRoute, funPreview, funPreviewPending, funProjectionError, funTopicRoute, sameTopicStandardRoute, rawNParam,
    ageInvalid, queryAge, activeCivEn, activeCiv, needsCanonicalize, canonicalSearch, formationsData, formationsPending, formationsError,
    catalog, allRoutes, explicitRouteId, routeInvalid, effectiveAge, ageRoutes, formalRoutes, candidateRoutes, activeRoute,
    candidateOnly, pickInvalid, canonicalPick, batchQuery, queueQuery, steadyQuery, trialPopQuery, batchKey, queueKey, steadyKey, activeBundle, displayedBundle,
    projectionPending, projectionError, anyResourcePending, anyResourceError, isRetrying, handleRetry, clearRetryingCiv,
    relic, relicKey, relicBlocked, needsRelicData, productionOptions, supplyScopeKey,
  };
}
