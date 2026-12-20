/** 地图目录主视图：接入 EntityCatalogPage + useEntityCatalogController，保留地图分级筛选与原地速览。 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { MAP_CATALOG as catalog } from '../../../data/mapCatalog';
import { formatMapInt } from '../../../domain/mapMetricFormat';
import type { MapMatchSize } from '../../../domain/mapModelTypes';
import { useEntityCatalogController } from '../../../shared/hooks/useEntityCatalogController';
import { EntityCatalogPage } from '../../../shared/ui/EntityCatalogPage';
import { prepareCatalogClearSearchFocus } from '../../../shared/utils/entityCatalogDom';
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
import { MapCatalogCard } from './MapCatalogCard';
import { MapCatalogToolbar, type MapRemovableChipKey } from './MapCatalogToolbar';
import { MapFilterDrawer } from './MapFilterDrawer';
import { MapMobileQuickBar } from './MapMobileQuickBar';
import { MapQuickPreview } from './MapQuickPreview';

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export function MapCatalogView() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const parsed = useMemo(() => parseMapCatalogParams(params), [params]);
  const { state, invalidParams, needsClean, canonicalSearch } = parsed;
  const hasInvalid = invalidParams.length > 0;

  useEffect(() => {
    if (needsClean) setParams(new URLSearchParams(canonicalSearch), { replace: true, state: location.state });
  }, [needsClean, canonicalSearch, location.state, setParams]);

  const counts = useMemo(() => computeCoverageCounts(catalog.maps, state), [state]);
  const entries = useMemo(() => (hasInvalid ? [] : filterAndSortMaps(catalog.maps, state)), [hasInvalid, state]);
  const [filterOpen, setFilterOpen] = useState(false);
  const [provenanceScope, setProvenanceScope] = useState<{ readonly key: string; readonly open: boolean }>({ key: '', open: false });

  const closeFilterOnTransition = useCallback(() => setFilterOpen(false), []);
  const ctrl = useEntityCatalogController({
    catalog: 'maps',
    viewStorageKey: 'maps.view',
    defaultView: 'grid',
    items: entries,
    getItemId: (e) => e.item.id,
    getItemLabel: (e) => e.item.name,
    blockedOrLoading: hasInvalid,
    canonicalShareSearch: canonicalSearch,
    gridId: 'map-list',
    itemAttr: 'data-map-card',
    nameLinkSelector: '[data-map-link]',
    previewButtonSelector: '[data-map-preview-btn]',
    suppressPreview: filterOpen,
    extraModalOpen: filterOpen,
    onViewportTransition: closeFilterOnTransition,
    onRestoreTarget: closeFilterOnTransition,
    onRestoreMissing: closeFilterOnTransition,
  });

  const activeEntry = ctrl.activeItem;
  const currentProvKey = activeEntry ? `${activeEntry.item.id}:${activeEntry.activeSize}` : '';
  const provenanceOpen = ctrl.previewOpen && provenanceScope.key === currentProvKey ? provenanceScope.open : false;

  const toolbarSlotRef = useRef<HTMLDivElement>(null);
  const filterPanelRef = useRef<HTMLDivElement>(null);
  const filterCloseRef = useRef<HTMLButtonElement>(null);
  const stickyFilterBtnRef = useRef<HTMLButtonElement | null>(null);
  const filterOpenedFromRef = useRef<'toolbar' | 'sticky'>('toolbar');
  const filterOpenSigRef = useRef('');

  const activeFilterCount = countActiveCatalogFilters(state, invalidParams.length);
  const filterSig = `${state.q}|${state.coverage}|${state.featured}|${state.group}|${state.forSize}|${state.sort}`;
  const commitState = useCallback((next: MapCatalogFilterState) => setParams(serializeMapCatalogParams(next), { replace: true }), [setParams]);
  const updateFilter = useCallback((patch: Partial<MapCatalogFilterState>) => commitState({ ...state, ...patch }), [commitState, state]);

  const handleRemoveChip = useCallback((key: MapRemovableChipKey) => {
    const patch: Partial<MapCatalogFilterState> =
      key === 'q' ? { q: '' } : key === 'coverage' ? { coverage: 'all' } : key === 'featured' ? { featured: false } : key === 'group' ? { group: 'all' } : { forSize: '' };
    updateFilter(patch);
    ctrl.scheduleFocusGuard();
  }, [updateFilter, ctrl]);

  const handleRemoveInvalid = useCallback((key: MapInvalidDimKey) => {
    setParams(removeInvalidCatalogParam(params, key), { replace: true });
    ctrl.scheduleFocusGuard();
  }, [params, setParams, ctrl]);

  const handleClearFilters = useCallback(() => {
    const refocusSearch = prepareCatalogClearSearchFocus(ctrl.searchRef, { focusRingOutset: 4 });
    commitState({ ...DEFAULT_MAP_CATALOG_STATE, sort: state.sort });
    refocusSearch();
    ctrl.setLiveNotice(`已清空筛选，显示 ${formatMapInt(catalog.maps.length)} 张地图。`);
  }, [commitState, state.sort, ctrl]);

  const openFilterDrawer = useCallback((from: 'toolbar' | 'sticky') => {
    filterOpenedFromRef.current = from;
    filterOpenSigRef.current = filterSig;
    setFilterOpen(true);
  }, [filterSig]);

  const closeFilterDrawer = () => {
    const changed = filterOpenSigRef.current !== filterSig;
    setFilterOpen(false);
    window.requestAnimationFrame(() => {
      if (changed) { window.scrollTo({ top: 0, behavior: 'auto' }); ctrl.searchRef.current?.focus(); return; }
      const trigger = filterOpenedFromRef.current === 'sticky' ? stickyFilterBtnRef.current : ctrl.toggleRef.current;
      (trigger && trigger.isConnected ? trigger : ctrl.searchRef.current)?.focus();
    });
  };
  const closeFilterDrawerRef = useRef(closeFilterDrawer);
  useEffect(() => { closeFilterDrawerRef.current = closeFilterDrawer; });

  useBrowserLayoutEffect(() => {
    if (filterOpen) filterCloseRef.current?.focus({ preventScroll: true });
  }, [filterOpen]);

  useEffect(() => {
    if (!filterOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !e.isComposing) { e.preventDefault(); closeFilterDrawerRef.current(); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [filterOpen]);

  const isBasicSizeZero = !hasInvalid && entries.length === 0 && state.coverage === 'basic' && Boolean(state.forSize);

  return (
    <EntityCatalogPage
      pageId="maps-catalog"
      paneClassName="map-guide is-list"
      rootRef={ctrl.rootRef}
      liveNotice={ctrl.liveNotice}
      hasSidePanel={ctrl.hasSidePanel}
      layoutClassName={`map-catalog-layout${ctrl.hasSidePanel ? ' has-aside' : ''}${provenanceOpen && ctrl.isDesktop ? ' has-wide-aside' : ''}`}
      resultsColClassName="map-catalog-col"
      resultsHeadingId="map-results-heading"
      resultsHeadingRef={ctrl.resultsHeadingRef}
      resultsHeadingText="地图结果"
      shell={{
        current: 'maps',
        title: '地图',
        en: 'MAPS',
        heroVariant: 'clean',
        description: '按人数查地形、资源、路线和录像样本。',
        toolbar: (
          <MapCatalogToolbar
            toolbarSlotRef={toolbarSlotRef}
            searchRef={ctrl.searchRef}
            resultsHeadingRef={ctrl.resultsHeadingRef}
            filterTriggerRef={ctrl.toggleRef}
            isDesktop={ctrl.isDesktop}
            state={state}
            counts={counts}
            matchCount={entries.length}
            totalCount={catalog.maps.length}
            view={ctrl.view}
            canonicalSearch={canonicalSearch}
            invalidParams={invalidParams}
            activeFilterCount={activeFilterCount}
            filterOpen={filterOpen}
            onUpdateFilter={updateFilter}
            onChangeView={ctrl.setView}
            onOpenFilterDrawer={() => openFilterDrawer('toolbar')}
            onRemoveChip={handleRemoveChip}
            onRemoveInvalid={handleRemoveInvalid}
            onClearFilters={handleClearFilters}
          />
        ),
      }}
      results={
        hasInvalid ? (
          <div className="map-state-box is-error" role="alert" data-testid="map-invalid-state">
            <strong>筛选条件无效</strong>
            <p>请先移除无效条件。</p>
            <div className="map-state-actions">
              {invalidParams.map((inv) => (
                <button key={inv.key} type="button" className="map-state-action" onClick={() => handleRemoveInvalid(inv.key)}>{inv.removeLabel}</button>
              ))}
            </div>
          </div>
        ) : entries.length === 0 ? (
          <div className="map-state-box" role="status" data-testid="map-empty-state">
            <strong>没有匹配的地图</strong>
            <p>{isBasicSizeZero ? '仅基础资料的地图没有分人数的物理资料。' : '换个名称或移除筛选条件再试。'}</p>
            <div className="map-state-actions">
              {state.forSize && (
                <button type="button" className="map-state-action is-secondary" onClick={() => { updateFilter({ forSize: '' }); ctrl.scheduleFocusGuard(); }}>移除人数</button>
              )}
              <button type="button" className="map-state-action" onClick={handleClearFilters}>清空筛选</button>
            </div>
          </div>
        ) : (
          <nav className={`map-catalog-grid${ctrl.view === 'compact' ? ' is-compact' : ' is-grid'}`} id="map-list" aria-label="选择地图">
            {entries.map((entry) => (
              <MapCatalogCard
                key={entry.item.id}
                entry={entry}
                view={ctrl.view}
                detailHref={buildMapDetailHref(entry.item.id, state.forSize)}
                isSelected={ctrl.selectedId === entry.item.id}
                isPreviewOpen={ctrl.previewOpen && activeEntry?.item.id === entry.item.id}
                isReturnTarget={ctrl.returnTargetId === entry.item.id}
                onSelectPreview={(id, viaKb) => { setFilterOpen(false); ctrl.openPreview(id, viaKb); }}
                onOpenDetail={(id, e) => ctrl.openDetail(id, buildMapDetailHref(id, state.forSize), e)}
              />
            ))}
          </nav>
        )
      }
      preview={
        activeEntry && ctrl.previewOpen ? (
          <MapQuickPreview
            entry={activeEntry}
            detailHref={buildMapDetailHref(activeEntry.item.id, state.forSize)}
            open={ctrl.previewOpen}
            isDesktop={ctrl.isDesktop}
            provenanceOpen={provenanceOpen}
            onProvenanceOpenChange={(nextOpen) => setProvenanceScope({ key: currentProvKey, open: nextOpen })}
            panelRef={ctrl.previewPanelRef}
            closeBtnRef={ctrl.previewCloseRef}
            onClose={() => { setProvenanceScope({ key: '', open: false }); ctrl.closePreview(); }}
            onSelectSize={(size) => { setProvenanceScope({ key: `${activeEntry.item.id}:${size}`, open: false }); updateFilter({ forSize: size }); }}
            onOpenDetail={(id, e) => ctrl.openDetail(id, buildMapDetailHref(id, state.forSize), e)}
            onBeforeToolNavigate={(id, e) => { if (!e.defaultPrevented && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) ctrl.captureReturn(id); }}
          />
        ) : null
      }
      afterLayout={
        <>
          <MapMobileQuickBar
            enabled={!ctrl.isDesktop}
            hiddenByDrawer={ctrl.narrowModalOpen}
            toolbarSlotRef={toolbarSlotRef}
            primarySearchRef={ctrl.searchRef}
            query={state.q}
            activeFilterCount={activeFilterCount}
            filterOpen={filterOpen}
            onQueryChange={(q) => updateFilter({ q })}
            onOpenFilter={() => openFilterDrawer('sticky')}
            onStickyFilterBtnNode={(node) => { stickyFilterBtnRef.current = node; }}
          />
          <MapFilterDrawer
            open={!ctrl.isDesktop && filterOpen}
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
        </>
      }
    />
  );
}
