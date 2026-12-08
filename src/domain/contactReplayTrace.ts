import { rowTotalHp } from './contactValidate';
import type { Fighter } from './duelFighter';
export {
  computeStageBounds,
  MAX_TIMELINE_HITS,
  resolveReplayBlindZone,
  sampleContactHitTimes,
  type ReplayBlindZone,
  type StageBounds,
} from './contactReplayUtils';

const EPS = 1e-9;

export type ReplaySide = 'a' | 'b';

export type ReplayPhase = 'approach' | 'opening' | 'ranged-exchange' | 'melee' | 'row-shift' | 'kiting' | 'disengaged' | 'ended';

export interface ContactReplayRowFrame {
  uid: number;
  alive: number;
  hp: number;
  /** 当刻 eligible 过滤 !rank.leaving 后的真实可持续出手人数（非单场峰值 maxMelee） */
  active: number;
  /** 当刻过滤 !rank.leaving 后的有效出手排数（例如印加枪兵长 1 射程多排为 1–2） */
  ranks: number;
  /** 本行相对己方当前最前排的纵深偏移（格） */
  setback: number;
  /** 进入最大射程后全员因 minRange 停火（1v1 或全排 < minRange） */
  silencedByMinRange: boolean;
  /** 多人数远程行部分前排因 minRange 停火、后排纵深继续输出 */
  partialMinRangeSilence: boolean;
  /** 当刻是否已清空 */
  cleared: boolean;
  /** 后排近战当刻正通过侧翼协同参战（行号 > 本方最前存活行且 active > 0） */
  flankCoop?: boolean;
}

export interface ContactReplayFrame {
  t: number;
  /** A/B 阵线绝对世界坐标（格）：由 gap 单向派生；拉扯后撤直接向负/正方向展开 */
  aPos: number;
  bPos: number;
  gap: number;
  /** 本时间段 [t, nextT) 内的恒定有符号世界速度（格/秒）：供 60fps 线性插值 */
  vxA: number;
  vxB: number;
  /** 本时刻实际出手人次（含 finish() 刷入的致死一击；驱动 1v1 OneTimeline 真实出手点与齐射反馈） */
  aFired: number;
  bFired: number;
  /** 当前先手窗口所属方与已完成先手齐射轮次（openingVolley === 0 表示瞄准前摇期） */
  openingSide: ReplaySide | null;
  openingVolley: number;
  aFrontRow: number;
  bFrontRow: number;
  aRows: ContactReplayRowFrame[];
  bRows: ContactReplayRowFrame[];
  /** 当刻是否有近战阵线正处于初接敌至全展开的爬坡过渡期 */
  expanding?: boolean;
  aRetreated?: number;
  bRetreated?: number;
  aRetreatCapHit?: boolean;
  bRetreatCapHit?: boolean;
}

export type ContactReplayEvent =
  | { kind: 'opening-start'; t: number; side: ReplaySide }
  | { kind: 'min-range-enter'; t: number; side: ReplaySide; minRange: number }
  | { kind: 'melee-contact'; t: number }
  | { kind: 'flank-expanded'; t: number }
  | { kind: 'flank-join'; t: number; side: ReplaySide; rowIndex: number }
  | { kind: 'row-cleared'; t: number; side: ReplaySide; rowIndex: number; uid: number; initial: number; stepDist: number; x: number }
  | { kind: 'kite-start'; t: number; side: ReplaySide }
  | { kind: 'retreat-cap'; t: number; side: ReplaySide; x: number }
  | { kind: 'disengaged'; t: number }
  | { kind: 'end'; t: number };

export interface ContactReplayTrace {
  initialGap: number;
  /** 首次贴身（gap <= EPS）时的 aPos；未贴身但有近战交火回退 meleeAt 时的 (aPos + bPos)/2；纯远程对射为 null */
  contactX: number | null;
  frames: ContactReplayFrame[];
  events: ContactReplayEvent[];
  retreatCap?: number;
  disengagedAt?: number | null;
}

