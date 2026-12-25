/** 竞技场拍堡「同局对比买石 2 手」结果区按需对照卡（issue 2587）。 */
import { useEffect, useRef, useState } from 'react';
import type { BuildTimeline } from '../../../domain/buildSim';
import type { CustomBuildPlanResult } from '../../../domain/customBuildPlanner';
import {
  isArenaCastleBuyStoneEligible,
  runArenaBuyStoneCompare,
  type ArenaBuyStoneCompareResult,
} from '../../../domain/sandboxCounterfactual';
import { formatSandboxClock } from '../../../domain/sandboxDuelCore';
import { Icon } from '../../../shared/ui/Icon';
import type { CustomBuildDraft } from './customBuildCodec';
import type { PlannerContext } from './plannerAdapter';

export interface SandboxArenaCastleCompareProps {
  readonly draft: CustomBuildDraft;
  readonly result: CustomBuildPlanResult;
  readonly timeline: BuildTimeline;
  readonly ctx: PlannerContext;
  readonly resultGeneration: number;
  readonly configKey: string;
  readonly blocked: boolean;
  readonly onApplyBuyStone?: () => void;
  readonly onReturnConfig?: () => void;
}

const fmt1 = (n: number) => Math.abs(n).toFixed(1);

function verdictCopy(res: ArenaBuyStoneCompareResult): { readonly title: string; readonly sub: string | null; readonly tone: 'good' | 'warn' | 'neutral' } {
  switch (res.verdict) {
    case 'buy2_faster':
      return { title: `买石 2 手更早落堡（早 ${fmt1(res.deltaSec ?? 0)}s）`, sub: '按城堡完工时间比较，相差不超过 3.0s 视为近似持平。', tone: 'good' };
    case 'mine_faster':
      return { title: `纯挖石更早落堡（早 ${fmt1(res.deltaSec ?? 0)}s）`, sub: '按城堡完工时间比较，相差不超过 3.0s 视为近似持平。', tone: 'warn' };
    case 'near_tie':
      return { title: `两种方案落堡近似持平（差 ${fmt1(res.deltaSec ?? 0)}s）`, sub: '按城堡完工时间比较，相差不超过 3.0s 视为近似持平。', tone: 'neutral' };
    case 'insufficient_lots':
      return res.isGoldShortfall
        ? { title: `金币不足，仅成交 ${res.executedLots ?? 0}/2 手`, sub: '仅列实际成交结果，无法判断足额买石的快慢。', tone: 'warn' }
        : { title: res.failureReasonZh ?? `仅成交 ${res.executedLots ?? 0}/2 手`, sub: '仅列实际成交结果，无法判断足额买石的快慢。', tone: 'warn' };
    case 'missing_timestamp':
      return { title: '缺少城堡完工时刻，暂无法比较。', sub: null, tone: 'neutral' };
    case 'infeasible':
      return { title: '买石 2 手不可行。请检查目标与市场设置。', sub: res.failureReasonZh, tone: 'warn' };
  }
}

