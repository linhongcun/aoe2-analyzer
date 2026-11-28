/**
 * Issue 1564 / Issue 1565: Evaluation slice controls (Theater land|naval x Age 2|3|4 x Gold full|none),
 * warm slice badge, isolated fallback status notices (.eval-invalid-note, never .note), and dynamic summary line.
 */
import {
  buildNavalSliceSummary,
  buildSliceSummary,
  EVAL_AGE_SHORT_ZH,
  EVAL_GOLD_SHORT_ZH,
  EVAL_THEATER_SHORT_ZH,
  EVAL_THEATER_ZH,
} from '../../../domain/civEvaluationMeta';
import type { EvalAge, EvalTheater, GoldState } from '../../../domain/civEvaluationTypes';
import { Icon } from '../../../shared/ui/Icon';
import { NumWrappedText } from '../../../shared/ui/widgets';
import './compare-controls.css';

const THEATER_OPTIONS: readonly { value: EvalTheater; label: string }[] = [
  { value: 'land', label: EVAL_THEATER_ZH.land },
  { value: 'naval', label: EVAL_THEATER_ZH.naval },
];

const AGE_OPTIONS: readonly { value: EvalAge; label: string }[] = [
  { value: 2, label: '封建' },
  { value: 3, label: '城堡' },
  { value: 4, label: '帝王' },
];

const GOLD_OPTIONS: readonly { value: GoldState; label: string }[] = [
  { value: 'full', label: '黄金充足' },
  { value: 'none', label: '后期缺金（无贸易线）' },
];

/** Non-interactive warm slice badge displayed beside the DE data badge on non-default land or any naval slice. */
export function CompareSliceBadge({ theater = 'land', age, goldState }: { theater?: EvalTheater; age: EvalAge; goldState: GoldState }) {
  if (theater === 'naval') {
    return (
      <span className="compare-slice-badge" data-testid="compare-slice-badge">
        {EVAL_THEATER_SHORT_ZH.naval} · {EVAL_AGE_SHORT_ZH[age]}
      </span>
    );
  }
  if (age === 4 && goldState === 'full') return null;
  return (
    <span className="compare-slice-badge" data-testid="compare-slice-badge">
      {EVAL_AGE_SHORT_ZH[age]} · {EVAL_GOLD_SHORT_ZH[goldState]}
    </span>
  );
}

/** Three-group segmented control bar: Theater (land/naval), Age (2/3/4), Gold supply (disabled no-gold in naval). */
export function CompareEvalControls({
  theater = 'land',
  age,
  goldState,
  onSliceChange,
}: {
  theater?: EvalTheater;
  age: EvalAge;
  goldState: GoldState;
  onSliceChange?: (next: Partial<{ theater: EvalTheater; age: EvalAge; gold: GoldState }>) => void;
}) {
  const isNaval = theater === 'naval';
  return (
    <div className="eval-controls" data-testid="compare-eval-controls">
      <div className="eval-control-group">
        <span className="eval-control-label">战场</span>
        <div className="eval-seg" role="group" aria-label="评估战场">
          {THEATER_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              className="eval-seg-btn"
              aria-pressed={theater === opt.value}
              onClick={() => onSliceChange?.({ theater: opt.value })}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>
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
          {GOLD_OPTIONS.map((opt) => {
            const disabled = isNaval && opt.value === 'none';
            const pressed = isNaval ? opt.value === 'full' : goldState === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                className="eval-seg-btn"
                disabled={disabled}
                aria-disabled={disabled || undefined}
                aria-pressed={pressed}
                onClick={() => {
                  if (!disabled) onSliceChange?.({ gold: opt.value });
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>
      {isNaval && (
        <p className="eval-controls-hint" data-testid="compare-naval-gold-hint">
          <Icon name="info" className="ic" />
          <span>全部战斗舰船均耗黄金，缺金对照仅适用于陆战。</span>
        </p>
      )}
    </div>
  );
}

/** Isolated status notice for invalid ?age=/gold= query params (never uses .note). */
export function CompareEvalInvalidNote({ visible, theater = 'land' }: { visible: boolean; theater?: EvalTheater }) {
  if (!visible) return null;
  const fallbackLabel = theater === 'naval' ? '海战能力 · 帝王时代' : '帝王时代 · 黄金充足';
  return (
    <p className="eval-invalid-note" role="status" aria-live="polite" data-testid="compare-eval-invalid-note">
      <Icon name="info" className="ic" />
      <span>链接中的评估参数无效，已自动回退为「{fallbackLabel}」。</span>
    </p>
  );
}

/** Isolated status notice for invalid ?theater= query params (never uses .note). */
export function CompareTheaterInvalidNote({ visible }: { visible: boolean }) {
  if (!visible) return null;
  return (
    <p className="eval-invalid-note" role="status" aria-live="polite" data-testid="compare-theater-invalid-note">
      <Icon name="info" className="ic" />
      <span>链接中的战场参数无效，已自动回退为「陆战能力」。</span>
    </p>
  );
}

/** Isolated status notice for ?theater=naval&gold=none deep link fallback (never uses .note). */
export function CompareNavalGoldIgnoredNote({ visible }: { visible: boolean }) {
  if (!visible) return null;
  return (
    <p className="eval-invalid-note" role="status" aria-live="polite" data-testid="compare-naval-gold-ignored-note">
      <Icon name="info" className="ic" />
      <span>海战全部战斗舰船均耗黄金，已忽略链接中的缺金筛选并展示当前时代海战评估。</span>
    </p>
  );
}

export function CompareSliceSummary({ patch, theater = 'land', age, goldState }: { patch: string; theater?: EvalTheater; age: EvalAge; goldState: GoldState }) {
  return <NumWrappedText text={theater === 'naval' ? buildNavalSliceSummary(patch, age) : buildSliceSummary(patch, age, goldState)} />;
}
