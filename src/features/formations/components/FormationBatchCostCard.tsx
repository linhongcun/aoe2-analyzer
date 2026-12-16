import { useRef, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { civByEn } from '../../../data';
import { DATA_PATCH } from '../../../data/sources';
import type { BatchTrainTotalAction, FormationBatchEvaluation, FormationEntityLink } from '../../../domain/civFormations';
import { FORMATION_BATCH_MAX_TOTAL } from '../../../domain/formationBatchAlloc';
import type { Cost } from '../../../domain/types';
import { RK, StatIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import type { LocalDraftError } from '../logic/useFormationsBatchControls';
import type { RememberEntityFn } from './FormationTakeawayCard';

const RESOURCES = ['Food', 'Wood', 'Gold', 'Stone'] as const;
const RES_LABEL: Record<(typeof RESOURCES)[number], string> = { Food: '食物', Wood: '木材', Gold: '黄金', Stone: '石料' };
const RES_SHORT: Record<(typeof RESOURCES)[number], string> = { Food: '食', Wood: '木', Gold: '金', Stone: '石' };
const AGE_FULL = { 2: '封建时代', 3: '城堡时代', 4: '帝王时代' } as const;

function fmtVal(value: number): string {
  return value.toLocaleString('zh-CN', { maximumFractionDigits: 3 });
}

function CostInline({ cost }: { readonly cost: Cost | null }) {
  if (!cost) return <>单价未核实</>;
  const parts = RESOURCES.filter((k) => (cost[k] ?? 0) > 0).map((k) => `${fmtVal(cost[k]!)} ${RES_SHORT[k]}`);
  if (!parts.length) return <span className="num nw">0 金</span>;
  return (
    <>
      {parts.map((part, index) => (
        <span key={part}>
          <span className="num nw">{part}</span>
          {index < parts.length - 1 ? ' ' : ''}
        </span>
      ))}
    </>
  );
}

interface FormationBatchCostCardProps {
  readonly routeId: string;
  readonly civ: string;
  readonly evaluation: FormationBatchEvaluation;
  readonly trainTotal: BatchTrainTotalAction;
  readonly projectionPending: boolean;
  readonly hasLocalDraftError: boolean;
  readonly batchCostOpen: boolean;
  readonly totalDraft: string;
  readonly totalDraftError: LocalDraftError | null;
  readonly onTotalInputChange: (raw: string) => void;
  readonly onStepTotal: (delta: number) => void;
  readonly onResetTotalTo: (value: number) => void;
  readonly onBatchCostOpenChange: (open: boolean) => void;
  readonly onToggleUnlockTech: (techId: number, zh: string) => void;
  readonly onToggleCostTech: (techId: number, zh: string) => void;
  readonly onEntityClick: RememberEntityFn;
  readonly announcement: string;
}

export function FormationBatchCostCard({
  routeId,
  civ,
  evaluation,
  trainTotal,
  projectionPending,
  hasLocalDraftError,
  batchCostOpen,
  totalDraft,
  totalDraftError,
  onTotalInputChange,
  onStepTotal,
  onResetTotalTo,
  onBatchCostOpenChange,
  onToggleUnlockTech,
  onToggleCostTech,
  onEntityClick,
  announcement,
}: FormationBatchCostCardProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const civZh = civByEn(civ)?.zh ?? civ;
  const rows = evaluation.rows;
  const totals = evaluation.totals;
  const totalDeliveredQty = rows?.reduce((sum, row) => sum + row.deliveredQty, 0) ?? 0;
  const totalSurplusQty = rows?.reduce((sum, row) => sum + row.surplusQty, 0) ?? 0;
  const detailsId = `formation-${routeId}-batch-cost-details`;
  const toggleId = `formation-${routeId}-batch-cost-toggle`;
  const canLinkTrainTotal = Boolean(trainTotal.href && !hasLocalDraftError && !projectionPending);
  const inPlaceTotalErr = evaluation.inPlaceError?.kind === 'total-out-of-range' ? evaluation.inPlaceError : null;
  const activeTotalError = totalDraftError
    ? { message: totalDraftError.message, suggested: totalDraftError.suggestedValue }
    : inPlaceTotalErr
      ? { message: inPlaceTotalErr.message, suggested: inPlaceTotalErr.suggestedTotal }
      : null;

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      onStepTotal(1);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      onStepTotal(-1);
    }
  };

  return (
    <section className="fm-batch-card fm-cost-card" data-testid="fm-batch-cost-card" aria-labelledby="fm-batch-cost-heading">
      <div className="fm-cost-head">
        <div>
          <h4 id="fm-batch-cost-heading">成型费用</h4>
          <p className="fm-cost-sub">一次训练总价 · 不含研究与建筑</p>
        </div>
      </div>

      <div className="fm-stepper-bar fm-total-stepper">
        <label className="fm-stepper-label" htmlFor="fm-total-input">
          总兵量
        </label>
        <div className="fm-stepper-control">
          <button
            type="button"
            className="fm-step-btn"
            data-testid="fm-total-dec"
            aria-label="减少总兵量"
            disabled={!totalDraftError && evaluation.total <= evaluation.minTotal}
            onClick={() => onStepTotal(-1)}
          >
            <Icon name="minus" />
          </button>
          <input
            ref={inputRef}
            id="fm-total-input"
            type="text"
            inputMode="numeric"
            className="fm-step-input num"
            data-testid="fm-total-input"
            value={totalDraft}
            aria-invalid={activeTotalError ? true : undefined}
            aria-describedby={activeTotalError ? 'fm-total-error' : undefined}
            onChange={(event) => onTotalInputChange(event.target.value)}
            onKeyDown={handleKeyDown}
          />
          <span className="fm-step-unit nw" aria-hidden="true">
            名
          </span>
          <button
            type="button"
            className="fm-step-btn"
            data-testid="fm-total-inc"
            aria-label="增加总兵量"
            disabled={!totalDraftError && evaluation.total >= FORMATION_BATCH_MAX_TOTAL}
            onClick={() => onStepTotal(1)}
          >
            <Icon name="plus" />
          </button>
        </div>
        <span className="fm-stepper-hint num nw">
          范围 {evaluation.minTotal}–{FORMATION_BATCH_MAX_TOTAL} 名
        </span>
      </div>

      {activeTotalError && (
        <div id="fm-total-error" className="fm-inline-error" role="alert" data-testid="fm-total-error">
          <p>{activeTotalError.message}</p>
          {activeTotalError.suggested !== undefined && (
            <button
              type="button"
              className="fm-btn fm-btn-sm fm-btn-primary"
              data-testid="fm-fix-total"
              onClick={() => {
                onResetTotalTo(activeTotalError.suggested!);
                requestAnimationFrame(() => inputRef.current?.focus());
              }}
            >
              改为 <span className="num nw">{activeTotalError.suggested} 名</span>
            </button>
          )}
        </div>
      )}

      {evaluation.freeGoldTechHints.length > 0 && (
        <div className="fm-free-gold-notes" data-testid="fm-cost-free-gold-notes">
          {evaluation.freeGoldTechHints.map((hint) => (
            <p key={hint.techId}>{hint.text}</p>
          ))}
        </div>
      )}

      {projectionPending ? (
        <div className="fm-batch-pending" role="status" data-testid="fm-cost-pending">
          <p>正在核对兵种和训练费…</p>
          <p className="fm-batch-pending-sub">已保留你的选择，核对完成后再测算。</p>
        </div>
      ) : evaluation.pricingStatus === 'unlock-required' ? (
        <div className="fm-unlock-gate-card" data-testid="fm-unlock-gate-card">
          {evaluation.missingUnlocks.map((unlock) => (
            <div className="fm-unlock-gate-item" key={unlock.techId}>
              <h5>{unlock.affectedUnitNames.join('、')}暂时不能训练</h5>
              <p>
                {unlock.affectedUnitNames.join('、')}需要{unlock.zh}。先确认研究条件，再计算整队费用。
              </p>
              {unlock.selectable ? (
                <button
                  type="button"
                  className="fm-btn fm-btn-sm fm-btn-primary"
                  data-testid={`fm-assume-unlock-${unlock.techId}`}
                  onClick={() => onToggleUnlockTech(unlock.techId, unlock.zh)}
                >
                  假设已研究{unlock.zh}
                </button>
              ) : (
                <p className="fm-unlock-unavail-note">当前文明或时代无法研究{unlock.zh}。</p>
              )}
            </div>
          ))}
          <p className="fm-cost-footnote">研究费用另计，不含在训练费中。</p>
        </div>
      ) : evaluation.pricingStatus === 'unavailable' ? (
        <div className="fm-cost-notice" data-testid="fm-cost-unavailable">
          <p>{evaluation.unavailableReason ?? '当前组合存在不可训练的兵种。'}</p>
        </div>
      ) : evaluation.pricingStatus === 'estimate' ? (
        <div className="fm-estimate-box" data-testid="fm-batch-estimate">
          <h5>训练费估算</h5>
          <p className="fm-estimate-lead">含未完整核实的费用减免或科技效果，暂不提供整队精确总额。</p>
          {evaluation.estimateProblems.length > 0 && (
            <ul className="fm-estimate-problems">
              {evaluation.estimateProblems.map((prob) => (
                <li key={prob}>{prob}</li>
              ))}
            </ul>
          )}
          {rows && (
            <ul className="fm-estimate-subtotals">
              {rows.map((row) => {
                const entity: FormationEntityLink = {
                  id: row.unitId,
                  kind: 'unit',
                  zh: row.unitZh,
                  href: `/unit/${row.unitId}?civ=${encodeURIComponent(civ)}`,
                };
                return (
                  <li key={row.unitId}>
                    <span>
                      {row.unitZh} <span className="num nw">{row.qty} 名</span>：
                      {row.subtotal ? (
                        <>
                          已知小计 <CostInline cost={row.subtotal} />
                        </>
                      ) : (
                        '单价未核实'
                      )}
                    </span>
                    <Link
                      className="fm-inline-link"
                      to={entity.href}
                      onClick={(event) => onEntityClick(event, civ, routeId, entity, entity.href, `fm-est-unit-${row.unitId}`)}
                    >
                      核对{row.unitZh}资料
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          {evaluation.costTechOptions.length > 0 && (
            <div className="fm-tech-chip-row" role="group" aria-label="可选费用科技">
              {evaluation.costTechOptions.map((opt) => (
                <button
                  key={opt.techId}
                  type="button"
                  className={`fm-btn fm-btn-sm${opt.selected ? ' is-selected' : ''}`}
                  data-testid={`fm-cost-tech-${opt.techId}`}
                  aria-pressed={opt.selected}
                  onClick={() => onToggleCostTech(opt.techId, opt.zh)}
                >
                  {opt.selected && <Icon name="check" />}
                  <span>
                    {opt.zh}
                    {opt.partial ? '（部分估算）' : ''}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : rows && totals ? (
        <>
          {totalDraftError && (
            <p className="fm-cost-stale-note" data-testid="fm-cost-stale-note">
              下方费用仍按上次有效的 <span className="num nw">{evaluation.total} 名</span>计算。
            </p>
          )}
          <div className="fm-cost-res-grid" data-testid="fm-batch-cost-totals">
            {RESOURCES.filter((key) => key !== 'Stone' || totals.Stone > 0).map((key) => (
              <div className={`fm-cost-res-item is-res-${key.toLowerCase()}`} key={key}>
                <span className="fm-cost-res-label">
                  <StatIcon k={RK[key] ?? ''} t="" />
                  {RES_LABEL[key]}
                </span>
                <b className="fm-cost-res-num num nw" data-testid={`fm-batch-total-${key.toLowerCase()}`}>
                  {fmtVal(totals[key])} {RES_SHORT[key]}
                </b>
              </div>
            ))}
          </div>

          {totalSurplusQty > 0 && (
            <p className="fm-surplus-banner" data-testid="fm-cost-surplus-note">
              目标 <span className="num nw">{evaluation.total} 名</span>，实际训练 <span className="num nw">{totalDeliveredQty} 名</span>。多出的{' '}
              <span className="num nw">{totalSurplusQty} 名</span>留队，不进 PK。
            </p>
          )}

          {(evaluation.freeUnlocks.length > 0 || evaluation.requiredUnlocks.length > 0 || evaluation.costTechOptions.length > 0) && (
            <div className="fm-tech-conditions" data-testid="fm-batch-tech-conditions">
              {evaluation.freeUnlocks.map((u) => (
                <span className="fm-pill fm-pill-free" key={`free-${u.techId}`} data-testid={`fm-free-unlock-${u.techId}`}>
                  免费：{u.zh}
                </span>
              ))}
              {evaluation.requiredUnlocks.map((u) =>
                u.selectable ? (
                  <button
                    key={`unlock-${u.techId}`}
                    type="button"
                    className={`fm-btn fm-btn-sm${u.selected ? ' is-selected' : ''}`}
                    data-testid={`fm-assume-unlock-${u.techId}`}
                    aria-pressed={u.selected}
                    onClick={() => onToggleUnlockTech(u.techId, u.zh)}
                  >
                    {u.selected && <Icon name="check" />}
                    <span>{u.selected ? `已假设研究${u.zh}（研究费另计）` : `假设已研究${u.zh}`}</span>
                  </button>
                ) : null,
              )}
              {evaluation.costTechOptions.map((opt) => (
                <button
                  key={`cost-${opt.techId}`}
                  type="button"
                  className={`fm-btn fm-btn-sm${opt.selected ? ' is-selected' : ''}`}
                  data-testid={`fm-cost-tech-${opt.techId}`}
                  aria-pressed={opt.selected}
                  onClick={() => onToggleCostTech(opt.techId, opt.zh)}
                >
                  {opt.selected && <Icon name="check" />}
                  <span>
                    {opt.zh}
                    {opt.partial ? '（估算）' : ''}
                  </span>
                </button>
              ))}
            </div>
          )}

          {canLinkTrainTotal && trainTotal.href && (
            <Link
              id="fm-train-total"
              className="fm-train-total-link"
              data-testid="fm-train-total-link"
              to={trainTotal.href}
              onClick={(event) =>
                onEntityClick(event, civ, routeId, { id: 0, kind: 'unit', zh: '核对训练总价', href: trainTotal.href! }, trainTotal.href, 'fm-train-total')
              }
            >
              <Icon name="calculator" />
              <span>核对训练总价</span>
            </Link>
          )}

          <div className="fm-batch-details-wrap">
            <button
              type="button"
              id={toggleId}
              className="fm-batch-details-toggle"
              data-testid="fm-batch-cost-toggle"
              aria-expanded={batchCostOpen}
              aria-controls={detailsId}
              onClick={() => onBatchCostOpenChange(!batchCostOpen)}
            >
              <span>逐行核费与来源</span>
              <Icon name="chevron-down" />
            </button>
            <div id={detailsId} className="fm-batch-details-body" hidden={!batchCostOpen} data-testid="fm-batch-cost-details">
              <p className="fm-batch-details-meta">
                适用条件：<span className="num nw">DE {DATA_PATCH.build}</span> · {civZh} · {AGE_FULL[evaluation.age]}
                {evaluation.freeUnlocks.length > 0 ? ` · 免费：${evaluation.freeUnlocks.map((u) => u.zh).join('、')}` : ''}
                {evaluation.activePaidUnlockIds.length > 0
                  ? ` · 已假设研究：${evaluation.requiredUnlocks
                      .filter((u) => u.selected)
                      .map((u) => u.zh)
                      .join('、')}`
                  : ''}
                {evaluation.activeCostTechIds.length > 0
                  ? ` · 已计科技：${evaluation.costTechOptions
                      .filter((c) => c.selected)
                      .map((c) => c.zh)
                      .join('、')}`
                  : ''}
              </p>
              <ul className="fm-batch-line-list">
                {rows.map((row) => (
                  <li className="fm-batch-line-item" key={row.unitId} data-testid={`fm-cost-line-${row.unitId}`}>
                    <div className="fm-batch-line-head">
                      <b>{row.unitZh}</b>
                      <CostInline cost={row.subtotal} />
                    </div>
                    <p>
                      目标 <span className="num nw">{row.qty} 名</span>，每批 <span className="num nw">{row.trainCount} 名</span>，每批{' '}
                      <CostInline cost={row.unitBatchCost} />。
                    </p>
                    <p>
                      实付 <span className="num nw">{row.billedBatches} 批</span>，产出 <span className="num nw">{row.deliveredQty} 名</span>，留余{' '}
                      <span className="num nw">{row.surplusQty} 名</span>。
                    </p>
                    {row.notes.length > 0 && <p className="fm-batch-line-notes">{row.notes.join(' ')}</p>}
                  </li>
                ))}
              </ul>
              <p className="fm-cost-footnote">升级、研究、建筑和住房另计。持续补给按分钟另算。</p>
            </div>
          </div>
        </>
      ) : null}

      <span className="sr-only" role="status" aria-live="polite" data-testid="fm-batch-live">
        {announcement}
      </span>
    </section>
  );
}
