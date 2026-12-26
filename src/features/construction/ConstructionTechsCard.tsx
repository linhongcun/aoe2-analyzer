import type { ConstructionResult } from '../../domain/construction';
import type { Tech } from '../../domain/types';
import { TechIcon } from '../../shared/ui/art';
import { Icon } from '../../shared/ui/Icon';

export interface ConstructionTechsCardProps {
  available: Tech[];
  result: ConstructionResult;
  open: boolean;
  onToggleOpen: () => void;
  onToggleTech: (techId: number) => void;
}

export function ConstructionTechsCard({ available, result, open, onToggleOpen, onToggleTech }: ConstructionTechsCardProps) {
  return (
    <section className="ds-card-lg construction-card con-techs-card">
      <details className="con-techs-details" open={open}>
        <summary
          id="construction-techs-summary"
          onClick={(e) => {
            e.preventDefault();
            onToggleOpen();
          }}
        >
          <span className="con-step-head">
            <span className="ds-step-badge" aria-hidden="true">3</span>
            <span className="con-summary-title">已研究科技</span>
          </span>
          <span className="con-summary-right ds-inline ds-muted-sm">
            <span className="num nw">已选 {result.selected.size} 项</span>
            <Icon name={open ? 'chevron-up' : 'chevron-down'} />
          </span>
        </summary>
        <div className="con-techs-body">
          <p className="note">免费与前置科技自动联动。切换文明或时代会重置手选科技。保留带入的合法科技，只有施工效果会改变工期。</p>
          {available.length === 0 ? (
            <p className="note">当前条件没有可选择的施工科技。</p>
          ) : (
            <div className="construction-techs ds-grid-2-sm ds-collapse-mobile">
              {available.map((t) => {
                const isFree = result.free.has(t.id);
                return (
                  <div className="ds-row-wrap" key={t.id}>
                    <label className="construction-check ds-row ds-touch-y">
                      <input
                        id={`construction-tech-${t.id}`}
                        type="checkbox"
                        checked={result.selected.has(t.id)}
                        disabled={isFree}
                        onChange={() => onToggleTech(t.id)}
                      />
                      <TechIcon t={t} eager />
                      <span>{t.zh}</span>
                    </label>
                    {isFree && <span className="ds-pill ds-tone-good con-free-tag">免费生效</span>}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </details>
    </section>
  );
}
