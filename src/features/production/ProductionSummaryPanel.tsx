import { civByEn } from '../../data';
import { formatProductionNumber as num } from '../../domain/formatTime';
import type { FrontlineBuildingsEvaluation } from '../../domain/frontlineBuildings';
import { DEFAULT_PRODUCTION, type ProductionConfig, type ProductionResult } from '../../domain/production';
import { DEFAULT_PRODUCTION_SUPPLY } from '../../domain/productionSupplyTypes';
import { AGE_ZH } from '../../domain/ratings';
import type { RelicIncomeLoadState } from '../../shared/hooks/useRelicIncomeData';
import { Icon } from '../../shared/ui/Icon';
import { ProductionWarningText } from '../../shared/ui/ProductionWarningText';
import { ProductionRelicPendingCard, RelicLiveAnnouncement, SUPPLY_PENDING_BADGE, type RelicRetryHandlers } from './ProductionRelicStatus';
import { ProductionResources } from './ProductionResources';
import { ProductionStepDiffCard } from './ProductionStepDiffCard';
import type { ProductionStepDiffView } from './productionStepDiff';
import type { RelicReadiness, RelicSurfaceState } from './productionSupplyCopy';
import { ProductionSupplyLedger } from './ProductionSupplyLedger';
import type { ProductionFieldJumpTarget } from './useProductionStepHistory';

