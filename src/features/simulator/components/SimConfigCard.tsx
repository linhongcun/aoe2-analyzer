/** 科技模拟器工作台顶部配置卡「模拟对象」（Issue 1912）。 */
import { Link } from 'react-router-dom';
import { entityCivLink } from '../../../domain/civRoute';
import { baseUnit, isElite, type Families, type FamilyEntry } from '../../../domain/family';
import { AGE_ZH } from '../../../domain/ratings';
import { DEFAULT_SIM_AGE, type SimWorkbenchState } from '../../../domain/simWorkbench';
import { FORM_KIND_META } from '../../../domain/unitForm';
import { AgePicker, buildAgeOptions, type AgeNum } from '../../../shared/ui/AgePicker';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';
import { radioKeyboard } from '../../../shared/ui/radioKeyboard';
import { UnitPicker } from '../../../shared/ui/UnitPicker';

export interface SimConfigCardProps {
  state: SimWorkbenchState;
  unitList: readonly FamilyEntry[];
  fam: Families;
  onSelectUnit: (unitId: number) => void;
  onSwitchTier: (tier: 'base' | 'elite') => void;
  onSwitchForm: (form: 'main' | 'sub') => void;
  onSelectCiv: (civ: string) => void;
  onSelectAge: (age: number) => void;
  onApplyPreset: (scope: 'all' | 'clear' | number) => void;
  onSelectCmp: (cmp: string) => void;
}

