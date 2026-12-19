import { useCallback, useMemo } from 'react';
import type { DominanceCategoryFilter, DominanceMetricFilter, RangeCategoryFilter } from '../../../domain/dashboardCeilings';
import type { CeilingsAge } from '../../../domain/dashboardCeilingsPool';
import { SliceStateGuard } from '../../../shared/ui/DashboardSectionShell';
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
    .catch((err: unknown) => { enginePromise = null; throw err; });
  return enginePromise;
}

const AGE_LABEL: Record<CeilingsAge, string> = { 4: '帝王时代', 3: '城堡时代', 2: '封建时代' };
const ageOf = (v: string | null): CeilingsAge => (v === '2' || v === '3' ? (Number(v) as CeilingsAge) : 4);

export default function CeilingsView({ search, onViewParamsChange }: DashboardViewProps) {
  const coreTrees = useCoreTrees();
  const engineRes = useLazyResource(engineCache, loadCeilingsEngine);
  const params = new URLSearchParams(search);
  const rangeAge = ageOf(params.get('ra'));
  const rc = params.get('rc');
  const rangeCategory: RangeCategoryFilter = rc === 'land' || rc === 'naval' || rc === 'building' ? rc : 'all';
  const rangeShowLower = params.get('rl') === '1';
  const dominanceAge = ageOf(params.get('da'));
  const dc = params.get('dc');
  const dominanceCategory: DominanceCategoryFilter = dc === 'all' || dc === 'naval' || dc === 'building' ? dc : 'land';
  const metricCol = (params.get('metric') ?? 'all') as DominanceMetricFilter;
  const selectedCiv = params.get('civ');
  const dominanceShowLower = params.get('dl') === '1';

  const engine = engineRes.data;
  const core = coreTrees.core.data;
  const trees = coreTrees.trees.data;
  const pool = useMemo(() => (engine && core && trees ? engine.getCeilingsPool(core, trees) : null), [engine, core, trees]);
  const range = useMemo(() => (engine && pool ? engine.computeRangeBreakers(pool, rangeAge) : null), [engine, pool, rangeAge]);
  const includeOtherBuildings = dominanceCategory === 'building' || dominanceCategory === 'all';
  const dominanceDataset = useMemo(() => (engine && pool ? engine.computeDominance(pool, dominanceAge, includeOtherBuildings) : null), [engine, pool, dominanceAge, includeOtherBuildings]);
  const dominance = useMemo(
    () => (engine && dominanceDataset ? engine.projectDominanceView(dominanceDataset, { category: dominanceCategory, metricCol, selectedCiv, showLowerForms: dominanceShowLower }) : null),
    [engine, dominanceDataset, dominanceCategory, metricCol, selectedCiv, dominanceShowLower],
  );
  const cachedRangeCounts = useMemo(
    () => (engine && pool && range ? { 4: engine.getCachedRangeCount(pool, 4), 3: engine.getCachedRangeCount(pool, 3), 2: engine.getCachedRangeCount(pool, 2) } : {}),
    [engine, pool, range],
  );

  const update = useCallback((updates: Record<string, string | undefined>) => onViewParamsChange(updates), [onViewParamsChange]);
  const changeDominanceCategory = useCallback(
    (next: DominanceCategoryFilter) => {
      const ok = metricCol === 'all' || dominanceMetricColsForCategory(next).includes(metricCol as Exclude<DominanceMetricFilter, 'all'>);
      update({ dc: next === 'land' ? undefined : next, metric: ok ? (metricCol === 'all' ? undefined : metricCol) : undefined });
    },
    [metricCol, update],
  );
  const resetDominanceFilters = useCallback(() => update({ da: undefined, dc: undefined, metric: undefined, civ: undefined, dl: undefined }), [update]);

  const failure = coreTrees.core.error
    ? { label: '核心目录', retry: () => { coreTrees.core.retry(); if (coreTrees.trees.error) coreTrees.trees.retry(); } }
    : coreTrees.trees.error ? { label: '科技树', retry: coreTrees.trees.retry }
    : engineRes.error ? { label: '满科计算模块', retry: engineRes.retry }
    : null;
  if (failure) return <DashboardSliceError sliceLabel={failure.label} onRetry={failure.retry} />;
  if (coreTrees.core.pending || coreTrees.trees.pending || engineRes.pending || !range || !dominance) {
    return <SliceStateGuard status="loading" label="满科之最" className="ceil-skeleton" />;
  }

  const anchors = [
    {
      id: 'thresholds-range',
      index: '01',
      title: '谁射程最远',
      sub: <>{AGE_LABEL[rangeAge]}当前 <span className="num nw">{range.folded.length}</span> 条按兵线合并</>,
    },
    {
      id: 'thresholds-dominance',
      index: '02',
      title: '各兵种满科第一',
      sub: (
        <>
          <span className="num nw">{dominance.items.length}</span> 项{dominanceShowLower ? '展开' : '折叠'} /{' '}
          <span className="num nw">{dominance.totalCount}</span> 项全量 · <span className="num nw">{dominance.summaries.length}</span> 国上榜
          {selectedCiv ? ' · 已筛选文明' : ''}
        </>
      ),
    },
  ];

  return (
    <div className="ceil-view">
      <div className="ceil-anchor-grid ds-grid-2" aria-label="满科专题速览">
        {anchors.map((a) => (
          <button key={a.id} type="button" className="ceil-anchor-card ds-panel ds-row" onClick={() => scrollToDashboardSection(a.id)}>
            <span className="ceil-anchor-index num nw">{a.index}</span>
            <span className="ceil-anchor-copy ds-flex-1">
              <strong>{a.title}</strong>
              <span className="ceil-anchor-sub">{a.sub}</span>
            </span>
            <Icon name="arrow-right" />
          </button>
        ))}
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
