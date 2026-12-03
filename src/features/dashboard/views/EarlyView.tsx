import { useEffect, useMemo, useState } from 'react';
import { useCoreTrees } from '../../../shared/utils/useCoreTrees';
import { handleDynamicImportError } from '../../../shared/utils/chunkRecoveryBrowser';
import { Icon } from '../../../shared/ui/Icon';
import type { EarlyUnlockItem } from '../../../domain/dashboardCeilings';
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
      <p>正在加载「提前解锁」数据…</p>
    </div>
  );
}

function EarlyError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="dash-error ceil-error" role="alert">
      <div className="dash-error-copy">
        <h3><Icon name="triangle-alert" /> 数据加载失败</h3>
        <p>「提前解锁」数据未能加载，暂时不显示残缺榜单。请检查网络后重试，或切回其他专题。</p>
      </div>
      <div className="dash-error-actions">
        <button type="button" className="btn btn-primary" onClick={onRetry}>
          <Icon name="rotate-ccw" /> 重新加载
        </button>
      </div>
    </div>
  );
}

export default function EarlyView() {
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

  const retry = () => {
    coreTrees.retry();
    setModuleError(false);
    setAttempt((value) => value + 1);
  };
  if (coreTrees.core.error || coreTrees.trees.error || moduleError) return <EarlyError onRetry={retry} />;
  if (coreTrees.core.pending || coreTrees.trees.pending || !earlyItems) return <EarlyLoading />;
  return (
    <div className="ceil-view">
      <CeilingsEarlySection items={earlyItems} />
    </div>
  );
}