export interface TraceRowInput {
  index: number;
  uid: number;
  count: number;
  alive: number;
  headHp: number;
  unitHps?: readonly number[] | null;
  radiusX: number;
  minRange: number;
  fighter: Fighter;
}

export interface TraceRankInput {
  count: number;
  leaving: boolean;
  leavingMin?: boolean;
  flankCoop?: boolean;
}

export interface TraceOpeningState {
  side: ReplaySide;
  volleys: number;
}

export interface TraceKiteFrame {
  aRetreated?: number;
  bRetreated?: number;
  aRetreatCapHit?: boolean;
  bRetreatCapHit?: boolean;
}

export interface TraceKiteFinal extends TraceKiteFrame {
  retreatCap?: number;
  disengagedAt?: number | null;
}

export interface TraceRecorder {
  getAPos(): number;
  getBPos(): number;
  addFired(aCount: number, bCount: number): void;
  noteTouch(gap: number): void;
  noteOpeningStart(t: number, side: ReplaySide): void;
  noteMeleeContact(t: number): void;
  noteFlankExpanded(t: number): void;
  noteFlankJoin(t: number, side: ReplaySide, rowIndex: number): void;
  noteRowCleared(event: Omit<Extract<ContactReplayEvent, { kind: 'row-cleared' }>, 'kind'>): void;
  noteKiteStart(t: number, side: ReplaySide): void;
  noteRetreatCap(t: number, side: ReplaySide): number;
  noteDisengaged(t: number): void;
  onRowShift(aStep: number, bStep: number, newGap: number): void;
  onAdvance(vxA: number, vxB: number, gapRate: number, prevGap: number, elapsed: number, newGap: number): void;
  recordSettled(
    t: number,
    gap: number,
    vxA: number,
    vxB: number,
    aRows: readonly TraceRowInput[],
    aSetback: readonly number[],
    inA: readonly (readonly TraceRankInput[])[],
    bRows: readonly TraceRowInput[],
    bSetback: readonly number[],
    inB: readonly (readonly TraceRankInput[])[],
    opening: TraceOpeningState | null,
    expanding: boolean,
    kiteFrame?: TraceKiteFrame,
  ): void;
  finalize(t: number, gap: number, aRows: readonly TraceRowInput[], bRows: readonly TraceRowInput[], kiteFinal?: TraceKiteFinal): ContactReplayTrace;
}

function activeFrontIndex(rows: readonly TraceRowInput[]): number {
  const idx = rows.findIndex((row) => row.alive > 0);
  return idx >= 0 ? idx : Math.max(0, rows.length - 1);
}

function buildRowFrames(
  rows: readonly TraceRowInput[],
  setback: readonly number[],
  eligible: readonly (readonly TraceRankInput[])[] | null,
  gap: number,
  onMinRangeBlocked?: (minRange: number) => void,
): ContactReplayRowFrame[] {
  return rows.map((row) => {
    const sb = setback[row.index] ?? 0;
    const ranks = eligible ? eligible[row.index]! : [];
    const sustained = ranks.filter((rank) => !rank.leaving);
    const active = sustained.reduce((sum, rank) => sum + rank.count, 0);
    const rankCount = sustained.length;
    const flankCoop = active > 0 && sustained.some((rank) => rank.flankCoop === true);
    const inMaxRng = eligible !== null && row.alive > 0 && row.fighter.ranged && row.minRange > 0 && gap + sb <= row.fighter.rng + EPS;
    const hasMinRangeBlocked = inMaxRng && (gap + sb < row.minRange - EPS || ranks.some((rank) => rank.leavingMin ?? rank.leaving));
    const silencedByMinRange = hasMinRangeBlocked && active === 0;
    const partialMinRangeSilence = hasMinRangeBlocked && active > 0 && active < row.alive;
    if (hasMinRangeBlocked && active < row.alive && onMinRangeBlocked) onMinRangeBlocked(row.minRange);
    return {
      uid: row.uid,
      alive: row.alive,
      hp: rowTotalHp(row),
      active,
      ranks: rankCount,
      setback: sb,
      silencedByMinRange,
      partialMinRangeSilence,
      cleared: row.alive === 0,
      ...(flankCoop ? { flankCoop: true } : {}),
    };
  });
}

