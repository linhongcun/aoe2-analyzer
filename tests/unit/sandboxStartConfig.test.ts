import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import { getMapPhysicalModel } from '../../src/data/mapModels';
import { resolveDarkAgeVillagerSpeed } from '../../src/domain/blackForestTrial';
import type { BuildOrder } from '../../src/domain/buildOrder';
import { simulateBuild } from '../../src/domain/buildSim';
import type { CustomSimOptions } from '../../src/domain/customBuildPlanner';
import { buildCivCampPhysicsSnapshot } from '../../src/domain/customBuildPlanner/planCampExpansion';
import { validateCustomBuildGoal } from '../../src/domain/customBuildPlanner/validateGoal';
import { resolveMapStartingAssets } from '../../src/domain/mapModel';
import { runNomadFirstVillagerTrial } from '../../src/domain/nomadTrial';
import {
  DEFAULT_INITIAL_SETUP_CONFIG, evaluateZeroTcOpening, getNomadModelProvider, registerNomadModelProvider,
  resolveOpeningState, START_CONFIG_SCHEMA_VERSION, START_PRESET_METAS, type InitialSetupConfig,
} from '../../src/domain/sandboxStartConfig';
import { ECO_DATA, RES4, TREES, UPS } from './helpers/sandboxFixtures';

const makeFirstTcBo = (startVils = 3, withSecondTc = false): BuildOrder => ({
  id: 'test-first-tc', name: { zh: '首城测试', en: 'test-first-tc' }, style: 'other', civs: [], map: 'Arabia', difficulty: 'beginner',
  target: { age: 2, vils: startVils + (withSecondTc ? 2 : 1) }, summary: 'first-tc',
  sources: [{ title: 't', url: 'https://example.com', author: 'a', accessed: '2026-12-14' }], license: 'MIT', review: { status: 'draft' },
  steps: [
    { vils: startVils, actions: [{ type: 'build', building: 109, count: 1 }, { type: 'gather', task: 'sheep', count: startVils }] },
    { vils: startVils + 1, actions: [{ type: 'gather', task: 'sheep', count: 1 }], waitForBuilt: [109] },
    ...(withSecondTc ? [
      { vils: startVils + 2, actions: [{ type: 'build' as const, building: 109, count: 1 }, { type: 'gather' as const, task: 'sheep' as const, count: 1 }] },
      { vils: startVils + 9, actions: [{ type: 'gather' as const, task: 'sheep' as const, count: 1 }] },
    ] : []),
  ],
});

const openFor = (civ: string, config: InitialSetupConfig, effectiveMapId: 'nomad' | null = null) =>
  resolveOpeningState({ config, civ, effectiveMapId, core: CORE, eco: ECO_DATA });

const tcCustom = (opening: ReturnType<typeof resolveOpeningState>): CustomSimOptions => ({
  targetAge: 2, skipErrorBand: true, maxTimeSec: 1200, useConstructionTcTime: true, constructionTcBuildTime: 150,
  buildingPop: { 82: 20, 1251: 20 },
  naturalFood: { sheep: 8, boar: 0, berries: 0, deerCount: 0, animalFood: { sheep: 100, boar: 340, deer: 140 }, forageBushFood: 125, decay: { sheep: 0.1, boar: 0.12, berries: 0, deer: 0.12 } },
  farm: { woodCost: 60, buildTime: 15, baseCapacity: 175, techAdds: {}, upgradeMultiplier: 1, pendingReason: null },
  steadyProduction: [], trainingSites: {}, builderPlans: [{ buildingId: 109, builders: 3, fromPriority: ['sheep', 'hunt', 'wood'], returnPlan: { sheep: 3 } }],
  initialCompletedTechs: [], opening,
});

