import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { validRelicIncomeData, type RelicIncomeData } from '../../../domain/relicIncome';
import type { GatherRes } from '../../../domain/realCost';
import { CONSTRUCTION_BENCHMARKS } from '../../../domain/dashboardEconomyTypes';
import { readDashboardFocusSection } from '../components/DashboardPrimitives';
import { useCoreTrees } from '../../../shared/utils/useCoreTrees';
import { handleDynamicImportError } from '../../../shared/utils/chunkRecoveryBrowser';
import { Icon } from '../../../shared/ui/Icon';
import EconomyUnitsSection from './economy/EconomyUnitsSection';
import EconomyPayoffSection from './economy/EconomyPayoffSection';
import EconomyProductionSection from './economy/EconomyProductionSection';
import EconomyConstructionSection from './economy/EconomyConstructionSection';
import EconomyRelicSection from './economy/EconomyRelicSection';
import EconomyPopHybridSection from './economy/EconomyPopHybridSection';
import type { DashboardViewProps } from '../dashboardRegistry';
import './economy/dashboard-economy.css';

type ConstructionModule = typeof import('../../../domain/dashboardEconomyConstruction');

function jumpTo(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}

function EconomyLoading() {
  return (
    <div className="econ-loading ds-grid" role="status" aria-live="polite" aria-busy="true">
      <span className="dash-skeleton-bar" />
      <span className="dash-skeleton-bar short" />
      <p>正在读取经济与爆兵数据…</p>
    </div>
  );
}

function EconomyFatalError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="econ-fatal ds-row-between" role="alert">
      <div>
        <h2>
          <Icon name="triangle-alert" /> 数据加载失败
        </h2>
        <p>经济或施工数据未能加载，暂时不显示残缺榜单。请检查网络后重试，或切回其他专题。</p>
      </div>
      <button type="button" className="btn btn-primary" onClick={onRetry}>
        <Icon name="rotate-ccw" /> 重新加载
      </button>
    </div>
  );
}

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
  const coreTrees = useCoreTrees();
  const core = coreTrees.core.data;
  const trees = coreTrees.trees.data;
  const corePending = coreTrees.core.pending || coreTrees.trees.pending;
  const [construction, setConstruction] = useState<{ mod: ConstructionModule | null; pending: boolean; error: boolean }>({
    mod: null,
    pending: true,
    error: false,
  });
  const [constructionAttempt, setConstructionAttempt] = useState(0);
  const [relic, setRelic] = useState<{ data: RelicIncomeData | null; pending: boolean; error: boolean }>({ data: null, pending: true, error: false });
  const [relicAttempt, setRelicAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    void import('../../../domain/dashboardEconomyConstruction').then(
      (mod) => {
        if (live) setConstruction({ mod, pending: false, error: false });
      },
      (error: unknown) => {
        if (!live) return;
        handleDynamicImportError(error, () => live && setConstruction({ mod: null, pending: false, error: true }), {
          manual: constructionAttempt > 0,
          shouldProceed: () => live,
        });
      },
    );
    return () => {
      live = false;
    };
  }, [constructionAttempt]);

  useEffect(() => {
    let live = true;
    void import('../../../data/relicIncome').then(
      (mod) => {
        if (!live) return;
        if (validRelicIncomeData(mod.RELIC_INCOME_RAW)) setRelic({ data: mod.RELIC_INCOME_RAW, pending: false, error: false });
        else setRelic({ data: null, pending: false, error: true });
      },
      (error: unknown) => {
        if (!live) return;
        handleDynamicImportError(error, () => live && setRelic({ data: null, pending: false, error: true }), {
          manual: relicAttempt > 0,
          shouldProceed: () => live,
        });
      },
    );
    return () => {
      live = false;
    };
  }, [relicAttempt]);

  const ctx = useMemo(() => (core && trees ? { core, trees } : null), [core, trees]);
  const constructionResults = useMemo(
    () => (ctx && construction.mod ? CONSTRUCTION_BENCHMARKS.map((benchmark) => construction.mod!.computeConstructionBenchmark(ctx, benchmark)) : null),
    [ctx, construction.mod],
  );
  const donjon = useMemo(() => (ctx && construction.mod ? construction.mod.computeSicilianDonjon(ctx) : null), [ctx, construction.mod]);

  useEffect(() => {
    if (focusSection !== 'dash-econ-a2') return;
    if (!coreTrees.core.data || !coreTrees.trees.data) return;
    const target = document.getElementById('dash-econ-a2');
    if (!target) return;
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    navigate({ pathname: '/dashboard', search: location.search }, { replace: true, state: null });
  }, [focusSection, coreTrees.core.data, coreTrees.trees.data, navigate, location.search]);

  const coreFailure = coreTrees.core.error || coreTrees.trees.error;
  const retryFailedCore = () => {
    if (coreTrees.core.error) coreTrees.core.retry();
    if (coreTrees.trees.error) coreTrees.trees.retry();
  };
  if (coreFailure) return <EconomyFatalError onRetry={retryFailedCore} />;
  if (corePending || !ctx) return <EconomyLoading />;

  return (
    <div className="econ-view">
      <nav className="econ-anchor-nav" aria-label="经济与爆兵板块快跳">
        <button type="button" onClick={() => jumpTo('dash-econ-resources')}>
          <span>01</span> 省钱与免金
        </button>
        <button type="button" onClick={() => jumpTo('dash-econ-payoff')}>
          <span>02</span> 科技回本
        </button>
        <button type="button" onClick={() => jumpTo('dash-econ-production')}>
          <span>03</span> 双建筑爆兵
        </button>
        <button type="button" onClick={() => jumpTo('dash-econ-construction')}>
          <span>04</span> 建城与血量
        </button>
        <button type="button" onClick={() => jumpTo('dash-econ-relic')}>
          <span>05</span> 产金与圣物
        </button>
        <button type="button" onClick={() => jumpTo('dash-econ-pop-hybrid')}>
          <span>06</span> 人口与混合图
        </button>
      </nav>
      <EconomyUnitsSection
        ctx={ctx}
        age={discountAge}
        metric={discountMetric}
        onFilterChange={(age, metric) =>
          onViewParamsChange({
            age: age === 'all' ? undefined : String(age),
            cost: metric === 'total' ? undefined : metric,
          })
        }
      />
      <EconomyPayoffSection
        ctx={ctx}
        target={payoffTech}
        direction={payoffOrder}
        onFilterChange={(tech, order) =>
          onViewParamsChange({
            tech: tech === 202 ? undefined : String(tech),
            order: order === 'fast' ? undefined : order,
          })
        }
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
        onRetryConstruction={() => {
          setConstruction((current) => ({ ...current, pending: true, error: false }));
          setConstructionAttempt((value) => value + 1);
        }}
      />
      <EconomyRelicSection
        ctx={ctx}
        data={relic.data}
        pending={relic.pending}
        error={relic.error}
        onRetry={() => {
          setRelic((current) => ({ ...current, pending: true, error: false }));
          setRelicAttempt((value) => value + 1);
        }}
      />
      <EconomyPopHybridSection
        ctx={ctx}
        resource={popResource}
        onResourceChange={(resource) => onViewParamsChange({ res: resource === 'Wood' ? undefined : resource })}
      />
    </div>
  );
}
