/** 反事实对照卡 B2：竞技场拍堡「纯挖石与买石 2 手」（issue 2620）。 */
import type { ArenaBuyStoneCompareResult } from '../../../domain/sandboxCounterfactual';
import { formatSandboxClock } from '../../../domain/sandboxDuelCore';
import { Icon } from '../../../shared/ui/Icon';
import { counterfactualTitleId, type CounterfactualSlotState } from './useCounterfactualTask';

const fmt1 = (n: number) => Math.abs(n).toFixed(1);

function verdictCopy(res: ArenaBuyStoneCompareResult): { readonly title: string; readonly tone: 'good' | 'warn' | 'neutral' } {
  switch (res.verdict) {
    case 'buy2_faster':
      return { title: `买石更早落堡，早 ${fmt1(res.deltaSec ?? 0)}s。`, tone: 'good' };
    case 'mine_faster':
      return { title: `纯挖石更早落堡，早 ${fmt1(res.deltaSec ?? 0)}s。`, tone: 'warn' };
    case 'near_tie':
      return { title: `落堡时间接近，相差 ${fmt1(res.deltaSec ?? 0)}s。`, tone: 'neutral' };
    case 'insufficient_lots':
      return { title: '买石未足额成交，不判早晚。', tone: 'warn' };
    case 'missing_timestamp':
      return { title: '缺少城堡完工时刻，不判早晚。', tone: 'neutral' };
    case 'infeasible':
      return { title: '买石方案不可行，不判早晚。', tone: 'warn' };
  }
}

function resolveReversalNote(res: ArenaBuyStoneCompareResult): string | null {
  if (res.noneEndSec === null || res.buy2EndSec === null || res.deltaSec === null) return null;
  const endDiff = Math.round((res.buy2EndSec - res.noneEndSec) * 10) / 10;
  if (res.verdict === 'mine_faster' && endDiff < -0.05) {
    return `买石方案早 ${fmt1(endDiff)}s 结束，但城堡完工更晚。仅按城堡完工时刻判定落堡早晚。`;
  }
  if (res.verdict === 'buy2_faster' && endDiff > 0.05) {
    return `买石方案晚 ${fmt1(endDiff)}s 结束，但城堡完工更早。仅按城堡完工时刻判定落堡早晚。`;
  }
  return null;
}

export interface SandboxCounterfactualArenaCardProps {
  readonly targetCastleCount: number;
  readonly slot: CounterfactualSlotState<ArenaBuyStoneCompareResult>;
  readonly blocked: boolean;
  readonly onRun: () => void;
  readonly onApplyBuyStone?: () => void;
  readonly onReturnConfig?: () => void;
}

