// 19 个专项文明的开局模拟核心力学、反事实对照与归属不变量（原 44 份 *197*.test.ts 按业务域归并）。
import { describe, expect, it } from 'vitest';
import eco from '../../data/game/eco.json';
import rawTrees from '../../data/game/trees.json';
import units from '../../data/game/units.json';
import { civs } from '../../src/data';
import { buildOrders } from '../../src/data/buildOrders';
import { CORE } from '../../src/data/core';
import { loadMapModel, resetMapModelsLoaderForTest } from '../../src/data/mapModelsLoader';
import type { BuildOrder } from '../../src/domain/buildOrder';
import { simulateBuild, simSupport, type EcoData, type UpgradeData } from '../../src/domain/buildSim';
import { foragerWoodIncome, lumberFoodIncome, varangianGoldIncome } from '../../src/domain/buildSimCivRules';
import { baseMods } from '../../src/domain/buildSimEffects';
import { calibratedFarmRate } from '../../src/domain/buildSimPhysics';
import { feudalTransitionBudget } from '../../src/domain/customBuildPlanner/planAdvanced';
import { solveCustomBuildPlan } from '../../src/domain/customBuildPlanner/solver';
import type { Trees } from '../../src/domain/types';
import { armenianContext, ARMENIAN_RESEARCH_IDS } from '../../src/domain/armenianEconomy';
import { bengaliRewardFamily, bengaliRewardsForReachedAge } from '../../src/domain/bengaliEconomy';
import { bonusUsage } from '../../src/domain/bonusUsage';
import { civBonuses } from '../../src/domain/civBonus';
import { chineseContext } from '../../src/domain/chineseEconomy';
import { georgianContext } from '../../src/domain/georgianEconomy';
import { gurjaraContext } from '../../src/domain/gurjaraEconomy';
import { jurchenContext } from '../../src/domain/jurchenEconomy';
import { khmerContext, khmerFarmRate } from '../../src/domain/khmerEconomy';
import { mapucheContext, mapucheForagerFood } from '../../src/domain/mapucheEconomy';
import { litTreeIds } from '../../src/domain/availabilityAge';
import { simScope } from '../../src/domain/buildSimCoverage';
import { isMuleCartCiv, isSettlementCiv } from '../../src/domain/buildSimFarmRings';
import { civMechanism } from '../../src/domain/buildSimMechanisms';
import { MILLS } from '../../src/domain/civEcoSourceHelpers';
import { TC_BY_AGE } from '../../src/domain/gameIds';
import { polishContext, polishResearchSites, polishStoneGold } from '../../src/domain/polishEconomy';
import { romanContext, romanFarmRate, romanBuilderMultiplier } from '../../src/domain/romanEconomy';
import { slavicContext, slavicFarmRate } from '../../src/domain/slavicEconomy';
import { weiRewardFamily, weiRewardsForCompletedResearch } from '../../src/domain/weiEconomy';

