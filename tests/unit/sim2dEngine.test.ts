/**
 * issue 2015：2D 物理战斗引擎全量验收单测（覆盖 AC-1/AC-2/AC-3/AC-4/AC-6 与 P1-1/P1-2/P1-3/P1-4/P1-5/P2-4）。
 */
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { BALLISTICS_TECH_ID, isBallisticsActiveForUnit } from '../../src/domain/ballistics';
import { type Fighter } from '../../src/domain/duelFighter';
import {
  checkSim2dEligibility,
  runSim2d,
  runSim2dBatch,
  SIM2D_DEFAULT_SEED,
  SIM2D_EFFECT_KIND,
  SIM2D_MAX_PER_SIDE,
  SIM2D_PROJ_KIND,
  SIM2D_UNIT_STATE,
  type Sim2dHook,
  type Sim2dInput,
} from '../../src/domain/sim2d';
import { projectSubformUnit } from '../../src/domain/unitForm';
import {
  makeCivFighter,
  makeSynth,
  replayByteSize,
  row,
  runBatchTelemetry,
  runNoRep,
  runPassThroughSpy,
  runPhase4OverkillProbe,
} from './sim2dFixtures';
import { runWindupCancelStateMachineProbes, runWindupCatalogCensus } from './sim2dWindupProbes';

describe('sim2d AC-1: .dat passthrough, subform projection & P1-5 melee multi-projectiles', () => {
  it('projects outlineRadiusX/Y & projectileSpeed on subforms and guards ballistics & firstHitDelay', () => {
    const konnik = CORE.unitById[1225]!;
    const dismounted = projectSubformUnit(konnik, konnik.form!);
    expect([konnik.outlineRadiusX, dismounted.outlineRadiusX, dismounted.projectileSpeed]).toEqual([0.4, 0.2, undefined]);

    const chariot = CORE.unitById[1962]!;
    const barrage = projectSubformUnit(chariot, chariot.form!);
    expect([chariot.projectileSpeed, barrage.projectileSpeed, barrage.outlineRadiusX]).toEqual([8, 8, 0.8]);

    const treb = CORE.unitById[331]!;
    expect(treb.projectileSpeed).toBe(3.5);

    const withBallistics = new Set([BALLISTICS_TECH_ID]);
    expect(isBallisticsActiveForUnit(492, withBallistics)).toBe(true); // Arbalester
    expect(isBallisticsActiveForUnit(474, withBallistics)).toBe(true); // Heavy CA
    expect(isBallisticsActiveForUnit(542, withBallistics)).toBe(true); // Heavy Scorpion
    expect(isBallisticsActiveForUnit(280, withBallistics)).toBe(false); // Mangonel
    expect(isBallisticsActiveForUnit(588, withBallistics)).toBe(false); // Siege Onager
    expect(isBallisticsActiveForUnit(36, withBallistics)).toBe(false); // Bombard Cannon
    expect(isBallisticsActiveForUnit(492, [])).toBe(false);

    // firstHitDelay stays 0 for melee (zero regression), while attackDelaySeconds preserves .dat delay
    const pal = makeCivFighter(569, 'Franks', 4);
    expect(pal.contact?.firstHitDelay).toBe(0);
    expect(pal.contact?.attackDelaySeconds).toBeCloseTo(0.671667, 5);
    expect([pal.contact?.radiusX, pal.contact?.outlineRadiusX]).toEqual([0.25, 0.4]);

    // P1-5: 2626 Hulk melee ship has projectiles = 3 and deals 3x singleHitDamage per attack
    const hulk = makeCivFighter(2626, 'Spanish', 2, { techMode: 'none' });
    expect(hulk.ranged).toBe(false);
    expect(hulk.projectiles).toBe(3);
    const dummy = makeSynth({ name: 'Target', hp: 1000, attack: { 近战: 1 }, armor: { 近战: 0, 穿刺: 0 }, rof: 100 });
    const res = runSim2d({ a: [row(2626, 1, hulk)], b: [row(999, 1, dummy)], options: { maxTime: 3.0, recordReplay: false } });
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') throw new Error('expected ok');
    expect(res.summary.a.rows[0]!.shotsFired).toBeGreaterThanOrEqual(3);
    expect(res.summary.a.total.damageDealt).toBeGreaterThanOrEqual(3 * 6);
  });
});

