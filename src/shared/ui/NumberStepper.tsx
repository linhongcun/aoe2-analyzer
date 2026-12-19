import { Icon } from './Icon';

export interface NumberStepperProps {
  id: string;
  value: string;
  min: number;
  max: number;
  parse: (raw: string) => number | null;
  classPrefix: string;
  inputLabel: string;
  fieldLabel: string;
  invalid?: boolean;
  disabled?: boolean;
  describedBy?: string;
  onChange: (next: string) => void;
}

export function NumberStepper({
  id,
  value,
  min,
  max,
  parse,
  classPrefix,
  inputLabel,
  fieldLabel,
  invalid,
  disabled,
  describedBy,
  onChange,
}: NumberStepperProps) {
  const parsed = parse(value);
  const canDec = !disabled && parsed !== null && parsed > min;
  const canInc = !disabled && parsed !== null && parsed < max;
  const isInvalid = invalid === true;

  return (
    <div className={isInvalid ? `${classPrefix} is-invalid` : classPrefix}>
      <button
        type="button"
        className={`${classPrefix}-btn`}
        aria-label={`${fieldLabel}减少一人`}
        disabled={!canDec}
        onClick={() => {
          if (parsed !== null && parsed > min) onChange(String(parsed - 1));
        }}
      >
        <Icon name="minus" />
      </button>
      <input
        id={id}
        className={`${classPrefix}-input num nw`}
        type="text"
        inputMode="numeric"
        value={value}
        disabled={disabled}
        aria-label={inputLabel}
        aria-invalid={isInvalid ? true : undefined}
        aria-describedby={describedBy}
        onChange={(e) => onChange(e.target.value)}
      />
      <button
        type="button"
        className={`${classPrefix}-btn`}
        aria-label={`${fieldLabel}增加一人`}
        disabled={!canInc}
        onClick={() => {
          if (parsed !== null && parsed < max) onChange(String(parsed + 1));
        }}
      >
        <Icon name="plus" />
      </button>
    </div>
  );
}
