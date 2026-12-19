import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import type { CatalogResultState } from '../../../domain/catalogResultCount';
import { useEntityCatalogController } from '../../../shared/hooks/useEntityCatalogController';
import { useCatalogFilterFold } from '../../../shared/ui/CatalogShell';
import { EntityCatalogPage, type EntityCatalogPageProps } from '../../../shared/ui/EntityCatalogPage';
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
  const resources = useCoreTrees();
  const core = resources.core.data;
  const trees = resources.trees.data;

  const validBuildingIdSet = useMemo(() => (core ? new Set(techBuildingOptions(core.techs)) : null), [core]);
  const { query, invalidParams, sortInvalid, hasInvalidFilters } = useMemo(
    () => readTechCatalogQuery(params, validBuildingIdSet),
    [params, validBuildingIdSet],
  );
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sortNotice, setSortNotice] = useState(false);
  if (sortInvalid && !hasInvalidFilters && !sortNotice) setSortNotice(true);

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
  const canonicalShareSearch = useMemo(() => writeTechCatalogQuery(query).toString(), [query]);
  const panelId = useId();

  const ctrl = useEntityCatalogController({
    catalog: 'techs',
    viewStorageKey: 't.view',
    defaultView: 'compact',
    items: catalog.items,
    getItemId: (item) => String(item.id),
    getItemLabel: (item) => item.zh,
    blockedOrLoading,
    canonicalShareSearch,
    gridId: 'tgrid',
    itemAttr: 'data-tech-id',
    nameLinkSelector: '.tech-name-link',
    previewButtonSelector: '.tech-preview-btn',
  });

  const commitQuery = useCallback(
    (patch: Partial<TechCatalogQuery>) => {
      setSortNotice(false);
      setParams(writeTechCatalogQuery({ ...query, ...patch }, hasInvalidFilters ? params : undefined), { replace: true });
    },
    [query, hasInvalidFilters, params, setParams],
  );
  const removeFilter = useCallback(
    (patch: Partial<TechCatalogQuery>) => {
      commitQuery(patch);
      ctrl.scheduleFocusGuard();
    },
    [commitQuery, ctrl],
  );
  const removeInvalidKey = useCallback(
    (key: string) => {
      const next = new URLSearchParams(params);
      next.delete(key);
      setParams(next, { replace: true });
      ctrl.scheduleFocusGuard();
    },
    [params, setParams, ctrl],
  );
  const reset = useCallback(() => {
    setSortNotice(false);
    setFiltersOpen(false);
    setParams(writeTechCatalogQuery({ q: '', type: '', age: '', building: '', release: '', sort: query.sort }), { replace: true });
    window.requestAnimationFrame(() => ctrl.searchRef.current?.focus());
  }, [query.sort, setParams, ctrl.searchRef]);

  const closeFilters = useCallback(() => setFiltersOpen(false), []);
  const onToolbarKeyDown = useCatalogFilterFold({ open: filtersOpen, close: closeFilters, toggleRef: ctrl.toggleRef, panelRef: ctrl.panelRef });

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

  const stateBox: EntityCatalogPageProps['stateBox'] = corePending
    ? { kind: 'loading', title: '正在读取科技资料…', testId: 'techs-loading' }
    : coreError
      ? {
          kind: 'error',
          title: '科技资料加载失败',
          body: '已保留筛选条件，请检查网络后重试。',
          actionLabel: '重试',
          onAction: resources.core.retry,
          testId: 'techs-error',
        }
      : hasInvalidFilters
        ? {
            kind: 'invalid',
            title: '链接中的筛选条件有误',
            body: '请移除上方无效条件，或清空筛选后再试。',
            actionLabel: '清空筛选',
            onAction: reset,
            testId: 'techs-invalid',
          }
        : catalog.items.length === 0
          ? {
              kind: 'empty',
              title: '没有符合条件的科技',
              body: '移除一项条件，或清空筛选后再试。',
              actionLabel: '清空筛选',
              onAction: reset,
              className: 'tech-empty',
              testId: 'techs-empty',
            }
          : null;

  return (
    <EntityCatalogPage
      pageId="techs"
      rootRef={ctrl.rootRef}
      liveNotice={ctrl.liveNotice}
      hasSidePanel={ctrl.hasSidePanel}
      resultsHeadingId="tech-results-heading"
      resultsHeadingRef={ctrl.resultsHeadingRef}
      resultsHeadingText={blockedOrLoading ? '筛选结果' : '科技结果'}
      sortNotice={
        sortNotice ? (
          <p className="ec-sort-notice" role="status">
            排序方式无效，已恢复默认顺序。
          </p>
        ) : null
      }
      resultsHint={
        <p className="ec-results-hint">
          <span>点卡面看速览，点名称进详情</span>
        </p>
      }
      stateBox={stateBox}
      shell={{
        current: 'techs',
        title: '科技',
        en: 'Technologies',
        description: '查科技效果、研究投入和适用文明。',
        toolbar: (
          <TechCatalogToolbar
            query={query}
            invalidParams={invalidParams}
            core={core}
            buildingIds={catalog.buildingIds}
            unlabeledCount={unlabeledCount}
            view={ctrl.view}
            filtersOpen={filtersOpen}
            panelId={panelId}
            resultState={resultState}
            blockedOrLoading={blockedOrLoading}
            shareSearch={canonicalShareSearch}
            searchRef={ctrl.searchRef}
            toggleRef={ctrl.toggleRef}
            panelRef={ctrl.panelRef}
            onKeyDown={onToolbarKeyDown}
            onToggleFilters={() => setFiltersOpen((v) => !v)}
            onChangeQuery={commitQuery}
            onRemoveFilter={removeFilter}
            onRemoveInvalid={removeInvalidKey}
            onReset={reset}
            onChangeView={ctrl.setView}
          />
        ),
        mobileQuickBar: {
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
          primaryFilterRef: ctrl.toggleRef,
          view: ctrl.view,
          onToggleView: ctrl.toggleMobileView,
        },
      }}
      results={
        core ? (
          <TechCatalogResults
            key={ctrl.view}
            items={catalog.items}
            core={core}
            view={ctrl.view}
            selectedId={ctrl.selectedId}
            previewOpen={ctrl.previewOpen}
            returnTargetId={ctrl.returnTargetId}
            onOpenDetail={ctrl.openDetail}
            onPreview={ctrl.openPreview}
          />
        ) : null
      }
      preview={
        <TechPreviewPanel
          tech={ctrl.activeItem}
          open={ctrl.previewOpen}
          isDesktop={ctrl.isDesktop}
          core={core}
          trees={trees}
          treesError={resources.trees.error}
          panelRef={ctrl.previewPanelRef}
          closeRef={ctrl.previewCloseRef}
          onClose={ctrl.closePreview}
          onOpenDetail={ctrl.openDetail}
          onOpenTool={ctrl.openTool}
          onRetryTrees={resources.trees.retry}
        />
      }
    />
  );
}
