import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { civByEn, civs } from '../../../data';
import type { RequirementCondition } from '../../../domain/civRequirements';
import type { Civ } from '../../../domain/types';
import { img } from '../../../shared/ui/art';
import { markReturnHistoryEntry } from '../../../shared/utils/returnHistoryEntry';
import { GlobeLoadingCard } from '../components/GlobeLoadingCard';
import { browseDetailPath, type BrowseFilters } from '../logic/browse';
import {
  captureCivBrowseReturnSnapshot,
  consumeStoredCivBrowseReturnSnapshot,
  findCivBrowseReturnById,
  isCivFrontVisibleFromPose,
  makeCivBrowseRestoreState,
  readCivBrowseReturnSnapshots,
  type CivBrowseRestoreRequest,
} from '../logic/browseReturnSnapshot';
import { buildGlobeCivItems, CIV_GEOGRAPHY, DEFAULT_GLOBE_POSE, GLOBE_REGIONS } from './geoData';
import { GlobeMarkersLayer, GlobeOverlays, GlobeStatusSummary } from './GlobeOverlays';
import { CLUSTER_ALTITUDE_THRESHOLD, computeGlobeMarkers } from './layout';
import { findMatchingRegion, focusPoseForCard } from './math';
import { detectWebGLSupport, mountGlobeScene } from './scene';
import type { CameraPose, ClusterPinLayout, GeoRegion, GlobeMarkerLayout, GlobeSceneHandle, SinglePinLayout } from './types';
import './civ-globe.css';

interface CivGlobeViewProps {
  loading: boolean;
  blocked: boolean;
  matchedCivs: readonly Civ[];
  active: boolean;
  filters: BrowseFilters;
  conditions: readonly RequirementCondition[];
  filterPanelOpen: boolean;
  resetNonce: number;
  freshEntryKey?: string;
  restoreRequest?: CivBrowseRestoreRequest | null;
  onReset: () => void;
  onSwitchToList: () => void;
}

interface PendingFlyIntent {
  pose: CameraPose;
  regionId: string | null;
  instant?: boolean;
}

const ALL_GLOBE_ITEMS = buildGlobeCivItems(civs);

function readInitialReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function markerSignature(markers: readonly GlobeMarkerLayout[]): string {
  return markers
    .map((m) => (m.kind === 'pin' ? `p:${m.id}:${m.matched ? 1 : 0}:${m.selected ? 1 : 0}:${m.leader ? 1 : 0}` : `c:${m.id}:${m.matchedCount}/${m.totalCount}`))
    .join('|');
}

