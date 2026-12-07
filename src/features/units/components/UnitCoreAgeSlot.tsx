/** 实时战力画像「加成时代」单文件解耦插槽（复用全站共享 AgePicker，issue 1941 / issue 1942）。 */
import { AgePicker, buildAgeOptions, type AgeNum } from '../../../shared/ui/AgePicker';
import { AgeImg } from '../../../shared/ui/art';

export interface UnitCoreAgeSlotProps {
  readonly ages: readonly number[];
  readonly value: number;
  readonly disabled?: boolean;
  readonly onChange: (age: number) => void;
}

export function UnitCoreAgeSlot({ ages, value, disabled = false, onChange }: UnitCoreAgeSlotProps) {
  if (ages.length === 0) {
    return (
      <div className="ud-age-slot is-static" data-t="unit-core-age-static">
        <span className="ud-config-label ds-field-label">加成时代</span>
        <span className="ud-age-static-tag ds-surface ds-row-sm ds-field-label">
          <AgeImg age={4} className="ud-core-age-ico" />
          <span>仅限帝王时代</span>
        </span>
      </div>
    );
  }
  const activeValue = ages.includes(value) ? value : ages[0]!;
  return (
    <div className="ud-age-slot" data-t="unit-core-agebar">
      <span className="ud-config-label ds-field-label">加成时代</span>
      <AgePicker
        variant="inline"
        inlineStyle="segmented"
        compact
        label="文明加成查看时代"
        className="ud-portrait-ages"
        value={String(activeValue)}
        disabled={disabled}
        options={buildAgeOptions(ages as readonly AgeNum[], { short: true })}
        onChange={(v) => onChange(Number(v))}
      />
    </div>
  );
}
