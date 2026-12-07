/**
 * Issue 1564 / Issue 1565: Loading skeletons and dual-button error fallback states
 * for both Land (7-axis) and Naval (6-axis hexagonal) evaluation views.
 * Extracted from CompareEvaluation.tsx to keep every UI module concise and well below 500 lines.
 */
import { EVAL_AGE_ZH, EVAL_GOLD_ZH } from '../../../domain/civEvaluationMeta';
import { LAND_AXES, NAVAL_AXES, type EvalAge, type GoldState } from '../../../domain/civEvaluationTypes';
import { Icon } from '../../../shared/ui/Icon';

export function EvaluationSkeleton({ age, goldState }: { age: EvalAge; goldState: GoldState }) {
  return (
    <div className="compare-eval-loading" role="status" aria-live="polite" data-testid="compare-eval-loading">
      <div className="compare-eval-status-bar ds-subcard ds-row">
        <Icon name="database" className="ic" />
        <span>
          正在加载「{EVAL_AGE_ZH[age]} · {EVAL_GOLD_ZH[goldState]}」切片数据…
        </span>
      </div>
      <div className="compare-board compare-board-skeleton" aria-hidden="true">
        <div className="compare-scores compare-skeleton-box">
          <div className="compare-skeleton-line is-head" />
          {LAND_AXES.map((axis) => (
            <div className="compare-skeleton-row ds-grid-2" key={axis.key}>
              <span className="compare-skeleton-bar is-label" />
              <span className="compare-skeleton-bar is-val" />
              <span className="compare-skeleton-bar is-val" />
            </div>
          ))}
        </div>
        <div className="compare-radar compare-skeleton-box">
          <div className="compare-skeleton-line is-head" />
          <div className="compare-skeleton-radar" />
        </div>
      </div>
      <p className="compare-skeleton-hint ds-muted-sm">切片数据按需加载中，上方参考开局与切换控件保持可用</p>
    </div>
  );
}

export function EvaluationError({
  age,
  goldState,
  onRetry,
  onResetDefault,
}: {
  age: EvalAge;
  goldState: GoldState;
  onRetry: () => void;
  onResetDefault?: () => void;
}) {
  const isDefault = age === 4 && goldState === 'full';
  return (
    <div className="compare-eval-error ds-row-between" role="alert" data-testid="compare-eval-error">
      <div className="compare-eval-error-main">
        <Icon name="circle-alert" className="ic compare-eval-error-icon" />
        <div>
          <h3>切片数据加载失败</h3>
          <p>
            「{EVAL_AGE_ZH[age]} · {EVAL_GOLD_ZH[goldState]}」切片数据加载失败，请检查网络后重试，或切回其他已加载切片。
          </p>
        </div>
      </div>
      <div className="compare-eval-error-actions ds-row">
        <button type="button" className="compare-retry-btn ds-row-sm" onClick={onRetry}>
          <Icon name="rotate-ccw" className="ic" />
          重新加载当前切片
        </button>
        {!isDefault && onResetDefault && (
          <button type="button" className="compare-reset-btn ds-surface ds-center" onClick={onResetDefault}>
            返回默认视图（帝王 · 黄金充足）
          </button>
        )}
      </div>
    </div>
  );
}

export function NavalEvaluationSkeleton({ age }: { age: EvalAge }) {
  return (
    <div className="compare-eval-loading" role="status" aria-live="polite" data-testid="compare-eval-loading">
      <div className="compare-eval-status-bar ds-subcard ds-row">
        <Icon name="database" className="ic" />
        <span>正在加载「{EVAL_AGE_ZH[age]} · 海战能力」分片数据…</span>
      </div>
      <div className="compare-board compare-board-skeleton" aria-hidden="true">
        <div className="compare-scores compare-skeleton-box">
          <div className="compare-skeleton-line is-head" />
          {NAVAL_AXES.map((axis) => (
            <div className="compare-skeleton-row ds-grid-2" key={axis.key}>
              <span className="compare-skeleton-bar is-label" />
              <span className="compare-skeleton-bar is-val" />
              <span className="compare-skeleton-bar is-val" />
            </div>
          ))}
        </div>
        <div className="compare-radar compare-skeleton-box">
          <div className="compare-skeleton-line is-head" />
          <div className="compare-skeleton-radar is-hex" />
        </div>
      </div>
      <p className="compare-skeleton-hint ds-muted-sm">海战分片按需加载中，上方参考开局与切换控件保持可用</p>
    </div>
  );
}

export function NavalEvaluationError({ age, onRetry, onSwitchLand }: { age: EvalAge; onRetry: () => void; onSwitchLand?: () => void }) {
  return (
    <div className="compare-eval-error ds-row-between" role="alert" data-testid="compare-eval-error">
      <div className="compare-eval-error-main">
        <Icon name="circle-alert" className="ic compare-eval-error-icon" />
        <div>
          <h3>海战分片加载失败</h3>
          <p>「{EVAL_AGE_ZH[age]} · 海战能力」分片数据加载失败，请检查网络后重试，或切回陆战能力视图。</p>
        </div>
      </div>
      <div className="compare-eval-error-actions ds-row">
        <button type="button" className="compare-retry-btn ds-row-sm" onClick={onRetry}>
          <Icon name="rotate-ccw" className="ic" />
          重新加载海战分片
        </button>
        {onSwitchLand && (
          <button type="button" className="compare-reset-btn ds-surface ds-center" onClick={onSwitchLand}>
            返回陆战能力视图
          </button>
        )}
      </div>
    </div>
  );
}
