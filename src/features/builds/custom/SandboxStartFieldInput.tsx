/**
 * 沙盘开局可调数字步进输入组件：
 * - 严格 <input type="text" inputMode="numeric" /> 保留光标、粘贴与 IME 组字；
 * - 44x44 触控热区、端点禁点时自动将焦点移回同项数字框（绝不掉至 document.body）；
 * - 支持「手改」标记与「还原 {本档值}」单项撤销。
 */
import { useRef, type ReactNode } from 'react';
import { Icon } from '../../../shared/ui/Icon';
import type { NumericStartField } from './useSandboxStartFlow';

export interface SandboxStartFieldInputProps {
  readonly field: NumericStartField;
  readonly labelZh: string;
  readonly unitZh: string;
  readonly icon?: ReactNode;
  readonly value: number;
  readonly rawDraft?: string;
  readonly baselineValue: number;
  readonly isOverridden: boolean;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly error?: string;
  readonly toneClass?: string;
  readonly onChange: (field: NumericStartField, raw: string) => void;
  readonly onCompositionStart: (field: NumericStartField) => void;
  readonly onCompositionEnd: (field: NumericStartField, raw: string) => void;
  readonly onStep: (field: NumericStartField, delta: number) => void;
  readonly onReset: (field: NumericStartField, focusBack: () => void) => void;
}

export function SandboxStartFieldInput({
  field,
  labelZh,
  unitZh,
  icon,
  value,
  rawDraft,
  baselineValue,
  isOverridden,
  min,
  max,
  step,
  error,
  toneClass = '',
  onChange,
  onCompositionStart,
  onCompositionEnd,
  onStep,
  onReset,
}: SandboxStartFieldInputProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const inputId = `cbo-start-input-${field}`;
  const errId = `cbo-start-err-${field}`;
  const displayValue = rawDraft !== undefined ? rawDraft : String(value);
  const hasError = Boolean(error);
  const decDisabled = hasError || value <= min;
  const incDisabled = hasError || value >= max;

  const focusInput = () => {
    inputRef.current?.focus({ preventScroll: true });
  };

  const handleStepClick = (delta: number) => {
    const next = Math.max(min, Math.min(max, value + delta));
    const willDisable = (delta < 0 && next <= min) || (delta > 0 && next >= max);
    onStep(field, delta);
    if (willDisable) requestAnimationFrame(focusInput);
  };

  const stepWord = step === 1 ? '1' : String(step);

  return (
    <div
      className={`cbo-start-field ${toneClass}${isOverridden ? ' is-overridden' : ''}${hasError ? ' is-invalid' : ''}`}
      data-testid={`cbo-start-field-${field}`}
      data-overridden={isOverridden ? 'true' : 'false'}
    >
      <div className="cbo-start-field-head">
        <label htmlFor={inputId} className="cbo-start-field-label">
          {icon}
          <span>{labelZh}</span>
        </label>
        <span className="cbo-start-field-tags">
          {hasError && <span className="cbo-start-tag is-err nw">待修正</span>}
          {!hasError && isOverridden && <span className="cbo-start-tag is-custom nw">手改</span>}
          {(isOverridden || hasError) && (
            <button
              type="button"
              className="cbo-start-reset-one nw"
              data-testid={`cbo-start-reset-${field}`}
              aria-label={`${labelZh}，手改 还原 ${baselineValue}`}
              onClick={() => onReset(field, focusInput)}
            >
              <Icon name="rotate-ccw" />
              <span>
                还原 <span className="num nw">{baselineValue}</span>
              </span>
            </button>
          )}
        </span>
      </div>

      <div className="cbo-start-stepper">
        <button
          type="button"
          className="cbo-start-step-btn"
          data-testid={`cbo-start-dec-${field}`}
          aria-label={`${labelZh}减少 ${stepWord}`}
          disabled={decDisabled}
          onClick={() => handleStepClick(-step)}
        >
          <Icon name="minus" />
        </button>
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          inputMode="numeric"
          className="cbo-start-num-input num"
          data-testid={`cbo-start-input-${field}`}
          aria-label={`${labelZh}（${min}–${max} ${unitZh}）`}
          aria-invalid={hasError ? 'true' : undefined}
          aria-describedby={hasError ? errId : undefined}
          value={displayValue}
          onChange={(e) => onChange(field, e.currentTarget.value)}
          onCompositionStart={() => onCompositionStart(field)}
          onCompositionEnd={(e) => onCompositionEnd(field, e.currentTarget.value)}
        />
        <button
          type="button"
          className="cbo-start-step-btn"
          data-testid={`cbo-start-inc-${field}`}
          aria-label={`${labelZh}增加 ${stepWord}`}
          disabled={incDisabled}
          onClick={() => handleStepClick(step)}
        >
          <Icon name="plus" />
        </button>
      </div>

      {hasError && (
        <p id={errId} className="cbo-start-field-err ds-row-sm" data-testid={`cbo-start-err-${field}`}>
          <Icon name="triangle-alert" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}
