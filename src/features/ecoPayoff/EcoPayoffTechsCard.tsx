import { isPayoffCivTechId, type EcoPayoffConfig, type EcoPayoffResult } from '../../domain/ecoPayoff';
import type { Tech } from '../../domain/types';
import { TechIcon } from '../../shared/ui/art';
import { Icon } from '../../shared/ui/Icon';

export interface EcoPayoffTechsCardProps {
  config: EcoPayoffConfig;
  result: EcoPayoffResult;
  available: Tech[];
  groups: string[];
  missingPrereqIds: Set<number>;
  hasInvalidKnown: boolean;
  open: boolean;
  onToggleOpen: () => void;
  onClearManual: () => void;
  onClearInvalid: () => void;
  onToggleTech: (techId: number) => void;
}

export function EcoPayoffTechsCard({
  config,
  result,
  available,
  groups,
  missingPrereqIds,
  hasInvalidKnown,
  open,
  onToggleOpen,
  onClearManual,
  onClearInvalid,
  onToggleTech,
}: EcoPayoffTechsCardProps) {
  return (
    <section className="eco-card ds-panel eco-techs-card">
      <details className="eco-techs-details" open={open}>
        <summary
          id="eco-techs-summary"
          onClick={(e) => {
            e.preventDefault();
            onToggleOpen();
          }}
        >
          <span className="eco-step-head">
            <span className="eco-step-num num" aria-hidden="true">
              3
            </span>
            <span className="eco-summary-title">已研究科技</span>
          </span>
          <span className="eco-summary-right">
            <span className="eco-selected-count num nw">已选 {result.known.size} 项</span>
            <Icon name={open ? 'chevron-up' : 'chevron-down'} />
          </span>
        </summary>
        <div className="eco-techs-body">
          <p className="note">前置科技需手动勾选。独轮推车与手推车只作已有条件，不计其费用和城镇中心占用。</p>
          <div className="eco-techs-toolbar ds-wrap">
            <button
              type="button"
              className="btn"
              disabled={config.known.length === 0}
              onClick={onClearManual}
            >
              清空手动选择
            </button>
            {hasInvalidKnown && (
              <button
                type="button"
                id="eco-clear-invalid-known"
                className="btn"
                onClick={onClearInvalid}
              >
                清除不可用的已有科技
              </button>
            )}
          </div>
          {groups.length === 0 ? (
            <p className="note">当前文明与时代没有可勾选的已有经济科技。</p>
          ) : (
            groups.map((group) => (
              <fieldset className="eco-tech-group" key={group}>
                <legend>{group}</legend>
                {available
                  .filter((t) => t.bz.replace(/\n/g, '') === group)
                  .map((t) => {
                    const isMissingPre = missingPrereqIds.has(t.id);
                    const hintId = isMissingPre ? `eco-prereq-${t.id}` : undefined;
                    const isFree = result.free.has(t.id);
                    return (
                      <div className="eco-check-item" key={t.id}>
                        <div className="eco-check-row">
                          <label className="eco-check ds-row">
                            <input
                              id={`eco-known-${t.id}`}
                              type="checkbox"
                              aria-label={`已有${t.zh}`}
                              aria-invalid={isMissingPre ? true : undefined}
                              aria-describedby={hintId}
                              checked={result.known.has(t.id)}
                              disabled={isFree}
                              onChange={() => onToggleTech(t.id)}
                            />
                            <TechIcon t={t} />
                            <span className="eco-check-name">{t.zh}</span>
                          </label>
                          {isPayoffCivTechId(t.id) && (
                            <span className="eco-tech-badge">{t.bz.replace(/\n/g, '')}独特科技</span>
                          )}
                          {isFree && <span className="eco-free-tag">自动免费</span>}
                        </div>
                        {isMissingPre && (
                          <span id={hintId} className="eco-field-error ds-row-sm">
                            <Icon name="triangle-alert" />
                            <span>请勾选前置科技「{t.zh}」。</span>
                          </span>
                        )}
                      </div>
                    );
                  })}
              </fieldset>
            ))
          )}
        </div>
      </details>
    </section>
  );
}
