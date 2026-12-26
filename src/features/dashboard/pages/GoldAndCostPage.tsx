/** Standalone gold, trade mechanics & cost discount page (issue 2643). */
import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { validRelicIncomeData, type RelicIncomeData } from '../../../domain/relicIncome';
import { SliceStateGuard } from '../../../shared/ui/DashboardSectionShell';
import { handleDynamicImportError } from '../../../shared/utils/chunkRecoveryBrowser';
import { useRouteScrollContext } from '../../../shared/utils/routeScrollOwner';
import { useCoreTrees } from '../../../shared/utils/useCoreTrees';
import type { DashboardViewProps } from '../boardMeta';
import {
  DashboardBoardShell,
  hasConsumedDashboardFocus,
  markDashboardFocusConsumed,
} from '../components/DashboardBoardShell';
import { readDashboardFocusSection } from '../components/DashboardPrimitives';
import { hasDashboardReturnSnapshot } from '../components/useDashboardFocus';
import EconomyRelicSection from '../views/economy/EconomyRelicSection';
import { EconomyTradeMechanicsSection } from '../views/economy/EconomyTradeMechanicsSection';
import EconomyUnitsSection from '../views/economy/EconomyUnitsSection';
import '../views/economy/dashboard-economy.css';

function useRelicSlice(enabled: boolean) {
  const [state, setState] = useState<{ data: RelicIncomeData | null; pending: boolean; error: boolean }>({ data: null, pending: true, error: false });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled || state.data) return;
    let live = true;
    void import('../../../data/relicIncome')
      .then((mod) => {
        if (validRelicIncomeData(mod.RELIC_INCOME_RAW)) return mod.RELIC_INCOME_RAW;
        throw new Error('invalid relic data');
      })
      .then(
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

function GoldAndCostBody({ search, subTab, onViewParamsChange }: DashboardViewProps) {
  const activeSub = subTab === 'resources' ? 'resources' : 'relic';
  const location = useLocation();
  const { currentEntryId, isTrueHistoryPop, suppressAnchorOnHistoryPop } = useRouteScrollContext();
  const focusSection = readDashboardFocusSection(location.state);
  const popSuppressed = isTrueHistoryPop && (hasDashboardReturnSnapshot(currentEntryId) || suppressAnchorOnHistoryPop);

  const params = new URLSearchParams(search);
  const ageParam = params.get('age');
  const discountAge = ageParam === '2' || ageParam === '3' || ageParam === '4' ? (Number(ageParam) as 2 | 3 | 4) : 'all';
  const discountMetric = params.get('cost') === 'single' ? 'single' : 'total';

  const coreTrees = useCoreTrees();
  const core = coreTrees.core.data;
  const trees = coreTrees.trees.data;
  const relic = useRelicSlice(activeSub === 'relic');
  const ctx = useMemo(() => (core && trees ? { core, trees } : null), [core, trees]);

  // Consume state.focusSection on the original entry without replace navigation.
  useEffect(() => {
    if (popSuppressed || focusSection !== 'dash-econ-a2' || activeSub !== 'resources' || !ctx) return;
    if (hasConsumedDashboardFocus(currentEntryId)) return;
    const target = document.getElementById('dash-econ-a2');
    if (!target) return;
    markDashboardFocusConsumed(currentEntryId);
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [popSuppressed, focusSection, activeSub, ctx, currentEntryId]);

  if (coreTrees.core.error) {
    return (
      <div className="econ-view">
        <SliceStateGuard
          status="error"
          label="造价与金流"
          errorTitle="数据加载失败"
          errorMessage="核心目录未能加载，请检查网络后重试。"
          onRetry={coreTrees.core.retry}
        />
      </div>
    );
  }
  if (coreTrees.core.pending || !core) {
    return <div className="econ-view"><SliceStateGuard status="loading" label="造价与金流" /></div>;
  }

  if (activeSub === 'resources') {
    if (coreTrees.trees.error) {
      return (
        <div className="econ-view">
          <SliceStateGuard
            status="error"
            label="省钱与免金"
            errorTitle="科技树加载失败"
            errorMessage="造价折扣对比依赖科技树数据，请重试。"
            onRetry={coreTrees.trees.retry}
          />
        </div>
      );
    }
    if (coreTrees.trees.pending || !ctx) {
      return <div className="econ-view"><SliceStateGuard status="loading" label="省钱与免金" /></div>;
    }
    return (
      <div className="econ-view">
        <EconomyUnitsSection
          ctx={ctx}
          age={discountAge}
          metric={discountMetric}
          onFilterChange={(age, metric) => onViewParamsChange({ age: age === 'all' ? undefined : String(age), cost: metric === 'total' ? undefined : metric })}
        />
      </div>
    );
  }

  // Trade mechanics section sits outside trees gating so 7 fixed rows remain visible when trees fails.
  return (
    <div className="econ-view">
      <EconomyRelicSection
        ctx={ctx}
        treesPending={coreTrees.trees.pending}
        treesError={coreTrees.trees.error}
        onRetryTrees={coreTrees.trees.retry}
        data={relic.data}
        pending={relic.pending}
        error={relic.error}
        onRetry={relic.retry}
      />
      <EconomyTradeMechanicsSection
        core={core}
        trees={trees}
        treesPending={coreTrees.trees.pending}
        treesError={coreTrees.trees.error}
        onRetryTrees={coreTrees.trees.retry}
      />
    </div>
  );
}

export default function GoldAndCostPage() {
  return <DashboardBoardShell slug="gold-and-cost">{(props) => <GoldAndCostBody {...props} />}</DashboardBoardShell>;
}
