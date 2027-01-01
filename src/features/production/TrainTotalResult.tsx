import { useMemo } from 'react';
import type { ProductionContext } from '../../domain/production';
import { buildTrainTotalDuelHandoff, mixedDataVersion } from '../../domain/productionToDuel';
import { makeSimContext } from '../../domain/simulator';
import type { evaluateTrainTotal, TrainTotalConfig, TrainTotalTechChoice } from '../../domain/trainTotal';
import { RES_ZH } from '../../domain/ratings';
import type { Tech } from '../../domain/types';
import { CostView, RK, StatIcon, TechIcon, UnitIcon } from '../../shared/ui/art';
import { DATA_SOURCES } from '../../shared/utils/dataInfo';
import { ProductionDuelHandoffBar } from './ProductionDuelHandoffBar';
import { summarizeTrainTotalHeroState } from './productionHeroPolicy';
import { pendingTrainQuantity, TRAIN_TOTAL_EMPTY_SCOPE, TRAIN_TOTAL_PENDING, type TrainTotalSummary } from './trainTotalCopy';

const RESOURCES = ['Food', 'Wood', 'Gold', 'Stone'] as const;
const amount = (n: number) => n.toLocaleString('zh-CN', { maximumFractionDigits: 2 });

export function TrainTotalResult({
  context,
  decodedWarnings,
  result,
  summary,
  excluded,
  config,
  write,
}: {
  context: ProductionContext;
  decodedWarnings: string[];
  result: ReturnType<typeof evaluateTrainTotal>;
  summary: TrainTotalSummary;
  excluded: ReturnType<typeof evaluateTrainTotal>['lines'];
  config: TrainTotalConfig;
  write: (next: TrainTotalConfig) => void;
}) {
  const blocked = result.blocked.length > 0;
  const heroState = useMemo(() => summarizeTrainTotalHeroState(result.lines), [result.lines]);
  const hideForHero = !blocked && heroState.hasHeroError;
  const duelHandoff = useMemo(() => {
    const simCtx = makeSimContext(context.core.techs, context.trees);
    return buildTrainTotalDuelHandoff({
      ctx: simCtx,
      units: context.core.units,
      unitById: context.core.unitById,
      techById: context.core.techById,
      civ: config.civ,
      age: config.age,
      selectedTechIds: config.techs,
      invalidTechIds: result.invalidTechIds,
      lines: result.lines,
      dataVersion: mixedDataVersion(DATA_SOURCES),
    });
  }, [context, config.civ, config.age, config.techs, result.invalidTechIds, result.lines]);
  return (
    <section className="train-total-summary" aria-labelledby="train-total-result-title" data-testid="train-total-result">
      <div className="train-total-summary-top ds-row-wrap-between">
        <h2 id="train-total-result-title" className="calc-dock-target" tabIndex={-1}>
          {summary.title}
          {summary.marks.map((mark) => (
            <span className={mark === '部分训练费用' ? 'train-total-mark is-partial' : 'train-total-mark is-estimate'} key={mark}>
              {mark}
            </span>
          ))}
        </h2>
        {summary.count && <strong className="nw num">{summary.count}</strong>}
      </div>
      {summary.scopes.map((scope) => (
        <p className="train-total-scope" key={scope}>
          {scope}
        </p>
      ))}
      {blocked && (
        <div role="alert">
          {result.blocked.map((error) => (
            <p key={error}>{error}</p>
          ))}
        </div>
      )}
      {hideForHero && (
        <div className="train-total-alert ds-grid-sm" role="alert" data-testid="train-total-hero-alert">
          <p>{heroState.alertText}</p>
          <button
            type="button"
            className="btn"
            onClick={() => {
              const target = document.getElementById(`train-total-qty-${heroState.firstErrorIndex ?? 0}`);
              target?.scrollIntoView({ block: 'center', behavior: 'auto' });
              target?.focus({ preventScroll: true });
            }}
          >
            返回修改
          </button>
        </div>
      )}
      {!hideForHero && (decodedWarnings.length > 0 || (!blocked && (excluded.length > 0 || result.invalidTechIds.length > 0))) && (
        <div className="train-total-alert ds-grid-sm" role="status">
          {decodedWarnings.map((warning) => (
            <p key={warning}>{warning}</p>
          ))}
          {result.invalidTechIds.length > 0 && <p>有科技在当前条件下不可用，已停止计入。可手动移除，不会自动取消勾选。</p>}
          {excluded.map((line) => (
            <p key={line.summary}>
              {pendingTrainQuantity(line) ? (
                <>
                  <span className="nw num">第 {result.lines.indexOf(line) + 1} 行</span>还没有填写训练数量，未计入下面的小计。
                </>
              ) : (
                line.summary
              )}
            </p>
          ))}
          {result.lines.some((line) => line.status === 'unavail') && (
            <button
              type="button"
              className="btn"
              onClick={() => write({ ...config, rows: config.rows.filter((_, index) => result.lines[index]?.status !== 'unavail') })}
            >
              移除不可用行
            </button>
          )}
          {result.invalidTechIds.length > 0 && (
            <button type="button" className="btn" onClick={() => write({ ...config, techs: config.techs.filter((id) => !result.invalidTechIds.includes(id)) })}>
              移除不可用科技
            </button>
          )}
        </div>
      )}
      {summary.empty && (
        <div className="train-total-empty">
          <span data-testid="train-total-empty">{summary.empty}</span>
          <span className="train-total-empty-scope ds-text2-sm">{TRAIN_TOTAL_EMPTY_SCOPE}</span>
        </div>
      )}
      {!hideForHero && summary.none && (
        <p className="train-total-empty" data-testid="train-total-none">
          {result.lines.every(pendingTrainQuantity) ? TRAIN_TOTAL_PENDING : <>{summary.none}不展示合计数字。可改回文明或时代、勾选所需科技，或移除不可用行。</>}
        </p>
      )}
      {!hideForHero && summary.showCards && (
        <div className="train-total-resources ds-grid-2">
          {RESOURCES.map((key) => (
            <div className="train-total-resource ds-inset ds-stack-md" key={key} data-testid={'train-total-resource-' + key}>
              <span>
                <StatIcon k={RK[key] ?? key.toLowerCase()} t={RES_ZH[key]} />
                {RES_ZH[key]}
              </span>
              <strong className="nw num">{amount(result.total[key] ?? 0)}</strong>
            </div>
          ))}
        </div>
      )}
      {!hideForHero && summary.showCards && (
        <ul className="train-total-lines ds-grid ds-list-reset">
          {result.lines.flatMap((line, index) => {
            if (line.status !== 'ok' || !line.unit || !line.cost || !line.subtotal) return [];
            const isPair = line.trainCount > 1 && line.billedBatches !== null && line.deliveredQty !== null;
            return [
              <li key={index}>
                <UnitIcon u={line.unit} />
                <div>
                  <div>
                    {line.unit.zh}{' '}
                    {isPair ? (
                      <span className="nw num">
                        × {line.deliveredQty}（{line.billedBatches} 对）
                      </span>
                    ) : (
                      <span className="nw">× {line.qtyValue}</span>
                    )}
                  </div>
                  <div className="train-total-mini">
                    <span>
                      {isPair ? '每对' : '单价'} <CostView c={line.cost} />
                    </span>
                    <span>
                      小计 <CostView c={line.subtotal} />
                    </span>
                  </div>
                  {line.notes.map((note) => (
                    <div key={note}>{note}</div>
                  ))}
                </div>
              </li>,
            ];
          })}
        </ul>
      )}
      {!blocked && !hideForHero && config.rows.length > 0 && (
        <ProductionDuelHandoffBar handoff={duelHandoff} testId="train-total-duel-handoff" />
      )}
    </section>
  );
}

export function TechCheck({ choice, onToggle }: { choice: TrainTotalTechChoice; onToggle: () => void }) {
  const tech = choice.tech;
  return (
    <label className={choice.invalidReason ? 'train-total-tech is-invalid' : 'train-total-tech'}>
      <input
        type="checkbox"
        aria-label={choice.zh}
        checked={choice.selected}
        disabled={choice.free || (!choice.selected && !choice.selectable)}
        onChange={onToggle}
      />
      {tech && <TechIcon t={tech as Tech} />}
      <span>
        {choice.zh}
        {choice.hint && <small>{choice.hint}</small>}
      </span>
    </label>
  );
}
