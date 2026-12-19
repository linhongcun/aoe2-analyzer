import { MAX_TIMELINE_HITS, sampleContactHitTimes } from '../../../domain/battleReplay';
import type { DuelResult, GroupOutcome, OneVOneResult } from '../../../domain/duel';
import type { Sim2dSide, Sim2dStatus } from '../../../domain/sim2d/types';
import type { Resolved } from '../logic/duelSide';
import type { ReplaySeekHandler } from '../logic/replayReview';
import { formatHp } from '../../../domain/hpFormat';
import { formatGameSeconds } from '../logic/duelTime';
import type { Sim2dGroupTimelineSeries } from '../logic/sim2dAdapter';

export interface Sim2dOneTimelineData {
  readonly duration: number;
  readonly status: Sim2dStatus;
  readonly winner: Sim2dSide | 'draw' | null;
  readonly hitsA: readonly number[];
  readonly hitsB: readonly number[];
  readonly hitDropsA?: number;
  readonly hitDropsB?: number;
  readonly aDamagePerHit?: number;
  readonly bDamagePerHit?: number;
  readonly winnerHp?: number;
  readonly loserMaxHp?: number;
}

export interface Sim2dGroupTimelineData {
  readonly duration: number;
  readonly timeline?: readonly [number, number, number][];
  readonly series?: Sim2dGroupTimelineSeries;
}

