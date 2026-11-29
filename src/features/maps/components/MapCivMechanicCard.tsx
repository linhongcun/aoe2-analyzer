/** Issue 1681：阿拉伯/游牧通用文明专属机制详情卡（不用 article/details/summary，保持地图详情嵌套契约）。 */
import { Link } from 'react-router-dom';
import { civByEn } from '../../../data';
import { CivIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import type { MapCivMechanicCardData } from '../mapCivMechanicCards';
import { MapTacticText } from './MapTacticText';

export function MapCivMechanicCard({ card }: { card: MapCivMechanicCardData }) {
  const civZh = civByEn(card.civ)?.zh ?? card.civ;
  return (
    <section className="mcm-detail-card" aria-label={card.title} data-testid="map-mechanic-card" data-civ={card.civ}>
      <div className="mcm-detail-head">
        <div className="mcm-detail-title">
          <CivIcon c={{ en: card.civ }} alt="" />
          <h5 tabIndex={-1}>
            <Icon name="shield" className="ic" />
            <span>{card.title}</span>
          </h5>
        </div>
        <span className="mcm-mech-badge">文明专属机制</span>
      </div>
      <p className="mcm-detail-summary">
        <MapTacticText text={card.summary} />
      </p>
      <dl className="mcm-cost-grid">
        {card.entries.map((entry) => (
          <div key={entry.heading}>
            <dt>{entry.heading}</dt>
            <dd>
              <MapTacticText text={entry.text} />
            </dd>
          </div>
        ))}
      </dl>
      <p className="mcm-detail-note">
        <MapTacticText text={card.note} />
      </p>
      <div className="mcm-links-row">
        <Link className="mcm-link-btn" data-link="civ" to={card.civHref}>
          文明资料 · {civZh}
        </Link>
        <a className="mcm-link-btn" data-link="source" href={card.sourceHref} rel="noreferrer" target="_blank">
          <span>数据来源</span>
          <Icon name="external-link" className="ic" />
        </a>
      </div>
    </section>
  );
}
