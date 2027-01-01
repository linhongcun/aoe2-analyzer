// 开局模拟物理校准、工作状态机、市场结算、机制注册表、可行性与时间线布局（合并原 8 份独立测试）。
import { beforeAll, describe, expect, it } from 'vitest';
import ecoRaw from '../../data/game/eco.json';
import unitsRaw from '../../data/game/units.json';
import { loadCore, loadTrees } from '../../src/data';
import { buildOrders } from '../../src/data/buildOrders';
import { checkShape, type BuildOrder, type Step, type Task } from '../../src/domain/buildOrder';
import {
  IRRELEVANT_RES, SITE_DISTANCE_BOUNDS, SITE_DISTANCE_KEYS, SITE_DISTANCE_PRESETS,
  calibratedFarmRate, gatherRate, resolveSiteDistances, simSupport, simulateBuild, validateSiteDistances,
  type EcoData, type SiteDistanceKey, type SiteDistances, type Stock, type UpgradeData,
} from '../../src/domain/buildSim';
import { createSimMarketState, resolveSimMarketFee } from '../../src/domain/buildSimMarket';
import { CIV_MECHANISM_KEYS } from '../../src/domain/buildSimMechanisms';
import { CIV_NOTES_KEYS } from '../../src/domain/buildSimNotes';
import { DROP_OFF_BERRIES, OPENING_SHEEP_SEARCH_TILES, hasCompletedDropOff, transferDistanceTiles } from '../../src/domain/buildSimPhysics';
import { createWorkerPool, WorkerPhase } from '../../src/domain/buildSimWorkers';
import { timelineAxis, timelineBottleneckLayout } from '../../src/domain/buildTimelineLayout';
import { computeSteadyState, validateCustomBuildGoal, type CustomBuildGoal, type CustomBuildPlannerContext } from '../../src/domain/customBuildPlanner';
import { createNaturalFoodRuntime } from '../../src/domain/customBuildPlanner/naturalFoodRuntime';
import { khmerFarmRate } from '../../src/domain/khmerEconomy';
import { calculateMarket, defaultMarketPlan } from '../../src/domain/market';
import { gatherModel, realCost } from '../../src/domain/realCost';
import { romanFarmRate } from '../../src/domain/romanEconomy';
import { slavicFarmRate } from '../../src/domain/slavicEconomy';
import { bottleneckLabel, prereqDetail } from '../../src/features/builds/timelineModel';

const E = ecoRaw as unknown as EcoData;
const UPS = Object.fromEntries(unitsRaw.filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;
const SOURCE = { title: 'test', url: 'https://example.com', author: 'test', accessed: '2026-12-05' };
const makeAlloc = (): Record<Task, number> => ({ sheep: 0, boar: 0, deer: 0, hunt: 0, berries: 0, farm: 0, fish: 0, wood: 0, gold: 0, stone: 0, build: 0 });
const makeOrder = (steps: Step[], targetAge: 2 | 3 | 4 = 2): BuildOrder => ({
  id: 'physics-probe', name: { zh: '探针', en: 'probe' }, style: 'other', civs: [], map: 'test', difficulty: 'beginner',
  target: { age: targetAge, vils: Math.max(...steps.map((s) => s.vils)) }, summary: 'test', sources: [SOURCE], license: 'MIT', review: { status: 'draft' }, steps,
});
const baseGoal = (over?: Partial<CustomBuildGoal>): CustomBuildGoal => ({
  civ: 'Generic', targetAge: 2, milestoneBuildings: [], steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }],
  simParams: { walkTiles: 4, nearTiles: 2, autoHouses: true }, ...over,
});

let plannerCtx: CustomBuildPlannerContext;
beforeAll(async () => {
  const [core, trees] = await Promise.all([loadCore(), loadTrees()]);
  plannerCtx = { core, trees, eco: E };
});

