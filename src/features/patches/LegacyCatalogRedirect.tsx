import { useEffect, useState, type ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { coreCache, loadCore, type Core } from '../../data';
import { usePatchArchives } from '../../data/patchHistory';
import { archivedTarget, historyFor } from '../../domain/patchHistory';
import type { LegacyHistoryBookmark } from '../../domain/patches';
import { resolveUnitOrForm } from '../../domain/unitForm';
import { handleDynamicImportError } from '../../shared/utils/chunkRecoveryBrowser';

function LegacyRetiredTechRedirect({ catalogId, fallback }: { catalogId: string; fallback: ReactNode }) {
  const { archives, error } = usePatchArchives();
  if (error) return <>{fallback}</>;
  if (!archives) return <p role="status">正在跳转…</p>;
  const target = { targetType: 'tech' as const, targetId: catalogId };
  const exists = Boolean(archivedTarget(archives, target)) || historyFor(archives, target).length > 0;
  return exists ? <Navigate to={`/tech/${encodeURIComponent(catalogId)}?tab=history`} replace /> : <>{fallback}</>;
}

function LegacyActiveCatalogRedirect({ target, fallback }: { target: LegacyHistoryBookmark; fallback: ReactNode }) {
  const [core, setCore] = useState<Core | null>(() => coreCache);
  const [failed, setFailed] = useState(false);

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
  }, [core]);

  if (failed) return <>{fallback}</>;
  if (!core) return <p role="status">正在跳转…</p>;
  const numericId = Number(target.id);
  if (target.type === 'unit') {
    const unit = resolveUnitOrForm(core.units, core.unitById, numericId);
    return unit ? <Navigate to={`/unit/${target.id}?tab=history`} replace /> : <>{fallback}</>;
  }
  if (target.type === 'building') {
    return core.buildingById[numericId] ? <Navigate to={`/building/${target.id}?tab=history`} replace /> : <>{fallback}</>;
  }
  if (target.type === 'tech') {
    return core.techById[numericId] ? <Navigate to={`/tech/${target.id}`} replace /> : <>{fallback}</>;
  }
  return <>{fallback}</>;
}

export function LegacyCatalogRedirect({ target, fallback }: { target: LegacyHistoryBookmark; fallback: ReactNode }) {
  return target.retired ? (
    <LegacyRetiredTechRedirect catalogId={target.id} fallback={fallback} />
  ) : (
    <LegacyActiveCatalogRedirect target={target} fallback={fallback} />
  );
}
