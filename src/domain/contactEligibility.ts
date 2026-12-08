/**
 * 群战/混编单侧出手资格（远程纵深最小射程 + 开阔平地近战共享周长/侧翼展开）与时钟调度纯函数（issue 2008）。
 */
import {
  computePerimeterMetrics,
  evaluateMeleeRow,
  type FootprintPool,
  type MeleeExpandState,
} from './contactPerimeter';
import type { ArmyRow } from './contactValidate';

const EPS = 1e-9;

export interface AttackClock {
  aimAt: number | null;
  cycleStart: number;
  cycles: number;
}

export interface RowState extends ArmyRow, Omit<MeleeExpandState, 'fighter'> {
  index: number;
  minRange: number;
  delay: number;
  headHp: number;
  unitHps: number[] | null;
  splashCursor: number;
  canFightAtMultipleDepths: boolean;
  clocks: AttackClock[];
  flankJoinAt: number | null;
  everFired: boolean;
  firstVolley: number;
}

export interface RankInRange {
  first: number;
  count: number;
  distance: number;
  minDist: number;
  leaving: boolean;
  leavingMin: boolean;
  flankCoop?: boolean;
}

export interface RankShots {
  count: number;
  distance: number;
  minDist: number;
  clocks: AttackClock[];
}

export interface Formation {
  rows: RowState[];
  front: RowState;
  setback: number[];
}

export function evaluateSideEligibility(params: {
  sideKey: 'a' | 'b';
  side: Formation;
  enemySide: Formation;
  selfPool: FootprintPool;
  enemyPool: FootprintPool;
  frontMoving: boolean;
  sideRetreating: boolean;
  gap: number;
  time: number;
  closingSpeed: number;
  openingSpeed: number;
  schedule: (delay: number) => void;
  onFlankJoin?: (side: 'a' | 'b', rowIndex: number) => void;
}): { ranksByRow: RankInRange[][]; sideExpanding: boolean } {
  const {
    sideKey, side, enemySide, selfPool, enemyPool, frontMoving, sideRetreating,
    gap, time, closingSpeed, openingSpeed, schedule, onFlankJoin,
  } = params;
  const sidePerim = computePerimeterMetrics(selfPool, enemyPool, selfPool.effR);
  let remainingFullArc = sidePerim.fullArc;
  let sideExpanding = false;
  const frontIsMelee = !side.front.fighter.ranged;
  const frontMeleeEngaged = frontIsMelee && gap - side.front.fighter.rng <= EPS;

  const ranksByRow = side.rows.map((row) => {
    const eligible: RankInRange[] = [];
    const { ranged, rng } = row.fighter;
    const diameter = 2 * row.radiusX;
    const setback = side.setback[row.index]!;
    const firstSurvivor = row.canFightAtMultipleDepths ? row.count - row.alive : 0;

    if (!row.alive) return eligible;
    if ((frontMoving && row === side.front) || (sideRetreating && ranged)) {
      for (let i = firstSurvivor; i < row.clocks.length; i++) {
        const clock = row.clocks[i];
        if (clock) clock.aimAt = null;
      }
      return eligible;
    }
    if (ranged && row.minRange > 0) {
      const frontRemMax = rng - (gap + setback);
      const engaged = frontRemMax >= -EPS;
      for (let rank = 0, placed = 0; placed < row.alive; rank++) {
        const count = Math.min(2 * rank + 1, row.alive - placed);
        const offset = setback + rank * diameter;
        const minDist = gap + offset;
        const distance = engaged ? Math.min(minDist, rng) : minDist;
        if (distance - rng > EPS) {
          if (closingSpeed > EPS && rng + EPS >= offset) schedule((minDist - rng) / closingSpeed);
          break;
        }
        const remaining = minDist - row.minRange;
        if (remaining >= -EPS) {
          const canCrossMin = closingSpeed > EPS && row.minRange - offset > EPS;
          if (canCrossMin && remaining > EPS) schedule(remaining / closingSpeed);
          if (openingSpeed > EPS && frontRemMax > EPS) schedule(frontRemMax / openingSpeed);
          const leavingMin = canCrossMin && Math.abs(remaining) <= EPS;
          const leavingMax = openingSpeed > EPS && frontRemMax <= EPS;
          eligible.push({ first: firstSurvivor + placed, count, distance, minDist, leaving: leavingMin || leavingMax, leavingMin });
        } else if (openingSpeed > EPS) {
          schedule((row.minRange - minDist) / openingSpeed);
        }
        placed += count;
      }
    } else if (ranged) {
      const distance = gap + setback;
      const remMax = rng - distance;
      if (remMax < -EPS) {
        if (closingSpeed > EPS && rng + EPS >= setback) schedule((distance - rng) / closingSpeed);
      } else {
        const remaining = distance - row.minRange;
        if (remaining < -EPS) {
          if (openingSpeed > EPS) schedule((row.minRange - distance) / openingSpeed);
        } else {
          if (openingSpeed > EPS && remMax > EPS) schedule(remMax / openingSpeed);
          const leavingMax = openingSpeed > EPS && remMax <= EPS;
          eligible.push({ first: 0, count: row.alive, distance, minDist: distance, leaving: leavingMax, leavingMin: false });
        }
      }
    } else {
      const availArcBeforeRow = remainingFullArc;
      remainingFullArc = Math.max(0, remainingFullArc - Math.min(remainingFullArc, row.alive * 2 * row.radius));
      const ev = evaluateMeleeRow({
        row,
        isFrontRow: row === side.front,
        frontIsMelee,
        frontMeleeEngaged,
        enemyFrontFlanked: enemySide.front.flankJoinedBeforeFrontCleared,
        setback,
        firstSurvivor,
        availArcBeforeRow,
        selfPool,
        enemyPool,
        sideInitArc: sidePerim.initArc,
        gap,
        time,
        closingSpeed,
        openingSpeed,
        schedule,
      });
      if (ev.expanding) sideExpanding = true;
      if (ev.flankCoopActive) onFlankJoin?.(sideKey, row.index);
      eligible.push(...ev.ranks);
    }
    const last = eligible.at(-1);
    const from = eligible[0]?.first ?? row.clocks.length;
    const to = last ? last.first + last.count : row.clocks.length;
    for (let i = firstSurvivor; i < row.clocks.length; i++) {
      if (i >= from && i < to) continue;
      const clock = row.clocks[i];
      if (clock) clock.aimAt = null;
    }
    return eligible;
  });

  return { ranksByRow, sideExpanding };
}

