import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { SimReadyState } from '../../../domain/simWorkbench';
import { TechIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { RelicCountSelector } from '../../../shared/ui/RelicCountSelector';
import { SimTeamBonusCard, type SimTeamBonusItem } from '../../../shared/ui/sim/SimTeamBonusCard';
import { SimPlainCost, SimResourceList } from './SimCostAtoms';
import type { SimTechGroupsModel, SimTechRowView } from './simWorkbenchTechView';

export interface SimTechColumnProps {
  state: SimReadyState;
  groupsModel: SimTechGroupsModel;
  teamBonuses: readonly SimTeamBonusItem[];
  summaryBar: ReactNode;
  onToggleTech: (techId: number, triggerEl?: HTMLElement | null) => void;
  onChangeRelics: (relics: number) => void;
  onBeforeDetailLink?: (el: HTMLElement | null) => void;
}

function TechRowPrice({ row, descId }: { row: SimTechRowView; descId: string }) {
  const { quote, status, tech, hasBaseCost, baseCost, hintText, hintTone } = row;
  const isCatalogOnly = status === 'text-only' || status === 'blocked';
  const showUpgradeBadge = status === 'upgrade-preview';
  const showDiscountBadge = !isCatalogOnly && !showUpgradeBadge && quote.state === 'discounted';
  const showFreeBadge = !isCatalogOnly && quote.state === 'free';
  const showUnverifiedBadge = !isCatalogOnly && quote.state === 'unverified';
  const showBasePriceLine = !isCatalogOnly && hasBaseCost && (quote.state === 'discounted' || quote.state === 'free');

  return (
    <div id={descId} className="simw-tech-meta" data-price-state={isCatalogOnly ? 'catalog' : quote.state}>
      <div className="simw-tech-price-line">
        {isCatalogOnly ? (
          <>
            <span className="simw-price-k nw">目录原价</span>
            <SimResourceList cost={baseCost} compact />
          </>
        ) : (
          <>
            {showUpgradeBadge && (
              <span className="simw-pill is-upgrade nw" data-t="sim-row-upgrade">
                升代预估
              </span>
            )}
            {showDiscountBadge && (
              <span className="simw-pill is-good nw" data-t="sim-row-discounted">
                折后
              </span>
            )}
            {showFreeBadge && (
              <span className="simw-pill is-good nw" data-t="sim-row-free">
                免费
              </span>
            )}
            {showUnverifiedBadge && (
              <span className="simw-pill is-warn nw" data-t="sim-row-unverified">
                费用未核实
              </span>
            )}
            {(quote.state === 'normal' || quote.state === 'discounted') && quote.cost && (
              <SimResourceList cost={quote.cost} base={quote.discounted ? quote.baseCost : undefined} compact />
            )}
          </>
        )}
        <span className="simw-tech-rt num nw">
          <Icon name="clock" className="ic simw-rt-ic" />
          {tech.rt} 秒
        </span>
      </div>

      {showBasePriceLine && (
        <div className="simw-tech-base-line">
          <span>目录原价</span> <SimPlainCost cost={baseCost} />
        </div>
      )}

      {hintText && (
        <div className={`simw-tech-hint${hintTone === 'warn' ? ' is-warn' : ''}`} data-t="sim-row-hint">
          {hintText}
        </div>
      )}
    </div>
  );
}

/** Left column step 2: sticky mobile summary slot, optional relics, grouped tech rows, and own team bonus. */
export function SimTechColumn({ state, groupsModel, teamBonuses, summaryBar, onToggleTech, onChangeRelics, onBeforeDetailLink }: SimTechColumnProps) {
  return (
    <div className="simw-tech-col">
      {summaryBar}

      <section className="simw-tech-card ds-panel" aria-labelledby="simw-step2-title" data-t="simw-tech-card">
        <div className="simw-step-head simw-step2-head">
          <div className="simw-step-title-wrap">
            <span className="simw-step-num num" aria-hidden="true">
              2
            </span>
            <h2 id="simw-step2-title" className="simw-step-title">
              勾选科技
            </h2>
          </div>
          <span className="simw-step-tip">点名称查详情，勾选即算</span>
        </div>

        {state.relicBonus && (
          <div className="simw-relic-wrap" data-t="sim-match-conditions">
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

        {groupsModel.groups.map((group) => (
          <div className="simw-group" key={group.building} data-group={group.building}>
            <div className="simw-group-head">
              <h3 className="simw-group-title">{group.building}</h3>
              <span className="simw-group-colhead">研究费用 · 目录时长</span>
            </div>

            <div className="simw-group-list">
              {group.rows.map((row) => {
                const { tech, selected, checkable, disabled, status, effAgeShort, effectTag, effectTagLabel, descText } = row;
                const descId = `sim-tech-meta-${tech.id}`;
                const rowClass = [
                  'simt',
                  'simw-tech-row',
                  selected ? 'on' : '',
                  !checkable ? 'txt' : '',
                  status === 'upgrade-preview' ? 'late is-upgrade' : '',
                  status === 'blocked' ? 'is-blocked' : '',
                ]
                  .filter(Boolean)
                  .join(' ');

                return (
                  <div key={tech.id} className={rowClass} data-tech-id={tech.id} data-row-status={status}>
                    <div className="simw-tech-main">
                      {checkable && (
                        <span className="simw-check-wrap">
                          <input
                            id={`sim-tech-${tech.id}`}
                            type="checkbox"
                            className="simw-check-input"
                            checked={selected}
                            disabled={disabled}
                            aria-label={tech.zh}
                            aria-describedby={descId}
                            onChange={(e) => onToggleTech(tech.id, e.currentTarget)}
                          />
                          <span className={`simw-check-box${selected ? ' is-checked' : ''}${disabled ? ' is-disabled' : ''}`} aria-hidden="true">
                            {selected && <Icon name="check" />}
                          </span>
                        </span>
                      )}

                      <div className="simw-tech-identity">
                        <Link className="simw-tech-link" to={`/tech/${tech.id}`} onClick={(e) => onBeforeDetailLink?.(e.currentTarget)}>
                          <TechIcon t={tech} />
                          <span className="simw-tech-name">{tech.zh}</span>
                        </Link>
                        {effAgeShort && <span className="simw-age-tag nw">{effAgeShort}</span>}
                        {effectTagLabel && (
                          <span
                            className={`simw-effect-tag nw is-${effectTag}`}
                            data-t={effectTag === 'text-only' ? 'sim-text-only-tag' : effectTag === 'undecoded' ? 'sim-undecoded-badge' : 'sim-cost-badge'}
                          >
                            {effectTagLabel}
                          </span>
                        )}
                      </div>
                    </div>

                    <TechRowPrice row={row} descId={descId} />

                    {descText && (
                      <p className="simw-tech-desc" data-t={row.item.scopeNote ? 'sim-scope-note' : 'sim-tech-desc'}>
                        {descText}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}

        {!groupsModel.hasSelectableTechs && (
          <p className="simw-no-selectable" data-t="simw-no-selectable">
            没有可勾选的科技。仍显示适用的自动效果。
          </p>
        )}
      </section>

      <SimTeamBonusCard civ={state.civ} teamBonuses={teamBonuses} headingLevel={2} />
    </div>
  );
}
