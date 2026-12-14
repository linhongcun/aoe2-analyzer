import { beforeAll, describe, expect, it } from 'vitest';
import ecoJson from '../../data/game/eco.json';
import unitsJson from '../../data/game/units.json';
import { loadCore, loadTrees, type Core } from '../../src/data';
import { DATA_SOURCES } from '../../src/data/sources';
import { simulateBuild, type EcoData, type Stock, type UpgradeData } from '../../src/domain/buildSim';
import type { BuildOrder } from '../../src/domain/buildOrder';
import {
  solveCustomBuildPlan,
  type CustomBuildGoal,
  type CustomBuildPlannerContext,
} from '../../src/domain/customBuildPlanner';
import { DAT } from '../../src/domain/datEffects';
import { mixedDataVersion } from '../../src/domain/mixedDuelParams';
import { buildSandboxDuelExport } from '../../src/domain/sandboxDuelExport';
import { extractSandboxSnapshotAt } from '../../src/domain/sandboxSnapshot';
import { buildSnapshotDataLookup } from '../../src/domain/sandboxSnapshotLookup';
import {
  DEFAULT_INITIAL_SETUP_CONFIG,
  resolveOpeningState,
  type InitialSetupConfig,
} from '../../src/domain/sandboxStartConfig';
import type { Trees } from '../../src/domain/types';

const E = ecoJson as unknown as EcoData;
const UPS = Object.fromEntries(
  (unitsJson as { id: number; up?: unknown }[]).filter((u) => u.up).map((u) => [u.id, u.up]),
) as UpgradeData;
const DATA_VER = mixedDataVersion(DATA_SOURCES);

let core: Core;
let trees: Trees;
let ctx: CustomBuildPlannerContext;
let lookup: ReturnType<typeof buildSnapshotDataLookup>;

beforeAll(async () => {
  core = await loadCore();
  trees = await loadTrees();
  ctx = { core, trees, eco: E };
  lookup = buildSnapshotDataLookup(core, DAT.civs);
});

function makeGoal(
  civ: string,
  openingCfg: InitialSetupConfig = DEFAULT_INITIAL_SETUP_CONFIG,
  overrides: Partial<CustomBuildGoal> = {},
): CustomBuildGoal {
  return {
    schemaVersion: 1,
    civ,
    targetAge: 3,
    milestoneBuildings: [],
    steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }],
    horizonSec: 1500,
    techs: { ecoTechs: [202], loom: 'dark' },
    simParams: { autoHouses: true },
    opening: openingCfg,
    ...overrides,
  };
}

function assertCashflowIdentity(sim: ReturnType<typeof simulateBuild>, resList: readonly (keyof Stock)[] = ['food', 'wood', 'gold', 'stone']) {
  const ledger = sim.openingLedger;
  expect(ledger).toBeDefined();
  const zeroEvs = (sim.cashflowEvents ?? []).filter((e) => e.atSec === 0);
  for (const r of resList) {
    const deltaSum = zeroEvs.reduce((s, e) => s + e.delta[r], 0);
    expect(Math.round(ledger!.zeroSecAfterStock[r])).toBe(Math.round(ledger!.preSpendStock[r] + deltaSum));
  }
}

