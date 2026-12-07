import { describe, expect, it } from 'vitest';
import { loadTrees } from '../../src/data';
import { buildOrders } from '../../src/data/buildOrders';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { getMapPhysicalModel } from '../../src/data/mapModels';
import { extractMapGoldRelocateDefaults } from '../../src/domain/buildHarassment';
import { extractMapSiteDistances, mapNominalMineCaps } from '../../src/domain/buildMapEnv';
import type { BuildOrder } from '../../src/domain/buildOrder';
import { simulateBuild, type BuildTimeline, type EcoData, type MacroLedgerSample, type Res, type Stock, type UpgradeData } from '../../src/domain/buildSim';
import { createMacroLedgerRecorder, effectiveTcWoodCost } from '../../src/domain/buildSimMacro';
import { planCustomBuild, type CustomBuildGoal } from '../../src/domain/customBuildPlanner';
import { DAT } from '../../src/domain/datEffects';
import { projectMapToNaturalFoodConfig } from '../../src/domain/mapModel';
import {
  compareSandboxMacroHorizon,
  extractSandboxSnapshotAt,
  NON_COMBAT_ECO_UNIT_IDS,
  symmetricRound,
  timelineEndSec,
  total4Stock,
  VILLAGER_FORM_UNIT_IDS,
} from '../../src/domain/sandboxSnapshot';
import { buildSnapshotDataLookup } from '../../src/domain/sandboxSnapshotLookup';
import { villagerGroups } from '../../src/features/builds/timelineFollowups';

const UPS = Object.fromEntries(CORE.units.filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;
const LOOKUP = buildSnapshotDataLookup(CORE, DAT.civs);
const RES4: readonly Res[] = ['food', 'wood', 'gold', 'stone'];

const makeMacroSample = (atSec: number, vils: number, tc: number, grossWood: number, spentEcoWood: number): MacroLedgerSample => ({
  atSec,
  reachedAge: 3,
  activeTcCount: tc,
  aliveVillagers: vils,
  startVillagers: 3,
  paidVillagers: vils - 3,
  bonusVillagers: 0,
  byTask: { food: 0, wood: vils, gold: 0, stone: 0, build: 0, idle: 0 },
  cumulativeGathered: { food: 0, wood: grossWood, gold: 0, stone: 0 },
  stock: { food: 0, wood: grossWood - spentEcoWood, gold: 0, stone: 0 },
  spentEco: { food: 0, wood: spentEcoWood, gold: 0, stone: 0 },
  spentMilitary: { food: 0, wood: 0, gold: 0, stone: 0 },
  marketNet: { food: 0, wood: 0, gold: 0, stone: 0 },
});

const makeMacroTl = (id: string, samples: MacroLedgerSample[], horizonSec: number, firstExtraTcStartAt: number | null): BuildTimeline => ({
  buildId: id,
  civ: 'Generic',
  variant: null,
  params: { walkTiles: 4, nearTiles: 2, idleThreshold: 2, team: false, autoHouses: true, carryModel: 'discrete-trip' },
  ageUps: [{ age: 'castle', clickAt: 760, reachAt: 900, errSec: { early: 0, late: 0 } }],
  steps: [],
  buildingsDone: firstExtraTcStartAt !== null ? [{ building: 109, at: firstExtraTcStartAt + 75 }] : [],
  anomalies: [],
  tcIdleTotal: 0,
  noHouses: false,
  housePaidAt: [],
  skippedHouseSteps: [],
  macroTrace: { horizonSec, firstExtraTcStartAt, samples, autoFarmsBuilt: 0, autoHousesBuilt: 0, concurrentAutoHouseEvents: 0, farmReseedWoodSpent: 0 },
  model: { version: 'm2-0.2', assumptions: [] },
});

function runBrdControl(tcCount: 1 | 2 | 3, horizonSec: number): BuildTimeline {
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
      batches.push({ unitId: 38, buildingId: 101, startedAt: s, doneAt: s + 30 <= horizonSec + 1e-9 ? Math.round((s + 30) * 10) / 10 : null, source: 'steady' });
    }
  }
  let vils = 28,
    paidVils = 0,
    activeTc = 1,
    buildingCount = builders;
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
    ...makeMacroTl(`brd-${tcCount}tc`, [], horizonSec, extraTcs > 0 ? startAt : null),
    buildingsDone: Array.from({ length: extraTcs }, () => ({ building: 109, at: 975 })),
    combatTrace: { startVillagers: 28, armyBatches: batches, unitUpgrades: [], techDoneAt: {} },
    macroTrace: rec.finish(),
  };
}

