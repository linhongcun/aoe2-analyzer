import { expectedHit, fighterCycleRof, primaryExpectedHit } from './duelFighter';
import { createTraceRecorder, type ContactReplayTrace } from './contactReplayTrace';
import {
  advanceKiteRetreat,
  buildSideKiteSummary,
  computeKiteStep,
  createKiteRuntime,
  recordKiteVolley,
  RETREAT_CAP,
  scheduleKiteEvents,
  syncKiteFront,
  type KiteOptions,
  type KiteSummary,
} from './contactKite';
import { canMeleeStackRanks, computeFootprintPool, unitFootprintRadius } from './contactPerimeter';
import {
  collectReadyShots,
  evaluateSideEligibility,
  type Formation,
  type RankInRange,
  type RankShots,
  type RowState,
} from './contactEligibility';
import {
  applyVolleyAttacks,
  ATTACK_CAP,
  contactFighterError,
  EVENT_CAP,
  FIGHT_CAP,
  FIGHT_TIME,
  fighterHasAnyAoe,
  summarizeArmy,
  validateContactInputs,
  type ArmyLoss,
  type ArmyResult,
  type ArmyRow,
} from './contactValidate';

export { contactFighterError, FIGHT_CAP, FIGHT_TIME, type ArmyLoss, type ArmyResult, type ArmyRow };

const EPS = 1e-9;

type Side = 'a' | 'b';
export type Timeline = [number, number, number][];
export type FightEnd = 'win' | 'draw' | 'timeout' | 'limit' | 'disengaged';
export interface RowContact {
  firstVolley: number;
  maxMelee: number;
  maxRanged: number;
  expandDuration: number;
  flankJoinAt: number | null;
  flankJoinedBeforeFrontCleared: boolean;
  meleeUnitSeconds: number;
}
export interface ContactSummary {
  /** 第一次有近战够到对方前排的时间。 */
  meleeAt: number | null;
  firstStrike: { side: Side; duration: number; volleys: number } | null;
  firstFire: Side | 'both' | null;
  a: RowContact[];
  b: RowContact[];
  kite?: KiteSummary;
}
interface ResolvedFight {
  duration: number;
  a: ArmyResult;
  b: ArmyResult;
  timeline: Timeline;
  contact: ContactSummary;
  replay?: ContactReplayTrace;
}
export type ContactResult =
  | (ResolvedFight & ({ status: 'win'; winner: Side } | { status: 'draw' | 'timeout' | 'limit' | 'disengaged' }))
  | { status: 'error'; reason: string };

function formation(rows: RowState[]): Formation {
  let depth = 0;
  const setback = rows.map((row) => {
    const offset = depth;
    if (row.alive) depth += 2 * row.radiusX;
    return offset;
  });
  return { rows, front: rows.find((row) => row.alive)!, setback };
}

function advance(front: RowState, gap: number): number {
  const stopAt = front.fighter.ranged ? front.fighter.rng : 0;
  return gap - stopAt > EPS ? Math.max(0, front.speed) : 0;
}

const survivors = (rows: RowState[]) => rows.reduce((count, row) => count + row.alive, 0);

function makeRows(army: readonly ArmyRow[], enemyHasAoe: boolean): RowState[] {
  return army.map((row, index) => {
    const f = row.fighter.contact!;
    const rx = f.radiusX!;
    const ry = f.radiusY!;
    return {
      ...row,
      index,
      rof: fighterCycleRof(row.fighter),
      radiusX: rx,
      radiusY: ry,
      radius: unitFootprintRadius(rx, ry),
      speed: f.speed,
      minRange: f.minRange,
      delay: f.firstHitDelay,
      alive: row.count,
      headHp: row.fighter.hp,
      unitHps: enemyHasAoe ? new Array<number>(row.count).fill(row.fighter.hp) : null,
      splashCursor: 0,
      canFightAtMultipleDepths: (!row.fighter.ranged && canMeleeStackRanks(row.fighter.rng, rx)) || (row.fighter.ranged && f.minRange > 0),
      clocks: [],
      meleeEngagedAt: null,
      flankStartAt: null,
      flankReadyAt: null,
      flankJoinAt: null,
      flankJoinedBeforeFrontCleared: false,
      activeExpandStartAt: null,
      activeExpandDur: 0,
      reportExpandDuration: 0,
      reportExpandRecorded: false,
      everFired: false,
      firstVolley: 0,
    };
  });
}