describe('sandboxStartConfig: 56 文明 × 5 预设与首城延迟全量核验', () => {
  it('全部 56 文明 × 5 预设（280 组合）零 NaN/负值、无 res 91-94 重复加扣且 100% 斥候映射', () => {
    expect([civs.length, START_PRESET_METAS.length]).toEqual([56, 5]);
    for (const c of civs) {
      for (const preset of START_PRESET_METAS) {
        const st = openFor(c.en, { version: START_CONFIG_SCHEMA_VERSION, preset: preset.id, overrides: {} });
        for (const r of RES4) expect(Number.isFinite(st.stock[r]) && st.stock[r] >= 0).toBe(true);
        expect(st.scoutUnitId !== null && Boolean(CORE.unitById[st.scoutUnitId!])).toBe(true);
        if (preset.id === 'zero') expect(st.stock).toEqual({ food: 0, wood: 0, gold: 0, stone: 0 });
        if (preset.id === 'nomad') {
          expect([st.townCenterCount, st.scouts, st.villagers, st.nomadSupplyIncluded, st.playability]).toEqual([
            0, 0, 3, { food: 0, wood: 275, gold: 0, stone: 100 }, { kind: 'playable', mode: 'nomad_first_vil_trial' },
          ]);
        }
      }
    }
    for (const [civ, std, med] of [
      ['Chinese', { food: 0, wood: 150, gold: 100, stone: 200 }, { food: 300, wood: 450, gold: 300, stone: 400 }],
      ['Persians', { food: 250, wood: 250, gold: 100, stone: 200 }, { food: 550, wood: 550, gold: 300, stone: 400 }],
      ['Mayans', { food: 150, wood: 200, gold: 100, stone: 200 }, { food: 450, wood: 500, gold: 300, stone: 400 }],
    ] as const) {
      expect([openFor(civ, DEFAULT_INITIAL_SETUP_CONFIG).stock, openFor(civ, { version: 1, preset: 'medium', overrides: {} }).stock]).toEqual([std, med]);
    }
  });

  it('全部 56 文明 tc=0 实跑 simulateBuild：首城均精确支付 275W/100S，成对逆乘子/延迟效果/赠民/骡车严格成立', () => {
    const bo = makeFirstTcBo(3, false);
    const tc0Cfg: InitialSetupConfig = { version: 1, preset: 'standard', overrides: { townCenterCount: 0, scouts: 0, villagers: 3, food: 300, wood: 600, gold: 100, stone: 300 } };
    for (const c of civs) {
      const opening = openFor(c.en, tc0Cfg);
      expect(opening.firstTcEffectiveCost).toEqual({ food: 0, wood: 275, gold: 0, stone: 100 });
      const res = simulateBuild(bo, c.en, ECO_DATA, UPS, { walkTiles: 4, autoHouses: true }, { opening, recordCashflow: true });
      const tcPay = (res.cashflowEvents ?? []).find((ev) => ev.kind === 'build_foundation' && ev.entityId === 109)!;
      expect([tcPay.delta.wood, tcPay.delta.stone, tcPay.delta.food], c.en).toEqual([-275, -100, 0]);
    }

    const runTcs = (civ: string, two: boolean) => {
      const opening = openFor(civ, { version: 1, preset: 'standard', overrides: { townCenterCount: 0, scouts: 0, villagers: 3, food: 400, wood: 900, gold: 100, stone: 400 } });
      const res = simulateBuild(makeFirstTcBo(3, two), civ, ECO_DATA, UPS, { walkTiles: 4, autoHouses: true }, { ...tcCustom(opening), recordCashflow: true });
      const pays = (res.cashflowEvents ?? []).filter((e) => e.kind === 'build_foundation' && e.entityId === 109);
      return { res, pays, completions: res.buildingsDone.filter((b) => b.building === 109).map((b) => b.at) };
    };
    const [incas, bulg, mali, spanish, sicilians, romans] = [
      runTcs('Incas', true), runTcs('Bulgarians', true), runTcs('Malians', true), runTcs('Spanish', true), runTcs('Sicilians', true), runTcs('Romans', false),
    ];
    expect([
      incas.pays.map((p) => p.delta.stone), bulg.pays.map((p) => p.delta.stone), mali.pays.map((p) => p.delta.wood),
      sicilians.completions[1]! - sicilians.pays[1]!.atSec < 70, romans.completions[0]! > 84 && romans.completions[0]! < 88,
    ]).toEqual([[-100, -85], [-100, -50], [-275, -234], true, true]);
    expect(spanish.completions[0]).toBeCloseTo(90, 0);
    expect(sicilians.completions[0]).toBeCloseTo(90, 0);

    const defCfg: InitialSetupConfig = { version: 1, preset: 'standard', overrides: { townCenterCount: 0, scouts: 0, wood: 400, stone: 200, food: 300 } };
    for (const [civ, extra] of [['Chinese', 3], ['Mayans', 1]] as const) {
      const opening = openFor(civ, defCfg);
      const res = simulateBuild(bo, civ, ECO_DATA, UPS, { walkTiles: 4, autoHouses: true }, { opening, recordCashflow: true });
      expect([opening.villagers, opening.deferredOnFirstTc.bonusVillagers.reduce((s, b) => s + b.count, 0), (res.bonusVillagerEvents ?? []).reduce((s, e) => s + e.count, 0), res.steps[0]!.villagers.idle]).toEqual([3, extra, extra, 0]);
    }
    for (const [civ, expected] of [
      ['Persians', { food: 50, wood: 50, gold: 0, stone: 0 }], ['Aztecs', { food: 0, wood: 0, gold: 50, stone: 0 }],
      ['Sicilians', { food: 0, wood: 0, gold: 0, stone: 100 }], ['Tupi', { food: 25, wood: 25, gold: 25, stone: 25 }],
    ] as const) {
      const opening = openFor(civ, defCfg);
      const grants = (simulateBuild(bo, civ, ECO_DATA, UPS, { walkTiles: 4, autoHouses: true }, { opening, recordCashflow: true }).cashflowEvents ?? []).filter((e) => e.kind === 'post_tc_grant');
      expect([opening.deferredOnFirstTc.resourceGrant, grants.length, grants[0]!.delta]).toEqual([expected, 1, expected]);
    }
    const geoOpening = openFor('Georgians', defCfg);
    const geoMules = simulateBuild(bo, 'Georgians', ECO_DATA, UPS, { walkTiles: 4, autoHouses: true }, { opening: geoOpening, recordCashflow: true }).buildingsDone.filter((b) => b.building === 1808);
    expect([geoOpening.startingBuildings.includes(1808), geoOpening.deferredOnFirstTc.bonusBuildings, geoMules.length, geoMules[0]!.at > 0]).toEqual([false, [1808], 1, true]);
  });

  it.each([
    ['Generic 100W/100S', 'Generic', { food: 0, wood: 100, gold: 0, stone: 100 }, 'build_dropoff_then_tc', [562]],
    ['Generic 100W/0S', 'Generic', { food: 0, wood: 100, gold: 0, stone: 0 }, 'build_dropoff_then_tc', [562, 584]],
    ['Generic 99W/100S', 'Generic', { food: 0, wood: 99, gold: 0, stone: 100 }, 'no_legal_action', null],
    ['Georgians 0F/100W', 'Georgians', { food: 0, wood: 100, gold: 0, stone: 100 }, 'no_legal_action', true],
    ['Georgians 0F/180W', 'Georgians', { food: 0, wood: 180, gold: 0, stone: 100 }, 'build_dropoff_then_tc', [68, 1808]],
    ['Georgians 20F/80W', 'Georgians', { food: 20, wood: 80, gold: 0, stone: 0 }, 'build_dropoff_then_tc', [1808]],
    ['Armenians 15F/60W', 'Armenians', { food: 15, wood: 60, gold: 0, stone: 0 }, 'build_dropoff_then_tc', [1808]],
    ['Japanese 50W/0S', 'Japanese', { food: 0, wood: 50, gold: 0, stone: 0 }, 'build_dropoff_then_tc', [562, 584]],
    ['Muisca 84W/0S', 'Muisca', { food: 0, wood: 84, gold: 0, stone: 0 }, 'build_dropoff_then_tc', [2556]],
    ['Mapuche 100W/100S', 'Mapuche', { food: 0, wood: 100, gold: 0, stone: 100 }, 'no_legal_action', null],
    ['Malians 85W/0S', 'Malians', { food: 0, wood: 85, gold: 0, stone: 0 }, 'build_dropoff_then_tc', [562, 584]],
  ] as const)('无城 BFS 判定 %s', (_label, civ, stock, kind, detail) => {
    const res = evaluateZeroTcOpening(openFor(civ, { version: 1, preset: 'standard', overrides: { townCenterCount: 0, scouts: 0, villagers: 3, ...stock } }), civ, ECO_DATA, TREES);
    expect(res.kind).toBe(kind);
    if (res.kind === 'build_dropoff_then_tc') expect(res.campSequence.map((s) => s.buildingId)).toEqual(detail);
    else if (res.kind === 'no_legal_action' && detail === true) expect(res.canAdjustFood).toBe(true);
  });

  it('切文明保留手动覆盖且 NomadModelProvider 默认注册并可切换还原', () => {
    const cn = openFor('Chinese', { version: 1, preset: 'standard', overrides: { food: 0, wood: 350 } });
    expect([cn.isCustomized, cn.overriddenFields, cn.stock.food, cn.stock.wood, cn.displayTitleZh]).toEqual([true, ['food', 'wood'], 0, 350, '自定义开局 · 基于标准开局']);

    const defaultProvider = getNomadModelProvider();
    expect(defaultProvider).not.toBeNull();
    try {
      const nomadCfg: InitialSetupConfig = { version: 1, preset: 'nomad', overrides: {} };
      expect(openFor('Franks', nomadCfg, 'nomad').playability).toEqual({ kind: 'playable', mode: 'nomad_first_vil_trial' });
      registerNomadModelProvider(null);
      expect([getNomadModelProvider(), openFor('Franks', nomadCfg, 'nomad').playability.kind]).toEqual([null, 'restricted_nomad']);
      registerNomadModelProvider({ version: 1, resolveNomadTrial: () => ({ supported: true, walkToTcMaxTiles: 18, supplyVerified: true, supplyBasisZh: 'test', arrivalEvents: [] }) });
      expect(openFor('Franks', nomadCfg, 'nomad').playability).toEqual({ kind: 'playable', mode: 'nomad_first_vil_trial' });
    } finally { registerNomadModelProvider(defaultProvider); }
    expect(getNomadModelProvider()).toBe(defaultProvider);
  });

  it('全 56 国标准/游牧起资与地图差值精确锁定、游牧首民对齐及非 GS 后缀 requires=[298] 合成注入免疫（issue 2751）', () => {
    const stdExpected: Record<string, { food: number; wood: number; gold: number; stone: number }> = {
      Aztecs: { food: 200, wood: 200, gold: 150, stone: 200 },
      Chinese: { food: 0, wood: 150, gold: 100, stone: 200 },
      Huns: { food: 200, wood: 100, gold: 100, stone: 200 },
      Mayans: { food: 150, wood: 200, gold: 100, stone: 200 },
      Persians: { food: 250, wood: 250, gold: 100, stone: 200 },
      Sicilians: { food: 200, wood: 200, gold: 100, stone: 300 },
      Tupi: { food: 225, wood: 225, gold: 125, stone: 225 },
    };
    const nomadExpected: Record<string, { food: number; wood: number; gold: number; stone: number }> = {
      Chinese: { food: 0, wood: 425, gold: 100, stone: 300 },
      Huns: { food: 200, wood: 375, gold: 100, stone: 300 },
      Mayans: { food: 150, wood: 475, gold: 100, stone: 300 },
    };
    const baseStd = { food: 200, wood: 200, gold: 100, stone: 200 };
    const baseNomad = { food: 200, wood: 475, gold: 100, stone: 300 };
    const arena1v1 = getMapPhysicalModel('arena', '1v1')!;
    const nomad1v1 = getMapPhysicalModel('nomad', '1v1')!;
    // 注：立陶宛首 TC +100F（T697 Attr 57）属既有未建模边界，标准起步维持 200F；达罗毗荼标准/游牧木为 200/475，埃塞标准食/金为 200/100。
    for (const c of civs) {
      const expStd = stdExpected[c.en] ?? baseStd;
      const expNomad = nomadExpected[c.en] ?? baseNomad;
      const stdOpen = openFor(c.en, DEFAULT_INITIAL_SETUP_CONFIG);
      const nomadOpen = openFor(c.en, { version: 1, preset: 'nomad', overrides: {} }, 'nomad');
      expect(stdOpen.stock, `${c.en} standard`).toEqual(expStd);
      expect(nomadOpen.stock, `${c.en} nomad`).toEqual(expNomad);
      expect(nomadOpen.firstTcEffectiveCost, `${c.en} firstTc`).toEqual({ food: 0, wood: 275, gold: 0, stone: 100 });
      const mapDelta = resolveMapStartingAssets(arena1v1, c.en, { core: CORE, trees: TREES }).startingResourceDeltas;
      expect(mapDelta, `${c.en} mapDelta`).toEqual({
        food: expStd.food - baseStd.food, wood: expStd.wood - baseStd.wood,
        gold: expStd.gold - baseStd.gold, stone: expStd.stone - baseStd.stone,
      });
    }
    expect(resolveMapStartingAssets(arena1v1, 'Dravidians', { core: CORE, trees: TREES }).startingResourceDeltas).toEqual({ food: 0, wood: 0, gold: 0, stone: 0 });
    expect(resolveMapStartingAssets(arena1v1, 'Ethiopians', { core: CORE, trees: TREES }).startingResourceDeltas).toEqual({ food: 0, wood: 0, gold: 0, stone: 0 });

    for (const civ of ['Generic', 'Dravidians', 'Ethiopians'] as const) {
      const opening = openFor(civ, { version: 1, preset: 'nomad', overrides: {} }, 'nomad');
      const trial = runNomadFirstVillagerTrial({ civ, tier: 'typical', opening, loom: 'none', targetAge: 3, eco: ECO_DATA, modelOverride: nomad1v1 });
      expect(trial.status, civ).toBe('completed');
      if (trial.status !== 'completed') continue;
      expect(trial.startStock, `${civ} start`).toEqual(baseNomad);
      expect(trial.afterTcDropStock, `${civ} drop`).toEqual(baseStd);
      expect(trial.endStock, `${civ} end`).toEqual({ food: 150, wood: 200, gold: 100, stone: 200 });
      expect([trial.tcDropAtSec, trial.tcCompleteAtSec, trial.firstVilQueueAtSec, trial.firstVilCompleteAtSec], `${civ} timing`).toEqual([
        67.425, 157.425, 157.425, 182.425,
      ]);
    }

    // 合成注入（无 GS 后缀、requires: [298]）：验证开局、游牧 TC workRate、黑森林与营地（Saracens 非 Generic 防短路假绿）
    const injectedEco = structuredClone(ECO_DATA);
    injectedEco.civEco.Generic = [
      ...(injectedEco.civEco.Generic ?? []),
      { source: 'bonus', tech: 9991, name: 'C-Bonus, hidden wood', age: 1, requires: [298], effects: [{ kind: 'res', res: 1, op: 'add', v: 200 }] } as never,
      { source: 'bonus', tech: 9992, name: 'C-Bonus, hidden tc speed', age: 1, requires: [298], effects: [{ kind: 'attr', target: 'unit:109', attr: 'workRate', op: 'mul', v: 1.05 }] } as never,
    ];
    injectedEco.civEco.Saracens = [
      ...(injectedEco.civEco.Saracens ?? []),
      { source: 'bonus', tech: 9993, name: 'C-Bonus, hidden vil speed', age: 1, requires: [298], effects: [{ kind: 'attr', target: 'class:4', attr: 'speed', op: 'mul', v: 1.05 }] } as never,
    ];
    const gStdInj = resolveOpeningState({ config: DEFAULT_INITIAL_SETUP_CONFIG, civ: 'Generic', effectiveMapId: null, core: CORE, eco: injectedEco });
    const gNomadInj = resolveOpeningState({ config: { version: 1, preset: 'nomad', overrides: {} }, civ: 'Generic', effectiveMapId: 'nomad', core: CORE, eco: injectedEco });
    expect([gStdInj.stock.wood, gNomadInj.stock.wood]).toEqual([200, 475]);
    const nomadInj = runNomadFirstVillagerTrial({ civ: 'Generic', tier: 'typical', opening: gNomadInj, loom: 'none', targetAge: 3, eco: injectedEco, modelOverride: nomad1v1 });
    expect(nomadInj.status).toBe('completed');
    if (nomadInj.status === 'completed') expect(nomadInj.firstVilCompleteAtSec).toBe(182.425);
    expect(resolveDarkAgeVillagerSpeed('Saracens', injectedEco)).toBe(0.8);
    const goalRes = validateCustomBuildGoal({ core: CORE, trees: TREES, eco: injectedEco }, { civ: 'Saracens', targetAge: 2, techs: { ecoTechs: [] }, steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }] });
    expect(goalRes.ok).toBe(true);
    if (goalRes.ok) {
      expect(buildCivCampPhysicsSnapshot(injectedEco, goalRes.normalized, [], 1).byTask.wood.speed).toBe(0.8);
    }
  });
});
