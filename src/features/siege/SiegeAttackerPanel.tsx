/** 攻城拆建筑「01 攻城部队」输入面板（单位、独立三格数量控件、攻方文明、独立攻方时代与攻方攻城科技）。 */
import { unitTierOf, type Families } from '../../domain/family';
import { canStepQuantity, stepQuantity } from '../../domain/qtyStepper';
import {
  defaultSiegeAttackerAge,
  isSiegeCostOnlyTech,
  SIEGE_MAX_COUNT,
  SIEGE_UNIT_IDS,
  toggleSiegeTech,
  type DecodedSiegeConfig,
  type SiegeTargetAge,
} from '../../domain/siege';
import type { Tech, Unit } from '../../domain/types';
import { cleanBuildingName } from '../../domain/unitOrder';
import { AgePicker, buildAgeOptions } from '../../shared/ui/AgePicker';
import { CivPicker } from '../../shared/ui/CivPicker';
import { Icon } from '../../shared/ui/Icon';
import { UnitOptionPicker, type UnitOptionItem } from '../../shared/ui/UnitOptionPicker';
import { siegeAttackerAgeNote, siegeCostTechNote, siegeTechsEmptyNote } from './siegeDisplay';

const SIEGE_COUNT_BOUNDS = { min: 1, max: SIEGE_MAX_COUNT } as const;

interface SiegeAttackerPanelProps {
  unit: Unit;
  unitById: Record<number, Unit>;
  techById: Record<number, Tech>;
  fam: Families;
  config: DecodedSiegeConfig;
  counter: '头' | '台';
  countInputValue: string;
  isCountInvalid: boolean;
  civNote: string;
  attackerTechs: readonly Tech[];
  attackTechNames: readonly string[];
  techsHint: string | null;
  trimmedTechIds?: readonly number[];
  onUnitChange: (unit: number) => void;
  onCountInputChange: (raw: string) => void;
  onCountChange: (value: number) => void;
  onCivChange: (civ: string) => void;
  onAttackerAgeChange: (aage: SiegeTargetAge) => void;
  onTechsChange: (techs: number[]) => void;
  onFieldTouch?: (fieldId: string) => void;
}

