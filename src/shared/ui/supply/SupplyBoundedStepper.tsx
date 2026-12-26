/** 零重依赖共享受控整数步进原语（issue 2621）；仅依赖 React、Icon 与 supply-controls.css。 */
import { useEffect, useState, type ReactNode } from 'react';
import { Icon } from '../Icon';
import '../../styles/supply-controls.css';

export interface SupplyBoundedStepperProps {
  readonly id?: string;
  readonly label: ReactNode;
  readonly testId?: string;
  readonly value: number;
  readonly min?: number;
  readonly max: number;
  readonly decAria: string;
  readonly incAria: string;
  readonly inputAria?: string;
  readonly disabled?: boolean;
  readonly invalidText?: string;
  readonly restoreLabel?: string;
  readonly onCommit: (next: number) => void;
  readonly onDraftErrorChange?: (key: string, hasError: boolean) => void;
  readonly className?: string;
}

export function SupplyBoundedStepper({
  id,
  label,
  testId,
  value,
  min = 0,
  max,
  decAria,
  incAria,
  inputAria,
  disabled = false,
  invalidText,
  restoreLabel = '恢复有效值',
  onCommit,
  onDraftErrorChange,
  className,
}: SupplyBoundedStepperProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const key = testId ?? id ?? 'stepper';
  const inputId = id ?? `${key}-field`;
  const errId = `${inputId}-err`;
  const shown = draft ?? String(value);
  const trimmed = draft?.trim() ?? '';
  const invalid = draft !== null && (!/^\d+$/.test(trimmed) || Number(trimmed) < min || Number(trimmed) > max);

  useEffect(() => () => onDraftErrorChange?.(key, false), [key, onDraftErrorChange]);

  const applyDraft = (raw: string) => {
    setDraft(raw);
    const nextTrimmed = raw.trim();
    if (/^\d+$/.test(nextTrimmed)) {
      const num = Number(nextTrimmed);
      if (Number.isSafeInteger(num) && num >= min && num <= max) {
        onDraftErrorChange?.(key, false);
        setDraft(null);
        if (num !== value) onCommit(num);
        return;
      }
    }
    onDraftErrorChange?.(key, true);
  };

  const restore = () => {
    setDraft(null);
    onDraftErrorChange?.(key, false);
  };

  const step = (delta: number) => {
    const next = Math.max(min, Math.min(max, value + delta));
    restore();
    if (next !== value) onCommit(next);
  };

  return (
    <div className={className ? `sc-stepper-wrap ${className}` : 'sc-stepper-wrap'}>
      <div className="sc-stepper">
        <label htmlFor={inputId} className="sc-stepper-label">
          {label}
        </label>
        <div className="sc-stepper-ctrl">
          <button
            type="button"
            className="sc-stepper-btn"
            aria-label={decAria}
            disabled={disabled || value <= min}
            onClick={() => step(-1)}
          >
            <Icon name="minus" />
          </button>
          <input
            id={inputId}
            type="text"
            inputMode="numeric"
            maxLength={String(max).length}
            data-testid={testId}
            className="sc-stepper-input"
            aria-label={inputAria}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? errId : undefined}
            value={shown}
            disabled={disabled}
            onChange={(e) => applyDraft(e.target.value)}
          />
          <button
            type="button"
            className="sc-stepper-btn"
            aria-label={incAria}
            disabled={disabled || value >= max}
            onClick={() => step(1)}
          >
            <Icon name="plus" />
          </button>
        </div>
      </div>
      {invalid && (
        <div id={errId} className="sc-field-err" role="alert">
          <Icon name="triangle-alert" />
          <span>
            {invalidText ?? (
              <>
                {typeof label === 'string' ? label : '数值'}须为 <span className="num nw">{min}–{max}</span> 的整数。
              </>
            )}
          </span>
          <button type="button" className="sc-inline-btn" onClick={restore}>
            {restoreLabel}
          </button>
        </div>
      )}
    </div>
  );
}
