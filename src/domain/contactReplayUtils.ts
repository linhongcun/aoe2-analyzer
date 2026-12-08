/**
 * 战斗回放轨迹的只读查询与辅助计算工具（issue 2008 从 contactReplayTrace 抽离，对外由 contactReplayTrace 原样 re-export）。
 */
import type { ContactReplayEvent, ContactReplayRowFrame, ContactReplayTrace, ReplaySide } from './contactReplayTrace';

const EPS = 1e-9;

export interface StageBounds {
  minX: number;
  maxX: number;
  span: number;
  originX: number;
}

export function computeStageBounds(trace: ContactReplayTrace): StageBounds {
  const xs: number[] = [0, trace.initialGap];
  for (const frame of trace.frames) {
    if (Number.isFinite(frame.aPos)) xs.push(frame.aPos);
    if (Number.isFinite(frame.bPos)) xs.push(frame.bPos);
  }
  for (const ev of trace.events) {
    if ((ev.kind === 'row-cleared' || ev.kind === 'retreat-cap') && Number.isFinite(ev.x)) xs.push(ev.x);
  }
  if (trace.contactX !== null && Number.isFinite(trace.contactX)) xs.push(trace.contactX);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  return { minX, maxX, span: Math.max(1, maxX - minX), originX: trace.contactX ?? 0 };
}

export const MAX_TIMELINE_HITS = 60;

/** 从 contactFight 轨迹抽取某侧出手时刻，超上限时等距抽样并保留首尾出手点。 */
export function sampleContactHitTimes(trace: ContactReplayTrace | undefined, side: ReplaySide, maxHits = MAX_TIMELINE_HITS): number[] {
  if (!trace || maxHits < 1) return [];
  const raw: number[] = [];
  for (const frame of trace.frames) {
    if ((side === 'a' ? frame.aFired : frame.bFired) > 0) raw.push(frame.t);
  }
  if (raw.length <= maxHits) return raw;
  if (maxHits === 1) return [raw[0]!];
  const sampled: number[] = [];
  const last = raw.length - 1;
  for (let i = 0; i < maxHits; i++) {
    const idx = Math.round((i * last) / (maxHits - 1));
    sampled.push(raw[idx]!);
  }
  return sampled;
}

export interface ReplayBlindZone {
  side: ReplaySide;
  rowIndex: number;
  minRange: number;
  silenced: boolean;
}

interface BlindZoneRowMeta {
  ranged: boolean;
  minRange: number;
}

/** 统一挑选当前时刻对应的最小射程盲区目标，确保顶栏停火提示与画布盲区带严格同源。 */
export function resolveReplayBlindZone(
  aRows: readonly ContactReplayRowFrame[],
  bRows: readonly ContactReplayRowFrame[],
  aMeta: readonly BlindZoneRowMeta[],
  bMeta: readonly BlindZoneRowMeta[],
  events: readonly ContactReplayEvent[],
  t: number,
): ReplayBlindZone | null {
  const sides = [
    ['a', aRows, aMeta],
    ['b', bRows, bMeta],
  ] as const;
  const latestEnterAt = (side: ReplaySide) => {
    let best = Number.NEGATIVE_INFINITY;
    for (const ev of events) {
      if (ev.kind === 'min-range-enter' && ev.side === side && ev.t <= t + EPS && ev.t > best) best = ev.t;
    }
    return best;
  };
  const pickFrom = (pred: (row: ContactReplayRowFrame) => boolean, silenced: boolean): ReplayBlindZone | null => {
    const list: ReplayBlindZone[] = [];
    for (const [side, rows, metas] of sides) {
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const m = metas[i];
        if (r && m && r.alive > 0 && m.ranged && m.minRange > 0 && pred(r)) {
          list.push({ side, rowIndex: i, minRange: m.minRange, silenced });
          break;
        }
      }
    }
    if (!list.length) return null;
    if (list.length === 1) return list[0]!;
    return latestEnterAt(list[1]!.side) > latestEnterAt(list[0]!.side) + EPS ? list[1]! : list[0]!;
  };
  const full = pickFrom((r) => r.silencedByMinRange, true);
  if (full) return full;
  const partial = pickFrom((r) => r.partialMinRangeSilence, true);
  if (partial) return partial;
  const liveFor = (side: ReplaySide): ReplayBlindZone | null => {
    const rows = side === 'a' ? aRows : bRows;
    const metas = side === 'a' ? aMeta : bMeta;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const m = metas[i];
      if (r && m && r.alive > 0 && m.ranged && m.minRange > 0) return { side, rowIndex: i, minRange: m.minRange, silenced: false };
    }
    return null;
  };
  let recentEv: Extract<ContactReplayEvent, { kind: 'min-range-enter' }> | null = null;
  let nextEv: Extract<ContactReplayEvent, { kind: 'min-range-enter' }> | null = null;
  for (const ev of events) {
    if (ev.kind !== 'min-range-enter') continue;
    if (ev.t <= t + EPS) {
      if (!recentEv || ev.t >= recentEv.t) recentEv = ev;
    } else if (!nextEv || ev.t < nextEv.t) {
      nextEv = ev;
    }
  }
  if (recentEv) {
    const hit = liveFor(recentEv.side);
    if (hit) return hit;
  }
  if (nextEv) {
    const hit = liveFor(nextEv.side);
    if (hit) return hit;
  }
  const aLive = liveFor('a');
  const bLive = liveFor('b');
  if (aLive && bLive) return aLive.minRange >= bLive.minRange ? aLive : bLive;
  return aLive ?? bLive;
}
