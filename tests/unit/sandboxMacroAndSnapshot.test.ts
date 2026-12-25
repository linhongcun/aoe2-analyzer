import { describe, expect, it } from 'vitest';
import { buildOrders } from '../../src/data/buildOrders';
import { getMapPhysicalModel } from '../../src/data/mapModels';
import { extractMapGoldRelocateDefaults } from '../../src/domain/buildHarassment';
import { extractMapSiteDistances, mapNominalMineCaps } from '../../src/domain/buildMapEnv';
import type { BuildOrder } from '../../src/domain/buildOrder';
import { simulateBuild, type BuildTimeline, type EcoData, type MacroLedgerSample, type Stock } from '../../src/domain/buildSim';
import { createMacroLedgerRecorder, effectiveTcWoodCost } from '../../src/domain/buildSimMacro';
import { summarizeEndFarmRings } from '../../src/domain/buildSimFarmRings';
import { SAXONS_UNMODELED_NOTE_ZH, WU_UNMODELED_NOTE_ZH } from '../../src/domain/buildSimNotes';
import {
  extractWoodlineCounterfactualActions,
  formatCampZoneNameZh,
  runWoodlineCounterfactual,
  summarizeWoodlineChipText,
} from '../../src/domain/sandboxCounterfactual';
import { planCustomBuild, type CustomBuildGoal } from '../../src/domain/customBuildPlanner';
import { decodeCustomBuildQuery } from '../../src/features/builds/custom/customBuildCodec';
import { reconcileDraftForCivAge, rulesForCustomBuild } from '../../src/features/builds/custom/customBuildCatalog';
import { goalFromDraft } from '../../src/features/builds/custom/plannerAdapter';
import { projectMapToNaturalFoodConfig } from '../../src/domain/mapModel';
import {
  extractSandboxSnapshotAt, NON_COMBAT_ECO_UNIT_IDS, symmetricRound,
  timelineEndSec, total4Stock, VILLAGER_FORM_UNIT_IDS,
} from '../../src/domain/sandboxSnapshot';
import { villagerGroups } from '../../src/features/builds/timelineFollowups';
import { ECO_DATA, LOOKUP, PLANNER_CTX, RES4, UPS, ZERO_STOCK } from './helpers/sandboxFixtures';

const makeMacroSample = (atSec: number, vils: number, tc: number, grossWood: number, spentEcoWood: number): MacroLedgerSample => ({
  atSec, reachedAge: 3, activeTcCount: tc, aliveVillagers: vils, startVillagers: 3, paidVillagers: vils - 3, bonusVillagers: 0,
  byTask: { food: 0, wood: vils, gold: 0, stone: 0, build: 0, idle: 0 },
  cumulativeGathered: { ...ZERO_STOCK, wood: grossWood },
  stock: { ...ZERO_STOCK, wood: grossWood - spentEcoWood },
  spentEco: { ...ZERO_STOCK, wood: spentEcoWood },
  spentMilitary: ZERO_STOCK, marketNet: ZERO_STOCK,
});

const makeMacroTl = (id: string, samples: MacroLedgerSample[], horizonSec: number, firstExtraTcStartAt: number | null): BuildTimeline => ({
  buildId: id, civ: 'Generic', variant: null,
  params: { walkTiles: 4, nearTiles: 2, idleThreshold: 2, team: false, autoHouses: true, carryModel: 'discrete-trip' },
  ageUps: [{ age: 'castle', clickAt: 760, reachAt: 900, errSec: { early: 0, late: 0 } }],
  steps: [], buildingsDone: firstExtraTcStartAt !== null ? [{ building: 109, at: firstExtraTcStartAt + 75 }] : [],
  anomalies: [], tcIdleTotal: 0, noHouses: false, housePaidAt: [], skippedHouseSteps: [],
  macroTrace: { horizonSec, firstExtraTcStartAt, samples, autoFarmsBuilt: 0, autoHousesBuilt: 0, concurrentAutoHouseEvents: 0, farmReseedWoodSpent: 0 },
  model: { version: 'm2-0.2', assumptions: [] },
});