export function collectReadyShots(params: {
  from: Formation;
  canAttack: RankInRange[][];
  gap: number;
  time: number;
  lastAttack: number;
  closingSpeed: number;
  openingSpeed: number;
  withinHorizon: (t: number) => boolean;
  onNextDue: (due: number) => void;
}): RankShots[][] {
  const { from, canAttack, gap, time, lastAttack, closingSpeed, openingSpeed, withinHorizon, onNextDue } = params;
  return from.rows.map((row) => {
    const ready: RankShots[] = [];
    const setback = from.setback[row.index]!;
    for (const { first, count, distance, minDist, leaving } of canAttack[row.index]!) {
      const clocks: AttackClock[] = [];
      const length = row.canFightAtMultipleDepths ? count : 1;
      const maxCheckDist = row.fighter.ranged && row.minRange > 0 ? gap + setback : distance;
      for (let i = first; i < first + length; i++) {
        const clock = (row.clocks[i] ??= { aimAt: null, cycleStart: 0, cycles: 0 });
        if (clock.aimAt === null) {
          if (!row.fighter.ranged && row.canFightAtMultipleDepths && time === lastAttack) {
            const stepDelay = row.speed > EPS ? (2 * row.radiusX) / row.speed : row.fighter.rof;
            clock.aimAt = time + Math.max(row.delay, stepDelay);
          } else {
            clock.aimAt = time === lastAttack ? time + Math.max(row.delay, 2 * EPS) : time + row.delay;
          }
        }
        const due = Math.max(clock.aimAt, clock.cycleStart + clock.cycles * row.fighter.rof);
        if (withinHorizon(due) && due - time <= EPS) clocks.push(clock);
        else if (
          !leaving &&
          (!closingSpeed || minDist - closingSpeed * (due - time) + EPS >= row.minRange) &&
          (!openingSpeed || maxCheckDist + openingSpeed * (due - time) - EPS <= row.fighter.rng)
        ) {
          onNextDue(due);
        }
      }
      if (clocks.length) ready.push({ count: row.canFightAtMultipleDepths ? clocks.length : count, distance, minDist, clocks });
    }
    return ready;
  });
}
