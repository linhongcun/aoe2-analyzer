import { useId } from 'react';
import { Link } from 'react-router-dom';
import type { SimResearchPricesData } from '../../../data/simResearchPrices';
import { militaryTechAge } from '../../../domain/availabilityAge';
import type { CivRelicBonus } from '../../../domain/effects';
import { AGE_ZH } from '../../../domain/ratings';
import type { SimCostBadgeKind } from '../../../domain/simEffectiveCost';
import { quoteSimTechPrice } from '../../../domain/simResearchCost';
import { simGroup, type SimTech } from '../../../domain/simulator';
import { TechIcon } from '../art';
import { RelicCountSelector } from '../RelicCountSelector';
import { SimRowPrice } from './SimResearchSummary';

/** Shared grouped tech checkbox list & optional relic condition selector for SimPanel and SimTechColumn. */
export function SimTechGroupList({
  avail,
  civ,
  age,
  sel,
  isCheckable,
  onToggle,
  costTechBadges,
  researchPrices,
  subheadingTag = 'h3',
  subheadingClassName = 'sim-group-title',
  relicControl,
}: {
  avail: readonly SimTech[];
  civ: string;
  age: number;
  sel: ReadonlySet<number>;
  isCheckable: (item: SimTech) => boolean;
  onToggle: (techId: number) => void;
  costTechBadges?: ReadonlyMap<number, SimCostBadgeKind>;
  researchPrices?: SimResearchPricesData;
  subheadingTag?: 'h3' | 'h4';
  subheadingClassName?: string;
  relicControl?: { value: number; bonus: CivRelicBonus; onChange: (relics: number) => void };
}) {
  const Subheading = subheadingTag;
  const noteIdPrefix = useId();
  const groups: Record<string, SimTech[]> = {};
  avail.forEach((item) => (groups[simGroup(item.t)] ??= []).push(item));

  return (
    <>
      {relicControl && (
        <div className="simg" data-t="sim-match-conditions">
          <Subheading className={subheadingClassName}>对局条件</Subheading>
          <RelicCountSelector
            variant="sim"
            value={relicControl.value}
            maxRelics={relicControl.bonus.maxRelics}
            perRelicAtk={relicControl.bonus.perRelicAtk}
            maxAtk={relicControl.bonus.maxAtk}
            ageLocked={age < relicControl.bonus.minAge}
            onChange={relicControl.onChange}
          />
        </div>
      )}
      {Object.entries(groups).map(([groupName, list]) => (
        <div className="simg" key={groupName}>
          <Subheading className={subheadingClassName}>{groupName}</Subheading>
          {list.map((item) => {
            const { t, ef, scopeNote } = item;
            const on = sel.has(t.id);
            const checkable = isCheckable(item);
            const badge = costTechBadges?.get(t.id);
            const late = militaryTechAge(civ, t.id, t.age) > age && !on;
            const noteText = !ef && scopeNote ? scopeNote : !ef && t.desc ? t.desc : '';
            const noteId = noteText ? `${noteIdPrefix}-note-${t.id}` : undefined;
            return (
              <div key={t.id} className={`simt sim-embed${on ? ' on' : ''}${checkable ? '' : ' txt'}${late ? ' late' : ''}`}>
                <div className="sim-embed-main">
                  {checkable ? (
                    <label className="sim-check">
                      <input type="checkbox" checked={on} aria-label={t.zh} aria-describedby={noteId} onChange={() => onToggle(t.id)} />
                    </label>
                  ) : (
                    <span className="tag">仅文本</span>
                  )}
                  <Link className="ulink tlink sim-embed-link" to={`/tech/${t.id}`}>
                    <TechIcon t={t} />
                    <span>{t.zh}</span>
                  </Link>
                </div>
                {(badge === 'cost' || badge === 'partial') && (
                  <span className="sim-cost-badge is-good nw" data-t="sim-cost-badge">
                    影响造价
                  </span>
                )}
                {(badge === 'partial' || badge === 'undecoded') && (
                  <span className="sim-cost-badge is-warn nw" data-t="sim-undecoded-badge">
                    含未解码效果
                  </span>
                )}
                <small>{AGE_ZH[t.age]!.slice(0, 2)}</small>
                <SimRowPrice quote={quoteSimTechPrice(t, civ, age, researchPrices)} rt={t.rt} />
                {!ef && scopeNote ? (
                  <div id={noteId} className="sim-scope-note" data-t="sim-scope-note">
                    {scopeNote}
                  </div>
                ) : (
                  !ef && t.desc && <div id={noteId} className="note">{t.desc}</div>
                )}
              </div>
            );
          })}
        </div>
      ))}
      {!avail.length && <p className="note">该文明没有可影响此对象的已编码科技</p>}
    </>
  );
}
