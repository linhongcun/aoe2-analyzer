import { useRef, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { civByEn } from '../../../data';
import type {
  DirectedFormationProjection,
  FormationBatchEvaluation,
  FormationCatalog,
  FormationEntityLink,
  FormationRouteView,
} from '../../../domain/civFormations';
import { formatShareTenths, FORMATION_BATCH_MAX_TOTAL } from '../../../domain/formationBatchAlloc';
import type { Cost } from '../../../domain/types';
import { UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import type { LocalDraftError } from '../logic/useFormationsBatchControls';
import { formationEntityDomId } from '../logic/useFormationsReturn';
import type { RememberEntityFn } from './FormationTakeawayCard';

const RESOURCES = ['Food', 'Wood', 'Gold', 'Stone'] as const;
const RES_SHORT: Record<(typeof RESOURCES)[number], string> = { Food: '食', Wood: '木', Gold: '金', Stone: '石' };

function fmtNum(value: number): string {
  return value.toLocaleString('zh-CN', { maximumFractionDigits: 3 });
}

function unitPriceText(cost: Cost | null, trainCount: number): string {
  if (!cost) return '单价待核';
  const parts = RESOURCES.filter((key) => (cost[key] ?? 0) > 0).map((key) => `${fmtNum(cost[key]!)} ${RES_SHORT[key]}`);
  const priceStr = parts.length ? parts.join(' ') : '0 金';
  return trainCount > 1 ? `每批 ${trainCount} 名 · ${priceStr}` : `每名 ${priceStr}`;
}

function formatVsBaseSummary(evaluation: FormationBatchEvaluation): string | null {
  const tier = evaluation.activeTier;
  if (!tier || tier.id === 'base' || evaluation.pricingStatus !== 'exact') return null;
  const d = tier.deltaFromBase;
  const parts: string[] = [];
  if (d.Gold !== 0) parts.push(`${d.Gold > 0 ? '多花' : '少花'} ${fmtNum(Math.abs(d.Gold))} 金`);
  for (const key of ['Food', 'Wood', 'Stone'] as const) {
    const val = d[key];
    if (val !== 0) parts.push(`${val > 0 ? '多花' : '少花'} ${fmtNum(Math.abs(val))} ${RES_SHORT[key]}`);
  }
  return parts.length ? `比均衡档${parts.join('，')}` : '与均衡档费用相同';
}

interface FormationRosterCardProps {
  readonly view: FormationRouteView;
  readonly directed: DirectedFormationProjection;
  readonly evaluation: FormationBatchEvaluation;
  readonly civ: string;
  readonly catalog: FormationCatalog;
  readonly projectionPending: boolean;
  readonly totalDraft: string;
  readonly totalDraftError: LocalDraftError | null;
  readonly onTotalInputChange: (raw: string) => void;
  readonly onStepTotal: (delta: number) => void;
  readonly onResetTotalTo: (value: number) => void;
  readonly onUnlockSquad: (unitId: number, unitZh: string) => void;
  readonly onEntityClick: RememberEntityFn;
}

export function FormationRosterCard({
  view,
  directed,
  evaluation,
  civ,
  catalog,
  projectionPending,
  totalDraft,
  totalDraftError,
  onTotalInputChange,
  onStepTotal,
  onResetTotalTo,
  onUnlockSquad,
  onEntityClick,
}: FormationRosterCardProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const civZh = civByEn(civ)?.zh ?? civ;
  const activeTier = evaluation.activeTier;
  const inPlaceTotalErr = evaluation.inPlaceError?.kind === 'total-out-of-range' ? evaluation.inPlaceError : null;
  const activeTotalError = totalDraftError
    ? { message: totalDraftError.message, suggested: totalDraftError.suggestedValue }
    : inPlaceTotalErr
      ? { message: inPlaceTotalErr.message, suggested: inPlaceTotalErr.suggestedTotal }
      : null;

  const vsBase = !projectionPending ? formatVsBaseSummary(evaluation) : null;
  const tierBadge = activeTier
    ? `${activeTier.shortLabel}档 · ${evaluation.total} 名`
    : `总兵量 · ${evaluation.total} 名`;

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
    <section className="fm-batch-card fm-roster-card" data-testid="fm-roster-card" aria-labelledby="fm-roster-heading">
      <div className="fm-roster-top">
        <div className="fm-roster-meta">
          <span className="fm-pill fm-pill-civ">我方 · {civZh}</span>
          <span className="fm-pill fm-pill-tier num nw" data-testid="fm-roster-tier-badge">
            {tierBadge}
          </span>
          {view.candidate && <span className="fm-pill fm-pill-candidate">候选路线</span>}
          {directed.adopted && <span className="fm-pill fm-pill-adopted">已采用调整</span>}
          {!directed.adopted && directed.holdActive && <span className="fm-pill">保留了你选用的组合</span>}
        </div>
        <h4 id="fm-roster-heading" className="fm-roster-title">
          本批补兵
        </h4>
        <p className="fm-roster-sub">只算这次新训练的兵。</p>
      </div>

      <div className="fm-stepper-bar">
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

      {activeTier ? (
        <ul className="fm-roster-list" data-testid="fm-roster-list">
          {activeTier.rows.map((row) => {
            const unit = catalog.core.unitById[row.unitId];
            const entity: FormationEntityLink = {
              id: row.unitId,
              kind: 'unit',
              zh: row.unitZh,
              href: `/unit/${row.unitId}?civ=${encodeURIComponent(civ)}`,
            };
            const domId = formationEntityDomId(view.route.id, entity, 'roster');
            const pctText = formatShareTenths(row.shareTenths);
            const barWidth = `${(row.shareTenths / 10).toFixed(1)}%`;

            return (
              <li className="fm-roster-row" key={row.unitId} data-testid={`fm-roster-row-${row.unitId}`}>
                <div className="fm-roster-row-head">
                  <Link
                    id={domId}
                    className="fm-roster-unit-link"
                    to={entity.href}
                    onClick={(event) => onEntityClick(event, civ, view.route.id, entity, entity.href, domId)}
                  >
                    {unit && <UnitIcon u={unit} />}
                    <span className="fm-roster-unit-copy">
                      <b>{row.unitZh}</b>
                      <small className="fm-roster-unit-price num nw">
                        {unitPriceText(row.unitBatchCost, row.trainCount)}
                      </small>
                    </span>
                  </Link>
                  <div className="fm-roster-row-right">
                    {row.locked && (
                      <span className="fm-locked-badge" data-testid={`fm-locked-badge-${row.unitId}`}>
                        已锁定
                      </span>
                    )}
                    <span className="fm-roster-qty num nw" data-testid={`fm-roster-qty-${row.unitId}`}>
                      {row.qty} 名
                    </span>
                    <span className="fm-roster-pct num nw">{pctText}</span>
                  </div>
                </div>
                <div className="fm-roster-bar-track" aria-hidden="true">
                  <span className={`fm-roster-bar-fill${row.locked ? ' is-locked' : ''}`} style={{ width: barWidth }} />
                </div>
                {row.locked && (
                  <div className="fm-roster-row-foot">
                    <button
                      type="button"
                      className="fm-link-btn"
                      data-testid={`fm-unlock-squad-${row.unitId}`}
                      onClick={() => onUnlockSquad(row.unitId, row.unitZh)}
                    >
                      取消锁定{row.unitZh}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="fm-roster-empty-note">请先修正总兵量或小队锁定，系统将重新分配每行人数。</p>
      )}

      {vsBase && (
        <p className="fm-roster-vs-base" data-testid="fm-roster-vs-base">
          {vsBase}
        </p>
      )}
    </section>
  );
}
