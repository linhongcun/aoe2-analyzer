/** 文明加成新增工具类别（formations/earlyAge/duel2d/garrison/garrisonHeal/production/supply/ecoPayoff/buildingCost/market/sandboxFree）真实引擎双向反事实对账（issue 2623）。 */
import { beforeAll, describe, expect, it } from 'vitest';
import ecoJson from '../../data/game/eco.json';
import unitsJson from '../../data/game/units.json';
import { civs, loadTrees, type Core } from '../../src/data';
import { buildOrders } from '../../src/data/buildOrders';
import { CORE } from '../../src/data/core';
import { availableUnitAge, EARLY_MILITARY_TECH_AGES, EARLY_UNIT_AGES, militaryTechAge } from '../../src/domain/availabilityAge';
import { bonusUsage } from '../../src/domain/bonusUsage';
import { simulateBuild, type EcoData, type UpgradeData } from '../../src/domain/buildSim';
import { buildingDiscountView } from '../../src/domain/buildingDetailView';
import { allCivBonuses } from '../../src/domain/civBonus';
import { EXTRA_USAGE } from '../../src/domain/bonusUsageCatalog';
import { DAT, resolveCivElevationModifiers } from '../../src/domain/datEffects';
import { calculateEcoPayoff, DEFAULT_PAYOFF } from '../../src/domain/ecoPayoff';
import { estimateImperialFarmReseed, resolveImperialSteadyMaxSplit, solveFormationImperialSteady } from '../../src/domain/formationImperialSteady';
import type { FormationSteadyQueryValues } from '../../src/domain/formationSteadyRoute';
import { calculateGeneralGarrison, getFreeGarrisonTechs } from '../../src/domain/garrison/calculate';
import { planCustomBuild, type CustomBuildPlannerContext } from '../../src/domain/customBuildPlanner';
import { calculateGarrisonHealing, DEFAULT_HEALING_CONFIG } from '../../src/domain/garrisonHealing';
import { calculateMarket, defaultMarketPlan } from '../../src/domain/market';
import { polishContext, polishStoneGold } from '../../src/domain/polishEconomy';
import { calculateProduction, productionBuildings, type ProductionContext } from '../../src/domain/production';
import { churchAuraMultiplier, feitoriaRatesPerMin, gurjaraMillFoodRate } from '../../src/domain/productionCivSupply';
import { DEFAULT_PRODUCTION_SUPPLY } from '../../src/domain/productionSupplyTypes';
import { runSim2d, SIM2D_DEFAULT_SEED, type Sim2dElevationModifiers } from '../../src/domain/sim2d';
import { compileSim2dBuildingSlot } from '../../src/domain/sim2dBuildingAdapter';
import { buildSim2dSpecialBundle } from '../../src/features/duel/logic/sim2dSpecialAdapter';
import { ctx as simCtx } from './helpers';
import { getRes, mustOk } from './helpers/sim2dFixtures';

