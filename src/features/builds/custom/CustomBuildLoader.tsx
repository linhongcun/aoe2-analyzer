import { useEffect, useState } from 'react';
import { loadCore, loadTrees, type Core } from '../../../data';
import type { Trees } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';

type PlannerModule = typeof import('./CustomBuildPlanner');
type Loaded = { core: Core; trees: Trees; mod: PlannerModule };

/** 自定义规划器冷载边界：只有进入 custom 模式才并行下载目录、科技树与规划器分包。 */
export default function CustomBuildLoader() {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setFailed(false);
    Promise.all([loadCore(), loadTrees(), import('./CustomBuildPlanner')])
      .then(([core, trees, mod]) => {
        if (live) setLoaded({ core, trees, mod });
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [attempt]);
  if (failed)
    return (
      <div className="cbo-load-error" role="alert">
        <Icon name="triangle-alert" />
        <span>自定义开局规划器加载失败，请检查网络后重试。</span>
        <button type="button" onClick={() => setAttempt((n) => n + 1)}>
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
  return <Planner core={loaded.core} trees={loaded.trees} />;
}
