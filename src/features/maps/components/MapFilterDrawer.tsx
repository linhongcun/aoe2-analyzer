/** 移动端 <=900px 地图筛选底部抽屉弹窗（与速览抽屉互斥，选择即时生效）。 */
import { type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { MapMatchSize } from '../../../domain/mapModelTypes';
import { MAP_MATCH_SIZES } from '../../../domain/mapSpatial';
import { DRAWER_FOCUSABLE_SELECTOR, trapFocusTab } from '../../../shared/ui/focusTrap';
import { Icon } from '../../../shared/ui/Icon';
import {
  countActiveCatalogFilters,
  MAP_GROUP_LABELS,
  MAP_GROUP_ORDER,
  type MapCatalogFilterState,
  type MapCatalogSort,
  type MapGroupKey,
} from '../mapCatalogParams';
import { MapShareCopyControl } from './MapShareCopyControl';

export interface MapFilterDrawerProps {
  readonly open: boolean;
  readonly state: MapCatalogFilterState;
  readonly matchCount: number;
  readonly totalCount: number;
  readonly canonicalSearch: string;
  readonly hasInvalidParams: boolean;
  readonly panelRef: RefObject<HTMLDivElement>;
  readonly closeBtnRef: RefObject<HTMLButtonElement>;
  readonly onClose: () => void;
  readonly onChangeSort: (sort: MapCatalogSort) => void;
  readonly onChangeGroup: (group: MapGroupKey | 'all') => void;
  readonly onChangeForSize: (size: MapMatchSize | '') => void;
}

export function MapFilterDrawer({
  open,
  state,
  matchCount,
  totalCount,
  canonicalSearch,
  hasInvalidParams,
  panelRef,
  closeBtnRef,
  onClose,
  onChangeSort,
  onChangeGroup,
  onChangeForSize,
}: MapFilterDrawerProps) {
  if (!open || typeof document === 'undefined') return null;

  const resultLabel = hasInvalidParams ? '无效条件' : countActiveCatalogFilters(state) > 0 ? `${matchCount} / ${totalCount} 张地图` : `共 ${totalCount} 张地图`;
  const titleId = 'map-filter-drawer-title';
  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    trapFocusTab(event, panelRef.current, DRAWER_FOCUSABLE_SELECTOR);
  };

  return createPortal(
    <div className="map-drawer-portal" data-testid="map-filter-drawer-portal">
      <div className="map-drawer-scrim" aria-hidden="true" onClick={onClose} />
      <div
        ref={panelRef}
        id="map-filter-drawer"
        className="map-filter-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={handleKeyDown}
      >
        <div className="map-preview-head">
          <div className="map-preview-titles">
            <h2 id={titleId}>地图筛选</h2>
            <small className="num nw">{resultLabel}</small>
          </div>
          <button ref={closeBtnRef} type="button" className="map-preview-close" aria-label="关闭地图筛选" onClick={onClose}>
            <Icon name="x" className="ic" />
            <span>关闭</span>
          </button>
        </div>

        <div className="map-filter-drawer-body">
          <div className="map-drawer-section">
            <label className="map-drawer-select-label">
              <span>地图类型</span>
              <select value={state.group} onChange={(e) => onChangeGroup(e.target.value as MapGroupKey | 'all')}>
                <option value="all">全部类型</option>
                {MAP_GROUP_ORDER.map((key) => (
                  <option key={key} value={key}>
                    {MAP_GROUP_LABELS[key]}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="map-drawer-section">
            <span className="map-drawer-label">有资料的人数</span>
            <div className="map-size-pills" role="group" aria-label="有资料的人数">
              <button type="button" className="map-size-pill" aria-pressed={state.forSize === ''} onClick={() => onChangeForSize('')}>
                不限
              </button>
              {MAP_MATCH_SIZES.map((sz) => (
                <button key={sz} type="button" className="map-size-pill num nw" aria-pressed={state.forSize === sz} onClick={() => onChangeForSize(sz)}>
                  {sz}
                </button>
              ))}
            </div>
          </div>

          <div className="map-drawer-section">
            <span className="map-drawer-label">排序方式</span>
            <div className="map-sort-seg" role="group" aria-label="排序方式">
              <button type="button" className="map-sort-btn" aria-pressed={state.sort === 'default'} onClick={() => onChangeSort('default')}>
                默认
              </button>
              <button type="button" className="map-sort-btn" aria-pressed={state.sort === 'name'} onClick={() => onChangeSort('name')}>
                英文名 A–Z
              </button>
            </div>
          </div>

          <div className="map-drawer-section">
            <MapShareCopyControl kind="catalog" canonicalSearch={canonicalSearch} disabled={hasInvalidParams} className="is-drawer" />
          </div>

          <div className="map-drawer-foot">
            <button type="button" className="map-drawer-done-btn" onClick={onClose}>
              查看结果
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
