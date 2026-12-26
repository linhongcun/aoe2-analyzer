/** 竞技场拍堡专题左侧前置条件控制区（含采集与移速科技 ct 控件，issue 2644）。 */
import { useMemo, useState } from 'react';
import type { Core } from '../../../data';
import type { DistanceTier, MapEnemyGoldPosition } from '../../../domain/mapModelTypes';
import {
  availableCastleDropTechsForCiv,
  availableRangeTechsForCiv,
  availableSiegeUnitsForCiv,
  type ArenaCastleDropState,
  type CastleDropTaskParam,
} from '../../../domain/strategyArenaCastleDrop';
import type { StrategyAge, StrategyInvalidField } from '../../../domain/strategyRoute';
import type { Trees } from '../../../domain/types';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';

export interface StrategyCastleDropControlsProps {
  readonly core: Core;
  readonly trees: Trees;
  readonly civ: string;
  readonly opp: string;
  readonly age: StrategyAge;
  readonly state: ArenaCastleDropState;
  readonly invalidFields: readonly StrategyInvalidField[];
  readonly onChangeShared: (patch: { civ?: string; opp?: string; age?: StrategyAge }) => void;
  readonly onChangeState: (next: ArenaCastleDropState) => void;
}

const TIER_LABEL: Readonly<Record<DistanceTier, string>> = { min: '偏近 P10', typical: '典型 P50', max: '偏远 P90' };
const TASK_OPTIONS: readonly [CastleDropTaskParam, string][] = [
  ['wood', '伐木'],
  ['farm', '农田食物'],
  ['gold', '采金'],
  ['stone', '采石'],
  ['none', '不采集'],
];
const GP_OPTIONS: readonly [MapEnemyGoldPosition, string][] = [
  ['unknown', '未知'],
  ['forward', '前置'],
  ['back', '后置'],
];