describe('农田物理校准与 siteDistances 契约', () => {
  it('通用暗农 n=2/n=4、独轮/手推车/重犁、13 文明矩阵与 physical=undefined 回退 0.40', () => {
    const r2 = gatherRate(E, 'Generic', 'farm', 2).rate;
    const r4 = gatherRate(E, 'Generic', 'farm', 4).rate;
    expect(r2).toBeGreaterThanOrEqual(0.3334);
    expect(r2).toBeLessThanOrEqual(0.34);
    expect([Math.ceil(2 / r2), Math.ceil(2 / r4)]).toEqual([6, 7]);

    for (const [nearTiles, wantFood] of [[2, 6], [4, 7]] as const) {
      const v = validateCustomBuildGoal(plannerCtx, baseGoal({ simParams: { walkTiles: 4, nearTiles } }));
      expect(v.ok).toBe(true);
      if (v.ok) expect(computeSteadyState(plannerCtx, v.normalized, E).landingVillagers.food).toBe(wantFood);
    }

    const base = E.villager.tasks.farm!;
    const spd = E.villager.speed;
    const fx = (tid: number, attr: string) => E.ecoTechs[tid]!.effects.find((e) => e.attr === attr && (attr !== 'speed' || e.target === 'class:4'))!.v!;
    const rBase = calibratedFarmRate({ workRate: base.workRate, carry: base.carry, speed: spd, nearTiles: 2 });
    const rWb = calibratedFarmRate({ workRate: base.workRate, carry: base.carry * fx(213, 'carry'), speed: spd * fx(213, 'speed'), nearTiles: 2 });
    const rHc = calibratedFarmRate({ workRate: base.workRate, carry: base.carry * fx(213, 'carry') * fx(249, 'carry'), speed: spd * fx(213, 'speed') * fx(249, 'speed'), nearTiles: 2 });
    const rHp = calibratedFarmRate({ workRate: base.workRate, carry: base.carry + fx(13, 'carry'), speed: spd, nearTiles: 2 });
    expect(rWb / rBase - 1).toBeGreaterThanOrEqual(0.08);
    expect(rWb / rBase - 1).toBeLessThanOrEqual(0.13);
    expect(rHc).toBeCloseTo(0.4, 12);
    expect(rHp).toBeGreaterThan(rBase);

    const vHc = validateCustomBuildGoal(plannerCtx, baseGoal({ targetAge: 3, techs: { ecoTechs: [213, 249] } }));
    expect(vHc.ok).toBe(true);
    if (vHc.ok) {
      const ss = computeSteadyState(plannerCtx, vHc.normalized, E);
      expect(ss.incomePerVilPerMin.food / 60).toBeCloseTo(rHc, 12);
      expect(ss.landingVillagers.food).toBe(5);
    }

    for (const civ of ['Romans', 'Slavs', 'Khmer', 'Aztecs', 'Berbers'] as const) expect(gatherRate(E, civ, 'farm', 2).rate, civ).toBeGreaterThan(r2);
    expect(gatherRate(E, 'Vikings', 'farm', 2).rate).toBeCloseTo(r2, 12);
    expect(gatherRate(E, 'Mayans', 'farm', 2).rate).toBeLessThan(r2);
    expect([slavicFarmRate(undefined, 0.55), khmerFarmRate(undefined, 0.55), romanFarmRate(undefined, 0.55)]).toEqual([0.4, 0.4, 0.4]);
    expect([slavicFarmRate(undefined, 0.33), khmerFarmRate(undefined, 0.33), romanFarmRate(undefined, 0.33)]).toEqual([0.33, 0.33, 0.33]);
    expect(gatherModel(1, '').rate.farm).toBeCloseTo(base.workRate, 6);
    expect(realCost({ Food: 50 }, gatherModel(1, '')).total).toBeGreaterThan(0);

    // 丹麦食物交存 +5.01%（Tech 1494 / res:299）与马里采金正对照（issue 2738）
    for (const task of ['farm', 'sheep', 'hunt', 'berries', 'fish'] as const) {
      const d = gatherRate(E, 'Danes', task, 3);
      const s = gatherRate(E, 'Spanish', task, 3);
      expect(d.rate, task).toBeCloseTo(s.rate, 12);
      expect(d.extraIncome.food, task).toBeCloseTo(d.rate * 0.0501, 10);
      expect(d.rate + (d.extraIncome.food ?? 0), task).toBeCloseTo(s.rate * 1.0501, 10);
    }
    for (const task of ['wood', 'gold', 'stone'] as const) {
      expect(gatherRate(E, 'Danes', task, 3).extraIncome, task).toEqual({});
    }
    const malGold = gatherRate(E, 'Malians', 'gold', 3);
    const spaGold = gatherRate(E, 'Spanish', 'gold', 3);
    expect(malGold.rate).toBeCloseTo(spaGold.rate, 12);
    expect(malGold.extraIncome.gold).toBeCloseTo(malGold.rate * 0.1, 10);
    expect(malGold.extraIncome.food).toBeUndefined();
  });

  it('siteDistances 预设、单调递增、单变量灵敏度、误差带锁定与校验正反例', () => {
    expect(SITE_DISTANCE_KEYS).toEqual(['wood', 'berries', 'gold', 'stone', 'boar']);
    expect(SITE_DISTANCE_BOUNDS).toEqual({ min: 0, max: 60 });
    expect([resolveSiteDistances(2), resolveSiteDistances(4), resolveSiteDistances(7), resolveSiteDistances(Number.NaN)])
      .toEqual([SITE_DISTANCE_PRESETS.near, SITE_DISTANCE_PRESETS.mid, SITE_DISTANCE_PRESETS.far, SITE_DISTANCE_PRESETS.mid]);
    for (let w = 1; w < 10; w++) {
      for (const k of SITE_DISTANCE_KEYS) expect(resolveSiteDistances(w + 1)[k]).toBeGreaterThan(resolveSiteDistances(w)[k]);
    }
    expect(resolveSiteDistances(4, { wood: -3, gold: 99, stone: Number.NaN, boar: 25 })).toEqual({ wood: 0, berries: 12, gold: 60, stone: 16, boar: 25 });

    const e = structuredClone(E);
    e.villager.trainTime = 160;
    const cases: { key: SiteDistanceKey; task: Task; field: 'wood' | 'food' | 'gold' | 'stone'; extra?: Step['actions'][number] }[] = [
      { key: 'wood', task: 'wood', field: 'wood' }, { key: 'berries', task: 'berries', field: 'food' },
      { key: 'gold', task: 'gold', field: 'gold' }, { key: 'stone', task: 'stone', field: 'stone' },
      { key: 'boar', task: 'sheep', field: 'food', extra: { type: 'lure', target: 'boar' } },
    ];
    for (const c of cases) {
      const bo = makeOrder([{ vils: 3, actions: [{ type: 'gather', task: c.task, count: 3 }, ...(c.extra ? [c.extra] : [])] }, { vils: 4, actions: [] }]);
      const near = simulateBuild(bo, 'Generic', e, UPS, { autoHouses: false, siteDistances: { [c.key]: 2 } }).steps[1]!;
      const far = simulateBuild(bo, 'Generic', e, UPS, { autoHouses: false, siteDistances: { [c.key]: 28 } }).steps[1]!;
      expect(far.stock[c.field], c.key).toBeLessThan(near.stock[c.field]);
      const other: SiteDistanceKey = c.key === 'stone' ? 'gold' : 'stone';
      expect(simulateBuild(bo, 'Generic', e, UPS, { autoHouses: false, siteDistances: { [c.key]: 2, [other]: 55 } }).steps[1]!.stock).toEqual(near.stock);
    }

    expect(validateSiteDistances({ wood: 0, gold: 60, boar: 14.5 })).toEqual({ ok: true, value: { wood: 0, gold: 60, boar: 14.5 } });
    for (const bad of [{ wood: -1 }, { gold: 60.1 }, { stone: Number.NaN }, { berries: Number.POSITIVE_INFINITY }, { foo: 10 }, null, []]) {
      expect(validateSiteDistances(bad).ok).toBe(false);
    }
    const okEmpty = validateCustomBuildGoal(plannerCtx, baseGoal({ simParams: { walkTiles: 4, siteDistances: {} } }));
    expect(okEmpty.ok && !('siteDistances' in okEmpty.normalized.simParams)).toBe(true);
    const badGoal = validateCustomBuildGoal(plannerCtx, baseGoal({ simParams: { walkTiles: 4, siteDistances: { gold: 61 } as Partial<SiteDistances> } }));
    expect(!badGoal.ok && badGoal.errors.some((x) => x.code === 'invalid_sim_params')).toBe(true);
  });
});

