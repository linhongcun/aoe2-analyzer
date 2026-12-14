import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { useLocation, useNavigate, useNavigationType, useSearchParams } from 'react-router-dom';
import { civs } from '../../../data';
import { EMPTY_CIV_FILTERS, readCivRequirements, resolveRequirements, searchRequirements, type RequirementCondition, type RequirementRef } from '../../../domain/civRequirements';
import { scrollToCatalogToolbar } from '../../../shared/ui/CatalogMobileBar';
import { CatalogResultBar, CatalogShell, CatalogToolbar, CatalogViewToggle } from '../../../shared/ui/CatalogShell';
import { DRAWER_FOCUSABLE_SELECTOR, trapFocusTab } from '../../../shared/ui/focusTrap';
import { resolveCatalogSelection, transitionCatalogViewport } from '../../../shared/utils/catalogSelection';
import { markReturnHistoryEntry, readReturnHistoryEntry } from '../../../shared/utils/returnHistoryEntry';
import { useSticky } from '../../../shared/utils/sticky';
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
import {
  captureCivBrowseReturnSnapshot,
  makeCivBrowseRestoreState,
  readCivBrowseReturnSnapshots,
  resolveCivBrowseRestoreRequest,
} from '../logic/browseReturnSnapshot';
import { focusFallbackControl, measureTopbarHeight } from './civBrowseDom';
import CivCatalogResults from './CivCatalogResults';
import { CivActiveFilterBar, CivToolbarFilterCard } from './CivCatalogToolbarCard';
import CivFilterPanel from './CivFilterPanel';
import CivPreviewPanel from './CivPreviewPanel';
import {
  getDesktopSnapshot,
  useBodyScrollLock,
  useCivListHotkeys,
  useCivPanelFocus,
  useCivReturnRestore,
  useDesktopSideBySide,
  useStickyFilterToolbar,
} from './useCivListEffects';
import './civ-browse.css';
import './civ-list-links.css';
import './civ-catalog-d2.css';

const HINT_TEXT = '点卡面看速览，点文明名或『查看详情』打开完整资料。';

