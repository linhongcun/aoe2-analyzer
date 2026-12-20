import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { findTimelineSeriesSampleAt, simulateBuild } from '../../src/domain/buildSim';
import type { BuildOrder } from '../../src/domain/buildOrder';
import { resolveOpeningState } from '../../src/domain/sandboxStartConfig';
import type { BuildSimObservationTrace } from '../../src/domain/buildSimObservationTypes';
import type { TimelineSeriesTrace } from '../../src/domain/buildSimTimelineSeries';
import { planCustomBuild } from '../../src/domain/customBuildPlanner';
import { buildSandboxDuelExport, effectiveTimelineEndSec, extractTimelineKeyNodes, findFirstCombatUnitTime, timelineEndSec } from '../../src/domain/sandboxDuelExport';
import { computeRollingResourceLedger, resolveBaseStateAt } from '../../src/domain/sandboxRollingLedger';
import { extractSandboxSnapshotAt } from '../../src/domain/sandboxSnapshot';
import { assertFullConservation, DATA_VER, ECO_DATA, franksMainGoal, LOOKUP, PLANNER_CTX, RES4, UPS, ZERO_STOCK } from './helpers/sandboxFixtures';

describe('沙盘同刻观测账本与唯一相位时钟守恒', () => {
  it('法兰克 25 分钟主基准：全 15,001 个 0.1s 守恒与关键落点逐位核验', () => {
    const res = planCustomBuild(PLANNER_CTX, franksMainGoal());
    expect(res.status).toBe('feasible');
    const tl = res.timeline!;
    const [obs, series] = [tl.observationTrace!, tl.timelineSeries!];
    expect([effectiveTimelineEndSec(tl), timelineEndSec(tl), series.endSec, series.landingEndSec]).toEqual([1500, 1500, 1500, 1171]);
    assertFullConservation(tl, '法兰克25分钟', 1);

    const s0 = findTimelineSeriesSampleAt(series.samples, 0)!;
    const step0Houses = obs.buildings.filter((b) => b.stepIndex === 0 && b.buildingId === 70);
    const houseAt25 = resolveBaseStateAt(obs, series, null, 25).buildings.find((b) => b.buildingId === 70)!;
    const food60 = computeRollingResourceLedger(obs, series, 60, 'food');
    const wood1180 = computeRollingResourceLedger(obs, series, 1180, 'wood');
    const reseed11051 = obs.cashflowEvents.filter((e) => Math.abs(e.atSec - 1105.1) < 1e-6 && e.kind === 'auto_farm');
    const base11051 = resolveBaseStateAt(obs, series, null, 1105.1);
    const knight11051 = base11051.units.find((u) => u.unitId === 38)!;
    const base11052 = resolveBaseStateAt(obs, series, null, 1105.2);
    const snap = (t: number) => extractSandboxSnapshotAt(tl, t, { lookup: LOOKUP, civ: 'Franks' });
    const [snap11100, snap11101, snap14700, snap14701, snap1500] = [snap(1110.0), snap(1110.1), snap(1470.0), snap(1470.1), snap(1500)] as const;
    const duelOut = buildSandboxDuelExport({ mode: 'single', core: CORE, trees: PLANNER_CTX.trees, dataVersion: DATA_VER, snapshotA: snap1500, optionsA: { originalCiv: 'Franks', includeStartingScout: false } });

    expect([
      obs.preSpendStock,
      [Math.round(s0.stock.food), Math.round(s0.stock.wood), Math.round(s0.stock.gold), Math.round(s0.stock.stone), s0.villagers.food, s0.villagers.build],
      step0Houses.length, step0Houses.map((b) => b.doneAt).sort((a, b) => (a ?? 0) - (b ?? 0)),
      [houseAt25.done, houseAt25.building],
      [food60.complete, food60.includesZeroSec, Math.round(food60.opening), Math.round(food60.gatheredIn), Math.round(food60.paidOut), Math.round(food60.closing), food60.residualError < 1e-5],
      [wood1180.complete, Math.round(wood1180.opening), Math.round(wood1180.gatheredIn), Math.round(wood1180.paidOut), Math.round(wood1180.closing), wood1180.residualError < 1e-5],
      reseed11051.length, reseed11051[0]!.delta.wood, reseed11051[1]!.delta.wood, Math.abs(reseed11051[0]!.after.wood - reseed11051[1]!.before.wood) < 1e-9,
      knight11051.done, knight11051.training, base11051.recentKeyEvents.filter((ev) => ev.kind === 'auto_farm').length,
      base11051.recentKeyEvents.some((ev) => ev.kind === 'gather_deposit'), base11052.recentKeyEvents.filter((ev) => ev.kind === 'auto_farm').length,
      snap11100.army.find((r) => r.unitId === 38)?.count ?? 0, snap11101.army.find((r) => r.unitId === 38)?.count ?? 0,
      findFirstCombatUnitTime(tl, { core: CORE, trees: PLANNER_CTX.trees, civ: 'Franks', lookup: LOOKUP }),
      snap14700.army.find((r) => r.unitId === 38)?.count, snap14701.army.find((r) => r.unitId === 38)?.count,
      snap1500.villagers.alive, duelOut.ready, duelOut.sideA.rows.length, duelOut.sideA.rows[0]!.unitId, duelOut.sideA.rows[0]!.qty,
      duelOut.sideA.omittedUnits.some((u) => u.unitId === 125 && u.count === 7),
    ]).toEqual([
      { food: 200, wood: 200, gold: 100, stone: 200 }, [150, 150, 100, 200, 2, 1],
      2, [24.9, 49.9], [1, 1], [true, false, 150, 30, 100, 80, true], [true, 55, 160, 145, 70, true],
      2, -60, -60, true, 0, 1, 2, false, 2, 0, 1, 1110.1, 12, 13, 49, true, 1, 38, 13, true,
    ]);
  });

  it('多方案守恒：常规无延展、外部骚扰次金补营、孟加拉买石、波兰兼产与西班牙升代零噪音', () => {
    const noHzGoal = franksMainGoal();
    delete noHzGoal.horizonSec;
    const noHz = planCustomBuild(PLANNER_CTX, noHzGoal);
    expect(noHz.status).toBe('feasible');
    assertFullConservation(noHz.timeline!, '法兰克无延展', 1);
    const endNoHz = effectiveTimelineEndSec(noHz.timeline!);
    const noHzSnap = extractSandboxSnapshotAt(noHz.timeline!, endNoHz, { lookup: LOOKUP, civ: 'Franks' });
    const noHzSample = findTimelineSeriesSampleAt(noHz.timeline!.timelineSeries!.samples, endNoHz)!;
    expect([noHzSnap.economy.hasMacroLedger, Math.abs(noHzSnap.economy.stock.wood - noHzSample.stock.wood) < 1e-6, Math.abs(noHzSnap.economy.cumulativeGathered.wood - noHzSample.cumulativeGathered.wood) < 1e-6]).toEqual([false, true, true]);

    const harass = planCustomBuild(PLANNER_CTX, {
      civ: 'Franks', targetAge: 3, milestoneBuildings: [{ buildingId: 101, count: 2 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }, { unitId: 38, buildingId: 101, count: 2 }],
      simParams: { harassmentEvents: [{ type: 'gold_relocate', atSec: 720, campStrategy: 'build_camp' }, { type: 'raid_shelter', atSec: 630, task: 'wood', count: 4, durationSec: 30 }] },
    });
    expect(harass.status).toBe('feasible');
    const hTl = harass.timeline!;
    assertFullConservation(hTl, '法兰克外部骚扰补营', 1);
    const goldRep = hTl.harassmentReport!.receipts.find((r) => r.type === 'gold_relocate')!;
    expect(goldRep.campPaidAt).not.toBeNull();
    for (const checkAt of [Math.round((goldRep.campPaidAt! - 0.1) * 10) / 10, goldRep.campPaidAt!, goldRep.campCompletedAt!, Math.round((goldRep.campPaidAt! + 59.9) * 10) / 10]) {
      const ledgerW = computeRollingResourceLedger(hTl.observationTrace, hTl.timelineSeries, checkAt, 'wood');
      expect([ledgerW.complete, ledgerW.residualError < 1e-5], `次金补营 @ ${checkAt}s`).toEqual([true, true]);
    }

    const bengalis = planCustomBuild(PLANNER_CTX, {
      civ: 'Bengalis', targetAge: 3, milestoneBuildings: [{ buildingId: 82, count: 1 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }, { unitId: 1759, buildingId: 82, count: 1 }],
      market: { strategy: 'buy-stone-castle', buyStoneLots: 2 },
    });
    expect(bengalis.status).toBe('feasible');
    assertFullConservation(bengalis.timeline!, '孟加拉买石', 1);
    const mktEvs = bengalis.timeline!.observationTrace!.cashflowEvents.filter((e) => e.kind === 'market_trade');
    const goldMkt = computeRollingResourceLedger(bengalis.timeline!.observationTrace, bengalis.timeline!.timelineSeries, mktEvs[0]!.atSec, 'gold');
    expect([mktEvs.length, goldMkt.complete, goldMkt.marketNet < 0]).toEqual([2, true, true]);

    const poles = planCustomBuild(PLANNER_CTX, { civ: 'Poles', targetAge: 3, milestoneBuildings: [{ buildingId: 82, count: 1 }], steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }] });
    expect(poles.status).toBe('feasible');
    assertFullConservation(poles.timeline!, '波兰采石兼金', 1);
    const polesEvs = poles.timeline!.observationTrace!.cashflowEvents;
    for (let i = 1; i < polesEvs.length; i++) for (const r of RES4) expect(Math.abs(polesEvs[i - 1]!.after[r] - polesEvs[i]!.before[r])).toBeLessThan(1e-7);

    const spanish = planCustomBuild(PLANNER_CTX, { civ: 'Spanish', targetAge: 3, techs: { ecoTechs: [202] }, steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }] });
    expect(spanish.status).toBe('feasible');
    assertFullConservation(spanish.timeline!, '西班牙城堡升代', 1);
    const spEvs = spanish.timeline!.observationTrace!.cashflowEvents;
    expect([
      spEvs.filter((e) => e.kind === 'age_up_grant' && RES4.every((r) => Math.abs(e.delta[r]) <= 1e-9)),
      spEvs.some((e) => e.kind === 'tech_reward' && e.delta.gold > 0),
    ]).toEqual([[], true]);
  }, 15_000);

  it('16 分钟截断、超时短终点、显式 maxSec 夹紧与稀疏样本夹具守卫', () => {
    const hz16 = planCustomBuild(PLANNER_CTX, franksMainGoal({ horizonSec: 960 }));
    expect(hz16.status).toBe('feasible');
    const tl16 = hz16.timeline!;
    const nodes16 = extractTimelineKeyNodes({ timelineA: tl16, core: CORE, trees: PLANNER_CTX.trees, civA: 'Franks', lookup: LOOKUP });
    const tlTimeout = planCustomBuild(PLANNER_CTX, franksMainGoal({ horizonSec: 960, simParams: { autoHouses: false } })).timeline!;
    const hz25 = planCustomBuild(PLANNER_CTX, franksMainGoal({ horizonSec: 1500 })).timeline!;
    const clampedSnap = extractSandboxSnapshotAt(hz25, 1450, { lookup: LOOKUP, civ: 'Franks', maxSec: 1300 });
    const lastNode = extractTimelineKeyNodes({ timelineA: hz25, core: CORE, trees: PLANNER_CTX.trees, civA: 'Franks', lookup: LOOKUP, maxSec: 1300 }).find((n) => n.kind === 'last_unit')!;
    expect([
      effectiveTimelineEndSec(tl16), timelineEndSec(tl16), tl16.timelineSeries!.endSec, tl16.timelineSeries!.landingEndSec,
      extractSandboxSnapshotAt(tl16, 960, { lookup: LOOKUP, civ: 'Franks' }).firstCombatUnitAt,
      findFirstCombatUnitTime(tl16, { core: CORE, trees: PLANNER_CTX.trees, civ: 'Franks', lookup: LOOKUP }),
      nodes16.every((n) => n.atSec <= 960 + 1e-6), nodes16.some((n) => n.kind === 'first_unit'),
      tlTimeout.timelineSeries!.endSec, tlTimeout.timelineSeries!.landingEndSec, timelineEndSec(tlTimeout),
      clampedSnap.atSec, clampedSnap.clamped, clampedSnap.timelineEndSec, lastNode.atSec <= 1300 && lastNode.atSec >= 1178.4,
    ]).toEqual([960, 960, 960, 960, null, null, true, false, 960, 960, 960, 1300, true, 1300, true]);

    const mkSample = (atSec: number, wood: number) => ({
      atSec, reachedAge: 1 as const, activeTcCount: 1, aliveVillagers: 3,
      villagers: { food: 2, wood: 1, gold: 0, stone: 0, build: 0, harassed: 0, idle: 0 },
      stock: { food: 200, wood, gold: 100, stone: 200 }, cumulativeGathered: ZERO_STOCK, popUsed: 4, popCap: 5, combatArmyCount: 0, fishingShips: 0,
    });
    const series: TimelineSeriesTrace = { endSec: 12, landingEndSec: 12, samples: [mkSample(0, 70), mkSample(10, 70), mkSample(12, 10)] };
    const obs: BuildSimObservationTrace = {
      schemaVersion: 1, preSpendStock: { food: 200, wood: 70, gold: 100, stone: 200 }, stepPreStock: [{ food: 200, wood: 70, gold: 100, stone: 200 }],
      cashflowEvents: [{ atSec: 12, seq: 1, stepIndex: 0, kind: 'build_foundation', before: { food: 200, wood: 70, gold: 100, stone: 200 }, delta: { food: 0, wood: -60, gold: 0, stone: 0 }, after: { food: 200, wood: 10, gold: 100, stone: 200 }, labelZh: '农田' }],
      buildings: [], units: [], stepActions: [], ledgerComplete: true,
    };
    const at111 = computeRollingResourceLedger(obs, series, 11.1, 'wood');
    expect([at111.complete, at111.closing, at111.paidOut, computeRollingResourceLedger({ ...obs, ledgerComplete: false }, series, 11.1, 'wood').complete]).toEqual([true, 70, 0, false]);
  });

  it('高棉 25m 规划、Georgians 首付前同刻非采集、零资源 91s 首付与 -0 通道严格位等价回归', () => {
    const khm = planCustomBuild(PLANNER_CTX, franksMainGoal({ civ: 'Khmer' }));
    expect(khm.status).toBe('feasible');
    const kTl = khm.timeline!;
    expect(kTl.cashflowEvents?.length).toBe(93666);
    expect(kTl.timelineSeries?.samples.length).toBe(10541);
    expect(kTl.macroTrace?.samples.length).toBe(10901);
    expect(kTl.cashflowEvents?.find((e) => e.atSec === 50 && e.kind === 'train_start')?.seq).toBe(6);
    const kLed1200 = computeRollingResourceLedger(kTl.observationTrace, kTl.timelineSeries, 1200, 'food');
    expect(kLed1200.windowEvents.length).toBe(9004);
    expect(Object.is(kLed1200.gatheredIn, 360.00000000003655)).toBe(true);
    expect([kLed1200.prevEvent?.atSec, kLed1200.latestEvent?.atSec]).toEqual([1200, 1200]);

    // 零资源 91s 首付 seq 与 -0 非入账通道归一化
    const khmNeg = planCustomBuild(PLANNER_CTX, {
      civ: 'Khmer',
      targetAge: 2,
      milestoneBuildings: [],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }],
      techs: { loom: 'dark', ecoTechs: [202] },
      simParams: { autoHouses: true },
      opening: { version: 1, preset: 'zero', overrides: { stone: -0 } },
    });
    expect(khmNeg.status).toBe('feasible');
    expect(khmNeg.timeline!.openingLedger!.firstDeferredPayment?.eventsAtPaymentSec[0]?.seq).toBe(8);
    expect(khmNeg.timeline!.openingLedger!.firstDeferredPayment?.depositsBeforePayment).toEqual({ food: 50.032, wood: 10, gold: 0, stone: 0 });
    const firstGather = khmNeg.timeline!.cashflowEvents!.find((e) => e.kind === 'gather_deposit')!;
    expect(Object.is(firstGather.before.stone, -0)).toBe(true);
    expect(Object.is(firstGather.after.stone, 0)).toBe(true);

    // Georgians 零资源采果躲避 280/281/282s：595s 首付前同刻骡车前移必须完整保留
    const geoBo: BuildOrder = {
      id: 'geo-zero-repro',
      name: { zh: '格鲁吉亚零资源', en: 'Georgians Zero' },
      style: 'other',
      civs: ['Georgians'],
      map: 'Arabia',
      difficulty: 'intermediate',
      target: { age: 2, vils: 5 },
      summary: 'test',
      sources: [],
      steps: [
        { vils: 4, actions: [{ type: 'gather', task: 'wood', count: 3 }, { type: 'gather', task: 'berries', count: 1 }] },
        { vils: 5, actions: [{ type: 'gather', task: 'wood', count: 1 }] },
        { vils: 5, note: '建房', houseText: ['建房'], actions: [{ type: 'build', building: 70, count: 1 }] },
      ],
    } as unknown as BuildOrder;
    const geoOpen = resolveOpeningState({
      config: { version: 1, preset: 'zero', overrides: { villagers: 4, scouts: 0, food: 0 } },
      civ: 'Georgians',
      effectiveMapId: null,
      eco: ECO_DATA,
    });
    const runGeo = (durationSec: number) =>
      simulateBuild(
        geoBo,
        'Georgians',
        ECO_DATA,
        UPS,
        {
          autoHouses: false,
          walkTiles: 4,
          siteDistances: { berries: 10 },
          harassmentEvents: [{ type: 'raid_shelter', atSec: 15, task: 'berries', count: 1, durationSec }],
        },
        { opening: geoOpen, recordCashflow: true },
      ).openingLedger!.firstDeferredPayment!;
    expect([runGeo(280).eventsAtPaymentSec.map((e) => e.seq), runGeo(281).eventsAtPaymentSec.map((e) => e.seq), runGeo(282).eventsAtPaymentSec.map((e) => e.seq)]).toEqual([
      [66],
      [68, 69],
      [69],
    ]);
  });
});