describe('sim2d AC-2: determinism, strict mirror symmetry & Float64 end-frame invariants', () => {
  it('produces bit-identical replays, exact A<->B mirror symmetry, 30v30 draw & coincident separation symmetry', () => {
    const pal = makeCivFighter(569, 'Franks', 4);
    const halb = makeCivFighter(359, 'Bulgarians', 4);

    const r1 = runSim2d({ a: [row(569, 17, pal)], b: [row(359, 27, halb)], options: { seed: SIM2D_DEFAULT_SEED } });
    const r2 = runSim2d({ a: [row(569, 17, pal)], b: [row(359, 27, halb)], options: { seed: SIM2D_DEFAULT_SEED } });
    const swapped = runSim2d({ a: [row(359, 27, halb)], b: [row(569, 17, pal)], options: { seed: SIM2D_DEFAULT_SEED } });
    expect(r1.status === 'ok' && r2.status === 'ok' && swapped.status === 'ok').toBe(true);
    if (r1.status !== 'ok' || r2.status !== 'ok' || swapped.status !== 'ok') throw new Error('expected ok');

    // Byte-identical summary & TypedArrays
    expect(r1.summary.winner).toBe(r2.summary.winner);
    expect(r1.summary.duration).toBe(r2.summary.duration);
    expect(r1.summary.a.total.hp).toBe(r2.summary.a.total.hp);
    expect(Array.from(r1.replay!.times)).toEqual(Array.from(r2.replay!.times));
    expect(Array.from(r1.replay!.unitFrames)).toEqual(Array.from(r2.replay!.unitFrames));
    expect(Array.from(r1.replay!.rowHp)).toEqual(Array.from(r2.replay!.rowHp));

    // P1-4 strict === end-frame invariants
    const rep = r1.replay!;
    const last = rep.frameCount - 1;
    expect(rep.times[0]).toBe(0);
    expect(rep.times[last]).toBe(r1.summary.duration);
    expect(rep.rowAlive[last * 2]).toBe(r1.summary.a.rows[0]!.alive);
    expect(rep.rowAlive[last * 2 + 1]).toBe(r1.summary.b.rows[0]!.alive);
    expect(rep.rowHp[last * 2]).toBe(r1.summary.a.rows[0]!.hp);
    expect(rep.rowHp[last * 2 + 1]).toBe(r1.summary.b.rows[0]!.hp);

    // Strict A <-> B mirror symmetry (< 1e-9)
    expect(r1.summary.winner).toBe('a');
    expect(swapped.summary.winner).toBe('b');
    expect(Math.abs(r1.summary.duration - swapped.summary.duration)).toBeLessThan(1e-9);
    expect(r1.summary.a.total.alive).toBe(swapped.summary.b.total.alive);
    expect(Math.abs(r1.summary.a.total.hp - swapped.summary.b.total.hp)).toBeLessThan(1e-9);

    // 1c: 30v30 Spanish Knight mirror exact draw & 20v10 Lanchester ratio
    const knt = makeCivFighter(38, 'Spanish', 3);
    const draw30 = runSim2d({ a: [row(38, 30, knt)], b: [row(38, 30, knt)], options: { recordReplay: false } });
    expect(draw30.status === 'ok' && draw30.summary.status === 'draw' && draw30.summary.winner === 'draw').toBe(true);
    if (draw30.status === 'ok') expect([draw30.summary.a.total.alive, draw30.summary.b.total.alive]).toEqual([0, 0]);

    const lan = runSim2d({ a: [row(38, 20, knt)], b: [row(38, 10, knt)], options: { recordReplay: false } });
    expect(lan.status === 'ok' && lan.summary.winner === 'a').toBe(true);
    if (lan.status === 'ok') {
      const effSurvivors = lan.summary.a.total.hp / knt.hp;
      // 近战前摇归零后仍显著高于线性律 10.0 且 A 方零阵亡，下限校准为 13.0
      expect(effSurvivors).toBeGreaterThanOrEqual(13.0);
      expect(effSurvivors).toBeLessThanOrEqual(17.5);
    }

    // P2-4: coincident dynamic spawns separate symmetrically without NaN
    const spawner: Sim2dHook = {
      id: 'coincident-spawn',
      onSpawn(hCtx, u) {
        if (!u.isDynamicSpawn && u.slotInRow === 0) {
          hCtx.spawnUnit({ side: u.side, rowIndex: 0, uid: u.uid, fighter: u.fighter, x: u.x, y: u.y });
        }
      },
    };
    const co = runSim2d({ a: [row(38, 1, knt)], b: [row(38, 1, knt)], options: { recordReplay: false } }, { hooks: [spawner] });
    expect(co.status === 'ok' && co.summary.status === 'draw').toBe(true);
  });
});