describe('sandboxMacroHorizon: BRD control, 25:00 causal invariance, ledger, multi-TC & 4-civ rules', () => {
  it('reproduces BRD 1TC/2TC/3TC exact table, 18:30.0 tie -> 18:30.1 crossover, anti-false-positive & swap symmetry', () => {
    const [tl1, tl2, tl3] = [runBrdControl(1, 1500), runBrdControl(2, 1500), runBrdControl(3, 1500)];
    for (const [sec, v1, v2, v3, k1, d2, d3] of [
      [960, 30, 30, 30, 2, -96, -192],
      [1200, 40, 49, 58, 10, 240, 480],
      [1500, 52, 73, 94, 20, 1980, 3960],
    ] as const) {
      const [s1, s2, s3] = [extractSandboxSnapshotAt(tl1, sec), extractSandboxSnapshotAt(tl2, sec), extractSandboxSnapshotAt(tl3, sec)];
      expect([s1.villagers.alive, s2.villagers.alive, s3.villagers.alive]).toEqual([v1, v2, v3]);
      expect(s1.army.find((r) => r.unitId === 38)?.count ?? 0).toBe(k1);
      expect(s2.economy.cumulativeGathered.wood - s1.economy.cumulativeGathered.wood).toBeCloseTo(d2, 2);
      expect(s3.economy.cumulativeGathered.wood - s1.economy.cumulativeGathered.wood).toBeCloseTo(d3, 2);
    }
    for (const tlX of [tl2, tl3]) {
      expect(compareSandboxMacroHorizon(tl1, tlX).grossGathered).toMatchObject({ status: 'crossed', tieAtSec: 1110.0, crossoverAtSec: 1110.1 });
    }
    expect(compareSandboxMacroHorizon(runBrdControl(1, 1080), runBrdControl(3, 1080)).grossGathered).toMatchObject({ status: 'not_crossed', crossoverAtSec: null });

    const a = makeMacroTl('a', [makeMacroSample(0, 3, 1, 0, 0), makeMacroSample(120, 8, 1, 400, 100), makeMacroSample(900, 28, 1, 5000, 600), makeMacroSample(1500, 52, 1, 12000, 1500)], 1500, null);
    const b = makeMacroTl('b', [makeMacroSample(0, 3, 1, 0, 0), makeMacroSample(120, 8, 1, 450, 100), makeMacroSample(900, 28, 1, 5000, 1200), makeMacroSample(1500, 72, 3, 12200, 2500)], 1500, 900);
    const cmp = compareSandboxMacroHorizon(a, b);
    const swp = compareSandboxMacroHorizon(b, a);
    expect(cmp.netEcoPayback).toMatchObject({ status: 'not_crossed', crossoverAtSec: null });
    expect(swp.expansionSide).toBe('A');
    expect(symmetricRound(swp.grossGathered.endDeltaBMinusA)).toBe(-symmetricRound(cmp.grossGathered.endDeltaBMinusA));
    expect(compareSandboxMacroHorizon(a, a).grossGathered).toMatchObject({ status: 'tied', expansionSide: 'B', endDeltaBMinusA: 0 });

    const multiTl = makeMacroTl('multi', [], 1200, 900);
    multiTl.villagerEvents = [
      { from: 975, to: 1000, step: 10, tcSlot: 0 },
      { from: 975, to: 1000, step: 10, tcSlot: 1 },
      { from: 1000, to: 1025, step: 10, tcSlot: 1 },
      { from: 1000, to: 1025, step: 10, tcSlot: 0 },
    ];
    expect(villagerGroups(multiTl).map((g) => g.length)).toEqual([1, 2, 1]);
  });

  it('Franks 1TC vs 3TC causal invariance (20:00 vs 25:00), double-entry ledger with Arabia+harassment, & multi-TC wheel isolation', async () => {
    const trees = await loadTrees();
    const ctx = { core: CORE, trees, eco: ECO };
    const goal3: CustomBuildGoal = {
      schemaVersion: 1,
      civ: 'Franks',
      targetAge: 3,
      milestoneBuildings: [{ buildingId: 109, count: 2 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 3 }],
      techs: { loom: 'dark', ecoTechs: [13, 14, 202, 203, 213] },
    };
    const [rStage1, r20, r25] = [planCustomBuild(ctx, goal3), planCustomBuild(ctx, { ...goal3, horizonSec: 1200 }), planCustomBuild(ctx, { ...goal3, horizonSec: 1500 })];
    const r1Tc = planCustomBuild(ctx, {
      schemaVersion: 1,
      civ: 'Franks',
      targetAge: 3,
      milestoneBuildings: [{ buildingId: 101, count: 2 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }, { unitId: 38, buildingId: 101, count: 2 }],
      techs: { loom: 'dark', ecoTechs: [14, 202] },
      horizonSec: 1500,
    });
    for (const r of [rStage1, r20, r25, r1Tc]) expect(r.status).toBe('feasible');
    expect(r25.milestones?.castleReach?.at).toBe(rStage1.milestones?.castleReach?.at);
    for (const sec of [0, 600, 960, 1200]) {
      expect(extractSandboxSnapshotAt(r25.timeline!, sec).economy.stock).toEqual(extractSandboxSnapshotAt(r20.timeline!, sec).economy.stock);
    }
    expect(total4Stock(extractSandboxSnapshotAt(r25.timeline!, 1500).economy.cumulativeGathered)).toBeGreaterThan(
      total4Stock(extractSandboxSnapshotAt(r1Tc.timeline!, 1500).economy.cumulativeGathered),
    );

    const arabia = getMapPhysicalModel('arabia')!;
    const foodCfg = projectMapToNaturalFoodConfig(arabia, { deerCount: 0, herd: 'sheep' });
    const harRes = planCustomBuild(ctx, {
      schemaVersion: 1,
      civ: 'Generic',
      targetAge: 3,
      milestoneBuildings: [{ buildingId: 109, count: 1 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 2 }, { unitId: 38, buildingId: 101, count: 1 }],
      techs: { loom: 'dark', ecoTechs: [14, 202] },
      mapFood: { herd: 'sheep', sheep: foodCfg.sheep, sheepUnitFood: foodCfg.animalFood.sheep, boar: foodCfg.boar, berries: foodCfg.berries, deerCount: 0 },
      mapContext: { mapId: arabia.mapId, tier: 'typical', hasWater: false, mineCaps: mapNominalMineCaps(arabia) ?? { gold: null, stone: null } },
      simParams: {
        walkTiles: 4,
        nearTiles: 2,
        autoHouses: true,
        siteDistances: extractMapSiteDistances(arabia, 'typical'),
        harassmentMapGoldDefaults: extractMapGoldRelocateDefaults(arabia, 'typical'),
        harassmentEvents: [
          { type: 'raid_shelter', atSec: 720, task: 'wood', count: 20, durationSec: 20 },
          { type: 'gold_relocate', atSec: 960, campStrategy: 'build_camp', targetSite: 'secondary' },
        ],
      },
      horizonSec: 1500,
    });
    expect(harRes.status).toBe('feasible');
    const last = harRes.timeline!.macroTrace!.samples.at(-1)!;
    const startStock: Stock = { food: 200, wood: 200, gold: 100, stone: 200 };
    for (const r of RES4) {
      expect(Math.abs(startStock[r] + last.cumulativeGathered[r] + last.marketNet[r] - last.spentEco[r] - last.spentMilitary[r] - last.stock[r])).toBeLessThanOrEqual(0.05);
    }
    expect(harRes.timeline!.macroTrace!.farmReseedWoodSpent).toBeGreaterThan(0);

    const microBo: BuildOrder = {
      id: 'multi-tc-micro',
      name: { zh: '多TC', en: 'Multi-TC' },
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
        { vils: 3, actions: [{ type: 'gather', task: 'farm', count: 2 }, { type: 'gather', task: 'wood', count: 1 }, { type: 'build', building: 109, count: 2 }, { type: 'build', building: 101, count: 3 }, { type: 'ageUp', age: 2 }] },
        { vils: 3, phase: 'feudal', actions: [{ type: 'research', tech: 213 }] },
      ],
    };
    const richEco: EcoData = {
      ...ECO,
      ageReq: { '2': { tech: 101, req: null } },
      civEco: { ...ECO.civEco, Generic: [{ source: 'test', age: 1, effects: [{ kind: 'res', res: 91, op: 'add', v: 4000 }, { kind: 'res', res: 92, op: 'add', v: 4000 }, { kind: 'res', res: 93, op: 'add', v: 4000 }, { kind: 'res', res: 94, op: 'add', v: 1000 }] }] },
    };
    const microTl = simulateBuild(microBo, 'Generic', richEco, UPS, { autoHouses: true }, {
      targetAge: 2,
      skipErrorBand: true,
      useConstructionTcTime: true,
      constructionTcBuildTime: 150,
      buildingPop: {},
      naturalFood: { sheep: 8, boar: 2, berries: 6, deerCount: 0, animalFood: { sheep: 100, boar: 340, deer: 140 }, forageBushFood: 125, decay: { sheep: 0.1, boar: 0.15, deer: 0.1, berries: 0 } },
      farm: { baseCapacity: 175, techAdds: { 14: 75, 13: 125, 12: 175 }, upgradeMultiplier: 1, buildTime: 15, woodCost: 60, pendingReason: null },
      trainingSites: { 83: [109], 38: [101], 448: [101] },
      builderPlans: [],
      horizonSec: 520,
      dynamicPool: true,
      recordMacroTrace: true,
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 3, trainSeconds: 25, popPerMinute: 7.2 }, { unitId: 448, buildingId: 101, count: 3, trainSeconds: 30, popPerMinute: 6.0 }],
    });
    const wStart = microTl.steps[1]!.researchAt!;
    const wDone = microTl.steps[1]!.doneAt;
    expect((microTl.villagerEvents ?? []).filter((e) => (e.tcSlot ?? 0) >= 1 && e.to > wStart + 1 && e.to < wDone - 1).length).toBeGreaterThanOrEqual(4);
    expect(microTl.macroTrace!.concurrentAutoHouseEvents).toBeGreaterThan(0);
    expect(microTl.macroTrace!.autoFarmsBuilt).toBeGreaterThanOrEqual(2);
  });

  it('4-civ macro rules (Britons/Malians TC wood, Cumans 270s->150s, Teutons 36W farm, Bengalis bonus vils) & Castle techs', async () => {
    const trees = await loadTrees();
    const ctx = { core: CORE, trees, eco: ECO };
    expect([effectiveTcWoodCost(ECO, 'Generic', 3), effectiveTcWoodCost(ECO, 'Britons', 3), effectiveTcWoodCost(ECO, 'Malians', 3)]).toEqual([275, 137.5, 234]);

    const cumanFeudal = planCustomBuild(ctx, { schemaVersion: 1, civ: 'Cumans', targetAge: 2, milestoneBuildings: [{ buildingId: 109, count: 1 }], steadyProduction: [{ unitId: 83, buildingId: 109, count: 2 }], techs: { loom: 'dark', ecoTechs: [14, 202] }, horizonSec: 1200 });
    const tcEv = cumanFeudal.trace?.buildingEvents.find((b) => b.building === 109);
    expect(tcEv).toBeDefined();
    expect(tcEv!.doneAt - tcEv!.startedAt).toBeCloseTo((270 * 3) / (tcEv!.builders + 2), 0);

    const teutons = planCustomBuild(ctx, { schemaVersion: 1, civ: 'Teutons', targetAge: 3, milestoneBuildings: [{ buildingId: 109, count: 1 }], steadyProduction: [{ unitId: 83, buildingId: 109, count: 2 }], techs: { loom: 'dark', ecoTechs: [14, 202] }, horizonSec: 1200 });
    expect(teutons.timeline!.steps.find((s) => s.action === 'build' && s.entity?.id === '50')?.cost?.wood).toBe(36);

    const bengalis = planCustomBuild(ctx, { schemaVersion: 1, civ: 'Bengalis', targetAge: 3, milestoneBuildings: [{ buildingId: 109, count: 1 }], steadyProduction: [{ unitId: 83, buildingId: 109, count: 2 }], techs: { loom: 'dark', ecoTechs: [202] }, horizonSec: 1200 });
    const bEnd = extractSandboxSnapshotAt(bengalis.timeline!, 1200);
    expect(bEnd.villagers.bonus).toBe(4);
    expect(bEnd.villagers.byTask.idle).toBe(0);

    const techRes = planCustomBuild(ctx, { schemaVersion: 1, civ: 'Generic', targetAge: 3, milestoneBuildings: [{ buildingId: 109, count: 1 }], steadyProduction: [{ unitId: 83, buildingId: 109, count: 2 }], techs: { loom: 'dark', ecoTechs: [13, 203, 249] }, horizonSec: 1500 });
    expect(extractSandboxSnapshotAt(techRes.timeline!, 1500).completedTechIds).toEqual(expect.arrayContaining([13, 14, 202, 203, 213, 249]));
  });
});

