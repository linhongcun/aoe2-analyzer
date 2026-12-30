/**
 * 战略模块一级工作台控制器（issue 2644 / issue 2681）。
 * 按 (map, topic) 懒加载并分发冻结的 StrategyTopicAdapter，统一承接 URL 编解码、原子更新、
 * 独立 56 国定量比较表容器槽与规范化分享链接复制。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigationType, useSearchParams } from 'react-router-dom';
import { civByEn } from '../../data';
import { useCore, useTrees } from '../../data/hooks';
import { MAP_STRATEGIES, getTopicContent } from '../../data/mapStrategies';
import { useMapPhysicalModel } from '../../data/mapModelsLoader';
import type { MapMatchSize } from '../../domain/mapModelTypes';
import {
  buildStrategyHref,
  parseStrategyBaseParams,
  resolveStrategyDefaultSize,
  STRATEGY_MAP_REGISTRY,
  type StrategyAge,
  type StrategyInvalidField,
  type StrategyMapId,
  type StrategyTopicSlug,
} from '../../domain/strategyRoute';
import { useRelicIncomeData } from '../../shared/hooks/useRelicIncomeData';
import {
  AdapterCivComparisonSlot,
  AdapterControlsSlot,
  AdapterResultsSlot,
  buildStrategyShareUrl,
} from './components/StrategyAdapterSlots';
import { StrategyWorkbenchShell } from './components/StrategyWorkbenchShell';
import {
  DEFAULT_STRATEGY_ADAPTER_LOADERS,
  setStrategyAdapterRuntimeCtx,
  strategyAdapterKey,
  type StrategyAdapterLoader,
} from './strategyAdapterRegistry';
import { StrategyDraftContext } from './strategyDraftContext';
import {
  buildStrategyTopOptions,
  dropDraftErrorBuckets,
  focusStrategyErrorField,
  formatStrategySourceSummaryLine,
  mergeStrategyInvalidFields,
  PENDING_RENDER_MODEL,
  resolveStrategyFailureBanner,
  resolveTopicSwitchPayload,
  topicNeedsFormations,
  updateDraftErrorBucket,
  type DraftErrorsByScope,
  type SavedTopicEntry,
} from './strategyPageHelpers';
import { useLazyCivFormations } from './useLazyCivFormations';
import { useStrategyModelLoader } from './useStrategyModelLoader';
import type {
  StrategyLoadStatus,
  StrategyTopicAdapter,
  StrategyTopicDataDeps,
  StrategyTopicRenderModel,
  StrategyTopicSharedContext,
} from './strategyWorkbenchContract';
import './strategy.css';

export interface StrategyPageProps {
  readonly adapterLoaders?: Readonly<Record<string, StrategyAdapterLoader>>;
  readonly adapterOverrides?: Readonly<Record<string, StrategyTopicAdapter<unknown>>>;
}

export default function StrategyPage({
  adapterLoaders = DEFAULT_STRATEGY_ADAPTER_LOADERS,
  adapterOverrides,
}: StrategyPageProps = {}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigationType = useNavigationType();
  const core = useCore();
  const trees = useTrees();

  const baseParsed = useMemo(() => parseStrategyBaseParams(searchParams), [searchParams]);
  const activeMap: StrategyMapId = baseParsed.state.map;
  const activeTopic: StrategyTopicSlug = baseParsed.state.topic;
  const activeSize: MapMatchSize = baseParsed.state.size;

  const mapContent = useMemo(
    () => MAP_STRATEGIES.maps.find((m) => m.mapId === activeMap) ?? MAP_STRATEGIES.maps[0]!,
    [activeMap],
  );
  const topicContent = useMemo(
    () => getTopicContent(activeMap, activeTopic) ?? mapContent.topics[0],
    [activeMap, activeTopic, mapContent],
  );

  const aKey = strategyAdapterKey(activeMap, activeTopic);
  const overrideAdapter = adapterOverrides?.[aKey] ?? null;
  const [loadedAdapters, setLoadedAdapters] = useState<Readonly<Record<string, StrategyTopicAdapter<unknown>>>>({});
  const [adapterErrorKey, setAdapterErrorKey] = useState<string | null>(null);
  const [adapterRetrySeq, setAdapterRetrySeq] = useState(0);
  const adapterReqSeqRef = useRef(0);
  const adapter = overrideAdapter ?? loadedAdapters[aKey] ?? null;
  const adapterError = !adapter && adapterErrorKey === `${aKey}#${adapterRetrySeq}`;

  useEffect(() => {
    if (overrideAdapter || loadedAdapters[aKey]) return;
    const loader = adapterLoaders[aKey];
    if (!loader) return;
    const reqId = ++adapterReqSeqRef.current;
    const errToken = `${aKey}#${adapterRetrySeq}`;
    let alive = true;
    void loader()
      .then((mod) => {
        if (!alive || adapterReqSeqRef.current !== reqId) return;
        setAdapterErrorKey((prev) => (prev === errToken ? null : prev));
        setLoadedAdapters((prev) => (prev[aKey] ? prev : { ...prev, [aKey]: mod }));
      })
      .catch(() => {
        if (!alive || adapterReqSeqRef.current !== reqId) return;
        setAdapterErrorKey(errToken);
      });
    return () => { alive = false; };
  }, [aKey, adapterLoaders, overrideAdapter, loadedAdapters, adapterRetrySeq]);

  const supportedAges = adapter?.supportedAges ?? topicContent.supportedAges;
  const defaultAge = adapter?.defaultAge ?? topicContent.defaultAge;
  const defaultCiv = adapter?.defaultCiv ?? topicContent.defaultCiv;

  const civ = baseParsed.state.civ ?? defaultCiv;
  const rawAge = baseParsed.state.age;
  const ageInvalid = rawAge !== null && !supportedAges.includes(rawAge);
  const age: StrategyAge = rawAge !== null && supportedAges.includes(rawAge) ? rawAge : defaultAge;

  const shared: StrategyTopicSharedContext = useMemo(() => ({
    map: activeMap, topic: activeTopic, size: activeSize, civ, age,
    civExplicit: baseParsed.state.civ !== null,
  }), [activeMap, activeTopic, activeSize, civ, age, baseParsed.state.civ]);

  const topicGenRef = useRef(0);
  const savedExtraByTopicRef = useRef<Map<string, SavedTopicEntry>>(new Map());
  const { model, modelError, modelStatus, retryModel: handleRetryModel } = useStrategyModelLoader(
    activeMap, activeTopic, activeSize, topicGenRef,
  );
  const mapShortTitle = mapContent.title.replace(/战略$/u, '');
  const busyMessage = !model && !modelError ? '正在读取地图样本…' : null;

  const needsRelic = adapter ? adapter.requiresRelicData : activeTopic === 'relics';
  const relicLoad = useRelicIncomeData(needsRelic);
  const relicStatus: StrategyLoadStatus = relicLoad.error ? 'error' : relicLoad.loading ? 'loading' : relicLoad.data ? 'ready' : 'idle';

  const needsFormations = topicNeedsFormations(aKey);
  const formationsLoad = useLazyCivFormations(needsFormations, civ, age);
  const baselineSize: MapMatchSize | null = activeMap !== 'arabia' ? null
    : activeTopic === 'feudal-pressure' && activeSize !== '1v1' ? '1v1'
    : activeTopic === 'pocket-cavalry' && activeSize !== '4v4' ? '4v4' : null;
  const topicBaseline = useMapPhysicalModel(baselineSize ? 'arabia' : null, baselineSize ?? '1v1');
  const baselineStatus: StrategyLoadStatus = baselineSize
    ? (topicBaseline.error ? 'error' : topicBaseline.model ? 'ready' : 'loading')
    : (activeMap === 'arabia' && activeTopic === 'pocket-cavalry' ? modelStatus : 'idle');

  const deps: StrategyTopicDataDeps | null = useMemo(() => {
    if (!core || !trees) return null;
    return { core, trees, model, modelStatus, relicData: relicLoad.data, relicStatus };
  }, [core, trees, model, modelStatus, relicLoad.data, relicStatus]);

  const parsed = useMemo(() => {
    if (!adapter || !core || !trees) return null;
    setStrategyAdapterRuntimeCtx({ core, trees, prevShared: shared });
    return adapter.parseQuery(searchParams, activeSize, model, shared);
  }, [adapter, core, trees, searchParams, activeSize, model, shared]);

  const scopeKey = `${activeMap}:${activeTopic}:${activeSize}`;
  const scopeKeyRef = useRef(scopeKey);
  useEffect(() => { scopeKeyRef.current = scopeKey; }, [scopeKey]);
  const [draftErrorsByScope, setDraftErrorsByScope] = useState<DraftErrorsByScope>({});
  const [resetSeq, setResetSeq] = useState(0);
  const [navTracker, setNavTracker] = useState<{ key: string; internalQs: string | null; prevScopeKey: string }>({
    key: location.key, internalQs: null, prevScopeKey: scopeKey,
  });
  if (navTracker.key !== location.key || navTracker.prevScopeKey !== scopeKey) {
    const isInternal = navTracker.key !== location.key && navTracker.internalQs !== null && navTracker.internalQs === searchParams.toString();
    const leftScope = navTracker.prevScopeKey;
    setNavTracker({ key: location.key, internalQs: null, prevScopeKey: scopeKey });
    const scopesToDrop: string[] = [];
    if (leftScope !== scopeKey) scopesToDrop.push(leftScope);
    if (!isInternal && (navigationType === 'PUSH' || navigationType === 'POP')) {
      setResetSeq((n) => n + 1);
      scopesToDrop.push(scopeKey);
    }
    if (scopesToDrop.length > 0) setDraftErrorsByScope((prev) => dropDraftErrorBuckets(prev, scopesToDrop));
  }
  const reportDraftError = useCallback((key: string, field: StrategyInvalidField | null, targetScope?: string) => {
    const sk = targetScope ?? scopeKeyRef.current;
    setDraftErrorsByScope((prev) => updateDraftErrorBucket(prev, sk, key, field));
  }, []);
  const clearScopeDraftErrors = useCallback((sk?: string) => {
    setDraftErrorsByScope((prev) => (sk ? dropDraftErrorBuckets(prev, [sk]) : {}));
  }, []);
  const draftCtxValue = useMemo(() => ({ scopeKey, resetSeq, reportDraftError }), [scopeKey, resetSeq, reportDraftError]);

  const rawInvalidFields: readonly StrategyInvalidField[] = useMemo(() => mergeStrategyInvalidFields({
    hasOppParam: searchParams.has('opp'),
    topicTitle: topicContent.title,
    baseInvalid: baseParsed.invalidFields,
    ageInvalid,
    supportedAges,
    parsedInvalid: parsed?.invalidFields,
    draftBucket: draftErrorsByScope[scopeKey],
  }), [searchParams, topicContent.title, baseParsed.invalidFields, ageInvalid, supportedAges, parsed, draftErrorsByScope, scopeKey]);
  const invalidFields: readonly StrategyInvalidField[] = useMemo(() => (
    activeMap === 'arabia' && activeTopic === 'pocket-cavalry'
      ? rawInvalidFields.map((f) => (f.param === 'opp' || f.reason === '当前文明或时代不支持这项选择，请重新选择。' ? f : { ...f, label: '参数条件', reason: '当前文明或时代不支持这项选择，请重新选择。' }))
      : rawInvalidFields
  ), [activeMap, activeTopic, rawInvalidFields]);

  const [statusState, setStatusState] = useState<{ note: string; qs: string } | null>(null);
  const [manualCopyState, setManualCopyState] = useState<{ url: string; qs: string } | null>(null);
  const currentSearchQs = searchParams.toString();
  const prevQsRef = useRef(currentSearchQs);
  useEffect(() => {
    if (prevQsRef.current !== currentSearchQs) {
      prevQsRef.current = currentSearchQs;
      setStatusState((prev) => (prev && prev.qs === currentSearchQs ? prev : null));
      setManualCopyState((prev) => (prev && prev.qs === currentSearchQs ? prev : null));
    }
  }, [currentSearchQs]);
  const statusNote = statusState && statusState.qs === currentSearchQs ? statusState.note : '';
  const manualCopyUrl = manualCopyState && manualCopyState.qs === currentSearchQs ? manualCopyState.url : '';
  const setStatusNote = useCallback((note: string, qs = currentSearchQs) => {
    setStatusState(note ? { note, qs } : null);
  }, [currentSearchQs]);

  useEffect(() => {
    if (!adapter || !parsed || !core || !trees || invalidFields.length > 0) return;
    setStrategyAdapterRuntimeCtx({ core, trees, prevShared: shared });
    const enc = adapter.encodeQuery(parsed.state, activeSize, model, shared);
    savedExtraByTopicRef.current.set(aKey, { size: activeSize, civ, age, extra: enc });
  }, [adapter, parsed, core, trees, invalidFields.length, shared, activeSize, civ, age, model, aKey]);

  const commitUrl = useCallback((
    nextMap: StrategyMapId, nextTopic: StrategyTopicSlug, nextSize: MapMatchSize,
    nextCiv: string | undefined, nextAge: StrategyAge, extra: Readonly<Record<string, string | undefined>>,
    mode: 'push' | 'replace', note?: string,
  ) => {
    const href = buildStrategyHref({ map: nextMap, topic: nextTopic, size: nextSize, civ: nextCiv, age: nextAge, extra });
    const qs = href.includes('?') ? href.slice(href.indexOf('?') + 1) : '';
    if (qs !== searchParams.toString()) setNavTracker((prev) => ({ ...prev, internalQs: qs }));
    if (note !== undefined) setStatusState(note ? { note, qs } : null);
    setSearchParams(new URLSearchParams(qs), { replace: mode === 'replace' });
  }, [setSearchParams, searchParams]);

  const applyPatchedSp = useCallback((nextSp: URLSearchParams, note: string) => {
    const qs = nextSp.toString();
    setManualCopyState(null);
    setStatusState(note ? { note, qs } : null);
    if (qs !== searchParams.toString()) setNavTracker((prev) => ({ ...prev, internalQs: qs }));
    setSearchParams(nextSp, { replace: true });
  }, [setSearchParams, searchParams]);

  const handlePatchQuery = useCallback((patch: Readonly<Record<string, string | undefined>>, note = '') => {
    const nextSp = new URLSearchParams(searchParams);
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined || v === '') nextSp.delete(k);
      else nextSp.set(k, v);
    }
    applyPatchedSp(nextSp, note);
  }, [searchParams, applyPatchedSp]);

  const saveCurrentTopicExtra = useCallback(() => {
    if (!adapter || !parsed || !core || !trees || invalidFields.length > 0) return;
    setStrategyAdapterRuntimeCtx({ core, trees, prevShared: shared });
    const enc = adapter.encodeQuery(parsed.state, activeSize, model, shared);
    savedExtraByTopicRef.current.set(aKey, { size: activeSize, civ, age, extra: enc });
  }, [adapter, parsed, core, trees, invalidFields.length, shared, activeSize, civ, age, model, aKey]);

  const handleSelectMap = useCallback((nextMap: StrategyMapId) => {
    if (nextMap === activeMap) return;
    saveCurrentTopicExtra();
    topicGenRef.current += 1;
    setManualCopyState(null);
    clearScopeDraftErrors(scopeKey);
    setResetSeq((n) => n + 1);
    setStatusNote('');
    const reg = STRATEGY_MAP_REGISTRY.find((r) => r.mapId === nextMap) ?? STRATEGY_MAP_REGISTRY[0]!;
    const targetDefaultAge = getTopicContent(reg.mapId, reg.defaultTopic)?.defaultAge ?? 3;
    commitUrl(reg.mapId, reg.defaultTopic, reg.defaultSize, undefined, targetDefaultAge, {}, 'push', '');
  }, [activeMap, saveCurrentTopicExtra, clearScopeDraftErrors, scopeKey, setStatusNote, commitUrl]);

  const handleSelectTopic = useCallback((nextTopic: StrategyTopicSlug) => {
    if (nextTopic === activeTopic || !core || !trees) return;
    saveCurrentTopicExtra();
    topicGenRef.current += 1;
    setManualCopyState(null);
    clearScopeDraftErrors(scopeKey);
    setResetSeq((n) => n + 1);
    const targetKey = strategyAdapterKey(activeMap, nextTopic);
    const payload = resolveTopicSwitchPayload({
      map: activeMap, nextTopic, size: activeSize, age, explicitCiv: baseParsed.state.civ,
      nextContent: getTopicContent(activeMap, nextTopic),
      targetAdapter: adapterOverrides?.[targetKey] ?? loadedAdapters[targetKey] ?? null,
      saved: savedExtraByTopicRef.current.get(targetKey),
      deps, core, trees, model,
    });
    commitUrl(activeMap, nextTopic, activeSize, payload.keepCiv, payload.keepAge, payload.restoreExtra, 'push', payload.topicNote);
  }, [activeTopic, activeMap, activeSize, age, baseParsed.state.civ, adapterOverrides, loadedAdapters, deps, core, trees, model, saveCurrentTopicExtra, clearScopeDraftErrors, scopeKey, commitUrl]);

  const handleSelectSize = useCallback((nextSize: MapMatchSize) => {
    if (nextSize === activeSize || !adapter || !parsed || !core || !trees) return;
    clearScopeDraftErrors(scopeKey);
    setResetSeq((n) => n + 1);
    if (adapter.patchSizeUrl) {
      const { nextSp, removedLabels } = adapter.patchSizeUrl(searchParams, nextSize);
      const tail = removedLabels.length ? `已同步清理不适用条件：${removedLabels.join('、')}。` : '';
      applyPatchedSp(nextSp, `已按 ${nextSize} 更新样本和默认条件。${tail}`);
      return;
    }
    const nextSp = new URLSearchParams(searchParams);
    if (nextSize === resolveStrategyDefaultSize(activeMap, activeTopic)) nextSp.delete('size');
    else nextSp.set('size', nextSize);
    applyPatchedSp(nextSp, `已按 ${nextSize} 更新样本和默认条件。`);
  }, [activeSize, activeMap, activeTopic, adapter, parsed, core, trees, clearScopeDraftErrors, scopeKey, searchParams, applyPatchedSp]);

  const handleResetTopic = useCallback(() => {
    savedExtraByTopicRef.current.delete(aKey);
    setManualCopyState(null);
    clearScopeDraftErrors(scopeKey);
    setResetSeq((n) => n + 1);
    const resetSize = topicContent.defaultSize ?? activeSize;
    const resetNote = `已恢复默认条件，当前文明为${civByEn(defaultCiv)?.zh ?? defaultCiv}。`;
    commitUrl(activeMap, activeTopic, resetSize, undefined, defaultAge, {}, 'replace', resetNote);
    window.requestAnimationFrame(() => document.getElementById('strategy-civ-self')?.focus({ preventScroll: false }));
  }, [aKey, activeMap, activeTopic, activeSize, topicContent.defaultSize, defaultAge, defaultCiv, clearScopeDraftErrors, scopeKey, commitUrl]);

  const handleChangeShared = useCallback((patch: Partial<Pick<StrategyTopicSharedContext, 'civ' | 'age'>>) => {
    if (!adapter || !parsed || !deps || !core || !trees) return;
    if (adapter.patchSharedUrl && (patch.civ !== undefined || patch.age !== undefined)) {
      const { nextSp, removedLabels } = adapter.patchSharedUrl(searchParams, patch, deps);
      applyPatchedSp(nextSp, removedLabels.length ? `已移除当前条件下不可用的${removedLabels.join('、')}。` : '');
      return;
    }
    const nextCiv = patch.civ ?? civ;
    const nextAge = patch.age ?? age;
    const nextShared: StrategyTopicSharedContext = { ...shared, civ: nextCiv, age: nextAge, civExplicit: patch.civ !== undefined ? true : shared.civExplicit };
    setStrategyAdapterRuntimeCtx({ core, trees, prevShared: shared });
    const { state: nextState, removedLabels } = adapter.onCivOrAgeChange(parsed.state, nextShared, deps);
    const nextExtra = adapter.encodeQuery(nextState, activeSize, model, nextShared);
    savedExtraByTopicRef.current.set(aKey, { size: activeSize, civ: nextCiv, age: nextAge, extra: nextExtra });
    commitUrl(activeMap, activeTopic, activeSize, nextCiv, nextAge, nextExtra, 'replace', removedLabels.length ? `已移除当前条件下不可用的${removedLabels.join('、')}。` : '');
  }, [adapter, parsed, deps, core, trees, searchParams, applyPatchedSp, shared, civ, age, activeSize, model, aKey, activeMap, activeTopic, commitUrl]);

  const handleChangeState = useCallback((nextState: unknown) => {
    if (!adapter || !core || !trees) return;
    setManualCopyState(null);
    setStrategyAdapterRuntimeCtx({ core, trees, prevShared: shared });
    const nextExtra = adapter.encodeQuery(nextState, activeSize, model, shared);
    if (invalidFields.length === 0) savedExtraByTopicRef.current.set(aKey, { size: activeSize, civ, age, extra: nextExtra });
    commitUrl(activeMap, activeTopic, activeSize, baseParsed.state.civ ?? undefined, age, nextExtra, 'replace', '');
  }, [adapter, core, trees, shared, activeSize, model, invalidFields.length, aKey, activeMap, activeTopic, civ, baseParsed.state.civ, age, commitUrl]);

  const handleAssignCivFromMatrix = useCallback((civEn: string) => handleChangeShared({ civ: civEn }), [handleChangeShared]);

  const handleCopyShareUrl = useCallback(async (): Promise<boolean> => {
    if (invalidFields.length > 0) return false;
    const url = buildStrategyShareUrl({
      adapter, state: parsed?.state, hasParsed: Boolean(parsed), core, trees, shared,
      size: activeSize, model, map: activeMap, topic: activeTopic,
      explicitCiv: baseParsed.state.civ, explicitAge: baseParsed.state.age, age,
    });
    try {
      await navigator.clipboard.writeText(url);
      setManualCopyState(null);
      setStatusNote('方案链接已复制。');
      return true;
    } catch {
      setManualCopyState({ url, qs: currentSearchQs });
      setStatusNote('复制失败，请手动复制下方链接。');
      return false;
    }
  }, [invalidFields.length, adapter, parsed, core, trees, shared, activeSize, model, activeMap, activeTopic, baseParsed.state.civ, baseParsed.state.age, age, currentSearchQs, setStatusNote]);

  const rawRenderModel = useMemo(() => {
    if (!adapter || !parsed || !deps || !core || !trees) return PENDING_RENDER_MODEL;
    setStrategyAdapterRuntimeCtx({
      core, trees, prevShared: shared,
      baselineModel: topicBaseline.model ?? null, baselineStatus, onRetryBaseline: topicBaseline.retry,
      formationRoutes: formationsLoad.routes, invalidFields,
    });
    return adapter.compute(parsed.state, shared, deps);
  }, [adapter, parsed, deps, core, trees, shared, topicBaseline.model, topicBaseline.retry, baselineStatus, formationsLoad.routes, invalidFields]);

  const renderModel: StrategyTopicRenderModel = useMemo(() => {
    if (invalidFields.length === 0) return rawRenderModel;
    return {
      ...rawRenderModel,
      copyDisabled: true,
      firstErrorFieldId: invalidFields.find((f) => f.fieldId)?.fieldId ?? null,
      toolLinks: rawRenderModel.toolLinks.map((link) => ({ ...link, href: null, disabledReason: '请先修正或重置无效条件。' })),
    };
  }, [rawRenderModel, invalidFields]);

  const handleRetryAdapter = useCallback(() => setAdapterRetrySeq((n) => n + 1), []);
  const [controlsOpenOverride, setControlsOpenOverride] = useState<boolean | undefined>(undefined);
  const handleBackToWorkbench = useCallback(() => {
    if (typeof window !== 'undefined' && window.matchMedia?.('(max-width: 900px)').matches) setControlsOpenOverride(true);
    window.requestAnimationFrame(() => {
      const el = document.getElementById('strategy-civ-self');
      el?.scrollIntoView({ behavior: 'auto', block: 'center' });
      el?.focus({ preventScroll: true });
    });
  }, [setControlsOpenOverride]);
  const handleFocusControlsField = useCallback((fieldId: string) => {
    if (typeof window !== 'undefined' && window.matchMedia?.('(max-width: 900px)').matches) setControlsOpenOverride(true);
    window.requestAnimationFrame(() => {
      focusStrategyErrorField([{ param: fieldId, fieldId, label: fieldId, reason: '' }], fieldId, 'auto');
    });
  }, [setControlsOpenOverride]);

  const failureBanner = resolveStrategyFailureBanner({
    adapterError, modelError, mapShortTitle, needsRelic, relicError: relicStatus === 'error', needsFormations, formationsError: formationsLoad.status === 'error',
  });
  const failureBannerWithActions = failureBanner
    ? {
        ...failureBanner,
        onRetry: failureBanner.kind === 'adapter' ? handleRetryAdapter : failureBanner.kind === 'model' ? handleRetryModel : failureBanner.kind === 'relic' ? relicLoad.retry : formationsLoad.retry,
        ...(failureBanner.hasReset ? { onResetDefault: handleResetTopic } : {}),
      }
    : null;

  const notices = useMemo(() => {
    const out: string[] = [];
    if (statusNote) out.push(statusNote);
    if (parsed?.droppedNotices.length) out.push(...parsed.droppedNotices);
    return out;
  }, [statusNote, parsed]);

  const sourceSummaryLine = useMemo(() => formatStrategySourceSummaryLine(deps?.model ?? null), [deps]);
  const { mapOptions, topicOptions } = useMemo(() => buildStrategyTopOptions(activeMap), [activeMap]);
  const hasCivComparisonSlot = Boolean(adapter?.renderCivComparison && parsed && deps);

  return (
    <StrategyDraftContext.Provider value={draftCtxValue}>
      <StrategyWorkbenchShell
        shared={shared}
        renderModel={renderModel}
        invalidFields={invalidFields}
        notices={notices}
        busyMessage={busyMessage}
        topicPending={!core || !trees}
        failureBanner={failureBannerWithActions}
        controlsSlot={
          adapter && parsed && deps ? (
            <AdapterControlsSlot
              adapter={adapter} shared={shared} state={parsed.state} deps={deps} invalidFields={invalidFields}
              onChangeShared={handleChangeShared} onChangeState={handleChangeState} onPatchQuery={handlePatchQuery}
              onRetryModel={handleRetryModel} onRetryRelic={relicLoad.retry} onResetTopic={handleResetTopic}
            />
          ) : (
            <p className="st-muted" role="status">正在读取游戏数据…</p>
          )
        }
        resultsSlot={
          adapter && parsed && deps ? (
            <AdapterResultsSlot
              adapter={adapter} shared={shared} state={parsed.state} deps={deps} invalidFields={invalidFields}
              onChangeShared={handleChangeShared} onChangeState={handleChangeState} onPatchQuery={handlePatchQuery}
              onRetryModel={handleRetryModel} onRetryRelic={relicLoad.retry} onResetTopic={handleResetTopic}
            />
          ) : (
            <p className="st-muted" role="status">正在加载战略专题…</p>
          )
        }
        civComparisonSlot={
          hasCivComparisonSlot && adapter && parsed && deps ? (
            <AdapterCivComparisonSlot
              adapter={adapter} shared={shared} state={parsed.state} deps={deps} invalidFields={invalidFields}
              baselineModel={topicBaseline.model ?? null} baselineStatus={baselineStatus} onRetryBaseline={topicBaseline.retry}
              onAssignCiv={handleAssignCivFromMatrix} onBackToWorkbench={handleBackToWorkbench}
              onFocusControlsField={handleFocusControlsField}
            />
          ) : undefined
        }
        onSelectMap={handleSelectMap}
        onSelectTopic={handleSelectTopic}
        onSelectSize={handleSelectSize}
        onAssignCivFromMatrix={handleAssignCivFromMatrix}
        onCopyShareUrl={handleCopyShareUrl}
        shareUrlForManualCopy={manualCopyUrl}
        onResetTopic={handleResetTopic}
        mapTitle={mapContent.title}
        mapOptions={mapOptions}
        topicOptions={topicOptions}
        columns={topicContent.columns}
        highlights={topicContent.highlights}
        boundaries={topicContent.boundaries}
        sourceSummaryLine={sourceSummaryLine}
        headerDescription="选地图和问题，看看这套方案要花多少时间和资源。"
        controlsOpenOverride={controlsOpenOverride}
        onControlsOpenChange={setControlsOpenOverride}
      />
    </StrategyDraftContext.Provider>
  );
}