export default function CivGlobeView({
  loading,
  blocked,
  matchedCivs,
  active,
  filters,
  conditions,
  filterPanelOpen,
  resetNonce,
  freshEntryKey,
  restoreRequest,
  onReset,
  onSwitchToList,
}: CivGlobeViewProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const initialWebglSupported = useMemo(() => detectWebGLSupport(), []);
  const [webglFailed, setWebglFailed] = useState<boolean>(() => !initialWebglSupported);
  const [sceneBooting, setSceneBooting] = useState<boolean>(() => initialWebglSupported);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => readInitialReducedMotion());
  const [autoRotate, setAutoRotate] = useState<boolean>(() => !readInitialReducedMotion());
  const [retryNonce, setRetryNonce] = useState(0);
  const [sceneReadyNonce, setSceneReadyNonce] = useState(0);
  const [selected, setSelected] = useState<{ en: string; resetNonce: number } | null>(null);
  const [hovered, setHovered] = useState<{ en: string; x: number; y: number } | null>(null);
  const [activeRegionId, setActiveRegionId] = useState<string | null>(null);
  const [isNearZoom, setIsNearZoom] = useState(false);
  const [stageWidth, setStageWidth] = useState(1200);
  const [markers, setMarkers] = useState<GlobeMarkerLayout[]>([]);

  const stageRef = useRef<HTMLDivElement>(null);
  const canvasHostRef = useRef<HTMLDivElement>(null);
  const cardCloseRef = useRef<HTMLButtonElement>(null);
  const sceneRef = useRef<GlobeSceneHandle | null>(null);
  const pinElsRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const lineElsRef = useRef<Map<string, SVGLineElement>>(new Map());
  const dotElsRef = useRef<Map<string, SVGCircleElement>>(new Map());
  const liveMarkersRef = useRef<Map<string, GlobeMarkerLayout>>(new Map());
  const lastSigRef = useRef('');
  const lastRegionRef = useRef<string | null>(null);
  const lastNearRef = useRef(false);
  const lastStageWRef = useRef(1200);
  const lastUniqueFocusedRef = useRef<string | null>(null);
  const reducedMotionRef = useRef(reducedMotion);
  const autoRotateRef = useRef(autoRotate);
  const pendingFlyRef = useRef<PendingFlyIntent | null>(null);
  const pendingZoomDeltaRef = useRef(0);

  const matchedSet = useMemo(() => new Set(matchedCivs.map((c) => c.en)), [matchedCivs]);
  const activeSelectedEn = selected && selected.resetNonce === resetNonce ? selected.en : null;
  const visibleSelectedEn = activeSelectedEn && !(active && !loading && !blocked && !matchedSet.has(activeSelectedEn)) ? activeSelectedEn : null;
  const filterStateRef = useRef({ matchedSet, active, selectedEn: visibleSelectedEn, blocked, loading });

  useEffect(() => {
    filterStateRef.current = { matchedSet, active, selectedEn: visibleSelectedEn, blocked, loading };
  }, [matchedSet, active, visibleSelectedEn, blocked, loading]);

  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
    sceneRef.current?.setReducedMotion(reducedMotion);
  }, [reducedMotion]);

  useEffect(() => {
    autoRotateRef.current = autoRotate;
  }, [autoRotate]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (event: MediaQueryListEvent) => {
      setReducedMotion(event.matches);
      if (event.matches) {
        autoRotateRef.current = false;
        setAutoRotate(false);
      }
    };
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (webglFailed) return;
    const host = canvasHostRef.current;
    if (!host) return;
    let cancelled = false;
    let handle: GlobeSceneHandle | null = null;

    const textureUrls = {
      day: img('globe/earth-day.webp'),
      dayHighRes: img('globe/earth-day-4k.webp'),
      bump: img('globe/earth-bump.webp'),
      specular: img('globe/earth-specular.webp'),
      clouds: img('globe/earth-clouds.webp'),
    };

    mountGlobeScene(host, {
      initialPose: DEFAULT_GLOBE_POSE,
      reducedMotion: reducedMotionRef.current,
      getInitialAutoRotate: () => autoRotateRef.current,
      textureUrls,
      callbacks: {
        onFrame(pose, project, stage, motion) {
          if (cancelled) return;
          const fs = filterStateRef.current;
          const nextMarkers = fs.blocked ? [] : computeGlobeMarkers(ALL_GLOBE_ITEMS, pose, stage, fs.matchedSet, fs.active, fs.selectedEn, project);
          const liveMap = liveMarkersRef.current;
          liveMap.clear();
          for (const marker of nextMarkers) {
            liveMap.set(marker.id, marker);
            const btn = pinElsRef.current.get(marker.id);
            if (btn) btn.style.transform = `translate3d(${marker.x.toFixed(1)}px, ${marker.y.toFixed(1)}px, 0)`;
            if (marker.kind === 'pin' && marker.leader) {
              const line = lineElsRef.current.get(marker.id);
              if (line) {
                line.setAttribute('x1', marker.anchorX.toFixed(1));
                line.setAttribute('y1', marker.anchorY.toFixed(1));
                line.setAttribute('x2', marker.x.toFixed(1));
                line.setAttribute('y2', marker.y.toFixed(1));
              }
              const dot = dotElsRef.current.get(marker.id);
              if (dot) {
                dot.setAttribute('cx', marker.anchorX.toFixed(1));
                dot.setAttribute('cy', marker.anchorY.toFixed(1));
              }
            }
          }

          const sig = markerSignature(nextMarkers);
          if (sig !== lastSigRef.current) {
            lastSigRef.current = sig;
            setMarkers(nextMarkers);
          }

          if (!motion.flying && !pendingFlyRef.current) {
            const nextRegionId = findMatchingRegion(pose, GLOBE_REGIONS)?.id ?? null;
            if (nextRegionId !== lastRegionRef.current) {
              lastRegionRef.current = nextRegionId;
              setActiveRegionId(nextRegionId);
            }
          }

          const nextNear = pose.altitude <= CLUSTER_ALTITUDE_THRESHOLD;
          if (nextNear !== lastNearRef.current) {
            lastNearRef.current = nextNear;
            setIsNearZoom(nextNear);
          }

          if (Math.abs(stage.width - lastStageWRef.current) >= 4) {
            lastStageWRef.current = stage.width;
            setStageWidth(stage.width);
          }
        },
        onUserInteract() {
          if (!cancelled) {
            autoRotateRef.current = false;
            setAutoRotate(false);
          }
        },
        onContextLost() {
          if (cancelled) return;
          setSceneBooting(false);
          setWebglFailed(true);
        },
        onReady() {
          if (cancelled) return;
          setSceneBooting(false);
          setSceneReadyNonce((value) => value + 1);
        },
        onError() {
          if (cancelled) return;
          setSceneBooting(false);
          setWebglFailed(true);
        },
      },
    })
      .then((mounted) => {
        if (cancelled) {
          mounted.dispose();
          return;
        }
        handle = mounted;
        sceneRef.current = mounted;
        mounted.setAutoRotate(autoRotateRef.current);

        const pendingFly = pendingFlyRef.current;
        pendingFlyRef.current = null;
        if (pendingFly) {
          lastRegionRef.current = pendingFly.regionId;
          setActiveRegionId(pendingFly.regionId);
          mounted.flyTo(pendingFly.pose, { instant: pendingFly.instant });
        }

        const pendingZoom = pendingZoomDeltaRef.current;
        pendingZoomDeltaRef.current = 0;
        if (pendingZoom !== 0) {
          mounted.zoomBy(pendingZoom);
        }
      })
      .catch(() => {
        if (cancelled) return;
        setSceneBooting(false);
        setWebglFailed(true);
      });

    return () => {
      cancelled = true;
      sceneRef.current = null;
      handle?.dispose();
    };
  }, [webglFailed, retryNonce]);

  const uniqueHit = useMemo(() => {
    if (loading || blocked || !active || matchedCivs.length !== 1) return null;
    const only = matchedCivs[0];
    if (!only) return null;
    const geo = CIV_GEOGRAPHY.civs[only.en];
    return geo ? { civ: only, geo } : null;
  }, [loading, blocked, active, matchedCivs]);

  useEffect(() => {
    if (!uniqueHit) {
      lastUniqueFocusedRef.current = null;
      return;
    }
    const en = uniqueHit.civ.en;
    if (lastUniqueFocusedRef.current === en) return;
    const timer = window.setTimeout(() => {
      const handle = sceneRef.current;
      if (!handle || lastUniqueFocusedRef.current === en || handle.isInteracting()) return;
      lastUniqueFocusedRef.current = en;
      autoRotateRef.current = false;
      setAutoRotate(false);
      handle.setAutoRotate(false);
      handle.flyTo({ lat: uniqueHit.geo.lat, lng: uniqueHit.geo.lng, altitude: 1.32 });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [uniqueHit, sceneReadyNonce]);

  const queueOrFly = useCallback((pose: CameraPose, regionId: string | null, instant = false) => {
    const handle = sceneRef.current;
    if (handle) {
      handle.setAutoRotate(autoRotateRef.current);
      handle.flyTo(pose, { instant });
    } else {
      pendingFlyRef.current = { pose, regionId, instant };
      pendingZoomDeltaRef.current = 0;
    }
  }, []);

  const openCivDetail = useCallback(
    (en: string, event: ReactMouseEvent<HTMLAnchorElement>) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      const entry = markReturnHistoryEntry();
      const restoreState = makeCivBrowseRestoreState({ originId: entry.key, sourceView: 'globe', targetCiv: en });
      captureCivBrowseReturnSnapshot({
        id: entry.key,
        sourceKey: entry.key,
        sourceIdx: entry.idx,
        view: 'globe',
        search: location.search.replace(/^\?/u, ''),
        civ: en,
        pose: sceneRef.current?.getPose(),
      });
      navigate(browseDetailPath(en, filters, conditions, 'globe'), {
        state: restoreState,
      });
    },
    [conditions, filters, location.search, navigate],
  );

  const consumedRestoreKeysRef = useRef(new Set<string>());

  // 详情返回链/浏览器 POP 回程：先抑制唯一命中飞镜，再瞬时恢复同会话正面 pose 或降级到浮卡构图 pose。
  useEffect(() => {
    if (!restoreRequest || freshEntryKey || webglFailed || blocked || loading) return;
    if (consumedRestoreKeysRef.current.has(restoreRequest.key)) return;
    const targetCiv = restoreRequest.targetCiv;
    const geo = CIV_GEOGRAPHY.civs[targetCiv];
    const finishConsume = () => {
      consumedRestoreKeysRef.current.add(restoreRequest.key);
      if (restoreRequest.originId) consumeStoredCivBrowseReturnSnapshot(restoreRequest.originId);
    };
    if (!geo || !matchedSet.has(targetCiv)) {
      finishConsume();
      return;
    }
    if (!sceneRef.current) return;
    lastUniqueFocusedRef.current = targetCiv;
    finishConsume();
    const frame = window.requestAnimationFrame(() => {
      const snapshot = restoreRequest.snapshot ?? (restoreRequest.originId ? findCivBrowseReturnById(readCivBrowseReturnSnapshots(), restoreRequest.originId) : null);
      autoRotateRef.current = false;
      setAutoRotate(false);
      sceneRef.current?.setAutoRotate(false);
      setHovered(null);
      setSelected({ en: targetCiv, resetNonce });
      const isMobile = typeof window !== 'undefined' && window.innerWidth <= 700;
      const fallbackPose = focusPoseForCard(geo.lat, geo.lng, isMobile);
      const pose = snapshot?.pose && snapshot.poseCiv === targetCiv && isCivFrontVisibleFromPose(geo.lat, geo.lng, snapshot.pose) ? snapshot.pose : fallbackPose;
      queueOrFly(pose, null, true);
      window.setTimeout(() => cardCloseRef.current?.focus({ preventScroll: true }), 80);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [restoreRequest, freshEntryKey, webglFailed, blocked, loading, matchedSet, resetNonce, queueOrFly, sceneReadyNonce]);

  const closeCard = useCallback(() => {
    const restoreEn = visibleSelectedEn;
    setSelected(null);
    requestAnimationFrame(() => {
      if (restoreEn) {
        const pinBtn = stageRef.current?.querySelector<HTMLButtonElement>(`[data-globe-pin="${CSS.escape(restoreEn)}"]`);
        if (pinBtn) {
          pinBtn.focus({ preventScroll: true });
          return;
        }
      }
      stageRef.current?.focus({ preventScroll: true });
    });
  }, [visibleSelectedEn]);

  // 单源 Escape 分层关闭：仅在外部筛选面板关闭且探索浮卡打开时消费 Escape
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || filterPanelOpen || visibleSelectedEn === null) return;
      event.preventDefault();
      closeCard();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [filterPanelOpen, visibleSelectedEn, closeCard]);

  useEffect(() => {
    if (visibleSelectedEn) cardCloseRef.current?.focus({ preventScroll: true });
  }, [visibleSelectedEn]);

  const selectCivPin = (en: string) => {
    const geo = CIV_GEOGRAPHY.civs[en];
    setHovered(null);
    setSelected({ en, resetNonce });
    autoRotateRef.current = false;
    setAutoRotate(false);
    if (geo) {
      const isMobile = typeof window !== 'undefined' && window.innerWidth <= 700;
      queueOrFly(focusPoseForCard(geo.lat, geo.lng, isMobile), null);
    }
  };

  const selectCluster = (cluster: ClusterPinLayout) => {
    setHovered(null);
    autoRotateRef.current = false;
    setAutoRotate(false);
    const handle = sceneRef.current;
    const alt = handle ? Math.min(1.25, handle.getPose().altitude * 0.62) : 1.25;
    queueOrFly({ lat: cluster.lat, lng: cluster.lng, altitude: alt }, null);
  };

  const handleSelectRegion = (region: GeoRegion) => {
    setHovered(null);
    autoRotateRef.current = false;
    setAutoRotate(false);
    lastRegionRef.current = region.id;
    setActiveRegionId(region.id);
    queueOrFly(region.camera, region.id);
  };

  const handleResetView = useCallback(() => {
    setHovered(null);
    setSelected(null);
    lastRegionRef.current = null;
    setActiveRegionId(null);
    const nextRotate = !reducedMotion;
    autoRotateRef.current = nextRotate;
    setAutoRotate(nextRotate);
    queueOrFly(DEFAULT_GLOBE_POSE, null);
  }, [queueOrFly, reducedMotion]);

  const consumedFreshEntryKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!freshEntryKey || consumedFreshEntryKeyRef.current === freshEntryKey) return;
    consumedFreshEntryKeyRef.current = freshEntryKey;
    handleResetView();
  }, [freshEntryKey, handleResetView]);

  const handleToggleRotate = () => {
    const next = reducedMotion ? false : !autoRotate;
    autoRotateRef.current = next;
    setAutoRotate(next);
    sceneRef.current?.setAutoRotate(next);
  };

  const handleZoom = (delta: number) => {
    autoRotateRef.current = false;
    setAutoRotate(false);
    const handle = sceneRef.current;
    if (handle) {
      handle.setAutoRotate(false);
      handle.zoomBy(delta);
    } else {
      pendingZoomDeltaRef.current += delta;
    }
  };

  const handleRetryWebGL = () => {
    if (!detectWebGLSupport()) {
      setSceneBooting(false);
      setWebglFailed(true);
      return;
    }
    lastSigRef.current = '';
    setSceneBooting(true);
    setWebglFailed(false);
    setRetryNonce((value) => value + 1);
  };

  const handleMarkerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft' && event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const buttons = stageRef.current?.querySelectorAll<HTMLButtonElement>('[data-globe-marker="true"]');
    if (!buttons || buttons.length <= 1) return;
    event.preventDefault();
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1;
    buttons[(index + step + buttons.length) % buttons.length]?.focus({ preventScroll: true });
  };

  const selectedData = useMemo(() => {
    if (!visibleSelectedEn) return null;
    const civ = civByEn(visibleSelectedEn);
    const geo = CIV_GEOGRAPHY.civs[visibleSelectedEn];
    return civ && geo ? { civ, geo } : null;
  }, [visibleSelectedEn]);

  const hoveredData = useMemo(() => {
    if (!hovered) return null;
    const civ = civByEn(hovered.en);
    return civ ? { civ, x: hovered.x, y: hovered.y } : null;
  }, [hovered]);

  const pinLeaders = useMemo(() => markers.filter((m): m is SinglePinLayout => m.kind === 'pin' && m.leader), [markers]);
  const modalBlockingPins = webglFailed || blocked || (!loading && matchedCivs.length === 0);

  return (
    <>
      <GlobeStatusSummary
        regions={GLOBE_REGIONS}
        activeRegionId={activeRegionId}
        isNearZoom={isNearZoom}
        totalCivs={civs.length}
        matchedCount={matchedCivs.length}
        uniqueHit={uniqueHit}
        active={active}
        loading={loading}
        blocked={blocked}
        webglFailed={webglFailed}
        reducedMotion={reducedMotion}
        filters={filters}
        conditions={conditions}
        onOpenDetail={openCivDetail}
      />
      <div
        ref={stageRef}
      className={`civ-globe-stage${modalBlockingPins ? ' is-dimmed' : ''}`}
      data-testid="civ-globe-stage"
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
      data-near-zoom={isNearZoom ? 'true' : 'false'}
      tabIndex={-1}
    >
      <div ref={canvasHostRef} className="civ-globe-canvas-host" />

      {sceneBooting && !webglFailed && (
        <div className="civ-globe-boot-layer">
          <GlobeLoadingCard embedded onSwitchToList={onSwitchToList} />
        </div>
      )}

      {!modalBlockingPins && (
        <GlobeMarkersLayer
          markers={markers}
          pinLeaders={pinLeaders}
          active={active}
          isNearZoom={isNearZoom}
          pinElsRef={pinElsRef}
          lineElsRef={lineElsRef}
          dotElsRef={dotElsRef}
          liveMarkersRef={liveMarkersRef}
          onHoverPause={(paused) => sceneRef.current?.setHoverPaused(paused)}
          onHoverPin={setHovered}
          onLeavePin={(en) => setHovered((prev) => (prev?.en === en ? null : prev))}
          onMarkerKeyDown={handleMarkerKeyDown}
          onSelectPin={selectCivPin}
          onSelectCluster={selectCluster}
        />
      )}

      <GlobeOverlays
        regions={GLOBE_REGIONS}
        activeRegionId={activeRegionId}
        totalCivs={civs.length}
        matchedCount={matchedCivs.length}
        loading={loading}
        blocked={blocked}
        webglFailed={webglFailed}
        reducedMotion={reducedMotion}
        autoRotate={autoRotate}
        selected={selectedData}
        hovered={hoveredData}
        stageWidth={stageWidth}
        filters={filters}
        conditions={conditions}
        cardCloseRef={cardCloseRef}
        onSelectRegion={handleSelectRegion}
        onResetView={handleResetView}
        onToggleRotate={handleToggleRotate}
        onZoomIn={() => handleZoom(-0.32)}
        onZoomOut={() => handleZoom(0.32)}
        onCloseCard={closeCard}
        onResetFilters={() => {
          setSelected(null);
          onReset();
        }}
        onSwitchToList={onSwitchToList}
        onRetryWebGL={handleRetryWebGL}
        onOpenDetail={openCivDetail}
      />
      </div>
    </>
  );
}
