import { useCallback, useEffect, useId, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { useLocation, useNavigate, useNavigationType, useSearchParams } from 'react-router-dom';
import type { CatalogResultState } from '../../../domain/catalogResultCount';
import { CatalogShell, useCatalogFilterFold } from '../../../shared/ui/CatalogShell';
import { EntityStateBox } from '../../../shared/ui/EntityCatalogParts';
import {
  getEntityDesktopSnapshot,
  useEntityCatalogHotkeys,
  useEntityCatalogReturnRestore,
  useEntityCompactFocusGuard,
  useEntityDesktopSideBySide,
  useEntityDrawerLock,
  useEntityPanelFocus,
  useEntityStickyLayout,
} from '../../../shared/hooks/useEntityCatalog';
import { resolveCatalogSelection, transitionCatalogViewport } from '../../../shared/utils/catalogSelection';
import { findFirstVisibleEntityId, focusCatalogFallback, measureCatalogStickyBottom } from '../../../shared/utils/entityCatalogDom';
import {
  captureEntityReturnSnapshot,
  makeEntityReturnState,
  readEntityReturnSnapshots,
  resolveEntityReturnRequest,
} from '../../../shared/utils/entityCatalogReturn';
import { markReturnHistoryEntry, readReturnHistoryEntry } from '../../../shared/utils/returnHistoryEntry';
import { useSticky } from '../../../shared/utils/sticky';
import { useCoreTrees } from '../../../shared/utils/useCoreTrees';
import { buildUnitCatalog, readUnitCatalogQuery, writeUnitCatalogQuery, type UnitCatalogQuery } from '../logic/unitCatalog';
import UnitCatalogResults from './UnitCatalogResults';
import UnitCatalogToolbar from './UnitCatalogToolbar';
import UnitPreviewPanel from './UnitPreviewPanel';
import './unit-list.css';

export default function UnitList() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigationType = useNavigationType();
  const navigate = useNavigate();
  const resources = useCoreTrees();
  const core = resources.core.data;
  const trees = resources.trees.data;
  const isDesktop = useEntityDesktopSideBySide();

  const parsed = useMemo(() => readUnitCatalogQuery(params), [params]);
  const { query, invalidParams, sortInvalid, hasInvalidFilters } = parsed;
  const [view, setView] = useSticky<'grid' | 'compact'>('u.view', 'compact');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sortNotice, setSortNotice] = useState(false);
  const [liveNotice, setLiveNotice] = useState('');

  if (sortInvalid && !hasInvalidFilters && !sortNotice) {
    setSortNotice(true);
  }

  const { key: sourceKey, idx: sourceIdx } = readReturnHistoryEntry();
  const restoreRequest = useMemo(
    () =>
      resolveEntityReturnRequest({
        catalog: 'units',
        state: location.state,
        navigationType,
        locationKey: location.key,
        locationSearch: location.search,
        sourceKey,
        sourceIdx,
        snapshots: readEntityReturnSnapshots(),
      }),
    [location.key, location.search, location.state, navigationType, sourceKey, sourceIdx],
  );

  const [selectedFamilyId, setSelectedFamilyId] = useState<string | null>(() => restoreRequest?.entityId ?? null);
  const [selectedTierByFamily, setSelectedTierByFamily] = useState<Record<string, number>>(() =>
    restoreRequest?.actualUnitId ? { [restoreRequest.entityId]: restoreRequest.actualUnitId } : {},
  );
  const [previewIntentOpen, setPreviewIntentOpen] = useState<boolean>(() => (restoreRequest ? false : getEntityDesktopSnapshot()));
  const [userClosed, setUserClosed] = useState<boolean>(() => Boolean(restoreRequest));
  const [returnTarget, setReturnTarget] = useState<{ familyId: string; tierName?: string } | null>(null);
  const [observedDesktop, setObservedDesktop] = useState(isDesktop);
  const [lastKnownSelectedId, setLastKnownSelectedId] = useState<string | null>(null);

  if (observedDesktop !== isDesktop) {
    setObservedDesktop(isDesktop);
    const next = transitionCatalogViewport(observedDesktop, isDesktop, {
      selectedId: selectedFamilyId,
      previewOpen: previewIntentOpen,
      userClosed,
    });
    setSelectedFamilyId(next.selectedId);
    setPreviewIntentOpen(next.previewOpen);
    setUserClosed(next.userClosed);
  }

  useEffect(() => {
    const hasViewParam = params.has('view');
    if (!hasViewParam && !(sortInvalid && !hasInvalidFilters)) return;
    const next = new URLSearchParams(params);
    if (hasViewParam) next.delete('view');
    if (sortInvalid && !hasInvalidFilters) next.delete('sort');
    setParams(next, { replace: true, state: location.state });
  }, [params, sortInvalid, hasInvalidFilters, setParams, location.state]);

  const corePending = resources.core.pending && !core;
  const coreError = resources.core.error && !core;
  const blockedOrLoading = corePending || coreError || hasInvalidFilters;

  const catalog = useMemo(
    () => (core && !hasInvalidFilters ? buildUnitCatalog(core, query) : { total: __CATALOG_COUNTS__.units, items: [] }),
    [core, hasInvalidFilters, query],
  );

  const selection = resolveCatalogSelection(catalog.items, (item) => item.familyId, {
    selectedId: selectedFamilyId,
    previewOpen: previewIntentOpen,
    userClosed,
    isDesktop,
    blockedOrLoading,
  });

  if (blockedOrLoading || catalog.items.length === 0) {
    if (selectedFamilyId !== null) setSelectedFamilyId(null);
    if (lastKnownSelectedId !== null) setLastKnownSelectedId(null);
    if (returnTarget !== null) setReturnTarget(null);
    if (!isDesktop && previewIntentOpen) setPreviewIntentOpen(false);
  } else {
    if (selection.selectedId !== selectedFamilyId) {
      const wasTracked = selectedFamilyId !== null && selectedFamilyId === lastKnownSelectedId;
      const stillExists = selectedFamilyId !== null && catalog.items.some((item) => item.familyId === selectedFamilyId);
      if (wasTracked && !stillExists) {
        const nextEntry = catalog.items.find((item) => item.familyId === selection.selectedId);
        setLiveNotice(nextEntry ? `原选项已不在结果中，已选中${nextEntry.u.zh}。` : '原选项已不在结果中。');
      }
      setSelectedFamilyId(selection.selectedId);
    }
    if (selection.selectedId !== lastKnownSelectedId) setLastKnownSelectedId(selection.selectedId);
    if (returnTarget && !catalog.items.some((item) => item.familyId === returnTarget.familyId)) setReturnTarget(null);
    if (!isDesktop && previewIntentOpen && !selection.selectedId) setPreviewIntentOpen(false);
  }

  const activeEntry = selection.selectedId
    ? (catalog.items.find((item) => item.familyId === selection.selectedId) ?? null)
    : null;

  const preferredTierId = activeEntry ? selectedTierByFamily[activeEntry.familyId] : undefined;
  if (
    activeEntry &&
    preferredTierId !== undefined &&
    !activeEntry.matchedTiers.some((tier) => tier.unit.id === preferredTierId)
  ) {
    setSelectedTierByFamily((prev) => ({ ...prev, [activeEntry.familyId]: activeEntry.u.id }));
    setLiveNotice(`原兵阶不再符合条件，已切换为${activeEntry.u.zh}。`);
  }

  const activeUnit = activeEntry
    ? (activeEntry.matchedTiers.find((tier) => tier.unit.id === selectedTierByFamily[activeEntry.familyId])?.unit ?? activeEntry.u)
    : null;

  const previewOpen = selection.previewOpen && activeEntry !== null && activeUnit !== null;
  const narrowModalOpen = !isDesktop && previewOpen;

  const rootRef = useRef<HTMLElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const resultsHeadingRef = useRef<HTMLHeadingElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const previewPanelRef = useRef<HTMLElement>(null);
  const previewCloseRef = useRef<HTMLButtonElement>(null);
  const focusPreviewCloseRef = useRef(false);
  const panelId = useId();

  useEntityDrawerLock(narrowModalOpen);
  useEntityStickyLayout(rootRef);
  useEntityCompactFocusGuard(rootRef);

  const commitQuery = useCallback(
    (patch: Partial<UnitCatalogQuery>) => {
      setSortNotice(false);
      setParams(writeUnitCatalogQuery({ ...query, ...patch }, hasInvalidFilters ? params : undefined), { replace: true });
    },
    [query, hasInvalidFilters, params, setParams],
  );

  const scheduleFocusGuard = useCallback(() => {
    window.requestAnimationFrame(() => {
      const cur = document.activeElement;
      if (!cur || cur === document.body || cur === document.documentElement) {
        focusCatalogFallback(rootRef.current, searchRef.current, resultsHeadingRef.current);
      }
    });
  }, []);

  const removeFilter = useCallback(
    (patch: Partial<UnitCatalogQuery>) => {
      commitQuery(patch);
      scheduleFocusGuard();
    },
    [commitQuery, scheduleFocusGuard],
  );

  const removeInvalidKey = useCallback(
    (key: string) => {
      const next = new URLSearchParams(params);
      next.delete(key);
      setParams(next, { replace: true });
      scheduleFocusGuard();
    },
    [params, setParams, scheduleFocusGuard],
  );

  const reset = useCallback(() => {
    setSortNotice(false);
    setFiltersOpen(false);
    setParams(writeUnitCatalogQuery({ q: '', civ: '', role: '', age: '', type: '', dlc: '', sort: query.sort }), { replace: true });
    window.requestAnimationFrame(() => searchRef.current?.focus());
  }, [query.sort, setParams]);

  const canonicalShareSearch = useMemo(() => writeUnitCatalogQuery(query).toString(), [query]);

  const captureReturn = useCallback(
    (familyId: string, actualUnitId: number): string => {
      const entry = markReturnHistoryEntry();
      const card = rootRef.current?.querySelector<HTMLElement>(`#ugrid [data-family-id="${CSS.escape(familyId)}"]`);
      const cardTop = card ? card.getBoundingClientRect().top : undefined;
      captureEntityReturnSnapshot({
        id: entry.key,
        sourceKey: entry.key,
        sourceIdx: entry.idx,
        catalog: 'units',
        search: canonicalShareSearch,
        entityId: familyId,
        actualUnitId,
        listView: view,
        scrollY: window.scrollY,
        cardTop,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
      });
      return entry.key;
    },
    [canonicalShareSearch, view],
  );

  const handleOpenDetail = useCallback(
    (familyId: string, actualUnitId: number, to: string, event: ReactMouseEvent<HTMLAnchorElement>) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      const originId = captureReturn(familyId, actualUnitId);
      navigate(to, { state: makeEntityReturnState({ originId, catalog: 'units', entityId: familyId, actualUnitId }) });
    },
    [captureReturn, navigate],
  );

  const handleOpenTool = useCallback(
    (familyId: string, actualUnitId: number, to: string, event: ReactMouseEvent<HTMLAnchorElement>) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      captureReturn(familyId, actualUnitId);
      navigate(to);
    },
    [captureReturn, navigate],
  );

  const closePreview = useCallback(() => {
    const restoreFamily = selection.selectedId;
    setUserClosed(true);
    setPreviewIntentOpen(false);
    window.requestAnimationFrame(() => {
      const btn = restoreFamily
        ? rootRef.current?.querySelector<HTMLButtonElement>(`#ugrid [data-family-id="${CSS.escape(restoreFamily)}"] .unit-preview-btn`)
        : null;
      if (btn && btn.isConnected && btn.getClientRects().length > 0) btn.focus({ preventScroll: true });
      else focusCatalogFallback(rootRef.current, searchRef.current, resultsHeadingRef.current);
    });
  }, [selection.selectedId]);

  const handlePreview = useCallback(
    (familyId: string, fromKeyboard: boolean) => {
      focusPreviewCloseRef.current = fromKeyboard || !isDesktop;
      setSelectedFamilyId(familyId);
      setReturnTarget(null);
      setUserClosed(false);
      setPreviewIntentOpen(true);
    },
    [isDesktop],
  );

  const hasEntity = useCallback((id: string) => catalog.items.some((item) => item.familyId === id), [catalog.items]);
  const onRestoreMissing = useCallback(() => {
    setReturnTarget(null);
    if (!isDesktop) {
      setSelectedFamilyId(null);
      setPreviewIntentOpen(false);
    }
  }, [isDesktop]);
  const onRestoreTarget = useCallback(
    (familyId: string, actualUnitId?: number) => {
      setPreviewIntentOpen(false);
      setUserClosed(true);
      setSelectedFamilyId(familyId);
      const tierUnit = actualUnitId !== undefined ? core?.unitById[actualUnitId] : undefined;
      if (actualUnitId !== undefined) setSelectedTierByFamily((prev) => ({ ...prev, [familyId]: actualUnitId }));
      setReturnTarget({ familyId, tierName: tierUnit?.zh });
    },
    [core],
  );

  useEntityCatalogReturnRestore({
    restoreRequest,
    blockedOrLoading,
    hasEntity,
    cardSelector: (id) => `#ugrid [data-family-id="${CSS.escape(id)}"]`,
    linkSelector: '.unit-name-link',
    view,
    setView,
    isDesktop,
    rootRef,
    searchRef,
    resultsHeadingRef,
    onRestoreMissing,
    onRestoreTarget,
  });

  useEntityPanelFocus({
    rootRef,
    previewOpen,
    selectedId: selection.selectedId,
    isDesktop,
    focusPreviewCloseRef,
    previewPanelRef,
    closeBtnRef: previewCloseRef,
  });

  useEntityCatalogHotkeys({ previewOpen, narrowModalOpen, searchRef, closePreview });

  const closeFilters = useCallback(() => setFiltersOpen(false), []);
  const onToolbarKeyDown = useCatalogFilterFold({ open: filtersOpen, close: closeFilters, toggleRef, panelRef });

  const toggleMobileView = useCallback(() => {
    const anchorId = findFirstVisibleEntityId(rootRef.current, '#ugrid [data-family-id]', 'data-family-id');
    const nextView = view === 'grid' ? 'compact' : 'grid';
    setView(nextView);
    if (!anchorId) return;
    window.requestAnimationFrame(() => {
      const card = rootRef.current?.querySelector<HTMLElement>(`#ugrid [data-family-id="${CSS.escape(anchorId)}"]`);
      if (!card) return;
      const topSafe = measureCatalogStickyBottom(rootRef.current, false) + 8;
      window.scrollTo({ top: Math.max(0, window.scrollY + card.getBoundingClientRect().top - topSafe), behavior: 'auto' });
    });
  }, [view, setView]);

  const activeFilterCount = [query.civ, query.role, query.age, query.type, query.dlc].filter(Boolean).length;
  const activeTierNameByFamily = useMemo(() => {
    const map: Record<string, string> = {};
    if (activeEntry && activeUnit) map[activeEntry.familyId] = activeUnit.zh;
    return map;
  }, [activeEntry, activeUnit]);

  const filtered = Boolean(query.q.trim() || activeFilterCount > 0);
  const resultState: CatalogResultState = corePending
    ? { kind: 'status', label: '读取中' }
    : coreError
      ? { kind: 'status', label: '加载失败' }
      : hasInvalidFilters
        ? { kind: 'status', label: '条件有误' }
        : { kind: 'count', matched: catalog.items.length, total: catalog.total, unit: '个系列', filtered };
  const hasSidePanel = isDesktop && previewOpen;

  return (
    <section ref={rootRef} id="units" className="pane ec-catalog-pane">
      <CatalogShell
        current="units"
        title="单位"
        en="Units"
        description="按系列查属性、造价和训练条件。"
        toolbar={
          <UnitCatalogToolbar
            query={query}
            invalidParams={invalidParams}
            view={view}
            filtersOpen={filtersOpen}
            panelId={panelId}
            resultState={resultState}
            blockedOrLoading={blockedOrLoading}
            shareSearch={canonicalShareSearch}
            searchRef={searchRef}
            toggleRef={toggleRef}
            panelRef={panelRef}
            onKeyDown={onToolbarKeyDown}
            onToggleFilters={() => setFiltersOpen((v) => !v)}
            onChangeQuery={commitQuery}
            onRemoveFilter={removeFilter}
            onRemoveInvalid={removeInvalidKey}
            onReset={reset}
            onChangeView={setView}
          />
        }
        mobileQuickBar={{
          current: 'units',
          regionLabel: '快捷搜索与筛选单位',
          searchLabel: '快速搜索单位',
          searchPlaceholder: '搜索单位、拼音或别名',
          primaryInputId: 'uq',
          query: query.q,
          onQueryChange: (val) => commitQuery({ q: val }),
          activeFilterCount,
          filterMode: 'scroll-to-panel',
          onFilterTrigger: () => setFiltersOpen(true),
          primaryFilterRef: toggleRef,
          view,
          onToggleView: toggleMobileView,
        }}
      />
      <span className="ec-sr" role="status" aria-live="polite" aria-atomic="true">
        {liveNotice}
      </span>
      <div className={`ec-layout${hasSidePanel ? ' has-side-panel' : ''}`}>
        <section className="ec-results-col" aria-labelledby="unit-results-heading">
          <h2 ref={resultsHeadingRef} id="unit-results-heading" className="ec-sr" tabIndex={-1}>
            {blockedOrLoading ? '筛选结果' : '单位结果'}
          </h2>
          {sortNotice && (
            <p className="ec-sort-notice" role="status">
              排序方式无效，已恢复默认顺序。
            </p>
          )}
          {!blockedOrLoading && catalog.items.length > 0 && (
            <p className="ec-results-hint">
              <span>点卡面看速览，点名称进详情</span>
            </p>
          )}
          {corePending ? (
            <EntityStateBox kind="loading" title="正在读取单位资料…" testId="units-loading" />
          ) : coreError ? (
            <EntityStateBox
              kind="error"
              title="单位资料加载失败"
              body="已保留筛选条件，请检查网络后重试。"
              actionLabel="重试"
              onAction={resources.core.retry}
              testId="units-error"
            />
          ) : hasInvalidFilters ? (
            <EntityStateBox
              kind="invalid"
              title="链接中的筛选条件有误"
              body="请移除上方无效条件，或清空筛选后再试。"
              actionLabel="清空筛选"
              onAction={reset}
              testId="units-invalid"
            />
          ) : catalog.items.length === 0 ? (
            <EntityStateBox
              kind="empty"
              title="没有符合条件的单位"
              body="移除一项条件，或清空筛选后再试。"
              actionLabel="清空筛选"
              onAction={reset}
              className="unit-filter-empty"
              testId="units-empty"
            />
          ) : core ? (
            <UnitCatalogResults
              key={view}
              items={catalog.items}
              core={core}
              civ={query.civ}
              view={view}
              selectedFamilyId={selection.selectedId}
              previewOpen={previewOpen}
              activeTierNameByFamily={activeTierNameByFamily}
              returnTarget={returnTarget}
              onOpenDetail={handleOpenDetail}
              onPreview={handlePreview}
            />
          ) : null}
        </section>
        <UnitPreviewPanel
          entry={activeEntry}
          activeUnit={activeUnit}
          open={previewOpen}
          isDesktop={isDesktop}
          core={core}
          trees={trees}
          treesPending={resources.trees.pending}
          treesError={resources.trees.error}
          filterCiv={query.civ}
          filterAge={query.age}
          panelRef={previewPanelRef}
          closeRef={previewCloseRef}
          onClose={closePreview}
          onSelectTier={(unitId) => {
            if (!activeEntry) return;
            setSelectedTierByFamily((prev) => ({ ...prev, [activeEntry.familyId]: unitId }));
          }}
          onOpenDetail={handleOpenDetail}
          onOpenTool={handleOpenTool}
          onRetryTrees={resources.trees.retry}
        />
      </div>
    </section>
  );
}
