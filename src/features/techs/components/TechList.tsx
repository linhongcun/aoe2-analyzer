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
import { buildTechCatalog, readTechCatalogQuery, writeTechCatalogQuery, type TechCatalogQuery } from '../logic/techCatalog';
import TechCatalogResults from './TechCatalogResults';
import TechCatalogToolbar from './TechCatalogToolbar';
import TechPreviewPanel from './TechPreviewPanel';
import { techBuildingOptions, unlabeledTechCount } from './techQuery';
import './tech-list.css';

export default function TechList() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigationType = useNavigationType();
  const navigate = useNavigate();
  const resources = useCoreTrees();
  const core = resources.core.data;
  const trees = resources.trees.data;
  const isDesktop = useEntityDesktopSideBySide();

  const validBuildingIdSet = useMemo(() => (core ? new Set(techBuildingOptions(core.techs)) : null), [core]);
  const parsed = useMemo(() => readTechCatalogQuery(params, validBuildingIdSet), [params, validBuildingIdSet]);
  const { query, invalidParams, sortInvalid, hasInvalidFilters } = parsed;

  const [view, setView] = useSticky<'grid' | 'compact'>('t.view', 'compact');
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
        catalog: 'techs',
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

  const [selectedId, setSelectedId] = useState<string | null>(() => restoreRequest?.entityId ?? null);
  const [previewIntentOpen, setPreviewIntentOpen] = useState<boolean>(() => (restoreRequest ? false : getEntityDesktopSnapshot()));
  const [userClosed, setUserClosed] = useState<boolean>(() => Boolean(restoreRequest));
  const [returnTargetId, setReturnTargetId] = useState<string | null>(null);
  const [observedDesktop, setObservedDesktop] = useState(isDesktop);
  const [lastKnownSelectedId, setLastKnownSelectedId] = useState<string | null>(null);

  if (observedDesktop !== isDesktop) {
    setObservedDesktop(isDesktop);
    const next = transitionCatalogViewport(observedDesktop, isDesktop, {
      selectedId,
      previewOpen: previewIntentOpen,
      userClosed,
    });
    setSelectedId(next.selectedId);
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
    () =>
      core && !hasInvalidFilters
        ? buildTechCatalog(core, query)
        : { total: __CATALOG_COUNTS__.techs, items: [], buildingIds: core ? techBuildingOptions(core.techs) : [] },
    [core, hasInvalidFilters, query],
  );

  const selection = resolveCatalogSelection(catalog.items, (item) => String(item.id), {
    selectedId,
    previewOpen: previewIntentOpen,
    userClosed,
    isDesktop,
    blockedOrLoading,
  });

  if (blockedOrLoading || catalog.items.length === 0) {
    if (selectedId !== null) setSelectedId(null);
    if (lastKnownSelectedId !== null) setLastKnownSelectedId(null);
    if (returnTargetId !== null) setReturnTargetId(null);
    if (!isDesktop && previewIntentOpen) setPreviewIntentOpen(false);
  } else {
    if (selection.selectedId !== selectedId) {
      const wasTracked = selectedId !== null && selectedId === lastKnownSelectedId;
      const stillExists = selectedId !== null && catalog.items.some((item) => String(item.id) === selectedId);
      if (wasTracked && !stillExists) {
        const nextTech = catalog.items.find((item) => String(item.id) === selection.selectedId);
        setLiveNotice(nextTech ? `原选项已不在结果中，已选中${nextTech.zh}。` : '原选项已不在结果中。');
      }
      setSelectedId(selection.selectedId);
    }
    if (selection.selectedId !== lastKnownSelectedId) setLastKnownSelectedId(selection.selectedId);
    if (returnTargetId && !catalog.items.some((item) => String(item.id) === returnTargetId)) setReturnTargetId(null);
    if (!isDesktop && previewIntentOpen && !selection.selectedId) setPreviewIntentOpen(false);
  }

  const activeTech = selection.selectedId
    ? (catalog.items.find((item) => String(item.id) === selection.selectedId) ?? null)
    : null;
  const previewOpen = selection.previewOpen && activeTech !== null;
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
    (patch: Partial<TechCatalogQuery>) => {
      setSortNotice(false);
      setParams(writeTechCatalogQuery({ ...query, ...patch }, hasInvalidFilters ? params : undefined), { replace: true });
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
    (patch: Partial<TechCatalogQuery>) => {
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
    setParams(writeTechCatalogQuery({ q: '', type: '', age: '', building: '', release: '', sort: query.sort }), { replace: true });
    window.requestAnimationFrame(() => searchRef.current?.focus());
  }, [query.sort, setParams]);

  const canonicalShareSearch = useMemo(() => writeTechCatalogQuery(query).toString(), [query]);

  const captureReturn = useCallback(
    (id: string): string => {
      const entry = markReturnHistoryEntry();
      const card = rootRef.current?.querySelector<HTMLElement>(`#tgrid [data-tech-id="${CSS.escape(id)}"]`);
      const cardTop = card ? card.getBoundingClientRect().top : undefined;
      captureEntityReturnSnapshot({
        id: entry.key,
        sourceKey: entry.key,
        sourceIdx: entry.idx,
        catalog: 'techs',
        search: canonicalShareSearch,
        entityId: id,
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
    (id: string, to: string, event: ReactMouseEvent<HTMLAnchorElement>) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      const originId = captureReturn(id);
      navigate(to, { state: makeEntityReturnState({ originId, catalog: 'techs', entityId: id }) });
    },
    [captureReturn, navigate],
  );

  const handleOpenTool = useCallback(
    (id: string, to: string, event: ReactMouseEvent<HTMLAnchorElement>) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      captureReturn(id);
      navigate(to);
    },
    [captureReturn, navigate],
  );

  const closePreview = useCallback(() => {
    const restoreId = selection.selectedId;
    setUserClosed(true);
    setPreviewIntentOpen(false);
    window.requestAnimationFrame(() => {
      const btn = restoreId
        ? rootRef.current?.querySelector<HTMLButtonElement>(`#tgrid [data-tech-id="${CSS.escape(restoreId)}"] .tech-preview-btn`)
        : null;
      if (btn && btn.isConnected && btn.getClientRects().length > 0) btn.focus({ preventScroll: true });
      else focusCatalogFallback(rootRef.current, searchRef.current, resultsHeadingRef.current);
    });
  }, [selection.selectedId]);

  const handlePreview = useCallback(
    (id: string, fromKeyboard: boolean) => {
      focusPreviewCloseRef.current = fromKeyboard || !isDesktop;
      setSelectedId(id);
      setReturnTargetId(null);
      setUserClosed(false);
      setPreviewIntentOpen(true);
    },
    [isDesktop],
  );

  const hasEntity = useCallback((id: string) => catalog.items.some((item) => String(item.id) === id), [catalog.items]);
  const onRestoreMissing = useCallback(() => {
    setReturnTargetId(null);
    if (!isDesktop) {
      setSelectedId(null);
      setPreviewIntentOpen(false);
    }
  }, [isDesktop]);
  const onRestoreTarget = useCallback((id: string) => {
    setPreviewIntentOpen(false);
    setUserClosed(true);
    setSelectedId(id);
    setReturnTargetId(id);
  }, []);

  useEntityCatalogReturnRestore({
    restoreRequest,
    blockedOrLoading,
    hasEntity,
    cardSelector: (id) => `#tgrid [data-tech-id="${CSS.escape(id)}"]`,
    linkSelector: '.tech-name-link',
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
    const anchorId = findFirstVisibleEntityId(rootRef.current, '#tgrid [data-tech-id]', 'data-tech-id');
    const nextView = view === 'grid' ? 'compact' : 'grid';
    setView(nextView);
    if (!anchorId) return;
    window.requestAnimationFrame(() => {
      const card = rootRef.current?.querySelector<HTMLElement>(`#tgrid [data-tech-id="${CSS.escape(anchorId)}"]`);
      if (!card) return;
      const topSafe = measureCatalogStickyBottom(rootRef.current, false) + 8;
      window.scrollTo({ top: Math.max(0, window.scrollY + card.getBoundingClientRect().top - topSafe), behavior: 'auto' });
    });
  }, [view, setView]);

  const unlabeledCount = unlabeledTechCount(core?.techs ?? []);
  const activeFilterCount = [query.type, query.age, query.building, query.release].filter(Boolean).length;
  const filtered = Boolean(query.q.trim() || activeFilterCount > 0);
  const resultState: CatalogResultState = corePending
    ? { kind: 'status', label: '读取中' }
    : coreError
      ? { kind: 'status', label: '加载失败' }
      : hasInvalidFilters
        ? { kind: 'status', label: '条件有误' }
        : { kind: 'count', matched: catalog.items.length, total: catalog.total, unit: '项科技', filtered };
  const hasSidePanel = isDesktop && previewOpen;

  return (
    <section ref={rootRef} id="techs" className="pane ec-catalog-pane">
      <CatalogShell
        current="techs"
        title="科技"
        en="Technologies"
        description="查科技效果、研究投入和适用文明。"
        toolbar={
          <TechCatalogToolbar
            query={query}
            invalidParams={invalidParams}
            core={core}
            buildingIds={catalog.buildingIds}
            unlabeledCount={unlabeledCount}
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
          current: 'techs',
          regionLabel: '快捷搜索与筛选科技',
          searchLabel: '快速搜索科技',
          searchPlaceholder: '搜索科技、拼音或效果',
          primaryInputId: 'tq',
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
        <section className="ec-results-col" aria-labelledby="tech-results-heading">
          <h2 ref={resultsHeadingRef} id="tech-results-heading" className="ec-sr" tabIndex={-1}>
            {blockedOrLoading ? '筛选结果' : '科技结果'}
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
            <EntityStateBox kind="loading" title="正在读取科技资料…" testId="techs-loading" />
          ) : coreError ? (
            <EntityStateBox
              kind="error"
              title="科技资料加载失败"
              body="已保留筛选条件，请检查网络后重试。"
              actionLabel="重试"
              onAction={resources.core.retry}
              testId="techs-error"
            />
          ) : hasInvalidFilters ? (
            <EntityStateBox
              kind="invalid"
              title="链接中的筛选条件有误"
              body="请移除上方无效条件，或清空筛选后再试。"
              actionLabel="清空筛选"
              onAction={reset}
              testId="techs-invalid"
            />
          ) : catalog.items.length === 0 ? (
            <EntityStateBox
              kind="empty"
              title="没有符合条件的科技"
              body="移除一项条件，或清空筛选后再试。"
              actionLabel="清空筛选"
              onAction={reset}
              className="tech-empty"
              testId="techs-empty"
            />
          ) : core ? (
            <TechCatalogResults
              key={view}
              items={catalog.items}
              core={core}
              view={view}
              selectedId={selection.selectedId}
              previewOpen={previewOpen}
              returnTargetId={returnTargetId}
              onOpenDetail={handleOpenDetail}
              onPreview={handlePreview}
            />
          ) : null}
        </section>
        <TechPreviewPanel
          tech={activeTech}
          open={previewOpen}
          isDesktop={isDesktop}
          core={core}
          trees={trees}
          treesError={resources.trees.error}
          panelRef={previewPanelRef}
          closeRef={previewCloseRef}
          onClose={closePreview}
          onOpenDetail={handleOpenDetail}
          onOpenTool={handleOpenTool}
          onRetryTrees={resources.trees.retry}
        />
      </div>
    </section>
  );
}