describe('sim2d AC-3: 1v1 exact hard gates (6a/6b/6c/6d/6e), 3-tier projectiles, AOE, FF & hooks', () => {
  it('passes all 1v1 exact DE 188329 hard gates (6a/6b/6c-gen/6c-jp/6d-it/6e) and zero ghost attacks', () => {
    const pal = makeCivFighter(569, 'Franks', 4);
    const halb = makeCivFighter(359, 'Bulgarians', 4);
    // 近战前摇归零后游侠第 4 刀击杀长戟免吃第 3 戳（118 HP），与解析引擎精确对齐
    const r6a = runSim2d({ a: [row(569, 1, pal)], b: [row(359, 1, halb)], options: { recordReplay: false } });
    expect(r6a.status === 'ok' && r6a.summary.winner === 'a' && Math.round(r6a.summary.a.total.hp) === 118).toBe(true);

    const spKnt = makeCivFighter(38, 'Spanish', 3);
    const spPike = makeCivFighter(358, 'Spanish', 3);
    const r6b = runSim2d({ a: [row(38, 1, spKnt)], b: [row(358, 1, spPike)], options: { recordReplay: false } });
    expect(r6b.status === 'ok' && r6b.summary.winner === 'a' && Math.round(r6b.summary.a.total.hp) === 24).toBe(true);

    // 游侠第 5 刀于 7.6s 击杀西班牙冠军免吃 8.0s 第 5 刀（140 HP）
    const spChamp = makeCivFighter(567, 'Spanish', 4);
    const r6cGen = runSim2d({ a: [row(569, 1, pal)], b: [row(567, 1, spChamp)], options: { recordReplay: false } });
    expect(r6cGen.status === 'ok' && r6cGen.summary.winner === 'a' && Math.round(r6cGen.summary.a.total.hp) === 140).toBe(true);

    const jpChamp = makeCivFighter(567, 'Japanese', 4);
    const r6cJp = runSim2d({ a: [row(569, 1, pal)], b: [row(567, 1, jpChamp)], options: { recordReplay: false } });
    expect(r6cJp.status === 'ok' && r6cJp.summary.winner === 'a' && Math.round(r6cJp.summary.a.total.hp) === 114).toBe(true);

    // 6d-it: 1v1 Italian Arbalester vs Italian Elite Skirmisher -> post-death 12th arrow lands, B ends at 11 HP
    const itArb = makeCivFighter(492, 'Italians', 4, { ballistics: true });
    const itSkirm = makeCivFighter(6, 'Italians', 4, { ballistics: true });
    const r6d = runSim2d({ a: [row(492, 1, itArb)], b: [row(6, 1, itSkirm)], options: { recordReplay: false } });
    expect(r6d.status === 'ok' && r6d.summary.winner === 'b' && Math.round(r6d.summary.b.total.hp) === 11).toBe(true);

    // 6e: 1v1 Frankish Paladin vs Italian Arbalester -> Paladin wins with 174 HP
    const r6e = runSim2d({ a: [row(569, 1, pal)], b: [row(492, 1, itArb)], options: { recordReplay: false } });
    expect(r6e.status === 'ok' && r6e.summary.winner === 'a' && Math.round(r6e.summary.a.total.hp) === 174).toBe(true);

    // Mid-windup death produces zero ghost ranged damage (ranged retains attackDelay)
    const slowWindup = makeSynth({
      name: 'SlowRanged',
      hp: 10,
      attack: { 穿刺: 50 },
      ranged: true,
      rng: 4,
      rof: 2,
      contact: { radiusX: 0.2, radiusY: 0.2, outlineRadiusX: 0.2, outlineRadiusY: 0.2, speed: 1, minRange: 0, firstHitDelay: 0, attackDelaySeconds: 0.8, projectileSpeed: 10, repeatableAttack: true },
    });
    const instant = makeSynth({
      name: 'FastRanged',
      hp: 100,
      attack: { 穿刺: 20 },
      ranged: true,
      rng: 4,
      rof: 2,
      contact: { radiusX: 0.2, radiusY: 0.2, outlineRadiusX: 0.2, outlineRadiusY: 0.2, speed: 1, minRange: 0, firstHitDelay: 0, attackDelaySeconds: 0, projectileSpeed: 20, repeatableAttack: true },
    });
    const ghost = runSim2d({ a: [row(1, 1, slowWindup)], b: [row(2, 1, instant)], options: { recordReplay: false } });
    expect(ghost.status === 'ok' && ghost.summary.winner === 'b' && ghost.summary.b.total.hp === 100 && ghost.summary.a.rows[0]!.shotsFired === 0).toBe(true);
  });

  it('enforces P1-1 3-tier projectile collision (5c-1c reversal, 8.0 anti-tunnel, 2c-CA 50% stray, 5b-1 passThrough)', () => {
    // 5c-1c: 3 Bulgarian Siege Onager vs 6 Frankish Paladin -> reversal to Paladin win
    const so = makeCivFighter(588, 'Bulgarians', 4, { ballistics: false });
    const pal = makeCivFighter(569, 'Franks', 4);
    const r5c1c = runSim2d({ a: [row(588, 3, so)], b: [row(569, 6, pal)], options: { recordReplay: false } });
    expect(r5c1c.status === 'ok' && r5c1c.summary.winner === 'b' && r5c1c.summary.b.total.alive >= 5).toBe(true);

    // 8.0 tiles/s anti-tunneling vs small 0.20 outline infantry
    const fastSniper = makeSynth({
      name: 'FastProj',
      hp: 50,
      attack: { 穿刺: 20 },
      rof: 2,
      acc: 1,
      ranged: true,
      rng: 6,
      contact: {
        radiusX: 0.2,
        radiusY: 0.2,
        outlineRadiusX: 0.2,
        outlineRadiusY: 0.2,
        speed: 1,
        minRange: 0,
        firstHitDelay: 0,
        attackDelaySeconds: 0,
        projectileSpeed: 8.0,
        repeatableAttack: true,
      },
    });
    const smallInf = makeSynth({ name: 'Inf', hp: 40, attack: { 近战: 1 }, rof: 5, contact: { radiusX: 0.2, radiusY: 0.2, outlineRadiusX: 0.2, outlineRadiusY: 0.2, speed: 0, minRange: 0, firstHitDelay: 0, attackDelaySeconds: 0, repeatableAttack: true } });
    const tunnel = runSim2d({ a: [row(1, 1, fastSniper)], b: [row(2, 1, smallInf)], options: { recordReplay: false } });
    expect(tunnel.status === 'ok' && tunnel.summary.winner === 'a' && tunnel.summary.a.rows[0]!.shotsHit === 2).toBe(true);

    // 2c-CA: 30 Castle Huns CA (TR 100% vs noTR 50%) vs 15 Knights -> 50% stray hits crush Knight effective HP well below 8/15
    const hunCaTr = makeCivFighter(39, 'Huns', 3, { ballistics: true });
    const hunCaNoTr = makeCivFighter(39, 'Huns', 3, { ballistics: true, excludeTechIds: [437] });
    const knt = makeCivFighter(38, 'Spanish', 3);
    const r2cTr = runSim2d({ a: [row(39, 30, hunCaTr)], b: [row(38, 15, knt)], options: { recordReplay: false } });
    const r2cNoTr = runSim2d({ a: [row(39, 30, hunCaNoTr)], b: [row(38, 15, knt)], options: { recordReplay: false } });
    expect(r2cTr.status === 'ok' && r2cTr.summary.winner === 'a').toBe(true);
    expect(r2cNoTr.status === 'ok').toBe(true);
    if (r2cNoTr.status === 'ok') {
      // 骑士去残缺前摇且切目标复位叠加后推进更快，真实脱靶邻体流弹仍显著（>= 40），有效命中 >= 63%，骑士残血远低于 8/15
      const rowA = r2cNoTr.summary.a.rows[0]!;
      expect(rowA.strayHits).toBeGreaterThanOrEqual(40);
      expect(rowA.shotsHit / Math.max(1, rowA.shotsFired)).toBeGreaterThanOrEqual(0.63);
      expect(r2cNoTr.summary.b.total.hp / knt.hp).toBeLessThan(8);
    }

    // 5b-1: 8 Heavy Scorpion vs 30 Arbalester -> passThrough deals real multi-hit damage
    const scorp = makeCivFighter(542, 'Bulgarians', 4, { ballistics: true });
    const arb = makeCivFighter(492, 'Italians', 4, { ballistics: true });
    const r5b1 = runSim2d({ a: [row(542, 8, scorp)], b: [row(492, 30, arb)], options: { recordReplay: false } });
    expect(r5b1.status === 'ok').toBe(true);
    if (r5b1.status === 'ok') expect(r5b1.summary.a.total.damageDealt).toBeGreaterThan(500);
  });

  it('enforces P1-2 victim friendlyFireDamage, negative true damage, zero melee FF, stacking, mixed flank, kite & hooks', () => {
    // 1) Melee trample (bal=2) NEVER hurts allies even when friendlyFireOnAllies: true
    const cata = makeCivFighter(553, 'Byzantines', 4);
    const allyMelee = makeSynth({ name: 'Ally', hp: 200, attack: { 近战: 1 }, rof: 100 });
    const dummyEnemy = makeSynth({ name: 'Enemy', hp: 500, attack: { 近战: 1 }, rof: 100 });
    const trFf = runSim2d({
      a: [row(553, 1, cata), row(901, 2, allyMelee)],
      b: [row(902, 2, dummyEnemy)],
      options: { maxTime: 4, friendlyFireOnAllies: true, recordReplay: false },
    });
    expect(trFf.status === 'ok' && trFf.summary.a.rows[1]!.hp === 400).toBe(true);

    // 2) Ranged splash FF reads VICTIM friendlyFireDamage (including negative fixed true damage Math.abs)
    const splasherA = makeSynth({
      name: 'OnagerFF1',
      hp: 200,
      attack: { 近战: 60 },
      ranged: true,
      rng: 8,
      rof: 10,
      rangedSplash: { radius: 3.0, damage: -20 },
      contact: { radiusX: 0.5, radiusY: 0.5, outlineRadiusX: 0.5, outlineRadiusY: 0.5, speed: 4.0, minRange: 0, firstHitDelay: 0, attackDelaySeconds: 0.8, projectileSpeed: 10, blastAttackLevel: 1, friendlyFireDamage: 0.5, repeatableAttack: true },
    });
    const splasherB = { ...splasherA, contact: { ...splasherA.contact!, friendlyFireDamage: 1.0 } };
    const allyNormal = makeSynth({ name: 'Ally1', hp: 200, attack: { 近战: 1 }, rof: 100, contact: { ...makeSynth().contact!, speed: 20.0, friendlyFireDamage: 1.0 } });
    const allyHalf = makeSynth({ name: 'AllyHalf', hp: 200, attack: { 近战: 1 }, rof: 100, contact: { ...makeSynth().contact!, speed: 20.0, friendlyFireDamage: 0.5 } });
    const targetWall = makeSynth({ name: 'Wall', hp: 500, attack: { 近战: 1 }, rof: 100, contact: { ...makeSynth().contact!, speed: 0 } });

    const ffFull = runSim2d({ a: [row(1, 1, allyNormal), row(2, 1, splasherA)], b: [row(3, 1, targetWall)], options: { maxTime: 4, friendlyFireOnAllies: true, recordReplay: false } });
    const ffHalf = runSim2d({ a: [row(1, 1, allyHalf), row(2, 1, splasherB)], b: [row(3, 1, targetWall)], options: { maxTime: 4, friendlyFireOnAllies: true, recordReplay: false } });
    expect(ffFull.status === 'ok' && ffHalf.status === 'ok').toBe(true);
    if (ffFull.status === 'ok' && ffHalf.status === 'ok') {
      const dmgFull = 200 - ffFull.summary.a.rows[0]!.hp;
      const dmgHalf = 200 - ffHalf.summary.a.rows[0]!.hp;
      // targetWall deals 1 melee dmg + splash deals 20 (normal) vs 10 (victim friendlyFireDamage=0.5)
      expect(dmgFull - dmgHalf).toBe(10);
      expect(dmgFull).toBe(21);
      expect(dmgHalf).toBe(11);
    }

    // Also verify real 1911 Grenadier carries friendlyFireDamage: 0.5 from .dat
    const gren = makeCivFighter(1911, 'Jurchens', 4);
    expect(gren.contact?.friendlyFireDamage).toBe(0.5);

    // 3) 3a/3c stacking & 4a-gen flank leakage
    const lancers = makeCivFighter(1372, 'Mongols', 4);
    const pal = makeCivFighter(569, 'Franks', 4);
    const r3a = runSim2d({ a: [row(1372, 30, lancers)], b: [row(569, 20, pal)], options: { recordReplay: false } });
    expect(r3a.status === 'ok' && r3a.summary.winner === 'a').toBe(true);
    const kama = makeCivFighter(881, 'Incas', 4);
    const spPal = makeCivFighter(569, 'Spanish', 4);
    const r3c = runSim2d({ a: [row(881, 30, kama)], b: [row(569, 25, spPal)], options: { recordReplay: false } });
    expect(r3c.status === 'ok' && r3c.summary.winner === 'a').toBe(true);

    const knt = makeCivFighter(38, 'Magyars', 3);
    const xbow = makeCivFighter(24, 'Magyars', 3, { ballistics: true });
    const r4a = runSim2d({ a: [row(38, 10, knt), row(24, 20, xbow)], b: [row(38, 20, knt)], options: { recordReplay: false } });
    expect(r4a.status === 'ok').toBe(true);
    if (r4a.status === 'ok') expect(r4a.summary.a.rows[1]!.alive).toBeLessThan(17);

    // 4) 2a vs 2a-kite, RETREAT_CAP=40 & dual kite disengaged
    const arb = makeCivFighter(492, 'Italians', 4, { ballistics: true });
    const stand = runSim2d({ a: [row(492, 40, arb)], b: [row(569, 20, pal)], options: { recordReplay: false } });
    const kited = runSim2d({ a: [row(492, 40, arb)], b: [row(569, 20, pal)], options: { kite: { a: true }, recordReplay: false } });
    expect(stand.status === 'ok' && kited.status === 'ok').toBe(true);
    if (stand.status === 'ok' && kited.status === 'ok') {
      expect(kited.summary.a.kite.triggered).toBe(true);
      expect(kited.summary.a.total.damageDealt).toBeGreaterThan(stand.summary.a.total.damageDealt);
    }
    const fastKiter = makeSynth({ name: 'Kiter', hp: 50, attack: { 穿刺: 1 }, ranged: true, rng: 6, rof: 2, contact: { ...makeSynth().contact!, speed: 2.0, projectileSpeed: 7 } });
    const tankChaser = makeSynth({ name: 'Tank', hp: 5000, attack: { 近战: 5 }, rof: 2, contact: { ...makeSynth().contact!, speed: 1.5 } });
    const capRes = runSim2d({ a: [row(1, 1, fastKiter)], b: [row(2, 1, tankChaser)], options: { kite: { a: true }, maxTime: 80, recordReplay: false } });
    expect(capRes.status === 'ok' && capRes.summary.a.kite.capHit && capRes.summary.a.kite.retreated === 40).toBe(true);
    const dual = runSim2d({ a: [row(492, 5, arb)], b: [row(492, 5, arb)], options: { kite: { a: true, b: true }, recordReplay: false } });
    expect(dual.status === 'ok' && dual.summary.status === 'disengaged').toBe(true);

    // 5) Full 8-hook issue 2017 lifecycle (incl. dynamic spawnUnit dismount & onProjectileIntercept block/mitigate)
    const fired = new Set<string>();
    let blockedOnce = false;
    const hook: Sim2dHook = {
      id: 'all-8-hooks',
      onSpawn: () => fired.add('onSpawn'),
      onTick: () => fired.add('onTick'),
      onPreAttack: () => {
        fired.add('onPreAttack');
        return { flatBonusDamage: 2 };
      },
      onProjectileSpawn: (hCtx, atk, proj) => {
        fired.add('onProjectileSpawn');
        if (!proj.isSecondary && atk.side === 'a') {
          hCtx.spawnProjectile({ attackerId: atk.id, targetX: proj.landX, targetY: proj.landY, primaryTargetId: proj.primaryTargetId, flatDamage: 3, kind: SIM2D_PROJ_KIND.Secondary });
        }
      },
      onProjectileIntercept: () => {
        fired.add('onProjectileIntercept');
        if (!blockedOnce) {
          blockedOnce = true;
          return { action: 'block' };
        }
        return { action: 'mitigate', multiplier: 0.5 };
      },
      onHit: () => fired.add('onHit'),
      onDamaged: () => fired.add('onDamaged'),
      onDeath: (hCtx, victim) => {
        fired.add('onDeath');
        if (!victim.isDynamicSpawn && victim.side === 'b') {
          hCtx.spawnUnit({ side: 'b', rowIndex: 0, uid: victim.uid, fighter: makeSynth({ name: 'Dismount', hp: 20, attack: { 近战: 2 } }), x: victim.x, y: victim.y });
          hCtx.emitEffect({ kind: SIM2D_EFFECT_KIND.Dismount, x: victim.x, y: victim.y, radius: 0.4 });
        }
      },
    };
    const hk = runSim2d({ a: [row(492, 3, arb)], b: [row(359, 1, makeCivFighter(359, 'Bulgarians', 4))], options: { maxTime: 20 } }, { hooks: [hook] });
    expect(hk.status === 'ok').toBe(true);
    if (hk.status === 'ok') {
      expect(hk.summary.b.rows[0]!.spawned).toBe(1);
      expect(Array.from(fired).sort()).toEqual(['onDamaged', 'onDeath', 'onHit', 'onPreAttack', 'onProjectileIntercept', 'onProjectileSpawn', 'onSpawn', 'onTick']);
    }
  });
});

