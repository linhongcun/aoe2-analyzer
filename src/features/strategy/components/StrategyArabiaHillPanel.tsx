/** 阿拉伯半岛专题一「高地控坡」控制与结果懒加载面板（issue 2645）。 */
import { useMemo } from 'react';
import { civByEn, type Core } from '../../../data';
import {
  computeArabiaHill,
  type ArabiaHillState,
  type HillSide,
} from '../../../domain/strategyArabiaHill';
import { unitUsableInAge } from '../../../domain/strategyMatrixHelpers';
import type { StrategyAge, StrategyInvalidField } from '../../../domain/strategyRoute';
import type { Trees } from '../../../domain/types';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { UnitPicker } from '../../../shared/ui/UnitPicker';
import { fmt2 } from '../strategyFormatHelpers';
import '../strategy-topics.css';

export interface StrategyArabiaHillProps {
  readonly core: Core;
  readonly trees: Trees;
  readonly civ: string;
  readonly opp: string;
  readonly age: StrategyAge;
  readonly state: ArabiaHillState;
  readonly invalidFields: readonly StrategyInvalidField[];
  readonly onChangeShared: (patch: { civ?: string; opp?: string; age?: StrategyAge }) => void;
  readonly onChangeState: (next: ArabiaHillState) => void;
  readonly onResetTopic: () => void;
}

const SIDE_OPTIONS: readonly [HillSide, string][] = [
  ['self', '己方居高'],
  ['opp', '对手居高'],
];

const ELEV_TITLE: Readonly<Record<'flat' | 'a' | 'b', string>> = {
  flat: '平地基线',
  a: '己方居高',
  b: '对手居高',
};

