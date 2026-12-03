import { useEffect, useMemo, useState } from 'react';
import { validRelicIncomeData, type RelicIncomeData } from '../../../domain/relicIncome';
import { CONSTRUCTION_BENCHMARKS } from '../../../domain/dashboardEconomyTypes';
import { DashboardSliceError } from '../components/DashboardPrimitives';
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
        <p>数据加载失败：经济科技或多人施工数据模块加载失败，请检查网络连接后重试；其他已加载的看板视图缓存不受影响。</p>
      </div>
      <button type="button" className="btn btn-primary" onClick={onRetry}><Icon name="rotate-ccw" /> 重新加载</button>
    </div>
  );
}

export default function EconomyView() {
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

  if (coreError) return <EconomyFatalError onRetry={coreTrees.retry} />;
  if (corePending || !ctx) return <EconomyLoading />;

  return (
    <div className="econ-view">
      <nav className="econ-anchor-nav" aria-label="经济杠杆板块快跳">
        <button type="button" onClick={() => jumpTo('dash-econ-resources')}><span>01</span>资源结构异类</button>
        <button type="button" onClick={() => jumpTo('dash-econ-payoff')}><span>02</span>经济回本</button>
        <button type="button" onClick={() => jumpTo('dash-econ-production')}><span>03</span>爆兵与前置施工</button>
        <button type="button" onClick={() => jumpTo('dash-econ-relic')}><span>04</span>圣物收益</button>
      </nav>
      <div className="econ-overview">
        <div><strong>3 条</strong><span>无粮兵线</span></div>
        <div><strong>4 项</strong><span>无金转化科技</span></div>
        <div><strong>7 项</strong><span>通用经济科技回本</span></div>
        <div><strong>4 组</strong><span>固定双建筑爆兵标杆</span></div>
        <div><strong>3 类</strong><span>独立施工物理量</span></div>
      </div>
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
          title="1v1 圣物金流与立陶宛攻击档"
          desc={<>统一 <Num>2 件</Num>、<Num>10 分钟</Num>、目标 <Num>100 金</Num>、无神论未生效（atheism=none）；本切片失败不影响其他经济杠杆。</>}
        >
          <DashboardSliceError sliceLabel="1v1 圣物金流" onRetry={() => {
            setRelic((current) => ({ ...current, pending: true, error: false }));
            setRelicAttempt((value) => value + 1);
          }} />
        </EconomySection>
      ) : relic.pending || !relic.data ? (
        <EconomySection
          id="dash-econ-relic"
          kicker="C3 · RELIC INCOME"
          title="1v1 圣物金流与立陶宛攻击档"
          desc={<>统一 <Num>2 件</Num>、<Num>10 分钟</Num>、目标 <Num>100 金</Num>、无神论未生效（atheism=none）；本切片独立按需加载。</>}
        >
          <div className="econ-loading compact" role="status" aria-live="polite" aria-busy="true">正在按需加载「1v1 圣物金流」数据切片…</div>
        </EconomySection>
      ) : (
        <EconomyRelicSection data={relic.data} />
      )}
    </div>
  );
}
