/**
 * 导出预览确认层：单方案 B 侧同龄标杆对手与自由配置卡（issue 1959）。
 * 100% 复用 CivPicker 与 UnitOptionPicker（零原生 <select>），显式展开军科 ID 绝不传 'c'/'f'。
 */
import { useMemo } from 'react';
import { civByEn, type Core } from '../../../data';
import { getBenchmarkOpponentsForAge, listOpponentCombatUnits } from '../../../domain/sandboxDuelBenchmarks';
import type { BenchmarkOpponentPreset, SandboxDuelAge, SandboxDuelSidePlan } from '../../../domain/sandboxDuelTypes';
import type { SimContext } from '../../../domain/simulator';
import type { Trees } from '../../../domain/types';
import { unitOptionLabel } from '../../../domain/unitOptionLabel';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';
import { UnitOptionPicker, type UnitOptionItem } from '../../../shared/ui/UnitOptionPicker';
import { SandboxDuelSideHead, SandboxDuelTechsBox } from './SandboxDuelSideCard';

export interface OpponentDraftState {
  readonly presetId: string | null;
  readonly civ: string;
  readonly age: SandboxDuelAge;
  readonly unitId: number;
  readonly qtyDraft: string;
  readonly withStandardTechs: boolean;
}

export interface SandboxDuelOpponentCardProps {
  readonly core: Core;
  readonly trees: Trees;
  readonly simCtx: SimContext;
  readonly opponent: OpponentDraftState;
  readonly plan: SandboxDuelSidePlan;
  readonly onSelectPreset: (preset: BenchmarkOpponentPreset) => void;
  readonly onCivChange: (civ: string) => void;
  readonly onUnitChange: (unitId: number) => void;
  readonly onQtyChange: (raw: string) => void;
  readonly onToggleTechs: (withStandard: boolean) => void;
}

export function SandboxDuelOpponentCard({
  core, trees, simCtx, opponent, plan, onSelectPreset, onCivChange, onUnitChange, onQtyChange, onToggleTechs,
}: SandboxDuelOpponentCardProps) {
  const presets = useMemo(() => getBenchmarkOpponentsForAge(opponent.age, { core, trees, simCtx }), [opponent.age, core, trees, simCtx]);
  const combatUnits = useMemo(() => listOpponentCombatUnits(core, trees, opponent.civ, opponent.age), [core, trees, opponent.civ, opponent.age]);
  const unitOptions = useMemo<UnitOptionItem[]>(
    () =>
      combatUnits.map((u) => ({
        value: String(u.id), unitId: u.id, zh: unitOptionLabel(core.buildingById, u, combatUnits),
        en: u.en, pic: u.pic, optionMeta: `${u.en} · ${u.rng > 1 ? '远程' : '近战'}`, py: u.py, pyi: u.pyi,
      })),
    [combatUnits, core.buildingById],
  );

  const qtyError = plan.qtyErrors[opponent.unitId];
  const parsedNum = /^[1-9]\d*$/.test(opponent.qtyDraft.trim()) ? Number(opponent.qtyDraft.trim()) : null;
  const stepQty = (delta: number) => onQtyChange(String(Math.max(1, Math.min(200, (parsedNum ?? 1) + delta))));

  return (
    <section className="sde-side-card sde-side-b" aria-labelledby="sde-side-title-b" data-testid="sde-side-b">
      <SandboxDuelSideHead side="b" headingTag="方案 B" label="同龄标杆对手" civObj={civByEn(opponent.civ)} civZh={plan.civZh} age={opponent.age} />
      <p className="sde-opp-sub ds-text2-xs">同龄标杆对手（常规参照对手，可自由替换）</p>

      <div className="sde-opp-presets ds-grid-3" role="group" aria-label="同龄标杆对手快捷预设">
        {presets.map((preset) => {
          const active =
            opponent.presetId === preset.id && opponent.civ === preset.civ &&
            opponent.unitId === preset.unitId && opponent.qtyDraft.trim() === String(preset.qty);
          return (
            <button
              key={preset.id} type="button" className={`ds-subcard sde-opp-preset-btn${active ? ' is-on' : ''}`}
              aria-pressed={active} data-opponent-preset={preset.id} onClick={() => onSelectPreset(preset)}
            >
              <span className="sde-opp-preset-main"><span className="num nw">{preset.qty}</span> {core.unitById[preset.unitId]?.zh ?? `单位 ${preset.unitId}`}</span>
              <span className="sde-opp-preset-civ ds-text2-xs">{civByEn(preset.civ)?.zh ?? preset.civ}</span>
            </button>
          );
        })}
      </div>

      <div className="sde-opp-form ds-grid-sm">
        <div className="sde-opp-field">
          <span className="sde-field-lbl">对手文明</span>
          <CivPicker id="sde-opp-civ" value={opponent.civ} onChange={onCivChange} label="B 方对手文明" compactTrigger />
        </div>
        <div className="sde-opp-field">
          <span className="sde-field-lbl">对手兵种（仅限可战单位）</span>
          <UnitOptionPicker id="sde-opp-unit" value={String(opponent.unitId)} options={unitOptions} onChange={(val) => onUnitChange(Number(val))} label="B 方对手兵种" />
        </div>
        <div className="sde-opp-field">
          <label htmlFor="sde-opp-qty" className="sde-field-lbl">对手数量（<span className="num nw">1–200</span>）</label>
          <div className="sde-stepper ds-row-sm">
            <button type="button" className="sde-step-btn ds-surface ds-center" aria-label="减少对手数量" disabled={parsedNum !== null && parsedNum <= 1} onClick={() => stepQty(-1)}>
              <Icon name="minus" />
            </button>
            <input
              id="sde-opp-qty" type="text" inputMode="numeric" className={`sde-qty-input num${qtyError ? ' is-invalid' : ''}`}
              value={opponent.qtyDraft} aria-invalid={qtyError ? true : undefined} aria-describedby={qtyError ? 'sde-opp-qty-err' : undefined}
              onChange={(e) => onQtyChange(e.currentTarget.value)}
            />
            <button type="button" className="sde-step-btn ds-surface ds-center" aria-label="增加对手数量" disabled={parsedNum !== null && parsedNum >= 200} onClick={() => stepQty(1)}>
              <Icon name="plus" />
            </button>
          </div>
          {qtyError && <p id="sde-opp-qty-err" className="sde-field-err">{qtyError}</p>}
        </div>
        <div className="sde-opp-field">
          <span className="sde-field-lbl">对手适用军科（显式 ID 导出）</span>
          <div className="sde-radio-seg ds-wrap" role="radiogroup" aria-label="对手适用军科开关">
            {([
              [false, 'sde-opp-tech-none', '无军科'],
              [true, 'sde-opp-tech-std', '已附常规攻防'],
            ] as const).map(([val, tid, text]) => (
              <button
                key={tid} type="button" role="radio" aria-checked={opponent.withStandardTechs === val}
                className={`ds-surface sde-radio-btn${opponent.withStandardTechs === val ? ' is-on' : ''}`}
                data-testid={tid} onClick={() => onToggleTechs(val)}
              >
                {text}
              </button>
            ))}
          </div>
        </div>
      </div>

      <SandboxDuelTechsBox side="b" techs={plan.techs} />
    </section>
  );
}
