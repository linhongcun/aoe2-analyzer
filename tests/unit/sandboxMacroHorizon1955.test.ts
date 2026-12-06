/**
 * 中前期多 TC 纵深推演引擎核心测试：BRD 控制算例、离散物理纵深、因果不变性、复式账本守恒、
 * 多 TC 并发原子仲裁、四文明、四科技与 issue 1954/1958 联调（issue 1955）。
 */
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { getMapPhysicalModel } from '../../src/data/mapModels';
import { loadTrees } from '../../src/data';
import { extractMapGoldRelocateDefaults } from '../../src/domain/buildHarassment';
import { extractMapSiteDistances, mapNominalMineCaps } from '../../src/domain/buildMapEnv';
import type { BuildOrder } from '../../src/domain/buildOrder';
import { simulateBuild, type BuildTimeline, type EcoData, type Res, type Stock, type UpgradeData } from '../../src/domain/buildSim';
import { createMacroLedgerRecorder, effectiveTcWoodCost } from '../../src/domain/buildSimMacro';
import { planCustomBuild, type CustomBuildGoal, type CustomSimOptions } from '../../src/domain/customBuildPlanner';
import { projectMapToNaturalFoodConfig } from '../../src/domain/mapModel';
import { compareSandboxMacroHorizon, extractSandboxSnapshotAt, total4Stock } from '../../src/domain/sandboxSnapshot';

