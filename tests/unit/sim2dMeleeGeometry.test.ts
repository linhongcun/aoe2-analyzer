/**
 * issue 2023：2D 引擎近战几何三项校准（凸悬挑 combatRadius、近战践踏半径、列阵最小宽度）
 * 与 minRange === 0 贴身守卫、AC-1 核心正例、AC-2 防回归底线专题单测。
 */
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { isBallisticsActiveForUnit } from '../../src/domain/ballistics';
import { fighterFrom, type Fighter } from '../../src/domain/duelFighter';
import { resolveMeleeTrample } from '../../src/domain/meleeTrample';
import { resolvePassThrough, resolveRangedSplash } from '../../src/domain/rangedAoe';
import {
  runSim2d,
  runSim2dBatch,
  SIM2D_DEFAULT_SEED,
  SIM2D_PHYSICS,
  SIM2D_TICK_DT,
  type Sim2dHook,
  type Sim2dOutcome,
  type Sim2dRowInput,
} from '../../src/domain/sim2d';
import { computeCombatRadius, effectiveCombatRadius } from '../../src/domain/sim2d/eligibility';
import { buildFormations, createRuntimeUnit } from '../../src/domain/sim2d/formation';
import { SpatialGrid } from '../../src/domain/sim2d/spatialGrid';
import {
  combatEdgeDistance,
  createSteeringScratch,
  edgeDistance,
  isAboveMinRange,
  runPhase1Steering,
  type KiteSideState,
} from '../../src/domain/sim2d/steering';
import { presetUpTo, simTechs, simulate } from '../../src/domain/simulator';
import { projectSubformUnit } from '../../src/domain/unitForm';
import { ctx } from './helpers';
import { runIssue2036MeleeRangedScenarios } from './sim2dWindupProbes';

interface FighterOpts {
  techMode?: 'none' | 'current' | 'full' | number[];
  ballistics?: boolean;
  excludeTechIds?: readonly number[];
  stripTrample?: boolean;
}

function makeFighter(uid: number, civ: string, age = 4, opts: FighterOpts = {}): Fighter {
  const u = CORE.unitById[uid]!;
  const av = simTechs(ctx, u, civ);
  const mode = opts.techMode ?? 'full';
  const sel =
    mode === 'none' ? new Set<number>() : mode === 'full' ? new Set(av.map((x) => x.t.id)) : mode === 'current' ? presetUpTo(av, age, civ) : new Set(mode);
  if (opts.excludeTechIds) for (const id of opts.excludeTechIds) sel.delete(id);
  const stats = simulate(ctx, u, civ, age, sel, new Set());
  const selTechs = av.filter((x) => sel.has(x.t.id)).map((x) => x.t);
  const ballistics = opts.ballistics ?? isBallisticsActiveForUnit(uid, sel);
  const f = fighterFrom(u, stats, { ballistics, projectileGuidance: false });
  if (!opts.stripTrample) {
    const trample = resolveMeleeTrample(u, civ, age, selTechs);
    if (trample) f.trample = { radius: trample.radius, damage: trample.damage };
  }
  const splash = resolveRangedSplash(u, civ, age, selTechs, stats.rof);
  if (splash) f.rangedSplash = { radius: splash.radius, damage: splash.damage };
  const pt = resolvePassThrough(u, civ, selTechs, stats.rof);
  if (pt) f.passThrough = { ratio: pt.ratio };
  return f;
}

function row(uid: number, count: number, fighter: Fighter): Sim2dRowInput {
  return { uid, count, fighter, pic: CORE.unitById[uid]?.pic };
}

function expectOk(res: Sim2dOutcome) {
  expect(res.status).toBe('ok');
  if (res.status !== 'ok') throw new Error(res.message);
  return res;
}

function formationWidth(units: readonly { side: 'a' | 'b'; y: number }[], side: 'a' | 'b'): number {
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const u of units) {
    if (u.side !== side) continue;
    if (u.y < minY) minY = u.y;
    if (u.y > maxY) maxY = u.y;
  }
  return maxY - minY;
}