function finalSetbacks(rows: readonly TraceRowInput[]): number[] {
  let depth = 0;
  return rows.map((row) => {
    const offset = depth;
    if (row.alive > 0) depth += 2 * row.radiusX;
    return offset;
  });
}

export function createTraceRecorder(initialGap: number): TraceRecorder {
  let aPos = 0;
  let bPos = initialGap;
  let pendingFiredA = 0;
  let pendingFiredB = 0;
  let touchX: number | null = null;
  let meleeMidX: number | null = null;
  let openingStarted = false;
  let meleeNoted = false;
  let flankExpandedNoted = false;
  const flankJoinNoted = new Set<string>();
  const minRangeNoted = { a: false, b: false };
  const kiteStartNoted = { a: false, b: false };
  const retreatCapNoted = { a: false, b: false };
  let disengagedNoted = false;
  const frames: ContactReplayFrame[] = [];
  const events: ContactReplayEvent[] = [];

  const recordFrame = (frame: ContactReplayFrame) => {
    const prev = frames.at(-1);
    if (prev && Math.abs(prev.t - frame.t) <= EPS) {
      frames[frames.length - 1] = {
        ...frame,
        aFired: prev.aFired + frame.aFired,
        bFired: prev.bFired + frame.bFired,
      };
      return;
    }
    frames.push(frame);
  };

  const noteTouch = (gap: number) => {
    if (touchX === null && gap <= EPS) touchX = aPos;
  };

  return {
    getAPos: () => aPos,
    getBPos: () => bPos,
    addFired(aCount, bCount) {
      pendingFiredA += aCount;
      pendingFiredB += bCount;
    },
    noteTouch,
    noteOpeningStart(t, side) {
      if (openingStarted) return;
      openingStarted = true;
      events.push({ kind: 'opening-start', t, side });
    },
    noteMeleeContact(t) {
      if (meleeNoted) return;
      meleeNoted = true;
      meleeMidX = (aPos + bPos) / 2;
      events.push({ kind: 'melee-contact', t });
    },
    noteFlankExpanded(t) {
      if (flankExpandedNoted) return;
      flankExpandedNoted = true;
      events.push({ kind: 'flank-expanded', t });
    },
    noteFlankJoin(t, side, rowIndex) {
      const key = `${side}:${rowIndex}`;
      if (flankJoinNoted.has(key)) return;
      flankJoinNoted.add(key);
      events.push({ kind: 'flank-join', t, side, rowIndex });
    },
    noteRowCleared(event) {
      events.push({ kind: 'row-cleared', ...event });
    },
    noteKiteStart(t, side) {
      if (kiteStartNoted[side]) return;
      kiteStartNoted[side] = true;
      events.push({ kind: 'kite-start', t, side });
    },
    noteRetreatCap(t, side) {
      const x = side === 'a' ? aPos : bPos;
      if (!retreatCapNoted[side]) {
        retreatCapNoted[side] = true;
        events.push({ kind: 'retreat-cap', t, side, x });
      }
      return x;
    },
    noteDisengaged(t) {
      if (disengagedNoted) return;
      disengagedNoted = true;
      events.push({ kind: 'disengaged', t });
    },
    onRowShift(aStep, bStep, newGap) {
      if (aStep === 0 && bStep === 0) return;
      if (aStep > 0 && bStep === 0) aPos = bPos - newGap;
      else if (aStep === 0 && bStep > 0) bPos = aPos + newGap;
      else {
        aPos -= aStep;
        bPos = aPos + newGap;
      }
    },
    onAdvance(vxA, vxB, gapRate, prevGap, elapsed, newGap) {
      const aMoves = Math.abs(vxA) > EPS;
      const bMoves = Math.abs(vxB) > EPS;
      if (!aMoves && !bMoves) return;
      if (aMoves && !bMoves) aPos = bPos - newGap;
      else if (!aMoves && bMoves) bPos = aPos + newGap;
      else {
        const dtMove = gapRate < 0 ? Math.min(elapsed, prevGap / -gapRate) : elapsed;
        aPos += vxA * dtMove;
        bPos = aPos + newGap;
      }
    },
    recordSettled(t, gap, vxA, vxB, aRows, aSetback, inA, bRows, bSetback, inB, opening, expanding, kiteFrame) {
      noteTouch(gap);
      const aFired = pendingFiredA;
      const bFired = pendingFiredB;
      pendingFiredA = 0;
      pendingFiredB = 0;
      const aRowFrames = buildRowFrames(aRows, aSetback, inA, gap, (minRange) => {
        if (!minRangeNoted.a) {
          minRangeNoted.a = true;
          events.push({ kind: 'min-range-enter', t, side: 'a', minRange });
        }
      });
      const bRowFrames = buildRowFrames(bRows, bSetback, inB, gap, (minRange) => {
        if (!minRangeNoted.b) {
          minRangeNoted.b = true;
          events.push({ kind: 'min-range-enter', t, side: 'b', minRange });
        }
      });
      recordFrame({
        t,
        aPos,
        bPos,
        gap,
        vxA,
        vxB,
        aFired,
        bFired,
        openingSide: opening?.side ?? null,
        openingVolley: opening?.volleys ?? 0,
        aFrontRow: activeFrontIndex(aRows),
        bFrontRow: activeFrontIndex(bRows),
        aRows: aRowFrames,
        bRows: bRowFrames,
        ...(expanding ? { expanding: true } : {}),
        ...(kiteFrame ?? {}),
      });
    },
    finalize(t, gap, aRows, bRows, kiteFinal) {
      noteTouch(gap);
      const aFired = pendingFiredA;
      const bFired = pendingFiredB;
      pendingFiredA = 0;
      pendingFiredB = 0;
      const frameKite: TraceKiteFrame = kiteFinal
        ? {
            ...(kiteFinal.aRetreated !== undefined ? { aRetreated: kiteFinal.aRetreated } : {}),
            ...(kiteFinal.bRetreated !== undefined ? { bRetreated: kiteFinal.bRetreated } : {}),
            ...(kiteFinal.aRetreatCapHit !== undefined ? { aRetreatCapHit: kiteFinal.aRetreatCapHit } : {}),
            ...(kiteFinal.bRetreatCapHit !== undefined ? { bRetreatCapHit: kiteFinal.bRetreatCapHit } : {}),
          }
        : {};
      recordFrame({
        t,
        aPos,
        bPos,
        gap,
        vxA: 0,
        vxB: 0,
        aFired,
        bFired,
        openingSide: null,
        openingVolley: 0,
        aFrontRow: activeFrontIndex(aRows),
        bFrontRow: activeFrontIndex(bRows),
        aRows: buildRowFrames(aRows, finalSetbacks(aRows), null, gap),
        bRows: buildRowFrames(bRows, finalSetbacks(bRows), null, gap),
        ...frameKite,
      });
      events.push({ kind: 'end', t });
      return {
        initialGap,
        contactX: touchX ?? meleeMidX,
        frames,
        events,
        ...(kiteFinal?.retreatCap !== undefined ? { retreatCap: kiteFinal.retreatCap } : {}),
        ...(kiteFinal?.disengagedAt !== undefined ? { disengagedAt: kiteFinal.disengagedAt } : {}),
      };
    },
  };
}
