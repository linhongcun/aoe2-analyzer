/** 竞技场拍堡专题纯单方左侧前置条件控制区（5 框统一 CdNumField + 增量补丁，issue 2665）。 */
import { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { Core } from '../../../data';
import type { DistanceTier, MapEnemyGoldPosition } from '../../../domain/mapModelTypes';
import {
  availableCastleDropTechsForCiv,
  availableRangeTechsForCiv,
  availableSiegeUnitsForCiv,
  fmtPlainDec,
  patchArenaCastleDropAge,
  patchArenaCastleDropQuery,
  type ArenaCastleDropState,
  type CASTLE_OWN_QUERY_KEYS,
  type CastleDropTaskParam,
} from '../../../domain/strategyArenaCastleDrop';
import type { StrategyAge, StrategyInvalidField } from '../../../domain/strategyRoute';
import type { Trees } from '../../../domain/types';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';
import { StrategyDraftContext } from '../strategyDraftContext';
import { useStrategyNumericDraft } from '../strategyNumericDraft';

export interface StrategyCastleDropControlsProps {
  readonly core: Core;
  readonly trees: Trees;
  readonly civ: string;
  readonly age: StrategyAge;
  readonly state: ArenaCastleDropState;
  readonly invalidFields: readonly StrategyInvalidField[];
  readonly onChangeShared: (patch: { civ?: string; age?: StrategyAge }) => void;
}

const TIER_LABEL: Readonly<Record<DistanceTier, string>> = { min: '偏近 P10', typical: '典型 P50', max: '偏远 P90' };
const TASK_OPTIONS: readonly [CastleDropTaskParam, string][] = [
  ['wood', '伐木'], ['farm', '农田食物'], ['gold', '采金'], ['stone', '采石'], ['none', '不采集'],
];
const GP_OPTIONS: readonly [MapEnemyGoldPosition, string][] = [
  ['unknown', '未知'], ['forward', '朝前'], ['back', '朝后'],
];

function CdNumField({
  draftKey,
  param,
  fieldId,
  label,
  value,
  displayValue,
  min,
  max,
  integer,
  maxDecimals,
  externalErr,
  stepper,
  onCommit,
}: {
  readonly draftKey: string;
  readonly param: string;
  readonly fieldId: string;
  readonly label: string;
  readonly value: number;
  readonly displayValue?: string;
  readonly min: number;
  readonly max: number;
  readonly integer?: boolean;
  readonly maxDecimals?: number;
  readonly externalErr: string | null;
  readonly stepper?: boolean;
  readonly onCommit: (next: number) => void;
}) {
  const draft = useStrategyNumericDraft({
    key: draftKey,
    param,
    fieldId,
    label,
    value,
    displayValue,
    min,
    max,
    integer,
    maxDecimals,
    onCommit,
  });
  const errText = externalErr ?? (draft.invalid
    ? (integer ? `${label}须为 ${min}–${max} 的整数。` : `${label}须为 ${min}–${max} 的数字。`)
    : null);
  const errId = errText ? `${fieldId}-err` : undefined;
  return (
    <div className="st-field">
      <label className="st-label" htmlFor={fieldId}>{label}</label>
      <div className={stepper ? 'st-stepper-row' : undefined}>
        {stepper && (
          <button
            type="button"
            className="st-step-btn"
            aria-label={`减少${label}`}
            disabled={value <= min}
            onClick={() => { draft.clear(); onCommit(Math.max(min, value - 1)); }}
          >
            <Icon name="minus" className="ic" />
          </button>
        )}
        <input
          id={fieldId}
          type="text"
          inputMode={integer ? 'numeric' : 'decimal'}
          className="st-num-input num"
          value={draft.text}
          aria-invalid={errText ? 'true' : undefined}
          aria-describedby={errId}
          onChange={(e) => draft.onChange(e.target.value)}
          onBlur={draft.onBlur}
        />
        {stepper && (
          <button
            type="button"
            className="st-step-btn"
            aria-label={`增加${label}`}
            disabled={value >= max}
            onClick={() => { draft.clear(); onCommit(Math.min(max, value + 1)); }}
          >
            <Icon name="plus" className="ic" />
          </button>
        )}
      </div>
      {errText && <p id={errId} className="st-relic-field-err">{errText}</p>}
    </div>
  );
}

export function StrategyCastleDropControls({
  core, trees, civ, age, state, invalidFields, onChangeShared,
}: StrategyCastleDropControlsProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const { scopeKey, resetSeq } = useContext(StrategyDraftContext);
  const [navSeq, setNavSeq] = useState(0);
  useEffect(() => {
    const onHash = () => setNavSeq((n) => n + 1);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const discKey = `${scopeKey}:${resetSeq}:${navSeq}`;
  const [cleanupNotice, setCleanupNotice] = useState<{ scopeKey: string; text: string } | null>(null);

  const hasFoldedErr = invalidFields.some((f) => ['sb', 'wk', 'fm', 'ct'].includes(f.param));
  const [disclosure, setDisclosure] = useState(() => ({ discKey, open: hasFoldedErr, seenErr: hasFoldedErr }));
  const scopedDisc = disclosure.discKey === discKey ? disclosure : { discKey, open: false, seenErr: false };
  const autoExpandDisc = hasFoldedErr && !scopedDisc.seenErr;
  if (scopedDisc !== disclosure || hasFoldedErr !== scopedDisc.seenErr) {
    setDisclosure({ discKey, open: autoExpandDisc ? true : scopedDisc.open, seenErr: hasFoldedErr });
  }
  const effectiveDetailOpen = autoExpandDisc || scopedDisc.open;
  const fieldErr = (param: string) => invalidFields.find((f) => f.param === param)?.reason ?? null;
  const rawInvalidFor = (param: string): string | undefined => {
    if (!fieldErr(param)) return undefined;
    const vals = searchParams.getAll(param);
    return vals.length === 1 && vals[0] && vals[0].trim() !== '' ? vals[0] : undefined;
  };
  const activeCleanupText = cleanupNotice && cleanupNotice.scopeKey === scopeKey ? cleanupNotice.text : null;

  const patchKeys = useCallback((nextState: ArenaCastleDropState, changedKeys: readonly (typeof CASTLE_OWN_QUERY_KEYS)[number][]) => {
    const nextSp = patchArenaCastleDropQuery(searchParams, nextState, changedKeys, core, trees, civ, age);
    setSearchParams(nextSp, { replace: true });
  }, [searchParams, core, trees, civ, age, setSearchParams]);

  const siegeUnits = useMemo(() => availableSiegeUnitsForCiv(core, trees, civ, age, state.su), [core, trees, civ, age, state.su]);
  const rangeTechs = useMemo(() => availableRangeTechsForCiv(core, trees, civ, age), [core, trees, civ, age]);
  const ecoTechs = useMemo(() => availableCastleDropTechsForCiv(core, trees, civ, age, state.task), [core, trees, civ, age, state.task]);
  const ecoTechSet = useMemo(() => new Set(ecoTechs.map((t) => t.id)), [ecoTechs]);

  const toggleRangeTech = (id: number) => {
    const has = state.rt.includes(id);
    if (id === 199 && has) {
      patchKeys({ ...state, rt: state.rt.filter((x) => x !== 199 && x !== 200) }, ['rt']);
      return;
    }
    if (id === 200 && !has) {
      patchKeys({ ...state, rt: [...new Set([...state.rt, 199, 200])].sort((a, b) => a - b) }, ['rt']);
      return;
    }
    patchKeys({ ...state, rt: has ? state.rt.filter((x) => x !== id) : [...state.rt, id].sort((a, b) => a - b) }, ['rt']);
  };

  const toggleCtTech = (id: number) => {
    const next = new Set(state.ct);
    if (next.has(id)) {
      next.delete(id);
      let changed = true;
      while (changed) {
        changed = false;
        for (const tid of [...next]) {
          const pre = core.techById[tid]?.pre;
          if (pre !== null && pre !== undefined && !next.has(pre) && ecoTechSet.has(pre)) { next.delete(tid); changed = true; }
        }
      }
    } else {
      next.add(id);
      let pre = core.techById[id]?.pre;
      while (pre !== null && pre !== undefined && ecoTechSet.has(pre) && !next.has(pre)) { next.add(pre); pre = core.techById[pre]?.pre; }
    }
    patchKeys({ ...state, ct: [...next].sort((a, b) => a - b) }, ['ct']);
  };

  return (
    <aside className="st-card st-controls" aria-label="前置条件">
      <h2>前置条件</h2>
      {activeCleanupText && (
        <p className="st-note-info" role="status">{activeCleanupText}</p>
      )}

      <div className="st-field">
        <span className="st-label">己方文明</span>
        <CivPicker id="strategy-civ-self" label="己方文明" value={civ} fixedPopover onChange={(nextCiv) => onChangeShared({ civ: nextCiv })} />
      </div>

      <div className="st-field">
        <span className="st-label">时代</span>
        <AgePicker
          id="strategy-age"
          label="时代"
          variant="inline"
          value={String(age)}
          options={buildAgeOptions([3, 4])}
          onChange={(v) => {
            const nextAge = Number(v) as StrategyAge;
            const { nextSp, removedLabels } = patchArenaCastleDropAge(searchParams, nextAge, civ, core, trees, age);
            setCleanupNotice(removedLabels.length ? { scopeKey, text: `已同步清理不适用条件：${removedLabels.join('、')}。` } : null);
            setSearchParams(nextSp, { replace: true });
          }}
        />
      </div>

      <div className="st-field">
        <span className="st-label">村民出发点</span>
        <div className="st-seg-row" role="group" aria-label="村民出发点">
          <button type="button" className="st-chip" aria-pressed={state.from === 'tc'} onClick={() => patchKeys({ ...state, from: 'tc' }, ['from'])}>城镇中心</button>
          <button type="button" className="st-chip" aria-pressed={state.from === 'gate'} onClick={() => patchKeys({ ...state, from: 'gate' }, ['from'])}>己门</button>
        </div>
      </div>

      <div className="st-field">
        <span className="st-label">可通行距离</span>
        <div className="st-seg-row" role="group" aria-label="可通行距离">
          {(['min', 'typical', 'max'] as const).map((t) => (
            <button key={t} type="button" className="st-chip" aria-pressed={state.tier === t} onClick={() => patchKeys({ ...state, tier: t }, ['tier'])}>{TIER_LABEL[t]}</button>
          ))}
        </div>
      </div>

      <CdNumField
        draftKey="cd-builders"
        param="b"
        fieldId="cd-builders"
        label="施工村民（人）"
        value={state.builders}
        displayValue={rawInvalidFor('b')}
        min={1}
        max={200}
        integer
        stepper
        externalErr={fieldErr('b')}
        onCommit={(builders) => patchKeys({ ...state, builders }, ['b'])}
      />

      <div className="st-field">
        <span className="st-label">原采集任务</span>
        <div className="st-chip-wrap" id="cd-task" tabIndex={-1} role="group" aria-label="原采集任务">
          {TASK_OPTIONS.map(([val, lbl]) => (
            <button key={val} type="button" className="st-chip" aria-pressed={state.task === val} onClick={() => patchKeys({ ...state, task: val }, ['task'])}>{lbl}</button>
          ))}
        </div>
      </div>

      <div className="st-field">
        <span className="st-label">目标主金朝向</span>
        <div className="st-seg-row" role="group" aria-label="目标主金朝向">
          {GP_OPTIONS.map(([val, lbl]) => (
            <button key={val} type="button" className="st-chip" aria-pressed={state.gp === val} onClick={() => patchKeys({ ...state, gp: val }, ['gp'])}>{lbl}</button>
          ))}
        </div>
      </div>

      <div className="st-field">
        <span className="st-label">射程科技</span>
        <div className="st-seg-row" role="group" aria-label="射程科技">
          {rangeTechs.map((t) => (
            <button key={t.id} type="button" className="st-chip" aria-pressed={state.rt.includes(t.id)} onClick={() => toggleRangeTech(t.id)}>{t.zh}</button>
          ))}
        </div>
      </div>

      <button type="button" className="st-disclosure-btn" aria-expanded={effectiveDetailOpen} onClick={() => setDisclosure({ discKey, open: !effectiveDetailOpen, seenErr: hasFoldedErr })}>
        <span>墙外退距、步距与采集科技</span>
        <Icon name={effectiveDetailOpen ? 'chevron-up' : 'chevron-down'} className="ic" />
      </button>
      {effectiveDetailOpen && (
        <div className="st-disclosure-body">
          <CdNumField
            draftKey="cd-setback"
            param="sb"
            fieldId="cd-setback"
            label="墙外退距（格）"
            value={state.sb}
            displayValue={rawInvalidFor('sb') ?? fmtPlainDec(state.sb)}
            min={0}
            max={100}
            maxDecimals={12}
            externalErr={fieldErr('sb')}
            onCommit={(sb) => patchKeys({ ...state, sb }, ['sb'])}
          />
          <div className="st-field-pair">
            <CdNumField
              draftKey="cd-walk"
              param="wk"
              fieldId="cd-walk"
              label="木金石步距（0–10）"
              value={state.wk}
              displayValue={rawInvalidFor('wk')}
              min={0}
              max={10}
              maxDecimals={3}
              externalErr={fieldErr('wk')}
              onCommit={(wk) => patchKeys({ ...state, wk }, ['wk'])}
            />
            <CdNumField
              draftKey="cd-farm"
              param="fm"
              fieldId="cd-farm"
              label="农田步距（0–10）"
              value={state.fm}
              displayValue={rawInvalidFor('fm')}
              min={0}
              max={10}
              maxDecimals={3}
              externalErr={fieldErr('fm')}
              onCommit={(fm) => patchKeys({ ...state, fm }, ['fm'])}
            />
          </div>
          <div className="st-field">
            <span className="st-label">采集、施工与移速科技</span>
            <div className="st-chip-wrap" role="group" aria-label="采集、施工与移速科技">
              {ecoTechs.map((t) => (
                <button key={t.id} type="button" className="st-chip" aria-pressed={state.ct.includes(t.id)} onClick={() => toggleCtTech(t.id)}>
                  {t.zh}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="st-field">
        <span className="st-label">攻城单位与数量</span>
        <div className="st-chip-wrap" id="cd-siege-unit" tabIndex={-1}>
          {siegeUnits.map((u) => (
            <button key={u.id} type="button" className="st-chip" aria-pressed={state.su === u.id} onClick={() => patchKeys({ ...state, su: u.id }, ['su'])}>{u.zh}</button>
          ))}
        </div>
        <CdNumField
          draftKey="cd-siege-qty"
          param="sn"
          fieldId="cd-siege-qty"
          label="攻城数量（1–40）"
          value={state.sn}
          displayValue={rawInvalidFor('sn')}
          min={1}
          max={40}
          integer
          stepper
          externalErr={fieldErr('sn')}
          onCommit={(sn) => patchKeys({ ...state, sn }, ['sn'])}
        />
      </div>
    </aside>
  );
}
