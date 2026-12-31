/** 游牧专题一「抢海渔业账与省木回本」纯单方控制与结论先行面板（issue 2666 / issue 2683）。 */
import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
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
import { buildNomadDockTimelineData } from './nomadDockTimeline';
import { StrategyTimelineChart } from './StrategyTimelineChart';
import '../strategy-topics.css';
import '../strategy-bf-nomad.css';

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
  readonly onFocusFishDist?: () => void;
}

const TIER_LABELS: readonly [FishDistanceTier, string][] = [
  ['nearest1', '最近'],
  ['nearest2', '第 2 近'],
  ['nearest3', '第 3 近'],
];

const fmtWood = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

function rawInvalidDisplayValue(searchParams: URLSearchParams, param: string, hasErr: boolean): string | null {
  if (!hasErr) return null;
  const vals = searchParams.getAll(param);
  return vals.length === 1 ? (vals[0] ?? '') : vals.length > 1 ? vals.join(', ') : null;
}

export function StrategyNomadDockControls({
  model, civ, state, invalidFields, onChangeShared, onChangeState, onPatchQuery,
}: Omit<StrategyNomadDockProps, 'core' | 'trees' | 'modelStatus' | 'onRetryModel' | 'onResetTopic' | 'onFocusFishDist'>) {
  const [searchParams] = useSearchParams();
  const sampleDist = resolveNomadFishSampleDist(model, state.fishTier);
  const shownDist = state.fishDist.source === 'custom' ? state.fishDist.value : sampleDist;
  const hasErr = (p: string) => invalidFields.some((f) => f.param === p);

  const patchParam = (patch: Readonly<Record<string, string | undefined>>, next: NomadDockState) => {
    if (onPatchQuery) onPatchQuery(patch);
    else onChangeState(next);
  };

  const boatsDraft = useStrategyNumericDraft({
    key: 'dock-boats', param: 'boats', fieldId: 'st-dock-boats', label: '渔船数量',
    value: state.boats, displayValue: rawInvalidDisplayValue(searchParams, 'boats', hasErr('boats')), min: 1, max: 12, integer: true,
    onCommit: (boats) => patchParam({ boats: boats !== 4 ? String(boats) : undefined }, { ...state, boats }),
  });
  const distDraft = useStrategyNumericDraft({
    key: 'dock-fdist', param: 'fdist', fieldId: 'st-dock-fdist', label: '深海鱼水路距离',
    value: shownDist, displayValue: rawInvalidDisplayValue(searchParams, 'fdist', hasErr('fdist')), min: 0, max: 100, maxDecimals: 2,
    onCommit: (v) => patchParam({ fdist: String(v), fsrc: 'custom' }, { ...state, fishDist: { value: v, source: 'custom' } }),
  });
  const minDraft = useStrategyNumericDraft({
    key: 'dock-min', param: 'min', fieldId: 'st-dock-min', label: '观察时长',
    value: state.minutes, displayValue: rawInvalidDisplayValue(searchParams, 'min', hasErr('min')), min: 1, max: 60, integer: true,
    onCommit: (minutes) => patchParam({ min: minutes !== 10 ? String(minutes) : undefined }, { ...state, minutes }),
  });

  return (
    <section className="st-card st-controls" aria-label="抢海渔业推演条件">
      <h2>我的条件</h2>
      <p className="st-muted-xs">黑暗时代 · 1 座船坞</p>
      <div className="st-field">
        <span className="st-label">己方文明</span>
        <CivPicker id="strategy-civ-self" label="己方文明" value={civ} onChange={(next) => onChangeShared({ civ: next })} compactTrigger fixedPopover />
      </div>

      <div className="st-field">
        <label className="st-label" htmlFor="st-dock-boats">渔船数量（艘）</label>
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
          <span className="st-muted-xs num nw">1–12 艘</span>
        </div>
      </div>

      <div className="st-field">
        <div className="st-label-row">
          <label className="st-label" htmlFor="st-dock-fdist">深海鱼水路距离（格）</label>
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
                aria-label={p50 !== null ? `${label}，${fmt2(p50)} 格` : label}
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
            placeholder="填写格数"
            aria-invalid={hasErr('fdist') || hasErr('fsrc') || distDraft.invalid || undefined}
            onChange={(e) => distDraft.onChange(e.target.value)}
            onBlur={distDraft.onBlur}
          />
          <span className="st-muted-xs">自定义后切规模保留</span>
        </div>
      </div>

      <div className="st-field">
        <label className="st-label" htmlFor="st-dock-min">观察时长（分钟）</label>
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
          <span className="st-muted-xs">范围 <span className="num nw">1–60 分钟</span></span>
        </div>
      </div>
    </section>
  );
}

