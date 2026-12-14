import { DATA_PATCH } from '../../../data/sources';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { CivPicker } from '../../../shared/ui/CivPicker';

const AGE_FULL = { 2: '封建时代', 3: '城堡时代', 4: '帝王时代' } as const;
const AGE_OPTIONS = buildAgeOptions([2, 3, 4], { short: true });

interface FormationsConditionBarProps {
  readonly activeCivEn: string;
  readonly activeCivZh?: string;
  readonly effectiveAge: 2 | 3 | 4;
  readonly agePickerValue: string;
  readonly civInvalid: boolean;
  readonly ageInvalid: boolean;
  readonly hasValidEnemy: boolean;
  readonly setupExpanded: boolean;
  readonly onExpandSetup: (open: boolean) => void;
  readonly onPickCiv: (civEn: string) => void;
  readonly onAgeChange: (value: string) => void;
}

export function FormationsConditionBar({
  activeCivEn,
  activeCivZh,
  effectiveAge,
  agePickerValue,
  civInvalid,
  ageInvalid,
  hasValidEnemy,
  setupExpanded,
  onExpandSetup,
  onPickCiv,
  onAgeChange,
}: FormationsConditionBarProps) {
  const showCompactSetup = Boolean(activeCivZh && hasValidEnemy && !setupExpanded);

  return (
    <section className="formations-condition-card ds-panel" aria-label="选择文明和时代" data-testid="formations-condition-card">
      {showCompactSetup && activeCivZh ? (
        <div className="fm-compact-setup" data-testid="fm-compact-setup">
          <span className="fm-compact-setup-label">
            我方 · {activeCivZh} · {AGE_FULL[effectiveAge]}
          </span>
          <div className="fm-compact-setup-right">
            <span className="formations-patch-meta">
              游戏数据{' '}
              <span className="num nw">
                DE {DATA_PATCH.build} {DATA_PATCH.date}
              </span>
            </span>
            <button type="button" className="fm-btn fm-btn-sm" data-testid="fm-expand-setup" onClick={() => onExpandSetup(true)}>
              更改
            </button>
          </div>
        </div>
      ) : (
        <div className="formations-condition-row">
          <div className="formations-picker-field">
            <label className="formations-field-label" htmlFor="formations-civ-picker">
              我方文明
            </label>
            <CivPicker
              id="formations-civ-picker"
              label="我方文明"
              value={activeCivEn}
              emptyText="选择文明"
              compactTrigger
              invalid={civInvalid}
              onChange={onPickCiv}
            />
          </div>
          <div className="formations-picker-field formations-age-field">
            <span className="formations-field-label" id="formations-age-label">
              我方时代
            </span>
            <AgePicker
              variant="inline"
              inlineStyle="segmented"
              label="我方时代"
              labelledBy="formations-age-label"
              value={agePickerValue}
              options={AGE_OPTIONS}
              invalid={ageInvalid}
              compact
              testId="formations-age-picker"
              onChange={onAgeChange}
            />
          </div>
          <p className="formations-patch-meta">
            游戏数据{' '}
            <span className="num nw">
              DE {DATA_PATCH.build} {DATA_PATCH.date}
            </span>
          </p>
          {hasValidEnemy && setupExpanded && (
            <button type="button" className="fm-btn fm-btn-sm" onClick={() => onExpandSetup(false)}>
              收起
            </button>
          )}
        </div>
      )}
    </section>
  );
}
