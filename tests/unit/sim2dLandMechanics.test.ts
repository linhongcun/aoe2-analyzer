import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import treesRaw from '../../data/game/trees.json';
import type { Trees } from '../../src/domain/types';
import { isOrganGunScatter } from '../../src/domain/duelUnmodeledMeta';
import { checkSim2dEligibility } from '../../src/domain/sim2d/eligibility';
import { runSim2d, runSim2dBatch } from '../../src/domain/sim2d/engine';
import { augmentBatchSampleWithBuildings, augmentBatchSummaryWithBuildings } from '../../src/domain/sim2d/buildingSummary';
import { SIM2D_DEFAULT_SEED, type Sim2dCombatBreakdown, type Sim2dSummary } from '../../src/domain/sim2d/types';
import { makeSimContext } from '../../src/domain/simulator';
import { projectSubformUnit } from '../../src/domain/unitForm';
import { isUnavail, resolve, selectedTechsOf } from '../../src/features/duel/logic/duelSide';
import { buildMixedSimSetup } from '../../src/features/duel/logic/mixedBuildingsSanitize';
import { buildMixedBattleEnvView } from '../../src/features/duel/logic/duelEnvView';
import { buildMixedSummaryViewModel, mixedSideInvestment } from '../../src/features/duel/logic/duelInvestment';
import { buildDuelMechLedgerModel } from '../../src/features/duel/logic/duelMechLedgerView';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { computeGarrisonDeathTimeline } from '../../src/features/duel/logic/sim2dGarrisonTimeline';
import { buildSim2dSpecialBundle } from '../../src/features/duel/logic/sim2dSpecialAdapter';
import { buildSim2dReplayViewModel, getSim2dFrameMetrics } from '../../src/features/duel/logic/sim2dViewModel';

const trees = treesRaw as unknown as Trees;
const ctx = makeSimContext(CORE.techs, trees);
const mustResolve = (uid: number, civ: string, age: number, techs: 'f' | number[]) => {
  const r = resolve(ctx, CORE.unitById, { uid, civ, age, ageSet: true, techs }, uid);
  if (isUnavail(r)) throw new Error(`unavailable ${uid} ${civ}`);
  return r;
};
const breakdownSum = (bd: Sim2dCombatBreakdown) =>
  bd.primaryDirect.damage + bd.primaryStray.damage + bd.meleeSplash.damage + bd.meleePassThrough.damage +
  bd.chargeBlast.damage + bd.primaryPassThrough.damage + bd.secondaryDirect.damage + bd.secondaryPassThrough.damage + bd.otherEnemyDamage;

