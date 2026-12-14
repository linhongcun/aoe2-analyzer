/** 地图目录双停靠点卡片（0 嵌套）：中英文名称真链接直达详情，其余卡面按钮原地速览。 */
import { useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react';
import { Link } from 'react-router-dom';
import { formatMapInt } from '../../../domain/mapMetricFormat';
import { Icon } from '../../../shared/ui/Icon';
import { MAP_GROUP_LABELS, type MapCatalogEntrySummary, type MapGroupKey } from '../mapCatalogParams';
import { resolveMapSandboxGuidance } from '../mapSandboxMeta';

export interface MapCatalogCardProps {
  readonly entry: MapCatalogEntrySummary;
  readonly view: 'grid' | 'compact';
  readonly detailHref: string;
  readonly isSelected: boolean;
  readonly isPreviewOpen: boolean;
  readonly isReturnTarget: boolean;
  readonly onSelectPreview: (mapId: string, viaKeyboard: boolean) => void;
  readonly onOpenDetail: (mapId: string, event: ReactMouseEvent<HTMLAnchorElement>) => void;
}

export function MapCatalogCard({ entry, view, detailHref, isSelected, isPreviewOpen, isReturnTarget, onSelectPreview, onOpenDetail }: MapCatalogCardProps) {
  const { item, hasModel, activeSize, matchCount, calibrationState } = entry;
  const [imgFailed, setImgFailed] = useState(false);

  const groupLabel = MAP_GROUP_LABELS[item.group as MapGroupKey] ?? MAP_GROUP_LABELS.other;
  const sandbox = hasModel
    ? resolveMapSandboxGuidance({
        mapId: item.id,
        mapName: item.name,
        size: activeSize,
        calibrationState: calibrationState === 'basic' ? 'rms_only' : calibrationState,
      })
    : null;

  const handlePreviewKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelectPreview(item.id, true);
    }
  };

  const cardClasses = [
    'map-card',
    view === 'compact' ? 'is-compact' : 'is-grid',
    isSelected ? 'is-selected' : '',
    isReturnTarget ? 'is-return-target' : '',
    hasModel ? 'is-modeled' : 'is-basic',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <article className={cardClasses} data-map-card={item.id}>
      <div className="map-card-thumb" aria-hidden={imgFailed ? undefined : true}>
        {imgFailed ? (
          <div className="map-card-thumb-fallback" data-testid={`map-thumb-fallback-${item.id}`}>
            <Icon name="map" className="ic" />
            <span>缩略图暂不可用</span>
          </div>
        ) : (
          <img
            src={`${import.meta.env.BASE_URL}${item.preview.image}`}
            width={item.preview.width}
            height={item.preview.height}
            loading="lazy"
            alt={`${item.name} ${item.en} 缩略图`}
            onError={() => setImgFailed(true)}
          />
        )}
      </div>

      <div className="map-card-body">
        <div className="map-card-head">
          <Link className="map-card-name-link" to={detailHref} data-map-link={item.id} onClick={(event) => onOpenDetail(item.id, event)}>
            <span className="map-card-zh">{item.name}</span>
            <span className="map-card-en" lang="en">
              {item.en}
            </span>
          </Link>

          <div className="map-card-head-right">
            {isReturnTarget && (
              <span className="map-card-return-pill" data-testid={`map-return-pill-${item.id}`}>
                刚查看
              </span>
            )}
            <button
              type="button"
              className={`map-card-preview-btn${isPreviewOpen ? ' is-open' : ''}`}
              data-map-preview-btn={item.id}
              aria-label={`速览 ${item.name} ${item.en}`}
              aria-pressed={isSelected}
              aria-expanded={isPreviewOpen}
              aria-controls={isPreviewOpen ? 'map-details' : undefined}
              onClick={(event) => onSelectPreview(item.id, event.detail === 0)}
              onKeyDown={handlePreviewKeyDown}
            >
              <Icon name="eye" className="ic" />
              <span>速览</span>
            </button>
          </div>
        </div>

        <div className="map-card-tags">
          <span className="map-tag">{groupLabel}</span>
          {hasModel ? (
            <span className="map-tag map-tag-model" data-testid={`map-catalog-model-tag-${item.id}`}>
              有物理模型
            </span>
          ) : (
            <span className="map-tag">仅基础资料</span>
          )}
          {item.featured && <span className="map-tag map-tag-featured">站内精选</span>}
        </div>

        {hasModel ? (
          <div className="map-card-model-meta">
            <span className="map-card-stat">
              <span className="num nw">{activeSize}</span> · <span className="num nw">{formatMapInt(matchCount)} 局</span>
            </span>
            {calibrationState === 'small_sample' && <span className="map-card-limit is-warn">小样本</span>}
            {calibrationState === 'rms_only' && <span className="map-card-limit">仅脚本约束</span>}
            {sandbox && <span className="map-card-sandbox-note">{sandbox.cardLabel}</span>}
          </div>
        ) : (
          <p className="map-card-basic-note">未建模 · 可查地形与侦察</p>
        )}
      </div>
    </article>
  );
}