describe('sim2d issue 2023: combatRadius formula, DE 188329 248-unit census & minRange guard', () => {
  it('computes convex overhang combatRadius accurately across representative & edge values', () => {
    expect(computeCombatRadius(0.2, 0.2)).toBeCloseTo(0.2, 9);
    expect(computeCombatRadius(0.15, 0.2)).toBeCloseTo(0.15 + (0.05 * 0.05) / 0.6, 9);
    expect(computeCombatRadius(0.25, 0.4)).toBeCloseTo(0.2875, 9);
    expect(computeCombatRadius(0.25, 0.5)).toBeCloseTo(0.25 + (0.25 * 0.25) / 0.6, 9);
    expect(computeCombatRadius(0.25, 0.6)).toBeCloseTo(0.25 + (0.35 * 0.35) / 0.6, 9);
    expect(computeCombatRadius(0.45, 0.8)).toBeCloseTo(0.45 + (0.35 * 0.35) / 0.6, 9);
    // Saturation when overhang >= 0.60
    expect(computeCombatRadius(0.2, 1.0)).toBeCloseTo(1.0, 9);
    // Degenerate o <= c and IEEE-754 float32 residual
    expect(computeCombatRadius(0.4, 0.25)).toBe(0.4);
    expect(computeCombatRadius(0.20000000298023224, 0.2)).toBe(0.20000000298023224);

    const pal = makeFighter(569, 'Franks', 4);
    expect(effectiveCombatRadius(pal)).toBeCloseTo(0.2875, 9);

    // minRange === 0 guard prevents point-blank ranged deadlock at negative outline edgeDistance
    expect(isAboveMinRange(0, -0.15)).toBe(true);
    expect(isAboveMinRange(0, -1e-3)).toBe(true);
    expect(isAboveMinRange(2, 1.5)).toBe(false);
    expect(isAboveMinRange(2, 2.0)).toBe(true);
  });

  it('satisfies combatR >= rColl && combatR <= Math.max(rColl, rOut) across all 248 base units & subforms', () => {
    expect(CORE.units.length).toBeGreaterThanOrEqual(248);
    let checked = 0;
    for (const base of CORE.units) {
      const entities = base.form ? [base, projectSubformUnit(base, base.form)] : [base];
      for (const u of entities) {
        const rx = u.collisionRadiusX;
        const ry = u.collisionRadiusY;
        if (typeof rx !== 'number' || typeof ry !== 'number' || !(rx > 0 && ry > 0)) continue;
        const rColl = Math.sqrt(rx * ry);
        const ox = u.outlineRadiusX;
        const oy = u.outlineRadiusY;
        const rOut = typeof ox === 'number' && typeof oy === 'number' && ox > 0 && oy > 0 ? Math.sqrt(ox * oy) : rColl;
        const combatR = computeCombatRadius(rColl, rOut);
        expect(Number.isFinite(combatR), `uid=${u.id}`).toBe(true);
        expect(combatR, `uid=${u.id} >= rColl`).toBeGreaterThanOrEqual(rColl);
        expect(combatR, `uid=${u.id} <= max(rColl, rOut)`).toBeLessThanOrEqual(Math.max(rColl, rOut));
        checked++;
      }
    }
    expect(checked).toBeGreaterThanOrEqual(248);
  });
});