export function StrategyArabiaHillControls({
  core, trees, civ, opp, age, state, invalidFields, onChangeShared, onChangeState,
}: Omit<StrategyArabiaHillProps, 'onResetTopic'>) {
  const unitList = useMemo(
    () => core.units.filter((u) => unitUsableInAge(core, trees, civ, u.id, age) || u.id === state.unitId).map((u) => ({ u })),
    [core, trees, civ, age, state.unitId],
  );
  const oppUnitList = useMemo(
    () => core.units.filter((u) => unitUsableInAge(core, trees, opp, u.id, age) || u.id === state.oppUnitId).map((u) => ({ u })),
    [core, trees, opp, age, state.oppUnitId],
  );
  const selfUnit = core.unitById[state.unitId];
  const oppUnit = core.unitById[state.oppUnitId];
  const hasErr = (p: string) => invalidFields.some((f) => f.param === p);

  return (
    <section className="st-card st-controls" aria-label="高地控坡推演条件">
      <h2>控坡推演条件</h2>
      <div className="st-field-pair">
        <div className="st-field">
          <span className="st-label">己方文明</span>
          <CivPicker id="strategy-civ-self" label="己方文明" value={civ} onChange={(next) => onChangeShared({ civ: next })} compactTrigger />
        </div>
        <div className="st-field">
          <span className="st-label">对手文明</span>
          <CivPicker id="strategy-civ-opp" label="对手文明" value={opp} onChange={(next) => onChangeShared({ opp: next })} compactTrigger />
        </div>
      </div>

      <div className="st-field">
        <span className="st-label">时代</span>
        <AgePicker
          id="strategy-age"
          label="时代"
          variant="inline"
          value={String(age)}
          options={buildAgeOptions([2, 3, 4])}
          onChange={(next) => onChangeShared({ age: Number(next) as StrategyAge })}
        />
      </div>

      <div className="st-field">
        <span className="st-label">己方单位</span>
        <UnitPicker
          id="st-hill-u"
          label="己方单位"
          civ={civ}
          value={selfUnit}
          list={unitList}
          rawValue={state.unitId}
          invalid={hasErr('u')}
          onChange={(u) => onChangeState({ ...state, unitId: u.id })}
        />
      </div>

      <div className="st-field">
        <span className="st-label">对手单位</span>
        <UnitPicker
          id="st-hill-ou"
          label="对手单位"
          civ={opp}
          value={oppUnit}
          list={oppUnitList}
          rawValue={state.oppUnitId}
          invalid={hasErr('ou')}
          onChange={(u) => onChangeState({ ...state, oppUnitId: u.id })}
        />
      </div>

      <div className="st-field">
        <span className="st-label">高地优势方</span>
        <div className="st-seg-row" role="group" aria-label="高地优势方">
          {SIDE_OPTIONS.map(([val, label]) => (
            <button
              key={val}
              type="button"
              className="st-chip"
              aria-pressed={state.hillSide === val}
              onClick={() => onChangeState({ ...state, hillSide: val })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <p className="st-muted-xs">按 1 对 1 零科技基础面板同步计算平地、己方居高与对手居高三组终局。</p>
    </section>
  );
}

export function StrategyArabiaHillResults({
  core, trees, civ, opp, age, state, invalidFields, onResetTopic,
}: Pick<StrategyArabiaHillProps, 'core' | 'trees' | 'civ' | 'opp' | 'age' | 'state' | 'invalidFields' | 'onResetTopic'>) {
  const blocked = invalidFields.length > 0;
  const selfZh = civByEn(civ)?.zh ?? civ;
  const oppZh = civByEn(opp)?.zh ?? opp;
  const res = useMemo(
    () => (blocked ? null : computeArabiaHill(state, civ, opp, age, core, trees)),
    [blocked, state, civ, opp, age, core, trees],
  );

  if (blocked || !res) {
    return (
      <section className="st-card" aria-label="控坡结果">
        <h2>控坡结果</h2>
        <p className="st-note-warn">条件无效，已暂停结果计算。请修正上方提示或恢复默认。</p>
        <button type="button" className="st-btn st-btn-secondary" onClick={onResetTopic}>恢复默认条件</button>
      </section>
    );
  }
  if (!res.ok || !res.scenarios || !res.activeScenario) {
    return (
      <section className="st-card" aria-label="控坡结果">
        <h2>控坡结果</h2>
        <p className="st-note-warn">{res.unavailableReason ?? '当前单位不可用。'}</p>
        <button type="button" className="st-btn st-btn-secondary" onClick={onResetTopic}>恢复默认条件</button>
      </section>
    );
  }

  const active = res.activeScenario;
  const hpText = active.hpLeftA !== null && active.hpLeftB !== null
    ? `${fmt2(active.hpLeftA)} / ${fmt2(active.hpLeftB)}`
    : '—';

  return (
    <section className="st-card" aria-label="高地控坡三态对比">
      <h2>高地控坡三态对比</h2>
      <div className="st-kpi-main">
        <span className="st-kpi-kicker">{ELEV_TITLE[active.elevation]} · {selfZh} {res.selfUnit?.zh} 对 {oppZh} {res.oppUnit?.zh}</span>
        <span className="st-kpi-val num nw">{active.simStatus === 'win' ? hpText : active.summaryText}</span>
        <span className="st-kpi-sub">{active.summaryText}</span>
      </div>
      <p className="st-note-info">{res.flatBaselineDiffNote}</p>

      <div className="st-table-wrap" tabIndex={0}>
        <table className="st-table">
          <caption>平地、己方居高与对手居高对照</caption>
          <thead>
            <tr>
              <th>场景</th>
              <th>伤害倍率（己/敌）</th>
              <th>单击伤害（己/敌）</th>
              <th>击杀次数（己/敌）</th>
              <th>余血与终局</th>
            </tr>
          </thead>
          <tbody>
            {res.scenarios.map((sc) => {
              const isSelected = sc.elevation === active.elevation;
              const htkA = Number.isFinite(sc.htkAB) ? String(sc.htkAB) : '—';
              const htkB = Number.isFinite(sc.htkBA) ? String(sc.htkBA) : '—';
              return (
                <tr key={sc.elevation} className={isSelected ? 'is-selected' : undefined}>
                  <td><strong>{ELEV_TITLE[sc.elevation]}</strong></td>
                  <td><span className="num nw">×{fmt2(sc.kAB)} / ×{fmt2(sc.kBA)}</span></td>
                  <td><span className="num nw">{fmt2(sc.dmgAB)} / {fmt2(sc.dmgBA)}</span></td>
                  <td><span className="num nw">{htkA} / {htkB}</span></td>
                  <td>{sc.summaryText}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
