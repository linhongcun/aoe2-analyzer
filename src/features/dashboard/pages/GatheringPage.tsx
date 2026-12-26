/** Standalone gathering & farm efficiency page (issue 2643). */
import { useMemo } from 'react';
import type { FarmScale } from '../../../domain/dashboardEconomyPhysical';
import type { GatherRes } from '../../../domain/realCost';
import { SliceStateGuard } from '../../../shared/ui/DashboardSectionShell';
import { useCoreTrees } from '../../../shared/utils/useCoreTrees';
import type { DashboardViewProps } from '../boardMeta';
import { DashboardBoardShell } from '../components/DashboardBoardShell';
import EconomyPhysicalSection from '../views/economy/EconomyPhysicalSection';
import EconomyPopHybridSection from '../views/economy/EconomyPopHybridSection';
import '../views/economy/dashboard-economy.css';

function GatheringBody({ search, subTab, onViewParamsChange }: DashboardViewProps) {
  const activeSub = subTab === 'pop-hybrid' ? 'pop-hybrid' : 'physical';
  const params = new URLSearchParams(search);
  const resParam = params.get('res');
  const popResource: GatherRes = resParam === 'Food' || resParam === 'Gold' || resParam === 'Stone' ? resParam : 'Wood';
  const farmsRaw = params.get('farms');
  const farmScale: FarmScale = farmsRaw === '12' || farmsRaw === '24' || farmsRaw === '48' ? (Number(farmsRaw) as FarmScale) : 36;
  const withHandcart = params.get('hc') === '1';

  const coreTrees = useCoreTrees();
  const core = coreTrees.core.data;
  const trees = coreTrees.trees.data;
  const ctx = useMemo(() => (core && trees ? { core, trees } : null), [core, trees]);

  if (coreTrees.core.error || coreTrees.trees.error) {
    return (
      <div className="econ-view">
        <SliceStateGuard
          status="error"
          label="采集与农田实效"
          errorTitle="数据加载失败"
          errorMessage="采集或科技树数据未能加载，暂时不显示残缺榜单。请检查网络后重试。"
          onRetry={() => { if (coreTrees.core.error) coreTrees.core.retry(); if (coreTrees.trees.error) coreTrees.trees.retry(); }}
        />
      </div>
    );
  }
  if (coreTrees.core.pending || coreTrees.trees.pending || !ctx) {
    return <div className="econ-view"><SliceStateGuard status="loading" label="采集与农田实效" /></div>;
  }

  return (
    <div className="econ-view">
      {activeSub === 'physical' && (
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
      )}
      {activeSub === 'pop-hybrid' && (
        <EconomyPopHybridSection
          ctx={ctx}
          resource={popResource}
          onResourceChange={(resource) => onViewParamsChange({ res: resource === 'Wood' ? undefined : resource })}
        />
      )}
    </div>
  );
}

export default function GatheringPage() {
  return <DashboardBoardShell slug="gathering">{(props) => <GatheringBody {...props} />}</DashboardBoardShell>;
}
