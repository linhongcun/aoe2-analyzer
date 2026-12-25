import { Link } from 'react-router-dom';
import { entityCivLink } from '../../../domain/civRoute';
import { baseUnit, isElite, type Families, type FamilyEntry } from '../../../domain/family';
import { AGE_ZH } from '../../../domain/ratings';
import type { SimPresetState } from '../../../domain/simPresetState';
import { DEFAULT_SIM_AGE, type SimWorkbenchState } from '../../../domain/simWorkbench';
import { FORM_KIND_META } from '../../../domain/unitForm';
import { AgePicker, buildAgeOptions, type AgeNum } from '../../../shared/ui/AgePicker';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';
import { radioKeyboard } from '../../../shared/ui/radioKeyboard';
import { UnitPicker } from '../../../shared/ui/UnitPicker';

export interface SimConfigCardProps {
  state: SimWorkbenchState;
  presetState: SimPresetState | null;
  unitList: readonly FamilyEntry[];
  fam: Families;
  onSelectUnit: (unitId: number) => void;
  onSwitchTier: (tier: 'base' | 'elite') => void;
  onSwitchForm: (form: 'main' | 'sub') => void;
  onSelectCiv: (civ: string) => void;
  onSelectAge: (age: number) => void;
  onApplyPreset: (scope: 'all' | 'clear' | number, triggerEl?: HTMLElement | null) => void;
  onSelectCmp: (cmp: string) => void;
  onBeforeDetailLink?: (el: HTMLElement | null) => void;
}

function SimRadioSeg({
  className,
  label,
  ariaLabel,
  secondActive,
  firstLabel,
  secondLabel,
  onFirst,
  onSecond,
}: {
  className: string;
  label: string;
  ariaLabel: string;
  secondActive: boolean;
  firstLabel: string;
  secondLabel: string;
  onFirst: () => void;
  onSecond: () => void;
}) {
  return (
    <div className={`simw-field ${className}`}>
      <span className="simw-label simw-label-sr-mobile">{label}</span>
      <div className="simw-seg" role="radiogroup" aria-label={ariaLabel} onKeyDown={radioKeyboard}>
        <button type="button" role="radio" aria-checked={!secondActive} tabIndex={!secondActive ? 0 : -1} onClick={onFirst}>{firstLabel}</button>
        <button type="button" role="radio" aria-checked={secondActive} tabIndex={secondActive ? 0 : -1} onClick={onSecond}>{secondLabel}</button>
      </div>
    </div>
  );
}

