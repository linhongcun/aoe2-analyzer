/**
 * issue 2628：混编冲车行内嵌乘员配置控件（使用站内 UnitPicker，零原生 <select>）。
 */
import type { ReactNode } from 'react';
import { civByEn, type Core } from '../../../data';
import { isDuelExcludedUnit } from '../../../domain/duelBudget';
import {
  canGarrisonInRam,
  classifyRamOccupant,
  doesRamOccupantBoost,
  isRamUnitId,
  RAM_GARRISON_CAPACITY,
  RAM_INFANTRY_BUILDING_ATK_PER_UNIT,
  RAM_INFANTRY_SPEED_PER_UNIT,
} from '../../../domain/ramGarrison';
import type { MixedRamGarrisonInput, MixedSideInput } from '../../../domain/mixedDuelParams';
import type { SimContext } from '../../../domain/simulator';
import type { Unit } from '../../../domain/types';
import { unitAvailable } from '../../../domain/unitAvailability';
import { projectSubformUnit, resolveUnitOrForm } from '../../../domain/unitForm';
import { UnitPicker } from '../../../shared/ui/UnitPicker';
import { getMixedHeroTrainLimit, isHeroExhaustedElsewhere, remainingMixedHeroQuota } from '../logic/mixedHeroPolicy';
import { NumericStepper } from './DuelSharedParts';

const GROUP_LABEL = {
  infantry: '步兵 · 加速增伤',
  archer: '步弓 · 仅庇护',
  gunpowder: '火药 · 仅庇护',
  villager: '村民 · 仅庇护',
} as const;

interface MixedRamGarrisonControlProps {
  side: 'a' | 'b';
  rowIndex: number;
  ramUnit: Unit | undefined;
  ramQtyRaw: string;
  garrison: MixedRamGarrisonInput | undefined;
  input: MixedSideInput;
  core: Core;
  ctx?: SimContext;
  age: number;
  units: { u: Unit }[];
  formatUnitLabel: (unit: Unit) => string;
  entityLine: string;
  garErrors: readonly string[];
  onChangeGarrison: (next: MixedRamGarrisonInput | undefined) => void;
}

