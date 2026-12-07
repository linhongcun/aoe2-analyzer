/**
 * 导出预览确认层：单方案 B 侧同龄标杆对手与自由配置卡（issue 1959）。
 * 100% 复用 CivPicker 与 UnitOptionPicker（零原生 <select>），显式展开军科 ID 绝不传 'c'/'f'。
 */
import { useMemo } from 'react';
import { civByEn, type Core } from '../../../data';
import { AGE_SHORT_ZH } from '../../../domain/ratings';
import { getBenchmarkOpponentsForAge, listOpponentCombatUnits } from '../../../domain/sandboxDuelBenchmarks';
import type { BenchmarkOpponentPreset, SandboxDuelAge, SandboxDuelSidePlan } from '../../../domain/sandboxDuelTypes';
import type { SimContext } from '../../../domain/simulator';
import type { Trees } from '../../../domain/types';
import { unitOptionLabel } from '../../../domain/unitOptionLabel';
import { CivIcon } from '../../../shared/ui/art';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';
import { UnitOptionPicker, type UnitOptionItem } from '../../../shared/ui/UnitOptionPicker';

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
  core,
  trees,
  simCtx,
  opponent,
  plan,
  onSelectPreset,
  onCivChange,
  onUnitChange,
  onQtyChange,
  onToggleTechs,
}: SandboxDuelOpponentCardProps) {
  const presets = useMemo(() => getBenchmarkOpponentsForAge(opponent.age, { core, trees, simCtx }), [opponent.age, core, trees, simCtx]);
  const combatUnits = useMemo(() => listOpponentCombatUnits(core, trees, opponent.civ, opponent.age), [core, trees, opponent.civ, opponent.age]);

  const unitOptions = useMemo<UnitOptionItem[]>(
    () =>
      combatUnits.map((u) => ({
        value: String(u.id),
        unitId: u.id,
        zh: unitOptionLabel(core.buildingById, u, combatUnits),
        en: u.en,
        pic: u.pic,
        optionMeta: `${u.en} · ${u.rng > 1 ? '远程' : '近战'}`,
        py: u.py,
        pyi: u.pyi,
      })),
    [combatUnits, core.buildingById],
  );

  const civObj = civByEn(opponent.civ);
  const ageZh = `${AGE_SHORT_ZH[opponent.age]}时代`;
  const qtyError = plan.qtyErrors[opponent.unitId];
  const parsedNum = /^[1-9]\d*$/.test(opponent.qtyDraft.trim()) ? Number(opponent.qtyDraft.trim()) : null;
  const stepQty = (delta: number) => {
    const base = parsedNum ?? 1;
    const next = Math.max(1, Math.min(200, base + delta));
    onQtyChange(String(next));
  };

  return (
    <section className="sde-side-card sde-side-b" aria-labelledby="sde-side-title-b" data-testid="sde-side-b">
      <header className="sde-side-head">
        <div className="sde-side-title-wrap">
          <span className="sde-side-tag nw">方案 B</span>
          <h3 id="sde-side-title-b" className="sde-side-title">
            同龄标杆对手
          </h3>
        </div>
        <div className="sde-side-meta">
          <span className="sde-civ-chip">
            {civObj && <CivIcon c={civObj} />}
            <span>{plan.civZh}</span>
          </span>
          <span className="sde-age-chip nw">{ageZh}</span>
        </div>
      </header>

      <p className="sde-opp-sub ds-text2-xs">同龄标杆对手（常规参照对手，可自由替换）</p>

      <div className="sde-opp-presets ds-grid-3" role="group" aria-label="同龄标杆对手快捷预设">
        {presets.map((preset) => {
          const active =
            opponent.presetId === preset.id &&
            opponent.civ === preset.civ &&
            opponent.unitId === preset.unitId &&
            opponent.qtyDraft.trim() === String(preset.qty);
          const presetCivZh = civByEn(preset.civ)?.zh ?? preset.civ;
          const unitZh = core.unitById[preset.unitId]?.zh ?? `单位 ${preset.unitId}`;
          return (
            <button
              key={preset.id}
              type="button"
              className={`ds-subcard sde-opp-preset-btn${active ? ' is-on' : ''}`}
              aria-pressed={active}
              data-opponent-preset={preset.id}
              onClick={() => onSelectPreset(preset)}
            >
              <span className="sde-opp-preset-main">
                <span className="num nw">{preset.qty}</span> {unitZh}
              </span>
              <span className="sde-opp-preset-civ ds-text2-xs">{presetCivZh}</span>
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
          <UnitOptionPicker
            id="sde-opp-unit"
            value={String(opponent.unitId)}
            options={unitOptions}
            onChange={(val) => onUnitChange(Number(val))}
            label="B 方对手兵种"
          />
        </div>

        <div className="sde-opp-field">
          <label htmlFor="sde-opp-qty" className="sde-field-lbl">
            对手数量（<span className="num nw">1–200</span>）
          </label>
          <div className="sde-stepper ds-row-sm">
            <button
              type="button"
              className="sde-step-btn ds-surface ds-center"
              aria-label="减少对手数量"
              disabled={parsedNum !== null && parsedNum <= 1}
              onClick={() => stepQty(-1)}
            >
              <Icon name="minus" />
            </button>
            <input
              id="sde-opp-qty"
              type="text"
              inputMode="numeric"
              className={`sde-qty-input num${qtyError ? ' is-invalid' : ''}`}
              value={opponent.qtyDraft}
              aria-invalid={qtyError ? true : undefined}
              aria-describedby={qtyError ? 'sde-opp-qty-err' : undefined}
              onChange={(e) => onQtyChange(e.currentTarget.value)}
            />
            <button
              type="button"
              className="sde-step-btn ds-surface ds-center"
              aria-label="增加对手数量"
              disabled={parsedNum !== null && parsedNum >= 200}
              onClick={() => stepQty(1)}
            >
              <Icon name="plus" />
            </button>
          </div>
          {qtyError && (
            <p id="sde-opp-qty-err" className="sde-field-err">
              {qtyError}
            </p>
          )}
        </div>

        <div className="sde-opp-field">
          <span className="sde-field-lbl">对手适用军科（显式 ID 导出）</span>
          <div className="sde-radio-seg ds-wrap" role="radiogroup" aria-label="对手适用军科开关">
            <button
              type="button"
              role="radio"
              aria-checked={!opponent.withStandardTechs}
              className={`ds-surface sde-radio-btn${!opponent.withStandardTechs ? ' is-on' : ''}`}
              data-testid="sde-opp-tech-none"
              onClick={() => onToggleTechs(false)}
            >
              无军科
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={opponent.withStandardTechs}
              className={`ds-surface sde-radio-btn${opponent.withStandardTechs ? ' is-on' : ''}`}
              data-testid="sde-opp-tech-std"
              onClick={() => onToggleTechs(true)}
            >
              已附常规攻防
            </button>
          </div>
        </div>
      </div>

      <div className="sde-techs-box" data-testid="sde-techs-b">
        <span className="sde-techs-head">已生效适用军科（显式导出 · 不套满科）</span>
        {plan.techs.length > 0 ? (
          <div className="sde-tech-pills ds-wrap">
            {plan.techs.map((t) => (
              <span key={t.id} className="sde-tech-pill nw">
                {t.zh}
              </span>
            ))}
          </div>
        ) : (
          <p className="sde-techs-empty">无已完成适用军科（导出科技字段为空，绝不补套满科）</p>
        )}
      </div>
    </section>
  );
}
