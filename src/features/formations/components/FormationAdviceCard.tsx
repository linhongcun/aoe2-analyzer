import type { RefObject } from 'react';
import type { DirectedFormationProjection, FormationCatalog } from '../../../domain/civFormations';
import { UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';

interface FormationAdviceCardProps {
  readonly directed: DirectedFormationProjection;
  readonly catalog: FormationCatalog;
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
  const headline = tight ? tight.headline : match.headline;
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
          <div className="fm-diff-col">
            <span className="fm-diff-label">原组合</span>
            <div className="fm-diff-units">
              {directed.baseUnits.map((uid) => {
                const u = catalog.core.unitById[uid];
                return (
                  <span className="fm-diff-unit" key={uid}>
                    {u && <UnitIcon u={u} />}
                    <span>{u?.zh ?? uid}</span>
                  </span>
                );
              })}
            </div>
          </div>
          <div className="fm-diff-col">
            <span className="fm-diff-label">{directed.adopted ? '调整后 · 已选用' : '调整后 · 尚未选用'}</span>
            <div className="fm-diff-units">
              {proposal.proposedUnits.map((uid) => {
                const u = catalog.core.unitById[uid];
                return (
                  <span className="fm-diff-unit" key={uid}>
                    {u && <UnitIcon u={u} />}
                    <span>{u?.zh ?? uid}</span>
                  </span>
                );
              })}
            </div>
          </div>
          <div className="fm-diff-notes">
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
        </div>
      )}

      <div className="fm-advice-actions">
        {hasRowChange && !tight && (
          <>
            <button
              type="button"
              className={`fm-hero-btn fm-hero-btn-primary${directed.adopted ? ' is-active' : ''}`}
              data-testid="fm-adopt-proposal"
              aria-pressed={directed.adopted}
              aria-disabled={directed.adopted || undefined}
              onClick={directed.adopted ? undefined : onAdopt}
            >
              {directed.adopted ? (
                <>
                  <Icon name="check" />
                  <span>已采用</span>
                </>
              ) : (
                '选用调整'
              )}
            </button>
            {directed.adopted && (
              <button type="button" className="fm-hero-btn" data-testid="fm-undo-proposal" onClick={onUndo}>
                <Icon name="rotate-ccw" />
                <span>撤销调整</span>
              </button>
            )}
          </>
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
