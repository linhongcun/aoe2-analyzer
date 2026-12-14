import { CONSTRUCTION_LIMIT } from '../../domain/construction';
import { Icon } from '../../shared/ui/Icon';
import { parseBuilderCount } from './constructionFormat';

export interface ConstructionStepperProps {
  id: string;
  value: string;
  inputLabel: string;
  fieldLabel: string;
  invalid?: boolean;
  disabled?: boolean;
  describedBy?: string;
  onChange: (next: string) => void;
}

export function ConstructionStepper({
  id,
  value,
  inputLabel,
  fieldLabel,
  invalid,
  disabled,
  describedBy,
  onChange,
}: ConstructionStepperProps) {
  const parsed = parseBuilderCount(value);
  const canDec = !disabled && parsed !== null && parsed > 1;
  const canInc = !disabled && parsed !== null && parsed < CONSTRUCTION_LIMIT;
  const isInvalid = invalid === true;

  return (
    <div className={isInvalid ? 'con-stepper is-invalid' : 'con-stepper'}>
      <button
        type="button"
        className="con-stepper-btn"
        aria-label={`${fieldLabel}减少一人`}
        disabled={!canDec}
        onClick={() => {
          if (parsed !== null && parsed > 1) onChange(String(parsed - 1));
        }}
      >
        <Icon name="minus" />
      </button>
      <input
        id={id}
        className="con-stepper-input num nw"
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
        className="con-stepper-btn"
        aria-label={`${fieldLabel}增加一人`}
        disabled={!canInc}
        onClick={() => {
          if (parsed !== null && parsed < CONSTRUCTION_LIMIT) onChange(String(parsed + 1));
        }}
      >
        <Icon name="plus" />
      </button>
    </div>
  );
}