export function StrategyNomadDockResults({
  core, trees, model, modelStatus, onRetryModel, civ, state, invalidFields, onChangeState, onPatchQuery, onResetTopic, onFocusFishDist,
}: Pick<StrategyNomadDockProps, 'core' | 'trees' | 'model' | 'modelStatus' | 'onRetryModel' | 'civ' | 'state' | 'invalidFields' | 'onChangeState' | 'onPatchQuery' | 'onResetTopic' | 'onFocusFishDist'>) {
  const blocked = invalidFields.length > 0;
  const selfZh = civByEn(civ)?.zh ?? civ;
  const minInvalid = invalidFields.some((f) => f.param === 'min');
  const res = useMemo(
    () => (blocked ? null : computeNomadDock(state, civ, model, core, trees)),
    [blocked, state, civ, model, core, trees],
  );

  const timelineData = useMemo(() => {
    if (!res || !res.fishDistReady || res.selfShipFoodPerMin === null) return null;
    return buildNomadDockTimelineData({
      boats: state.boats,
      trainTimeSec: res.trainTimeSec,
      selfShipFoodPerMin: res.selfShipFoodPerMin,
      farmWood: res.farmWood,
      farmFood: res.farmFood,
      totalWoodInvest: res.totalWoodInvest,
      paybackMinutes: res.paybackMinutes,
      selectedMinutes: state.minutes,
    });
  }, [res, state.boats, state.minutes]);

  if (blocked || !res) {
    return (
      <section className="st-answer-hero" aria-label="渔业产出与省木回本">
        <p className="st-answer-kicker">抢海渔业账与省木回本</p>
        <p className="st-answer-headline">{minInvalid ? '观察时长超出范围' : '存在无效条件，已暂停计算'}</p>
        <p className="st-answer-sub">
          {minInvalid
            ? '观察时长须在 1–60 分钟之间。已保留其他条件。请修正时长后再复制方案或打开相关工具。'
            : '已保留其他条件。请修正条件后再复制方案或打开相关工具。'}
        </p>
        <div>
          <button type="button" className="st-btn st-btn-secondary" onClick={onResetTopic}>恢复默认条件</button>
        </div>
      </section>
    );
  }

  if (
    !res.fishDistReady
    || !res.selectedMinutePoint
    || res.selfShipFoodPerMin === null
    || res.fullFleetFoodPerMin === null
    || res.farmersEq === null
    || res.woodSavedPerMin === null
    || !timelineData
  ) {
    const isErr = modelStatus === 'error';
    const emptyMsg = isErr
      ? '当前规模深海鱼样本加载失败，已暂停鱼距相关产出与回本计算。'
      : `缺少同规模鱼距样本。1 座船坞与 ${state.boats} 艘渔船仍需 ${fmtWood(res.totalWoodInvest)} 木。`;
    return (
      <>
        <section className="st-answer-hero" aria-label="渔业产出与省木回本">
          <p className="st-answer-kicker">{selfZh} · 黑暗时代 · 1 座船坞</p>
          <p className="st-answer-headline">暂时无法计算回本</p>
          <p className="st-answer-sub" role="status">
            {emptyMsg} 请填写水路距离，或换一个鱼距档位。
          </p>
          <div className="st-answer-kpis">
            <div className="st-answer-kpi">
              <span className="st-answer-kpi-label">初始木耗</span>
              <strong className="st-answer-kpi-val num nw">{fmtWood(res.totalWoodInvest)} 木</strong>
              <span className="st-answer-kpi-sub">
                船坞 <span className="num nw">{fmtWood(res.dockWood)} 木</span> + <span className="num nw">{state.boats} 艘</span>×<span className="num nw">{fmtWood(res.boatWood)} 木</span>
              </span>
            </div>
            <div className="st-answer-kpi">
              <span className="st-answer-kpi-label">单船训练</span>
              <strong className="st-answer-kpi-val num nw">{fmt2(res.trainTimeSec)} 秒</strong>
              <span className="st-answer-kpi-sub">黑暗时代确定值</span>
            </div>
            <div className="st-answer-kpi">
              <span className="st-answer-kpi-label">深海鱼水路</span>
              <strong className="st-answer-kpi-val">缺样本</strong>
              <span className="st-answer-kpi-sub">暂不沿用其他规模</span>
            </div>
          </div>
          <div className="st-seg-row">
            {onFocusFishDist && (
              <button type="button" className="st-btn st-btn-secondary" onClick={onFocusFishDist}>
                填写水路距离
              </button>
            )}
            {isErr && onRetryModel && (
              <button type="button" className="st-btn st-btn-ghost" onClick={onRetryModel}>
                重试加载样本
              </button>
            )}
          </div>
        </section>

        <StrategyTimelineChart
          id="dock-timeline-chart"
          title="累计省木"
          subtitle="实心小点为下水时刻，横虚线为初始木耗。"
          yUnitLabel="木"
          xOriginLabel="船坞完工"
          interpolation="piecewise-linear"
          points={[]}
          selectedX={state.minutes * 60}
          emptyState={{
            reason: '缺少水路距离样本，暂不绘制省木曲线。',
            ...(onFocusFishDist ? { actionLabel: '填写水路距离', onAction: onFocusFishDist } : {}),
          }}
        />
      </>
    );
  }

  const selPt = res.selectedMinutePoint;
  const obsGap = res.totalWoodInvest - selPt.woodSavedEq;
  const dockDiscountPct = res.baselineDockWood > 0 ? Math.round((1 - res.dockWood / res.baselineDockWood) * 100) : 0;
  const maliRow = res.compareCivRows.find((r) => r.civEn === 'Malians');
  const isVikingsDefaultTieThird = civ === 'Vikings'
    && res.teamDockDiscountApplied
    && model?.matchSize === '1v1'
    && state.fishTier === 'nearest1'
    && state.fishDist.source === 'sample_default'
    && state.boats === 4
    && res.effectiveFishDist !== null
    && Math.abs(res.effectiveFishDist - 3.71) < 1e-6
    && res.paybackMinutes !== null
    && maliRow?.paybackMinutes !== null
    && maliRow?.paybackMinutes !== undefined
    && Math.abs(res.paybackMinutes - maliRow.paybackMinutes) < 1e-9;
  const handleSelectMinute = (pt: { readonly selectable: boolean; readonly commitValue?: number }) => {
    if (!pt.selectable || pt.commitValue === undefined) return;
    const nextMin = Math.min(60, Math.max(1, Math.round(pt.commitValue)));
    if (onPatchQuery) onPatchQuery({ min: nextMin !== 10 ? String(nextMin) : undefined });
    else onChangeState({ ...state, minutes: nextMin });
  };

  return (
    <>
      <section className="st-answer-hero" aria-label="渔业产出与省木回本">
        <p className="st-answer-kicker">
          {selfZh} · 黑暗时代 · 1 座船坞 · <span className="num nw">{state.boats} 艘</span>渔船 · 水路{' '}
          <span className="num nw">{res.effectiveFishDist !== null ? `${fmt2(res.effectiveFishDist)} 格` : '—'}</span>
        </p>
        <p className="st-answer-headline">
          {res.paybackMinutes !== null ? (
            <>约 <span className="st-answer-em num nw">{fmt2(res.paybackMinutes)} 分钟</span>省回木耗</>
          ) : (
            '暂时无法计算回本'
          )}
        </p>
        <p className="st-answer-sub">船坞完工起算，满员每分钟产出：</p>
        <p className="st-nm-rate-row">
          <strong className="num nw">{fmt2(res.fullFleetFoodPerMin)} 食/分</strong>
          <span className="st-muted-xs">单船 <span className="num nw">{fmt2(res.selfShipFoodPerMin)} 食/分</span></span>
        </p>
        {res.selfShipGoldPerMin > 0 && (
          <span className="st-nm-side-badge">
            附产 <span className="num nw">+{fmt2(res.selfShipGoldPerMin)} 金/分/船</span>，不抵木耗
          </span>
        )}
        {res.teamDockDiscountApplied && (
          <p className="st-note-info">
            黑暗时代起，团队加成让船坞省木 <span className="num nw">{dockDiscountPct}%</span>，实付{' '}
            <span className="num nw">{fmtWood(res.dockWood)} 木</span>。渔船仍为{' '}
            <span className="num nw">{fmtWood(res.boatWood)} 木</span>。
            {isVikingsDefaultTieThird && (
              <>
                <span className="num nw">4 船</span>回本与马里并列<span className="num nw">第 3 快</span>。
              </>
            )}
          </p>
        )}
        {res.isMalayFishTrapNote && (
          <p className="st-note-info">马来养鱼场从封建时代起可用，未计入本题。</p>
        )}
        <div className="st-answer-kpis">
          <div className="st-answer-kpi">
            <span className="st-answer-kpi-label">初始木耗</span>
            <strong className="st-answer-kpi-val num nw">{fmtWood(res.totalWoodInvest)} 木</strong>
            <span className="st-answer-kpi-sub">
              船坞 <span className="num nw">{fmtWood(res.dockWood)}</span> + <span className="num nw">{state.boats}×{fmtWood(res.boatWood)}</span>
            </span>
          </div>
          <div className="st-answer-kpi">
            <span className="st-answer-kpi-label">相当于农夫</span>
            <strong className="st-answer-kpi-val num nw">{fmt2(res.farmersEq)} 人</strong>
            <span className="st-answer-kpi-sub">
              首圈 <span className="num nw">{fmt2(res.firstRingFarmRatePerMin)} 食/分</span>
            </span>
          </div>
          <div className="st-answer-kpi">
            <span className="st-answer-kpi-label">当前观察 <span className="num nw">{state.minutes} 分</span></span>
            <strong className="st-answer-kpi-val num nw">{fmt1(selPt.woodSavedEq)} 木</strong>
            <span className="st-answer-kpi-sub">
              {Math.abs(obsGap) < 0.05
                ? '已收回木耗'
                : obsGap > 0
                  ? <>还差 <span className="num nw">{fmt1(obsGap)} 木</span></>
                  : <>已多省 <span className="num nw">{fmt1(Math.abs(obsGap))} 木</span></>}
            </span>
          </div>
        </div>
      </section>

      <StrategyTimelineChart
        id="dock-timeline-chart"
        title="累计省木"
        subtitle="实心小点为下水时刻，横虚线为初始木耗。"
        yUnitLabel="木"
        xOriginLabel="船坞完工"
        interpolation="piecewise-linear"
        points={timelineData.points}
        xTicks={timelineData.xTicks}
        thresholds={timelineData.thresholds}
        markers={timelineData.markers}
        selectedX={timelineData.selectedX}
        selectedPointId="selected"
        onSelectPoint={handleSelectMinute}
        tableToggleLabel="查看逐点读数"
      />

      <section className="st-card" aria-label="出海明细">
        <h2>出海明细</h2>
        <p className="st-muted-xs">从船坞完工算起，每艘渔船按训练耗时 <span className="num nw">{fmt2(res.trainTimeSec)} 秒</span>阶梯下水。</p>
        <div className="st-table-wrap" tabIndex={0}>
          <table className="st-table">
            <caption>出海明细（5 / 10 / 15 / 当前观察分钟）</caption>
            <thead>
              <tr>
                <th scope="col">经过</th>
                <th scope="col">累计船秒</th>
                <th scope="col">累计鱼食</th>
                <th scope="col">省木</th>
              </tr>
            </thead>
            <tbody>
              {res.timeline.map((pt) => (
                <tr key={pt.minute} className={pt.minute === state.minutes ? 'is-selected' : undefined}>
                  <th scope="row"><span className="num nw">{pt.minute} 分钟</span></th>
                  <td><span className="num nw">{fmt1(pt.shipSeconds)} 秒</span></td>
                  <td><span className="num nw">{fmt1(pt.extraFishFood)} 食</span></td>
                  <td><span className="num nw">{fmt1(pt.woodSavedEq)} 木</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="st-card" aria-label="怎么折成木料">
        <h2>怎么折成木料</h2>
        <p className="st-muted">
          按无加成农田 <span className="num nw">{fmtWood(res.farmWood)} 木</span>产{' '}
          <span className="num nw">{fmtWood(res.farmFood)} 食</span>折算省木，满员每分钟折省{' '}
          <span className="num nw">{fmt2(res.woodSavedPerMin)} 木</span>。
        </p>
        <p className="st-muted-xs" style={{ marginTop: 6 }}>
          通用黑暗白板参考（同船数同水路）：<span className="num nw">{fmtWood(res.baselineTotalWood)} 木</span> · 单船{' '}
          <span className="num nw">{res.baselineShipFoodPerMin !== null ? `${fmt2(res.baselineShipFoodPerMin)} 食/分` : '—'}</span> · 回本{' '}
          <span className="num nw">{res.baselinePaybackMinutes !== null ? `${fmt2(res.baselinePaybackMinutes)} 分` : '—'}</span>。
        </p>
      </section>
    </>
  );
}
