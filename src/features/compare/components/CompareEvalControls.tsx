/**
 * Issue 1564: Evaluation slice controls (Age 2|3|4 x Gold full|none), non-default slice badge,
 * isolated invalid-param fallback notice (.eval-invalid-note), and dynamic summary line.
 * Left side of .eval-controls naturally reserves the Issue 1565 land/naval theater switcher slot.
 */
import { buildSliceSummary, EVAL_AGE_SHORT_ZH, EVAL_GOLD_SHORT_ZH } from '../../../domain/civEvaluationMeta';
import type { EvalAge, GoldState } from '../../../domain/civEvaluationTypes';
import { Icon } from '../../../shared/ui/Icon';
import { NumWrappedText } from '../../../shared/ui/widgets';
import './compare-controls.css';

const AGE_OPTIONS: readonly { value: EvalAge; label: string }[] = [
  { value: 2, label: '封建' },
  { value: 3, label: '城堡' },
  { value: 4, label: '帝王' },
];

const GOLD_OPTIONS: readonly { value: GoldState; label: string }[] = [
  { value: 'full', label: '黄金充足' },
  { value: 'none', label: '后期缺金（无贸易线）' },
];

/** Non-interactive warm slice badge displayed beside the DE data badge on non-default slices. */
export function CompareSliceBadge({ age, goldState }: { age: EvalAge; goldState: GoldState }) {
  if (age === 4 && goldState === 'full') return null;
  return (
    <span className="compare-slice-badge" data-testid="compare-slice-badge">
      {EVAL_AGE_SHORT_ZH[age]} · {EVAL_GOLD_SHORT_ZH[goldState]}
    </span>
  );
}

/** Compact age + gold-supply segmented controls above the rubric summary bar. */
export function CompareEvalControls({
  age,
  goldState,
  onSliceChange,
}: {
  age: EvalAge;
  goldState: GoldState;
  onSliceChange?: (next: Partial<{ age: EvalAge; gold: GoldState }>) => void;
}) {
  return (
    <div className="eval-controls" data-testid="compare-eval-controls">
      {/* Reserved left-most slot for Issue 1565 land / naval theater switcher group. */}
      <div className="eval-control-group">
        <span className="eval-control-label">时代</span>
        <div className="eval-seg" role="group" aria-label="评估时代">
          {AGE_OPTIONS.map((opt) => (
            <button key={opt.value} type="button" className="eval-seg-btn" aria-pressed={age === opt.value} onClick={() => onSliceChange?.({ age: opt.value })}>
              {opt.label}
            </button>
          ))}
        </div>
      </div>
      <div className="eval-control-group">
        <span className="eval-control-label">黄金供给</span>
        <div className="eval-seg" role="group" aria-label="黄金供给状态">
          {GOLD_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              className="eval-seg-btn"
              aria-pressed={goldState === opt.value}
              onClick={() => onSliceChange?.({ gold: opt.value })}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Isolated status notice for invalid ?age=/gold= query params (never uses .note). */
export function CompareEvalInvalidNote({ visible }: { visible: boolean }) {
  if (!visible) return null;
  return (
    <p className="eval-invalid-note" role="status" data-testid="compare-eval-invalid-note">
      <Icon name="info" className="ic" />
      <span>链接中的评估参数无效，已自动回退为「帝王时代 · 黄金充足」。</span>
    </p>
  );
}

export function CompareSliceSummary({ patch, age, goldState }: { patch: string; age: EvalAge; goldState: GoldState }) {
  return <NumWrappedText text={buildSliceSummary(patch, age, goldState)} />;
}
