/**
 * Issue 1564 / Issue 1565: Loading skeletons and dual-button error fallback states
 * for both Land (7-axis) and Naval (6-axis hexagonal) evaluation views.
 */
import { EVAL_AGE_ZH, EVAL_GOLD_ZH } from '../../../domain/civEvaluationMeta';
import { LAND_AXES, NAVAL_AXES, type EvalAge, type GoldState } from '../../../domain/civEvaluationTypes';
import { Icon } from '../../../shared/ui/Icon';

function EvalSkeletonBase({ statusText, axes, radarHex, hintText }: { statusText: string; axes: readonly { key: string }[]; radarHex?: boolean; hintText: string }) {
  return (
    <div className="compare-eval-loading" role="status" aria-live="polite" data-testid="compare-eval-loading">
      <div className="compare-eval-status-bar ds-subcard ds-row">
        <Icon name="database" className="ic" />
        <span>{statusText}</span>
      </div>
      <div className="compare-board compare-board-skeleton" aria-hidden="true">
        <div className="compare-scores compare-skeleton-box">
          <div className="compare-skeleton-line is-head" />
          {axes.map((axis) => (
            <div className="compare-skeleton-row ds-grid-2" key={axis.key}>
              <span className="compare-skeleton-bar is-label" />
              <span className="compare-skeleton-bar is-val" />
              <span className="compare-skeleton-bar is-val" />
            </div>
          ))}
        </div>
        <div className="compare-radar compare-skeleton-box">
          <div className="compare-skeleton-line is-head" />
          <div className={radarHex ? 'compare-skeleton-radar is-hex' : 'compare-skeleton-radar'} />
        </div>
      </div>
      <p className="compare-skeleton-hint ds-muted-sm">{hintText}</p>
    </div>
  );
}

function EvalErrorBase({
  title,
  message,
  retryLabel,
  onRetry,
  altLabel,
  onAlt,
}: {
  title: string;
  message: string;
  retryLabel: string;
  onRetry: () => void;
  altLabel?: string;
  onAlt?: () => void;
}) {
  return (
    <div className="compare-eval-error ds-row-between" role="alert" data-testid="compare-eval-error">
      <div className="compare-eval-error-main">
        <Icon name="circle-alert" className="ic compare-eval-error-icon" />
        <div>
          <h3>{title}</h3>
          <p>{message}</p>
        </div>
      </div>
      <div className="compare-eval-error-actions ds-row">
        <button type="button" className="compare-retry-btn ds-row-sm" onClick={onRetry}>
          <Icon name="rotate-ccw" className="ic" />
          {retryLabel}
        </button>
        {altLabel && onAlt && (
          <button type="button" className="compare-reset-btn ds-surface ds-center" onClick={onAlt}>
            {altLabel}
          </button>
        )}
      </div>
    </div>
  );
}

export function EvaluationSkeleton({ age, goldState }: { age: EvalAge; goldState: GoldState }) {
  return (
    <EvalSkeletonBase
      statusText={`正在加载「${EVAL_AGE_ZH[age]} · ${EVAL_GOLD_ZH[goldState]}」切片数据…`}
      axes={LAND_AXES}
      hintText="切片数据按需加载中，上方参考开局与切换控件保持可用"
    />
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
  return (
    <EvalErrorBase
      title="切片数据加载失败"
      message={`「${EVAL_AGE_ZH[age]} · ${EVAL_GOLD_ZH[goldState]}」切片数据加载失败，请检查网络后重试，或切回其他已加载切片。`}
      retryLabel="重新加载当前切片"
      onRetry={onRetry}
      altLabel={age === 4 && goldState === 'full' ? undefined : '返回默认视图（帝王 · 黄金充足）'}
      onAlt={onResetDefault}
    />
  );
}

export function NavalEvaluationSkeleton({ age }: { age: EvalAge }) {
  return (
    <EvalSkeletonBase
      statusText={`正在加载「${EVAL_AGE_ZH[age]} · 海战能力」分片数据…`}
      axes={NAVAL_AXES}
      radarHex
      hintText="海战分片按需加载中，上方参考开局与切换控件保持可用"
    />
  );
}

export function NavalEvaluationError({ age, onRetry, onSwitchLand }: { age: EvalAge; onRetry: () => void; onSwitchLand?: () => void }) {
  return (
    <EvalErrorBase
      title="海战分片加载失败"
      message={`「${EVAL_AGE_ZH[age]} · 海战能力」分片数据加载失败，请检查网络后重试，或切回陆战能力视图。`}
      retryLabel="重新加载海战分片"
      onRetry={onRetry}
      altLabel={onSwitchLand ? '返回陆战能力视图' : undefined}
      onAlt={onSwitchLand}
    />
  );
}
