/** 竞技场第 4 专题「反直帝」左侧纯单文明控制区（issue 2662，按键增量 replace 补丁）。 */
import { useCallback, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { Core } from '../../../data';
import type { MapMatchSize } from '../../../domain/mapModelTypes';
import {
  ANTI_FI_PRESETS,
  ANTI_FI_REF_TIMELINES,
  availableBreachToolsForCiv,
  availableRaidUnitsForCiv,
  BREACH_TOOL_LABEL,
  patchAntiFiPreset,
  patchAntiFiQuery,
  type AntiFiDistTier,
  type AntiFiPlan,
  type AntiFiPresetDef,
  type AntiFiRef,
  type AntiFiState,
} from '../../../domain/strategyArenaAntiFastImperial';
import type { StrategyInvalidField } from '../../../domain/strategyRoute';
import type { Trees } from '../../../domain/types';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { useStrategyNumericDraft } from '../strategyNumericDraft';

export interface StrategyAntiFastImperialControlsProps {
  readonly core: Core;
  readonly trees: Trees;
  readonly size: MapMatchSize;
  readonly civ: string;
  readonly state: AntiFiState;
  readonly invalidFields: readonly StrategyInvalidField[];
  readonly onChangeShared: (patch: { civ?: string }) => void;
}

const TIER_OPTS: readonly (readonly [AntiFiDistTier, string])[] = [
  ['p10', '近 · P10'],
  ['p50', '典型 · P50'],
  ['p90', '远 · P90'],
];

const PLAN_OPTS: readonly (readonly [AntiFiPlan, string])[] = [
  ['trush', '封建塔爆'],
  ['raid', '破墙劫掠'],
  ['breach', '快速破墙'],
];

const REF_OPTS: readonly (readonly [AntiFiRef, string])[] = [
  ['fast', ANTI_FI_REF_TIMELINES.fast.label],
  ['std', ANTI_FI_REF_TIMELINES.std.label],
];

const BS_OPTS: readonly (readonly [0 | 1 | 2, string])[] = [
  [0, '无升级'],
  [1, '一阶'],
  [2, '二阶'],
];

const TCA_OPTS: readonly (readonly [5 | 6 | 7, string])[] = [
  [5, '无箭羽'],
  [6, '箭羽'],
  [7, '锥子箭'],
];

/** 独立挂载的数字草稿框：隐藏即卸载清错，并向父级注册 clear 回调供范式快切仅清被覆盖字段。 */
function AfiNumField({
  param,
  fieldId,
  label,
  value,
  rawDisplayValue,
  min,
  max,
  integer = false,
  error,
  registerClear,
  onCommit,
}: {
  readonly param: string;
  readonly fieldId: string;
  readonly label: string;
  readonly value: number;
  readonly rawDisplayValue: string | null;
  readonly min: number;
  readonly max: number;
  readonly integer?: boolean;
  readonly error: string | null;
  readonly registerClear: (param: string, fn: (() => void) | null) => void;
  readonly onCommit: (next: number) => void;
}) {
  const draft = useStrategyNumericDraft({
    key: fieldId,
    param,
    fieldId,
    label,
    value,
    displayValue: rawDisplayValue,
    min,
    max,
    integer,
    maxDecimals: 2,
    onCommit,
  });
  useEffect(() => {
    registerClear(param, draft.clear);
    return () => registerClear(param, null);
  }, [param, draft.clear, registerClear]);
  const errId = `${fieldId}-err`;
  return (
    <div className="st-field">
      <label className="st-label" htmlFor={fieldId}>{label}</label>
      <input
        id={fieldId}
        type="text"
        inputMode={integer ? 'numeric' : 'decimal'}
        className="st-num-input num"
        value={draft.text}
        aria-invalid={draft.invalid || Boolean(error) ? 'true' : undefined}
        aria-describedby={error ? errId : undefined}
        onChange={(e) => draft.onChange(e.target.value)}
        onBlur={draft.onBlur}
      />
      {error && <p id={errId} className="st-fi-field-err">{error}</p>}
    </div>
  );
}

function isPresetActive(preset: AntiFiPresetDef, civ: string, state: AntiFiState): boolean {
  if (civ !== preset.civ || state.plan !== preset.plan) return false;
  if (preset.key === 'huns-raid') return state.ru === 755;
  if (preset.key === 'cumans-feudal-ram') return state.btool === 'ram' && state.bage === 2;
  if (preset.key === 'spanish-petard') return state.btool === 'petard';
  return true;
}

export function StrategyAntiFastImperialControls({
  core,
  trees,
  size,
  civ,
  state,
  invalidFields,
  onChangeShared,
}: StrategyAntiFastImperialControlsProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const clearMapRef = useRef<Map<string, () => void>>(new Map());
  const registerClear = useCallback((param: string, fn: (() => void) | null) => {
    if (fn) clearMapRef.current.set(param, fn);
    else clearMapRef.current.delete(param);
  }, []);

  const fieldError = (param: string) => invalidFields.find((f) => f.param === param)?.reason ?? null;
  const rawInvalidDisplay = (param: string) =>
    fieldError(param) && searchParams.getAll(param).length === 1 ? searchParams.get(param) : null;

  const commitField = <K extends keyof AntiFiState>(key: K, value: AntiFiState[K], extra?: Partial<AntiFiState>) => {
    const nextState: AntiFiState = { ...state, ...extra, [key]: value };
    const touched = extra ? ([key, ...Object.keys(extra)] as (keyof AntiFiState)[]) : [key];
    setSearchParams((prev) => patchAntiFiQuery(prev, nextState, touched, civ, size), { replace: true });
  };

  const applyPreset = (preset: AntiFiPresetDef) => {
    for (const key of Object.keys(preset.params)) {
      clearMapRef.current.get(key)?.();
    }
    setSearchParams((prev) => patchAntiFiPreset(prev, preset.key, size), { replace: true });
  };

  const segField = <T extends string | number>(
    id: string,
    param: keyof AntiFiState,
    label: string,
    cur: T,
    opts: readonly (readonly [T, string])[],
    extraOnPick?: (v: T) => Partial<AntiFiState> | undefined,
  ) => (
    <div className="st-field">
      <span className="st-label">{label}</span>
      <div id={id} tabIndex={-1} className="st-seg-row" role="group" aria-label={label}>
        {opts.map(([v, txt]) => (
          <button
            key={String(v)}
            type="button"
            className="st-chip"
            aria-pressed={cur === v}
            onClick={() => commitField(param, v as AntiFiState[typeof param], extraOnPick?.(v))}
          >
            <span className="nw">{txt}</span>
          </button>
        ))}
      </div>
      {fieldError(param) && <p className="st-fi-field-err">{fieldError(param)}</p>}
    </div>
  );

  const availRaidUnits = availableRaidUnitsForCiv(core, trees, civ);
  const availBreachTools = availableBreachToolsForCiv(core, trees, civ);
  const civErr = fieldError('civ');
  const smOpts: readonly (readonly [0 | 1 | 2, string])[] = civ === 'Burgundians'
    ? [[0, '无'], [1, '石矿开采'], [2, '双层采石术']]
    : [[0, '无'], [1, '石矿开采']];

  return (
    <aside className="st-card st-controls" aria-label="推演条件">
      <h2>推演条件</h2>

      <div className="st-field">
        <label className="st-label" htmlFor="strategy-civ-self">反直帝文明</label>
        <CivPicker
          id="strategy-civ-self"
          label="反直帝文明"
          value={civ}
          fixedPopover
          invalid={Boolean(civErr)}
          onChange={(nextCiv) => onChangeShared({ civ: nextCiv })}
        />
        {civErr && <p className="st-fi-field-err">{civErr}</p>}
      </div>

      <div className="st-field">
        <span className="st-label">一键试打法</span>
        <div className="st-chip-wrap" role="group" aria-label="一键试打法">
          {ANTI_FI_PRESETS.map((preset) => (
            <button
              key={preset.key}
              type="button"
              className="st-chip st-afi-preset-chip"
              aria-pressed={isPresetActive(preset, civ, state)}
              onClick={() => applyPreset(preset)}
            >
              <span>{preset.civZh} · {preset.label}</span>
            </button>
          ))}
        </div>
      </div>

      {segField('afi-plan', 'plan', '压制路线', state.plan, PLAN_OPTS)}

      {(size === '3v3' || size === '4v4') && segField('afi-drole', 'drole', '团战位置', state.drole, [['flank', '边家'], ['pocket', '内家']])}

      {segField('afi-dtier', 'dtier', '推进距离', state.dtier, TIER_OPTS)}

      <div className="st-field">
        {segField('afi-ref', 'ref', '直帝参考标尺', state.ref, REF_OPTS)}
        <p className="st-muted-xs">仅作时间对照。实际升代和金矿位置需侦察。</p>
      </div>

      {state.plan === 'trush' && (
        <>
          <AfiNumField
            param="ft" fieldId="afi-ft" label="抵封建（分）"
            value={state.ft} rawDisplayValue={rawInvalidDisplay('ft')} min={8} max={12}
            error={fieldError('ft')} registerClear={registerClear}
            onCommit={(next) => commitField('ft', next)}
          />
          <div className="st-field-pair">
            <AfiNumField
              param="tb" fieldId="afi-tb" label="前线施工（人）"
              value={state.tb} rawDisplayValue={rawInvalidDisplay('tb')} min={1} max={8} integer
              error={fieldError('tb')} registerClear={registerClear}
              onCommit={(next) => commitField('tb', next)}
            />
            <AfiNumField
              param="sv" fieldId="afi-sv" label="后方采石（人）"
              value={state.sv} rawDisplayValue={rawInvalidDisplay('sv')} min={1} max={8} integer
              error={fieldError('sv')} registerClear={registerClear}
              onCommit={(next) => commitField('sv', next)}
            />
          </div>
          {civ === 'Bohemians' ? (
            <p className="st-note-info">采石科技：采石术 · 免费（自动生效）</p>
          ) : (
            segField('afi-sm', 'sm', '采石科技', state.sm, smOpts)
          )}
          <label className="st-fi-check">
            <input
              id="afi-fl"
              type="checkbox"
              checked={state.fl}
              onChange={(e) => commitField('fl', e.target.checked)}
            />
            <span>箭羽 · 射程增加 <span className="num nw">1 格</span></span>
          </label>
        </>
      )}

      {state.plan === 'raid' && (
        <>
          <div className="st-field-pair">
            <AfiNumField
              param="ct" fieldId="afi-ct" label="抵城堡（分）"
              value={state.ct} rawDisplayValue={rawInvalidDisplay('ct')} min={12.5} max={18}
              error={fieldError('ct')} registerClear={registerClear}
              onCommit={(next) => commitField('ct', next)}
            />
            <AfiNumField
              param="rn" fieldId="afi-rn" label="主力数量"
              value={state.rn} rawDisplayValue={rawInvalidDisplay('rn')} min={2} max={20} integer
              error={fieldError('rn')} registerClear={registerClear}
              onCommit={(next) => commitField('rn', next)}
            />
          </div>
          <div className="st-field">
            <label className="st-label" htmlFor="afi-ru">城堡主力</label>
            <select
              id="afi-ru"
              className="st-select"
              value={String(state.ru)}
              aria-invalid={fieldError('ru') ? 'true' : undefined}
              onChange={(e) => commitField('ru', Number(e.target.value))}
            >
              {availRaidUnits.map((uid) => (
                <option key={uid} value={String(uid)}>
                  {core.unitById[uid]?.zh ?? String(uid)}
                </option>
              ))}
            </select>
            {fieldError('ru') && <p className="st-fi-field-err">{fieldError('ru')}</p>}
          </div>
          {segField('afi-bs', 'bs', '铁匠铺攻防', state.bs, BS_OPTS)}
          {segField('afi-tca', 'tca', '城镇中心箭攻', state.tca, TCA_OPTS)}
        </>
      )}

      {state.plan === 'breach' && (
        <>
          {segField(
            'afi-btool',
            'btool',
            '破墙工具',
            state.btool,
            availBreachTools.map((t) => [t, BREACH_TOOL_LABEL[t]] as const),
            (nextTool) => {
              const isSarArcher = nextTool === 'archer' && civ === 'Saracens';
              const nextBn = nextTool === 'ram' ? 1 : nextTool === 'elephant' ? 3 : nextTool === 'archer' ? 6 : 2;
              return { bt: isSarArcher ? 9.5 : 14.5, bn: nextBn, bg: 0, bage: 3 };
            },
          )}
          {state.btool === 'ram' && civ === 'Cumans' && segField(
            'afi-bage',
            'bage',
            '冲车时代',
            state.bage,
            [[2, '封建'], [3, '城堡']] as const,
            (nextBage) => ({ bt: nextBage === 2 ? 9.5 : 14.5 }),
          )}
          <div className="st-field-pair">
            <AfiNumField
              param="bt" fieldId="afi-bt" label="切入时刻（分）"
              value={state.bt} rawDisplayValue={rawInvalidDisplay('bt')} min={8} max={18}
              error={fieldError('bt')} registerClear={registerClear}
              onCommit={(next) => commitField('bt', next)}
            />
            <AfiNumField
              param="bn" fieldId="afi-bn" label="出动数量"
              value={state.bn} rawDisplayValue={rawInvalidDisplay('bn')} min={1} max={20} integer
              error={fieldError('bn')} registerClear={registerClear}
              onCommit={(next) => commitField('bn', next)}
            />
          </div>
          {state.btool === 'ram' && (
            <AfiNumField
              param="bg" fieldId="afi-bg" label="每辆驻步兵（人）"
              value={state.bg} rawDisplayValue={rawInvalidDisplay('bg')} min={0} max={6} integer
              error={fieldError('bg')} registerClear={registerClear}
              onCommit={(next) => commitField('bg', next)}
            />
          )}
        </>
      )}
    </aside>
  );
}
