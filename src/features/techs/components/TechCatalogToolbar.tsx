import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from 'react';
import type { Core } from '../../../data';
import { DLCS } from '../../../domain/dlc';
import { AGE_ZH } from '../../../domain/ratings';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import {
  CatalogFilterToggle,
  CatalogHelp,
  CatalogResultBar,
  CatalogToolbar,
  CatalogViewToggle,
  type CatalogHelpItem,
} from '../../../shared/ui/CatalogShell';
import {
  EntityActiveFilterBar,
  EntityCopyFilterLink,
  EntitySearchBox,
  EntitySortGroup,
  type EntityActiveChip,
} from '../../../shared/ui/EntityCatalogParts';
import {
  TECH_SORT_OPTIONS,
  TECH_TYPE_OPTIONS,
  TECH_TYPE_ZH,
  type TechCatalogQuery,
  type TechInvalidParam,
} from '../logic/techCatalog';

const TECH_HELP_ITEMS: readonly CatalogHelpItem[] = [
  { title: '交互说明', body: '点卡面看速览，点中英文名称进详情。' },
  {
    title: '费用与版本口径',
    body: '默认按首发版本排列。目录费用不含文明折扣。免费更新指推出方式，研究仍可能需要资源。',
  },
  { title: '主研究建筑', body: '主研究建筑不含替代地点。替代地点仍在对应建筑清单中保留。' },
];

function releaseLabelForChip(value: string): string {
  if (value === 'update') return '免费更新';
  if (value === 'none') return '未标注';
  return DLCS[+value]?.zh ?? value;
}

interface TechCatalogToolbarProps {
  query: TechCatalogQuery;
  invalidParams: readonly TechInvalidParam[];
  core: Core | null;
  buildingIds: readonly number[];
  unlabeledCount: number;
  view: 'grid' | 'compact';
  filtersOpen: boolean;
  panelId: string;
  countText: string;
  blockedOrLoading: boolean;
  shareSearch: string;
  searchRef: RefObject<HTMLInputElement>;
  toggleRef: RefObject<HTMLButtonElement>;
  panelRef: RefObject<HTMLDivElement>;
  onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => void;
  onToggleFilters: () => void;
  onChangeQuery: (patch: Partial<TechCatalogQuery>) => void;
  onRemoveFilter: (patch: Partial<TechCatalogQuery>) => void;
  onRemoveInvalid: (key: string) => void;
  onReset: () => void;
  onChangeView: (view: 'grid' | 'compact') => void;
}

