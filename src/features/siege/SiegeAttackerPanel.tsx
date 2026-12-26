/** 攻城拆建筑「1 攻城部队」输入面板（UnitPicker 240 可选单位、独立数量控件、攻方文明、动态时代与攻方科技）。 */
import type { FamilyEntry } from '../../domain/family';
import { canStepQuantity, stepQuantity } from '../../domain/qtyStepper';
import { isRamElephantNoGarrison, isRamUnitId } from '../../domain/ramGarrison';
import {
  isSiegeCalculableUnit,
  isSiegeCostOnlyTech,
  isSiegeSpeedOnlyTech,
  minSiegeAttackerAge,
  siegeEarlyUnlockNote,
  SIEGE_MAX_COUNT,
  toggleSiegeTech,
  type DecodedSiegeConfig,
  type SiegeTargetAge,
  type SiegeUnitCounter,
} from '../../domain/siege';
import type { Tech, Unit } from '../../domain/types';
import { AgePicker, buildAgeOptions } from '../../shared/ui/AgePicker';
import { CivPicker } from '../../shared/ui/CivPicker';
import { Icon } from '../../shared/ui/Icon';
import { UnitPicker } from '../../shared/ui/UnitPicker';
import { siegeAttackerAgeNote, siegeCostTechNote, siegeTechsEmptyNote } from './siegeDisplay';
import { SiegeRamGarrisonField } from './SiegeRamGarrisonField';

const SIEGE_COUNT_BOUNDS = { min: 1, max: SIEGE_MAX_COUNT } as const;

interface SiegeAttackerPanelProps {
  unit: Unit;
  selectableUnits: readonly FamilyEntry[];
  techById: Record<number, Tech>;
  config: DecodedSiegeConfig;
  counter: SiegeUnitCounter;
  countInputValue: string;
  isCountInvalid: boolean;
  garInputValue: string;
  isGarInvalid: boolean;
  civNote: string;
  attackerTechs: readonly Tech[];
  attackTechNames: readonly string[];
  techsHint: string | null;
  trimmedTechIds?: readonly number[];
  onUnitChange: (unit: number) => void;
  onCountInputChange: (raw: string) => void;
  onCountChange: (value: number) => void;
  onGarInputChange: (raw: string) => void;
  onGarChange: (value: number) => void;
  onCivChange: (civ: string) => void;
  onAttackerAgeChange: (aage: SiegeTargetAge) => void;
  onTechsChange: (techs: number[]) => void;
  onFieldTouch?: (fieldId: string) => void;
}

