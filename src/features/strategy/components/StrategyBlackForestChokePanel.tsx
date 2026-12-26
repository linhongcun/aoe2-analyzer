/** 黑森林专题一「窄口封墙决战」控制与结果懒加载面板（issue 2645）。 */
import { useMemo } from 'react';
import { civByEn, type Core } from '../../../data';
import type { MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import {
  BF_CHOKE_WIDTH_PRESETS,
  computeBfChoke,
  type BfChokeState,
  type ChokeWallKind,
} from '../../../domain/strategyBlackForestChoke';
import type { StrategyAge, StrategyInvalidField } from '../../../domain/strategyRoute';
import type { Trees } from '../../../domain/types';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';
import { buildCalibrationMeta, fmt1, fmt2 } from '../strategyFormatHelpers';
import { useStrategyNumericDraft } from '../strategyNumericDraft';
import '../strategy-topics.css';

export interface StrategyBlackForestChokeProps {
  readonly core: Core;
  readonly trees: Trees;
  readonly model: MapPhysicalModel | null;
  readonly size: MapMatchSize;
  readonly civ: string;
  readonly opp: string;
  readonly age: StrategyAge;
  readonly state: BfChokeState;
  readonly invalidFields: readonly StrategyInvalidField[];
  readonly onChangeShared: (patch: { civ?: string; opp?: string; age?: StrategyAge }) => void;
  readonly onChangeState: (next: BfChokeState) => void;
  readonly onResetTopic: () => void;
}

const WALL_OPTIONS: readonly [ChokeWallKind, string][] = [
  ['stone', '石墙'],
  ['palisade', '木栅栏'],
];

export function StrategyBlackForestChokeControls({
  civ, opp, age, state, invalidFields, model, onChangeShared, onChangeState,
}: Omit<StrategyBlackForestChokeProps, 'core' | 'trees' | 'size' | 'onResetTopic'>) {
  const sampleW = model?.chokepointProfile?.mainChokeWidthTiles?.p50;
  const shownW = state.width.source === 'custom' ? state.width.value : (typeof sampleW === 'number' ? Math.min(12, Math.max(5, Math.round(sampleW))) : null);
  const hasErr = (p: string) => invalidFields.some((f) => f.param === p);

  const widthDraft = useStrategyNumericDraft({
    key: 'choke-w', param: 'w', fieldId: 'st-choke-w', label: '窄口宽度',
    value: shownW, min: 5, max: 12, integer: true,
    onCommit: (w) => onChangeState({ ...state, width: { value: w, source: 'custom' } }),
  });
  const buildersDraft = useStrategyNumericDraft({
    key: 'choke-b', param: 'b', fieldId: 'st-choke-b', label: '施工村民数',
    value: state.builders, min: 1, max: 200, integer: true,
    onCommit: (builders) => onChangeState({ ...state, builders }),
  });

  return (
    <section className="st-card st-controls" aria-label="窄口封墙推演条件">
      <h2>窄口封墙条件</h2>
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
        <div className="st-label-row">
          <label className="st-label" htmlFor="st-choke-w">窄口宽度（5–12 格）</label>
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
              aria-pressed={shownW === w}
              onClick={() => { widthDraft.clear(); onChangeState({ ...state, width: { value: w, source: 'custom' } }); }}
            >
              <span className="num nw">{w} 格</span>
            </button>
          ))}
          {state.width.source === 'custom' && (
            <button
              type="button"
              className="st-btn st-btn-ghost"
              onClick={() => { widthDraft.clear(); onChangeState({ ...state, width: { value: null, source: 'sample_default' } }); }}
            >
              跟随样本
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
        <div className="st-seg-row" role="group" aria-label="墙体类型">
          {WALL_OPTIONS.map(([val, label]) => (
            <button
              key={val}
              type="button"
              className="st-chip"
              aria-pressed={state.wall === val}
              onClick={() => onChangeState({ ...state, wall: val })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="st-field">
        <label className="st-label" htmlFor="st-choke-b">施工村民数（1–200）</label>
        <div className="st-stepper-row">
          <button type="button" className="st-step-btn" aria-label="减少施工村民" disabled={state.builders <= 1} onClick={() => { buildersDraft.clear(); onChangeState({ ...state, builders: Math.max(1, state.builders - 1) }); }}>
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
          <button type="button" className="st-step-btn" aria-label="增加施工村民" disabled={state.builders >= 200} onClick={() => { buildersDraft.clear(); onChangeState({ ...state, builders: Math.min(200, state.builders + 1) }); }}>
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
              ? `${sel.totalCostAmount} ${resUnitZh} / ${fmt1(sel.totalSec)} 秒`
              : '读取中'}
        </span>
        <span className="st-kpi-sub">
          {!sel.usable
            ? `${civZh}无法建造${state.wall === 'stone' ? '石墙' : '木栅栏'}，未自动切换为其他墙种。`
            : sel.secPerTile !== null
              ? `单段约 ${fmt1(sel.secPerTile)} 秒 · 单段 ${sel.unitResourceAmount} ${resUnitZh}`
              : '等待当前规模窄口宽度样本'}
        </span>
      </div>

      <div className="st-split-cards">
        <article className="st-sub-card">
          <div className="st-sub-card-head"><span>木栅栏对照</span></div>
          <strong>
            {res.palisade.totalSec !== null && res.palisade.totalCostAmount !== null
              ? <span className="num nw">{res.palisade.totalCostAmount} 木 / {fmt1(res.palisade.totalSec)} 秒</span>
              : '—'}
          </strong>
          <p className="st-muted-xs">单段 <span className="num nw">{res.palisade.secPerTile !== null ? `${fmt1(res.palisade.secPerTile)} 秒` : '—'}</span></p>
        </article>
        <article className="st-sub-card">
          <div className="st-sub-card-head"><span>石墙对照</span></div>
          <strong>
            {!res.stone.usable
              ? '不可建造'
              : res.stone.totalSec !== null && res.stone.totalCostAmount !== null
                ? <span className="num nw">{res.stone.totalCostAmount} 石 / {fmt1(res.stone.totalSec)} 秒</span>
                : '—'}
          </strong>
          <p className="st-muted-xs">
            {res.stone.usable ? `单段 ${res.stone.secPerTile !== null ? `${fmt1(res.stone.secPerTile)} 秒` : '—'}` : '哥特与库曼禁用石墙'}
          </p>
        </article>
      </div>

      <p className="st-note-info" style={{ marginTop: 12 }}>
        按骑士碰撞直径 <span className="num nw">{fmt2(res.knightDiameter)} 格</span> 估算：
        <span className="num nw">{res.knightsTotal} 名</span> 骑士首排最多展开{' '}
        <span className="num nw">{res.knightsFrontRow !== null ? `${res.knightsFrontRow} 名` : '—'}</span>
        {res.knightsOverflow !== null ? <>，后排待命 <span className="num nw">{res.knightsOverflow} 名</span></> : null}。
        重型投石车爆炸半径 <span className="num nw">{res.siegeOnagerBlast ?? '—'} 格</span>，手推炮 <span className="num nw">{res.mangonelBlast ?? '—'} 格</span>
        {res.scorpionPassThrough ? '，重型弩炮具备直线贯穿。' : '。'}
        单位对战窄口模式固定为窄口地形（4 格）。
      </p>
    </section>
  );
}
