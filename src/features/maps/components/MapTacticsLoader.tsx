/**
 * Issue 1571：地图战术库按需懒加载外壳。
 * 仅在选中含战术库的地图（如 arena）时挂载，并行拉取 UI chunk 与 JSON 数据，
 * 渲染加载骨架态与可重试降级态；不影响 arabia 等其他地图的冷加载体积。
 */
import { useEffect, useState, type ComponentType, type RefObject } from 'react';
import type { MapTacticsCollection } from '../../../domain/mapTactics';
import { Icon } from '../../../shared/ui/Icon';
import type { MapTacticsSectionProps } from './MapTacticsSection';

export interface MapTacticsLoaderProps {
  mapId: string;
  detailPaneRef: RefObject<HTMLDivElement | null>;
  onBeforeSyncMapParam: () => void;
}

interface LoadedBundle {
  Section: ComponentType<MapTacticsSectionProps>;
  collection: MapTacticsCollection;
}

const SHELL_TITLE: Record<string, string> = {
  arena: '竞技场战术库',
};

const SHELL_SUBTITLE = '按「主流框架（宏观节奏与经济底盘）」与「奇招 / 反制技巧（挂载在框架上的针对性变招）」双层组织，支持按文明与攻防视角反查。';

export function MapTacticsLoader({ mapId, detailPaneRef, onBeforeSyncMapParam }: MapTacticsLoaderProps) {
  const [loaded, setLoaded] = useState<LoadedBundle | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const requestKey = `${mapId}:${attempt}`;
  const failed = failedKey === requestKey;

  useEffect(() => {
    let active = true;
    Promise.all([import('./MapTacticsSection'), import('../../../data/mapTactics').then((mod) => mod.loadMapTactics(attempt > 0))]).then(
      ([sectionMod, catalog]) => {
        if (!active) return;
        const collection = catalog.maps[mapId];
        if (!collection) {
          setFailedKey(requestKey);
          return;
        }
        setFailedKey(null);
        setLoaded({ Section: sectionMod.default, collection });
      },
      () => {
        if (!active) return;
        setFailedKey(requestKey);
      },
    );
    return () => {
      active = false;
    };
  }, [mapId, attempt, requestKey]);

  if (loaded && loaded.collection.mapId === mapId) {
    const { Section, collection } = loaded;
    return <Section collection={collection} detailPaneRef={detailPaneRef} onBeforeSyncMapParam={onBeforeSyncMapParam} />;
  }

  const title = SHELL_TITLE[mapId] ?? '地图战术库';

  return (
    <section className="map-tactics-shell" data-testid="map-tactics" aria-label={title}>
      <div className="mt-shell-head">
        <div className="mt-shell-title">
          <h4>{title}</h4>
          <span className="mt-shell-verified">
            <Icon name="check" />
            <span className="num nw">DE 188329 核验</span>
          </span>
        </div>
        <span className="mt-shell-status" role="status">
          {failed ? '暂未能读取战术条目' : '正在按需加载战术条目…'}
        </span>
      </div>
      <p className="mt-shell-subtitle">{SHELL_SUBTITLE}</p>

      {failed ? (
        <div className="mt-error-card" role="alert" data-testid="map-tactics-error">
          <div className="mt-error-head">
            <Icon name="triangle-alert" />
            <h5>{title}加载失败</h5>
          </div>
          <p>{title}加载失败，请检查网络后重试。上方地图概述、入门示例与开局参考不受影响。</p>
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
            <span>重新加载战术库</span>
          </button>
        </div>
      ) : (
        <div className="mt-skeleton-wrap" data-testid="map-tactics-loading" aria-busy="true">
          <div className="mt-skeleton-head">
            <Icon name="clock" />
            <span>正在按需加载{title}数据…</span>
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
