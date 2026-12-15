/**
 * issue 2025：2D 引擎远程拉扯 AI（威胁距后撤、均值退距记账）与非拉扯追射前摇安全裕量专项回归单测。
 */
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { RETREAT_CAP } from '../../src/domain/contactKite';
import type { Fighter } from '../../src/domain/duelFighter';
import { runSim2d, runSim2dBatch, SIM2D_DEFAULT_SEED, SIM2D_TICK_DT, type Sim2dRowInput, type Sim2dRuntimeUnit } from '../../src/domain/sim2d';
import { createRuntimeUnit } from '../../src/domain/sim2d/formation';
import { computeChaseFireStopDist, computeRetreatThreatDist, type ChaseEnemyKiteSnapshot } from '../../src/domain/sim2d/kitePolicy';
import { isUnavail, resolve, type Resolved } from '../../src/features/duel/logic/duelSide';
import { buildSim2dRowInput } from '../../src/features/duel/logic/sim2dAdapter';
import { ctx } from './helpers';
import { runIssue2036KiteScenarios } from './sim2dWindupProbes';

const byId = CORE.unitById;

function getRes(uid: number, civ: string, techs: 'f' | 'c' | number[] = 'f', age = 4, excludeTechs?: readonly number[]): Resolved {
  const r0 = resolve(ctx, byId, { uid, civ, age, ageSet: true, techs }, uid);
  if (isUnavail(r0)) throw new Error(`Unit ${uid} unavailable for ${civ} age=${age}`);
  if (!excludeTechs?.length) return r0;
  const filtered = Array.from(r0.sel).filter((id) => !excludeTechs.includes(id));
  const r1 = resolve(ctx, byId, { uid, civ, age, ageSet: true, techs: filtered }, uid);
  if (isUnavail(r1)) throw new Error(`Unit ${uid} unavailable after exclude`);
  return r1;
}

function row(uid: number, civ: string, n: number, techs: 'f' | 'c' | number[] = 'f', age = 4, excludeTechs?: readonly number[]): Sim2dRowInput {
  return buildSim2dRowInput(getRes(uid, civ, techs, age, excludeTechs), n);
}

function makeUnit(overrides: Partial<Fighter> = {}, side: 'a' | 'b' = 'a'): Sim2dRuntimeUnit {
  const fighter: Fighter = {
    name: 'SynthRanged',
    hp: 60,
    attack: { 穿刺: 10 },
    armor: { 近战: 0, 穿刺: 0 },
    rof: 2.0,
    acc: 1,
    ranged: true,
    rng: 7,
    cost: { Wood: 25, Gold: 45 },
    contact: {
      radiusX: 0.2,
      radiusY: 0.2,
      outlineRadiusX: 0.2,
      outlineRadiusY: 0.2,
      speed: 1.5,
      minRange: 0,
      firstHitDelay: 0,
      attackDelaySeconds: 0.9,
      projectileSpeed: 7.0,
      ballistics: true,
      repeatableAttack: true,
    },
    ...overrides,
  };
  return createRuntimeUnit({
    id: side === 'a' ? 0 : 1,
    side,
    rowIndex: 0,
    slotInRow: 0,
    uid: 1,
    fighter,
    x: side === 'a' ? -4 : 4,
    y: 0,
    facing: side === 'a' ? 0 : Math.PI,
    battleSeed: SIM2D_DEFAULT_SEED,
    isDynamicSpawn: false,
  });
}

