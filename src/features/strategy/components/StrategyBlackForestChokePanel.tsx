/** 黑森林专题一「窄口封墙决战」纯单方控制与结果懒加载面板（issue 2666）。 */
import { useMemo } from 'react';
import { civByEn, type Core } from '../../../data';
import type { MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import {
  BF_CHOKE_WIDTH_PRESETS,
  computeBfChoke,
  type BfChokeState,
  type ChokeWallKind,
} from '../../../domain/strategyBlackForestChoke';
import { buildingUsableInAge } from '../../../domain/strategyMatrixHelpers';
import type { StrategyAge, StrategyInvalidField } from '../../../domain/strategyRoute';
import type { Trees } from '../../../domain/types';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';
import { buildCalibrationMeta, fmt2 } from '../strategyFormatHelpers';
import { useStrategyNumericDraft } from '../strategyNumericDraft';
import '../strategy-topics.css';

export interface StrategyBlackForestChokeProps {
  readonly core: Core;
  readonly trees: Trees;
  readonly model: MapPhysicalModel | null;
  readonly size: MapMatchSize;
  readonly civ: string;
  readonly age: StrategyAge;
  readonly state: BfChokeState;
  readonly invalidFields: readonly StrategyInvalidField[];
  readonly onChangeShared: (patch: { civ?: string; age?: StrategyAge }) => void;
  readonly onChangeState: (next: BfChokeState) => void;
  readonly onPatchQuery?: (patch: Readonly<Record<string, string | undefined>>, note?: string) => void;
  readonly onResetTopic: () => void;
}

const WALL_OPTIONS: readonly [ChokeWallKind, string][] = [
  ['stone', '石墙'],
  ['palisade', '木栅栏'],
];

const fmtCost = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

export function StrategyBlackForestChokeControls({
  core, trees, civ, age, state, invalidFields, model, onChangeShared, onChangeState, onPatchQuery,
}: Omit<StrategyBlackForestChokeProps, 'size' | 'onResetTopic'>) {
  const sampleW = model?.chokepointProfile?.mainChokeWidthTiles?.p50;
  const shownW = state.width.source === 'custom' ? state.width.value : (typeof sampleW === 'number' ? Math.min(12, Math.max(5, Math.round(sampleW))) : null);
  const stoneUsable = buildingUsableInAge(core, trees, civ, 117, age);
  const hasErr = (p: string) => invalidFields.some((f) => f.param === p);

  const patchWidth = (w: number | null) => {
    if (onPatchQuery) onPatchQuery(w === null ? { w: undefined, wsrc: undefined } : { w: String(w), wsrc: 'custom' });
    else onChangeState({ ...state, width: { value: w, source: w === null ? 'sample_default' : 'custom' } });
  };
  const patchWall = (wall: ChokeWallKind) => {
    if (onPatchQuery) onPatchQuery({ wall: wall !== 'stone' ? wall : undefined });
    else onChangeState({ ...state, wall });
  };
  const patchBuilders = (b: number) => {
    if (onPatchQuery) onPatchQuery({ b: b !== 3 ? String(b) : undefined });
    else onChangeState({ ...state, builders: b });
  };

  const widthDraft = useStrategyNumericDraft({
    key: 'choke-w', param: 'w', fieldId: 'st-choke-w', label: '窄口宽度',
    value: shownW, min: 5, max: 12, integer: true,
    onCommit: (w) => patchWidth(w),
  });
  const buildersDraft = useStrategyNumericDraft({
    key: 'choke-b', param: 'b', fieldId: 'st-choke-b', label: '施工村民数',
    value: state.builders, min: 1, max: 200, integer: true,
    onCommit: (builders) => patchBuilders(builders),
  });

  return (
    <section className="st-card st-controls" aria-label="窄口封墙推演条件">
      <h2>窄口封墙条件</h2>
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
          options={buildAgeOptions([2, 3, 4])}
          onChange={(next) => onChangeShared({ age: Number(next) as StrategyAge })}
        />
      </div>

      <div className="st-field">
        <div className="st-label-row">
          <label className="st-label" htmlFor="st-choke-w">窄口宽度（<span className="num nw">5–12 格</span>）</label>
          <span className={`st-source-badge${state.width.source === 'sample_default' ? ' is-sample' : ''}`}>
            {state.width.source === 'custom' ? '自定义' : '样本默认'}
          </span>
        </div>
        <div className="st-chip-wrap" role="group" aria-label="窄口宽度快捷档">
          {BF_CHOKE_WIDTH_PRESETS.map((w) => (
            <button
              key={w}
              type="button"
              className="st-chip"
              aria-pressed={!hasErr('w') && !hasErr('wsrc') && shownW === w}
              onClick={() => { widthDraft.clear(); patchWidth(w); }}
            >
              <span className="num nw">{w} 格</span>
            </button>
          ))}
          {state.width.source === 'custom' && (
            <button
              type="button"
              className="st-btn st-btn-ghost"
              onClick={() => { widthDraft.clear(); patchWidth(null); }}
            >
              恢复样本
            </button>
          )}
        </div>
        <div className="st-stepper-row">
          <input
            id="st-choke-w"
            type="text"
            inputMode="numeric"
            className="st-num-input num"
            value={widthDraft.text}
            placeholder="读取中"
            aria-invalid={hasErr('w') || hasErr('wsrc') || widthDraft.invalid || undefined}
            onChange={(e) => widthDraft.onChange(e.target.value)}
            onBlur={widthDraft.onBlur}
          />
          <span className="st-muted-xs">手动修改后切规模仍保留自定义值</span>
        </div>
      </div>

      <div className="st-field">
        <span className="st-label">墙体类型</span>
        <div id="st-choke-wall" className="st-seg-row" role="group" aria-label="墙体类型">
          {WALL_OPTIONS.map(([val, label]) => {
            const disabled = val === 'stone' && !stoneUsable;
            return (
              <button
                key={val}
                type="button"
                className="st-chip"
                disabled={disabled}
                aria-pressed={!hasErr('wall') && state.wall === val}
                onClick={() => { if (!disabled) patchWall(val); }}
              >
                {label}
              </button>
            );
          })}
        </div>
        {!stoneUsable && <p className="st-muted-xs">本文明不能修建石墙，仅可选木栅栏。</p>}
      </div>

      <div className="st-field">
        <label className="st-label" htmlFor="st-choke-b">施工村民数（<span className="num nw">1–200</span>）</label>
        <div className="st-stepper-row">
          <button type="button" className="st-step-btn" aria-label="减少施工村民" disabled={state.builders <= 1} onClick={() => { buildersDraft.clear(); patchBuilders(Math.max(1, state.builders - 1)); }}>
            <Icon name="minus" className="ic" />
          </button>
          <input
            id="st-choke-b"
            type="text"
            inputMode="numeric"
            className="st-num-input num"
            value={buildersDraft.text}
            aria-invalid={hasErr('b') || buildersDraft.invalid || undefined}
            onChange={(e) => buildersDraft.onChange(e.target.value)}
            onBlur={buildersDraft.onBlur}
          />
          <button type="button" className="st-step-btn" aria-label="增加施工村民" disabled={state.builders >= 200} onClick={() => { buildersDraft.clear(); patchBuilders(Math.min(200, state.builders + 1)); }}>
            <Icon name="plus" className="ic" />
          </button>
        </div>
      </div>
    </section>
  );
}

export function StrategyBlackForestChokeResults({
  core, trees, model, size, civ, age, state, invalidFields, onResetTopic,
}: Pick<StrategyBlackForestChokeProps, 'core' | 'trees' | 'model' | 'size' | 'civ' | 'age' | 'state' | 'invalidFields' | 'onResetTopic'>) {
  const blocked = invalidFields.length > 0;
  const civZh = civByEn(civ)?.zh ?? civ;
  const calInfo = useMemo(() => buildCalibrationMeta('黑森林', size, model, '主通道宽度'), [size, model]);
  const res = useMemo(
    () => (blocked ? null : computeBfChoke(state, civ, age, model, core, trees)),
    [blocked, state, civ, age, model, core, trees],
  );

  if (blocked || !res) {
    return (
      <section className="st-card" aria-label="封墙结果">
        <h2>封墙与展开面</h2>
        <p className="st-note-warn">条件无效，已暂停结果计算。请修正上方提示或恢复默认。</p>
        <button type="button" className="st-btn st-btn-secondary" onClick={onResetTopic}>恢复默认条件</button>
      </section>
    );
  }

  const sel = res.selectedWall;
  const resUnitZh = sel.resourceKey === 'Stone' ? '石' : '木';
  const blastItems: string[] = [];
  if (res.onagerBlast !== null) blastItems.push(`中型投石车 ${res.onagerBlast.toFixed(2)} 格`);
  if (res.siegeOnagerBlast !== null) blastItems.push(`重型投石车 ${res.siegeOnagerBlast.toFixed(2)} 格`);
  if (res.heavyRocketCartBlast !== null) blastItems.push(`重型火箭推车 ${res.heavyRocketCartBlast.toFixed(2)} 格`);
  if (res.houfniceBlast !== null) blastItems.push(`榴弹炮 ${res.houfniceBlast.toFixed(2)} 格`);
  if (res.bombardCannonBlast !== null) blastItems.push(`手推炮 ${res.bombardCannonBlast.toFixed(2)} 格`);

  return (
    <section className="st-card" aria-label="封墙工期与展开面">
      <h2>封墙工期与展开面</h2>
      {calInfo.warningLines.length > 0 && (
        <p className="st-sample-alert" role="note">{calInfo.warningLines.join(' ')}</p>
      )}
      <div className="st-kpi-main">
        <span className="st-kpi-kicker">
          {civZh} · {state.wall === 'stone' ? '石墙' : '木栅栏'} · <span className="num nw">{res.effectiveWidth ?? '—'} 格</span> · <span className="num nw">{state.builders} 名村民</span>
        </span>
        <span className="st-kpi-val num nw">
          {!sel.usable
            ? '不可建造'
            : sel.totalSec !== null && sel.totalCostAmount !== null
              ? `${fmtCost(sel.totalCostAmount)} ${resUnitZh} / ${fmt2(sel.totalSec)} 秒`
              : '读取中'}
        </span>
        <span className="st-kpi-sub">
          {!sel.usable
            ? '本文明不能修建石墙，请改选木栅栏。'
            : sel.secPerTile !== null
              ? `单段约 ${fmt2(sel.secPerTile)} 秒 · 单段 ${fmtCost(sel.unitResourceAmount)} ${resUnitZh}`
              : '等待当前规模窄口宽度样本'}
        </span>
      </div>

      {res.teamWallDiscountApplied && (
        <p className="st-note-info" style={{ marginBottom: 10 }}>团队加成也适用于己方，城墙费用 −50%。</p>
      )}

      <div className="st-split-cards">
        <article className="st-sub-card">
          <div className="st-sub-card-head"><span>木栅栏对照</span></div>
          <strong>
            {res.palisade.totalSec !== null && res.palisade.totalCostAmount !== null
              ? <span className="num nw">{fmtCost(res.palisade.totalCostAmount)} 木 / {fmt2(res.palisade.totalSec)} 秒</span>
              : '—'}
          </strong>
          <p className="st-muted-xs">单段 <span className="num nw">{fmtCost(res.palisade.unitResourceAmount)} 木</span> · <span className="num nw">{res.palisade.secPerTile !== null ? `${fmt2(res.palisade.secPerTile)} 秒` : '—'}</span></p>
        </article>
        <article className="st-sub-card">
          <div className="st-sub-card-head"><span>石墙对照</span></div>
          <strong>
            {!res.stone.usable
              ? '不可建造'
              : res.stone.totalSec !== null && res.stone.totalCostAmount !== null
                ? <span className="num nw">{fmtCost(res.stone.totalCostAmount)} 石 / {fmt2(res.stone.totalSec)} 秒</span>
                : '—'}
          </strong>
          <p className="st-muted-xs">
            {res.stone.usable ? <>单段 <span className="num nw">{fmtCost(res.stone.unitResourceAmount)} 石</span> · <span className="num nw">{res.stone.secPerTile !== null ? `${fmt2(res.stone.secPerTile)} 秒` : '—'}</span></> : '哥特与库曼禁用石墙'}
          </p>
        </article>
      </div>

      <p className="st-note-info" style={{ marginTop: 12 }}>
        按骑士碰撞直径 <span className="num nw">{fmt2(res.knightDiameter)} 格</span> 估算：
        <span className="num nw">{res.knightsTotal} 名</span> 骑士首排最多展开{' '}
        <span className="num nw">{res.knightsFrontRow !== null ? `${res.knightsFrontRow} 名` : '—'}</span>
        {res.knightsOverflow !== null ? <>，后排待命 <span className="num nw">{res.knightsOverflow} 名</span></> : null}。
        {blastItems.length > 0 ? ` 己方可用溅射半径：${blastItems.join('、')}` : ' 当前时代无已核实圆形溅射单位'}
        {res.scorpionPassThrough ? '；重型弩炮具备直线贯穿。' : '。'}
        混编对战固定使用 <span className="num nw">4 格</span>窄口，只带入己方，另一队进入工具后配置。
      </p>
    </section>
  );
}
