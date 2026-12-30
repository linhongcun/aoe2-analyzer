/** 游牧专题二「近邻前置拍堡与拆城」纯单方控制与结论先行面板（issue 2666 / issue 2683）。 */
import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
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
import '../strategy-bf-nomad.css';

const fmtGap = (n: number) => (Number.isInteger(n) ? `${n}.0` : String(Number(n.toFixed(2))));
const fmtDmg = (n: number) => String(Number(n.toFixed(2)));
const fmtCost = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

function rawInvalidDisplayValue(searchParams: URLSearchParams, param: string, hasErr: boolean): string | null {
  if (!hasErr) return null;
  const vals = searchParams.getAll(param);
  return vals.length === 1 ? (vals[0] ?? '') : vals.length > 1 ? vals.join(', ') : null;
}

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
  const [searchParams] = useSearchParams();
  const win = resolveDropWindow(model);
  const shownD1 = state.selfDropSec.source === 'custom' ? state.selfDropSec.value : (win?.p50 ?? null);
  const minDrop = win?.min ?? 0;
  const maxDrop = win?.max ?? 600;
  const defaultBldg: NomadBuildingKind = age === 2 ? 'tower' : 'castle';
  const hasErr = (p: string) => invalidFields.some((f) => f.param === p);
  const towerLabel = civ === 'Sicilians' ? '城楼' : '箭塔';

  const patchParam = (patch: Readonly<Record<string, string | undefined>>, next: NomadCloseState) => {
    if (onPatchQuery) onPatchQuery(patch);
    else onChangeState(next);
  };

  const gapDraft = useStrategyNumericDraft({
    key: 'close-gap', param: 'gap', fieldId: 'st-close-gap', label: '预设近邻间距',
    value: state.gapTiles, displayValue: rawInvalidDisplayValue(searchParams, 'gap', hasErr('gap')), min: 0, max: 300, maxDecimals: 2,
    onCommit: (gapTiles) => patchParam({ gap: gapTiles !== 18 ? String(gapTiles) : undefined }, { ...state, gapTiles }),
  });
  const d1Draft = useStrategyNumericDraft({
    key: 'close-d1', param: 'd1', fieldId: 'st-close-d1', label: '己方落基秒数',
    value: shownD1, displayValue: rawInvalidDisplayValue(searchParams, 'd1', hasErr('d1')), min: minDrop, max: maxDrop, maxDecimals: 2,
    onCommit: (v) => patchParam({ d1: String(v), d1src: 'custom' }, { ...state, selfDropSec: { value: v, source: 'custom' } }),
  });
  const buildersDraft = useStrategyNumericDraft({
    key: 'close-b', param: 'b', fieldId: 'st-close-b', label: '施工村民数',
    value: state.builders, displayValue: rawInvalidDisplayValue(searchParams, 'b', hasErr('b')), min: 1, max: 200, integer: true,
    onCommit: (builders) => patchParam({ b: builders !== 8 ? String(builders) : undefined }, { ...state, builders }),
  });

  const bldgOptions: readonly [NomadBuildingKind, string][] = age >= 3
    ? [['castle', '城堡'], ['tower', towerLabel]]
    : [['tower', towerLabel]];

  return (
    <section className="st-card st-controls" aria-label="近邻前置拍堡条件">
      <h2>我的条件</h2>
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
              aria-label={`预设近邻间距 ${g} 格`}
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
            样本范围：<span className="num nw">{fmt2(win.min)}–{fmt2(win.max)} 秒</span>（中位 <span className="num nw">{fmt2(win.p50)} 秒</span>）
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
        {civ === 'Sicilians' && <p className="st-muted-xs">无箭塔，城楼单列。</p>}
      </div>

      <div className="st-field">
        <label className="st-label" htmlFor="st-close-b">施工村民数（人）</label>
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
      <section className="st-answer-hero" aria-label="落基节奏、施工与拆城">
        <p className="st-answer-kicker">近邻前置拍堡与拆城</p>
        <p className="st-answer-headline">存在无效条件，已暂停计算</p>
        <p className="st-answer-sub">已保留其他条件。请修正条件后再复制方案或打开相关工具。</p>
        <div>
          <button type="button" className="st-btn st-btn-secondary" onClick={onResetTopic}>恢复默认条件</button>
        </div>
      </section>
    );
  }

  const isExtremeGap = res.gapBucket === 'under18';
  const showGapAlert = res.gapBucket !== 'beyond25';
  const gapAlertText = isExtremeGap ? '极近贴脸，间距小于 18 格。' : '近邻贴脸，间距小于 25 格。';

  const deltaHeadline = res.dropDeltaVsP50 === null
    ? '缺少同规模落基样本'
    : Math.abs(res.dropDeltaVsP50) < 0.005
      ? '落基与中位数同刻'
      : res.dropDeltaVsP50 < 0
        ? <>落基比中位数早 <span className="st-answer-em num nw">{fmt2(Math.abs(res.dropDeltaVsP50))} 秒</span></>
        : <>落基比中位数晚 <span className="st-answer-em num nw">{fmt2(res.dropDeltaVsP50)} 秒</span></>;

  const hasTower = res.selfTower.usable;
  const hasDonjon = Boolean(res.selfDonjon?.usable);
  const castleReady = Boolean(res.selfCastle?.usable);
  const siegeDisplay = age >= 3 && res.siegeExample
    ? (res.siegeExample.seconds !== null ? `${fmt1(res.siegeExample.seconds)} 秒` : '—')
    : res.cumanFeudalRamSec !== null
      ? `${fmt1(res.cumanFeudalRamSec)} 秒`
      : '不适用';
  const siegeSub = age >= 3 && res.siegeExample
    ? res.siegeExample.unitZh
    : res.cumanFeudalRamSec !== null
      ? '库曼攻城锤'
      : '封建无攻城器';

  return (
    <>
      <section className="st-answer-hero" aria-label="落基节奏、施工与拆城">
        {showGapAlert && (
          <p className={`st-nm-gap-alert${isExtremeGap ? ' is-extreme' : ''}`} role="note">
            <Icon name="triangle-alert" className="ic" />
            <span>{gapAlertText}</span>
          </p>
        )}
        <p className="st-answer-kicker">
          {selfZh} · 间距 <span className="num nw">{fmtGap(state.gapTiles)} 格</span> · {age === 2 ? '封建' : '城堡'} ·{' '}
          <span className="num nw">{state.builders} 民</span>
        </p>
        <p className="st-answer-headline">{deltaHeadline}</p>
        <p className="st-answer-sub">
          起始石料 <span className="num nw">{res.startStone} 石</span>
          {res.sampleP50Sec !== null && (
            <> · 同规模中位落基 <span className="num nw">{fmt2(res.sampleP50Sec)} 秒</span></>
          )}
        </p>

        <div className="st-answer-kpis">
          <div className="st-answer-kpi">
            <span className="st-answer-kpi-label">首座城镇中心</span>
            <strong className="st-answer-kpi-val num nw">
              {res.firstTc.seconds !== null ? `${fmt2(res.firstTc.seconds)} 秒` : '—'}
            </strong>
            <span className="st-answer-kpi-sub">
              <span className="num nw">3 民</span> · 续建 <span className="num nw">{res.nextTc.seconds !== null ? `${fmt2(res.nextTc.seconds)} 秒` : '—'}</span>
            </span>
          </div>
          <div className="st-answer-kpi">
            <span className="st-answer-kpi-label">首堡</span>
            <strong className="st-answer-kpi-val num nw">
              {castleReady && res.selfCastle?.seconds !== null ? `${fmt2(res.selfCastle!.seconds!)} 秒` : '封建不可建'}
            </strong>
            <span className="st-answer-kpi-sub">
              {castleReady && res.selfCastle ? (
                <><span className="num nw">{state.builders} 民</span> · <span className="num nw">{fmtCost(res.selfCastle.stoneCost)} 石</span></>
              ) : '切城堡可建'}
            </span>
          </div>
          <div className="st-answer-kpi">
            <span className="st-answer-kpi-label">拆城镇中心</span>
            <strong className="st-answer-kpi-val num nw">{siegeDisplay}</strong>
            <span className="st-answer-kpi-sub">{siegeSub}</span>
          </div>
        </div>
      </section>

      <section className="st-card" aria-label="从落基到拆城">
        <div className="st-section-head" style={{ marginBottom: 4 }}>
          <div>
            <h2>从落基到拆城</h2>
            <p className="st-muted-xs">各段独立计时，不串加成战局时间。</p>
          </div>
        </div>

        <div className="st-nm-milestones">
          <article className="st-nm-stage">
            <div className="st-nm-stage-head"><span>1 · 落基</span></div>
            <strong className="st-nm-stage-val num nw">
              {res.selfDropEffective !== null ? `${fmt2(res.selfDropEffective)} 秒` : '—'}
            </strong>
            <p className="st-nm-stage-detail">
              预设间距 <span className="num nw">{fmtGap(state.gapTiles)} 格</span>
              {res.sampleP50Sec !== null && (
                <> · 中位 <span className="num nw">{fmt2(res.sampleP50Sec)} 秒</span></>
              )}
            </p>
          </article>

          <article className="st-nm-stage">
            <div className="st-nm-stage-head"><span>2 · 首座城镇中心</span></div>
            <strong className="st-nm-stage-val num nw">
              {res.firstTc.seconds !== null ? `${fmt2(res.firstTc.seconds)} 秒` : '—'}
            </strong>
            <p className="st-nm-stage-detail">
              开局 <span className="num nw">3 民</span>（仅罗马加速）；完工后续建{' '}
              <span className="num nw">{res.nextTc.seconds !== null ? `${fmt2(res.nextTc.seconds)} 秒` : '—'}</span>
            </p>
          </article>

          <article className="st-nm-stage">
            <div className="st-nm-stage-head">
              <span>3 · {hasDonjon ? '城楼' : '箭塔'}</span>
              {hasDonjon && <span className="st-source-badge">单列</span>}
            </div>
            {hasTower ? (
              <>
                <strong className="st-nm-stage-val num nw">
                  {res.selfTower.seconds !== null ? `${fmt2(res.selfTower.seconds)} 秒` : '—'}
                </strong>
                <div className="st-nm-stage-meta">
                  <span><span className="num nw">{state.builders} 民</span></span>
                  <span className="num nw">{fmtCost(res.selfTower.stoneCost)} 石</span>
                  <span className="num nw">{fmtCost(res.selfTower.woodCost)} 木</span>
                </div>
              </>
            ) : res.selfDonjon ? (
              <>
                <strong className="st-nm-stage-val num nw">
                  {res.selfDonjon.seconds !== null ? `${fmt2(res.selfDonjon.seconds)} 秒` : '—'}
                </strong>
                <div className="st-nm-stage-meta">
                  <span className="num nw">{fmtCost(res.selfDonjon.stoneCost)} 石</span>
                  <span className="num nw">{fmtCost(res.selfDonjon.woodCost)} 木</span>
                </div>
                <p className="st-muted-xs">无箭塔，城楼单列。</p>
              </>
            ) : (
              <strong className="st-nm-stage-val">不可建造</strong>
            )}
          </article>

          <article className="st-nm-stage">
            <div className="st-nm-stage-head"><span>4 · 首堡</span></div>
            {castleReady && res.selfCastle ? (
              <>
                <strong className="st-nm-stage-val num nw">
                  {res.selfCastle.seconds !== null ? `${fmt2(res.selfCastle.seconds)} 秒` : '—'}
                </strong>
                <div className="st-nm-stage-meta">
                  <span className="num nw">{state.builders} 民</span>
                  <span className="num nw">{fmtCost(res.selfCastle.stoneCost)} 石</span>
                </div>
              </>
            ) : (
              <>
                <strong className="st-nm-stage-val">封建不可建</strong>
                <p className="st-muted-xs">切换至城堡时代后可建。</p>
              </>
            )}
          </article>

          <article className="st-nm-stage is-wide">
            <div className="st-nm-stage-head"><span>5 · 拆通用城镇中心</span></div>
            {age >= 3 && res.siegeExample ? (
              <>
                <strong className="st-nm-stage-val num nw">
                  {res.siegeExample.seconds !== null ? `${fmt1(res.siegeExample.seconds)} 秒` : '—'}
                </strong>
                <p className="st-nm-stage-detail">
                  {res.siegeExample.usedArmoredElephant ? '本文明没有攻城锤，已改用装甲战象。 ' : ''}
                  {selfZh} {res.siegeExample.unitZh} <span className="num nw">1 台</span>对通用城镇中心（
                  <span className="num nw">{res.siegeExample.targetHp} HP</span>）：
                  <span className="num nw">
                    {res.siegeExample.dmgPerHit !== null ? fmtDmg(res.siegeExample.dmgPerHit) : '—'} × {res.siegeExample.hits ?? '—'}
                  </span>{' '}
                  下，不含行军、采石、维修与驻箭火力。
                </p>
              </>
            ) : res.cumanFeudalRamSec !== null ? (
              <>
                <strong className="st-nm-stage-val num nw">{fmt1(res.cumanFeudalRamSec)} 秒</strong>
                <p className="st-nm-stage-detail">
                  库曼可用攻城锤。封建不能建城堡。单台拆通用封建城镇中心约{' '}
                  <span className="num nw">{fmt1(res.cumanFeudalRamSec)} 秒</span>。
                </p>
              </>
            ) : (
              <>
                <strong className="st-nm-stage-val">不适用</strong>
                <p className="st-nm-stage-detail">封建无攻城器，也不能建城堡。</p>
              </>
            )}
          </article>
        </div>
      </section>
    </>
  );
}
