/**
 * issue 2015：2D 物理战斗引擎全量验收单测（覆盖 AC-1/AC-2/AC-3/AC-4/AC-6 与 P1-1/P1-2/P1-3/P1-4/P1-5/P2-4）。
 */
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { BALLISTICS_TECH_ID, isBallisticsActiveForUnit } from '../../src/domain/ballistics';
import { fighterFrom, type Fighter } from '../../src/domain/duelFighter';
import { resolveMeleeTrample } from '../../src/domain/meleeTrample';
import { resolvePassThrough, resolveRangedSplash } from '../../src/domain/rangedAoe';
import { runPhase4CommitDamage, type CombatContext } from '../../src/domain/sim2d/combat';
import { createRuntimeUnit } from '../../src/domain/sim2d/formation';
import { SpatialGrid } from '../../src/domain/sim2d/spatialGrid';
import {
  checkSim2dEligibility,
  runSim2d,
  runSim2dBatch,
  SIM2D_DEFAULT_SEED,
  SIM2D_EFFECT_KIND,
  SIM2D_MAX_PER_SIDE,
  SIM2D_PROJ_KIND,
  type Sim2dHitInfo,
  type Sim2dHook,
  type Sim2dHookContext,
  type Sim2dInput,
  type Sim2dRowInput,
} from '../../src/domain/sim2d';
import { allNumeric, presetUpTo, simTechs, simulate } from '../../src/domain/simulator';
import { projectSubformUnit } from '../../src/domain/unitForm';
import { ctx } from './helpers';

interface BuildFighterOpts {
  techMode?: 'none' | 'current' | 'full' | number[];
  ballistics?: boolean;
  projectileGuidance?: boolean;
  excludeTechIds?: readonly number[];
}

function makeCivFighter(uid: number, civ: string, age: number, opts: BuildFighterOpts = {}): Fighter {
  const u = CORE.unitById[uid]!;
  const av = simTechs(ctx, u, civ);
  const mode = opts.techMode ?? 'current';
  const sel =
    mode === 'none'
      ? new Set<number>()
      : mode === 'full'
        ? allNumeric(av)
        : mode === 'current'
          ? presetUpTo(av, age, civ)
          : new Set(mode);
  if (opts.excludeTechIds) for (const id of opts.excludeTechIds) sel.delete(id);
  const stats = simulate(ctx, u, civ, age, sel, new Set());
  const selTechs = av.filter((x) => sel.has(x.t.id)).map((x) => x.t);
  const ballistics = opts.ballistics ?? isBallisticsActiveForUnit(uid, sel);
  const f = fighterFrom(u, stats, { ballistics, projectileGuidance: opts.projectileGuidance ?? false });
  const trample = resolveMeleeTrample(u, civ, age, selTechs);
  if (trample) f.trample = { radius: trample.radius, damage: trample.damage };
  const splash = resolveRangedSplash(u, civ, age, selTechs, stats.rof);
  if (splash) f.rangedSplash = { radius: splash.radius, damage: splash.damage };
  const pt = resolvePassThrough(u, civ, selTechs, stats.rof);
  if (pt) f.passThrough = { ratio: pt.ratio };
  return f;
}

function row(uid: number, count: number, fighter: Fighter): Sim2dRowInput {
  return { uid, count, fighter, pic: CORE.unitById[uid]?.pic };
}

function makeSynth(overrides: Partial<Fighter> = {}): Fighter {
  return {
    name: 'Synth',
    hp: 100,
    attack: { 近战: 10 },
    armor: { 近战: 0, 穿刺: 0 },
    rof: 2,
    acc: 1,
    ranged: false,
    rng: 0,
    cost: { Food: 50 },
    contact: {
      radiusX: 0.2,
      radiusY: 0.2,
      outlineRadiusX: 0.2,
      outlineRadiusY: 0.2,
      speed: 1.0,
      minRange: 0,
      firstHitDelay: 0,
      attackDelaySeconds: 0,
      repeatableAttack: true,
    },
    ...overrides,
  };
}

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
      expect(effSurvivors).toBeGreaterThanOrEqual(13.5);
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
    const r6a = runSim2d({ a: [row(569, 1, pal)], b: [row(359, 1, halb)], options: { recordReplay: false } });
    expect(r6a.status === 'ok' && r6a.summary.winner === 'a' && Math.round(r6a.summary.a.total.hp) === 81).toBe(true);

    const spKnt = makeCivFighter(38, 'Spanish', 3);
    const spPike = makeCivFighter(358, 'Spanish', 3);
    const r6b = runSim2d({ a: [row(38, 1, spKnt)], b: [row(358, 1, spPike)], options: { recordReplay: false } });
    expect(r6b.status === 'ok' && r6b.summary.winner === 'a' && Math.round(r6b.summary.a.total.hp) === 24).toBe(true);

    const spChamp = makeCivFighter(567, 'Spanish', 4);
    const r6cGen = runSim2d({ a: [row(569, 1, pal)], b: [row(567, 1, spChamp)], options: { recordReplay: false } });
    expect(r6cGen.status === 'ok' && r6cGen.summary.winner === 'a' && Math.round(r6cGen.summary.a.total.hp) === 127).toBe(true);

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

    // Mid-windup death produces zero ghost melee damage
    const slowWindup = makeSynth({
      name: 'Slow',
      hp: 10,
      attack: { 近战: 50 },
      rof: 2,
      contact: { radiusX: 0.2, radiusY: 0.2, outlineRadiusX: 0.2, outlineRadiusY: 0.2, speed: 1, minRange: 0, firstHitDelay: 0, attackDelaySeconds: 0.8, repeatableAttack: true },
    });
    const instant = makeSynth({ name: 'Fast', hp: 100, attack: { 近战: 20 }, rof: 2 });
    const ghost = runSim2d({ a: [row(1, 1, slowWindup)], b: [row(2, 1, instant)], options: { recordReplay: false } });
    expect(ghost.status === 'ok' && ghost.summary.winner === 'b' && ghost.summary.b.total.hp === 100).toBe(true);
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
      expect(r2cNoTr.summary.a.rows[0]!.strayHits).toBeGreaterThan(100);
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
      expect(r1a.summary.a.total.alive).toBeGreaterThanOrEqual(4);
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
      const rep = r60.replay!;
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

    // Batch summary
    const input: Sim2dInput = { a: [row(569, 10, pal)], b: [row(359, 16, halb)] };
    const batch = runSim2dBatch({ a: input.a, b: input.b, runs: 5, baseSeed: SIM2D_DEFAULT_SEED });
    expect(batch.status === 'ok').toBe(true);
    if (batch.status === 'ok') {
      expect(batch.batch.runs).toBe(5);
      expect(batch.batch.samples).toHaveLength(5);
      expect(batch.batch.aWinRate + batch.batch.bWinRate).toBeLessThanOrEqual(1);
    }
  });
});


