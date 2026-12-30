/** 阿拉伯半岛专题二「开放快攻转金」纯单方控制与结果懒加载面板（issue 2666）。 */
import { useMemo } from 'react';
import { civByEn, type Core } from '../../../data';
import type { MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import {
  availableArabiaRaiders,
  computeArabiaFeudal,
  defaultArabiaRaiderForCiv,
  type ArabiaFeudalState,
  type FeudalActionKind,
} from '../../../domain/strategyArabiaFeudal';
import type { StrategyInvalidField } from '../../../domain/strategyRoute';
import type { Trees } from '../../../domain/types';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';
import { fmt2 } from '../strategyFormatHelpers';
import { useStrategyNumericDraft } from '../strategyNumericDraft';
import '../strategy-topics.css';

export interface StrategyArabiaFeudalProps {
  readonly core: Core;
  readonly trees: Trees;
  readonly model: MapPhysicalModel | null;
  readonly size: MapMatchSize;
  readonly civ: string;
  readonly state: ArabiaFeudalState;
  readonly invalidFields: readonly StrategyInvalidField[];
  readonly onChangeShared: (patch: { civ?: string }) => void;
  readonly onChangeState: (next: ArabiaFeudalState) => void;
  readonly onPatchQuery?: (patch: Readonly<Record<string, string | undefined>>, note?: string) => void;
  readonly onResetTopic: () => void;
}

const ACTION_OPTIONS: readonly [FeudalActionKind, string][] = [
  ['relocate', '转赴次金'],
  ['hide', '躲入城镇中心'],
];

export function StrategyArabiaFeudalControls({
  core, trees, civ, state, invalidFields, onChangeShared, onChangeState, onPatchQuery,
}: Omit<StrategyArabiaFeudalProps, 'model' | 'size' | 'onResetTopic'>) {
  const raiders = useMemo(() => availableArabiaRaiders(core, trees, civ), [core, trees, civ]);
  const defaultRaider = useMemo(() => defaultArabiaRaiderForCiv(core, trees, civ), [core, trees, civ]);
  const hasErr = (p: string) => invalidFields.some((f) => f.param === p);
  const freeGoldMining = civ === 'Bohemians';

  const patchParam = (key: string, val: string | undefined, next: ArabiaFeudalState) => {
    if (onPatchQuery) onPatchQuery({ [key]: val });
    else onChangeState(next);
  };

  const minersDraft = useStrategyNumericDraft({
    key: 'feudal-miners', param: 'miners', fieldId: 'st-feudal-miners', label: '受扰矿工',
    value: state.miners, min: 1, max: 200, integer: true,
    onCommit: (miners) => patchParam('miners', miners !== 4 ? String(miners) : undefined, { ...state, miners }),
  });
  const hideDraft = useStrategyNumericDraft({
    key: 'feudal-hide', param: 'hide', fieldId: 'st-feudal-hide', label: '躲避秒数',
    value: state.hideSeconds, min: 0, max: 3600, integer: true,
    onCommit: (hideSeconds) => patchParam('hide', hideSeconds !== 30 ? String(hideSeconds) : undefined, { ...state, hideSeconds }),
  });

  return (
    <section className="st-card st-controls" aria-label="开放快攻推演条件">
      <h2>快攻转金条件（封建时代）</h2>
      <div className="st-field">
        <span className="st-label">己方文明</span>
        <CivPicker id="strategy-civ-self" label="己方文明" value={civ} onChange={(next) => onChangeShared({ civ: next })} compactTrigger fixedPopover />
      </div>

      <div className="st-field">
        <span className="st-label">快攻兵种</span>
        <div id="st-feudal-raider" className="st-chip-wrap" role="group" aria-label="快攻兵种">
          {raiders.map((u) => (
            <button
              key={u.id}
              type="button"
              className="st-chip"
              aria-pressed={!hasErr('raider') && state.raiderId === u.id}
              onClick={() => patchParam('raider', u.id !== defaultRaider ? String(u.id) : undefined, { ...state, raiderId: u.id })}
            >
              {u.zh}
            </button>
          ))}
        </div>
      </div>

      <div className="st-field">
        <label className="st-label" htmlFor="st-feudal-miners">受扰矿工人数（<span className="num nw">1–200</span>）</label>
        <div className="st-stepper-row">
          <button type="button" className="st-step-btn" aria-label="减少受扰矿工" disabled={state.miners <= 1} onClick={() => { minersDraft.clear(); const next = Math.max(1, state.miners - 1); patchParam('miners', next !== 4 ? String(next) : undefined, { ...state, miners: next }); }}>
            <Icon name="minus" className="ic" />
          </button>
          <input
            id="st-feudal-miners"
            type="text"
            inputMode="numeric"
            className="st-num-input num"
            value={minersDraft.text}
            aria-invalid={hasErr('miners') || minersDraft.invalid || undefined}
            onChange={(e) => minersDraft.onChange(e.target.value)}
            onBlur={minersDraft.onBlur}
          />
          <button type="button" className="st-step-btn" aria-label="增加受扰矿工" disabled={state.miners >= 200} onClick={() => { minersDraft.clear(); const next = Math.min(200, state.miners + 1); patchParam('miners', next !== 4 ? String(next) : undefined, { ...state, miners: next }); }}>
            <Icon name="plus" className="ic" />
          </button>
        </div>
      </div>

      <div className="st-field">
        <span className="st-label">高亮应对方案</span>
        <div id="st-feudal-act" className="st-seg-row" role="group" aria-label="应对方式">
          {ACTION_OPTIONS.map(([val, label]) => (
            <button
              key={val}
              type="button"
              className="st-chip"
              aria-pressed={!hasErr('act') && state.action === val}
              onClick={() => patchParam('act', val !== 'relocate' ? val : undefined, { ...state, action: val })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="st-field">
        <label className="st-label" htmlFor="st-feudal-hide">躲避停采秒数（<span className="num nw">0–3600</span>）</label>
        <div className="st-stepper-row">
          <input
            id="st-feudal-hide"
            type="text"
            inputMode="numeric"
            className="st-num-input num"
            value={hideDraft.text}
            aria-invalid={hasErr('hide') || hideDraft.invalid || undefined}
            onChange={(e) => hideDraft.onChange(e.target.value)}
            onBlur={hideDraft.onBlur}
          />
          <span className="st-muted-xs">秒（与转矿方案并列对照，绝不相加）</span>
        </div>
      </div>

      <div className="st-field">
        <label className="st-fi-check" htmlFor="st-feudal-gm">
          <input
            id="st-feudal-gm"
            type="checkbox"
            checked={freeGoldMining || state.goldMining}
            disabled={freeGoldMining}
            aria-checked={freeGoldMining || state.goldMining}
            onChange={(e) => patchParam('gm', e.target.checked ? '1' : undefined, { ...state, goldMining: e.target.checked })}
          />
          <span>{freeGoldMining ? '采金术已免费生效。' : '已研采金术'}</span>
        </label>
        {civ === 'Vikings' && <p className="st-muted-xs">独轮推车已免费生效。</p>}
        {civ === 'Celts' && <p className="st-muted-xs">封建时代步兵移速 + 10%。</p>}
      </div>
    </section>
  );
}

export function StrategyArabiaFeudalResults({
  core, trees, model, size, civ, state, invalidFields, onResetTopic,
}: Pick<StrategyArabiaFeudalProps, 'core' | 'trees' | 'model' | 'size' | 'civ' | 'state' | 'invalidFields' | 'onResetTopic'>) {
  const selfZh = civByEn(civ)?.zh ?? civ;
  const onlyGoldFieldErr = invalidFields.length > 0 && invalidFields.every((f) => f.param === 'miners' || f.param === 'hide');
  const blockedAll = invalidFields.length > 0 && !onlyGoldFieldErr;
  const res = useMemo(
    () => (blockedAll ? null : computeArabiaFeudal(state, size, civ, model, core, trees)),
    [blockedAll, state, size, civ, model, core, trees],
  );

  if (blockedAll || !res) {
    return (
      <section className="st-card" aria-label="快攻转金结果">
        <h2>快攻转金结果</h2>
        <p className="st-note-warn">条件无效，已暂停结果计算。请修正上方提示或恢复默认。</p>
        <button type="button" className="st-btn st-btn-secondary" onClick={onResetTopic}>恢复默认条件</button>
      </section>
    );
  }

  return (
    <section className="st-card" aria-label="快攻行军与停采对照">
      <h2>行军与停采对照</h2>
      <div className="st-kpi-main">
        <span className="st-kpi-kicker">{selfZh} {res.raider?.zh ?? '快攻兵'} · {res.marchRouteLabel}</span>
        <span className="st-kpi-val num nw">{res.marchSeconds ? `${fmt2(res.marchSeconds.typical)} 秒` : '待加载'}</span>
        <span className="st-kpi-sub">
          {res.marchMissingReason ?? (res.marchTiles ? `可通行 ${fmt2(res.marchTiles.typical)} 格 · 移速 ${fmt2(res.raiderSpeed ?? 0)} 格/秒` : '')}
        </span>
      </div>
      {size !== '1v1' && (
        <p className="st-note-info">团战中边家先看接敌，内家另计支援路程。</p>
      )}

      {onlyGoldFieldErr ? (
        <p className="st-note-warn" style={{ marginTop: 10 }}>受扰矿工或躲避秒数超出范围，已保留行军时间，暂停停采与转矿损失计算。</p>
      ) : (
        <>
          <div className="st-split-cards">
            <article className={`st-sub-card${state.action === 'relocate' ? ' is-active' : ''}`}>
              <div className="st-sub-card-head">
                <span>转赴次金</span>
                {state.action === 'relocate' && <span className="st-source-badge">当前查看</span>}
              </div>
              <strong>{res.relocLossGold !== null ? <span className="num nw">{fmt2(res.relocLossGold)} 金</span> : '暂停估算'}</strong>
              <p className="st-muted-xs">
                {res.relocMissingReason
                  ?? <><span className="num nw">{state.miners} 名</span>矿工 · {selfZh}村民移速 <span className="num nw">{fmt2(res.selfVillagerSpeed)} 格/秒</span> · 单程 <span className="num nw">{fmt2(res.relocSeconds?.typical ?? 0)} 秒</span></>}
              </p>
            </article>

            <article className={`st-sub-card${state.action === 'hide' ? ' is-active' : ''}`}>
              <div className="st-sub-card-head">
                <span>躲入城镇中心</span>
                {state.action === 'hide' && <span className="st-source-badge">当前查看</span>}
              </div>
              <strong><span className="num nw">{fmt2(res.hideLossGold)} 金</span></strong>
              <p className="st-muted-xs">
                <span className="num nw">{state.miners} 名</span>矿工 · 停采 <span className="num nw">{state.hideSeconds} 秒</span> · 采金 <span className="num nw">{fmt2(res.selfGoldRatePerMin)} 金/分</span>
              </p>
            </article>
          </div>
          {res.breakEvenSec !== null && (
            <p className="st-note-info" style={{ marginTop: 10 }}>
              <strong>损失相同的停采时长：<span className="num nw">{fmt2(res.breakEvenSec)} 秒</span></strong>。停采超过这个时长，转矿损失更小。两种损失不相加，均不含新采矿场的 <span className="num nw">100 木</span>。
            </p>
          )}
        </>
      )}
    </section>
  );
}
