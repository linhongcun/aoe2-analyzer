import { civByEn } from '../../../data';
import { DATA_PATCH } from '../../../data/sources';
import { ENEMY_THREAT_LABELS, type EnemyIntel } from '../../../domain/formationEnemyCatalog';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';

const AGE_FULL = { 2: '封建时代', 3: '城堡时代', 4: '帝王时代' } as const;
const AGE_OPTIONS = buildAgeOptions([2, 3, 4], { short: true });

interface FormationsConditionBarProps {
  readonly activeCivEn: string;
  readonly activeCivZh?: string;
  readonly effectiveAge: 2 | 3 | 4;
  readonly agePickerValue: string;
  readonly civInvalid: boolean;
  readonly ageInvalid: boolean;
  readonly enemy: EnemyIntel;
  readonly hasValidEnemy: boolean;
  readonly canEditEnemy: boolean;
  readonly editorOpen: boolean;
  readonly onPickCiv: (civEn: string) => void;
  readonly onAgeChange: (value: string) => void;
  readonly onOpenEnemyEditor: () => void;
}

export function FormationsConditionBar({
  activeCivEn,
  activeCivZh,
  effectiveAge,
  agePickerValue,
  civInvalid,
  ageInvalid,
  enemy,
  hasValidEnemy,
  canEditEnemy,
  editorOpen,
  onPickCiv,
  onAgeChange,
  onOpenEnemyEditor,
}: FormationsConditionBarProps) {
  const enemyCivLabel =
    enemy.mode === 'specific'
      ? `${civByEn(enemy.civ)?.zh ?? enemy.civ} · ${AGE_FULL[enemy.age]}`
      : enemy.mode === 'kind'
        ? `未知对手（${ENEMY_THREAT_LABELS[enemy.kind]}）`
        : '未知对手';

  return (
    <section className="formations-condition-card ds-panel" aria-label="选择文明和时代" data-testid="formations-condition-card">
      <div className="formations-condition-grid">
        <div className="formations-picker-field formations-our-civ-field">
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

        <div className="formations-picker-field formations-enemy-civ-field">
          <span className="formations-field-label" id="formations-enemy-civ-label">
            对手文明
          </span>
          <button
            type="button"
            className={`fm-enemy-civ-trigger${enemy.mode === 'specific' ? ' has-value' : ''}`}
            data-testid="fm-condition-enemy"
            aria-labelledby="formations-enemy-civ-label fm-condition-enemy-text"
            aria-expanded={canEditEnemy ? editorOpen : undefined}
            disabled={!canEditEnemy}
            onClick={onOpenEnemyEditor}
          >
            <Icon name="eye" />
            <span id="fm-condition-enemy-text" className="fm-enemy-civ-text">
              {enemyCivLabel}
            </span>
            {canEditEnemy && <Icon name="chevron-right" className="ic fm-enemy-civ-chevron" />}
          </button>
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
      </div>

      <div className="formations-condition-foot">
        <p id="formations-age-reset-hint" className="formations-reset-hint" data-testid="formations-age-reset-hint">
          切换时代只留我方文明，换文明只留时代。请重选路线、重报敌情，再确认调整和研究。
        </p>
        <p className="formations-patch-meta">
          游戏数据{' '}
          <span className="num nw">
            DE {DATA_PATCH.build} {DATA_PATCH.date}
          </span>
        </p>
      </div>

      {activeCivZh && hasValidEnemy && (
        <div className="fm-compact-setup" data-testid="fm-compact-setup">
          <span className="fm-compact-setup-label">
            我方 · {activeCivZh} · {AGE_FULL[effectiveAge]}
          </span>
          <span className="fm-compact-setup-enemy">对手 · {enemyCivLabel}</span>
        </div>
      )}
    </section>
  );
}