const E = eco as unknown as EcoData;
const ups = Object.fromEntries((units as { id: number; up?: unknown }[]).filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;
const boById = (id: string) => buildOrders.find((b) => b.id === id)!;
const sim = (bo: BuildOrder, civ: string, e: EcoData = E, p = {}) => simulateBuild(bo, civ, e, ups, p);
const withoutTechs = (civ: string, techs: readonly number[]): EcoData => ({
  ...E,
  civEco: { ...E.civEco, [civ]: E.civEco[civ]!.filter((r) => !techs.includes((r as { tech?: number }).tech ?? NaN)) },
});

const CIVS_19 = [
  'Armenians', 'Bengalis', 'Chinese', 'Georgians', 'Gurjaras', 'Jurchens', 'Khmer',
  'Malians', 'Mapuche', 'Mayans', 'Poles', 'Portuguese', 'Romans', 'Shu',
  'Sicilians', 'Slavs', 'Tatars', 'Varangians', 'Wei',
] as const;

const probe = (id: string, targetAge: 2 | 3 | 4, targetVils: number, steps: BuildOrder['steps']): BuildOrder => ({
  id, name: { zh: id, en: id }, style: 'other', civs: [], map: 'test', difficulty: 'beginner',
  target: { age: targetAge, vils: targetVils }, summary: 'probe', sources: [], license: 'test', review: { status: 'draft' }, steps,
});

describe('19 个文明开局模拟支持矩阵与归属', () => {
  it.each(CIVS_19)('%s 全部 8 套开局受支持、零超时且到达目标时代', (civ) => {
    expect(simSupport(E, civ, buildOrders)).toEqual({ supported: true, reasons: [] });
    for (const bo of buildOrders) {
      const r = sim(bo, civ);
      expect(r.anomalies.filter((a) => a.type === 'timeout'), `${civ} x ${bo.id}`).toEqual([]);
      expect(r.ageUps.length, `${civ} x ${bo.id}`).toBe(bo.target.age - 1);
    }
  });

  it('关键文明的 bonusUsage 来源与归属边界', () => {
    const all = civs.flatMap((c) => civBonuses(c));
    const bon = (id: string) => all.find((b) => b.id === id)!;
    expect(bonusUsage(bon('Tatars-0')).find((l) => l.tool === 'sim')?.on).toBe(true);
    expect(bonusUsage(bon('Tatars-2')).some((l) => l.tool === 'sim' && l.on)).toBe(false);
    expect(bonusUsage(bon('Sicilians-4')).filter((l) => l.on).map((l) => l.tool)).toEqual(['sim', 'construction']);
    expect(bonusUsage(bon('Sicilians-1')).some((l) => l.tool === 'sim' && l.on)).toBe(false);
    for (const id of ['Armenians-1', 'Bengalis-0', 'Britons-0', 'Chinese-0', 'Chinese-1', 'Chinese-2', 'Franks-0', 'Incas-0', 'Khmer-0', 'Khmer-1', 'Mongols-0', 'Slavs-0', 'Wei-0']) {
      expect(bonusUsage(bon(id)).some((l) => l.tool === 'sim' && l.on), id).toBe(true);
    }
    expect(bonusUsage(bon('Lithuanians-0'))).toEqual([]);
    expect(bonusUsage(bon('Goths-4')).map((l) => [l.tool, l.on])).toEqual([['formations', true], ['sim', false]]);
  });
});

describe('19 个文明物理力学与反事实对照', () => {
  it('Armenians：骡车折扣 958（60W/15F vs 80W/20F）、双刃斧 202 须等骡车完工且生效增强，不修改原计划', () => {
    expect(armenianContext(E).reasons).toEqual([]);
    const arch = boById('archers-19');
    const before = JSON.stringify(arch);
    const full = sim(arch, 'Armenians');
    const noDisc = sim(arch, 'Armenians', withoutTechs('Armenians', [958]));
    const noRes = sim(arch, 'Armenians', withoutTechs('Armenians', [...ARMENIAN_RESEARCH_IDS]));
    expect(JSON.stringify(arch)).toBe(before);
    expect(full.steps.at(-1)!.stock.wood).toBeGreaterThan(noDisc.steps.at(-1)!.stock.wood);
    expect(full.steps.at(-1)!.stock.wood).toBeGreaterThan(noRes.steps.at(-1)!.stock.wood);
  });

  it('Bengalis：升级时代按已完成 TC 赠 2 村（3 条标准升时代上下文），非法 TC/时代与已完成不重复触发', () => {
    const fam = bengaliRewardFamily(E.civEco.Bengalis!);
    expect(fam).not.toBeNull();
    expect(fam).toHaveLength(3);
    expect(bengaliRewardsForReachedAge(null, 2, 1, new Set())).toEqual([]);
    const r2 = bengaliRewardsForReachedAge(fam, 2, 1, new Set());
    expect(r2.reduce((s, x) => s + x.count, 0)).toBe(2);
    expect(bengaliRewardsForReachedAge(fam, 2, 2, new Set()).reduce((s, x) => s + x.count, 0)).toBe(4);
    expect(bengaliRewardsForReachedAge(fam, 2, 1, new Set(r2.map((x) => x.tech)))).toEqual([]);
    expect(bengaliRewardsForReachedAge(fam, 2, -1, new Set())).toEqual([]);
    const archers = boById('archers-19');
    expect(sim(archers, 'Bengalis').steps.at(-1)!.stock.food).toBeGreaterThan(sim(archers, 'Bengalis', withoutTechs('Bengalis', [847, 848, 849])).steps.at(-1)!.stock.food);
  });

  it('Chinese：6 村 -200F/-50W、TC 人口 +15、科技折扣仅作用于普通研究而不改升时代价', () => {
    expect(chineseContext(E).reasons).toEqual([]);
    const bo = boById('maa-archers-18');
    const cn = sim(bo, 'Chinese');
    expect(cn.steps[0]!.stock).toMatchObject({ food: 0, wood: 150 });
    expect(cn.steps[0]!.pop).toMatchObject({ used: 7, cap: 15 });
    const noDisc = sim(bo, 'Chinese', withoutTechs('Chinese', [304, 350, 351, 352]));
    expect(cn.steps.at(-1)!.stock.food + cn.steps.at(-1)!.stock.gold).toBeGreaterThan(noDisc.steps.at(-1)!.stock.food + noDisc.steps.at(-1)!.stock.gold);
  });

  it('Georgians：免费起始骡车 925 在 t=0 可研究双刃斧并计为 1 座时代建筑，移除 925 恢复付费前置', () => {
    expect(georgianContext(E).reasons).toEqual([]);
    const p = probe('geo-probe', 2, 3, [
      { vils: 3, actions: [{ type: 'gather', task: 'sheep', count: 3 }, { type: 'build', building: 68 }] },
      { vils: 3, phase: 'feudal-click', actions: [{ type: 'ageUp', age: 2 }] },
      { vils: 3, actions: [{ type: 'research', tech: 202 }] },
    ]);
    const withCart = sim(p, 'Georgians', E, { autoHouses: false });
    expect([withCart.ageUps.length, withCart.anomalies.filter((a) => a.type === 'timeout').length]).toEqual([1, 0]);
    expect(sim(p, 'Georgians', withoutTechs('Georgians', [925]), { autoHouses: false }).ageUps.length).toBe(0);
  });

  it('Gurjaras & Jurchens：来源边界、空磨坊不白产粮、993 不改变单村速率、995 折扣生效', () => {
    expect(gurjaraContext(E).reasons).toEqual([]);
    expect(jurchenContext(E).reasons).toEqual([]);
    const fcb = boById('fast-castle-boom');
    expect(sim(fcb, 'Gurjaras').steps[0]!.stock).toEqual(sim(fcb, 'Generic').steps[0]!.stock);
    const masonryEco = (e: EcoData): EcoData => {
      const c = structuredClone(e);
      c.ageReq = undefined;
      for (const tid of [101, 102]) c.techs[tid] = { ...c.techs[tid]!, cost: {}, researchTime: 1 };
      c.civEco.Jurchens!.push({ source: 'bonus', tech: -99, name: 'seed', age: 1, requires: [], effects: [
        { kind: 'res', res: 0, op: 'add', v: 400 }, { kind: 'res', res: 1, op: 'add', v: 400 },
      ] } as never);
      return c;
    };
    const masonryProbe = probe('jur-masonry', 3, 3, [
      { vils: 3, actions: [{ type: 'gather', task: 'wood', count: 3 }, { type: 'ageUp', age: 2 }] },
      { vils: 3, phase: 'feudal', actions: [{ type: 'ageUp', age: 3 }] },
      { vils: 3, phase: 'castle', actions: [{ type: 'build', building: 209 }, { type: 'research', tech: 50 }] },
      { vils: 3, actions: [] },
    ]);
    const jFull = sim(masonryProbe, 'Jurchens', masonryEco(E), { autoHouses: false });
    const jNo995 = sim(masonryProbe, 'Jurchens', masonryEco(withoutTechs('Jurchens', [995])), { autoHouses: false });
    expect(jFull.steps.at(-1)!.stock.wood - jNo995.steps.at(-1)!.stock.wood).toBeGreaterThanOrEqual(100);
  });

  it('Khmer：免建筑前置 638、免往返农田 654 严格快于 Generic 且反事实移除 654 拖慢农田瓶颈开局', () => {
    const kCtx = khmerContext(E);
    expect(kCtx.reasons).toEqual([]);
    const farmWork = E.villager.tasks.farm!.workRate;
    expect(khmerFarmRate(kCtx, farmWork)).toBeGreaterThan(calibratedFarmRate({ workRate: farmWork, nearTiles: 2, carry: 10, speed: 0.8 }));
    const noBldg = probe('khm-nobldg', 2, 3, [
      { vils: 3, actions: [{ type: 'gather', task: 'sheep', count: 3 }] },
      { vils: 3, phase: 'feudal-click', actions: [{ type: 'ageUp', age: 2 }] },
    ]);
    expect(sim(noBldg, 'Khmer', E, { autoHouses: false }).ageUps.length).toBe(1);
    expect(sim(noBldg, 'Khmer', withoutTechs('Khmer', [638]), { autoHouses: false }).ageUps.length).toBe(0);
    const farmBottle = probe('khm-farm', 2, 3, [
      { vils: 3, actions: [{ type: 'gather', task: 'farm', count: 3 }] },
      { vils: 3, phase: 'feudal-click', actions: [{ type: 'ageUp', age: 2 }] },
    ]);
    expect(sim(farmBottle, 'Khmer', E, { autoHouses: false, walkTiles: 4 }).ageUps[0]!.reachAt)
      .toBeLessThan(sim(farmBottle, 'Khmer', withoutTechs('Khmer', [654]), { autoHouses: false, walkTiles: 4 }).ageUps[0]!.reachAt);
    expect(sim(boById('fast-castle-boom'), 'Khmer', withoutTechs('Khmer', [654])).model.assumptions.join(' ')).not.toContain('免回仓');
  });

  it('Malians / Mapuche / Mayans：建筑木折扣、采果与玛雅三时代弓手折扣及 4 村起点', () => {
    const fcb = boById('fast-castle-boom');
    expect(sim(fcb, 'Malians').steps.at(-1)!.stock.wood).toBeGreaterThan(sim(fcb, 'Malians', withoutTechs('Malians', [595])).steps.at(-1)!.stock.wood);
    expect(mapucheContext(E).reasons).toEqual([]);
    expect(mapucheForagerFood({ ...baseMods(), foragerFood: 0.25 }, 'berries', 10)).toBeCloseTo(2.5, 6);
    expect(sim(fcb, 'Mapuche').steps.at(-1)!.stock.food).not.toBe(sim(fcb, 'Mapuche', withoutTechs('Mapuche', [1381])).steps.at(-1)!.stock.food);
    expect(sim(boById('archers-19'), 'Mayans').steps[0]!.pop.used).toBe(5);
    const mayEco = (e: EcoData): EcoData => {
      const c = structuredClone(e);
      c.ageReq = undefined;
      for (const tid of [101, 102]) c.techs[tid] = { ...c.techs[tid]!, cost: {}, researchTime: 1 };
      c.civEco.Mayans!.push({ source: 'bonus', tech: -99, name: 'seed', age: 1, requires: [], effects: [
        { kind: 'res', res: 1, op: 'add', v: 400 }, { kind: 'res', res: 3, op: 'add', v: 400 },
      ] } as never);
      return c;
    };
    const castleArch = probe('may-castle-arch', 3, 4, [
      { vils: 4, actions: [{ type: 'gather', task: 'wood', count: 4 }, { type: 'ageUp', age: 2 }] },
      { vils: 4, phase: 'feudal', actions: [{ type: 'build', building: 87 }, { type: 'ageUp', age: 3 }] },
      { vils: 4, phase: 'castle', actions: [{ type: 'train', unit: 4, count: 4 }] },
      { vils: 4, actions: [] },
    ]);
    expect(sim(castleArch, 'Mayans', mayEco(E)).steps.at(-1)!.stock.gold).toBeGreaterThan(
      sim(castleArch, 'Mayans', mayEco(withoutTechs('Mayans', [53]))).steps.at(-1)!.stock.gold,
    );
  });

  it('Poles / Portuguese / Romans / Slavs：福尔瓦克采石兼产金、采果兼产木、罗马 +5% 与斯拉夫校准农田', () => {
    const pCtx = polishContext(E);
    expect(pCtx.reasons).toEqual([]);
    expect(polishStoneGold(pCtx, 'stone', 10)).toBeGreaterThan(0);
    expect(foragerWoodIncome({ ...baseMods(), foragerWood: 0.33 }, 'berries', 10)).toBeCloseTo(3.3, 6);
    const arch = boById('archers-19');
    const fcb = boById('fast-castle-boom');
    expect(sim(arch, 'Portuguese').steps.at(-1)!.stock.gold).toBeGreaterThan(sim(arch, 'Portuguese', withoutTechs('Portuguese', [559])).steps.at(-1)!.stock.gold);
    expect(sim(fcb, 'Portuguese').steps.at(-1)!.stock.wood).toBeGreaterThan(sim(fcb, 'Portuguese', withoutTechs('Portuguese', [453])).steps.at(-1)!.stock.wood);

    const rCtx = romanContext(E);
    expect(rCtx.reasons).toEqual([]);
    expect(romanBuilderMultiplier(rCtx)).toBeCloseTo(1.05, 6);
    const farmWork = E.villager.tasks.farm!.workRate;
    expect(romanFarmRate(rCtx, farmWork)).toBeGreaterThan(calibratedFarmRate({ workRate: farmWork, nearTiles: 2, carry: 10, speed: 0.8 }));
    expect(sim(fcb, 'Romans').ageUps[1]!.reachAt).toBeLessThan(sim(fcb, 'Romans', withoutTechs('Romans', [887])).ageUps[1]!.reachAt);

    const sCtx = slavicContext(E);
    expect(sCtx.reasons).toEqual([]);
    expect(slavicFarmRate(sCtx, farmWork)).toBeGreaterThan(calibratedFarmRate({ workRate: farmWork, nearTiles: 2, carry: 10, speed: 0.8 }));
    expect(slavicFarmRate(sCtx, farmWork)).toBeGreaterThan(calibratedFarmRate({ workRate: farmWork, nearTiles: 0, carry: 10, speed: 0.8 }));
  });

  it('Shu / Sicilians / Tatars / Varangians / Wei：兼产公式、西西里施工、鞑靼 704、瓦兰吉 1475 与魏 16 科技赠村', () => {
    expect(lumberFoodIncome({ ...baseMods(), lumberFood: 0.09 }, 'wood', 10)).toBeCloseTo(0.9, 6);
    const arch = boById('archers-19');
    expect(sim(arch, 'Shu').steps.at(-1)!.stock.food).toBeGreaterThan(sim(arch, 'Shu', withoutTechs('Shu', [1071])).steps.at(-1)!.stock.food);

    const fcb = boById('fast-castle-boom');
    const sic = sim(fcb, 'Sicilians');
    const sicNo770 = sim(fcb, 'Sicilians', withoutTechs('Sicilians', [770]));
    expect(sic.steps[0]!.stock.stone).toBe(300);
    const lastTcDone = (tl: ReturnType<typeof sim>) => tl.buildingsDone.filter((b) => b.building === 109).at(-1)!.at;
    expect(lastTcDone(sic)).toBeLessThan(lastTcDone(sicNo770));

    const row704 = E.civEco.Tatars!.find((r) => (r as { tech?: number }).tech === 704)!;
    const p216 = row704.effects.find((x) => x.res === 216)!.v!;
    const wSheep = row704.effects.find((x) => x.target === 'task:sheep')!.v!;
    expect(p216 * wSheep).toBeCloseTo(1.00009, 5);
    const boostedTatars = structuredClone(E);
    boostedTatars.civEco.Tatars!.find((r) => (r as { tech?: number }).tech === 704)!.effects.find((x) => x.res === 216)!.v = p216 * 2;
    expect(sim(fcb, 'Tatars', boostedTatars).ageUps[0]!.reachAt).toBeLessThan(sim(fcb, 'Tatars').ageUps[0]!.reachAt);

    expect(varangianGoldIncome({ ...baseMods(), varangianGold: 0.1 }, 'sheep', 10)).toBeCloseTo(1, 6);
    const hybrid = boById('hybrid-fish-18');
    expect(sim(hybrid, 'Varangians').steps.at(-1)!.stock.gold).toBeGreaterThan(sim(hybrid, 'Varangians', withoutTechs('Varangians', [1475])).steps.at(-1)!.stock.gold);

    const weiFam = weiRewardFamily(E.civEco.Wei!);
    expect(weiFam).not.toBeNull();
    expect(weiFam!).toHaveLength(16);
    const r202 = weiRewardsForCompletedResearch(weiFam, new Set([202]), 2, 1, new Set());
    expect(r202).toHaveLength(1);
    expect(weiRewardsForCompletedResearch(weiFam, new Set([202]), 2, 1, new Set(r202.map((x) => x.tech)))).toEqual([]);
    expect(weiRewardsForCompletedResearch(weiFam, new Set([202]), 2, 0, new Set())).toEqual([]);
    expect(sim(arch, 'Wei').steps.at(-1)!.stock.food).toBeGreaterThan(sim(arch, 'Wei', withoutTechs('Wei', weiFam!.map((x) => x.tech))).steps.at(-1)!.stock.food);
  });
});

describe('沙盘单位升级费时、自由推演过渡预算与非 TC 研究速率（issue 2787）', () => {
  const trees = rawTrees as unknown as Trees;
  const ctx = { core: CORE, trees, eco: E, upgrades: ups };
  const r1 = (n: number) => Math.round(n * 10) / 10;
  const durOf = (tl: ReturnType<typeof sim>, kind: 'research' | 'upgrade' | 'ageUp', entityId: number) => {
    const a = tl.observationTrace!.stepActions.find((x) => x.kind === kind && x.entityId === entityId);
    expect(a, `${kind}:${entityId}`).toBeDefined();
    expect(a!.doneAt, `${kind}:${entityId} doneAt`).not.toBeNull();
    expect(a!.startedAt, `${kind}:${entityId} startedAt`).not.toBeNull();
    return { dur: r1(a!.doneAt! - a!.startedAt!), cost: a!.cost, seqs: a!.cashflowSeqs };
  };
  const richEco = (fastAges: boolean): EcoData => {
    const c = structuredClone(E);
    c.ageReq = undefined;
    if (fastAges) for (const tid of [101, 102, 103]) c.techs[tid] = { ...c.techs[tid]!, cost: {}, researchTime: 1 };
    for (const civ of Object.keys(c.civEco)) {
      c.civEco[civ]!.push({ source: 'bonus', tech: -999, name: 'seed', age: 1, requires: [], effects: [
        { kind: 'res', res: 0, op: 'add', v: 3000 }, { kind: 'res', res: 1, op: 'add', v: 3000 }, { kind: 'res', res: 3, op: 'add', v: 3000 },
      ] } as never);
    }
    return c;
  };
  const runResearch = (civ: string, age: 1 | 2 | 3 | 4, action: BuildOrder['steps'][number]['actions'][number], prereqBldg: number | null, team: boolean, fastAges = true) => {
    const steps: BuildOrder['steps'] = [{ vils: 3, actions: [{ type: 'gather', task: 'wood', count: 3 }, ...(prereqBldg ? [{ type: 'build' as const, building: prereqBldg }] : [])] }];
    if (age >= 2) steps.push({ vils: 3, actions: [{ type: 'ageUp', age: 2 }] });
    if (age >= 3) steps.push({ vils: 3, phase: 'feudal', actions: [{ type: 'ageUp', age: 3 }] });
    if (age >= 4) steps.push({ vils: 3, phase: 'castle', actions: [{ type: 'ageUp', age: 4 }] });
    steps.push({ vils: 3, ...(age === 2 ? { phase: 'feudal' as const } : age === 3 ? { phase: 'castle' as const } : age === 4 ? { phase: 'imperial' as const } : {}), actions: [action] });
    steps.push({ vils: 3, actions: [] });
    return sim(probe(`rate-${civ}-${age}-${action.type}`, age === 1 ? 2 : age, 3, steps), civ, richEco(fastAges), { autoHouses: false, team });
  };

  it('AC1：6 国预置升级费时、自由推演过渡预算、保加利亚双场景点城时间与图皮非法目标', () => {
    const maa = boById('maa-archers-18');
    const presetExpect = [
      ['Bulgarians', 0, 0, 0], ['Danes', 100, 14, 39.9], ['Tupi', 50, 40, 39.9], ['Dravidians', 50, 20, 39.9], ['Chinese', 95, 38, 39.9],
    ] as const;
    for (const [civ, food, gold, dur] of presetExpect) {
      const up = durOf(sim(maa, civ), 'upgrade', 75);
      expect([up.cost.food, up.cost.gold, up.dur], civ).toEqual([food, gold, dur]);
      if (civ === 'Bulgarians') expect(up.seqs).toEqual([]);
    }
    const bgtExpect = [
      ['Bulgarians', 75, 3, 150, 60, 63, 4, 3],
      ['Bulgarians', 75, 6, 300, 120, 126, 7, 3],
      ['Danes', 75, 3, 250, 74, 103, 5, 3],
      ['Tupi', 2588, 3, 195, 135, 142, 7, 4],
      ['Dravidians', 75, 3, 200, 80, 103, 5, 3],
      ['Chinese', 75, 3, 245, 98, 103, 5, 3],
    ] as const;
    for (const [civ, unitId, count, food, gold, trainTimeTotal, extraFeudalVils, feudalGoldTarget] of bgtExpect) {
      const b = feudalTransitionBudget({ unitId, buildingId: 12, buildingCount: 1, count }, E, civ);
      expect(b, `${civ}:${unitId}:${count}`).toMatchObject({ food, gold, trainTimeTotal, extraFeudalVils, feudalGoldTarget });
    }
    const solveFt = (civ: string, unitId: number, bldg: number, techs?: { loom: 'dark'; ecoTechs: number[] }) =>
      solveCustomBuildPlan(ctx, {
        civ, targetAge: 3, milestoneBuildings: [{ buildingId: bldg, count: 2 }],
        feudalTransition: { unitId, buildingId: 12, buildingCount: 1, count: 3 },
        ...(techs ? { techs } : {}),
      });
    // 保加利亚省略 techs 求解器调用点城 980.2s（修复前 1055.2s，-75.0s）；默认 URL 含 loom+202 为 1005.2s（修复前 1036.5s，-31.3s）
    const bulgNoTech = solveFt('Bulgarians', 75, 101);
    const bulgDefaultUrl = solveFt('Bulgarians', 75, 101, { loom: 'dark', ecoTechs: [202] });
    expect([bulgNoTech.status, bulgNoTech.milestones?.castleClick?.at]).toEqual(['feasible', 980.2]);
    expect([bulgDefaultUrl.status, bulgDefaultUrl.milestones?.castleClick?.at]).toEqual(['feasible', 1005.2]);
    for (const tl of [bulgNoTech.timeline!, bulgDefaultUrl.timeline!]) {
      const up = durOf(tl, 'upgrade', 75);
      expect([up.cost.food, up.cost.gold, up.dur, up.seqs]).toEqual([0, 0, 0, []]);
      let badNum = false;
      JSON.stringify(tl, (_k, v: unknown) => {
        if (typeof v === 'number' && !Number.isFinite(v)) badNum = true;
        return v;
      });
      expect(badNum).toBe(false);
    }
    const danes = solveFt('Danes', 75, 101);
    expect([danes.status, danes.milestones?.castleClick?.at]).toEqual(['feasible', 985.9]);
    expect(durOf(danes.timeline!, 'upgrade', 75)).toMatchObject({ cost: { food: 100, gold: 14 }, dur: 39.9 });
    const tupi = solveFt('Tupi', 2588, 87);
    expect([tupi.status, tupi.milestones?.castleClick?.at]).toEqual(['feasible', 1005.7]);
    expect(durOf(tupi.timeline!, 'upgrade', 2588)).toMatchObject({ cost: { food: 45, gold: 60 }, dur: 39.9 });
    expect(solveFt('Tupi', 75, 87).status).toBe('invalid_goal');
    const drav = solveFt('Dravidians', 75, 101);
    expect([drav.status, drav.milestones?.castleClick?.at]).toEqual(['feasible', 1030.4]);
    expect(durOf(drav.timeline!, 'upgrade', 75)).toMatchObject({ cost: { food: 50, gold: 20 }, dur: 39.9 });
    const cn = solveFt('Chinese', 75, 101);
    const cnTl = cn.timeline ?? (cn.bestAttempt as { timeline?: ReturnType<typeof sim> } | null)?.timeline;
    expect(cnTl).toBeDefined();
    expect(durOf(cnTl!, 'upgrade', 75)).toMatchObject({ cost: { food: 95, gold: 38 }, dur: 39.9 });
  });

  it('AC2：波斯码头时代映射、7 国团队研究速率、葡萄牙 res 86 排除升时代及反例零误伤', () => {
    expect(durOf(runResearch('Persians', 3, { type: 'research', tech: 65 }, 45, false), 'research', 65).dur).toBe(26);
    expect(durOf(runResearch('Persians', 4, { type: 'research', tech: 65 }, 45, false), 'research', 65).dur).toBe(24.9);
    expect(durOf(runResearch('Generic', 3, { type: 'research', tech: 65 }, 45, false), 'research', 65).dur).toBe(29.9);
    const teamCases: readonly [string, 1 | 2 | 3 | 4, BuildOrder['steps'][number]['actions'][number], 'research' | 'upgrade', number, number | null, number][] = [
      ['Bulgarians', 2, { type: 'research', tech: 199 }, 'research', 199, 103, 16.6],
      ['Malians', 4, { type: 'research', tech: 47 }, 'research', 47, 209, 55.5],
      ['Bohemians', 4, { type: 'research', tech: 15 }, 'research', 15, 84, 27.7],
      ['Goths', 2, { type: 'upgrade', unit: 75 }, 'upgrade', 75, 12, 33.3],
      ['Britons', 3, { type: 'research', tech: 437 }, 'research', 437, 87, 40.9],
      ['Huns', 2, { type: 'research', tech: 435 }, 'research', 435, 101, 41.6],
      ['Lithuanians', 3, { type: 'research', tech: 231 }, 'research', 231, 104, 49.9],
      ['Portuguese', 1, { type: 'research', tech: 22 }, 'research', 22, null, 20],
      ['Portuguese', 2, { type: 'research', tech: 213 }, 'research', 213, null, 60],
      ['Portuguese', 2, { type: 'research', tech: 202 }, 'research', 202, 562, 19.9],
      ['Portuguese', 2, { type: 'research', tech: 199 }, 'research', 199, 103, 23.9],
      ['Portuguese', 4, { type: 'research', tech: 47 }, 'research', 47, 209, 79.9],
      ['Portuguese', 2, { type: 'upgrade', unit: 75 }, 'upgrade', 75, 12, 31.9],
      ['Aztecs', 2, { type: 'research', tech: 199 }, 'research', 199, 103, 29.9],
      ['Aztecs', 2, { type: 'upgrade', unit: 75 }, 'upgrade', 75, 12, 39.9],
      ['Turks', 2, { type: 'research', tech: 199 }, 'research', 199, 103, 29.9],
      ['Turks', 2, { type: 'upgrade', unit: 75 }, 'upgrade', 75, 12, 39.9],
    ];
    for (const [civ, age, act, kind, id, bldg, expected] of teamCases) {
      expect(durOf(runResearch(civ, age, act, bldg, true), kind, id).dur, `${civ}:${kind}:${id}`).toBe(expected);
    }
    const ptAge = sim(probe('pt-ages', 4, 3, [
      { vils: 3, actions: [{ type: 'ageUp', age: 2 }] },
      { vils: 3, phase: 'feudal', actions: [{ type: 'ageUp', age: 3 }] },
      { vils: 3, phase: 'castle', actions: [{ type: 'ageUp', age: 4 }] },
      { vils: 3, actions: [] },
    ]), 'Portuguese', richEco(false), { autoHouses: false, team: true });
    expect(ptAge.ageUps.map((x) => r1(x.reachAt - x.clickAt))).toEqual([130, 160, 190]);
    expect(durOf(runResearch('Bulgarians', 2, { type: 'upgrade', unit: 75 }, 12, false), 'upgrade', 75)).toMatchObject({ dur: 0, seqs: [] });
    expect(simSupport(E, 'Portuguese', buildOrders)).toEqual({ supported: true, reasons: [] });
  });
});

describe('波兰研究建筑解析与全文明枚举', () => {
  const trees = rawTrees as unknown as Trees;

  it('polishResearchSites 覆盖 6 类建筑、缺 793/基建回退、非经济科技与原型/未知键', () => {
    for (const id of [12, 13, 14]) expect(polishResearchSites(E, id)).toEqual([1734, 1711, 1720]);
    for (const id of [55, 182, 278, 279]) expect(polishResearchSites(E, id)).toEqual([584, 585, 586, 587]);
    for (const id of [202, 203, 221]) expect(polishResearchSites(E, id)).toEqual([562, 563, 564, 565]);
    for (const id of [8, 22, 101, 102, 103, 213, 249, 280]) expect(polishResearchSites(E, id)).toEqual(TC_BY_AGE);
    for (const id of [15, 17, 23, 48]) expect(polishResearchSites(E, id)).toEqual([84, 116, 137]);
    for (const id of [34, 35, 65, 906]) expect(polishResearchSites(E, id)).toEqual([45, 47, 51, 133]);

    const pCtx = polishContext(E);
    const no793 = { poles: { ...pCtx, admitted: new Map() } };
    const noInfra = { poles: { ...pCtx, infrastructure: null } };
    for (const id of [12, 13, 14]) {
      expect(polishResearchSites(E, id, no793)).toEqual(MILLS);
      expect(polishResearchSites(E, id, noInfra)).toEqual(MILLS);
    }
    expect(polishResearchSites(E, 199)).toEqual([103]);
    for (const bad of [999999, 'constructor', '__proto__', 'toString'] as const) {
      expect(polishResearchSites(E, bad as unknown as number), String(bad)).toEqual([-1]);
    }
  });

  it('56 国 x 199 项科技零不可建回退，波兰 3-TC 复算可行且重犁正常完成', async () => {
    const techIds = Object.keys(E.techs).map(Number);
    expect(techIds).toHaveLength(199);
    let availablePairs = 0;
    let customSitePairs = 0;
    const badFallbacks: string[] = [];
    for (const c of civs) {
      const lit = litTreeIds(trees, c.en, 't');
      const mech = civMechanism(c.en);
      const scope = simScope(E, buildOrders, c.en);
      for (const tid of techIds) {
        if (!lit.has(tid)) continue;
        availablePairs += 1;
        if (!mech.researchSites) continue;
        customSitePairs += 1;
        const sites = mech.researchSites(E, tid, scope);
        const invalid =
          sites.length === 0 ||
          sites.some(
            (s) =>
              s <= 0 ||
              (s === 2556 && !isSettlementCiv(c.en)) ||
              (s === 1808 && !isMuleCartCiv(c.en)) ||
              ([1734, 1711, 1720].includes(s) && c.en !== 'Poles'),
          );
        if (invalid) badFallbacks.push(`${c.en}:${tid}->${JSON.stringify(sites)}`);
      }
    }
    expect(availablePairs).toBeGreaterThan(0);
    expect(customSitePairs).toBeGreaterThan(0);
    expect(badFallbacks).toEqual([]);

    await loadMapModel('arabia', '1v1');
    try {
      const poles = solveCustomBuildPlan(
        { core: CORE, trees, eco: E, upgrades: ups },
        {
          civ: 'Poles',
          targetAge: 3,
          mapContext: { mapId: 'arabia' },
          milestoneBuildings: [{ buildingId: 109, count: 2 }],
          steadyProduction: [{ unitId: 83, buildingId: 109, count: 3 }],
          techs: { loom: 'none', ecoTechs: [13, 14, 202, 203, 213] },
          horizonSec: 1500,
        },
      );
      expect(poles.status).toBe('feasible');
      expect(poles.blockers).toEqual([]);
      expect(poles.timeline!.anomalies.filter((a) => a.type === 'timeout')).toEqual([]);
      const heavyPlow = poles.timeline!.observationTrace!.stepActions.find((a) => a.kind === 'research' && a.entityId === 13);
      expect(heavyPlow?.startedAt).not.toBeNull();
      expect(heavyPlow?.doneAt).not.toBeNull();
    } finally {
      resetMapModelsLoaderForTest();
    }
  });
});
