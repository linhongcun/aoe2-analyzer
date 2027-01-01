import { readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error scripts/check-layers.mjs is a native Node ESM module without declaration.
import { ROOT } from '../../scripts/check-layers.mjs';
import { CORE } from '../../src/data/core';
import { RETREAT_CAP } from '../../src/domain/contactKite';
import { createElevationContext, type Sim2dElevation } from '../../src/domain/sim2d/battleEnv';
import {
  runSim2d, SIM2D_DEFAULT_SEED, SIM2D_MAX_PER_SIDE, SIM2D_UNIT_FRAME_STRIDE, SIM2D_UNIT_STATE,
  type Sim2dReplay, type Sim2dSummary,
} from '../../src/domain/sim2d/index';
import { tradeLosses } from '../../src/domain/trade';
import { unitTrainCount } from '../../src/domain/trainBatch';
import { isUnavail, resolve, type Resolved } from '../../src/features/duel/logic/duelSide';
import { buildDuelBattleEnvView, buildDuelEnvShareNote } from '../../src/features/duel/logic/duelEnvView';
import {
  buildSim2dGroupTimeline, buildSim2dKiteSummary, buildSim2dRowInput, computeSim2dEngagedSeconds,
  deriveSim2dOpeningSummary, DUEL_SIM2D_BATCH_RUNS, formatShareBuildingTag, formatShareSideWithBuildings,
  countSim2dOneHitDrops, formatSim2dFallback, formatSim2dWorkerErrorFallback, MIXED_ENGINE_MODEL_LABEL, nextRandomSeed, sampleSim2dOneHitTimes,
} from '../../src/features/duel/logic/sim2dAdapter';
import { buildShareNote } from '../../src/features/duel/components/DuelResults';
import { SIM2D_PALETTE_TOKENS } from '../../src/features/duel/logic/sim2dPalette';
import { buildSim2dSpecialBundle } from '../../src/features/duel/logic/sim2dSpecialAdapter';
import { alignEventFrame, buildSim2dReplayViewModel, deriveSim2dPhase, getSim2dFrameMetrics } from '../../src/features/duel/logic/sim2dViewModel';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { buildMixedSimBuildings } from '../../src/features/duel/logic/mixedBuildingsSanitize';
import { buildStaticImportGraph, reachableFrom, SIM_CTX } from './helpers/coreContext';
import { mustOk } from './helpers/sim2dFixtures';

const byId = CORE.unitById;
function getRes(uid: number, civ: string, techs: 'f' | 'c' | number[] = 'f', age = 4): Resolved {
  const r = resolve(SIM_CTX, byId, { uid, civ, age, ageSet: true, techs }, uid);
  if (isUnavail(r)) throw new Error(`Unit ${uid} unavailable for ${civ}`);
  return r;
}

describe('sim2d home bundle isolation & canvas palette tokens', () => {
  it.each([
    'src/main.tsx', 'src/app/App.tsx', 'src/features/home/components/Home.tsx',
    'src/domain/realCost.ts', 'src/domain/simulator.ts',
  ])('forbids static reachability from %s to src/domain/sim2d/*', (entry) => {
    const reached = [...reachableFrom(entry, buildStaticImportGraph(false))].filter((p) => p.startsWith('src/domain/sim2d/'));
    expect(reached).toEqual([]);
  });

  it('verifies all 20 canvas palette tokens exist in both :root and dark theme & share note length <= 62', () => {
    const css = readFileSync(resolvePath(ROOT, 'src/shared/styles/tokens.css'), 'utf8');
    const darkIdx = css.indexOf(":root[data-theme='dark']");
    expect(darkIdx).toBeGreaterThan(0);
    const [lightBlock, darkBlock] = [css.slice(0, darkIdx), css.slice(darkIdx)];
    const vars = Object.values(SIM2D_PALETTE_TOKENS);
    expect(vars).toHaveLength(20);
    for (const cssVar of vars) {
      expect(lightBlock, `light ${cssVar}`).toContain(`${cssVar}:`);
      expect(darkBlock, `dark ${cssVar}`).toContain(`${cssVar}:`);
    }
    const worstEnv = buildDuelBattleEnvView({ env: { elevation: 'a', terrain: 'chokepoint', staggered: 'none' }, isOneVOne: false, sideA: { civ: 'Georgians', age: 4 }, sideB: { civ: 'Tatars', age: 4 } });
    expect(buildDuelEnvShareNote('sim2d', true, 999999, false, true, worstEnv).length).toBeLessThanOrEqual(62);
    const tatarEnv = buildDuelBattleEnvView({ env: { elevation: 'b', terrain: 'open', staggered: 'ab' }, isOneVOne: false, sideA: { civ: 'Britons', age: 4 }, sideB: { civ: 'Tatars', age: 4 } });
    expect(buildDuelEnvShareNote('sim2d', true, 123456, true, true, tatarEnv).length).toBeLessThanOrEqual(62);
    for (const deterministic of [false, true] as const) {
      for (const custom of [false, true] as const) {
        const stateNote = buildDuelEnvShareNote('sim2d', custom, 2147483647, true, true, worstEnv, undefined, undefined, !deterministic);
        expect(stateNote.length).toBeLessThanOrEqual(62);
        expect(stateNote).not.toContain('布阵');
      }
    }
    expect(buildDuelEnvShareNote('sim2d', false, 2147483647, true, true, worstEnv)).toContain('默认弹道种子');
  });
});

describe('sim2dAdapter, perUnitCost parity, ballistics/guidance & 13-field kite adapter', () => {
  it('matches perUnitCost on pair-trained unit and exact TradeRow parity on 17v27', () => {
    const pairUnit = CORE.units.find((u) => unitTrainCount(u) > 1 && u.civs.length > 0)!;
    expect(pairUnit).toBeDefined();
    const pairRes = getRes(pairUnit.id, pairUnit.civs[0]!);
    const tc = unitTrainCount(pairRes.owner);
    const rowPair = buildSim2dRowInput(pairRes, 10);
    expect(tc).toBeGreaterThan(1);
    for (const [k, v] of Object.entries(pairRes.training.price.cost)) {
      if (v !== undefined) expect((rowPair.fighter.cost as Record<string, number>)[k]).toBe(Math.round((v / tc) * 1000) / 1000);
    }

    const [pal, halb] = [getRes(569, 'Franks', 'c'), getRes(359, 'Bulgarians', 'c')];
    const [aRows, bRows] = [[buildSim2dRowInput(pal, 17)], [buildSim2dRowInput(halb, 27)]];
    const res = mustOk(runSim2d({ a: aRows, b: bRows, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true } }));
    const vm = buildSim2dReplayViewModel({ kind: 'group', summary: res.summary, replay: res.replay!, aRows, bRows, aCivZh: '法兰克', bCivZh: '保加利亚' });
    const lastMetrics = getSim2dFrameMetrics(vm, res.replay!.frameCount - 1);
    const trade = tradeLosses({
      na: 17, nb: 27, aAlive: res.summary.a.total.alive, bAlive: res.summary.b.total.alive,
      costA: pal.training.price.cost, costB: halb.training.price.cost,
      trainCountA: unitTrainCount(pal.owner), trainCountB: unitTrainCount(halb.owner),
    });
    expect([lastMetrics.a.alive, lastMetrics.b.alive, lastMetrics.a.hp, lastMetrics.b.hp, lastMetrics.a.lostTotal, lastMetrics.b.lostTotal]).toEqual([
      res.summary.a.total.alive, res.summary.b.total.alive, res.summary.a.total.hp, res.summary.b.total.hp, trade.a.total, trade.b.total,
    ]);
    expect(buildSim2dGroupTimeline(res.replay!).at(-1)).toEqual([res.summary.duration, res.summary.a.total.alive, res.summary.b.total.alive]);
    expect(computeSim2dEngagedSeconds(res.replay!, 'a', 0)).toBeGreaterThan(0);
    expect(DUEL_SIM2D_BATCH_RUNS).toBe(10);
    const rSeed = nextRandomSeed(SIM2D_DEFAULT_SEED);
    expect(rSeed).toBeGreaterThanOrEqual(1000);
    expect(rSeed).not.toBe(SIM2D_DEFAULT_SEED);
  });

  it.each<[string, number, string, { hasBallisticsTech?: boolean; ballistics?: boolean; projectileGuidance?: boolean }]>([
    ['Briton Arbalester', 492, 'Britons', { hasBallisticsTech: true, ballistics: true }],
    ['Celt Siege Onager', 588, 'Celts', { ballistics: false }],
    ['Saxon Huskarl', 2705, 'Saxons', { hasBallisticsTech: false, ballistics: false }],
    ['Portuguese Bombard Cannon', 36, 'Portuguese', { projectileGuidance: true }],
    ['Spanish Cannon Galleon 420', 420, 'Spanish', { projectileGuidance: true }],
    ['Spanish Elite Cannon Galleon 691', 691, 'Spanish', { projectileGuidance: true }],
  ])('resolves ballistics/guidance accurately for %s', (_label, uid, civ, want) => {
    const r = getRes(uid, civ, 'f');
    if (want.hasBallisticsTech !== undefined) expect(r.sel.has(93)).toBe(want.hasBallisticsTech);
    if (want.ballistics !== undefined) expect(r.F.contact?.ballistics).toBe(want.ballistics);
    if (want.projectileGuidance !== undefined) expect(r.F.contact?.projectileGuidance).toBe(want.projectileGuidance);
  });

  it('derives 1v1 opening summary, blind zone markers & stable secondary-projectile opening volleys', () => {
    const [aRows, bRows] = [[buildSim2dRowInput(getRes(546, 'Chinese', 'f'), 1)], [buildSim2dRowInput(getRes(36, 'Teutons', 'f'), 1)]];
    const res = mustOk(runSim2d({ a: aRows, b: bRows, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true } }));
    const vm = buildSim2dReplayViewModel({ kind: 'one', summary: res.summary, replay: res.replay!, aRows, bRows, aCivZh: '中国', bCivZh: '条顿' });
    expect(vm.opening).toMatchObject({ side: 'b', volleys: 1 });
    const blindMarker = vm.markers.find((m) => m.kind === 'min-range-enter')!;
    expect(blindMarker).toBeDefined();
    expect(getSim2dFrameMetrics(vm, blindMarker.frameIndex).blindSide).toBe('b');
    expect(sampleSim2dOneHitTimes(res.replay!, 'a').length).toBeGreaterThan(0);

    const meleeRes = mustOk(runSim2d({
      a: [buildSim2dRowInput(getRes(569, 'Franks', 'f'), 1)],
      b: [buildSim2dRowInput(getRes(359, 'Japanese', 'f'), 1)],
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true },
    }));
    expect(deriveSim2dOpeningSummary(meleeRes.summary)).toBeNull();

    const runSpecial = (a: { resolved: Resolved; count: number }, b: { resolved: Resolved; count: number }, recordReplay = false) => {
      const bundle = buildSim2dSpecialBundle(SIM_CTX, [a], [b]);
      const r = mustOk(runSim2d({ a: bundle.a, b: bundle.b, options: { seed: SIM2D_DEFAULT_SEED, recordReplay, enabledHookIds: bundle.enabledHookIds } }));
      return { bundle, opening: deriveSim2dOpeningSummary(r.summary) };
    };
    const one = runSpecial({ resolved: getRes(1003, 'Portuguese', 'f'), count: 1 }, { resolved: getRes(567, 'Goths', 'f'), count: 1 });
    expect(one.bundle.enabledHookIds).toContain('secondary-projectile');
    expect(one.opening).toMatchObject({ side: 'a', volleys: 2, endReason: 'all-blind', volleyTimes: [1.15, 4.6] });
    expect(one.opening?.duration).toBeCloseTo(6.0, 6);
    expect(runSpecial({ resolved: getRes(1003, 'Portuguese', 'f'), count: 1 }, { resolved: getRes(567, 'Goths', 'f'), count: 1 }, true).opening).toEqual(one.opening);

    const group = runSpecial({ resolved: getRes(559, 'Chinese', 'f'), count: 5 }, { resolved: getRes(569, 'Franks', 'f'), count: 8 });
    expect(group.bundle.enabledHookIds).toContain('secondary-projectile');
    expect(group.opening).toMatchObject({ side: 'a', volleys: 2 });
    expect(group.opening?.duration).toBeCloseTo(4.45, 6);
  });

  it('builds complete 13-field KiteSummary for single kite, 40-tile cap, dual disengage, mixed cleared front & fallback notices', () => {
    const [hmc, halb, hca, etk, arb] = [getRes(2701, 'Franks'), getRes(359, 'Franks'), getRes(474, 'Magyars'), getRes(554, 'Teutons'), getRes(492, 'Britons')];

    const [aS, bS] = [[buildSim2dRowInput(hmc, 25)], [buildSim2dRowInput(halb, 35)]];
    const rSingle = mustOk(runSim2d({ a: aS, b: bS, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true, kite: { a: true } } }));
    const ksSingle = buildSim2dKiteSummary(rSingle.summary, aS, bS, rSingle.replay);
    expect(ksSingle.a).toMatchObject({ enabled: true, triggered: true, retreatCap: RETREAT_CAP, hadMeleeFront: false, rangedName: hmc.u.zh });
    expect(ksSingle.a.moveWindowSeconds).toBeGreaterThan(0);

    const [aCap, bCap] = [[buildSim2dRowInput(hca, 15)], [buildSim2dRowInput(etk, 30)]];
    const rCap = mustOk(runSim2d({ a: aCap, b: bCap, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true, kite: { a: true } } }));
    expect(buildSim2dKiteSummary(rCap.summary, aCap, bCap, rCap.replay).a).toMatchObject({ capHit: true, retreated: RETREAT_CAP });
    const vmCap = buildSim2dReplayViewModel({ kind: 'group', summary: rCap.summary, replay: rCap.replay!, aRows: aCap, bRows: bCap, aCivZh: '马扎尔', bCivZh: '条顿' });
    expect(vmCap.retreatCapLines.some((l) => l.side === 'a' && l.hit)).toBe(true);

    const [aDis, bDis] = [[buildSim2dRowInput(hca, 20)], [buildSim2dRowInput(arb, 30)]];
    const rDis = mustOk(runSim2d({ a: aDis, b: bDis, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true, kite: { a: true, b: true } } }));
    expect(rDis.summary.status).toBe('disengaged');
    expect(buildSim2dKiteSummary(rDis.summary, aDis, bDis, rDis.replay).disengagedAt).toBe(rDis.summary.keyTimes.disengagedAt);
    const vmDis = buildSim2dReplayViewModel({ kind: 'group', summary: rDis.summary, replay: rDis.replay!, aRows: aDis, bRows: bDis, aCivZh: '马扎尔', bCivZh: '不列颠' });
    expect(deriveSim2dPhase(vmDis, rDis.replay!.frameCount - 1).label).toBe('双方脱离接战');

    const mh = getRes(871, 'Magyars', []);
    const [aMix, bMix] = [[buildSim2dRowInput(mh, 4), buildSim2dRowInput(hca, 12)], [buildSim2dRowInput(halb, 40)]];
    const rMix = mustOk(runSim2d({ a: aMix, b: bMix, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true, kite: { a: true } } }));
    const ksMix = buildSim2dKiteSummary(rMix.summary, aMix, bMix, rMix.replay);
    expect(ksMix.a.hadMeleeFront).toBe(true);
    expect(ksMix.a.clearedFrontNames).toContain(mh.u.zh);
    const vmMix = buildSim2dReplayViewModel({ kind: 'mixed', summary: rMix.summary, replay: rMix.replay!, aRows: aMix, bRows: bMix, aCivZh: '马扎尔', bCivZh: '法兰克' });
    for (const m of vmMix.markers) expect(vmMix.replay.times[m.frameIndex]).toBe(m.t);
    for (const ev of rMix.replay!.events) expect(rMix.replay!.times[alignEventFrame(rMix.replay!.times, ev.t)]!).toBeGreaterThanOrEqual(ev.t - 1e-6);

    expect(formatSim2dFallback({ status: 'fallback', reason: 'over-unit-cap', message: 'over cap', limit: SIM2D_MAX_PER_SIDE }, 150, 150)).toMatchObject({
      kind: 'over-unit-cap', limit: SIM2D_MAX_PER_SIDE, na: 150, nb: 150,
    });
    expect(formatSim2dWorkerErrorFallback('2D 仿真超时（10000ms），已重置 Worker', 120, 120, true)).toMatchObject({ kind: 'worker-error', reason: 'worker-error', isTimeout: true, limit: 120, na: 120, nb: 120 });
    expect(formatSim2dWorkerErrorFallback('Worker runtime crash', 120, 120, false)).toMatchObject({ kind: 'worker-error', reason: 'worker-error', isTimeout: false, limit: 120, na: 120, nb: 120 });
    expect(formatSim2dWorkerErrorFallback('request timeout', 10, 10).isTimeout).toBe(true);
    expect(MIXED_ENGINE_MODEL_LABEL).toEqual({ sim2d: '2D 逐单位仿真', 'analytic-fallback': '快速解析', 'static-fallback': '静态对照' });
    const shareWorker = buildShareNote('analytic-fallback', false, 188329, true, false, null, 'worker-error');
    expect(shareWorker).toBe('快速解析估算（2D 后台推演超时或异常回落；开阔平地近似，不含友伤）；不含建筑与治疗。');
    expect(shareWorker).not.toContain('超 2D 上限');
    expect(buildShareNote('static-fallback', false, 188329, true, false, null, 'worker-error')).toContain('2D 后台推演超时或异常回落');
  });

  it('validates building share note <= 62 chars, rowIndex < 0 frame metrics parity, blind zone & batch forwarding', () => {
    const maxEnv = buildDuelBattleEnvView({ env: { elevation: 'a', terrain: 'open', staggered: 'ab' }, isOneVOne: false, sideA: { civ: 'Franks', age: 4 }, sideB: { civ: 'Japanese', age: 4 } });
    const worstNote = buildDuelEnvShareNote('sim2d', true, 2147483647, true, true, maxEnv, undefined, 'A3建筑60驻·B3建筑60驻', false);
    expect([worstNote, worstNote.length]).toEqual(['2D A高地×1.25/×0.75·散阵·A3建60驻·B3建60驻·种子#2147483647无影响·友伤开。无维修/回血', 62]);
    for (const [mode, reason, bTag] of [
      ['sim2d', undefined, 'A2建筑25驻'],
      ['analytic-fallback', 'over-unit-cap', 'A1建筑'],
      ['analytic-fallback', 'worker-error', 'A1建筑'],
      ['static-fallback', 'zero-speed-unreachable', 'A1建筑'],
    ] as const) {
      expect(buildDuelEnvShareNote(mode, false, 188329, true, false, null, reason, bTag).length).toBeLessThanOrEqual(62);
    }

    const vA = resolveMixedSide(SIM_CTX, CORE, { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '12' }] }, 'a');
    const vB = resolveMixedSide(SIM_CTX, CORE, { civ: 'Britons', age: '4', techs: [], rows: [], buildings: [{ bid: '79', pos: 'front', garrison: [{ uid: '24', qty: '5', entry: 'enter' }] }] }, 'b');
    expect([vA.errors, vB.errors]).toEqual([[], []]);
    const aRows = [buildSim2dRowInput(vA.rows[0]!.resolved!, 12)];
    const bldgs = buildMixedSimBuildings(vA, vB);
    expect(bldgs?.b).toHaveLength(1);
    const res = mustOk(runSim2d({ a: aRows, b: [], buildings: bldgs, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true } }));
    const vm = buildSim2dReplayViewModel({ kind: 'mixed', summary: res.summary, replay: res.replay!, aRows, bRows: [], aCivZh: '法兰克', bCivZh: '不列颠' });
    expect([vm.hasBuildings, vm.hasAnyBuildingMinRange]).toEqual([true, true]);
    const firstKill = vm.markers.find((m) => m.kind === 'first-kill');
    if (firstKill) expect(firstKill.frameIndex).toBeGreaterThan(1);
    const collapseMarkers = vm.markers.filter((m) => m.kind === 'building-collapsed');
    expect(collapseMarkers).toHaveLength(1);
    expect(collapseMarkers[0]!.label).toContain('瞭望箭塔倒塌 · 驻军弹出（5 人）');
    expect(getSim2dFrameMetrics(vm, collapseMarkers[0]!.frameIndex).b).toMatchObject({ buildingsAlive: 0, garrisonEjected: 5 });

    const m0 = getSim2dFrameMetrics(vm, 0);
    expect([m0.a.rows[0]!.alive, m0.b.alive, m0.b.buildingsAlive, m0.b.garrisonSheltered]).toEqual([12, 6, 1, 5]);
    const mLast = getSim2dFrameMetrics(vm, res.replay!.frameCount - 1);
    expect([mLast.a.alive, mLast.b.alive]).toEqual([res.summary.a.total.alive, res.summary.b.total.alive]);
    expect(mLast.a.hp).toBeCloseTo(res.summary.a.total.hp, 4);
    expect(mLast.b.hp).toBeCloseTo(res.summary.b.total.hp, 4);
    expect(mLast.a.lostTotal).toBeCloseTo(res.summary.a.total.lostCost.total, 2);
    expect(mLast.b.lostTotal).toBeCloseTo(res.summary.b.total.lostCost.total, 2);
    expect(formatShareBuildingTag(res.summary.a, res.summary.b)).toBe('B1建筑5驻');
    expect(formatShareSideWithBuildings(res.summary.b)).toContain('0/1建');
    expect(readFileSync(resolvePath(ROOT, 'src/features/duel/hooks/useSim2dEngine.ts'), 'utf8')).toContain('...(simInput.buildings ? { buildings: simInput.buildings } : {})');
  });

  it('advances building_destroyed marker and first-kill to first Dead frame (t+0.05s) when event aligns on alive snapshot', () => {
    const aRows = [buildSim2dRowInput(getRes(569, 'Franks', 'c'), 1)];
    const zeroCost = { Food: 0, Wood: 0, Gold: 0, Stone: 0, total: 0 };
    const bldCost = { Food: 0, Wood: 50, Gold: 0, Stone: 125, total: 175 };
    const [unitCount, frameCount] = [4, 3];
    const unitFrames = new Float32Array(frameCount * unitCount * SIM2D_UNIT_FRAME_STRIDE);
    const setU = (f: number, u: number, hpRatio: number, state: number) => {
      const off = (f * unitCount + u) * SIM2D_UNIT_FRAME_STRIDE;
      unitFrames[off + 3] = hpRatio;
      unitFrames[off + 4] = state;
    };
    const S = SIM2D_UNIT_STATE;
    [[0, 0, 1, S.Attacking], [0, 1, 0.05, S.Idle], [0, 2, 1, S.Unborn], [0, 3, 1, S.Unborn],
      [1, 0, 1, S.Idle], [1, 1, 0, S.Dead], [1, 2, 1, S.Idle], [1, 3, 1, S.Idle],
      [2, 0, 1, S.Idle], [2, 1, 0, S.Dead], [2, 2, 0, S.Dead], [2, 3, 0, S.Dead]].forEach(([f, u, r, st]) => setU(f!, u!, r!, st!));
    const garUnit = (id: number) => ({ id, side: 'b' as const, rowIndex: -1, uid: 24, name: '弩手', maxHp: 35, collisionRadius: 0.25, outlineRadius: 0.25, ranged: true, rng: 5, cost: { Wood: 25, Gold: 45 }, costTotal: 70, isDynamicSpawn: true, spawnKind: 'garrison' as const, entityKind: 'garrison' as const, sourceBuildingIndex: 0 });
    const replay: Sim2dReplay = {
      bounds: { minX: -10, maxX: 10, minY: -5, maxY: 5 }, frameCount, unitCount, aRowCount: 1, bRowCount: 0,
      units: [
        { id: 0, side: 'a', rowIndex: 0, uid: 569, name: '游侠', maxHp: 192, collisionRadius: 0.4, outlineRadius: 0.4, ranged: false, rng: 0, cost: { Food: 60, Gold: 75 }, costTotal: 135 },
        { id: 1, side: 'b', rowIndex: -1, uid: 79, bid: 79, name: '瞭望箭塔', maxHp: 700, collisionRadius: 0.5, outlineRadius: 0.5, ranged: true, rng: 8, minRange: 1, cost: { Wood: 50, Stone: 125 }, costTotal: 175, entityKind: 'building', placement: 'front', initialGarrisonCount: 2, sourceBuildingIndex: 0 },
        garUnit(2), garUnit(3),
      ],
      times: new Float64Array([10.0, 10.05, 12.0]), unitFrames,
      rowAlive: new Uint16Array([1, 1, 1]), rowHp: new Float64Array([192, 192, 192]),
      projFrameOffsets: new Uint32Array(frameCount + 1), projectiles: new Float32Array(0),
      effectFrameOffsets: new Uint32Array(frameCount + 1), effects: new Float32Array(0),
      events: [{ kind: 'building_destroyed', t: 10.0, side: 'b', buildingIndex: 0, bid: 79 }, { kind: 'garrison_ejected', t: 10.0, side: 'b', buildingIndex: 0, bid: 79, ejectedCount: 2 }],
    };
    const kiteOff = { enabled: false, triggered: false, retreated: 0, capHit: false, capHitAt: null };
    const bLost = { Food: 0, Wood: 100, Gold: 90, Stone: 125, total: 315 };
    const summary: Sim2dSummary = {
      engine: 'sim2d-v1', seed: SIM2D_DEFAULT_SEED, dt: 0.05, ticks: 240, status: 'win', winner: 'a', duration: 12.0,
      keyTimes: { firstFireAt: 0, firstFireSide: 'b', firstFireAtA: null, firstFireAtB: 0, returnFireAt: null, returnFireSide: null, meleeContactAt: 1, disengagedAt: null },
      stochasticRolls: 0, opening: null, computeMs: 1,
      a: {
        rows: [{ uid: 569, name: '游侠', initial: 1, spawned: 0, lost: 0, alive: 1, hp: 192, maxHpTotal: 192, lostCost: zeroCost, damageDealt: 770, friendlyFireDamage: 0, friendlyFireKills: 0, shotsFired: 10, shotsHit: 10, strayHits: 0, hasDismount: false, dismountedAlive: 0, dismountedTotal: 0, mountedLostCost: zeroCost, aliveMaxHpTotal: 192, combatBreakdown: { primaryDirect: { hits: 10, damage: 770 }, primaryStray: { hits: 0, damage: 0 }, meleeSplash: { hits: 0, damage: 0 }, meleePassThrough: { hits: 0, damage: 0 }, chargePrimary: { hits: 0, damage: 0 }, chargeBlast: { hits: 0, damage: 0 }, primaryPassThrough: { hits: 0, damage: 0 }, secondaryFired: 0, secondaryDirect: { hits: 0, damage: 0 }, secondaryPassThrough: { hits: 0, damage: 0 }, otherEnemyDamage: 0 } }],
        total: { initial: 1, spawned: 0, lost: 0, alive: 1, hp: 192, maxHpTotal: 192, lostCost: zeroCost, damageDealt: 770, hasDismount: false, dismountedAlive: 0, dismountedTotal: 0, mountedLostCost: zeroCost, aliveMaxHpTotal: 192, friendlyFireDamage: 0, friendlyFireKills: 0 },
        kite: kiteOff,
      },
      b: {
        rows: [],
        buildings: [{ buildingIndex: 0, bid: 79, name: '瞭望箭塔', placement: 'front', alive: false, hp: 0, maxHp: 700, cost: bldCost, lostCost: bldCost, damageDealt: 0, friendlyFireDamage: 0, friendlyFireKills: 0, shotsFired: 1, shotsHit: 0, strayHits: 0, garrisonInitial: 2, garrisonEjected: 2, relicCount: 0 }],
        garrison: [{ sourceType: 'building', garrisonGroupIndex: 0, unitMaxHp: 35, buildingIndex: 0, bid: 79, uid: 24, name: '弩手', initial: 2, shelteredAlive: 0, ejected: 2, ejectedAlive: 0, lost: 2, alive: 0, hp: 0, maxHpTotal: 70, lostCost: { Food: 0, Wood: 50, Gold: 90, Stone: 0, total: 140 }, damageDealt: 0, friendlyFireDamage: 0, friendlyFireKills: 0, shotsFired: 0, shotsHit: 0, strayHits: 0 }],
        total: { initial: 3, spawned: 0, lost: 3, alive: 0, hp: 0, maxHpTotal: 770, lostCost: bLost, damageDealt: 0, hasDismount: false, dismountedAlive: 0, dismountedTotal: 0, mountedLostCost: bLost, aliveMaxHpTotal: 0, friendlyFireDamage: 0, friendlyFireKills: 0 },
        kite: kiteOff,
      },
    };
    const vm = buildSim2dReplayViewModel({ kind: 'mixed', summary, replay, aRows, bRows: [], aCivZh: '法兰克', bCivZh: '不列颠' });
    expect(vm.markers.find((m) => m.kind === 'building-collapsed')).toMatchObject({ frameIndex: 1, t: 10.05, label: 'B 瞭望箭塔倒塌 · 驻军弹出（2 人） 10.05s' });
    expect(vm.markers.find((m) => m.kind === 'first-kill')).toMatchObject({ frameIndex: 1, t: 10.05 });
    expect(getSim2dFrameMetrics(vm, 1).b).toMatchObject({ buildingsAlive: 0, garrisonEjected: 2, garrisonEjectedAlive: 2 });
  });
});