describe('sandboxSnapshot & buildSnapshotDataLookup invariants', () => {
  it('freeCivTechIdsAtAge & freeCivUnitUpgradesAtAge have zero false positives and honor prereqs', () => {
    const spanishImp = LOOKUP.freeCivTechIdsAtAge!('Spanish', 4, new Set());
    for (const id of [67, 68, 75, 199, 200, 201, 74, 76, 77, 81, 82, 80, 211, 212, 219]) expect(spanishImp).not.toContain(id);
    const vietImp = LOOKUP.freeCivTechIdsAtAge!('Vietnamese', 4, new Set());
    for (const id of [202, 203, 221, 14, 13, 12, 55, 182, 278, 279, 213, 249]) expect(vietImp).not.toContain(id);
    expect(vietImp).toContain(315);

    expect(LOOKUP.freeCivTechIdsAtAge!('Koreans', 4, new Set())).not.toContain(64);
    expect(LOOKUP.freeCivTechIdsAtAge!('Koreans', 4, new Set([47]))).toContain(64);
    expect(LOOKUP.freeCivTechIdsAtAge!('Magyars', 2, new Set())).toContain(67);
    expect(LOOKUP.freeCivTechIdsAtAge!('Magyars', 2, new Set())).not.toContain(68);
    expect(LOOKUP.freeCivTechIdsAtAge!('Magyars', 4, new Set())).toEqual(expect.arrayContaining([67, 68, 75]));
    expect(LOOKUP.freeCivTechIdsAtAge!('Turks', 4, new Set())).toContain(47);
    expect(LOOKUP.freeCivUnitUpgradesAtAge!('Bulgarians', 4)).toEqual([75, 77, 473]);
    expect(LOOKUP.freeCivUnitUpgradesAtAge!('Ethiopians', 3)).toEqual([358]);
    expect(LOOKUP.freeCivUnitUpgradesAtAge!('Turks', 4)).toEqual([441, 546]);
  });

  it('extractSandboxSnapshotAt enforces exact-second boundary, exclusions, upgrades & clamping', () => {
    const excluded = [...VILLAGER_FORM_UNIT_IDS, ...NON_COMBAT_ECO_UNIT_IDS];
    const tl: BuildTimeline = {
      ...makeMacroTl('snap-exact', [], 1200, null),
      civ: 'Generic',
      ageUps: [{ age: 'feudal', clickAt: 450, reachAt: 580, errSec: { early: 0, late: 0 } }, { age: 'castle', clickAt: 760, reachAt: 0, errSec: { early: 0, late: 0 } }],
      combatTrace: {
        startVillagers: 3,
        armyBatches: [
          ...excluded.map((id) => ({ unitId: id, buildingId: 109, startedAt: 10, doneAt: 35, source: 'order_step' as const })),
          { unitId: 38, buildingId: 101, startedAt: 990.0, doneAt: 1020.0, source: 'steady' },
          { unitId: 38, buildingId: 101, startedAt: 990.1, doneAt: 1020.1, source: 'steady' },
          { unitId: 125, buildingId: 104, startedAt: 950, doneAt: 1001, source: 'steady' },
        ],
        unitUpgrades: [],
        techDoneAt: { 67: 1020.0 },
      },
    };
    const sBefore = extractSandboxSnapshotAt(tl, 1019.9, { lookup: LOOKUP, civ: 'Magyars' });
    const sExact = extractSandboxSnapshotAt(tl, 1020.0, { lookup: LOOKUP, civ: 'Magyars' });
    const sAfter = extractSandboxSnapshotAt(tl, 1020.1, { lookup: LOOKUP, civ: 'Magyars' });
    expect(sExact.reachedAge).toBe(2);
    expect(sBefore.army.map((r) => r.unitId)).toEqual([125]);
    expect(sExact.army).toEqual([
      { unitId: 38, count: 1, source: 'steady', bySource: { steady: 1 } },
      { unitId: 125, count: 1, source: 'steady', bySource: { steady: 1 } },
    ]);
    expect(sAfter.army.find((r) => r.unitId === 38)?.count).toBe(2);
    expect(sExact.startingScoutIncluded).toBe(false);
    expect(sExact.completedTechIds).toContain(67);

    const maaTl = simulateBuild(buildOrders.find((b) => b.id === 'maa-archers-18')!, 'Generic', ECO, UPS);
    const upAt = maaTl.combatTrace!.unitUpgrades.find((u) => u.toUnitId === 75)!.doneAt;
    expect(extractSandboxSnapshotAt(maaTl, upAt - 0.1, { lookup: LOOKUP }).army.find((r) => r.unitId === 74)?.count).toBeGreaterThanOrEqual(3);
    expect(extractSandboxSnapshotAt(maaTl, upAt + 0.1, { lookup: LOOKUP }).army.find((r) => r.unitId === 75)?.count).toBeGreaterThanOrEqual(3);
    expect(extractSandboxSnapshotAt(maaTl, Number.NaN, { lookup: LOOKUP })).toMatchObject({ clamped: true, atSec: timelineEndSec(maaTl) });
    expect(extractSandboxSnapshotAt(maaTl, -30, { lookup: LOOKUP })).toMatchObject({ clamped: true, atSec: 0 });
    expect(extractSandboxSnapshotAt(maaTl, 99999, { lookup: LOOKUP })).toMatchObject({ clamped: true, atSec: timelineEndSec(maaTl) });
  });
});
