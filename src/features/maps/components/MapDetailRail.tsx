/** 地图详情页右侧辅栏与基础地图来源说明块。 */
import type { ReactNode } from 'react';
import { MAP_CATALOG as catalog } from '../../../data/mapCatalog';
import type { MapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { formatMapInt } from '../../../domain/mapMetricFormat';
import { Icon } from '../../../shared/ui/Icon';
import { stripMapNamePrefix, type MapCatalogItem } from '../mapCatalogParams';

export function MapSourceLinksBlock({ map }: { readonly map: MapCatalogItem }) {
  return (
    <>
      <p className="note">地图图像与游戏内说明由 AoE2 Companion 整理，版权归 Microsoft 所有。地形预览用于辨认地图，每局布局会变化。</p>
      <ul className="map-source-links">
        <li>
          <a href={map.preview.sourceUrl} target="_blank" rel="noopener noreferrer">
            <span>预览图原件</span>
            <Icon name="external-link" className="ic" />
          </a>
        </li>
        <li>
          <a href={catalog.meta.sourceUrls.zh} target="_blank" rel="noopener noreferrer">
            <span>中文名与说明</span>
            <Icon name="external-link" className="ic" />
          </a>
        </li>
        <li>
          <a href={catalog.meta.sourceUrls.en} target="_blank" rel="noopener noreferrer">
            <span>英文名与说明</span>
            <Icon name="external-link" className="ic" />
          </a>
        </li>
      </ul>
      <p className="note map-checked-dates">
        地图目录核对于{' '}
        <time className="nw" dateTime={catalog.meta.checkedAt}>
          {catalog.meta.checkedAt}
        </time>{' '}
        · 侦察说明核对于{' '}
        <time className="nw" dateTime={map.checkedAt}>
          {map.checkedAt}
        </time>
      </p>
    </>
  );
}

export function MapDetailRail({
  map,
  calibration,
  sandboxNode,
  onJumpProvenance,
}: {
  readonly map: MapCatalogItem;
  readonly calibration: MapCalibrationSummary;
  readonly sandboxNode?: ReactNode;
  readonly onJumpProvenance: () => void;
}) {
  const shortDesc = stripMapNamePrefix(map.description, map.name);

  return (
    <aside className="map-detail-rail" aria-label="当前资料与侦察说明">
      <section className="map-rail-card" aria-label="当前资料">
        <h2 className="map-rail-title">当前资料</h2>
        <dl className="map-rail-dl">
          <div>
            <dt>基础数据</dt>
            <dd className="num nw">DE {calibration.dataBuild}</dd>
          </div>
          <div>
            <dt>地图脚本</dt>
            <dd className="nw">{calibration.scriptFile}</dd>
          </div>
          <div>
            <dt>录像样本</dt>
            <dd className="num nw">
              {formatMapInt(calibration.sampleMatchCount)} 局
              {calibration.state === 'small_sample' ? '（小样本）' : calibration.state === 'rms_only' ? '（仅脚本）' : ''}
            </dd>
          </div>
        </dl>
        <button type="button" className="map-rail-prov-btn" data-testid="map-rail-view-provenance" onClick={onJumpProvenance}>
          <Icon name="database" className="ic" />
          <span>查看样本与来源</span>
        </button>
      </section>

      {sandboxNode}

      <section className="map-rail-card" aria-label="地形与侦察">
        <h2 className="map-rail-title">地形与侦察</h2>
        <div className="map-rail-copy">
          <h3>地图特点</h3>
          <p>{shortDesc}</p>
          <h3>地形与侦察</h3>
          <p>{map.scouting}</p>
        </div>
        <div className="map-rail-sources">
          <MapSourceLinksBlock map={map} />
        </div>
      </section>
    </aside>
  );
}
