import type { KeyboardEvent, MouseEvent } from 'react';
import type { FormationBatchEvaluation, ImperialGoldTierCardState, ImperialGoldTiersProjection } from '../../../domain/civFormations';
import { Icon } from '../../../shared/ui/Icon';

function fmtVal(value: number): string {
  return value.toLocaleString('zh-CN', { maximumFractionDigits: 3 });
}

interface FormationGoldTiersPanelProps {
  readonly evaluation: FormationBatchEvaluation;
  readonly goldTiers: ImperialGoldTiersProjection;
  readonly projectionPending: boolean;
  readonly editorOpen: boolean;
  readonly hasTotalError: boolean;
  readonly receipts: readonly string[];
  readonly onSelectTier: (card: Extract<ImperialGoldTierCardState, { readonly status: 'available' }>) => void;
}

function deltaText(delta: number): string {
  if (delta > 0) return `较当前 +${fmtVal(delta)} 金`;
  if (delta < 0) return `较当前 −${fmtVal(Math.abs(delta))} 金`;
  return '较当前 0 金';
}

function CardBody({
  card,
  currentBlocked,
}: {
  readonly card: Extract<ImperialGoldTierCardState, { readonly status: 'available' }>;
  readonly currentBlocked: boolean;
}) {
  const quote = card.quote;
  const quoteExact = quote.pricingStatus === 'exact' && quote.allocation.ok && quote.totals !== null;
  const showCurrentPrice = !card.active || !currentBlocked;
  return (
    <>
      <span className="fm-tier-card-head">
        <span className="fm-tier-title-wrap">
          <span className="fm-tier-name">{card.label}</span>
          {card.active && (
            <span className="fm-tier-current-badge">
              <Icon name="check" />
              当前方案
            </span>
          )}
        </span>
        {!card.active && <Icon name="chevron-right" className="ic fm-tier-chevron" />}
      </span>
      <span className="fm-tier-route-name">{card.displayTitle}</span>
      {quote.rows ? (
        <span className="fm-tier-line-summary">
          {quote.rows.map((row) => (
            <span key={row.unitId} className="fm-tier-line-item">
              {row.unitZh} <span className="num nw">{row.qty} 名</span>
            </span>
          ))}
        </span>
      ) : (
        <span className="fm-tier-line-summary fm-tier-rows-unavailable">配兵待修正</span>
      )}
      {quote.rows && (
        <span className="fm-tier-lines-bar" aria-hidden="true">
          {quote.rows.map((row, index) => (
            <span key={row.unitId} className={`fm-tier-lines-seg is-unit-${index % 4}`} style={{ width: `${(row.shareTenths / 10).toFixed(1)}%` }} />
          ))}
        </span>
      )}
      <span className="fm-tier-price-row">
        {quoteExact && showCurrentPrice ? (
          <span className="fm-tier-gold num nw" data-testid={`fm-tier-gold-${card.tierId}`}>
            {fmtVal(quote.totals!.Gold)} 金
          </span>
        ) : showCurrentPrice ? (
          <span className="fm-tier-gold fm-tier-gold-state" data-testid={`fm-tier-gold-state-${card.tierId}`}>
            {quote.pricingStatus === 'unlock-required'
              ? '需确认解锁'
              : quote.pricingStatus === 'estimate'
                ? '估算'
                : quote.pricingStatus === 'unavailable'
                  ? '暂无法核费'
                  : ''}
          </span>
        ) : (
          <span className="fm-tier-gold fm-tier-gold-pending" aria-hidden="true" />
        )}
        <span className="fm-tier-card-foot">
          {!card.active && card.goldDelta !== null && (
            <span className="fm-tier-delta num nw" data-testid={`fm-tier-gold-delta-${card.tierId}`}>
              {deltaText(card.goldDelta)}
            </span>
          )}
          {card.fallbackTotal !== null && (
            <span className="fm-tier-fallback" data-testid={`fm-tier-fallback-${card.tierId}`}>
              切换后按 <span className="num nw">{card.fallbackTotal} 名</span>计算
            </span>
          )}
          {card.adoptedGoldNotice && (
            <span className="fm-tier-adopted-note" data-testid="fm-tier-adopted-gold-note">
              当前配兵含耗金调整。
            </span>
          )}
        </span>
      </span>
      {quote.freeGoldTechHints.length > 0 && (
        <span className="fm-tier-free-gold-notes" data-testid={`fm-tier-free-gold-${card.tierId}`}>
          {quote.freeGoldTechHints.map((hint) => (
            <span key={hint.techId}>{hint.text}</span>
          ))}
        </span>
      )}
    </>
  );
}