function blankRowContacts(rows: readonly RowState[]): RowContact[] {
  return rows.map(() => ({
    firstVolley: 0,
    maxMelee: 0,
    maxRanged: 0,
    expandDuration: 0,
    flankJoinAt: null,
    flankJoinedBeforeFrontCleared: false,
    meleeUnitSeconds: 0,
  }));
}

export function contactFight(
  a: readonly ArmyRow[],
  b: readonly ArmyRow[],
  options: { maxTime?: number; maxEvents?: number; maxAttacks?: number; recordReplay?: boolean; kite?: KiteOptions } = {},
): ContactResult {
  const { maxTime = FIGHT_TIME, maxEvents = EVENT_CAP, maxAttacks = ATTACK_CAP, recordReplay = false, kite } = options;
  const error = (reason: string): ContactResult => ({ status: 'error', reason });
  const inputError = validateContactInputs(a, b, maxTime, maxEvents, maxAttacks);
  if (inputError) return error(inputError);

  const A = makeRows(a, b.some((r) => fighterHasAnyAoe(r.fighter)));
  const B = makeRows(b, a.some((r) => fighterHasAnyAoe(r.fighter)));
  const ab = a.map((r) => b.map((t) => expectedHit(r.fighter, t.fighter)));
  const ba = b.map((r) => a.map((t) => expectedHit(r.fighter, t.fighter)));
  const priMat = (side: readonly ArmyRow[], target: readonly ArmyRow[]) =>
    side.map((r) => (r.fighter.secondaryVolley ? target.map((x) => primaryExpectedHit(r.fighter, x.fighter)) : null));
  const abP = priMat(a, b);
  const baP = priMat(b, a);
  if ([...ab.flat(), ...ba.flat()].some((d) => !Number.isFinite(d) || d < 0)) return error('每击期望伤害无法解析');

  let gap = 1 + Math.max(...[...A, ...B].map((row) => row.fighter.rng));
  if (!Number.isFinite(gap + A.reduce((s, r) => s + 2 * r.radiusX, 0) + B.reduce((s, r) => s + 2 * r.radiusX, 0))) return error('接敌距离无法解析');
  const kiteMode = Boolean(kite?.a || kite?.b);
  const kA = createKiteRuntime(Boolean(kite?.a), A);
  const kB = createKiteRuntime(Boolean(kite?.b), B);
  const recorder = recordReplay ? createTraceRecorder(gap) : null;
  let time = 0,
    events = 0,
    attacks = 0;
  const timeline: Timeline = [[0, survivors(A), survivors(B)]];
  const contact: ContactSummary = { meleeAt: null, firstStrike: null, firstFire: null, a: blankRowContacts(A), b: blankRowContacts(B) };
  let opening: { side: Side; time: number; volleys: number } | null = null;
  let openingClosed = false;
  let lastAttack = -1;
  let hadExpanding = false;
  let flankExpandedNoted = false;

  const closeOpening = () => {
    openingClosed = true;
    if (opening && (time > opening.time || opening.volleys > 0))
      contact.firstStrike = { side: opening.side, duration: time - opening.time, volleys: opening.volleys };
    opening = null;
  };
  const finish = (status: FightEnd): ContactResult => {
    closeOpening();
    for (const [army, rows] of [[A, contact.a], [B, contact.b]] as const) {
      army.forEach((r, i) => {
        rows[i]!.firstVolley = r.firstVolley;
        rows[i]!.expandDuration = r.reportExpandDuration;
        rows[i]!.flankJoinAt = r.flankJoinAt;
        rows[i]!.flankJoinedBeforeFrontCleared = r.flankJoinedBeforeFrontCleared;
      });
    }
    if (timeline.at(-1)![0] !== time) timeline.push([time, survivors(A), survivors(B)]);
    const disengagedAt = status === 'disengaged' ? time : null;
    if (kiteMode) {
      if (status === 'disengaged') recorder?.noteDisengaged(time);
      contact.kite = { a: buildSideKiteSummary(kA, A), b: buildSideKiteSummary(kB, B), disengagedAt };
    }
    const kiteFinal = kiteMode
      ? { retreatCap: RETREAT_CAP, disengagedAt, aRetreated: kA.retreated, bRetreated: kB.retreated, aRetreatCapHit: kA.capHit, bRetreatCapHit: kB.capHit }
      : undefined;
    const replay = recorder ? recorder.finalize(time, gap, A, B, kiteFinal) : undefined;
    const result: ResolvedFight = { duration: time, a: summarizeArmy(A), b: summarizeArmy(B), timeline, contact, ...(replay ? { replay } : {}) };
    return status === 'win' ? { ...result, status, winner: survivors(A) ? 'a' : 'b' } : { ...result, status };
  };
  const withinHorizon = (t: number) => t <= maxTime + Number.EPSILON * Math.max(1, maxTime) * 4;

  while (survivors(A) && survivors(B)) {
    const left = formation(A),
      right = formation(B);
    let vxA: number, vxB: number, gapRate: number, closingSpeed: number, openingSpeed = 0;
    let retA = false, retB = false, bothEngaged = false, aFrontMoving = false, bFrontMoving = false;
    let nextTime = Infinity;
    const schedule = (delay: number) => {
      if (delay > EPS) nextTime = Math.min(nextTime, time + delay);
    };

    if (kiteMode) {
      if (syncKiteFront(left, kA, time) && kA.hadMeleeFront) recorder?.noteKiteStart(time, 'a');
      if (syncKiteFront(right, kB, time) && kB.hadMeleeFront) recorder?.noteKiteStart(time, 'b');
      const step = computeKiteStep(left, right, kA, kB, gap, time);
      ({ vxA, vxB, gapRate, closingSpeed, openingSpeed, retA, retB, bothEngaged, aFrontMoving, bFrontMoving } = step);
      if (!Number.isFinite(gapRate)) return error('接敌速度无法解析');
      scheduleKiteEvents(step, left, right, kA, kB, gap, time, schedule);
    } else {
      const va = advance(left.front, gap),
        vb = advance(right.front, gap);
      closingSpeed = va + vb;
      vxA = va;
      vxB = -vb;
      gapRate = -closingSpeed;
      if (!Number.isFinite(closingSpeed)) return error('接敌速度无法解析');
      if (closingSpeed) {
        if (va) schedule((gap - (left.front.fighter.ranged ? left.front.fighter.rng : 0)) / closingSpeed);
        if (vb) schedule((gap - (right.front.fighter.ranged ? right.front.fighter.rng : 0)) / closingSpeed);
      }
    }

    const poolA = computeFootprintPool(A, left.front);
    const poolB = computeFootprintPool(B, right.front);
    const onFlankJoin = recorder ? (side: Side, rowIndex: number) => recorder.noteFlankJoin(time, side, rowIndex) : undefined;
    const resA = evaluateSideEligibility({
      sideKey: 'a', side: left, enemySide: right, selfPool: poolA, enemyPool: poolB,
      frontMoving: aFrontMoving, sideRetreating: kiteMode && retA && vxA < -EPS,
      gap, time, closingSpeed, openingSpeed, schedule, onFlankJoin,
    });
    const resB = evaluateSideEligibility({
      sideKey: 'b', side: right, enemySide: left, selfPool: poolB, enemyPool: poolA,
      frontMoving: bFrontMoving, sideRetreating: kiteMode && retB && vxB > EPS,
      gap, time, closingSpeed, openingSpeed, schedule, onFlankJoin,
    });
    const inA = resA.ranksByRow,
      inB = resB.ranksByRow;
    const anyExpanding = resA.sideExpanding || resB.sideExpanding;
    const hasMeleeHit = (rows: RowState[], eligible: RankInRange[][]) => rows.some((r, i) => !r.fighter.ranged && eligible[i]!.some((rk) => !rk.leaving));
    const meleeActiveNow = hasMeleeHit(A, inA) || hasMeleeHit(B, inB);
    if (contact.meleeAt === null && meleeActiveNow) {
      contact.meleeAt = time;
      recorder?.noteTouch(gap);
      recorder?.noteMeleeContact(time);
    }
    if (anyExpanding) {
      hadExpanding = true;
    } else if (hadExpanding && !flankExpandedNoted && meleeActiveNow) {
      flankExpandedNoted = true;
      recorder?.noteFlankExpanded(time);
    }

    const aReady = inA.some((ranks) => ranks.length),
      bReady = inB.some((ranks) => ranks.length);
    const rangedReady = (rows: RowState[], amounts: RankInRange[][], includeBoundary: boolean) =>
      rows.some((row, i) => row.fighter.ranged && amounts[i]!.some((rank) => includeBoundary || !rank.leaving));
    const aKiteHold = kiteMode && retA && gap <= left.front.fighter.rng + EPS;
    const bKiteHold = kiteMode && retB && gap <= right.front.fighter.rng + EPS;
    if (!openingClosed) {
      if (opening) {
        const aLeads = opening.side === 'a';
        const leaderOk = aLeads ? rangedReady(A, inA, true) || aKiteHold : rangedReady(B, inB, true) || bKiteHold;
        if ((aLeads ? bReady : aReady) || !leaderOk) closeOpening();
      } else if (aReady || bReady) {
        if (aReady && !bReady && rangedReady(A, inA, true)) opening = { side: 'a', time, volleys: 0 };
        else if (bReady && !aReady && rangedReady(B, inB, true)) opening = { side: 'b', time, volleys: 0 };
        else closeOpening();
      }
    }
    const leavingOpening = opening && !(opening.side === 'a' ? rangedReady(A, inA, false) || aKiteHold : rangedReady(B, inB, false) || bKiteHold);
    const onNextDue = (due: number) => { nextTime = Math.min(nextTime, due); };
    const aShots = collectReadyShots({ from: left, canAttack: inA, gap, time, lastAttack, closingSpeed, openingSpeed, withinHorizon, onNextDue });
    const bShots = collectReadyShots({ from: right, canAttack: inB, gap, time, lastAttack, closingSpeed, openingSpeed, withinHorizon, onNextDue });
    const countShots = (ranks: RankShots[]) => ranks.reduce((total, rank) => total + rank.count, 0);
    const volleySize = [...aShots, ...bShots].reduce((n, ranks) => n + countShots(ranks), 0);
    if (volleySize) {
      if (events >= maxEvents || attacks + volleySize > maxAttacks) return finish('limit');
      events++;
      attacks += volleySize;
      const aFiredCount = aShots.reduce((n, ranks) => n + countShots(ranks), 0);
      const bFiredCount = bShots.reduce((n, ranks) => n + countShots(ranks), 0);
      contact.firstFire ??= aFiredCount > 0 && bFiredCount > 0 ? 'both' : aFiredCount > 0 ? 'a' : 'b';
      if (opening && (opening.side === 'a' ? aShots : bShots).some((ranks, i) => ranks.length && (opening!.side === 'a' ? A : B)[i]!.fighter.ranged)) {
        opening.volleys++;
        if (opening.volleys === 1) recorder?.noteOpeningStart(time, opening.side);
      }
      if (leavingOpening) closeOpening();
      lastAttack = time;
      for (const [sideKey, army, volley, elig, rows, ks, front] of [
        ['a', A, aShots, inA, contact.a, kA, left.front],
        ['b', B, bShots, inB, contact.b, kB, right.front],
      ] as const) {
        army.forEach((row, i) => {
          const ranks = volley[i]!;
          const fired = countShots(ranks);
          if (!fired) return;
          if (!row.everFired) {
            row.everFired = true;
            if (row.fighter.ranged || (row === front && row.meleeEngagedAt !== null && Math.abs(time - row.meleeEngagedAt) <= EPS)) {
              row.firstVolley = fired;
            }
          }
          if (!row.fighter.ranged && row !== front && row.flankJoinAt === null) {
            row.flankJoinAt = time;
            row.flankJoinedBeforeFrontCleared = true;
            recorder?.noteFlankJoin(time, sideKey, row.index);
          }
          for (const { clocks } of ranks) {
            for (const clock of clocks) {
              const cooldown = clock.cycleStart + clock.cycles * row.rof;
              if (clock.aimAt! > cooldown) {
                clock.cycleStart = clock.aimAt!;
                clock.cycles = 0;
              }
              clock.cycles++;
            }
          }
          if (row.fighter.ranged) {
            rows[i]!.maxRanged = Math.max(rows[i]!.maxRanged, fired);
          } else {
            let activeMelee = 0;
            for (const rank of elig[i]!) {
              if (rank.leaving) continue;
              if (row.canFightAtMultipleDepths) {
                for (let k = rank.first; k < rank.first + rank.count; k++) {
                  if ((row.clocks[k]?.cycles ?? 0) > 0) activeMelee++;
                }
              } else if ((row.clocks[rank.first]?.cycles ?? 0) > 0) {
                activeMelee += rank.count;
              }
            }
            rows[i]!.maxMelee = Math.max(rows[i]!.maxMelee, fired, activeMelee);
          }
          if (kiteMode) recordKiteVolley(row, front, ks, time, bothEngaged, gap);
        });
      }
      const prevAPos = recorder?.getAPos() ?? 0,
        prevBPos = recorder?.getBPos() ?? 0;
      const prevAliveA = recorder ? A.map((r) => r.alive) : null,
        prevAliveB = recorder ? B.map((r) => r.alive) : null;
      recorder?.addFired(aFiredCount, bFiredCount);
      applyVolleyAttacks(aShots, left.rows, right.rows, right.setback, ab, abP);
      applyVolleyAttacks(bShots, right.rows, left.rows, left.setback, ba, baP);
      const previousDepth = (side: Formation) => side.setback[side.rows.findIndex((row) => row.alive)] ?? 0;
      const aStep = previousDepth(left),
        bStep = previousDepth(right);
      gap += aStep + bStep;
      if (recorder && prevAliveA && prevAliveB) {
        for (const [side, rows, prevAlive, form, basePos] of [
          ['a', A, prevAliveA, left, prevAPos],
          ['b', B, prevAliveB, right, prevBPos],
        ] as const) {
          for (const row of rows) {
            if (prevAlive[row.index]! > 0 && row.alive === 0) {
              const nextAlive = rows.find((r) => r.index > row.index && r.alive > 0);
              const stepDist = nextAlive ? form.setback[nextAlive.index]! - form.setback[row.index]! : 2 * row.radiusX;
              const x = side === 'a' ? basePos - form.setback[row.index]! : basePos + form.setback[row.index]!;
              recorder.noteRowCleared({ t: time, side, rowIndex: row.index, uid: row.uid, initial: row.count, stepDist, x });
            }
          }
        }
        recorder.onRowShift(aStep, bStep, gap);
      }
      timeline.push([time, survivors(A), survivors(B)]);
      continue;
    }
    if (leavingOpening) closeOpening();
    if (!Number.isFinite(nextTime) && Math.abs(vxA) <= EPS && Math.abs(vxB) <= EPS) {
      if (kiteMode && bothEngaged && gap > Math.max(left.front.fighter.rng, right.front.fighter.rng) + EPS) return finish('disengaged');
      const unreachable = ([['A', left.front], ['B', right.front]] as const).find(([, row]) => row.speed <= 0 && gap - row.fighter.rng > EPS);
      if (unreachable) return error(`${unreachable[0]} 方的${unreachable[1].fighter.name}无法移动接敌`);
    }
    const timeout = !withinHorizon(nextTime);
    nextTime = Math.min(nextTime, maxTime);
    if (!timeout && (events >= maxEvents || !(nextTime > time))) return finish('limit');
    const elapsed = nextTime - time;
    if (kiteMode) {
      if (retA && vxA < -EPS) recorder?.noteKiteStart(time, 'a');
      if (retB && vxB > EPS) recorder?.noteKiteStart(time, 'b');
    }
    const kiteFrame = kiteMode ? { aRetreated: kA.retreated, bRetreated: kB.retreated, aRetreatCapHit: kA.capHit, bRetreatCapHit: kB.capHit } : undefined;
    recorder?.recordSettled(time, gap, vxA, vxB, A, left.setback, inA, B, right.setback, inB, opening, anyExpanding, kiteFrame);
    for (const [army, eligible, rows] of [[A, inA, contact.a], [B, inB, contact.b]] as const) {
      army.forEach((row, i) => {
        if (row.fighter.ranged || !row.alive) return;
        let activeNow = 0;
        for (const { count, leaving } of eligible[i]!) {
          if (!leaving) {
            rows[i]!.meleeUnitSeconds += count * elapsed;
            activeNow += count;
          }
        }
        if (activeNow > rows[i]!.maxMelee) rows[i]!.maxMelee = activeNow;
      });
    }
    const prevGap = gap;
    gap = Math.max(0, gap + gapRate * elapsed);
    recorder?.onAdvance(vxA, vxB, gapRate, prevGap, elapsed, gap);
    if (kiteMode) {
      if (vxA < -EPS && advanceKiteRetreat(kA, -vxA, elapsed, nextTime, recorder ? recorder.getAPos() : null)) {
        recorder?.noteRetreatCap(nextTime, 'a');
      }
      if (vxB > EPS && advanceKiteRetreat(kB, vxB, elapsed, nextTime, recorder ? recorder.getBPos() : null)) {
        recorder?.noteRetreatCap(nextTime, 'b');
      }
    }
    time = nextTime;
    if (timeout) return finish('timeout');
    events++;
  }
  return finish(survivors(A) || survivors(B) ? 'win' : 'draw');
}
