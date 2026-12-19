import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import type { BuildOrder } from '../../src/domain/buildOrder';
import { simulateBuild, type Stock } from '../../src/domain/buildSim';
import { solveCustomBuildPlan, type CustomBuildGoal } from '../../src/domain/customBuildPlanner';
import { buildSandboxDuelExport } from '../../src/domain/sandboxDuelExport';
import { extractSandboxSnapshotAt } from '../../src/domain/sandboxSnapshot';
import { DEFAULT_INITIAL_SETUP_CONFIG, resolveOpeningState, type InitialSetupConfig } from '../../src/domain/sandboxStartConfig';
import { DATA_VER, ECO_DATA, LOOKUP, PLANNER_CTX, RES4, TREES, UPS } from './helpers/sandboxFixtures';

const makeGoal = (civ: string, opening: InitialSetupConfig = DEFAULT_INITIAL_SETUP_CONFIG, overrides: Partial<CustomBuildGoal> = {}): CustomBuildGoal => ({
  schemaVersion: 1, civ, targetAge: 3, milestoneBuildings: [], steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }],
  horizonSec: 1500, techs: { ecoTechs: [202], loom: 'dark' }, simParams: { autoHouses: true }, opening, ...overrides,
});

const assertOpeningIdentity = (sim: ReturnType<typeof simulateBuild>, resList: readonly (keyof Stock)[] = RES4) => {
  const ledger = sim.openingLedger!;
  const zeroEvs = (sim.cashflowEvents ?? []).filter((e) => e.atSec === 0);
  for (const r of resList) expect(Math.round(ledger.zeroSecAfterStock[r])).toBe(Math.round(ledger.preSpendStock[r] + zeroEvs.reduce((s, e) => s + e.delta[r], 0)));
};

