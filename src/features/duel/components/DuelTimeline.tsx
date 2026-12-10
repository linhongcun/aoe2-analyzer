import { MAX_TIMELINE_HITS, sampleContactHitTimes } from '../../../domain/battleReplay';
import type { DuelResult, GroupOutcome, OneVOneResult } from '../../../domain/duel';
import type { Sim2dSide, Sim2dStatus } from '../../../domain/sim2d/types';
import { r1, type Resolved } from '../logic/duelSide';
import type { Sim2dGroupTimelineSeries } from '../logic/sim2dAdapter';

export interface Sim2dOneTimelineData {
  readonly duration: number;
  readonly status: Sim2dStatus;
  readonly winner: Sim2dSide | 'draw' | null;
  readonly hitsA: readonly number[];
  readonly hitsB: readonly number[];
}

export interface Sim2dGroupTimelineData {
  readonly duration: number;
  readonly timeline?: readonly [number, number, number][];
  readonly series?: Sim2dGroupTimelineSeries;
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
  const series = sim2d?.series;
  const rawPoints = series
    ? series.points
    : (sim2d?.timeline ?? result?.timeline ?? []).map(([t, a, b]) => [t, a, b, a, b] as const);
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
      {hasDismountLine && (
        <div className="duel-chart-legend" data-t="duel-chart-legend">
          <span className="duel-chart-leg-item">
            <i className="duel-chart-swatch is-solid is-a" aria-hidden="true" />
            {aHasDismount ? 'A 总存活（含下马）' : 'A 总存活'}
          </span>
          {aHasDismount && (
            <span className="duel-chart-leg-item">
              <i className="duel-chart-swatch is-dashed is-a" aria-hidden="true" />
              A 骑乘存活
            </span>
          )}
          <span className="duel-chart-leg-item">
            <i className="duel-chart-swatch is-solid is-b" aria-hidden="true" />
            {bHasDismount ? 'B 总存活（含下马）' : 'B 总存活'}
          </span>
          {bHasDismount && (
            <span className="duel-chart-leg-item">
              <i className="duel-chart-swatch is-dashed is-b" aria-hidden="true" />
              B 骑乘存活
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
      <div className="tl-axis">
        <span>0s</span>
        <span>{r1(T)}s</span>
      </div>
    </>
  );
}
