import type { RefObject } from 'react';
import type { GroupResult, OneVOneResult } from '../../../domain/duel';
import type { DuelSummaryWinner } from '../logic/duelSummary';
import type { Resolved } from '../logic/duelSide';
import { duelOutcomeTitle } from '../logic/duelOutcomeCopy';
import { formatGameSeconds } from '../logic/duelTime';
import { DuelOutcomeHeader, FinalMetric } from './DuelOutcomeHeader';

interface CommonProps {
  readonly model: '快速解析' | '静态对照';
  readonly tone: DuelSummaryWinner;
  readonly headingRef?: RefObject<HTMLHeadingElement>;
  readonly onBackToConfig?: () => void;
  readonly riskAnchorLabel?: string | null;
  readonly onJumpToMechBox?: () => void;
}

function staticTitle(r: Extract<OneVOneResult, { mode: 'static-fallback' }>, aName: string, bName: string): string {
  if (r.outcome === 'win' && (r.winner === 'a' || r.winner === 'b')) return `${r.winner.toUpperCase()} · ${r.winner === 'a' ? aName : bName} 理论先击杀`;
  if (r.outcome === 'draw') return '理论攻击用时相同';
  if (r.outcome === 'both-no-attack') return '未分 · 双方均无普通攻击';
  return '未分 · 无法通过普通攻击击杀';
}

/** 超限或后台失败后的 1v1 快速解析 / 静态对照卡头；标题、时长与剩余读数与 2D 卡头同构但口径明确分开。 */
export function OneFallbackOutcomeHeader({
  r,
  A,
  B,
  model,
  tone,
  headingRef,
  onBackToConfig,
  riskAnchorLabel,
  onJumpToMechBox,
}: CommonProps & {
  readonly r: OneVOneResult;
  readonly A: Resolved;
  readonly B: Resolved;
}) {
  const contact = r.mode === 'contact';
  const status = contact ? r.status : r.outcome === 'win' ? 'win' : r.outcome === 'draw' ? 'draw' : 'no-kill';
  const winner = contact ? r.winner : r.outcome === 'win' && (r.winner === 'a' || r.winner === 'b') ? r.winner : null;
  const winnerSide = winner === 'a' ? A : B;
  const title = contact ? duelOutcomeTitle(r.status, r.winner, winnerSide.u.zh) : staticTitle(r, A.u.zh, B.u.zh);
  const hasWin = status === 'win' && (winner === 'a' || winner === 'b');
  const fullHp = winnerSide.F.hp;
  const durationText =
    contact || r.outcome === 'win' || r.outcome === 'draw' ? (
      <>
        {contact ? '估算' : '理论攻击用时'} <span className="num nw">{formatGameSeconds(r.duration)} 游戏秒</span>
      </>
    ) : undefined;
  const neutralAlive = contact ? `A 余 ${r.aHp > 0 ? 1 : 0} · B 余 ${r.bHp > 0 ? 1 : 0}` : null;
  return (
    <DuelOutcomeHeader
      title={title}
      model={model}
      tone={tone}
      neutral={!hasWin || model === '静态对照'}
      headingRef={headingRef}
      onBackToConfig={onBackToConfig}
      riskAnchorLabel={riskAnchorLabel}
      onJumpToMechBox={onJumpToMechBox}
      durationText={durationText}
      primaryMetric={
        !contact || model === '静态对照' ? null : hasWin ? (
          <FinalMetric kind="one" hp={r.remaining} maxHpTotal={fullHp} />
        ) : (
          <><strong className="num nw">{neutralAlive}</strong><small>停止时存活读数</small></>
        )
      }
      secondaryMetrics={contact ? <span>开阔平地共享接触面估算</span> : <span>平地理论攻击，不计接近、治疗与招降</span>}
    />
  );
}

/** 群战快速解析卡头：用实际返回的胜负 / 停止原因与同口径存活读数，不伪装成 2D 回放。 */
export function GroupFallbackOutcomeHeader({
  g,
  A,
  B,
  na,
  nb,
  model,
  tone,
  headingRef,
  onBackToConfig,
  riskAnchorLabel,
  onJumpToMechBox,
}: CommonProps & {
  readonly g: Exclude<GroupResult, { status: 'error' }>;
  readonly A: Resolved;
  readonly B: Resolved;
  readonly na: number;
  readonly nb: number;
}) {
  const winnerUnit = g.winner === 'a' ? A.u.zh : B.u.zh;
  const hasWin = g.status === 'win' && (g.winner === 'a' || g.winner === 'b');
  return (
    <DuelOutcomeHeader
      title={duelOutcomeTitle(g.status, g.winner, winnerUnit)}
      model={model}
      tone={tone}
      neutral={!hasWin || model === '静态对照'}
      headingRef={headingRef}
      onBackToConfig={onBackToConfig}
      riskAnchorLabel={riskAnchorLabel}
      onJumpToMechBox={onJumpToMechBox}
      durationText={
        <>
          估算 <span className="num nw">{formatGameSeconds(g.duration)} 游戏秒</span>
        </>
      }
      primaryMetric={
        model === '静态对照' ? null : hasWin ? (
          <FinalMetric kind="group" alive={g.winner === 'a' ? g.aAlive : g.bAlive} initial={g.winner === 'a' ? na : nb} hp={g.hpLeft} />
        ) : (
          <>
            <strong className="num nw">
              A 余 {g.aAlive} · B 余 {g.bAlive}
            </strong>
            <small>停止时存活读数</small>
          </>
        )
      }
      secondaryMetrics={<span>开阔平地共享接触面估算</span>}
    />
  );
}
