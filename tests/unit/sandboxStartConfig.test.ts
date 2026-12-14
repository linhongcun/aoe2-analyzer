import { beforeAll, describe, expect, it } from 'vitest';
import ecoJson from '../../data/game/eco.json';
import unitsJson from '../../data/game/units.json';
import { civs, loadCore, loadTrees, type Core } from '../../src/data';
import { simulateBuild, type EcoData, type UpgradeData } from '../../src/domain/buildSim';
import type { BuildOrder } from '../../src/domain/buildOrder';
import type { CustomSimOptions } from '../../src/domain/customBuildPlanner';
import {
  DEFAULT_INITIAL_SETUP_CONFIG,
  evaluateZeroTcOpening,
  getNomadModelProvider,
  registerNomadModelProvider,
  resolveOpeningState,
  START_CONFIG_SCHEMA_VERSION,
  START_PRESET_METAS,
  type InitialSetupConfig,
} from '../../src/domain/sandboxStartConfig';
import type { Trees } from '../../src/domain/types';

const E = ecoJson as unknown as EcoData;
const UPS = Object.fromEntries(
  (unitsJson as { id: number; up?: unknown }[]).filter((u) => u.up).map((u) => [u.id, u.up]),
) as UpgradeData;

let core: Core;
let trees: Trees;

beforeAll(async () => {
  core = await loadCore();
  trees = await loadTrees();
});

function makeFirstTcBo(startVils = 3, withSecondTc = false): BuildOrder {
  const steps: BuildOrder['steps'] = [
    {
      vils: startVils,
      actions: [
        { type: 'build', building: 109, count: 1 },
        { type: 'gather', task: 'sheep', count: startVils },
      ],
    },
    {
      vils: startVils + 1,
      actions: [{ type: 'gather', task: 'sheep', count: 1 }],
      waitForBuilt: [109],
    },
  ];
  if (withSecondTc) {
    steps.push({
      vils: startVils + 2,
      actions: [
        { type: 'build', building: 109, count: 1 },
        { type: 'gather', task: 'sheep', count: 1 },
      ],
    });
    steps.push({
      vils: startVils + 9,
      actions: [{ type: 'gather', task: 'sheep', count: 1 }],
    });
  }
  return {
    id: 'test-first-tc',
    name: { zh: '首城测试', en: 'test-first-tc' },
    style: 'other',
    civs: [],
    map: 'Arabia',
    difficulty: 'beginner',
    target: { age: 2, vils: startVils + (withSecondTc ? 2 : 1) },
    summary: 'first-tc',
    sources: [{ title: 't', url: 'https://example.com', author: 'a', accessed: '2026-12-14' }],
    license: 'MIT',
    review: { status: 'draft' },
    steps,
  };
}

