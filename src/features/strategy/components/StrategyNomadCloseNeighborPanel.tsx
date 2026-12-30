/** 游牧专题二「近邻前置拍堡」纯单方控制与结果懒加载面板（issue 2666）。 */
import { useMemo } from 'react';
import { civByEn, type Core } from '../../../data';
import type { MapPhysicalModel } from '../../../domain/mapModelTypes';
import {
  computeNomadClose,
  NOMAD_GAP_PRESETS,
  resolveDropWindow,
  type NomadBuildingKind,
  type NomadCloseState,
} from '../../../domain/strategyNomadCloseNeighbor';
import type { StrategyAge, StrategyInvalidField } from '../../../domain/strategyRoute';
import type { Trees } from '../../../domain/types';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';
import { fmt1, fmt2 } from '../strategyFormatHelpers';
import { useStrategyNumericDraft } from '../strategyNumericDraft';
import '../strategy-topics.css';

const fmtGap = (n: number) => (Number.isInteger(n) ? `${n}.0` : String(Number(n.toFixed(2))));
const fmtDmg = (n: number) => String(Number(n.toFixed(2)));

export interface StrategyNomadCloseProps {
  readonly core: Core;
  readonly trees: Trees;
  readonly model: MapPhysicalModel | null;
  readonly civ: string;
  readonly age: StrategyAge;
  readonly state: NomadCloseState;
  readonly invalidFields: readonly StrategyInvalidField[];
  readonly onChangeShared: (patch: { civ?: string; age?: StrategyAge }) => void;
  readonly onChangeState: (next: NomadCloseState) => void;
  readonly onPatchQuery?: (patch: Readonly<Record<string, string | undefined>>, note?: string) => void;
  readonly onResetTopic: () => void;
}

