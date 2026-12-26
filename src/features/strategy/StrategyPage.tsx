/**
 * 战略模块一级工作台控制器（issue 2644 P1-1 / P1-2 / P1-6）。
 * 按 (map, topic) 懒加载并分发冻结的 StrategyTopicAdapter，统一承接 URL 编解码、原子更新、
 * 双路异步防覆盖守卫、分专题局部状态记忆与 fail-closed 拦截。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useCore, useTrees } from '../../data/hooks';
import { MAP_STRATEGIES, getTopicContent } from '../../data/mapStrategies';
import { getLoadedMapModel, loadMapModel } from '../../data/mapModelsLoader';
import { formatRevealBreakdownZh, resolveMapCalibrationSummary } from '../../domain/mapCalibrationSummary';
import type { MapMatchSize, MapPhysicalModel } from '../../domain/mapModelTypes';
import {
  buildStrategyHref,
  parseStrategyBaseParams,
  STRATEGY_MAP_REGISTRY,
  type StrategyAge,
  type StrategyInvalidField,
  type StrategyMapId,
  type StrategyTopicSlug,
} from '../../domain/strategyRoute';
import { useRelicIncomeData } from '../../shared/hooks/useRelicIncomeData';
import { handleDynamicImportError } from '../../shared/utils/chunkRecoveryBrowser';
import { StrategyWorkbenchShell } from './components/StrategyWorkbenchShell';
import {
  DEFAULT_STRATEGY_ADAPTER_LOADERS,
  setStrategyAdapterRuntimeCtx,
  strategyAdapterKey,
  type StrategyAdapterLoader,
} from './strategyAdapterRegistry';
import { StrategyDraftContext } from './strategyDraftContext';
import { useLazyCivFormations } from './useLazyCivFormations';
import type {
  StrategyLoadFailureBanner,
  StrategyLoadStatus,
  StrategyPhysicalCardItem,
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

const EMPTY_PHYSICAL_CARDS: readonly [
  StrategyPhysicalCardItem,
  StrategyPhysicalCardItem,
  StrategyPhysicalCardItem,
  StrategyPhysicalCardItem,
] = [
  { id: 'pending-1', label: '加载中', valueText: '—', rangeOrCountText: '' },
  { id: 'pending-2', label: '加载中', valueText: '—', rangeOrCountText: '' },
  { id: 'pending-3', label: '加载中', valueText: '—', rangeOrCountText: '' },
  { id: 'pending-4', label: '加载中', valueText: '—', rangeOrCountText: '' },
];

const PENDING_RENDER_MODEL: StrategyTopicRenderModel = {
  physicalCards: EMPTY_PHYSICAL_CARDS,
  sampleMetaLine: '正在加载战略专题…',
  sampleLimitsLines: [],
  pairSummary: [],
  matrixRows56: [],
  methodologyNotes: [],
  toolLinks: [],
  firstErrorFieldId: null,
  statusAnnouncement: '',
  copyDisabled: true,
};

interface SavedTopicEntry {
  readonly size: MapMatchSize;
  readonly civ: string;
  readonly opp: string;
  readonly age: StrategyAge;
  readonly extra: Readonly<Record<string, string | undefined>>;
}

interface AdapterSlotProps {
  readonly adapter: StrategyTopicAdapter<unknown>;
  readonly shared: StrategyTopicSharedContext;
  readonly state: unknown;
  readonly deps: StrategyTopicDataDeps;
  readonly invalidFields: readonly StrategyInvalidField[];
  readonly onChangeShared: (patch: Partial<Pick<StrategyTopicSharedContext, 'civ' | 'opp' | 'age'>>) => void;
  readonly onChangeState: (next: unknown) => void;
  readonly onRetryModel: () => void;
  readonly onRetryRelic: () => void;
  readonly onResetTopic: () => void;
}
const AdapterControlsSlot = ({ adapter, ...rest }: AdapterSlotProps) => adapter.renderControls(rest);
const AdapterResultsSlot = ({ adapter, ...rest }: AdapterSlotProps) => adapter.renderResults(rest);

export default function StrategyPage({
  adapterLoaders = DEFAULT_STRATEGY_ADAPTER_LOADERS,
  adapterOverrides,
}: StrategyPageProps = {}) {
  const [searchParams, setSearchParams] = useSearchParams();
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

  // 动态按 (map, topic) 加载对应适配器（P2-1：失败展示错误与重试按钮，拒绝静默吞错）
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
  const defaultOpp = adapter?.defaultOpp ?? topicContent.defaultOpp;

  const civ = baseParsed.state.civ ?? defaultCiv;
  const opp = baseParsed.state.opp ?? defaultOpp;
  const rawAge = baseParsed.state.age;
  const ageInvalid = rawAge !== null && !supportedAges.includes(rawAge);
  const age: StrategyAge = rawAge !== null && supportedAges.includes(rawAge) ? rawAge : defaultAge;

  const shared: StrategyTopicSharedContext = useMemo(() => ({
    map: activeMap,
    topic: activeTopic,
    size: activeSize,
    civ,
    opp,
    age,
    civExplicit: baseParsed.state.civ !== null,
    oppExplicit: baseParsed.state.opp !== null,
  }), [activeMap, activeTopic, activeSize, civ, opp, age, baseParsed.state.civ, baseParsed.state.opp]);

  // 双路异步加载与 (map, topic, size) + topicGen 慢响应防覆盖守卫
  const modelKey = `${activeMap}:${activeSize}`;
  const syncHit = getLoadedMapModel(activeMap, activeSize);
  const [modelState, setModelState] = useState<{ key: string; model: MapPhysicalModel | null; error: boolean }>(() => ({
    key: modelKey,
    model: syncHit ?? null,
    error: false,
  }));
  const [modelRetrySeq, setModelRetrySeq] = useState(0);
  const reqSeqRef = useRef(0);
  const topicGenRef = useRef(0);
  const activeTupleRef = useRef({ map: activeMap, topic: activeTopic, size: activeSize });
  const savedExtraByTopicRef = useRef<Map<string, SavedTopicEntry>>(new Map());

  useEffect(() => {
    activeTupleRef.current = { map: activeMap, topic: activeTopic, size: activeSize };
    const seq = ++reqSeqRef.current;
    const myGen = topicGenRef.current;
    const expected = { map: activeMap, topic: activeTopic, size: activeSize };
    if (syncHit) return;
    let alive = true;
    loadMapModel(activeMap, activeSize)
      .then((loaded) => {
        const cur = activeTupleRef.current;
        if (!alive || reqSeqRef.current !== seq || topicGenRef.current !== myGen) return;
        if (cur.map !== expected.map || cur.topic !== expected.topic || cur.size !== expected.size) return;
        setModelState({ key: modelKey, model: loaded, error: false });
      })
      .catch((err: unknown) => {
        if (!alive || reqSeqRef.current !== seq || topicGenRef.current !== myGen) return;
        handleDynamicImportError(err, () => {
          if (alive && reqSeqRef.current === seq) setModelState({ key: modelKey, model: null, error: true });
        }, { manual: modelRetrySeq > 0, shouldProceed: () => alive && reqSeqRef.current === seq });
      });
    return () => { alive = false; };
  }, [activeMap, activeTopic, activeSize, modelKey, syncHit, modelRetrySeq]);

  const model = modelState.key === modelKey ? modelState.model : syncHit ?? null;
  const modelError = modelState.key === modelKey && modelState.error && !model;
  const modelStatus: StrategyLoadStatus = modelError ? 'error' : model ? 'ready' : 'loading';
  const mapShortTitle = mapContent.title.replace(/战略$/u, '');
  const busyMessage = !model && !modelError ? `正在读取${mapShortTitle} ${activeSize} 数据…` : null;

  const needsRelic = adapter ? adapter.requiresRelicData : activeTopic === 'relics';
  const relicLoad = useRelicIncomeData(needsRelic);
  const relicStatus: StrategyLoadStatus = relicLoad.error ? 'error' : relicLoad.loading ? 'loading' : relicLoad.data ? 'ready' : 'idle';

  const needsFormations = aKey === 'arena:relics' || aKey === 'arabia:hill-control' || aKey === 'black-forest:chokepoint' || aKey === 'black-forest:tree-cut';
  const formationsLoad = useLazyCivFormations(needsFormations, civ, age);

  const deps: StrategyTopicDataDeps | null = useMemo(() => {
    if (!core || !trees) return null;
    return { core, trees, model, modelStatus, relicData: relicLoad.data, relicStatus };
  }, [core, trees, model, modelStatus, relicLoad.data, relicStatus]);

  // 注入当前渲染帧的运行时依赖，严守冻结的 StrategyTopicAdapter 签名
  const parsed = useMemo(() => {
    if (!adapter || !core || !trees) return null;
    setStrategyAdapterRuntimeCtx({ core, trees, prevShared: shared });
    return adapter.parseQuery(searchParams, activeSize, model, shared);
  }, [adapter, core, trees, searchParams, activeSize, model, shared]);

  const scopeKey = `${activeMap}:${activeTopic}:${activeSize}`;
  const scopeKeyRef = useRef(scopeKey);
  useEffect(() => { scopeKeyRef.current = scopeKey; }, [scopeKey]);
  const [draftErrorsByScope, setDraftErrorsByScope] = useState<Readonly<Record<string, Readonly<Record<string, StrategyInvalidField>>>>>({});
  const [resetSeq, setResetSeq] = useState(0);
  const reportDraftError = useCallback((key: string, field: StrategyInvalidField | null, targetScope?: string) => {
    const sk = targetScope ?? scopeKeyRef.current;
    setDraftErrorsByScope((prev) => {
      const bucket = prev[sk];
      if (field === null) {
        if (!bucket || !(key in bucket)) return prev;
        const nextBucket = { ...bucket };
        delete nextBucket[key];
        if (Object.keys(nextBucket).length === 0) {
          const next = { ...prev };
          delete next[sk];
          return next;
        }
        return { ...prev, [sk]: nextBucket };
      }
      return { ...prev, [sk]: { ...(bucket ?? {}), [key]: field } };
    });
  }, []);
  const clearScopeDraftErrors = useCallback((sk?: string) => {
    if (!sk) {
      setDraftErrorsByScope({});
      return;
    }
    setDraftErrorsByScope((prev) => {
      if (!(sk in prev)) return prev;
      const next = { ...prev };
      delete next[sk];
      return next;
    });
  }, []);
  const draftCtxValue = useMemo(() => ({ scopeKey, resetSeq, reportDraftError }), [scopeKey, resetSeq, reportDraftError]);

  const invalidFields: readonly StrategyInvalidField[] = useMemo(() => {
    const list: StrategyInvalidField[] = [...baseParsed.invalidFields];
    if (ageInvalid && !list.some((f) => f.param === 'age')) {
      const ageLabel = (a: StrategyAge) => (a === 1 ? '黑暗时代' : a === 2 ? '封建时代' : a === 3 ? '城堡时代' : '帝王时代');
      list.push({
        param: 'age',
        fieldId: 'strategy-age',
        label: '时代',
        reason: `当前专题仅支持${supportedAges.map(ageLabel).join('、')}。`,
      });
    }
    if (parsed?.invalidFields.length) list.push(...parsed.invalidFields);
    const activeBucket = draftErrorsByScope[scopeKey];
    if (activeBucket) {
      for (const f of Object.values(activeBucket)) list.push(f);
    }
    return list;
  }, [baseParsed.invalidFields, ageInvalid, supportedAges, parsed, draftErrorsByScope, scopeKey]);

  const [statusNote, setStatusNote] = useState('');
  const [manualCopyState, setManualCopyState] = useState<{ url: string; qs: string } | null>(null);
  const currentSearchQs = searchParams.toString();
  // P2-3：方案 URL 变化即自动关闭手动复制框，绝不保留过期链接
  const manualCopyUrl = manualCopyState && manualCopyState.qs === currentSearchQs ? manualCopyState.url : '';

  // 记忆当前专题有效局部条件及其原共享条件，切题再切回不丢合法局部值（P1-6 / R2 P1-1）
  useEffect(() => {
    if (!adapter || !parsed || !core || !trees || invalidFields.length > 0) return;
    setStrategyAdapterRuntimeCtx({ core, trees, prevShared: shared });
    const enc = adapter.encodeQuery(parsed.state, activeSize, model, shared);
    savedExtraByTopicRef.current.set(aKey, { size: activeSize, civ, opp, age, extra: enc });
  }, [adapter, parsed, core, trees, invalidFields.length, shared, activeSize, civ, opp, age, model, aKey]);

  const commitUrl = useCallback((
    nextMap: StrategyMapId,
    nextTopic: StrategyTopicSlug,
    nextSize: MapMatchSize,
    nextCiv: string | undefined,
    nextOpp: string | undefined,
    nextAge: StrategyAge,
    extra: Readonly<Record<string, string | undefined>>,
    mode: 'push' | 'replace',
  ) => {
    const href = buildStrategyHref({ map: nextMap, topic: nextTopic, size: nextSize, civ: nextCiv, opp: nextOpp, age: nextAge, extra });
    const qs = href.includes('?') ? href.slice(href.indexOf('?') + 1) : '';
    setSearchParams(new URLSearchParams(qs), { replace: mode === 'replace' });
  }, [setSearchParams]);

  const saveCurrentTopicExtra = useCallback(() => {
    if (!adapter || !parsed || !core || !trees || invalidFields.length > 0) return;
    setStrategyAdapterRuntimeCtx({ core, trees, prevShared: shared });
    const enc = adapter.encodeQuery(parsed.state, activeSize, model, shared);
    savedExtraByTopicRef.current.set(aKey, { size: activeSize, civ, opp, age, extra: enc });
  }, [adapter, parsed, core, trees, invalidFields.length, shared, activeSize, civ, opp, age, model, aKey]);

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
    commitUrl(reg.mapId, reg.defaultTopic, reg.defaultSize, undefined, undefined, targetDefaultAge, {}, 'push');
  }, [activeMap, saveCurrentTopicExtra, clearScopeDraftErrors, scopeKey, commitUrl]);

  const handleSelectTopic = useCallback((nextTopic: StrategyTopicSlug) => {
    if (nextTopic === activeTopic) return;
    saveCurrentTopicExtra();
    topicGenRef.current += 1;
    setManualCopyState(null);
    clearScopeDraftErrors(scopeKey);
    setResetSeq((n) => n + 1);
    setStatusNote('');
    const nextContent = getTopicContent(activeMap, nextTopic);
    const keepCiv = baseParsed.state.civ ?? undefined;
    const keepOpp = baseParsed.state.opp ?? undefined;
    const keepAge = nextContent && nextContent.supportedAges.includes(age) ? age : (nextContent?.defaultAge ?? 3);
    const targetKey = strategyAdapterKey(activeMap, nextTopic);
    const saved = savedExtraByTopicRef.current.get(targetKey);
    let restoreExtra: Readonly<Record<string, string | undefined>> = {};
    if (saved && saved.size === activeSize) {
      const targetAdapter = adapterOverrides?.[targetKey] ?? loadedAdapters[targetKey] ?? null;
      const targetShared: StrategyTopicSharedContext = {
        map: activeMap,
        topic: nextTopic,
        size: activeSize,
        civ: keepCiv ?? (targetAdapter?.defaultCiv ?? nextContent?.defaultCiv ?? 'Spanish'),
        opp: keepOpp ?? (targetAdapter?.defaultOpp ?? nextContent?.defaultOpp ?? 'Britons'),
        age: keepAge,
        civExplicit: keepCiv !== undefined,
        oppExplicit: keepOpp !== undefined,
      };
      const sharedChanged = saved.civ !== targetShared.civ || saved.opp !== targetShared.opp || saved.age !== targetShared.age;
      if (sharedChanged && targetAdapter && deps && core && trees) {
        const oldShared: StrategyTopicSharedContext = {
          ...targetShared,
          civ: saved.civ,
          opp: saved.opp,
          age: saved.age,
        };
        const spOld = new URLSearchParams();
        for (const [k, v] of Object.entries(saved.extra)) if (v !== undefined) spOld.set(k, v);
        setStrategyAdapterRuntimeCtx({ core, trees, prevShared: oldShared });
        const parsedOld = targetAdapter.parseQuery(spOld, activeSize, model, oldShared);
        const cleaned = targetAdapter.onCivOrAgeChange(parsedOld.state, targetShared, deps);
        restoreExtra = targetAdapter.encodeQuery(cleaned.state, activeSize, model, targetShared);
        if (cleaned.removedLabels.length) setStatusNote(`已同步清理不适用条件：${cleaned.removedLabels.join('、')}。`);
      } else if (!sharedChanged) {
        restoreExtra = saved.extra;
      }
    }
    commitUrl(activeMap, nextTopic, activeSize, keepCiv, keepOpp, keepAge, restoreExtra, 'push');
  }, [activeTopic, activeMap, activeSize, age, baseParsed.state.civ, baseParsed.state.opp, adapterOverrides, loadedAdapters, deps, core, trees, model, saveCurrentTopicExtra, clearScopeDraftErrors, scopeKey, commitUrl]);

  const handleSelectSize = useCallback((nextSize: MapMatchSize) => {
    if (nextSize === activeSize || !adapter || !parsed || !core || !trees) return;
    setManualCopyState(null);
    clearScopeDraftErrors(scopeKey);
    setResetSeq((n) => n + 1);
    setStatusNote(`已按 ${nextSize} 更新样本和默认条件。`);
    const nextModel = getLoadedMapModel(activeMap, nextSize) ?? null;
    const nextState = adapter.onSizeChange(parsed.state, nextSize, nextModel, { ...shared, size: nextSize });
    setStrategyAdapterRuntimeCtx({ core, trees, prevShared: shared });
    const nextExtra = adapter.encodeQuery(nextState, nextSize, nextModel, { ...shared, size: nextSize });
    savedExtraByTopicRef.current.set(aKey, { size: nextSize, civ, opp, age, extra: nextExtra });
    commitUrl(activeMap, activeTopic, nextSize, baseParsed.state.civ ?? undefined, baseParsed.state.opp ?? undefined, age, nextExtra, 'replace');
  }, [activeSize, activeMap, activeTopic, adapter, parsed, core, trees, shared, civ, opp, age, baseParsed.state.civ, baseParsed.state.opp, aKey, clearScopeDraftErrors, scopeKey, commitUrl]);

  const handleResetTopic = useCallback(() => {
    savedExtraByTopicRef.current.delete(aKey);
    setManualCopyState(null);
    clearScopeDraftErrors(scopeKey);
    setResetSeq((n) => n + 1);
    setStatusNote('已恢复默认条件。');
    commitUrl(activeMap, activeTopic, activeSize, undefined, undefined, defaultAge, {}, 'replace');
  }, [aKey, activeMap, activeTopic, activeSize, defaultAge, clearScopeDraftErrors, scopeKey, commitUrl]);

  // 原子共享字段变更（P1-1）：文明/时代与联动清理合并为单次 URL 提交
  const handleChangeShared = useCallback((patch: Partial<Pick<StrategyTopicSharedContext, 'civ' | 'opp' | 'age'>>) => {
    if (!adapter || !parsed || !deps || !core || !trees) return;
    const nextCiv = patch.civ ?? civ;
    const nextOpp = patch.opp ?? opp;
    const nextAge = patch.age ?? age;
    const nextShared: StrategyTopicSharedContext = {
      ...shared,
      civ: nextCiv,
      opp: nextOpp,
      age: nextAge,
      civExplicit: patch.civ !== undefined ? true : shared.civExplicit,
      oppExplicit: patch.opp !== undefined ? true : shared.oppExplicit,
    };
    setStrategyAdapterRuntimeCtx({ core, trees, prevShared: shared });
    const { state: nextState, removedLabels } = adapter.onCivOrAgeChange(parsed.state, nextShared, deps);
    const nextExtra = adapter.encodeQuery(nextState, activeSize, model, nextShared);
    savedExtraByTopicRef.current.set(aKey, { size: activeSize, civ: nextCiv, opp: nextOpp, age: nextAge, extra: nextExtra });
    if (removedLabels.length) setStatusNote(`已同步清理不适用条件：${removedLabels.join('、')}。`);
    else setStatusNote('');
    commitUrl(activeMap, activeTopic, activeSize, nextCiv, nextOpp, nextAge, nextExtra, 'replace');
  }, [adapter, parsed, deps, core, trees, shared, civ, opp, age, activeSize, model, aKey, activeMap, activeTopic, commitUrl]);

  const handleChangeState = useCallback((nextState: unknown) => {
    if (!adapter || !core || !trees) return;
    setManualCopyState(null);
    setStatusNote('');
    setStrategyAdapterRuntimeCtx({ core, trees, prevShared: shared });
    const nextExtra = adapter.encodeQuery(nextState, activeSize, model, shared);
    savedExtraByTopicRef.current.set(aKey, { size: activeSize, civ, opp, age, extra: nextExtra });
    commitUrl(activeMap, activeTopic, activeSize, baseParsed.state.civ ?? undefined, baseParsed.state.opp ?? undefined, age, nextExtra, 'replace');
  }, [adapter, core, trees, shared, activeSize, model, aKey, activeMap, activeTopic, civ, opp, baseParsed.state.civ, baseParsed.state.opp, age, commitUrl]);

  const handleAssignCivFromMatrix = useCallback((role: 'self' | 'opp', civEn: string) => {
    handleChangeShared(role === 'self' ? { civ: civEn } : { opp: civEn });
  }, [handleChangeShared]);

  const handleCopyShareUrl = useCallback(async (): Promise<boolean> => {
    if (invalidFields.length > 0) return false;
    const url = window.location.href;
    try {
      await navigator.clipboard.writeText(url);
      setManualCopyState(null);
      setStatusNote('方案链接已复制。');
      return true;
    } catch {
      setManualCopyState({ url, qs: currentSearchQs });
      setStatusNote('未能复制，请手动复制链接。');
      return false;
    }
  }, [invalidFields.length, currentSearchQs]);

  const rawRenderModel = useMemo(() => {
    if (!adapter || !parsed || !deps || !core || !trees) return PENDING_RENDER_MODEL;
    setStrategyAdapterRuntimeCtx({ core, trees, prevShared: shared, formationRoutes: formationsLoad.routes });
    return adapter.compute(parsed.state, shared, deps);
  }, [adapter, parsed, deps, core, trees, shared, formationsLoad.routes]);

  // P1-2 fail-closed：非法条件时停用出站链接与分享复制
  const renderModel: StrategyTopicRenderModel = useMemo(() => {
    if (invalidFields.length === 0) return rawRenderModel;
    return {
      ...rawRenderModel,
      copyDisabled: true,
      firstErrorFieldId: invalidFields.find((f) => f.fieldId)?.fieldId ?? null,
      toolLinks: rawRenderModel.toolLinks.map((link) => ({
        ...link,
        href: null,
        disabledReason: '请先修正或重置无效条件。',
      })),
    };
  }, [rawRenderModel, invalidFields]);

  const failureBanner: StrategyLoadFailureBanner | null = adapterError
    ? {
        scope: 'model',
        message: '当前战略专题模块加载失败。已保留当前条件，请重试。',
        onRetry: () => setAdapterRetrySeq((n) => n + 1),
        onResetDefault: handleResetTopic,
      }
    : modelError
      ? {
          scope: 'model',
          message: `${mapShortTitle}的地图数据加载失败。已保留当前条件，请重试。`,
          onRetry: () => setModelRetrySeq((n) => n + 1),
          onResetDefault: handleResetTopic,
        }
      : needsRelic && relicStatus === 'error'
        ? {
            scope: 'relic',
            message: '圣物数据加载失败。请重试。',
            onRetry: relicLoad.retry,
          }
        : needsFormations && formationsLoad.status === 'error'
          ? {
              scope: 'model',
              message: '阵容路线加载失败，链接已降级为文明与时代入口。可重试加载具体路线。',
              onRetry: formationsLoad.retry,
            }
          : null;

  const handleRetryModel = useCallback(() => setModelRetrySeq((n) => n + 1), []);

  const notices = useMemo(() => {
    const out: string[] = [];
    if (statusNote) out.push(statusNote);
    if (parsed?.droppedNotices.length) out.push(...parsed.droppedNotices);
    return out;
  }, [statusNote, parsed]);

  const sourceSummaryLine = useMemo(() => {
    const model = deps?.model ?? null;
    if (!model) return '数值源自固定游戏数据 DE Update 188329 与对应地图物理切片。';
    const cal = resolveMapCalibrationSummary(model);
    if (cal.evidenceIntegrity === 'unranked_standard_2p') {
      return `数值源自固定游戏数据 DE Update 188329 与官方非排位标准 2 人局录像物理切片（${formatRevealBreakdownZh(cal).replace(/\u3000/g, ' / ')}）。`;
    }
    if (cal.evidenceIntegrity === 'ranked') return '数值源自固定游戏数据 DE Update 188329 与官方排位录像物理切片。';
    return '数值源自固定游戏数据 DE Update 188329 与对应地图物理切片（录像来源待核实）。';
  }, [deps]);

  const mapOptions = useMemo(() => STRATEGY_MAP_REGISTRY.map((r) => ({ mapId: r.mapId, title: r.title })), []);
  const topicOptions = useMemo(() => mapContent.topics.map((t) => ({ slug: t.slug, shortTitle: t.shortTitle })), [mapContent.topics]);

  return (
    <StrategyDraftContext.Provider value={draftCtxValue}>
    <StrategyWorkbenchShell
      shared={shared}
      renderModel={renderModel}
      invalidFields={invalidFields}
      notices={notices}
      busyMessage={busyMessage}
      failureBanner={failureBanner}
      controlsSlot={
        adapter && parsed && deps ? (
          <AdapterControlsSlot
            adapter={adapter}
            shared={shared}
            state={parsed.state}
            deps={deps}
            invalidFields={invalidFields}
            onChangeShared={handleChangeShared}
            onChangeState={handleChangeState}
            onRetryModel={handleRetryModel}
            onRetryRelic={relicLoad.retry}
            onResetTopic={handleResetTopic}
          />
        ) : (
          <p className="st-muted" role="status">正在读取游戏数据…</p>
        )
      }
      resultsSlot={
        adapter && parsed && deps ? (
          <AdapterResultsSlot
            adapter={adapter}
            shared={shared}
            state={parsed.state}
            deps={deps}
            invalidFields={invalidFields}
            onChangeShared={handleChangeShared}
            onChangeState={handleChangeState}
            onRetryModel={handleRetryModel}
            onRetryRelic={relicLoad.retry}
            onResetTopic={handleResetTopic}
          />
        ) : (
          <p className="st-muted" role="status">正在加载战略专题…</p>
        )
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
    />
    </StrategyDraftContext.Provider>
  );
}
