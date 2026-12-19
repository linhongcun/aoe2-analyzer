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

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;
const COVERAGE_OPTIONS: readonly { readonly key: MapCoverageFilter; readonly title: string }[] = [
  { key: 'all', title: '全部' },
  { key: 'model', title: '有物理模型' },
  { key: 'basic', title: '仅基础资料' },
];
const SORT_OPTIONS: readonly { readonly value: MapCatalogSort; readonly label: string }[] = [
  { value: 'default', label: '默认' },
  { value: 'name', label: '英文名 A–Z' },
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
  toolbarSlotRef, searchRef, resultsHeadingRef, filterTriggerRef, isDesktop, state, counts,
  matchCount, totalCount, view, canonicalSearch, invalidParams, activeFilterCount, filterOpen,
  onUpdateFilter, onChangeView, onOpenFilterDrawer, onRemoveChip, onRemoveInvalid, onClearFilters,
}: MapCatalogToolbarProps) {
  const [composing, setComposing] = useState(false);
  const [imeDraft, setImeDraft] = useState('');
  const resultBarRef = useRef<HTMLDivElement>(null);
  const resultMetaRef = useRef<HTMLDivElement>(null);

  useBrowserLayoutEffect(() => {
    const bar = resultBarRef.current, meta = resultMetaRef.current;
    if (!bar || !meta) return;
    const update = () => bar.style.setProperty('--map-help-offset', `${meta.getBoundingClientRect().width + (Number.parseFloat(getComputedStyle(bar).columnGap) || 0)}px`);
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(meta);
    return () => ro.disconnect();
  }, []);

  const hasInvalid = invalidParams.length > 0;
  const hasActiveFilters = activeFilterCount > 0;
  const handleCompStart = (e: ReactCompositionEvent<HTMLInputElement>) => { setComposing(true); setImeDraft(e.currentTarget.value); };
  const handleCompEnd = (e: ReactCompositionEvent<HTMLInputElement>) => { setComposing(false); const v = e.currentTarget.value; setImeDraft(''); if (v !== state.q) onUpdateFilter({ q: v }); };

  const chips: { readonly key: MapRemovableChipKey; readonly label: string; readonly removeLabel: string }[] = [
    ...(state.q.trim() ? [{ key: 'q' as const, label: `搜索：${state.q.trim()}`, removeLabel: '移除搜索词' }] : []),
    ...(state.coverage !== 'all' ? [{ key: 'coverage' as const, label: state.coverage === 'model' ? '有物理模型' : '仅基础资料', removeLabel: `移除${state.coverage === 'model' ? '有物理模型' : '仅基础资料'}` }] : []),
    ...(state.featured ? [{ key: 'featured' as const, label: '站内精选', removeLabel: '移除站内精选' }] : []),
    ...(state.group !== 'all' ? [{ key: 'group' as const, label: `类型：${MAP_GROUP_LABELS[state.group]}`, removeLabel: `移除${MAP_GROUP_LABELS[state.group]}` }] : []),
    ...(state.forSize ? [{ key: 'forSize' as const, label: `人数：${state.forSize}`, removeLabel: `移除人数 ${state.forSize}` }] : []),
  ];

  const helpItems: readonly CatalogHelpItem[] = [
    { title: '资料来源', body: '标准随机地图来自 AoE2 Companion 固定版本。' },
    { title: '资料范围', body: getCoverageScopeNote(state.coverage) },
    { title: '筛选地图', body: isDesktop ? '站内精选可与任一资料范围叠加。' : '点「筛选」选择地图类型或人数。站内精选可与任一资料范围叠加。' },
    { title: '查看地图', body: '点卡面看速览，点地图名称或「查看详情」读完整资料。' },
  ];
  const fmtCnt = (k: Exclude<MapCoverageFilter, 'all'> | 'featured') => (hasInvalid ? '—' : formatMapInt(counts[k]));

  return (
    <div ref={toolbarSlotRef} className="map-catalog-toolbar">
      <div className="map-filter-card">
        <div className="map-filter-row-main">
          <label className="map-search-field">
            <span className="map-sr">搜索地图</span>
            <span className="map-search-wrap">
              <Icon name="search" className="ic" />
              <input
                ref={searchRef} id="map-search-input" type="search" autoComplete="off"
                value={composing ? imeDraft : state.q}
                placeholder={isDesktop ? '搜地图、中英文名或缩写' : '搜中英文名或缩写'}
                onCompositionStart={handleCompStart}
                onCompositionEnd={handleCompEnd}
                onChange={(e) => {
                  if (composing || (e.nativeEvent as InputEvent | undefined)?.isComposing) { setComposing(true); setImeDraft(e.target.value); return; }
                  onUpdateFilter({ q: e.target.value });
                }}
              />
              <kbd aria-hidden="true">/</kbd>
            </span>
          </label>
          {isDesktop && (
            <label className="map-type-field">
              <span className="map-sr">地图类型</span>
              <select aria-label="地图类型" value={state.group} onChange={(e) => onUpdateFilter({ group: e.target.value as MapGroupKey | 'all' })}>
                <option value="all">全部类型</option>
                {MAP_GROUP_ORDER.map((k) => <option key={k} value={k}>{MAP_GROUP_LABELS[k]}</option>)}
              </select>
            </label>
          )}
          {isDesktop ? (
            <>
              <div className="map-sort-seg" role="group" aria-label="排序方式">
                {SORT_OPTIONS.map((o) => (
                  <button key={o.value} type="button" className="map-sort-btn" aria-pressed={state.sort === o.value} onClick={() => onUpdateFilter({ sort: o.value })}>{o.label}</button>
                ))}
              </div>
              <MapShareCopyControl kind="catalog" canonicalSearch={canonicalSearch} disabled={hasInvalid} />
            </>
          ) : (
            <button ref={filterTriggerRef} type="button" className={`map-mobile-filter-btn${activeFilterCount > 0 || filterOpen ? ' is-on' : ''}`} aria-expanded={filterOpen} aria-controls="map-filter-drawer" onClick={onOpenFilterDrawer}>
              <Icon name="filter" className="ic" />
              <span>{activeFilterCount > 0 ? `筛选（${activeFilterCount}）` : '筛选'}</span>
            </button>
          )}
        </div>
        <div className="map-filter-row-secondary">
          <div className="map-coverage-layout">
            <div className="map-coverage-seg" role="group" aria-label="资料覆盖分级">
              {COVERAGE_OPTIONS.map((o) => (
                <button key={o.key} type="button" className={`map-coverage-card${state.coverage === o.key ? ' is-active' : ''}`} data-coverage-card={o.key} aria-pressed={state.coverage === o.key} onClick={() => onUpdateFilter({ coverage: o.key })}>
                  <span className="map-coverage-title">{o.title}</span>
                  {o.key !== 'all' && <span className="map-coverage-count num nw">{fmtCnt(o.key)}</span>}
                </button>
              ))}
            </div>
            <button type="button" className={`map-coverage-card is-toggle map-featured-toggle${state.featured ? ' is-active' : ''}`} data-coverage-card="featured" aria-pressed={state.featured} onClick={() => onUpdateFilter({ featured: !state.featured })}>
              <Icon name="flag" className="ic" />
              <span className="map-coverage-title">站内精选</span>
              <span className="map-coverage-count num nw">{fmtCnt('featured')}</span>
              <span className="map-featured-track" aria-hidden="true"><span className="map-featured-thumb" /></span>
            </button>
          </div>
          {isDesktop && (
            <div className="map-filter-row-sizes">
              <span className="map-filter-sub-label">有资料的人数</span>
              <div className="map-size-pills" role="group" aria-label="有资料的人数">
                <button type="button" className="map-size-pill" aria-pressed={state.forSize === ''} onClick={() => onUpdateFilter({ forSize: '' })}>不限</button>
                {MAP_MATCH_SIZES.map((sz: MapMatchSize) => (
                  <button key={sz} type="button" className="map-size-pill num nw" aria-pressed={state.forSize === sz} onClick={() => onUpdateFilter({ forSize: sz })}>{sz}</button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
      <div ref={resultBarRef} className="map-result-bar">
        <div ref={resultMetaRef} className="map-result-meta">
          <h2 ref={resultsHeadingRef} className="map-result-count" tabIndex={-1}>
            {hasInvalid ? '无效条件' : hasActiveFilters ? <><span className="num nw">{formatMapInt(matchCount)} / {formatMapInt(totalCount)}</span> 张地图</> : <>共 <span className="num nw">{formatMapInt(totalCount)}</span> 张地图</>}
          </h2>
        </div>
        <CatalogHelp items={helpItems} className="map-catalog-help" listClassName="map-catalog-help-list" />
        <div className="map-result-actions"><CatalogViewToggle value={view} onChange={onChangeView} /></div>
      </div>
      {(chips.length > 0 || invalidParams.length > 0) && (
        <div className="map-active-bar" role="group" aria-label="当前生效条件" data-testid="map-active-chips">
          {chips.map((c) => (
            <span key={c.key} className="map-chip"><span>{c.label}</span><button type="button" aria-label={c.removeLabel} onClick={() => onRemoveChip(c.key)}><Icon name="x" className="ic" /></button></span>
          ))}
          {invalidParams.map((inv) => (
            <span key={inv.key} className="map-chip is-invalid" data-testid={`map-invalid-chip-${inv.key}`}><span>无效{inv.dimLabel}</span><button type="button" aria-label={inv.removeLabel} onClick={() => onRemoveInvalid(inv.key)}>{inv.removeLabel}</button></span>
          ))}
          {(matchCount > 0 || hasInvalid) && (
            <button type="button" className="map-clear-btn" onClick={() => { setComposing(false); setImeDraft(''); onClearFilters(); }}>清空筛选</button>
          )}
        </div>
      )}
    </div>
  );
}
