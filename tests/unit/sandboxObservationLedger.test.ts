/**
 * 沙盘同刻观测账本、唯一相位时钟守恒、截断边界与主基准逐点单测。
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { loadTrees } from '../../src/data';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import type { BuildTimeline, EcoData, Res, Stock } from '../../src/domain/buildSim';
import { findTimelineSeriesSampleAt } from '../../src/domain/buildSim';
import type { BuildSimObservationTrace } from '../../src/domain/buildSimObservationTypes';
import type { TimelineSeriesTrace } from '../../src/domain/buildSimTimelineSeries';
import { planCustomBuild, type CustomBuildGoal, type CustomBuildPlannerContext } from '../../src/domain/customBuildPlanner';
import { DAT } from '../../src/domain/datEffects';
import {
  buildSandboxDuelExport,
  effectiveTimelineEndSec,
  extractTimelineKeyNodes,
  findFirstCombatUnitTime,
  timelineEndSec,
} from '../../src/domain/sandboxDuelExport';
import { computeRollingResourceLedger, resolveBaseStateAt } from '../../src/domain/sandboxRollingLedger';
import { extractSandboxSnapshotAt } from '../../src/domain/sandboxSnapshot';
import { buildSnapshotDataLookup } from '../../src/domain/sandboxSnapshotLookup';
import { mixedDataVersion } from '../../src/domain/mixedDuelParams';
import { DATA_SOURCES } from '../../src/shared/utils/dataInfo';

const eco = ECO as unknown as EcoData;
const LOOKUP = buildSnapshotDataLookup(CORE, DAT.civs);
const RES4: readonly Res[] = ['food', 'wood', 'gold', 'stone'];
const DATA_VER = mixedDataVersion(DATA_SOURCES);

let plannerCtx: CustomBuildPlannerContext;

beforeAll(async () => {
  plannerCtx = { core: CORE, trees: await loadTrees(), eco };
});

function franksMainGoal(overrides: Partial<CustomBuildGoal> = {}): CustomBuildGoal {
  return {
    civ: 'Franks',
    targetAge: 3,
    milestoneBuildings: [
      { buildingId: 101, count: 1 },
      { buildingId: 104, count: 1 },
    ],
    techs: { ecoTechs: [14, 202] },
    steadyProduction: [
      { unitId: 83, buildingId: 109, count: 1 },
      { unitId: 38, buildingId: 101, count: 1 },
      { unitId: 125, buildingId: 104, count: 1 },
    ],
    horizonSec: 1500,
    ...overrides,
  };
}

function assertFullConservation(tl: BuildTimeline, label: string, stride = 1) {
  const obs = tl.observationTrace;
  const series = tl.timelineSeries;
  expect(obs, `${label} 应产出 observationTrace`).toBeDefined();
  expect(obs!.ledgerComplete, `${label} ledgerComplete 应为 true`).toBe(true);
  expect(series, `${label} 应产出 timelineSeries`).toBeDefined();
  const endTenth = Math.round(effectiveTimelineEndSec(tl) * 10);

  // 逐十分之一秒检验 preSpendStock + sum(delta) === S_after(t)
  const running: Stock = { ...obs!.preSpendStock };
  let evIdx = 0;
  const evs = obs!.cashflowEvents;
  for (let tenth = 0; tenth <= endTenth; tenth++) {
    const sec = tenth / 10;
    while (evIdx < evs.length && evs[evIdx]!.atSec <= sec + 1e-6) {
      const d = evs[evIdx]!.delta;
      running.food += d.food;
      running.wood += d.wood;
      running.gold += d.gold;
      running.stone += d.stone;
      evIdx++;
    }
    if (tenth % stride !== 0 && tenth !== endTenth) continue;
    const sample = findTimelineSeriesSampleAt(series!.samples, sec)!;
    for (const r of RES4) {
      const err = Math.abs(running[r] - sample.stock[r]);
      expect(err, `${label} @ ${sec}s ${r} 累计守恒残差`).toBeLessThan(1e-5);
    }
  }
}

describe('沙盘同刻观测账本与唯一相位时钟守恒', () => {
  it('法兰克 25 分钟主基准：全 15,001 个 0.1s 守恒与关键落点逐位核验', () => {
    const res = planCustomBuild(plannerCtx, franksMainGoal());
    expect(res.status).toBe('feasible');
    const tl = res.timeline!;
    const obs = tl.observationTrace!;
    const series = tl.timelineSeries!;

    expect(effectiveTimelineEndSec(tl)).toBe(1500);
    expect(timelineEndSec(tl)).toBe(1500);
    expect(series.endSec).toBe(1500);
    expect(series.landingEndSec).toBe(1171);

    // 全部 15,001 个 0.1s 位置四资源守恒
    assertFullConservation(tl, '法兰克25分钟', 1);

    // 0:00 扣前与扣后
    expect(obs.preSpendStock).toEqual({ food: 200, wood: 200, gold: 100, stone: 200 });
    const s0 = findTimelineSeriesSampleAt(series.samples, 0)!;
    expect(Math.round(s0.stock.food)).toBe(150);
    expect(Math.round(s0.stock.wood)).toBe(150);
    expect(Math.round(s0.stock.gold)).toBe(100);
    expect(Math.round(s0.stock.stone)).toBe(200);
    expect(s0.villagers.food).toBe(2);
    expect(s0.villagers.build).toBe(1);

    // 第 0 步 2 房拆分为 2 条独立建筑生命周期记录，先后于 24.9 / 49.9 完工（0:25 时 1 已成 + 1 施工）
    const step0Houses = obs.buildings.filter((b) => b.stepIndex === 0 && b.buildingId === 70);
    expect(step0Houses.length).toBe(2);
    expect(step0Houses.map((b) => b.doneAt).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([24.9, 49.9]);
    const baseAt25 = resolveBaseStateAt(obs, series, null, 25);
    const houseAt25 = baseAt25.buildings.find((b) => b.buildingId === 70)!;
    expect(houseAt25.done).toBe(1);
    expect(houseAt25.building).toBe(1);

    // 1:00 (60.0s) 左边界不重计 0:00 首民：食物 150 + 30 - 100 = 80
    const food60 = computeRollingResourceLedger(obs, series, 60, 'food');
    expect(food60.complete).toBe(true);
    expect(food60.includesZeroSec).toBe(false);
    expect(Math.round(food60.opening)).toBe(150);
    expect(Math.round(food60.gatheredIn)).toBe(30);
    expect(Math.round(food60.paidOut)).toBe(100);
    expect(Math.round(food60.closing)).toBe(80);
    expect(food60.residualError).toBeLessThan(1e-5);

    // 19:40.0 (1180.0s) 近 1 分钟木账守恒核验
    const wood1180 = computeRollingResourceLedger(obs, series, 1180, 'wood');
    expect(wood1180.complete).toBe(true);
    expect(Math.round(wood1180.opening)).toBe(55);
    expect(Math.round(wood1180.gatheredIn)).toBe(160);
    expect(Math.round(wood1180.paidOut)).toBe(145);
    expect(Math.round(wood1180.closing)).toBe(70);
    expect(wood1180.residualError).toBeLessThan(1e-5);

    // 18:25.1 (1105.1s) 同刻 2 块续田连续记账 + 骑士在训 1 / 已成军 0
    const reseedAt11051 = obs.cashflowEvents.filter((e) => Math.abs(e.atSec - 1105.1) < 1e-6 && e.kind === 'auto_farm');
    expect(reseedAt11051.length).toBe(2);
    expect(reseedAt11051[0]!.delta.wood).toBe(-60);
    expect(reseedAt11051[1]!.delta.wood).toBe(-60);
    expect(Math.abs(reseedAt11051[0]!.after.wood - reseedAt11051[1]!.before.wood)).toBeLessThan(1e-9);
    const base11051 = resolveBaseStateAt(obs, series, null, 1105.1);
    const knight11051 = base11051.units.find((u) => u.unitId === 38)!;
    expect(knight11051.done).toBe(0);
    expect(knight11051.training).toBe(1);
    expect(base11051.recentKeyEvents.filter((ev) => ev.kind === 'auto_farm')).toHaveLength(2);
    expect(base11051.recentKeyEvents.some((ev) => ev.kind === 'gather_deposit')).toBe(false);
    const base11052 = resolveBaseStateAt(obs, series, null, 1105.2);
    expect(base11052.recentKeyEvents.filter((ev) => ev.kind === 'auto_farm')).toHaveLength(2);

    // 首兵 0.1s 边界 18:30.0 -> 18:30.1 骑士 0 -> 1
    const snap11100 = extractSandboxSnapshotAt(tl, 1110.0, { lookup: LOOKUP, civ: 'Franks' });
    const snap11101 = extractSandboxSnapshotAt(tl, 1110.1, { lookup: LOOKUP, civ: 'Franks' });
    expect(snap11100.army.find((r) => r.unitId === 38)?.count ?? 0).toBe(0);
    expect(snap11101.army.find((r) => r.unitId === 38)?.count ?? 0).toBe(1);
    expect(findFirstCombatUnitTime(tl, { core: CORE, trees: plannerCtx.trees, civ: 'Franks', lookup: LOOKUP })).toBe(1110.1);

    // 末骑士 0.1s 边界 24:30.0 -> 24:30.1 骑士 12 -> 13 与 25:00 实带 13 骑士、排除 7 僧侣
    const snap14700 = extractSandboxSnapshotAt(tl, 1470.0, { lookup: LOOKUP, civ: 'Franks' });
    const snap14701 = extractSandboxSnapshotAt(tl, 1470.1, { lookup: LOOKUP, civ: 'Franks' });
    expect(snap14700.army.find((r) => r.unitId === 38)?.count).toBe(12);
    expect(snap14701.army.find((r) => r.unitId === 38)?.count).toBe(13);

    const snap1500 = extractSandboxSnapshotAt(tl, 1500, { lookup: LOOKUP, civ: 'Franks' });
    expect(snap1500.villagers.alive).toBe(49);
    const duelOut = buildSandboxDuelExport({
      mode: 'single',
      core: CORE,
      trees: plannerCtx.trees,
      dataVersion: DATA_VER,
      snapshotA: snap1500,
      optionsA: { originalCiv: 'Franks', includeStartingScout: false },
    });
    expect(duelOut.ready).toBe(true);
    expect(duelOut.sideA.rows).toHaveLength(1);
    expect(duelOut.sideA.rows[0]!.unitId).toBe(38);
    expect(duelOut.sideA.rows[0]!.qty).toBe(13);
    expect(duelOut.sideA.omittedUnits.some((u) => u.unitId === 125 && u.count === 7)).toBe(true);
  });

  it('多方案守恒：常规无延展、外部骚扰次金补营、孟加拉买石、波兰兼产与西班牙升代零噪音', () => {
    // 1) 常规无延展（含 tickFarms 续田回调 + 非延展快照对齐）
    const noHzGoal = franksMainGoal();
    delete noHzGoal.horizonSec;
    const noHz = planCustomBuild(plannerCtx, noHzGoal);
    expect(noHz.status).toBe('feasible');
    assertFullConservation(noHz.timeline!, '法兰克无延展', 1);
    const endNoHz = effectiveTimelineEndSec(noHz.timeline!);
    const noHzSnap = extractSandboxSnapshotAt(noHz.timeline!, endNoHz, { lookup: LOOKUP, civ: 'Franks' });
    const noHzSample = findTimelineSeriesSampleAt(noHz.timeline!.timelineSeries!.samples, endNoHz)!;
    expect(noHzSnap.economy.hasMacroLedger).toBe(false);
    expect(Math.abs(noHzSnap.economy.stock.wood - noHzSample.stock.wood)).toBeLessThan(1e-6);
    expect(Math.abs(noHzSnap.economy.cumulativeGathered.wood - noHzSample.cumulativeGathered.wood)).toBeLessThan(1e-6);

    // 2) 外部骚扰 + 次金补营（相位 2 精确收口：751.2 / 751.3 / 777.6 / 811.2 零残差）
    const harass = planCustomBuild(plannerCtx, {
      civ: 'Franks',
      targetAge: 3,
      milestoneBuildings: [{ buildingId: 101, count: 2 }],
      steadyProduction: [
        { unitId: 83, buildingId: 109, count: 1 },
        { unitId: 38, buildingId: 101, count: 2 },
      ],
      simParams: {
        harassmentEvents: [
          { type: 'gold_relocate', atSec: 720, campStrategy: 'build_camp' },
          { type: 'raid_shelter', atSec: 630, task: 'wood', count: 4, durationSec: 30 },
        ],
      },
    });
    expect(harass.status).toBe('feasible');
    const hTl = harass.timeline!;
    assertFullConservation(hTl, '法兰克外部骚扰补营', 1);
    const goldRep = hTl.harassmentReport?.receipts.find((r) => r.type === 'gold_relocate');
    expect(goldRep?.campPaidAt).not.toBeNull();
    const campPaidAt = goldRep!.campPaidAt!;
    const campDoneAt = goldRep!.campCompletedAt!;
    for (const checkAt of [
      Math.round((campPaidAt - 0.1) * 10) / 10,
      campPaidAt,
      campDoneAt,
      Math.round((campPaidAt + 59.9) * 10) / 10,
    ]) {
      const ledgerW = computeRollingResourceLedger(hTl.observationTrace, hTl.timelineSeries, checkAt, 'wood');
      expect(ledgerW.complete, `次金补营 @ ${checkAt}s complete`).toBe(true);
      expect(ledgerW.residualError, `次金补营 @ ${checkAt}s residual`).toBeLessThan(1e-5);
    }

    // 3) 孟加拉买石 2 手逐手记录
    const bengalis = planCustomBuild(plannerCtx, {
      civ: 'Bengalis',
      targetAge: 3,
      milestoneBuildings: [{ buildingId: 82, count: 1 }],
      steadyProduction: [
        { unitId: 83, buildingId: 109, count: 1 },
        { unitId: 1759, buildingId: 82, count: 1 },
      ],
      market: { strategy: 'buy-stone-castle', buyStoneLots: 2 },
    });
    expect(bengalis.status).toBe('feasible');
    assertFullConservation(bengalis.timeline!, '孟加拉买石', 1);
    const mktEvs = bengalis.timeline!.observationTrace!.cashflowEvents.filter((e) => e.kind === 'market_trade');
    expect(mktEvs.length).toBe(2);
    const mktAt = mktEvs[0]!.atSec;
    const goldMkt = computeRollingResourceLedger(bengalis.timeline!.observationTrace, bengalis.timeline!.timelineSeries, mktAt, 'gold');
    expect(goldMkt.complete).toBe(true);
    expect(goldMkt.marketNet).toBeLessThan(0);

    // 4) 波兰采石兼金：连续 before/after 衔接
    const poles = planCustomBuild(plannerCtx, {
      civ: 'Poles',
      targetAge: 3,
      milestoneBuildings: [{ buildingId: 82, count: 1 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }],
    });
    expect(poles.status).toBe('feasible');
    assertFullConservation(poles.timeline!, '波兰采石兼金', 1);
    const polesEvs = poles.timeline!.observationTrace!.cashflowEvents;
    for (let i = 1; i < polesEvs.length; i++) {
      for (const r of RES4) {
        expect(Math.abs(polesEvs[i - 1]!.after[r] - polesEvs[i]!.before[r])).toBeLessThan(1e-7);
      }
    }

    // 5) 西班牙升代返金抵消：零净额不写无意义 +20/-20 噪音，非升代科技正常记 tech_reward
    const spanish = planCustomBuild(plannerCtx, {
      civ: 'Spanish',
      targetAge: 3,
      techs: { ecoTechs: [202] },
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }],
    });
    expect(spanish.status).toBe('feasible');
    assertFullConservation(spanish.timeline!, '西班牙城堡升代', 1);
    const spEvs = spanish.timeline!.observationTrace!.cashflowEvents;
    const zeroNoise = spEvs.filter(
      (e) =>
        e.kind === 'age_up_grant' &&
        Math.abs(e.delta.food) <= 1e-9 &&
        Math.abs(e.delta.wood) <= 1e-9 &&
        Math.abs(e.delta.gold) <= 1e-9 &&
        Math.abs(e.delta.stone) <= 1e-9,
    );
    expect(zeroNoise).toHaveLength(0);
    expect(spEvs.some((e) => e.kind === 'tech_reward' && e.delta.gold > 0)).toBe(true);
  });

  it('16 分钟截断、超时短终点与显式较小 maxSec 零越界首兵且保留界内合法末兵', () => {
    // 1) hz = 16 (960s) 截断
    const hz16 = planCustomBuild(plannerCtx, franksMainGoal({ horizonSec: 960 }));
    expect(hz16.status).toBe('feasible');
    const tl16 = hz16.timeline!;
    expect(effectiveTimelineEndSec(tl16)).toBe(960);
    expect(timelineEndSec(tl16)).toBe(960);
    expect(tl16.timelineSeries!.endSec).toBe(960);
    expect(tl16.timelineSeries!.landingEndSec).toBe(960);
    const snap960 = extractSandboxSnapshotAt(tl16, 960, { lookup: LOOKUP, civ: 'Franks' });
    expect(snap960.firstCombatUnitAt).toBeNull();
    expect(findFirstCombatUnitTime(tl16, { core: CORE, trees: plannerCtx.trees, civ: 'Franks', lookup: LOOKUP })).toBeNull();
    const nodes16 = extractTimelineKeyNodes({ timelineA: tl16, core: CORE, trees: plannerCtx.trees, civA: 'Franks', lookup: LOOKUP });
    expect(nodes16.every((n) => n.atSec <= 960 + 1e-6)).toBe(true);
    expect(nodes16.some((n) => n.kind === 'first_unit')).toBe(false);

    // 2) house=0 & hz=16（超时 + 短观察终点）
    const timeout16 = planCustomBuild(plannerCtx, franksMainGoal({ horizonSec: 960, simParams: { autoHouses: false } }));
    const tlTimeout = timeout16.timeline;
    expect(tlTimeout).toBeDefined();
    expect(tlTimeout!.timelineSeries!.endSec).toBe(960);
    expect(tlTimeout!.timelineSeries!.landingEndSec).toBe(960);
    expect(timelineEndSec(tlTimeout!)).toBe(960);

    // 3) 显式较小 maxSec = 1300：夹紧查询 t 且保留界内合法末兵
    const hz25 = planCustomBuild(plannerCtx, franksMainGoal({ horizonSec: 1500 })).timeline!;
    const clampedSnap = extractSandboxSnapshotAt(hz25, 1450, { lookup: LOOKUP, civ: 'Franks', maxSec: 1300 });
    expect(clampedSnap.atSec).toBe(1300);
    expect(clampedSnap.clamped).toBe(true);
    expect(clampedSnap.timelineEndSec).toBe(1300);
    const nodes1300 = extractTimelineKeyNodes({
      timelineA: hz25,
      core: CORE,
      trees: plannerCtx.trees,
      civA: 'Franks',
      lookup: LOOKUP,
      maxSec: 1300,
    });
    const lastNode = nodes1300.find((n) => n.kind === 'last_unit');
    expect(lastNode).toBeDefined();
    expect(lastNode!.atSec).toBeLessThanOrEqual(1300);
    expect(lastNode!.atSec).toBeGreaterThanOrEqual(1178.4);
  });

  it('稀疏样本夹具（10s 与 12s 间停 11.1s 读 10s 库存不提前）与缺记录守卫', () => {
    const series: TimelineSeriesTrace = {
      endSec: 12,
      landingEndSec: 12,
      samples: [
        {
          atSec: 0,
          reachedAge: 1,
          activeTcCount: 1,
          aliveVillagers: 3,
          villagers: { food: 2, wood: 1, gold: 0, stone: 0, build: 0, harassed: 0, idle: 0 },
          stock: { food: 200, wood: 70, gold: 100, stone: 200 },
          cumulativeGathered: { food: 0, wood: 0, gold: 0, stone: 0 },
          popUsed: 4,
          popCap: 5,
          combatArmyCount: 0,
          fishingShips: 0,
        },
        {
          atSec: 10,
          reachedAge: 1,
          activeTcCount: 1,
          aliveVillagers: 3,
          villagers: { food: 2, wood: 1, gold: 0, stone: 0, build: 0, harassed: 0, idle: 0 },
          stock: { food: 200, wood: 70, gold: 100, stone: 200 },
          cumulativeGathered: { food: 0, wood: 0, gold: 0, stone: 0 },
          popUsed: 4,
          popCap: 5,
          combatArmyCount: 0,
          fishingShips: 0,
        },
        {
          atSec: 12,
          reachedAge: 1,
          activeTcCount: 1,
          aliveVillagers: 3,
          villagers: { food: 2, wood: 1, gold: 0, stone: 0, build: 0, harassed: 0, idle: 0 },
          stock: { food: 200, wood: 10, gold: 100, stone: 200 },
          cumulativeGathered: { food: 0, wood: 0, gold: 0, stone: 0 },
          popUsed: 4,
          popCap: 5,
          combatArmyCount: 0,
          fishingShips: 0,
        },
      ],
    };
    const obs: BuildSimObservationTrace = {
      schemaVersion: 1,
      preSpendStock: { food: 200, wood: 70, gold: 100, stone: 200 },
      stepPreStock: [{ food: 200, wood: 70, gold: 100, stone: 200 }],
      cashflowEvents: [
        {
          atSec: 12,
          seq: 1,
          stepIndex: 0,
          kind: 'build_foundation',
          before: { food: 200, wood: 70, gold: 100, stone: 200 },
          delta: { food: 0, wood: -60, gold: 0, stone: 0 },
          after: { food: 200, wood: 10, gold: 100, stone: 200 },
          labelZh: '农田',
        },
      ],
      buildings: [],
      units: [],
      stepActions: [],
      ledgerComplete: true,
    };

    const at111 = computeRollingResourceLedger(obs, series, 11.1, 'wood');
    expect(at111.complete).toBe(true);
    expect(at111.closing).toBe(70);
    expect(at111.paidOut).toBe(0);

    const incomplete = computeRollingResourceLedger({ ...obs, ledgerComplete: false }, series, 11.1, 'wood');
    expect(incomplete.complete).toBe(false);
  });
});
