import type { RefObject } from 'react';
import type { GroupResult, OneVOneResult } from '../../../domain/duel';
import { formatHp } from '../../../domain/hpFormat';
import type { DuelSummaryWinner } from '../logic/duelSummary';
import type { Resolved } from '../logic/duelSide';
import { duelOutcomeTitle } from '../logic/duelOutcomeCopy';
import { formatGameSeconds } from '../logic/duelTime';
import { DuelOutcomeHeader } from './DuelOutcomeHeader';

interface CommonProps {
  readonly model: '快速解析' | '静态对照';
  readonly tone: DuelSummaryWinner;
  readonly headingRef?: RefObject<HTMLHeadingElement>;
  readonly onBackToConfig?: () => void;
}

function staticTitle(r: Extract<OneVOneResult, { mode: 'static-fallback' }>, aName: string, bName: string): string {
  if (r.outcome === 'win' && (r.winner === 'a' || r.winner === 'b')) return duelOutcomeTitle('win', r.winner, r.winner === 'a' ? aName : bName);
  if (r.outcome === 'draw') return duelOutcomeTitle('draw', 'draw', '');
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
        {contact ? '估算' : '理论攻击用时'} <span className="num nw">{formatGameSeconds(r.duration)}</span> 游戏秒
      </>
    ) : undefined;
  const neutralAlive = contact
    ? r.status === 'draw'
      ? 'A 余 0 · B 余 0'
      : `A 余 ${r.aHp > 0 ? 1 : 0} · B 余 ${r.bHp > 0 ? 1 : 0}`
    : r.outcome === 'draw'
      ? 'A 余 0 · B 余 0'
      : 'A 余 1 · B 余 1';
  return (
    <DuelOutcomeHeader
      title={title}
      model={model}
      tone={tone}
      neutral={!hasWin}
      headingRef={headingRef}
      onBackToConfig={onBackToConfig}
      durationText={durationText}
      primaryMetric={
        hasWin ? (
          <>
            <strong className="num nw">
              剩余生命 {formatHp(r.remaining)} / {formatHp(fullHp)}
            </strong>
            <small>{contact ? '快速解析估算值' : '平地理论对照值'}</small>
          </>
        ) : (
          <>
            <strong className="num nw">{neutralAlive}</strong>
            <small>{contact ? '停止时存活读数' : '理论对照，不按实战结算'}</small>
          </>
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
      neutral={!hasWin}
      headingRef={headingRef}
      onBackToConfig={onBackToConfig}
      durationText={
        <>
          估算 <span className="num nw">{formatGameSeconds(g.duration)}</span> 游戏秒
        </>
      }
      primaryMetric={
        hasWin ? (
          <>
            <strong className="num nw">
              终局存活 {g.winner === 'a' ? g.aAlive : g.bAlive} / {g.winner === 'a' ? na : nb}
            </strong>
            <small>
              终局生命 <span className="num nw">{formatHp(g.hpLeft)}</span> · 快速解析估算值
            </small>
          </>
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