describe('issue 2628: sim2d land mechanics, combatBreakdown, ram garrison & symmetry', () => {
  it('excludes war chariot barrage 1980 from isOrganGunScatter while keeping 1001/1003', () => {
    const scatterIds: number[] = [];
    for (const u of CORE.units) {
      if (isOrganGunScatter(u)) scatterIds.push(u.id);
      if (u.form) {
        const sub = projectSubformUnit(u, u.form);
        if (isOrganGunScatter(sub)) scatterIds.push(sub.id);
      }
    }
    expect(scatterIds.sort((a, b) => a - b)).toEqual([1001, 1003]);
  });

  it('conserves combatBreakdown across Celts ram splash, Khmer double crossbow & Shu archer stray hits', () => {
    // Celts 5x548 vs Japanese 15x359 (no techs, no special hooks)
    const ram = mustResolve(548, 'Celts', 4, []);
    const halb = mustResolve(359, 'Japanese', 4, []);
    const bRam = buildSim2dSpecialBundle(ctx, [{ resolved: ram, count: 5 }], [{ resolved: halb, count: 15 }]);
    const rRam = runSim2d({ a: bRam.a, b: bRam.b, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, enabledHookIds: bRam.enabledHookIds } });
    expect(rRam.status).toBe('ok');
    if (rRam.status === 'ok') {
      const row = rRam.summary.a.rows[0]!;
      expect(row.combatBreakdown.primaryDirect).toEqual({ hits: 30, damage: 120 });
      expect(row.combatBreakdown.meleeSplash).toEqual({ hits: 195, damage: 780 });
      expect(breakdownSum(row.combatBreakdown)).toBeCloseTo(row.damageDealt, 9);
    }

    // Khmer 5x542 (T47/T93/T623) vs Japanese 15x359
    const scorp = mustResolve(542, 'Khmer', 4, [47, 93, 623]);
    const bKh = buildSim2dSpecialBundle(ctx, [{ resolved: scorp, count: 5 }], [{ resolved: halb, count: 15 }]);
    const rKh = runSim2d({ a: bKh.a, b: bKh.b, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, enabledHookIds: bKh.enabledHookIds } });
    expect(rKh.status).toBe('ok');
    if (rKh.status === 'ok') {
      const bd = rKh.summary.a.rows[0]!.combatBreakdown;
      expect(bd.primaryDirect).toEqual({ hits: 19, damage: 230.5 });
      expect(bd.primaryPassThrough).toEqual({ hits: 29, damage: 233.5 });
      expect(bd.secondaryDirect).toEqual({ hits: 17, damage: 146 });
      expect(bd.secondaryPassThrough).toEqual({ hits: 25, damage: 149.5 });
      expect(breakdownSum(bd)).toBeCloseTo(rKh.summary.a.rows[0]!.damageDealt, 9);
    }

    // Shu 5x492 (T47/T437/T1069) vs Japanese 15x359 — primaryStray separated and conserved
    const arb = mustResolve(492, 'Shu', 4, [47, 437, 1069]);
    const bShu = buildSim2dSpecialBundle(ctx, [{ resolved: arb, count: 5 }], [{ resolved: halb, count: 15 }]);
    for (const recordReplay of [false, true] as const) {
      const rShu = runSim2d({ a: bShu.a, b: bShu.b, options: { seed: SIM2D_DEFAULT_SEED, recordReplay, enabledHookIds: bShu.enabledHookIds } });
      expect(rShu.status).toBe('ok');
      if (rShu.status === 'ok') {
        const row = rShu.summary.a.rows[0]!;
        const bd = row.combatBreakdown;
        expect(bd.primaryDirect.hits + bd.primaryStray.hits + bd.secondaryDirect.hits).toBe(row.shotsHit);
        expect(breakdownSum(bd)).toBeCloseTo(row.damageDealt, 9);
        expect(bd.secondaryFired).toBeGreaterThan(0);
      }
    }
  });

  it('intercepts Ghulam pass-through targets with melee shield (5x1749 vs 15x1910)', () => {
    const ghulam = mustResolve(1749, 'Hindustanis', 4, 'f');
    const pagoda = mustResolve(1910, 'Jurchens', 4, []);
    const bundle = buildSim2dSpecialBundle(ctx, [{ resolved: ghulam, count: 5 }], [{ resolved: pagoda, count: 15 }]);
    const res = runSim2d({ a: bundle.a, b: bundle.b, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, enabledHookIds: bundle.enabledHookIds } });
    expect(res.status).toBe('ok');
    if (res.status === 'ok') {
      expect(res.summary.specialTelemetry!.b.meleeShieldBlocks).toBe(14);
      expect(res.summary.a.rows[0]!.damageDealt).toBeCloseTo(312, 6);
      expect(breakdownSum(res.summary.a.rows[0]!.combatBreakdown)).toBeCloseTo(312, 6);
    }
  });

  it('maintains strict mirror symmetry & side-swap symmetry for ram garrison ejection seeds', () => {
    const ram = mustResolve(548, 'Celts', 4, []);
    const u4 = mustResolve(4, 'Celts', 4, []);
    const u24 = mustResolve(24, 'Celts', 4, []);

    const runCase = (aOcc: typeof u4, bOcc: typeof u4, recordReplay: boolean) => {
      const bundle = buildSim2dSpecialBundle(
        ctx,
        [{ resolved: ram, count: 1, ramGarrison: { resolved: aOcc, countPerRam: 1 } }],
        [{ resolved: ram, count: 1, ramGarrison: { resolved: bOcc, countPerRam: 1 } }],
      );
      const out = runSim2d({ a: bundle.a, b: bundle.b, options: { seed: SIM2D_DEFAULT_SEED, recordReplay, enabledHookIds: bundle.enabledHookIds } });
      if (out.status !== 'ok') throw new Error(out.message);
      return out.summary;
    };

    for (const rec of [false, true]) {
      const m4 = runCase(u4, u4, rec);
      expect([m4.winner, m4.duration, m4.a.total.lostCost.total, m4.b.total.lostCost.total]).toEqual(['draw', 29.55, 305, 305]);

      const m24 = runCase(u24, u24, rec);
      expect([m24.winner, m24.duration, m24.a.total.lostCost.total, m24.b.total.lostCost.total]).toEqual(['draw', 29.55, 305, 305]);

      const a4b24 = runCase(u4, u24, rec);
      const a24b4 = runCase(u24, u4, rec);
      expect([a4b24.winner, a4b24.duration, Math.round(a4b24.b.total.hp)]).toEqual(['b', 23.55, 15]);
      expect([a24b4.winner, a24b4.duration, Math.round(a24b4.a.total.hp)]).toEqual(['a', 23.55, 15]);
    }
  });

  it('tracks building-free ram garrison frame conservation (120 / 11390), batch summary & eligibility guards', () => {
    const ram = mustResolve(548, 'Celts', 4, []);
    const halb = mustResolve(359, 'Celts', 4, []);
    const archer = mustResolve(4, 'Celts', 4, []);
    const bundle = buildSim2dSpecialBundle(
      ctx,
      [{ resolved: ram, count: 20, ramGarrison: { resolved: halb, countPerRam: 5 } }],
      [{ resolved: archer, count: 1 }],
    );
    const out = runSim2d({ a: bundle.a, b: bundle.b, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true, enabledHookIds: bundle.enabledHookIds } });
    expect(out.status).toBe('ok');
    if (out.status === 'ok' && out.replay) {
      const vm = buildSim2dReplayViewModel({
        kind: 'mixed', summary: out.summary, replay: out.replay, aRows: bundle.a, bRows: bundle.b, aCivZh: '凯尔特', bCivZh: '凯尔特',
      });
      for (const f of [0, Math.floor(out.replay.frameCount / 2), out.replay.frameCount - 1]) {
        const m = getSim2dFrameMetrics(vm, f);
        expect(m.a.initial).toBe(120);
        expect(m.a.alive).toBe(120);
        expect(m.a.garrisonSheltered).toBe(100);
        expect(m.a.hp).toBeCloseTo(m.a.rows[0]!.hp + 6000, 6);
      }
      expect(Math.round(getSim2dFrameMetrics(vm, out.replay.frameCount - 1).a.hp)).toBe(11390);
    }

    const batch = runSim2dBatch({ a: bundle.a, b: bundle.b, baseSeed: SIM2D_DEFAULT_SEED, runs: 2, options: { enabledHookIds: bundle.enabledHookIds } });
    expect(batch.status).toBe('ok');
    if (batch.status === 'ok') {
      expect(batch.batch.aGarrisonAliveMean).toBe(100);
      expect(batch.batch.aGarrisonLostTotalMean).toBe(0);
    }
    const stubSample = augmentBatchSampleWithBuildings({} as Parameters<typeof augmentBatchSampleWithBuildings>[0], out.status === 'ok' ? out.summary : ({} as Sim2dSummary));
    expect(stubSample.aGarrisonAlive).toBe(100);
    const stubBatch = augmentBatchSummaryWithBuildings({} as Parameters<typeof augmentBatchSummaryWithBuildings>[0], [{ aGarrisonAlive: 100 } as Parameters<typeof augmentBatchSampleWithBuildings>[0]]);
    expect(stubBatch.aGarrisonAliveMean).toBe(100);

    // Eligibility fail-closed checks
    const knight = mustResolve(38, 'Franks', 4, []);
    expect(checkSim2dEligibility({ a: [{ uid: 38, count: 1, fighter: knight.F, ramGarrison: { uid: 359, countPerRam: 1, fighter: halb.F, datClass: 6 } }], b: bundle.b })?.reason).toBe('invalid-stats');
    expect(checkSim2dEligibility({ a: [{ uid: 548, count: 1, fighter: ram.F, ramGarrison: { uid: 38, countPerRam: 1, fighter: knight.F, datClass: 12 } }], b: bundle.b })?.reason).toBe('invalid-stats');
    expect(checkSim2dEligibility({ a: [{ uid: 548, count: 1, fighter: ram.F, ramGarrison: { uid: 359, countPerRam: 1, fighter: halb.F, datClass: undefined as unknown as number } }], b: bundle.b })?.reason).toBe('invalid-stats');
    expect(checkSim2dEligibility({ a: [{ uid: 548, count: 20, fighter: ram.F, ramGarrison: { uid: 359, countPerRam: 6, fighter: halb.F, datClass: 6 } }], b: bundle.b })?.reason).toBe('over-unit-cap');
  });

  it('R1 P1-1/P1-3: counts ram garrison investment (2380) and keeps staggered ejection death timeline monotonic (23/24)', () => {
    const inputA = { civ: 'Celts', age: '4', techs: [], rows: [{ uid: '548', qty: '4', garrison: { uid: '359', qty: '6' } }] };
    const viewA = resolveMixedSide(ctx, CORE, inputA, 'a');
    const invA = mixedSideInvestment(viewA, inputA);
    expect(invA.complete).toBe(true);
    expect(invA.field.total).toBe(940);
    expect(invA.garrison.total).toBe(1440);
    expect(invA.total.total).toBe(2380);
    const sumVm = buildMixedSummaryViewModel(inputA, viewA, invA);
    expect(sumVm.kindLabel).toBe('驻车混编');
    expect(sumVm.compItems).toEqual(['4 野战', '驻车 24 名']);
    expect(sumVm.countValue).toBe('28 个');
    expect(sumVm.investmentValue).toBe('2380');

    // Invalid occupant qty -> stops reporting definite investment
    const badInput = { civ: 'Celts', age: '4', techs: [], rows: [{ uid: '548', qty: '4', garrison: { uid: '359', qty: '' } }] };
    const badView = resolveMixedSide(ctx, CORE, badInput, 'a');
    const badInv = mixedSideInvestment(badView, badInput);
    expect(badInv.complete).toBe(false);
    expect(buildMixedSummaryViewModel(badInput, badView, badInv).investmentValue).toBe('暂无法核算');

    // Staggered ram destruction death timeline: first death 23/24 (18 sheltered, 5 ejected alive) and monotonic non-increasing
    const ram = mustResolve(548, 'Celts', 4, []);
    const halb = mustResolve(359, 'Celts', 4, []);
    const pal = mustResolve(38, 'Franks', 4, []);
    const bundle = buildSim2dSpecialBundle(
      ctx,
      [{ resolved: ram, count: 4, ramGarrison: { resolved: halb, countPerRam: 6 } }],
      [{ resolved: pal, count: 50 }],
    );
    const out = runSim2d({ a: bundle.a, b: bundle.b, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true, enabledHookIds: bundle.enabledHookIds } });
    expect(out.status).toBe('ok');
    if (out.status === 'ok' && out.replay) {
      expect(out.summary.a.total.lostCost.total).toBe(2380);
      const vm = buildSim2dReplayViewModel({
        kind: 'mixed', summary: out.summary, replay: out.replay, aRows: bundle.a, bRows: bundle.b, aCivZh: '凯尔特', bCivZh: '法兰克',
      });
      const deaths = computeGarrisonDeathTimeline(out.summary, vm);
      expect(deaths.length).toBeGreaterThan(0);
      expect(deaths[0]!.remaining).toBe(23);
      expect(deaths[0]!.total).toBe(24);
      expect(deaths[0]!.sheltered).toBe(18);
      expect(deaths[0]!.ejectedAlive).toBe(5);
      expect(deaths[0]!.label).toContain('驻军剩余 23/24（车内 18 · 弹出存活 5）');
      for (let i = 1; i < deaths.length; i++) {
        expect(deaths[i]!.remaining).toBeLessThanOrEqual(deaths[i - 1]!.remaining);
      }
    }
  });

  it('R1 P1-2: deduplicates L1 ledger rows & reports exact secondary counts and split hits', () => {
    const halb = mustResolve(359, 'Japanese', 4, []);
    const buildLedger = (att: typeof halb) => {
      const b = buildSim2dSpecialBundle(ctx, [{ resolved: att, count: 5 }], [{ resolved: halb, count: 15 }]);
      const out = runSim2d({ a: b.a, b: b.b, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, enabledHookIds: b.enabledHookIds } });
      if (out.status !== 'ok') throw new Error(out.message);
      const model = buildDuelMechLedgerModel({
        entries: [
          { side: 'a', badge: 'A1', unit: att.u, civ: att.civ, age: att.age, selectedTechs: selectedTechsOf(att), rowIndex: 0, count: 5 },
          { side: 'b', badge: 'B1', unit: halb.u, civ: halb.civ, age: halb.age, selectedTechs: selectedTechsOf(halb), rowIndex: 0, count: 15 },
        ],
        group: true,
        engineKind: 'sim2d',
        activeSim2dMechs: new Set(b.enabledHookIds),
        specialTelemetry: out.summary.specialTelemetry,
        simSummary: out.summary,
      });
      return { model, row: out.summary.a.rows[0]! };
    };

    // Elite Ghulam 1749: single pass-through row, no duplicate
    const ghu = buildLedger(mustResolve(1749, 'Hindustanis', 4, 'f'));
    expect(ghu.model.tableRows.filter((r) => r.side === 'a' && r.mechLabel === '直线穿透')).toHaveLength(1);
    expect(ghu.model.chipsA.filter((c) => c.label.startsWith('直线穿透'))).toHaveLength(1);

    // Elite Urumi 1737: chargePrimary + chargeBlast once each, no duplicate charge-attack 额外伤 row
    const uru = buildLedger(mustResolve(1737, 'Dravidians', 4, 'f'));
    expect(uru.model.tableRows.filter((r) => r.side === 'a' && r.mechLabel === '蓄力主击')).toHaveLength(1);
    expect(uru.model.tableRows.filter((r) => r.side === 'a' && r.mechLabel === '蓄力溅射')).toHaveLength(1);
    expect(uru.model.tableRows.filter((r) => r.side === 'a' && r.mechLabel.startsWith('蓄力增伤攻击'))).toHaveLength(0);
    expect(uru.model.tableRows.filter((r) => r.side === 'a' && r.contribution.includes('额外伤'))).toHaveLength(0);

    // Khmer 542 (47/93/623): 4 mutually-exclusive projectile rows, exact sum 759.5, no duplicate
    const kh = buildLedger(mustResolve(542, 'Khmer', 4, [47, 93, 623]));
    const khRows = kh.model.tableRows.filter((r) => r.side === 'a');
    expect(khRows.map((r) => r.mechLabel)).toEqual(['主弹首中', '主弹穿透', '副弹首中', '副弹穿透']);
    expect(khRows.find((r) => r.mechLabel === '主弹首中')?.contribution).toBe('19 次 · 230.5 点');
    expect(khRows.find((r) => r.mechLabel === '主弹穿透')?.contribution).toBe('29 次 · 233.5 点');
    expect(khRows.find((r) => r.mechLabel === '副弹首中')?.contribution).toBe('17 次 · 146 点');
    expect(khRows.find((r) => r.mechLabel === '副弹穿透')?.contribution).toBe('25 次 · 149.5 点');

    // Shu 492 (47/437/1069): exact extra 2 per volley, 106 fired, split stray & secondary
    const shu = buildLedger(mustResolve(492, 'Shu', 4, [47, 437, 1069]));
    const shuRows = shu.model.tableRows.filter((r) => r.side === 'a');
    expect(shuRows.map((r) => r.mechLabel)).toEqual(['主弹首中', '主弹偏矢', '副弹首中']);
    expect(shuRows.find((r) => r.mechLabel === '主弹首中')?.contribution).toBe('49 次 · 448.5 点');
    expect(shuRows.find((r) => r.mechLabel === '主弹偏矢')?.contribution).toBe('1 次 · 5 点');
    const shuSec = shuRows.find((r) => r.mechLabel === '副弹首中')!;
    expect(shuSec.contribution).toContain('发射 106 枚');
    expect(shuSec.contribution).toContain('命中 65 次 · 123.5 点');
    expect(shuSec.detail).toContain('每轮额外发射 2 枚独立副弹丸');
    expect(shuSec.detail).not.toContain('额外发射 1 枚');
  });

  it('R2 P1: aligns mixedSideInvestment & full-wipe totals across no-tower (2380), empty tower (2540) and tower+5 xbow (2890)', () => {
    const cases: readonly { label: string; buildings?: { bid: string; pos: 'front'; garrison?: { uid: string; qty: string; entry: 'enter' }[] }[]; expectedTotal: number; expectedEntities: number }[] = [
      { label: 'no-tower', expectedTotal: 2380, expectedEntities: 28 },
      { label: 'empty-tower', buildings: [{ bid: '79', pos: 'front' }], expectedTotal: 2540, expectedEntities: 29 },
      { label: 'tower-5-xbow', buildings: [{ bid: '79', pos: 'front', garrison: [{ uid: '24', qty: '5', entry: 'enter' }] }], expectedTotal: 2890, expectedEntities: 34 },
    ];
    for (const c of cases) {
      const input = {
        rule: 'frontline-v3',
        data: 'test',
        a: {
          civ: 'Celts',
          age: '4',
          techs: [],
          rows: [{ uid: '548', qty: '4', garrison: { uid: '359', qty: '6' } }],
          ...(c.buildings ? { buildings: c.buildings } : {}),
        },
        b: { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '38', qty: '50' }] },
      };
      const vA = resolveMixedSide(ctx, CORE, input.a, 'a');
      const vB = resolveMixedSide(ctx, CORE, input.b, 'b');
      const invA = mixedSideInvestment(vA, input.a);
      expect(invA.complete, c.label).toBe(true);
      expect(invA.total.total, c.label).toBe(c.expectedTotal);

      const envView = buildMixedBattleEnvView(input, { a: vA, b: vB });
      const setup = buildMixedSimSetup({ ctx, input, aView: vA, bView: vB, seed: SIM2D_DEFAULT_SEED, isCustomSeed: false, friendlyFireOnAllies: true, envView });
      const out = runSim2d(setup!.input);
      expect(out.status, c.label).toBe('ok');
      if (out.status === 'ok') {
        const sA = out.summary.a;
        const rowInitSum = sA.rows.reduce((s, r) => s + r.initial, 0) + (sA.buildings?.length ?? 0) + (sA.garrison?.reduce((s, g) => s + g.initial, 0) ?? 0);
        const rowLostCostSum = sA.rows.reduce((s, r) => s + r.lostCost.total, 0) + (sA.buildings?.reduce((s, b) => s + b.lostCost.total, 0) ?? 0) + (sA.garrison?.reduce((s, g) => s + g.lostCost.total, 0) ?? 0);
        expect(rowInitSum, c.label).toBe(c.expectedEntities);
        expect(sA.total.initial, c.label).toBe(c.expectedEntities);
        expect(rowLostCostSum, c.label).toBe(c.expectedTotal);
        expect(sA.total.lostCost.total, c.label).toBe(c.expectedTotal);
      }
    }
  });
});
