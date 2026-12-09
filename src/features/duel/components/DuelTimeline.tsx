import { MAX_TIMELINE_HITS, sampleContactHitTimes } from '../../../domain/battleReplay';
import type { DuelResult, GroupOutcome, OneVOneResult } from '../../../domain/duel';
import type { Sim2dSide, Sim2dStatus } from '../../../domain/sim2d/types';
import { r1, type Resolved } from '../logic/duelSide';

export interface Sim2dOneTimelineData {
  readonly duration: number;
  readonly status: Sim2dStatus;
  readonly winner: Sim2dSide | 'draw' | null;
  readonly hitsA: readonly number[];
  readonly hitsB: readonly number[];
}

export interface Sim2dGroupTimelineData {
  readonly duration: number;
  readonly timeline: readonly [number, number, number][];
}

export function OneTimeline({ A, B, result, sim2d }: { A: Resolved; B: Resolved; result?: DuelResult | OneVOneResult; sim2d?: Sim2dOneTimelineData }) {
  if (sim2d) {
    const T = Math.max(sim2d.duration, 0.01);
    return (
      <>
        <h3 className="duel-timeline-title">时间线（每个点为一次命中，竖线为击杀时刻）</h3>
        <div className="duel-tl">
          {(
            [
              ['a', sim2d.hitsA],
              ['b', sim2d.hitsB],
            ] as const
          ).map(([k, hits]) => {
            const killTime = (sim2d.status === 'win' && sim2d.winner === k) || sim2d.status === 'draw' ? sim2d.duration : null;
            return (
              <div key={k} className={`tl-row tl-${k}`}>
                <span className="tl-l">{k.toUpperCase()}</span>
                <div className="tl-track">
                  <div className="tl-fill" style={{ width: `${(sim2d.duration / T) * 100}%` }} />
                  {hits.map((t, i) => (
                    <i key={i} className="tl-hit" style={{ left: `${(t / T) * 100}%` }} />
                  ))}
                  {killTime !== null && <b className="tl-kill" style={{ left: `${(killTime / T) * 100}%` }} title={`击杀 ${r1(killTime)}s`} />}
                </div>
              </div>
            );
          })}
          <div className="tl-axis">
            <span>0s</span>
            <span>{r1(T)}s</span>
          </div>
        </div>
      </>
    );
  }
  if (!result) return null;
  const isContact = 'mode' in result && result.mode === 'contact';
  const T = isContact ? Math.max(result.duration, 0.01) : Math.max(result.ab.time ?? 0, result.ba.time ?? 0, result.duration, 0.01);
  return (
    <>
      <h3 className="duel-timeline-title">时间线（每个点为一次攻击，竖线为击杀时刻）</h3>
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
                {killTime !== null && <b className="tl-kill" style={{ left: `${(killTime / T) * 100}%` }} title={`击杀 ${r1(killTime)}s`} />}
              </div>
            </div>
          );
        })}
        <div className="tl-axis">
          <span>0s</span>
          <span>{r1(T)}s</span>
        </div>
      </div>
    </>
  );
}

export function GroupTimeline({ result, sim2d, na, nb }: { result?: GroupOutcome; sim2d?: Sim2dGroupTimelineData; na: number; nb: number }) {
  const duration = sim2d ? sim2d.duration : (result?.duration ?? 0);
  const timeline = sim2d ? sim2d.timeline : (result?.timeline ?? []);
  if (!timeline.length) return null;
  const T = Math.max(duration, 0.01),
    W = 600,
    H = 120,
    M = Math.max(1, na, nb);
  const path = (i: 1 | 2) =>
    timeline
      .map(([t, a, b], j) => {
        const x = ((t / T) * W).toFixed(1);
        const y = (H - ((i === 1 ? a : b) / M) * H).toFixed(1);
        return j ? `H${x}V${y}` : `M${x},${y}`;
      })
      .join(' ') + `H${((duration / T) * W).toFixed(1)}`;
  return (
    <>
      <h3 className="duel-timeline-title">存活数量随时间变化</h3>
      <svg className="duel-chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="存活数量随时间变化">
        <path d={path(1)} className="ln-a" />
        <path d={path(2)} className="ln-b" />
      </svg>
      <div className="tl-axis">
        <span>0s</span>
        <span>{r1(T)}s</span>
      </div>
    </>
  );
}