describe('sim2d issue 2023: buildFormations width, mirror symmetry & mixed ordering', () => {
  it('enforces wider infantry frontlines, exact A/B mirror symmetry, 1v1 gap & mixed front/back order', () => {
    const champ = makeFighter(567, 'Aztecs', 4);
    const pike = makeFighter(358, 'Poles', 4);
    const halb = makeFighter(359, 'Japanese', 4);
    const pal = makeFighter(569, 'Franks', 4);
    const we = makeFighter(558, 'Persians', 4);

    const w42Champ = formationWidth(buildFormations([row(567, 42, champ)], [row(569, 22, pal)], SIM2D_DEFAULT_SEED).units, 'a');
    const w22Pal = formationWidth(buildFormations([row(567, 42, champ)], [row(569, 22, pal)], SIM2D_DEFAULT_SEED).units, 'b');
    const w50Pike = formationWidth(buildFormations([row(358, 50, pike)], [row(569, 22, pal)], SIM2D_DEFAULT_SEED).units, 'a');
    const f60v13 = buildFormations([row(359, 60, halb)], [row(558, 13, we)], SIM2D_DEFAULT_SEED);
    const w60Halb = formationWidth(f60v13.units, 'a');
    const w13We = formationWidth(f60v13.units, 'b');
    const w30Pal = formationWidth(buildFormations([row(569, 30, pal)], [row(567, 60, champ)], SIM2D_DEFAULT_SEED).units, 'a');

    expect(w42Champ).toBeCloseTo(6.44, 6);
    expect(w22Pal).toBeCloseTo(5.52, 6);
    expect(w50Pike).toBeCloseTo(7.245, 6);
    expect(w60Halb).toBeCloseTo(8.05, 6);
    expect(w13We).toBeCloseTo(5.52, 6);
    expect(w30Pal).toBeCloseTo(6.44, 6);
    expect(w42Champ).toBeGreaterThan(w22Pal);
    expect(w50Pike).toBeGreaterThan(w22Pal);
    expect(w60Halb).toBeGreaterThan(w13We);
    expect(w60Halb).toBeGreaterThan(w30Pal);

    // 1v1 width === 0 and exact front edge gap = 1 + maxRng
    const arb = makeFighter(492, 'Italians', 4);
    const f1v1 = buildFormations([row(569, 1, pal)], [row(492, 1, arb)], SIM2D_DEFAULT_SEED);
    expect(f1v1.initialGap).toBe(1 + arb.rng);
    expect(formationWidth(f1v1.units, 'a')).toBe(0);
    expect(edgeDistance(f1v1.units[0]!, f1v1.units[1]!)).toBeCloseTo(1 + arb.rng, 9);
    expect(combatEdgeDistance(f1v1.units[0]!, f1v1.units[1]!)).toBeGreaterThan(edgeDistance(f1v1.units[0]!, f1v1.units[1]!));

    // Strict A <-> B (x, y) <-> (-x, y) mirror symmetry < 1e-9
    const sym = buildFormations([row(359, 60, halb)], [row(359, 60, halb)], SIM2D_DEFAULT_SEED);
    for (let i = 0; i < 60; i++) {
      const ua = sym.units[i]!;
      const ub = sym.units[60 + i]!;
      expect(Math.abs(ua.x + ub.x)).toBeLessThan(1e-9);
      expect(Math.abs(ua.y - ub.y)).toBeLessThan(1e-9);
    }

    // Mixed melee front / ranged back & zero initial pairwise overlap
    const knt = makeFighter(38, 'Magyars', 3);
    const xbow = makeFighter(24, 'Magyars', 3);
    const mix = buildFormations([row(38, 10, knt), row(24, 20, xbow)], [row(38, 20, knt)], SIM2D_DEFAULT_SEED);
    const aMelee = mix.units.filter((u) => u.side === 'a' && !u.fighter.ranged);
    const aRanged = mix.units.filter((u) => u.side === 'a' && u.fighter.ranged);
    expect(Math.min(...aMelee.map((u) => u.x))).toBeGreaterThan(Math.max(...aRanged.map((u) => u.x)));
    for (let i = 0; i < mix.units.length; i++) {
      for (let j = i + 1; j < mix.units.length; j++) {
        expect(combatEdgeDistance(mix.units[i]!, mix.units[j]!)).toBeGreaterThan(0);
      }
    }
  });
});