describe('sim2d AC-4: fallback eligibility matrix, batch summary & performance budget', () => {
  it('returns exact Sim2dFallbackReason for all 5 failure classes (incl. P2-4 checks)', () => {
    const pal = makeCivFighter(569, 'Franks', 4);
    expect(checkSim2dEligibility({ a: [row(569, SIM2D_MAX_PER_SIDE + 1, pal)], b: [row(569, 1, pal)] })?.reason).toBe('over-unit-cap');

    const petard = makeCivFighter(440, 'Franks', 3);
    expect(checkSim2dEligibility({ a: [row(440, 1, petard)], b: [row(569, 1, pal)] })?.reason).toBe('non-repeatable-attack');

    const monk = makeCivFighter(125, 'Franks', 3);
    expect(checkSim2dEligibility({ a: [row(125, 1, monk)], b: [row(569, 1, pal)] })?.reason).toBe('non-repeatable-attack');

    const zeroAtk = makeSynth({ attack: { 近战: 0 } });
    expect(checkSim2dEligibility({ a: [row(1, 1, zeroAtk)], b: [row(569, 1, pal)] })?.reason).toBe('non-repeatable-attack');

    const noColl: Fighter = { ...pal, contact: { ...pal.contact!, radiusX: undefined, radiusY: undefined } };
    expect(checkSim2dEligibility({ a: [row(569, 1, noColl)], b: [row(569, 1, pal)] })?.reason).toBe('missing-collision');

    const badDelay: Fighter = { ...pal, contact: { ...pal.contact!, attackDelaySeconds: -0.1 } };
    expect(checkSim2dEligibility({ a: [row(569, 1, badDelay)], b: [row(569, 1, pal)] })?.reason).toBe('invalid-stats');

    const badProjSpd: Fighter = { ...pal, contact: { ...pal.contact!, projectileSpeed: 0 } };
    expect(checkSim2dEligibility({ a: [row(569, 1, badProjSpd)], b: [row(569, 1, pal)] })?.reason).toBe('invalid-stats');

    const zeroSpd = makeSynth({ contact: { ...makeSynth().contact!, speed: 0 } });
    expect(checkSim2dEligibility({ a: [row(1, 1, zeroSpd)], b: [row(2, 1, zeroSpd)] })?.reason).toBe('zero-speed-unreachable');
    // Mixed: one zero-speed row + one moving row is eligible!
    expect(checkSim2dEligibility({ a: [row(1, 1, zeroSpd), row(2, 1, makeSynth())], b: [row(3, 1, zeroSpd)] })).toBeNull();
  });

  it('meets performance budgets (30v30 <= 120ms, 60v60 <= 300ms) and aggregates runSim2dBatch', () => {
    const pal = makeCivFighter(569, 'Franks', 4);
    const halb = makeCivFighter(359, 'Bulgarians', 4);

    // 1a primary gate & 14..20 monotonic sweep: 17 Franks Paladin vs 27 Bulgarians Halberdier
    const r1a = runSim2d({ a: [row(569, 17, pal)], b: [row(359, 27, halb)] });
    expect(r1a.status === 'ok' && r1a.summary.winner === 'a').toBe(true);
    if (r1a.status === 'ok') {
      expect(r1a.summary.a.total.alive).toBeGreaterThanOrEqual(3);
      expect(r1a.summary.a.total.alive).toBeLessThanOrEqual(11);
    }
    const sweepWins = [14, 15, 16, 17, 18, 20].map((n) => {
      const r = runSim2d({ a: [row(569, n, pal)], b: [row(359, 27, halb)], options: { recordReplay: false } });
      return r.status === 'ok' ? r.summary.winner : null;
    });
    expect(sweepWins).toEqual(['b', 'b', 'b', 'a', 'a', 'a']);

    // 5a-1 (onager takes 1 volley before clearing) & 5c-2 (scorpion minRange=2 vs paladins)
    const so = makeCivFighter(588, 'Bulgarians', 4, { ballistics: false });
    const scorp = makeCivFighter(542, 'Bulgarians', 4, { ballistics: true });
    const itArb = makeCivFighter(492, 'Italians', 4, { ballistics: true });
    const r5a1 = runSim2d({ a: [row(588, 3, so)], b: [row(492, 30, itArb)], options: { recordReplay: false } });
    expect(r5a1.status === 'ok' && r5a1.summary.winner === 'a' && r5a1.summary.a.total.hp < 210 && r5a1.summary.duration >= 3).toBe(true);
    const r5c2 = runSim2d({ a: [row(542, 8, scorp)], b: [row(569, 12, pal)], options: { recordReplay: false } });
    expect(r5c2.status === 'ok' && r5c2.summary.winner === 'b' && r5c2.summary.b.total.alive >= 11).toBe(true);

    // 30v30 budget <= 120ms
    const r30 = runSim2d({ a: [row(569, 30, pal)], b: [row(359, 30, halb)] });
    expect(r30.status === 'ok').toBe(true);
    if (r30.status === 'ok') expect(r30.summary.computeMs).toBeLessThanOrEqual(120);

    // 60v60 cap budget <= 300ms & replay <= 3.85 MB
    const r60 = runSim2d({ a: [row(569, 60, pal)], b: [row(359, 60, halb)] });
    expect(r60.status === 'ok').toBe(true);
    if (r60.status === 'ok') {
      expect(r60.summary.computeMs).toBeLessThanOrEqual(300);
      expect(replayByteSize(r60.replay!)).toBeLessThanOrEqual(3.85 * 1024 * 1024);
    }

    // Batch summary
    const input: Sim2dInput = { a: [row(569, 10, pal)], b: [row(359, 16, halb)] };
    const batch = runSim2dBatch({ a: input.a, b: input.b, runs: 5, baseSeed: SIM2D_DEFAULT_SEED });
    expect(batch.status === 'ok').toBe(true);
    if (batch.status === 'ok') {
      expect(batch.batch.deterministic).toBe(true);
      expect(batch.batch.requestedRuns).toBe(5);
      expect(batch.batch.runs).toBe(1);
      expect(batch.batch.samples).toHaveLength(1);
      expect(batch.batch.aWins + batch.batch.bWins + batch.batch.draws + batch.batch.incomplete).toBe(1);
      expect(batch.batch.aWinRate + batch.batch.bWinRate).toBeLessThanOrEqual(1);
    }
  });
});

