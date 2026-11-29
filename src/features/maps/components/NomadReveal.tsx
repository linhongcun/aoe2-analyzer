/** Issue 758 / 1649：游牧越南开局定位与揭示边界专属机制卡片（地图页按需渲染，标题降级为 h5） */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { civByEn } from '../../../data';
import { CivIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import type { NomadReveal as NomadRevealCard, NomadRevealLine } from '../nomadReveal';

function Chunks({ line }: { line: NomadRevealLine }) {
  return line.parts.map((part, index) => {
    if (part.kind === 'text') return <span key={index}>{part.text}</span>;
    return (
      <span className="nw" key={index}>
        {part.parts.map((item, itemIndex) =>
          item.kind === 'num' ? (
            <span className="num" key={itemIndex}>
              {item.text}
            </span>
          ) : (
            <span key={itemIndex}>{item.text}</span>
          ),
        )}
      </span>
    );
  });
}

export function NomadRevealView({ card }: { card: NomadRevealCard }) {
  const civZh = civByEn(card.civ)?.zh ?? card.civ;
  return (
    <section className="mcm-detail-card" aria-label={card.title} data-testid="nomad-reveal" data-civ={card.civ} data-bonus-index={card.bonusIndex}>
      <div className="mcm-detail-head">
        <div className="mcm-detail-title">
          <CivIcon c={{ en: card.civ }} alt="" />
          <h5 tabIndex={-1}>
            <Icon name="map" className="ic" />
            <span>
              {card.title} · {civZh}
            </span>
          </h5>
        </div>
        <span className="mcm-mech-badge">文明专属机制</span>
      </div>
      <p className="mcm-detail-summary">{card.summary}</p>
      <dl className="mcm-cost-grid">
        {card.lines.map((line) => (
          <div key={line.id}>
            <dt>{line.label}</dt>
            <dd data-field={line.id} data-pending={line.pending ? 'true' : undefined}>
              <Chunks line={line} />
            </dd>
          </div>
        ))}
      </dl>
      {card.notes.map((note) => (
        <p className="mcm-detail-note" data-note={note.id} key={note.id}>
          {note.text}
        </p>
      ))}
      <div className="mcm-links-row">
        {card.links.map((link) =>
          link.external ? (
            <a className="mcm-link-btn" data-link={link.id} href={link.href} key={link.id} rel="noreferrer" target="_blank">
              <span>{link.label}</span>
              <Icon name="external-link" className="ic" />
            </a>
          ) : (
            <InternalLink href={link.href} id={link.id} key={link.id} label={link.label} />
          ),
        )}
      </div>
    </section>
  );
}

function InternalLink({ href, id, label }: { href: string; id: string; label: string }): ReactNode {
  return (
    <Link className="mcm-link-btn" data-link={id} to={href}>
      {label}
    </Link>
  );
}