describe('sandboxStartConfig: 56 文明 × 5 预设与首城延迟全量核验', () => {
  it('全部 56 文明 × 5 预设（280 组合）零 NaN/负值、无 res 91-94 重复加扣且 100% 斥候映射', () => {
    expect(civs.length).toBe(56);
    expect(START_PRESET_METAS.length).toBe(5);
    for (const c of civs) {
      for (const preset of START_PRESET_METAS) {
        const cfg: InitialSetupConfig = { version: START_CONFIG_SCHEMA_VERSION, preset: preset.id, overrides: {} };
        const st = resolveOpeningState({ config: cfg, civ: c.en, effectiveMapId: null, core, eco: E });
        for (const r of ['food', 'wood', 'gold', 'stone'] as const) {
          expect(Number.isFinite(st.stock[r])).toBe(true);
          expect(st.stock[r]).toBeGreaterThanOrEqual(0);
        }
        expect(st.scoutUnitId).not.toBeNull();
        expect(core.unitById[st.scoutUnitId!]).toBeDefined();
        if (preset.id === 'zero') {
          expect(st.stock).toEqual({ food: 0, wood: 0, gold: 0, stone: 0 });
        }
        if (preset.id === 'nomad') {
          expect(st.townCenterCount).toBe(0);
          expect(st.scouts).toBe(0);
          expect(st.villagers).toBe(3);
          expect(st.nomadSupplyIncluded).toEqual({ food: 0, wood: 275, gold: 0, stone: 100 });
          expect(st.playability).toEqual({ kind: 'playable', mode: 'nomad_first_vil_trial' });
        }
      }
      // 核对典型文明标准与中等资源无重复叠加（中国 -200F/-50W，波斯 +50F/+50W，马雅 -50F）
      const std = resolveOpeningState({ config: DEFAULT_INITIAL_SETUP_CONFIG, civ: c.en, effectiveMapId: null, core, eco: E });
      const med = resolveOpeningState({
        config: { version: 1, preset: 'medium', overrides: {} },
        civ: c.en,
        effectiveMapId: null,
        core,
        eco: E,
      });
      if (c.en === 'Chinese') {
        expect(std.stock).toEqual({ food: 0, wood: 150, gold: 100, stone: 200 });
        expect(med.stock).toEqual({ food: 300, wood: 450, gold: 300, stone: 400 });
      }
      if (c.en === 'Persians') {
        expect(std.stock).toEqual({ food: 250, wood: 250, gold: 100, stone: 200 });
        expect(med.stock).toEqual({ food: 550, wood: 550, gold: 300, stone: 400 });
      }
      if (c.en === 'Mayans') {
        expect(std.stock).toEqual({ food: 150, wood: 200, gold: 100, stone: 200 });
        expect(med.stock).toEqual({ food: 450, wood: 500, gold: 300, stone: 400 });
      }
    }
  });

  it('全部 56 文明 tc=0 实跑 simulateBuild：首城均精确支付 275W/100S，成对逆乘子/延迟效果/赠民/骡车严格成立', () => {
    const bo = makeFirstTcBo(3, false);
    for (const c of civs) {
      const cfg: InitialSetupConfig = {
        version: 1,
        preset: 'standard',
        overrides: { townCenterCount: 0, scouts: 0, villagers: 3, food: 300, wood: 600, gold: 100, stone: 300 },
      };
      const opening = resolveOpeningState({ config: cfg, civ: c.en, effectiveMapId: null, core, eco: E });
      expect(opening.firstTcEffectiveCost).toEqual({ food: 0, wood: 275, gold: 0, stone: 100 });
      const res = simulateBuild(
        bo,
        c.en,
        E,
        UPS,
        { walkTiles: 4, autoHouses: true },
        { opening, recordCashflow: true },
      );
      const tcPay = (res.cashflowEvents ?? []).find((ev) => ev.kind === 'build_foundation' && ev.entityId === 109);
      expect(tcPay, `${c.en} must pay first TC`).toBeDefined();
      expect(tcPay!.delta.wood, `${c.en} first TC wood`).toBe(-275);
      expect(tcPay!.delta.stone, `${c.en} first TC stone`).toBe(-100);
      expect(tcPay!.delta.food, `${c.en} first TC food`).toBe(0);
    }

    // 重点文明精准核验：印加 100S（非 118S）、保加利亚首城 100S / 二城 50S、马里首城 275W / 二城 234W
    const tcCustom = (opening: ReturnType<typeof resolveOpeningState>): CustomSimOptions => ({
      targetAge: 2,
      skipErrorBand: true,
      maxTimeSec: 1200,
      useConstructionTcTime: true,
      constructionTcBuildTime: 150,
      buildingPop: { 82: 20, 1251: 20 },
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
      builderPlans: [{ buildingId: 109, builders: 3, fromPriority: ['sheep', 'hunt', 'wood'], returnPlan: { sheep: 3 } }],
      initialCompletedTechs: [],
      opening,
    });
    const runWithTwoTcs = (civ: string) => {
      const cfg: InitialSetupConfig = {
        version: 1,
        preset: 'standard',
        overrides: { townCenterCount: 0, scouts: 0, villagers: 3, food: 400, wood: 900, gold: 100, stone: 400 },
      };
      const opening = resolveOpeningState({ config: cfg, civ, effectiveMapId: null, core, eco: E });
      return {
        opening,
        res: simulateBuild(
          makeFirstTcBo(3, true),
          civ,
          E,
          UPS,
          { walkTiles: 4, autoHouses: true },
          { ...tcCustom(opening), recordCashflow: true },
        ),
      };
    };

    const incas = runWithTwoTcs('Incas');
    const incasPays = (incas.res.cashflowEvents ?? []).filter((e) => e.kind === 'build_foundation' && e.entityId === 109);
    expect(incasPays[0]!.delta.stone).toBe(-100);
    expect(incasPays[1]!.delta.stone).toBe(-100);

    const bulg = runWithTwoTcs('Bulgarians');
    const bulgPays = (bulg.res.cashflowEvents ?? []).filter((e) => e.kind === 'build_foundation' && e.entityId === 109);
    expect(bulgPays[0]!.delta.stone).toBe(-100);
    expect(bulgPays[1]!.delta.stone).toBe(-50);

    const mali = runWithTwoTcs('Malians');
    const maliPays = (mali.res.cashflowEvents ?? []).filter((e) => e.kind === 'build_foundation' && e.entityId === 109);
    expect(maliPays[0]!.delta.wood).toBe(-275);
    expect(maliPays[1]!.delta.wood).toBe(-234);

    // 建造速度：西班牙首城 90.0s（非 117s），西西里首城 90.0s 且二城更快，罗马 ~85.7s
    const tcDoneAt = (civ: string, two = false) => {
      if (two) {
        const { res } = runWithTwoTcs(civ);
        return { res, completions: res.buildingsDone.filter((b) => b.building === 109).map((b) => b.at) };
      }
      const opening = resolveOpeningState({
        config: { version: 1, preset: 'standard', overrides: { townCenterCount: 0, scouts: 0, villagers: 3, food: 400, wood: 900, gold: 100, stone: 400 } },
        civ,
        effectiveMapId: null,
        core,
        eco: E,
      });
      const res = simulateBuild(
        makeFirstTcBo(3, false),
        civ,
        E,
        UPS,
        { walkTiles: 4, autoHouses: true },
        { ...tcCustom(opening), recordCashflow: true },
      );
      return { res, completions: res.buildingsDone.filter((b) => b.building === 109).map((b) => b.at) };
    };

    const spanish = tcDoneAt('Spanish', true);
    expect(spanish.completions[0]).toBeCloseTo(90, 0);
    const sicilians = tcDoneAt('Sicilians', true);
    expect(sicilians.completions[0]).toBeCloseTo(90, 0);
    const secondDurSicilian = sicilians.completions[1]! - ((sicilians.res.cashflowEvents ?? []).filter((e) => e.kind === 'build_foundation' && e.entityId === 109)[1]!.atSec);
    expect(secondDurSicilian).toBeLessThan(70);
    const romans = tcDoneAt('Romans');
    expect(romans.completions[0]).toBeGreaterThan(84);
    expect(romans.completions[0]).toBeLessThan(88);

    // 中国/马雅 tc=0 开局 3 民，首城完工后一次性赠 3/1 民且无闲置失账
    for (const [civ, extra] of [
      ['Chinese', 3],
      ['Mayans', 1],
    ] as const) {
      const opening = resolveOpeningState({
        config: { version: 1, preset: 'standard', overrides: { townCenterCount: 0, scouts: 0, wood: 400, stone: 200, food: 300 } },
        civ,
        effectiveMapId: null,
        core,
        eco: E,
      });
      expect(opening.villagers).toBe(3);
      expect(opening.deferredOnFirstTc.bonusVillagers.reduce((s, b) => s + b.count, 0)).toBe(extra);
      const res = simulateBuild(makeFirstTcBo(3, false), civ, E, UPS, { walkTiles: 4, autoHouses: true }, { opening, recordCashflow: true });
      const bonusTotal = (res.bonusVillagerEvents ?? []).reduce((s, ev) => s + ev.count, 0);
      expect(bonusTotal).toBe(extra);
      expect(res.steps[0]!.villagers.idle).toBe(0);
    }

    // 波斯/阿兹特克/西西里/图皮首城完工单次赠资（无双倍）
    for (const [civ, expected] of [
      ['Persians', { food: 50, wood: 50, gold: 0, stone: 0 }],
      ['Aztecs', { food: 0, wood: 0, gold: 50, stone: 0 }],
      ['Sicilians', { food: 0, wood: 0, gold: 0, stone: 100 }],
      ['Tupi', { food: 25, wood: 25, gold: 25, stone: 25 }],
    ] as const) {
      const opening = resolveOpeningState({
        config: { version: 1, preset: 'standard', overrides: { townCenterCount: 0, scouts: 0, wood: 400, stone: 200, food: 300 } },
        civ,
        effectiveMapId: null,
        core,
        eco: E,
      });
      expect(opening.deferredOnFirstTc.resourceGrant).toEqual(expected);
      const res = simulateBuild(makeFirstTcBo(3, false), civ, E, UPS, { walkTiles: 4, autoHouses: true }, { opening, recordCashflow: true });
      const grants = (res.cashflowEvents ?? []).filter((ev) => ev.kind === 'post_tc_grant');
      expect(grants.length).toBe(1);
      expect(grants[0]!.delta).toEqual(expected);
    }

    // 格鲁吉亚首城完工单次赠 1808 骡车（0 秒时不含）
    const geoOpening = resolveOpeningState({
      config: { version: 1, preset: 'standard', overrides: { townCenterCount: 0, scouts: 0, wood: 400, stone: 200, food: 300 } },
      civ: 'Georgians',
      effectiveMapId: null,
      core,
      eco: E,
    });
    expect(geoOpening.startingBuildings).not.toContain(1808);
    expect(geoOpening.deferredOnFirstTc.bonusBuildings).toEqual([1808]);
    const geoRes = simulateBuild(
      makeFirstTcBo(3, false),
      'Georgians',
      E,
      UPS,
      { walkTiles: 4, autoHouses: true },
      { opening: geoOpening, recordCashflow: true },
    );
    const geoMules = geoRes.buildingsDone.filter((b) => b.building === 1808);
    expect(geoMules.length).toBe(1);
    expect(geoMules[0]!.at).toBeGreaterThan(0);
  });

  it('56 文明无城全资源 BFS 判定矩阵：Generic/格鲁吉亚/亚美尼亚/日本/穆伊斯卡/马普切/马里', () => {
    const check = (civ: string, stock: { food: number; wood: number; gold: number; stone: number }) => {
      const opening = resolveOpeningState({
        config: { version: 1, preset: 'standard', overrides: { townCenterCount: 0, scouts: 0, villagers: 3, ...stock } },
        civ,
        effectiveMapId: null,
        core,
        eco: E,
      });
      return evaluateZeroTcOpening(opening, civ, E, trees);
    };

    const g1 = check('Generic', { food: 0, wood: 100, gold: 0, stone: 100 });
    expect(g1.kind).toBe('build_dropoff_then_tc');
    if (g1.kind === 'build_dropoff_then_tc') expect(g1.campSequence.map((s) => s.buildingId)).toEqual([562]);

    const g2 = check('Generic', { food: 0, wood: 100, gold: 0, stone: 0 });
    expect(g2.kind).toBe('build_dropoff_then_tc');
    if (g2.kind === 'build_dropoff_then_tc') expect(g2.campSequence.map((s) => s.buildingId)).toEqual([562, 584]);

    const g3 = check('Generic', { food: 0, wood: 99, gold: 0, stone: 100 });
    expect(g3.kind).toBe('no_legal_action');

    const geoNoFood = check('Georgians', { food: 0, wood: 100, gold: 0, stone: 100 });
    expect(geoNoFood.kind).toBe('no_legal_action');
    if (geoNoFood.kind === 'no_legal_action') expect(geoNoFood.canAdjustFood).toBe(true);

    const geoMillMule = check('Georgians', { food: 0, wood: 180, gold: 0, stone: 100 });
    expect(geoMillMule.kind).toBe('build_dropoff_then_tc');
    if (geoMillMule.kind === 'build_dropoff_then_tc') expect(geoMillMule.campSequence.map((s) => s.buildingId)).toEqual([68, 1808]);

    const geoDirectMule = check('Georgians', { food: 20, wood: 80, gold: 0, stone: 0 });
    expect(geoDirectMule.kind).toBe('build_dropoff_then_tc');
    if (geoDirectMule.kind === 'build_dropoff_then_tc') expect(geoDirectMule.campSequence.map((s) => s.buildingId)).toEqual([1808]);

    const armMule = check('Armenians', { food: 15, wood: 60, gold: 0, stone: 0 });
    expect(armMule.kind).toBe('build_dropoff_then_tc');
    if (armMule.kind === 'build_dropoff_then_tc') expect(armMule.campSequence.map((s) => s.buildingId)).toEqual([1808]);

    const jpn = check('Japanese', { food: 0, wood: 50, gold: 0, stone: 0 });
    expect(jpn.kind).toBe('build_dropoff_then_tc');
    if (jpn.kind === 'build_dropoff_then_tc') expect(jpn.campSequence.map((s) => s.buildingId)).toEqual([562, 584]);

    const muisca = check('Muisca', { food: 0, wood: 84, gold: 0, stone: 0 });
    expect(muisca.kind).toBe('build_dropoff_then_tc');
    if (muisca.kind === 'build_dropoff_then_tc') expect(muisca.campSequence.map((s) => s.buildingId)).toEqual([2556]);

    const mapuche = check('Mapuche', { food: 0, wood: 100, gold: 0, stone: 100 });
    expect(mapuche.kind).toBe('no_legal_action');

    const mali = check('Malians', { food: 0, wood: 85, gold: 0, stone: 0 });
    expect(mali.kind).toBe('build_dropoff_then_tc');
    if (mali.kind === 'build_dropoff_then_tc') expect(mali.campSequence.map((s) => s.buildingId)).toEqual([562, 584]);
  });

  it('切文明保留手动覆盖（含 0 与恰好等于新文明基线的值）且 NomadModelProvider 默认 null 可注册', () => {
    // 玩家在法兰克把食物手改成 0，再切到中国（中国标准基线本身食物也是 0），覆盖键 food 仍保留
    const cfg: InitialSetupConfig = { version: 1, preset: 'standard', overrides: { food: 0, wood: 350 } };
    const cn = resolveOpeningState({ config: cfg, civ: 'Chinese', effectiveMapId: null, core, eco: E });
    expect(cn.isCustomized).toBe(true);
    expect(cn.overriddenFields).toEqual(['food', 'wood']);
    expect(cn.stock.food).toBe(0);
    expect(cn.stock.wood).toBe(350);
    expect(cn.displayTitleZh).toBe('自定义开局 · 基于标准开局');

    // NomadModelProvider 默认已注册真实游牧 1v1 提供者；注销后退回受限，重新注册可定制，最后清理还原
    const defaultProvider = getNomadModelProvider();
    expect(defaultProvider).not.toBeNull();
    try {
      const opened = resolveOpeningState({
        config: { version: 1, preset: 'nomad', overrides: {} },
        civ: 'Franks',
        effectiveMapId: 'nomad',
        core,
        eco: E,
      });
      expect(opened.playability).toEqual({ kind: 'playable', mode: 'nomad_first_vil_trial' });

      registerNomadModelProvider(null);
      expect(getNomadModelProvider()).toBeNull();
      const disabled = resolveOpeningState({
        config: { version: 1, preset: 'nomad', overrides: {} },
        civ: 'Franks',
        effectiveMapId: 'nomad',
        core,
        eco: E,
      });
      expect(disabled.playability.kind).toBe('restricted_nomad');

      registerNomadModelProvider({
        version: 1,
        resolveNomadTrial: () => ({ supported: true, walkToTcMaxTiles: 18, supplyVerified: true, supplyBasisZh: 'test', arrivalEvents: [] }),
      });
      const custom = resolveOpeningState({
        config: { version: 1, preset: 'nomad', overrides: {} },
        civ: 'Franks',
        effectiveMapId: 'nomad',
        core,
        eco: E,
      });
      expect(custom.playability).toEqual({ kind: 'playable', mode: 'nomad_first_vil_trial' });
    } finally {
      registerNomadModelProvider(defaultProvider);
    }
    expect(getNomadModelProvider()).toBe(defaultProvider);
  });
});