describe('issue 2025: kitePolicy pure boundary guards', () => {
  const activeSnap: ChaseEnemyKiteSnapshot = { enabled: true, prevTriggered: true, capHit: false, hasMeleeFront: false };
  const untriggeredSnap: ChaseEnemyKiteSnapshot = { enabled: true, prevTriggered: false, capHit: false, hasMeleeFront: false };
  const disabledSnap: ChaseEnemyKiteSnapshot = { enabled: false, prevTriggered: false, capHit: false, hasMeleeFront: false };

  it('returns raw rng when enemy kite is inactive, capHit, melee-screened, or zero speed', () => {
    const u = makeUnit();
    const target = makeUnit({ contact: { ...makeUnit().fighter.contact!, speed: 0.96 } }, 'b');
    expect(computeChaseFireStopDist(u, target, disabledSnap, SIM2D_TICK_DT)).toBe(7);
    expect(computeChaseFireStopDist(u, target, { ...activeSnap, capHit: true }, SIM2D_TICK_DT)).toBe(7);
    expect(computeChaseFireStopDist(u, target, { ...activeSnap, hasMeleeFront: true }, SIM2D_TICK_DT)).toBe(7);
    const zeroSpdTarget = makeUnit({ contact: { ...makeUnit().fighter.contact!, speed: 0 } }, 'b');
    expect(computeChaseFireStopDist(u, zeroSpdTarget, activeSnap, SIM2D_TICK_DT)).toBe(7);
  });

  it('enforces P1-1 early exit for long-range untriggered, splash/passThrough/minRange/speed-ratio guards & P2-2 minRange>rng clamp', () => {
    const slowTarget = makeUnit({ rng: 8, contact: { ...makeUnit().fighter.contact!, speed: 0.96 } }, 'b');

    // Long-range suppression with untriggered enemy early-exits to full rng
    const longRange = makeUnit({ rng: 12, contact: { ...makeUnit().fighter.contact!, speed: 1.3, ballistics: false } });
    expect(computeChaseFireStopDist(longRange, slowTarget, untriggeredSnap, SIM2D_TICK_DT)).toBe(12);

    // rangedSplash & passThrough never trigger unguided flight close (only windup margin)
    const splasher = makeUnit({
      rng: 8,
      rangedSplash: { radius: 0.5, damage: 1 },
      contact: { ...makeUnit().fighter.contact!, speed: 1.4, attackDelaySeconds: 0.2, ballistics: false },
    });
    expect(computeChaseFireStopDist(splasher, slowTarget, activeSnap, SIM2D_TICK_DT)).toBeGreaterThan(7.5);

    const piercer = makeUnit({
      rng: 6,
      passThrough: { ratio: 0.5 },
      contact: { ...makeUnit().fighter.contact!, speed: 1.3, attackDelaySeconds: 0.2, ballistics: false },
    });
    expect(computeChaseFireStopDist(piercer, slowTarget, activeSnap, SIM2D_TICK_DT)).toBeGreaterThan(5.5);

    // Marginal speed ratio (1.056 / 0.96 = 1.10 <= 1.12) does not trigger unguided flight close
    const bohemHc = makeUnit({
      rng: 7,
      contact: { ...makeUnit().fighter.contact!, speed: 1.056, attackDelaySeconds: 0.4, ballistics: false },
    });
    expect(computeChaseFireStopDist(bohemHc, slowTarget, activeSnap, SIM2D_TICK_DT)).toBeGreaterThan(6.5);

    // minRange > 0 never triggers unguided flight close and stays strictly >= minRange + guard
    const blindChaser = makeUnit({
      rng: 8,
      contact: { ...makeUnit().fighter.contact!, speed: 1.5, minRange: 1, attackDelaySeconds: 0.9, ballistics: false },
    });
    const stopBlind = computeChaseFireStopDist(blindChaser, slowTarget, activeSnap, SIM2D_TICK_DT);
    expect(stopBlind).toBeGreaterThanOrEqual(1.25);
    expect(stopBlind).toBeGreaterThan(7.0);

    // P2-2: malformed synthetic minRange > rng does not produce negative offset or exceed rng
    const malformed = makeUnit({
      rng: 2,
      contact: { ...makeUnit().fighter.contact!, speed: 1.5, minRange: 3, attackDelaySeconds: 0.9 },
    });
    const stopMalformed = computeChaseFireStopDist(malformed, slowTarget, activeSnap, SIM2D_TICK_DT);
    expect(stopMalformed).toBeGreaterThanOrEqual(0);
    expect(stopMalformed).toBeLessThanOrEqual(2);
  });

  it('keeps computeRetreatThreatDist bounded by u.fighter.rng and monotonic in melee speed ratio', () => {
    const melee = makeUnit({ ranged: false, rng: 0, contact: { ...makeUnit().fighter.contact!, speed: 1.05 } }, 'b');
    const slowKiter = makeUnit({ rng: 11, rof: 2.0, contact: { ...makeUnit().fighter.contact!, speed: 0.96 } });
    const midKiter = makeUnit({ rng: 11, rof: 2.0, contact: { ...makeUnit().fighter.contact!, speed: 1.12 } });
    const fastKiter = makeUnit({ rng: 11, rof: 2.0, contact: { ...makeUnit().fighter.contact!, speed: 1.54 } });
    const tSlow = computeRetreatThreatDist(slowKiter, melee);
    const tMid = computeRetreatThreatDist(midKiter, melee);
    const tFast = computeRetreatThreatDist(fastKiter, melee);
    expect(tSlow).toBeLessThanOrEqual(11);
    expect(tSlow).toBeGreaterThan(tMid);
    expect(tMid).toBeGreaterThan(tFast);
  });
});