export function MixedRamGarrisonControl({
  side,
  rowIndex,
  ramUnit,
  ramQtyRaw,
  garrison,
  input,
  core,
  ctx,
  age,
  units,
  formatUnitLabel,
  entityLine,
  garErrors,
  onChangeGarrison,
}: MixedRamGarrisonControlProps): ReactNode {
  const prefix = `mix-${side}`;
  const isRam = Boolean(ramUnit && isRamUnitId(ramUnit.id));
  if (!isRam && !garrison) return null;

  const civValid = Boolean(civByEn(input.civ) && ctx?.trees.t[input.civ]);
  const isAvail = (ownerId: number, ownerCivs: readonly string[]) => {
    if (!civValid || !ctx) return true;
    return ownerCivs.includes(input.civ) && unitAvailable({ core, trees: ctx.trees }, input.civ, ownerId, age);
  };
  const eligibleUnits: { u: Unit }[] = [];
  const seenIds = new Set<number>();
  for (const { u } of units) {
    if (!isDuelExcludedUnit(u.id) && isAvail(u.id, u.civs)) {
      if (canGarrisonInRam(u) && !seenIds.has(u.id)) {
        seenIds.add(u.id);
        eligibleUnits.push({ u });
      }
      if (u.form && !seenIds.has(u.form.id)) {
        const sub = projectSubformUnit(u, u.form);
        if (canGarrisonInRam(sub) && !isDuelExcludedUnit(sub.id)) {
          seenIds.add(sub.id);
          eligibleUnits.push({ u: sub });
        }
      }
    }
  }

  const occUnit = garrison && /^[1-9]\d*$/.test(garrison.uid) ? resolveUnitOrForm(core.units, core.unitById, Number(garrison.uid))?.unit : undefined;
  const occHeroLim = getMixedHeroTrainLimit(occUnit);
  const ramQty = /^[1-9]\d*$/.test(ramQtyRaw) ? Number(ramQtyRaw) : 0;
  const effRamQty = Math.max(1, ramQty);
  const eligibleFiltered: { u: Unit }[] = [];
  let hiddenHeroName = '';
  for (const entry of eligibleUnits) {
    const hLim = getMixedHeroTrainLimit(entry.u);
    if (hLim !== null && entry.u.id !== occUnit?.id) {
      if (ramQty >= 2) { if (!hiddenHeroName) hiddenHeroName = entry.u.zh; continue; }
      if (isHeroExhaustedElsewhere(core, input, entry.u, { kind: 'ram', rowIndex })) continue;
    }
    eligibleFiltered.push(entry);
  }
  const remQuota = occHeroLim !== null ? remainingMixedHeroQuota(core, input, occUnit, { kind: 'ram', rowIndex }) : null;
  const maxPerRam = occHeroLim !== null && remQuota !== null ? Math.max(0, Math.floor(remQuota / effRamQty)) : RAM_GARRISON_CAPACITY;
  const occGroup = occUnit ? classifyRamOccupant(occUnit) : null;
  const boosts = Boolean(occUnit && doesRamOccupantBoost(occUnit));
  const perRam = garrison && /^[1-6]$/.test(garrison.qty) ? Number(garrison.qty) : 0;
  const totalOcc = ramQty * perRam;
  const hasError = garErrors.length > 0;

  return (
    <div className={hasError ? 'mix-ram-gar is-invalid' : 'mix-ram-gar'} data-testid={`${prefix}-ram-gar-${rowIndex}`}>
      <div className="mix-ram-gar-grid">
        <div className="mix-ram-gar-picker">
          <label htmlFor={`${prefix}-gar-uid-${rowIndex}`}>每台冲车的乘员</label>
          <UnitPicker
            id={`${prefix}-gar-uid-${rowIndex}`}
            label={`${side.toUpperCase()} 方第 ${rowIndex + 1} 行每台冲车的乘员`}
            value={occUnit}
            civ={input.civ}
            list={eligibleFiltered}
            formatLabel={formatUnitLabel}
            optionBadge={(item) => {
              const g = classifyRamOccupant(item);
              return g ? GROUP_LABEL[g] : null;
            }}
            invalid={hasError}
            describedBy={hasError ? `${prefix}-gar-err-${rowIndex}` : `${prefix}-gar-note-${rowIndex}`}
            onChange={(nextUnit) => {
              const nextLim = getMixedHeroTrainLimit(nextUnit);
              const keepQty = nextLim !== null
                ? String(Math.min(nextLim, Math.max(1, Number(garrison?.qty) || 1)))
                : garrison && /^[1-6]$/.test(garrison.qty) ? garrison.qty : '1';
              onChangeGarrison({ uid: String(nextUnit.id), qty: keepQty });
            }}
          />
        </div>
        <div className="mix-ram-gar-qty">
          <label htmlFor={`${prefix}-gar-qty-${rowIndex}`}>
            {occUnit && occHeroLim !== null ? <>每台人数（{occUnit.zh}限 <span className="num nw">{occHeroLim} 名</span>）</> : <>每台人数（上限 <span className="num nw">{RAM_GARRISON_CAPACITY} 名</span>）</>}
          </label>
          <NumericStepper
            wrapClass="mix-qty-stepper"
            inputId={`${prefix}-gar-qty-${rowIndex}`}
            inputClass="num"
            value={garrison ? garrison.qty : '0'}
            min={garrison ? 1 : 0}
            max={occHeroLim !== null ? Math.max(1, maxPerRam) : RAM_GARRISON_CAPACITY}
            decLabel={`减少${side.toUpperCase()} 方第 ${rowIndex + 1} 行每台人数`}
            incLabel={`增加${side.toUpperCase()} 方第 ${rowIndex + 1} 行每台人数`}
            inputAriaLabel={`${side.toUpperCase()} 方第 ${rowIndex + 1} 行每台冲车人数`}
            invalid={hasError}
            disabled={!garrison}
            describedBy={hasError ? `${prefix}-gar-err-${rowIndex}` : `${prefix}-gar-note-${rowIndex}`}
            onChange={(qty) => {
              if (garrison) onChangeGarrison({ uid: garrison.uid, qty });
            }}
          />
        </div>
        {garrison && (
          <button
            type="button"
            className="mix-ram-gar-clear"
            data-testid={`${prefix}-gar-clear-${rowIndex}`}
            onClick={() => onChangeGarrison(undefined)}
          >
            {isRam ? '空车' : '清除乘员'}
          </button>
        )}
      </div>

      {hasError ? (
        <p id={`${prefix}-gar-err-${rowIndex}`} className="mix-field-error" data-testid={`${prefix}-gar-err-${rowIndex}`}>
          {garErrors.join('；')}
        </p>
      ) : (
        <p id={`${prefix}-gar-note-${rowIndex}`} className="note mix-ram-gar-note">
          {!garrison ? (
            '步兵可加速并提高对建筑攻击。步弓手、徒步火药兵和村民仅受庇护。'
          ) : occUnit && occGroup && perRam > 0 ? (
            <>
              <span className="num nw">{ramQty} 台共 {totalOcc} 名</span>
              {occUnit.zh}（{GROUP_LABEL[occGroup]}）
              {boosts ? (
                <>
                  ，移速 <span className="num nw">+{(perRam * RAM_INFANTRY_SPEED_PER_UNIT).toFixed(2)} 格/秒</span>、对所有建筑攻击{' '}
                  <span className="num nw">+{perRam * RAM_INFANTRY_BUILDING_ATK_PER_UNIT}</span>。
                </>
              ) : (
                '，仅受庇护，车速与攻击不变。'
              )}{' '}
              车内乘员不参战。车毁后满血弹出，继承本方科技与单位特性。
            </>
          ) : (
            '请选择有效乘员与 1–6 名人数。'
          )}
        </p>
      )}
      {hiddenHeroName && !hasError && (
        <p className="note mix-ram-gar-note">多台冲车不能选{hiddenHeroName}，请减至 <span className="num nw">1 台</span>。</p>
      )}
      <p className="note mix-ram-gar-entities" data-testid={`${prefix}-gar-entities-${rowIndex}`}>{entityLine}</p>
    </div>
  );
}