export function SiegeAttackerPanel({
  unit,
  unitById,
  techById,
  fam,
  config,
  counter,
  countInputValue,
  isCountInvalid,
  civNote,
  attackerTechs,
  attackTechNames,
  techsHint,
  trimmedTechIds,
  onUnitChange,
  onCountInputChange,
  onCountChange,
  onCivChange,
  onAttackerAgeChange,
  onTechsChange,
  onFieldTouch,
}: SiegeAttackerPanelProps) {
  const canDecrement = canStepQuantity(countInputValue, -1, SIEGE_COUNT_BOUNDS);
  const canIncrement = canStepQuantity(countInputValue, 1, SIEGE_COUNT_BOUNDS);
  const allTechsSelected = attackerTechs.length > 0 && config.techs.length === attackerTechs.length;
  const minAttackerAge = defaultSiegeAttackerAge(unit);
  const attackerAgeNote = siegeAttackerAgeNote(unit, config.aage);
  const costTechNote = siegeCostTechNote(unit, attackerTechs);
  const siegeOptions: UnitOptionItem[] = SIEGE_UNIT_IDS.flatMap((id) => {
    const item = unitById[id];
    if (!item) return [];
    const site = cleanBuildingName(item.bz);
    return [
      {
        value: String(id),
        unitId: id,
        zh: item.zh,
        en: item.en,
        pic: item.pic,
        tier: unitTierOf(id, fam),
        triggerMeta: site || undefined,
        optionMeta: site ? `${item.en} · ${site}` : item.en,
      },
    ];
  });

  return (
    <section className="siege-panel ds-panel" aria-labelledby="siege-attacker-title">
      <div className="siege-panel-head">
        <span className="siege-step-num num" aria-hidden="true">
          01
        </span>
        <h2 id="siege-attacker-title">攻城部队</h2>
      </div>
      <div className="siege-field-grid">
        <div className="siege-field">
          <label htmlFor="siege-unit">攻城单位</label>
          <UnitOptionPicker
            id="siege-unit"
            label="攻城单位"
            value={String(config.unit)}
            options={siegeOptions}
            searchable={false}
            onChange={(nextVal) => {
              onFieldTouch?.('siege-unit');
              onUnitChange(Number(nextVal));
            }}
          />
        </div>
        <div className="siege-field">
          <label htmlFor="siege-civ">攻方文明</label>
          <CivPicker
            id="siege-civ"
            label="攻方文明"
            value={config.civ}
            compactTrigger
            none="不限文明（无文明加成）"
            onChange={(nextCiv) => {
              onFieldTouch?.('siege-civ');
              onCivChange(nextCiv);
            }}
          />
          <p className="siege-note siege-civ-note">{civNote}</p>
        </div>
      </div>

      <div className="siege-field">
        <label htmlFor="siege-count">数量</label>
        <div className="siege-quantity">
          <div className={isCountInvalid ? 'siege-stepper is-invalid' : 'siege-stepper'} data-testid="siege-stepper">
            <button
              type="button"
              className="siege-step-btn"
              aria-label={`减少一${counter}`}
              disabled={!canDecrement}
              onClick={() => {
                onFieldTouch?.('siege-count');
                onCountChange(Number(stepQuantity(countInputValue, -1, SIEGE_COUNT_BOUNDS)));
              }}
            >
              <Icon name="minus" />
            </button>
            <input
              id="siege-count"
              className="num siege-step-input"
              type="text"
              inputMode="numeric"
              value={countInputValue}
              aria-invalid={isCountInvalid ? true : undefined}
              aria-describedby={isCountInvalid ? 'siege-count-error' : undefined}
              onFocus={() => onFieldTouch?.('siege-count')}
              onChange={(e) => {
                onFieldTouch?.('siege-count');
                onCountInputChange(e.target.value);
              }}
            />
            <button
              type="button"
              className="siege-step-btn"
              aria-label={`增加一${counter}`}
              disabled={!canIncrement}
              onClick={() => {
                onFieldTouch?.('siege-count');
                onCountChange(Number(stepQuantity(countInputValue, 1, SIEGE_COUNT_BOUNDS)));
              }}
            >
              <Icon name="plus" />
            </button>
          </div>
          <div className="siege-chips" role="group" aria-label="常用数量">
            {[1, 4, 6].map((n) => (
              <button
                type="button"
                className="num"
                key={n}
                aria-pressed={!isCountInvalid && config.n === n}
                onClick={() => {
                  onFieldTouch?.('siege-count');
                  onCountChange(n);
                }}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
        {isCountInvalid && (
          <p id="siege-count-error" className="siege-field-error ds-row">
            <Icon name="triangle-alert" />
            <span>
              数量须为 <span className="num nw">1–{SIEGE_MAX_COUNT}</span> 的整数。
            </span>
          </p>
        )}
      </div>

      <fieldset className="siege-field siege-age" data-testid="siege-attacker-age">
        <legend>攻方时代</legend>
        {minAttackerAge < 4 ? (
          <AgePicker
            variant="inline"
            inlineStyle="grid"
            className="siege-age-grid is-cols-2"
            label="攻方时代"
            value={String(config.aage)}
            options={buildAgeOptions([3, 4], { short: true })}
            onChange={(v) => {
              onFieldTouch?.('siege-attacker-age');
              onAttackerAgeChange(Number(v) as 3 | 4);
            }}
          />
        ) : (
          <div>
            <span className="siege-age-lock ds-surface-2 ds-row-sm" data-testid="siege-attacker-age-lock">
              <Icon name="crown" />
              <span>仅限帝王时代</span>
            </span>
          </div>
        )}
        <p className="siege-note siege-age-note" data-testid="siege-attacker-age-note">
          {attackerAgeNote}
        </p>
      </fieldset>

      <fieldset className="siege-field siege-techs" data-testid="siege-attacker-techs">
        <legend>攻方攻城科技</legend>
        {attackerTechs.length > 0 ? (
          <>
            <div className="siege-techs-bar ds-row-wrap">
              <button
                type="button"
                disabled={allTechsSelected}
                onClick={() => {
                  onFieldTouch?.('siege-attacker-techs');
                  onTechsChange(attackerTechs.map((t) => t.id));
                }}
              >
                攻方满科技
              </button>
              <button
                type="button"
                disabled={config.techs.length === 0}
                onClick={() => {
                  onFieldTouch?.('siege-attacker-techs');
                  onTechsChange([]);
                }}
              >
                清空
              </button>
              <span className="siege-techs-count nw">
                已选{' '}
                <span className="num nw">
                  {config.techs.length}/{attackerTechs.length}
                </span>
              </span>
            </div>
            <div className="siege-toggles">
              {attackerTechs.map((t) => {
                const checked = config.techs.includes(t.id);
                const costOnly = isSiegeCostOnlyTech(unit, t);
                return (
                  <label className={checked ? 'siege-check siege-check-active ds-surface ds-row' : 'siege-check ds-surface ds-row'} key={t.id}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onFocus={() => onFieldTouch?.('siege-attacker-techs')}
                      onChange={() => {
                        onFieldTouch?.('siege-attacker-techs');
                        onTechsChange(toggleSiegeTech(t.id, config.techs, attackerTechs, techById));
                      }}
                    />
                    <span>{t.zh}</span>
                    {t.type === 'UniqueTech' && <span className="siege-tech-tag nw">独科</span>}
                    {costOnly && <span className="siege-tech-tag siege-tech-tag-cost nw">造价</span>}
                  </label>
                );
              })}
            </div>
            {costTechNote && (
              <p className="siege-note siege-techs-hint" data-testid="siege-cost-tech-note">
                {costTechNote}
              </p>
            )}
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