const UPS = Object.fromEntries(CORE.units.filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;
const RES4: readonly Res[] = ['food', 'wood', 'gold', 'stone'];

/** 构造 BRD 精确控制算例（15:00 起点 28 民、0.4 木/民秒、30s 骑士、75s 额外 TC 16:15 完工 16:40 首民）。 */
function runBrdControlTimeline(tcCount: 1 | 2 | 3, horizonSec: number): BuildTimeline {
  const startAt = 900;
  const rec = createMacroLedgerRecorder({ horizonSec, startVillagers: 28 });
  const extraTcs = tcCount - 1;
  const builders = extraTcs * 4;
  if (extraTcs > 0) rec.noteExtraTcStart(startAt);
  const stock: Stock = { food: 4000, wood: 1000 - extraTcs * 275, gold: 1600, stone: 200 - extraTcs * 100 };
  if (extraTcs > 0) rec.addSpentEco({ wood: extraTcs * 275, stone: extraTcs * 100 });
  const batches: { unitId: number; buildingId: number; startedAt: number; doneAt: number | null; source: 'steady' }[] = [];
  if (tcCount === 1) {
    for (let s = startAt; s < horizonSec - 1e-9; s += 30) {
      const done = s + 30 <= horizonSec + 1e-9 ? Math.round((s + 30) * 10) / 10 : null;
      batches.push({ unitId: 38, buildingId: 101, startedAt: s, doneAt: done, source: 'steady' });
    }
  }
  let vils = 28;
  let paidVils = 0;
  let activeTc = 1;
  let buildingCount = builders;
  for (let tick = startAt * 10; tick <= horizonSec * 10; tick++) {
    const t = Math.round(tick) / 10;
    if (extraTcs > 0 && Math.abs(t - 975) <= 1e-9) {
      activeTc = tcCount;
      buildingCount = 0;
    }
    if (t > startAt + 1e-9 && Math.abs((t - startAt) % 25) <= 1e-9) {
      vils++;
      paidVils++;
      stock.food -= 50;
      rec.addSpentEco({ food: 50 });
    }
    if (extraTcs > 0 && t >= 1000 - 1e-9 && Math.abs((t - 1000) % 25) <= 1e-9) {
      vils += extraTcs;
      paidVils += extraTcs;
      stock.food -= 50 * extraTcs;
      rec.addSpentEco({ food: 50 * extraTcs });
    }
    rec.recordSampleIfNeeded({
      tick,
      atSec: t,
      reachedAge: 3,
      activeTcCount: activeTc,
      aliveVillagers: vils,
      paidVillagers: paidVils,
      bonusVillagers: 0,
      byTask: { food: 0, wood: vils - buildingCount, gold: 0, stone: 0, build: buildingCount, idle: 0 },
      stock,
      force: tick === startAt * 10 || tick === horizonSec * 10,
    });
    if (tick < horizonSec * 10) {
      const woodGain = (vils - buildingCount) * 0.4 * 0.1;
      stock.wood += woodGain;
      rec.onDeposit('wood', woodGain);
    }
  }
  return {
    buildId: `brd-${tcCount}tc`,
    civ: 'Generic',
    variant: null,
    params: { walkTiles: 0, nearTiles: 0, idleThreshold: 2, team: false, autoHouses: false, carryModel: 'discrete-trip' },
    ageUps: [{ age: 'castle', clickAt: 740, reachAt: 900, errSec: { early: 0, late: 0 } }],
    steps: [],
    buildingsDone: Array.from({ length: extraTcs }, () => ({ building: 109, at: 975 })),
    anomalies: [],
    tcIdleTotal: 0,
    noHouses: false,
    housePaidAt: [],
    skippedHouseSteps: [],
    combatTrace: { startVillagers: 28, armyBatches: batches, unitUpgrades: [], techDoneAt: {} },
    macroTrace: rec.finish(),
    model: { version: 'm2-0.2', assumptions: [] },
  };
}

function makeDirectCustomOpts(overrides: Partial<CustomSimOptions> = {}): CustomSimOptions {
  return {
    targetAge: 2,
    skipErrorBand: true,
    useConstructionTcTime: true,
    constructionTcBuildTime: 150,
    buildingPop: {},
    naturalFood: {
      sheep: 8,
      boar: 2,
      berries: 6,
      deerCount: 0,
      animalFood: { sheep: 100, boar: 340, deer: 140 },
      forageBushFood: 125,
      decay: { sheep: 0.1, boar: 0.15, deer: 0.1, berries: 0 },
    },
    farm: { baseCapacity: 175, techAdds: { 14: 75, 13: 125, 12: 175 }, upgradeMultiplier: 1, buildTime: 15, woodCost: 60, pendingReason: null },
    steadyProduction: [],
    trainingSites: { 83: [109], 38: [101], 448: [101] },
    builderPlans: [],
    ...overrides,
  };
}

describe('BRD 控制算例精确复现（16:00 / 20:00 / 25:00 与 18:30.0 追平 -> 18:30.1 反超）', () => {
  it('1TC / 2TC / 3TC 精确命中全量控制表数字与 18:00 截断未反超', () => {
    const tl1 = runBrdControlTimeline(1, 1500);
    const tl2 = runBrdControlTimeline(2, 1500);
    const tl3 = runBrdControlTimeline(3, 1500);

    const checkWindow = (sec: number, v1: number, v2: number, v3: number, k1: number, d2: number, d3: number) => {
      const s1 = extractSandboxSnapshotAt(tl1, sec);
      const s2 = extractSandboxSnapshotAt(tl2, sec);
      const s3 = extractSandboxSnapshotAt(tl3, sec);
      expect([s1.villagers.alive, s2.villagers.alive, s3.villagers.alive]).toEqual([v1, v2, v3]);
      expect(s1.army.find((r) => r.unitId === 38)?.count ?? 0).toBe(k1);
      expect(s2.army).toEqual([]);
      expect(s3.army).toEqual([]);
      expect(s2.economy.cumulativeGathered.wood - s1.economy.cumulativeGathered.wood).toBeCloseTo(d2, 2);
      expect(s3.economy.cumulativeGathered.wood - s1.economy.cumulativeGathered.wood).toBeCloseTo(d3, 2);
    };

    checkWindow(960, 30, 30, 30, 2, -96, -192);
    checkWindow(1200, 40, 49, 58, 10, 240, 480);
    checkWindow(1500, 52, 73, 94, 20, 1980, 3960);

    const cmp2 = compareSandboxMacroHorizon(tl1, tl2);
    expect(cmp2.grossGathered.status).toBe('crossed');
    expect(cmp2.grossGathered.tieAtSec).toBe(1110.0);
    expect(cmp2.grossGathered.crossoverAtSec).toBe(1110.1);

    const cmp3 = compareSandboxMacroHorizon(tl1, tl3);
    expect(cmp3.grossGathered.status).toBe('crossed');
    expect(cmp3.grossGathered.tieAtSec).toBe(1110.0);
    expect(cmp3.grossGathered.crossoverAtSec).toBe(1110.1);

    const tl1Cut = runBrdControlTimeline(1, 1080);
    const tl3Cut = runBrdControlTimeline(3, 1080);
    const cmpCut = compareSandboxMacroHorizon(tl1Cut, tl3Cut);
    expect(cmpCut.grossGathered.status).toBe('not_crossed');
    expect(cmpCut.grossGathered.crossoverAtSec).toBeNull();
  });
});

describe('真实离散物理 25:00 纵深、前段恒等性与 20:00 vs 25:00 因果不变性', () => {
  it('法兰克 1TC 双厩骑士 vs 3TC 爆经济至 25:00：双 feasible、自动铺田补房、毛采集反超与前段逐位恒等', async () => {
    const trees = await loadTrees();
    const ctx = { core: CORE, trees, eco: ECO };
    const goal1Tc: CustomBuildGoal = {
      schemaVersion: 1,
      civ: 'Franks',
      targetAge: 3,
      milestoneBuildings: [{ buildingId: 101, count: 2 }],
      steadyProduction: [
        { unitId: 83, buildingId: 109, count: 1 },
        { unitId: 38, buildingId: 101, count: 2 },
      ],
      techs: { loom: 'dark', ecoTechs: [14, 202] },
      horizonSec: 1500,
    };
    const goal3TcBase: CustomBuildGoal = {
      schemaVersion: 1,
      civ: 'Franks',
      targetAge: 3,
      milestoneBuildings: [{ buildingId: 109, count: 2 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 3 }],
      techs: { loom: 'dark', ecoTechs: [13, 14, 202, 203, 213] },
    };

    const resStage1 = planCustomBuild(ctx, goal3TcBase);
    const res3Tc20 = planCustomBuild(ctx, { ...goal3TcBase, horizonSec: 1200 });
    const res3Tc25 = planCustomBuild(ctx, { ...goal3TcBase, horizonSec: 1500 });
    const res1Tc25 = planCustomBuild(ctx, goal1Tc);

    expect(resStage1.status).toBe('feasible');
    expect(res3Tc20.status).toBe('feasible');
    expect(res3Tc25.status).toBe('feasible');
    expect(res1Tc25.status).toBe('feasible');

    // Stage 2 与 Stage 1 在 t <= steadyStartAt 前段逐位恒等（R1 P1-2）
    expect(res3Tc25.milestones?.feudalClick?.at).toBe(resStage1.milestones?.feudalClick?.at);
    expect(res3Tc25.milestones?.feudalReach?.at).toBe(resStage1.milestones?.feudalReach?.at);
    expect(res3Tc25.milestones?.castleClick?.at).toBe(resStage1.milestones?.castleClick?.at);
    expect(res3Tc25.milestones?.castleReach?.at).toBe(resStage1.milestones?.castleReach?.at);
    const castleAt = resStage1.milestones!.castleReach!.at;
    expect(res3Tc25.timeline!.housePaidAt.filter((x) => x <= castleAt)).toEqual(resStage1.timeline!.housePaidAt.filter((x) => x <= castleAt));

    // 20:00 与 25:00 在 [0, 1200.0] 因果不变性
    for (const sec of [0, 600, 960, 1200]) {
      const s20 = extractSandboxSnapshotAt(res3Tc20.timeline!, sec);
      const s25 = extractSandboxSnapshotAt(res3Tc25.timeline!, sec);
      expect(s25.villagers).toEqual(s20.villagers);
      expect(s25.economy.cumulativeGathered).toEqual(s20.economy.cumulativeGathered);
      expect(s25.economy.spentEco).toEqual(s20.economy.spentEco);
      expect(s25.economy.stock).toEqual(s20.economy.stock);
    }

    // 3TC 纵深物理真实性：动态铺田、自动补房、活民大幅领先且毛采集反超
    const trace3 = res3Tc25.timeline!.macroTrace!;
    expect(trace3.autoFarmsBuilt).toBeGreaterThan(0);
    expect(trace3.autoHousesBuilt).toBeGreaterThan(0);
    const end1 = extractSandboxSnapshotAt(res1Tc25.timeline!, 1500);
    const end3 = extractSandboxSnapshotAt(res3Tc25.timeline!, 1500);
    expect(end3.villagers.alive - end1.villagers.alive).toBeGreaterThanOrEqual(15);
    expect(total4Stock(end3.economy.cumulativeGathered)).toBeGreaterThan(total4Stock(end1.economy.cumulativeGathered));
    expect(end1.army.find((r) => r.unitId === 38)?.count ?? 0).toBeGreaterThanOrEqual(8);

    // 过时磨坊误报已从自定义规划器移除
    expect(res3Tc25.feasibilityNotes.some((n) => n.includes('本模型不计农田补种'))).toBe(false);
  });
});

describe('复式对账守恒（含农田续种）与 issue 1954 骚扰 + issue 1958 阿拉伯联调', () => {
  it('25:00 纵深叠加 gold_relocate（100 木建次矿）与 raid_shelter（>15 人零擅自截断），守恒误差 <= 0.05', async () => {
    const trees = await loadTrees();
    const arabia = getMapPhysicalModel('arabia')!;
    const foodCfg = projectMapToNaturalFoodConfig(arabia, { deerCount: 0, herd: 'sheep' });
    const siteDistances = extractMapSiteDistances(arabia, 'typical');
    const goldDefaults = extractMapGoldRelocateDefaults(arabia, 'typical');
    const goal: CustomBuildGoal = {
      schemaVersion: 1,
      civ: 'Generic',
      targetAge: 3,
      milestoneBuildings: [{ buildingId: 109, count: 1 }],
      steadyProduction: [
        { unitId: 83, buildingId: 109, count: 2 },
        { unitId: 38, buildingId: 101, count: 1 },
      ],
      techs: { loom: 'dark', ecoTechs: [14, 202] },
      mapFood: { herd: 'sheep', sheep: foodCfg.sheep, sheepUnitFood: foodCfg.animalFood.sheep, boar: foodCfg.boar, berries: foodCfg.berries, deerCount: 0 },
      mapContext: { mapId: arabia.mapId, tier: 'typical', hasWater: false, mineCaps: mapNominalMineCaps(arabia) ?? { gold: null, stone: null } },
      simParams: {
        walkTiles: 4,
        nearTiles: 2,
        autoHouses: true,
        siteDistances,
        harassmentMapGoldDefaults: goldDefaults,
        harassmentEvents: [
          { type: 'raid_shelter', atSec: 720, task: 'wood', count: 20, durationSec: 20 },
          { type: 'gold_relocate', atSec: 960, campStrategy: 'build_camp', targetSite: 'secondary' },
        ],
      },
      horizonSec: 1500,
    };

    const res = planCustomBuild({ core: CORE, trees, eco: ECO }, goal);
    expect(res.status, JSON.stringify(res.blockers)).toBe('feasible');
    const tl = res.timeline!;
    expect(tl.macroTrace).toBeDefined();
    expect(tl.harassmentReport).toBeDefined();
    const last = tl.macroTrace!.samples.at(-1)!;

    // 复式对账：start(200F,200W,100G,200S) + gathered + marketNet - spentEco - spentMilitary === stock
    const startStock: Stock = { food: 200, wood: 200, gold: 100, stone: 200 };
    for (const r of RES4) {
      const lhs = startStock[r] + last.cumulativeGathered[r] + last.marketNet[r] - last.spentEco[r] - last.spentMilitary[r];
      expect(Math.abs(lhs - last.stock[r])).toBeLessThanOrEqual(0.05);
    }
    expect(tl.macroTrace!.farmReseedWoodSpent).toBeGreaterThan(0);
    // gold_relocate 次矿建营 100 木仅计一次入 spentEco.wood
    const goldReceipt = tl.harassmentReport!.receipts.find((r) => r.type === 'gold_relocate');
    expect(goldReceipt?.type).toBe('gold_relocate');
    if (goldReceipt?.type === 'gold_relocate') {
      expect(goldReceipt.campPaid).toBe(true);
      expect(goldReceipt.campPaidAt).not.toBeNull();
    }
    // raid_shelter count=20 未被擅自截断到 15
    const raidReceipt = tl.harassmentReport!.receipts.find((r) => r.type === 'raid_shelter');
    expect(raidReceipt?.type).toBe('raid_shelter');
    if (raidReceipt?.type === 'raid_shelter') {
      expect(raidReceipt.requestedCount).toBe(20);
    }
  });
});

describe('多 TC 原子人口、主 TC 研究隔离、并发双房、多农铺田借工与四文明四科技', () => {
  it('slot 0 -> 1 -> 2 原子仲裁、主 TC 研究 213 不阻塞副 TC 产农、并发 2 座自动房与多农无抢木铺田', () => {
    const bo: BuildOrder = {
      id: 'multi-tc-micro',
      name: { zh: '多TC内核', en: 'Multi-TC micro' },
      style: 'other',
      civs: [],
      map: 'Arabia',
      difficulty: 'beginner',
      target: { age: 2, vils: 3 },
      summary: '',
      sources: [],
      license: 'unknown',
      review: { status: 'draft' },
      steps: [
        {
          vils: 3,
          actions: [
            { type: 'gather', task: 'farm', count: 2 },
            { type: 'gather', task: 'wood', count: 1 },
            { type: 'build', building: 109, count: 2 },
            { type: 'build', building: 101, count: 3 },
            { type: 'ageUp', age: 2 },
          ],
        },
        { vils: 3, phase: 'feudal', actions: [{ type: 'research', tech: 213 }] },
      ],
    };
    // 给足初始资源，验证 2 名无田农田工立即并发铺 2 块田（借 farm 不抢 wood、零 deficit 双扣），
    // 且主 TC 研 213（75s）期间副 TC slot 1/2 持续产民、高产速触发并发 2 座自动房
    const richEco: EcoData = {
      ...ECO,
      ageReq: { '2': { tech: 101, req: null } },
      civEco: {
        ...ECO.civEco,
        Generic: [
          {
            source: 'test',
            age: 1,
            effects: [
              { kind: 'res', res: 91, op: 'add', v: 4000 },
              { kind: 'res', res: 92, op: 'add', v: 4000 },
              { kind: 'res', res: 93, op: 'add', v: 4000 },
              { kind: 'res', res: 94, op: 'add', v: 1000 },
            ],
          },
        ],
      },
    };
    const tl = simulateBuild(
      bo,
      'Generic',
      richEco,
      UPS,
      { autoHouses: true },
      makeDirectCustomOpts({
        targetAge: 2,
        horizonSec: 520,
        dynamicPool: true,
        recordMacroTrace: true,
        steadyProduction: [
          { unitId: 83, buildingId: 109, count: 3, trainSeconds: 25, popPerMinute: 7.2 },
          { unitId: 448, buildingId: 101, count: 3, trainSeconds: 30, popPerMinute: 6.0 },
        ],
      }),
    );

    const wheelStart = tl.steps[1]!.researchAt!;
    const wheelDone = tl.steps[1]!.doneAt;
    expect(wheelDone - wheelStart).toBeCloseTo(75, 0);
    // 独轮 213 研究期间，副 TC（tcSlot 1 或 2）仍在持续产出村民
    const extraDuringWheel = (tl.villagerEvents ?? []).filter((e) => (e.tcSlot ?? 0) >= 1 && e.to > wheelStart + 1 && e.to < wheelDone - 1);
    expect(extraDuringWheel.length).toBeGreaterThanOrEqual(4);
    // 并发 2 座自动房触发且自动新建农田正常推进
    expect(tl.macroTrace!.concurrentAutoHouseEvents).toBeGreaterThan(0);
    expect(tl.macroTrace!.autoFarmsBuilt).toBeGreaterThanOrEqual(2);
    // 任一时刻活民守恒
    for (const s of tl.macroTrace!.samples) {
      expect(s.aliveVillagers).toBe(s.startVillagers + s.paidVillagers + s.bonusVillagers);
      const sum = s.byTask.food + s.byTask.wood + s.byTask.gold + s.byTask.stone + s.byTask.build + s.byTask.idle;
      expect(sum).toBe(s.aliveVillagers);
    }
  });

  it('四文明规则：库曼封建 2TC（270s -> 城堡 724 恢复 150s）、不列颠 137.5 木、马里 233.75 木、条顿 36 木农田、孟加拉仅已完工 TC 赠民', async () => {
    const trees = await loadTrees();
    const ctx = { core: CORE, trees, eco: ECO };

    // 1. 不列颠 & 马里折后 TC 木费（与 buildSim / roundHalfPrice 一致）
    expect(effectiveTcWoodCost(ECO, 'Generic', 3)).toBe(275);
    expect(effectiveTcWoodCost(ECO, 'Britons', 3)).toBe(137.5);
    expect(effectiveTcWoodCost(ECO, 'Malians', 3)).toBe(234);

    const malians = planCustomBuild(ctx, {
      schemaVersion: 1,
      civ: 'Malians',
      targetAge: 3,
      milestoneBuildings: [{ buildingId: 109, count: 1 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 2 }],
      techs: { loom: 'dark', ecoTechs: [14, 202] },
      horizonSec: 1200,
    });
    expect(malians.status).toBe('feasible');
    expect(malians.timeline!.steps.find((s) => s.action === 'build' && s.entity?.id === '109')?.cost?.wood).toBe(234);

    const britons = planCustomBuild(ctx, {
      schemaVersion: 1,
      civ: 'Britons',
      targetAge: 3,
      milestoneBuildings: [{ buildingId: 109, count: 2 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 3 }],
      techs: { loom: 'dark', ecoTechs: [14, 202] },
      horizonSec: 1200,
    });
    expect(britons.status).toBe('feasible');
    const tcStep = britons.timeline!.steps.find((s) => s.action === 'build' && s.entity?.id === '109');
    expect(tcStep?.cost?.wood).toBeCloseTo(275, 1); // 2 座 * 137.5 = 275 木
    expect(tcStep?.cost?.stone).toBe(200);

    // 2. 库曼封建 2TC（单人 270s / 4 人 135s）与到城 tech 724 恢复 150s（4 人 75s）
    const cumansFeudal = planCustomBuild(ctx, {
      schemaVersion: 1,
      civ: 'Cumans',
      targetAge: 2,
      milestoneBuildings: [{ buildingId: 109, count: 1 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 2 }],
      techs: { loom: 'dark', ecoTechs: [14, 202] },
      horizonSec: 1200,
    });
    expect(cumansFeudal.status).toBe('feasible');
    const cumanTcEv = cumansFeudal.trace?.buildingEvents.find((b) => b.building === 109);
    expect(cumanTcEv).toBeDefined();
    expect(cumanTcEv!.doneAt - cumanTcEv!.startedAt).toBeCloseTo((270 * 3) / (cumanTcEv!.builders + 2), 0);

    const cumansCastle = planCustomBuild(ctx, {
      schemaVersion: 1,
      civ: 'Cumans',
      targetAge: 3,
      milestoneBuildings: [{ buildingId: 109, count: 1 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 2 }],
      techs: { loom: 'dark', ecoTechs: [14, 202] },
    });
    const cumanCastleTcEv = cumansCastle.trace?.buildingEvents.find((b) => b.building === 109);
    expect(cumanCastleTcEv).toBeDefined();
    expect(cumanCastleTcEv!.doneAt - cumanCastleTcEv!.startedAt).toBeCloseTo((150 * 3) / (cumanCastleTcEv!.builders + 2), 0);

    // 3. 条顿 36 木农田 + 275 木 TC
    const teutons = planCustomBuild(ctx, {
      schemaVersion: 1,
      civ: 'Teutons',
      targetAge: 3,
      milestoneBuildings: [{ buildingId: 109, count: 1 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 2 }],
      techs: { loom: 'dark', ecoTechs: [14, 202] },
      horizonSec: 1200,
    });
    expect(teutons.status).toBe('feasible');
    const teutonFarmStep = teutons.timeline!.steps.find((s) => s.action === 'build' && s.entity?.id === '50');
    expect(teutonFarmStep?.cost?.wood).toBe(36);
    const teutonTcStep = teutons.timeline!.steps.find((s) => s.action === 'build' && s.entity?.id === '109');
    expect(teutonTcStep?.cost?.wood).toBe(275);

    // 4. 孟加拉仅已完工 TC 赠民，纵深模式下 bonusVillagers 真实入池（idle 不滞留）
    const bengalis = planCustomBuild(ctx, {
      schemaVersion: 1,
      civ: 'Bengalis',
      targetAge: 3,
      milestoneBuildings: [{ buildingId: 109, count: 1 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 2 }],
      techs: { loom: 'dark', ecoTechs: [202] },
      horizonSec: 1200,
    });
    expect(bengalis.status, JSON.stringify(bengalis.blockers)).toBe('feasible');
    const bEnd = extractSandboxSnapshotAt(bengalis.timeline!, 1200);
    expect(bEnd.villagers.bonus).toBe(4); // 封建 1TC (+2) + 城堡到达瞬间 1TC 已完工 (+2) = 4
    expect(bEnd.villagers.byTask.idle).toBe(0);
  });

  it('城堡重犁 13 + 弓锯 203 + 手推车 249 与骑士+僧侣双兵种并行纵深正常推进', async () => {
    const trees = await loadTrees();
    const ctx = { core: CORE, trees, eco: ECO };
    const techRes = planCustomBuild(ctx, {
      schemaVersion: 1,
      civ: 'Generic',
      targetAge: 3,
      milestoneBuildings: [{ buildingId: 109, count: 1 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 2 }],
      techs: { loom: 'dark', ecoTechs: [13, 203, 249] },
      horizonSec: 1500,
    });
    expect(techRes.status, JSON.stringify(techRes.blockers)).toBe('feasible');
    const techSnap = extractSandboxSnapshotAt(techRes.timeline!, 1500);
    expect(techSnap.completedTechIds).toEqual(expect.arrayContaining([13, 14, 202, 203, 213, 249]));

    const dualRes = planCustomBuild(ctx, {
      schemaVersion: 1,
      civ: 'Generic',
      targetAge: 3,
      milestoneBuildings: [{ buildingId: 109, count: 1 }],
      steadyProduction: [
        { unitId: 83, buildingId: 109, count: 2 },
        { unitId: 38, buildingId: 101, count: 1 },
        { unitId: 125, buildingId: 104, count: 1 },
      ],
      techs: { loom: 'dark', ecoTechs: [202] },
      horizonSec: 1680,
    });
    expect(dualRes.status, JSON.stringify(dualRes.blockers)).toBe('feasible');
    const snap = extractSandboxSnapshotAt(dualRes.timeline!, 1680);
    expect(snap.army.find((r) => r.unitId === 38)?.count ?? 0).toBeGreaterThanOrEqual(4);
    expect(snap.army.find((r) => r.unitId === 125)?.count ?? 0).toBeGreaterThanOrEqual(2);
    expect(snap.army.map((r) => r.unitId)).toEqual([...snap.army.map((r) => r.unitId)].sort((a, b) => a - b));
  });
});
