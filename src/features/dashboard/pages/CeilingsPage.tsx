/** Standalone ceilings dashboard page (issue 2643). */
import { useCallback, useMemo } from 'react';
import type { DominanceCategoryFilter, DominanceMetricFilter, RangeCategoryFilter } from '../../../domain/dashboardCeilings';
import type { CeilingsAge } from '../../../domain/dashboardCeilingsPool';
import { SliceStateGuard } from '../../../shared/ui/DashboardSectionShell';
import { useCoreTrees, useLazyResource } from '../../../shared/utils/useCoreTrees';
import type { DashboardViewProps } from '../boardMeta';
import { DashboardBoardShell } from '../components/DashboardBoardShell';
import { DashboardSliceError } from '../components/DashboardPrimitives';
import CeilingsDominanceSection, { dominanceMetricColsForCategory } from '../views/CeilingsDominanceSection';
import CeilingsRangeSection from '../views/CeilingsRangeSection';
import '../views/ceilings.css';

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

const ageOf = (v: string | null): CeilingsAge => (v === '2' || v === '3' ? (Number(v) as CeilingsAge) : 4);

function CeilingsBody({ search, subTab, onViewParamsChange }: DashboardViewProps) {
  const activeSub = subTab === 'dominance' ? 'dominance' : 'range';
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
  const range = useMemo(
    () => (activeSub === 'range' && engine && pool ? engine.computeRangeBreakers(pool, rangeAge) : null),
    [activeSub, engine, pool, rangeAge],
  );
  const includeOtherBuildings = dominanceCategory === 'building' || dominanceCategory === 'all';
  const dominanceDataset = useMemo(
    () => (activeSub === 'dominance' && engine && pool ? engine.computeDominance(pool, dominanceAge, includeOtherBuildings) : null),
    [activeSub, engine, pool, dominanceAge, includeOtherBuildings],
  );
  const dominance = useMemo(
    () =>
      engine && dominanceDataset
        ? engine.projectDominanceView(dominanceDataset, { category: dominanceCategory, metricCol, selectedCiv, showLowerForms: dominanceShowLower })
        : null,
    [engine, dominanceDataset, dominanceCategory, metricCol, selectedCiv, dominanceShowLower],
  );
  const cachedRangeCounts = useMemo(
    () => (activeSub === 'range' && engine && pool && range ? { 4: engine.getCachedRangeCount(pool, 4), 3: engine.getCachedRangeCount(pool, 3), 2: engine.getCachedRangeCount(pool, 2) } : {}),
    [activeSub, engine, pool, range],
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
  if (failure) return <div className="ceil-view"><DashboardSliceError sliceLabel={failure.label} onRetry={failure.retry} /></div>;
  const activeReady = activeSub === 'range' ? Boolean(range) : Boolean(dominance);
  if (coreTrees.core.pending || coreTrees.trees.pending || engineRes.pending || !activeReady) {
    return <div className="ceil-view"><SliceStateGuard status="loading" label="满科之最" className="ceil-skeleton" /></div>;
  }

  return (
    <div className="ceil-view">
      {activeSub === 'range' && range && (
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
      )}
      {activeSub === 'dominance' && dominance && (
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
      )}
    </div>
  );
}

export default function CeilingsPage() {
  return <DashboardBoardShell slug="ceilings">{(props) => <CeilingsBody {...props} />}</DashboardBoardShell>;
}
