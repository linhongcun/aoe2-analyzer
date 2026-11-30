/**
 * Issue 1571 / 1649 / 1681：地图战术库与文明专属机制按需懒加载外壳。
 * 每图独立拉取自己的战术分片与机制插槽；加载壳、失败壳标题与完成态严格一致。
 */
import { useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import { useLocation } from 'react-router-dom';
import { getMapCivMechanicsCount, hasMapCivMechanics, hasMapTactics } from '../../../data/mapTacticsIndex';
import type { MapTacticsCollection } from '../../../domain/mapTactics';
import { Icon } from '../../../shared/ui/Icon';
import { handleDynamicImportError } from '../../../shared/utils/chunkRecoveryBrowser';
import { getMapTacticsPresentation } from '../mapTacticsPresentation';
import type { BeforeMapTool, WriteMapTactics } from '../useMapEntryWriter';
import type { MapTacticsSectionProps } from './MapTacticsSection';

export interface MapTacticsLoaderProps {
  mapId: string;
  mapNameZh: string;
  writeTactics: WriteMapTactics;
  beforeTool: BeforeMapTool;
  returnVisit?: MapTacticsSectionProps['returnVisit'];
  /** Section 已提交 DOM 后通知；pure-single 标题直达用它补做异步聚焦。 */
  onContentReady?: (mapId: string) => void;
}

interface LoadedBundle {
  mapId: string;
  Section: ComponentType<MapTacticsSectionProps>;
  collection: MapTacticsCollection | null;
  MechanicsSlot: ComponentType<{ civ: string }> | null;
}

function ReadySection({
  Section,
  onContentReady,
  ...sectionProps
}: MapTacticsSectionProps & { Section: ComponentType<MapTacticsSectionProps>; onContentReady?: (mapId: string) => void }) {
  const { mapId } = sectionProps;
  const { search } = useLocation();
  useEffect(() => {
    if (!onContentReady) return;
    const frame = window.requestAnimationFrame(() => onContentReady(mapId));
    return () => window.cancelAnimationFrame(frame);
  }, [mapId, onContentReady, search]);
  return <Section {...sectionProps} />;
}

function mechanicsSlotImport(mapId: string) {
  if (mapId === 'arena') return import('./ArenaMechanicsSlot');
  if (mapId === 'arabia') return import('./ArabiaMechanicsSlot');
  if (mapId === 'nomad') return import('./NomadMechanicsSlot');
  return Promise.resolve(null);
}

export function MapTacticsLoader({ mapId, mapNameZh, writeTactics, beforeTool, onContentReady, returnVisit }: MapTacticsLoaderProps) {
  const [loaded, setLoaded] = useState<LoadedBundle | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const shellRef = useRef<HTMLElement>(null);
  const retryRef = useRef<HTMLButtonElement>(null);
  const requestKey = `${mapId}:${attempt}`;
  const failed = failedKey === requestKey;
  const hasTactics = hasMapTactics(mapId);
  const hasMechanics = hasMapCivMechanics(mapId);
  const meta = useMemo(
    () =>
      getMapTacticsPresentation({
        mapId,
        mapNameZh,
        hasTactics,
        mechanicsCount: getMapCivMechanicsCount(mapId),
      }),
    [mapId, mapNameZh, hasTactics],
  );

  useEffect(() => {
    let active = true;
    const tacticsPromise = hasTactics ? import('../../../data/mapTactics').then((mod) => mod.loadMapTactics(mapId, attempt > 0)) : Promise.resolve(null);
    const mechanicsPromise = hasMechanics ? mechanicsSlotImport(mapId) : Promise.resolve(null);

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

  useEffect(() => {
    if (!failed) return;
    const shell = shellRef.current;
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || !shell) return;
    if (active === shell || shell.contains(active)) retryRef.current?.focus({ preventScroll: true });
  }, [failed]);

  if (loaded && loaded.mapId === mapId) {
    const { Section, collection, MechanicsSlot } = loaded;
    return (
      <ReadySection
        Section={Section}
        mapId={mapId}
        mapNameZh={mapNameZh}
        collection={collection}
        MechanicsSlot={MechanicsSlot ?? undefined}
        writeTactics={writeTactics}
        beforeTool={beforeTool}
        onContentReady={onContentReady}
        returnVisit={returnVisit}
      />
    );
  }

  return (
    <section ref={shellRef} id="map-tactics" tabIndex={-1} className="map-tactics-shell" data-testid="map-tactics" aria-label={meta.title}>
      <div className="mt-shell-head">
        <div className="mt-shell-title">
          <h4>{meta.title}</h4>
          {hasTactics && (
            <span className="mt-shell-verified">
              <Icon name="check" />
              <span className="num nw">DE 188329 核验</span>
            </span>
          )}
        </div>
        <span className="mt-shell-status" role="status">
          {failed ? '加载失败' : '正在加载'}
        </span>
      </div>
      <p className="mt-shell-subtitle">{meta.subtitle}</p>

      {failed ? (
        <div className="mt-error-card" role="alert" data-testid="map-tactics-error">
          <div className="mt-error-head">
            <Icon name="triangle-alert" />
            <h5>{meta.title}加载失败</h5>
          </div>
          <p>请检查网络后重试。你仍可查看上方的地图特点和开局参考。</p>
          <button
            ref={retryRef}
            type="button"
            className="mt-retry-btn"
            onClick={() => {
              if (document.activeElement === retryRef.current) shellRef.current?.focus({ preventScroll: true });
              setLoaded(null);
              setFailedKey(null);
              setAttempt((value) => value + 1);
            }}
          >
            <Icon name="rotate-ccw" />
            <span>重新加载</span>
          </button>
        </div>
      ) : (
        <div className="mt-skeleton-wrap" data-testid="map-tactics-loading" aria-busy="true">
          <div className="mt-skeleton-head">
            <Icon name="clock" />
            <span>正在加载{meta.title}…</span>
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