describe('sandboxStartSolver: 标准零回归、五档求解、无城双分支、cashflow 对账与 0/1/2 斥候 PK 导出', () => {
  it('标准开局零回归与五档预设（标准/中等/高/零资源）首笔对账恒等式', () => {
    const franksStd = solveCustomBuildPlan(PLANNER_CTX, makeGoal('Franks'));
    const cnDark = solveCustomBuildPlan(PLANNER_CTX, makeGoal('Chinese', DEFAULT_INITIAL_SETUP_CONFIG, { techs: { loom: 'dark' } }));
    const cnNoLoom = solveCustomBuildPlan(PLANNER_CTX, makeGoal('Chinese', DEFAULT_INITIAL_SETUP_CONFIG, { techs: { loom: 'none' } }));
    const med = solveCustomBuildPlan(PLANNER_CTX, makeGoal('Franks', { version: 1, preset: 'medium', overrides: {} }));
    const high = solveCustomBuildPlan(PLANNER_CTX, makeGoal('Franks', { version: 1, preset: 'high', overrides: {} }));
    const zero = solveCustomBuildPlan(PLANNER_CTX, makeGoal('Franks', { version: 1, preset: 'zero', overrides: {} }, { targetAge: 2, horizonSec: undefined }));
    for (const r of [franksStd, cnDark, cnNoLoom, med, high, zero]) assertOpeningIdentity(r.timeline!);
    const castleAt = franksStd.timeline!.ageUps.find((a) => a.age === 'castle')?.reachAt ?? 0;
    expect([
      franksStd.status, franksStd.timeline!.openingLedger!.preSpendStock, franksStd.timeline!.openingLedger!.zeroSecAfterStock, castleAt > 1000 && castleAt < 1250,
      cnDark.timeline!.openingLedger!.preSpendStock, cnDark.timeline!.openingLedger!.zeroSecAfterStock.gold,
      cnNoLoom.timeline!.openingLedger!.preSpendStock, cnNoLoom.timeline!.openingLedger!.zeroSecAfterStock.gold, cnNoLoom.timeline!.openingLedger!.zeroSecAfterStock.wood,
      (cnNoLoom.order?.steps[0]?.note ?? '').includes('织布'),
      med.status, med.timeline!.openingLedger!.preSpendStock, med.timeline!.openingLedger!.zeroSecAfterStock,
      high.status, high.timeline!.openingLedger!.preSpendStock, high.timeline!.openingLedger!.zeroSecAfterStock,
      zero.blockers, zero.status, zero.timeline!.openingLedger!.preSpendStock,
    ]).toEqual([
      'feasible', { food: 200, wood: 200, gold: 100, stone: 200 }, { food: 150, wood: 150, gold: 100, stone: 200 }, true,
      { food: 0, wood: 150, gold: 100, stone: 200 }, 50,
      { food: 0, wood: 150, gold: 100, stone: 200 }, 100, 125, false,
      'feasible', { food: 500, wood: 500, gold: 300, stone: 400 }, { food: 450, wood: 450, gold: 300, stone: 400 },
      'feasible', { food: 1000, wood: 1000, gold: 700, stone: 800 }, { food: 950, wood: 950, gold: 700, stone: 800 },
      [], 'feasible', { food: 0, wood: 0, gold: 0, stone: 0 },
    ]);
  });

  it('极端初态可解性：13/5 超人口、1 民 0 斥候、零城 Branch A/B 与 no_legal_action', () => {
    const overPopCfg: InitialSetupConfig = { version: 1, preset: 'standard', overrides: { villagers: 10, scouts: 3, food: 300, wood: 300 } };
    const overOk = solveCustomBuildPlan(PLANNER_CTX, makeGoal('Franks', overPopCfg, { simParams: { autoHouses: true } }));
    const overBlocked = solveCustomBuildPlan(PLANNER_CTX, makeGoal('Franks', overPopCfg, { simParams: { autoHouses: false } }));
    const oneVil = solveCustomBuildPlan(PLANNER_CTX, makeGoal('Franks', { version: 1, preset: 'standard', overrides: { villagers: 1, scouts: 0 } }, { targetAge: 2, horizonSec: undefined }));
    const branchACfg: InitialSetupConfig = { version: 1, preset: 'standard', overrides: { townCenterCount: 0, scouts: 0, villagers: 3, food: 200, wood: 275, gold: 100, stone: 100 } };
    const branchA = solveCustomBuildPlan(PLANNER_CTX, makeGoal('Generic', branchACfg, { targetAge: 2, horizonSec: 1080 }));
    const firstTcDoneA = branchA.timeline!.buildingsDone.find((b) => b.building === 109)?.at ?? -1;
    for (const ev of branchA.timeline!.cashflowEvents ?? []) {
      if (ev.kind === 'auto_house' || (ev.kind === 'research_start' && ev.entityId === 22) || ev.kind === 'age_up_start') expect(ev.atSec).toBeGreaterThanOrEqual(firstTcDoneA - 0.1);
    }
    const branchAExtraTc = solveCustomBuildPlan(PLANNER_CTX, makeGoal('Generic', branchACfg, { targetAge: 3, horizonSec: 1680, milestoneBuildings: [{ buildingId: 109, count: 1 }] }));
    for (const st of [{ wood: 100, stone: 100 }, { wood: 100, stone: 0 }]) {
      const resB = solveCustomBuildPlan(PLANNER_CTX, makeGoal('Generic', { version: 1, preset: 'standard', overrides: { townCenterCount: 0, scouts: 0, villagers: 3, food: 0, gold: 0, ...st } }, { targetAge: 2, horizonSec: undefined }));
      const tcDoneB = resB.timeline!.buildingsDone.find((b) => b.building === 109)?.at ?? -1;
      expect([resB.blockers, resB.status, tcDoneB > 0], JSON.stringify(st)).toEqual([[], 'feasible', true]);
      for (const ev of resB.timeline!.cashflowEvents ?? []) if (ev.kind === 'auto_house') expect(ev.atSec).toBeGreaterThanOrEqual(tcDoneB - 0.1);
    }
    const noAction = solveCustomBuildPlan(PLANNER_CTX, makeGoal('Generic', { version: 1, preset: 'zero', overrides: { townCenterCount: 0, scouts: 0 } }));
    expect([
      overOk.status, overBlocked.status, overBlocked.blockers.some((b) => b.code === 'pop_block'),
      oneVil.blockers, oneVil.status,
      [oneVil.milestones?.feudalClick, oneVil.milestones?.feudalReach].every((r) => !r || r.pop.military >= 0),
      branchA.blockers, branchA.status, firstTcDoneA > 0,
      extractSandboxSnapshotAt(branchA.timeline!, Math.max(0, firstTcDoneA - 10), { lookup: LOOKUP }).activeTcCount,
      extractSandboxSnapshotAt(branchA.timeline!, firstTcDoneA + 5, { lookup: LOOKUP }).activeTcCount,
      branchAExtraTc.blockers, branchAExtraTc.status, branchAExtraTc.timeline!.buildingsDone.filter((b) => b.building === 109).length >= 2,
      noAction.status, noAction.noLegalAction?.kind, noAction.noLegalAction?.canAdjustWood, noAction.noLegalAction?.canAdjustStone,
    ]).toEqual([
      'feasible', 'infeasible', true, [], 'feasible', true, [], 'feasible', true, 0, 1, [], 'feasible', true,
      'no_legal_action', 'zero_tc_unaffordable', true, true,
    ]);
  });

  it('无交存建筑 canDep 守卫、reuseMainTimeline 透传与 0/1/2 斥候 PK 导出', () => {
    const opening = resolveOpeningState({ config: { version: 1, preset: 'standard', overrides: { townCenterCount: 0, scouts: 0, villagers: 3, food: 0, wood: 50, gold: 0, stone: 0 } }, civ: 'Generic', effectiveMapId: null, core: CORE, eco: ECO_DATA });
    const bo: BuildOrder = {
      id: 'no-dep-check', name: { zh: '无交存测试', en: 'no-dep-check' }, style: 'other', civs: [], map: 'Arabia', difficulty: 'beginner', target: { age: 2, vils: 3 }, summary: 'no-dep',
      sources: [{ title: 't', url: 'https://example.com', author: 'a', accessed: '2026-12-14' }], license: 'MIT', review: { status: 'draft' },
      steps: [{ vils: 3, actions: [{ type: 'gather', task: 'wood', count: 2 }, { type: 'gather', task: 'sheep', count: 1 }] }],
    };
    const customOpts = {
      targetAge: 2 as const, skipErrorBand: true, maxTimeSec: 60, useConstructionTcTime: true, constructionTcBuildTime: 150, buildingPop: {},
      naturalFood: { sheep: 8, boar: 0, berries: 0, deerCount: 0, animalFood: { sheep: 100, boar: 340, deer: 140 }, forageBushFood: 125, decay: { sheep: 0.1, boar: 0.12, berries: 0, deer: 0.12 } },
      farm: { woodCost: 60, buildTime: 15, baseCapacity: 175, techAdds: {}, upgradeMultiplier: 1, pendingReason: null },
      steadyProduction: [], trainingSites: {}, builderPlans: [], initialCompletedTechs: [], opening, recordCashflow: true,
    };
    const simNormal = simulateBuild(bo, 'Generic', ECO_DATA, UPS, { walkTiles: 4, autoHouses: false }, customOpts);
    const simHarass = simulateBuild(bo, 'Generic', ECO_DATA, UPS, { walkTiles: 4, autoHouses: false, harassmentEvents: [{ type: 'raid_shelter', atSec: 15, durationSec: 15, count: 1, task: 'wood' }] }, customOpts);
    const solved = solveCustomBuildPlan(PLANNER_CTX, makeGoal('Franks', { version: 1, preset: 'medium', overrides: {} }));

    const runExport = (civ: string, scouts: number, atSec: number) => {
      const res = solveCustomBuildPlan(PLANNER_CTX, makeGoal(civ, { version: 1, preset: 'standard', overrides: scouts === 1 ? {} : { scouts } }, { targetAge: 2, horizonSec: 900 }));
      expect([res.blockers, res.status], `${civ} scouts=${scouts}`).toEqual([[], 'feasible']);
      return buildSandboxDuelExport({ mode: 'single', core: CORE, trees: TREES, dataVersion: DATA_VER, snapshotA: extractSandboxSnapshotAt(res.timeline!, atSec, { lookup: LOOKUP }), optionsA: { includeStartingScout: true } });
    };
    const [genZero, darkZero, franksTwo] = [runExport('Generic', 0, 720), runExport('Franks', 0, 120), runExport('Franks', 2, 780)];
    const scoutSlots = franksTwo.sideA.rows.filter((s) => s.unitId === 448);
    expect([
      Math.round(simNormal.steps[0]!.stock.wood), Math.round(simNormal.steps[0]!.stock.food), Math.round(simHarass.steps[0]!.stock.wood),
      solved.status, Boolean(solved.timeline!.openingLedger), (solved.timeline!.cashflowEvents ?? []).length > 0, Boolean(solved.timeline!.steps[0]!.errSec),
      genZero.sideA.startingScout.included, genZero.sideA.startingScout.count, genZero.sideA.startingScout.unavailableKind,
      darkZero.sideA.startingScout.included, darkZero.sideA.startingScout.count, darkZero.sideA.startingScout.unavailableKind,
      franksTwo.sideA.startingScout.included, franksTwo.sideA.startingScout.count, scoutSlots.length, scoutSlots[0]!.qty,
    ]).toEqual([50, 0, 50, 'feasible', true, true, true, false, 0, 'zero_starting_scout', false, 0, 'zero_starting_scout', true, 2, 1, 2]);
  });
});