describe('同帧多伤固定帧夹具', () => {
  it('三帧内同帧两份伤害只记一次下降画面，反向同刻两向各得一次 0.5', () => {
    // 只验证下降帧的消费。B 在两次采样之间受到两份伤害，回放中只保留合计后的生命。
    const frameCount = 3, unitCount = 2;
    const unitFrames = new Float32Array(frameCount * unitCount * SIM2D_UNIT_FRAME_STRIDE);
    const remainingB = 60 - 15 - 15;
    const rowHp = new Float64Array([192, 60, 155, remainingB, 155, remainingB]);
    rowHp.forEach((hp, i) => {
      unitFrames[i * SIM2D_UNIT_FRAME_STRIDE + 3] = hp / (i % 2 === 0 ? 192 : 60);
      unitFrames[i * SIM2D_UNIT_FRAME_STRIDE + 4] = SIM2D_UNIT_STATE.Idle;
    });
    const replay: Sim2dReplay = {
      bounds: { minX: -5, maxX: 5, minY: -5, maxY: 5 }, frameCount, unitCount, aRowCount: 1, bRowCount: 1,
      units: [
        { id: 0, side: 'a', rowIndex: 0, uid: 569, name: '游侠', maxHp: 192, collisionRadius: 0.4, outlineRadius: 0.4, ranged: false, rng: 0, cost: { Food: 60, Gold: 75 }, costTotal: 135 },
        { id: 1, side: 'b', rowIndex: 0, uid: 359, name: '戟兵', maxHp: 60, collisionRadius: 0.4, outlineRadius: 0.4, ranged: false, rng: 0, cost: { Food: 35, Wood: 25 }, costTotal: 60 },
      ],
      times: new Float64Array([0, 0.5, 1.0]), unitFrames,
      rowAlive: new Uint16Array(frameCount * unitCount).fill(1), rowHp,
      projFrameOffsets: new Uint32Array(frameCount + 1), projectiles: new Float32Array(0),
      effectFrameOffsets: new Uint32Array(frameCount + 1), effects: new Float32Array(0),
      events: [],
    };
    // 同帧多伤合并：两向各恰一次 0.5，不多不少；1.0 秒不变帧不产生新点。
    expect(sampleSim2dOneHitTimes(replay, 'a')).toEqual([0.5]);
    expect(sampleSim2dOneHitTimes(replay, 'b')).toEqual([0.5]);
    expect(countSim2dOneHitDrops(replay, 'a')).toBe(1);
    expect(countSim2dOneHitDrops(replay, 'b')).toBe(1);
  });
});

