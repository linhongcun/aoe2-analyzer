/**
 * Issue 1571 / 1649：地图战术库与文明专属机制按需懒加载外壳。
 * 仅在选中含战术或专属机制的地图（如 arena / nomad）时挂载，按地图能力并行拉取所需分包，
 * 渲染加载骨架态与可重试降级态；严守 arabia 等其余 81 图 0 B、nomad 0 B map-tactics / eco 隔离。
 */
import { useEffect, useState, type ComponentType } from 'react';
import { hasMapCivMechanics, hasMapTactics } from '../../../data/mapTacticsIndex';
import type { MapTacticsCollection } from '../../../domain/mapTactics';
import { Icon } from '../../../shared/ui/Icon';
import { handleDynamicImportError } from '../../../shared/utils/chunkRecoveryBrowser';
import type { MapTacticsSectionProps } from './MapTacticsSection';

export interface MapTacticsLoaderProps {
  mapId: string;
  onBeforeSyncMapParam: () => void;
}

interface LoadedBundle {
  mapId: string;
  Section: ComponentType<MapTacticsSectionProps>;
  collection: MapTacticsCollection | null;
  MechanicsSlot: ComponentType<{ civ: string }> | null;
}

interface ShellMeta {
  readonly title: string;
  readonly subtitle: string;
  readonly showVerified: boolean;
  readonly statusLoading: string;
  readonly statusFailed: string;
  readonly retryLabel: string;
}

const DEFAULT_SHELL_META: ShellMeta = {
  title: '地图战术库',
  subtitle: '按「主流框架（宏观节奏与经济底盘）」与「奇招 / 反制技巧（挂载在框架上的针对性变招）」双层组织，支持按文明与攻防视角反查。',
  showVerified: true,
  statusLoading: '正在按需加载战术条目…',
  statusFailed: '暂未能读取战术条目',
  retryLabel: '重新加载战术库',
};

const SHELL_META: Readonly<Record<string, ShellMeta>> = {
  arena: {
    title: '竞技场战术与专属机制',
    subtitle: '按文明反查本图专属机制（不挖金直城黄金收支）与双层战术库（主流框架 / 奇招反制技巧）。',
    showVerified: true,
    statusLoading: '正在按需加载战术条目…',
    statusFailed: '暂未能读取战术条目',
    retryLabel: '重新加载战术库',
  },
  nomad: {
    title: '游牧文明专属机制',
    subtitle: '按文明查看本图专属机制与打法边界；后续将持续补充更多游牧文明战术与机制。',
    showVerified: false,
    statusLoading: '正在按需加载文明专属机制…',
    statusFailed: '暂未能读取文明专属机制',
    retryLabel: '重新加载文明机制',
  },
};

export function MapTacticsLoader({ mapId, onBeforeSyncMapParam }: MapTacticsLoaderProps) {
  const [loaded, setLoaded] = useState<LoadedBundle | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const requestKey = `${mapId}:${attempt}`;
  const failed = failedKey === requestKey;
  const hasTactics = hasMapTactics(mapId);
  const hasMechanics = hasMapCivMechanics(mapId);

  useEffect(() => {
    let active = true;
    const tacticsPromise = hasTactics ? import('../../../data/mapTactics').then((mod) => mod.loadMapTactics(attempt > 0)) : Promise.resolve(null);
    const mechanicsPromise = mapId === 'arena' ? import('./ArenaMechanicsSlot') : mapId === 'nomad' ? import('./NomadMechanicsSlot') : Promise.resolve(null);

    Promise.all([import('./MapTacticsSection'), tacticsPromise, mechanicsPromise]).then(
      ([sectionMod, catalog, mechanicsMod]) => {
        if (!active) return;
        const collection = hasTactics ? (catalog?.maps[mapId] ?? null) : null;
        if (hasTactics && !collection) {
          setFailedKey(requestKey);
          return;
        }
        const MechanicsSlot = mechanicsMod?.default ?? null;
        if (hasMechanics && !MechanicsSlot) {
          setFailedKey(requestKey);
          return;
        }
        setFailedKey(null);
        setLoaded({ mapId, Section: sectionMod.default, collection, MechanicsSlot });
      },
      (error: unknown) => {
        if (!active) return;
        handleDynamicImportError(error, () => active && setFailedKey(requestKey), { manual: attempt > 0, shouldProceed: () => active });
      },
    );
    return () => {
      active = false;
    };
  }, [mapId, hasTactics, hasMechanics, attempt, requestKey]);

  if (loaded && loaded.mapId === mapId) {
    const { Section, collection, MechanicsSlot } = loaded;
    return <Section mapId={mapId} collection={collection} MechanicsSlot={MechanicsSlot ?? undefined} onBeforeSyncMapParam={onBeforeSyncMapParam} />;
  }

  const meta = Object.hasOwn(SHELL_META, mapId) ? SHELL_META[mapId]! : DEFAULT_SHELL_META;

  return (
    <section id="map-tactics" tabIndex={-1} className="map-tactics-shell" data-testid="map-tactics" aria-label={meta.title}>
      <div className="mt-shell-head">
        <div className="mt-shell-title">
          <h4>{meta.title}</h4>
          {meta.showVerified && (
            <span className="mt-shell-verified">
              <Icon name="check" />
              <span className="num nw">DE 188329 核验</span>
            </span>
          )}
        </div>
        <span className="mt-shell-status" role="status">
          {failed ? meta.statusFailed : meta.statusLoading}
        </span>
      </div>
      <p className="mt-shell-subtitle">{meta.subtitle}</p>

      {failed ? (
        <div className="mt-error-card" role="alert" data-testid="map-tactics-error">
          <div className="mt-error-head">
            <Icon name="triangle-alert" />
            <h5>{meta.title}加载失败</h5>
          </div>
          <p>{meta.title}加载失败，请检查网络后重试。上方地图概述、入门示例与开局参考不受影响。</p>
          <button
            type="button"
            className="mt-retry-btn"
            onClick={() => {
              setLoaded(null);
              setFailedKey(null);
              setAttempt((value) => value + 1);
            }}
          >
            <Icon name="rotate-ccw" />
            <span>{meta.retryLabel}</span>
          </button>
        </div>
      ) : (
        <div className="mt-skeleton-wrap" data-testid="map-tactics-loading" aria-busy="true">
          <div className="mt-skeleton-head">
            <Icon name="clock" />
            <span>正在按需加载{meta.title}数据…</span>
          </div>
          <div className="mt-skeleton-card" aria-hidden="true">
            <span className="mt-skel-bar is-short" />
            <span className="mt-skel-bar is-mid" />
            <span className="mt-skel-bar is-long" />
            <span className="mt-skel-bar is-mid" />
          </div>
          <div className="mt-skeleton-card" aria-hidden="true">
            <span className="mt-skel-bar is-short" />
            <span className="mt-skel-bar is-mid" />
            <span className="mt-skel-bar is-long" />
          </div>
        </div>
      )}
    </section>
  );
}