describe('sim2d issue 2023: AC-1 core melee geometry fixes & 10-run batch', () => {
  it('reverses War Elephant vs Halberdier (13v60, 10v40, 11v52), Paladin vs Steppe Lancer & Champion, and infantry vs Paladin', () => {
    const we = makeFighter(558, 'Persians', 4);
    const jpHalb = makeFighter(359, 'Japanese', 4);
    const pal = makeFighter(569, 'Franks', 4);
    const sl = makeFighter(1372, 'Mongols', 4);
    const jpChamp = makeFighter(567, 'Japanese', 4);
    const plPike = makeFighter(358, 'Poles', 4);
    const azChamp = makeFighter(567, 'Aztecs', 4);
    const jpSam = makeFighter(560, 'Japanese', 4);

    // AC-1.1 War Elephant vs Japanese Halberdier
    const r13v60 = expectOk(runSim2d({ a: [row(558, 13, we)], b: [row(359, 60, jpHalb)], options: { recordReplay: false } }));
    expect(r13v60.summary.winner).toBe('b');
    expect(r13v60.summary.b.total.alive).toBeGreaterThanOrEqual(10);

    const r10v40 = expectOk(runSim2d({ a: [row(558, 10, we)], b: [row(359, 40, jpHalb)], options: { recordReplay: false } }));
    expect(r10v40.summary.winner).toBe('b');

    const r11v52 = expectOk(runSim2d({ a: [row(558, 11, we)], b: [row(359, 52, jpHalb)], options: { recordReplay: false } }));
    expect(r11v52.summary.winner).toBe('b');

    // AC-1.2 Paladin vs Steppe Lancer & Japanese Champion (issue 2037 校准为 25v37，保持低于 1:1.615 纯面板兰彻斯特均势比)
    const r25v37 = expectOk(runSim2d({ a: [row(569, 25, pal)], b: [row(1372, 37, sl)], options: { recordReplay: false } }));
    expect(r25v37.summary.winner).toBe('b');

    const r30v60 = expectOk(runSim2d({ a: [row(569, 30, pal)], b: [row(567, 60, jpChamp)], options: { recordReplay: false } }));
    expect(r30v60.summary.winner).toBe('b');
    expect(r30v60.summary.b.total.alive).toBeGreaterThanOrEqual(15);

    // AC-1.3 High-count infantry vs 22 Frankish Paladins
    const r50v22 = expectOk(runSim2d({ a: [row(358, 50, plPike)], b: [row(569, 22, pal)], options: { recordReplay: false } }));
    expect(r50v22.summary.winner).toBe('a');

    const r42v22 = expectOk(runSim2d({ a: [row(567, 42, azChamp)], b: [row(569, 22, pal)], options: { recordReplay: false } }));
    expect(r42v22.summary.winner).toBe('a');

    const r40v22 = expectOk(runSim2d({ a: [row(560, 40, jpSam)], b: [row(569, 22, pal)], options: { recordReplay: false } }));
    expect(r40v22.summary.winner).toBe('a');
  });

  it('calibrates Cataphract & Varangian trample vs Paladin and validates 10-run batches', () => {
    const pal = makeFighter(569, 'Franks', 4);
    const cata = makeFighter(553, 'Byzantines', 4);
    const varang = makeFighter(283, 'Varangians', 4);
    const varangNoUt = makeFighter(283, 'Varangians', 4, { excludeTechIds: [1473] });
    expect(cata.trample).toBeDefined();
    expect(varang.trample).toBeDefined();
    expect(varangNoUt.trample).toBeUndefined();

    // AC-1.4 Cataphract (Logistica 61) vs Paladin -> Paladin wins cleanly
    const rCata = expectOk(runSim2d({ a: [row(553, 20, cata)], b: [row(569, 22, pal)], options: { recordReplay: false } }));
    expect(rCata.summary.winner).toBe('b');
    expect(rCata.summary.b.total.alive).toBeGreaterThanOrEqual(10);

    // AC-1.4 Varangian Cavalier (Vendel Legacy 1473) vs Paladin: eliminates 1056 HP stomp while keeping real trample advantage
    const rVar = expectOk(runSim2d({ a: [row(283, 22, varang)], b: [row(569, 22, pal)], options: { recordReplay: false } }));
    const rVarOff = expectOk(runSim2d({ a: [row(283, 22, varangNoUt)], b: [row(569, 22, pal)], options: { recordReplay: false } }));
    expect(rVar.summary.a.total.hp).toBeLessThan(600);
    expect(rVarOff.summary.winner).toBe('b');
    expect(rVar.summary.a.total.hp - rVar.summary.b.total.hp).toBeGreaterThan(rVarOff.summary.a.total.hp - rVarOff.summary.b.total.hp);

    // 10-run batch stability on 13v60 War Elephant vs Halberdier & 15v60 War Wagon vs Karambit
    const we = makeFighter(558, 'Persians', 4);
    const jpHalb = makeFighter(359, 'Japanese', 4);
    const bWe = runSim2dBatch({ a: [row(558, 13, we)], b: [row(359, 60, jpHalb)], runs: 10, baseSeed: SIM2D_DEFAULT_SEED });
    expect(bWe.status).toBe('ok');
    if (bWe.status === 'ok') {
      expect(bWe.batch.aWins).toBe(0);
      expect(bWe.batch.bWins).toBe(1);
      expect(bWe.batch.runs).toBe(1);
      expect(bWe.batch.requestedRuns).toBe(10);
      expect(bWe.batch.deterministic).toBe(true);
    }

    const ww = makeFighter(829, 'Koreans', 4);
    const kar = makeFighter(1125, 'Malay', 4);
    const bWw = runSim2dBatch({ a: [row(829, 15, ww)], b: [row(1125, 60, kar)], runs: 10, baseSeed: SIM2D_DEFAULT_SEED });
    expect(bWw.status).toBe('ok');
    if (bWw.status === 'ok') {
      expect(bWw.batch.aWins).toBe(0);
      expect(bWw.batch.bWins).toBe(1);
      expect(bWw.batch.runs).toBe(1);
      expect(bWw.batch.requestedRuns).toBe(10);
      expect(bWw.batch.deterministic).toBe(true);
    }
  });
});