describe('sandboxStartSolver: 标准零回归、五档求解、无城双分支、cashflow 对账与 0/1/2 斥候 PK 导出', () => {
  it('标准开局零回归：Franks 25m 经典求解 & 中国 loom=dark vs loom=0（步骤 0 无织布且即时金 100）', () => {
    const franksStd = solveCustomBuildPlan(ctx, makeGoal('Franks'));
    expect(franksStd.status).toBe('feasible');
    expect(franksStd.timeline!.openingLedger!.preSpendStock).toEqual({ food: 200, wood: 200, gold: 100, stone: 200 });
    expect(franksStd.timeline!.openingLedger!.zeroSecAfterStock).toEqual({ food: 150, wood: 150, gold: 100, stone: 200 });
    assertCashflowIdentity(franksStd.timeline!);
    const castleAt = franksStd.timeline!.ageUps.find((a) => a.age === 'castle')?.reachAt ?? 0;
    expect(castleAt).toBeGreaterThan(1000);
    expect(castleAt).toBeLessThan(1250);

    // 中国 loom=dark 0 秒扣织布 50G -> 0/125/50/200；loom=none 0 秒不扣织布 -> 0/125/100/200 且步骤 0 无「织布」
    const cnDark = solveCustomBuildPlan(ctx, makeGoal('Chinese', DEFAULT_INITIAL_SETUP_CONFIG, { techs: { loom: 'dark' } }));
    expect(cnDark.timeline).toBeDefined();
    expect(cnDark.timeline!.openingLedger!.preSpendStock).toEqual({ food: 0, wood: 150, gold: 100, stone: 200 });
    expect(cnDark.timeline!.openingLedger!.zeroSecAfterStock.gold).toBe(50);
    assertCashflowIdentity(cnDark.timeline!);

    const cnNoLoom = solveCustomBuildPlan(ctx, makeGoal('Chinese', DEFAULT_INITIAL_SETUP_CONFIG, { techs: { loom: 'none' } }));
    expect(cnNoLoom.timeline).toBeDefined();
    expect(cnNoLoom.timeline!.openingLedger!.preSpendStock).toEqual({ food: 0, wood: 150, gold: 100, stone: 200 });
    expect(cnNoLoom.timeline!.openingLedger!.zeroSecAfterStock.gold).toBe(100);
    expect(cnNoLoom.timeline!.openingLedger!.zeroSecAfterStock.wood).toBe(125);
    expect(cnNoLoom.order?.steps[0]?.note ?? '').not.toContain('织布');
    assertCashflowIdentity(cnNoLoom.timeline!);
  });

  it('中等资源 / 高资源 / 无初始资源求解均合法且首笔对账恒等式严格成立', () => {
    const med = solveCustomBuildPlan(ctx, makeGoal('Franks', { version: 1, preset: 'medium', overrides: {} }));
    expect(med.status).toBe('feasible');
    expect(med.timeline!.openingLedger!.preSpendStock).toEqual({ food: 500, wood: 500, gold: 300, stone: 400 });
    expect(med.timeline!.openingLedger!.zeroSecAfterStock).toEqual({ food: 450, wood: 450, gold: 300, stone: 400 });
    assertCashflowIdentity(med.timeline!);

    const high = solveCustomBuildPlan(ctx, makeGoal('Franks', { version: 1, preset: 'high', overrides: {} }));
    expect(high.status).toBe('feasible');
    expect(high.timeline!.openingLedger!.preSpendStock).toEqual({ food: 1000, wood: 1000, gold: 700, stone: 800 });
    expect(high.timeline!.openingLedger!.zeroSecAfterStock).toEqual({ food: 950, wood: 950, gold: 700, stone: 800 });
    assertCashflowIdentity(high.timeline!);

    const zero = solveCustomBuildPlan(ctx, makeGoal('Franks', { version: 1, preset: 'zero', overrides: {} }, { targetAge: 2, horizonSec: undefined }));
    expect(zero.blockers).toEqual([]);
    expect(zero.status).toBe('feasible');
    expect(zero.timeline!.openingLedger!.preSpendStock).toEqual({ food: 0, wood: 0, gold: 0, stone: 0 });
    assertCashflowIdentity(zero.timeline!);
  });

  it('极端初态可解性：13/5 超人口（autoHouses 开关）、1 民 0 斥候、零城 Branch A（含额外 TC 隔离）、Branch B 与无合法动作', () => {
    // 13/5 超人口：10 民 + 3 斥候，autoHouses=true 可解，autoHouses=false 报 pop_block
    const overPopCfg: InitialSetupConfig = {
      version: 1,
      preset: 'standard',
      overrides: { villagers: 10, scouts: 3, food: 300, wood: 300 },
    };
    const overOk = solveCustomBuildPlan(ctx, makeGoal('Franks', overPopCfg, { simParams: { autoHouses: true } }));
    expect(overOk.status).toBe('feasible');
    const overBlocked = solveCustomBuildPlan(ctx, makeGoal('Franks', overPopCfg, { simParams: { autoHouses: false } }));
    expect(overBlocked.status).toBe('infeasible');
    expect(overBlocked.blockers.some((b) => b.code === 'pop_block')).toBe(true);

    // 1 民 0 斥候可解，且 milestonePop.military >= 0（下界防负）
    const oneVilCfg: InitialSetupConfig = {
      version: 1,
      preset: 'standard',
      overrides: { villagers: 1, scouts: 0 },
    };
    const oneVil = solveCustomBuildPlan(ctx, makeGoal('Franks', oneVilCfg, { targetAge: 2, horizonSec: undefined }));
    expect(oneVil.blockers).toEqual([]);
    expect(oneVil.status).toBe('feasible');
    for (const row of [oneVil.milestones?.feudalClick, oneVil.milestones?.feudalReach]) {
      if (row) expect(row.pop.military).toBeGreaterThanOrEqual(0);
    }

    // Generic tc=0 Branch A（275W/100S 刚好付首城，再验证额外 TC 目标不误用首城且独立分配 BuilderPlan）
    const branchACfg: InitialSetupConfig = {
      version: 1,
      preset: 'standard',
      overrides: { townCenterCount: 0, scouts: 0, villagers: 3, food: 200, wood: 275, gold: 100, stone: 100 },
    };
    const branchA = solveCustomBuildPlan(ctx, makeGoal('Generic', branchACfg, { targetAge: 2, horizonSec: 1080 }));
    expect(branchA.blockers).toEqual([]);
    expect(branchA.status).toBe('feasible');
    const firstTcDoneA = branchA.timeline!.buildingsDone.find((b) => b.building === 109)?.at ?? -1;
    expect(firstTcDoneA).toBeGreaterThan(0);
    // 0-TC 双门控：首城完工前不得自动扣房、不得偷点织布或升时代
    for (const ev of branchA.timeline!.cashflowEvents ?? []) {
      if (ev.kind === 'auto_house') expect(ev.atSec).toBeGreaterThanOrEqual(firstTcDoneA - 0.1);
      if (ev.kind === 'research_start' && ev.entityId === 22) expect(ev.atSec).toBeGreaterThanOrEqual(firstTcDoneA - 0.1);
      if (ev.kind === 'age_up_start') expect(ev.atSec).toBeGreaterThanOrEqual(firstTcDoneA - 0.1);
    }
    const snapBefore = extractSandboxSnapshotAt(branchA.timeline!, Math.max(0, firstTcDoneA - 10), { lookup });
    const snapAfter = extractSandboxSnapshotAt(branchA.timeline!, firstTcDoneA + 5, { lookup });
    expect(snapBefore.activeTcCount).toBe(0);
    expect(snapAfter.activeTcCount).toBe(1);

    // 额外 TC 目标在 tc=0 城堡目标下排除首城，最终有 >= 2 座 TC 完工（首城 + 1 座额外 TC）
    const branchAExtraTc = solveCustomBuildPlan(
      ctx,
      makeGoal('Generic', branchACfg, {
        targetAge: 3,
        horizonSec: 1680,
        milestoneBuildings: [{ buildingId: 109, count: 1 }],
      }),
    );
    expect(branchAExtraTc.blockers).toEqual([]);
    expect(branchAExtraTc.status).toBe('feasible');
    expect(branchAExtraTc.timeline!.buildingsDone.filter((b) => b.building === 109).length).toBeGreaterThanOrEqual(2);

    // Generic tc=0 Branch B（100W/100S 与 100W/0S）：先伐木场/采石场交存再首城，不死锁且无首城前偷扣房
    for (const st of [
      { wood: 100, stone: 100 },
      { wood: 100, stone: 0 },
    ]) {
      const cfgB: InitialSetupConfig = {
        version: 1,
        preset: 'standard',
        overrides: { townCenterCount: 0, scouts: 0, villagers: 3, food: 0, gold: 0, ...st },
      };
      const resB = solveCustomBuildPlan(ctx, makeGoal('Generic', cfgB, { targetAge: 2, horizonSec: undefined }));
      expect(resB.blockers, JSON.stringify(st)).toEqual([]);
      expect(resB.status).toBe('feasible');
      const tcDoneB = resB.timeline!.buildingsDone.find((b) => b.building === 109)?.at ?? -1;
      expect(tcDoneB).toBeGreaterThan(0);
      for (const ev of resB.timeline!.cashflowEvents ?? []) {
        if (ev.kind === 'auto_house') expect(ev.atSec).toBeGreaterThanOrEqual(tcDoneB - 0.1);
      }
    }

    // Generic tc=0 且 0/0/0/0 -> 确定性 no_legal_action
    const noActionCfg: InitialSetupConfig = {
      version: 1,
      preset: 'zero',
      overrides: { townCenterCount: 0, scouts: 0 },
    };
    const noAction = solveCustomBuildPlan(ctx, makeGoal('Generic', noActionCfg));
    expect(noAction.status).toBe('no_legal_action');
    expect(noAction.noLegalAction?.kind).toBe('zero_tc_unaffordable');
    expect(noAction.noLegalAction?.canAdjustWood).toBe(true);
    expect(noAction.noLegalAction?.canAdjustStone).toBe(true);
  });

  it('无交存建筑 canDep 守卫（普通与骚扰路径）与 reuseMainTimeline 透传 openingLedger/cashflowEvents', () => {
    // 0-TC、无伐木/采石/磨坊，尝试采集木材不会凭空入库
    const opening = resolveOpeningState({
      config: { version: 1, preset: 'standard', overrides: { townCenterCount: 0, scouts: 0, villagers: 3, food: 0, wood: 50, gold: 0, stone: 0 } },
      civ: 'Generic',
      effectiveMapId: null,
      core,
      eco: E,
    });
    const bo: BuildOrder = {
      id: 'no-dep-check',
      name: { zh: '无交存测试', en: 'no-dep-check' },
      style: 'other',
      civs: [],
      map: 'Arabia',
      difficulty: 'beginner',
      target: { age: 2, vils: 3 },
      summary: 'no-dep',
      sources: [{ title: 't', url: 'https://example.com', author: 'a', accessed: '2026-12-14' }],
      license: 'MIT',
      review: { status: 'draft' },
      steps: [
        {
          vils: 3,
          actions: [
            { type: 'gather', task: 'wood', count: 2 },
            { type: 'gather', task: 'sheep', count: 1 },
          ],
        },
      ],
    };
    const simNormal = simulateBuild(
      bo,
      'Generic',
      E,
      UPS,
      { walkTiles: 4, autoHouses: false },
      {
        targetAge: 2,
        skipErrorBand: true,
        maxTimeSec: 60,
        useConstructionTcTime: true,
        constructionTcBuildTime: 150,
        buildingPop: {},
        naturalFood: {
          sheep: 8,
          boar: 0,
          berries: 0,
          deerCount: 0,
          animalFood: { sheep: 100, boar: 340, deer: 140 },
          forageBushFood: 125,
          decay: { sheep: 0.1, boar: 0.12, berries: 0, deer: 0.12 },
        },
        farm: { woodCost: 60, buildTime: 15, baseCapacity: 175, techAdds: {}, upgradeMultiplier: 1, pendingReason: null },
        steadyProduction: [],
        trainingSites: {},
        builderPlans: [],
        initialCompletedTechs: [],
        opening,
        recordCashflow: true,
      },
    );
    expect(Math.round(simNormal.steps[0]!.stock.wood)).toBe(50);
    expect(Math.round(simNormal.steps[0]!.stock.food)).toBe(0);

    const simHarass = simulateBuild(
      bo,
      'Generic',
      E,
      UPS,
      {
        walkTiles: 4,
        autoHouses: false,
        harassmentEvents: [{ type: 'raid_shelter', atSec: 15, durationSec: 15, count: 1, task: 'wood' }],
      },
      {
        targetAge: 2,
        skipErrorBand: true,
        maxTimeSec: 60,
        useConstructionTcTime: true,
        constructionTcBuildTime: 150,
        buildingPop: {},
        naturalFood: {
          sheep: 8,
          boar: 0,
          berries: 0,
          deerCount: 0,
          animalFood: { sheep: 100, boar: 340, deer: 140 },
          forageBushFood: 125,
          decay: { sheep: 0.1, boar: 0.12, berries: 0, deer: 0.12 },
        },
        farm: { woodCost: 60, buildTime: 15, baseCapacity: 175, techAdds: {}, upgradeMultiplier: 1, pendingReason: null },
        steadyProduction: [],
        trainingSites: {},
        builderPlans: [],
        initialCompletedTechs: [],
        opening,
        recordCashflow: true,
      },
    );
    expect(Math.round(simHarass.steps[0]!.stock.wood)).toBe(50);

    // reuseMainTimeline 路径下 openingLedger 与 cashflowEvents 正常透传
    const solved = solveCustomBuildPlan(ctx, makeGoal('Franks', { version: 1, preset: 'medium', overrides: {} }));
    expect(solved.status).toBe('feasible');
    expect(solved.timeline!.openingLedger).toBeDefined();
    expect((solved.timeline!.cashflowEvents ?? []).length).toBeGreaterThan(0);
    expect(solved.timeline!.steps[0]!.errSec).toBeDefined();
  });

  it('0 / 1 / 2 斥候送入单位 PK：0 斥候首优命中 zero_starting_scout，2 斥候只合并一次且兵数精确', () => {
    const runExport = (civ: string, scouts: number, atSec: number) => {
      const cfg: InitialSetupConfig = {
        version: 1,
        preset: 'standard',
        overrides: scouts === 1 ? {} : { scouts },
      };
      const goal = makeGoal(civ, cfg, { targetAge: 2, horizonSec: 900 });
      const res = solveCustomBuildPlan(ctx, goal);
      expect(res.blockers, `${civ} scouts=${scouts}`).toEqual([]);
      expect(res.status).toBe('feasible');
      const snap = extractSandboxSnapshotAt(res.timeline!, atSec, { lookup });
      return buildSandboxDuelExport({
        mode: 'single',
        core,
        trees,
        dataVersion: DATA_VER,
        snapshotA: snap,
        optionsA: { includeStartingScout: true },
      });
    };

    // Generic + 0 斥候 & Dark Age + 0 斥候 均首优命中 zero_starting_scout
    const genZero = runExport('Generic', 0, 720);
    expect(genZero.sideA.startingScout.included).toBe(false);
    expect(genZero.sideA.startingScout.count).toBe(0);
    expect(genZero.sideA.startingScout.unavailableKind).toBe('zero_starting_scout');

    const darkZero = runExport('Franks', 0, 120);
    expect(darkZero.sideA.startingScout.included).toBe(false);
    expect(darkZero.sideA.startingScout.unavailableKind).toBe('zero_starting_scout');

    // Franks + 2 斥候（封建时间点）：只合并一次，且导出槽位数量为 2
    const franksTwo = runExport('Franks', 2, 780);
    expect(franksTwo.sideA.startingScout.included).toBe(true);
    expect(franksTwo.sideA.startingScout.count).toBe(2);
    const scoutSlots = franksTwo.sideA.rows.filter((s) => s.unitId === 448);
    expect(scoutSlots.length).toBe(1);
    expect(scoutSlots[0]!.qty).toBe(2);
  });
});