describe('issue 2024: ranged volley focus-fire, close-range anti-self-hit & pass-through stray damage', () => {
  it('AC-1: fixes synchronized volley overkill, keeps mirror symmetry & saturation firing', () => {
    const [vikArb, briArb, ethArb] = ['Vikings', 'Britons', 'Ethiopians'].map((c) => makeCivFighter(492, c, 4, { techMode: 'full' }));
    const [briLbC, ethArbC] = [makeCivFighter(530, 'Britons', 4, { techMode: 'current' }), makeCivFighter(492, 'Ethiopians', 4, { techMode: 'current' })];
    for (const n of [42, 41, 39]) {
      const r = runNoRep([row(492, n, vikArb!)], [row(492, n, briArb!)]);
      expect(r.status === 'ok' && r.summary.winner === 'b').toBe(true);
    }
    expect(runBatchTelemetry([row(492, 42, vikArb!)], [row(492, 42, briArb!)], 10).bWinRate).toBeGreaterThanOrEqual(0.8);
    expect(runBatchTelemetry([row(492, 42, ethArb!)], [row(492, 42, briArb!)], 10).bWinRate).toBeGreaterThanOrEqual(0.5);
    const lb = runBatchTelemetry([row(530, 45, briLbC)], [row(492, 49, ethArbC)], 10);
    expect(lb.aWinRate >= 0.8 && lb.aEffHitRate >= 0.72).toBe(true);
    const mir = runNoRep([row(492, 30, briArb!)], [row(492, 30, briArb!)]);
    expect(mir.status === 'ok' && mir.summary.status === 'draw' && mir.summary.winner === 'draw').toBe(true);
    if (mir.status === 'ok') {
      const [ra, rb] = [mir.summary.a.rows[0]!, mir.summary.b.rows[0]!];
      expect(Math.abs(mir.summary.a.total.hp - mir.summary.b.total.hp)).toBeLessThan(1e-9);
      expect([ra.shotsFired, ra.shotsHit, ra.strayHits]).toEqual([rb.shotsFired, rb.shotsHit, rb.strayHits]);
    }
    const [sw1, sw2] = [runNoRep([row(492, 42, vikArb!)], [row(492, 42, briArb!)]), runNoRep([row(492, 42, briArb!)], [row(492, 42, vikArb!)])];
    expect(sw1.status === 'ok' && sw2.status === 'ok').toBe(true);
    if (sw1.status === 'ok' && sw2.status === 'ok') {
      expect(Math.max(Math.abs(sw1.summary.duration - sw2.summary.duration), Math.abs(sw1.summary.b.total.hp - sw2.summary.a.total.hp))).toBeLessThan(1e-9);
      expect(sw1.summary.b.rows[0]!.shotsFired).toBe(sw2.summary.a.rows[0]!.shotsFired);
    }
    const sat = runNoRep([row(492, 42, briArb!)], [row(569, 1, makeCivFighter(569, 'Franks', 4))]);
    expect(sat.status === 'ok' && sat.summary.winner === 'a' && sat.summary.a.rows[0]!.shotsFired >= 42).toBe(true);
  }, 60_000);

  it('AC-2 & AC-3: guards close-range anti-self-hit, dense stray hits & pass-through stray ratio', () => {
    const arambai = makeCivFighter(1126, 'Burmese', 3, { techMode: 'current' });
    const conq = makeCivFighter(771, 'Spanish', 3, { techMode: 'current' });
    const knight = makeCivFighter(38, 'Franks', 3, { techMode: 'current' });
    const bAram = runBatchTelemetry([row(1126, 1, arambai)], [row(38, 1, knight)], 20);
    expect([bAram.aStray, bAram.bWins, bAram.aEffHitRate >= 0.12 && bAram.aEffHitRate <= 0.28]).toEqual([0, 20, true]);
    const bConq = runBatchTelemetry([row(771, 1, conq)], [row(38, 1, knight)], 20);
    expect([bConq.aStray, bConq.bWins >= 18, bConq.aEffHitRate >= 0.55 && bConq.aEffHitRate <= 0.75]).toEqual([0, true, true]);
    const grp = runNoRep([row(1126, 30, arambai)], [row(24, 30, makeCivFighter(24, 'Vietnamese', 3, { techMode: 'current' }))]);
    expect(grp.status === 'ok' && grp.summary.a.rows[0]!.strayHits / grp.summary.a.rows[0]!.shotsFired >= 0.2 && grp.summary.a.rows[0]!.shotsHit / grp.summary.a.rows[0]!.shotsFired >= 0.38).toBe(true);
    // AC-3 synthetic: 1v1 miss -> 0 hit; dense miss -> base*0.15 (floor 1) & strayHits===shotsHit; accurate -> 20 / 3 & strayHits===0
    const solo = runPassThroughSpy(0, 0, 1, 6);
    expect([solo.rowA.shotsFired >= 4, solo.rowA.shotsHit, solo.rowA.strayHits, solo.bHp]).toEqual([true, 0, 0, 500]);
    const mNorm = runPassThroughSpy(0, 0, 12, 8);
    expect(mNorm.hits.length >= 2 && mNorm.hits.every((h) => h.isStray && Math.abs(h.damage - 3) < 1e-9)).toBe(true);
    expect(mNorm.rowA.strayHits === mNorm.rowA.shotsHit && mNorm.rowA.shotsHit <= mNorm.rowA.shotsFired).toBe(true);
    const mFloor = runPassThroughSpy(0, 18, 12, 8);
    expect(mFloor.hits.length >= 1 && mFloor.hits.every((h) => h.isStray && h.damage === 1)).toBe(true);
    const accPt = runPassThroughSpy(1, 0, 12, 8);
    expect(accPt.rowA.strayHits === 0 && accPt.hits.some((h) => !h.isStray && !h.isPassThrough && h.damage === 20) && accPt.hits.some((h) => !h.isStray && h.isPassThrough && Math.abs(h.damage - 3) < 1e-9)).toBe(true);
    // AC-3 real DE 188329 pass-through: Italian 902 Pirotechnia, Mapuche 1379 Malon (Skirm/Bolas) vs 100% Heavy Scorpion
    const [itHc, briArb] = [makeCivFighter(5, 'Italians', 4, { techMode: 'full' }), makeCivFighter(492, 'Britons', 4, { techMode: 'full' })];
    const [rIt, rMapS, rMapB, rScorp] = [
      runNoRep([row(5, 39, itHc)], [row(6, 50, makeCivFighter(6, 'Spanish', 4, { techMode: 'full' }))]),
      runNoRep([row(6, 30, makeCivFighter(6, 'Mapuche', 4, { techMode: 'full' }))], [row(492, 30, briArb)]),
      runNoRep([row(2569, 20, makeCivFighter(2569, 'Mapuche', 4, { techMode: 'full' }))], [row(492, 20, briArb)]),
      runNoRep([row(542, 8, makeCivFighter(542, 'Bulgarians', 4, { techMode: 'full' }))], [row(492, 30, briArb)]),
    ];
    expect([rIt, rMapS, rMapB].every((r) => r.status === 'ok' && r.summary.a.rows[0]!.strayHits > 0)).toBe(true);
    expect(rScorp.status === 'ok' && rScorp.summary.a.rows[0]!.strayHits === 0).toBe(true);
    expect(runBatchTelemetry([row(5, 1, itHc)], [row(569, 1, makeCivFighter(569, 'Franks', 4))], 20).aStray).toBe(0);
  });
});

