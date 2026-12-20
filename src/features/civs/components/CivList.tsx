import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { civs } from '../../../data';
import { EMPTY_CIV_FILTERS, readCivRequirements, resolveRequirements, searchRequirements, type RequirementCondition, type RequirementRef } from '../../../domain/civRequirements';
import type { CatalogResultState } from '../../../domain/catalogResultCount';
import { useEntityCatalogController } from '../../../shared/hooks/useEntityCatalogController';
import { scrollToCatalogToolbar } from '../../../shared/ui/CatalogMobileBar';
import { CatalogResultBar, CatalogResultCount, CatalogToolbar, CatalogViewToggle } from '../../../shared/ui/CatalogShell';
import { EntityCatalogPage } from '../../../shared/ui/EntityCatalogPage';
import { focusCatalogFallback, measureTopbarHeight, prepareCatalogClearSearchFocus } from '../../../shared/utils/entityCatalogDom';
import { CATALOG_FILTERED_EMPTY_BODY, isCatalogFilteredEmpty } from '../../../shared/utils/entityPreviewShared';
import { useCoreTrees } from '../../../shared/utils/useCoreTrees';
import {
  BROWSE_SORT_OPTIONS,
  browseCivs,
  browseDetailPath,
  hasNonCanonicalSortParam,
  normalizeBrowseFilters,
  readBrowseSort,
  requirementToken,
  suggestedRequirements,
  writeBrowseQuery,
  type BrowseFilters,
} from '../logic/browse';
import CivCatalogResults from './CivCatalogResults';
import { CivActiveFilterBar, CivToolbarFilterCard } from './CivCatalogToolbarCard';
import CivFilterPanel from './CivFilterPanel';
import CivPreviewPanel from './CivPreviewPanel';
import './civ-browse.css';

const HINT_TEXT = '点卡面看速览，点文明名或『查看详情』打开完整资料。';

