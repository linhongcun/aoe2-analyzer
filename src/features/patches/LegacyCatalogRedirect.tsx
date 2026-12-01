import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { civs, coreCache, loadCore, type Core } from '../../data';
import { usePatchArchives } from '../../data/patchHistory';
import { catalogCivByRouteEn } from '../../domain/civRoute';
import { archivedTarget, historyFor } from '../../domain/patchHistory';
import type { LegacyHistoryBookmark } from '../../domain/patches';
import { resolveUnitOrForm } from '../../domain/unitForm';
import { handleDynamicImportError } from '../../shared/utils/chunkRecoveryBrowser';

function BookmarkLoadState({ error, retry }: { error: boolean; retry?: () => void }) {
  return (
    <section className="pane">
      <h1 className="page-heading">打开实体历史</h1>
      {error ? (
        <>
          <p role="alert">资料加载失败，暂时无法解析此旧书签。</p>
          <button type="button" onClick={retry}>
            重试
          </button>
        </>
      ) : (
        <p role="status">正在解析实体历史书签…</p>
      )}
    </section>
  );
}

function LegacyRetiredTechRedirect({ target }: { target: LegacyHistoryBookmark }) {
  const { archives, error, retry } = usePatchArchives();
  if (!archives) return <BookmarkLoadState error={error} retry={retry} />;
  const historyTarget = { targetType: 'tech' as const, targetId: target.id };
  const exists = Boolean(archivedTarget(archives, historyTarget)) || historyFor(archives, historyTarget).length > 0;
  return exists ? <Navigate to={`/tech/${encodeURIComponent(target.id)}?tab=history`} replace /> : <Navigate to="/" replace />;
}

function LegacyActiveCatalogRedirect({ target }: { target: LegacyHistoryBookmark }) {
  const [core, setCore] = useState<Core | null>(() => coreCache);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const retry = () => {
    setFailed(false);
    setAttempt((value) => value + 1);
  };

  useEffect(() => {
    if (core) return;
    let active = true;
    loadCore().then(
      (loaded) => {
        if (active) setCore(loaded);
      },
      (error: unknown) => {
        if (active) handleDynamicImportError(error, () => active && setFailed(true), { shouldProceed: () => active });
      },
    );
    return () => {
      active = false;
    };
  }, [attempt, core]);

  if (failed) return <BookmarkLoadState error retry={retry} />;
  if (!core) return <BookmarkLoadState error={false} />;
  if (target.type === 'civ') {
    const civ = catalogCivByRouteEn(civs, target.id);
    return civ ? <Navigate to={`/civ/${encodeURIComponent(civ.en)}?tab=history`} replace /> : <Navigate to="/" replace />;
  }
  const numericId = Number(target.id);
  const catalogId = Number.isSafeInteger(numericId) && numericId > 0 ? numericId : undefined;
  if (target.type === 'unit') {
    return resolveUnitOrForm(core.units, core.unitById, catalogId) ? (
      <Navigate to={`/unit/${target.id}?tab=history`} replace />
    ) : (
      <Navigate to="/" replace />
    );
  }
  if (target.type === 'building') {
    return catalogId && core.buildingById[catalogId] ? <Navigate to={`/building/${target.id}?tab=history`} replace /> : <Navigate to="/" replace />;
  }
  if (target.type === 'tech') {
    return catalogId && core.techById[catalogId] ? <Navigate to={`/tech/${target.id}`} replace /> : <Navigate to="/" replace />;
  }
  return <Navigate to="/" replace />;
}

export function LegacyCatalogRedirect({ target }: { target: LegacyHistoryBookmark }) {
  return target.retired ? <LegacyRetiredTechRedirect target={target} /> : <LegacyActiveCatalogRedirect target={target} />;
}
