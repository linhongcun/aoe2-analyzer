import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { validRelicIncomeData, type RelicIncomeData } from '../../../domain/relicIncome';
import { CONSTRUCTION_BENCHMARKS } from '../../../domain/dashboardEconomyTypes';
import { DashboardSliceError, readDashboardFocusSection } from '../components/DashboardPrimitives';
import { useCoreTrees } from '../../../shared/utils/useCoreTrees';
import { handleDynamicImportError } from '../../../shared/utils/chunkRecoveryBrowser';
import { Icon } from '../../../shared/ui/Icon';
import EconomyUnitsSection from './economy/EconomyUnitsSection';
import EconomyPayoffSection from './economy/EconomyPayoffSection';
import EconomyProductionSection from './economy/EconomyProductionSection';
import EconomyConstructionSection from './economy/EconomyConstructionSection';
import EconomyRelicSection from './economy/EconomyRelicSection';
import { EconomySection, Num } from './economy/economyShared';
import './economy/dashboard-economy.css';

type ConstructionModule = typeof import('../../../domain/dashboardEconomyConstruction');

function jumpTo(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function EconomyLoading() {
  return (
    <div className="econ-loading" role="status" aria-live="polite" aria-busy="true">
      <span className="dash-skeleton-bar" />
      <span className="dash-skeleton-bar short" />
      <p>正在按需加载经济、施工与圣物数据模块，请稍候…</p>
    </div>
  );
}

function EconomyFatalError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="econ-fatal" role="alert">
      <div>
        <h2><Icon name="triangle-alert" /> 数据加载失败</h2>
        <p>数据加载失败：经济或施工数据未能加载，暂时不显示残缺榜单。请检查网络后重试，或切回其他专题。</p>
      </div>
      <button type="button" className="btn btn-primary" onClick={onRetry}><Icon name="rotate-ccw" /> 重新加载</button>
    </div>
  );
}

export default function EconomyView() {
  const location = useLocation();
  const navigate = useNavigate();
  const focusSection = readDashboardFocusSection(location.state);
  const coreTrees = useCoreTrees();
  const core = coreTrees.core.data;
  const trees = coreTrees.trees.data;
  const corePending = coreTrees.core.pending || coreTrees.trees.pending;
  const coreError = coreTrees.core.error || coreTrees.trees.error;
  const [construction, setConstruction] = useState<{ mod: ConstructionModule | null; pending: boolean; error: boolean }>({ mod: null, pending: true, error: false });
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

  if (coreError) return <EconomyFatalError onRetry={coreTrees.retry} />;
  if (corePending || !ctx) return <EconomyLoading />;

  return (
    <div className="econ-view">
      <nav className="econ-anchor-nav" aria-label="经济与爆兵板块快跳">
        <button type="button" onClick={() => jumpTo('dash-econ-resources')}><span>01</span> 省钱与免金</button>
        <button type="button" onClick={() => jumpTo('dash-econ-payoff')}><span>02</span> 科技回本</button>
        <button type="button" onClick={() => jumpTo('dash-econ-production')}><span>03</span> 双建筑爆兵</button>
        <button type="button" onClick={() => jumpTo('dash-econ-construction')}><span>04</span> 建城与血量</button>
        <button type="button" onClick={() => jumpTo('dash-econ-relic')}><span>05</span> 圣物收益</button>
      </nav>
      <EconomyUnitsSection ctx={ctx} />
      <EconomyPayoffSection ctx={ctx} />
      <EconomyProductionSection ctx={ctx} />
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
      {relic.error ? (
        <EconomySection
          id="dash-econ-relic"
          kicker="C3 · RELIC INCOME"
          title="1v1 圣物收益与立陶宛加攻"
          desc={<>统一按存放 <Num>2 件</Num>圣物、观察 <Num>10 分钟</Num>、假设敌方未研究无神论测算；这一部分加载失败，不影响其他经济小节。</>}
        >
          <DashboardSliceError sliceLabel="1v1 圣物收益" onRetry={() => {
            setRelic((current) => ({ ...current, pending: true, error: false }));
            setRelicAttempt((value) => value + 1);
          }} />
        </EconomySection>
      ) : relic.pending || !relic.data ? (
        <EconomySection
          id="dash-econ-relic"
          kicker="C3 · RELIC INCOME"
          title="1v1 圣物收益与立陶宛加攻"
          desc={<>统一按存放 <Num>2 件</Num>圣物、观察 <Num>10 分钟</Num>、假设敌方未研究无神论测算；本切片独立按需加载。</>}
        >
          <div className="econ-loading compact" role="status" aria-live="polite" aria-busy="true">正在加载「1v1 圣物收益」数据…</div>
        </EconomySection>
      ) : (
        <EconomyRelicSection data={relic.data} />
      )}
    </div>
  );
}
