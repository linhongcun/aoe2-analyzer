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
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { StatusNoticeBar } from '../../../shared/ui/EvidenceDisclosure';
import { Icon } from '../../../shared/ui/Icon';
import { NumWrappedText } from '../../../shared/ui/widgets';
import './compare-controls.css';

const THEATER_OPTIONS: readonly { value: EvalTheater; label: string }[] = [
  { value: 'land', label: EVAL_THEATER_ZH.land },
  { value: 'naval', label: EVAL_THEATER_ZH.naval },
];

const GOLD_OPTIONS: readonly { value: GoldState; label: string }[] = [
  { value: 'full', label: '黄金充足' },
  { value: 'none', label: '后期缺金（无贸易线）' },
];

function SegmentedControlGroup<T extends string>({
  label,
  ariaLabel,
  options,
  value,
  onSelect,
}: {
  label: string;
  ariaLabel: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onSelect: (v: T) => void;
}) {
  return (
    <div className="eval-control-group ds-row">
      <span className="eval-control-label ds-field-label">{label}</span>
      <div className="eval-seg ds-inline" role="group" aria-label={ariaLabel}>
        {options.map((opt) => (
          <button key={opt.value} type="button" className="eval-seg-btn ds-center" aria-pressed={value === opt.value} onClick={() => onSelect(opt.value)}>
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Non-interactive warm slice badge displayed beside the DE data badge on non-default land or any naval slice. */
export function CompareSliceBadge({ theater = 'land', age, goldState }: { theater?: EvalTheater; age: EvalAge; goldState: GoldState }) {
  if (theater === 'land' && age === 4 && goldState === 'full') return null;
  const text =
    theater === 'naval' ? `${EVAL_THEATER_SHORT_ZH.naval} · ${EVAL_AGE_SHORT_ZH[age]}` : `${EVAL_AGE_SHORT_ZH[age]} · ${EVAL_GOLD_SHORT_ZH[goldState]}`;
  return (
    <span className="compare-slice-badge" data-testid="compare-slice-badge">
      {text}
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
    <div className="eval-controls ds-surface ds-row-wrap" data-testid="compare-eval-controls">
      <SegmentedControlGroup label="战场" ariaLabel="评估战场" options={THEATER_OPTIONS} value={theater} onSelect={(v) => onSliceChange?.({ theater: v })} />
      <div className="eval-control-group ds-row">
        <span className="eval-control-label ds-field-label">时代</span>
        <AgePicker
          variant="inline"
          inlineStyle="segmented"
          className="eval-age-picker"
          label="评估时代"
          value={String(age)}
          options={buildAgeOptions([2, 3, 4], { short: true })}
          onChange={(v) => onSliceChange?.({ age: Number(v) as EvalAge })}
        />
      </div>
      {isNaval ? (
        <p className="eval-controls-hint ds-row" data-testid="compare-naval-gold-hint">
          <Icon name="info" className="ic" />
          <span>黄金供给：固定按黄金充足计。全部战斗舰船均耗黄金，缺金对照仅适用于陆战。</span>
        </p>
      ) : (
        <SegmentedControlGroup label="黄金供给" ariaLabel="黄金供给状态" options={GOLD_OPTIONS} value={goldState} onSelect={(v) => onSliceChange?.({ gold: v })} />
      )}
    </div>
  );
}

export function CompareEvalInvalidNote({ visible, theater = 'land' }: { visible: boolean; theater?: EvalTheater }) {
  return (
    <StatusNoticeBar visible={visible} testId="compare-eval-invalid-note">
      链接中的评估参数无效，已自动回退为「{theater === 'naval' ? '海战能力 · 帝王时代' : '帝王时代 · 黄金充足'}」。
    </StatusNoticeBar>
  );
}

export function CompareTheaterInvalidNote({ visible }: { visible: boolean }) {
  return (
    <StatusNoticeBar visible={visible} testId="compare-theater-invalid-note">
      链接中的战场参数无效，已自动回退为「陆战能力」。
    </StatusNoticeBar>
  );
}

export function CompareNavalGoldIgnoredNote({ visible }: { visible: boolean }) {
  return (
    <StatusNoticeBar visible={visible} testId="compare-naval-gold-ignored-note">
      海战全部战斗舰船均耗黄金，已忽略链接中的缺金筛选并展示当前时代海战评估。
    </StatusNoticeBar>
  );
}

export function CompareSliceSummary({ patch, theater = 'land', age, goldState }: { patch: string; theater?: EvalTheater; age: EvalAge; goldState: GoldState }) {
  return <NumWrappedText text={theater === 'naval' ? buildNavalSliceSummary(patch, age) : buildSliceSummary(patch, age, goldState)} />;
}