export function StrategyNomadCloseControls({
  model, civ, age, state, invalidFields, onChangeShared, onChangeState, onPatchQuery,
}: Omit<StrategyNomadCloseProps, 'core' | 'trees' | 'onResetTopic'>) {
  const win = resolveDropWindow(model);
  const shownD1 = state.selfDropSec.source === 'custom' ? state.selfDropSec.value : (win?.p50 ?? null);
  const minDrop = win?.min ?? 0;
  const maxDrop = win?.max ?? 600;
  const defaultBldg: NomadBuildingKind = age === 2 ? 'tower' : 'castle';
  const hasErr = (p: string) => invalidFields.some((f) => f.param === p);

  const patchParam = (patch: Readonly<Record<string, string | undefined>>, next: NomadCloseState) => {
    if (onPatchQuery) onPatchQuery(patch);
    else onChangeState(next);
  };

  const gapDraft = useStrategyNumericDraft({
    key: 'close-gap', param: 'gap', fieldId: 'st-close-gap', label: '预设近邻间距',
    value: state.gapTiles, min: 0, max: 300, maxDecimals: 2,
    onCommit: (gapTiles) => patchParam({ gap: gapTiles !== 18 ? String(gapTiles) : undefined }, { ...state, gapTiles }),
  });
  const d1Draft = useStrategyNumericDraft({
    key: 'close-d1', param: 'd1', fieldId: 'st-close-d1', label: '己方落基秒数',
    value: shownD1, min: minDrop, max: maxDrop, maxDecimals: 2,
    onCommit: (v) => patchParam({ d1: String(v), d1src: 'custom' }, { ...state, selfDropSec: { value: v, source: 'custom' } }),
  });
  const buildersDraft = useStrategyNumericDraft({
    key: 'close-b', param: 'b', fieldId: 'st-close-b', label: '施工村民数',
    value: state.builders, min: 1, max: 200, integer: true,
    onCommit: (builders) => patchParam({ b: builders !== 8 ? String(builders) : undefined }, { ...state, builders }),
  });

  const bldgOptions: readonly [NomadBuildingKind, string][] = age >= 3
    ? [['castle', '城堡'], ['tower', '箭塔 / 城楼']]
    : [['tower', '箭塔 / 城楼']];

  return (
    <section className="st-card st-controls" aria-label="近邻前置拍堡条件">
      <h2>近邻拍堡条件</h2>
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
          options={buildAgeOptions([2, 3])}
          onChange={(next) => onChangeShared({ age: Number(next) as StrategyAge })}
        />
      </div>

      <div className="st-field">
        <label className="st-label" htmlFor="st-close-gap">预设近邻间距（格）</label>
        <div className="st-chip-wrap" role="group" aria-label="近邻间距快捷档">
          {NOMAD_GAP_PRESETS.map((g) => (
            <button
              key={g}
              type="button"
              className="st-chip"
              aria-pressed={!hasErr('gap') && state.gapTiles === g}
              onClick={() => { gapDraft.clear(); patchParam({ gap: g !== 18 ? String(g) : undefined }, { ...state, gapTiles: g }); }}
            >
              <span className="num nw">{g} 格</span>
            </button>
          ))}
        </div>
        <input
          id="st-close-gap"
          type="text"
          inputMode="decimal"
          className="st-num-input num"
          value={gapDraft.text}
          aria-invalid={hasErr('gap') || gapDraft.invalid || undefined}
          onChange={(e) => gapDraft.onChange(e.target.value)}
          onBlur={gapDraft.onBlur}
        />
      </div>

      <div className="st-field">
        <div className="st-label-row">
          <label className="st-label" htmlFor="st-close-d1">己方落基（秒）</label>
          <span className={`st-source-badge${state.selfDropSec.source === 'sample_default' ? ' is-sample' : ''}`}>
            {state.selfDropSec.source === 'custom' ? '自定义' : '样本默认'}
          </span>
        </div>
        <div className="st-stepper-row">
          <input
            id="st-close-d1"
            type="text"
            inputMode="decimal"
            className="st-num-input num"
            value={d1Draft.text}
            placeholder="读取中"
            aria-invalid={hasErr('d1') || hasErr('d1src') || d1Draft.invalid || undefined}
            onChange={(e) => d1Draft.onChange(e.target.value)}
            onBlur={d1Draft.onBlur}
          />
          {state.selfDropSec.source === 'custom' && (
            <button
              type="button"
              className="st-btn st-btn-ghost"
              onClick={() => { d1Draft.clear(); patchParam({ d1: undefined, d1src: undefined }, { ...state, selfDropSec: { value: win?.p50 ?? null, source: 'sample_default' } }); }}
            >
              恢复样本
            </button>
          )}
        </div>
        {win && (
          <p className="st-muted-xs">
            当前档位落基样本范围：<span className="num nw">{fmt2(win.min)}–{fmt2(win.max)} 秒</span>（P50 <span className="num nw">{fmt2(win.p50)} 秒</span>）。
          </p>
        )}
      </div>

      <div className="st-field">
        <span className="st-label">前置建筑</span>
        <div id="st-close-bldg" className="st-seg-row" role="group" aria-label="前置建筑">
          {bldgOptions.map(([val, label]) => (
            <button
              key={val}
              type="button"
              className="st-chip"
              aria-pressed={!hasErr('bldg') && state.building === val}
              onClick={() => patchParam({ bldg: val !== defaultBldg ? val : undefined }, { ...state, building: val })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="st-field">
        <label className="st-label" htmlFor="st-close-b">施工村民数（<span className="num nw">1–200</span>）</label>
        <div className="st-stepper-row">
          <button type="button" className="st-step-btn" aria-label="减少施工村民" disabled={state.builders <= 1} onClick={() => { buildersDraft.clear(); const next = Math.max(1, state.builders - 1); patchParam({ b: next !== 8 ? String(next) : undefined }, { ...state, builders: next }); }}>
            <Icon name="minus" className="ic" />
          </button>
          <input
            id="st-close-b"
            type="text"
            inputMode="numeric"
            className="st-num-input num"
            value={buildersDraft.text}
            aria-invalid={hasErr('b') || buildersDraft.invalid || undefined}
            onChange={(e) => buildersDraft.onChange(e.target.value)}
            onBlur={buildersDraft.onBlur}
          />
          <button type="button" className="st-step-btn" aria-label="增加施工村民" disabled={state.builders >= 200} onClick={() => { buildersDraft.clear(); const next = Math.min(200, state.builders + 1); patchParam({ b: next !== 8 ? String(next) : undefined }, { ...state, builders: next }); }}>
            <Icon name="plus" className="ic" />
          </button>
        </div>
      </div>
    </section>
  );
}

export function StrategyNomadCloseResults({
  core, trees, model, civ, age, state, invalidFields, onResetTopic,
}: Pick<StrategyNomadCloseProps, 'core' | 'trees' | 'model' | 'civ' | 'age' | 'state' | 'invalidFields' | 'onResetTopic'>) {
  const blocked = invalidFields.length > 0;
  const selfZh = civByEn(civ)?.zh ?? civ;
  const res = useMemo(
    () => (blocked ? null : computeNomadClose(state, civ, age, model, core, trees)),
    [blocked, state, civ, age, model, core, trees],
  );

  if (blocked || !res) {
    return (
      <section className="st-card" aria-label="近邻拍堡结果">
        <h2>落基节奏、施工与拆城</h2>
        <p className="st-note-warn">条件无效，已暂停结果计算。请修正上方提示或恢复默认。</p>
        <button type="button" className="st-btn st-btn-secondary" onClick={onResetTopic}>恢复默认条件</button>
      </section>
    );
  }

  const bucketText = res.gapBucket === 'under18'
    ? '落入极近贴脸（<18 格，同属 <25 格）'
    : res.gapBucket === 'under25'
      ? '落入近邻区间（18–25 格，仅属 <25 格）'
      : '超过 25 格，不属于两组贴脸区间';

  const deltaText = res.dropDeltaVsP50 === null
    ? '缺少同规模落基样本，暂不计算时间差。'
    : Math.abs(res.dropDeltaVsP50) < 0.005
      ? '与中位数同刻'
      : res.dropDeltaVsP50 < 0
        ? `早 ${fmt2(Math.abs(res.dropDeltaVsP50))} 秒`
        : `晚 ${fmt2(res.dropDeltaVsP50)} 秒`;

  return (
    <section className="st-card" aria-label="落基节奏、施工与拆城">
      <h2>落基节奏、施工与拆城</h2>
      <div className="st-kpi-main">
        <span className="st-kpi-kicker">{selfZh} · 预设近邻间距 <span className="num nw">{fmtGap(state.gapTiles)} 格</span> · 相对同规模 P50</span>
        <span className="st-kpi-val num nw">{deltaText}</span>
        <span className="st-kpi-sub">{bucketText}</span>
      </div>

      <p className="st-note-info" style={{ marginBottom: 10 }}>
        首座城镇中心（3 民，无既有城镇中心）：<strong className="num nw">{res.firstTc.seconds !== null ? `${fmt2(res.firstTc.seconds)} 秒` : '—'}</strong>
        ；完工后续建城镇中心（3 民）：<strong className="num nw">{res.nextTc.seconds !== null ? `${fmt2(res.nextTc.seconds)} 秒` : '—'}</strong>。
        起始石料 <strong className="num nw">{res.startStone} 石</strong>。
      </p>

      <div className="st-split-cards">
        <article className="st-sub-card">
          <div className="st-sub-card-head"><span>{selfZh} · 建塔 / 城楼</span></div>
          {res.selfTower.usable ? (
            <>
              <strong className="num nw">{res.selfTower.seconds !== null ? `${fmt2(res.selfTower.seconds)} 秒` : '—'}</strong>
              <p className="st-muted-xs">瞭望箭塔 · <span className="num nw">{res.selfTower.stoneCost} 石 {res.selfTower.woodCost} 木</span></p>
            </>
          ) : res.selfDonjon ? (
            <>
              <strong className="num nw">{res.selfDonjon.seconds !== null ? `${fmt2(res.selfDonjon.seconds)} 秒` : '—'}</strong>
              <p className="st-muted-xs">无瞭望箭塔；改建城楼（<span className="num nw">{res.selfDonjon.stoneCost} 石 {res.selfDonjon.woodCost} 木</span>）</p>
            </>
          ) : (
            <strong>不可建造</strong>
          )}
        </article>

        <article className="st-sub-card">
          <div className="st-sub-card-head"><span>{selfZh} · 首座城堡</span></div>
          {res.selfCastle && res.selfCastle.usable ? (
            <>
              <strong className="num nw">{res.selfCastle.seconds !== null ? `${fmt2(res.selfCastle.seconds)} 秒` : '—'}</strong>
              <p className="st-muted-xs"><span className="num nw">{state.builders} 名村民</span> · <span className="num nw">{res.selfCastle.stoneCost} 石</span></p>
            </>
          ) : (
            <>
              <strong>{age < 3 ? '封建不可建' : '不可建造'}</strong>
              <p className="st-muted-xs">切换至城堡时代后可查看首堡工期</p>
            </>
          )}
        </article>
      </div>

      <div className="st-note-info" style={{ marginTop: 12 }}>
        {age >= 3 && res.siegeExample ? (
          <span>
            {res.siegeExample.usedArmoredElephant ? '本文明没有攻城锤，已改用装甲战象。 ' : ''}
            拆通用城堡城镇中心（<span className="num nw">{res.siegeExample.targetHp} HP</span>）：
            <strong>{selfZh} {res.siegeExample.unitZh}</strong>{' '}
            <span className="num nw">1 台</span>约{' '}
            <strong className="num nw">{res.siegeExample.seconds !== null ? `${fmt1(res.siegeExample.seconds)} 秒` : '—'}</strong>
            （<span className="num nw">{res.siegeExample.dmgPerHit !== null ? fmtDmg(res.siegeExample.dmgPerHit) : '—'} × {res.siegeExample.hits ?? '—'}</span> 下，不含塔或城堡火力）。
          </span>
        ) : res.cumanFeudalRamSec !== null ? (
          <span>库曼封建时代可用攻城锤，单台拆通用封建城镇中心约需 <strong className="num nw">{fmt1(res.cumanFeudalRamSec)} 秒</strong>。</span>
        ) : (
          <span>封建时代暂无攻城锤拆城镇中心示例，请切换至城堡时代查看。</span>
        )}
      </div>
    </section>
  );
}
