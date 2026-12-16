import { Link } from 'react-router-dom';
import type { EnemyIntel } from '../../../domain/formationEnemyCatalog';
import type { Civ } from '../../../domain/types';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';

interface FormationsConditionBarProps {
  readonly activeCivEn: string;
  readonly effectiveAge: 2 | 3 | 4;
  readonly activeCiv?: Civ;
  readonly civInvalid: boolean;
  readonly enemyCivEn: string;
  readonly enemy: EnemyIntel;
  readonly canEditEnemy: boolean;
  readonly editorOpen: boolean;
  readonly onPickCiv: (civEn: string) => void;
  readonly onPickEnemyCiv: (civEn: string) => void;
}

export function FormationsConditionBar({
  activeCivEn,
  effectiveAge,
  activeCiv,
  civInvalid,
  enemyCivEn,
  enemy,
  canEditEnemy,
  editorOpen,
  onPickCiv,
  onPickEnemyCiv,
}: FormationsConditionBarProps) {
  const enemyPickerValue = enemy.mode === 'specific' && !editorOpen && !enemyCivEn ? enemy.civ : enemyCivEn;

  return (
    <section className="formations-condition-card ds-panel" aria-label="选择文明" data-testid="formations-condition-card">
      <div className="formations-condition-grid fm-civ-duel-grid">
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

        <span className="fm-civ-vs" aria-hidden="true">
          vs
        </span>

        <div className="formations-picker-field formations-enemy-civ-field">
          <label className="formations-field-label" htmlFor="fm-enemy-civ">
            对手文明 <span className="fm-optional-tag">可选</span>
          </label>
          <CivPicker
            id="fm-enemy-civ"
            label="对手文明"
            value={enemyPickerValue}
            none="未知对手（可选）"
            emptyText="未知对手（可选）"
            compactTrigger
            disabled={!canEditEnemy}
            onChange={onPickEnemyCiv}
          />
        </div>

        <p className="formations-reset-hint fm-condition-hint" data-testid="formations-age-reset-hint">
          {effectiveAge === 4 && canEditEnemy ? (
            <>
              <span className="fm-condition-hint-wide">在右侧按黄金余量切换阵容。</span>
              <span className="fm-condition-hint-narrow">在本批配兵下方按黄金余量切换阵容。</span>
            </>
          ) : (
            <span>在阵容卡顶部切时代，按敌情选线。</span>
          )}
        </p>
      </div>

      {activeCiv && (
        <div className="fm-civ-identity" data-testid="fm-civ-identity">
          <Link className="fm-civ-position" to={`/civ/${activeCiv.en}`}>
            <Icon name="shield" />
            <span>{activeCiv.desc}</span>
          </Link>
          <ul className="fm-civ-bonus-list" aria-label={`${activeCiv.zh}文明加成`}>
            {activeCiv.bon.slice(0, 3).map((bonus) => (
              <li key={bonus}>{bonus}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
