/**
 * Issue 1869 专项验收测试（套件 3–6）：
 * 3) walking 状态机、开局找羊 4.0 格、正交转岗丢包/重置、lure boar vs lure deer
 * 4) 6 类投放建筑（562/584/68/1734/1808/2556）三态完工门控（含 1808 排除浆果）
 * 5) 离散搬运首趟滞后、Force Drop 边界与防刷效率证明、高棉 hunt->farm 零残留、跨步行田块绑定与中国开局
 * 6) 8 模板 × 57 文明有限终止、near <= mid <= far、误差带非零与跨工具零漂移
 */
import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import ecoRaw from '../../data/game/eco.json';
import unitsRaw from '../../data/game/units.json';
import { buildOrders } from '../../src/data/buildOrders';
import type { BuildOrder, Task } from '../../src/domain/buildOrder';
import {
  SITE_DISTANCE_PRESETS,
  gatherRate,
  simulateBuild,
  type EcoData,
  type Stock,
  type UpgradeData,
} from '../../src/domain/buildSim';
import {
  DROP_OFF_BERRIES,
  OPENING_SHEEP_SEARCH_TILES,
  hasCompletedDropOff,
  resolveSiteDistances,
  transferDistanceTiles,
} from '../../src/domain/buildSimPhysics';
import { createWorkerPool, WorkerPhase } from '../../src/domain/buildSimWorkers';
import { createNaturalFoodRuntime } from '../../src/domain/customBuildPlanner/naturalFoodRuntime';
import { gatherModel, realCost } from '../../src/domain/realCost';

