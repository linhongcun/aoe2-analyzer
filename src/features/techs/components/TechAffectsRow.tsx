import type { MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import type { Tech } from '../../../domain/types';
import { BuildingIcon, UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { NumWrappedText } from '../../../shared/ui/widgets';
import type { TechTargetRef } from '../logic/techDetailQuery';
import type { AffectedRowItem } from '../logic/techDetailSummary';
import type { TechInlineSimResult } from '../logic/techInlineSimEngine';
import { TechInlineSimCard } from './TechInlineSimCard';

export interface TechAffectsRowProps {
  readonly tech: Tech;
  readonly row: AffectedRowItem;
  readonly selectedCiv: string;
  readonly selectedTarget: TechTargetRef | null;
  readonly isSelected: boolean;
  readonly tiersOpen: boolean;
  readonly expandedAll: boolean;
  readonly simPending: boolean;
  readonly simError: boolean;
  readonly simResult: TechInlineSimResult | null;
  readonly onToggleLine: (rowKey: string) => void;
  readonly onSelectTarget: (targetToken: string | null, ruleId?: string | null) => void;
  readonly onOpenCivPicker: () => void;
  readonly onSwitchAge: (age: number) => void;
  readonly onRetrySim: () => void;
  readonly onCaptureLeave: (opts: {
    rowKey: string;
    triggerSelector: string;
    expandedAll: boolean;
    expandedLineKey?: string;
    event: MouseEvent<HTMLAnchorElement>;
  }) => void;
}

export function TechAffectsRow({
  tech,
  row,
  selectedCiv,
  selectedTarget,
  isSelected,
  tiersOpen,
  expandedAll,
  simPending,
  simError,
  simResult,
  onToggleLine,
  onSelectTarget,
  onOpenCivPicker,
  onSwitchAge,
  onRetrySim,
  onCaptureLeave,
}: TechAffectsRowProps) {
  const isRowSelected = isSelected && selectedTarget !== null;
  const extraTiersCount = row.tiers && row.tiers.length > 1 ? row.tiers.length - 1 : 0;
  const primaryToken = row.kind === 'building' ? `b${row.building!.id}` : `u${row.primaryUnit!.id}`;
  const activeSimToken = isRowSelected ? selectedTarget!.raw : primaryToken;
  const activeSimName =
    row.kind === 'building' ? row.building!.zh : (row.tiers?.find((t) => `u${t.unit.id}` === activeSimToken)?.unit.zh ?? row.primaryUnit!.zh);

  const objHref =
    row.kind === 'building'
      ? selectedCiv && row.building!.civs.includes(selectedCiv)
        ? `/building/${row.building!.id}?civ=${encodeURIComponent(selectedCiv)}`
        : `/building/${row.building!.id}`
      : selectedCiv && row.primaryUnit!.civs.includes(selectedCiv)
        ? `/unit/${row.primaryUnit!.id}?civ=${encodeURIComponent(selectedCiv)}`
        : `/unit/${row.primaryUnit!.id}`;

  const objLinkSelector = `[data-row-key="${row.rowKey}"] .td-obj-link`;
  const tiersRegionId = `td-tiers-${row.rowKey.replace(/[^a-zA-Z0-9_-]/g, '-')}`;

  return (
    <div className={`td-aff-row-block${isRowSelected ? ' is-selected' : ''}`} data-row-key={row.rowKey} data-group={row.groupSlug}>
      <div className="td-aff-row">
        <div className="td-aff-col-obj" data-t="affect-objects">
          <div className={`td-obj-main${row.kind === 'unit-line' && extraTiersCount > 0 ? ' lchip' : ''}`}>
            <Link
              className="td-obj-link"
              to={objHref}
              aria-label={
                row.primaryDisambiguator ? `${row.kind === 'building' ? row.building!.zh : row.primaryUnit!.zh}（${row.primaryDisambiguator}）` : undefined
              }
              onClick={(e) =>
                onCaptureLeave({
                  rowKey: row.rowKey,
                  triggerSelector: objLinkSelector,
                  expandedAll,
                  expandedLineKey: tiersOpen ? row.rowKey : undefined,
                  event: e,
                })
              }
            >
              {row.kind === 'building' ? <BuildingIcon b={row.building!} /> : <UnitIcon u={row.primaryUnit!} />}
              <span className="td-obj-name">
                {row.kind === 'building' ? row.building!.zh : row.primaryUnit!.zh}
                {row.primaryDisambiguator && <small className="td-obj-disambig">{`（${row.primaryDisambiguator}）`}</small>}
              </span>
            </Link>

            {extraTiersCount > 0 && (
              <button
                type="button"
                className="td-tier-toggle"
                aria-expanded={tiersOpen}
                aria-controls={tiersRegionId}
                aria-label={`另${extraTiersCount}档，${tiersOpen ? '收起' : '展开'}${row.primaryUnit!.zh}同组档位`}
                onClick={() => onToggleLine(row.rowKey)}
              >
                <span className="num nw">{`另${extraTiersCount}档`}</span>
                <Icon name={tiersOpen ? 'chevron-up' : 'chevron-down'} />
              </button>
            )}
          </div>
        </div>

        <div className="td-aff-col-group">
          <span className="td-group-tag">{row.groupZh}</span>
        </div>

        <div className="td-aff-col-effect">
          <NumWrappedText text={row.effectLabel} />
        </div>

        <div className="td-aff-col-action">
          {isRowSelected ? (
            <button
              type="button"
              className="td-sim-btn is-active"
              aria-expanded={true}
              aria-label={`收起 ${activeSimName} 试算`}
              onClick={() => onSelectTarget(null, null)}
            >
              收起
            </button>
          ) : (
            <button
              type="button"
              className="td-sim-btn"
              aria-expanded={false}
              aria-label={`试算 ${activeSimName}`}
              data-t="row-sim-btn"
              data-target={primaryToken}
              onClick={() => onSelectTarget(primaryToken, row.ruleId)}
            >
              试算
            </button>
          )}
        </div>
      </div>

      {extraTiersCount > 0 && tiersOpen && (
        <div className="td-tiers-drawer" id={tiersRegionId} data-t="tiers-drawer">
          {row.tiers!.map((tier) => {
            const token = `u${tier.unit.id}`;
            const tierSelected = isRowSelected && selectedTarget?.raw === token;
            const tierHref =
              selectedCiv && tier.unit.civs.includes(selectedCiv) ? `/unit/${tier.unit.id}?civ=${encodeURIComponent(selectedCiv)}` : `/unit/${tier.unit.id}`;
            return (
              <div className={`td-tier-item${tierSelected ? ' is-selected' : ''}`} key={tier.unit.id}>
                <Link
                  className="td-tier-link"
                  to={tierHref}
                  onClick={(e) =>
                    onCaptureLeave({
                      rowKey: row.rowKey,
                      triggerSelector: `[data-row-key="${row.rowKey}"] .td-tier-link[href*="/unit/${tier.unit.id}"]`,
                      expandedAll,
                      expandedLineKey: row.rowKey,
                      event: e,
                    })
                  }
                >
                  <UnitIcon u={tier.unit} />
                  <span>
                    {tier.unit.zh}
                    {tier.disambiguator ? `（${tier.disambiguator}）` : ''}
                  </span>
                </Link>
                <button
                  type="button"
                  className={`td-sim-btn td-tier-sim-btn${tierSelected ? ' is-active' : ''}`}
                  aria-label={tierSelected ? `收起 ${tier.unit.zh} 试算` : `试算 ${tier.unit.zh}`}
                  onClick={() => onSelectTarget(tierSelected ? null : token, tierSelected ? null : row.ruleId)}
                >
                  {tierSelected ? '收起' : '试算'}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {isRowSelected && (
        <TechInlineSimCard
          tech={tech}
          targetName={activeSimName}
          pending={simPending}
          error={simError}
          result={simResult}
          onRetry={onRetrySim}
          onOpenCivPicker={onOpenCivPicker}
          onSwitchAge={onSwitchAge}
          onClose={() => onSelectTarget(null, null)}
          onLeaveWithAnchor={(triggerSelector, e) =>
            onCaptureLeave({
              rowKey: row.rowKey,
              triggerSelector,
              expandedAll,
              expandedLineKey: tiersOpen ? row.rowKey : undefined,
              event: e,
            })
          }
        />
      )}
    </div>
  );
}
