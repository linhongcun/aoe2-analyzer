/** issue 1795：破阈值天花板与早一时代解锁视图编排；核心目录与领域引擎全部按需加载。 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useCoreTrees } from '../../../shared/utils/useCoreTrees';
import { handleDynamicImportError } from '../../../shared/utils/chunkRecoveryBrowser';
import { Icon } from '../../../shared/ui/Icon';
import type { DominanceCategoryFilter, DominanceMetricFilter, RangeCategoryFilter } from '../../../domain/dashboardCeilings';
import type { CeilingsAge } from '../../../domain/dashboardCeilingsPool';
import CeilingsRangeSection from './CeilingsRangeSection';
import CeilingsDominanceSection, { dominanceMetricColsForCategory } from './CeilingsDominanceSection';
import CeilingsEarlySection from './CeilingsEarlySection';
import './ceilings.css';

type CeilingsEngineModule = typeof import('../../../domain/dashboardCeilings');
let engineCache: CeilingsEngineModule | null = null;
let enginePromise: Promise<CeilingsEngineModule> | null = null;

function loadCeilingsEngine(): Promise<CeilingsEngineModule> {
  if (engineCache) return Promise.resolve(engineCache);
  enginePromise ??= import('../../../domain/dashboardCeilings').then((mod) => {
    engineCache = mod;
    return mod;
  });
  return enginePromise;
}

interface ResourceState<T> {
  data: T | null;
  pending: boolean;
  error: boolean;
  generation: number;
}

function useEngineResource() {
  const [state, setState] = useState<ResourceState<CeilingsEngineModule>>(() => ({ data: engineCache, pending: !engineCache, error: false, generation: 0 }));
  const [attempt, setAttempt] = useState(0);
  const generation = useRef(0);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (state.data) return;
    let live = true;
    const ticket = ++generation.current;
    setState((current) => (current.data ? current : { data: null, pending: true, error: false, generation: ticket }));
    void loadCeilingsEngine().then(
      (data) => {
        if (live && generation.current === ticket)
          setState((current) =>
            live && generation.current === ticket && current.generation === ticket && !current.data
              ? { data, pending: false, error: false, generation: ticket }
              : current,
          );
      },
      (error: unknown) => {
        enginePromise = null;
        handleDynamicImportError(
          error,
          () => {
            if (live && generation.current === ticket)
              setState((current) =>
                live && generation.current === ticket && current.generation === ticket && !current.data
                  ? { data: null, pending: false, error: true, generation: ticket }
                  : current,
              );
          },
          { manual: attempt > 0, shouldProceed: () => live && generation.current === ticket },
        );
      },
    );
    return () => {
      live = false;
    };
  }, [attempt, state.data]);
  const retry = useCallback(() => {
    if (!mounted.current || state.data || state.pending || generation.current !== state.generation) return;
    generation.current++;
    setState((current) => (current.data ? current : { ...current, pending: true, error: false }));
    setAttempt((current) => current + 1);
  }, [state.data, state.pending, state.generation]);
  return { data: state.data, pending: state.pending, error: state.error, retry };
}

function jumpTo(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function CeilingsLoading() {
  return (
    <div className="dash-skeleton ceil-skeleton" role="status" aria-live="polite" aria-busy="true">
      <span className="dash-skeleton-bar" />
      <span className="dash-skeleton-bar short" />
      <p>正在加载游戏目录与科技树数据，请稍候…</p>
    </div>
  );
}

function CeilingsError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="dash-error ceil-error" role="alert">
      <div className="dash-error-copy">
        <h3>
          <Icon name="triangle-alert" /> 数据加载失败
        </h3>
        <p>数据加载失败：核心目录或科技树数据加载失败，请检查网络连接后重试；已加载的其他看板视图缓存不受影响。</p>
      </div>
      <div className="dash-error-actions">
        <button type="button" className="btn btn-primary" onClick={onRetry}>
          <Icon name="rotate-ccw" /> 重新加载
        </button>
      </div>
    </div>
  );
}

export default function CeilingsView() {
  const coreTrees = useCoreTrees();
  const engineRes = useEngineResource();
  const [rangeAge, setRangeAge] = useState<CeilingsAge>(4);
  const [rangeCategory, setRangeCategory] = useState<RangeCategoryFilter>('all');
  const [rangeShowLower, setRangeShowLower] = useState(false);
  const [dominanceAge, setDominanceAge] = useState<CeilingsAge>(4);
  const [dominanceCategory, setDominanceCategory] = useState<DominanceCategoryFilter>('land');
  const [metricCol, setMetricCol] = useState<DominanceMetricFilter>('all');
  const [selectedCiv, setSelectedCiv] = useState<string | null>(null);
  const [dominanceShowLower, setDominanceShowLower] = useState(false);

  const engine = engineRes.data;
  const core = coreTrees.core.data;
  const trees = coreTrees.trees.data;
  const pool = useMemo(() => (engine && core && trees ? engine.getCeilingsPool(core, trees) : null), [engine, core, trees]);
  const earlyItems = useMemo(() => (engine && pool ? engine.computeEarlyUnlocks(pool) : null), [engine, pool]);
  const range = useMemo(() => (engine && pool ? engine.computeRangeBreakers(pool, rangeAge) : null), [engine, pool, rangeAge]);
  const includeOtherBuildings = dominanceCategory === 'building' || dominanceCategory === 'all';
  const dominanceDataset = useMemo(
    () => (engine && pool ? engine.computeDominance(pool, dominanceAge, includeOtherBuildings) : null),
    [engine, pool, dominanceAge, includeOtherBuildings],
  );
  const dominance = useMemo(
    () =>
      engine && dominanceDataset
        ? engine.projectDominanceView(dominanceDataset, { category: dominanceCategory, metricCol, selectedCiv, showLowerForms: dominanceShowLower })
        : null,
    [engine, dominanceDataset, dominanceCategory, metricCol, selectedCiv, dominanceShowLower],
  );
  const cachedRangeCounts = useMemo(() => {
    if (!engine || !pool || !range) return {};
    return {
      4: engine.getCachedRangeCount(pool, 4),
      3: engine.getCachedRangeCount(pool, 3),
      2: engine.getCachedRangeCount(pool, 2),
    };
  }, [engine, pool, range]);

  const changeDominanceCategory = useCallback((next: DominanceCategoryFilter) => {
    setDominanceCategory(next);
    setMetricCol((current) => (current === 'all' || dominanceMetricColsForCategory(next).includes(current as never) ? current : 'all'));
  }, []);
  const resetDominanceFilters = useCallback(() => {
    setMetricCol('all');
    setSelectedCiv(null);
  }, []);
  const retry = () => {
    coreTrees.retry();
    engineRes.retry();
  };

  const pending = coreTrees.core.pending || coreTrees.trees.pending || engineRes.pending;
  const error = coreTrees.core.error || coreTrees.trees.error || engineRes.error;
  if (error) return <CeilingsError onRetry={retry} />;
  if (pending || !range || !dominance || !earlyItems) return <CeilingsLoading />;

  const earlyUnits = earlyItems.filter((item) => item.kind === 'unit').length;
  const earlyTechs = earlyItems.filter((item) => item.kind === 'tech').length;
  const earlyBuildings = earlyItems.length - earlyUnits - earlyTechs;

  return (
    <div className="ceil-view">
      <div className="ceil-anchor-grid" aria-label="破阈值专题速览">
        <button type="button" className="ceil-anchor-card" onClick={() => jumpTo('thresholds-range')}>
          <span className="ceil-anchor-index num nw">01</span>
          <span className="ceil-anchor-copy">
            <strong>射程破线榜</strong>
            <span>
              {AGE_LABEL[rangeAge]}当前 <span className="num nw">{range.folded.length}</span> 条按线去重
            </span>
          </span>
          <Icon name="arrow-right" />
        </button>
        <button type="button" className="ceil-anchor-card" onClick={() => jumpTo('thresholds-dominance')}>
          <span className="ceil-anchor-index num nw">02</span>
          <span className="ceil-anchor-copy">
            <strong>满科 #1 霸主榜</strong>
            <span>
              <span className="num nw">{dominance.items.length}</span> 项{dominanceShowLower ? '展开' : '折叠'} /{' '}
              <span className="num nw">{dominance.totalCount}</span> 项全量 · <span className="num nw">{dominance.summaries.length}</span> 国上榜
              {selectedCiv ? ' · 已筛选文明' : ''}
            </span>
          </span>
          <Icon name="arrow-right" />
        </button>
        <button type="button" className="ceil-anchor-card" onClick={() => jumpTo('thresholds-early')}>
          <span className="ceil-anchor-index num nw">03</span>
          <span className="ceil-anchor-copy">
            <strong>早一时代解锁清单</strong>
            <span>
              <span className="num nw">{earlyItems.length}</span> 项（<span className="num nw">{earlyBuildings}</span> 建筑 /{' '}
              <span className="num nw">{earlyUnits}</span> 单位 / <span className="num nw">{earlyTechs}</span> 科技）
            </span>
          </span>
          <Icon name="arrow-right" />
        </button>
      </div>
      <CeilingsRangeSection
        result={range}
        age={rangeAge}
        category={rangeCategory}
        showLowerForms={rangeShowLower}
        cachedCounts={cachedRangeCounts}
        onAgeChange={setRangeAge}
        onCategoryChange={setRangeCategory}
        onShowLowerFormsChange={setRangeShowLower}
      />
      <CeilingsDominanceSection
        view={dominance}
        age={dominanceAge}
        category={dominanceCategory}
        metricCol={metricCol}
        selectedCiv={selectedCiv}
        showLowerForms={dominanceShowLower}
        onAgeChange={setDominanceAge}
        onCategoryChange={changeDominanceCategory}
        onMetricChange={setMetricCol}
        onSelectedCivChange={setSelectedCiv}
        onShowLowerFormsChange={setDominanceShowLower}
        onResetFilters={resetDominanceFilters}
      />
      <CeilingsEarlySection items={earlyItems} />
    </div>
  );
}

const AGE_LABEL: Record<CeilingsAge, string> = { 4: '帝王时代', 3: '城堡时代', 2: '封建时代' };