describe('sim2d issue 2023: AC-2 regression floor, trample contrast, 1v1 gates, monotonicity & budgets', () => {
  it('preserves large ranged surround, anti-infantry-overinflation, real trample ON/OFF, zero melee FF & rng=1 stacking', () => {
    const ww = makeFighter(829, 'Koreans', 4);
    const kar = makeFighter(1125, 'Malay', 4);
    const ea = makeFighter(875, 'Bengalis', 4);
    const eagle = makeFighter(752, 'Aztecs', 4);
    const khEle = makeFighter(1134, 'Khmer', 4);
    const khEleNoTr = makeFighter(1134, 'Khmer', 4, { stripTrample: true });
    const jpChamp = makeFighter(567, 'Japanese', 4);
    const spChamp = makeFighter(567, 'Spanish', 4);
    const cataOn = makeFighter(553, 'Byzantines', 4);
    const cataOff = makeFighter(553, 'Byzantines', 4, { excludeTechIds: [61] });

    // AC-2.1 Large ranged surrounded by light infantry
    const rWwKar = expectOk(runSim2d({ a: [row(829, 15, ww)], b: [row(1125, 60, kar)], options: { recordReplay: false } }));
    expect(rWwKar.summary.winner).toBe('b');
    expect(rWwKar.summary.b.total.alive).toBeGreaterThanOrEqual(20);

    const rEaKar = expectOk(runSim2d({ a: [row(875, 10, ea)], b: [row(1125, 30, kar)], options: { recordReplay: false } }));
    expect(rEaKar.summary.winner).toBe('b');

    const rWwEagle = expectOk(runSim2d({ a: [row(829, 10, ww)], b: [row(752, 20, eagle)], options: { recordReplay: false } }));
    expect(rWwEagle.summary.winner).toBe('b');

    // Anti-infantry-overinflation floor: 17 Khmer Battle Elephants vs 42 Japanese Champions & 20 Paladins vs 27 Halberdiers
    const rEleChamp = expectOk(runSim2d({ a: [row(1134, 17, khEle)], b: [row(567, 42, jpChamp)], options: { recordReplay: false } }));
    expect(rEleChamp.summary.winner).toBe('a');
    expect(rEleChamp.summary.a.total.alive).toBeGreaterThanOrEqual(10);

    const pal = makeFighter(569, 'Franks', 4, { techMode: 'current' });
    const bgHalb = makeFighter(359, 'Bulgarians', 4, { techMode: 'current' });
    const r20v27 = expectOk(runSim2d({ a: [row(569, 20, pal)], b: [row(359, 27, bgHalb)], options: { recordReplay: false } }));
    expect(r20v27.summary.winner).toBe('a');
    expect(r20v27.summary.a.total.alive).toBeGreaterThanOrEqual(8);

    // AC-2.2 Trample ON vs OFF contrast
    const rCatOn = expectOk(runSim2d({ a: [row(553, 10, cataOn)], b: [row(567, 40, spChamp)], options: { recordReplay: false } }));
    const rCatOff = expectOk(runSim2d({ a: [row(553, 10, cataOff)], b: [row(567, 40, spChamp)], options: { recordReplay: false } }));
    expect(rCatOn.summary.winner).toBe('a');
    expect(rCatOff.summary.winner).toBe('b');

    const rKhOn = expectOk(runSim2d({ a: [row(1134, 10, khEle)], b: [row(567, 35, spChamp)], options: { recordReplay: false } }));
    const rKhOff = expectOk(runSim2d({ a: [row(1134, 10, khEleNoTr)], b: [row(567, 35, spChamp)], options: { recordReplay: false } }));
    expect(rKhOn.summary.winner).toBe('a');
    expect(rKhOff.summary.winner).toBe('b');

    // Giant vs giant trample stays non-zero (guards against combatR/trample decoupling) & friendlyFireOnAllies causes 0 ally damage
    let weSplashHits = 0;
    const countSplash: Sim2dHook = {
      id: 'count-melee-trample',
      onHit(_ctx, _atk, _tgt, info) {
        if (info.isMelee && info.isSplash) weSplashHits++;
      },
    };
    const we = makeFighter(558, 'Persians', 4);
    const rWeMirror = expectOk(runSim2d({ a: [row(558, 10, we)], b: [row(558, 10, we)], options: { recordReplay: false } }, { hooks: [countSplash] }));
    expect(rWeMirror.summary.status).toBe('draw');
    expect(weSplashHits).toBeGreaterThan(0);

    const dummyAlly: Fighter = {
      name: 'Ally',
      hp: 200,
      attack: { 近战: 1 },
      armor: { 近战: 0, 穿刺: 0 },
      rof: 100,
      acc: 1,
      ranged: false,
      rng: 0,
      cost: { Food: 50 },
      contact: {
        radiusX: 0.2,
        radiusY: 0.2,
        outlineRadiusX: 0.2,
        outlineRadiusY: 0.2,
        speed: 1,
        minRange: 0,
        firstHitDelay: 0,
        attackDelaySeconds: 0,
        repeatableAttack: true,
      },
    };
    const dummyEnemy: Fighter = { ...dummyAlly, name: 'Enemy', hp: 500 };
    const rFf = expectOk(
      runSim2d({
        a: [row(553, 1, cataOn), row(901, 2, dummyAlly)],
        b: [row(902, 2, dummyEnemy)],
        options: { maxTime: 4, friendlyFireOnAllies: true, recordReplay: false },
      }),
    );
    expect(rFf.summary.a.rows[1]!.hp).toBe(400);

    // AC-2.3 rng=1 multi-rank stacking (3a & 3c)
    const sl = makeFighter(1372, 'Mongols', 4, { techMode: 'current' });
    const kama = makeFighter(881, 'Incas', 4, { techMode: 'current' });
    const spPal = makeFighter(569, 'Spanish', 4, { techMode: 'current' });
    expect(expectOk(runSim2d({ a: [row(1372, 30, sl)], b: [row(569, 20, pal)], options: { recordReplay: false } })).summary.winner).toBe('a');
    expect(expectOk(runSim2d({ a: [row(881, 30, kama)], b: [row(569, 25, spPal)], options: { recordReplay: false } })).summary.winner).toBe('a');
  });

  it('keeps 17v27 & 14..20 strictly monotonic, 6 exact 1v1 gates, symmetric draws & performance/replay budgets', () => {
    const pal = makeFighter(569, 'Franks', 4, { techMode: 'current' });
    const bgHalb = makeFighter(359, 'Bulgarians', 4, { techMode: 'current' });

    // AC-2.4: 17v27 胜出（存活 3..11）+ 14..20 精确胜负单调与跨 2 步严格单调（排布离散列数跳变不做假物理 hack）
    const wins: (string | null)[] = [];
    const netHps: number[] = [];
    for (const n of [14, 15, 16, 17, 18, 19, 20]) {
      const r = expectOk(runSim2d({ a: [row(569, n, pal)], b: [row(359, 27, bgHalb)], options: { recordReplay: false } }));
      if (n === 17) {
        expect(r.summary.winner).toBe('a');
        expect(r.summary.a.total.alive).toBeGreaterThanOrEqual(3);
        expect(r.summary.a.total.alive).toBeLessThanOrEqual(11);
      }
      wins.push(r.summary.winner);
      netHps.push(r.summary.a.total.hp - r.summary.b.total.hp);
    }
    expect(wins).toEqual(['b', 'b', 'b', 'a', 'a', 'a', 'a']);
    for (let i = 2; i < netHps.length; i++) {
      expect(netHps[i]!).toBeGreaterThan(netHps[i - 2]!);
    }
    expect(netHps[0]!).toBeLessThan(netHps[3]!);
    expect(netHps[3]!).toBeLessThan(netHps[6]!);

    // All 6 exact 1v1 hard gates (including 6e point-blank minRange === 0 anti-deadlock)
    const spKnt = makeFighter(38, 'Spanish', 3, { techMode: 'current' });
    const spPike = makeFighter(358, 'Spanish', 3, { techMode: 'current' });
    const spChamp = makeFighter(567, 'Spanish', 4, { techMode: 'current' });
    const jpChamp = makeFighter(567, 'Japanese', 4, { techMode: 'current' });
    const itArb = makeFighter(492, 'Italians', 4, { techMode: 'current', ballistics: true });
    const itSkirm = makeFighter(6, 'Italians', 4, { techMode: 'current', ballistics: true });

    expect(Math.round(expectOk(runSim2d({ a: [row(569, 1, pal)], b: [row(359, 1, bgHalb)], options: { recordReplay: false } })).summary.a.total.hp)).toBe(118);
    expect(Math.round(expectOk(runSim2d({ a: [row(38, 1, spKnt)], b: [row(358, 1, spPike)], options: { recordReplay: false } })).summary.a.total.hp)).toBe(24);
    expect(Math.round(expectOk(runSim2d({ a: [row(569, 1, pal)], b: [row(567, 1, spChamp)], options: { recordReplay: false } })).summary.a.total.hp)).toBe(140);
    expect(Math.round(expectOk(runSim2d({ a: [row(569, 1, pal)], b: [row(567, 1, jpChamp)], options: { recordReplay: false } })).summary.a.total.hp)).toBe(114);
    expect(Math.round(expectOk(runSim2d({ a: [row(492, 1, itArb)], b: [row(6, 1, itSkirm)], options: { recordReplay: false } })).summary.b.total.hp)).toBe(11);
    const r6e = expectOk(runSim2d({ a: [row(569, 1, pal)], b: [row(492, 1, itArb)], options: { recordReplay: false } }));
    expect(Math.round(r6e.summary.a.total.hp)).toBe(174);
    expect(r6e.summary.b.rows[0]!.shotsFired).toBeGreaterThanOrEqual(6);

    // Symmetric draws
    const draw22 = expectOk(runSim2d({ a: [row(569, 22, pal)], b: [row(569, 22, pal)], options: { recordReplay: false } }));
    expect(draw22.summary.status).toBe('draw');
    expect([draw22.summary.a.total.alive, draw22.summary.b.total.alive]).toEqual([0, 0]);

    // Performance & replay byte budget
    const r30 = expectOk(runSim2d({ a: [row(569, 30, pal)], b: [row(359, 30, bgHalb)] }));
    expect(r30.summary.computeMs).toBeLessThanOrEqual(120);
    const r60 = expectOk(runSim2d({ a: [row(569, 60, pal)], b: [row(359, 60, bgHalb)] }));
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
  });
});

