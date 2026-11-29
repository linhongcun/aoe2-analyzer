/** Issue 757 / 1649：竞技场不挖金直城黄金收支专属机制卡片（地图页按需渲染，标题降级为 h5） */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { civByEn } from '../../../data';
import { CivIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import type { ArenaCastleGold as ArenaCastleGoldCard, ArenaGoldLine } from '../arenaCastleGold';

function Chunks({ line }: { line: ArenaGoldLine }) {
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

function GoldValue({ line }: { line: ArenaGoldLine }) {
  return (
    <dd data-field={line.id} data-pending={line.pending ? 'true' : undefined}>
      <Chunks line={line} />
    </dd>
  );
}

export function ArenaCastleGoldView({ card }: { card: ArenaCastleGoldCard }) {
  const civZh = civByEn(card.civ)?.zh ?? card.civ;
  return (
    <section className="mcm-detail-card" aria-label={card.title} data-testid="arena-castle-gold" data-civ={card.civ}>
      <div className="mcm-detail-head">
        <div className="mcm-detail-title">
          <CivIcon c={{ en: card.civ }} alt="" />
          <h5 tabIndex={-1}>
            <Icon name="scale" className="ic" />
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
            <GoldValue line={line} />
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