export function SandboxArenaCastleCompare({
  draft,
  result,
  timeline,
  ctx,
  resultGeneration,
  configKey,
  blocked,
  onApplyBuyStone,
  onReturnConfig,
}: SandboxArenaCastleCompareProps) {
  const eligible =
    result.status === 'feasible' &&
    isArenaCastleBuyStoneEligible({
      mapId: draft.mapId,
      buildings: draft.buildings,
      marketStrategy: draft.market.strategy,
    });
  const cacheKey = `${resultGeneration}|${configKey}`;
  const reqIdRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const [state, setState] = useState<{
    readonly key: string;
    readonly status: 'idle' | 'loading' | 'done' | 'error';
    readonly data: ArenaBuyStoneCompareResult | null;
  }>({ key: cacheKey, status: 'idle', data: null });

  const activeState = !blocked && state.key === cacheKey ? state : { key: cacheKey, status: 'idle' as const, data: null };

  useEffect(() => {
    return () => {
      reqIdRef.current += 1;
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [cacheKey, blocked, eligible]);

  if (!eligible) return null;

  const triggerCompare = (focusAfterRetry = false) => {
    if (blocked || activeState.status === 'loading') return;
    if (activeState.status === 'done' && activeState.data) return;
    const myReq = ++reqIdRef.current;
    const myKey = cacheKey;
    setState({ key: myKey, status: 'loading', data: null });
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        if (reqIdRef.current !== myReq) return;
        try {
          const out = runArenaBuyStoneCompare({ ctx, result, timeline, openingConfig: draft.opening });
          if (reqIdRef.current !== myReq) return;
          setState({ key: myKey, status: 'done', data: out });
          if (focusAfterRetry) headingRef.current?.focus({ preventScroll: true });
        } catch {
          if (reqIdRef.current !== myReq) return;
          setState({ key: myKey, status: 'error', data: null });
        }
      });
    });
  };

  const data = activeState.data;
  const verdict = data ? verdictCopy(data) : null;

  return (
    <section
      className="sbx-arena-castle-card"
      aria-labelledby="sbx-arena-castle-title"
      aria-busy={activeState.status === 'loading'}
      data-testid="sbx-arena-castle-compare"
    >
      <div className="sbx-arena-castle-head">
        <div>
          <h4 id="sbx-arena-castle-title" ref={headingRef} tabIndex={-1}>
            <Icon name="store" />
            <span>竞技场落堡对比</span>
          </h4>
          <p className="sbx-inline-status">仅比较城堡完工时间，保留当前设置。</p>
        </div>
        {activeState.status === 'idle' && (
          <button
            type="button"
            className="sbx-compare-btn"
            disabled={blocked}
            data-testid="sbx-arena-compare-btn"
            onClick={() => triggerCompare(false)}
          >
            同局对比买石 <span className="num nw">2 手</span>
          </button>
        )}
      </div>

      {blocked && <p className="sbx-inline-status">配置已更改，请重新生成方案。</p>}

      {activeState.status === 'loading' && (
        <p className="sbx-inline-status" role="status" aria-live="polite" data-testid="sbx-arena-loading">
          正在对比落堡时间…
        </p>
      )}

      {activeState.status === 'error' && (
        <div className="sbx-compare-actions">
          <p id="sbx-arena-err" className="sbx-inline-status is-warn" role="status" aria-live="polite">
            核算失败。请重试。
          </p>
          <button type="button" className="sbx-compare-btn" aria-describedby="sbx-arena-err" onClick={() => triggerCompare(true)}>
            重试
          </button>
        </div>
      )}

      {activeState.status === 'done' && data && verdict && (
        <div className="ds-grid-sm" data-testid="sbx-arena-compare-result">
          <p
            className={`sbx-inline-status${verdict.tone === 'warn' ? ' is-warn' : ''}`}
            role="status"
            aria-live="polite"
            data-testid="sbx-arena-verdict"
          >
            <strong>{verdict.title}</strong>
            {verdict.sub ? <> {verdict.sub}</> : null}
          </p>

          <table className="sbx-compare-table is-arena">
            <thead>
              <tr>
                <th scope="col">指标</th>
                <th scope="col">当前 · 纯挖石</th>
                <th scope="col">对比 · 买石 <span className="num nw">2 手</span></th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>城堡完工</td>
                <td><span className="num nw">{data.noneCastleDoneAt !== null ? formatSandboxClock(data.noneCastleDoneAt) : '—'}</span></td>
                <td><span className="num nw">{data.buy2CastleDoneAt !== null ? formatSandboxClock(data.buy2CastleDoneAt) : '—'}</span></td>
              </tr>
              <tr>
                <td>实际成交</td>
                <td>无交易</td>
                <td>
                  <span className="num nw">{data.executedLots !== null ? `${data.executedLots}/${data.plannedLots} 手` : '—'}</span>
                </td>
              </tr>
              <tr>
                <td>耗金</td>
                <td>—</td>
                <td><span className="num nw">{data.goldSpent !== null ? `${Math.round(data.goldSpent)} 金` : '—'}</span></td>
              </tr>
              <tr>
                <td>得石</td>
                <td>—</td>
                <td><span className="num nw">{data.stoneGained !== null ? `${Math.round(data.stoneGained)} 石` : '—'}</span></td>
              </tr>
            </tbody>
          </table>

          <div className="sbx-compare-actions">
            {data.verdict === 'infeasible' && onReturnConfig ? (
              <button type="button" className="sbx-compare-btn" onClick={onReturnConfig}>
                返回配置
              </button>
            ) : <span />}
            {data.canApplyBuy2 && onApplyBuyStone && (
              <button
                type="button"
                className="sbx-compare-btn is-primary"
                data-testid="sbx-arena-apply-buy2"
                onClick={onApplyBuyStone}
              >
                切用买石 <span className="num nw">2 手</span>
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