describe('sim2d issue 2037: melee target switch & target-lost stuck-state reset invariants', () => {
  const mkIdleKite = (): KiteSideState => ({ enabled: false, triggered: false, retreated: 0, capHit: false, capHitAt: null, activeRetreatThisTick: false });
  const makeFixture = (enemyCoords: readonly [number, number][]) => {
    const champ = makeFighter(567, 'Japanese', 4);
    const dummyEnemy: Fighter = { ...makeFighter(492, 'Britons', 4), contact: { ...makeFighter(492, 'Britons', 4).contact!, speed: 0 } };
    const mk = (id: number, side: 'a' | 'b', slot: number, f: Fighter, x: number, y: number) =>
      createRuntimeUnit({
        id,
        side,
        rowIndex: 0,
        slotInRow: slot,
        uid: side === 'b' ? 567 : 492,
        fighter: f,
        x,
        y,
        facing: side === 'b' ? Math.PI : 0,
        battleSeed: 1,
        isDynamicSpawn: false,
      });
    const u = mk(0, 'b', 0, champ, 0, 0);
    const enemies = enemyCoords.map(([x, y], idx) => mk(idx + 1, 'a', idx, dummyEnemy, x, y));
    const units = [u, ...enemies];
    const grid = new SpatialGrid(SIM2D_PHYSICS.SPATIAL_CELL_SIZE, 16);
    const scratch = createSteeringScratch(16);
    const stepAt = (time: number) => {
      grid.rebuild(units);
      runPhase1Steering({
        units,
        enemiesA: enemies,
        enemiesB: [u],
        grid,
        scratch,
        kiteA: mkIdleKite(),
        kiteB: mkIdleKite(),
        hasMeleeA: false,
        hasMeleeB: true,
        maxCombatR: 0.5,
        time,
        dt: SIM2D_TICK_DT,
        estimateRangedDamage: () => 0,
        onKiteStart: () => {},
      });
    };
    return { u, enemies, stepAt };
  };

  it('resets stuckTime & lastProgressDist on target switch (zero first-tick +dt, zero ping-pong) and on target loss', () => {
    const { u, enemies, stepAt } = makeFixture([
      [-0.4, 0],
      [-4.0, -2.0],
      [-4.4, 2.0],
    ]);
    const [deadOld, e1, e2] = enemies as [typeof u, typeof u, typeof u];

    // Touch old target -> lastProgressDist ~ 0, then kill old target
    stepAt(0);
    expect(u.targetId).toBe(deadOld.id);
    expect(u.lastProgressDist).toBeLessThan(0.1);
    deadOld.alive = false;
    u.stuckTime = 3.5;

    // Switch tick: stuckTime === 0 (no spurious +dt), lastProgressDist === d(u, e1)
    stepAt(SIM2D_TICK_DT);
    expect(u.targetId).toBe(e1.id);
    expect(u.stuckTime).toBe(0);
    expect(u.lastProgressDist).toBeCloseTo(combatEdgeDistance(u, e1), 9);

    // Advance 60 ticks toward e1: zero A->B->A ping-pong and monotonic approach until contact
    const startDist = combatEdgeDistance(u, e1);
    let switches = 0;
    for (let k = 2; k <= 60; k++) {
      u.x += u.vx * SIM2D_TICK_DT;
      u.y += u.vy * SIM2D_TICK_DT;
      const prev = u.targetId;
      stepAt(k * SIM2D_TICK_DT);
      if (u.targetId !== prev) switches++;
    }
    expect(switches).toBe(0);
    expect(u.stuckTime).toBe(0);
    expect(combatEdgeDistance(u, e1)).toBeLessThan(startDist - 2.0);

    // Target-loss defensive reset: !target -> targetId = -1, stuckTime = 0, lastProgressDist = Infinity
    e1.alive = false;
    e2.alive = false;
    u.stuckTime = 4.0;
    u.lastProgressDist = 0.05;
    stepAt(3.1);
    expect(u.targetId).toBe(-1);
    expect(u.stuckTime).toBe(0);
    expect(u.lastProgressDist).toBe(Number.POSITIVE_INFINITY);
  });

  it('preserves 2.0s crowding retarget without Variant-B next-tick 1->2->1->2 ping-pong', () => {
    const { u, enemies, stepAt } = makeFixture([
      [-5.0, 0],
      [-6.0, 0],
    ]);
    const e2 = enemies[1]!;

    const history: number[] = [];
    for (let tick = 0; tick < 55; tick++) {
      // Keep u stationary to simulate full crowding blockage
      stepAt(tick * SIM2D_TICK_DT);
      if (tick === 41) {
        // Triggered 2.0s crowding retarget to e2 and cleanly reset stuckTime to 0
        expect(u.targetId).toBe(e2.id);
        expect(u.stuckTime).toBe(0);
      }
      if (tick >= 41) history.push(u.targetId);
    }
    // No Variant-B 1-tick infinite alternation after retarget
    let altCount = 0;
    for (let i = 2; i < history.length; i++) {
      if (history[i] !== history[i - 1] && history[i] === history[i - 2]) altCount++;
    }
    expect(altCount).toBeLessThanOrEqual(1);
    expect(u.stuckTime).toBeLessThan(SIM2D_PHYSICS.STUCK_RETARGET_SEC);
  });
});