describe('在途状态机、投放门控、Force Drop 与田块绑定', () => {
  it('开局找羊 4.0 格、正交转岗清包、lure boar/deer 与 6 类投放建筑完工门控', () => {
    const sd = resolveSiteDistances(4);
    const pool = createWorkerPool(makeAlloc(), sd, 0.8);
    pool.spawn('gold', 0, 0.8);
    pool.spawn('sheep', 0, 0.8);
    pool.spawn('sheep', 10, 0.8);
    expect([pool.workers[0]!.phase, pool.workers[1]!.phase, pool.workers[2]!.phase]).toEqual([WorkerPhase.WalkToSite, WorkerPhase.WalkToSite, WorkerPhase.Gathering]);
    expect(pool.workers[1]!.walkLeft).toBeCloseTo(OPENING_SHEEP_SEARCH_TILES / 0.8, 9);
    expect(transferDistanceTiles('wood', 'gold', sd)).toBeCloseTo(Math.hypot(sd.wood, sd.gold), 9);

    pool.workers[0]!.phase = WorkerPhase.Gathering;
    pool.workers[0]!.carried = 7.5;
    pool.transfer(['gold'], 'wood', 1, 20, 0.8);
    expect([pool.workers[0]!.carried, pool.workers[0]!.phase]).toEqual([0, WorkerPhase.WalkToSite]);
    expect(pool.verifyAllocInvariant()).toBe(true);

    expect(DROP_OFF_BERRIES.includes(1808 as never)).toBe(false);
    expect([hasCompletedDropOff(new Map([[1808, 1]]), 'wood'), hasCompletedDropOff(new Map([[1808, 1]]), 'berries'),
      hasCompletedDropOff(new Map([[1734, 1]]), 'berries'), hasCompletedDropOff(new Map([[2556, 1]]), 'berries')]).toEqual([true, false, true, true]);

    const e = structuredClone(E);
    e.villager.trainTime = 160;
    const baseBo = makeOrder([{ vils: 3, actions: [{ type: 'gather', task: 'sheep', count: 3 }] }, { vils: 4, actions: [] }]);
    const boarBo = makeOrder([{ vils: 3, actions: [{ type: 'gather', task: 'sheep', count: 3 }, { type: 'lure', target: 'boar' }] }, { vils: 4, actions: [] }]);
    const deerBo = makeOrder([{ vils: 3, actions: [{ type: 'gather', task: 'sheep', count: 3 }, { type: 'lure', target: 'deer' }] }, { vils: 4, actions: [] }]);
    const baseFood = simulateBuild(baseBo, 'Generic', e, UPS, { autoHouses: false }).steps[1]!.stock.food;
    expect(simulateBuild(deerBo, 'Generic', e, UPS, { autoHouses: false }).steps[1]!.stock.food).toBe(baseFood);
    expect(simulateBuild(boarBo, 'Generic', e, UPS, { autoHouses: false }).steps[1]!.stock.food).toBeLessThan(baseFood);

    const probeCamp = (civ: string, task: Task, building?: number, buildTime?: number) => {
      const ee = structuredClone(e);
      if (building && buildTime !== undefined) for (const bid of [building, 1734, 1808, 2556]) if (ee.buildings[bid]) ee.buildings[bid] = { ...ee.buildings[bid]!, cost: {}, buildTime };
      return simulateBuild(makeOrder([{ vils: 3, actions: [{ type: 'gather', task, count: 3 }, ...(building ? [{ type: 'build' as const, building }] : [])] }, { vils: 4, actions: [] }]), civ, ee, UPS, { autoHouses: false }).steps[1]!;
    };
    expect(probeCamp('Generic', 'wood', 562, 1).stock.wood).toBeGreaterThan(probeCamp('Generic', 'wood').stock.wood);
    expect(probeCamp('Georgians', 'wood').stock.wood).toBeGreaterThan(probeCamp('Generic', 'wood').stock.wood);
    expect(probeCamp('Georgians', 'berries').stock.food).toBe(probeCamp('Generic', 'berries').stock.food);
    expect(probeCamp('Poles', 'berries', 68, 1).stock.food).toBeGreaterThan(probeCamp('Poles', 'berries').stock.food);
    expect(probeCamp('Mapuche', 'berries', 68, 1).stock.food).toBeGreaterThan(probeCamp('Mapuche', 'berries').stock.food);
  });

  it('Force Drop 防刷效率、3 农 1 田 ownerWorkerId 锁定与中国开局合理空闲', () => {
    const sd = resolveSiteDistances(4);
    const runLoop = (forceEvery: number | null) => {
      const p = createWorkerPool(makeAlloc(), sd, 0.8);
      p.ensureCache(() => ({ fillRate: 0.33, carryCap: 10, dropSec: 2.5, directDeposit: false }));
      p.spawn('sheep', 10, 0.8);
      let total = 0;
      for (let tick = 1; tick <= 3000; tick++) {
        p.tickWorkers(0.1, (_t, _r, amt) => { total += amt; });
        if (forceEvery && tick % (forceEvery * 10) === 0) {
          const fake: Stock = { food: 0, wood: 0, gold: 0, stone: 0 };
          p.tryForceDropFood({ food: 5, wood: 0, gold: 0, stone: 0 }, fake, 0, (_t, r, amt) => { fake[r] += amt; total += amt; });
        }
      }
      return total + p.workers[0]!.carried;
    };
    const normal = runLoop(null);
    for (const period of [5, 10, 20]) expect(runLoop(period)).toBeLessThanOrEqual(normal + 1e-6);

    // 3 农 1 田单田耗尽 >= 510s 且实产率 <= 0.34
    const pool = createWorkerPool(makeAlloc(), sd, 0.8);
    const rt = createNaturalFoodRuntime(
      { sheep: 0, boar: 0, berries: 0, deerCount: 0, animalFood: { sheep: 100, boar: 340, deer: 140 }, forageBushFood: 125, decay: { sheep: 0, boar: 0, berries: 0, deer: 0 } },
      { woodCost: 60, buildTime: 15, baseCapacity: 175, techAdds: {}, upgradeMultiplier: 1, pendingReason: null },
    );
    rt.addFarmPlot(new Set(), 0);
    const base = E.villager.tasks.farm!;
    const dropSec = 3 / E.villager.speed;
    const fillRate = base.carry / Math.max(1e-9, base.carry / gatherRate(E, 'Generic', 'farm', 2).rate - 2 * dropSec);
    pool.ensureCache(() => ({ fillRate, carryCap: base.carry, dropSec, directDeposit: false }));
    for (let i = 0; i < 3; i++) pool.spawn('farm', 10, 0.8);
    let deposited = 0, depletedAt = -1, lastDep = -1;
    const built = new Map([[109, 1]]);
    for (let tick = 1; tick <= 7000; tick++) {
      const t = tick * 0.1;
      pool.tickWorkers(0.1, (_t, _r, amt) => { deposited += amt; lastDep = t; }, {
        drawNatural: (task, want) => rt.drawNaturalSingle(task, want, 1, 1, 1, 3, built, t),
        drawFarm: (wid, want) => { const res = rt.drawFarmSingle(wid, want); if (res.depleted && depletedAt < 0) depletedAt = t; return res; },
        releaseFarmPlot: (wid) => rt.releaseFarmPlot(wid),
      });
    }
    expect(depletedAt).toBeGreaterThanOrEqual(510);
    expect(deposited).toBeGreaterThan(174.5);
    expect(deposited / lastDep).toBeLessThanOrEqual(0.34);

    // 误差带单调性
    for (const id of ['scouts-18', 'archers-19'] as const) {
      const bo = buildOrders.find((b) => b.id === id)!;
      const n = simulateBuild(bo, 'Generic', E, UPS, { walkTiles: 2, nearTiles: 1, siteDistances: SITE_DISTANCE_PRESETS.near }).ageUps.at(-1)!.reachAt;
      const m = simulateBuild(bo, 'Generic', E, UPS).ageUps.at(-1)!.reachAt;
      const f = simulateBuild(bo, 'Generic', E, UPS, { walkTiles: 7, nearTiles: 4, siteDistances: SITE_DISTANCE_PRESETS.far }).ageUps.at(-1)!.reachAt;
      expect(n).toBeLessThanOrEqual(m);
      expect(m).toBeLessThanOrEqual(f);
    }
  });
});

