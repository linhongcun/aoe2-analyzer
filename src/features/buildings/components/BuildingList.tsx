import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useEntityCatalogController } from '../../../shared/hooks/useEntityCatalogController';
import { useCatalogFilterFold } from '../../../shared/ui/CatalogShell';
import { EntityCatalogPage } from '../../../shared/ui/EntityCatalogPage';
import { prepareCatalogClearSearchFocus } from '../../../shared/utils/entityCatalogDom';
import { buildCatalogStatusAndBox } from '../../../shared/utils/entityPreviewShared';
import { useCoreTrees } from '../../../shared/utils/useCoreTrees';
import { buildBuildingCatalog, readBuildingCatalogQuery, writeBuildingCatalogQuery, type BuildingCatalogQuery } from '../logic/buildingCatalog';
import BuildingCatalogResults from './BuildingCatalogResults';
import BuildingCatalogToolbar from './BuildingCatalogToolbar';
import BuildingPreviewPanel from './BuildingPreviewPanel';
import './building-list.css';

export default function BuildingList() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const resources = useCoreTrees();
  const core = resources.core.data;
  const trees = resources.trees.data;

  const { query, invalidParams, sortInvalid, hasInvalidFilters } = useMemo(() => readBuildingCatalogQuery(params), [params]);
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
    () => (core && !hasInvalidFilters ? buildBuildingCatalog(core, query) : { total: __CATALOG_COUNTS__.buildings, items: [] }),
    [core, hasInvalidFilters, query],
  );
  const canonicalShareSearch = useMemo(() => writeBuildingCatalogQuery(query).toString(), [query]);
  const panelId = useId();

  const ctrl = useEntityCatalogController({
    catalog: 'buildings', viewStorageKey: 'b.view', defaultView: 'grid', items: catalog.items,
    getItemId: (item) => item.id, getItemLabel: (item) => item.b.zh, blockedOrLoading, canonicalShareSearch,
    gridId: 'bgrid', itemAttr: 'data-building-id', nameLinkSelector: '.b-name-link', previewButtonSelector: '.b-preview-btn',
  });

  const commitQuery = useCallback(
    (patch: Partial<BuildingCatalogQuery>) => {
      setSortNotice(false);
      setParams(writeBuildingCatalogQuery({ ...query, ...patch }, hasInvalidFilters ? params : undefined), { replace: true });
    },
    [query, hasInvalidFilters, params, setParams],
  );
  const removeFilter = useCallback((patch: Partial<BuildingCatalogQuery>) => { commitQuery(patch); ctrl.scheduleFocusGuard(); }, [commitQuery, ctrl]);
  const removeInvalidKey = useCallback((key: string) => {
    const next = new URLSearchParams(params);
    next.delete(key);
    setParams(next, { replace: true });
    ctrl.scheduleFocusGuard();
  }, [params, setParams, ctrl]);
  const reset = useCallback(() => {
    const refocusSearch = prepareCatalogClearSearchFocus(ctrl.searchRef, { focusRingOutset: 5 });
    setSortNotice(false);
    setFiltersOpen(false);
    setParams(writeBuildingCatalogQuery({ q: '', type: '', age: '', produces: '', dlc: '', sort: query.sort }), { replace: true });
    window.requestAnimationFrame(refocusSearch);
  }, [query.sort, setParams, ctrl.searchRef]);

  const closeFilters = useCallback(() => setFiltersOpen(false), []);
  const onToolbarKeyDown = useCatalogFilterFold({ open: filtersOpen, close: closeFilters, toggleRef: ctrl.toggleRef, panelRef: ctrl.panelRef });

  const unlabeledCount = (core?.buildings ?? []).filter((b) => b.dlc == null).length;
  const activeFilterCount = [query.type, query.age, query.produces, query.dlc].filter(Boolean).length;
  const { resultState, stateBox } = buildCatalogStatusAndBox({
    prefix: 'buildings', entityZh: '建筑', countUnit: '座建筑', emptyClassName: 'b-empty',
    corePending, coreError, hasInvalidFilters, matched: catalog.items.length, total: catalog.total,
    filtered: Boolean(query.q.trim() || activeFilterCount > 0), onRetry: resources.core.retry, onReset: reset,
  });

  return (
    <EntityCatalogPage
      pageId="buildings" rootRef={ctrl.rootRef} liveNotice={ctrl.liveNotice} hasSidePanel={ctrl.hasSidePanel}
      resultsHeadingId="building-results-heading" resultsHeadingRef={ctrl.resultsHeadingRef} resultsHeadingText={blockedOrLoading ? '筛选结果' : '建筑结果'}
      sortNotice={sortNotice ? <p className="ec-sort-notice" role="status">排序方式无效，已恢复默认顺序。</p> : null}
      resultsHint={<p className="ec-results-hint"><span>点卡面看速览，点名称进详情</span></p>}
      stateBox={stateBox}
      shell={{
        current: 'buildings', title: '建筑', en: 'Buildings', description: '查建造成本、工期和可生产、研究的项目。',
        toolbar: (
          <BuildingCatalogToolbar
            query={query} invalidParams={invalidParams} unlabeledCount={unlabeledCount} view={ctrl.view}
            filtersOpen={filtersOpen} panelId={panelId} resultState={resultState} blockedOrLoading={blockedOrLoading}
            shareSearch={canonicalShareSearch} searchRef={ctrl.searchRef} toggleRef={ctrl.toggleRef} panelRef={ctrl.panelRef}
            onKeyDown={onToolbarKeyDown} onToggleFilters={() => setFiltersOpen((v) => !v)} onChangeQuery={commitQuery}
            onRemoveFilter={removeFilter} onRemoveInvalid={removeInvalidKey} onReset={reset} onChangeView={ctrl.setView}
          />
        ),
        mobileQuickBar: {
          current: 'buildings', regionLabel: '快捷搜索与筛选建筑', searchLabel: '快速搜索建筑', searchPlaceholder: '搜索建筑、英文或拼音',
          primaryInputId: 'bq', query: query.q, onQueryChange: (val) => commitQuery({ q: val }), activeFilterCount,
          filterMode: 'scroll-to-panel', onFilterTrigger: () => setFiltersOpen(true), primaryFilterRef: ctrl.toggleRef,
          view: ctrl.view, onToggleView: ctrl.toggleMobileView,
        },
      }}
      results={
        <BuildingCatalogResults
          key={ctrl.view} items={catalog.items} view={ctrl.view} selectedId={ctrl.selectedId}
          previewOpen={ctrl.previewOpen} returnTargetId={ctrl.returnTargetId}
          onOpenDetail={ctrl.openDetail} onPreview={ctrl.openPreview}
        />
      }
      preview={
        <BuildingPreviewPanel
          entry={ctrl.activeItem} open={ctrl.previewOpen} isDesktop={ctrl.isDesktop} core={core} trees={trees}
          treesError={resources.trees.error} panelRef={ctrl.previewPanelRef} closeRef={ctrl.previewCloseRef}
          onClose={ctrl.closePreview} onOpenDetail={ctrl.openDetail} onOpenTool={ctrl.openTool} onRetryTrees={resources.trees.retry}
        />
      }
    />
  );
}
