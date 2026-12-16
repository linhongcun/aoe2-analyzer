import { civByEn } from '../../data';
import { formatProductionNumber as num } from '../../domain/formatTime';
import { DEFAULT_PRODUCTION, type ProductionConfig, type ProductionResult } from '../../domain/production';
import { DEFAULT_PRODUCTION_SUPPLY } from '../../domain/productionSupplyTypes';
import { AGE_ZH, RES_ZH } from '../../domain/ratings';
import { Icon } from '../../shared/ui/Icon';
import { ProductionWarningText } from '../../shared/ui/ProductionWarningText';
import { ProductionRelicPendingCard, RelicLiveAnnouncement, SUPPLY_PENDING_BADGE, type RelicRetryHandlers } from './ProductionRelicStatus';
import { ProductionResources } from './ProductionResources';
import { ProductionStepDiffCard } from './ProductionStepDiffCard';
import { ProductionSupplyLedger } from './ProductionSupplyLedger';
import type { RelicReadiness, RelicSurfaceState } from './productionSupplyCopy';
import type { ProductionStepDiffView } from './productionStepDiff';
import type { RelicIncomeLoadState } from './useRelicIncomeData';
import type { ProductionFieldJumpTarget } from './useProductionStepHistory';

export function ProductionSummaryPanel({
  config,
  result,
  errors,
  fieldErrorTargets,
  relic,
  relicReadiness,
  relicSurfaceState,
  relicRetryHandlers,
  stepDiff,
  stepAnnouncement,
  onUndoStep,
  onJumpError,
  onReturnEdit,
  onClearInvalid,
  onResetSupply,
  onResetAll,
}: {
  config: ProductionConfig;
  result: ProductionResult;
  errors: readonly string[];
  fieldErrorTargets: readonly ProductionFieldJumpTarget[];
  relic: RelicIncomeLoadState;
  relicReadiness: RelicReadiness;
  relicSurfaceState: RelicSurfaceState | undefined;
  relicRetryHandlers: RelicRetryHandlers;
  stepDiff: ProductionStepDiffView | null;
  stepAnnouncement: string;
  onUndoStep: () => void;
  onJumpError: (target: ProductionFieldJumpTarget) => void;
  onReturnEdit: () => void;
  onClearInvalid: () => void;
  onResetSupply: () => void;
  onResetAll: () => void;
}) {
  const civZh = civByEn(config.civ)?.zh ?? config.civ;
  const ageZh = AGE_ZH[config.age] ?? `时代 ${config.age}`;
  const hasErrors = errors.length > 0;
  const theoreticalTotal = result.resources.reduce((sum, item) => sum + item.villagers, 0);
  const activeRows = result.lines.filter((line) => line.count > 0).length;
  const pausedRows = result.lines.filter((line) => line.count === 0).length;
  const supplyReady = Boolean(!hasErrors && !relicSurfaceState && result.supply && config.supply?.enabled);

  return (
    <section
      id="production-summary"
      className={`production-summary is-sticky${hasErrors ? ' is-error' : result.warnings.length > 0 ? ' is-warn' : ''}`}
      aria-labelledby="production-summary-title"
    >
      <div className="production-section-title production-summary-head">
        <div className="production-summary-title-group">
          <h2 id="production-summary-title" className="calc-dock-target" tabIndex={-1}>
            村民配置摘要
          </h2>
          <span className="production-summary-context">
            {civZh} · {ageZh}
          </span>
        </div>
        <div className="production-summary-head-actions">
          {!hasErrors && relicSurfaceState && (
            <strong data-testid="production-pending-badge" className="production-number production-pending-badge">
              {SUPPLY_PENDING_BADGE}
            </strong>
          )}
          <button
            type="button"
            className={`btn production-summary-return${hasErrors ? ' is-fix' : ''}`}
            onClick={onReturnEdit}
          >
            <Icon name={hasErrors ? 'triangle-alert' : 'arrow-up'} />
            {hasErrors ? '去修正' : '返回编辑'}
          </button>
        </div>
        <RelicLiveAnnouncement state={hasErrors ? 'not-required' : relicReadiness.state} count={relicReadiness.count} total={result.total} />
        <div className="sr-only" aria-live="polite" aria-atomic="true" data-testid="production-step-announcement">
          {!hasErrors && !relicSurfaceState ? stepAnnouncement : ''}
        </div>
      </div>

      {hasErrors ? (
        <div className="production-errors" role="alert">
          <p className="production-errors-heading">
            <Icon name="triangle-alert" />
            <strong>{fieldErrorTargets.length > 0 ? '请修正输入' : '请修正链接'}</strong>
          </p>
          <p>当前方案无法计算，请先修正以下项目：</p>
          {fieldErrorTargets.length > 0 && (
            <div className="production-error-jumps">
              {fieldErrorTargets.map((target) => (
                <button key={target.id} type="button" className="btn production-error-jump" onClick={() => onJumpError(target)}>
                  {target.label}
                </button>
              ))}
            </div>
          )}
          <ul>
            {errors.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
          <div className="production-actions">
            <button type="button" className="btn" onClick={onClearInvalid}>
              清除无效链接与不可用科技
            </button>
            {config.supply?.enabled && (
              <button type="button" className="btn" onClick={onResetSupply}>
                恢复供给默认值
              </button>
            )}
            <button type="button" className="btn" onClick={onResetAll}>
              重置方案
            </button>
          </div>
        </div>
      ) : !config.rows.length ? (
        <>
          {stepDiff && <ProductionStepDiffCard diff={stepDiff} onUndo={onUndoStep} />}
          <div className="production-empty-box" data-testid="production-empty">
            <strong>暂无需求</strong>
            <p className="note">添加生产需求后查看配置。</p>
          </div>
        </>
      ) : relicSurfaceState && relicReadiness.count !== null ? (
        <ProductionRelicPendingCard
          state={relicSurfaceState}
          count={relicReadiness.count}
          resources={result.resources}
          relic={relic}
          handlers={relicRetryHandlers}
        />
      ) : (
        <>
          <div className="production-hero">
            <div className="production-hero-main">
              <strong data-testid="production-total" className="production-number production-hero-total">
                合计 {num(result.total)} 人
              </strong>
              <span className="production-hero-theory">
                理论需求 <span className="num nw">{num(theoreticalTotal)} 人</span>
              </span>
            </div>
            <p className="production-hero-rows">
              <span className="num nw">{activeRows} 行在产</span>
              {pausedRows > 0 && (
                <>
                  {' · '}
                  <span className="num nw">{pausedRows} 行已暂停</span>
                </>
              )}
            </p>
            {supplyReady && result.supply && (
              <p className="production-supply-delta-banner" data-testid="production-supply-delta-banner">
                计入供给后 · 相比基础方案
                {result.supply.savedVillagers >= 0 ? '少派 ' : '多派 '}
                <span className="num nw">{num(Math.abs(result.supply.savedVillagers))} 人</span> · 占用{' '}
                <span className="num nw">{num(result.supply.population.total)} 人口</span>
              </p>
            )}
            {result.total > 0 && (
              <div className="production-dist">
                <div className="production-dist-bar" aria-hidden="true">
                  {result.resources
                    .filter((item) => item.rounded > 0)
                    .map((item) => (
                      <span
                        key={item.key}
                        className={`production-dist-seg res-${item.key.toLowerCase()}`}
                        style={{ flexGrow: item.rounded }}
                      />
                    ))}
                </div>
                <div className="production-dist-legend">
                  {result.resources.map((item) => (
                    <span key={item.key} className="production-dist-item">
                      <span className={`production-res-dot res-${item.key.toLowerCase()}`} aria-hidden="true" />
                      <span>{RES_ZH[item.key]}</span>
                      <b className="num nw">{item.rounded}</b>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {stepDiff && <ProductionStepDiffCard diff={stepDiff} onUndo={onUndoStep} />}

          {result.supply && config.supply ? (
            <ProductionSupplyLedger result={result.supply} supply={config.supply} />
          ) : (
            <ProductionResources resources={result.resources} />
          )}
        </>
      )}

      {!relicSurfaceState && (
        <p className="note production-summary-foot-note">各资源合并开销、抵扣供给后分别向上取整。每行独占建筑，不模拟混排。</p>
      )}
      {result.warnings.length > 0 && (
        <ul className="production-warnings">
          {result.warnings.map((w) => (
            <li key={w}>
              <ProductionWarningText text={w} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export { DEFAULT_PRODUCTION, DEFAULT_PRODUCTION_SUPPLY };