describe('市场同源结算、机制注册表、可行性与时间线布局', () => {
  it('6 组市场逐笔报价/partial-stop 与 market.ts 同源，无市场/在建/穆伊斯卡免费行会与 checkShape', () => {
    const runSeq = (civ: string, done: number[], stock: Stock, orders: { resource: 'Food' | 'Wood' | 'Stone'; direction: 'buy' | 'sell'; lots: number }[]) => {
      const state = createSimMarketState();
      const s: Stock = { ...stock };
      const set = new Set(done);
      for (const o of orders) if (state.execute({ step: 0, at: 100, ...o, civ, doneTechs: set, stock: s }).failure) break;
      return { state, stock: s, fee: resolveSimMarketFee(civ, set) };
    };
    const sarBuy = runSeq('Saracens', [], { food: 0, wood: 0, gold: 300, stone: 0 }, [{ resource: 'Stone', direction: 'buy', lots: 2 }]);
    expect([sarBuy.fee, sarBuy.state.trades.map((t) => t.goldDelta), sarBuy.stock.gold, sarBuy.stock.stone]).toEqual([0.05, [-137, -139], 24, 200]);
    const britBuy = runSeq('Britons', [], { food: 0, wood: 0, gold: 300, stone: 0 }, [{ resource: 'Stone', direction: 'buy', lots: 2 }]);
    const refBrit = calculateMarket({ ...defaultMarketPlan(), civ: 'Britons', stock: { Food: '0', Wood: '0', Gold: '300', Stone: '0' }, orders: [{ resource: 'Stone', direction: 'buy', lots: '2' }] });
    expect([britBuy.stock.gold, britBuy.stock.stone, britBuy.state.failures[0]?.needed]).toEqual([refBrit.stock.Gold, refBrit.stock.Stone, refBrit.failure?.needed]);
    expect(runSeq('Britons', [15], { food: 0, wood: 0, gold: 300, stone: 0 }, [{ resource: 'Stone', direction: 'buy', lots: 2 }]).fee).toBe(0.15);
    expect(runSeq('Hindustanis', [506, 15], { food: 0, wood: 0, gold: 300, stone: 0 }, [{ resource: 'Stone', direction: 'buy', lots: 2 }]).stock).toMatchObject({ gold: 12, stone: 200 });

    const noMkt = simulateBuild(makeOrder([
      { vils: 3, actions: [{ type: 'gather', task: 'hunt', count: 2 }, { type: 'gather', task: 'wood', count: 1 }, { type: 'build', building: 70 }] },
      { vils: 6, actions: [{ type: 'gather', task: 'hunt', count: 2 }, { type: 'gather', task: 'wood', count: 1 }, { type: 'build', building: 68 }, { type: 'build', building: 562 }] },
      { vils: 6, phase: 'feudal-click', actions: [{ type: 'ageUp', age: 2 }] },
      { vils: 6, phase: 'feudal', actions: [{ type: 'marketTrade', resource: 'Stone', direction: 'sell', lots: 1 }] },
    ]), 'Britons', E, {}, { walkTiles: 4, autoHouses: true });
    expect(noMkt.marketFailures?.[0]?.reason).toBe('missing_market');
    const missAnom = noMkt.steps[3]!.anomalies.find((a) => a.type === 'prereq_wait')!;
    expect([prereqDetail(missAnom), bottleneckLabel(missAnom)]).toEqual(['未成交：流程中尚未建造市场', '未成交：流程中尚未建造市场']);

    expect(IRRELEVANT_RES[78]).toBeUndefined();
    expect(checkShape(makeOrder([
      { vils: 3, actions: [{ type: 'gather', task: 'hunt', count: 3 }, { type: 'build', building: 70 }], note: '盖房', houseText: ['盖房'] },
      { vils: 3, phase: 'feudal-click', actions: [{ type: 'ageUp', age: 2 }], note: '点封' },
      { vils: 3, phase: 'feudal', actions: [{ type: 'marketTrade', resource: 'Stone', direction: 'sell', lots: 11 }], note: '超限' },
    ])).some((x) => x.includes('marketTrade'))).toBe(true);
    const withPop = simulateBuild(buildOrders[0]!, 'Britons', E, {}, { walkTiles: 4 }, { includeAgeClickPop: true });
    expect(withPop.ageUps[0]?.clickVils).toBe(buildOrders[0]!.target.vils);
  });

  it('机制注册表、来源原子性、开局可行性（56×8）与时间线布局坐标', () => {
    const MECHS = ['Romans', 'Poles', 'Gurjaras', 'Mapuche', 'Incas', 'Muisca', 'Tupi', 'Chinese', 'Jurchens', 'Portuguese', 'Shu', 'Malians', 'Varangians', 'Tatars', 'Mayans', 'Franks', 'Sicilians', 'Wei', 'Bengalis', 'Armenians', 'Georgians', 'Slavs', 'Khmer'];
    expect([Object.isFrozen(CIV_MECHANISM_KEYS), Object.isFrozen(CIV_NOTES_KEYS)]).toEqual([true, true]);
    expect([...CIV_MECHANISM_KEYS].sort()).toEqual([...MECHS].sort());
    expect([...CIV_NOTES_KEYS].sort()).toEqual(MECHS.filter((c) => !['Portuguese', 'Franks', 'Incas', 'Muisca', 'Tupi'].includes(c)).sort());

    const boom = buildOrders.find((b) => b.id === 'fast-castle-boom')!;
    const bad = structuredClone(E);
    (bad.civEco.Khmer ??= []).push({ source: 'bonus', age: 1, tech: 99999, effects: [{ kind: 'attr', target: 'task:wood', attr: 'workRate', op: 'mul', v: 2 }, { kind: 'not-yet-classified', v: 1 }] });
    expect(simSupport(bad, 'Khmer', buildOrders).supported).toBe(false);
    expect(Object.hasOwn(simulateBuild(boom, 'Generic', E, UPS), 'bonusVillagerEvents')).toBe(false);
    expect(simulateBuild(boom, 'Wei', E, UPS).bonusVillagerEvents!.length).toBeGreaterThan(0);

    const axis = timelineAxis(61);
    expect([axis.minutes, axis.span, axis.pct(-1), axis.pct(60), axis.pct(121), axis.width(80, 60)]).toEqual([2, 120, '0%', '50%', '100%', '0%']);
    expect([timelineAxis(601).every, timelineAxis(1801).every, timelineAxis(0).pct(0)]).toEqual([2, 5, '0%']);
    const main = { from: 20, to: 25, sec: 5, type: 'pop_block', step: 3 };
    const layout = timelineBottleneckLayout([{ from: 4, to: 8, sec: 4, type: 'idle_tc', step: 0 }, { from: 9, to: 12, sec: 3, type: 'prereq_wait', step: 1 }, main, { from: 30, to: 30, sec: 0, type: 'timeout', step: 4 }], main);
    expect([layout.tagged, layout.merged.length]).toEqual([main, 1]);
  });
});