export default function CivList() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigationType = useNavigationType();
  const navigate = useNavigate();
  const resources = useCoreTrees();
  const core = resources.core.data;
  const trees = resources.trees.data;
  const isDesktop = useDesktopSideBySide();

  const read = readCivRequirements(params, EMPTY_CIV_FILTERS);
  const sort = readBrowseSort(params);
  const filters = normalizeBrowseFilters({ q: read.filters.q, ty: read.filters.ty, dlc: read.filters.dlc, sort });
  const { conditions } = read;
  const context = core && trees ? { units: core.units, techs: core.techs, trees } : null;
  const reqLoadError = conditions.length > 0 && !context && (resources.core.error || resources.trees.error);
  const anyCoreTreesError = !context && (resources.core.error || resources.trees.error);
  const anyCoreTreesPending = resources.core.pending || resources.trees.pending;
  const result = reqLoadError ? { civs: [], blocked: false, loading: false } : browseCivs(civs, filters, conditions, context);
  const unverified = result.loading || result.blocked || reqLoadError;

  const { key: sourceKey, idx: sourceIdx } = readReturnHistoryEntry();
  const restoreRequest = useMemo(
    () =>
      resolveCivBrowseRestoreRequest({
        state: location.state,
        navigationType,
        locationKey: location.key,
        locationSearch: location.search,
        sourceKey,
        sourceIdx,
        snapshots: readCivBrowseReturnSnapshots(),
      }),
    [location.key, location.search, location.state, navigationType, sourceKey, sourceIdx],
  );

  const [view, setView] = useSticky<'grid' | 'compact'>('civ.view', 'grid');
  const [optionQuery, setOptionQuery] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const [selectedEn, setSelectedEn] = useState<string | null>(() => restoreRequest?.targetCiv ?? null);
  const [previewIntentOpen, setPreviewIntentOpen] = useState(() => (restoreRequest ? false : getDesktopSnapshot()));
  const [userClosed, setUserClosed] = useState(() => Boolean(restoreRequest));
  const [listReturnTargetEn, setListReturnTargetEn] = useState<string | null>(null);
  const [observedDesktop, setObservedDesktop] = useState(isDesktop);

  if (observedDesktop !== isDesktop) {
    setObservedDesktop(isDesktop);
    const next = transitionCatalogViewport(observedDesktop, isDesktop, {
      selectedId: selectedEn,
      previewOpen: previewIntentOpen,
      userClosed,
    });
    setFilterOpen(false);
    setSelectedEn(next.selectedId);
    setPreviewIntentOpen(next.previewOpen);
    setUserClosed(next.userClosed);
  }

  const selection = resolveCatalogSelection(result.civs, (civ) => civ.en, {
    selectedId: selectedEn,
    previewOpen: previewIntentOpen,
    userClosed,
    isDesktop,
    blockedOrLoading: unverified,
  });

  if (unverified || result.civs.length === 0) {
    if (selectedEn !== null) setSelectedEn(null);
    if (listReturnTargetEn !== null) setListReturnTargetEn(null);
    if (!isDesktop && previewIntentOpen) setPreviewIntentOpen(false);
  } else {
    if (selection.selectedId !== selectedEn) setSelectedEn(selection.selectedId);
    if (listReturnTargetEn && !result.civs.some((civ) => civ.en === listReturnTargetEn)) setListReturnTargetEn(null);
    if (!isDesktop && previewIntentOpen && !selection.selectedId) setPreviewIntentOpen(false);
  }

  const activeSelectedEn = selection.selectedId;
  const detail = activeSelectedEn ? (result.civs.find((civ) => civ.en === activeSelectedEn) ?? null) : null;
  const detailOpen = !filterOpen && selection.previewOpen && detail !== null;
  const narrowModalOpen = !isDesktop && (filterOpen || detailOpen);

  const rootRef = useRef<HTMLElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const resultsHeadingRef = useRef<HTMLHeadingElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const stickyFilterBtnRef = useRef<HTMLButtonElement | null>(null);
  const filterOpenSourceRef = useRef<'toolbar' | 'sticky'>('toolbar');
  const filterOpenSigRef = useRef('');
  const filterCloseRef = useRef<HTMLButtonElement>(null);
  const filterPanelRef = useRef<HTMLElement>(null);
  const detailCloseRef = useRef<HTMLButtonElement>(null);
  const previewPanelRef = useRef<HTMLElement>(null);
  const focusOptionSearchRef = useRef(false);
  const focusPreviewCloseRef = useRef(false);

  useEffect(() => {
    const current = new URLSearchParams(location.search);
    const dropView = current.has('view');
    const dropSort = hasNonCanonicalSortParam(current);
    if (!dropView && !dropSort) return;
    if (dropView) current.delete('view');
    if (dropSort) current.delete('sort');
    setParams(current, { replace: true, state: location.state });
  }, [location.search, location.state, setParams]);

  useBodyScrollLock(narrowModalOpen);
  useStickyFilterToolbar(rootRef, isDesktop, `${filterOpen}|${detailOpen}|${conditions.length}|${filters.ty}|${filters.dlc}|${filters.q}`);

  const active = Boolean(filters.q.trim() || filters.ty || filters.dlc || conditions.length);
  const filterCount = (filters.ty ? 1 : 0) + (filters.dlc ? 1 : 0) + conditions.length;
  const filterCondSig = `${filters.ty}\0${filters.dlc}\0${filters.sort}\0${conditions.map((item) => item.token).join(',')}`;
  const resolved = context ? resolveRequirements(conditions, context) : [];
  const selectedTokens = new Set(conditions.map((item) => item.token));
  const optionTrim = optionQuery.trim();
  const optionMatches = context && optionTrim ? searchRequirements(context, optionTrim, 'all') : [];
  const options = !context ? [] : optionTrim ? optionMatches.slice(0, 14) : suggestedRequirements(context);
  const quickRequirements = context ? suggestedRequirements(context) : [];
  const canonicalShareSearch = writeBrowseQuery(new URLSearchParams(), { ...filters, q: filters.q.trim() }, conditions).toString();
  const sortBanner = BROWSE_SORT_OPTIONS.find((item) => item.value === filters.sort)?.banner ?? '';

  const commit = (nextFilters: BrowseFilters, nextConditions: RequirementCondition[]) => {
    setParams(writeBrowseQuery(params, nextFilters, nextConditions), { replace: true });
  };
  const changeFilters = (partial: Partial<BrowseFilters>) => commit({ ...filters, ...partial }, conditions);
  const scheduleFocusGuard = () => {
    window.requestAnimationFrame(() => {
      const current = document.activeElement;
      if (!current || current === document.body || current === document.documentElement) {
        focusFallbackControl(rootRef.current, searchRef.current, resultsHeadingRef.current);
      }
    });
  };
  const removeFilter = (partial: Partial<BrowseFilters>) => {
    changeFilters(partial);
    scheduleFocusGuard();
  };
  const removeCondition = (index: number) => {
    commit(
      filters,
      conditions.filter((_, i) => i !== index),
    );
    scheduleFocusGuard();
  };
  const toggleRequirement = (ref: RequirementRef) => {
    const token = requirementToken(ref);
    commit(filters, conditions.some((item) => item.token === token) ? conditions.filter((item) => item.token !== token) : [...conditions, { token, ref }]);
  };
  const reset = () => {
    setOptionQuery('');
    commit({ q: '', ty: '', dlc: '', sort: filters.sort }, []);
    searchRef.current?.focus();
  };

  const captureReturnFor = (en: string): string => {
    const entry = markReturnHistoryEntry();
    const card = document.querySelector<HTMLElement>(`#grid .card[data-civ="${CSS.escape(en)}"]`);
    const cardTop = card ? card.getBoundingClientRect().top : undefined;
    captureCivBrowseReturnSnapshot({
      id: entry.key,
      sourceKey: entry.key,
      sourceIdx: entry.idx,
      view: 'list',
      search: canonicalShareSearch,
      civ: en,
      listView: view,
      scrollY: window.scrollY,
      cardTop,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
    });
    return entry.key;
  };

  const openListDetail = (en: string, event: ReactMouseEvent<HTMLAnchorElement>) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const originId = captureReturnFor(en);
    navigate(browseDetailPath(en, filters, conditions), {
      state: makeCivBrowseRestoreState({ originId, sourceView: 'list', targetCiv: en }),
    });
  };

  const openPreviewTool = (en: string, to: string, event: ReactMouseEvent<HTMLAnchorElement>) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    captureReturnFor(en);
    navigate(to);
  };

  const onRestoreMissing = useCallback(() => {
    setListReturnTargetEn(null);
    setFilterOpen(false);
    if (!isDesktop) {
      setSelectedEn(null);
      setPreviewIntentOpen(false);
    }
  }, [isDesktop]);

  const onRestoreTarget = useCallback((targetCiv: string) => {
    setFilterOpen(false);
    setPreviewIntentOpen(false);
    setUserClosed(true);
    setSelectedEn(targetCiv);
    setListReturnTargetEn(targetCiv);
  }, []);

  useCivReturnRestore({
    restoreRequest,
    unverified,
    visibleCivs: result.civs,
    view,
    setView,
    isDesktop,
    rootRef,
    searchRef,
    resultsHeadingRef,
    onRestoreMissing,
    onRestoreTarget,
  });

  const setStickyFilterBtnNode = useCallback((node: HTMLButtonElement | null) => {
    stickyFilterBtnRef.current = node;
  }, []);

  const openFilterPanel = useCallback(
    (source: 'toolbar' | 'sticky') => {
      filterOpenSourceRef.current = source;
      filterOpenSigRef.current = filterCondSig;
      setFilterOpen(true);
    },
    [filterCondSig],
  );

  const closeFilterPanel = useCallback(() => {
    const condChanged = filterCondSig !== filterOpenSigRef.current;
    const slotEl = document.querySelector<HTMLElement>('#list .cat-toolbar-slot');
    const headerH = measureTopbarHeight();
    const toolbarOffscreen = Boolean(slotEl && slotEl.getBoundingClientRect().height > 0 && slotEl.getBoundingClientRect().bottom <= headerH);
    setFilterOpen(false);
    if (condChanged && toolbarOffscreen) {
      scrollToCatalogToolbar(slotEl);
      window.requestAnimationFrame(() => {
        (toggleRef.current ?? searchRef.current)?.focus({ preventScroll: true });
      });
      return;
    }
    window.requestAnimationFrame(() => {
      const target =
        filterOpenSourceRef.current === 'sticky'
          ? (stickyFilterBtnRef.current ?? document.querySelector<HTMLButtonElement>('#list [data-cat-mobile-filter="true"]') ?? toggleRef.current)
          : toggleRef.current;
      if (target && target.isConnected && target.getClientRects().length > 0) target.focus({ preventScroll: true });
      else focusFallbackControl(rootRef.current, searchRef.current, resultsHeadingRef.current);
    });
  }, [filterCondSig]);

  const closePreviewPanel = useCallback(() => {
    const restoreEn = activeSelectedEn;
    setUserClosed(true);
    setPreviewIntentOpen(false);
    window.requestAnimationFrame(() => {
      const target = restoreEn ? document.querySelector<HTMLButtonElement>(`#grid .card[data-civ="${CSS.escape(restoreEn)}"] .civ-preview-btn`) : null;
      if (target && target.isConnected && target.getClientRects().length > 0) target.focus({ preventScroll: true });
      else focusFallbackControl(rootRef.current, searchRef.current, resultsHeadingRef.current);
    });
  }, [activeSelectedEn]);

  const handlePreview = useCallback(
    (en: string, fromKeyboard: boolean) => {
      focusPreviewCloseRef.current = fromKeyboard || !isDesktop;
      setSelectedEn(en);
      setUserClosed(false);
      setFilterOpen(false);
      setPreviewIntentOpen(true);
    },
    [isDesktop],
  );

  useCivPanelFocus({
    filterOpen,
    detailOpen,
    activeSelectedEn,
    isDesktop,
    focusOptionSearchRef,
    focusPreviewCloseRef,
    filterPanelRef,
    filterCloseRef,
    previewPanelRef,
    detailCloseRef,
  });

  useCivListHotkeys({ filterOpen, detailOpen, narrowModalOpen, searchRef, closeFilterPanel, closePreviewPanel });

  const handleFilterDrawerKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLElement>) => {
      if (!isDesktop) trapFocusTab(event, filterPanelRef.current, DRAWER_FOCUSABLE_SELECTOR);
    },
    [isDesktop],
  );

  const handlePreviewDrawerKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLElement>) => {
      if (!isDesktop) trapFocusTab(event, previewPanelRef.current, DRAWER_FOCUSABLE_SELECTOR);
    },
    [isDesktop],
  );

  const countText = result.loading ? '加载中' : result.blocked ? '条件无效' : reqLoadError ? '加载失败' : `${result.civs.length} / ${civs.length}`;
  const unitText = result.loading ? '正在核对科技树可用性' : result.blocked ? '存在无效条件' : reqLoadError ? '科技树加载失败' : '个文明';
  const showQuickError = anyCoreTreesError && !filterOpen && !reqLoadError;
  const hasDesktopPanel = isDesktop && (filterOpen || detailOpen || (result.loading && !userClosed));

  return (
    <section ref={rootRef} id="list" className="pane">
      <CatalogShell
        current="civs"
        title="文明"
        en="Civilizations"
        metricUnit="个文明"
        metricNote="基于静态游戏数据"
        description="查文明定位、加成、特色单位与科技，按所需单位与科技组合筛选。"
        heroVariant="clean"
        contextLink={{ to: '/bonuses', icon: 'crown', label: '按文明加成反查', count: `${__CATALOG_COUNTS__.bonuses} 条` }}
        toolbar={
          <CatalogToolbar
            className="civ-toolbar"
            filterCard={
              <CivToolbarFilterCard
                filters={filters}
                isDesktop={isDesktop}
                filterCount={filterCount}
                filterOpen={filterOpen}
                context={context}
                quickRequirements={quickRequirements}
                selectedTokens={selectedTokens}
                showQuickError={showQuickError}
                retrying={anyCoreTreesPending}
                shareSearch={canonicalShareSearch}
                shareDisabled={unverified}
                searchRef={searchRef}
                toggleRef={toggleRef}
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
                count={
                  <>
                    <span id="cnt" className="cat-result-cnt num nw" role="status" aria-live="polite">
                      {countText}
                    </span>
                    <span className="cat-result-unit nw">{unitText}</span>
                  </>
                }
                actions={<CatalogViewToggle value={view} onChange={setView} />}
                activeBar={
                  active ? (
                    <CivActiveFilterBar
                      filters={filters}
                      conditions={conditions}
                      resolved={resolved}
                      hasContext={Boolean(context)}
                      onRemoveFilter={removeFilter}
                      onRemoveCondition={removeCondition}
                      onReset={reset}
                    />
                  ) : undefined
                }
              />
            }
          />
        }
        mobileQuickBar={{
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
          primaryFilterRef: toggleRef,
          onStickyFilterBtnNode: setStickyFilterBtnNode,
        }}
      />
      <span className="civ-sr" role="status" aria-live="polite" aria-atomic="true">
        {detailOpen && detail ? `正在速览${detail.zh}。` : ''}
      </span>
      <div className={`civ-layout${hasDesktopPanel ? ' has-side-panel' : ''}`}>
        <section className="civ-results ds-flex-1" aria-labelledby="civ-results-heading">
          <h2 ref={resultsHeadingRef} id="civ-results-heading" className="civ-sr" tabIndex={-1}>
            文明结果
          </h2>
          {!unverified && result.civs.length > 0 && (
            <div className="civ-results-meta">
              <p className={result.civs.length === 1 ? 'civ-hint civ-hint-top' : 'civ-hint-top'}>{HINT_TEXT}</p>
              {sortBanner && <span className="civ-sort-note nw">{sortBanner}</span>}
            </div>
          )}
          {result.loading ? (
            <div className="civ-state-box" data-testid="requirements-loading" role="status">
              <strong>正在核对科技树可用性</strong>
              <p>请稍候，核对完成后显示结果。</p>
            </div>
          ) : result.blocked ? (
            <div className="requirements-blocked civ-state-box is-error" data-testid="requirements-blocked" role="alert">
              <strong>链接中的筛选条件无效</strong>
              <p>请移除上方无效项，或清空筛选后重新查询。</p>
            </div>
          ) : reqLoadError ? (
            <div className="civ-state-box is-error" data-testid="requirements-error" role="alert">
              <strong>科技树加载失败</strong>
              <p>暂时无法核对必备条件。已保留筛选，请重试。</p>
              <button type="button" className="civ-retry-btn" onClick={resources.retry} disabled={anyCoreTreesPending}>
                重试
              </button>
            </div>
          ) : (
            <CivCatalogResults
              civs={result.civs}
              view={view}
              selectedEn={activeSelectedEn}
              previewOpen={detailOpen}
              listReturnTargetEn={listReturnTargetEn}
              detailPath={(en) => browseDetailPath(en, filters, conditions)}
              onOpenDetail={openListDetail}
              onPreview={handlePreview}
              onReset={reset}
            />
          )}
          {!unverified && result.civs.length > 1 && <p className="civ-hint">{HINT_TEXT}</p>}
        </section>
        <CivFilterPanel
          open={filterOpen}
          isDesktop={isDesktop}
          filters={filters}
          optionQuery={optionQuery}
          context={context}
          loadError={anyCoreTreesError}
          retrying={anyCoreTreesPending}
          selected={selectedTokens}
          options={options}
          optionMatchesCount={optionMatches.length}
          resultSummaryCount={countText}
          resultSummaryUnit={unitText}
          shareSearch={canonicalShareSearch}
          shareDisabled={unverified}
          closeRef={filterCloseRef}
          panelRef={filterPanelRef}
          onClose={closeFilterPanel}
          onChangeFilters={changeFilters}
          onOptionQueryChange={setOptionQuery}
          onToggleRequirement={toggleRequirement}
          onRetryLoad={resources.retry}
          onKeyDown={handleFilterDrawerKeyDown}
        />
        <CivPreviewPanel
          detail={detail}
          open={detailOpen}
          isDesktop={isDesktop}
          loadingRequirements={result.loading && !filterOpen && !userClosed}
          core={core}
          corePending={resources.core.pending}
          coreError={resources.core.error}
          detailPath={detail ? browseDetailPath(detail.en, filters, conditions) : '/civs'}
          closeRef={detailCloseRef}
          panelRef={previewPanelRef}
          onClose={closePreviewPanel}
          onOpenDetail={openListDetail}
          onOpenTool={openPreviewTool}
          onRetryCore={resources.core.retry}
          onKeyDown={handlePreviewDrawerKeyDown}
        />
      </div>
    </section>
  );
}