describe('1v1 掉血采样镜像固定夹具', () => {
  it('战象镜像 60.8 秒两向各 31 点，0.8/30.8/60.8 精确保留且不截断', () => {
    const rows = () => [buildSim2dRowInput(getRes(558, 'Persians', 'f'), 1)];
    const res = mustOk(runSim2d({ a: rows(), b: rows(), options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true } }));
    expect(res.summary.status).toBe('draw');
    expect(res.summary.duration).toBeCloseTo(60.8, 1);
    for (const side of ['a', 'b'] as const) {
      const hits = sampleSim2dOneHitTimes(res.replay!, side);
      expect(hits).toHaveLength(31);
      expect(countSim2dOneHitDrops(res.replay!, side)).toBe(31);
      expect(hits[0]).toBeCloseTo(0.8, 6);
      expect(hits[15]).toBeCloseTo(30.8, 6);
      expect(hits[30]).toBeCloseTo(60.8, 6);
      expect(hits[1]! - hits[0]!).toBeCloseTo(2.0, 6);
    }
  });

  it('孟加拉去化学镜像 145.4 秒原始 73 抽 60，2.1/73.9/145.4 精确保留', () => {
    const techs = [833, 435, 39, 199, 211, 200, 212, 201, 219, 93];
    const rows = () => [buildSim2dRowInput(getRes(875, 'Bengalis', techs), 1)];
    const res = mustOk(runSim2d({ a: rows(), b: rows(), options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true } }));
    expect(res.summary.status).toBe('draw');
    expect(res.summary.duration).toBeCloseTo(145.4, 1);
    for (const side of ['a', 'b'] as const) {
      const raw = countSim2dOneHitDrops(res.replay!, side);
      expect(raw).toBe(73);
      const hits = sampleSim2dOneHitTimes(res.replay!, side);
      expect(hits).toHaveLength(60);
      expect(hits[0]).toBeCloseTo(2.1, 6);
      expect(hits[hits.length - 1]).toBeCloseTo(145.4, 6);
      expect(hits.some((t) => Math.abs(t - 73.9) < 1e-6)).toBe(true);
      // 抽样单调不减且落在原始时间范围内。
      for (let i = 1; i < hits.length; i++) expect(hits[i]!).toBeGreaterThanOrEqual(hits[i - 1]!);
    }
  });

  it('不超过 60 个原始下降时不抽样、逐帧原样返回', () => {
    const [aRows, bRows] = [[buildSim2dRowInput(getRes(569, 'Franks', 'f'), 1)], [buildSim2dRowInput(getRes(359, 'Japanese', 'f'), 1)]];
    const res = mustOk(runSim2d({ a: aRows, b: bRows, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true } }));
    const hitsA = sampleSim2dOneHitTimes(res.replay!, 'a');
    const hitsB = sampleSim2dOneHitTimes(res.replay!, 'b');
    expect(hitsA).toEqual([0.5, 2.4, 4.3, 6.2].map((t) => expect.closeTo(t, 6)));
    expect(hitsB).toEqual([0.5, 2.8, 5].map((t) => expect.closeTo(t, 6)));
    expect(countSim2dOneHitDrops(res.replay!, 'a')).toBe(hitsA.length);
    expect(countSim2dOneHitDrops(res.replay!, 'b')).toBe(hitsB.length);
  });
});

