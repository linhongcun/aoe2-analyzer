import { readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error scripts/check-layers.mjs is a native Node ESM module without declaration.
import { parseImports, ROOT, sourceFiles } from '../../scripts/check-layers.mjs';
import { CORE } from '../../src/data/core';
import { RETREAT_CAP } from '../../src/domain/contactKite';
import { runSim2d, SIM2D_DEFAULT_SEED, SIM2D_MAX_PER_SIDE } from '../../src/domain/sim2d/index';
import { tradeLosses } from '../../src/domain/trade';
import { unitTrainCount } from '../../src/domain/trainBatch';
import { isUnavail, resolve, type Resolved } from '../../src/features/duel/logic/duelSide';
import { buildDuelBattleEnvView, buildDuelEnvShareNote } from '../../src/features/duel/logic/duelEnvView';
import {
  buildSim2dGroupTimeline,
  buildSim2dKiteSummary,
  buildSim2dRowInput,
  computeSim2dEngagedSeconds,
  deriveSim2dOpeningSummary,
  DUEL_SIM2D_BATCH_RUNS,
  formatSim2dFallback,
  formatSim2dWorkerErrorFallback,
  MIXED_ENGINE_MODEL_LABEL,
  nextRandomSeed,
  sampleSim2dOneHitTimes,
} from '../../src/features/duel/logic/sim2dAdapter';
import { buildShareNote } from '../../src/features/duel/components/DuelResults';
import { SIM2D_PALETTE_TOKENS } from '../../src/features/duel/logic/sim2dPalette';
import { buildSim2dSpecialBundle } from '../../src/features/duel/logic/sim2dSpecialAdapter';
import { alignEventFrame, buildSim2dReplayViewModel, deriveSim2dPhase, getSim2dFrameMetrics } from '../../src/features/duel/logic/sim2dViewModel';
import { formatShareBuildingTag, formatShareSideWithBuildings } from '../../src/features/duel/logic/sim2dAdapter';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { buildMixedSimBuildings } from '../../src/features/duel/logic/mixedBuildingsSanitize';
import { ctx, trees } from './helpers';

const byId = CORE.unitById;

function getRes(uid: number, civ: string, techs: 'f' | 'c' | number[] = 'f', age = 4): Resolved {
  const r = resolve(ctx, byId, { uid, civ, age, ageSet: true, techs }, uid);
  if (isUnavail(r)) throw new Error(`Unit ${uid} unavailable for ${civ}`);
  return r;
}

describe('issue 2016: home bundle static isolation & tokens.css 14 canvas variables', () => {
  it('forbids static reachability from protected home/shared entries to src/domain/sim2d/*', () => {
    const adj = new Map<string, string[]>();
    for (const absFile of sourceFiles() as string[]) {
      const edges = parseImports(absFile) as { from: string; to: string | null; typeOnly: boolean; dynamic: boolean }[];
      for (const e of edges) {
        if (e.typeOnly || e.dynamic || !e.to) continue;
        let list = adj.get(e.from);
        if (!list) {
          list = [];
          adj.set(e.from, list);
        }
        list.push(e.to);
      }
    }
    const protectedEntries = [
      'src/main.tsx',
      'src/app/App.tsx',
      'src/features/home/components/Home.tsx',
      'src/domain/realCost.ts',
      'src/domain/simulator.ts',
    ];
    for (const entry of protectedEntries) {
      const seen = new Set<string>([entry]);
      const queue = [entry];
      const hits: string[] = [];
      while (queue.length) {
        const cur = queue.shift()!;
        for (const next of adj.get(cur) ?? []) {
          if (next.startsWith('src/domain/sim2d/')) hits.push(`${cur} -> ${next}`);
          if (!seen.has(next)) {
            seen.add(next);
            queue.push(next);
          }
        }
      }
      expect(hits, entry).toEqual([]);
    }
  });

  it('verifies all 20 canvas palette tokens exist in both :root and dark theme of tokens.css & share note length <= 62', () => {
    const css = readFileSync(resolvePath(ROOT, 'src/shared/styles/tokens.css'), 'utf8');
    const darkIdx = css.indexOf(":root[data-theme='dark']");
    expect(darkIdx).toBeGreaterThan(0);
    const lightBlock = css.slice(0, darkIdx);
    const darkBlock = css.slice(darkIdx);
    const vars = Object.values(SIM2D_PALETTE_TOKENS);
    expect(vars).toHaveLength(20);
    for (const cssVar of vars) {
      expect(lightBlock, `light ${cssVar}`).toContain(`${cssVar}:`);
      expect(darkBlock, `dark ${cssVar}`).toContain(`${cssVar}:`);
    }
    const worstEnv = buildDuelBattleEnvView({
      env: { elevation: 'a', terrainFormation: 'chokepoint' },
      isOneVOne: false,
      sideA: { civ: 'Georgians', age: 4 },
      sideB: { civ: 'Tatars', age: 4 },
    });
    const note = buildDuelEnvShareNote('sim2d', true, 999999, false, true, worstEnv);
    expect(note.length).toBeLessThanOrEqual(62);
    const tatarEnv = buildDuelBattleEnvView({
      env: { elevation: 'b', terrainFormation: 'staggered' },
      isOneVOne: false,
      sideA: { civ: 'Britons', age: 4 },
      sideB: { civ: 'Tatars', age: 4 },
    });
    expect(buildDuelEnvShareNote('sim2d', true, 123456, true, true, tatarEnv).length).toBeLessThanOrEqual(62);
  });
});

describe('issue 2016: sim2dAdapter, perUnitCost parity, ballistics/guidance & 13-field kite adapter', () => {
  it('matches perUnitCost on pair-trained unit and exact TradeRow parity on 17v27', () => {
    const pairUnit = CORE.units.find((u) => unitTrainCount(u) > 1 && u.civs.length > 0);
    expect(pairUnit).toBeDefined();
    const pairRes = getRes(pairUnit!.id, pairUnit!.civs[0]!);
    const tc = unitTrainCount(pairRes.owner);
    const rowPair = buildSim2dRowInput(pairRes, 10);
    expect(tc).toBeGreaterThan(1);
    for (const [k, v] of Object.entries(pairRes.training.price.cost)) {
      if (v === undefined) continue;
      expect((rowPair.fighter.cost as Record<string, number>)[k]).toBe(Math.round((v / tc) * 1000) / 1000);
    }

    const pal = getRes(569, 'Franks', 'c');
    const halb = getRes(359, 'Bulgarians', 'c');
    const aRows = [buildSim2dRowInput(pal, 17)];
    const bRows = [buildSim2dRowInput(halb, 27)];
    const res = runSim2d({ a: aRows, b: bRows, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true } });
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;

    const vm = buildSim2dReplayViewModel({
      kind: 'group',
      summary: res.summary,
      replay: res.replay!,
      aRows,
      bRows,
      aCivZh: '法兰克',
      bCivZh: '保加利亚',
    });
    const lastMetrics = getSim2dFrameMetrics(vm, res.replay!.frameCount - 1);
    const trade = tradeLosses({
      na: 17,
      nb: 27,
      aAlive: res.summary.a.total.alive,
      bAlive: res.summary.b.total.alive,
      costA: pal.training.price.cost,
      costB: halb.training.price.cost,
      trainCountA: unitTrainCount(pal.owner),
      trainCountB: unitTrainCount(halb.owner),
    });
    expect(lastMetrics.a.alive).toBe(res.summary.a.total.alive);
    expect(lastMetrics.b.alive).toBe(res.summary.b.total.alive);
    expect(lastMetrics.a.hp).toBe(res.summary.a.total.hp);
    expect(lastMetrics.b.hp).toBe(res.summary.b.total.hp);
    expect(lastMetrics.a.lostTotal).toBe(trade.a.total);
    expect(lastMetrics.b.lostTotal).toBe(trade.b.total);
    expect(buildSim2dGroupTimeline(res.replay!).at(-1)).toEqual([res.summary.duration, res.summary.a.total.alive, res.summary.b.total.alive]);
    expect(computeSim2dEngagedSeconds(res.replay!, 'a', 0)).toBeGreaterThan(0);
    expect(DUEL_SIM2D_BATCH_RUNS).toBe(10);
    const rSeed = nextRandomSeed(SIM2D_DEFAULT_SEED);
    expect(rSeed).toBeGreaterThanOrEqual(1000);
    expect(rSeed).not.toBe(SIM2D_DEFAULT_SEED);
  });

  it('passes ballistics and projectileGuidance accurately in duelSide resolve()', () => {
    // Full-tech Briton Arbalester -> ballistics true
    const arb = getRes(492, 'Britons', 'f');
    expect(arb.sel.has(93)).toBe(true);
    expect(arb.F.contact?.ballistics).toBe(true);

    // Siege Onager (588) -> ballistics false
    const so = getRes(588, 'Celts', 'f');
    expect(so.F.contact?.ballistics).toBe(false);

    // Saxon Huskarl (2705, charge-only) -> ballistics false
    const sax = getRes(2705, 'Saxons', 'f');
    expect(sax.sel.has(93)).toBe(false);
    expect(sax.F.contact?.ballistics).toBe(false);

    // Portuguese Arquebus (573) on Bombard Cannon (36) -> projectileGuidance true
    const portBbc = getRes(36, 'Portuguese', 'f');
    expect(portBbc.F.contact?.projectileGuidance).toBe(true);

    // Spanish Cannon Galleon (420 / 691) -> projectileGuidance true
    expect(getRes(420, 'Spanish', 'f').F.contact?.projectileGuidance).toBe(true);
    expect(getRes(691, 'Spanish', 'f').F.contact?.projectileGuidance).toBe(true);
  });

  it('derives 1v1 opening summary (1 volley for Chinese Light Cav vs Teuton BBC) and blind zone markers', () => {
    const lc = getRes(546, 'Chinese', 'f');
    const bbc = getRes(36, 'Teutons', 'f');
    const aRows = [buildSim2dRowInput(lc, 1)];
    const bRows = [buildSim2dRowInput(bbc, 1)];
    const res = runSim2d({ a: aRows, b: bRows, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true } });
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;

    const vm = buildSim2dReplayViewModel({ kind: 'one', summary: res.summary, replay: res.replay!, aRows, bRows, aCivZh: '中国', bCivZh: '条顿' });
    expect(vm.opening).not.toBeNull();
    expect(vm.opening?.side).toBe('b');
    expect(vm.opening?.volleys).toBe(1);

    const blindMarker = vm.markers.find((m) => m.kind === 'min-range-enter');
    expect(blindMarker).toBeDefined();
    expect(getSim2dFrameMetrics(vm, blindMarker!.frameIndex).blindSide).toBe('b');
    expect(sampleSim2dOneHitTimes(res.replay!, 'a').length).toBeGreaterThan(0);

    // Pure melee opening -> null
    const pal = getRes(569, 'Franks', 'f');
    const halb = getRes(359, 'Japanese', 'f');
    const meleeRes = runSim2d({ a: [buildSim2dRowInput(pal, 1)], b: [buildSim2dRowInput(halb, 1)], options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true } });
    expect(meleeRes.status).toBe('ok');
    if (meleeRes.status === 'ok') {
      expect(deriveSim2dOpeningSummary(meleeRes.summary, [buildSim2dRowInput(pal, 1)], [buildSim2dRowInput(halb, 1)])).toBeNull();
    }
  });

  it('keeps opening volleys stable for secondary-projectile units in 1v1 and group battles', () => {
    const runSpecial = (a: { resolved: Resolved; count: number }, b: { resolved: Resolved; count: number }) => {
      const bundle = buildSim2dSpecialBundle(ctx, [a], [b]);
      const res = runSim2d({
        a: bundle.a,
        b: bundle.b,
        options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, enabledHookIds: bundle.enabledHookIds },
      });
      expect(res.status).toBe('ok');
      if (res.status !== 'ok') throw new Error('expected ok');
      return { bundle, opening: deriveSim2dOpeningSummary(res.summary, bundle.a, bundle.b) };
    };

    const one = runSpecial({ resolved: getRes(1003, 'Portuguese', 'f'), count: 1 }, { resolved: getRes(567, 'Goths', 'f'), count: 1 });
    expect(one.bundle.enabledHookIds).toContain('secondary-projectile');
    expect(one.opening).toMatchObject({ side: 'a', volleys: 2 });
    expect(one.opening?.duration).toBeCloseTo(6.9, 6);

    const group = runSpecial({ resolved: getRes(559, 'Chinese', 'f'), count: 5 }, { resolved: getRes(569, 'Franks', 'f'), count: 8 });
    expect(group.bundle.enabledHookIds).toContain('secondary-projectile');
    // 近战前摇归零后游侠接敌提前 0.70s，诸葛弩先手窗口由 5.4s 收敛至 4.7s（2 轮齐射）
    expect(group.opening).toMatchObject({ side: 'a', volleys: 2 });
    expect(group.opening?.duration).toBeCloseTo(4.7, 6);
  });

  it('builds complete 13-field KiteSummary for single kite, 40-tile cap, dual disengage & mixed cleared front', () => {
    const hmc = getRes(2701, 'Franks', 'f');
    const halb = getRes(359, 'Franks', 'f');
    const hca = getRes(474, 'Magyars', 'f');
    const etk = getRes(554, 'Teutons', 'f');
    const arb = getRes(492, 'Britons', 'f');

    // 1. Single kite (un-capped)
    const rSingle = runSim2d({ a: [buildSim2dRowInput(hmc, 25)], b: [buildSim2dRowInput(halb, 35)], options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true, kite: { a: true } } });
    expect(rSingle.status).toBe('ok');
    if (rSingle.status === 'ok') {
      const ks = buildSim2dKiteSummary(rSingle.summary, [buildSim2dRowInput(hmc, 25)], [buildSim2dRowInput(halb, 35)], rSingle.replay);
      expect(ks.a).toMatchObject({ enabled: true, triggered: true, retreatCap: RETREAT_CAP, hadMeleeFront: false, rangedName: hmc.u.zh });
      expect(ks.a.moveWindowSeconds).toBeGreaterThan(0);
    }

    // 2. 40-tile cap hit
    const rCap = runSim2d({ a: [buildSim2dRowInput(hca, 15)], b: [buildSim2dRowInput(etk, 30)], options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true, kite: { a: true } } });
    expect(rCap.status).toBe('ok');
    if (rCap.status === 'ok') {
      const aR = [buildSim2dRowInput(hca, 15)];
      const bR = [buildSim2dRowInput(etk, 30)];
      const ks = buildSim2dKiteSummary(rCap.summary, aR, bR, rCap.replay);
      expect(ks.a.capHit).toBe(true);
      expect(ks.a.retreated).toBe(RETREAT_CAP);
      const vm = buildSim2dReplayViewModel({ kind: 'group', summary: rCap.summary, replay: rCap.replay!, aRows: aR, bRows: bR, aCivZh: '马扎尔', bCivZh: '条顿' });
      expect(vm.retreatCapLines.some((l) => l.side === 'a' && l.hit)).toBe(true);
    }

    // 3. Dual kite disengaged
    const rDis = runSim2d({ a: [buildSim2dRowInput(hca, 20)], b: [buildSim2dRowInput(arb, 30)], options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true, kite: { a: true, b: true } } });
    expect(rDis.status).toBe('ok');
    if (rDis.status === 'ok') {
      const aR = [buildSim2dRowInput(hca, 20)];
      const bR = [buildSim2dRowInput(arb, 30)];
      const ks = buildSim2dKiteSummary(rDis.summary, aR, bR, rDis.replay);
      expect(rDis.summary.status).toBe('disengaged');
      expect(ks.disengagedAt).toBe(rDis.summary.keyTimes.disengagedAt);
      const vm = buildSim2dReplayViewModel({ kind: 'group', summary: rDis.summary, replay: rDis.replay!, aRows: aR, bRows: bR, aCivZh: '马扎尔', bCivZh: '不列颠' });
      expect(deriveSim2dPhase(vm, rDis.replay!.frameCount - 1).label).toBe('双方脱离接战');
    }

    // 4. Mixed melee front cleared -> ranged kite activated + upward frame alignment
    const mh = getRes(871, 'Magyars', []);
    const aMix = [buildSim2dRowInput(mh, 4), buildSim2dRowInput(hca, 12)];
    const bMix = [buildSim2dRowInput(halb, 40)];
    const rMix = runSim2d({ a: aMix, b: bMix, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true, kite: { a: true } } });
    expect(rMix.status).toBe('ok');
    if (rMix.status === 'ok') {
      const ks = buildSim2dKiteSummary(rMix.summary, aMix, bMix, rMix.replay);
      expect(ks.a.hadMeleeFront).toBe(true);
      expect(ks.a.clearedFrontNames).toContain(mh.u.zh);
      const vm = buildSim2dReplayViewModel({ kind: 'mixed', summary: rMix.summary, replay: rMix.replay!, aRows: aMix, bRows: bMix, aCivZh: '马扎尔', bCivZh: '法兰克' });
      for (const m of vm.markers) {
        expect(vm.replay.times[m.frameIndex]).toBe(m.t);
      }
      for (const ev of rMix.replay!.events) {
        const f = alignEventFrame(rMix.replay!.times, ev.t);
        expect(rMix.replay!.times[f]!).toBeGreaterThanOrEqual(ev.t - 1e-6);
      }
    }

    // Fallback notice formatter uses dynamic SIM2D_MAX_PER_SIDE
    const fb = formatSim2dFallback({ status: 'fallback', reason: 'over-unit-cap', message: 'over cap', limit: SIM2D_MAX_PER_SIDE }, 150, 150);
    expect(fb).toMatchObject({ kind: 'over-unit-cap', limit: SIM2D_MAX_PER_SIDE, na: 150, nb: 150 });

    // issue 2044: three-state worker-error notice, MIXED_ENGINE_MODEL_LABEL & buildShareNote attribution
    const weTimeout = formatSim2dWorkerErrorFallback('2D 仿真超时（10000ms），已重置 Worker', 120, 120, true);
    expect(weTimeout).toMatchObject({ kind: 'worker-error', reason: 'worker-error', isTimeout: true, limit: 120, na: 120, nb: 120 });
    const weRuntime = formatSim2dWorkerErrorFallback('Worker runtime crash', 120, 120, false);
    expect(weRuntime).toMatchObject({ kind: 'worker-error', reason: 'worker-error', isTimeout: false, limit: 120, na: 120, nb: 120 });
    expect(formatSim2dWorkerErrorFallback('request timeout', 10, 10).isTimeout).toBe(true);
    expect(MIXED_ENGINE_MODEL_LABEL).toEqual({
      sim2d: '开阔平地 2D 逐单位仿真',
      'analytic-fallback': '开阔平地快速解析模型',
      'static-fallback': '静态对照回落',
    });
    const shareWorker = buildShareNote('analytic-fallback', false, 188329, true, false, null, 'worker-error');
    expect(shareWorker).toBe('快速解析估算（2D 后台推演超时或异常回落；开阔平地近似，不含友伤）；不含建筑与治疗。');
    expect(shareWorker).not.toContain('超 2D 上限');
    const shareStaticWorker = buildShareNote('static-fallback', false, 188329, true, false, null, 'worker-error');
    expect(shareStaticWorker).toContain('2D 后台推演超时或异常回落');
  });

  it('issue 2075: validates building share note <= 62 chars, rowIndex < 0 frame metrics parity, blind zone & batch forwarding', () => {
    const worstEnv = buildDuelBattleEnvView({
      env: { elevation: 'a', terrainFormation: 'chokepoint' },
      isOneVOne: false,
      sideA: { civ: 'Georgians', age: 4 },
      sideB: { civ: 'Tatars', age: 4 },
    });
    const worstNote = buildDuelEnvShareNote('sim2d', true, 999999, false, true, worstEnv, undefined, 'A3建筑45驻·B3建筑45驻');
    expect(worstNote.length).toBeLessThanOrEqual(62);
    expect(buildDuelEnvShareNote('sim2d', false, 188329, true, false, null, undefined, 'A2建筑25驻').length).toBeLessThanOrEqual(62);
    expect(buildDuelEnvShareNote('analytic-fallback', false, 188329, true, false, null, 'over-unit-cap', 'A1建筑').length).toBeLessThanOrEqual(62);
    expect(buildDuelEnvShareNote('analytic-fallback', false, 188329, true, false, null, 'worker-error', 'A1建筑').length).toBeLessThanOrEqual(62);
    expect(buildDuelEnvShareNote('static-fallback', false, 188329, true, false, null, 'zero-speed-unreachable', 'A1建筑').length).toBeLessThanOrEqual(62);

    // Side A 12 Paladins vs Side B Watch Tower (no Murder Holes -> minRange=1) + 5 Crossbowmen (rowIndex === -1 on Side B)
    const vA = resolveMixedSide(ctx, CORE, { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '12' }] }, 'a');
    const vB = resolveMixedSide(
      ctx,
      CORE,
      { civ: 'Britons', age: '4', techs: [], rows: [], buildings: [{ bid: '79', pos: 'front', garrison: [{ uid: '24', qty: '5', entry: 'enter' }] }] },
      'b',
    );
    expect(vA.errors).toEqual([]);
    expect(vB.errors).toEqual([]);
    const aRows = [buildSim2dRowInput(vA.rows[0]!.resolved!, 12)];
    const bldgs = buildMixedSimBuildings(vA, vB);
    expect(bldgs?.b).toHaveLength(1);
    const res = runSim2d({ a: aRows, b: [], buildings: bldgs, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true } });
    expect(res.status).toBe('ok');
    if (res.status !== 'ok' || !res.replay) return;

    const vm = buildSim2dReplayViewModel({
      kind: 'mixed',
      summary: res.summary,
      replay: res.replay,
      aRows,
      bRows: [],
      aCivZh: '法兰克',
      bCivZh: '不列颠',
    });
    expect(vm.hasBuildings).toBe(true);
    expect(vm.hasAnyBuildingMinRange).toBe(true);
    // No false first-kill at frame 1 (0.1s)
    const firstKill = vm.markers.find((m) => m.kind === 'first-kill');
    if (firstKill) expect(firstKill.frameIndex).toBeGreaterThan(1);
    // Collapsed building + ejected garrison merged into single building-collapsed marker
    const collapseMarkers = vm.markers.filter((m) => m.kind === 'building-collapsed');
    expect(collapseMarkers).toHaveLength(1);
    expect(collapseMarkers[0]!.label).toContain('爆塔弹兵（5人）');

    // Frame 0 & last frame parity + zero Side A pollution from Side B rowIndex === -1 entities
    const m0 = getSim2dFrameMetrics(vm, 0);
    expect(m0.a.rows[0]!.alive).toBe(12);
    expect(m0.b.alive).toBe(6); // 1 Watch Tower + 5 sheltered Crossbowmen
    expect(m0.b.buildingsAlive).toBe(1);
    expect(m0.b.garrisonSheltered).toBe(5);
    const mLast = getSim2dFrameMetrics(vm, res.replay.frameCount - 1);
    expect(mLast.a.alive).toBe(res.summary.a.total.alive);
    expect(mLast.b.alive).toBe(res.summary.b.total.alive);
    expect(mLast.a.hp).toBeCloseTo(res.summary.a.total.hp, 4);
    expect(mLast.b.hp).toBeCloseTo(res.summary.b.total.hp, 4);
    expect(mLast.a.lostTotal).toBeCloseTo(res.summary.a.total.lostCost.total, 2);
    expect(mLast.b.lostTotal).toBeCloseTo(res.summary.b.total.lostCost.total, 2);
    expect(formatShareBuildingTag(res.summary.a, res.summary.b)).toBe('B1建筑5驻');
    expect(formatShareSideWithBuildings(res.summary.b)).toContain('0/1建');

    // Regression guard: useSim2dBatch forwards buildings to Sim2dBatchInput
    const hookSrc = readFileSync(resolvePath(ROOT, 'src/features/duel/hooks/useSim2dEngine.ts'), 'utf8');
    expect(hookSrc).toContain('...(simInput.buildings ? { buildings: simInput.buildings } : {})');
    void trees;
  });
});
