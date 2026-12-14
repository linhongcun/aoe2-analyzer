/** 地图目录工具栏：资料覆盖四格、范围释义、搜索/类型/人数/排序/复制筛选链接、结果计数与已选条件芯片条。 */
import { useState, type CompositionEvent as ReactCompositionEvent, type RefObject } from 'react';
import { formatMapInt } from '../../../domain/mapMetricFormat';
import type { MapMatchSize } from '../../../domain/mapModelTypes';
import { MAP_MATCH_SIZES } from '../../../domain/mapSpatial';
import { CatalogViewToggle } from '../../../shared/ui/CatalogShell';
import { Icon, type IconName } from '../../../shared/ui/Icon';
import {
  getCoverageScopeNote,
  MAP_GROUP_LABELS,
  MAP_GROUP_ORDER,
  type MapCatalogFilterState,
  type MapCatalogInvalidParam,
  type MapCatalogSort,
  type MapCoverageCounts,
  type MapCoverageFilter,
  type MapGroupKey,
  type MapInvalidDimKey,
} from '../mapCatalogParams';
import { MapShareCopyControl } from './MapShareCopyControl';

interface CoverageCardDef {
  readonly key: MapCoverageFilter | 'featured';
  readonly title: string;
  readonly sub: string;
  readonly icon: IconName;
  readonly isToggle?: boolean;
}

const COVERAGE_CARDS: readonly CoverageCardDef[] = [
  { key: 'all', title: '全部地图', sub: '标准随机地图', icon: 'map' },
  { key: 'model', title: '有物理模型', sub: '按人数查资源和距离', icon: 'chart-scatter' },
  { key: 'basic', title: '仅基础资料', sub: '特点与地形侦察', icon: 'book-open' },
  { key: 'featured', title: '站内精选', sub: '可与其他条件叠加', icon: 'flag', isToggle: true },
];

export type MapRemovableChipKey = 'q' | 'coverage' | 'featured' | 'group' | 'forSize';

export interface MapCatalogToolbarProps {
  readonly toolbarSlotRef: RefObject<HTMLDivElement>;
  readonly searchRef: RefObject<HTMLInputElement>;
  readonly resultsHeadingRef: RefObject<HTMLHeadingElement>;
  readonly filterTriggerRef: RefObject<HTMLButtonElement>;
  readonly isDesktop: boolean;
  readonly state: MapCatalogFilterState;
  readonly counts: MapCoverageCounts;
  readonly matchCount: number;
  readonly totalCount: number;
  readonly view: 'grid' | 'compact';
  readonly canonicalSearch: string;
  readonly invalidParams: readonly MapCatalogInvalidParam[];
  readonly activeFilterCount: number;
  readonly filterOpen: boolean;
  readonly onUpdateFilter: (patch: Partial<MapCatalogFilterState>) => void;
  readonly onChangeView: (view: 'grid' | 'compact') => void;
  readonly onOpenFilterDrawer: () => void;
  readonly onRemoveChip: (key: MapRemovableChipKey) => void;
  readonly onRemoveInvalid: (key: MapInvalidDimKey) => void;
  readonly onClearFilters: () => void;
}

