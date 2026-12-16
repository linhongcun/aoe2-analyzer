/** 地图目录主视图：协调筛选状态、选中与速览规则、抽屉焦点管理与同页精准回程。 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { useLocation, useNavigate, useNavigationType, useSearchParams } from 'react-router-dom';
import { MAP_CATALOG as catalog } from '../../../data/mapCatalog';
import { formatMapInt } from '../../../domain/mapMetricFormat';
import type { MapMatchSize } from '../../../domain/mapModelTypes';
import { CatalogShell } from '../../../shared/ui/CatalogShell';
import { useMediaQuery } from '../../../shared/ui/ToolShell';
import { resolveCatalogSelection, transitionCatalogViewport } from '../../../shared/utils/catalogSelection';
import { isCatalogOverlayActive } from '../../../shared/utils/entityCatalogDom';
import { markReturnHistoryEntry, readReturnHistoryEntry } from '../../../shared/utils/returnHistoryEntry';
import { useSticky } from '../../../shared/utils/sticky';
import {
  buildMapDetailHref,
  computeCoverageCounts,
  countActiveCatalogFilters,
  DEFAULT_MAP_CATALOG_STATE,
  filterAndSortMaps,
  parseMapCatalogParams,
  removeInvalidCatalogParam,
  serializeMapCatalogParams,
  type MapCatalogFilterState,
  type MapCatalogSort,
  type MapGroupKey,
  type MapInvalidDimKey,
} from '../mapCatalogParams';
import {
  captureMapReturnSnapshot,
  consumeMapReturnSnapshot,
  makeMapReturnState,
  readMapReturnSnapshots,
  refineMapCardPosition,
  resolveMapReturnRequest,
  restoreMapCardPosition,
} from '../mapCatalogReturn';
import { MapCatalogCard } from './MapCatalogCard';
import { MapCatalogToolbar, type MapRemovableChipKey } from './MapCatalogToolbar';
import { MapFilterDrawer } from './MapFilterDrawer';
import { MapMobileQuickBar } from './MapMobileQuickBar';
import { MapQuickPreview } from './MapQuickPreview';
import './map-catalog-top.css';

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;
const DESKTOP_QUERY = '(min-width: 901px)';

function getDesktopSnapshot(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
  return window.matchMedia(DESKTOP_QUERY).matches;
}

export function MapCatalogView() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const isDesktop = useMediaQuery(DESKTOP_QUERY, true);

  const parsed = useMemo(() => parseMapCatalogParams(params), [params]);
  const { state, invalidParams, needsClean, canonicalSearch } = parsed;
  const hasInvalid = invalidParams.length > 0;

  useEffect(() => {
    if (!needsClean) return;
    setParams(new URLSearchParams(canonicalSearch), { replace: true, state: location.state });
  }, [needsClean, canonicalSearch, location.state, setParams]);

  const counts = useMemo(() => computeCoverageCounts(catalog.maps, state), [state]);
  const entries = useMemo(() => (hasInvalid ? [] : filterAndSortMaps(catalog.maps, state)), [hasInvalid, state]);

  const { key: sourceKey, idx: sourceIdx } = readReturnHistoryEntry();
  const restoreRequest = useMemo(
    () =>
      resolveMapReturnRequest({
        state: location.state,
        navigationType,
        locationKey: location.key,
        locationSearch: location.search,
        sourceKey,
        sourceIdx,
        snapshots: readMapReturnSnapshots(),
      }),
    [location.key, location.search, location.state, navigationType, sourceKey, sourceIdx],
  );

  const [view, setView] = useSticky<'grid' | 'compact'>('maps.view', 'grid');
  const [selectedId, setSelectedId] = useState<string | null>(() => restoreRequest?.mapId ?? null);
  const [previewIntentOpen, setPreviewIntentOpen] = useState(() => (restoreRequest ? false : getDesktopSnapshot()));
  const [userClosed, setUserClosed] = useState(() => Boolean(restoreRequest));
  const [returnTargetId, setReturnTargetId] = useState<string | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);
  const [provenanceScope, setProvenanceScope] = useState<{ readonly key: string; readonly open: boolean }>({ key: '', open: false });
  const [observedDesktop, setObservedDesktop] = useState(isDesktop);
  const [liveStatus, setLiveStatus] = useState('');

  if (observedDesktop !== isDesktop) {
    setObservedDesktop(isDesktop);
    const next = transitionCatalogViewport(observedDesktop, isDesktop, {
      selectedId,
      previewOpen: previewIntentOpen,
      userClosed,
    });
    setFilterOpen(false);
    setSelectedId(next.selectedId);
    setPreviewIntentOpen(next.previewOpen);
    setUserClosed(next.userClosed);
  }

  const selection = resolveCatalogSelection(entries, (e) => e.item.id, {
    selectedId,
    previewOpen: previewIntentOpen,
    userClosed,
    isDesktop,
    blockedOrLoading: hasInvalid,
  });

  if (hasInvalid || entries.length === 0) {
    if (selectedId !== null) setSelectedId(null);
    if (returnTargetId !== null) setReturnTargetId(null);
    if (!isDesktop && previewIntentOpen) setPreviewIntentOpen(false);
  } else {
    if (selection.selectedId !== selectedId) setSelectedId(selection.selectedId);
    if (returnTargetId && !entries.some((e) => e.item.id === returnTargetId)) setReturnTargetId(null);
    if (!isDesktop && previewIntentOpen && !selection.selectedId) setPreviewIntentOpen(false);
  }

  const activeEntry = selection.selectedId ? (entries.find((e) => e.item.id === selection.selectedId) ?? null) : null;
  const previewOpen = !filterOpen && selection.previewOpen && activeEntry !== null;
  const currentProvKey = activeEntry ? `${activeEntry.item.id}:${activeEntry.activeSize}` : '';
  const provenanceOpen = previewOpen && provenanceScope.key === currentProvKey ? provenanceScope.open : false;
  const narrowModalOpen = !isDesktop && (filterOpen || previewOpen);

  const rootRef = useRef<HTMLElement>(null);
  const toolbarSlotRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const resultsHeadingRef = useRef<HTMLHeadingElement>(null);
  const previewPanelRef = useRef<HTMLElement>(null);
  const previewCloseRef = useRef<HTMLButtonElement>(null);
  const filterPanelRef = useRef<HTMLDivElement>(null);
  const filterCloseRef = useRef<HTMLButtonElement>(null);
  const filterTriggerRef = useRef<HTMLButtonElement>(null);
  const stickyFilterBtnRef = useRef<HTMLButtonElement | null>(null);
  const filterOpenedFromRef = useRef<'toolbar' | 'sticky'>('toolbar');
  const filterOpenSigRef = useRef('');
  const focusPreviewCloseRef = useRef(false);
  const focusFilterCloseRef = useRef(false);
  const consumedReturnKeysRef = useRef(new Set<string>());

  const activeFilterCount = countActiveCatalogFilters(state, invalidParams.length);
  const filterSig = `${state.q}|${state.coverage}|${state.featured}|${state.group}|${state.forSize}|${state.sort}`;

  const commitState = useCallback(
    (next: MapCatalogFilterState) => {
      setParams(serializeMapCatalogParams(next), { replace: true });
    },
    [setParams],
  );

  const updateFilter = useCallback(
    (patch: Partial<MapCatalogFilterState>) => {
      commitState({ ...state, ...patch });
    },
    [commitState, state],
  );

  const focusFallback = useCallback(() => {
    const root = rootRef.current;
    const candidates = [
      root?.querySelector<HTMLElement>('.map-active-bar button'),
      root?.querySelector<HTMLElement>('.map-state-action'),
      searchRef.current,
      resultsHeadingRef.current,
    ];
    for (const el of candidates) {
      if (el && el.isConnected && el.getClientRects().length > 0 && !el.hasAttribute('disabled')) {
        el.focus({ preventScroll: true });
        return;
      }
    }
  }, []);

  const scheduleFocusGuard = useCallback(() => {
    if (typeof window === 'undefined') return;
    window.requestAnimationFrame(() => {
      const active = document.activeElement;
      if (!active || active === document.body || active === document.documentElement) {
        focusFallback();
      }
    });
  }, [focusFallback]);

  const handleRemoveChip = useCallback(
    (key: MapRemovableChipKey) => {
      if (key === 'q') updateFilter({ q: '' });
      else if (key === 'coverage') updateFilter({ coverage: 'all' });
      else if (key === 'featured') updateFilter({ featured: false });
      else if (key === 'group') updateFilter({ group: 'all' });
      else if (key === 'forSize') updateFilter({ forSize: '' });
      scheduleFocusGuard();
    },
    [updateFilter, scheduleFocusGuard],
  );

  const handleRemoveInvalid = useCallback(
    (key: MapInvalidDimKey) => {
      setParams(removeInvalidCatalogParam(params, key), { replace: true });
      scheduleFocusGuard();
    },
    [params, setParams, scheduleFocusGuard],
  );

  const handleClearFilters = useCallback(() => {
    commitState({ ...DEFAULT_MAP_CATALOG_STATE, sort: state.sort });
    searchRef.current?.focus();
    setLiveStatus(`已清空筛选，显示 ${formatMapInt(catalog.maps.length)} 张地图。`);
  }, [commitState, state.sort]);

  const closePreview = useCallback(
    (restoreFocusToCard = true) => {
      const closingId = activeEntry?.item.id ?? selectedId;
      setUserClosed(true);
      setPreviewIntentOpen(false);
      setProvenanceScope({ key: '', open: false });
      if (restoreFocusToCard && closingId) {
        window.requestAnimationFrame(() => {
          const btn = rootRef.current?.querySelector<HTMLButtonElement>(`[data-map-preview-btn="${CSS.escape(closingId)}"]`);
          if (btn && btn.isConnected) btn.focus({ preventScroll: true });
          else focusFallback();
        });
      }
    },
    [activeEntry?.item.id, selectedId, focusFallback],
  );

  const openFilterDrawer = useCallback(
    (from: 'toolbar' | 'sticky') => {
      filterOpenedFromRef.current = from;
      filterOpenSigRef.current = filterSig;
      focusFilterCloseRef.current = true;
      setPreviewIntentOpen(false);
      setFilterOpen(true);
    },
    [filterSig],
  );

  const closeFilterDrawer = useCallback(() => {
    const changed = filterOpenSigRef.current !== filterSig;
    setFilterOpen(false);
    window.requestAnimationFrame(() => {
      if (changed) {
        window.scrollTo({ top: 0, behavior: 'auto' });
        searchRef.current?.focus();
      } else {
        const trigger = filterOpenedFromRef.current === 'sticky' ? stickyFilterBtnRef.current : filterTriggerRef.current;
        if (trigger && trigger.isConnected) trigger.focus({ preventScroll: true });
        else searchRef.current?.focus();
      }
    });
  }, [filterSig]);

  useEffect(() => {
    if (!narrowModalOpen) return;
    const prevOverflow = document.body.style.overflow;
    const appRoot = document.getElementById('root') as (HTMLElement & { inert: boolean }) | null;
    const prevInert = appRoot ? appRoot.inert : false;
    document.body.style.overflow = 'hidden';
    if (appRoot) appRoot.inert = true;
    return () => {
      document.body.style.overflow = prevOverflow;
      if (appRoot) appRoot.inert = prevInert;
    };
  }, [narrowModalOpen]);

  useBrowserLayoutEffect(() => {
    if (previewOpen && focusPreviewCloseRef.current) {
      focusPreviewCloseRef.current = false;
      previewCloseRef.current?.focus({ preventScroll: true });
    }
  }, [previewOpen, activeEntry?.item.id]);

  useBrowserLayoutEffect(() => {
    if (filterOpen && focusFilterCloseRef.current) {
      focusFilterCloseRef.current = false;
      filterCloseRef.current?.focus({ preventScroll: true });
    }
  }, [filterOpen]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || isCatalogOverlayActive()) return;
      if (event.key === 'Escape') {
        if (filterOpen) {
          event.preventDefault();
          closeFilterDrawer();
        } else if (previewOpen) {
          event.preventDefault();
          closePreview(true);
        }
        return;
      }
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey || narrowModalOpen) return;
      const target = event.target;
      if (!(target instanceof HTMLElement) || target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      event.preventDefault();
      searchRef.current?.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [filterOpen, previewOpen, narrowModalOpen, closeFilterDrawer, closePreview]);

  useEffect(() => {
    if (!restoreRequest || hasInvalid || consumedReturnKeysRef.current.has(restoreRequest.key)) return;
    const expectedView = restoreRequest.snapshot.listView;
    const targetId = restoreRequest.mapId;
    const finishConsume = () => {
      consumedReturnKeysRef.current.add(restoreRequest.key);
      consumeMapReturnSnapshot(restoreRequest.originId);
    };

    if (expectedView !== view) {
      const frame = window.requestAnimationFrame(() => setView(expectedView));
      return () => window.cancelAnimationFrame(frame);
    }

    if (!entries.some((e) => e.item.id === targetId)) {
      const frame = window.requestAnimationFrame(() => {
        if (consumedReturnKeysRef.current.has(restoreRequest.key)) return;
        finishConsume();
        setReturnTargetId(null);
        setFilterOpen(false);
        setPreviewIntentOpen(false);
        setUserClosed(true);
        const firstLink = rootRef.current?.querySelector<HTMLElement>('[data-map-link]');
        if (firstLink) firstLink.focus({ preventScroll: true });
        else focusFallback();
      });
      return () => window.cancelAnimationFrame(frame);
    }

    let stopped = false;
    let raf2 = 0;
    let settleTimer = 0;
    const userEvents = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
    const stopSettle = () => {
      stopped = true;
      if (raf2) window.cancelAnimationFrame(raf2);
      if (settleTimer) window.clearTimeout(settleTimer);
      for (const ev of userEvents) window.removeEventListener(ev, stopSettle);
    };

    const raf1 = window.requestAnimationFrame(() => {
      if (consumedReturnKeysRef.current.has(restoreRequest.key)) return;
      const root = rootRef.current;
      const card = root?.querySelector<HTMLElement>(`[data-map-card="${CSS.escape(targetId)}"]`) ?? null;
      const link = card?.querySelector<HTMLAnchorElement>(`[data-map-link="${CSS.escape(targetId)}"]`) ?? null;
      if (!card || !link) return;
      finishConsume();
      setFilterOpen(false);
      setSelectedId(targetId);
      setPreviewIntentOpen(false);
      setUserClosed(true);
      setReturnTargetId(targetId);
      restoreMapCardPosition(root, card, restoreRequest.snapshot, view);
      link.focus({ preventScroll: true });
      for (const ev of userEvents) window.addEventListener(ev, stopSettle, { passive: true, once: true });
      raf2 = window.requestAnimationFrame(() => {
        if (stopped || document.activeElement !== link) {
          stopSettle();
          return;
        }
        const settledCard = rootRef.current?.querySelector<HTMLElement>(`[data-map-card="${CSS.escape(targetId)}"]`) ?? null;
        if (settledCard) refineMapCardPosition(rootRef.current, settledCard, restoreRequest.snapshot, view);
        link.focus({ preventScroll: true });
        settleTimer = window.setTimeout(() => {
          if (stopped || document.activeElement !== link) {
            stopSettle();
            return;
          }
          const finalCard = rootRef.current?.querySelector<HTMLElement>(`[data-map-card="${CSS.escape(targetId)}"]`) ?? null;
          if (finalCard) refineMapCardPosition(rootRef.current, finalCard, restoreRequest.snapshot, view);
          stopSettle();
        }, 80);
      });
    });

    return () => {
      window.cancelAnimationFrame(raf1);
      stopSettle();
    };
  }, [restoreRequest, hasInvalid, view, setView, entries, focusFallback]);

  const handleSelectPreview = useCallback(
    (mapId: string, viaKeyboard: boolean) => {
      const alreadyOpenSame = previewOpen && activeEntry?.item.id === mapId;
      setFilterOpen(false);
      setSelectedId(mapId);
      setUserClosed(false);
      setPreviewIntentOpen(true);
      if (viaKeyboard || !isDesktop) {
        if (alreadyOpenSame) previewCloseRef.current?.focus({ preventScroll: true });
        else focusPreviewCloseRef.current = true;
      }
    },
    [previewOpen, activeEntry?.item.id, isDesktop],
  );

  const captureReturnFor = useCallback(
    (mapId: string): string => {
      const entry = markReturnHistoryEntry();
      const card = rootRef.current?.querySelector<HTMLElement>(`[data-map-card="${CSS.escape(mapId)}"]`);
      const cardTop = card ? card.getBoundingClientRect().top : undefined;
      captureMapReturnSnapshot({
        id: entry.key,
        sourceKey: entry.key,
        sourceIdx: entry.idx,
        search: canonicalSearch,
        mapId,
        listView: view,
        scrollY: window.scrollY,
        cardTop,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
      });
      return entry.key;
    },
    [canonicalSearch, view],
  );

  const handleOpenDetail = useCallback(
    (mapId: string, event: ReactMouseEvent<HTMLAnchorElement>) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      const originId = captureReturnFor(mapId);
      navigate(buildMapDetailHref(mapId, state.forSize), {
        state: makeMapReturnState({ originId, mapId }),
      });
    },
    [captureReturnFor, navigate, state.forSize],
  );

  const handleBeforeToolNavigate = useCallback(
    (mapId: string, event: ReactMouseEvent<HTMLAnchorElement>) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      captureReturnFor(mapId);
    },
    [captureReturnFor],
  );

  const isBasicSizeZero = !hasInvalid && entries.length === 0 && state.coverage === 'basic' && Boolean(state.forSize);

  return (
    <section ref={rootRef} className="pane map-guide is-list" data-testid="map-catalog-page">
      <CatalogShell
        current="maps"
        title="地图"
        en="MAPS"
        metricUnit=""
        metricNote={null}
        heroVariant="clean"
        description="按人数查地形、资源、路线和录像样本。"
        toolbar={
          <MapCatalogToolbar
            toolbarSlotRef={toolbarSlotRef}
            searchRef={searchRef}
            resultsHeadingRef={resultsHeadingRef}
            filterTriggerRef={filterTriggerRef}
            isDesktop={isDesktop}
            state={state}
            counts={counts}
            matchCount={entries.length}
            totalCount={catalog.maps.length}
            view={view}
            canonicalSearch={canonicalSearch}
            invalidParams={invalidParams}
            activeFilterCount={activeFilterCount}
            filterOpen={filterOpen}
            onUpdateFilter={updateFilter}
            onChangeView={setView}
            onOpenFilterDrawer={() => openFilterDrawer('toolbar')}
            onRemoveChip={handleRemoveChip}
            onRemoveInvalid={handleRemoveInvalid}
            onClearFilters={handleClearFilters}
          />
        }
      />

      <MapMobileQuickBar
        enabled={!isDesktop}
        hiddenByDrawer={narrowModalOpen}
        toolbarSlotRef={toolbarSlotRef}
        primarySearchRef={searchRef}
        query={state.q}
        activeFilterCount={activeFilterCount}
        filterOpen={filterOpen}
        onQueryChange={(nextQ) => updateFilter({ q: nextQ })}
        onOpenFilter={() => openFilterDrawer('sticky')}
        onStickyFilterBtnNode={(node) => {
          stickyFilterBtnRef.current = node;
        }}
      />

      <span className="map-sr" role="status" aria-live="polite">
        {liveStatus}
      </span>

      <div className={`map-catalog-layout${previewOpen && isDesktop ? ' has-aside' : ''}${provenanceOpen && isDesktop ? ' has-wide-aside' : ''}`}>
        <div className="map-catalog-col">
          {hasInvalid ? (
            <div className="map-state-box is-error" role="alert" data-testid="map-invalid-state">
              <strong>筛选条件无效</strong>
              <p>请先移除无效条件。</p>
              <div className="map-state-actions">
                {invalidParams.map((inv) => (
                  <button key={inv.key} type="button" className="map-state-action" onClick={() => handleRemoveInvalid(inv.key)}>
                    {inv.removeLabel}
                  </button>
                ))}
              </div>
            </div>
          ) : entries.length === 0 ? (
            <div className="map-state-box" role="status" data-testid="map-empty-state">
              <strong>没有匹配的地图</strong>
              <p>{isBasicSizeZero ? '仅基础资料的地图没有分人数的物理资料。' : '换个名称或移除筛选条件再试。'}</p>
              <div className="map-state-actions">
                {state.forSize && (
                  <button
                    type="button"
                    className="map-state-action is-secondary"
                    onClick={() => {
                      updateFilter({ forSize: '' });
                      scheduleFocusGuard();
                    }}
                  >
                    移除人数
                  </button>
                )}
                <button type="button" className="map-state-action" onClick={handleClearFilters}>
                  清空筛选
                </button>
              </div>
            </div>
          ) : (
            <nav className={`map-catalog-grid${view === 'compact' ? ' is-compact' : ' is-grid'}`} id="map-list" aria-label="选择地图">
              {entries.map((entry) => (
                <MapCatalogCard
                  key={entry.item.id}
                  entry={entry}
                  view={view}
                  detailHref={buildMapDetailHref(entry.item.id, state.forSize)}
                  isSelected={selection.selectedId === entry.item.id}
                  isPreviewOpen={previewOpen && activeEntry?.item.id === entry.item.id}
                  isReturnTarget={returnTargetId === entry.item.id}
                  onSelectPreview={handleSelectPreview}
                  onOpenDetail={handleOpenDetail}
                />
              ))}
            </nav>
          )}
        </div>

        {activeEntry && previewOpen && (
          <MapQuickPreview
            entry={activeEntry}
            detailHref={buildMapDetailHref(activeEntry.item.id, state.forSize)}
            open={previewOpen}
            isDesktop={isDesktop}
            provenanceOpen={provenanceOpen}
            onProvenanceOpenChange={(nextOpen) => setProvenanceScope({ key: currentProvKey, open: nextOpen })}
            panelRef={previewPanelRef}
            closeBtnRef={previewCloseRef}
            onClose={() => closePreview(true)}
            onSelectSize={(size) => {
              setProvenanceScope({ key: `${activeEntry.item.id}:${size}`, open: false });
              updateFilter({ forSize: size });
            }}
            onOpenDetail={handleOpenDetail}
            onBeforeToolNavigate={handleBeforeToolNavigate}
          />
        )}
      </div>

      <MapFilterDrawer
        open={!isDesktop && filterOpen}
        state={state}
        matchCount={entries.length}
        totalCount={catalog.maps.length}
        canonicalSearch={canonicalSearch}
        hasInvalidParams={hasInvalid}
        panelRef={filterPanelRef}
        closeBtnRef={filterCloseRef}
        onClose={closeFilterDrawer}
        onChangeSort={(sort: MapCatalogSort) => updateFilter({ sort })}
        onChangeGroup={(group: MapGroupKey | 'all') => updateFilter({ group })}
        onChangeForSize={(forSize: MapMatchSize | '') => updateFilter({ forSize })}
      />
    </section>
  );
}
