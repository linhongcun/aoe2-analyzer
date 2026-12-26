import { useEffect, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { loadCore, loadTrees, type Core } from '../../../data';
import { loadMapModel } from '../../../data/mapModelsLoader';
import type { DatCivLike } from '../../../domain/sandboxSnapshotLookup';
import type { Trees } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import { LazyBoundary } from '../../../shared/ui/LazyBoundary';
import { handleDynamicImportError } from '../../../shared/utils/chunkRecoveryBrowser';
import { SandboxAutoPreviewShell } from './SandboxAutoPreviewShell';
import { isSandboxAutoPreviewCancelled, readSandboxHistoryEntry } from './sandboxHistoryStore';
import { resolveInitialSandboxMapModelIdFromSearch } from './sandboxMapModelRequirement';

type PlannerModule = typeof import('./CustomBuildPlanner');
type Loaded = { core: Core; trees: Trees; mod: PlannerModule; datCivs?: Readonly<Record<string, DatCivLike>> };

/** 自由推演规划器冷载边界（延迟加载 CORE、trees、规划器与 datEffects，issue 2014 / issue 2620）。 */
export default function CustomBuildLoader({
  environment,
  expectAutoPreview = false,
  autoPreviewCancelled = false,
  onCancelAutoPreview,
}: {
  environment?: ReactNode;
  expectAutoPreview?: boolean;
  autoPreviewCancelled?: boolean;
  onCancelAutoPreview?: () => void;
}) {
  const { search, key } = useLocation();
  const initialMapModelId = resolveInitialSandboxMapModelIdFromSearch(search);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    Promise.all([
      loadCore(),
      loadTrees(),
      import('./CustomBuildPlanner'),
      import('../../../domain/datEffects'),
      initialMapModelId ? loadMapModel(initialMapModelId, '1v1') : Promise.resolve(null),
    ])
      .then(([core, trees, mod, datMod]) => {
        if (live) setLoaded({ core, trees, mod, datCivs: datMod.DAT.civs });
      })
      .catch((error: unknown) => {
        if (live) handleDynamicImportError(error, () => live && setFailed(true), { manual: attempt > 0, shouldProceed: () => live });
      });
    return () => {
      live = false;
    };
  }, [attempt, initialMapModelId]);

  const retry = () => {
    setFailed(false);
    setLoaded(null);
    setAttempt((n) => n + 1);
  };

  const isBfInitial = initialMapModelId === 'black-forest';
  if (failed)
    return (
      <div className="cbo-load-error ds-inset ds-row ds-tone-bad" role="alert" data-sandbox-replay-state="error">
        <Icon name="triangle-alert" />
        <span>{isBfInitial ? '黑森林 1v1 资料加载失败。' : '自定义开局规划器加载失败，请检查网络后重试。'}</span>
        <button type="button" onClick={retry}>
          {isBfInitial ? '重新加载' : '重试'}
        </button>
      </div>
    );
  const query = search.startsWith('?') ? search.slice(1) : search;
  const hasHistorySnap = readSandboxHistoryEntry(key, query) !== null;
  const isCancelled = autoPreviewCancelled || isSandboxAutoPreviewCancelled(key);
  if (!loaded) {
    if (expectAutoPreview && !isCancelled && !hasHistorySnap && onCancelAutoPreview) {
      return <SandboxAutoPreviewShell mode="loading" onCancelToManual={onCancelAutoPreview} />;
    }
    if (isCancelled) {
      return (
        <p className="note" role="status" data-sandbox-replay-state="loading">
          正在加载手动配置表单…
        </p>
      );
    }
    return (
      <p className="note" role="status" data-sandbox-replay-state="loading">
        {isBfInitial ? '正在加载黑森林 1v1 资料…' : '正在加载自由推演规划器…'}
      </p>
    );
  }
  const Planner = loaded.mod.default;
  return (
    <LazyBoundary key={attempt} onError={() => setFailed(true)}>
      <Planner
        core={loaded.core}
        trees={loaded.trees}
        datCivs={loaded.datCivs}
        environment={environment}
        initialAutoPreviewCancelled={isCancelled}
      />
    </LazyBoundary>
  );
}
