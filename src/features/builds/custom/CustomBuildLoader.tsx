import { Component, useEffect, useState, type ReactNode } from 'react';
import { loadCore, loadTrees, type Core } from '../../../data';
import type { Trees } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import { handleDynamicImportError } from '../../../shared/utils/chunkRecoveryBrowser';

type PlannerModule = typeof import('./CustomBuildPlanner');
type Loaded = { core: Core; trees: Trees; mod: PlannerModule };

class PlannerBoundary extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onError();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** 自定义规划器冷载边界：只有进入 custom 模式才并行下载目录、科技树与规划器分包。 */
export default function CustomBuildLoader() {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    Promise.all([loadCore(), loadTrees(), import('./CustomBuildPlanner')])
      .then(([core, trees, mod]) => {
        if (live) setLoaded({ core, trees, mod });
      })
      .catch((error: unknown) => {
        if (!live) return;
        handleDynamicImportError(error, () => live && setFailed(true), { manual: attempt > 0, shouldProceed: () => live });
      });
    return () => {
      live = false;
    };
  }, [attempt]);

  const retry = () => {
    setFailed(false);
    setLoaded(null);
    setAttempt((n) => n + 1);
  };

  if (failed)
    return (
      <div className="cbo-load-error" role="alert">
        <Icon name="triangle-alert" />
        <span>自定义开局规划器加载失败，请检查网络后重试。</span>
        <button type="button" onClick={retry}>
          重试
        </button>
      </div>
    );
  if (!loaded)
    return (
      <p className="note" role="status">
        正在加载自定义目标规划器…
      </p>
    );
  const Planner = loaded.mod.default;
  return (
    <PlannerBoundary key={attempt} onError={() => setFailed(true)}>
      <Planner core={loaded.core} trees={loaded.trees} />
    </PlannerBoundary>
  );
}