describe('sim2d effective damage accounting', () => {
  it('clamps same-tick overkill without skipping hit or damaged hooks and excludes allied damage', () => {
    const unit = (id: number, side: 'a' | 'b', slotInRow: number, uid: number, fighter: Fighter, x: number, y: number) =>
      createRuntimeUnit({ id, side, rowIndex: 0, slotInRow, uid, fighter, x, y, facing: side === 'a' ? 0 : Math.PI, battleSeed: 1, isDynamicSpawn: false });
    const attacker = unit(0, 'a', 0, 1, makeSynth({ name: 'Attacker' }), -1, 0);
    const victim = unit(1, 'b', 0, 2, makeSynth({ name: 'Victim', hp: 30 }), 1, 0);
    const ally = unit(2, 'a', 1, 3, makeSynth({ name: 'Ally', hp: 20 }), -1, 1);
    const units = [attacker, victim, ally];
    const statsA = [{ damageDealt: 0, shotsFired: 0, shotsHit: 0, strayHits: 0 }];
    const statsB = [{ damageDealt: 0, shotsFired: 0, shotsHit: 0, strayHits: 0 }];
    const hits: Sim2dHitInfo[] = [];
    const damaged: number[] = [];
    let deaths = 0;
    const hook: Sim2dHook = {
      id: 'effective-damage-probe',
      onHit: (_ctx, _attacker, _target, hit) => hits.push(hit),
      onDamaged: (_ctx, _victim, _attacker, damage) => damaged.push(damage),
      onDeath: () => deaths++,
    };
    const hookCtx: Sim2dHookContext = {
      time: 0,
      dt: 0.05,
      units,
      spawnUnit: () => null,
      spawnProjectile: () => undefined,
      emitEffect: () => undefined,
    };
    const damage = (victimId: number, amount: number, isSplash = false) => ({
      attackerId: 0,
      attackerSide: 'a' as const,
      attackerRowIndex: 0,
      victimId,
      damage: amount,
      isStray: false,
      isSplash,
      isPassThrough: false,
      isMelee: true,
    });
    const pending = [damage(1, 20), damage(1, 20), damage(1, 20), damage(2, 5, true)];
    const combatCtx: CombatContext = {
      units,
      projectiles: [],
      pending,
      grid: new SpatialGrid(1.5, 8),
      neighbors: [],
      statsA,
      statsB,
      hooks: [hook],
      hookCtx,
      friendlyFireOnAllies: true,
      maxOutlineR: 0.2,
      maxCombatR: 0.2,
      time: 0,
      dt: 0.05,
      nextProjId: () => 1,
      emitEffect: () => undefined,
      onFirstFire: () => undefined,
      onMeleeContact: () => undefined,
      onRowDepleted: () => undefined,
      onDamageOccurred: () => undefined,
    };

    runPhase4CommitDamage(combatCtx);

    expect(statsA[0]!.damageDealt).toBe(30);
    expect(hits.map((hit) => hit.damage)).toEqual([20, 20, 20, 5]);
    expect(hits.map((hit) => hit.appliedDamage)).toEqual([20, 10, 0, 5]);
    expect(damaged).toEqual([20, 20, 20, 5]);
    expect(deaths).toBe(1);
    expect(victim.alive).toBe(false);
    expect(victim.hp).toBe(0);
    expect(ally.hp).toBe(15);
    expect(pending).toHaveLength(0);
  });
});