export function OneTimeline({
  A,
  B,
  result,
  sim2d,
  onSeekTime,
}: {
  A: Resolved;
  B: Resolved;
  result?: DuelResult | OneVOneResult;
  sim2d?: Sim2dOneTimelineData;
  onSeekTime?: ReplaySeekHandler;
}) {
  if (sim2d) {
    const T = Math.max(sim2d.duration, 0.01);
    const winnerKey = sim2d.status === 'win' && (sim2d.winner === 'a' || sim2d.winner === 'b') ? sim2d.winner : null;
    const loserKey = winnerKey === 'a' ? 'b' : winnerKey === 'b' ? 'a' : null;
    const winnerSide = winnerKey === 'a' ? A : B;
    const loserSide = loserKey === 'a' ? A : B;
    const winnerHits = winnerKey === 'a' ? sim2d.hitsA : sim2d.hitsB;
    const loserHits = loserKey === 'a' ? sim2d.hitsA : sim2d.hitsB;
    const winnerDmg = winnerKey === 'a' ? sim2d.aDamagePerHit : sim2d.bDamagePerHit;
    const loserDmg = loserKey === 'a' ? sim2d.aDamagePerHit : sim2d.bDamagePerHit;
    const askWhy = Boolean(winnerKey && loserKey && winnerDmg !== undefined && loserDmg !== undefined && loserDmg > winnerDmg);
    const rawA = sim2d.hitDropsA ?? sim2d.hitsA.length;
    const rawB = sim2d.hitDropsB ?? sim2d.hitsB.length;
    const shownCount = sim2d.hitsA.length + sim2d.hitsB.length;
    const truncated = rawA + rawB > shownCount;
    const hitButton = (directionKey: 'ab' | 'ba', side: 'a' | 'b', t: number, index: number, oppositeHits: readonly number[]) => {
      const target = side === 'a' ? 'B' : 'A';
      const sameTimeOther = oppositeHits.some((ot) => Math.abs(ot - t) < 0.001);
      return (
        <button
          key={`${directionKey}-${side}-${index}`}
          type="button"
          className="duel-hit-point"
          data-t={`duel-hit-point-${directionKey}-${side}-${index}`}
          style={{ left: `${4 + (t / T) * 92}%` }}
          aria-label={`跳到 ${formatGameSeconds(t)} 秒，${side.toUpperCase()} 打 ${target} 第 ${index + 1} 次命中${sameTimeOther ? `（同刻 ${target} 也命中）` : ''}`}
          onClick={(event) => onSeekTime?.(t, { review: true, fromKeyboard: event.detail === 0 })}
        />
      );
    };
    const hollowMarker = (directionKey: 'ab' | 'ba', side: 'a' | 'b', t: number, index: number) => (
      <span
        key={`${directionKey}-${side}-${index}`}
        className="duel-hit-point is-incoming"
        aria-hidden="true"
        style={{ left: `${4 + (t / T) * 92}%` }}
      />
    );
    const rows = [
      { key: 'ab' as const, label: 'A 打 B', solidSide: 'a' as const, solidHits: sim2d.hitsA, hollowSide: 'b' as const, hollowHits: sim2d.hitsB },
      { key: 'ba' as const, label: 'B 打 A', solidSide: 'b' as const, solidHits: sim2d.hitsB, hollowSide: 'a' as const, hollowHits: sim2d.hitsA },
    ];
    const denseHits = [
      ...sim2d.hitsA.map((t, index) => ({ side: 'a' as const, t, index })),
      ...sim2d.hitsB.map((t, index) => ({ side: 'b' as const, t, index })),
    ].sort((x, y) => x.t - y.t || x.side.localeCompare(y.side));
    return (
      <>
        <h3 className="duel-timeline-title">伤害原因与本局掉血时间线（实心为本方命中，空心为对方命中）</h3>
        {winnerKey && loserKey && winnerHits.length > 0 && sim2d.winnerHp !== undefined && sim2d.loserMaxHp !== undefined && (
          <p className="duel-damage-answer" data-t="duel-damage-answer">
            {askWhy && <span className="duel-damage-question">{loserSide.u.zh} 每击伤害更高，为什么还是输了？答：</span>}
            <span>
              {winnerKey.toUpperCase()} · {winnerSide.u.zh}第 <span className="num nw">{winnerHits.length}</span> 击打完对方{' '}
              <span className="num nw">{formatHp(sim2d.loserMaxHp)}</span> 生命。此前 {loserKey.toUpperCase()} · {loserSide.u.zh}只打出{' '}
              <span className="num nw">{loserHits.length}</span> 击，{winnerKey.toUpperCase()} · {winnerSide.u.zh}还剩{' '}
              <span className="num nw">{formatHp(sim2d.winnerHp)}</span> 生命。
            </span>
          </p>
        )}
        <p className="note duel-hit-sample-note" data-t="duel-hit-sample-note">
          按对方生命下降的画面采样，同帧可能有多次伤害。选取时间可回看。
        </p>
        <div className="duel-hit-timeline" data-t="duel-hit-timeline">
          {rows.map((row) => (
            <div key={row.key} className="duel-hit-row">
              <span className="duel-hit-label">{row.label}</span>
              <div className="duel-hit-track">
                {row.hollowHits.map((t, index) => hollowMarker(row.key, row.hollowSide, t, index))}
                {row.solidHits.map((t, index) => hitButton(row.key, row.solidSide, t, index, row.hollowHits))}
              </div>
            </div>
          ))}
          <div className="tl-axis">
            <span>0 秒</span>
            <span className="num nw">{formatGameSeconds(T)} 秒</span>
          </div>
        </div>
        {truncated && (
          <p className="note" data-t="duel-hit-truncated-note">
            原始下降画面 <span className="num nw">{rawA + rawB}</span> 次，时间轴按时间均匀抽取 <span className="num nw">{shownCount}</span> 个采样点。
          </p>
        )}
        {shownCount > 12 && (
          <details className="duel-hit-list-details" data-t="duel-hit-list-details">
            <summary>查看全部采样时间</summary>
            <ol className="duel-hit-list">
              {denseHits.map((hit) => (
                <li key={`${hit.side}-${hit.index}`}>
                  <button type="button" disabled={!onSeekTime} onClick={(event) => onSeekTime?.(hit.t, { review: true, fromKeyboard: event.detail === 0 })}>
                    <span className="num nw">{formatGameSeconds(hit.t)} 秒</span> · {hit.side.toUpperCase()} 打 {hit.side === 'a' ? 'B' : 'A'} 第{' '}
                    {hit.index + 1} 次
                  </button>
                </li>
              ))}
            </ol>
          </details>
        )}
      </>
    );
  }
  if (!result) return null;
  const isContact = 'mode' in result && result.mode === 'contact';
  const T = isContact ? Math.max(result.duration, 0.01) : Math.max(result.ab.time ?? 0, result.ba.time ?? 0, result.duration, 0.01);
  return (
    <>
      <h3 className="duel-timeline-title">{isContact ? '估算攻击时间线' : '理论攻击时间线'}（每个点为一次攻击，竖线为击杀时刻）</h3>
      <div className="duel-tl">
        {(
          [
            ['a', A, result.ab],
            ['b', B, result.ba],
          ] as const
        ).map(([k, s, w]) => {
          const fillPct = isContact ? (result.duration / T) * 100 : !w.canAttack ? 0 : (Math.min(w.time ?? result.duration, result.duration) / T) * 100;
          const hitTimes = isContact
            ? sampleContactHitTimes(result.replay, k, MAX_TIMELINE_HITS)
            : w.canAttack && s.F.rof > 0
              ? Array.from({ length: Math.min(w.hits, MAX_TIMELINE_HITS) }, (_, i) => i * s.F.rof).filter((t) => t <= result.duration + 1e-9)
              : [];
          const killTime = isContact
            ? (result.status === 'win' && result.winner === k) || result.status === 'draw'
              ? result.duration
              : null
            : w.canAttack && w.time !== null && w.time <= result.duration + 1e-9
              ? w.time
              : null;
          return (
            <div key={k} className={`tl-row tl-${k}`}>
              <span className="tl-l">{k.toUpperCase()}</span>
              <div className="tl-track">
                <div className="tl-fill" style={{ width: `${fillPct}%` }} />
                {hitTimes.map((t, i) => (
                  <i key={i} className="tl-hit" style={{ left: `${(t / T) * 100}%` }} />
                ))}
                {killTime !== null && <b className="tl-kill" style={{ left: `${(killTime / T) * 100}%` }} title={`击杀 ${formatGameSeconds(killTime)} 秒`} />}
              </div>
            </div>
          );
        })}
        <div className="tl-axis">
          <span>0 秒</span>
          <span className="num nw">{formatGameSeconds(T)} 秒</span>
        </div>
      </div>
    </>
  );
}