describe('sim2d effective damage accounting', () => {
  it('clamps same-tick overkill without skipping hit or damaged hooks and excludes allied damage', () => {
    const { statsA, hits, damaged, deaths, victim, ally, pending } = runPhase4OverkillProbe();
    expect([statsA[0]!.damageDealt, deaths, victim.alive, victim.hp, ally.hp, pending.length]).toEqual([30, 1, false, 0, 15, 0]);
    expect([hits.map((h) => h.damage), hits.map((h) => h.appliedDamage), damaged]).toEqual([[20, 20, 20, 5], [20, 10, 0, 5], [20, 20, 20, 5]]);
  });
});

describe('issue 2036: melee zero windup catalog & windup-cancel state machine invariants', () => {
  it('zeroes runtime attackDelay across all 143 top-level & 6 subform melee units while preserving all ranged delays', () => {
    const c = runWindupCatalogCensus();
    expect([c.topMelee, c.topMeleeNonZero, c.formMelee, c.formMeleeNonZero]).toEqual([143, 0, 6, 0]);
    expect([c.topRanged, c.topRangedMismatch, c.formRanged, c.formRangedMismatch]).toEqual([105, 0, 1, 0]);
    // Key rng=1 melee, marine melee & Bulgarian dismount subforms must be strictly 0
    for (const key of ['879', '881', '1370', '1372', '2626', '2627', '2628', '1225->1252', '1227->1253', '1254->1252', '1255->1253']) {
      expect(c.delayByKey.get(key), key).toMatchObject({ ranged: false, runtimeDelay: 0 });
    }
    // Key ranged & melee-damage ranged units + ranged subform must preserve exact .dat attackDelaySeconds
    for (const key of ['1155', '829', '1015', '281', '531', '282', '556', '1741', '1743', '2708', '2709', '1962->1980']) {
      const entry = c.delayByKey.get(key);
      expect(entry && entry.ranged && entry.runtimeDelay > 0 && Math.abs(entry.runtimeDelay - entry.expected) < 1e-12, key).toBe(true);
    }
    // duelFighter raw fields remain untouched (firstHitDelay === 0, attackDelaySeconds ≈ 0.671667)
    const pal = makeCivFighter(569, 'Franks', 4);
    expect(pal.contact?.firstHitDelay).toBe(0);
    expect(pal.contact?.attackDelaySeconds).toBeCloseTo(0.671667, 5);
  });

  it('enforces windup cancel state machine invariants without ROF swallow, cycle drift, sub-tick steal or false retreat/regen', () => {
    const p = runWindupCancelStateMachineProbes();
    // Phase 1 target death cancel does not swallow 2.5s ROF (fires right after retarget + 0.8s windup)
    expect(p.phase1.firstFireAt).toBeGreaterThan(1.1);
    expect(p.phase1.firstFireAt).toBeLessThan(2.5);
    expect(p.phase1.hasAttackedAfterCancel).toBe(false);
    // Phase 2 direct cancel resets windup fields, sets -Infinity and restores Idle / Attacking state
    expect(p.phase2Dead).toEqual({ windupStartAt: null, windupEndAt: null, windupTargetId: -1, nextAttackStartAt: Number.NEGATIVE_INFINITY, hasAttackedBefore: false, state: SIM2D_UNIT_STATE.Idle, projCount: 0 });
    expect(p.phase2OutOfRange).toEqual({ windupStartAt: null, windupEndAt: null, windupTargetId: -1, nextAttackStartAt: Number.NEGATIVE_INFINITY, hasAttackedBefore: false, state: SIM2D_UNIT_STATE.Idle, projCount: 0 });
    expect(p.phase2Flash.state).toBe(SIM2D_UNIT_STATE.Attacking);
    // Normal firing cadence strictly equals rof across non-integer dt, delay === rof, delay > rof clamp & delay === 0
    expect(p.cycles.nonInt.count).toBeGreaterThanOrEqual(11);
    expect(Math.abs(p.cycles.nonInt.mean - 2.03)).toBeLessThan(0.01);
    expect(p.cycles.equalDelay.count).toBeGreaterThanOrEqual(20);
    expect(Math.abs(p.cycles.equalDelay.mean - 1.0)).toBeLessThan(1e-6);
    expect(p.cycles.clampedDelay.count).toBeGreaterThanOrEqual(20);
    expect(Math.abs(p.cycles.clampedDelay.mean - 1.0)).toBeLessThan(1e-6);
    expect(p.cycles.zeroDelay.count).toBeGreaterThanOrEqual(12);
    expect(Math.abs(p.cycles.zeroDelay.mean - 1.93)).toBeLessThan(0.01);
    // Already-attacked unit canceled at t+dt restarts at full 0.80s windup without sub-tick steal
    expect(p.noSteal.windupStartAt).toBeCloseTo(3.05, 9);
    expect(p.noSteal.windupEndAt).toBeCloseTo(3.85, 9);
    // First cancel triggers neither cooldown retreat nor combat regen before first actual release
    expect(p.firstCancel.firstFireSideEffectAt).toBeGreaterThan(0);
    expect(p.firstCancel.kitedBeforeFirstFire).toBe(false);
    expect(p.firstCancel.hpBeforeFirstFire).toBe(60);
  });
});
