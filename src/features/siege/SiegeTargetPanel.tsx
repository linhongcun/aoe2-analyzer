/** Issue 1629：攻城拆建筑「目标」输入面板（建筑选择、目标建筑时代 4 档切换、护甲科技与驻军）。 */
import { SIEGE_AGE_LABELS, SIEGE_TARGET_AGES, type SiegeTargetAge } from '../../domain/siege';
import type { Building, Tech } from '../../domain/types';
import { Icon } from '../../shared/ui/Icon';

interface SiegeTargetPanelProps {
  buildings: readonly Building[];
  selectedBuilding: Building;
  targetAge: SiegeTargetAge;
  targetAgeNote: string | null;
  emptyArmorNote?: string;
  armorTechs: readonly { id: number; en: string }[];
  selectedArmor: readonly number[];
  techById: Record<number, Tech>;
  garrison: boolean;
  onBuildingChange: (bldg: number) => void;
  onTargetAgeChange: (bage: SiegeTargetAge) => void;
  onArmorChange: (armor: number[]) => void;
  onGarrisonChange: (checked: boolean) => void;
}

export function SiegeTargetPanel({
  buildings,
  selectedBuilding,
  targetAge,
  targetAgeNote,
  armorTechs,
  selectedArmor,
  techById,
  garrison,
  emptyArmorNote,
  onBuildingChange,
  onTargetAgeChange,
  onArmorChange,
  onGarrisonChange,
}: SiegeTargetPanelProps) {
  return (
    <section className="siege-panel" aria-labelledby="siege-target-title">
      <h2 id="siege-target-title">目标</h2>
      <div className="siege-field">
        <label htmlFor="siege-building">目标建筑</label>
        <select id="siege-building" value={selectedBuilding.id} onChange={(e) => onBuildingChange(Number(e.target.value))}>
          {buildings.map((target) => (
            <option key={target.id} value={target.id}>
              {target.zh}
            </option>
          ))}
        </select>
      </div>
      <fieldset className="siege-field siege-age" data-testid="siege-target-age">
        <legend>目标建筑时代</legend>
        <div className="siege-age-group">
          {SIEGE_TARGET_AGES.map((age) => (
            <button key={age} type="button" className="siege-age-btn" aria-pressed={targetAge === age} onClick={() => onTargetAgeChange(age)}>
              {SIEGE_AGE_LABELS[age]}
            </button>
          ))}
        </div>
        {targetAgeNote && (
          <p className="siege-note siege-age-note" data-testid="siege-target-age-note">
            {targetAgeNote}
          </p>
        )}
      </fieldset>
      <fieldset className="siege-field siege-armor">
        <legend>守方建筑护甲科技</legend>
        <div className="siege-toggles">
          {armorTechs.map((t) => {
            const checked = selectedArmor.includes(t.id);
            return (
              <label className={checked ? 'siege-check siege-check-active' : 'siege-check'} key={t.id}>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => onArmorChange(e.target.checked ? [...selectedArmor, t.id] : selectedArmor.filter((id) => id !== t.id))}
                />
                {techById[t.id]!.zh}
              </label>
            );
          })}
        </div>
        {!armorTechs.length && <p className="siege-note">{emptyArmorNote ?? '当前建筑没有可核实的砌石、建筑学效果，未提供选项。'}</p>}
      </fieldset>
      {selectedBuilding.gar > 0 && (
        <div className="siege-field">
          <span className="siege-label">驻军</span>
          <label className={garrison ? 'siege-check siege-check-active' : 'siege-check'}>
            <input type="checkbox" checked={garrison} onChange={(e) => onGarrisonChange(e.target.checked)} />
            驻满村民
          </label>
          {garrison && (
            <p className="siege-note siege-notice">
              <Icon name="circle-alert" />
              <span>驻满村民：未计入（暂无可核实数据，用时按未驻军计）</span>
            </p>
          )}
        </div>
      )}
    </section>
  );
}