export default function CivList() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const resources = useCoreTrees();
  const core = resources.core.data;
  const trees = resources.trees.data;

  const read = readCivRequirements(params, EMPTY_CIV_FILTERS);
  const filters = normalizeBrowseFilters({ q: read.filters.q, ty: read.filters.ty, dlc: read.filters.dlc, sort: readBrowseSort(params) });
  const { conditions } = read;
  const context = core && trees ? { units: core.units, techs: core.techs, trees } : null;
  const reqLoadError = conditions.length > 0 && !context && (resources.core.error || resources.trees.error);
  const anyCoreTreesError = !context && (resources.core.error || resources.trees.error);
  const anyCoreTreesPending = resources.core.pending || resources.trees.pending;
  const result = reqLoadError ? { civs: [], blocked: false, loading: false } : browseCivs(civs, filters, conditions, context);
  const unverified = result.loading || result.blocked || reqLoadError;

  const [optionQuery, setOptionQuery] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const stickyFilterBtnRef = useRef<HTMLButtonElement | null>(null);
  const filterOpenSourceRef = useRef<'toolbar' | 'sticky'>('toolbar');
  const filterOpenSigRef = useRef('');
  const filterCloseRef = useRef<HTMLButtonElement>(null);
  const filterPanelRef = useRef<HTMLElement>(null);
  const focusOptionSearchRef = useRef(false);

  const canonicalShareSearch = writeBrowseQuery(new URLSearchParams(), { ...filters, q: filters.q.trim() }, conditions).toString();
  const closeFilterOnTransition = useCallback(() => setFilterOpen(false), [setFilterOpen]);

  const ctrl = useEntityCatalogController({
    catalog: 'civs',
    viewStorageKey: 'civ.view',
    defaultView: 'grid',
    items: result.civs,
    getItemId: (civ) => civ.en,
    getItemLabel: (civ) => civ.zh,
    blockedOrLoading: unverified,
    canonicalShareSearch,
    gridId: 'grid',
    itemAttr: 'data-civ',
    nameLinkSelector: '.civ-card-link',
    previewButtonSelector: '.civ-preview-btn',
    suppressPreview: filterOpen,
    extraModalOpen: filterOpen,
    onViewportTransition: closeFilterOnTransition,
    onRestoreTarget: closeFilterOnTransition,
    onRestoreMissing: closeFilterOnTransition,
  });

  useEffect(() => {
    const current = new URLSearchParams(location.search);
    const dropView = current.has('view');
    const dropSort = hasNonCanonicalSortParam(current);
    if (!dropView && !dropSort) return;
    if (dropView) current.delete('view');
    if (dropSort) current.delete('sort');
    setParams(current, { replace: true, state: location.state });
  }, [location.search, location.state, setParams]);

  const filterCondSig = `${filters.ty}\0${filters.dlc}\0${filters.sort}\0${conditions.map((item) => item.token).join(',')}`;
  const openFilterPanel = (source: 'toolbar' | 'sticky') => {
    filterOpenSourceRef.current = source;
    filterOpenSigRef.current = filterCondSig;
    setFilterOpen(true);
  };

  const closeFilterPanel = () => {
    const condChanged = filterCondSig !== filterOpenSigRef.current;
    const slotEl = ctrl.rootRef.current?.querySelector<HTMLElement>('.cat-toolbar-slot') ?? null;
    const toolbarOffscreen = Boolean(slotEl && slotEl.getBoundingClientRect().height > 0 && slotEl.getBoundingClientRect().bottom <= measureTopbarHeight());
    setFilterOpen(false);
    if (condChanged && toolbarOffscreen) {
      scrollToCatalogToolbar(slotEl);
      window.requestAnimationFrame(() => (ctrl.toggleRef.current ?? ctrl.searchRef.current)?.focus({ preventScroll: true }));
      return;
    }
    window.requestAnimationFrame(() => {
      const target =
        filterOpenSourceRef.current === 'sticky'
          ? (stickyFilterBtnRef.current ?? ctrl.rootRef.current?.querySelector<HTMLButtonElement>('[data-cat-mobile-filter="true"]') ?? ctrl.toggleRef.current)
          : ctrl.toggleRef.current;
      if (target && target.isConnected && target.getClientRects().length > 0) target.focus({ preventScroll: true });
      else focusCatalogFallback(ctrl.rootRef.current, ctrl.searchRef.current, ctrl.resultsHeadingRef.current);
    });
  };
  const closeFilterPanelRef = useRef(closeFilterPanel);
  useEffect(() => { closeFilterPanelRef.current = closeFilterPanel; });

  useEffect(() => {
    if (!filterOpen) return;
    const wantSearch = focusOptionSearchRef.current;
    focusOptionSearchRef.current = false;
    const focusFrame = window.requestAnimationFrame(() => {
      (wantSearch ? document.querySelector<HTMLInputElement>('#option-search') : filterCloseRef.current)?.focus({ preventScroll: true });
    });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !event.isComposing) {
        event.preventDefault();
        closeFilterPanelRef.current();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.removeEventListener('keydown', onKey);
    };
  }, [filterOpen]);

  const active = Boolean(filters.q.trim() || filters.ty || filters.dlc || conditions.length);
  const filterCount = (filters.ty ? 1 : 0) + (filters.dlc ? 1 : 0) + conditions.length;

  const stickyLayoutDeps = `${Boolean(context)}:${anyCoreTreesError}:${reqLoadError}:${filterCount}`;
  useEffect(() => {
    const root = ctrl.rootRef.current;
    if (!root) return;
    const syncSticky = () => {
      const slot = root.querySelector<HTMLElement>('.cat-toolbar-slot');
      const card = slot?.querySelector<HTMLElement>('.cat-filter-card');
      const headerH = measureTopbarHeight();
      root.style.setProperty('--civ-header-h', `${headerH}px`);
      if (!ctrl.isDesktop || !slot || !card) {
        slot?.classList.remove('is-sticky-toolbar');
        root.style.setProperty('--civ-sticky-top', `${headerH + 16}px`);
        return;
      }
      const cardH = Math.ceil(card.getBoundingClientRect().height);
      const shouldStick = cardH > 0 && cardH <= 235 && window.innerHeight - headerH - cardH > 548;
      slot.classList.toggle('is-sticky-toolbar', shouldStick);
      root.style.setProperty('--civ-sticky-top', `${shouldStick ? headerH + 4 + cardH + 12 : headerH + 16}px`);
    };
    syncSticky();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(syncSticky) : null;
    const card = root.querySelector<HTMLElement>('.cat-filter-card');
    const header = document.querySelector<HTMLElement>('header.topbar');
    if (ro && card) ro.observe(card);
    if (ro && header) ro.observe(header);
    window.addEventListener('resize', syncSticky, { passive: true });
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', syncSticky);
    };
  }, [ctrl.rootRef, ctrl.isDesktop, stickyLayoutDeps]);

  useEffect(() => {
    if (!ctrl.isDesktop || !ctrl.returnTargetId) return;
    const targetId = ctrl.returnTargetId;
    let raf1 = 0;
    let raf2 = 0;
    const adjust = () => {
      const root = ctrl.rootRef.current;
      const stickyCard = root?.querySelector<HTMLElement>('.cat-toolbar-slot.is-sticky-toolbar .cat-filter-card');
      const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(targetId) : targetId.replace(/["\\]/g, '\\$&');
      const targetCard = root?.querySelector<HTMLElement>(`#grid > .card[data-civ="${escaped}"]`);
      if (!stickyCard || !targetCard) return;
      const safeTop = Math.ceil(stickyCard.getBoundingClientRect().bottom) + 12;
      const rect = targetCard.getBoundingClientRect();
      if (rect.top < safeTop) window.scrollTo({ top: Math.max(0, window.scrollY + rect.top - safeTop), behavior: 'auto' });
    };
    raf1 = window.requestAnimationFrame(() => { raf2 = window.requestAnimationFrame(adjust); });
    return () => { window.cancelAnimationFrame(raf1); window.cancelAnimationFrame(raf2); };
  }, [ctrl.isDesktop, ctrl.returnTargetId, ctrl.rootRef]);
  const resolved = context ? resolveRequirements(conditions, context) : [];
  const selectedTokens = new Set(conditions.map((item) => item.token));
  const optionTrim = optionQuery.trim();
  const optionMatches = context && optionTrim ? searchRequirements(context, optionTrim, 'all') : [];
  const options = !context ? [] : optionTrim ? optionMatches.slice(0, 14) : suggestedRequirements(context);
  const quickRequirements = context ? suggestedRequirements(context) : [];
  const sortBanner = BROWSE_SORT_OPTIONS.find((item) => item.value === filters.sort)?.banner ?? '';

  const commit = (nextFilters: BrowseFilters, nextConditions: RequirementCondition[]) =>
    setParams(writeBrowseQuery(params, nextFilters, nextConditions), { replace: true });
  const changeFilters = (partial: Partial<BrowseFilters>) => commit({ ...filters, ...partial }, conditions);
  const removeFilter = (partial: Partial<BrowseFilters>) => { changeFilters(partial); ctrl.scheduleFocusGuard(); };
  const removeCondition = (index: number) => { commit(filters, conditions.filter((_, i) => i !== index)); ctrl.scheduleFocusGuard(); };
  const toggleRequirement = (ref: RequirementRef) => {
    const token = requirementToken(ref);
    commit(filters, conditions.some((item) => item.token === token) ? conditions.filter((item) => item.token !== token) : [...conditions, { token, ref }]);
  };
  const reset = () => {
    const refocusSearch = prepareCatalogClearSearchFocus(ctrl.searchRef, { focusRingOutset: 5 });
    setOptionQuery('');
    commit({ q: '', ty: '', dlc: '', sort: filters.sort }, []);
    refocusSearch();
  };

  const resultSummary: CatalogResultState = result.loading
    ? { kind: 'status', label: '加载中', detail: '正在核对科技树可用性' }
    : result.blocked
      ? { kind: 'status', label: '条件无效', detail: '存在无效条件' }
      : reqLoadError
        ? { kind: 'status', label: '加载失败', detail: '科技树加载失败' }
        : { kind: 'count', matched: result.civs.length, total: civs.length, unit: '个文明', filtered: active };

  const filteredEmpty = isCatalogFilteredEmpty({
    loading: result.loading,
    error: reqLoadError,
    invalid: result.blocked,
    total: civs.length,
    filtered: active,
    matched: result.civs.length,
  });

  const stateBox = result.loading
    ? { kind: 'loading' as const, testId: 'requirements-loading', title: '正在核对科技树可用性', body: '请稍候，核对完成后显示结果。' }
    : result.blocked
      ? { kind: 'invalid' as const, className: 'requirements-blocked', testId: 'requirements-blocked', title: '链接中的筛选条件无效', body: '请移除上方无效项，或清空筛选后重新查询。' }
      : reqLoadError
        ? { kind: 'error' as const, testId: 'requirements-error', title: '科技树加载失败', body: '暂时无法核对必备条件。已保留筛选，请重试。', actionLabel: '重试', onAction: resources.retry }
        : filteredEmpty
          ? { kind: 'empty' as const, testId: 'civ-empty', title: '没有符合条件的文明', body: CATALOG_FILTERED_EMPTY_BODY, actionLabel: '清空筛选', onAction: reset }
          : !result.civs.length
            ? { kind: 'empty' as const, testId: 'civ-empty', title: '暂无文明资料', body: '当前没有可显示的文明资料。' }
            : null;

  const hasDesktopPanel = ctrl.isDesktop && (filterOpen || ctrl.previewOpen);

  return (
    <EntityCatalogPage
      pageId="list"
      paneClassName="civ-catalog-pane"
      rootRef={ctrl.rootRef}
      liveNotice={ctrl.previewOpen && ctrl.activeItem ? `正在速览${ctrl.activeItem.zh}。` : ctrl.liveNotice}
      hasSidePanel={hasDesktopPanel}
      layoutClassName="civ-layout"
      resultsColClassName="civ-results"
      resultsHeadingId="civ-results-heading"
      resultsHeadingRef={ctrl.resultsHeadingRef}
      resultsHeadingText="文明结果"
      resultsHint={
        !unverified && result.civs.length > 0 ? (
          <div className="civ-results-meta">
            <p className={result.civs.length === 1 ? 'civ-hint civ-hint-top' : 'civ-hint-top'}>{HINT_TEXT}</p>
            {sortBanner && <span className="civ-sort-note nw">{sortBanner}</span>}
          </div>
        ) : undefined
      }
      stateBox={stateBox}
      shell={{
        current: 'civs',
        title: '文明',
        en: 'Civilizations',
        description: '查文明定位、加成、特色单位与科技，按所需单位与科技组合筛选。',
        heroVariant: 'clean',
        contextLink: { to: '/bonuses', icon: 'crown', label: '按文明加成反查' },
        toolbar: (
          <CatalogToolbar
            className="civ-toolbar"
            filterCard={
              <CivToolbarFilterCard
                filters={filters}
                isDesktop={ctrl.isDesktop}
                filterCount={filterCount}
                filterOpen={filterOpen}
                context={context}
                quickRequirements={quickRequirements}
                selectedTokens={selectedTokens}
                showQuickError={anyCoreTreesError && !filterOpen && !reqLoadError}
                retrying={anyCoreTreesPending}
                shareSearch={canonicalShareSearch}
                shareDisabled={unverified}
                searchRef={ctrl.searchRef}
                toggleRef={ctrl.toggleRef}
                onChangeFilters={changeFilters}
                onToggleFilterPanel={() => (filterOpen ? closeFilterPanel() : openFilterPanel('toolbar'))}
                onToggleRequirement={toggleRequirement}
                onOpenMoreRequirements={() => {
                  focusOptionSearchRef.current = true;
                  if (filterOpen) document.querySelector<HTMLInputElement>('#option-search')?.focus();
                  else openFilterPanel('toolbar');
                }}
                onRetry={resources.retry}
              />
            }
            resultBar={
              <CatalogResultBar
                count={<CatalogResultCount id="cnt" state={resultSummary} />}
                actions={<CatalogViewToggle value={ctrl.view} onChange={ctrl.setView} />}
                activeBar={
                  active ? (
                    <CivActiveFilterBar
                      filters={filters}
                      conditions={conditions}
                      resolved={resolved}
                      hasContext={Boolean(context)}
                      isFilteredEmpty={filteredEmpty}
                      onRemoveFilter={removeFilter}
                      onRemoveCondition={removeCondition}
                      onReset={reset}
                    />
                  ) : undefined
                }
              />
            }
          />
        ),
        mobileQuickBar: {
          current: 'civs',
          regionLabel: '快捷搜索与筛选文明',
          searchLabel: '快速搜索文明',
          searchPlaceholder: '搜索文明、英文或拼音',
          primaryInputId: 'q',
          query: filters.q,
          onQueryChange: (value) => changeFilters({ q: value }),
          activeFilterCount: filterCount,
          filterMode: 'drawer',
          onFilterTrigger: () => (filterOpen ? closeFilterPanel() : openFilterPanel('sticky')),
          filterExpanded: filterOpen,
          filterControlsId: 'filter-panel',
          primaryFilterRef: ctrl.toggleRef,
          onStickyFilterBtnNode: (node) => { stickyFilterBtnRef.current = node; },
        },
      }}
      results={
        <>
          <CivCatalogResults
            civs={result.civs}
            view={ctrl.view}
            selectedEn={ctrl.selectedId}
            previewOpen={ctrl.previewOpen}
            listReturnTargetEn={ctrl.returnTargetId}
            detailPath={(en) => browseDetailPath(en, filters, conditions)}
            onOpenDetail={(en, event) => ctrl.openDetail(en, browseDetailPath(en, filters, conditions), event)}
            onPreview={(en, fromKeyboard) => { setFilterOpen(false); ctrl.openPreview(en, fromKeyboard); }}
          />
          {!unverified && result.civs.length > 1 && <p className="civ-hint">{HINT_TEXT}</p>}
        </>
      }
      preview={
        <>
          <CivFilterPanel
            open={filterOpen}
            isDesktop={ctrl.isDesktop}
            filters={filters}
            optionQuery={optionQuery}
            context={context}
            loadError={anyCoreTreesError}
            retrying={anyCoreTreesPending}
            selected={selectedTokens}
            options={options}
            optionMatchesCount={optionMatches.length}
            resultSummary={resultSummary}
            shareSearch={canonicalShareSearch}
            shareDisabled={unverified}
            closeRef={filterCloseRef}
            panelRef={filterPanelRef}
            onClose={closeFilterPanel}
            onChangeFilters={changeFilters}
            onOptionQueryChange={setOptionQuery}
            onToggleRequirement={toggleRequirement}
            onRetryLoad={resources.retry}
          />
          <CivPreviewPanel
            detail={ctrl.activeItem}
            open={ctrl.previewOpen}
            isDesktop={ctrl.isDesktop}
            core={core}
            corePending={resources.core.pending}
            coreError={resources.core.error}
            detailPath={ctrl.activeItem ? browseDetailPath(ctrl.activeItem.en, filters, conditions) : '/civs'}
            closeRef={ctrl.previewCloseRef}
            panelRef={ctrl.previewPanelRef}
            onClose={ctrl.closePreview}
            onOpenDetail={(en, event) => ctrl.openDetail(en, browseDetailPath(en, filters, conditions), event)}
            onOpenTool={ctrl.openTool}
            onRetryCore={resources.core.retry}
          />
        </>
      }
    />
  );
}
