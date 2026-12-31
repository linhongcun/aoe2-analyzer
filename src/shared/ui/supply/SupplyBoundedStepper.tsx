/** 零重依赖共享受控整数步进原语（issue 2621）；统一服务阵容推荐 compact 与持续生产 full 两条路径。 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { canStepQuantity, stepQuantity } from '../../../domain/qtyStepper';
import { Icon } from '../Icon';
import '../../styles/supply-controls.css';

const STRICT_UINT_RE = /^\d+$/;

export interface SupplyBoundedStepperProps {
  readonly variant?: 'compact' | 'full';
  readonly id?: string;
  readonly label: ReactNode;
  readonly testId?: string;
  readonly value: number;
  readonly rawValue?: string;
  readonly min?: number;
  readonly max: number;
  readonly decAria: string;
  readonly incAria: string;
  readonly inputAria?: string;
  readonly disabled?: boolean;
  readonly invalid?: boolean;
  readonly invalidText?: string;
  readonly errorText?: string;
  readonly describedBy?: string;
  readonly restoreLabel?: string;
  readonly onCommit?: (next: number) => void;
  readonly onRawChange?: (next: string) => void;
  readonly onDraftErrorChange?: (key: string, hasError: boolean) => void;
  readonly className?: string;
}

export function SupplyBoundedStepper({
  variant = 'compact',
  id,
  label,
  testId,
  value,
  rawValue,
  min = 0,
  max,
  decAria,
  incAria,
  inputAria,
  disabled = false,
  invalid: invalidProp = false,
  invalidText,
  errorText,
  describedBy,
  restoreLabel = '恢复有效值',
  onCommit,
  onRawChange,
  onDraftErrorChange,
  className,
}: SupplyBoundedStepperProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const key = testId ?? id ?? 'stepper';
  const inputId = id ?? `${key}-field`;
  const errId = variant === 'full' ? `${inputId}-error` : `${inputId}-err`;

  useEffect(() => () => {
    if (variant === 'compact') onDraftErrorChange?.(key, false);
  }, [key, onDraftErrorChange, variant]);

  if (variant === 'full') {
    const shownRaw = rawValue ?? String(value);
    const bounds = { min, max };
    const isInvalid = Boolean(invalidProp);
    const emitRaw = (next: string) => {
      if (onRawChange) {
        onRawChange(next);
        return;
      }
      if (STRICT_UINT_RE.test(next)) {
        const num = Number(next);
        if (Number.isSafeInteger(num) && num >= min && num <= max) onCommit?.(num);
      }
    };
    return (
      <div className={className ? `production-field ${className}` : 'production-field'}>
        <label htmlFor={inputId}>{label}</label>
        <div className={isInvalid ? 'qty-stepper is-invalid' : 'qty-stepper'}>
          <button
            type="button"
            className="qty-stepper-btn"
            aria-label={decAria}
            disabled={disabled || !canStepQuantity(shownRaw, -1, bounds)}
            onClick={() => emitRaw(stepQuantity(shownRaw, -1, bounds))}
          >
            <Icon name="minus" />
          </button>
          <input
            id={inputId}
            className="qty-stepper-input num nw"
            type="text"
            inputMode="numeric"
            data-testid={testId}
            value={shownRaw}
            disabled={disabled}
            aria-label={inputAria}
            aria-invalid={isInvalid ? true : undefined}
            aria-describedby={isInvalid ? errId : describedBy}
            onChange={(event) => emitRaw(event.target.value)}
          />
          <button
            type="button"
            className="qty-stepper-btn"
            aria-label={incAria}
            disabled={disabled || !canStepQuantity(shownRaw, 1, bounds)}
            onClick={() => emitRaw(stepQuantity(shownRaw, 1, bounds))}
          >
            <Icon name="plus" />
          </button>
        </div>
        {isInvalid && (errorText ?? invalidText) && (
          <p className="production-field-error supply-field-error ds-row" id={errId}>
            <Icon name="triangle-alert" />
            <span>{errorText ?? invalidText}</span>
          </p>
        )}
      </div>
    );
  }

  const shown = draft ?? String(value);
  // issue 2621: 不设 maxLength、不静默 trim，按原串校验整数格式与业务边界，非法保留完整草稿。
  const invalid = draft !== null && (!STRICT_UINT_RE.test(draft) || Number(draft) < min || Number(draft) > max);

  const applyDraft = (raw: string) => {
    setDraft(raw);
    if (STRICT_UINT_RE.test(raw)) {
      const num = Number(raw);
      if (Number.isSafeInteger(num) && num >= min && num <= max) {
        onDraftErrorChange?.(key, false);
        setDraft(null);
        if (num !== value) onCommit?.(num);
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
    if (next !== value) onCommit?.(next);
    if (next === min || next === max) {
      requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
    }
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
            ref={inputRef}
            id={inputId}
            type="text"
            inputMode="numeric"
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