export function MapCatalogToolbar({
  toolbarSlotRef,
  searchRef,
  resultsHeadingRef,
  filterTriggerRef,
  isDesktop,
  state,
  counts,
  matchCount,
  totalCount,
  view,
  canonicalSearch,
  invalidParams,
  activeFilterCount,
  filterOpen,
  onUpdateFilter,
  onChangeView,
  onOpenFilterDrawer,
  onRemoveChip,
  onRemoveInvalid,
  onClearFilters,
}: MapCatalogToolbarProps) {
  const [composing, setComposing] = useState(false);
  const [imeDraft, setImeDraft] = useState('');
  const hasInvalid = invalidParams.length > 0;

  const handleCompStart = (event: ReactCompositionEvent<HTMLInputElement>) => {
    setComposing(true);
    setImeDraft(event.currentTarget.value);
  };

  const handleCompEnd = (event: ReactCompositionEvent<HTMLInputElement>) => {
    setComposing(false);
    const committed = event.currentTarget.value;
    setImeDraft('');
    if (committed !== state.q) onUpdateFilter({ q: committed });
  };

  const chips: { readonly key: MapRemovableChipKey; readonly label: string; readonly removeLabel: string }[] = [];
  if (state.q.trim()) {
    chips.push({ key: 'q', label: `搜索：${state.q.trim()}`, removeLabel: '移除搜索词' });
  }
  if (state.coverage !== 'all') {
    const covLabel = state.coverage === 'model' ? '有物理模型' : '仅基础资料';
    chips.push({ key: 'coverage', label: covLabel, removeLabel: `移除${covLabel}` });
  }
  if (state.featured) {
    chips.push({ key: 'featured', label: '站内精选', removeLabel: '移除站内精选' });
  }
  if (state.group !== 'all') {
    const gLabel = MAP_GROUP_LABELS[state.group];
    chips.push({ key: 'group', label: `类型：${gLabel}`, removeLabel: `移除${gLabel}` });
  }
  if (state.forSize) {
    chips.push({ key: 'forSize', label: `人数：${state.forSize}`, removeLabel: `移除人数 ${state.forSize}` });
  }

  return (
    <div ref={toolbarSlotRef} className="map-catalog-toolbar">
      <div className="map-coverage-grid" role="group" aria-label="资料覆盖分级">
        {COVERAGE_CARDS.map((card) => {
          const count = counts[card.key];
          const active = card.isToggle ? state.featured : state.coverage === card.key;
          return (
            <button
              key={card.key}
              type="button"
              className={`map-coverage-card${active ? ' is-active' : ''}${card.isToggle ? ' is-toggle' : ''}`}
              data-coverage-card={card.key}
              aria-pressed={active}
              onClick={() => {
                if (card.isToggle) onUpdateFilter({ featured: !state.featured });
                else onUpdateFilter({ coverage: card.key as MapCoverageFilter });
              }}
            >
              <span className="map-coverage-top">
                <span className="map-coverage-icon">
                  <Icon name={card.icon} className="ic" />
                </span>
                <span className="map-coverage-count num nw">{hasInvalid ? '—' : formatMapInt(count)}</span>
              </span>
              <span className="map-coverage-title">{card.title}</span>
              <span className="map-coverage-sub">{card.sub}</span>
            </button>
          );
        })}
      </div>
      <p className="map-scope-note">{getCoverageScopeNote(state.coverage)}</p>

      <div className="map-filter-card">
        <div className="map-filter-row-main">
          <label className="map-search-field">
            <span className="map-sr">搜索地图</span>
            <span className="map-search-wrap">
              <Icon name="search" className="ic" />
              <input
                ref={searchRef}
                id="map-search-input"
                type="search"
                autoComplete="off"
                value={composing ? imeDraft : state.q}
                placeholder="搜地图、中英文名或缩写"
                onCompositionStart={handleCompStart}
                onCompositionEnd={handleCompEnd}
                onChange={(event) => {
                  const nativeEvent = event.nativeEvent as InputEvent | undefined;
                  if (composing || nativeEvent?.isComposing) {
                    setComposing(true);
                    setImeDraft(event.target.value);
                    return;
                  }
                  onUpdateFilter({ q: event.target.value });
                }}
              />
              <kbd aria-hidden="true">/</kbd>
            </span>
          </label>

          <label className="map-type-field">
            <span className="map-sr">地图类型</span>
            <select aria-label="地图类型" value={state.group} onChange={(event) => onUpdateFilter({ group: event.target.value as MapGroupKey | 'all' })}>
              <option value="all">全部类型</option>
              {MAP_GROUP_ORDER.map((key) => (
                <option key={key} value={key}>
                  {MAP_GROUP_LABELS[key]}
                </option>
              ))}
            </select>
          </label>

          {isDesktop ? (
            <>
              <div className="map-sort-seg" role="group" aria-label="排序方式">
                <button
                  type="button"
                  className="map-sort-btn"
                  aria-pressed={state.sort === 'default'}
                  onClick={() => onUpdateFilter({ sort: 'default' as MapCatalogSort })}
                >
                  默认
                </button>
                <button
                  type="button"
                  className="map-sort-btn"
                  aria-pressed={state.sort === 'name'}
                  onClick={() => onUpdateFilter({ sort: 'name' as MapCatalogSort })}
                >
                  英文名 A–Z
                </button>
              </div>
              <MapShareCopyControl kind="catalog" canonicalSearch={canonicalSearch} disabled={hasInvalid} />
            </>
          ) : (
            <button
              ref={filterTriggerRef}
              type="button"
              className={`map-mobile-filter-btn${activeFilterCount > 0 || filterOpen ? ' is-on' : ''}`}
              aria-expanded={filterOpen}
              aria-controls="map-filter-drawer"
              onClick={onOpenFilterDrawer}
            >
              <Icon name="filter" className="ic" />
              <span>{activeFilterCount > 0 ? `筛选（${activeFilterCount}）` : '筛选'}</span>
            </button>
          )}
        </div>

        {isDesktop && (
          <div className="map-filter-row-sizes">
            <span className="map-filter-sub-label">有资料的人数</span>
            <div className="map-size-pills" role="group" aria-label="有资料的人数">
              <button type="button" className="map-size-pill" aria-pressed={state.forSize === ''} onClick={() => onUpdateFilter({ forSize: '' })}>
                不限
              </button>
              {MAP_MATCH_SIZES.map((sz: MapMatchSize) => (
                <button
                  key={sz}
                  type="button"
                  className="map-size-pill num nw"
                  aria-pressed={state.forSize === sz}
                  onClick={() => onUpdateFilter({ forSize: sz })}
                >
                  {sz}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="map-result-bar">
        <div className="map-result-meta">
          <h2 ref={resultsHeadingRef} className="map-result-count" tabIndex={-1}>
            {hasInvalid ? (
              '无效条件'
            ) : (
              <>
                <span className="num nw">
                  {formatMapInt(matchCount)} / {formatMapInt(totalCount)}
                </span>{' '}
                张地图
              </>
            )}
          </h2>
          <p className="map-result-hint">点卡面看速览，点地图名称或「查看详情」读完整资料。</p>
        </div>
        <div className="map-result-actions">
          <CatalogViewToggle value={view} onChange={onChangeView} />
        </div>
      </div>

      {(chips.length > 0 || invalidParams.length > 0) && (
        <div className="map-active-bar" role="group" aria-label="当前生效条件" data-testid="map-active-chips">
          {chips.map((chip) => (
            <span key={chip.key} className="map-chip">
              <span>{chip.label}</span>
              <button type="button" aria-label={chip.removeLabel} onClick={() => onRemoveChip(chip.key)}>
                <Icon name="x" className="ic" />
              </button>
            </span>
          ))}
          {invalidParams.map((inv) => (
            <span key={inv.key} className="map-chip is-invalid" data-testid={`map-invalid-chip-${inv.key}`}>
              <span>无效{inv.dimLabel}</span>
              <button type="button" aria-label={inv.removeLabel} onClick={() => onRemoveInvalid(inv.key)}>
                {inv.removeLabel}
              </button>
            </span>
          ))}
          <button
            type="button"
            className="map-clear-btn"
            onClick={() => {
              setComposing(false);
              setImeDraft('');
              onClearFilters();
            }}
          >
            清空筛选
          </button>
        </div>
      )}
    </div>
  );
}
