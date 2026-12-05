/** issue 1629 / 1873：攻城拆建筑「目标」输入面板（目标建筑、守方文明 dciv、目标建筑时代 4 档、守方防御科技与驻军）。 */
import { Fragment, type ReactNode } from 'react';
import { civs } from '../../data';
import { SIEGE_AGE_LABELS, SIEGE_TARGET_AGES, type SiegeDefenderTech, type SiegeTargetAge } from '../../domain/siege';
import type { Building, Tech } from '../../domain/types';
import { Icon } from '../../shared/ui/Icon';
import { siegeDefenderCivNote, siegeDefenderTechNotes } from './siegeDisplay';

const METRIC_TOKEN_RE = /(\+\d+\/\+\d+|\+?\d+(?:\.\d+)?(?:\s*HP(?:\/(?:游戏)?[分秒])?|%))/g;

function renderMetricNote(text: string): ReactNode {
  return text.split(METRIC_TOKEN_RE).map((part, idx) =>
    idx % 2 === 1 ? (
      <span className="num nw" key={idx}>
        {part}
      </span>
    ) : (
      <Fragment key={idx}>{part}</Fragment>
    ),
  );
}

interface SiegeTargetPanelProps {
  buildings: readonly Building[];
  selectedBuilding: Building;
  defenderCiv: string;
  targetAge: SiegeTargetAge;
  targetAgeNote: string | null;
  emptyArmorNote: string;
  armorTechs: readonly SiegeDefenderTech[];
  selectedArmor: readonly number[];
  armorTechNames: readonly string[];
  trimmedArmorIds?: readonly number[];
  techById: Record<number, Tech>;
  garrison: boolean;
  onBuildingChange: (bldg: number) => void;
  onDefenderCivChange: (dciv: string) => void;
  onTargetAgeChange: (bage: SiegeTargetAge) => void;
  onArmorChange: (armor: number[]) => void;
  onGarrisonChange: (checked: boolean) => void;
}

export function SiegeTargetPanel({
  buildings,
  selectedBuilding,
  defenderCiv,
  targetAge,
  targetAgeNote,
  armorTechs,
  selectedArmor,
  armorTechNames,
  trimmedArmorIds,
  techById,
  garrison,
  emptyArmorNote,
  onBuildingChange,
  onDefenderCivChange,
  onTargetAgeChange,
  onArmorChange,
  onGarrisonChange,
}: SiegeTargetPanelProps) {
  const dcivNote = siegeDefenderCivNote(selectedBuilding, defenderCiv);
  const { hoardingsNote, selectedUniqueNotes } = siegeDefenderTechNotes(armorTechs, selectedArmor);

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
      <div className="siege-field">
        <label htmlFor="siege-defender-civ">守方文明</label>
        <select id="siege-defender-civ" value={defenderCiv} onChange={(e) => onDefenderCivChange(e.target.value)}>
          <option value="">不限文明（通用）</option>
          {civs.map((c) => (
            <option key={c.en} value={c.en}>
              {c.zh}
            </option>
          ))}
        </select>
        <p className="siege-note siege-defender-civ-note" data-testid="siege-defender-civ-note">
          {dcivNote}
        </p>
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
            {renderMetricNote(targetAgeNote)}
          </p>
        )}
      </fieldset>
      <fieldset className="siege-field siege-armor" data-testid="siege-defender-techs">
        <legend>守方防御科技</legend>
        {armorTechs.length > 0 ? (
          <>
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
                    <span>{techById[t.id]!.zh}</span>
                    {t.id === 379 && <span className="siege-tech-tag siege-tech-tag-castle nw">城堡科技</span>}
                    {t.unique && <span className="siege-tech-tag nw">独科</span>}
                  </label>
                );
              })}
            </div>
            {hoardingsNote && (
              <p className="siege-note siege-techs-hint" data-testid="siege-hoardings-note">
                {hoardingsNote}
              </p>
            )}
            {selectedUniqueNotes.map((note) => (
              <p className="siege-note siege-techs-hint" key={note}>
                {renderMetricNote(note)}
              </p>
            ))}
          </>
        ) : (
          <p className="siege-note siege-techs-empty">{emptyArmorNote}</p>
        )}
        {trimmedArmorIds && trimmedArmorIds.length > 0 && (
          <p className="siege-note siege-techs-trimmed" data-testid="siege-armor-trimmed" role="status">
            已自动移出当前守方或建筑不适用的防御科技。实际计入：{armorTechNames.length ? armorTechNames.join('、') : '无'}。
          </p>
        )}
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
