import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, MutableRefObject, RefObject } from 'react';
import { Link } from 'react-router-dom';
import { civByEn } from '../../../data';
import type { RequirementCondition } from '../../../domain/civRequirements';
import type { Civ } from '../../../domain/types';
import { CivIcon, img } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { browseDetailPath, uniqueUnitLabel, type BrowseFilters } from '../logic/browse';
import { CIV_GEOGRAPHY, regionCivCount } from './geoData';
import type { CivGeoEntry, ClusterPinLayout, GeoRegion, GlobeMarkerLayout, SinglePinLayout } from './types';

interface GlobeMarkersLayerProps {
  markers: readonly GlobeMarkerLayout[];
  pinLeaders: readonly SinglePinLayout[];
  active: boolean;
  isNearZoom: boolean;
  pinElsRef: MutableRefObject<Map<string, HTMLButtonElement>>;
  lineElsRef: MutableRefObject<Map<string, SVGLineElement>>;
  dotElsRef: MutableRefObject<Map<string, SVGCircleElement>>;
  liveMarkersRef: MutableRefObject<Map<string, GlobeMarkerLayout>>;
  onHoverPause: (paused: boolean) => void;
  onHoverPin: (next: { en: string; x: number; y: number } | null) => void;
  onLeavePin: (en: string) => void;
  onMarkerKeyDown: (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => void;
  onSelectPin: (en: string) => void;
  onSelectCluster: (cluster: ClusterPinLayout) => void;
}

export function GlobeMarkersLayer({
  markers,
  pinLeaders,
  active,
  isNearZoom,
  pinElsRef,
  lineElsRef,
  dotElsRef,
  liveMarkersRef,
  onHoverPause,
  onHoverPin,
  onLeavePin,
  onMarkerKeyDown,
  onSelectPin,
  onSelectCluster,
}: GlobeMarkersLayerProps) {
  return (
    <>
      <svg className="civ-globe-leaders" aria-hidden="true">
        {pinLeaders.map((pin) => (
          <g key={pin.id}>
            <line
              ref={(el) => {
                if (el) {
                  const live = liveMarkersRef.current.get(pin.id);
                  const cur = live && live.kind === 'pin' ? live : pin;
                  el.setAttribute('x1', cur.anchorX.toFixed(1));
                  el.setAttribute('y1', cur.anchorY.toFixed(1));
                  el.setAttribute('x2', cur.x.toFixed(1));
                  el.setAttribute('y2', cur.y.toFixed(1));
                  lineElsRef.current.set(pin.id, el);
                } else {
                  lineElsRef.current.delete(pin.id);
                }
              }}
              className="civ-globe-leader-line"
            />
            <circle
              ref={(el) => {
                if (el) {
                  const live = liveMarkersRef.current.get(pin.id);
                  const cur = live && live.kind === 'pin' ? live : pin;
                  el.setAttribute('cx', cur.anchorX.toFixed(1));
                  el.setAttribute('cy', cur.anchorY.toFixed(1));
                  dotElsRef.current.set(pin.id, el);
                } else {
                  dotElsRef.current.delete(pin.id);
                }
              }}
              className="civ-globe-leader-dot"
              r={3}
            />
          </g>
        ))}
      </svg>

      <div className="civ-globe-markers" data-testid="globe-markers">
        {markers.map((marker, index) => {
          if (marker.kind === 'cluster') {
            const rep = civByEn(marker.representativeEn);
            const hasMatch = active && marker.matchedCount > 0;
            const dimmed = active && marker.matchedCount === 0;
            const badgeText = active ? `${marker.matchedCount}/${marker.totalCount}` : `${marker.totalCount}`;
            return (
              <button
                key={marker.id}
                ref={(el) => {
                  if (el) {
                    const live = liveMarkersRef.current.get(marker.id) ?? marker;
                    el.style.transform = `translate3d(${live.x.toFixed(1)}px, ${live.y.toFixed(1)}px, 0)`;
                    pinElsRef.current.set(marker.id, el);
                  } else {
                    pinElsRef.current.delete(marker.id);
                  }
                }}
                type="button"
                data-globe-marker="true"
                data-globe-cluster={marker.members.join(',')}
                className={`civ-globe-cluster${hasMatch ? ' is-matched' : ''}${dimmed ? ' is-dimmed' : ''}`}
                aria-label={
                  active
                    ? `聚合区域：包含 ${marker.totalCount} 个文明，已命中 ${marker.matchedCount} 个，点击放大展开`
                    : `聚合区域：包含 ${marker.totalCount} 个文明，点击放大展开`
                }
                onMouseEnter={() => onHoverPause(true)}
                onMouseLeave={() => onHoverPause(false)}
                onKeyDown={(event) => onMarkerKeyDown(event, index)}
                onClick={() => onSelectCluster(marker)}
              >
                {rep && <img className="civ-globe-cluster-crest" src={img(`civs/${rep.en.toLowerCase()}.webp`)} alt="" />}
                <span className="civ-globe-cluster-count num nw">{badgeText}</span>
              </button>
            );
          }

          const civ = civByEn(marker.en);
          if (!civ) return null;
          const geo = CIV_GEOGRAPHY.civs[marker.en];
          const isMatched = active && marker.matched;
          const isDimmed = active && !marker.matched;
          return (
            <button
              key={marker.id}
              ref={(el) => {
                if (el) {
                  const live = liveMarkersRef.current.get(marker.id) ?? marker;
                  el.style.transform = `translate3d(${live.x.toFixed(1)}px, ${live.y.toFixed(1)}px, 0)`;
                  pinElsRef.current.set(marker.id, el);
                } else {
                  pinElsRef.current.delete(marker.id);
                }
              }}
              type="button"
              data-globe-marker="true"
              data-globe-pin={civ.en}
              data-matched={marker.matched ? 'true' : 'false'}
              className={`civ-globe-pin${isMatched ? ' is-matched' : ''}${isDimmed ? ' is-dimmed' : ''}${marker.selected ? ' is-selected' : ''}`}
              aria-label={`${civ.zh}${geo ? `，${geo.landmark}` : ''}，${civ.desc}`}
              aria-pressed={marker.selected}
              onMouseEnter={() => {
                onHoverPause(true);
                const live = liveMarkersRef.current.get(marker.id) ?? marker;
                onHoverPin({ en: civ.en, x: live.x, y: live.y });
              }}
              onMouseLeave={() => {
                onHoverPause(false);
                onLeavePin(civ.en);
              }}
              onKeyDown={(event) => onMarkerKeyDown(event, index)}
              onClick={() => onSelectPin(civ.en)}
            >
              <img className="civ-globe-pin-crest" src={img(`civs/${civ.en.toLowerCase()}.webp`)} alt="" />
              {isNearZoom && <span className="civ-globe-pin-label">{civ.zh}</span>}
            </button>
          );
        })}
      </div>
    </>
  );
}

interface GlobeStatusSummaryProps {
  regions: readonly GeoRegion[];
  activeRegionId: string | null;
  isNearZoom: boolean;
  totalCivs: number;
  matchedCount: number;
  uniqueHit: { civ: Civ; geo: CivGeoEntry } | null;
  active: boolean;
  loading: boolean;
  blocked: boolean;
  webglFailed: boolean;
  reducedMotion: boolean;
  filters: BrowseFilters;
  conditions: readonly RequirementCondition[];
  onOpenDetail: (en: string, event: ReactMouseEvent<HTMLAnchorElement>) => void;
}

/** Issue 1685：地球状态摘要移出画布，参与正常文档流；唯一命中提供一键详情 CTA。 */
export function GlobeStatusSummary({
  regions,
  activeRegionId,
  isNearZoom,
  totalCivs,
  matchedCount,
  uniqueHit,
  active,
  loading,
  blocked,
  webglFailed,
  reducedMotion,
  filters,
  conditions,
  onOpenDetail,
}: GlobeStatusSummaryProps) {
  const activeRegion = activeRegionId ? (regions.find((region) => region.id === activeRegionId) ?? null) : null;
  const showEmpty = !webglFailed && !blocked && !loading && matchedCount === 0;
  if (webglFailed || blocked || showEmpty) return null;
  const hasStatus = reducedMotion || uniqueHit || (activeRegion && isNearZoom) || (active && !loading);
  if (!hasStatus) return null;
  return (
    <div className="civ-globe-status-stack" data-testid="globe-status-summary">
      {uniqueHit ? (
        <div className="civ-globe-status-pill is-accent" data-testid="globe-unique-hit-status" role="status">
          <Icon name="locate-fixed" />
          <span>
            已聚焦唯一命中 · {uniqueHit.civ.zh}（{uniqueHit.geo.landmark}）
          </span>
          <Link
            className="civ-globe-status-cta"
            data-testid="globe-unique-hit-cta"
            to={browseDetailPath(uniqueHit.civ.en, filters, conditions, 'globe')}
            onClick={(event) => onOpenDetail(uniqueHit.civ.en, event)}
          >
            查看{uniqueHit.civ.zh}文明详情
            <Icon name="arrow-right" />
          </Link>
        </div>
      ) : activeRegion && isNearZoom ? (
        <div className="civ-globe-status-pill" data-testid="globe-region-status" role="status">
          <Icon name="compass" />
          <span>
            {activeRegion.zh} · <span className="num nw">{regionCivCount(activeRegion.id)} 个</span>文明已全部展开
          </span>
        </div>
      ) : active && !loading ? (
        <div className="civ-globe-status-pill is-accent" role="status">
          <Icon name="filter" />
          <span>
            已高亮{' '}
            <span className="num nw">
              {matchedCount} / {totalCivs}
            </span>{' '}
            个文明
          </span>
        </div>
      ) : null}
      {reducedMotion && (
        <div className="civ-globe-status-pill is-reduced" data-testid="globe-reduced-motion-status" role="status">
          <Icon name="sparkles" />
          <span>已按系统设置减弱动效 · 已暂停自转</span>
        </div>
      )}
    </div>
  );
}

interface GlobeOverlaysProps {

