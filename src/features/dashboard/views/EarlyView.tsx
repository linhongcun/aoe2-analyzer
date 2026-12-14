import { useEffect, useMemo, useState } from 'react';
import { useCoreTrees } from '../../../shared/utils/useCoreTrees';
import { handleDynamicImportError } from '../../../shared/utils/chunkRecoveryBrowser';
import type { EarlyKind, EarlyUnlockItem } from '../../../domain/dashboardCeilings';
import { DashboardSliceError } from '../components/DashboardPrimitives';
import type { DashboardViewProps } from '../dashboardRegistry';
import CeilingsEarlySection from './CeilingsEarlySection';
import './ceilings.css';

type EarlyModules = {
  poolModule: typeof import('../../../domain/dashboardCeilingsPool');
  earlyModule: typeof import('../../../domain/dashboardCeilingsEarly');
};

function EarlyLoading() {
  return (
    <div className="dash-skeleton ceil-skeleton" role="status" aria-live="polite" aria-busy="true">
      <span className="dash-skeleton-bar" />
      <span className="dash-skeleton-bar short" />
      <p>正在读取提前解锁数据…</p>
    </div>
  );
}

export default function EarlyView({ search, onViewParamsChange }: DashboardViewProps) {
  const params = new URLSearchParams(search);
  const ageParam = params.get('age');
  const kindParam = params.get('kind');
  const ageFilter = ageParam === '1' || ageParam === '2' || ageParam === '3' ? (Number(ageParam) as 1 | 2 | 3) : 'all';
  const kindFilter: 'all' | EarlyKind = kindParam === 'building' || kindParam === 'unit' || kindParam === 'tech' ? kindParam : 'all';
  const coreTrees = useCoreTrees();
  const [modules, setModules] = useState<EarlyModules | null>(null);
  const [moduleError, setModuleError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    void Promise.all([import('../../../domain/dashboardCeilingsPool'), import('../../../domain/dashboardCeilingsEarly')]).then(
      ([poolModule, earlyModule]) => {
        if (live) setModules({ poolModule, earlyModule });
      },
      (error: unknown) => {
        handleDynamicImportError(
          error,
          () => {
            if (live) setModuleError(true);
          },
          { manual: attempt > 0, shouldProceed: () => live },
        );
      },
    );
    return () => {
      live = false;
    };
  }, [attempt]);

  const core = coreTrees.core.data;
  const trees = coreTrees.trees.data;
  const earlyItems: readonly EarlyUnlockItem[] | null = useMemo(() => {
    if (!modules || !core || !trees) return null;
    const pool = modules.poolModule.getCeilingsPool(core, trees);
    return modules.earlyModule.computeEarlyUnlocks(pool);
  }, [modules, core, trees]);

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
      : moduleError
        ? {
            label: '提前解锁计算模块',
            retry: () => {
              setModuleError(false);
              setAttempt((value) => value + 1);
            },
          }
        : null;
  if (failure) return <DashboardSliceError sliceLabel={failure.label} onRetry={failure.retry} />;
  if (coreTrees.core.pending || coreTrees.trees.pending || !earlyItems) return <EarlyLoading />;
  return (
    <div className="ceil-view">
      <CeilingsEarlySection
        items={earlyItems}
        ageFilter={ageFilter}
        kindFilter={kindFilter}
        onAgeFilterChange={(next) => onViewParamsChange({ age: next === 'all' ? undefined : String(next) })}
        onKindFilterChange={(next) => onViewParamsChange({ kind: next === 'all' ? undefined : next })}
        onResetFilters={() => onViewParamsChange({ age: undefined, kind: undefined })}
      />
    </div>
  );
}