export function SiegeAttackerPanel({
  unit,
  selectableUnits,
  techById,
  config,
  counter,
  countInputValue,
  isCountInvalid,
  garInputValue,
  isGarInvalid,
  civNote,
  attackerTechs,
  attackTechNames,
  techsHint,
  trimmedTechIds,
  onUnitChange,
  onCountInputChange,
  onCountChange,
  onGarInputChange,
  onGarChange,
  onCivChange,
  onAttackerAgeChange,
  onTechsChange,
  onFieldTouch,
}: SiegeAttackerPanelProps) {
  const canDecrement = canStepQuantity(countInputValue, -1, SIEGE_COUNT_BOUNDS);
  const canIncrement = canStepQuantity(countInputValue, 1, SIEGE_COUNT_BOUNDS);
  const allTechsSelected = attackerTechs.length > 0 && config.techs.length === attackerTechs.length;
  const minAttackerAge = minSiegeAttackerAge(unit, config.civ);
  const ageOptionsList: SiegeTargetAge[] = [];
  for (let age = minAttackerAge; age <= 4; age = (age + 1) as SiegeTargetAge) {
    ageOptionsList.push(age);
    if (age === 4) break;
  }
  const attackerAgeNote = siegeAttackerAgeNote(unit, config.aage, config.civ);
  const earlyUnlockNote = siegeEarlyUnlockNote(unit, config.civ);
  const costTechNote = siegeCostTechNote(unit, attackerTechs, config.civ, config.aage);
  const ageColsClass =
    ageOptionsList.length === 4 ? 'is-cols-4' : ageOptionsList.length === 3 ? 'is-cols-3' : 'is-cols-2';

  const touch = (id: string, fn?: () => void) => {
    onFieldTouch?.(id);
    fn?.();
  };
  return (
    <section className="siege-panel ds-panel" aria-labelledby="siege-attacker-title">
      <div className="siege-panel-head">
        <span className="ds-step-badge" aria-hidden="true">1</span>
        <h2 id="siege-attacker-title">攻城部队</h2>
      </div>
      <div className="siege-field-grid">
        <div className="siege-field">
          <label htmlFor="siege-unit">攻城单位</label>
          <UnitPicker
            id="siege-unit"
            label="攻城单位"
            value={unit}
            list={selectableUnits}
            civ={config.civ}
            allowUnavailable
            optionBadge={(item) => (isSiegeCalculableUnit(item) ? null : '暂不计算')}
            portalClassName="siege-unit-picker-panel"
            onChange={(nextUnit) => touch('siege-unit', () => onUnitChange(nextUnit.id))}
          />
          <p className="siege-note siege-unit-hint">
            <span className="num nw">240</span> 个可选，<span className="num nw">29</span> 个暂不计算。
          </p>
        </div>
        <div className="siege-field">
          <label htmlFor="siege-civ">攻方文明</label>
          <CivPicker
            id="siege-civ" label="攻方文明" value={config.civ} compactTrigger none="不限文明（无文明加成）"
            onChange={(nextCiv) => touch('siege-civ', () => onCivChange(nextCiv))}
          />
          <p className="siege-note siege-civ-note">{civNote}</p>
        </div>
      </div>

      <div className="siege-field">
        <label htmlFor="siege-count">数量</label>
        <div className="siege-quantity">
          <div className={isCountInvalid ? 'siege-stepper is-invalid' : 'siege-stepper'} data-testid="siege-stepper">
            <button type="button" className="siege-step-btn" aria-label={`减少一${counter}`} disabled={!canDecrement} onClick={() => touch('siege-count', () => onCountChange(Number(stepQuantity(countInputValue, -1, SIEGE_COUNT_BOUNDS))))}>
              <Icon name="minus" />
            </button>
            <input
              id="siege-count" className="num siege-step-input" type="text" inputMode="numeric" value={countInputValue}
              aria-invalid={isCountInvalid ? true : undefined} aria-describedby={isCountInvalid ? 'siege-count-error' : undefined}
              onFocus={() => touch('siege-count')} onChange={(e) => touch('siege-count', () => onCountInputChange(e.target.value))}
            />
            <button type="button" className="siege-step-btn" aria-label={`增加一${counter}`} disabled={!canIncrement} onClick={() => touch('siege-count', () => onCountChange(Number(stepQuantity(countInputValue, 1, SIEGE_COUNT_BOUNDS))))}>
              <Icon name="plus" />
            </button>
          </div>
          <div className="siege-chips" role="group" aria-label="常用数量">
            {[1, 4, 6].map((n) => (
              <button type="button" className="num" key={n} aria-pressed={!isCountInvalid && config.n === n} onClick={() => touch('siege-count', () => onCountChange(n))}>
                {n}
              </button>
            ))}
          </div>
        </div>
        {isCountInvalid && (
          <p id="siege-count-error" className="siege-field-error ds-row">
            <Icon name="triangle-alert" />
            <span>数量须为 <span className="num nw">1–{SIEGE_MAX_COUNT}</span> 的整数。</span>
          </p>
        )}
        {isRamElephantNoGarrison(unit.id) && (
          <p className="siege-note siege-ram-ele-note" data-testid="siege-elephant-no-gar">{unit.zh}没有驻军容量。</p>
        )}
      </div>

      {isRamUnitId(unit.id) && (
        <SiegeRamGarrisonField
          ramCount={config.n}
          isCountInvalid={isCountInvalid}
          value={config.gar}
          draftValue={garInputValue}
          isInvalid={isGarInvalid}
          onDraftChange={onGarInputChange}
          onChange={onGarChange}
          onTouch={() => touch('siege-gar')}
        />
      )}

      <fieldset className="siege-field siege-age" data-testid="siege-attacker-age">
        <legend>攻方时代</legend>
        {minAttackerAge < 4 ? (
          <AgePicker
            variant="inline" inlineStyle="grid" className={`siege-age-grid ${ageColsClass}`} label="攻方时代"
            value={String(config.aage)} options={buildAgeOptions(ageOptionsList, { short: true })}
            onChange={(v) => touch('siege-attacker-age', () => onAttackerAgeChange(Number(v) as SiegeTargetAge))}
          />
        ) : (
          <div>
            <span className="siege-age-lock ds-surface-2 ds-row-sm" data-testid="siege-attacker-age-lock"><Icon name="crown" /><span>仅限帝王时代</span></span>
          </div>
        )}
        {earlyUnlockNote && (
          <p className="siege-note siege-age-early" data-testid="siege-attacker-early-note">{earlyUnlockNote}</p>
        )}
        <p className="siege-note siege-age-note" data-testid="siege-attacker-age-note">{attackerAgeNote}</p>
      </fieldset>

      <fieldset className="siege-field siege-techs" data-testid="siege-attacker-techs">
        <legend>攻方科技</legend>
        {attackerTechs.length > 0 ? (
          <>
            <div className="siege-techs-bar ds-row-wrap">
              <button type="button" disabled={allTechsSelected} onClick={() => touch('siege-attacker-techs', () => onTechsChange(attackerTechs.map((t) => t.id)))}>攻方满科技</button>
              <button type="button" disabled={config.techs.length === 0} onClick={() => touch('siege-attacker-techs', () => onTechsChange([]))}>清空</button>
              <span className="siege-techs-count nw">已选 <span className="num nw">{config.techs.length}/{attackerTechs.length}</span></span>
            </div>
            <div className="siege-toggles">
              {attackerTechs.map((t) => {
                const checked = config.techs.includes(t.id);
                const costOnly = isSiegeCostOnlyTech(unit, t, config.civ, config.aage);
                const speedOnly = isSiegeSpeedOnlyTech(unit, t, config.civ, config.aage);
                return (
                  <label className={checked ? 'siege-check siege-check-active ds-surface ds-row' : 'siege-check ds-surface ds-row'} key={t.id}>
                    <input
                      type="checkbox" checked={checked} onFocus={() => touch('siege-attacker-techs')}
                      onChange={() => touch('siege-attacker-techs', () => onTechsChange(toggleSiegeTech(t.id, config.techs, attackerTechs, techById)))}
                    />
                    <span>{t.zh}</span>
                    {t.type === 'UniqueTech' && <span className="siege-tech-tag nw">独科</span>}
                    {costOnly && <span className="siege-tech-tag siege-tech-tag-cost nw">造价</span>}
                    {speedOnly && <span className="siege-tech-tag siege-tech-tag-speed nw">移速</span>}
                  </label>
                );
              })}
            </div>
            {costTechNote && <p className="siege-note siege-techs-hint" data-testid="siege-cost-tech-note">{costTechNote}</p>}
            {techsHint && <p className="siege-note siege-techs-hint">{techsHint}</p>}
          </>
        ) : (
          <p className="siege-note siege-techs-empty">{siegeTechsEmptyNote(unit, config.civ)}</p>
        )}
        {trimmedTechIds && trimmedTechIds.length > 0 && (
          <p className="siege-note siege-techs-trimmed" data-testid="siege-techs-trimmed" role="status">
            已自动移出当前攻方时代或文明不适用的科技。实际计入：{attackTechNames.length ? attackTechNames.join('、') : '无'}。
          </p>
        )}
      </fieldset>
    </section>
  );
}