export function SimConfigCard({
  state,
  unitList,
  fam,
  onSelectUnit,
  onSwitchTier,
  onSwitchForm,
  onSelectCiv,
  onSelectAge,
  onApplyPreset,
  onSelectCmp,
}: SimConfigCardProps) {
  if (state.mode === 'not-found' || state.mode === 'invalid-data') {
    const isNotFound = state.mode === 'not-found';
    return (
      <section className="simw-config is-minimal ds-panel ds-stack-md" aria-label="模拟对象" data-t="simw-config">
        <div className="simw-config-row1 ds-wrap">
          <div className="simw-field simw-field-unit ds-stack-md">
            <span className="simw-label simw-label-sr-mobile ds-muted-sm">单位</span>
            <div className="simw-unit-wrap ds-row">
              <UnitPicker
                id="simunit"
                label="单位"
                list={unitList}
                value={isNotFound ? undefined : state.resolved.owner}
                invalid
                unavailableText={isNotFound ? '未知单位' : undefined}
                rawValue={isNotFound ? state.rawUnit : state.resolved.unit.id}
                onChange={(u) => onSelectUnit(u.id)}
              />
            </div>
          </div>
        </div>
      </section>
    );
  }

  const isUntrainable = state.mode === 'untrainable';
  const { resolved } = state;
  const owner = resolved.owner;
  const activeUnit = resolved.unit;
  const base = baseUnit(owner, fam);
  const hasElite = Boolean(fam.eliteOf[base.id]);
  const eliteActive = isElite(owner, fam);
  const form = owner.form;
  const formMeta = form ? FORM_KIND_META[form.kind] : null;
  const minAge = state.mode === 'ready' ? state.minAge : activeUnit.age;
  const ageValue = state.mode === 'ready' ? state.age : DEFAULT_SIM_AGE;
  const cmpValue = state.mode === 'ready' ? state.cmp : '';
  const detailHref = entityCivLink('unit', activeUnit.id, state.civ);
  const ageOptions = [1, 2, 3, 4].filter((a) => a >= minAge);
  const presetAges = [2, 3, 4].filter((a) => a >= minAge);

  return (
    <section className="simw-config ds-panel ds-stack-md" aria-label="模拟对象" data-t="simw-config">
      <div className="simw-config-row1 ds-wrap">
        <div className="simw-field simw-field-unit ds-stack-md">
          <span className="simw-label simw-label-sr-mobile ds-muted-sm">单位</span>
          <div className="simw-unit-wrap ds-row">
            <UnitPicker id="simunit" label="单位" list={unitList} value={owner} civ={state.civ} onChange={(u) => onSelectUnit(u.id)} />
            <Link className="simw-detail-btn" to={detailHref} aria-label={`查看${activeUnit.zh}详情`}>
              <Icon name="book-open" />
              <span>详情</span>
            </Link>
          </div>
        </div>

        {(hasElite || formMeta) && (
          <div className="simw-toggles-row">
            {hasElite && (
              <div className="simw-field simw-field-tier ds-stack-md">
                <span className="simw-label simw-label-sr-mobile ds-muted-sm">档位</span>
                <div className="simw-seg ds-surface" role="radiogroup" aria-label="普通或精锐" onKeyDown={radioKeyboard}>
                  <button type="button" role="radio" aria-checked={!eliteActive} tabIndex={!eliteActive ? 0 : -1} onClick={() => onSwitchTier('base')}>
                    普通
                  </button>
                  <button type="button" role="radio" aria-checked={eliteActive} tabIndex={eliteActive ? 0 : -1} onClick={() => onSwitchTier('elite')}>
                    精锐
                  </button>
                </div>
              </div>
            )}

            {formMeta && (
              <div className="simw-field simw-field-form ds-stack-md">
                <span className="simw-label simw-label-sr-mobile ds-muted-sm">形态</span>
                <div className="simw-seg ds-surface" role="radiogroup" aria-label="单位形态" onKeyDown={radioKeyboard}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={!resolved.isSubform}
                    tabIndex={!resolved.isSubform ? 0 : -1}
                    onClick={() => onSwitchForm('main')}
                  >
                    {formMeta.mainLabel}
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={resolved.isSubform}
                    tabIndex={resolved.isSubform ? 0 : -1}
                    onClick={() => onSwitchForm('sub')}
                  >
                    {formMeta.subLabel}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        <div className="simw-field simw-field-civ ds-stack-md">
          <span className="simw-label simw-label-sr-mobile ds-muted-sm">文明</span>
          <CivPicker
            id="simciv"
            label="文明"
            value={state.civ}
            allowed={owner.civs}
            allowUnavailable
            scope={{ kind: 'unit', name: owner.zh }}
            invalid={isUntrainable}
            compactTrigger
            onChange={onSelectCiv}
          />
        </div>

        <div className="simw-field simw-field-age ds-stack-md">
          <label className="simw-label simw-label-sr-mobile ds-muted-sm" htmlFor="simage">
            时代
          </label>
          <AgePicker
            variant="popover"
            id="simage"
            label="时代"
            widthMode="auto"
            value={String(ageValue)}
            options={buildAgeOptions(ageOptions as AgeNum[])}
            disabled={isUntrainable}
            onChange={(v) => onSelectAge(Number(v))}
          />
        </div>
      </div>

      <div className="simw-config-row2 ds-row-wrap-between">
        <div className="simw-preset-group ds-row-wrap">
          <span className="simw-label simw-label-sr-mobile ds-muted-sm">一键预设</span>
          <div className="simw-presets ds-row-wrap" role="group" aria-label="一键预设">
            <button type="button" disabled={isUntrainable} onClick={() => onApplyPreset('all')}>
              满科技
            </button>
            <button type="button" disabled={isUntrainable} onClick={() => onApplyPreset('clear')}>
              清空
            </button>
            {presetAges.map((a) => (
              <button key={a} type="button" disabled={isUntrainable} onClick={() => onApplyPreset(a)}>
                {AGE_ZH[a]!.slice(0, 2)}预设
              </button>
            ))}
          </div>
        </div>

        <div className="simw-row2-right ds-row-wrap">
          <div className="simw-field-cmp ds-row">
            <span className="simw-label simw-label-keep ds-muted-sm">对照</span>
            <CivPicker
              id="simcmp"
              label="对照文明"
              value={cmpValue}
              allowed={owner.civs.filter((en) => en !== state.civ)}
              scope={{ kind: 'unit', name: owner.zh }}
              excludeCiv={state.civ}
              none="不对比"
              suffix="满科技"
              compactTrigger
              disabled={isUntrainable}
              onChange={onSelectCmp}
            />
          </div>
          <Link className="simw-all-units" to="/units">
            <span>浏览全部单位</span>
            <Icon name="chevron-right" />
          </Link>
        </div>
      </div>
    </section>
  );
}