function runBrdControl(tcCount: 1 | 2 | 3, horizonSec: number): BuildTimeline {
  const startAt = 900, extraTcs = tcCount - 1, builders = extraTcs * 4;
  const rec = createMacroLedgerRecorder({ horizonSec, startVillagers: 28 });
  if (extraTcs > 0) rec.noteExtraTcStart(startAt);
  const stock: Stock = { food: 4000, wood: 1000 - extraTcs * 275, gold: 1600, stone: 200 - extraTcs * 100 };
  if (extraTcs > 0) rec.addSpentEco({ wood: extraTcs * 275, stone: extraTcs * 100 });
  const batches: { unitId: number; buildingId: number; startedAt: number; doneAt: number | null; source: 'steady' }[] = [];
  if (tcCount === 1) {
    for (let s = startAt; s < horizonSec - 1e-9; s += 30) {
      batches.push({ unitId: 38, buildingId: 101, startedAt: s, doneAt: s + 30 <= horizonSec + 1e-9 ? Math.round((s + 30) * 10) / 10 : null, source: 'steady' });
    }
  }
  let vils = 28, paidVils = 0, activeTc = 1, buildingCount = builders;
  for (let tick = startAt * 10; tick <= horizonSec * 10; tick++) {
    const t = Math.round(tick) / 10;
    if (extraTcs > 0 && Math.abs(t - 975) <= 1e-9) { activeTc = tcCount; buildingCount = 0; }
    if (t > startAt + 1e-9 && Math.abs((t - startAt) % 25) <= 1e-9) { vils++; paidVils++; stock.food -= 50; rec.addSpentEco({ food: 50 }); }
    if (extraTcs > 0 && t >= 1000 - 1e-9 && Math.abs((t - 1000) % 25) <= 1e-9) { vils += extraTcs; paidVils += extraTcs; stock.food -= 50 * extraTcs; rec.addSpentEco({ food: 50 * extraTcs }); }
    rec.recordSampleIfNeeded({
      tick, atSec: t, reachedAge: 3, activeTcCount: activeTc, aliveVillagers: vils, paidVillagers: paidVils, bonusVillagers: 0,
      byTask: { food: 0, wood: vils - buildingCount, gold: 0, stone: 0, build: buildingCount, idle: 0 },
      stock, force: tick === startAt * 10 || tick === horizonSec * 10,
    });
    if (tick < horizonSec * 10) { const woodGain = (vils - buildingCount) * 0.4 * 0.1; stock.wood += woodGain; rec.onDeposit('wood', woodGain); }
  }
  return {
    ...makeMacroTl(`brd-${tcCount}tc`, [], horizonSec, extraTcs > 0 ? startAt : null),
    buildingsDone: Array.from({ length: extraTcs }, () => ({ building: 109, at: 975 })),
    combatTrace: { startVillagers: 28, armyBatches: batches, unitUpgrades: [], techDoneAt: {} },
    macroTrace: rec.finish(),
  };
}