export default function TechCatalogToolbar({
  query,
  invalidParams,
  core,
  buildingIds,
  unlabeledCount,
  view,
  filtersOpen,
  panelId,
  countText,
  blockedOrLoading,
  shareSearch,
  searchRef,
  toggleRef,
  panelRef,
  onKeyDown,
  onToggleFilters,
  onChangeQuery,
  onRemoveFilter,
  onRemoveInvalid,
  onReset,
  onChangeView,
}: TechCatalogToolbarProps) {
  const secondaryCount = [query.age, query.building, query.release].filter(Boolean).length;
  const buildingLabel = (rawId: string) => core?.buildingById[Number(rawId)]?.zh ?? rawId;

  const activeChips: EntityActiveChip[] = [
    ...(query.q.trim()
      ? [{ key: 'q', label: `搜索 · “${query.q.trim()}”`, removeLabel: `移除搜索${query.q.trim()}`, onRemove: () => onRemoveFilter({ q: '' }) }]
      : []),
    ...(query.type
      ? [
          {
            key: 'type',
            label: `类别 · ${TECH_TYPE_ZH[query.type] ?? query.type}`,
            removeLabel: `移除类别${TECH_TYPE_ZH[query.type] ?? query.type}`,
            onRemove: () => onRemoveFilter({ type: '' }),
          },
        ]
      : []),
    ...(query.age
      ? [
          {
            key: 'age',
            label: `时代 · ${AGE_ZH[+query.age] ?? query.age}`,
            removeLabel: `移除时代${AGE_ZH[+query.age] ?? query.age}`,
            onRemove: () => onRemoveFilter({ age: '' }),
          },
        ]
      : []),
    ...(query.building
      ? [
          {
            key: 'building',
            label: `主研究建筑 · ${buildingLabel(query.building)}`,
            removeLabel: `移除主研究建筑${buildingLabel(query.building)}`,
            onRemove: () => onRemoveFilter({ building: '' }),
          },
        ]
      : []),
    ...(query.release
      ? [
          {
            key: 'release',
            label: `首发版本 · ${releaseLabelForChip(query.release)}`,
            removeLabel: `移除首发版本${releaseLabelForChip(query.release)}`,
            onRemove: () => onRemoveFilter({ release: '' }),
          },
        ]
      : []),
  ];

  const invalidChipItems = invalidParams.map((item) => ({
    key: `inv-${item.key}`,
    label: item.label,
    dimLabel: item.dimLabel,
    onRemove: () => onRemoveInvalid(item.key),
  }));

  return (
    <CatalogToolbar
      className="tech-filters"
      onKeyDown={onKeyDown}
      filterCard={
        <>
          <div className="ec-toolbar-top">
            <EntitySearchBox
              id="tq"
              label="搜索科技、拼音、效果或别名"
              placeholder="搜索科技、拼音、效果或别名"
              mobilePlaceholder="搜索科技"
              value={query.q}
              onChange={(val) => onChangeQuery({ q: val })}
              inputRef={searchRef}
            />
            <div className="ec-toolbar-actions">
              <EntitySortGroup value={query.sort} options={TECH_SORT_OPTIONS} onChange={(val) => onChangeQuery({ sort: val })} />
              <EntityCopyFilterLink shareSearch={shareSearch} disabled={blockedOrLoading} />
            </div>
          </div>
          <div className="tech-filters-primary">
            <div id="tt" className="tech-chips" role="group" aria-label="科技类别">
              {TECH_TYPE_OPTIONS.map(([value, label]) => (
                <button
                  key={label}
                  type="button"
                  data-v={value}
                  className={query.type === value ? 'on' : undefined}
                  aria-pressed={query.type === value}
                  onClick={() => onChangeQuery({ type: value })}
                >
                  {label}
                </button>
              ))}
            </div>
            <CatalogFilterToggle ref={toggleRef} count={secondaryCount} open={filtersOpen} controls={panelId} onClick={onToggleFilters} />
          </div>
          <div ref={panelRef} id={panelId} className="cat-filter-panel tech-secondary" data-open={filtersOpen ? 'true' : 'false'}>
            <div className="tech-field">
              <label htmlFor="ta">时代</label>
              <AgePicker
                variant="popover"
                widthMode="auto"
                id="ta"
                label="时代"
                value={query.age}
                options={[{ value: '', label: '不限' }, ...buildAgeOptions()]}
                onChange={(val) => onChangeQuery({ age: val })}
              />
            </div>
            <label className="tech-field">
              <span>主研究建筑</span>
              <select
                id="tb"
                className={query.building ? 'is-on' : undefined}
                value={query.building}
                onChange={(e) => onChangeQuery({ building: e.target.value })}
              >
                <option value="">不限</option>
                {buildingIds.map((bid) => (
                  <option key={bid} value={String(bid)}>
                    {core?.buildingById[bid]?.zh ?? String(bid)}
                  </option>
                ))}
              </select>
            </label>
            <label className="tech-field">
              <span>首发版本</span>
              <select
                id="tdlc"
                className={query.release ? 'is-on' : undefined}
                value={query.release}
                onChange={(e) => onChangeQuery({ release: e.target.value })}
              >
                <option value="">不限</option>
                {DLCS.map((item, index) => (
                  <option key={item.en} value={String(index)}>
                    {item.zh}
                  </option>
                ))}
                <option value="update">免费更新</option>
                <option value="none">{`未标注（当前 ${unlabeledCount}）`}</option>
              </select>
            </label>
          </div>
        </>
      }
      resultBar={
        <CatalogResultBar
          count={
            <span id="tcnt" className="cat-result-cnt" role="status" aria-live="polite">
              <span className="num nw">{countText}</span>
              {!blockedOrLoading && (
                <>
                  {' '}
                  <span className="cat-result-unit nw">项科技</span>
                </>
              )}
            </span>
          }
          help={<CatalogHelp items={TECH_HELP_ITEMS} />}
          actions={<CatalogViewToggle value={view} onChange={onChangeView} />}
          activeBar={<EntityActiveFilterBar chips={activeChips} invalidParams={invalidChipItems} onReset={onReset} />}
        />
      }
    />
  );
}