describe('issue 2611: high-ground passive attribution matrix & physics parity', () => {
  const matchups: ReadonlyArray<readonly [string, string]> = [
    ['Georgians', 'Hindustanis'],
    ['Hindustanis', 'Georgians'],
    ['Tatars', 'Britons'],
    ['Georgians', 'Tatars'],
    ['Tatars', 'Georgians'],
    ['Georgians', 'Georgians'],
    ['Tatars', 'Tatars'],
  ];
  const elevations: readonly Sim2dElevation[] = ['flat', 'a', 'b'];

  it('matches createElevationContext multipliers and attributes high-ground passives to the high side across all 21 cases', () => {
    for (const [civA, civB] of matchups) {
      for (const el of elevations) {
        const view = buildDuelBattleEnvView({
          env: { elevation: el, terrain: 'open', staggered: 'none' },
          isOneVOne: false,
          sideA: { civ: civA, age: 4 },
          sideB: { civ: civB, age: 4 },
        });
        const ctx = createElevationContext({ elevation: el, elevationModifiers: view.elevationModifiers });
        const label = `${civA} vs ${civB} (el=${el})`;
        expect(view.kAB, `${label} kAB`).toBe(ctx.kAB);
        expect(view.kBA, `${label} kBA`).toBe(ctx.kBA);

        if (el === 'flat') {
          expect(view.highMult, label).toBe(1);
          expect(view.lowMult, label).toBe(1);
          expect(view.lowDefMod, label).toBe(0);
          expect(view.hasHighDefPassive, label).toBe(false);
          expect(view.hasHighAtkPassive, label).toBe(false);
          expect(view.statusPillLabel, label).toBeNull();
          continue;
        }

        const highCiv = el === 'a' ? civA : civB;
        if (highCiv === 'Georgians') {
          expect(view.lowMult, label).toBe(0.6);
          expect(view.lowDefMod, label).toBe(-0.15);
          expect(view.hasHighDefPassive, label).toBe(true);
          expect(view.hasHighAtkPassive, label).toBe(false);
          expect(view.statusPillLabel, label).toBe('格鲁吉亚高地 -40% 承伤');
          expect(view.barSummaryLine, label).toContain('×0.60（格鲁吉亚 -40%）');
          expect(view.envAndMultPhrase, label).toContain('格鲁吉亚承伤 ×0.60');
          expect(view.shareEnvPhrase, label).toContain('承伤×0.60');
          expect(view.canvasTopHighDesktop, label).toContain('格鲁吉亚承伤 ×0.60');
          expect(view.canvasTopLowDesktop, label).toContain('×0.60');
        } else if (highCiv === 'Tatars') {
          expect(view.highMult, label).toBe(1.5);
          expect(view.lowMult, label).toBe(0.75);
          expect(view.lowDefMod, label).toBe(0);
          expect(view.hasHighAtkPassive, label).toBe(true);
          expect(view.hasHighDefPassive, label).toBe(false);
          expect(view.statusPillLabel, label).toBe('鞑靼高地 +50%');
          expect(view.barSummaryLine, label).toContain('鞑靼 +50%');
          expect(view.barSummaryLine, label).not.toContain('-40%');
          expect(view.envAndMultPhrase, label).not.toContain('承伤');
          expect(view.shareEnvPhrase, label).not.toContain('承伤×0.60');
        } else {
          expect(view.highMult, label).toBe(1.25);
          expect(view.lowMult, label).toBe(0.75);
          expect(view.lowDefMod, label).toBe(0);
          expect(view.hasHighDefPassive, label).toBe(false);
          expect(view.hasHighAtkPassive, label).toBe(false);
          expect(view.statusPillLabel, label).toBe('已生效 · 链接保留');
          expect(view.barSummaryLine, label).toContain('×0.75');
          expect(view.barSummaryLine, label).not.toContain('格鲁吉亚');
          expect(view.barSummaryLine, label).not.toContain('印度斯坦 -40%');
          expect(view.barSummaryLine, label).not.toContain('鞑靼');
          expect(view.shareEnvPhrase, label).not.toContain('承伤×0.60');
        }
      }
    }
  });
});