describe('sandboxMacroHorizon: BRD control, 25:00 causal invariance, ledger, multi-TC & 4-civ rules', () => {
  it('reproduces BRD 1TC/2TC/3TC exact table, symmetric rounding & multi-TC villagerGroups', () => {
    const [tl1, tl2, tl3] = [runBrdControl(1, 1500), runBrdControl(2, 1500), runBrdControl(3, 1500)];
    for (const [sec, v1, v2, v3, k1, d2, d3] of [[960, 30, 30, 30, 2, -96, -192], [1200, 40, 49, 58, 10, 240, 480], [1500, 52, 73, 94, 20, 1980, 3960]] as const) {
      const [s1, s2, s3] = [extractSandboxSnapshotAt(tl1, sec), extractSandboxSnapshotAt(tl2, sec), extractSandboxSnapshotAt(tl3, sec)];
      expect([s1.villagers.alive, s2.villagers.alive, s3.villagers.alive, s1.army.find((r) => r.unitId === 38)?.count ?? 0]).toEqual([v1, v2, v3, k1]);
      expect(s2.economy.cumulativeGathered.wood - s1.economy.cumulativeGathered.wood).toBeCloseTo(d2, 2);
      expect(s3.economy.cumulativeGathered.wood - s1.economy.cumulativeGathered.wood).toBeCloseTo(d3, 2);
    }
    expect([symmetricRound(12.5), symmetricRound(-12.5), symmetricRound(-1e-13)]).toEqual([13, -13, 0]);
    const sampleTl = makeMacroTl('a', [makeMacroSample(0, 3, 1, 0, 0), makeMacroSample(900, 28, 1, 5000, 600)], 900, null);
    expect(total4Stock(extractSandboxSnapshotAt(sampleTl, 900).economy.cumulativeGathered)).toBe(5000);

    const multiTl = makeMacroTl('multi', [], 1200, 900);
    multiTl.villagerEvents = [
      { from: 975, to: 1000, step: 10, tcSlot: 0 }, { from: 975, to: 1000, step: 10, tcSlot: 1 },
      { from: 1000, to: 1025, step: 10, tcSlot: 1 }, { from: 1000, to: 1025, step: 10, tcSlot: 0 },
    ];
    expect(villagerGroups(multiTl).map((g) => g.length)).toEqual([1, 2, 1]);
  });

  it('Franks 1TC vs 3TC causal invariance (20:00 vs 25:00), double-entry ledger with Arabia+harassment, & multi-TC wheel isolation', () => {
    const goal3: CustomBuildGoal = {
      schemaVersion: 1, civ: 'Franks', targetAge: 3, milestoneBuildings: [{ buildingId: 109, count: 2 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 3 }], techs: { loom: 'dark', ecoTechs: [13, 14, 202, 203, 213] },
    };
    const [rStage1, r20, r25] = [planCustomBuild(PLANNER_CTX, goal3), planCustomBuild(PLANNER_CTX, { ...goal3, horizonSec: 1200 }), planCustomBuild(PLANNER_CTX, { ...goal3, horizonSec: 1500 })];
    const r1Tc = planCustomBuild(PLANNER_CTX, {
      schemaVersion: 1, civ: 'Franks', targetAge: 3, milestoneBuildings: [{ buildingId: 101, count: 2 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }, { unitId: 38, buildingId: 101, count: 2 }],
      techs: { loom: 'dark', ecoTechs: [14, 202] }, horizonSec: 1500,
    });
    for (const r of [rStage1, r20, r25, r1Tc]) expect(r.status).toBe('feasible');
    expect(r25.milestones?.castleReach?.at).toBe(rStage1.milestones?.castleReach?.at);
    const firstAuto = r25.timeline!.observationTrace?.cashflowEvents.find((e) => e.kind === 'auto_camp' || e.kind === 'auto_wood_refresh' || e.kind === 'auto_farm_anchor')?.atSec ?? 1200;
    const preAutoCheck = Math.min(1200, Math.round((firstAuto - 0.1) * 10) / 10);
    for (const sec of [0, 600, 960, preAutoCheck]) {
      expect(extractSandboxSnapshotAt(r25.timeline!, sec).economy.stock).toEqual(extractSandboxSnapshotAt(r20.timeline!, sec).economy.stock);
    }
    const autoCount = (m?: { autoCampsBuilt?: number; woodlineRefreshes?: number; autoFarmAnchorsBuilt?: number }) =>
      (m?.autoCampsBuilt ?? 0) + (m?.woodlineRefreshes ?? 0) + (m?.autoFarmAnchorsBuilt ?? 0);
    expect(autoCount(r20.timeline!.macroTrace)).toBe(0);
    expect(autoCount(r25.timeline!.macroTrace)).toBeGreaterThanOrEqual(1);
    expect(total4Stock(extractSandboxSnapshotAt(r25.timeline!, 1500).economy.cumulativeGathered)).toBeGreaterThan(
      total4Stock(extractSandboxSnapshotAt(r1Tc.timeline!, 1500).economy.cumulativeGathered),
    );

    const arabia = getMapPhysicalModel('arabia')!;
    const foodCfg = projectMapToNaturalFoodConfig(arabia, { deerCount: 0, herd: 'sheep' });
    const harRes = planCustomBuild(PLANNER_CTX, {
      schemaVersion: 1, civ: 'Generic', targetAge: 3, milestoneBuildings: [{ buildingId: 109, count: 1 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 2 }, { unitId: 38, buildingId: 101, count: 1 }],
      techs: { loom: 'dark', ecoTechs: [14, 202] },
      mapFood: { herd: 'sheep', sheep: foodCfg.sheep, sheepUnitFood: foodCfg.animalFood.sheep, boar: foodCfg.boar, berries: foodCfg.berries, deerCount: 0 },
      mapContext: { mapId: arabia.mapId, tier: 'typical', hasWater: false, mineCaps: mapNominalMineCaps(arabia) ?? { gold: null, stone: null } },
      simParams: {
        walkTiles: 4, nearTiles: 2, autoHouses: true,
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
    for (const r of RES4) expect(Math.abs(startStock[r] + last.cumulativeGathered[r] + last.marketNet[r] - last.spentEco[r] - last.spentMilitary[r] - last.stock[r])).toBeLessThanOrEqual(0.05);
    expect(harRes.timeline!.macroTrace!.farmReseedWoodSpent).toBeGreaterThan(0);

    const microBo: BuildOrder = {
      id: 'multi-tc-micro', name: { zh: '多TC', en: 'Multi-TC' }, style: 'other', civs: [], map: 'Arabia', difficulty: 'beginner',
      target: { age: 2, vils: 3 }, summary: '', sources: [], license: 'unknown', review: { status: 'draft' },
      steps: [
        { vils: 3, actions: [{ type: 'gather', task: 'farm', count: 2 }, { type: 'gather', task: 'wood', count: 1 }, { type: 'build', building: 109, count: 2 }, { type: 'build', building: 101, count: 3 }, { type: 'ageUp', age: 2 }] },
        { vils: 3, phase: 'feudal', actions: [{ type: 'research', tech: 213 }] },
      ],
    };
    const richEco: EcoData = {
      ...ECO_DATA, ageReq: { '2': { tech: 101, req: null } },
      civEco: { ...ECO_DATA.civEco, Generic: [{ source: 'test', age: 1, effects: [{ kind: 'res', res: 91, op: 'add', v: 4000 }, { kind: 'res', res: 92, op: 'add', v: 4000 }, { kind: 'res', res: 93, op: 'add', v: 4000 }, { kind: 'res', res: 94, op: 'add', v: 1000 }] }] },
    };
    const microTl = simulateBuild(microBo, 'Generic', richEco, UPS, { autoHouses: true }, {
      targetAge: 2, skipErrorBand: true, useConstructionTcTime: true, constructionTcBuildTime: 150, buildingPop: {},
      naturalFood: { sheep: 8, boar: 2, berries: 6, deerCount: 0, animalFood: { sheep: 100, boar: 340, deer: 140 }, forageBushFood: 125, decay: { sheep: 0.1, boar: 0.15, deer: 0.1, berries: 0 } },
      farm: { baseCapacity: 175, techAdds: { 14: 75, 13: 125, 12: 175 }, upgradeMultiplier: 1, buildTime: 15, woodCost: 60, pendingReason: null },
      trainingSites: { 83: [109], 38: [101], 448: [101] }, builderPlans: [], horizonSec: 520, dynamicPool: true, recordMacroTrace: true,
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 3, trainSeconds: 25, popPerMinute: 7.2 }, { unitId: 448, buildingId: 101, count: 3, trainSeconds: 30, popPerMinute: 6.0 }],
    });
    const [wStart, wDone] = [microTl.steps[1]!.researchAt!, microTl.steps[1]!.doneAt];
    expect((microTl.villagerEvents ?? []).filter((e) => (e.tcSlot ?? 0) >= 1 && e.to > wStart + 1 && e.to < wDone - 1).length).toBeGreaterThanOrEqual(4);
    expect(microTl.macroTrace!.concurrentAutoHouseEvents).toBeGreaterThan(0);
    expect(microTl.macroTrace!.autoFarmsBuilt).toBeGreaterThanOrEqual(2);
  });

  it('4-civ macro rules (Britons/Malians TC wood, Cumans 270s->150s, Teutons 36W farm, Bengalis bonus vils) & Castle techs', () => {
    expect([effectiveTcWoodCost(ECO_DATA, 'Generic', 3), effectiveTcWoodCost(ECO_DATA, 'Britons', 3), effectiveTcWoodCost(ECO_DATA, 'Malians', 3)]).toEqual([275, 137.5, 234]);
    const twoTc = (civ: string, targetAge: 2 | 3, ecoTechs: number[], horizonSec = 1200): CustomBuildGoal => ({
      schemaVersion: 1, civ, targetAge, milestoneBuildings: [{ buildingId: 109, count: 1 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 2 }], techs: { loom: 'dark', ecoTechs }, horizonSec,
    });
    const tcEv = planCustomBuild(PLANNER_CTX, twoTc('Cumans', 2, [14, 202])).trace!.buildingEvents.find((b) => b.building === 109)!;
    expect(tcEv).toBeDefined();
    expect(tcEv.doneAt - tcEv.startedAt).toBeCloseTo((270 * 3) / (tcEv.builders + 2), 0);

    expect(planCustomBuild(PLANNER_CTX, twoTc('Teutons', 3, [14, 202])).timeline!.steps.find((s) => s.action === 'build' && s.entity?.id === '50')?.cost?.wood).toBe(36);
    const bEnd = extractSandboxSnapshotAt(planCustomBuild(PLANNER_CTX, twoTc('Bengalis', 3, [202])).timeline!, 1200);
    expect([bEnd.villagers.bonus, bEnd.villagers.byTask.idle]).toEqual([4, 0]);
    expect(extractSandboxSnapshotAt(planCustomBuild(PLANNER_CTX, twoTc('Generic', 3, [13, 203, 249], 1500)).timeline!, 1500).completedTechIds).toEqual(
      expect.arrayContaining([13, 14, 202, 203, 213, 249]),
    );
  });
});

describe('sandboxSnapshot & buildSnapshotDataLookup invariants', () => {
  it('freeCivTechIdsAtAge & freeCivUnitUpgradesAtAge have zero false positives and honor prereqs', () => {
    const spanishImp = LOOKUP.freeCivTechIdsAtAge!('Spanish', 4, new Set());
    for (const id of [67, 68, 75, 199, 200, 201, 74, 76, 77, 81, 82, 80, 211, 212, 219]) expect(spanishImp).not.toContain(id);
    const vietImp = LOOKUP.freeCivTechIdsAtAge!('Vietnamese', 4, new Set());
    for (const id of [202, 203, 221, 14, 13, 12, 55, 182, 278, 279, 213, 249]) expect(vietImp).not.toContain(id);
    expect(vietImp).toContain(315);
    expect([
      LOOKUP.freeCivTechIdsAtAge!('Koreans', 4, new Set()).includes(64),
      LOOKUP.freeCivTechIdsAtAge!('Koreans', 4, new Set([47])).includes(64),
      LOOKUP.freeCivTechIdsAtAge!('Magyars', 2, new Set()).includes(67),
      LOOKUP.freeCivTechIdsAtAge!('Magyars', 2, new Set()).includes(68),
      LOOKUP.freeCivTechIdsAtAge!('Turks', 4, new Set()).includes(47),
    ]).toEqual([false, true, true, false, true]);
    expect(LOOKUP.freeCivTechIdsAtAge!('Magyars', 4, new Set())).toEqual(expect.arrayContaining([67, 68, 75]));
    expect([
      LOOKUP.freeCivUnitUpgradesAtAge!('Bulgarians', 4),
      LOOKUP.freeCivUnitUpgradesAtAge!('Ethiopians', 3),
      LOOKUP.freeCivUnitUpgradesAtAge!('Turks', 4),
    ]).toEqual([[75, 77, 473], [358], [441, 546]]);
  });

  it('extractSandboxSnapshotAt enforces exact-second boundary, exclusions, upgrades & clamping', () => {
    const excluded = [...VILLAGER_FORM_UNIT_IDS, ...NON_COMBAT_ECO_UNIT_IDS];
    const tl: BuildTimeline = {
      ...makeMacroTl('snap-exact', [], 1200, null), civ: 'Generic',
      ageUps: [{ age: 'feudal', clickAt: 450, reachAt: 580, errSec: { early: 0, late: 0 } }, { age: 'castle', clickAt: 760, reachAt: 0, errSec: { early: 0, late: 0 } }],
      combatTrace: {
        startVillagers: 3,
        armyBatches: [
          ...excluded.map((id) => ({ unitId: id, buildingId: 109, startedAt: 10, doneAt: 35, source: 'order_step' as const })),
          { unitId: 38, buildingId: 101, startedAt: 990.0, doneAt: 1020.0, source: 'steady' },
          { unitId: 38, buildingId: 101, startedAt: 990.1, doneAt: 1020.1, source: 'steady' },
          { unitId: 125, buildingId: 104, startedAt: 950, doneAt: 1001, source: 'steady' },
        ],
        unitUpgrades: [], techDoneAt: { 67: 1020.0 },
      },
    };
    const [sBefore, sExact, sAfter] = [1019.9, 1020.0, 1020.1].map((sec) => extractSandboxSnapshotAt(tl, sec, { lookup: LOOKUP, civ: 'Magyars' }));
    expect([sExact!.reachedAge, sExact!.startingScoutIncluded, sBefore!.army.map((r) => r.unitId), sAfter!.army.find((r) => r.unitId === 38)?.count]).toEqual([2, false, [125], 2]);
    expect(sExact!.army).toEqual([{ unitId: 38, count: 1, source: 'steady', bySource: { steady: 1 } }, { unitId: 125, count: 1, source: 'steady', bySource: { steady: 1 } }]);
    expect(sExact!.completedTechIds).toContain(67);

    const maaTl = simulateBuild(buildOrders.find((b) => b.id === 'maa-archers-18')!, 'Generic', ECO_DATA, UPS);
    const upAt = maaTl.combatTrace!.unitUpgrades.find((u) => u.toUnitId === 75)!.doneAt;
    expect(extractSandboxSnapshotAt(maaTl, upAt - 0.1, { lookup: LOOKUP }).army.find((r) => r.unitId === 74)?.count).toBeGreaterThanOrEqual(3);
    expect(extractSandboxSnapshotAt(maaTl, upAt + 0.1, { lookup: LOOKUP }).army.find((r) => r.unitId === 75)?.count).toBeGreaterThanOrEqual(3);
    expect(extractSandboxSnapshotAt(maaTl, Number.NaN, { lookup: LOOKUP })).toMatchObject({ clamped: true, atSec: timelineEndSec(maaTl) });
    expect(extractSandboxSnapshotAt(maaTl, -30, { lookup: LOOKUP })).toMatchObject({ clamped: true, atSec: 0 });
    expect(extractSandboxSnapshotAt(maaTl, 99999, { lookup: LOOKUP })).toMatchObject({ clamped: true, atSec: timelineEndSec(maaTl) });
  });
});

describe('issue 2587 module A: farm rings, woodline zones, counterfactual & unmodeled notes', () => {
  const solveQuery = (query: string) => {
    const qs = query.startsWith('?') ? query.slice(1) : query;
    const decoded = decodeCustomBuildQuery(new URLSearchParams(qs), rulesForCustomBuild(PLANNER_CTX));
    const reconciled = reconcileDraftForCivAge(PLANNER_CTX, decoded.draft);
    return planCustomBuild(PLANNER_CTX, goalFromDraft(reconciled.draft));
  };

  it('summarizeEndFarmRings excludes reseeding empty plots, idle bound plots, and natural-food workers', () => {
    // 补种空田反例：46 块田中有 2 块补种/耗尽，在岗仅 44 人
    const reseed = summarizeEndFarmRings({
      anchors: 4,
      eligibleFarmerIds: Array.from({ length: 46 }, (_, i) => i + 1),
      farmPlots: Array.from({ length: 46 }, (_, i) => ({
        active: i < 44,
        remainingFood: i < 44 ? 200 : 0,
        ownerWorkerId: i + 1,
      })),
      directDeposit: true,
    });
    expect(reseed).toMatchObject({ anchors: 4, activeFarmers: 44, ringCounts: [32, 12, 0], directDeposit: true });

    // 空闲有粮田反例：田块绑定的农民已借工或受扰不在 eligibleFarmerIds
    const borrowed = summarizeEndFarmRings({
      anchors: 2,
      eligibleFarmerIds: [1, 2],
      farmPlots: [
        { active: true, remainingFood: 100, ownerWorkerId: 1 },
        { active: true, remainingFood: 100, ownerWorkerId: 2 },
        { active: true, remainingFood: 100, ownerWorkerId: 99 },
      ],
      directDeposit: false,
    });
    expect(borrowed.activeFarmers).toBe(2);
    expect(borrowed.ringCounts).toEqual([2, 0, 0]);

    // 无主可工作田受未绑定合格农夫约束
    const unassigned = summarizeEndFarmRings({
      anchors: 1,
      eligibleFarmerIds: [1, 2, 3],
      farmPlots: [
        { active: true, remainingFood: 100, ownerWorkerId: 1 },
        { active: true, remainingFood: 100, ownerWorkerId: null },
      ],
      directDeposit: false,
    });
    expect(unassigned.activeFarmers).toBe(2);
  });

  it('Khmer arena 25m 3-TC records 44 active farmers [32, 12, 0] and counterfactual wood gain', () => {
    const res = solveQuery('?v=1&civ=Khmer&map=arena&bld=109:2&tech=202,203&loom=0&prod=83:109:3&deer=3&hz=25');
    expect(res.status).toBe('feasible');
    expect(res.timeline?.macroTrace?.farmRingSummary).toMatchObject({ anchors: 4, activeFarmers: 44, ringCounts: [32, 12, 0], directDeposit: true });
    expect(res.timeline?.macroTrace?.woodlineRefreshes).toBe(2);
    const cf = runWoodlineCounterfactual({ ctx: PLANNER_CTX, result: res, timeline: res.timeline! });
    expect(cf.status).toBe('computed');
    expect(Math.round(cf.woodDelta ?? 0)).toBe(450);
    expect(Math.round(cf.netEcoSurplusDelta ?? 0)).toBe(240);
    expect(summarizeWoodlineChipText(res.timeline?.macroTrace?.woodlineEndZones)).toBe('林线最远退 1 格');
  });

  it('Armenians 30m distinguishes gold and wood zone 3 names and excludes gold from woodlineEndZones', () => {
    const res = solveQuery('?v=1&civ=Armenians&map=arabia&bld=109:1&tech=202,203,55&prod=83:109:2,4:87:4&hz=30');
    expect(res.status).toBe('feasible');
    const actions = extractWoodlineCounterfactualActions(res.timeline!.observationTrace!);
    const gold3 = actions.find((a) => a.kind === 'auto_camp' && a.campTask === 'gold' && a.zoneIndex === 2);
    const wood3 = actions.find((a) => a.kind === 'auto_camp' && a.campTask === 'wood' && a.zoneIndex === 2);
    expect(gold3?.zoneNameZh).toBe('金区 3');
    expect(wood3?.zoneNameZh).toBe('林区 3');
    expect(formatCampZoneNameZh(null, 'wood')).toBe('新增林区');
    for (const z of res.timeline!.macroTrace!.woodlineEndZones ?? []) {
      expect(z.buildingId).toBe(1808);
    }
    const endCampIds = new Set((res.timeline!.macroTrace!.woodlineEndZones ?? []).map((z) => z.campId));
    expect(endCampIds.size).toBe(res.timeline!.macroTrace!.woodlineEndZones!.length);
  });

  it('discloses Saxons and Wu unmodeled notes while preserving simSupport=true', () => {
    for (const [civ, expectedNote] of [['Saxons', SAXONS_UNMODELED_NOTE_ZH], ['Wu', WU_UNMODELED_NOTE_ZH]] as const) {
      const res = solveQuery(`?v=1&civ=${civ}&map=arabia&bld=109:1&prod=83:109:2`);
      expect(res.civSupport?.supported).toBe(true);
      expect(res.feasibilityNotes).toContain(expectedNote);
    }
  });
});
