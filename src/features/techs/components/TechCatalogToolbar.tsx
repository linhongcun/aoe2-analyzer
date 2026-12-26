import { useMemo, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react';
import type { Core } from '../../../data';
import type { CatalogResultState } from '../../../domain/catalogResultCount';
import { DLCS } from '../../../domain/dlc';
import { AGE_ZH } from '../../../domain/ratings';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { BuildingThumb } from '../../../shared/ui/art';
import { CatalogFilterToggle, CatalogHelp, CatalogResultBar, CatalogResultCount, CatalogToolbar, CatalogViewToggle, type CatalogHelpItem } from '../../../shared/ui/CatalogShell';
import { EntityActiveFilterBar, EntityCopyFilterLink, EntitySearchBox, EntitySortGroup, type EntityActiveChip } from '../../../shared/ui/EntityCatalogParts';
import { EntityOptionPicker, type EntityOptionItem } from '../../../shared/ui/EntityOptionPicker';
import { Icon } from '../../../shared/ui/Icon';
import { isCatalogResultFilteredEmpty } from '../../../shared/utils/entityPreviewShared';
import { TECH_SORT_OPTIONS, TECH_TYPE_OPTIONS, TECH_TYPE_ZH, type TechCatalogQuery, type TechInvalidParam } from '../logic/techCatalog';

const TECH_HELP_ITEMS: readonly CatalogHelpItem[] = [
  { title: '交互说明', body: '点卡面看速览，点中英文名称进详情。' },
  { title: '费用与版本口径', body: '默认按首发版本排列。目录费用不含文明折扣。免费更新指推出方式，研究仍可能需要资源。' },
  { title: '主研究建筑', body: '主研究建筑不含替代地点。替代地点仍在对应建筑清单中保留。' },
];

const releaseLabelForChip = (v: string) => (v === 'update' ? '免费更新' : v === 'none' ? '未标注' : (DLCS[+v]?.zh ?? v));

interface TechCatalogToolbarProps {
  query: TechCatalogQuery; invalidParams: readonly TechInvalidParam[]; core: Core | null;
  buildingIds: readonly number[]; unlabeledCount: number; view: 'grid' | 'compact';
  filtersOpen: boolean; panelId: string; resultState: CatalogResultState; blockedOrLoading: boolean;
  shareSearch: string; searchRef: RefObject<HTMLInputElement>; toggleRef: RefObject<HTMLButtonElement>; panelRef: RefObject<HTMLDivElement>;
  onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => void; onToggleFilters: () => void;
  onChangeQuery: (patch: Partial<TechCatalogQuery>) => void; onRemoveFilter: (patch: Partial<TechCatalogQuery>) => void;
  onRemoveInvalid: (key: string) => void; onReset: () => void; onChangeView: (view: 'grid' | 'compact') => void;
}

export default function TechCatalogToolbar({
  query, invalidParams, core, buildingIds, unlabeledCount, view, filtersOpen, panelId, resultState, blockedOrLoading,
  shareSearch, searchRef, toggleRef, panelRef, onKeyDown, onToggleFilters, onChangeQuery, onRemoveFilter, onRemoveInvalid, onReset, onChangeView,
}: TechCatalogToolbarProps) {
  const secondaryCount = [query.age, query.building, query.release].filter(Boolean).length;
  const qTrim = query.q.trim();
  const typeZh = query.type ? (TECH_TYPE_ZH[query.type] ?? query.type) : '';
  const ageZh = query.age ? (AGE_ZH[+query.age] ?? query.age) : '';
  const bZh = query.building ? (core?.buildingById[Number(query.building)]?.zh ?? query.building) : '';
  const relZh = query.release ? releaseLabelForChip(query.release) : '';
  const buildingOptions = useMemo<EntityOptionItem[]>(() => {
    const items: EntityOptionItem[] = [
      {
        value: '',
        label: '不限',
        keywords: ['不限', 'buxian', 'bx', 'all'],
        icon: (
          <span className="eop-all-ico" aria-hidden="true">
            <Icon name="layout-grid" />
          </span>
        ),
      },
    ];
    for (const bid of buildingIds) {
      const b = core?.buildingById[bid];
      items.push({
        value: String(bid),
        label: b?.zh ?? String(bid),
        en: b?.en,
        py: b?.py,
        pyi: b?.pyi,
        icon: <BuildingThumb pic={b?.pic} />,
        dataAttrs: { 'data-building': String(bid) },
      });
    }
    return items;
  }, [buildingIds, core]);

  const activeChips: EntityActiveChip[] = [
    qTrim && { key: 'q', label: `搜索 · “${qTrim}”`, removeLabel: `移除搜索${qTrim}`, onRemove: () => onRemoveFilter({ q: '' }) },
    query.type && { key: 'type', label: `类别 · ${typeZh}`, removeLabel: `移除类别${typeZh}`, onRemove: () => onRemoveFilter({ type: '' }) },
    query.age && { key: 'age', label: `时代 · ${ageZh}`, removeLabel: `移除时代${ageZh}`, onRemove: () => onRemoveFilter({ age: '' }) },
    query.building && { key: 'building', label: `主研究建筑 · ${bZh}`, removeLabel: `移除主研究建筑${bZh}`, onRemove: () => onRemoveFilter({ building: '' }) },
    query.release && { key: 'release', label: `首发版本 · ${relZh}`, removeLabel: `移除首发版本${relZh}`, onRemove: () => onRemoveFilter({ release: '' }) },
  ].filter((x): x is EntityActiveChip => Boolean(x));

  const invalidChipItems = invalidParams.map((item) => ({ key: `inv-${item.key}`, label: item.label, dimLabel: item.dimLabel, onRemove: () => onRemoveInvalid(item.key) }));

  return (
    <CatalogToolbar
      className="tech-filters"
      onKeyDown={onKeyDown}
      filterCard={
        <>
          <div className="ec-toolbar-top">
            <EntitySearchBox id="tq" label="搜索科技、拼音、效果或别名" placeholder="搜索科技、拼音、效果或别名" mobilePlaceholder="搜索科技" value={query.q} onChange={(val) => onChangeQuery({ q: val })} inputRef={searchRef} />
            <div className="ec-toolbar-actions">
              <EntitySortGroup value={query.sort} options={TECH_SORT_OPTIONS} onChange={(val) => onChangeQuery({ sort: val })} />
              <EntityCopyFilterLink shareSearch={shareSearch} disabled={blockedOrLoading} />
            </div>
          </div>
          <div className="tech-filters-primary">
            <div id="tt" className="tech-chips" role="group" aria-label="科技类别">
              {TECH_TYPE_OPTIONS.map(([value, label]) => (
                <button key={label} type="button" data-v={value} className={query.type === value ? 'on' : undefined} aria-pressed={query.type === value} onClick={() => onChangeQuery({ type: value })}>
                  {label}
                </button>
              ))}
            </div>
            <CatalogFilterToggle ref={toggleRef} count={secondaryCount} open={filtersOpen} controls={panelId} onClick={onToggleFilters} />
          </div>
          <div ref={panelRef} id={panelId} className="cat-filter-panel tech-secondary" data-open={filtersOpen ? 'true' : 'false'}>
            <div className="tech-field">
              <label htmlFor="ta">时代</label>
              <AgePicker variant="popover" widthMode="auto" id="ta" label="时代" value={query.age} options={[{ value: '', label: '不限' }, ...buildAgeOptions()]} onChange={(val) => onChangeQuery({ age: val })} />
            </div>
            <div className="tech-field">
              <label htmlFor="tb">主研究建筑</label>
              <EntityOptionPicker
                id="tb"
                label="主研究建筑"
                dialogTitle="选择主研究建筑"
                searchable
                searchPlaceholder="搜索建筑、英文或拼音"
                searchAriaLabel="搜索主研究建筑"
                emptySearchText="没有匹配的建筑"
                popoverPreset="building"
                widthMode="auto"
                triggerClassName={query.building ? 'is-on' : undefined}
                value={query.building}
                options={buildingOptions}
                onChange={(val) => onChangeQuery({ building: val })}
              />
            </div>
            <label className="tech-field">
              <span>首发版本</span>
              <select id="tdlc" className={query.release ? 'is-on' : undefined} value={query.release} onChange={(e) => onChangeQuery({ release: e.target.value })}>
                <option value="">不限</option>
                {DLCS.map((item, i) => <option key={item.en} value={String(i)}>{item.zh}</option>)}
                <option value="update">免费更新</option>
                <option value="none">{`未标注（当前 ${unlabeledCount}）`}</option>
              </select>
            </label>
          </div>
        </>
      }
      resultBar={
        <CatalogResultBar
          count={<CatalogResultCount id="tcnt" state={resultState} />}
          scopeNote="默认按首发版本排序"
          help={<CatalogHelp items={TECH_HELP_ITEMS} />}
          actions={<CatalogViewToggle value={view} onChange={onChangeView} />}
          activeBar={
            <EntityActiveFilterBar
              chips={activeChips}
              invalidParams={invalidChipItems}
              showReset={!isCatalogResultFilteredEmpty(resultState, blockedOrLoading)}
              onReset={onReset}
            />
          }
        />
      }
    />
  );
}
