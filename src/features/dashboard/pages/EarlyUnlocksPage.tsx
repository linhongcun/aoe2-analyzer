/** Standalone early unlocks dashboard page (issue 2643). */
import { useEffect, useMemo, useState } from 'react';
import type { EarlyKind, EarlyUnlockItem } from '../../../domain/dashboardCeilings';
import { SliceStateGuard } from '../../../shared/ui/DashboardSectionShell';
import { handleDynamicImportError } from '../../../shared/utils/chunkRecoveryBrowser';
import { useCoreTrees } from '../../../shared/utils/useCoreTrees';
import type { DashboardViewProps } from '../boardMeta';
import { DashboardBoardShell } from '../components/DashboardBoardShell';
import { DashboardSliceError } from '../components/DashboardPrimitives';
import CeilingsEarlySection from '../views/CeilingsEarlySection';
import '../views/ceilings.css';

type EarlyModules = {
  poolModule: typeof import('../../../domain/dashboardCeilingsPool');
  earlyModule: typeof import('../../../domain/dashboardCeilingsEarly');
};

function EarlyUnlocksBody({ search, onViewParamsChange }: DashboardViewProps) {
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
      ([poolModule, earlyModule]) => { if (live) setModules({ poolModule, earlyModule }); },
      (error: unknown) => { handleDynamicImportError(error, () => { if (live) setModuleError(true); }, { manual: attempt > 0, shouldProceed: () => live }); },
    );
    return () => { live = false; };
  }, [attempt]);

  const core = coreTrees.core.data;
  const trees = coreTrees.trees.data;
  const earlyItems: readonly EarlyUnlockItem[] | null = useMemo(() => {
    if (!modules || !core || !trees) return null;
    return modules.earlyModule.computeEarlyUnlocks(modules.poolModule.getCeilingsPool(core, trees));
  }, [modules, core, trees]);

  const failure = coreTrees.core.error
    ? { label: '核心目录', retry: () => { coreTrees.core.retry(); if (coreTrees.trees.error) coreTrees.trees.retry(); } }
    : coreTrees.trees.error ? { label: '科技树', retry: coreTrees.trees.retry }
    : moduleError ? { label: '提前解锁计算模块', retry: () => { setModuleError(false); setAttempt((v) => v + 1); } }
    : null;
  if (failure) return <DashboardSliceError sliceLabel={failure.label} onRetry={failure.retry} />;
  if (coreTrees.core.pending || coreTrees.trees.pending || !earlyItems) return <SliceStateGuard status="loading" label="提前解锁" className="ceil-skeleton" />;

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

export default function EarlyUnlocksPage() {
  return <DashboardBoardShell slug="early-unlocks">{(props) => <EarlyUnlocksBody {...props} />}</DashboardBoardShell>;
}
