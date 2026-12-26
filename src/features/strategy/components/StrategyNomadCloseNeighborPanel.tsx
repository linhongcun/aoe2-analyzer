/** 游牧专题二「近邻前置拍堡」控制与结果懒加载面板（issue 2645）。 */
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
import '../strategy-topics.css';

export interface StrategyNomadCloseProps {
  readonly core: Core;
  readonly trees: Trees;
  readonly model: MapPhysicalModel | null;
  readonly civ: string;
  readonly opp: string;
  readonly age: StrategyAge;
  readonly state: NomadCloseState;
  readonly invalidFields: readonly StrategyInvalidField[];
  readonly onChangeShared: (patch: { civ?: string; opp?: string; age?: StrategyAge }) => void;
  readonly onChangeState: (next: NomadCloseState) => void;
  readonly onResetTopic: () => void;
}

export function StrategyNomadCloseControls({
  model, civ, opp, age, state, invalidFields, onChangeShared, onChangeState,
}: Omit<StrategyNomadCloseProps, 'core' | 'trees' | 'onResetTopic'>) {
  const win = resolveDropWindow(model);
  const shownD1 = state.selfDropSec.source === 'custom' ? state.selfDropSec.value : (win?.p50 ?? null);
  const shownD2 = state.oppDropSec.source === 'custom' ? state.oppDropSec.value : (win?.p50 ?? null);
  const hasErr = (p: string) => invalidFields.some((f) => f.param === p);

  const bldgOptions: readonly [NomadBuildingKind, string][] = age >= 3
    ? [['castle', '城堡'], ['tower', '箭塔 / 城楼']]
    : [['tower', '箭塔 / 城楼']];

  return (
    <section className="st-card st-controls" aria-label="近邻前置拍堡条件">
      <h2>近邻拍堡条件</h2>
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
          options={buildAgeOptions([2, 3])}
          onChange={(next) => {
            const nextAge = Number(next) as StrategyAge;
            onChangeShared({ age: nextAge });
          }}
        />
      </div>

      <div className="st-field">
        <label className="st-label" htmlFor="st-close-gap">敌我落城距（0–300 格，仅分档）</label>
        <div className="st-chip-wrap" role="group" aria-label="落城距快捷档">
          {NOMAD_GAP_PRESETS.map((g) => (
            <button
              key={g}
              type="button"
              className="st-chip"
              aria-pressed={state.gapTiles === g}
              onClick={() => onChangeState({ ...state, gapTiles: g })}
            >
              <span className="num nw">{g} 格</span>
            </button>
          ))}
        </div>
        <input
          id="st-close-gap"
          type="number"
          step="0.1"
          className="st-num-input num"
          min={0}
          max={300}
          value={state.gapTiles}
          aria-invalid={hasErr('gap') || undefined}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (Number.isFinite(v) && v >= 0 && v <= 300) onChangeState({ ...state, gapTiles: Number(v.toFixed(2)) });
          }}
        />
      </div>

      <div className="st-field-pair">
        <div className="st-field">
          <div className="st-label-row">
            <label className="st-label" htmlFor="st-close-d1">己方落基（秒）</label>
            <span className={`st-source-badge${state.selfDropSec.source === 'sample_default' ? ' is-sample' : ''}`}>
              {state.selfDropSec.source === 'custom' ? '自定义' : '样本'}
            </span>
          </div>
          <input
            id="st-close-d1"
            type="number"
            step="0.1"
            className="st-num-input num"
            value={shownD1 ?? ''}
            placeholder="读取中"
            aria-invalid={hasErr('d1') || hasErr('d1src') || undefined}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v)) onChangeState({ ...state, selfDropSec: { value: Number(v.toFixed(2)), source: 'custom' } });
            }}
          />
        </div>
        <div className="st-field">
          <div className="st-label-row">
            <label className="st-label" htmlFor="st-close-d2">对手落基（秒）</label>
            <span className={`st-source-badge${state.oppDropSec.source === 'sample_default' ? ' is-sample' : ''}`}>
              {state.oppDropSec.source === 'custom' ? '自定义' : '样本'}
            </span>
          </div>
          <input
            id="st-close-d2"
            type="number"
            step="0.1"
            className="st-num-input num"
            value={shownD2 ?? ''}
            placeholder="读取中"
            aria-invalid={hasErr('d2') || hasErr('d2src') || undefined}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v)) onChangeState({ ...state, oppDropSec: { value: Number(v.toFixed(2)), source: 'custom' } });
            }}
          />
        </div>
      </div>
      {win && (
        <p className="st-muted-xs">
          当前档位落基样本范围：<span className="num nw">{fmt2(win.min)}–{fmt2(win.max)} 秒</span>（P50 <span className="num nw">{fmt2(win.p50)} 秒</span>）。
        </p>
      )}

      <div className="st-field">
        <span className="st-label">前置建筑</span>
        <div className="st-seg-row" role="group" aria-label="前置建筑">
          {bldgOptions.map(([val, label]) => (
            <button
              key={val}
              type="button"
              className="st-chip"
              aria-pressed={state.building === val}
              onClick={() => onChangeState({ ...state, building: val })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="st-field">
        <label className="st-label" htmlFor="st-close-b">施工村民数（1–200）</label>
        <div className="st-stepper-row">
          <button type="button" className="st-step-btn" aria-label="减少施工村民" disabled={state.builders <= 1} onClick={() => onChangeState({ ...state, builders: Math.max(1, state.builders - 1) })}>
            <Icon name="minus" className="ic" />
          </button>
          <input
            id="st-close-b"
            type="number"
            className="st-num-input num"
            min={1}
            max={200}
            value={state.builders}
            aria-invalid={hasErr('b') || undefined}
            onChange={(e) => {
              const n = Math.trunc(Number(e.target.value));
              if (Number.isFinite(n) && n >= 1 && n <= 200) onChangeState({ ...state, builders: n });
            }}
          />
          <button type="button" className="st-step-btn" aria-label="增加施工村民" disabled={state.builders >= 200} onClick={() => onChangeState({ ...state, builders: Math.min(200, state.builders + 1) })}>
            <Icon name="plus" className="ic" />
          </button>
        </div>
      </div>
    </section>
  );
}

export function StrategyNomadCloseResults({
  core, trees, model, civ, opp, age, state, invalidFields, onResetTopic,
}: Pick<StrategyNomadCloseProps, 'core' | 'trees' | 'model' | 'civ' | 'opp' | 'age' | 'state' | 'invalidFields' | 'onResetTopic'>) {
  const blocked = invalidFields.length > 0;
  const selfZh = civByEn(civ)?.zh ?? civ;
  const oppZh = civByEn(opp)?.zh ?? opp;
  const res = useMemo(
    () => (blocked ? null : computeNomadClose(state, civ, opp, age, model, core, trees)),
    [blocked, state, civ, opp, age, model, core, trees],
  );

  if (blocked || !res) {
    return (
      <section className="st-card" aria-label="近邻拍堡结果">
        <h2>落基差、施工与拆城示例</h2>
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

  return (
    <section className="st-card" aria-label="落基差、施工与拆城示例">
      <h2>落基差、施工与拆城示例</h2>
      <div className="st-kpi-main">
        <span className="st-kpi-kicker">{selfZh} 对 {oppZh} · 落城距 <span className="num nw">{fmt1(state.gapTiles)} 格</span></span>
        <span className="st-kpi-val num nw">
          {res.dropDeltaSec !== null
            ? `${res.dropDeltaSec > 0 ? '+' : ''}${fmt2(res.dropDeltaSec)} 秒`
            : '待加载'}
        </span>
        <span className="st-kpi-sub">{bucketText}</span>
      </div>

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
              <p className="st-muted-xs">切换至城堡时代后可对比首堡工期</p>
            </>
          )}
        </article>
      </div>

      <div className="st-note-info" style={{ marginTop: 12 }}>
        {age >= 3 && res.siegeExample ? (
          <span>
            拆敌方城镇中心（<span className="num nw">{res.siegeExample.targetHp} HP</span>）示例：
            <strong>{selfZh} {res.siegeExample.unitZh}</strong>{' '}
            <span className="num nw">1 台</span>约{' '}
            <strong className="num nw">{res.siegeExample.seconds !== null ? `${fmt1(res.siegeExample.seconds)} 秒` : '—'}</strong>
            （<span className="num nw">{res.siegeExample.dmgPerHit ?? '—'} × {res.siegeExample.hits ?? '—'}</span> 下，不含塔或城堡火力）。
          </span>
        ) : (
          <span>封建时代暂无攻城锤拆城镇中心示例，请切换至城堡时代查看。</span>
        )}
      </div>
    </section>
  );
}