export function ProductionSummaryPanel({
  config, result, errors, fieldErrorTargets, relic, relicReadiness, relicSurfaceState, relicRetryHandlers,
  frontlineEval, netFrontlineDelta,
  stepDiff, stepAnnouncement, onUndoStep, onJumpError, onReturnEdit, onClearInvalid, onResetSupply, onResetAll,
}: {
  config: ProductionConfig;
  result: ProductionResult;
  errors: readonly string[];
  fieldErrorTargets: readonly ProductionFieldJumpTarget[];
  relic: RelicIncomeLoadState;
  relicReadiness: RelicReadiness;
  relicSurfaceState: RelicSurfaceState | undefined;
  relicRetryHandlers: RelicRetryHandlers;
  frontlineEval?: FrontlineBuildingsEvaluation;
  netFrontlineDelta?: number | null;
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
  const hasFrontline = Boolean(config.frontline?.length);
  const hasExtraSpend = result.resources.some((item) => item.spend > 0);
  const supplyReady = Boolean(!hasErrors && !relicSurfaceState && result.supply && config.supply?.enabled);
  const villagerResources = result.resources.filter((item) => item.rounded > 0);

  return (
    <section id="production-summary" className={`production-summary is-sticky${hasErrors ? ' is-error' : result.warnings.length > 0 ? ' is-warn' : ''}`} aria-labelledby="production-summary-title">
      <div className="production-section-title production-summary-head">
        <div className="production-summary-title-group">
          <h2 id="production-summary-title" className="calc-dock-target" tabIndex={-1}>村民配置摘要</h2>
          <span className="production-summary-context">{civZh} · {ageZh}</span>
        </div>
        <div className="production-summary-head-actions">
          {!hasErrors && relicSurfaceState && <strong data-testid="production-pending-badge" className="production-number production-pending-badge">{SUPPLY_PENDING_BADGE}</strong>}
          <button type="button" className={`btn production-summary-return${hasErrors ? ' is-fix' : ''}`} onClick={onReturnEdit}>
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
          <p className="production-errors-heading"><Icon name="triangle-alert" /><strong>{fieldErrorTargets.length > 0 ? '请修正输入' : '请修正链接'}</strong></p>
          <p>当前方案无法计算，请先修正以下项目：</p>
          {fieldErrorTargets.length > 0 && (
            <div className="production-error-jumps">
              <button type="button" className="btn production-error-jump" onClick={() => onJumpError(fieldErrorTargets[0]!)}>
                返回修改
              </button>
              {fieldErrorTargets.slice(1).map((target) => (
                <button key={target.id} type="button" className="btn production-error-jump" onClick={() => onJumpError(target)}>
                  {target.label}
                </button>
              ))}
            </div>
          )}
          <ul>{errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
          <div className="production-actions">
            <button type="button" className="btn" onClick={onClearInvalid}>清除无效链接与不可用科技</button>
            {config.supply?.enabled && <button type="button" className="btn" onClick={onResetSupply}>恢复供给默认值</button>}
            <button type="button" className="btn" onClick={onResetAll}>重置方案</button>
          </div>
        </div>
      ) : !config.rows.length && !hasFrontline && !hasExtraSpend ? (
        <>
          {stepDiff && <ProductionStepDiffCard diff={stepDiff} onUndo={onUndoStep} />}
          <div className="production-empty-box" data-testid="production-empty"><strong>暂无需求</strong><p className="note">添加生产需求后查看配置。</p></div>
        </>
      ) : relicSurfaceState && relicReadiness.count !== null ? (
        <ProductionRelicPendingCard state={relicSurfaceState} count={relicReadiness.count} resources={result.resources} relic={relic} handlers={relicRetryHandlers} />
      ) : (
        <>
          <div className="production-hero">
            <div className="production-hero-main">
              <strong data-testid="production-total" className="production-number production-hero-total">合计 {num(result.total)} 人</strong>
              <span className="production-hero-theory">理论需求 <span className="num nw">{num(theoreticalTotal)} 人</span></span>
            </div>
            <p className="production-hero-rows">
              {!config.rows.length && hasFrontline ? (
                <>当前没有出兵产线，仅计算前线建筑。</>
              ) : (
                <>
                  <span className="num nw">{activeRows} 行在产</span>
                  {pausedRows > 0 && <>{' · '}<span className="num nw">{pausedRows} 行已暂停</span></>}
                </>
              )}
            </p>
            {hasFrontline && frontlineEval && (
              <div className="fl-summary-compare" data-testid="frontline-summary-compare">
                <p>
                  前线建筑单独取整参考：<strong className="num nw">{num(frontlineEval.standaloneRoundedTotal)} 人</strong>
                </p>
                {netFrontlineDelta !== null && netFrontlineDelta !== undefined && (
                  <p>
                    相对原产线净增派村民（合并取整）：<strong className="num nw">{netFrontlineDelta >= 0 ? `+${num(netFrontlineDelta)}` : num(netFrontlineDelta)} 人</strong>
                  </p>
                )}
              </div>
            )}
            {supplyReady && result.supply && (
              <p className="production-supply-delta-banner" data-testid="production-supply-delta-banner">
                计入供给后 · {result.supply.savedVillagers === 0 ? (
                  '相比基础方案村民数不变'
                ) : (
                  <>
                    相比基础方案{result.supply.savedVillagers > 0 ? '少派 ' : '多派 '}
                    <span className="num nw">{num(Math.abs(result.supply.savedVillagers))} 人</span>
                  </>
                )} · 占用{' '}
                <span className="num nw">{num(result.supply.population.total)} 人口</span>
              </p>
            )}
            {villagerResources.length >= 2 && (
              <div className="production-dist">
                <div className="production-dist-bar" aria-hidden="true">
                  {villagerResources.map((item) => <span key={item.key} className={`production-dist-seg res-${item.key.toLowerCase()}`} style={{ flexGrow: item.rounded }} />)}
                </div>
              </div>
            )}
          </div>
          {stepDiff && <ProductionStepDiffCard diff={stepDiff} onUndo={onUndoStep} />}
          {config.rows.length > 0 && activeRows === 0 && !hasFrontline && !hasExtraSpend && (
            <p className="note production-paused-note" data-testid="production-paused-note">全部产线已暂停，当前没有持续资源开销。</p>
          )}
          {result.supply && config.supply?.enabled ? (
            <ProductionSupplyLedger result={result.supply} supply={config.supply} />
          ) : (
            <ProductionResources resources={result.resources} passiveByproducts={result.passiveByproducts} />
          )}
        </>
      )}

      {!relicSurfaceState && <p className="note production-summary-foot-note">各资源合并开销、抵扣供给后分别向上取整。每行独占建筑，不模拟混排。</p>}
      {result.warnings.length > 0 && (
        <ul className="production-warnings">{result.warnings.map((w) => <li key={w}><ProductionWarningText text={w} /></li>)}</ul>
      )}
    </section>
  );
}

export { DEFAULT_PRODUCTION, DEFAULT_PRODUCTION_SUPPLY };