export function FormationGoldTiersPanel({
  evaluation,
  goldTiers,
  projectionPending,
  editorOpen,
  hasTotalError,
  receipts,
  onSelectTier,
}: FormationGoldTiersPanelProps) {
  const blockReason =
    hasTotalError || evaluation.inPlaceError
      ? '请先修正总兵量。'
      : evaluation.linkError
        ? '请先重设配兵条件。'
        : editorOpen
          ? '请先确认或取消敌情编辑。'
          : null;
  const interactionsBlocked = Boolean(blockReason) || projectionPending;

  const intercept = (event: MouseEvent<HTMLButtonElement> | KeyboardEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
  };
  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, disabled: boolean) => {
    if ((event.key === 'Enter' || event.key === ' ') && disabled) intercept(event);
  };

  return (
    <section
      className="fm-batch-card fm-tiers-panel"
      data-testid="fm-gold-tiers-panel"
      aria-labelledby="fm-tiers-heading"
      aria-busy={projectionPending || undefined}
    >
      <div className="fm-tiers-head">
        <h4 id="fm-tiers-heading">黄金档位</h4>
        <span className="fm-tiers-head-hint">切换整套阵容</span>
      </div>

      {projectionPending && (
        <div className="fm-batch-pending fm-tiers-pending-inline" role="status" data-testid="fm-tiers-pending">
          <p>正在核对兵种和训练费…</p>
        </div>
      )}

      {blockReason && (
        <p id="fm-tiers-block-reason" className="fm-tiers-block-reason" role="status" data-testid="fm-tiers-block-reason">
          {blockReason}
        </p>
      )}
      {!blockReason && goldTiers.currentPriceInexactNote && (
        <p className="fm-tier-note" data-testid="fm-tiers-inexact-note">
          {goldTiers.currentPriceInexactNote}
        </p>
      )}
      {goldTiers.isCandidateView && (
        <p className="fm-tier-note" data-testid="fm-tiers-candidate-note">
          当前查看候选路线，点击下方档位可切回正式阵容
        </p>
      )}

      <div className="fm-tiers-list" role="group" aria-label="按黄金余量选阵容" data-testid="fm-tiers-list">
        {goldTiers.cards.map((card) => {
          if (card.status !== 'available') {
            return (
              <button
                key={card.tierId}
                type="button"
                className={`fm-tier-card is-gap is-tier-${card.tierId}`}
                data-testid={`fm-tier-card-${card.tierId}`}
                aria-pressed="false"
                aria-disabled="true"
                onClick={intercept}
                onKeyDown={(event) => handleKeyDown(event, true)}
              >
                <span className="fm-tier-card-head">
                  <span className="fm-tier-name">{card.label}</span>
                </span>
                <span className="fm-tier-gap-kind">{card.status === 'natural-gap' ? '天然缺档' : '暂未收录'}</span>
                <span className="fm-tier-gap-reason">{card.reason}</span>
              </button>
            );
          }
          const disabled = interactionsBlocked;
          return (
            <button
              key={card.tierId}
              type="button"
              className={`fm-tier-card is-selectable${card.active ? ' is-selected' : ''} is-tier-${card.tierId}`}
              data-testid={`fm-tier-card-${card.tierId}`}
              aria-pressed={card.active}
              aria-disabled={disabled || undefined}
              aria-describedby={disabled && blockReason ? 'fm-tiers-block-reason' : undefined}
              onClick={(event) => {
                if (disabled || card.active) {
                  intercept(event);
                  return;
                }
                onSelectTier(card);
              }}
              onKeyDown={(event) => handleKeyDown(event, disabled)}
            >
              <CardBody card={card} currentBlocked={Boolean(blockReason)} />
            </button>
          );
        })}
      </div>

      {goldTiers.hasLowTierOption && <p className="fm-tiers-footnote">免金仅指训练补兵不耗金，升级与特科研究费另计。</p>}
      {receipts.length > 0 && (
        <div className="fm-tier-receipts" data-testid="fm-tier-receipts">
          {receipts.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      )}
    </section>
  );
}