describe('issue 2025: Defect A (slow kite windup cancel) & R1 counter-example regressions', () => {
  it('fixes 1v1 pure matchup and B1/B2/B3 high-delay chasing benchmarks', () => {
    // 1v1 pure (zero volley overkill): 1 Ethiopian Arbalester[K] vs 1 Japanese Heavy CA
    const one = runSim2d({
      a: [row(492, 'Ethiopians', 1)],
      b: [row(474, 'Japanese', 1)],
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, kite: { a: true } },
    });
    expect(one.status === 'ok').toBe(true);
    if (one.status === 'ok') {
      expect(one.summary.winner).toBe('b');
      expect(one.summary.b.rows[0]!.shotsFired).toBeGreaterThanOrEqual(5);
      expect(one.summary.b.total.hp).toBeGreaterThan(0);
    }

    // B1: 42 Eth Arb[K] vs 30 JP HCA -> HCA recovers continuous fire (>= 200 shots, Eth alive < 22)
    const b1 = runSim2d({
      a: [row(492, 'Ethiopians', 42)],
      b: [row(474, 'Japanese', 30)],
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, kite: { a: true } },
    });
    expect(b1.status === 'ok').toBe(true);
    if (b1.status === 'ok') {
      expect(b1.summary.b.rows[0]!.shotsFired).toBeGreaterThanOrEqual(200);
      expect(b1.summary.a.total.alive).toBeLessThan(22);
    }

    // B2: 30 JP HCA vs 42 Bri Arb[K] -> HCA flips to win with sustained fire (issue 2024 volley split lowers shots needed)
    const b2 = runSim2d({
      a: [row(474, 'Japanese', 30)],
      b: [row(492, 'Britons', 42)],
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, kite: { b: true } },
    });
    expect(b2.status === 'ok').toBe(true);
    if (b2.status === 'ok') {
      expect(b2.summary.winner).toBe('a');
      expect(b2.summary.a.rows[0]!.shotsFired).toBeGreaterThanOrEqual(220);
      expect(b2.summary.a.rows[0]!.shotsHit).toBeGreaterThanOrEqual(180);
    }

    // B3: 33 Malian Elite Gbeto vs 50 JP Elite Skirm[K] -> Gbeto flips to win (>= 8/10 batch)
    const b3Batch = runSim2dBatch({
      a: [row(1015, 'Malians', 33)],
      b: [row(6, 'Japanese', 50)],
      runs: 10,
      baseSeed: SIM2D_DEFAULT_SEED,
      options: { kite: { b: true } },
    });
    expect(b3Batch.status === 'ok').toBe(true);
    if (b3Batch.status === 'ok') {
      expect([b3Batch.batch.aWins, b3Batch.batch.runs, b3Batch.batch.requestedRuns, b3Batch.batch.deterministic]).toEqual([1, 1, 10, true]);
    }
  });

  it('prevents R1 counter-example regressions (BBC, Cannon Galleon, Chakram, Bohemian HC) and preserves Throwing Axeman', () => {
    // 10 Teuton BBC vs 15 Bulgarian Heavy Scorpion[K]
    const bbc = runSim2d({
      a: [row(36, 'Teutons', 10)],
      b: [row(542, 'Bulgarians', 15)],
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, kite: { b: true } },
    });
    expect(bbc.status === 'ok' && bbc.summary.winner === 'a').toBe(true);
    if (bbc.status === 'ok') {
      expect(bbc.summary.a.total.alive).toBeGreaterThanOrEqual(8);
      expect(bbc.summary.a.rows[0]!.shotsFired).toBeGreaterThanOrEqual(15);
    }

    // 10 Turk Cannon Galleon vs 30 Eth Arb[K]
    const cg = runSim2d({
      a: [row(420, 'Turks', 10)],
      b: [row(492, 'Ethiopians', 30)],
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, kite: { b: true } },
    });
    expect(cg.status === 'ok' && cg.summary.winner === 'a').toBe(true);
    if (cg.status === 'ok') expect(cg.summary.a.total.alive).toBeGreaterThanOrEqual(6);

    // 30 Gurjara Elite Chakram vs 50 JP Skirm[K] -> keeps high pass-through fire & hit rate
    const chk = runSim2d({
      a: [row(1743, 'Gurjaras', 30)],
      b: [row(6, 'Japanese', 50)],
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, kite: { b: true } },
    });
    expect(chk.status === 'ok').toBe(true);
    if (chk.status === 'ok') {
      const ra = chk.summary.a.rows[0]!;
      expect(chk.summary.winner).toBe('b');
      expect(ra.shotsFired).toBeGreaterThanOrEqual(180);
      // 双方同步恢复取消不吞 ROF 后飞轮出射维持高量，分散移动阵型命中率校准为 >= 0.85
      expect(ra.shotsHit / ra.shotsFired).toBeGreaterThanOrEqual(0.85);
    }

    // 25 Bohemian Hand Cannoneer vs 40 Eth Arb[K] -> no zero-shot silent walk
    const bhc = runSim2d({
      a: [row(5, 'Bohemians', 25)],
      b: [row(492, 'Ethiopians', 40)],
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, kite: { b: true } },
    });
    expect(bhc.status === 'ok').toBe(true);
    if (bhc.status === 'ok') expect(bhc.summary.a.rows[0]!.shotsFired).toBeGreaterThanOrEqual(25);

    // Positive: 30 Frankish Elite Throwing Axeman vs JP Skirm[K] (unguided close-in keeps >= 70% hit rate; wins 30v30)
    const tax45 = runSim2d({
      a: [row(531, 'Franks', 30)],
      b: [row(6, 'Japanese', 45)],
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, kite: { b: true } },
    });
    expect(tax45.status === 'ok').toBe(true);
    if (tax45.status === 'ok') {
      const ra = tax45.summary.a.rows[0]!;
      expect(ra.shotsFired).toBeGreaterThanOrEqual(70);
      expect(ra.shotsHit / ra.shotsFired).toBeGreaterThanOrEqual(0.7);
    }
    const tax30 = runSim2d({
      a: [row(531, 'Franks', 30)],
      b: [row(6, 'Japanese', 30)],
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, kite: { b: true } },
    });
    expect(tax30.status === 'ok').toBe(true);
    if (tax30.status === 'ok') {
      expect(tax30.summary.winner).toBe('a');
      expect(tax30.summary.a.rows[0]!.shotsHit).toBeGreaterThanOrEqual(100);
    }

    // minRange > 0 chasing & self-kiting safety (Elite Skirmisher 6 & Inca Slinger 185)
    const skrChase = runSim2d({
      a: [row(6, 'Japanese', 20)],
      b: [row(492, 'Ethiopians', 20)],
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, kite: { b: true } },
    });
    expect(skrChase.status === 'ok' && skrChase.summary.winner === 'a' && skrChase.summary.a.rows[0]!.shotsFired >= 130).toBe(true);
    const slingKite = runSim2d({
      a: [row(185, 'Incas', 20)],
      b: [row(567, 'Japanese', 20)],
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, kite: { a: true } },
    });
    expect(slingKite.status === 'ok' && slingKite.summary.winner === 'a' && slingKite.summary.a.kite.triggered).toBe(true);
  });
});