export function StrategyCastleDropControls({
  core, trees, civ, opp, age, state, invalidFields, onChangeShared, onChangeState,
}: StrategyCastleDropControlsProps) {
  const [detailOpen, setDetailOpen] = useState(false);

  const siegeUnits = useMemo(() => availableSiegeUnitsForCiv(core, trees, civ, age), [core, trees, civ, age]);
  const rangeTechs = useMemo(() => availableRangeTechsForCiv(core, trees, civ, age), [core, trees, civ, age]);
  const ecoTechs = useMemo(() => availableCastleDropTechsForCiv(core, trees, civ, age, state.task), [core, trees, civ, age, state.task]);

  const toggleRangeTech = (id: number) => {
    const has = state.rt.includes(id);
    if (id === 199 && has) {
      onChangeState({ ...state, rt: state.rt.filter((x) => x !== 199 && x !== 200) });
      return;
    }
    if (id === 200 && !has) {
      onChangeState({ ...state, rt: [...new Set([...state.rt, 199, 200])].sort((a, b) => a - b) });
      return;
    }
    onChangeState({ ...state, rt: has ? state.rt.filter((x) => x !== id) : [...state.rt, id].sort((a, b) => a - b) });
  };

  const ecoTechSet = useMemo(() => new Set(ecoTechs.map((t) => t.id)), [ecoTechs]);

  const toggleCtTech = (id: number) => {
    const next = new Set(state.ct);
    if (next.has(id)) {
      next.delete(id);
      // 取消前置时级联清除依赖它的高阶科技（如取消独轮推车 213 同时取消手推车 249）
      let changed = true;
      while (changed) {
        changed = false;
        for (const tid of [...next]) {
          const pre = core.techById[tid]?.pre;
          if (pre !== null && pre !== undefined && !next.has(pre) && ecoTechSet.has(pre)) {
            next.delete(tid);
            changed = true;
          }
        }
      }
    } else {
      next.add(id);
      // 勾选高阶科技时递归补齐前置链（如勾选手推车 249 自动勾选独轮推车 213）
      let pre = core.techById[id]?.pre;
      while (pre !== null && pre !== undefined && ecoTechSet.has(pre) && !next.has(pre)) {
        next.add(pre);
        pre = core.techById[pre]?.pre;
      }
    }
    onChangeState({ ...state, ct: [...next].sort((a, b) => a - b) });
  };

  const hasErr = (param: string) => invalidFields.some((f) => f.param === param);

  return (
    <aside className="st-card st-controls" aria-label="前置条件">
      <h2>前置条件</h2>

      <div className="st-field-pair">
        <div className="st-field">
          <span className="st-label">进攻方文明</span>
          <CivPicker id="strategy-civ-self" label="己方文明" value={civ} onChange={(nextCiv) => onChangeShared({ civ: nextCiv })} />
        </div>
        <div className="st-field">
          <span className="st-label">防守方文明</span>
          <CivPicker id="strategy-civ-opp" label="对手文明" value={opp} onChange={(nextOpp) => onChangeShared({ opp: nextOpp })} />
        </div>
      </div>

      <div className="st-field">
        <span className="st-label">时代</span>
        <AgePicker id="strategy-age" label="时代" variant="inline" value={String(age)} options={buildAgeOptions([3, 4])} onChange={(v) => onChangeShared({ age: Number(v) as StrategyAge })} />
      </div>

      <div className="st-field">
        <span className="st-label">村民出发点</span>
        <div className="st-seg-row" role="group" aria-label="村民出发点">
          <button type="button" className="st-chip" aria-pressed={state.from === 'tc'} onClick={() => onChangeState({ ...state, from: 'tc' })}>城镇中心</button>
          <button type="button" className="st-chip" aria-pressed={state.from === 'gate'} onClick={() => onChangeState({ ...state, from: 'gate' })}>己门</button>
        </div>
      </div>

      <div className="st-field">
        <span className="st-label">可通行距离</span>
        <div className="st-seg-row" role="group" aria-label="可通行距离">
          {(['min', 'typical', 'max'] as const).map((t) => (
            <button key={t} type="button" className="st-chip" aria-pressed={state.tier === t} onClick={() => onChangeState({ ...state, tier: t })}>{TIER_LABEL[t]}</button>
          ))}
        </div>
      </div>

      <div className="st-field">
        <label className="st-label" htmlFor="cd-builders">施工村民（人）</label>
        <div className="st-stepper-row">
          <button type="button" className="st-step-btn" aria-label="减少施工村民" disabled={state.builders <= 1} onClick={() => onChangeState({ ...state, builders: Math.max(1, state.builders - 1) })}>
            <Icon name="minus" className="ic" />
          </button>
          <input
            id="cd-builders"
            type="number"
            className="st-num-input num"
            min={1}
            max={200}
            step={1}
            value={state.builders}
            aria-invalid={hasErr('b') ? 'true' : undefined}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (Number.isInteger(n)) onChangeState({ ...state, builders: n });
            }}
          />
          <button type="button" className="st-step-btn" aria-label="增加施工村民" disabled={state.builders >= 200} onClick={() => onChangeState({ ...state, builders: Math.min(200, state.builders + 1) })}>
            <Icon name="plus" className="ic" />
          </button>
        </div>
      </div>

      <div className="st-field">
        <span className="st-label">原采集任务</span>
        <div className="st-chip-wrap" role="group" aria-label="原采集任务">
          {TASK_OPTIONS.map(([val, lbl]) => (
            <button key={val} type="button" className="st-chip" aria-pressed={state.task === val} onClick={() => onChangeState({ ...state, task: val })}>{lbl}</button>
          ))}
        </div>
      </div>

      <div className="st-field">
        <span className="st-label">敌方主金位置</span>
        <div className="st-seg-row" role="group" aria-label="敌方主金位置">
          {GP_OPTIONS.map(([val, lbl]) => (
            <button key={val} type="button" className="st-chip" aria-pressed={state.gp === val} onClick={() => onChangeState({ ...state, gp: val })}>{lbl}</button>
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

      <button type="button" className="st-disclosure-btn" aria-expanded={detailOpen} onClick={() => setDetailOpen((v) => !v)}>
        <span>墙外退距、步距与采集科技</span>
        <Icon name={detailOpen ? 'chevron-up' : 'chevron-down'} className="ic" />
      </button>
      {detailOpen && (
        <div className="st-disclosure-body">
          <div className="st-field">
            <label className="st-label" htmlFor="cd-setback">墙外退距（格）</label>
            <input id="cd-setback" type="number" className="st-num-input num" min={0} max={100} step="any" value={state.sb} onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n) && n >= 0) onChangeState({ ...state, sb: n }); }} />
          </div>
          <div className="st-field-pair">
            <div className="st-field">
              <label className="st-label" htmlFor="cd-walk">木金石步距（0–10）</label>
              <input id="cd-walk" type="number" className="st-num-input num" min={0} max={10} step="0.5" value={state.wk} aria-invalid={hasErr('wk') ? 'true' : undefined} onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n) && n >= 0 && n <= 10) onChangeState({ ...state, wk: n }); }} />
            </div>
            <div className="st-field">
              <label className="st-label" htmlFor="cd-farm">农田步距（0–10）</label>
              <input id="cd-farm" type="number" className="st-num-input num" min={0} max={10} step="0.5" value={state.fm} aria-invalid={hasErr('fm') ? 'true' : undefined} onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n) && n >= 0 && n <= 10) onChangeState({ ...state, fm: n }); }} />
            </div>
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
        <div className="st-chip-wrap" id="cd-siege-unit">
          {siegeUnits.map((u) => (
            <button key={u.id} type="button" className="st-chip" aria-pressed={state.su === u.id} onClick={() => onChangeState({ ...state, su: u.id })}>{u.zh}</button>
          ))}
        </div>
        <div className="st-stepper-row">
          <button type="button" className="st-step-btn" aria-label="减少攻城数量" disabled={state.sn <= 1} onClick={() => onChangeState({ ...state, sn: Math.max(1, state.sn - 1) })}>
            <Icon name="minus" className="ic" />
          </button>
          <input id="cd-siege-qty" type="number" className="st-num-input num" min={1} max={40} step={1} value={state.sn} aria-label="攻城单位数量" onChange={(e) => { const n = Number(e.target.value); if (Number.isInteger(n)) onChangeState({ ...state, sn: n }); }} />
          <button type="button" className="st-step-btn" aria-label="增加攻城数量" disabled={state.sn >= 40} onClick={() => onChangeState({ ...state, sn: Math.min(40, state.sn + 1) })}>
            <Icon name="plus" className="ic" />
          </button>
        </div>
      </div>
    </aside>
  );
}