const E = ecoRaw as unknown as EcoData;
const UPS = Object.fromEntries(unitsRaw.filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;

function makeAlloc(): Record<Task, number> {
  return { sheep: 0, boar: 0, deer: 0, hunt: 0, berries: 0, farm: 0, fish: 0, wood: 0, gold: 0, stone: 0, build: 0 };
}

function makeOrder(steps: BuildOrder['steps'], targetAge: 2 | 3 | 4 = 2): BuildOrder {
  return {
    id: 'calib-1869-probe',
    name: { zh: '物理校准探针', en: 'Calibration probe' },
    style: 'other',
    civs: [],
    map: 'test',
    difficulty: 'beginner',
    target: { age: targetAge, vils: Math.max(...steps.map((s) => s.vils)) },
    summary: 'test',
    sources: [],
    license: 'test',
    review: { status: 'draft' },
    steps,
  };
}

describe('Issue 1869 套件 3：在途状态机、开局找羊、正交转岗与引猪/推鹿', () => {
  it('出生赴远端区按 siteDistances[zone]/speed 计在途零产出；开局找羊 4.0 格仅触发一次', () => {
    const sd = resolveSiteDistances(4);
    const alloc = makeAlloc();
    const pool = createWorkerPool(alloc, sd, 0.8);
    pool.spawn('gold', 0, 0.8);
    expect(pool.workers[0]!.phase).toBe(WorkerPhase.WalkToSite);
    expect(pool.workers[0]!.walkLeft).toBeCloseTo(sd.gold / 0.8, 9);

    // 开局吃羊在 t=0 受 4.0/0.8=5.0s 找羊延迟；t=10s 出生的新牧羊人不再重复扣减
    pool.spawn('sheep', 0, 0.8);
    expect(pool.workers[1]!.phase).toBe(WorkerPhase.WalkToSite);
    expect(pool.workers[1]!.walkLeft).toBeCloseTo(OPENING_SHEEP_SEARCH_TILES / 0.8, 9);
    pool.spawn('sheep', 10, 0.8);
    expect(pool.workers[2]!.phase).toBe(WorkerPhase.Gathering);
    expect(pool.workers[2]!.walkLeft).toBe(0);
    expect(pool.verifyAllocInvariant()).toBe(true);
  });

  it('跨区正交转岗 √(d_A²+d_B²) 耗时且跨资源清包（零瞬移入库）；同区清包复位步态', () => {
    const sd = resolveSiteDistances(4);
    expect(transferDistanceTiles('wood', 'gold', sd)).toBeCloseTo(Math.hypot(sd.wood, sd.gold), 9);
    expect(transferDistanceTiles('tc', 'berries', sd)).toBe(sd.berries);
    expect(transferDistanceTiles('tc', 'tc', sd)).toBe(0);

    const alloc = makeAlloc();
    const pool = createWorkerPool(alloc, sd, 0.8);
    pool.spawn('wood', 20, 0.8);
    const w = pool.workers[0]!;
    w.phase = WorkerPhase.Gathering;
    w.walkLeft = 0;
    w.carried = 7.5;

    // wood -> gold 跨资源跨区转岗：余量 7.5 清零（不入库）且按 √(11²+15²) 走动
    pool.transfer(['wood'], 'gold', 1, 20, 0.8);
    expect(w.carried).toBe(0);
    expect(w.phase).toBe(WorkerPhase.WalkToSite);
    expect(w.walkLeft).toBeCloseTo(Math.hypot(sd.wood, sd.gold) / 0.8, 9);

    // 同区跨资源 hunt -> build -> sheep：清包后步行态复位为 Gathering，不残留无效步时
    pool.spawn('hunt', 20, 0.8);
    const h = pool.workers[1]!;
    h.phase = WorkerPhase.WalkToDrop;
    h.walkLeft = 2.0;
    h.carried = 8;
    pool.transfer(['hunt'], 'build', 1, 20, 0.8);
    expect(h.carried).toBe(0);
    expect(h.phase).toBe(WorkerPhase.Gathering);
    expect(h.walkLeft).toBe(0);
    pool.transfer(['build'], 'sheep', 1, 20, 0.8);
    expect(h.phase).toBe(WorkerPhase.Gathering);
    expect(h.walkLeft).toBe(0);
    expect(pool.verifyAllocInvariant()).toBe(true);
  });

  it('lure boar 严格扣 1 民 2*sd.boar/speed 往返工时；lure deer 严格扣 0 村民工时', () => {
    const e = structuredClone(E);
    e.villager.trainTime = 160;
    const baseBo = makeOrder([
      { vils: 3, actions: [{ type: 'gather', task: 'sheep', count: 3 }] },
      { vils: 4, actions: [] },
    ]);
    const boarBo = makeOrder([
      { vils: 3, actions: [{ type: 'gather', task: 'sheep', count: 3 }, { type: 'lure', target: 'boar' }] },
      { vils: 4, actions: [] },
    ]);
    const deerBo = makeOrder([
      { vils: 3, actions: [{ type: 'gather', task: 'sheep', count: 3 }, { type: 'lure', target: 'deer' }] },
      { vils: 4, actions: [] },
    ]);

    const baseTl = simulateBuild(baseBo, 'Generic', e, UPS, { autoHouses: false });
    const boarTl = simulateBuild(boarBo, 'Generic', e, UPS, { autoHouses: false });
    const deerTl = simulateBuild(deerBo, 'Generic', e, UPS, { autoHouses: false });

    expect(deerTl.steps[1]!.stock.food).toBe(baseTl.steps[1]!.stock.food);
    expect(boarTl.steps[1]!.stock.food).toBeLessThan(baseTl.steps[1]!.stock.food);

    // 单元级精确校验：LureBoar 时长 = 2 * sd.boar / speed 且无候选时不报错
    const sd = resolveSiteDistances(4, { boar: 20 });
    const emptyPool = createWorkerPool(makeAlloc(), sd, 0.8);
    expect(() => emptyPool.startLureBoar(0.8)).not.toThrow();
    const alloc = makeAlloc();
    const pool = createWorkerPool(alloc, sd, 0.8);
    pool.spawn('sheep', 10, 0.8);
    pool.startLureBoar(0.8);
    expect(pool.workers[0]!.phase).toBe(WorkerPhase.LureBoar);
    expect(pool.workers[0]!.walkLeft).toBeCloseTo(40 / 0.8, 9);
  });
});

describe('Issue 1869 套件 4：6 类投放建筑完工门控', () => {
  it('投放建筑 ID 表严格符合固定数据，1808 骡车严禁进入浆果投放表', () => {
    expect(DROP_OFF_BERRIES.includes(1808 as never)).toBe(false);
    expect(hasCompletedDropOff(new Map([[1808, 1]]), 'wood')).toBe(true);
    expect(hasCompletedDropOff(new Map([[1808, 1]]), 'gold')).toBe(true);
    expect(hasCompletedDropOff(new Map([[1808, 1]]), 'stone')).toBe(true);
    expect(hasCompletedDropOff(new Map([[1808, 1]]), 'berries')).toBe(false);
    expect(hasCompletedDropOff(new Map([[1734, 1]]), 'berries')).toBe(true);
    expect(hasCompletedDropOff(new Map([[2556, 1]]), 'wood')).toBe(true);
    expect(hasCompletedDropOff(new Map([[2556, 1]]), 'gold')).toBe(true);
    expect(hasCompletedDropOff(new Map([[2556, 1]]), 'berries')).toBe(true);
  });

  it('562/584/68/1734/1808/2556：无营地远距 < 在建期 < 完工就近节奏，格鲁吉亚 t=0 免费骡车立即可收木/金但不可收浆果', () => {
    const e = structuredClone(E);
    e.villager.trainTime = 160;
    const probeCamp = (civ: string, task: Task, building?: number, buildTime?: number) => {
      const ee = structuredClone(e);
      if (building && buildTime !== undefined) {
        for (const bid of [building, 1734, 1808, 2556]) {
          if (ee.buildings[bid]) ee.buildings[bid] = { ...ee.buildings[bid]!, cost: {}, buildTime };
        }
      }
      const actions: BuildOrder['steps'][number]['actions'] = [{ type: 'gather', task, count: 3 }];
      if (building) actions.push({ type: 'build', building });
      return simulateBuild(makeOrder([{ vils: 3, actions }, { vils: 4, actions: [] }]), civ, ee, UPS, { autoHouses: false }).steps[1]!;
    };

    // 伐木场 562、采矿营地 584、磨坊 68：完工后显著高于无营地，在建期严格低于即时完工
    expect(probeCamp('Generic', 'wood', 562, 1).stock.wood).toBeGreaterThan(probeCamp('Generic', 'wood').stock.wood);
    expect(probeCamp('Generic', 'wood', 562, 1).stock.wood).toBeGreaterThan(probeCamp('Generic', 'wood', 562, 140).stock.wood);
    expect(probeCamp('Generic', 'gold', 584, 1).stock.gold).toBeGreaterThan(probeCamp('Generic', 'gold').stock.gold);
    expect(probeCamp('Generic', 'stone', 584, 1).stock.stone).toBeGreaterThan(probeCamp('Generic', 'stone').stock.stone);
    expect(probeCamp('Generic', 'berries', 68, 1).stock.food).toBeGreaterThan(probeCamp('Generic', 'berries').stock.food);

    // 波兰大庄园 1734（由 build 68 自动映射）：浆果就近交仓生效
    expect(probeCamp('Poles', 'berries', 68, 1).stock.food).toBeGreaterThan(probeCamp('Poles', 'berries').stock.food);

    // 格鲁吉亚 t=0 免费骡车 1808：无显式营地时木/金严格高于通用，但浆果与通用无磨坊相同（1808 不收浆果）
    expect(probeCamp('Georgians', 'wood').stock.wood).toBeGreaterThan(probeCamp('Generic', 'wood').stock.wood);
    expect(probeCamp('Georgians', 'gold').stock.gold).toBeGreaterThan(probeCamp('Generic', 'gold').stock.gold);
    expect(probeCamp('Georgians', 'berries').stock.food).toBe(probeCamp('Generic', 'berries').stock.food);

    // 亚美尼亚需自建骡车 1808（25s）：无营地时木与通用相同，自建 562->1808 完工后严格高于无营地
    expect(probeCamp('Armenians', 'wood').stock.wood).toBe(probeCamp('Generic', 'wood').stock.wood);
    expect(probeCamp('Armenians', 'wood', 562, 1).stock.wood).toBeGreaterThan(probeCamp('Armenians', 'wood').stock.wood);

    // 马普切聚落 2556（由 build 562/584/68 映射）：一栋完工后木/金/果均显著提速
    expect(probeCamp('Mapuche', 'wood', 562, 1).stock.wood).toBeGreaterThan(probeCamp('Mapuche', 'wood').stock.wood);
    expect(probeCamp('Mapuche', 'berries', 68, 1).stock.food).toBeGreaterThan(probeCamp('Mapuche', 'berries').stock.food);
  });
});

describe('Issue 1869 套件 5：离散首趟滞后、Force Drop 防刷效率、跨步行田块绑定与中国开局', () => {
  it('远端新派工人完成首趟交仓前库存严格为初始值（零 0.1s 滴灌），且远端资源禁止 Force Drop', () => {
    const e = structuredClone(E);
    e.villager.trainTime = 25;
    for (const [task, field, initial] of [
      ['wood', 'wood', 200],
      ['gold', 'gold', 100],
      ['stone', 'stone', 200],
    ] as const) {
      const bo = makeOrder([{ vils: 3, actions: [{ type: 'gather', task, count: 3 }] }, { vils: 4, actions: [] }]);
      const step = simulateBuild(bo, 'Generic', e, UPS, { autoHouses: false }).steps[1]!;
      expect(step.stock[field], task).toBe(initial);
    }

    // 远端 wood/gold/stone/berries 严禁被 tryForceDropFood 强交
    const sd = resolveSiteDistances(4);
    const pool = createWorkerPool(makeAlloc(), sd, 0.8);
    pool.ensureCache(() => ({ fillRate: 0.35, carryCap: 10, dropSec: 5, directDeposit: false }));
    for (const t of ['wood', 'gold', 'stone', 'berries'] as const) {
      pool.spawn(t, 20, 0.8);
      const w = pool.workers.at(-1)!;
      w.phase = WorkerPhase.Gathering;
      w.walkLeft = 0;
      w.carried = 9;
    }
    const stock: Stock = { food: 45, wood: 0, gold: 0, stone: 0 };
    const ok = pool.tryForceDropFood({ food: 50, wood: 0, gold: 0, stone: 0 }, stock, 0, (_t, r, amt) => {
      stock[r] += amt;
    });
    expect(ok).toBe(false);
    expect(stock.food).toBe(45);
  });

  it('Force Drop 严格补足 2*dropSec 往返，高频部分强交总产出严格 <= 常规满包循环', () => {
    const sd = resolveSiteDistances(4);
    const simulateLoop = (forceEverySec: number | null) => {
      const pool = createWorkerPool(makeAlloc(), sd, 0.8);
      pool.ensureCache(() => ({ fillRate: 0.33, carryCap: 10, dropSec: 2.5, directDeposit: false }));
      pool.spawn('sheep', 10, 0.8);
      let total = 0;
      const deposit = (_t: Task, _r: 'food' | 'wood' | 'gold' | 'stone', amt: number) => {
        total += amt;
      };
      for (let tick = 1; tick <= 3000; tick++) {
        pool.tickWorkers(0.1, deposit);
        if (forceEverySec !== null && tick % Math.round(forceEverySec * 10) === 0) {
          const fakeStock: Stock = { food: 0, wood: 0, gold: 0, stone: 0 };
          pool.tryForceDropFood({ food: 5, wood: 0, gold: 0, stone: 0 }, fakeStock, 0, (t, r, amt) => {
            fakeStock[r] += amt;
            deposit(t, r, amt);
          });
        }
      }
      // 含在手未交仓余量，消除末刻恰好强交清空尾包的相位边界，证明净产率严格 <= 满包循环
      return total + pool.workers[0]!.carried;
    };
    const normal = simulateLoop(null);
    for (const period of [5, 10, 15, 20]) {
      expect(simulateLoop(period), `force every ${period}s`).toBeLessThanOrEqual(normal + 1e-6);
    }

    // 高棉 hunt -> farm 转岗清包，避免幽灵携带参与强交
    const khPool = createWorkerPool(makeAlloc(), sd, 0.8);
    khPool.ensureCache((task) => ({ fillRate: 0.4, carryCap: 10, dropSec: task === 'farm' ? 0 : 2.5, directDeposit: task === 'farm' }));
    khPool.spawn('hunt', 10, 0.8);
    khPool.workers[0]!.carried = 8;
    khPool.transfer(['hunt'], 'farm', 1, 10, 0.8);
    expect(khPool.workers[0]!.carried).toBe(0);
  });

  it('自定义模式 alloc.farm > activePlots（3 农 1 田）跨步行周期锁定 ownerWorkerId：单田实产率 <= 0.3400/s 且耗尽 >= 510s，耗尽自动回交残包', () => {
    const sd = resolveSiteDistances(4);
    const alloc = makeAlloc();
    const pool = createWorkerPool(alloc, sd, 0.8);
    const farmFood = 175;
    const rt = createNaturalFoodRuntime(
      {
        sheep: 0,
        boar: 0,
        berries: 0,
        deerCount: 0,
        animalFood: { sheep: 100, boar: 340, deer: 140 },
        forageBushFood: 125,
        decay: { sheep: 0, boar: 0, berries: 0, deer: 0 },
      },
      {
        woodCost: 60,
        buildTime: 15,
        baseCapacity: farmFood,
        techAdds: {},
        upgradeMultiplier: 1,
        pendingReason: null,
      },
    );
    rt.addFarmPlot(new Set(), 0);

    const base = E.villager.tasks.farm!;
    const effRate = gatherRate(E, 'Generic', 'farm', 2).rate;
    const dropSec = (2 + 1.0) / E.villager.speed;
    const cycleSec = base.carry / effRate;
    const fillRate = base.carry / Math.max(1e-9, cycleSec - 2 * dropSec);
    pool.ensureCache(() => ({ fillRate, carryCap: base.carry, dropSec, directDeposit: false }));

    for (let i = 0; i < 3; i++) pool.spawn('farm', 10, 0.8);
    let deposited = 0;
    let depletedAt = -1;
    let lastDepositAt = -1;
    const built = new Map<number, number>([[109, 1]]);
    for (let tick = 1; tick <= 7000; tick++) {
      const t = tick * 0.1;
      pool.tickWorkers(
        0.1,
        (_task, _res, amt) => {
          deposited += amt;
          lastDepositAt = t;
        },
        {
          drawNatural: (task, want) => rt.drawNaturalSingle(task, want, 1, 1, 1, 3, built, t),
          drawFarm: (workerId, want) => {
            const res = rt.drawFarmSingle(workerId, want);
            if (res.depleted && depletedAt < 0) depletedAt = t;
            return res;
          },
          releaseFarmPlot: (workerId) => rt.releaseFarmPlot(workerId),
        },
      );
    }
    expect(depletedAt).toBeGreaterThanOrEqual(510);
    expect(lastDepositAt).toBeGreaterThan(depletedAt);
    expect(deposited).toBeGreaterThan(farmFood - 0.5);
    expect(deposited).toBeLessThanOrEqual(farmFood + 1e-6);
    expect(deposited / lastDepositAt).toBeLessThanOrEqual(0.34);
  });

  it('中国 0 起始食物 + 织布机开局在物理校准下维持合理 TC 空闲（<= 15s）且顺利到封建', () => {
    const bo = makeOrder([
      { vils: 6, actions: [{ type: 'gather', task: 'sheep', count: 6 }, { type: 'research', tech: 22 }] },
      { vils: 8, actions: [{ type: 'gather', task: 'sheep', count: 2 }] },
      { vils: 11, actions: [{ type: 'gather', task: 'wood', count: 3 }, { type: 'build', building: 562 }] },
      { vils: 15, actions: [{ type: 'gather', task: 'berries', count: 4 }, { type: 'build', building: 68 }] },
      { vils: 20, phase: 'feudal-click', actions: [{ type: 'gather', task: 'boar', count: 5 }, { type: 'ageUp', age: 2 }] },
      { vils: 20, phase: 'feudal', actions: [] },
    ]);
    const tl = simulateBuild(bo, 'Chinese', E, UPS);
    expect(tl.anomalies.some((a) => a.type === 'timeout')).toBe(false);
    expect(tl.tcIdleTotal).toBeLessThanOrEqual(15);
    expect(tl.ageUps.some((a) => a.age === 'feudal')).toBe(true);
  });
});

describe('Issue 1869 套件 6：全量 8×57 回归、误差带单调性与跨工具零漂移', () => {
  it('8 模板 × 57（56 文明 + Generic）100% 有限终止、零 timeout、全部到达目标时代', () => {
    const allCivs = ['Generic', ...civs.map((c) => c.en)];
    expect(allCivs).toHaveLength(57);
    const targetName = { 2: 'feudal', 3: 'castle', 4: 'imperial' } as const;
    for (const civ of allCivs) {
      for (const bo of buildOrders) {
        const tl = simulateBuild(bo, civ, E, UPS);
        expect(tl.anomalies.some((a) => a.type === 'timeout'), `${civ}/${bo.id} timeout`).toBe(false);
        const want = targetName[bo.target.age as 2 | 3 | 4];
        expect(tl.ageUps.some((a) => a.age === want), `${civ}/${bo.id} reach ${want}`).toBe(true);
      }
    }
  }, 30_000);

  it('通用 scouts-18、archers-19、fast-castle-knights 满足 near <= mid <= far 且默认无覆写时误差带非零', () => {
    for (const id of ['scouts-18', 'archers-19', 'fast-castle-knights'] as const) {
      const bo = buildOrders.find((b) => b.id === id)!;
      const near = simulateBuild(bo, 'Generic', E, UPS, { walkTiles: 2, nearTiles: 1, siteDistances: SITE_DISTANCE_PRESETS.near });
      const mid = simulateBuild(bo, 'Generic', E, UPS);
      const far = simulateBuild(bo, 'Generic', E, UPS, { walkTiles: 7, nearTiles: 4, siteDistances: SITE_DISTANCE_PRESETS.far });
      const nLast = near.ageUps.at(-1)!.reachAt;
      const mLast = mid.ageUps.at(-1)!.reachAt;
      const fLast = far.ageUps.at(-1)!.reachAt;
      expect(nLast, id).toBeLessThanOrEqual(mLast);
      expect(mLast, id).toBeLessThanOrEqual(fLast);
      if (id !== 'fast-castle-knights') {
        const band = mid.ageUps.at(-1)!.errSec;
        expect(band.early + band.late, `${id} errSec`).toBeGreaterThan(0);
      }
    }
  });

  it('跨工具零漂移隔离：realCost 保持独立农田基准不受 buildSim 校准影响', () => {
    const g = gatherModel(1, '');
    expect(g.rate.farm).toBeCloseTo(E.villager.tasks.farm!.workRate, 6);
    const rc = realCost({ Food: 50 }, g);
    expect(rc.total).toBeGreaterThan(0);
  });
});
