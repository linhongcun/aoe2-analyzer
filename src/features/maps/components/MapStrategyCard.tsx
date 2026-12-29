/** 地图详情页轻量只读战略导流卡（仅导入 strategyRoute，零跨 feature 引用，issue 2644）。 */
import { Link } from 'react-router-dom';
import type { MapMatchSize, MapPlayerRole } from '../../../domain/mapModelTypes';
import { buildStrategyHref, saveStrategyMapReturnSnapshot, strategyMapSummary, type StrategyTopicSlug } from '../../../domain/strategyRoute';
import { Icon } from '../../../shared/ui/Icon';

export interface MapStrategyCardProps {
  readonly mapId: string;
  readonly size: MapMatchSize;
  readonly originKey: string;
  readonly role?: MapPlayerRole;
}

export function MapStrategyCard({ mapId, size, originKey, role }: MapStrategyCardProps) {
  const reg = strategyMapSummary(mapId);
  if (!reg) return null;
  const targetTopic: StrategyTopicSlug =
    reg.mapId === 'arabia' && (size === '3v3' || size === '4v4') && role === 'pocket'
      ? 'pocket-cavalry'
      : reg.defaultTopic;
  const href = buildStrategyHref({ map: reg.mapId, topic: targetTopic, size });

  const handleClick = () => {
    saveStrategyMapReturnSnapshot({
      originKey,
      mapId,
      size,
      scrollY: typeof window !== 'undefined' ? window.scrollY : 0,
      targetTestId: 'map-strategy-link',
    });
  };

  return (
    <section className="map-sandbox-card map-strategy-card" aria-label={reg.title} data-testid="map-strategy-card">
      <div className="map-sandbox-card-head">
        <span className="map-sandbox-kicker">
          <Icon name="flag" className="ic" />
          <span>{reg.title}</span>
        </span>
        <span className="map-sandbox-badge">
          <span className="num nw">{reg.topics.length} 个</span>专题
        </span>
      </div>
      <p className="map-sandbox-desc">{reg.cardSummary}</p>
      <Link className="map-sandbox-cta is-secondary" to={href} data-testid="map-strategy-link" onClick={handleClick}>
        <Icon name="flag" className="ic" />
        <span>查看该图战略</span>
        <Icon name="arrow-right" className="ic" />
      </Link>
    </section>
  );
}