export function GroupTimeline({ result, sim2d, na, nb }: { result?: GroupOutcome; sim2d?: Sim2dGroupTimelineData; na: number; nb: number }) {
  const duration = sim2d ? sim2d.duration : (result?.duration ?? 0);
  const series = sim2d?.series;
  const rawPoints = series ? series.points : (sim2d?.timeline ?? result?.timeline ?? []).map(([t, a, b]) => [t, a, b, a, b] as const);
  if (!rawPoints.length) return null;
  const aHasDismount = Boolean(series?.aHasDismount);
  const bHasDismount = Boolean(series?.bHasDismount);
  const hasDismountLine = aHasDismount || bHasDismount;
  const T = Math.max(duration, 0.01),
    W = 600,
    H = 120,
    PAD_Y = hasDismountLine ? 4 : 0,
    M = Math.max(1, na, nb);
  const yOf = (v: number) => (PAD_Y + (1 - v / M) * (H - PAD_Y * 2)).toFixed(1);
  const path = (idx: 1 | 2 | 3 | 4) =>
    rawPoints
      .map((pt, j) => {
        const x = ((pt[0] / T) * W).toFixed(1);
        const y = yOf(pt[idx]);
        return j ? `H${x}V${y}` : `M${x},${y}`;
      })
      .join(' ') + `H${((duration / T) * W).toFixed(1)}`;
  return (
    <>
      <h3 className="duel-timeline-title">存活数量随时间变化</h3>
      {(
        <div className="duel-chart-legend" data-t="duel-chart-legend">
          <span className="duel-chart-leg-item">
            <i className="duel-chart-swatch is-solid is-a" aria-hidden="true" />
            {aHasDismount ? 'A 总存活（含下马）' : 'A 总存活'}
          </span>
          {aHasDismount && (
            <span className="duel-chart-leg-item">
              <i className="duel-chart-swatch is-dashed is-a" aria-hidden="true" />A 骑乘存活
            </span>
          )}
          <span className="duel-chart-leg-item">
            <i className="duel-chart-swatch is-dashed is-b" aria-hidden="true" />
            {bHasDismount ? 'B 总存活（含下马）' : 'B 总存活'}
          </span>
          {bHasDismount && (
            <span className="duel-chart-leg-item">
              <i className="duel-chart-swatch is-dotted is-b" aria-hidden="true" />B 骑乘存活
            </span>
          )}
        </div>
      )}
      <svg
        className="duel-chart"
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={hasDismountLine ? '存活数量随时间变化（含骑乘存活虚线）' : '存活数量随时间变化'}
      >
        <path d={path(1)} className="ln-a" />
        <path d={path(2)} className="ln-b" />
        {aHasDismount && <path d={path(3)} className="ln-a-mounted" data-t="duel-chart-mounted-a" />}
        {bHasDismount && <path d={path(4)} className="ln-b-mounted" data-t="duel-chart-mounted-b" />}
      </svg>
      <div className="tl-axis duel-chart-axis">
        <span>0 秒</span>
        <span className="num nw">{formatGameSeconds(T)} 秒</span>
      </div>
    </>
  );
}