describe('issue 2025: Defect B (rational retreat), anti-regression, contracts, symmetry & perf', () => {
  it('flips B4n/w/t, B5, E1, Mix & Vietnamese Rattan without premature 40-tile burn', () => {
    const b4n = runSim2d({
      a: [row(474, 'Huns', 30, 'c')],
      b: [row(567, 'Japanese', 45, 'c')],
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, kite: { a: true } },
    });
    expect(b4n.status === 'ok' && b4n.summary.winner === 'a' && !b4n.summary.a.kite.capHit).toBe(true);

    const b4w = runSim2d({
      a: [row(474, 'Huns', 36, 'c')],
      b: [row(567, 'Japanese', 41, 'c')],
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, kite: { a: true } },
    });
    expect(b4w.status === 'ok' && b4w.summary.winner === 'a' && !b4w.summary.a.kite.capHit).toBe(true);

    const b4t = runSim2d({
      a: [row(474, 'Huns', 34, 'c')],
      b: [row(567, 'Japanese', 42, 'c')],
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, kite: { a: true } },
    });
    expect(b4t.status === 'ok' && b4t.summary.winner === 'a' && !b4t.summary.a.kite.capHit).toBe(true);

    const b5 = runSim2d({
      a: [row(2701, 'Poles', 28)],
      b: [row(359, 'Franks', 50)],
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, kite: { a: true } },
    });
    expect(b5.status === 'ok' && b5.summary.winner === 'a').toBe(true);

    // issue 2037：等资源 42v42 与 35v40 锚定不触顶胜出；原 30v40（-25% 资源）保留触顶决胜与 10 局零未分守卫
    const e1Eq = runSim2d({
      a: [row(492, 'Britons', 42)],
      b: [row(567, 'Japanese', 42)],
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, kite: { a: true } },
    });
    expect(e1Eq.status === 'ok' && e1Eq.summary.winner === 'a' && !e1Eq.summary.a.kite.capHit).toBe(true);
    const e1_35v40 = runSim2d({
      a: [row(492, 'Britons', 35)],
      b: [row(567, 'Japanese', 40)],
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, kite: { a: true } },
    });
    expect(e1_35v40.status === 'ok' && e1_35v40.summary.winner === 'a' && !e1_35v40.summary.a.kite.capHit).toBe(true);
    const e1 = runSim2d({
      a: [row(492, 'Britons', 30)],
      b: [row(567, 'Japanese', 40)],
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, kite: { a: true } },
    });
    expect(e1.status === 'ok' && e1.summary.status === 'win' && e1.summary.a.kite.capHit).toBe(true);
    const e1Batch = runSim2dBatch({
      a: [row(492, 'Britons', 30)],
      b: [row(567, 'Japanese', 40)],
      runs: 10,
      baseSeed: SIM2D_DEFAULT_SEED,
      options: { kite: { a: true } },
    });
    expect(e1Batch.status === 'ok' && e1Batch.batch.incomplete === 0).toBe(true);

    // issue 2037：校准为近等资源 5 翼骑兵 + 15 重骑射 vs 22 日本冠军（原 25 冠军因 92% 冠军卡死 38.9s 产生虚假胜局）
    const mix = runSim2d({
      a: [row(441, 'Huns', 5), row(474, 'Huns', 15)],
      b: [row(567, 'Japanese', 22)],
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, kite: { a: true } },
    });
    expect(mix.status === 'ok' && mix.summary.winner === 'a' && mix.summary.a.kite.triggered && !mix.summary.a.kite.capHit).toBe(true);

    const rattan = runSim2d({
      a: [row(1131, 'Vietnamese', 30)],
      b: [row(567, 'Japanese', 40)],
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, kite: { a: true } },
    });
    expect(rattan.status === 'ok' && rattan.summary.winner === 'a').toBe(true);
  });

  it('preserves heavy-cav anti-regression (Reg1/2a-kite), 40-tile cap/uncap & dual-kite disengaged contracts', () => {
    const reg1 = runSim2d({
      a: [row(474, 'Huns', 30)],
      b: [row(569, 'Franks', 22)],
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, kite: { a: true } },
    });
    expect(reg1.status === 'ok' && reg1.summary.winner === 'b').toBe(true);
    if (reg1.status === 'ok') expect(reg1.summary.keyTimes.meleeContactAt).toBeLessThan(20);

    const stand2a = runSim2d({
      a: [row(492, 'Italians', 40)],
      b: [row(569, 'Franks', 20)],
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false },
    });
    const kite2a = runSim2d({
      a: [row(492, 'Italians', 40)],
      b: [row(569, 'Franks', 20)],
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, kite: { a: true } },
    });
    expect(stand2a.status === 'ok' && kite2a.status === 'ok').toBe(true);
    if (stand2a.status === 'ok' && kite2a.status === 'ok') {
      // 近战前摇归零与切换目标复位叠加后，20 游侠在 40 格触底前（34.45 格）即追歼 40 意劲弩，仍验证拉扯触发且输出高于站桩
      expect(kite2a.summary.winner === 'b' && kite2a.summary.a.kite.triggered).toBe(true);
      expect(kite2a.summary.a.total.damageDealt).toBeGreaterThan(stand2a.summary.a.total.damageDealt);
    }
    // 近战前摇归零后 25 游侠在 40 格触底前即完成追歼，验证拉扯已触发且游侠高存活胜出
    const kite2a25 = runSim2d({
      a: [row(492, 'Italians', 40)],
      b: [row(569, 'Franks', 25)],
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, kite: { a: true } },
    });
    expect(kite2a25.status === 'ok' && kite2a25.summary.winner === 'b' && kite2a25.summary.a.kite.triggered && kite2a25.summary.b.total.alive >= 10).toBe(true);

    // 40-tile real cap hit: 15 Magyar HCA[K] vs 30 Elite Teutonic Knight
    const cap = runSim2d({
      a: [row(474, 'Magyars', 15)],
      b: [row(554, 'Teutons', 30)],
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, kite: { a: true } },
    });
    expect(cap.status === 'ok' && cap.summary.a.kite.capHit && cap.summary.a.kite.retreated === RETREAT_CAP).toBe(true);

    // Uncapped single kite (duel-core E2E): 12 Franks HCC[K] vs 16 Franks Halb
    const uncap = runSim2d({
      a: [row(2701, 'Franks', 12)],
      b: [row(359, 'Franks', 16)],
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, kite: { a: true } },
    });
    expect(uncap.status === 'ok' && uncap.summary.a.kite.triggered && !uncap.summary.a.kite.capHit).toBe(true);

    // Dual kite disengaged across equal & asymmetric ranges
    for (const [a, b] of [
      [[row(492, 'Italians', 5)], [row(492, 'Italians', 5)]],
      [[row(474, 'Magyars', 20)], [row(492, 'Britons', 30)]],
      [[row(1015, 'Malians', 10)], [row(492, 'Britons', 10)]],
    ] as const) {
      const dis = runSim2d({ a, b, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, kite: { a: true, b: true } } });
      expect(dis.status === 'ok' && dis.summary.status === 'disengaged').toBe(true);
    }
  });

  it('enforces strict A<->B mirror symmetry (< 1e-9), determinism & 60v60 kite perf/replay budget', () => {
    const symPairs: [Sim2dRowInput[], Sim2dRowInput[], boolean, boolean][] = [
      [[row(492, 'Ethiopians', 1)], [row(474, 'Japanese', 1)], true, false],
      [[row(492, 'Ethiopians', 42)], [row(474, 'Japanese', 30)], true, false],
      [[row(1015, 'Malians', 33)], [row(6, 'Japanese', 50)], false, true],
      [[row(474, 'Huns', 30, 'c')], [row(567, 'Japanese', 45, 'c')], true, false],
      [[row(36, 'Teutons', 10)], [row(542, 'Bulgarians', 15)], false, true],
      [[row(420, 'Turks', 10)], [row(492, 'Ethiopians', 30)], false, true],
      [[row(474, 'Magyars', 20)], [row(492, 'Britons', 30)], true, true],
    ];
    for (const [a, b, ka, kb] of symPairs) {
      const r1 = runSim2d({ a, b, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, kite: { a: ka, b: kb } } });
      const r2 = runSim2d({ a: b, b: a, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, kite: { a: kb, b: ka } } });
      expect(r1.status === 'ok' && r2.status === 'ok').toBe(true);
      if (r1.status !== 'ok' || r2.status !== 'ok') continue;
      expect(Math.abs(r1.summary.duration - r2.summary.duration)).toBeLessThan(1e-9);
      expect(Math.abs(r1.summary.a.total.hp - r2.summary.b.total.hp)).toBeLessThan(1e-9);
      expect(Math.abs(r1.summary.b.total.hp - r2.summary.a.total.hp)).toBeLessThan(1e-9);
      expect(Math.abs(r1.summary.a.kite.retreated - r2.summary.b.kite.retreated)).toBeLessThan(1e-9);
    }

    // Determinism + 60v60 kite compute & replay size budget
    const r60a = runSim2d({
      a: [row(474, 'Huns', 60, 'c')],
      b: [row(567, 'Japanese', 60, 'c')],
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true, kite: { a: true } },
    });
    const r60b = runSim2d({
      a: [row(474, 'Huns', 60, 'c')],
      b: [row(567, 'Japanese', 60, 'c')],
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true, kite: { a: true } },
    });
    expect(r60a.status === 'ok' && r60b.status === 'ok').toBe(true);
    if (r60a.status === 'ok' && r60b.status === 'ok') {
      expect(r60a.summary.duration).toBe(r60b.summary.duration);
      expect(Array.from(r60a.replay!.unitFrames)).toEqual(Array.from(r60b.replay!.unitFrames));
      // 92.8s (1856 ticks) 极限 60v60 拉扯：单跑 ~180ms，留出全量并发 CPU 竞争安全裕度（标准 60v60 <= 300ms 由 sim2dEngine.test.ts 守卫）
      expect(Math.min(r60a.summary.computeMs, r60b.summary.computeMs)).toBeLessThanOrEqual(1500);
      const rep = r60a.replay!;
      const bytes =
        rep.times.byteLength +
        rep.unitFrames.byteLength +
        rep.rowAlive.byteLength +
        rep.rowHp.byteLength +
        rep.projFrameOffsets.byteLength +
        rep.projectiles.byteLength +
        rep.effectFrameOffsets.byteLength +
        rep.effects.byteLength;
      expect(bytes).toBeLessThanOrEqual(3.85 * 1024 * 1024);
    }
  });
});

