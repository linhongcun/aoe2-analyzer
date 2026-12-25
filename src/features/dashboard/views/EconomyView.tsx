import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { FarmScale } from '../../../domain/dashboardEconomyPhysical';
import { CONSTRUCTION_BENCHMARKS } from '../../../domain/dashboardEconomyTypes';
import type { GatherRes } from '../../../domain/realCost';
import { validRelicIncomeData, type RelicIncomeData } from '../../../domain/relicIncome';
import { AnchorJumpNav, SliceStateGuard } from '../../../shared/ui/DashboardSectionShell';
import { handleDynamicImportError } from '../../../shared/utils/chunkRecoveryBrowser';
import { useCoreTrees } from '../../../shared/utils/useCoreTrees';
import { readDashboardFocusSection } from '../components/DashboardPrimitives';
import type { DashboardViewProps } from '../dashboardRegistry';
import EconomyConstructionSection from './economy/EconomyConstructionSection';
import EconomyPayoffSection from './economy/EconomyPayoffSection';
import EconomyPhysicalSection from './economy/EconomyPhysicalSection';
import EconomyPopHybridSection from './economy/EconomyPopHybridSection';
import EconomyProductionSection from './economy/EconomyProductionSection';
import EconomyRelicSection from './economy/EconomyRelicSection';
import EconomyUnitsSection from './economy/EconomyUnitsSection';
import './economy/dashboard-economy.css';

type ConstructionModule = typeof import('../../../domain/dashboardEconomyConstruction');

const ECON_ANCHORS = [
  { id: 'dash-econ-resources', index: '01', label: '省钱与免金' },
  { id: 'dash-econ-payoff', index: '02', label: '科技回本' },
  { id: 'dash-econ-production', index: '03', label: '双建筑爆兵' },
  { id: 'dash-econ-construction', index: '04', label: '建城与血量' },
  { id: 'dash-econ-relic', index: '05', label: '产金与圣物' },
  { id: 'dash-econ-pop-hybrid', index: '06', label: '人口与混合图' },
  { id: 'dash-econ-physical', index: '07', label: '多圈农田与林线' },
] as const;

function jumpToEconomyAnchor(id: string): void {
  const section = document.getElementById(id);
  if (!section) return;
  const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  section.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  const heading = document.getElementById(`${id}-title`) ?? section.querySelector<HTMLElement>('h2, h3');
  if (heading) {
    if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
    heading.focus({ preventScroll: true });
  }
}

function useLazySlice<T>(loader: () => Promise<T>) {
  const [state, setState] = useState<{ data: T | null; pending: boolean; error: boolean }>({ data: null, pending: true, error: false });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    void loader().then(
      (data) => { if (live) setState({ data, pending: false, error: false }); },
      (error: unknown) => {
        if (!live) return;
        handleDynamicImportError(error, () => { if (live) setState({ data: null, pending: false, error: true }); }, { manual: attempt > 0, shouldProceed: () => live });
      },
    );
    return () => { live = false; };
  }, [attempt, loader]);
  const retry = () => { setState({ data: null, pending: true, error: false }); setAttempt((v) => v + 1); };
  return { ...state, retry };
}

const loadConstructionMod = (): Promise<ConstructionModule> => import('../../../domain/dashboardEconomyConstruction');
const loadRelicData = (): Promise<RelicIncomeData> =>
  import('../../../data/relicIncome').then((mod) => {
    if (validRelicIncomeData(mod.RELIC_INCOME_RAW)) return mod.RELIC_INCOME_RAW;
    throw new Error('invalid relic data');
  });

