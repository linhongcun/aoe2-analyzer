/** 地图详情页右侧辅栏与基础地图来源说明块。 */
import type { ReactNode } from 'react';
import { MAP_CATALOG as catalog } from '../../../data/mapCatalog';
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

export function MapDetailRail({ map, sandboxNode }: { readonly map: MapCatalogItem; readonly sandboxNode?: ReactNode }) {
  const shortDesc = stripMapNamePrefix(map.description, map.name);

  return (
    <aside className="map-detail-rail" aria-label="沙盘与侦察说明">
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
