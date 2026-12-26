/** 地图目录原地速览面板（桌面 >=901px 右栏常驻，展开证据加宽不遮列表；窄屏 <=900px 底部抽屉弹窗）。 */
import { lazy, Suspense, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { preloadMapModel, useMapPhysicalModel } from '../../../data/mapModelsLoader';
import { formatMapProvenanceSummaryHeading, resolveMapCalibrationLightSummary, resolveMapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { formatMapInt } from '../../../domain/mapMetricFormat';
import type { MapMatchSize } from '../../../domain/mapModelTypes';
import { DRAWER_FOCUSABLE_SELECTOR, trapFocusTab } from '../../../shared/ui/focusTrap';
import { EvidenceDisclosure } from '../../../shared/ui/EvidenceDisclosure';
import { Icon } from '../../../shared/ui/Icon';
import { getModeledSizeCounts, MAP_GROUP_LABELS, type MapCatalogEntrySummary, type MapGroupKey } from '../mapCatalogParams';
import { MapSandboxCard } from './MapSandboxCard';
import './map-workbench.css';

const LazyMapProvenanceDetails = lazy(() => import('./MapProvenanceDetails').then((m) => ({ default: m.MapProvenanceDetails })));

export interface MapQuickPreviewProps {
  readonly entry: MapCatalogEntrySummary;
  readonly detailHref: string;
  readonly open: boolean;
  readonly isDesktop: boolean;
  readonly provenanceOpen: boolean;
  readonly onProvenanceOpenChange: (open: boolean) => void;
  readonly panelRef: RefObject<HTMLElement>;
  readonly closeBtnRef: RefObject<HTMLButtonElement>;
  readonly onClose: () => void;
  readonly onSelectSize: (size: MapMatchSize) => void;
  readonly onOpenDetail: (mapId: string, event: ReactMouseEvent<HTMLAnchorElement>) => void;
  readonly onBeforeToolNavigate: (mapId: string, event: ReactMouseEvent<HTMLAnchorElement>) => void;
}

export function MapQuickPreview({
  entry,
  detailHref,
  open,
  isDesktop,
  provenanceOpen,
  onProvenanceOpenChange,
  panelRef,
  closeBtnRef,
  onClose,
  onSelectSize,
  onOpenDetail,
  onBeforeToolNavigate,
}: MapQuickPreviewProps) {
  const { item, hasModel, activeSize } = entry;
  const bodyRef = useRef<HTMLDivElement>(null);
  const [imgFailed, setImgFailed] = useState(false);
  const [observedImg, setObservedImg] = useState(item.preview.image);

  if (observedImg !== item.preview.image) {
    setObservedImg(item.preview.image);
    setImgFailed(false);
  }

  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [item.id, open]);

  // 默认速览与口径折叠只读轻量索引，完整模型延迟到用户主动展开口径说明后再按需加载（issue 2624）。
  const modelRes = useMapPhysicalModel(item.id, activeSize, open && hasModel && provenanceOpen);

  if (!open) return null;

  const groupLabel = MAP_GROUP_LABELS[item.group as MapGroupKey] ?? MAP_GROUP_LABELS.other;
  const model = hasModel ? modelRes.model : undefined;
  const calibration = model ? resolveMapCalibrationSummary(model) : hasModel ? resolveMapCalibrationLightSummary(item.id, activeSize) : null;
  const sizeCounts = hasModel ? getModeledSizeCounts(item.id) : [];
  const titleId = 'map-quick-preview-title';

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (!isDesktop) trapFocusTab(event, panelRef.current, DRAWER_FOCUSABLE_SELECTOR);
  };

  const content = (
    <div id="map-details" data-map-id={item.id} className="map-preview-inner">
      <div className="map-preview-head">
        <div className="map-preview-head-main">
          <div className="map-preview-thumb" aria-hidden={imgFailed ? undefined : true}>
            {imgFailed ? (
              <span className="map-preview-thumb-fallback">
                <Icon name="map" className="ic" />
              </span>
            ) : (
              <img src={`${import.meta.env.BASE_URL}${item.preview.image}`} width={56} height={56} alt="" onError={() => setImgFailed(true)} />
            )}
          </div>
          <div className="map-preview-titles">
            <span className="map-preview-eyebrow">地图速览</span>
            <h2 id={titleId}>{item.name}</h2>
            <small lang="en">{item.en}</small>
          </div>
        </div>
        <button ref={closeBtnRef} type="button" className="map-preview-close" aria-label="关闭地图速览" onClick={onClose}>
          <Icon name="x" className="ic" />
          <span>关闭</span>
        </button>
      </div>

      <div ref={bodyRef} className="map-preview-body">
        <div className="map-preview-tags">
          <span className="map-tag">{groupLabel}</span>
          {hasModel ? <span className="map-tag map-tag-model">有物理模型</span> : <span className="map-tag">仅基础资料</span>}
          {item.featured && <span className="map-tag map-tag-featured">站内精选</span>}
        </div>

        <p className="map-preview-desc">{entry.shortDescription}</p>

        {hasModel && calibration ? (
          calibration.state === 'small_sample' ? (
            <p className="map-preview-limit is-warn" role="note">
              {item.id === 'black-forest' && activeSize === '1v1'
                ? calibration.isFlagOffWithEnoughSamples
                  ? '样本尚未完成校准，暂不开放三档试算。'
                  : '未满 30 局，沙盘仅按样本中位值试算。'
                : '小样本 · 未满 30 局。只列最小、中位与最大值。'}
            </p>
          ) : calibration.state === 'rms_only' ? (
            <p className="map-preview-limit" role="note">
              {item.id === 'black-forest' && activeSize === '1v1'
                ? '黑森林 1v1 暂无同版录像，仅展示开局与脚本约束，暂不提供林道测距和沙盘试算。'
                : '暂无同版录像。仅展示基础开局和脚本约束。'}
            </p>
          ) : calibration.evidenceIntegrity === 'unverified' && item.id === 'black-forest' && activeSize === '1v1' ? (
            <p className="map-preview-limit is-warn" role="note">
              样本来源或视野构成待核实，暂不提供三档试算。
            </p>
          ) : null
        ) : (
          <p className="map-preview-limit" role="note">
            这张地图尚未建模，可查特点、地形与侦察。
          </p>
        )}

        <div className="map-preview-primary-actions">
          <Link className="map-preview-detail-cta" to={detailHref} data-testid="map-preview-detail-link" onClick={(event) => onOpenDetail(item.id, event)}>
            <span>查看详情</span>
            <Icon name="arrow-right" className="ic" />
          </Link>
        </div>

        {hasModel && calibration && (
          <>
            <MapSandboxCard
              mapId={item.id}
              mapName={item.name}
              size={activeSize}
              calibrationState={calibration.state}
              onBeforeNavigate={(event) => onBeforeToolNavigate(item.id, event)}
              testIdPrefix="map-preview"
            />

            <div className="map-preview-wb" data-testid="map-physical-workbench">
              <div className="map-preview-sizes" data-testid="map-wb-controls">
                <div className="map-preview-sizes-head">
                  <h3>各档独立对局</h3>
                  <span className="map-preview-sizes-hint">点人数筛选目录</span>
                </div>
                <div className="map-preview-size-grid" role="group" aria-label="对局规模">
                  {sizeCounts.map((row) => {
                    const active = row.size === activeSize;
                    return (
                      <button
                        key={row.size}
                        type="button"
                        className={`map-preview-size-btn${active ? ' on' : ''}`}
                        aria-pressed={active}
                        onPointerEnter={() => preloadMapModel(item.id, row.size)}
                        onFocus={() => preloadMapModel(item.id, row.size)}
                        onClick={() => onSelectSize(row.size)}
                      >
                        <span className="map-wb-size-main nw">{row.size}</span>
                        <span className="map-preview-size-count num nw">{formatMapInt(row.matchCount)} 局</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="map-preview-provenance">
                {model ? (
                  <Suspense fallback={<p className="note map-wb-fallback" role="status">正在读取地图资料…</p>}>
                    <LazyMapProvenanceDetails
                      id="map-wb-provenance-details"
                      model={model}
                      role={model.teamLayout.defaultRole}
                      calibration={calibration}
                      open={provenanceOpen}
                      onToggle={(event) => onProvenanceOpenChange(event.currentTarget.open)}
                    />
                  </Suspense>
                ) : !provenanceOpen ? (
                  <EvidenceDisclosure
                    id="map-wb-provenance-details"
                    className="map-wb-provenance"
                    testId="map-wb-provenance-details"
                    open={false}
                    onToggle={(event) => onProvenanceOpenChange(event.currentTarget.open)}
                    summary={formatMapProvenanceSummaryHeading(calibration, formatMapInt(calibration.sampleMatchCount))}
                  >
                    {null}
                  </EvidenceDisclosure>
                ) : modelRes.error ? (
                  <div className="map-manifest-error" role="alert" data-testid="map-manifest-error">
                    <Icon name="triangle-alert" className="ic map-wb-inline-ic" />
                    <span>地图资料加载失败，请重试。</span>
                    <button type="button" className="map-manifest-retry-btn nw" data-testid="map-manifest-retry" onClick={modelRes.retry}>
                      <Icon name="refresh-cw" className="ic map-wb-inline-ic" />
                      <span>重新加载</span>
                    </button>
                  </div>
                ) : (
                  <p className="note map-wb-fallback" role="status">正在读取地图资料…</p>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );

  if (isDesktop) {
    return (
      <aside ref={panelRef} className={`map-preview-aside${provenanceOpen ? ' is-wide' : ''}`} aria-labelledby={titleId} data-testid="map-quick-preview">
        {content}
      </aside>
    );
  }

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div className="map-drawer-portal" data-testid="map-preview-drawer-portal">
      <div className="map-drawer-scrim" aria-hidden="true" onClick={onClose} />
      <div
        ref={panelRef as RefObject<HTMLDivElement>}
        className="map-preview-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="map-quick-preview"
        onKeyDown={handleKeyDown}
      >
        {content}
      </div>
    </div>,
    document.body,
  );
}
