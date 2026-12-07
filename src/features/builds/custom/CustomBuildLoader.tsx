import { Component, useEffect, useState, type ReactNode } from 'react';
import { loadCore, loadTrees, type Core } from '../../../data';
import type { DatCivLike } from '../../../domain/sandboxSnapshotLookup';
import type { Trees } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import { handleDynamicImportError } from '../../../shared/utils/chunkRecoveryBrowser';

type PlannerModule = typeof import('./CustomBuildPlanner');
type Loaded = { core: Core; trees: Trees; mod: PlannerModule; datCivs?: Readonly<Record<string, DatCivLike>> };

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

/** 自定义规划与收藏对照冷载边界：同一分包承载两 Tab 工作区并保持跨 Tab 状态。 */
export default function CustomBuildLoader({
  activeMode = 'custom',
  onSwitchToCustom,
  onSavedCountChange,
}: {
  activeMode?: 'custom' | 'ab';
  onSwitchToCustom?: () => void;
  onSavedCountChange?: (n: number) => void;
}) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    Promise.all([loadCore(), loadTrees(), import('./CustomBuildPlanner'), import('../../../domain/datEffects')])
      .then(([core, trees, mod, datMod]) => {
        if (live) setLoaded({ core, trees, mod, datCivs: datMod.DAT.civs });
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
      <div className="cbo-load-error ds-inset ds-row ds-tone-bad" role="alert">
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
        {activeMode === 'ab' ? '正在加载沙盘 A/B 对照实验台…' : '正在加载自由推演规划器…'}
      </p>
    );
  const Planner = loaded.mod.default;
  return (
    <PlannerBoundary key={attempt} onError={() => setFailed(true)}>
      <Planner
        core={loaded.core}
        trees={loaded.trees}
        datCivs={loaded.datCivs}
        activeMode={activeMode}
        onSwitchToCustom={onSwitchToCustom}
        onSavedCountChange={onSavedCountChange}
      />
    </PlannerBoundary>
  );
}
