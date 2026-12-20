import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { MAX_TIMELINE_HITS, sampleContactHitTimes } from '../../../domain/battleReplay';
import type { DuelResult, GroupOutcome, OneVOneResult } from '../../../domain/duel';
import type { Sim2dSide, Sim2dStatus } from '../../../domain/sim2d/types';
import type { Resolved } from '../logic/duelSide';
import type { ReplaySeekHandler } from '../logic/replayReview';
import { useOutsideTouchClickGuard } from '../hooks/useOutsideTouchClickGuard';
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

interface DuelHitLayoutEntry {
  readonly t: number;
  readonly index: number;
  readonly x: number;
}

type DuelHitLayoutItem =
  | { readonly type: 'point'; readonly entry: DuelHitLayoutEntry }
  | { readonly type: 'group'; readonly entries: readonly DuelHitLayoutEntry[]; readonly startX: number; readonly endX: number };

const DUEL_HIT_TARGET_PX = 44;
const DUEL_HIT_TRACK_INSET_PX = 24;

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

function hitX(t: number, duration: number, width: number) {
  return DUEL_HIT_TRACK_INSET_PX + (Math.max(0, width - 2 * DUEL_HIT_TRACK_INSET_PX) * t) / duration;
}

export function layoutDuelHitPoints(times: readonly number[], duration: number, trackWidth: number): readonly DuelHitLayoutItem[] {
  const T = Math.max(duration, 0.01);
  const entries = times
    .map((t, index) => ({ t, index, x: hitX(t, T, trackWidth) }))
    .sort((a, b) => a.t - b.t || a.index - b.index);
  if (trackWidth <= 0 || entries.length < 2) return entries.map((entry) => ({ type: 'point' as const, entry }));

  const items: DuelHitLayoutItem[] = [];
  let run: DuelHitLayoutEntry[] = [];
  const flush = () => {
    if (!run.length) return;
    if (run.length === 1) items.push({ type: 'point', entry: run[0]! });
    else items.push({ type: 'group', entries: run, startX: run[0]!.x, endX: run[run.length - 1]!.x });
    run = [];
  };
  for (const entry of entries) {
    const prev = run[run.length - 1];
    // 抵消秒数换算中的浮点误差，正好相邻的 44px 热区无需合并。
    if (prev && entry.x - prev.x < DUEL_HIT_TARGET_PX - 1e-9) run.push(entry);
    else {
      flush();
      run.push(entry);
    }
  }
  flush();
  return items;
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
  const rootRef = useRef<HTMLDivElement | null>(null);
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const [trackWidth, setTrackWidth] = useState(0);
  const [selectedTime, setSelectedTime] = useState<number | null>(null);
  const outsideTouchGuard = useOutsideTouchClickGuard();

  const duration = Math.max(sim2d?.duration ?? 0, 0.01);
  const layoutA = useMemo(() => layoutDuelHitPoints(sim2d?.hitsA ?? [], duration, trackWidth), [sim2d?.hitsA, duration, trackWidth]);
  const layoutB = useMemo(() => layoutDuelHitPoints(sim2d?.hitsB ?? [], duration, trackWidth), [sim2d?.hitsB, duration, trackWidth]);
  const hasCollision = layoutA.some((item) => item.type === 'group') || layoutB.some((item) => item.type === 'group');
  const shownCount = (sim2d?.hitsA.length ?? 0) + (sim2d?.hitsB.length ?? 0);
  const showList = Boolean(sim2d && (shownCount > 12 || hasCollision));
  const denseHits = useMemo(
    () =>
      [
        ...(sim2d?.hitsA ?? []).map((t, index) => ({ side: 'a' as const, t, index })),
        ...(sim2d?.hitsB ?? []).map((t, index) => ({ side: 'b' as const, t, index })),
      ].sort((x, y) => x.t - y.t || x.side.localeCompare(y.side) || x.index - y.index),
    [sim2d?.hitsA, sim2d?.hitsB],
  );

  // 缩放时保留原采样的身份。组内的点临时合并，重新分开时仍回到原点。
  const focused = useRef<{ element: HTMLElement; index: number } | null>(null);
  const hasTimeline = Boolean(sim2d);
  useBrowserLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const measure = () => {
      if (focused.current?.element !== document.activeElement) focused.current = null;
      setTrackWidth(root.getBoundingClientRect().width);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, [hasTimeline]);

  useBrowserLayoutEffect(() => {
    const root = rootRef.current;
    const previous = focused.current;
    if (!root || !previous || previous.element.isConnected || document.activeElement !== document.body) return;
    const { hitSide } = previous.element.dataset;
    const target = Array.from(root.querySelectorAll<HTMLButtonElement>('.duel-hit-row button')).find(({ dataset }) =>
      dataset.hitSide === hitSide && Number(dataset.hitIndex) <= previous.index && previous.index <= Number(dataset.hitEnd ?? dataset.hitIndex),
    );
    if (target) {
      target.focus({ preventScroll: true });
      focused.current = { element: target, index: previous.index };
    }
  }, [trackWidth]);

  if (sim2d) {
    const T = duration;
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
    const truncated = rawA + rawB > shownCount;
    const hitAria = (directionLabel: string, otherSide: 'A' | 'B', t: number, index: number, oppositeHits: readonly number[]) => {
      const sameTimeOther = oppositeHits.some((ot) => Math.abs(ot - t) < 0.001);
      return `${onSeekTime ? '跳到 ' : ''}${formatGameSeconds(t)} 秒，${directionLabel} 采样 ${index + 1}${sameTimeOther ? `（同刻 ${otherSide} 也命中）` : ''}`;
    };
    const activateHit = (t: number, event: { detail: number }) => {
      if (!onSeekTime) return;
      setSelectedTime(t);
      onSeekTime(t, { review: true, fromKeyboard: event.detail === 0 });
    };
    const focusListItem = (side: 'a' | 'b', index: number) => {
      const details = detailsRef.current;
      if (!details) return;
      details.open = true;
      const target = details.querySelector<HTMLButtonElement>(`[data-t="duel-hit-list-${side}-${index}"]`);
      target?.scrollIntoView({ block: 'nearest' });
      target?.focus({ preventScroll: true });
    };
    const hitButton = (directionKey: 'ab' | 'ba', directionLabel: string, side: 'a' | 'b', entry: DuelHitLayoutEntry, oppositeHits: readonly number[]) => {
      const otherSide = side === 'a' ? 'B' : 'A';
      const seconds = formatGameSeconds(entry.t);
      return (
        <button
          key={`${directionKey}-${side}-${entry.index}-${entry.t}`}
          type="button"
          {...outsideTouchGuard}
          className={`duel-hit-point is-${side}`}
          data-t={`duel-hit-point-${directionKey}-${side}-${entry.index}`}
          data-hit-side={side}
          data-hit-index={entry.index}
          disabled={!onSeekTime}
          style={{ left: entry.x }}
          aria-label={hitAria(directionLabel, otherSide, entry.t, entry.index, oppositeHits)}
          onClick={(event) => activateHit(entry.t, event)}
        >
          <span className="duel-hit-dot" aria-hidden="true" />
          {seconds.length <= 5 && (
            <span className="duel-hit-time num nw" aria-hidden="true">
              {seconds}
            </span>
          )}
        </button>
      );
    };
    const hollowMarker = (side: 'a' | 'b', t: number, index: number, dense: boolean) => {
      return <span key={`hollow-${side}-${index}-${t}`} className={`duel-hit-hollow is-${side}${dense ? ' is-dense' : ''}`} style={{ left: hitX(t, T, trackWidth) }} />;
    };
    const rangeButton = (directionKey: 'ab' | 'ba', directionLabel: string, side: 'a' | 'b', entries: readonly DuelHitLayoutEntry[], itemPos: number) => {
      const first = entries[0]!;
      const last = entries[entries.length - 1]!;
      return (
        <button
          key={`${directionKey}-range-${itemPos}-${first.index}-${last.index}`}
          type="button"
          {...outsideTouchGuard}
          className={`duel-hit-range is-${side}`}
          data-t={`duel-hit-range-${directionKey}-${itemPos}`}
          data-hit-side={side}
          data-hit-index={first.index}
          data-hit-end={last.index}
          disabled={!onSeekTime}
          aria-label={`${directionLabel} ${formatGameSeconds(first.t)}–${formatGameSeconds(last.t)} 秒，${entries.length} 个采样${onSeekTime ? '，打开精确采样列表' : ''}`}
          onClick={() => focusListItem(side, first.index)}
        >
          <span>{directionLabel}</span>
          <span className="num nw">
            {formatGameSeconds(first.t)}–{formatGameSeconds(last.t)} 秒
          </span>
          <span className="num nw">{entries.length} 个采样</span>
        </button>
      );
    };
    const rows = [
      {
        key: 'ab' as const,
        label: 'A 打 B',
        solidSide: 'a' as const,
        hollowSide: 'b' as const,
        hollowHits: sim2d.hitsB,
        layout: layoutA,
      },
      {
        key: 'ba' as const,
        label: 'B 打 A',
        solidSide: 'b' as const,
        hollowSide: 'a' as const,
        hollowHits: sim2d.hitsA,
        layout: layoutB,
      },
    ];
    return (
      <div
        className={trackWidth <= 380 ? 'duel-hit-one is-compact' : 'duel-hit-one'}
        ref={rootRef}
        onFocus={(event) => {
          const element = event.target;
          focused.current = element.dataset.hitSide ? { element, index: Number(element.dataset.hitIndex) } : null;
        }}
      >
        <h3 className="duel-timeline-title">伤害原因与本局掉血时间线</h3>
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
          按对方生命下降的画面采样，同帧可能有多次伤害{onSeekTime ? '。选取时间可回看。' : '。'}
        </p>
        <div className="duel-hit-timeline" data-t="duel-hit-timeline">
          <div className="duel-hit-legend-row">
            <p className="duel-hit-legend" data-t="duel-hit-legend">
              {onSeekTime ? '实心点可回看，空心圈只作对时' : '实心点表示命中，空心圈只作对时'}
            </p>
            {selectedTime !== null && (
              <span className="duel-hit-selected" data-t="duel-hit-selected">
                已选 <span className="num nw">{formatGameSeconds(selectedTime)} 秒</span>
              </span>
            )}
          </div>
          {rows.map((row) => {
            const dense = (row.hollowSide === 'a' ? layoutA : layoutB).some((item) => item.type === 'group');
            return (
              <section key={row.key} className="duel-hit-row" aria-label={row.label}>
                <div className="duel-hit-row-head">
                  <span className="duel-hit-label">{row.label}</span>
                  <span className="duel-hit-row-legend">
                    <span className="duel-hit-shape-label">
                      <i className={`duel-hit-shape is-solid is-${row.solidSide}`} aria-hidden="true" />
                      {row.solidSide.toUpperCase()} 命中
                    </span>
                    <span className="duel-hit-shape-label">
                      <i className={`duel-hit-shape is-hollow is-${row.hollowSide}`} aria-hidden="true" />
                      {row.hollowSide.toUpperCase()} 参照
                    </span>
                  </span>
                </div>
                <div className="duel-hit-row-body">
                  <div className="duel-hit-track" aria-hidden="true" onMouseDown={(event) => event.preventDefault()}>
                    {row.hollowHits.map((t, index) => hollowMarker(row.hollowSide, t, index, dense))}
                    {row.layout.map((item) =>
                      item.type === 'group' ? (
                        <i
                          key={`line-${row.key}-${item.entries[0]!.index}-${item.entries[item.entries.length - 1]!.index}`}
                          className={`duel-hit-range-line is-${row.solidSide}`}
                          style={{ left: item.startX, width: item.endX - item.startX }}
                        />
                      ) : null,
                    )}
                  </div>
                  {row.layout.map((item, itemPos) =>
                    item.type === 'point'
                      ? hitButton(row.key, row.label, row.solidSide, item.entry, row.hollowHits)
                      : rangeButton(row.key, row.label, row.solidSide, item.entries, itemPos),
                  )}
                </div>
              </section>
            );
          })}
          <div className="tl-axis duel-hit-axis">
            <span className="num nw">0 秒</span>
            <span className="num nw">{formatGameSeconds(T)} 秒</span>
          </div>
        </div>
        {truncated && (
          <p className="note" data-t="duel-hit-truncated-note">
            原始下降画面 <span className="num nw">{rawA + rawB}</span> 次，时间轴按时间均匀抽取 <span className="num nw">{shownCount}</span> 个采样点。
          </p>
        )}
        {showList && (
          <details ref={detailsRef} className="duel-hit-list-details" data-t="duel-hit-list-details">
            <summary>查看全部采样时间</summary>
            <ol className="duel-hit-list">
              {denseHits.map((hit) => {
                const directionLabel = hit.side === 'a' ? 'A 打 B' : 'B 打 A';
                const oppositeHits = hit.side === 'a' ? sim2d.hitsB : sim2d.hitsA;
                return (
                  <li key={`${hit.side}-${hit.index}-${hit.t}`}>
                    <button
                      type="button"
                      {...outsideTouchGuard}
                      className={`duel-hit-list-item is-${hit.side}`}
                      data-t={`duel-hit-list-${hit.side}-${hit.index}`}
                      data-hit-side={hit.side}
                      data-hit-index={hit.index}
                      disabled={!onSeekTime}
                      aria-label={hitAria(directionLabel, hit.side === 'a' ? 'B' : 'A', hit.t, hit.index, oppositeHits)}
                      onClick={(event) => activateHit(hit.t, event)}
                    >
                      <span className="num nw">{formatGameSeconds(hit.t)} 秒</span>
                      <span>
                        {directionLabel} · 采样 <span className="num nw">{hit.index + 1}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </details>
        )}
      </div>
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
