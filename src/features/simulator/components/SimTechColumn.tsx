/** 科技模拟器左栏「勾选科技」（含窄屏吸顶摘要条插槽、圣物条件、分组勾选行与本方常驻团队加成，Issue 1912）。 */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { militaryTechAge } from '../../../domain/availabilityAge';
import { AGE_ZH } from '../../../domain/ratings';
import { costTechBadgeMap } from '../../../domain/simEffectiveCost';
import { quoteSimTechPrice } from '../../../domain/simResearchCost';
import { simGroup, type SimTech } from '../../../domain/simulator';
import type { SimReadyState } from '../../../domain/simWorkbench';
import { TechIcon } from '../../../shared/ui/art';
import { RelicCountSelector } from '../../../shared/ui/RelicCountSelector';
import { SimRowPrice } from '../../../shared/ui/sim/SimResearchSummary';
import { SimTeamBonusCard, type SimTeamBonusItem } from '../../../shared/ui/sim/SimTeamBonusCard';

export interface SimTechColumnProps {
  state: SimReadyState;
  teamBonuses: readonly SimTeamBonusItem[];
  summaryBar: ReactNode;
  onToggleTech: (techId: number) => void;
  onChangeRelics: (relics: number) => void;
}

export function SimTechColumn({ state, teamBonuses, summaryBar, onToggleTech, onChangeRelics }: SimTechColumnProps) {
  const groups: Record<string, SimTech[]> = {};
  state.avail.forEach((item) => (groups[simGroup(item.t)] ??= []).push(item));
  const badges = costTechBadgeMap(state.costTechs);

  return (
    <div className="simw-left">
      {summaryBar}
      <h2 className="simw-col-title simw-left-title">勾选科技</h2>

      {state.relicBonus && (
        <div className="simg" data-t="sim-match-conditions">
          <h3 className="sim-group-title">对局条件</h3>
          <RelicCountSelector
            variant="sim"
            value={state.relics}
            maxRelics={state.relicBonus.maxRelics}
            perRelicAtk={state.relicBonus.perRelicAtk}
            maxAtk={state.relicBonus.maxAtk}
            ageLocked={state.age < state.relicBonus.minAge}
            onChange={onChangeRelics}
          />
        </div>
      )}

      {Object.entries(groups).map(([groupName, list]) => (
        <div className="simg" key={groupName}>
          <h3 className="sim-group-title">{groupName}</h3>
          {list.map(({ t, ef, scopeNote }) => {
            const on = state.sel.has(t.id);
            const checkable = state.selectableAll.has(t.id);
            const badge = badges.get(t.id);
            const late = militaryTechAge(state.civ, t.id, t.age) > state.age && !on;
            return (
              <label key={t.id} className={`simt${on ? ' on' : ''}${checkable ? '' : ' txt'}${late ? ' late' : ''}`}>
                {checkable ? <input type="checkbox" checked={on} onChange={() => onToggleTech(t.id)} /> : <span className="tag">仅文本</span>}
                <TechIcon t={t} />
                <Link className="ulink tlink" to={`/tech/${t.id}`}>
                  {t.zh}
                </Link>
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
                <SimRowPrice quote={quoteSimTechPrice(t, state.civ, state.age)} rt={t.rt} />
                {!ef && scopeNote ? (
                  <div className="sim-scope-note" data-t="sim-scope-note">
                    {scopeNote}
                  </div>
                ) : (
                  !ef && t.desc && <div className="note">{t.desc}</div>
                )}
              </label>
            );
          })}
        </div>
      ))}

      {!state.avail.length && <p className="note">该文明没有可影响此对象的已编码科技</p>}
      <SimTeamBonusCard civ={state.civ} teamBonuses={teamBonuses} headingLevel={2} />
    </div>
  );
}