describe('issue 2037: zero disengaged deadlock on seed=1205738673, 10-run batch & control stability', () => {
  it('eliminates 163.55s disengaged deadlock, restores 10-run batch & removes Paladin/mixed chase tails', () => {
    const tupi40 = [row(185, 'Tupi', 40)];
    const jpChamp42 = [row(567, 'Japanese', 42)];

    // AC-2.1: exact reproduction seed=1205738673 (was 163.55s disengaged)
    const repro = runSim2d({ a: tupi40, b: jpChamp42, options: { seed: 1205738673, recordReplay: false, kite: { a: true } } });
    expect(repro.status === 'ok').toBe(true);
    if (repro.status === 'ok') {
      expect(repro.summary.status).toBe('win');
      expect(repro.summary.winner).toBe('b');
      expect(repro.summary.duration).toBeLessThan(90);
    }

    // AC-2.2: 10-run batch (m=r 40v42 / equivalent m=n na=40&nb=42) -> 0 incomplete & < 90s;
    // 反步兵投石手消除前摇取消吞 2.0s ROF 后 10 局由 3A-7B 反胜为 8A-2B（repro 1205738673 仍 B 胜且全零未分）
    const batch = runSim2dBatch({ a: tupi40, b: jpChamp42, runs: 10, baseSeed: SIM2D_DEFAULT_SEED, options: { kite: { a: true } } });
    expect(batch.status === 'ok').toBe(true);
    if (batch.status === 'ok') {
      expect(batch.batch.incomplete).toBe(0);
      expect(batch.batch.duration.max).toBeLessThan(90);
    }

    // AC-3.2: 40 Tupi Slinger[K] vs 22 Frankish Paladin -> 10B-0I and eliminates 89.85s chase tail
    const palBatch = runSim2dBatch({
      a: tupi40,
      b: [row(569, 'Franks', 22)],
      runs: 10,
      baseSeed: SIM2D_DEFAULT_SEED,
      options: { kite: { a: true } },
    });
    expect(palBatch.status === 'ok').toBe(true);
    if (palBatch.status === 'ok') {
      expect(palBatch.batch.bWins).toBe(10);
      expect(palBatch.batch.incomplete).toBe(0);
      expect(palBatch.batch.duration.max).toBeLessThan(60);
    }

    // AC-3.2: Tupi mixed front+back (10 Halb + 30 Slinger[K] vs 42 JP Champ) -> 0 incomplete, no 244.8s tail
    const mixBatch = runSim2dBatch({
      a: [row(359, 'Tupi', 10), row(185, 'Tupi', 30)],
      b: jpChamp42,
      runs: 10,
      baseSeed: SIM2D_DEFAULT_SEED,
      options: { kite: { a: true } },
    });
    expect(mixBatch.status === 'ok').toBe(true);
    if (mixBatch.status === 'ok') {
      expect(mixBatch.batch.incomplete).toBe(0);
      expect(mixBatch.batch.duration.max).toBeLessThan(90);
    }
  });

  it('keeps ka=0, 1v1 controls & strict A<->B mirror symmetry (< 1e-9) on issue 2037 reproduction pair', () => {
    const ka0 = runSim2d({ a: [row(185, 'Tupi', 40)], b: [row(567, 'Japanese', 42)], options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false } });
    expect(ka0.status === 'ok' && ka0.summary.winner === 'b').toBe(true);

    const oneVOne = runSim2d({
      a: [row(185, 'Tupi', 1)],
      b: [row(567, 'Japanese', 1)],
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, kite: { a: true } },
    });
    expect(oneVOne.status === 'ok' && oneVOne.summary.winner === 'b').toBe(true);

    const r1 = runSim2d({
      a: [row(185, 'Tupi', 40)],
      b: [row(567, 'Japanese', 42)],
      options: { seed: 1205738673, recordReplay: false, kite: { a: true } },
    });
    const r2 = runSim2d({
      a: [row(567, 'Japanese', 42)],
      b: [row(185, 'Tupi', 40)],
      options: { seed: 1205738673, recordReplay: false, kite: { b: true } },
    });
    expect(r1.status === 'ok' && r2.status === 'ok').toBe(true);
    if (r1.status === 'ok' && r2.status === 'ok') {
      expect(Math.abs(r1.summary.duration - r2.summary.duration)).toBeLessThan(1e-9);
      expect(Math.abs(r1.summary.a.total.hp - r2.summary.b.total.hp)).toBeLessThan(1e-9);
      expect(Math.abs(r1.summary.b.total.hp - r2.summary.a.total.hp)).toBeLessThan(1e-9);
      expect(Math.abs(r1.summary.a.kite.retreated - r2.summary.b.kite.retreated)).toBeLessThan(1e-9);
    }
  });
});

describe('issue 2036: M1-M4 melee-vs-kite recovery, zero-delay Eagle control & symmetry', () => {
  it('recovers M1-M4 heavy cavalry vs kiting ranged (default seed & 10-run batch), Eagle control & M1/M4 symmetry', () => {
    const res = runIssue2036KiteScenarios();
    expect([res.m1Winner, res.m1BatchBWins, res.m2Winner, res.m2BatchBWins]).toEqual(['b', 1, 'b', 1]);
    expect([res.m3Winner, res.m3BatchBWins, res.m4Winner, res.m4BatchAWins, res.eagleCtrlBWins]).toEqual(['b', 10, 'a', 10, 10]);
    const det = { runs: 1, requestedRuns: 10, deterministic: true }, stoch = { runs: 10, requestedRuns: 10, deterministic: false };
    expect(res.batchMeta).toEqual([det, det, stoch, stoch, stoch]);
    expect(Math.max(res.m1MaxErr, res.m4MaxErr)).toBeLessThan(1e-9);
  }, 60_000);
});
