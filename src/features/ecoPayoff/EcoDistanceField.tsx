import { Icon } from '../../shared/ui/Icon';
import { parseDistanceInput, stepDistance } from './ecoPayoffFormat';

export interface EcoDistanceFieldProps {
  id: string;
  label: string;
  ariaLabel: string;
  value: string;
  presets: readonly number[];
  disabled: boolean;
  invalid: boolean;
  describedBy?: string;
  onChange: (next: string) => void;
}

/** issue 2614：非吸附精确十进制 ±0.5 距离步进器（复用 46x46 触控热区与 datalist 预设）。 */
export function EcoDistanceField({
  id,
  label,
  ariaLabel,
  value,
  presets,
  disabled,
  invalid,
  describedBy,
  onChange,
}: EcoDistanceFieldProps) {
  const listId = `${id}-presets`;
  const parsed = parseDistanceInput(value);
  const canDec = !disabled && parsed !== null && parsed > 0;
  const canInc = !disabled && parsed !== null && parsed < 10;

  return (
    <div className="eco-field eco-distance-field">
      <label htmlFor={id}>{label}</label>
      <div className={`eco-stepper${invalid ? ' is-invalid' : ''}`}>
        <button
          type="button"
          className="eco-stepper-btn"
          aria-label={`${ariaLabel}减 0.5 格`}
          disabled={!canDec}
          onClick={() => onChange(stepDistance(value, -0.5))}
        >
          <Icon name="minus" />
        </button>
        <input
          id={id}
          className="eco-stepper-input"
          aria-label={ariaLabel}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          inputMode="decimal"
          autoComplete="off"
          list={listId}
          disabled={disabled}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="button"
          className="eco-stepper-btn"
          aria-label={`${ariaLabel}加 0.5 格`}
          disabled={!canInc}
          onClick={() => onChange(stepDistance(value, 0.5))}
        >
          <Icon name="plus" />
        </button>
      </div>
      <datalist id={listId}>
        {presets.map((p) => (
          <option key={p} value={String(p)} />
        ))}
      </datalist>
    </div>
  );
}
