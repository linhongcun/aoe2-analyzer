/** 黑森林专题一「窄口封墙与决战推进」纯单方控制与结论先行面板（issue 2666 / issue 2683）。 */
import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { civByEn, type Core } from '../../../data';
import type { MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import {
  BF_CHOKE_WIDTH_PRESETS,
  computeBfChoke,
  type BfChokeBlastSlotId,
  type BfChokeState,
  type ChokeWallKind,
} from '../../../domain/strategyBlackForestChoke';
import { buildingUsableInAge, techUsableInAge, unitUsableInAge } from '../../../domain/strategyMatrixHelpers';
import type { StrategyAge, StrategyInvalidField } from '../../../domain/strategyRoute';
import type { Trees } from '../../../domain/types';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';
import { buildCalibrationMeta, fmt2 } from '../strategyFormatHelpers';
import { useStrategyNumericDraft } from '../strategyNumericDraft';
import '../strategy-topics.css';
import '../strategy-bf-nomad.css';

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

function rawInvalidDisplayValue(searchParams: URLSearchParams, param: string, hasErr: boolean): string | null {
  if (!hasErr) return null;
  const vals = searchParams.getAll(param);
  return vals.length === 1 ? (vals[0] ?? '') : vals.length > 1 ? vals.join(', ') : null;
}

function resolveImperialAccess(core: Core, trees: Trees, civ: string): {
  readonly pushText: string;
  readonly rangedText: string;
  readonly hasFortifiedWall: boolean;
  readonly hasTractionTreb: boolean;
} {
  const pushParts: string[] = [];
  if (unitUsableInAge(core, trees, civ, 588, 4)) pushParts.push('重投');
  else if (unitUsableInAge(core, trees, civ, 1907, 4)) pushParts.push('重型火箭推车');
  else if (unitUsableInAge(core, trees, civ, 550, 4)) pushParts.push('中投');
  else pushParts.push('轻投');
  if (unitUsableInAge(core, trees, civ, 542, 4)) pushParts.push('重弩炮');

  const rangedParts: string[] = [];
  if (unitUsableInAge(core, trees, civ, 1709, 4)) rangedParts.push('榴弹炮');
  else if (unitUsableInAge(core, trees, civ, 36, 4)) rangedParts.push('手推炮');
  const hasTractionTreb = unitUsableInAge(core, trees, civ, 1942, 4);
  if (hasTractionTreb) rangedParts.push('牵引抛石机');
  else if (unitUsableInAge(core, trees, civ, 331, 4)) rangedParts.push('巨投');
  if (techUsableInAge(core, trees, civ, 377, 4)) rangedParts.push('攻城技师');

  return {
    pushText: pushParts.join('、'),
    rangedText: rangedParts.join('、') || '无额外远射攻城',
    hasFortifiedWall: techUsableInAge(core, trees, civ, 194, 3),
    hasTractionTreb,
  };
}

export function StrategyBlackForestChokeControls({
  core, trees, civ, age, state, invalidFields, model, onChangeShared, onChangeState, onPatchQuery,
}: Omit<StrategyBlackForestChokeProps, 'size' | 'onResetTopic'>) {
  const [searchParams] = useSearchParams();
  const sampleW = model?.chokepointProfile?.mainChokeWidthTiles?.p50;
  const shownW = state.width.source === 'custom'
    ? state.width.value
    : (typeof sampleW === 'number' ? Math.min(12, Math.max(5, Math.round(sampleW))) : null);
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
    value: shownW, displayValue: rawInvalidDisplayValue(searchParams, 'w', hasErr('w')), min: 5, max: 12, integer: true,
    onCommit: (w) => patchWidth(w),
  });
  const buildersDraft = useStrategyNumericDraft({
    key: 'choke-b', param: 'b', fieldId: 'st-choke-b', label: '施工村民数',
    value: state.builders, displayValue: rawInvalidDisplayValue(searchParams, 'b', hasErr('b')), min: 1, max: 200, integer: true,
    onCommit: (builders) => patchBuilders(builders),
  });

  return (
    <section className="st-card st-controls" aria-label="窄口封墙推演条件">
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
          options={buildAgeOptions([2, 3, 4])}
          onChange={(next) => onChangeShared({ age: Number(next) as StrategyAge })}
        />
      </div>

      <div className="st-field">
        <div className="st-label-row">
          <label className="st-label" htmlFor="st-choke-w">窄口宽度（格）</label>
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
              aria-label={`窄口宽度 ${w} 格`}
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
          <span className="st-muted-xs">范围 <span className="num nw">5–12 格</span>，自定义切规模保留</span>
        </div>
      </div>

      <div className="st-field">
        <span className="st-label">墙种</span>
        <div id="st-choke-wall" className="st-seg-row" role="group" aria-label="墙种">
          {WALL_OPTIONS.map(([val, label]) => {
            const disabled = val === 'stone' && !stoneUsable;
            return (
              <button
                key={val}
                type="button"
                className="st-chip"
                disabled={disabled}
                aria-label={disabled ? `${label}（无石墙，不可建造）` : `墙种：${label}`}
                aria-pressed={!hasErr('wall') && state.wall === val}
                onClick={() => { if (!disabled) patchWall(val); }}
              >
                {label}
              </button>
            );
          })}
        </div>
        {!stoneUsable && <p className="st-muted-xs">没有石墙，已改用木栅栏。</p>}
      </div>

      <div className="st-field">
        <label className="st-label" htmlFor="st-choke-b">施工村民数（人）</label>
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
  const imp = useMemo(() => (blocked ? null : resolveImperialAccess(core, trees, civ)), [blocked, core, trees, civ]);

  if (blocked || !res || !imp) {
    return (
      <section className="st-answer-hero" aria-label="封墙工期与展开面">
        <p className="st-answer-kicker">窄口封墙与决战推进</p>
        <p className="st-answer-headline">存在无效条件，已暂停计算</p>
        <p className="st-answer-sub">已保留其他条件。请修正条件后再复制方案或打开相关工具。</p>
        <div>
          <button type="button" className="st-btn st-btn-secondary" onClick={onResetTopic}>恢复默认条件</button>
        </div>
      </section>
    );
  }

  const sel = res.selectedWall;
  const resUnitZh = sel.resourceKey === 'Stone' ? '石' : '木';
  const wallZh = state.wall === 'stone' ? '石墙' : '木栅栏';
  const blastSlots: readonly { readonly id: BfChokeBlastSlotId; readonly label: string; readonly base: number | null }[] = [
    { id: 550, label: '中型投石车', base: res.onagerBlast },
    { id: 588, label: '重型投石车', base: res.siegeOnagerBlast },
    { id: 1907, label: '重型火箭推车', base: res.heavyRocketCartBlast },
    { id: 1709, label: '榴弹炮', base: res.houfniceBlast },
    { id: 36, label: '手推炮', base: res.bombardCannonBlast },
  ];
  const activeBlastSlots = blastSlots.filter((s): s is { id: BfChokeBlastSlotId; label: string; base: number } => s.base !== null);
  const blastBoost = res.blastTechBoost;
  const hasAnyBlastBoost = Boolean(blastBoost && activeBlastSlots.some((s) => blastBoost.byUnitId[s.id]));

  return (
    <>
      <section className="st-answer-hero" aria-label="封墙工期与展开面">
        <p className="st-answer-kicker">
          {civZh} · {wallZh} · <span className="num nw">{res.effectiveWidth ?? '—'} 格</span> · <span className="num nw">{state.builders} 民</span>
        </p>
        {!sel.usable ? (
          <p className="st-answer-headline">没有石墙，已改用木栅栏。</p>
        ) : sel.totalSec !== null && res.effectiveWidth !== null ? (
          <p className="st-answer-headline">
            封住 <span className="num nw">{res.effectiveWidth} 格</span>林道要{' '}
            <span className="st-answer-em num nw">{fmt2(sel.totalSec)} 秒</span>
          </p>
        ) : (
          <p className="st-answer-headline">等待窄口宽度样本</p>
        )}
        <p className="st-answer-sub">帝王可用{imp.pushText}推进，远射可用{imp.rangedText}。</p>

        <div className="st-bf-hero-notes">
          {calInfo.warningLines.length > 0 && (
            <p className="st-sample-alert" role="note" style={{ marginBottom: 0 }}>{calInfo.warningLines.join(' ')}</p>
          )}
          {!res.stone.usable && (
            <p className="st-note-info">没有石墙，已改用木栅栏。</p>
          )}
          {res.teamWallDiscountApplied && (
            <p className="st-note-info">团队加成也适用于己方，城墙费用 −50%。</p>
          )}
        </div>

        <div className="st-answer-kpis">
          <div className="st-answer-kpi">
            <span className="st-answer-kpi-label">总花费</span>
            <strong className="st-answer-kpi-val num nw">
              {sel.usable && sel.totalCostAmount !== null ? `${fmtCost(sel.totalCostAmount)} ${resUnitZh}` : '—'}
            </strong>
            <span className="st-answer-kpi-sub">
              单段 <span className="num nw">{fmtCost(sel.unitResourceAmount)} {resUnitZh}</span>
            </span>
          </div>
          <div className="st-answer-kpi">
            <span className="st-answer-kpi-label">每段工期</span>
            <strong className="st-answer-kpi-val num nw">
              {sel.usable && sel.secPerTile !== null ? `${fmt2(sel.secPerTile)} 秒` : '—'}
            </strong>
            <span className="st-answer-kpi-sub"><span className="num nw">{state.builders} 名</span>村民施工</span>
          </div>
          <div className="st-answer-kpi">
            <span className="st-answer-kpi-label">首排展开</span>
            <strong className="st-answer-kpi-val num nw">
              {res.knightsFrontRow !== null ? `${res.knightsFrontRow} 名` : '—'}
            </strong>
            <span className="st-answer-kpi-sub">共 <span className="num nw">{res.knightsTotal} 名</span>骑士</span>
          </div>
        </div>
      </section>

      <section className="st-card" aria-label="封墙用时与花费">
        <h2>封墙用时与花费</h2>
        <div className="st-split-cards">
          <article className={`st-sub-card${state.wall === 'stone' ? ' is-active' : ''}`}>
            <div className="st-sub-card-head">
              <span>石墙</span>
              {state.wall === 'stone' && <span className="st-source-badge">当前</span>}
            </div>
            <strong>
              {!res.stone.usable
                ? '不可建造'
                : res.stone.totalSec !== null && res.stone.totalCostAmount !== null
                  ? <span className="num nw">{fmt2(res.stone.totalSec)} 秒</span>
                  : '—'}
            </strong>
            {res.stone.usable ? (
              <div className="st-bf-compare-meta">
                <span>封住 <span className="num nw">{res.effectiveWidth ?? '—'} 格</span>：<span className="num nw">{res.stone.totalCostAmount !== null ? `${fmtCost(res.stone.totalCostAmount)} 石` : '—'}</span></span>
                <span>每段：<span className="num nw">{res.stone.secPerTile !== null ? `${fmt2(res.stone.secPerTile)} 秒` : '—'}</span> · <span className="num nw">{fmtCost(res.stone.unitResourceAmount)} 石</span></span>
              </div>
            ) : (
              <p className="st-muted-xs">没有石墙，已改用木栅栏。</p>
            )}
          </article>
          <article className={`st-sub-card${state.wall === 'palisade' ? ' is-active' : ''}`}>
            <div className="st-sub-card-head">
              <span>木栅栏</span>
              {state.wall === 'palisade' && <span className="st-source-badge">当前</span>}
            </div>
            <strong>
              {res.palisade.totalSec !== null
                ? <span className="num nw">{fmt2(res.palisade.totalSec)} 秒</span>
                : '—'}
            </strong>
            <div className="st-bf-compare-meta">
              <span>封住 <span className="num nw">{res.effectiveWidth ?? '—'} 格</span>：<span className="num nw">{res.palisade.totalCostAmount !== null ? `${fmtCost(res.palisade.totalCostAmount)} 木` : '—'}</span></span>
              <span>每段：<span className="num nw">{res.palisade.secPerTile !== null ? `${fmt2(res.palisade.secPerTile)} 秒` : '—'}</span> · <span className="num nw">{fmtCost(res.palisade.unitResourceAmount)} 木</span></span>
            </div>
          </article>
        </div>
        <p className="st-muted-xs" style={{ marginTop: 10 }}>只算施工，不含走位与停工。</p>
      </section>

      <section className="st-card" aria-label="窄口能排下多少骑士">
        <h2>窄口能排下多少骑士</h2>
        <p className="st-muted-xs">
          按骑士碰撞直径 <span className="num nw">{fmt2(res.knightDiameter)} 格</span>与总数 <span className="num nw">{res.knightsTotal} 名</span>估算槽位。
        </p>
        <div className="st-bf-slots-grid">
          <div className="st-bf-slot-card">
            <span className="st-muted-xs">前排接战槽位</span>
            <strong className="num nw">首排 {res.knightsFrontRow !== null ? `${res.knightsFrontRow} 名` : '—'}</strong>
          </div>
          <div className="st-bf-slot-card">
            <span className="st-muted-xs">后排待命人数</span>
            <strong className="num nw">后排 {res.knightsOverflow !== null ? `${res.knightsOverflow} 名` : '—'}</strong>
          </div>
        </div>
      </section>

      <section className="st-card" aria-label="帝王推进与远射">
        <h2>帝王推进与远射</h2>
        <p className="st-muted">
          {activeBlastSlots.length === 0 ? (
            '当前时代无已核实圆形溅射单位。'
          ) : hasAnyBlastBoost ? (
            <>
              当前时代溅射半径：
              {activeBlastSlots.map((s) => {
                const item = blastBoost?.byUnitId[s.id];
                return (
                  <span key={s.id}>
                    <br />
                    {s.label} 基础 <span className="num nw">{s.base.toFixed(2)} 格</span>
                    {item && (
                      <>
                        ，研究后 <span className="num nw">{item.boosted.toFixed(2)} 格</span>
                      </>
                    )}
                  </span>
                );
              })}
            </>
          ) : (
            <>
              当前时代溅射半径：
              {activeBlastSlots.map((s, idx) => (
                <span key={s.id}>
                  {idx > 0 ? '、' : ''}
                  {s.label} <span className="num nw">{s.base.toFixed(2)} 格</span>
                </span>
              ))}
            </>
          )}
          {res.scorpionPassThrough ? (
            hasAnyBlastBoost ? (
              <>
                <br />
                重型弩炮具备直线贯穿。
              </>
            ) : (
              ' 重型弩炮具备直线贯穿。'
            )
          ) : null}
        </p>
        <div className="st-bf-access-list">
          {blastBoost && (
            <span className="st-bf-tag is-accent">
              需在{blastBoost.researchBuildingZh}研究「{blastBoost.techNames.join('、')}」 · 半径{' '}
              <span className="num nw">+{blastBoost.delta.toFixed(2)} 格</span>
            </span>
          )}
          <span className="st-bf-tag is-accent">帝王推进：{imp.pushText}</span>
          <span className="st-bf-tag">帝王远射：{imp.rangedText}</span>
          <span className={`st-bf-tag${imp.hasFortifiedWall ? '' : ' is-warn'}`}>
            垛墙：{imp.hasFortifiedWall ? '可研' : '无'}
          </span>
          {imp.hasTractionTreb && <span className="st-bf-tag is-accent">牵引抛石机替代巨投</span>}
        </div>
        <p className="st-muted-xs" style={{ marginTop: 10 }}>
          混编对战固定使用 <span className="num nw">4 格</span>窄口，只带入己方，另一队进入工具后配置。
        </p>
      </section>
    </>
  );
}
