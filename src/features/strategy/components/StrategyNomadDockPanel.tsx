/** 游牧专题一「抢海渔业账」纯单方控制与结果懒加载面板（issue 2666）。 */
import { useMemo } from 'react';
import { civByEn, type Core } from '../../../data';
import type { MapPhysicalModel } from '../../../domain/mapModelTypes';
import {
  computeNomadDock,
  resolveNomadFishSampleDist,
  type FishDistanceTier,
  type NomadDockState,
} from '../../../domain/strategyNomadDock';
import type { StrategyInvalidField } from '../../../domain/strategyRoute';
import type { Trees } from '../../../domain/types';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';
import { fmt1, fmt2 } from '../strategyFormatHelpers';
import { useStrategyNumericDraft } from '../strategyNumericDraft';
import type { StrategyLoadStatus } from '../strategyWorkbenchContract';
import '../strategy-topics.css';

export interface StrategyNomadDockProps {
  readonly core: Core;
  readonly trees: Trees;
  readonly model: MapPhysicalModel | null;
  readonly modelStatus?: StrategyLoadStatus;
  readonly onRetryModel?: () => void;
  readonly civ: string;
  readonly state: NomadDockState;
  readonly invalidFields: readonly StrategyInvalidField[];
  readonly onChangeShared: (patch: { civ?: string }) => void;
  readonly onChangeState: (next: NomadDockState) => void;
  readonly onPatchQuery?: (patch: Readonly<Record<string, string | undefined>>, note?: string) => void;
  readonly onResetTopic: () => void;
}

const TIER_LABELS: readonly [FishDistanceTier, string][] = [
  ['nearest1', '最近深海鱼'],
  ['nearest2', '第 2 近'],
  ['nearest3', '第 3 近'],
];

const fmtWood = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

export function StrategyNomadDockControls({
  model, civ, state, invalidFields, onChangeShared, onChangeState, onPatchQuery,
}: Omit<StrategyNomadDockProps, 'core' | 'trees' | 'modelStatus' | 'onRetryModel' | 'onResetTopic'>) {
  const sampleDist = resolveNomadFishSampleDist(model, state.fishTier);
  const shownDist = state.fishDist.source === 'custom' ? state.fishDist.value : sampleDist;
  const hasErr = (p: string) => invalidFields.some((f) => f.param === p);

  const patchParam = (patch: Readonly<Record<string, string | undefined>>, next: NomadDockState) => {
    if (onPatchQuery) onPatchQuery(patch);
    else onChangeState(next);
  };

  const boatsDraft = useStrategyNumericDraft({
    key: 'dock-boats', param: 'boats', fieldId: 'st-dock-boats', label: '渔船数量',
    value: state.boats, min: 1, max: 12, integer: true,
    onCommit: (boats) => patchParam({ boats: boats !== 4 ? String(boats) : undefined }, { ...state, boats }),
  });
  const distDraft = useStrategyNumericDraft({
    key: 'dock-fdist', param: 'fdist', fieldId: 'st-dock-fdist', label: '深海鱼水路距离',
    value: shownDist, min: 0, max: 100, maxDecimals: 2,
    onCommit: (v) => patchParam({ fdist: String(v), fsrc: 'custom' }, { ...state, fishDist: { value: v, source: 'custom' } }),
  });
  const minDraft = useStrategyNumericDraft({
    key: 'dock-min', param: 'min', fieldId: 'st-dock-min', label: '观察时长',
    value: state.minutes, min: 1, max: 60, integer: true,
    onCommit: (minutes) => patchParam({ min: minutes !== 10 ? String(minutes) : undefined }, { ...state, minutes }),
  });

  return (
    <section className="st-card st-controls" aria-label="抢海渔业推演条件">
      <h2>抢海渔业条件（黑暗时代）</h2>
      <div className="st-field">
        <span className="st-label">己方文明</span>
        <CivPicker id="strategy-civ-self" label="己方文明" value={civ} onChange={(next) => onChangeShared({ civ: next })} compactTrigger fixedPopover />
      </div>

      <div className="st-field">
        <label className="st-label" htmlFor="st-dock-boats">渔船数量（<span className="num nw">1–12 艘</span>）</label>
        <div className="st-stepper-row">
          <button
            type="button" className="st-step-btn" aria-label="减少渔船" disabled={state.boats <= 1}
            onClick={() => { boatsDraft.clear(); const next = Math.max(1, state.boats - 1); patchParam({ boats: next !== 4 ? String(next) : undefined }, { ...state, boats: next }); }}
          >
            <Icon name="minus" className="ic" />
          </button>
          <input
            id="st-dock-boats"
            type="text"
            inputMode="numeric"
            className="st-num-input num"
            value={boatsDraft.text}
            aria-invalid={hasErr('boats') || boatsDraft.invalid || undefined}
            onChange={(e) => boatsDraft.onChange(e.target.value)}
            onBlur={boatsDraft.onBlur}
          />
          <button
            type="button" className="st-step-btn" aria-label="增加渔船" disabled={state.boats >= 12}
            onClick={() => { boatsDraft.clear(); const next = Math.min(12, state.boats + 1); patchParam({ boats: next !== 4 ? String(next) : undefined }, { ...state, boats: next }); }}
          >
            <Icon name="plus" className="ic" />
          </button>
        </div>
      </div>

      <div className="st-field">
        <div className="st-label-row">
          <span className="st-label">深海鱼水路距离（格）</span>
          <span className={`st-source-badge${state.fishDist.source === 'sample_default' ? ' is-sample' : ''}`}>
            {state.fishDist.source === 'custom' ? '自定义' : '样本默认'}
          </span>
        </div>
        <div id="st-dock-ftier" className="st-chip-wrap" role="group" aria-label="鱼距快捷档">
          {TIER_LABELS.map(([tier, label]) => {
            const p50 = resolveNomadFishSampleDist(model, tier);
            return (
              <button
                key={tier}
                type="button"
                className="st-chip"
                aria-pressed={!hasErr('ftier') && state.fishDist.source === 'sample_default' && state.fishTier === tier}
                onClick={() => {
                  distDraft.clear();
                  patchParam(
                    { ftier: tier !== 'nearest1' ? tier : undefined, fdist: undefined, fsrc: undefined },
                    { ...state, fishTier: tier, fishDist: { value: p50, source: 'sample_default' } },
                  );
                }}
              >
                <span>{label}</span>
                {p50 !== null && <span className="num nw">{fmt2(p50)}</span>}
              </button>
            );
          })}
        </div>
        <div className="st-stepper-row">
          <input
            id="st-dock-fdist"
            type="text"
            inputMode="decimal"
            className="st-num-input num"
            value={distDraft.text}
            placeholder="读取中"
            aria-label="自定义深海鱼水路距离"
            aria-invalid={hasErr('fdist') || hasErr('fsrc') || distDraft.invalid || undefined}
            onChange={(e) => distDraft.onChange(e.target.value)}
            onBlur={distDraft.onBlur}
          />
          <span className="st-muted-xs">格（自定义后切规模保留数值）</span>
        </div>
      </div>

      <div className="st-field">
        <label className="st-label" htmlFor="st-dock-min">观察时长（<span className="num nw">1–60 分钟</span>）</label>
        <div className="st-stepper-row">
          <input
            id="st-dock-min"
            type="text"
            inputMode="numeric"
            className="st-num-input num"
            value={minDraft.text}
            aria-invalid={hasErr('min') || minDraft.invalid || undefined}
            onChange={(e) => minDraft.onChange(e.target.value)}
            onBlur={minDraft.onBlur}
          />
          <span className="st-muted-xs">分钟（自船坞完工起算）</span>
        </div>
      </div>
    </section>
  );
}