  regions: readonly GeoRegion[];
  activeRegionId: string | null;
  totalCivs: number;
  matchedCount: number;
  loading: boolean;
  blocked: boolean;
  webglFailed: boolean;
  reducedMotion: boolean;
  autoRotate: boolean;
  selected: { civ: Civ; geo: CivGeoEntry } | null;
  hovered: { civ: Civ; x: number; y: number } | null;
  stageWidth: number;
  filters: BrowseFilters;
  conditions: readonly RequirementCondition[];
  cardCloseRef: RefObject<HTMLButtonElement>;
  onSelectRegion: (region: GeoRegion) => void;
  onResetView: () => void;
  onToggleRotate: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onCloseCard: () => void;
  onResetFilters: () => void;
  onSwitchToList: () => void;
  onRetryWebGL: () => void;
  onOpenDetail: (en: string, event: ReactMouseEvent<HTMLAnchorElement>) => void;
}

export function GlobeOverlays({
  regions,
  activeRegionId,
  totalCivs,
  matchedCount,
  loading,
  blocked,
  webglFailed,
  reducedMotion,
  autoRotate,
  selected,
  hovered,
  stageWidth,
  filters,
  conditions,
  cardCloseRef,
  onSelectRegion,
  onResetView,
  onToggleRotate,
  onZoomIn,
  onZoomOut,
  onCloseCard,
  onResetFilters,
  onSwitchToList,
  onRetryWebGL,
  onOpenDetail,
}: GlobeOverlaysProps) {
  const showEmpty = !webglFailed && !blocked && !loading && matchedCount === 0;
  const modalActive = webglFailed || blocked || showEmpty;
  const tooltipLeft = hovered ? Math.min(Math.max(12, hovered.x + 28), Math.max(12, stageWidth - (selected ? 580 : 252))) : 0;
  const tooltipTop = hovered ? Math.max(12, hovered.y - 24) : 0;

  return (
    <>
      <button type="button" className="civ-globe-sr-list-btn" onClick={onSwitchToList}>
        切回列表视图浏览全部 {totalCivs} 个文明
      </button>

      {!webglFailed && (
        <div className={`civ-globe-controls${selected ? ' has-card' : ''}`} role="group" aria-label="地球视图控制" data-testid="globe-controls">
          <button type="button" className="civ-globe-ctrl-btn" aria-label="重置全球视角" title="重置全球视角" onClick={onResetView}>
            <Icon name="rotate-ccw" />
          </button>
          <button
            type="button"
            className={`civ-globe-ctrl-btn${!autoRotate || reducedMotion ? ' is-active' : ''}`}
            aria-label={autoRotate ? '暂停自转' : '继续自转'}
            title={autoRotate ? '暂停自转' : '继续自转'}
            aria-pressed={!autoRotate}
            onClick={onToggleRotate}
          >
            <Icon name={autoRotate ? 'pause' : 'play'} />
          </button>
          <button type="button" className="civ-globe-ctrl-btn" aria-label="放大视图" title="放大视图" onClick={onZoomIn}>
            <Icon name="plus" />
          </button>
          <button type="button" className="civ-globe-ctrl-btn" aria-label="缩小视图" title="缩小视图" onClick={onZoomOut}>
            <Icon name="minus" />
          </button>
        </div>
      )}

      {hovered && !modalActive && (
        <div
          className="civ-globe-tooltip"
          role="tooltip"
          data-testid="globe-hover-tooltip"
          style={{ transform: `translate3d(${Math.round(tooltipLeft)}px, ${Math.round(tooltipTop)}px, 0)` }}
        >
          <strong>{hovered.civ.zh}</strong>
          <span> · {hovered.civ.desc}</span>
        </div>
      )}

      {selected && !modalActive && (
        <aside className="civ-globe-card" role="region" aria-label="文明探索卡片" data-testid="globe-explore-card">
          <div className="civ-globe-drawer-grip" aria-hidden="true" />
          <div className="civ-globe-card-head">
            <span className="civ-globe-card-crest">
              <CivIcon c={selected.civ} alt="" />
            </span>
            <div className="civ-globe-card-titles">
              <h3>{selected.civ.zh}</h3>
              <small>{selected.civ.en}</small>
            </div>
            <button ref={cardCloseRef} type="button" className="civ-globe-card-close" aria-label="关闭文明卡片" onClick={onCloseCard}>
              <Icon name="x" />
            </button>
          </div>
          <p className="civ-globe-card-geo">
            <Icon name="map-pin" />
            <span>
              <span className="num nw">{selected.geo.era}</span> · {selected.geo.landmark}
            </span>
          </p>
          <div className="civ-globe-card-body">
            <dl className="civ-globe-card-facts">
              <div>
                <dt>官方定位</dt>
                <dd className="is-accent">{selected.civ.desc}</dd>
              </div>
              <div>
                <dt>独特单位</dt>
                <dd>{uniqueUnitLabel(selected.civ.uu)}</dd>
              </div>
            </dl>
            <p className="civ-globe-card-note">{selected.geo.note}</p>
          </div>
          <Link className="civ-globe-card-cta" to={browseDetailPath(selected.civ.en, filters, conditions, 'globe')} onClick={(event) => onOpenDetail(selected.civ.en, event)}>
            查看文明详情
            <Icon name="arrow-right" />
          </Link>
        </aside>
      )}

      {webglFailed ? (
        <div className="civ-globe-overlay-backdrop">
          <div className="civ-globe-modal is-warn" role="alert" data-testid="globe-webgl-fallback">
            <span className="civ-globe-modal-icon">
              <Icon name="triangle-alert" />
            </span>
            <h3>暂时无法显示地球</h3>
            <p>可以切回列表继续浏览，已选条件会保留。</p>
            <div className="civ-globe-modal-actions">
              <button type="button" className="civ-globe-btn-primary" onClick={onSwitchToList}>
                切回列表视图
              </button>
              <button type="button" className="civ-globe-btn-secondary" onClick={onRetryWebGL}>
                <Icon name="refresh-cw" />
                重试加载
              </button>
            </div>
          </div>
        </div>
      ) : blocked ? (
        <div className="civ-globe-overlay-backdrop">
          <div className="civ-globe-modal is-error" role="alert" data-testid="requirements-blocked">
            <span className="civ-globe-modal-icon">
              <Icon name="circle-alert" />
            </span>
            <h3>链接中的筛选条件无效</h3>
            <p>
              请移除上方无效项，或清空筛选后重新查询。
            </p>
            <div className="civ-globe-modal-actions">
              <button type="button" className="civ-globe-btn-primary" onClick={onResetFilters}>
                清空筛选
              </button>
            </div>
          </div>
        </div>
      ) : loading ? (
        <div className="civ-globe-loading-bar" role="status" data-testid="requirements-loading">
          <Icon name="compass" />
          <span>正在核对科技树可用性，请稍候。</span>
        </div>
      ) : showEmpty ? (
        <div className="civ-globe-overlay-backdrop">
          <div className="civ-globe-modal" role="status" data-testid="globe-empty-overlay">
            <span className="civ-globe-modal-icon">
              <Icon name="compass" />
            </span>
            <h3>没有符合当前条件的文明</h3>
            <p>
              试试其他名称，或清空筛选查看全部文明。
            </p>
            <div className="civ-globe-modal-actions">
              <button type="button" className="civ-globe-btn-primary" onClick={onResetFilters}>
                清空筛选
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {!webglFailed && (
        <div className="civ-globe-bottom">
          <p className="civ-globe-kbd-hint">
            <Icon name="keyboard" />
            <span>
              方向键切换焦点 · 回车查看文明卡片 · Esc 关闭浮层 · 可随时切回列表浏览全部 <span className="num nw">{totalCivs} 个</span>文明
            </span>
          </p>
          <nav className="civ-globe-regions" aria-label="大区快捷飞镜" data-testid="globe-region-bar">
            {regions.map((region) => (
              <button
                key={region.id}
                type="button"
                className="civ-globe-region-btn"
                data-region={region.id}
                aria-pressed={activeRegionId === region.id}
                onClick={() => onSelectRegion(region)}
              >
                {region.zh}
              </button>
            ))}
          </nav>
        </div>
      )}
    </>
  );
}
