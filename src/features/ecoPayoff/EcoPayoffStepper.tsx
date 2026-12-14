import { Icon } from '../../shared/ui/Icon';
import { parseWorkerCount } from './ecoPayoffFormat';

export interface EcoPayoffStepperProps {
  id: string;
  value: string;
  inputLabel: string;
  fieldLabel: string;
  invalid?: boolean;
  disabled?: boolean;
  describedBy?: string;
  onChange: (next: string) => void;
}

export function EcoPayoffStepper({
  id,
  value,
  inputLabel,
  fieldLabel,
  invalid,
  disabled,
  describedBy,
  onChange,
}: EcoPayoffStepperProps) {
  const parsed = parseWorkerCount(value);
  const canDec = !disabled && parsed !== null && parsed > 0;
  const canInc = !disabled && parsed !== null && parsed < 200;
  const isInvalid = invalid === true;

  return (
    <div className={isInvalid ? 'eco-stepper is-invalid' : 'eco-stepper'}>
      <button
        type="button"
        className="eco-stepper-btn"
        aria-label={`${fieldLabel}减少一人`}
        disabled={!canDec}
        onClick={() => {
          if (parsed !== null && parsed > 0) onChange(String(parsed - 1));
        }}
      >
        <Icon name="minus" />
      </button>
      <input
        id={id}
        className="eco-stepper-input num nw"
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
        className="eco-stepper-btn"
        aria-label={`${fieldLabel}增加一人`}
        disabled={!canInc}
        onClick={() => {
          if (parsed !== null && parsed < 200) onChange(String(parsed + 1));
        }}
      >
        <Icon name="plus" />
      </button>
    </div>
  );
}