export function StrategyNomadDockResults({
  core, trees, model, modelStatus, onRetryModel, civ, state, invalidFields, onResetTopic,
}: Pick<StrategyNomadDockProps, 'core' | 'trees' | 'model' | 'modelStatus' | 'onRetryModel' | 'civ' | 'state' | 'invalidFields' | 'onResetTopic'>) {
  const blocked = invalidFields.length > 0;
  const selfZh = civByEn(civ)?.zh ?? civ;
  const res = useMemo(
    () => (blocked ? null : computeNomadDock(state, civ, model, core, trees)),
    [blocked, state, civ, model, core, trees],
  );

  if (blocked || !res) {
    return (
      <section className="st-card" aria-label="抢海渔业回本结果">
        <h2>渔业产出与省木回本</h2>
        <p className="st-note-warn">条件无效，已暂停结果计算。请修正上方提示或恢复默认。</p>
        <button type="button" className="st-btn st-btn-secondary" onClick={onResetTopic}>恢复默认条件</button>
      </section>
    );
  }

  if (!res.fishDistReady || !res.selectedMinutePoint || res.selfShipFoodPerMin === null || res.fullFleetFoodPerMin === null || res.farmersEq === null || res.woodSavedPerMin === null) {
    const isErr = modelStatus === 'error';
    return (
      <section className="st-card" aria-label="渔业产出与省木回本">
        <h2>渔业产出与省木回本</h2>
        <p className={isErr ? 'st-note-warn' : 'st-note-info'} role="status">
          {isErr
            ? '当前规模深海鱼样本加载失败，已暂停鱼距相关产出与回本计算。'
            : '正在读取当前规模深海鱼距离样本，暂不沿用其他规模读数。'}
        </p>
        {isErr && onRetryModel && (
          <button type="button" className="st-btn st-btn-secondary" style={{ marginTop: 10 }} onClick={onRetryModel}>
            重试加载样本
          </button>
        )}
      </section>
    );
  }

  return (
    <section className="st-card" aria-label="渔业产出与省木回本">
      <h2>渔业产出与省木回本</h2>
      <div className="st-kpi-main">
        <span className="st-kpi-kicker">{selfZh} · 总木耗 <span className="num nw">{fmtWood(res.totalWoodInvest)} 木</span>（船坞 <span className="num nw">{fmtWood(res.dockWood)}</span> + <span className="num nw">{state.boats} 艘</span>渔船）</span>
        <span className="st-kpi-val num nw">
          {res.paybackMinutes !== null ? `${fmt2(res.paybackMinutes)} 分钟回本` : '暂时无法估算回本时间。'}
        </span>
        <span className="st-kpi-sub">
          满员 <span className="num nw">{fmt2(res.fullFleetFoodPerMin)} 食/分</span> · 折首圈农田 <span className="num nw">{fmt2(res.farmersEq)} 名农民</span> · 每分省 <span className="num nw">{fmt2(res.woodSavedPerMin)} 木</span>
        </span>
      </div>

      <p className="st-muted-xs" style={{ marginBottom: 8 }}>
        通用黑暗基线对照：<span className="num nw">{res.baselineTotalWood} 木</span> / <span className="num nw">{res.baselineShipFoodPerMin !== null ? `${fmt2(res.baselineShipFoodPerMin)} 食/分` : '—'}</span> / 回本 <span className="num nw">{res.baselinePaybackMinutes !== null ? `${fmt2(res.baselinePaybackMinutes)} 分` : '—'}</span>（单船训练 <span className="num nw">{fmt2(res.trainTimeSec)} 秒</span>）。
      </p>

      {res.selfShipGoldPerMin > 0 && (
        <p className="st-note-info" style={{ marginBottom: 8 }}>
          单船副产 <span className="num nw">{fmt2(res.selfShipGoldPerMin)} 金/分</span>，单独列示，不计入省木回本。
        </p>
      )}
      {res.isVikingsNoWoodDiscount && (
        <p className="st-note-info" style={{ marginBottom: 8 }}>黑暗时代船坞和渔船均无木材折扣。</p>
      )}
      {res.isMalayFishTrapNote && (
        <p className="st-note-info" style={{ marginBottom: 8 }}>封建时代解锁养鱼场，每座 <span className="num nw">66.5 木</span>，产量 <span className="num nw">2,130 食</span>。未计入黑暗时代回本。</p>
      )}

      <div className="st-eq-grid">
        <div className="st-eq-cell">
          <span className="st-muted-xs">单船深海鱼产出</span>
          <strong className="num nw">{fmt2(res.selfShipFoodPerMin)} 食/分</strong>
        </div>
        <div className="st-eq-cell">
          <span className="st-muted-xs">首圈农田基线</span>
          <strong className="num nw">{fmt2(res.firstRingFarmRatePerMin)} 食/分</strong>
        </div>
        <div className="st-eq-cell">
          <span className="st-muted-xs"><span className="num nw">{state.minutes} 分钟</span>累计鱼食</span>
          <strong className="num nw">{fmt1(res.selectedMinutePoint.extraFishFood)} 食</strong>
        </div>
      </div>

      <div className="st-table-wrap" tabIndex={0}>
        <table className="st-table">
          <caption>出海时间线（累计船秒与额外鱼食）</caption>
          <thead>
            <tr>
              <th>时长</th>
              <th>累计船秒</th>
              <th>额外鱼食</th>
              <th>折算省木</th>
            </tr>
          </thead>
          <tbody>
            {res.timeline.map((pt) => (
              <tr key={pt.minute} className={pt.minute === state.minutes ? 'is-selected' : undefined}>
                <td><span className="num nw">{pt.minute} 分钟</span></td>
                <td><span className="num nw">{fmt1(pt.shipSeconds)} 秒</span></td>
                <td><span className="num nw">{fmt1(pt.extraFishFood)} 食</span></td>
                <td><span className="num nw">{fmt1(pt.woodSavedEq)} 木</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="st-table-wrap" tabIndex={0} style={{ marginTop: 14 }}>
        <table className="st-table">
          <caption>重点文明对照（瓦兰吉副产黄金单独列示，不并入回本）</caption>
          <thead>
            <tr>
              <th>文明</th>
              <th>总木耗</th>
              <th>单船鱼食/分</th>
              <th>回本时间</th>
              <th>副产金/分</th>
            </tr>
          </thead>
          <tbody>
            {res.compareCivRows.map((row) => (
              <tr key={row.civEn} className={row.civEn === civ ? 'is-selected' : undefined}>
                <td><strong>{row.civZh}</strong></td>
                <td><span className="num nw">{fmtWood(row.totalWood)} 木</span></td>
                <td><span className="num nw">{row.foodPerShipPerMin !== null ? `${fmt2(row.foodPerShipPerMin)} 食` : '—'}</span></td>
                <td><span className="num nw">{row.paybackMinutes !== null ? `${fmt2(row.paybackMinutes)} 分` : '—'}</span></td>
                <td><span className="num nw">{row.goldPerShipPerMin !== null && row.goldPerShipPerMin > 0 ? `${fmt2(row.goldPerShipPerMin)} 金` : '—'}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
