/** 黑森林专题二「薄林切林」控制与结果懒加载面板（issue 2645）。 */
import { useMemo } from 'react';
import { civByEn, type Core } from '../../../data';
import type { MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import {
  listTreeCutRoutesForCivAge,
  type BfTreeCutState,
} from '../../../domain/strategyBlackForestTreeCut';
import { fmtCostShort } from '../../../domain/strategyMatrixHelpers';
import type { StrategyAge, StrategyInvalidField } from '../../../domain/strategyRoute';
import type { Trees } from '../../../domain/types';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { buildCalibrationMeta } from '../strategyFormatHelpers';
import '../strategy-topics.css';

export interface StrategyBlackForestTreeCutProps {
  readonly core: Core;
  readonly trees: Trees;
  readonly model: MapPhysicalModel | null;
  readonly size: MapMatchSize;
  readonly civ: string;
  readonly opp: string;
  readonly age: StrategyAge;
  readonly state: BfTreeCutState;
  readonly invalidFields: readonly StrategyInvalidField[];
  readonly onChangeShared: (patch: { civ?: string; opp?: string; age?: StrategyAge }) => void;
  readonly onChangeState: (next: BfTreeCutState) => void;
  readonly onResetTopic: () => void;
}

export function StrategyBlackForestTreeCutControls({
  core, trees, civ, opp, age, state, onChangeShared, onChangeState,
}: Omit<StrategyBlackForestTreeCutProps, 'model' | 'size' | 'invalidFields' | 'onResetTopic'>) {
  const routes = useMemo(() => listTreeCutRoutesForCivAge(core, trees, civ, age), [core, trees, civ, age]);
  const selectedId = state.unitId ?? routes[0]?.unitId ?? null;

  return (
    <section className="st-card st-controls" aria-label="薄林切林条件">
      <h2>薄林切林条件</h2>
      <div className="st-field-pair">
        <div className="st-field">
          <span className="st-label">切林文明</span>
          <CivPicker id="strategy-civ-self" label="切林文明" value={civ} onChange={(next) => onChangeShared({ civ: next })} compactTrigger />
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
          options={buildAgeOptions([3, 4])}
          onChange={(next) => onChangeShared({ age: Number(next) as StrategyAge })}
        />
      </div>

      {routes.length > 0 && (
        <div className="st-field">
          <span className="st-label">检视切林路线</span>
          <div className="st-chip-wrap" role="group" aria-label="切林路线">
            {routes.map((r) => (
              <button
                key={r.unitId}
                type="button"
                className="st-chip"
                aria-pressed={selectedId === r.unitId}
                onClick={() => onChangeState({ unitId: r.unitId })}
              >
                {r.unitZh}
              </button>
            ))}
          </div>
        </div>
      )}
      <p className="st-muted-xs">薄林切林深度样本仍未知，仅展示已核实路线与文明折扣造价，不估算发数与开路耗时。</p>
    </section>
  );
}

export function StrategyBlackForestTreeCutResults({
  core, trees, model, size, civ, age, state, invalidFields, onChangeShared, onChangeState, onResetTopic,
}: Pick<StrategyBlackForestTreeCutProps, 'core' | 'trees' | 'model' | 'size' | 'civ' | 'age' | 'state' | 'invalidFields' | 'onChangeShared' | 'onChangeState' | 'onResetTopic'>) {
  const blocked = invalidFields.length > 0;
  const civZh = civByEn(civ)?.zh ?? civ;
  const calInfo = useMemo(() => buildCalibrationMeta('黑森林', size, model, '最薄林壁'), [size, model]);
  const routes = useMemo(() => listTreeCutRoutesForCivAge(core, trees, civ, age), [core, trees, civ, age]);

  if (blocked) {
    return (
      <section className="st-card" aria-label="切林路线结果">
        <h2>切林路线与费用</h2>
        <p className="st-note-warn">条件无效，已暂停结果计算。请修正上方提示或恢复默认。</p>
        <button type="button" className="st-btn st-btn-secondary" onClick={onResetTopic}>恢复默认条件</button>
      </section>
    );
  }

  if (routes.length === 0) {
    return (
      <section className="st-card" aria-label="切林路线结果">
        <h2>切林路线与费用</h2>
        {calInfo.warningLines.length > 0 && (
          <p className="st-sample-alert" role="note">{calInfo.warningLines.join(' ')}</p>
        )}
        <p className="st-note-warn">{civZh}在城堡时代没有已核实的切林路线。</p>
        <div className="st-seg-row" style={{ marginTop: 10 }}>
          <button type="button" className="st-btn st-btn-secondary" onClick={() => onChangeShared({ age: 4 })}>查看帝王时代</button>
          <button type="button" className="st-btn st-btn-ghost" onClick={() => onChangeShared({ civ: 'Khmer', age: 3 })}>改用高棉</button>
        </div>
      </section>
    );
  }

  const selected = routes.find((r) => r.unitId === state.unitId) ?? routes[0]!;
  const hasUpgrade = Object.values(selected.upgradeCost).some((v) => (v ?? 0) > 0);

  return (
    <section className="st-card" aria-label="切林路线与费用">
      <h2>切林路线与费用</h2>
      {calInfo.warningLines.length > 0 && (
        <p className="st-sample-alert" role="note">{calInfo.warningLines.join(' ')}</p>
      )}
      <div className="st-kpi-main">
        <span className="st-kpi-kicker">{civZh} · {selected.unitZh}</span>
        <span className="st-kpi-val num nw">{hasUpgrade ? fmtCostShort(selected.upgradeCost) : '无需升级'}</span>
        <span className="st-kpi-sub">
          单台造价 <span className="num nw">{fmtCostShort(selected.singleUnitCost)}</span> · {selected.reasonLabel}
        </span>
      </div>

      <div className="st-route-list">
        {routes.map((r) => {
          const isSel = r.unitId === selected.unitId;
          const upgTxt = Object.values(r.upgradeCost).some((v) => (v ?? 0) > 0) ? fmtCostShort(r.upgradeCost) : '无需升级';
          return (
            <article key={r.unitId} className={`st-route-row${isSel ? ' is-selected' : ''}`}>
              <div className="st-route-head">
                <strong>{r.unitZh}</strong>
                <button
                  type="button"
                  className="st-mini-btn"
                  aria-pressed={isSel}
                  onClick={() => onChangeState({ unitId: r.unitId })}
                >
                  {isSel ? '当前检视' : '检视'}
                </button>
              </div>
              <div className="st-route-costs">
                <span>升级链：<strong className="num nw">{upgTxt}</strong></span>
                <span>单台：<strong className="num nw">{fmtCostShort(r.singleUnitCost)}</strong></span>
              </div>
              <span className="st-muted-xs">切林依据：{r.reasonLabel}</span>
            </article>
          );
        })}
      </div>
    </section>
  );
}
