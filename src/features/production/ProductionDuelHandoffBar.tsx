import { Link } from 'react-router-dom';
import type { ProductionDuelHandoffResult } from '../../domain/productionToDuel';
import { Icon } from '../../shared/ui/Icon';

export interface ProductionDuelHandoffBarProps {
  readonly handoff: ProductionDuelHandoffResult;
  readonly testId?: string;
}

/**
 * 生产工具（训练总价 / 阵容新增费用）→ 混编单位 PK（bPending=true）统一操作条（issue 2619）。
 * 仅展示已校验后的实际交付人数与科技口径，阻断时不残留旧 href。
 */
export function ProductionDuelHandoffBar({ handoff, testId = 'production-duel-handoff' }: ProductionDuelHandoffBarProps) {
  const hasDetail = handoff.errors.length > 0 || handoff.warnings.length > 0 || handoff.notes.length > 0;
  return (
    <div className="prod-duel-bar ds-inset" data-t={testId} data-testid={testId}>
      <div className="prod-duel-bar-head">
        <div className="prod-duel-bar-copy">
          <div className="prod-duel-bar-title">
            <Icon name="swords" />
            <span>带兵去单位 PK 试打</span>
            {handoff.rows.length > 0 && (
              <span className="prod-duel-bar-summary num nw">
                {handoff.rows.length} 种 · {handoff.totalQty} 人
              </span>
            )}
          </div>
          {handoff.rows.length > 0 && (
            <p className="prod-duel-bar-roster">
              A 方阵容：{handoff.rows.map((r) => `${r.unitZh} × ${r.qty}`).join('、')}
            </p>
          )}
        </div>
        {handoff.enabled && handoff.href ? (
          <Link className="btn prod-duel-cta is-primary" data-t={`${testId}-cta`} to={handoff.href}>
            <Icon name="swords" />
            <span>{handoff.ctaLabel}</span>
            <Icon name="arrow-right" />
          </Link>
        ) : (
          <button type="button" className="btn prod-duel-cta" data-t={`${testId}-cta`} disabled>
            <Icon name="swords" />
            <span>{handoff.ctaLabel}</span>
          </button>
        )}
      </div>
      {hasDetail && (
        <div className="prod-duel-messages">
          {handoff.errors.map((msg) => (
            <p key={msg} className="prod-duel-msg is-error" role="alert">
              <Icon name="circle-alert" />
              <span>{msg}</span>
            </p>
          ))}
          {handoff.warnings.map((msg) => (
            <p key={msg} className="prod-duel-msg is-warn" role="status">
              <Icon name="triangle-alert" />
              <span>{msg}</span>
            </p>
          ))}
          {handoff.notes.map((msg) => (
            <p key={msg} className="prod-duel-msg is-note">
              <Icon name="info" />
              <span>{msg}</span>
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
