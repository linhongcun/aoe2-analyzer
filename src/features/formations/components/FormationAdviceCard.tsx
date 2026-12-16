import type { RefObject } from 'react';
import type { DirectedFormationProjection, FormationCatalog, LowTierGoldWarning } from '../../../domain/civFormations';
import { Icon } from '../../../shared/ui/Icon';

interface FormationAdviceCardProps {
  readonly directed: DirectedFormationProjection;
  readonly catalog: FormationCatalog;
  readonly lowTierGoldWarning?: LowTierGoldWarning;
  readonly headingRef?: RefObject<HTMLHeadingElement>;
  readonly announcement: string;
  readonly onAdopt: () => void;
  readonly onUndo: () => void;
  readonly onToggleTight: () => void;
  readonly onToggleFieldDrop: () => void;
  readonly onToggleDeclaredTech: () => void;
  readonly onToggleSeenOnly: () => void;
}

export function FormationAdviceCard({
  directed,
  catalog,
  lowTierGoldWarning,
  headingRef,
  announcement,
  onAdopt,
  onUndo,
  onToggleTight,
  onToggleFieldDrop,
  onToggleDeclaredTech,
  onToggleSeenOnly,
}: FormationAdviceCardProps) {
  const { match } = directed;
  if (!match) return null;

  const proposal = match.proposal;
  const tight = directed.tightActive && proposal?.tightFallback ? proposal.tightFallback : null;
  const singleAddition = Boolean(
    proposal && !proposal.unchanged && proposal.addedIds?.length === 1 && (proposal.pausedIds?.length ?? 0) === 0,
  );
  const headline = tight ? tight.headline : singleAddition ? '建议补兵' : match.headline;
  const reason = tight ? tight.reason : match.reason;
  const hasRowChange = Boolean(proposal && !proposal.unchanged);
  const showUnknownSeenToggle = directed.enemy.mode === 'specific' && directed.enemy.partnerMode === 'unknown';
  const unitName = (uid: number) => catalog.core.unitById[uid]?.zh ?? `单位 ${uid}`;

  return (
    <section className="fm-advice-card" data-testid="fm-advice-card" aria-labelledby="fm-advice-heading">
      <div className="fm-advice-head">
        <span className="fm-advice-badge" data-testid="fm-advice-basis">
          <Icon name="shield" />
          <span>{match.basisLabel}</span>
        </span>
        {directed.adopted && (
          <span className="fm-advice-adopted-tag" data-testid="fm-adopted-badge">
            <Icon name="check" />
            <span>已选调整</span>
          </span>
        )}
      </div>

      <h4 id="fm-advice-heading" ref={headingRef} tabIndex={-1} className="fm-advice-headline" data-testid="fm-advice-headline">
        {headline}
      </h4>

      <p className="fm-advice-reason" data-testid="fm-advice-reason">
        {reason}
      </p>

      {match.uncoveredPartnerNote && (
        <p className="fm-advice-uncovered" data-testid="fm-advice-uncovered">
          <Icon name="info" />
          <span>{match.uncoveredPartnerNote}</span>
        </p>
      )}

      <p className="fm-advice-invalid" data-testid="fm-advice-invalid">
        <b>何时不该照做：</b>
        {match.invalidWhen}
      </p>

      {match.alternative && (
        <p className="fm-advice-alt" data-testid="fm-advice-alternative">
          <b>条件备选（{match.alternative.condition}）：</b>
          {match.alternative.advice}
        </p>
      )}

      {hasRowChange && proposal && !tight && (
        <div className="fm-advice-diff" data-testid="fm-advice-diff">
          {proposal.addedIds?.map((uid) => (
            <span key={`add-${uid}`} className="fm-diff-chip is-add">
              补入{unitName(uid)}
            </span>
          ))}
          {proposal.pausedIds?.map((uid) => (
            <span key={`pause-${uid}`} className="fm-diff-chip is-pause">
              停补{unitName(uid)}，保留现有兵力
            </span>
          ))}
        </div>
      )}

      {lowTierGoldWarning?.active && lowTierGoldWarning.warn && (
        <div id="fm-low-tier-gold-warn" className="fm-low-tier-gold-warn" role="status" data-testid="fm-low-tier-gold-warn">
          <Icon name="triangle-alert" aria-hidden="true" />
          <p>
            <b>当前为缺金 / 断金档。</b>
            {directed.adopted ? '已选调整需要额外耗金。' : '采纳此调整需额外耗金。'}
            {!directed.adopted && lowTierGoldWarning.hasTightFallback ? '可先看「金紧或来不及」。' : ''}
          </p>
        </div>
      )}

      <div className="fm-advice-actions">
        {hasRowChange && !tight && !directed.adopted && (
          <button type="button" className="fm-hero-btn fm-hero-btn-primary" data-testid="fm-adopt-proposal" aria-pressed="false" aria-describedby={lowTierGoldWarning?.active && lowTierGoldWarning.warn && !directed.adopted ? 'fm-low-tier-gold-warn' : undefined} onClick={onAdopt}>
            选用调整
          </button>
        )}
        {hasRowChange && !tight && directed.adopted && (
          <button type="button" className="fm-hero-btn" data-testid="fm-undo-proposal" onClick={onUndo}>
            <Icon name="rotate-ccw" />
            <span>撤销调整</span>
          </button>
        )}

        {proposal?.tightFallback && (
          <button
            type="button"
            className={`fm-hero-btn${directed.tightActive ? ' is-active' : ''}`}
            data-testid="fm-toggle-tight"
            aria-pressed={directed.tightActive}
            onClick={onToggleTight}
          >
            {directed.tightActive ? '重新看调整' : '金紧或来不及'}
          </button>
        )}

        {directed.canToggleFieldDrop && proposal?.optionalFieldDrop && (
          <button
            type="button"
            className={`fm-hero-btn${directed.fieldDropActive ? ' is-active' : ''}`}
            data-testid="fm-toggle-field-drop"
            aria-pressed={directed.fieldDropActive}
            onClick={onToggleFieldDrop}
          >
            {directed.fieldDropActive ? proposal.optionalFieldDrop.restoreLabel : proposal.optionalFieldDrop.toggleLabel}
          </button>
        )}

        {directed.canToggleDeclaredTech && proposal?.declaredTechException && (
          <button
            type="button"
            className={`fm-hero-btn${directed.activeTechIds.includes(proposal.declaredTechException.techId) ? ' is-active' : ''}`}
            data-testid="fm-toggle-declared-tech"
            aria-pressed={directed.activeTechIds.includes(proposal.declaredTechException.techId)}
            onClick={onToggleDeclaredTech}
          >
            {directed.activeTechIds.includes(proposal.declaredTechException.techId) ? (
              <>
                <Icon name="check" />
                <span>{proposal.declaredTechException.toggleLabel}</span>
              </>
            ) : (
              proposal.declaredTechException.toggleLabel
            )}
          </button>
        )}

        {showUnknownSeenToggle && directed.enemy.mode === 'specific' && (
          <button
            type="button"
            className={`fm-hero-btn${directed.enemy.testSeenOnly ? ' is-active' : ''}`}
            data-testid="fm-toggle-seen-only"
            aria-pressed={directed.enemy.testSeenOnly}
            onClick={onToggleSeenOnly}
          >
            {directed.enemy.testSeenOnly ? '取消只测所见主力' : '只测所见主力'}
          </button>
        )}
      </div>

      {directed.canToggleFieldDrop && proposal?.optionalFieldDrop && (
        <p className="fm-advice-footnote">{proposal.optionalFieldDrop.note}</p>
      )}
      {directed.canToggleDeclaredTech && proposal?.declaredTechException && (
        <p className="fm-advice-footnote" data-testid="fm-declared-tech-note">
          {proposal.declaredTechException.scopeNote}
        </p>
      )}
      {showUnknownSeenToggle && directed.enemy.mode === 'specific' && directed.enemy.testSeenOnly && (
        <p className="fm-advice-footnote" data-testid="fm-seen-only-note">
          仅测所见 · 未计未知搭档。
        </p>
      )}

      <span className="sr-only" role="status" aria-live="polite" data-testid="fm-advice-live">
        {announcement}
      </span>
    </section>
  );
}