export default function EconomyView({ search, onViewParamsChange }: DashboardViewProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const focusSection = readDashboardFocusSection(location.state);
  const params = new URLSearchParams(search);
  const ageParam = params.get('age');
  const discountAge = ageParam === '2' || ageParam === '3' || ageParam === '4' ? (Number(ageParam) as 2 | 3 | 4) : 'all';
  const discountMetric = params.get('cost') === 'single' ? 'single' : 'total';
  const payoffTech = Number(params.get('tech') ?? '202');
  const payoffOrder = params.get('order') === 'slow' ? 'slow' : 'fast';
  const productionModes = {
    knight: params.get('knight') === 'villagers' ? 'villagers' : 'speed',
    xbow: params.get('xbow') === 'villagers' ? 'villagers' : 'speed',
    pike: params.get('pike') === 'villagers' ? 'villagers' : 'speed',
    scout: params.get('scout') === 'villagers' ? 'villagers' : 'speed',
  } as const;
  const resParam = params.get('res');
  const popResource: GatherRes = resParam === 'Food' || resParam === 'Gold' || resParam === 'Stone' ? resParam : 'Wood';
  const farmsRaw = params.get('farms');
  const farmScale: FarmScale = farmsRaw === '12' || farmsRaw === '24' || farmsRaw === '48' ? (Number(farmsRaw) as FarmScale) : 36;
  const withHandcart = params.get('hc') === '1';

  const coreTrees = useCoreTrees();
  const core = coreTrees.core.data;
  const trees = coreTrees.trees.data;
  const construction = useLazySlice(loadConstructionMod);
  const relic = useLazySlice(loadRelicData);

  const ctx = useMemo(() => (core && trees ? { core, trees } : null), [core, trees]);
  const constructionResults = useMemo(
    () => (ctx && construction.data ? CONSTRUCTION_BENCHMARKS.map((b) => construction.data!.computeConstructionBenchmark(ctx, b)) : null),
    [ctx, construction.data],
  );
  const donjon = useMemo(() => (ctx && construction.data ? construction.data.computeSicilianDonjon(ctx) : null), [ctx, construction.data]);

  useEffect(() => {
    if (focusSection !== 'dash-econ-a2' || !core || !trees) return;
    const target = document.getElementById('dash-econ-a2');
    if (!target) return;
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    navigate({ pathname: '/dashboard', search: location.search }, { replace: true, state: null });
  }, [focusSection, core, trees, navigate, location.search]);

  if (coreTrees.core.error || coreTrees.trees.error) {
    return (
      <SliceStateGuard
        status="error"
        label="经济与爆兵"
        errorTitle="数据加载失败"
        errorMessage="经济或施工数据未能加载，暂时不显示残缺榜单。请检查网络后重试，或切回其他专题。"
        onRetry={() => { if (coreTrees.core.error) coreTrees.core.retry(); if (coreTrees.trees.error) coreTrees.trees.retry(); }}
      />
    );
  }
  if (coreTrees.core.pending || coreTrees.trees.pending || !ctx) {
    return <SliceStateGuard status="loading" label="经济与爆兵" />;
  }

  return (
    <div className="econ-view">
      <div className="econ-anchor-nav-wrap">
        <AnchorJumpNav items={ECON_ANCHORS} ariaLabel="经济与爆兵板块快跳" onJump={jumpToEconomyAnchor} />
      </div>
      <EconomyUnitsSection
        ctx={ctx}
        age={discountAge}
        metric={discountMetric}
        onFilterChange={(age, metric) => onViewParamsChange({ age: age === 'all' ? undefined : String(age), cost: metric === 'total' ? undefined : metric })}
      />
      <EconomyPayoffSection
        ctx={ctx}
        target={payoffTech}
        direction={payoffOrder}
        onFilterChange={(tech, order) => onViewParamsChange({ tech: tech === 202 ? undefined : String(tech), order: order === 'fast' ? undefined : order })}
      />
      <EconomyProductionSection
        ctx={ctx}
        modes={productionModes}
        onModeChange={(key, mode) => onViewParamsChange({ [key]: mode === 'speed' ? undefined : mode })}
      />
      <EconomyConstructionSection
        ctx={ctx}
        constructionResults={constructionResults}
        donjon={donjon}
        constructionPending={construction.pending}
        constructionError={construction.error}
        onRetryConstruction={construction.retry}
      />
      <EconomyRelicSection ctx={ctx} data={relic.data} pending={relic.pending} error={relic.error} onRetry={relic.retry} />
      <EconomyPopHybridSection ctx={ctx} resource={popResource} onResourceChange={(resource) => onViewParamsChange({ res: resource === 'Wood' ? undefined : resource })} />
      <EconomyPhysicalSection
        ctx={ctx}
        farmCount={farmScale}
        withHandcart={withHandcart}
        onFilterChange={({ farmCount: nextFarms, withHandcart: nextHc }) =>
          onViewParamsChange({
            ...(nextFarms !== undefined ? { farms: nextFarms === 36 ? undefined : String(nextFarms) } : {}),
            ...(nextHc !== undefined ? { hc: nextHc ? '1' : undefined } : {}),
          })
        }
      />
    </div>
  );
}