export function SimConfigCard({
  state,
  presetState,
  unitList,
  fam,
  onSelectUnit,
  onSwitchTier,
  onSwitchForm,
  onSelectCiv,
  onSelectAge,
  onApplyPreset,
  onSelectCmp,
  onBeforeDetailLink,
}: SimConfigCardProps) {
  const stepHead = (
    <div className="simw-step-head">
      <span className="simw-step-num num" aria-hidden="true">1</span>
      <h2 id="simw-step1-title" className="simw-step-title">模拟对象</h2>
    </div>
  );
  if (state.mode === 'not-found' || state.mode === 'invalid-data') {
    const isNotFound = state.mode === 'not-found';
    return (
      <section className="simw-config is-minimal ds-panel" aria-labelledby="simw-step1-title" data-t="simw-config">
        {stepHead}
        <div className="simw-config-row1">
          <div className="simw-field simw-field-unit">
            <label className="simw-label simw-label-sr-mobile" htmlFor="simunit">
              单位
            </label>
            <UnitPicker
              id="simunit" label="单位" list={unitList} value={isNotFound ? undefined : state.resolved.owner}
              invalid unavailableText={isNotFound ? '未知单位' : undefined} rawValue={isNotFound ? state.rawUnit : state.resolved.unit.id}
              onChange={(u) => onSelectUnit(u.id)}
            />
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
  const cmpAllowed = owner.civs.filter((en) => en !== state.civ);
  const hasCmpCandidates = cmpAllowed.length > 0;
  const detailHref = entityCivLink('unit', activeUnit.id, state.civ);
  const ageOptions = [1, 2, 3, 4].filter((a) => a >= minAge);
  const presetAges = [2, 3].filter((a) => a >= minAge);
  const activePreset = !isUntrainable && presetState ? presetState.activePreset : null;
  const statusKind = isUntrainable ? 'untrainable' : (presetState?.kind ?? 'empty');
  const statusId = 'simw-preset-status';

  return (
    <section className="simw-config ds-panel" aria-labelledby="simw-step1-title" data-t="simw-config">
      {stepHead}

      <div className="simw-config-row1">
        <div className="simw-field simw-field-unit">
          <label className="simw-label simw-label-sr-mobile" htmlFor="simunit">
            单位
          </label>
          <UnitPicker id="simunit" label="单位" list={unitList} value={owner} civ={state.civ} onChange={(u) => onSelectUnit(u.id)} />
          <Link className="simw-detail-btn" to={detailHref} aria-label={`查看${activeUnit.zh}详情`} onClick={(e) => onBeforeDetailLink?.(e.currentTarget)}>
            <Icon name="book-open" />
            <span>详情</span>
          </Link>
        </div>

        <div className="simw-field simw-field-civ">
          <label className="simw-label simw-label-sr-mobile" htmlFor="simciv">
            文明
          </label>
          <CivPicker
            id="simciv"
            label="文明"
            value={state.civ}
            allowed={owner.civs}
            allowUnavailable
            scope={{ kind: 'unit', name: owner.zh }}
            invalid={isUntrainable}
            compactTrigger
            fixedPopover
            onChange={onSelectCiv}
          />
        </div>

        <div className="simw-field simw-field-age">
          <label className="simw-label simw-label-sr-mobile" htmlFor="simage">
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

      {(hasElite || formMeta) && (
        <div className="simw-toggles-row">
          {hasElite && (
            <SimRadioSeg
              className="simw-field-tier" label="档位" ariaLabel="普通或精锐" secondActive={eliteActive}
              firstLabel="普通" secondLabel="精锐" onFirst={() => onSwitchTier('base')} onSecond={() => onSwitchTier('elite')}
            />
          )}
          {formMeta && (
            <SimRadioSeg
              className="simw-field-form" label="形态" ariaLabel="单位形态" secondActive={resolved.isSubform}
              firstLabel={formMeta.mainLabel} secondLabel={formMeta.subLabel} onFirst={() => onSwitchForm('main')} onSecond={() => onSwitchForm('sub')}
            />
          )}
        </div>
      )}

      <div className="simw-preset-row">
        <span className="simw-label simw-label-sr-mobile simw-preset-label">一键预设</span>
        <div className="simw-presets" role="group" aria-label="一键预设" aria-describedby={statusId}>
          {presetAges.map((a) => (
            <button
              key={a}
              type="button"
              aria-pressed={activePreset === a && !isUntrainable}
              disabled={isUntrainable}
              onClick={(e) => onApplyPreset(a, e.currentTarget)}
            >
              {AGE_ZH[a]!.slice(0, 2)}预设
            </button>
          ))}
          <button
            type="button"
            aria-pressed={activePreset === 4 && !isUntrainable}
            disabled={isUntrainable}
            onClick={(e) => onApplyPreset('all', e.currentTarget)}
          >
            帝王满科技
          </button>
          <button type="button" disabled={isUntrainable} onClick={(e) => onApplyPreset('clear', e.currentTarget)}>
            清空
          </button>
          <div id={statusId} className="simw-preset-status" data-t="simw-preset-status" data-state={statusKind}>
            <span className="simw-preset-k">当前配置</span>
            <span className="simw-preset-v">
              {statusKind === 'custom' && presetState ? (
                <>
                  自选 <span className="num nw">{presetState.selectedCount} 项</span>
                </>
              ) : (
                presetState?.label ?? '未选科技'
              )}
            </span>
          </div>
        </div>
      </div>

      <div className="simw-cmp-row">
        <div className="simw-field-cmp">
          {state.mode === 'ready' && !hasCmpCandidates ? (
            <span className="simw-label simw-label-keep">对照</span>
          ) : (
            <label className="simw-label simw-label-keep" htmlFor="simcmp">
              对照
            </label>
          )}
          {state.mode === 'ready' && !hasCmpCandidates ? (
            <span className="simw-cmp-empty" data-t="simw-cmp-empty">
              没有其他文明可训练此单位
            </span>
          ) : (
            <CivPicker
              id="simcmp"
              label="对照文明"
              value={cmpValue}
              allowed={cmpAllowed}
              scope={{ kind: 'unit', name: owner.zh }}
              excludeCiv={state.civ}
              none="不对比"
              suffix="满科技"
              compactTrigger
              fixedPopover
              disabled={isUntrainable}
              onChange={onSelectCmp}
            />
          )}
        </div>
        <Link className="simw-all-units" to="/units" onClick={(e) => onBeforeDetailLink?.(e.currentTarget)}>
          <span>单位百科</span>
          <Icon name="chevron-right" />
        </Link>
      </div>
    </section>
  );
}
