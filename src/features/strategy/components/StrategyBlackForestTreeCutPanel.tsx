/** 黑森林专题二「薄林切林」纯单方控制与结果懒加载面板（issue 2666）。 */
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
  readonly age: StrategyAge;
  readonly state: BfTreeCutState;
  readonly invalidFields: readonly StrategyInvalidField[];
  readonly onChangeShared: (patch: { civ?: string; age?: StrategyAge }) => void;
  readonly onChangeState: (next: BfTreeCutState) => void;
  readonly onPatchQuery?: (patch: Readonly<Record<string, string | undefined>>, note?: string) => void;
  readonly onResetTopic: () => void;
}

const fmtSec = (sec: number) => `${sec.toFixed(1)} 秒`;

export function StrategyBlackForestTreeCutControls({
  core, trees, civ, age, state, invalidFields, onChangeShared, onChangeState, onPatchQuery,
}: Omit<StrategyBlackForestTreeCutProps, 'model' | 'size' | 'onResetTopic'>) {
  const routes = useMemo(() => listTreeCutRoutesForCivAge(core, trees, civ, age), [core, trees, civ, age]);
  const selectedId = state.unitId ?? routes[0]?.unitId ?? null;
  const hasErr = (p: string) => invalidFields.some((f) => f.param === p);

  const pickRoute = (unitId: number) => {
    if (onPatchQuery) onPatchQuery({ u: String(unitId) });
    else onChangeState({ unitId });
  };

  return (
    <section className="st-card st-controls" aria-label="薄林切林条件">
      <h2>薄林切林条件</h2>
      <div className="st-field">
        <span className="st-label">己方文明</span>
        <CivPicker id="strategy-civ-self" label="己方文明" value={civ} onChange={(next) => onChangeShared({ civ: next })} compactTrigger fixedPopover />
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
          <div id="st-treecut-u" className="st-chip-wrap" role="group" aria-label="切林路线">
            {routes.map((r) => (
              <button
                key={r.unitId}
                type="button"
                className="st-chip"
                aria-pressed={!hasErr('u') && selectedId === r.unitId}
                onClick={() => pickRoute(r.unitId)}
              >
                {r.unitZh}
              </button>
            ))}
          </div>
        </div>
      )}
      <p className="st-muted-xs">后林切深未知，不估算攻击次数或开路时间。</p>
    </section>
  );
}

export function StrategyBlackForestTreeCutResults({
  core, trees, model, size, civ, age, state, invalidFields, onChangeShared, onChangeState, onPatchQuery, onResetTopic,
}: Pick<StrategyBlackForestTreeCutProps, 'core' | 'trees' | 'model' | 'size' | 'civ' | 'age' | 'state' | 'invalidFields' | 'onChangeShared' | 'onChangeState' | 'onPatchQuery' | 'onResetTopic'>) {
  const blocked = invalidFields.length > 0;
  const civZh = civByEn(civ)?.zh ?? civ;
  const calInfo = useMemo(() => buildCalibrationMeta('黑森林', size, model, '最薄林壁'), [size, model]);
  const routes = useMemo(() => listTreeCutRoutesForCivAge(core, trees, civ, age), [core, trees, civ, age]);

  const pickRoute = (unitId: number) => {
    if (onPatchQuery) onPatchQuery({ u: String(unitId) });
    else onChangeState({ unitId });
  };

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
        <p className="st-note-warn">当前文明在城堡时代没有切林单位。</p>
        <div className="st-seg-row" style={{ marginTop: 10 }}>
          <button type="button" className="st-btn st-btn-secondary" onClick={() => onChangeShared({ age: 4 })}>切到帝王时代</button>
          <button type="button" className="st-btn st-btn-ghost" onClick={() => onChangeShared({ civ: 'Khmer', age: 3 })}>改用高棉</button>
        </div>
      </section>
    );
  }

  const selected = routes.find((r) => r.unitId === state.unitId) ?? routes[0]!;
  const hasUpgrade = Object.values(selected.upgradeCost).some((v) => (v ?? 0) > 0);
  const timeNote = selected.upgradeTimeSec > 0
    ? (Math.abs(selected.upgradeTimeSec - selected.upgradeBaseTimeSec) > 0.05
        ? `升级耗时 ${fmtSec(selected.upgradeTimeSec)}（基础 ${fmtSec(selected.upgradeBaseTimeSec)}）`
        : `升级耗时 ${fmtSec(selected.upgradeTimeSec)}`)
    : '';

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
          单台造价 <span className="num nw">{fmtCostShort(selected.singleUnitCost)}</span>
          {timeNote ? <> · {timeNote}</> : null} · {selected.reasonLabel}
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
                  onClick={() => pickRoute(r.unitId)}
                >
                  {isSel ? '当前检视' : '检视'}
                </button>
              </div>
              <div className="st-route-costs">
                <span>升级链：<strong className="num nw">{upgTxt}</strong>{r.upgradeTimeSec > 0 ? <>（<span className="num nw">{fmtSec(r.upgradeTimeSec)}</span>）</> : null}</span>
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
