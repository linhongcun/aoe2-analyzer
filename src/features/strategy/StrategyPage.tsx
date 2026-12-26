/**
 * 战略模块一级工作台壳（issue 2644）。
 * 双路异步加载（mapModelsLoader + useRelicIncomeData）按 (map, topic, size) 与 topicGen 严防慢响应覆盖。
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useCore, useTrees } from '../../data/hooks';
import { MAP_STRATEGIES, getTopicContent } from '../../data/mapStrategies';
import { getLoadedMapModel, loadMapModel } from '../../data/mapModelsLoader';
import type { MapMatchSize, MapPhysicalModel } from '../../domain/mapModelTypes';
import {
  createDefaultArenaCastleDropState,
  encodeArenaCastleDropQuery,
  parseArenaCastleDropQuery,
  type ArenaCastleDropState,
} from '../../domain/strategyArenaCastleDrop';
import {
  basePoolForSize,
  createDefaultArenaRelicsState,
  defaultOwnCount,
  encodeArenaRelicsQuery,
  parseArenaRelicsQuery,
  type ArenaRelicsState,
} from '../../domain/strategyArenaRelicsRoute';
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
import { CalcDock } from '../../shared/ui/CalcDock';
import { Icon } from '../../shared/ui/Icon';
import { ToolPageHeader } from '../../shared/ui/ToolPageHeader';
import { handleDynamicImportError } from '../../shared/utils/chunkRecoveryBrowser';
import './strategy.css';

const LazyRelicPanel = lazy(() => import('./components/StrategyRelicPanel'));
const LazyCastleDropPanel = lazy(() => import('./components/StrategyCastleDropPanel'));

const SIZES: readonly MapMatchSize[] = ['1v1', '2v2', '3v3', '4v4'];

export default function StrategyPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const core = useCore();
  const trees = useTrees();

  const baseParsed = useMemo(() => parseStrategyBaseParams(searchParams), [searchParams]);
  const activeMap: StrategyMapId = baseParsed.state.map;
  const activeTopic: StrategyTopicSlug = baseParsed.state.topic;
  const activeSize: MapMatchSize = baseParsed.state.size;

  const mapContent = useMemo(() => MAP_STRATEGIES.maps.find((m) => m.mapId === activeMap) ?? MAP_STRATEGIES.maps[0]!, [activeMap]);
  const topicContent = useMemo(() => getTopicContent(activeMap, activeTopic) ?? mapContent.topics[0], [activeMap, activeTopic, mapContent]);

  const civ = baseParsed.state.civ ?? topicContent.defaultCiv;
  const opp = baseParsed.state.opp ?? topicContent.defaultOpp;
  const age: StrategyAge = baseParsed.state.age && topicContent.supportedAges.includes(baseParsed.state.age) ? baseParsed.state.age : topicContent.defaultAge;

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
  const busyMessage = !model && !modelError ? `正在读取竞技场 ${activeSize} 数据…` : null;

  // 圣物数据仅在 relics 专题触发，失败不影响拍堡专题
  const relicLoad = useRelicIncomeData(activeTopic === 'relics');
  const relicStatus = relicLoad.error ? 'error' : relicLoad.loading ? 'loading' : relicLoad.data ? 'ready' : 'idle';

  // 专题级状态解析（二级白名单校验）
  const relicParsed = useMemo(() => {
    if (!core || !trees || activeTopic !== 'relics') return null;
    return parseArenaRelicsQuery(searchParams, activeSize, model, civ, opp);
  }, [activeTopic, searchParams, activeSize, model, civ, opp, core, trees]);

  const castleParsed = useMemo(() => {
    if (!core || !trees || activeTopic !== 'castle-drop') return null;
    return parseArenaCastleDropQuery(searchParams, core, trees, civ, age);
  }, [activeTopic, searchParams, core, trees, civ, age]);

  const invalidFields: readonly StrategyInvalidField[] = useMemo(() => {
    const topicInvalid = activeTopic === 'relics' ? (relicParsed?.invalidFields ?? []) : (castleParsed?.invalidFields ?? []);
    return [...baseParsed.invalidFields, ...topicInvalid];
  }, [baseParsed.invalidFields, activeTopic, relicParsed, castleParsed]);

  const [statusNote, setStatusNote] = useState('');
  const [manualCopyUrl, setManualCopyUrl] = useState<string | null>(null);
  const manualCopyInputRef = useRef<HTMLInputElement>(null);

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

  const handleSelectTopic = (nextTopic: StrategyTopicSlug) => {
    if (nextTopic === activeTopic) return;
    topicGenRef.current += 1;
    setManualCopyUrl(null);
    setStatusNote('');
    const nextContent = getTopicContent(activeMap, nextTopic);
    const keepCiv = baseParsed.state.civ ?? undefined;
    const keepOpp = baseParsed.state.opp ?? undefined;
    const keepAge = nextContent && nextContent.supportedAges.includes(age) ? age : (nextContent?.defaultAge ?? 3);
    commitUrl(activeMap, nextTopic, activeSize, keepCiv, keepOpp, keepAge, {}, 'push');
  };

  const handleSelectSize = (nextSize: MapMatchSize) => {
    if (nextSize === activeSize) return;
    setManualCopyUrl(null);
    setStatusNote(`已按 ${nextSize} 更新样本和墙外分配。`);
    if (activeTopic === 'relics' && relicParsed) {
      const nextPool = basePoolForSize(nextSize, getLoadedMapModel(activeMap, nextSize) ?? null);
      const nextRelic: ArenaRelicsState = {
        ...relicParsed.state,
        metric: nextSize === '1v1' ? relicParsed.state.metric : 'walk',
        own: defaultOwnCount(nextSize, nextPool),
      };
      commitUrl(activeMap, activeTopic, nextSize, baseParsed.state.civ ?? undefined, baseParsed.state.opp ?? undefined, age, encodeArenaRelicsQuery(nextRelic, nextSize, null, civ, opp), 'replace');
    } else if (activeTopic === 'castle-drop' && castleParsed && core && trees) {
      commitUrl(activeMap, activeTopic, nextSize, baseParsed.state.civ ?? undefined, baseParsed.state.opp ?? undefined, age, encodeArenaCastleDropQuery(castleParsed.state, core, trees, civ, age), 'replace');
    }
  };

  const handleResetTopic = () => {
    setManualCopyUrl(null);
    setStatusNote('已恢复默认条件。');
    commitUrl(activeMap, activeTopic, activeSize, undefined, undefined, topicContent.defaultAge, {}, 'replace');
  };

  const handleCopyShareUrl = async () => {
    if (invalidFields.length > 0) return;
    const url = window.location.href;
    try {
      await navigator.clipboard.writeText(url);
      setManualCopyUrl(null);
      setStatusNote('方案链接已复制。');
    } catch {
      setManualCopyUrl(url);
      setStatusNote('未能复制，请手动复制链接。');
      window.requestAnimationFrame(() => manualCopyInputRef.current?.select());
    }
  };

  const handleBackToWorkbench = () => {
    document.getElementById('strategy-civ-self')?.focus({ preventScroll: false });
  };

  const focusMatrix = () => {
    const el = document.getElementById('st-matrix-heading');
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    el?.focus({ preventScroll: true });
  };

  const focusResults = () => {
    const firstErr = invalidFields.find((f) => f.fieldId)?.fieldId;
    if (firstErr) {
      const target = document.getElementById(firstErr);
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      target?.focus({ preventScroll: true });
      return;
    }
    const el = document.getElementById('strategy-results');
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    el?.focus({ preventScroll: true });
  };

  const reg = STRATEGY_MAP_REGISTRY[0]!;

  return (
    <section id="strategy-page" className="pane st-page">
      <ToolPageHeader
        title="战略"
        crumb="战略"
        description="按图推演资源与攻防。依据 DE 188329，持续扩充。"
        dock={
          <CalcDock
            actions={[
              { label: '复制方案', icon: 'copy', disabled: invalidFields.length > 0, onClick: () => void handleCopyShareUrl() },
              { label: '重置', icon: 'rotate-ccw', onClick: handleResetTopic },
              { label: '文明机制', icon: 'users', onClick: focusMatrix },
              { label: invalidFields.length > 0 ? '修正条件' : '看结果', icon: invalidFields.length > 0 ? 'triangle-alert' : 'arrow-down', primary: true, onClick: focusResults },
            ]}
          />
        }
      />

      {manualCopyUrl && (
        <div className="st-banner st-banner-warn" role="status">
          <span>未能复制，请手动复制链接。</span>
          <input ref={manualCopyInputRef} type="text" readOnly value={manualCopyUrl} className="st-manual-copy" aria-label="方案链接" />
        </div>
      )}

      {invalidFields.length > 0 && (
        <div className="st-banner st-banner-bad" role="alert">
          <Icon name="triangle-alert" className="ic" />
          <span>部分条件无效：{invalidFields.map((f) => f.label).join('、')}。请检查条件或恢复默认。</span>
          <button type="button" className="st-btn st-btn-secondary" onClick={handleResetTopic}>恢复默认条件</button>
        </div>
      )}

      {modelError && (
        <div className="st-banner st-banner-bad" role="alert">
          <Icon name="triangle-alert" className="ic" />
          <span>竞技场的地图数据加载失败。已保留当前条件，请重试。</span>
          <button type="button" className="st-btn st-btn-secondary" onClick={() => setModelRetrySeq((n) => n + 1)}>重试</button>
          <button type="button" className="st-btn st-btn-ghost" onClick={handleResetTopic}>恢复默认条件</button>
        </div>
      )}

      {statusNote && (
        <p className="st-live-status" role="status" aria-live="polite">{statusNote}</p>
      )}

      <section className="st-card st-top-strip" aria-label="地图与专题选择">
        <div className="st-map-id">
          <Icon name="map" className="ic" />
          <strong>{reg.title}</strong>
        </div>

        <div className="st-seg-row" role="group" aria-label="选择专题">
          {mapContent.topics.map((t) => (
            <button key={t.slug} type="button" className="st-chip st-topic-tab" aria-pressed={activeTopic === t.slug} onClick={() => handleSelectTopic(t.slug)}>
              {t.shortTitle}
            </button>
          ))}
        </div>

        <div className="st-seg-row" role="group" aria-label="选择对局规模">
          {SIZES.map((sz) => (
            <button key={sz} type="button" className="st-chip" aria-pressed={activeSize === sz} onClick={() => handleSelectSize(sz)}>
              <span className="num nw">{sz}</span>
            </button>
          ))}
        </div>
      </section>

      {core && trees ? (
        <Suspense fallback={<p className="st-muted" role="status">正在加载战略专题…</p>}>
          {activeTopic === 'relics' ? (
            <LazyRelicPanel
              content={topicContent}
              core={core}
              trees={trees}
              model={model}
              relicData={relicLoad.data}
              relicStatus={relicStatus}
              size={activeSize}
              civ={civ}
              opp={opp}
              age={age}
              state={relicParsed?.state ?? createDefaultArenaRelicsState(activeSize, model, civ, opp)}
              invalidFields={invalidFields}
              busyMessage={busyMessage}
              onChangeShared={(patch) => {
                const nCiv = patch.civ ?? civ;
                const nOpp = patch.opp ?? opp;
                const nAge = patch.age ?? age;
                const nextExtra = relicParsed ? encodeArenaRelicsQuery(relicParsed.state, activeSize, model, nCiv, nOpp) : {};
                commitUrl(activeMap, activeTopic, activeSize, nCiv, nOpp, nAge, nextExtra, 'replace');
              }}
              onChangeState={(next: ArenaRelicsState) => {
                commitUrl(activeMap, activeTopic, activeSize, baseParsed.state.civ ?? undefined, baseParsed.state.opp ?? undefined, age, encodeArenaRelicsQuery(next, activeSize, model, civ, opp), 'replace');
              }}
              onRetryRelic={relicLoad.retry}
              onBackToWorkbench={handleBackToWorkbench}
            />
          ) : (
            <LazyCastleDropPanel
              content={topicContent}
              core={core}
              trees={trees}
              model={model}
              size={activeSize}
              civ={civ}
              opp={opp}
              age={age}
              state={castleParsed?.state ?? createDefaultArenaCastleDropState(core, trees, civ, age)}
              invalidFields={invalidFields}
              busyMessage={busyMessage}
              onChangeShared={(patch) => {
                const nCiv = patch.civ ?? civ;
                const nOpp = patch.opp ?? opp;
                const nAge = patch.age ?? age;
                const nextExtra = castleParsed ? encodeArenaCastleDropQuery(castleParsed.state, core, trees, nCiv, nAge) : {};
                commitUrl(activeMap, activeTopic, activeSize, nCiv, nOpp, nAge, nextExtra, 'replace');
              }}
              onChangeState={(next: ArenaCastleDropState) => {
                commitUrl(activeMap, activeTopic, activeSize, baseParsed.state.civ ?? undefined, baseParsed.state.opp ?? undefined, age, encodeArenaCastleDropQuery(next, core, trees, civ, age), 'replace');
              }}
              onBackToWorkbench={handleBackToWorkbench}
            />
          )}
        </Suspense>
      ) : (
        <p className="st-muted" role="status">正在读取游戏数据…</p>
      )}
    </section>
  );
}
