/** issue 1795：满科数据视图编排；核心目录与领域引擎全部按需加载。 */
import { useCallback, useMemo } from 'react';
import type { DominanceCategoryFilter, DominanceMetricFilter, RangeCategoryFilter } from '../../../domain/dashboardCeilings';
import type { CeilingsAge } from '../../../domain/dashboardCeilingsPool';
import { Icon } from '../../../shared/ui/Icon';
import { useCoreTrees, useLazyResource } from '../../../shared/utils/useCoreTrees';
import { DashboardSliceError, scrollToDashboardSection } from '../components/DashboardPrimitives';
import type { DashboardViewProps } from '../dashboardRegistry';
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

export default function CeilingsView({ search, onViewParamsChange }: DashboardViewProps) {
  const coreTrees = useCoreTrees();
  const engineRes = useLazyResource(engineCache, loadCeilingsEngine);
  const params = new URLSearchParams(search);
  const ageOf = (value: string | null): CeilingsAge => (value === '2' || value === '3' ? (Number(value) as CeilingsAge) : 4);
  const categoryOf = (value: string | null): RangeCategoryFilter => (value === 'land' || value === 'naval' || value === 'building' ? value : 'all');
  const dominanceCategoryOf = (value: string | null): DominanceCategoryFilter =>
    value === 'all' || value === 'naval' || value === 'building' ? value : 'land';
  const rangeAge = ageOf(params.get('ra'));
  const rangeCategory = categoryOf(params.get('rc'));
  const rangeShowLower = params.get('rl') === '1';
  const dominanceAge = ageOf(params.get('da'));
  const dominanceCategory = dominanceCategoryOf(params.get('dc'));
  const metricCol = (params.get('metric') ?? 'all') as DominanceMetricFilter;
  const selectedCiv = params.get('civ');
  const dominanceShowLower = params.get('dl') === '1';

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
    () =>
      engine && pool && range ? { 4: engine.getCachedRangeCount(pool, 4), 3: engine.getCachedRangeCount(pool, 3), 2: engine.getCachedRangeCount(pool, 2) } : {},
    [engine, pool, range],
  );

  const update = useCallback((updates: Record<string, string | undefined>) => onViewParamsChange(updates), [onViewParamsChange]);
  const changeDominanceCategory = useCallback(
    (next: DominanceCategoryFilter) => {
      const metricStillValid = metricCol === 'all' || dominanceMetricColsForCategory(next).includes(metricCol as Exclude<DominanceMetricFilter, 'all'>);
      update({ dc: next === 'land' ? undefined : next, metric: metricStillValid ? (metricCol === 'all' ? undefined : metricCol) : undefined });
    },
    [metricCol, update],
  );
  const resetDominanceFilters = useCallback(() => update({ da: undefined, dc: undefined, metric: undefined, civ: undefined, dl: undefined }), [update]);

  const failure = coreTrees.core.error
    ? {
        label: '核心目录',
        retry: () => {
          coreTrees.core.retry();
          if (coreTrees.trees.error) coreTrees.trees.retry();
        },
      }
    : coreTrees.trees.error
      ? { label: '科技树', retry: coreTrees.trees.retry }
      : engineRes.error
        ? { label: '满科计算模块', retry: engineRes.retry }
        : null;
  if (failure) {
    return <DashboardSliceError sliceLabel={failure.label} onRetry={failure.retry} />;
  }
  if (coreTrees.core.pending || coreTrees.trees.pending || engineRes.pending || !range || !dominance) {
    return (
      <div className="dash-skeleton ceil-skeleton" role="status" aria-live="polite" aria-busy="true">
        <span className="dash-skeleton-bar" />
        <span className="dash-skeleton-bar short" />
        <p>正在读取满科之最数据…</p>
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
        onAgeChange={(next) => update({ ra: next === 4 ? undefined : String(next) })}
        onCategoryChange={(next) => update({ rc: next === 'all' ? undefined : next })}
        onShowLowerFormsChange={(next) => update({ rl: next ? '1' : undefined })}
      />
      <CeilingsDominanceSection
        view={dominance}
        age={dominanceAge}
        category={dominanceCategory}
        metricCol={metricCol}
        selectedCiv={selectedCiv}
        showLowerForms={dominanceShowLower}
        onAgeChange={(next) => update({ da: next === 4 ? undefined : String(next) })}
        onCategoryChange={changeDominanceCategory}
        onMetricChange={(next) => update({ metric: next === 'all' ? undefined : next })}
        onSelectedCivChange={(next) => update({ civ: next ?? undefined })}
        onShowLowerFormsChange={(next) => update({ dl: next ? '1' : undefined })}
        onResetFilters={resetDominanceFilters}
      />
    </div>
  );
}
