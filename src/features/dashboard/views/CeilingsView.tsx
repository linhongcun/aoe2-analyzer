/** issue 1795：满科数据视图编排；核心目录与领域引擎全部按需加载。 */
import { useCallback, useMemo, useState } from 'react';
import type { DominanceCategoryFilter, DominanceMetricFilter, RangeCategoryFilter } from '../../../domain/dashboardCeilings';
import type { CeilingsAge } from '../../../domain/dashboardCeilingsPool';
import { Icon } from '../../../shared/ui/Icon';
import { useCoreTrees, useLazyResource } from '../../../shared/utils/useCoreTrees';
import { scrollToDashboardSection } from '../components/DashboardPrimitives';
import CeilingsDominanceSection, { dominanceMetricColsForCategory } from './CeilingsDominanceSection';
import CeilingsRangeSection from './CeilingsRangeSection';
import './ceilings.css';

type CeilingsEngineModule = typeof import('../../../domain/dashboardCeilings');
let engineCache: CeilingsEngineModule | null = null;
let enginePromise: Promise<CeilingsEngineModule> | null = null;

function loadCeilingsEngine(): Promise<CeilingsEngineModule> {
  if (engineCache) return Promise.resolve(engineCache);
  enginePromise ??= import('../../../domain/dashboardCeilings')
    .then((mod) => (engineCache = mod))
    .catch((err: unknown) => {
      enginePromise = null;
      throw err;
    });
  return enginePromise;
}

const AGE_LABEL: Record<CeilingsAge, string> = { 4: '帝王时代', 3: '城堡时代', 2: '封建时代' };

export default function CeilingsView() {
  const coreTrees = useCoreTrees();
  const engineRes = useLazyResource(engineCache, loadCeilingsEngine);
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
  const cachedRangeCounts = useMemo(
    () => (engine && pool && range ? { 4: engine.getCachedRangeCount(pool, 4), 3: engine.getCachedRangeCount(pool, 3), 2: engine.getCachedRangeCount(pool, 2) } : {}),
    [engine, pool, range],
  );

  const changeDominanceCategory = useCallback((next: DominanceCategoryFilter) => {
    setDominanceCategory(next);
    setMetricCol((current) => (current === 'all' || dominanceMetricColsForCategory(next).includes(current as never) ? current : 'all'));
  }, []);
  const resetDominanceFilters = useCallback(() => {
    setMetricCol('all');
    setSelectedCiv(null);
  }, []);

  if (coreTrees.core.error || coreTrees.trees.error || engineRes.error) {
    return (
      <div className="dash-error ceil-error" role="alert">
        <div className="dash-error-copy">
          <h3>
            <Icon name="triangle-alert" /> 数据加载失败
          </h3>
          <p>核心目录或科技树数据未能加载，暂时不显示残缺榜单。请检查网络后重试，或切回其他专题。</p>
        </div>
        <div className="dash-error-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              coreTrees.retry();
              engineRes.retry();
            }}
          >
            <Icon name="rotate-ccw" /> 重新加载
          </button>
        </div>
      </div>
    );
  }
  if (coreTrees.core.pending || coreTrees.trees.pending || engineRes.pending || !range || !dominance) {
    return (
      <div className="dash-skeleton ceil-skeleton" role="status" aria-live="polite" aria-busy="true">
        <span className="dash-skeleton-bar" />
        <span className="dash-skeleton-bar short" />
        <p>正在加载「满科之最」数据…</p>
      </div>
    );
  }

  return (
    <div className="ceil-view">
      <div className="ceil-anchor-grid ds-grid-2" aria-label="满科专题速览">
        <button type="button" className="ceil-anchor-card ds-panel ds-row" onClick={() => scrollToDashboardSection('thresholds-range')}>
          <span className="ceil-anchor-index num nw">01</span>
          <span className="ceil-anchor-copy ds-flex-1">
            <strong>谁射程最远</strong>
            <span className="ceil-anchor-sub">
              {AGE_LABEL[rangeAge]}当前 <span className="num nw">{range.folded.length}</span> 条按兵线合并
            </span>
          </span>
          <Icon name="arrow-right" />
        </button>
        <button type="button" className="ceil-anchor-card ds-panel ds-row" onClick={() => scrollToDashboardSection('thresholds-dominance')}>
          <span className="ceil-anchor-index num nw">02</span>
          <span className="ceil-anchor-copy ds-flex-1">
            <strong>各兵种满科第一</strong>
            <span className="ceil-anchor-sub">
              <span className="num nw">{dominance.items.length}</span> 项{dominanceShowLower ? '展开' : '折叠'} /{' '}
              <span className="num nw">{dominance.totalCount}</span> 项全量 · <span className="num nw">{dominance.summaries.length}</span> 国上榜
              {selectedCiv ? ' · 已筛选文明' : ''}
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
    </div>
  );
}
