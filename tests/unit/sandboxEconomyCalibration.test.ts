/** 沙盘物理经济底座 6 项纯域校准回归矩阵（issue 2581）：T1-T6 全覆盖防双计、游牧一致、.dat 溯源与单次重放。 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import ecoRaw from '../../data/game/eco.json';
import unitsRaw from '../../data/game/units.json';
import civsRaw from '../../data/game/civs.json';
import { loadCore, loadTrees } from '../../src/data';
import { getMapPhysicalModel } from '../../src/data/mapModels';
import { describeCivMiningCamp, normalizeMiningDropOffBuilding } from '../../src/domain/buildHarassment';
import * as buildSimMod from '../../src/domain/buildSim';
import { resolveCivBuildingQuote, simulateBuild, type EcoData, type UpgradeData } from '../../src/domain/buildSim';
import { simScope } from '../../src/domain/buildSimCoverage';
import { resolveCivBuildingPop } from '../../src/domain/buildSimMechanisms';
import type { BuildOrder } from '../../src/domain/buildOrder';
import * as evaluatePlanMod from '../../src/domain/customBuildPlanner/evaluatePlan';
import {
  computeSteadyState,
  farmCapacityModel,
  solveCustomBuildPlan,
  validateCustomBuildGoal,
  type CustomBuildGoal,
  type CustomBuildPlannerContext,
} from '../../src/domain/customBuildPlanner';
import { filterSandboxProductionWarnings } from '../../src/domain/customBuildPlanner/sandboxProductionWarnings';
import { calculateProduction } from '../../src/domain/production';
import { khitanPastureWoodPer100Food, khitanSandboxSummaryNote } from '../../src/domain/khitanPasture';
import { evaluateFarmFood } from '../../src/domain/foodAmountFacts';
import { runNomadFirstVillagerTrial } from '../../src/domain/nomadTrial';
import { resolveOpeningState } from '../../src/domain/sandboxStartConfig';
import type { InitialSetupConfig } from '../../src/domain/sandboxStartTypes';

const ECO = ecoRaw as unknown as EcoData;
const UPS = Object.fromEntries((unitsRaw as { id: number; up?: unknown }[]).filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;
const CIVS = civsRaw as { en: string }[];
const nomad1v1 = getMapPhysicalModel('nomad', '1v1')!;

let ctx: CustomBuildPlannerContext;

beforeAll(async () => {
  ctx = { core: await loadCore(), trees: await loadTrees(), eco: ECO };
});

function normGoal(g: CustomBuildGoal) {
  const v = validateCustomBuildGoal(ctx, g);
  if (!v.ok) throw new Error(`goal invalid for ${g.civ}: ${v.errors.map((e) => e.messageZh).join('; ')}`);
  return v.normalized;
}

function makeArenaCastleGoal(civ: string, overrides?: CustomBuildGoal['overrides']): CustomBuildGoal {
  return {
    schemaVersion: 1,
    civ,
    targetAge: 3,
    milestoneBuildings: [{ buildingId: 82, count: 1 }],
    steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }],
    maintenance: { includeHouses: true, includeFarmReseed: true },
    techs: { loom: 'none', ecoTechs: [202] },
    mapFood: { herd: 'sheep', sheep: 8, sheepUnitFood: 100, boar: 2, berries: 6, deerCount: 3 },
    simParams: {
      walkTiles: 4,
      nearTiles: 2,
      autoHouses: true,
      siteDistances: { wood: 10, berries: 7.21, gold: 7, stone: 7.14, boar: 8.97 },
    },
    mapContext: { mapId: 'arena', tier: 'typical', hasWater: false, mineCaps: { gold: 8800, stone: 1750 } },
    market: { strategy: 'buy-stone-castle', buyStoneLots: 2 },
    ...(overrides ? { overrides } : {}),
  };
}

function make3TcArabiaGoal(civ: string, ecoTechs: number[] = [202, 203]): CustomBuildGoal {
  return {
    schemaVersion: 1,
    civ,
    targetAge: 3,
    milestoneBuildings: [{ buildingId: 109, count: 2 }],
    steadyProduction: [{ unitId: 83, buildingId: 109, count: 3 }],
    techs: { loom: 'dark', ecoTechs },
    horizonSec: 25 * 60,
  };
}

describe('沙盘物理经济底座校准（issue 2581）', () => {
  it('T1：全 56 文明农田四档储量零双计马轭（53 国常规，仅中国/西西里/玛雅合法偏离）', () => {
    const standard = [175, 250, 375, 550];
    const special: Record<string, number[]> = {
      Chinese: [192.5, 275, 412.5, 605],
      Sicilians: [175, 343.75, 625, 1018.75],
      Mayans: [201.25, 287.5, 431.25, 632.5],
    };
    expect(CIVS).toHaveLength(56);
    for (const c of CIVS) {
      const ng = normGoal({ schemaVersion: 1, civ: c.en, targetAge: 3, milestoneBuildings: [], steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }] });
      const m = farmCapacityModel(ctx, ng);
      const tiers = [m.capacityFor([]), m.capacityFor([14]), m.capacityFor([14, 13]), m.capacityFor([14, 13, 12])];
      expect(tiers, c.en).toEqual(special[c.en] ?? standard);
    }

    const burgWood = (ecoTechs: number[]) =>
      computeSteadyState(ctx, normGoal(make3TcArabiaGoal('Burgundians', ecoTechs)), ECO).farmReseedMaintenancePerMin.wood;
    expect(burgWood([202, 203])).toBeCloseTo(123.43, 2);
    expect(burgWood([202, 203, 14])).toBeCloseTo(86.4, 2);
    expect(burgWood([202, 203, 14, 13])).toBeCloseTo(57.6, 2);
  });

  it('T2：西班牙建造提速 +30%、罗马防双计 1.05、西西里零回归与游牧单人/三人一致', () => {
    const esQuote = resolveCivBuildingQuote('Spanish', ECO, 82, 3);
    expect(esQuote.builderMultiplier).toBe(1.3);
    const roQuote = resolveCivBuildingQuote('Romans', ECO, 82, 3);
    expect(roQuote.builderMultiplier).toBe(1.05);
    const siQuote = resolveCivBuildingQuote('Sicilians', ECO, 82, 3);
    expect(siQuote.builderMultiplier).toBe(1);
    expect(siQuote.buildTime).toBeCloseTo(133.3334, 3);

    const miningDesc = describeCivMiningCamp('Spanish', resolveCivBuildingQuote('Spanish', ECO, normalizeMiningDropOffBuilding('Spanish').buildingId, 1));
    expect(miningDesc.noteZh).toBe('西班牙建造提速 +30%');

    const esCastle = solveCustomBuildPlan(ctx, makeArenaCastleGoal('Spanish'));
    expect(esCastle.status).toBe('feasible');
    const esEv = esCastle.trace!.buildingEvents.find((e) => e.building === 82)!;
    expect(esEv.builders).toBe(4);
    expect(esEv.doneAt - esEv.startedAt).toBeGreaterThanOrEqual(76.7);
    expect(esEv.doneAt - esEv.startedAt).toBeLessThanOrEqual(77.1);

    const runNomad = (civ: string) => {
      const cfg: InitialSetupConfig = { version: 1, preset: 'nomad', overrides: {} };
      const opening = resolveOpeningState({ config: cfg, civ, effectiveMapId: 'nomad', tier: 'typical', core: ctx.core, eco: ECO });
      return runNomadFirstVillagerTrial({ civ, tier: 'typical', opening, loom: 'none', targetAge: 3, eco: ECO, modelOverride: nomad1v1 });
    };
    const esNomad = runNomad('Spanish');
    expect(esNomad.tcBuildDurationSec).toBeCloseTo(90, 4);
    const esDetail = esNomad.milestones.find((m) => m.kind === 'tc_foundation')!.detailZh;
    expect(esDetail).toContain('单人 150 秒、3 人 90.0 秒');
    expect(esDetail).not.toContain('单人 195 秒');

    const roNomad = runNomad('Romans');
    expect(roNomad.tcBuildDurationSec).toBeCloseTo(90 / 1.05, 4);
    expect(roNomad.milestones.find((m) => m.kind === 'tc_foundation')!.detailZh).toContain('单人 142.9 秒、3 人 85.7 秒');

    // 0-TC 西班牙第 2 座 TC 工期约 69.2 秒
    const esOpen0 = resolveOpeningState({
      config: { version: 1, preset: 'standard', overrides: { townCenterCount: 0, scouts: 0, villagers: 3, food: 400, wood: 900, gold: 100, stone: 400 } },
      civ: 'Spanish',
      effectiveMapId: 'arabia',
      tier: 'typical',
      core: ctx.core,
      eco: ECO,
    });
    const twoTcBo: BuildOrder = {
      id: 'two-tc-spanish',
      name: { zh: '双城', en: 'two-tc' },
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
        { vils: 3, actions: [{ type: 'gather', task: 'build', count: 3 }, { type: 'build', building: 109, count: 1 }] },
        { vils: 3, waitForBuilt: [109], actions: [{ type: 'build', building: 109, count: 1 }] },
      ],
    };
    const esSim = simulateBuild(twoTcBo, 'Spanish', ECO, UPS, { walkTiles: 4, autoHouses: true }, {
      opening: esOpen0,
      recordCashflow: true,
      targetAge: 2,
      skipErrorBand: true,
      maxTimeSec: 1200,
      useConstructionTcTime: true,
      constructionTcBuildTime: 150,
      buildingPop: { 82: 20, 1251: 20 },
      naturalFood: { sheep: 8, boar: 0, berries: 0, deerCount: 0, animalFood: { sheep: 100, boar: 340, deer: 140 }, forageBushFood: 125, decay: { sheep: 0.1, boar: 0.12, berries: 0, deer: 0.12 } },
      farm: { woodCost: 60, buildTime: 15, baseCapacity: 175, techAdds: {}, upgradeMultiplier: 1, pendingReason: null },
      steadyProduction: [],
      trainingSites: {},
      builderPlans: [{ buildingId: 109, builders: 3, fromPriority: ['hunt', 'wood'], returnPlan: { hunt: 3 } }],
      initialCompletedTechs: [],
    });
    const pays = (esSim.cashflowEvents ?? []).filter((e) => e.kind === 'build_foundation' && e.entityId === 109);
    const done = esSim.buildingsDone.filter((b) => b.building === 109).map((b) => b.at);
    expect(done[0]).toBeCloseTo(90, 0);
    expect(done[1]! - pays[1]!.atSec).toBeGreaterThanOrEqual(69.0);
    expect(done[1]! - pays[1]!.atSec).toBeLessThanOrEqual(69.4);
  });

  it('T3：印加建筑石料 -15% 与 56 文明零双折（马里木费、玛雅团队城墙、0-TC 首城）', () => {
    expect(resolveCivBuildingQuote('Incas', ECO, 82, 3).cost.stone).toBe(552.5);
    expect(resolveCivBuildingQuote('Incas', ECO, 109, 3).cost.stone).toBe(85);
    for (const towerId of [79, 234, 235, 236]) expect(resolveCivBuildingQuote('Incas', ECO, towerId, 3).cost.stone, String(towerId)).toBe(106);
    expect(resolveCivBuildingQuote('Incas', ECO, 117, 3).cost.stone).toBe(4);
    expect(resolveCivBuildingQuote('Incas', ECO, 598, 3).cost.stone).toBe(4);
    expect(resolveCivBuildingQuote('Incas', ECO, 487, 3).cost.stone).toBe(25.5);

    // 印加城堡实扣 -552.5 石，两座非首城 TC 实扣 -170 石
    const incaCastle = solveCustomBuildPlan(ctx, makeArenaCastleGoal('Incas'));
    expect(incaCastle.status).toBe('feasible');
    const castlePay = (incaCastle.cashflowEvents ?? []).find((e) => e.kind === 'build_foundation' && e.entityId === 82)!;
    expect(castlePay.delta.stone).toBe(-552.5);

    const inca2Tc = solveCustomBuildPlan(ctx, make3TcArabiaGoal('Incas'));
    expect(inca2Tc.status).toBe('feasible');
    const tcPays = (inca2Tc.cashflowEvents ?? []).filter((e) => e.kind === 'build_foundation' && e.entityId === 109);
    expect(tcPays.slice(0, 2).reduce((s, e) => s + e.delta.stone, 0)).toBe(-170);

    // 防双折：马里木费、法兰克城堡、玛雅团队城门
    expect(resolveCivBuildingQuote('Malians', ECO, 12, 1).cost.wood).toBe(149);
    expect(resolveCivBuildingQuote('Malians', ECO, 562, 1).cost.wood).toBe(85);
    expect(resolveCivBuildingQuote('Malians', ECO, 109, 3).cost.wood).toBe(234);
    expect(resolveCivBuildingQuote('Franks', ECO, 82, 3).cost.stone).toBe(552.5);

    const gateBo: BuildOrder = {
      id: 'mayan-gate',
      name: { zh: '城门', en: 'gate' },
      style: 'other',
      civs: [],
      map: 'Arabia',
      difficulty: 'beginner',
      target: { age: 2, vils: 3 },
      summary: '',
      sources: [],
      license: 'unknown',
      review: { status: 'draft' },
      steps: [{ vils: 3, actions: [{ type: 'gather', task: 'build', count: 1 }, { type: 'build', building: 487, count: 1 }] }],
    };
    const gateTeam = simulateBuild(gateBo, 'Mayans', ECO, UPS, { team: true }, { recordCashflow: true });
    const gateSolo = simulateBuild(gateBo, 'Mayans', ECO, UPS, { team: false }, { recordCashflow: true });
    expect((gateTeam.cashflowEvents ?? []).find((e) => e.kind === 'build_foundation' && e.entityId === 487)!.delta.stone).toBe(-15);
    expect((gateSolo.cashflowEvents ?? []).find((e) => e.kind === 'build_foundation' && e.entityId === 487)!.delta.stone).toBe(-30);

    // 全 56 文明 0-TC 首城精确 275W/100S
    for (const c of CIVS) {
      const opening = resolveOpeningState({
        config: { version: 1, preset: 'standard', overrides: { townCenterCount: 0, scouts: 0, villagers: 3, food: 300, wood: 600, gold: 100, stone: 300 } },
        civ: c.en,
        effectiveMapId: 'arabia',
        tier: 'typical',
        core: ctx.core,
        eco: ECO,
      });
      expect(opening.firstTcEffectiveCost, c.en).toEqual({ food: 0, wood: 275, gold: 0, stone: 100 });
    }
  });

  it('T4：南美聚落 +5、印加房屋/聚落 +10、.dat 剥离 fail-closed 与 15 分钟房数对照', () => {
    for (const civ of ['Mapuche', 'Muisca', 'Tupi'] as const) {
      const scope = simScope(ECO, [], civ);
      expect(resolveCivBuildingPop(ECO, civ, 2556, scope), civ).toBe(5);
      expect(resolveCivBuildingQuote(civ, ECO, 2556, 1).popBonus, civ).toBe(5);
    }
    const incaScope = simScope(ECO, [], 'Incas');
    expect(resolveCivBuildingPop(ECO, 'Incas', 70, incaScope)).toBe(10);
    expect(resolveCivBuildingPop(ECO, 'Incas', 2556, incaScope)).toBe(10);
    expect(resolveCivBuildingQuote('Incas', ECO, 2556, 1).popBonus).toBe(10);

    // 剥离 eco.buildingPop.civAdd.Incas 后 fail-closed 退回 5（证明零硬编码）
    const strippedEco: EcoData = {
      ...ECO,
      buildingPop: { base: { ...ECO.buildingPop!.base }, civAdd: {} },
    };
    expect(resolveCivBuildingPop(strippedEco, 'Incas', 70, incaScope)).toBe(5);
    expect(resolveCivBuildingPop(strippedEco, 'Incas', 2556, incaScope)).toBe(5);

    // 稳态补房木耗：印加减半为 6.00，其余三国 12.00
    const houseWoodOf = (civ: string) =>
      computeSteadyState(ctx, normGoal({ schemaVersion: 1, civ, targetAge: 2, milestoneBuildings: [], steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }] }), ECO).houseMaintenancePerMin.wood;
    expect(houseWoodOf('Incas')).toBeCloseTo(6, 2);
    expect(houseWoodOf('Mapuche')).toBeCloseTo(12, 2);
    expect(houseWoodOf('Muisca')).toBeCloseTo(12, 2);
    expect(houseWoodOf('Tupi')).toBeCloseTo(12, 2);

    // 15 分钟 2 聚落封建开局：总房数（显式+自动）与末人口上限核验
    const run15m = (civ: string) => {
      const res = solveCustomBuildPlan(ctx, {
        schemaVersion: 1,
        civ,
        targetAge: 2,
        milestoneBuildings: [{ buildingId: 2556, count: 2 }],
        steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }],
        horizonSec: 15 * 60,
      });
      expect(res.status, civ).toBe('feasible');
      const explicitHouses = res.timeline!.buildingsDone.filter((b) => b.building === 70).length;
      const autoHouses = res.timeline!.macroTrace?.autoHousesBuilt ?? 0;
      const cashflowHouses = (res.cashflowEvents ?? [])
        .filter((e) => (e.kind === 'auto_house' || e.kind === 'build_foundation') && e.entityId === 70)
        .reduce((s, e) => s + (e.count ?? 1), 0);
      const cap = res.timeline!.timelineSeries?.samples.at(-1)?.popCap ?? 0;
      return { totalHouses: Math.max(explicitHouses + autoHouses, cashflowHouses), cap, popCheck: `${explicitHouses}/${autoHouses}/${cashflowHouses}` };
    };
    expect(run15m('Mapuche')).toMatchObject({ totalHouses: 5, cap: 40 });
    expect(run15m('Muisca')).toMatchObject({ totalHouses: 5, cap: 40 });
    expect(run15m('Tupi')).toMatchObject({ totalHouses: 5, cap: 40 });
    expect(run15m('Incas')).toMatchObject({ totalHouses: 2, cap: 45 });
  });

  it('T5：玛雅沙盘农田 res 190 四档容量、单田零 1.15² 双计与 foodAmountFacts 零改动', () => {
    const ng = normGoal(make3TcArabiaGoal('Mayans', [202, 203]));
    const model = farmCapacityModel(ctx, ng);
    expect([model.baseCapacity, model.upgradeMultiplier, model.pendingReason]).toEqual([201.25, 1.15, null]);
    expect([model.capacityFor([]), model.capacityFor([14]), model.capacityFor([14, 13]), model.capacityFor([14, 13, 12])]).toEqual([
      201.25, 287.5, 431.25, 632.5,
    ]);
    expect(computeSteadyState(ctx, ng, ECO).farmReseedMaintenancePerMin.wood).toBeCloseTo(107.33, 2);

    // 跨页共享事实函数保持未改动
    expect(evaluateFarmFood({ core: ctx.core, trees: ctx.trees }, 'Mayans', 4).status).toBe('pending');

    // 单田无续种实测守恒：累计 gather_deposit 食物 <= 201.25（绝非 231.44）
    const singleFarmOpening = resolveOpeningState({
      config: { version: 1, preset: 'standard', overrides: { townCenterCount: 1, scouts: 0, villagers: 4, food: 0, wood: 60, gold: 0, stone: 0 } },
      civ: 'Mayans',
      effectiveMapId: 'arabia',
      tier: 'typical',
      core: ctx.core,
      eco: ECO,
    });
    const singleFarmBo: BuildOrder = {
      id: 'mayan-single-farm',
      name: { zh: '单田', en: 'single-farm' },
      style: 'other',
      civs: [],
      map: 'Arabia',
      difficulty: 'beginner',
      target: { age: 2, vils: 4 },
      summary: '',
      sources: [],
      license: 'unknown',
      review: { status: 'draft' },
      steps: [
        { vils: 4, actions: [{ type: 'gather', task: 'build', count: 1 }, { type: 'build', building: 50, count: 1 }] },
        { vils: 4, waitForBuilt: [50], actions: [{ type: 'gather', task: 'farm', count: 4 }] },
      ],
    };
    const farmRes = simulateBuild(singleFarmBo, 'Mayans', ECO, UPS, { autoHouses: false }, {
      opening: singleFarmOpening,
      targetAge: 2,
      skipErrorBand: true,
      maxTimeSec: 1200,
      horizonSec: 900,
      recordCashflow: true,
      useConstructionTcTime: true,
      constructionTcBuildTime: 150,
      buildingPop: { 82: 20, 1251: 20 },
      naturalFood: {
        sheep: 0,
        boar: 0,
        berries: 0,
        deerCount: 0,
        animalFood: { sheep: 100, boar: 340, deer: 140 },
        forageBushFood: 125,
        decay: { sheep: 0.1, boar: 0.12, berries: 0, deer: 0.12 },
      },
      farm: {
        woodCost: 60,
        buildTime: 15,
        baseCapacity: model.baseCapacity,
        techAdds: model.techAdds,
        upgradeMultiplier: model.upgradeMultiplier,
        pendingReason: null,
      },
      steadyProduction: [],
      trainingSites: {},
      builderPlans: [],
      initialCompletedTechs: [],
    });
    const foodDeposited = (farmRes.cashflowEvents ?? []).filter((e) => e.kind === 'gather_deposit').reduce((s, e) => s + e.delta.food, 0);
    expect(foodDeposited).toBeGreaterThan(195);
    expect(foodDeposited).toBeLessThanOrEqual(201.25);
  });

  it('T6：竞技场买石拍堡最优性、单/双/阶段锁保护、常规开局零探测与单次终态重放', () => {
    const spy = vi.spyOn(buildSimMod, 'simulateBuild');
    const initSpy = vi.spyOn(evaluatePlanMod, 'initialParams');
    const countFullReplays = () => spy.mock.calls.filter((c) => c[5] && 'skipErrorBand' in c[5] && c[5].skipErrorBand === false).length;
    try {
      const expected: Record<string, number> = {
        Generic: 1099.1,
        Franks: 1075.2,
        Saracens: 1097.6,
        Muisca: 1075.2,
        Spanish: 1050.5,
        Incas: 1097.6,
      };
      for (const [civ, expSec] of Object.entries(expected)) {
        spy.mockClear();
        initSpy.mockClear();
        const res = solveCustomBuildPlan(ctx, makeArenaCastleGoal(civ));
        expect(res.status, civ).toBe('feasible');
        const castleDone = res.trace!.buildingEvents.find((e) => e.building === 82)!.doneAt;
        expect(Math.abs(castleDone - expSec), `${civ} doneAt=${castleDone}`).toBeLessThanOrEqual(0.2);
        expect(castleDone, `${civ} <= Generic`).toBeLessThanOrEqual(1099.1 + 0.2);
        expect(initSpy.mock.calls.length, `${civ} candidate init count`).toBeGreaterThanOrEqual(1);
        expect(countFullReplays(), `${civ} single final replay`).toBe(1);
      }

      // 单锁补民补救（P1-1）：Franks ov=fev:3 回到 28+3 / 1090.3s
      spy.mockClear();
      initSpy.mockClear();
      const fevLock = solveCustomBuildPlan(ctx, makeArenaCastleGoal('Franks', { feudalAddedVils: 3 }));
      expect(fevLock.status).toBe('feasible');
      expect(fevLock.milestones?.feudalClick?.pop.villagers).toBe(28);
      expect(fevLock.trace!.buildingEvents.find((e) => e.building === 82)!.doneAt).toBeCloseTo(1090.3, 1);
      expect(initSpy.mock.calls.every((c) => c[0].overrides.feudalAddedVils === 3)).toBe(true);
      expect(countFullReplays()).toBe(1);

      // 双锁保护：Franks ov=fv:28,fev:3 仅初始化 1 个候选并重放 1 次
      spy.mockClear();
      initSpy.mockClear();
      const dualLock = solveCustomBuildPlan(ctx, makeArenaCastleGoal('Franks', { feudalClickVils: 28, feudalAddedVils: 3 }));
      expect(dualLock.status).toBe('feasible');
      expect(dualLock.trace!.buildingEvents.find((e) => e.building === 82)!.doneAt).toBeCloseTo(1090.3, 1);
      expect(initSpy.mock.calls.length).toBe(1);
      expect(countFullReplays()).toBe(1);

      // 阶段分配锁保护：带 overrides.phaseSplits 仅初始化 1 个候选，终态严格重放 1 次
      spy.mockClear();
      initSpy.mockClear();
      const phaseLock = solveCustomBuildPlan(ctx, makeArenaCastleGoal('Franks', { phaseSplits: { dark: { food: 12 } } }));
      expect(phaseLock.status === 'feasible' || phaseLock.status === 'infeasible').toBe(true);
      expect(initSpy.mock.calls.length).toBe(1);
      expect(countFullReplays()).toBe(1);

      // 常规开局零额外探测（P2-1）：阿拉伯 25m 3-TC 与法兰克双厩骑士
      const regularCases: readonly [string, CustomBuildGoal][] = [
        ['Generic 3-TC Arabia', make3TcArabiaGoal('Generic')],
        [
          'Franks 2-Stable Knights',
          {
            schemaVersion: 1,
            civ: 'Franks',
            targetAge: 3,
            milestoneBuildings: [{ buildingId: 109, count: 1 }],
            steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }, { unitId: 38, buildingId: 101, count: 2 }],
          },
        ],
      ];
      for (const [label, g] of regularCases) {
        spy.mockClear();
        initSpy.mockClear();
        const r = solveCustomBuildPlan(ctx, g);
        expect(r.status, label).toBe('feasible');
        expect(initSpy.mock.calls.length, `${label} candidate init count`).toBe(1);
        expect(countFullReplays(), `${label} final replay`).toBe(1);
      }
    } finally {
      initSpy.mockRestore();
      spy.mockRestore();
    }
  }, 30_000);

  it('issue 2627: 契丹四时代牧场稳态补种木耗、维护关归零、畸形不退 60/175 与高棉 farm=1 零误报', () => {
    expect(khitanPastureWoodPer100Food(1, ECO)).toBeCloseTo(31.8841, 3);
    expect(khitanPastureWoodPer100Food(2, ECO)).toBeCloseTo(23.913, 3);
    expect(khitanPastureWoodPer100Food(3, ECO)).toBeCloseTo(15.942, 3);
    expect(khitanPastureWoodPer100Food(4, ECO)).toBeCloseTo(10.628, 3);

    const castleGoal = (maint: boolean) => ({
      ...normGoal({
        schemaVersion: 1, civ: 'Khitans', targetAge: 3,
        milestoneBuildings: [{ buildingId: 109, count: 2 }],
        steadyProduction: [{ unitId: 83, buildingId: 109, count: 3 }],
        maintenance: { includeHouses: maint, includeFarmReseed: maint },
      }),
    });
    const stCastleOn = computeSteadyState(ctx, castleGoal(true), ECO);
    const stCastleOff = computeSteadyState(ctx, castleGoal(false), ECO);
    // 3 TC 造村民 360 食/分 -> 城堡 360 * 110 / 690 = 57.3913 木/分
    expect(stCastleOn.farmReseedMaintenancePerMin.wood).toBeCloseTo(57.39, 2);
    expect(stCastleOff.farmReseedMaintenancePerMin.wood).toBe(0);

    const impGoal = normGoal({
      schemaVersion: 1, civ: 'Khitans', targetAge: 4,
      milestoneBuildings: [{ buildingId: 109, count: 2 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 3 }],
      maintenance: { includeHouses: true, includeFarmReseed: true },
    });
    expect(computeSteadyState(ctx, impGoal, ECO).farmReseedMaintenancePerMin.wood).toBeCloseTo(38.26, 2);

    // 畸形数据 fail-closed 不暗退 60/175
    const badEco = {
      ...ECO,
      civSupply: {
        ...(ECO as unknown as { civSupply: Record<string, unknown> }).civSupply,
        khitanPasture: {
          ...((ECO as unknown as { civSupply: { khitanPasture: Record<string, unknown> } }).civSupply.khitanPasture),
          ageFood: [345, 460, 690, 1036],
        },
      },
    } as unknown as EcoData;
    expect(computeSteadyState(ctx, castleGoal(true), badEco).farmReseedMaintenancePerMin.wood).toBe(0);

    // 畸形牧场数据下沙盘摘要提示必须诚实标明未估算，不得声称已按 DE 188329 实数计入
    const validNote = khitanSandboxSummaryNote(4, true, ECO);
    expect(validNote.primary).toContain('已按 DE 188329 牧场实数计入');
    expect(validNote.detailMetrics).toEqual({
      ageLabel: '帝王',
      woodCost: '110',
      food: '1,035',
      per100: '10.63',
    });
    for (const age of [3, 4] as const) {
      const badNote = khitanSandboxSummaryNote(age, true, badEco);
      expect(badNote.primary).not.toContain('已按 DE 188329 牧场实数计入');
      expect(badNote.primary).toContain('缺少有效牧场储量数据');
      expect(badNote.detail).toBeNull();
      expect(badNote.detailMetrics).toBeNull();
      expect(badNote.flatNote).not.toContain('已按 DE 188329 牧场实数计入');
    }

    // 高棉 farm=1 告警过滤器与 calculateProduction 一致（零误报）
    const pCfg = { civ: 'Khmer', age: 4, techs: [], walk: 3, farm: 1, rows: [{ unit: 83, building: 109, count: '1' }] };
    const prodRes = calculateProduction(ctx, pCfg);
    expect(filterSandboxProductionWarnings(ctx, pCfg, prodRes.warnings, ECO).join()).not.toContain('农民不需要磨坊');
  });
});
