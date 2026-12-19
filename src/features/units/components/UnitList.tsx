import { useCallback, useEffect, useId, useMemo, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import type { CatalogResultState } from '../../../domain/catalogResultCount';
import { useEntityCatalogController } from '../../../shared/hooks/useEntityCatalogController';
import { useCatalogFilterFold } from '../../../shared/ui/CatalogShell';
import { EntityCatalogPage, type EntityCatalogPageProps } from '../../../shared/ui/EntityCatalogPage';
import { useCoreTrees } from '../../../shared/utils/useCoreTrees';
import { buildUnitCatalog, readUnitCatalogQuery, writeUnitCatalogQuery, type UnitCatalogQuery } from '../logic/unitCatalog';
import UnitCatalogResults from './UnitCatalogResults';
import UnitCatalogToolbar from './UnitCatalogToolbar';
import UnitPreviewPanel from './UnitPreviewPanel';
import './unit-list.css';

export default function UnitList() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const resources = useCoreTrees();
  const core = resources.core.data;
  const trees = resources.trees.data;

  const { query, invalidParams, sortInvalid, hasInvalidFilters } = useMemo(() => readUnitCatalogQuery(params), [params]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sortNotice, setSortNotice] = useState(false);
  const [selectedTierByFamily, setSelectedTierByFamily] = useState<Record<string, number>>({});
  const [returnTarget, setReturnTarget] = useState<{ familyId: string; tierName?: string } | null>(null);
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
    () => (core && !hasInvalidFilters ? buildUnitCatalog(core, query) : { total: __CATALOG_COUNTS__.units, items: [] }),
    [core, hasInvalidFilters, query],
  );
  const canonicalShareSearch = useMemo(() => writeUnitCatalogQuery(query).toString(), [query]);
  const panelId = useId();

  const onRestoreMissing = useCallback(() => setReturnTarget(null), []);
  const onRestoreTarget = useCallback(
    (familyId: string, actualUnitId?: number) => {
      const tierUnit = actualUnitId !== undefined ? core?.unitById[actualUnitId] : undefined;
      if (actualUnitId !== undefined) setSelectedTierByFamily((prev) => ({ ...prev, [familyId]: actualUnitId }));
      setReturnTarget({ familyId, tierName: tierUnit?.zh });
    },
    [core],
  );

  const ctrl = useEntityCatalogController({
    catalog: 'units',
    viewStorageKey: 'u.view',
    defaultView: 'compact',
    items: catalog.items,
    getItemId: (item) => item.familyId,
    getItemLabel: (item) => item.u.zh,
    blockedOrLoading,
    canonicalShareSearch,
    gridId: 'ugrid',
    itemAttr: 'data-family-id',
    nameLinkSelector: '.unit-name-link',
    previewButtonSelector: '.unit-preview-btn',
    onRestoreMissing,
    onRestoreTarget,
  });

  const activeEntry = ctrl.activeItem;
  const preferredTierId = activeEntry ? selectedTierByFamily[activeEntry.familyId] : undefined;
  if (activeEntry && preferredTierId !== undefined && !activeEntry.matchedTiers.some((tier) => tier.unit.id === preferredTierId)) {
    setSelectedTierByFamily((prev) => ({ ...prev, [activeEntry.familyId]: activeEntry.u.id }));
    ctrl.setLiveNotice(`原兵阶不再符合条件，已切换为${activeEntry.u.zh}。`);
  }
  const activeUnit = activeEntry
    ? (activeEntry.matchedTiers.find((tier) => tier.unit.id === selectedTierByFamily[activeEntry.familyId])?.unit ?? activeEntry.u)
    : null;
  const effectiveReturnTarget = ctrl.returnTargetId
    ? returnTarget?.familyId === ctrl.returnTargetId
      ? returnTarget
      : { familyId: ctrl.returnTargetId }
    : null;

  const commitQuery = useCallback(
    (patch: Partial<UnitCatalogQuery>) => {
      setSortNotice(false);
      setParams(writeUnitCatalogQuery({ ...query, ...patch }, hasInvalidFilters ? params : undefined), { replace: true });
    },
    [query, hasInvalidFilters, params, setParams],
  );
  const removeFilter = useCallback(
    (patch: Partial<UnitCatalogQuery>) => {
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
    setParams(writeUnitCatalogQuery({ q: '', civ: '', role: '', age: '', type: '', dlc: '', sort: query.sort }), { replace: true });
    window.requestAnimationFrame(() => ctrl.searchRef.current?.focus());
  }, [query.sort, setParams, ctrl.searchRef]);

  const handleOpenDetail = useCallback(
    (familyId: string, actualUnitId: number, to: string, event: ReactMouseEvent<HTMLAnchorElement>) => ctrl.openDetail(familyId, to, event, actualUnitId),
    [ctrl],
  );
  const handleOpenTool = useCallback(
    (familyId: string, actualUnitId: number, to: string, event: ReactMouseEvent<HTMLAnchorElement>) => ctrl.openTool(familyId, to, event, actualUnitId),
    [ctrl],
  );
  const handlePreview = useCallback(
    (familyId: string, fromKeyboard: boolean) => {
      setReturnTarget(null);
      ctrl.openPreview(familyId, fromKeyboard);
    },
    [ctrl],
  );

  const closeFilters = useCallback(() => setFiltersOpen(false), []);
  const onToolbarKeyDown = useCatalogFilterFold({ open: filtersOpen, close: closeFilters, toggleRef: ctrl.toggleRef, panelRef: ctrl.panelRef });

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

  const stateBox: EntityCatalogPageProps['stateBox'] = corePending
    ? { kind: 'loading', title: '正在读取单位资料…', testId: 'units-loading' }
    : coreError
      ? {
          kind: 'error',
          title: '单位资料加载失败',
          body: '已保留筛选条件，请检查网络后重试。',
          actionLabel: '重试',
          onAction: resources.core.retry,
          testId: 'units-error',
        }
      : hasInvalidFilters
        ? {
            kind: 'invalid',
            title: '链接中的筛选条件有误',
            body: '请移除上方无效条件，或清空筛选后再试。',
            actionLabel: '清空筛选',
            onAction: reset,
            testId: 'units-invalid',
          }
        : catalog.items.length === 0
          ? {
              kind: 'empty',
              title: '没有符合条件的单位',
              body: '移除一项条件，或清空筛选后再试。',
              actionLabel: '清空筛选',
              onAction: reset,
              className: 'unit-filter-empty',
              testId: 'units-empty',
            }
          : null;

  return (
    <EntityCatalogPage
      pageId="units"
      rootRef={ctrl.rootRef}
      liveNotice={ctrl.liveNotice}
      hasSidePanel={ctrl.hasSidePanel && activeUnit !== null}
      resultsHeadingId="unit-results-heading"
      resultsHeadingRef={ctrl.resultsHeadingRef}
      resultsHeadingText={blockedOrLoading ? '筛选结果' : '单位结果'}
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
        current: 'units',
        title: '单位',
        en: 'Units',
        description: '按系列查属性、造价和训练条件。',
        toolbar: (
          <UnitCatalogToolbar
            query={query}
            invalidParams={invalidParams}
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
          primaryFilterRef: ctrl.toggleRef,
          view: ctrl.view,
          onToggleView: ctrl.toggleMobileView,
        },
      }}
      results={
        core ? (
          <UnitCatalogResults
            key={ctrl.view}
            items={catalog.items}
            core={core}
            civ={query.civ}
            view={ctrl.view}
            selectedFamilyId={ctrl.selectedId}
            previewOpen={ctrl.previewOpen && activeUnit !== null}
            activeTierNameByFamily={activeTierNameByFamily}
            returnTarget={effectiveReturnTarget}
            onOpenDetail={handleOpenDetail}
            onPreview={handlePreview}
          />
        ) : null
      }
      preview={
        <UnitPreviewPanel
          entry={activeEntry}
          activeUnit={activeUnit}
          open={ctrl.previewOpen && activeUnit !== null}
          isDesktop={ctrl.isDesktop}
          core={core}
          trees={trees}
          treesPending={resources.trees.pending}
          treesError={resources.trees.error}
          filterCiv={query.civ}
          filterAge={query.age}
          panelRef={ctrl.previewPanelRef}
          closeRef={ctrl.previewCloseRef}
          onClose={ctrl.closePreview}
          onSelectTier={(unitId) => {
            if (!activeEntry) return;
            setSelectedTierByFamily((prev) => ({ ...prev, [activeEntry.familyId]: unitId }));
          }}
          onOpenDetail={handleOpenDetail}
          onOpenTool={handleOpenTool}
          onRetryTrees={resources.trees.retry}
        />
      }
    />
  );
}
