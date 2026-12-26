/** Standalone economy payoff, dual-production & construction benchmarks page (issue 2643). */
import { useEffect, useMemo, useState } from 'react';
import { CONSTRUCTION_BENCHMARKS } from '../../../domain/dashboardEconomyTypes';
import { SliceStateGuard } from '../../../shared/ui/DashboardSectionShell';
import { handleDynamicImportError } from '../../../shared/utils/chunkRecoveryBrowser';
import { useCoreTrees } from '../../../shared/utils/useCoreTrees';
import type { DashboardViewProps } from '../boardMeta';
import { DashboardBoardShell } from '../components/DashboardBoardShell';
import EconomyConstructionSection from '../views/economy/EconomyConstructionSection';
import EconomyPayoffSection from '../views/economy/EconomyPayoffSection';
import EconomyProductionSection from '../views/economy/EconomyProductionSection';
import '../views/economy/dashboard-economy.css';

type ConstructionModule = typeof import('../../../domain/dashboardEconomyConstruction');

function useConstructionSlice(enabled: boolean) {
  const [state, setState] = useState<{ data: ConstructionModule | null; pending: boolean; error: boolean }>({ data: null, pending: true, error: false });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled || state.data) return;
    let live = true;
    void import('../../../domain/dashboardEconomyConstruction').then(
      (data) => { if (live) setState({ data, pending: false, error: false }); },
      (error: unknown) => {
        if (!live) return;
        handleDynamicImportError(error, () => { if (live) setState({ data: null, pending: false, error: true }); }, { manual: attempt > 0, shouldProceed: () => live });
      },
    );
    return () => { live = false; };
  }, [attempt, enabled, state.data]);
  const retry = () => { setState({ data: null, pending: true, error: false }); setAttempt((v) => v + 1); };
  return { ...state, retry };
}

function EcoBenchmarksBody({ search, subTab, onViewParamsChange }: DashboardViewProps) {
  const activeSub = subTab === 'production' || subTab === 'construction' ? subTab : 'payoff';
  const params = new URLSearchParams(search);
  const payoffTech = Number(params.get('tech') ?? '202');
  const payoffOrder = params.get('order') === 'slow' ? 'slow' : 'fast';
  const productionModes = {
    knight: params.get('knight') === 'villagers' ? 'villagers' : 'speed',
    xbow: params.get('xbow') === 'villagers' ? 'villagers' : 'speed',
    pike: params.get('pike') === 'villagers' ? 'villagers' : 'speed',
    scout: params.get('scout') === 'villagers' ? 'villagers' : 'speed',
  } as const;

  const coreTrees = useCoreTrees();
  const core = coreTrees.core.data;
  const trees = coreTrees.trees.data;
  const construction = useConstructionSlice(activeSub === 'construction');
  const ctx = useMemo(() => (core && trees ? { core, trees } : null), [core, trees]);
  const constructionResults = useMemo(
    () => (ctx && construction.data ? CONSTRUCTION_BENCHMARKS.map((b) => construction.data!.computeConstructionBenchmark(ctx, b)) : null),
    [ctx, construction.data],
  );
  const donjon = useMemo(() => (ctx && construction.data ? construction.data.computeSicilianDonjon(ctx) : null), [ctx, construction.data]);

  if (coreTrees.core.error || coreTrees.trees.error) {
    return (
      <div className="econ-view">
        <SliceStateGuard
          status="error"
          label="回本与爆兵"
          errorTitle="数据加载失败"
          errorMessage="经济或施工数据未能加载，暂时不显示残缺榜单。请检查网络后重试。"
          onRetry={() => { if (coreTrees.core.error) coreTrees.core.retry(); if (coreTrees.trees.error) coreTrees.trees.retry(); }}
        />
      </div>
    );
  }
  if (coreTrees.core.pending || coreTrees.trees.pending || !ctx) {
    return <div className="econ-view"><SliceStateGuard status="loading" label="回本与爆兵" /></div>;
  }

  return (
    <div className="econ-view">
      {activeSub === 'payoff' && (
        <EconomyPayoffSection
          ctx={ctx}
          target={payoffTech}
          direction={payoffOrder}
          onFilterChange={(tech, order) => onViewParamsChange({ tech: tech === 202 ? undefined : String(tech), order: order === 'fast' ? undefined : order })}
        />
      )}
      {activeSub === 'production' && (
        <EconomyProductionSection
          ctx={ctx}
          modes={productionModes}
          onModeChange={(key, mode) => onViewParamsChange({ [key]: mode === 'speed' ? undefined : mode })}
        />
      )}
      {activeSub === 'construction' && (
        <EconomyConstructionSection
          ctx={ctx}
          constructionResults={constructionResults}
          donjon={donjon}
          constructionPending={construction.pending}
          constructionError={construction.error}
          onRetryConstruction={construction.retry}
        />
      )}
    </div>
  );
}

export default function EcoBenchmarksPage() {
  return <DashboardBoardShell slug="eco-benchmarks">{(props) => <EcoBenchmarksBody {...props} />}</DashboardBoardShell>;
}