export function SandboxCounterfactualArenaCard({
  targetCastleCount,
  slot,
  blocked,
  onRun,
  onApplyBuyStone,
  onReturnConfig,
}: SandboxCounterfactualArenaCardProps) {
  const data = slot.data;
  const verdict = data ? verdictCopy(data) : null;
  const reversalNote = data ? resolveReversalNote(data) : null;
  const endDiff =
    data && data.noneEndSec !== null && data.buy2EndSec !== null
      ? Math.round((data.buy2EndSec - data.noneEndSec) * 10) / 10
      : null;

  return (
    <article
      className="sbx-cf-card"
      aria-labelledby={counterfactualTitleId('arena_castle')}
      aria-busy={slot.status === 'loading'}
      data-testid="sbx-cf-card-arena_castle"
    >
      <div className="sbx-cf-card-head">
        <div>
          <h4 id={counterfactualTitleId('arena_castle')} tabIndex={-1} className="sbx-cf-card-title">
            <Icon name="store" />
            <span>纯挖石与买石 <span className="num nw">2 手</span></span>
            <span className="sbx-cf-context">竞技场 · 第 <span className="num nw">{targetCastleCount}</span> 座城堡</span>
          </h4>
          <p className="sbx-cf-card-sub">保留其他条件，只比较目标城堡的完工时间。</p>
        </div>
        {slot.status === 'idle' && (
          <button
            type="button"
            className="sbx-compare-btn"
            disabled={blocked}
            data-testid="sbx-arena-compare-btn"
            onClick={onRun}
          >
            同局对比买石 <span className="num nw">2 手</span>
          </button>
        )}
      </div>

      {slot.status === 'loading' && (
        <p className="sbx-inline-status" role="status" aria-live="polite" data-testid="sbx-arena-loading">
          正在对比落堡时间…
        </p>
      )}

      {slot.status === 'error' && (
        <div className="sbx-compare-actions">
          <p id="sbx-cf-arena-err" className="sbx-inline-status is-warn" role="status" aria-live="polite">
            本项核算失败，原方案已保留。
          </p>
          <button type="button" className="sbx-compare-btn" aria-describedby="sbx-cf-arena-err" disabled={blocked} onClick={onRun}>
            重试
          </button>
        </div>
      )}

      {slot.status === 'done' && data && verdict && (
        <div className="sbx-cf-result-grid" data-testid="sbx-arena-compare-result">
          <div className="sbx-cf-table-col">
            <table className="sbx-compare-table is-arena">
              <thead>
                <tr>
                  <th scope="col">指标</th>
                  <th scope="col">本局 · 纯挖石</th>
                  <th scope="col">买石 <span className="num nw">2 手</span></th>
                </tr>
              </thead>
              <tbody>
                <tr className="sbx-cf-primary-row">
                  <td><strong>城堡完工</strong></td>
                  <td><strong className="num nw">{data.noneCastleDoneAt !== null ? formatSandboxClock(data.noneCastleDoneAt) : '未取得'}</strong></td>
                  <td><strong className="num nw">{data.buy2CastleDoneAt !== null ? formatSandboxClock(data.buy2CastleDoneAt) : '未取得'}</strong></td>
                </tr>
                <tr data-testid="sbx-cf-arena-end-row">
                  <td>方案终点</td>
                  <td><span className="num nw">{data.noneEndSec !== null ? formatSandboxClock(data.noneEndSec) : '未取得'}</span></td>
                  <td><span className="num nw">{data.buy2EndSec !== null ? formatSandboxClock(data.buy2EndSec) : '未取得'}</span></td>
                </tr>
                <tr>
                  <td>买石成交</td>
                  <td>不买石</td>
                  <td><span className="num nw">{data.executedLots !== null ? `${data.executedLots}/${data.plannedLots} 手` : '未取得'}</span></td>
                </tr>
                <tr>
                  <td>耗金 / 得石</td>
                  <td>不交易</td>
                  <td>
                    {data.goldSpent !== null && data.stoneGained !== null ? (
                      <span className="num nw">{Math.round(data.goldSpent)} 金 / {Math.round(data.stoneGained)} 石</span>
                    ) : (
                      '未取得'
                    )}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="sbx-cf-side-col">
            <p
              className={`sbx-inline-status${verdict.tone === 'warn' ? ' is-warn' : ''}`}
              role="status"
              aria-live="polite"
              data-testid="sbx-arena-verdict"
            >
              <strong>{verdict.title}</strong>
            </p>
            {data.failureReasonZh && (
              <p className="sbx-inline-status is-warn" data-testid="sbx-cf-arena-fail-reason">{data.failureReasonZh}</p>
            )}
            {reversalNote && (
              <p className="sbx-inline-status is-warn" data-testid="sbx-cf-arena-reversal">{reversalNote}</p>
            )}
            {!reversalNote && endDiff !== null && Math.abs(endDiff) > 0.05 && (
              <p className="sbx-bill-note">仅按目标城堡完工时刻判定早晚。</p>
            )}
            <p className="sbx-bill-note">仅按目标城堡完工时刻判定早晚。切用将更新市场策略并重新生成方案。</p>
            <div className="sbx-compare-actions">
              {data.verdict === 'infeasible' && onReturnConfig && (
                <button type="button" className="sbx-compare-btn" onClick={onReturnConfig}>
                  修改配置
                </button>
              )}
              {data.canApplyBuy2 && onApplyBuyStone && (
                <button
                  type="button"
                  className="sbx-compare-btn is-primary"
                  data-testid="sbx-arena-apply-buy2"
                  disabled={blocked}
                  onClick={onApplyBuyStone}
                >
                  切用买石 <span className="num nw">2 手</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </article>
  );
}
