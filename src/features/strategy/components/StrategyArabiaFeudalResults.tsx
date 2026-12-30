/**
 * 阿拉伯开放快攻转金结论先行结果区与互斥双卡（issue 2682）。
 * 主句用未舍入原值比较两账（绝不相加、不强改更省者）；金损使用中性文本色。
 */
import { useMemo } from 'react';
import { civByEn, type Core } from '../../../data';
import type { MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import { computeArabiaFeudal, type ArabiaFeudalState } from '../../../domain/strategyArabiaFeudal';
import type { StrategyInvalidField } from '../../../domain/strategyRoute';
import type { Trees } from '../../../domain/types';
import { fmt2 } from '../strategyFormatHelpers';

export interface StrategyArabiaFeudalResultsProps {
  readonly core: Core;
  readonly trees: Trees;
  readonly model: MapPhysicalModel | null;
  readonly size: MapMatchSize;
  readonly civ: string;
  readonly state: ArabiaFeudalState;
  readonly invalidFields: readonly StrategyInvalidField[];
  readonly onResetTopic: () => void;
}

export function StrategyArabiaFeudalResults({
  core,
  trees,
  model,
  size,
  civ,
  state,
  invalidFields,
  onResetTopic,
}: StrategyArabiaFeudalResultsProps) {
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

  const marchP50Text = res.marchSeconds ? `${fmt2(res.marchSeconds.typical)} 秒` : null;
  const hasBothLedgers = !onlyGoldFieldErr && res.relocLossGold !== null;
  const lossDiff = hasBothLedgers ? res.hideLossGold - res.relocLossGold! : null;
  const lossEps = hasBothLedgers
    ? 1e-9 * Math.max(1, Math.abs(res.hideLossGold), Math.abs(res.relocLossGold!))
    : 0;
  const lossesEqual = lossDiff !== null && Math.abs(lossDiff) <= lossEps;
  const hideCheaper = lossDiff !== null && !lossesEqual && lossDiff < 0;

  let headline: string;
  let subline: string;
  if (onlyGoldFieldErr) {
    headline = marchP50Text ? `行军约 ${marchP50Text}` : '行军时间待加载';
    subline = '受扰矿工或躲避秒数超出范围，已保留行军时间，暂停停采与转矿损失计算。';
  } else if (hasBothLedgers && lossDiff !== null) {
    const compareClause = lossesEqual
      ? '两种方案少采的金相同'
      : `${hideCheaper ? '躲城' : '转矿'}省 ${fmt2(Math.abs(lossDiff))} 金`;
    headline = marchP50Text ? `行军约 ${marchP50Text}，${compareClause}` : compareClause;
    subline = `${selfZh} ${res.raider?.zh ?? '快攻兵'} · ${res.marchRouteLabel} · 高亮仅标本次查看项，不改变更省结论。`;
  } else {
    headline = marchP50Text ? `行军约 ${marchP50Text}` : '行军时间待加载';
    subline = res.relocMissingReason ?? res.marchMissingReason ?? `${selfZh} ${res.raider?.zh ?? '快攻兵'} · ${res.marchRouteLabel}`;
  }

  return (
    <div className="st-af-results">
      <section className="st-answer-hero" aria-label="快攻行军与停采对照">
        <p className="st-answer-kicker">
          {selfZh} {res.raider?.zh ?? '快攻兵'} · {size} · {res.marchRouteLabel}
        </p>
        <h2 className="st-answer-headline">{headline}</h2>
        <p className="st-answer-sub">{subline}</p>

        {onlyGoldFieldErr ? (
          <p className="st-note-warn">请修正受扰矿工或躲避秒数后再查看停采与转矿两账。</p>
        ) : (
          <div className="st-split-cards">
            <article className={`st-sub-card${state.action === 'hide' ? ' is-active' : ''}`}>
              <div className="st-sub-card-head">
                <span>躲入城镇中心</span>
                {state.action === 'hide' && <span className="st-source-badge">当前查看</span>}
              </div>
              <strong className="st-neutral-loss"><span className="num nw">{fmt2(res.hideLossGold)} 金</span></strong>
              <p className="st-muted-xs">
                <span className="num nw">{state.miners} 名</span>矿工 · 停采 <span className="num nw">{state.hideSeconds} 秒</span> · 采金 <span className="num nw">{fmt2(res.selfGoldRatePerMin)} 金/分</span>
              </p>
            </article>

            <article className={`st-sub-card${state.action === 'relocate' ? ' is-active' : ''}`}>
              <div className="st-sub-card-head">
                <span>转赴次金</span>
                {state.action === 'relocate' && <span className="st-source-badge">当前查看</span>}
              </div>
              <strong className="st-neutral-loss">
                {res.relocLossGold !== null ? <span className="num nw">{fmt2(res.relocLossGold)} 金</span> : '暂停估算'}
              </strong>
              <p className="st-muted-xs">
                {res.relocMissingReason
                  ?? <><span className="num nw">{state.miners} 名</span>矿工 · 村民移速 <span className="num nw">{fmt2(res.selfVillagerSpeed)} 格/秒</span> · 单程 <span className="num nw">{fmt2(res.relocSeconds?.typical ?? 0)} 秒</span></>}
              </p>
            </article>
          </div>
        )}
        {size !== '1v1' && (
          <p className="st-note-info">团战中边家先看接敌，内家另计支援路程。</p>
        )}
      </section>

      <section className="st-card" aria-label="行军与转矿过程明细">
        <h2>行军分位与采金明细</h2>
        <div className="st-af-kpi-grid">
          <div className="st-fi-kv">
            <span className="st-fi-kv-label">出击行军（P10 / P50 / P90）</span>
            <span className="st-fi-kv-val num nw">
              {res.marchSeconds
                ? `${fmt2(res.marchSeconds.min)} / ${fmt2(res.marchSeconds.typical)} / ${fmt2(res.marchSeconds.max)} 秒`
                : '—'}
            </span>
            <span className="st-fi-kv-sub">
              {res.marchTiles
                ? <>可通行 <span className="num nw">{fmt2(res.marchTiles.min)} / {fmt2(res.marchTiles.typical)} / {fmt2(res.marchTiles.max)} 格</span> · 移速 <span className="num nw">{fmt2(res.raiderSpeed ?? 0)} 格/秒</span></>
                : (res.marchMissingReason ?? '等待样本')}
            </span>
          </div>

          <div className="st-fi-kv">
            <span className="st-fi-kv-label">主金转次金（P10 / P50 / P90）</span>
            <span className="st-fi-kv-val num nw">
              {res.relocSeconds
                ? `${fmt2(res.relocSeconds.typical)} 秒`
                : '—'}
            </span>
            <span className="st-fi-kv-sub">
              {res.relocTiles
                ? <>可通行 <span className="num nw">{fmt2(res.relocTiles.min)} / {fmt2(res.relocTiles.typical)} / {fmt2(res.relocTiles.max)} 格</span> · 采金 <span className="num nw">{fmt2(res.selfGoldRatePerMin)} 金/分</span></>
                : (res.relocMissingReason ?? '等待样本')}
            </span>
          </div>
        </div>

        {!onlyGoldFieldErr && res.breakEvenSec !== null && (
          <p className="st-note-info st-fi-mt">
            <strong>损失相同的停采时长：<span className="num nw">{fmt2(res.breakEvenSec)} 秒</span></strong>。停采超过这个时长，转矿损失更小。两种损失不相加。
          </p>
        )}
        <p className="st-muted-xs st-fi-mt">同样停工时间，采金越快，少采的金就越多。未计回程和新采矿营（新采矿场 <span className="num nw">100 木</span>）。</p>
      </section>
    </div>
  );
}