const E = ecoJson as unknown as EcoData;
const UPS = Object.fromEntries((unitsJson as { id: number; up?: unknown }[]).filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;
const ALL = allCivBonuses(civs);
const byId = (id: string) => ALL.find((b) => b.id === id)!;
const hasTool = (id: string, tool: string, on = true, partial = false) =>
  bonusUsage(byId(id)).some((l) => l.tool === tool && l.on === on && Boolean(l.partial) === partial);

const STEADY_SPLIT: FormationSteadyQueryValues = {
  mode: 'split',
  paceMinutes: 3,
  splitVillagerPop: 100,
  sites: [],
  walk: 3,
  farm: 1,
  closeFarmReseed: true,
  relics: 0,
  atheism: false,
  feitoria: 0,
  churchAura: [],
  millSheep: 0,
  millCows: 0,
  tuntian: false,
  tuntianSoldiers: 0,
  vineyards: false,
  paperMoney: false,
  requiresQueue: false,
};

let core: Core;
let prodCtx: ProductionContext;
let plannerCtx: CustomBuildPlannerContext;
beforeAll(async () => {
  core = CORE;
  const trees = await loadTrees();
  prodCtx = { core, trees };
  plannerCtx = { core, trees, eco: E };
});

describe('issue 2623 新增工具类别真实引擎双向反事实对账', () => {
  it('formations：Goths-4、Chinese-team、Sicilians-1 正向有效差值与 Khitans-0 负例', () => {
    // Goths-4：剔除 tech 406 前后均 ok，人口上限 210 vs 200、最大村民上限 190 vs 180；经典 8 套开局零变化
    const gothsRows = E.civEco.Goths!;
    const savedGoths = gothsRows.slice();
    const gWith = solveFormationImperialSteady({ ctx: prodCtx, civ: 'Goths', refillUnitIds: [74], steady: STEADY_SPLIT, closeFarmReseed: true });
    let gWithout: typeof gWith;
    let maxWith: number;
    let maxWithout: number;
    let simChanged: boolean;
    try {
      maxWith = resolveImperialSteadyMaxSplit('Goths');
      gothsRows.splice(0, gothsRows.length, ...savedGoths.filter((r) => (r as { tech?: number }).tech !== 406));
      gWithout = solveFormationImperialSteady({ ctx: prodCtx, civ: 'Goths', refillUnitIds: [74], steady: STEADY_SPLIT, closeFarmReseed: true });
      maxWithout = resolveImperialSteadyMaxSplit('Goths');
      simChanged = buildOrders.some((bo) =>
        JSON.stringify(simulateBuild(bo, 'Goths', E, UPS, { walkTiles: 4 }).steps.map((s) => [s.doneAt, s.stock])) !==
        JSON.stringify(simulateBuild(bo, 'Goths', { ...E, civEco: { ...E.civEco, Goths: savedGoths } }, UPS, { walkTiles: 4 }).steps.map((s) => [s.doneAt, s.stock])),
      );
    } finally {
      gothsRows.splice(0, gothsRows.length, ...savedGoths);
    }
    expect([gWith.ok, gWithout.ok, gWith.ok && gWith.popCapMilli, gWithout.ok && gWithout.popCapMilli, maxWith, maxWithout, simChanged]).toEqual([
      true, true, 210_000, 200_000, 190, 180, false,
    ]);
    expect([hasTool('Goths-4', 'formations', true), hasTool('Goths-4', 'sim', false)]).toEqual([true, true]);

    // Chinese-team：保留资源 237（folwarkRatio 0.1），仅中和 36/288/69，先验双方 ok 再比 foodPerFarm 与 woodPerMin
    const cnPr = calculateProduction(prodCtx, { civ: 'Chinese', age: 4, techs: [], walk: 4, farm: 1, rows: [{ unit: 83, building: 109, count: '1' }] });
    expect(cnPr.errors).toEqual([]);
    const cnDatTeam = (DAT.civs.Chinese as { team?: { eco?: { res?: number; v?: number }[] } }).team!;
    const savedCnEco = cnDatTeam.eco!.map((e) => ({ ...e }));
    const cnBefore = estimateImperialFarmReseed({ ctx: prodCtx, civ: 'Chinese', productionResult: cnPr, villagers: 50, pvMilli: 1000, popPoolMilli: 200_000, foodTask: 'farm' });
    let cnAfter: typeof cnBefore;
    try {
      cnDatTeam.eco = cnDatTeam.eco!.map((e) => (e.res === 36 || e.res === 288 || e.res === 69 ? { ...e, v: 1 } : { ...e }));
      cnAfter = estimateImperialFarmReseed({ ctx: prodCtx, civ: 'Chinese', productionResult: cnPr, villagers: 50, pvMilli: 1000, popPoolMilli: 200_000, foodTask: 'farm' });
    } finally {
      cnDatTeam.eco = savedCnEco;
    }
    expect([cnBefore.kind, cnAfter.kind]).toEqual(['ok', 'ok']);
    if (cnBefore.kind === 'ok' && cnAfter.kind === 'ok') {
      expect([cnBefore.foodPerFarm, cnAfter.foodPerFarm]).toEqual([412.5, 375]);
      expect(cnBefore.woodPerMin).toBeCloseTo(17.455, 2);
      expect(cnAfter.woodPerMin).toBeCloseTo(19.2, 2);
    }
    expect(hasTool('Chinese-team', 'formations', true)).toBe(true);

    // Sicilians-1：中和 tech 772 的 res 69（2.25），先验双方 ok 再比单田粮 1018.75/550、木耗与补种伐木工 4/8（split 100 村民；pace 模式为 4/7）
    const sicPr = calculateProduction(prodCtx, { civ: 'Sicilians', age: 4, techs: [], walk: 4, farm: 1, rows: [{ unit: 83, building: 109, count: '1' }] });
    expect(sicPr.errors).toEqual([]);
    const sicBonus = DAT.civs.Sicilians!.bonus!;
    const entry772 = sicBonus.find((x) => x.tech === 772)!;
    const saved772Eco = entry772.eco.map((e) => ({ ...e }));
    const sicBefore = estimateImperialFarmReseed({ ctx: prodCtx, civ: 'Sicilians', productionResult: sicPr, villagers: 50, pvMilli: 1000, popPoolMilli: 200_000, foodTask: 'farm' });
    const sicSteadyBefore = solveFormationImperialSteady({ ctx: prodCtx, civ: 'Sicilians', refillUnitIds: [74], steady: STEADY_SPLIT, closeFarmReseed: true });
    let sicAfter: typeof sicBefore;
    let sicSteadyAfter: typeof sicSteadyBefore;
    try {
      entry772.eco = entry772.eco.map((e) => (e.res === 69 ? { ...e, v: 1 } : { ...e }));
      sicAfter = estimateImperialFarmReseed({ ctx: prodCtx, civ: 'Sicilians', productionResult: sicPr, villagers: 50, pvMilli: 1000, popPoolMilli: 200_000, foodTask: 'farm' });
      sicSteadyAfter = solveFormationImperialSteady({ ctx: prodCtx, civ: 'Sicilians', refillUnitIds: [74], steady: STEADY_SPLIT, closeFarmReseed: true });
    } finally {
      entry772.eco = saved772Eco;
    }
    expect([sicBefore.kind, sicAfter.kind, sicSteadyBefore.ok, sicSteadyAfter.ok]).toEqual(['ok', 'ok', true, true]);
    if (sicBefore.kind === 'ok' && sicAfter.kind === 'ok') {
      expect([sicBefore.foodPerFarm, sicAfter.foodPerFarm]).toEqual([1018.75, 550]);
      expect(sicBefore.woodPerMin).toBeCloseTo(7.067, 2);
      expect(sicAfter.woodPerMin).toBeCloseTo(13.091, 2);
    }
    if (sicSteadyBefore.ok && sicSteadyAfter.ok) {
      expect([sicSteadyBefore.reseedVillagersApplied, sicSteadyAfter.reseedVillagersApplied]).toEqual([4, 8]);
    }
    expect([hasTool('Sicilians-1', 'formations', true), hasTool('Sicilians-1', 'sim', false)]).toEqual([true, true]);

    // Khitans-0 正向部分闭环（issue 2627）：储量闭环已接入 formations（110/1035）与 sandboxFree（四时代阶梯），产食速率仍未闭环
    const khPr = calculateProduction(prodCtx, { civ: 'Khitans', age: 4, techs: [], walk: 4, farm: 1, rows: [{ unit: 83, building: 109, count: '1' }] });
    expect(khPr.errors).toEqual([]);
    const khReseed = estimateImperialFarmReseed({ ctx: prodCtx, civ: 'Khitans', productionResult: khPr, villagers: 50, pvMilli: 1000, popPoolMilli: 200_000, foodTask: 'farm' });
    const khPasture = (E as { civSupply?: { khitanPasture?: { steadyRateClosed?: boolean } } }).civSupply?.khitanPasture;
    expect(khPasture?.steadyRateClosed).toBe(false);
    expect(khReseed.kind).toBe('ok');
    if (khReseed.kind === 'ok') {
      expect([khReseed.isPasture, khReseed.farmWoodCost, khReseed.foodPerFarm]).toEqual([true, 110, 1035]);
    }
    expect([hasTool('Khitans-0', 'formations', true, true), hasTool('Khitans-0', 'sandboxFree', true, true), hasTool('Khitans-0', 'sim', false)]).toEqual([true, true, true]);
  });

  it('earlyAge：双向核对 7 个预期加成与 13 条映射存在且真实提前解锁（含 Khitans-3/474）', () => {
    const EXPECTED: readonly [string, 'unit' | 'tech', number, string, number, number][] = [
      ['Armenians', 'unit', 77, 'Armenians-2', 2, 3], ['Armenians', 'unit', 473, 'Armenians-2', 3, 4], ['Armenians', 'unit', 567, 'Armenians-2', 3, 4],
      ['Armenians', 'unit', 358, 'Armenians-2', 2, 3], ['Armenians', 'unit', 359, 'Armenians-2', 3, 4],
      ['Cumans', 'unit', 1258, 'Cumans-3', 2, 3], ['Cumans', 'unit', 422, 'Cumans-3', 3, 4],
      ['Burgundians', 'unit', 283, 'Burgundians-2', 3, 4], ['Bohemians', 'unit', 5, 'Bohemians-4', 3, 4], ['Khitans', 'unit', 474, 'Khitans-3', 3, 4],
      ['Bohemians', 'tech', 47, 'Bohemians-4', 3, 4], ['Jurchens', 'tech', 377, 'Jurchens-2', 3, 4], ['Persians', 'tech', 436, 'Persians-2', 3, 4],
    ];
    for (const [civ, kind, id, bid, earlyAge, baseAge] of EXPECTED) {
      const table = kind === 'unit' ? EARLY_UNIT_AGES : EARLY_MILITARY_TECH_AGES;
      expect(table[civ]?.[id], `missing ${civ}:${kind}:${id}`).toBe(earlyAge);
      const actual = kind === 'unit' ? availableUnitAge(civ, id, baseAge, baseAge) : militaryTechAge(civ, id, baseAge);
      expect(actual, `${civ}:${kind}:${id}`).toBe(earlyAge);
      expect(actual).toBeLessThan(baseAge);
      expect(hasTool(bid, 'earlyAge', true), bid).toBe(true);
    }
    const keys = new Set(EXPECTED.map(([c, k, i]) => `${c}:${k}:${i}`));
    for (const [k, t] of [['unit', EARLY_UNIT_AGES], ['tech', EARLY_MILITARY_TECH_AGES]] as const) {
      for (const [c, m] of Object.entries(t)) for (const i of Object.keys(m)) expect(keys.has(`${c}:${k}:${i}`)).toBe(true);
    }
  });

  it('duel2d：4 回血、2 高地、友伤减免、炮舰追踪、副炮弹与萨克森双倍基础箭', () => {
    for (const [id, uid, civ, perMin] of [
      ['Bengalis-4', 539, 'Bengalis', 15], ['Georgians-2', 283, 'Georgians', 14],
      ['Poles-1', 83, 'Poles', 20], ['Wu-1', 567, 'Wu', 30],
    ] as const) {
      const bundle = buildSim2dSpecialBundle(simCtx, [{ resolved: getRes(uid, civ, 'f'), count: 1 }], [{ resolved: getRes(uid, 'Britons', 'f'), count: 1 }]);
      expect(bundle.a[0]!.special?.regen?.flatRatePerSec, id).toBeCloseTo(perMin / 60, 5);
      const res = mustOk(runSim2d({ a: bundle.a, b: bundle.b, options: { seed: SIM2D_DEFAULT_SEED, enabledHookIds: bundle.enabledHookIds } }));
      expect(res.summary.specialTelemetry?.a.regenHealed ?? 0, id).toBeGreaterThan(0);
      expect(hasTool(id, 'duel2d', true), id).toBe(true);
    }

    const elevMod = (civ: string): Sim2dElevationModifiers | undefined => {
      const m = resolveCivElevationModifiers(civ, 4, []);
      return m.hasAny ? { highAttackBonus: m.highAttackBonus, lowAttackBonus: m.lowAttackBonus, highDefenseMod: m.highDefenseMod, lowDefenseMod: m.lowDefenseMod } : undefined;
    };
    const remHp = (civ: string, withCivMod: boolean) => {
      const a = getRes(74, civ, 'f');
      const b = getRes(74, 'Britons', 'f');
      const rowA = { uid: 74, count: 1, fighter: withCivMod ? a.F : { ...a.F, elevationModifiers: undefined } };
      const r = mustOk(runSim2d({ a: [rowA], b: [{ uid: 74, count: 1, fighter: b.F }], options: { seed: SIM2D_DEFAULT_SEED, elevation: 'a', ...(withCivMod ? { elevationModifiers: { a: elevMod(civ) } } : {}) } }));
      return r.summary.a.total.hp;
    };
    const [geoOn, geoOff, tatOn, tatOff] = [remHp('Georgians', true), remHp('Georgians', false), remHp('Tatars', true), remHp('Tatars', false)];
    expect([geoOn > geoOff, tatOn > tatOff, geoOff > 0, tatOff > 0]).toEqual([true, true, true, true]);
    expect([hasTool('Georgians-1', 'duel2d', true), hasTool('Tatars-1', 'duel2d', true)]).toEqual([true, true]);

    expect(getRes(359, 'Jurchens', 'f').F.contact?.friendlyFireDamage).toBe(0.5);
    expect(getRes(359, 'Britons', 'f').F.contact?.friendlyFireDamage ?? 1).toBe(1);
    expect(hasTool('Jurchens-4', 'duel2d', true)).toBe(true);

    expect([Boolean(getRes(420, 'Spanish', 'f').F.contact?.projectileGuidance), Boolean(getRes(420, 'Britons', 'f').F.contact?.projectileGuidance)]).toEqual([true, false]);
    expect(hasTool('Spanish-4', 'duel2d', true)).toBe(true);

    const armGal = buildSim2dSpecialBundle(simCtx, [{ resolved: getRes(539, 'Armenians', 'f'), count: 1 }], [{ resolved: getRes(74, 'Britons', 'f'), count: 1 }]);
    const armDrom = buildSim2dSpecialBundle(simCtx, [{ resolved: getRes(1795, 'Armenians', 'f'), count: 1 }], [{ resolved: getRes(74, 'Britons', 'f'), count: 1 }]);
    expect([Boolean(armGal.a[0]!.special?.secondaryProjectile), Boolean(armDrom.a[0]!.special?.secondaryProjectile)]).toEqual([true, false]);
    expect(hasTool('Armenians-4', 'duel2d', true, true)).toBe(true);

    const saxC = compileSim2dBuildingSlot(prodCtx, { civ: 'Saxons', age: 3, buildingId: 82, placement: 'front', selectedTechIds: [] });
    const briC = compileSim2dBuildingSlot(prodCtx, { civ: 'Britons', age: 3, buildingId: 82, placement: 'front', selectedTechIds: [] });
    expect([saxC.ok, briC.ok, saxC.preview?.baseProjectiles, briC.preview?.baseProjectiles]).toEqual([true, true, 10, 5]);
    expect([hasTool('Saxons-2', 'garrison', true), hasTool('Saxons-2', 'duel2d', true)]).toEqual([true, true]);
  });

  it('garrison/garrisonHeal/production/supply/ecoPayoff/buildingCost/market/sandboxFree 实算双向对账', () => {
    const castle = core.buildingById[82]!;
    const saxG = calculateGeneralGarrison(prodCtx, castle, { civ: 'Saxons', age: 3, techs: [], rows: [] });
    const briG = calculateGeneralGarrison(prodCtx, castle, { civ: 'Britons', age: 3, techs: [], rows: [] });
    expect([saxG.errors, briG.errors, saxG.baseProjectiles, briG.baseProjectiles]).toEqual([[], [], 10, 5]);

    const teuH = calculateGarrisonHealing(prodCtx, { ...DEFAULT_HEALING_CONFIG, civ: 'Teutons', age: 3, techs: [] });
    const briH = calculateGarrisonHealing(prodCtx, { ...DEFAULT_HEALING_CONFIG, civ: 'Britons', age: 3, techs: [] });
    expect([teuH.errors, briH.errors, teuH.free.includes(441), briH.free.includes(441)]).toEqual([[], [], true, false]);
    expect(teuH.hpPerMinute!).toBeGreaterThan(briH.hpPerMinute!);
    expect(getFreeGarrisonTechs(prodCtx, castle, { civ: 'Teutons', age: 3, techs: [], rows: [] }).includes(441)).toBe(true);
    expect([hasTool('Teutons-4', 'garrisonHeal', true), hasTool('Teutons-4', 'garrison', true)]).toEqual([true, true]);

    const mapSites = productionBuildings(prodCtx, { civ: 'Mapuche', age: 4, techs: [], walk: 4, farm: 1, rows: [] }, core.unitById[93]!);
    expect([mapSites.includes(12), mapSites.includes(2556), hasTool('Mapuche-1', 'production', true)]).toEqual([true, true, true]);
    const viP = calculateProduction(prodCtx, { civ: 'Vietnamese', age: 4, techs: [], walk: 4, farm: 1, rows: [{ unit: 74, building: 12, count: '1' }] });
    const brP = calculateProduction(prodCtx, { civ: 'Britons', age: 4, techs: [], walk: 4, farm: 1, rows: [{ unit: 74, building: 12, count: '1' }] });
    expect([viP.errors, brP.errors, viP.lines[0]!.seconds < brP.lines[0]!.seconds, hasTool('Vietnamese-3', 'production', true)]).toEqual([[], [], true, true]);

    const foodInc = (civ: string, foodTask: 'berries' | 'sheep' | 'hunt' | 'farm', farm = 1) => {
      const r = calculateProduction(prodCtx, { civ, age: 4, techs: [], walk: 3, farm, rows: [{ unit: 83, building: 109, count: '1' }], supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, foodTask } });
      expect(r.errors, civ).toEqual([]);
      return r.resources.find((x) => x.key === 'Food')!.income;
    };
    expect(foodInc('Franks', 'berries')).toBeGreaterThan(foodInc('Britons', 'berries'));
    expect(foodInc('Britons', 'sheep')).toBeGreaterThan(foodInc('Franks', 'sheep'));
    expect(foodInc('Mongols', 'hunt')).toBeGreaterThan(foodInc('Britons', 'hunt'));
    expect(foodInc('Khmer', 'farm', 10)).toBeGreaterThan(foodInc('Britons', 'farm', 10));
    expect(feitoriaRatesPerMin()?.population).toBe(20);
    expect(churchAuraMultiplier('Georgians', 3, 'Food', { churchAura: ['Food'] })).toBeCloseTo(1.1, 6);
    expect(churchAuraMultiplier('Georgians', 3, 'Food', { churchAura: [] })).toBe(1);
    expect(gurjaraMillFoodRate(8, 0).foodPerMin).toBeGreaterThan(20);
    expect(polishStoneGold(polishContext(E), 'stone', 10)).toBeGreaterThan(0);
    for (const id of ['Franks-0', 'Britons-0', 'Mongols-0', 'Khmer-1', 'Portuguese-2', 'Poles-2', 'Georgians-3', 'Gurjaras-1']) {
      expect(hasTool(id, 'supply', true), id).toBe(true);
    }

    const ptRows = E.civEco.Portuguese!;
    const savedPt = ptRows.slice();
    const ptBefore = calculateEcoPayoff(prodCtx, { ...DEFAULT_PAYOFF, civ: 'Portuguese', age: 4, target: 202 });
    let ptAfter: typeof ptBefore;
    try {
      ptRows.splice(0, ptRows.length, ...savedPt.filter((r) => (r as { source?: string }).source !== 'team'));
      ptAfter = calculateEcoPayoff(prodCtx, { ...DEFAULT_PAYOFF, civ: 'Portuguese', age: 4, target: 202 });
    } finally {
      ptRows.splice(0, ptRows.length, ...savedPt);
    }
    expect([ptBefore.errors, ptAfter.errors, ptBefore.time < ptAfter.time, hasTool('Portuguese-team', 'ecoPayoff', true)]).toEqual([[], [], true, true]);

    const fr3 = buildingDiscountView(core.buildingById[82]!, 'Franks', '3');
    const fr4 = buildingDiscountView(core.buildingById[82]!, 'Franks', '4');
    const mu1 = buildingDiscountView(core.buildingById[2556]!, 'Muisca', '3');
    const ma3 = buildingDiscountView(core.buildingById[199]!, 'Malay', '3');
    const sa0 = buildingDiscountView(core.buildingById[84]!, 'Saracens', '2');
    expect([fr3.kind === 'price' && fr3.cost.Stone, fr4.kind === 'price' && fr4.cost.Stone, mu1.kind === 'price' && mu1.cost.Wood, ma3.kind === 'price' && ma3.cost.Wood, sa0.kind]).toEqual([
      552.5, 487.5, 84, 66.5, 'omit',
    ]);
    expect([hasTool('Franks-3', 'buildingCost', true), hasTool('Muisca-1', 'buildingCost', true, true), hasTool('Malay-3', 'buildingCost', true), hasTool('Saracens-0', 'buildingCost', true)]).toEqual([
      true, true, true, false,
    ]);

    const sarM = calculateMarket({ ...defaultMarketPlan(), civ: 'Saracens' });
    const briM = calculateMarket({ ...defaultMarketPlan(), civ: 'Britons' });
    expect([sarM.errors, briM.errors, sarM.fee, briM.fee, hasTool('Saracens-0', 'market', true)]).toEqual([[], [], 0.05, 0.3, true]);
  });

  it('sandboxFree：全部 7 条正行直接调用 planCustomBuild，先验 feasible 且未回退 Generic 再对比同文明去效果差值', () => {
    const expectedSandboxFree = Object.entries(EXTRA_USAGE)
      .filter(([, rows]) => rows.some((r) => r.tool === 'sandboxFree' && r.on))
      .map(([id]) => id)
      .sort();
    expect(expectedSandboxFree).toEqual(['Byzantines-3', 'Cumans-0', 'Franks-3', 'Khitans-0', 'Koreans-0', 'Poles-2', 'Turks-2']);
    for (const id of expectedSandboxFree) expect(hasTool(id, 'sandboxFree', true, id === 'Khitans-0'), id).toBe(true);

    const planWithEco = (civ: string, goal: Parameters<typeof planCustomBuild>[1], ecoData: EcoData = E) => {
      const res = planCustomBuild({ ...plannerCtx, eco: ecoData }, goal);
      expect([res.status, res.civSupport?.simulatedEcoCiv], civ).toEqual(['feasible', civ]);
      return res;
    };
    const withoutTreeFx = (civ: string, pred: (e: { tech?: number; kind?: string; techName?: string; target?: string }) => boolean): EcoData => ({
      ...E,
      civEco: {
        ...E.civEco,
        [civ]: E.civEco[civ]!.map((r) =>
          (r as { source?: string }).source === 'tree'
            ? ({ ...r, effects: (r.effects as { tech?: number; kind?: string; techName?: string; target?: string }[]).filter((e) => !pred(e)) } as typeof r)
            : r,
        ),
      },
    });
    const withoutTech = (civ: string, techId: number): EcoData => ({
      ...E,
      civEco: { ...E.civEco, [civ]: E.civEco[civ]!.filter((r) => (r as { tech?: number }).tech !== techId) },
    });

    // Byzantines-3：帝王扣费 670 粮 536 金 vs 同文明去 tech 103 折价 1000 粮 800 金
    const byzGoal = { civ: 'Byzantines', targetAge: 4 as const, steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }], techs: { loom: 'dark' as const, ecoTechs: [202, 221, 15, 12] } };
    const byzOn = planWithEco('Byzantines', byzGoal);
    const byzOff = planWithEco('Byzantines', byzGoal, withoutTreeFx('Byzantines', (e) => e.tech === 103));
    const impEv = (r: typeof byzOn) => r.timeline!.cashflowEvents!.find((ev) => ev.kind === 'age_up_start' && ev.entityId === 103)!;
    expect([Math.round(-impEv(byzOn).delta.food), Math.round(-impEv(byzOn).delta.gold)]).toEqual([670, 536]);
    expect([Math.round(-impEv(byzOff).delta.food), Math.round(-impEv(byzOff).delta.gold)]).toEqual([1000, 800]);

    // Turks-2：直帝免费化学 vs 同文明去 freeTech Chemistry
    const turkGoal = {
      civ: 'Turks', targetAge: 4 as const, milestoneBuildings: [{ buildingId: 87, count: 1 }, { buildingId: 49, count: 1 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }, { unitId: 5, buildingId: 87, count: 1 }, { unitId: 36, buildingId: 49, count: 1 }],
      techs: { loom: 'dark' as const, ecoTechs: [202, 203] },
    };
    const turkOn = planWithEco('Turks', turkGoal);
    const turkOff = planWithEco('Turks', turkGoal, withoutTreeFx('Turks', (e) => e.kind === 'freeTech' && e.techName === 'Chemistry'));
    expect([turkOn.milestones?.fastImperial?.chemistryFree, turkOn.milestones?.fastImperial?.chemistryReadyAt === turkOn.milestones?.imperialReach?.at]).toEqual([true, true]);
    expect(turkOff.milestones?.fastImperial?.chemistryFree).toBe(false);

    // Cumans-0：封建额外城镇中心（270s 基工期、4 建造者约 135s）；Britons 同目标不可行
    const cumanGoal = { schemaVersion: 1 as const, civ: 'Cumans', targetAge: 2 as const, milestoneBuildings: [{ buildingId: 109, count: 1 }], steadyProduction: [{ unitId: 83, buildingId: 109, count: 2 }] };
    const cumanOn = planWithEco('Cumans', cumanGoal);
    const tcEv = cumanOn.trace!.buildingEvents.find((e) => e.building === 109)!;
    expect([tcEv.builders, tcEv.doneAt - tcEv.startedAt >= 134 && tcEv.doneAt - tcEv.startedAt <= 136]).toEqual([4, true]);
    expect(planCustomBuild(plannerCtx, { ...cumanGoal, civ: 'Britons' }).status).not.toBe('feasible');

    // Franks-3：城堡折后石料 552.5 vs 同文明去 tech 325 折价 650
    const frGoal = { schemaVersion: 1 as const, civ: 'Franks', targetAge: 3 as const, milestoneBuildings: [{ buildingId: 82, count: 1 }], steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }, { unitId: 38, buildingId: 101, count: 1 }] };
    const frOn = planWithEco('Franks', frGoal);
    const frOff = planWithEco('Franks', frGoal, withoutTech('Franks', 325));
    const castleStone = (r: typeof frOn) => Math.abs(r.timeline!.cashflowEvents!.find((ev) => ev.kind === 'build_foundation' && ev.entityId === 82)!.delta.stone);
    expect([castleStone(frOn), castleStone(frOff)]).toEqual([552.5, 650]);

    // Poles-2：planCustomBuild 未回退 Generic 且按真实生成计划重放采石副产黄金 > 0；移除 tech 805 触发 fail-closed 且副产归零
    const poGoal = {
      schemaVersion: 1 as const, civ: 'Poles', targetAge: 3 as const,
      milestoneBuildings: [{ buildingId: 82, count: 1 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }, { unitId: 38, buildingId: 101, count: 1 }],
    };
    const poOn = planWithEco('Poles', poGoal);
    const poOff = planCustomBuild({ ...plannerCtx, eco: withoutTech('Poles', 805) }, poGoal);
    expect([poOn.status, poOff.status, poOff.civSupport?.degradedToGenericEco, poOff.civSupport?.simulatedEcoCiv]).toEqual(['feasible', 'feasible', true, 'Generic']);
    const mineOn = simulateBuild(poOn.order!, 'Poles', E, UPS, {}, { ...poOn.simOptions, mineCaps: { gold: 8800, stone: 1750 } });
    const mineOff = simulateBuild(poOn.order!, 'Poles', withoutTech('Poles', 805), UPS, {}, { ...poOn.simOptions, mineCaps: { gold: 8800, stone: 1750 } });
    expect(mineOn.mineralExtraction!.nonMineNotes.polishStoneGoldTotal).toBeGreaterThan(0);
    expect(mineOff.mineralExtraction!.nonMineNotes.polishStoneGoldTotal).toBe(0);

    // Koreans-0：planCustomBuild 未回退 Generic；同计划去 task:stone 倍率后终局石料严格更低
    const koGoal = { schemaVersion: 1 as const, civ: 'Koreans', targetAge: 3 as const, milestoneBuildings: [{ buildingId: 82, count: 1 }], steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }, { unitId: 38, buildingId: 101, count: 1 }] };
    const koOn = planWithEco('Koreans', koGoal);
    const koOff = planWithEco('Koreans', koGoal, withoutTreeFx('Koreans', (e) => e.target === 'task:stone'));
    const koReplayOff = simulateBuild(koOn.order!, 'Koreans', withoutTreeFx('Koreans', (e) => e.target === 'task:stone'), UPS, {}, koOn.simOptions);
    expect([koOff.status, koOn.timeline!.steps.at(-1)!.stock.stone > koReplayOff.steps.at(-1)!.stock.stone]).toEqual(['feasible', true]);
  }, 30_000);
});