describe('issue 2036: M5-M7 melee/mixed, R1/R5 high-windup ranged & mirror symmetry', () => {
  it('recovers M5/M6/M7 melee & mixed wins, R1/R5 high-windup ranged retention & strict A<->B mirror symmetry', () => {
    const res = runIssue2036MeleeRangedScenarios();
    expect([res.m5Winner, res.m5BatchBWins, res.m6BatchBWins, res.m7Winner, res.m7BatchBWins]).toEqual(['b', 1, 1, 'b', 1]);
    expect([res.r1Winner, res.r1BatchAWins, res.r5Winner, res.r5BatchAWins]).toEqual(['a', 1, 'a', 1]);
    expect(res.batchMeta).toEqual(Array.from({ length: 5 }, () => ({ runs: 1, requestedRuns: 10, deterministic: true })));
    // 合流近战切目标复位后 60 爪刀穿插增压，v0.198.9 高丽 0A-10B 全败 -> 合流后翻盘 10A-0B（战车稳存 >= 2）
    expect(res.r1WarWagonAlive).toBeGreaterThanOrEqual(2);
    expect(res.r5Alive).toBeGreaterThanOrEqual(12);
    expect(res.r5Duration).toBeLessThan(32);
    expect(res.maxMirrorErr).toBeLessThan(1e-9);
  }, 60_000);
});
