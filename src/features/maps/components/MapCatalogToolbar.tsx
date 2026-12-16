/** 地图目录工具栏：互斥资料覆盖、独立精选开关、搜索/筛选、折叠目录说明、结果计数与已选条件芯片条。 */
import { useEffect, useLayoutEffect, useRef, useState, type CompositionEvent as ReactCompositionEvent, type RefObject } from 'react';
import { formatMapInt } from '../../../domain/mapMetricFormat';
import type { MapMatchSize } from '../../../domain/mapModelTypes';
import { MAP_MATCH_SIZES } from '../../../domain/mapSpatial';
import { CatalogHelp, CatalogViewToggle, type CatalogHelpItem } from '../../../shared/ui/CatalogShell';
import { Icon } from '../../../shared/ui/Icon';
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

interface CoverageOptionDef {
  readonly key: MapCoverageFilter;
  readonly title: string;
}

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

const COVERAGE_OPTIONS: readonly CoverageOptionDef[] = [
  { key: 'all', title: '全部' },
  { key: 'model', title: '有物理模型' },
  { key: 'basic', title: '仅基础资料' },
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
  const resultBarRef = useRef<HTMLDivElement>(null);
  const resultMetaRef = useRef<HTMLDivElement>(null);

  useBrowserLayoutEffect(() => {
    const bar = resultBarRef.current;
    const meta = resultMetaRef.current;
    if (!bar || !meta) return;
    const update = () => {
      const gap = Number.parseFloat(getComputedStyle(bar).columnGap) || 0;
      bar.style.setProperty('--map-help-offset', `${meta.getBoundingClientRect().width + gap}px`);
    };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(meta);
    return () => observer.disconnect();
  }, []);

  const hasInvalid = invalidParams.length > 0;
  const hasActiveFilters = activeFilterCount > 0;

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

  const helpItems: readonly CatalogHelpItem[] = [
    { title: '资料来源', body: '标准随机地图来自 AoE2 Companion 固定版本。' },
    { title: '资料范围', body: getCoverageScopeNote(state.coverage) },
    {
      title: '筛选地图',
      body: isDesktop ? '站内精选可与任一资料范围叠加。' : '点「筛选」选择地图类型或人数。站内精选可与任一资料范围叠加。',
    },
    { title: '查看地图', body: '点卡面看速览，点地图名称或「查看详情」读完整资料。' },
  ];

  const formatCoverageCount = (key: Exclude<MapCoverageFilter, 'all'> | 'featured') => (hasInvalid ? '—' : formatMapInt(counts[key]));

  return (
    <div ref={toolbarSlotRef} className="map-catalog-toolbar">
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
                placeholder={isDesktop ? '搜地图、中英文名或缩写' : '搜中英文名或缩写'}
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

          {isDesktop && (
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
          )}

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

        <div className="map-filter-row-secondary">
          <div className="map-coverage-layout">
            <div className="map-coverage-seg" role="group" aria-label="资料覆盖分级">
              {COVERAGE_OPTIONS.map((option) => {
                const active = state.coverage === option.key;
                return (
                  <button
                    key={option.key}
                    type="button"
                    className={`map-coverage-card${active ? ' is-active' : ''}`}
                    data-coverage-card={option.key}
                    aria-pressed={active}
                    onClick={() => onUpdateFilter({ coverage: option.key })}
                  >
                    <span className="map-coverage-title">{option.title}</span>
                    {option.key !== 'all' && <span className="map-coverage-count num nw">{formatCoverageCount(option.key)}</span>}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              className={`map-coverage-card is-toggle map-featured-toggle${state.featured ? ' is-active' : ''}`}
              data-coverage-card="featured"
              aria-pressed={state.featured}
              onClick={() => onUpdateFilter({ featured: !state.featured })}
            >
              <Icon name="flag" className="ic" />
              <span className="map-coverage-title">站内精选</span>
              <span className="map-coverage-count num nw">{formatCoverageCount('featured')}</span>
              <span className="map-featured-track" aria-hidden="true">
                <span className="map-featured-thumb" />
              </span>
            </button>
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
      </div>

      <div ref={resultBarRef} className="map-result-bar">
        <div ref={resultMetaRef} className="map-result-meta">
          <h2 ref={resultsHeadingRef} className="map-result-count" tabIndex={-1}>
            {hasInvalid ? (
              '无效条件'
            ) : hasActiveFilters ? (
              <>
                <span className="num nw">
                  {formatMapInt(matchCount)} / {formatMapInt(totalCount)}
                </span>{' '}
                张地图
              </>
            ) : (
              <>
                共 <span className="num nw">{formatMapInt(totalCount)}</span> 张地图
              </>
            )}
          </h2>
        </div>
        <CatalogHelp items={helpItems} className="map-catalog-help" listClassName="map-catalog-help-list" />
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
          {(matchCount > 0 || hasInvalid) && (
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
          )}
        </div>
      )}
    </div>
  );
}
