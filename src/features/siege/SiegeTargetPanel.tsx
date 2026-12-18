/** 攻城拆建筑「02 目标与防御」输入面板（目标建筑、守方文明、目标建筑时代 4 档独占行、守方防御科技与驻军说明）。 */
import { Fragment, type ReactNode } from 'react';
import { type SiegeDefenderTech, type SiegeTargetAge } from '../../domain/siege';
import type { Building, Tech } from '../../domain/types';
import { AgePicker, buildAgeOptions } from '../../shared/ui/AgePicker';
import { CivPicker } from '../../shared/ui/CivPicker';
import { Icon } from '../../shared/ui/Icon';
import { siegeDefenderCivNote, siegeDefenderTechNotes, siegeShowsGarrisonNote } from './siegeDisplay';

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
  onBuildingChange: (bldg: number) => void;
  onDefenderCivChange: (dciv: string) => void;
  onTargetAgeChange: (bage: SiegeTargetAge) => void;
  onArmorChange: (armor: number[]) => void;
  onFieldTouch?: (fieldId: string) => void;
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
  emptyArmorNote,
  onBuildingChange,
  onDefenderCivChange,
  onTargetAgeChange,
  onArmorChange,
  onFieldTouch,
}: SiegeTargetPanelProps) {
  const dcivNote = siegeDefenderCivNote(selectedBuilding, defenderCiv);
  const { hoardingsNote, selectedUniqueNotes } = siegeDefenderTechNotes(armorTechs, selectedArmor);
  const showGarrisonNote = siegeShowsGarrisonNote(selectedBuilding, defenderCiv);

  return (
    <section className="siege-panel ds-panel" aria-labelledby="siege-target-title">
      <div className="siege-panel-head">
        <span className="siege-step-num num" aria-hidden="true">
          02
        </span>
        <h2 id="siege-target-title">目标与防御</h2>
      </div>
      <div className="siege-field-grid">
        <div className="siege-field">
          <label htmlFor="siege-building">目标建筑</label>
          <select
            id="siege-building"
            value={selectedBuilding.id}
            onFocus={() => onFieldTouch?.('siege-building')}
            onChange={(e) => {
              onFieldTouch?.('siege-building');
              onBuildingChange(Number(e.target.value));
            }}
          >
            {buildings.map((target) => (
              <option key={target.id} value={target.id}>
                {target.zh}
              </option>
            ))}
          </select>
        </div>
        <div className="siege-field">
          <label htmlFor="siege-defender-civ">守方文明</label>
          <CivPicker
            id="siege-defender-civ"
            label="守方文明"
            value={defenderCiv}
            compactTrigger
            none="不限文明（通用）"
            onChange={(nextCiv) => {
              onFieldTouch?.('siege-defender-civ');
              onDefenderCivChange(nextCiv);
            }}
          />
          <p className="siege-note siege-defender-civ-note" data-testid="siege-defender-civ-note">
            {dcivNote}
          </p>
        </div>
      </div>

      <fieldset className="siege-field siege-age siege-age-full" data-testid="siege-target-age">
        <legend>目标建筑时代</legend>
        <AgePicker
          variant="inline"
          inlineStyle="grid"
          compact
          className="siege-age-grid"
          label="目标建筑时代"
          value={String(targetAge)}
          options={buildAgeOptions([1, 2, 3, 4], { short: true })}
          onChange={(v) => {
            onFieldTouch?.('siege-target-age');
            onTargetAgeChange(Number(v) as SiegeTargetAge);
          }}
        />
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
                  <label className={checked ? 'siege-check siege-check-active ds-surface ds-row' : 'siege-check ds-surface ds-row'} key={t.id}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onFocus={() => onFieldTouch?.('siege-defender-techs')}
                      onChange={(e) => {
                        onFieldTouch?.('siege-defender-techs');
                        onArmorChange(e.target.checked ? [...selectedArmor, t.id] : selectedArmor.filter((id) => id !== t.id));
                      }}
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

      {showGarrisonNote && (
        <div className="siege-garrison" key={selectedBuilding.id} data-testid="siege-garrison-note">
          <p className="siege-garrison-lead">
            <Icon name="info" />
            <span>拆除用时按未驻军计算。</span>
          </p>
          <details className="siege-garrison-why" data-testid="siege-garrison-why">
            <summary className="siege-garrison-summary">
              <span>为什么未计驻军</span>
              <Icon name="chevron-down" className="ic siege-garrison-chevron" />
            </summary>
            <div className="siege-garrison-body">
              <p>这里按理想齐射估算用时。计算建筑生命和护甲时，计入所选防御科技，不计驻军。</p>
              <p>不模拟驻军额外火力、守方反击、攻方减员或村民出城维修。分享链接不含驻军信息。</p>
            </div>
          </details>
        </div>
      )}
    </section>
  );
}
