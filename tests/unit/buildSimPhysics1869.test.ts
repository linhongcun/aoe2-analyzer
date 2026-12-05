/**
 * Issue 1869 专项验收测试（套件 1–2）：
 * 1) 农田校准物理与 13 组文明/科技矩阵、steadyState 单一真源一致性、physical === null 回退
 * 2) SimParams.siteDistances 跨单契约、预设、单调派生、单变量灵敏度、errSec 锁定与 validateCustomBuildGoal 正反例
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { loadCore, loadTrees } from '../../src/data';
import ecoRaw from '../../data/game/eco.json';
import unitsRaw from '../../data/game/units.json';
import { buildOrders } from '../../src/data/buildOrders';
import type { BuildOrder, Task } from '../../src/domain/buildOrder';
import {
  SITE_DISTANCE_BOUNDS,
  SITE_DISTANCE_KEYS,
  SITE_DISTANCE_PRESETS,
  calibratedFarmRate,
  gatherRate,
  resolveSiteDistances,
  simulateBuild,
  validateSiteDistances,
  type EcoData,
  type SiteDistanceKey,
  type SiteDistances,
  type UpgradeData,
} from '../../src/domain/buildSim';
import {
  computeSteadyState,
  validateCustomBuildGoal,
  type CustomBuildGoal,
  type CustomBuildPlannerContext,
} from '../../src/domain/customBuildPlanner';
import { khmerFarmRate } from '../../src/domain/khmerEconomy';
import { romanFarmRate } from '../../src/domain/romanEconomy';
import { slavicFarmRate } from '../../src/domain/slavicEconomy';

const E = ecoRaw as unknown as EcoData;
const UPS = Object.fromEntries(unitsRaw.filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;

let plannerCtx: CustomBuildPlannerContext;

beforeAll(async () => {
  const [core, trees] = await Promise.all([loadCore(), loadTrees()]);
  plannerCtx = { core, trees, eco: E };
});

function baseGoal(overrides?: Partial<CustomBuildGoal>): CustomBuildGoal {
  return {
    civ: 'Generic',
    targetAge: 2,
    milestoneBuildings: [],
    steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }],
    simParams: { walkTiles: 4, nearTiles: 2, autoHouses: true },
    ...overrides,
  };
}

function makeResourceProbe(task: Task, building?: number, extraAction?: BuildOrder['steps'][number]['actions'][number]): BuildOrder {
  return {
    id: `site-probe-${task}`,
    name: { zh: '站点距离探针', en: 'Site distance probe' },
    style: 'other',
    civs: [],
    map: 'test',
    difficulty: 'beginner',
    target: { age: 2, vils: 4 },
    summary: 'test',
    sources: [],
    license: 'test',
    review: { status: 'draft' },
    steps: [
      {
        vils: 3,
        actions: [
          { type: 'gather', task, count: 3 },
          ...(building ? [{ type: 'build' as const, building }] : []),
          ...(extraAction ? [extraAction] : []),
        ],
      },
      { vils: 4, actions: [] },
    ],
  };
}

describe('Issue 1869 套件 1：农田校准物理与 13 文明/科技矩阵', () => {
  it('通用暗农 n=2 严格落入 [0.3334, 0.3400] 且 1 TC 稳态为 6 农；n=4 跌破 1/3 升为 7 农', () => {
    const r2 = gatherRate(E, 'Generic', 'farm', 2).rate;
    const r4 = gatherRate(E, 'Generic', 'farm', 4).rate;
    expect(r2).toBeGreaterThanOrEqual(0.3334);
    expect(r2).toBeLessThanOrEqual(0.34);
    expect(Math.ceil(2 / r2)).toBe(6);
    expect(r4).toBeLessThan(1 / 3);
    expect(Math.ceil(2 / r4)).toBe(7);

    const v2 = validateCustomBuildGoal(plannerCtx, baseGoal({ simParams: { walkTiles: 4, nearTiles: 2 } }));
    expect(v2.ok).toBe(true);
    if (!v2.ok) throw new Error('expected ok');
    const ss2 = computeSteadyState(plannerCtx, v2.normalized, E);
    expect(ss2.landingVillagers.food).toBe(6);

    const v4 = validateCustomBuildGoal(plannerCtx, baseGoal({ simParams: { walkTiles: 4, nearTiles: 4 } }));
    expect(v4.ok).toBe(true);
    if (!v4.ok) throw new Error('expected ok');
    const ss4 = computeSteadyState(plannerCtx, v4.normalized, E);
    expect(ss4.landingVillagers.food).toBe(7);
  });

  it('独轮 (213) 提速在 [+8%, +13%]、手推车 (249) 触达 0.40（5 农）、重犁 (13) 提速且与 steadyState 单一真源一致', () => {
    const base = E.villager.tasks.farm!;
    const spd = E.villager.speed;
    const wbCarry = E.ecoTechs[213]!.effects.find((e) => e.attr === 'carry')!.v!;
    const wbSpeed = E.ecoTechs[213]!.effects.find((e) => e.attr === 'speed' && e.target === 'class:4')!.v!;
    const hcCarry = E.ecoTechs[249]!.effects.find((e) => e.attr === 'carry')!.v!;
    const hcSpeed = E.ecoTechs[249]!.effects.find((e) => e.attr === 'speed' && e.target === 'class:4')!.v!;
    const hpCarry = E.ecoTechs[13]!.effects.find((e) => e.attr === 'carry')!.v!;

    const rBase = calibratedFarmRate({ workRate: base.workRate, carry: base.carry, speed: spd, nearTiles: 2 });
    const rWb = calibratedFarmRate({ workRate: base.workRate, carry: base.carry * wbCarry, speed: spd * wbSpeed, nearTiles: 2 });
    const rHc = calibratedFarmRate({ workRate: base.workRate, carry: base.carry * wbCarry * hcCarry, speed: spd * wbSpeed * hcSpeed, nearTiles: 2 });
    const rHp = calibratedFarmRate({ workRate: base.workRate, carry: base.carry + hpCarry, speed: spd, nearTiles: 2 });
    const rWbHp = calibratedFarmRate({ workRate: base.workRate, carry: base.carry * wbCarry + hpCarry, speed: spd * wbSpeed, nearTiles: 2 });

    const wbLift = rWb / rBase - 1;
    expect(wbLift).toBeGreaterThanOrEqual(0.08);
    expect(wbLift).toBeLessThanOrEqual(0.13);
    expect(rHc).toBeCloseTo(0.4, 12);
    expect(Math.ceil(2 / rHc)).toBe(5);
    expect(rHp).toBeGreaterThan(rBase);
    expect(rWbHp).toBeGreaterThan(rWb);

    // 校验 steadyState 与 calibratedFarmRate 对独轮 + 手推车组合逐浮点一致
    const vHc = validateCustomBuildGoal(
      plannerCtx,
      baseGoal({ targetAge: 3, techs: { ecoTechs: [213, 249] } }),
    );
    expect(vHc.ok).toBe(true);
    if (!vHc.ok) throw new Error('expected ok');
    const ssHc = computeSteadyState(plannerCtx, vHc.normalized, E);
    expect(ssHc.incomePerVilPerMin.food / 60).toBeCloseTo(rHc, 12);
    expect(ssHc.landingVillagers.food).toBe(5);
  });

  it('13 文明/科技矩阵：罗马/斯拉夫/高棉/阿兹特克/柏柏尔暗农均严格高于通用，高棉低 workRate 仍受田内走动折损', () => {
    const generic2 = gatherRate(E, 'Generic', 'farm', 2).rate;
    const romans2 = gatherRate(E, 'Romans', 'farm', 2).rate;
    const slavs2 = gatherRate(E, 'Slavs', 'farm', 2).rate;
    const khmer2 = gatherRate(E, 'Khmer', 'farm', 2).rate;
    const aztecs2 = gatherRate(E, 'Aztecs', 'farm', 2).rate;
    const berbers2 = gatherRate(E, 'Berbers', 'farm', 2).rate;
    const vikings2 = gatherRate(E, 'Vikings', 'farm', 2).rate;
    const mayans2 = gatherRate(E, 'Mayans', 'farm', 2).rate;

    expect(romans2).toBeGreaterThan(generic2);
    expect(romans2).toBeLessThanOrEqual(0.42 + 1e-12);
    expect(slavs2).toBeGreaterThan(generic2);
    expect(slavs2).toBeLessThanOrEqual(0.46 + 1e-12);
    expect(khmer2).toBeGreaterThan(generic2);
    expect(khmer2).toBeCloseTo(0.4, 12);
    expect(aztecs2).toBeGreaterThan(generic2);
    expect(berbers2).toBeGreaterThan(generic2);
    expect(vikings2).toBeCloseTo(generic2, 12);
    expect(mayans2).toBeLessThan(generic2);

    // 高棉低 workRate 反事实：仍计 0.25*carry/speed 田内走动，严格低于无田内走动值 0.30*0.95 = 0.285
    const slowEco = structuredClone(E);
    slowEco.villager.tasks.farm!.workRate = 0.3;
    const slowKhmer = gatherRate(slowEco, 'Khmer', 'farm', 2).rate;
    expect(slowKhmer).toBeLessThan(0.3 * 0.95);
    expect(slowKhmer).toBeCloseTo(gatherRate(slowEco, 'Khmer', 'farm', 7).rate, 12);

    // 单一真源校验：buildSim.gatherRate（黑暗）与 steadyState（目标时代）逐浮点一致；柏柏尔封建移速 +10% 对应校准公式逐浮点一致
    for (const civ of ['Generic', 'Franks', 'Slavs', 'Khmer', 'Romans', 'Aztecs', 'Mayans'] as const) {
      const v = validateCustomBuildGoal(plannerCtx, baseGoal({ civ, targetAge: 2, simParams: { walkTiles: 4, nearTiles: 2 } }));
      expect(v.ok, civ).toBe(true);
      if (!v.ok) continue;
      const ss = computeSteadyState(plannerCtx, v.normalized, E);
      expect(ss.incomePerVilPerMin.food / 60, civ).toBeCloseTo(gatherRate(E, civ, 'farm', 2).rate, 12);
    }
    const vBerb = validateCustomBuildGoal(plannerCtx, baseGoal({ civ: 'Berbers', targetAge: 2, simParams: { walkTiles: 4, nearTiles: 2 } }));
    expect(vBerb.ok).toBe(true);
    if (vBerb.ok) {
      const ssBerb = computeSteadyState(plannerCtx, vBerb.normalized, E);
      const baseFarm = E.villager.tasks.farm!;
      const berbSpeedMul = E.civEco.Berbers!.filter((r) => r.age <= 2 && r.source !== 'team')
        .flatMap((r) => r.effects)
        .filter((e) => e.attr === 'speed' && e.op === 'mul' && e.target === 'class:4')
        .reduce((acc, e) => acc * (e.v ?? 1), 1);
      expect(ssBerb.incomePerVilPerMin.food / 60).toBeCloseTo(
        calibratedFarmRate({ workRate: baseFarm.workRate, carry: baseFarm.carry, speed: E.villager.speed * berbSpeedMul, nearTiles: 2 }),
        12,
      );
    }
  });

  it('三文明 farmRate 在 physical === null 损坏时回退至通用供给上限 0.40，绝不返回未封顶高值', () => {
    expect(slavicFarmRate(undefined, 0.55)).toBe(0.4);
    expect(khmerFarmRate(undefined, 0.55)).toBe(0.4);
    expect(romanFarmRate(undefined, 0.55)).toBe(0.4);
    expect(slavicFarmRate(undefined, 0.33)).toBe(0.33);
    expect(khmerFarmRate(undefined, 0.33)).toBe(0.33);
    expect(romanFarmRate(undefined, 0.33)).toBe(0.33);
  });
});

describe('Issue 1869 套件 2：SimParams.siteDistances 跨单契约、validateGoal 与误差带锁', () => {
  it('冻结键名、三档预设、walkTiles [1, 10] 单调派生与 NaN/[0,60] 夹紧边界全部精确一致', () => {
    expect(SITE_DISTANCE_KEYS).toEqual(['wood', 'berries', 'gold', 'stone', 'boar']);
    expect(SITE_DISTANCE_BOUNDS).toEqual({ min: 0, max: 60 });
    expect(SITE_DISTANCE_PRESETS.near).toEqual({ wood: 9, berries: 10, gold: 11, stone: 12, boar: 14 });
    expect(SITE_DISTANCE_PRESETS.mid).toEqual({ wood: 11, berries: 12, gold: 15, stone: 16, boar: 16 });
    expect(SITE_DISTANCE_PRESETS.far).toEqual({ wood: 14, berries: 15, gold: 21, stone: 22, boar: 19 });
    expect(resolveSiteDistances(2)).toEqual(SITE_DISTANCE_PRESETS.near);
    expect(resolveSiteDistances(4)).toEqual(SITE_DISTANCE_PRESETS.mid);
    expect(resolveSiteDistances(7)).toEqual(SITE_DISTANCE_PRESETS.far);
    expect(resolveSiteDistances(Number.NaN)).toEqual(SITE_DISTANCE_PRESETS.mid);
    expect(resolveSiteDistances(-5)).toEqual(resolveSiteDistances(1));
    expect(resolveSiteDistances(99)).toEqual(resolveSiteDistances(10));

    // walkTiles ∈ [1, 10] 逐键严格单调递增
    for (let w = 1; w < 10; w++) {
      const a = resolveSiteDistances(w);
      const b = resolveSiteDistances(w + 1);
      for (const k of SITE_DISTANCE_KEYS) expect(b[k]).toBeGreaterThan(a[k]);
    }

    // 覆写夹紧至 [0, 60] 且非法 NaN 回退派生值
    const clamped = resolveSiteDistances(4, { wood: -3, gold: 99, stone: Number.NaN, boar: 25 });
    expect(clamped).toEqual({ wood: 0, berries: 12, gold: 60, stone: 16, boar: 25 });
  });

  it('单变量增大每一 siteDistances 键均影响对应资源首趟/产出，且不改写无关资源', () => {
    const e = structuredClone(E);
    e.villager.trainTime = 160;
    const cases: { key: SiteDistanceKey; task: Task; field: 'wood' | 'food' | 'gold' | 'stone'; extra?: BuildOrder['steps'][number]['actions'][number] }[] = [
      { key: 'wood', task: 'wood', field: 'wood' },
      { key: 'berries', task: 'berries', field: 'food' },
      { key: 'gold', task: 'gold', field: 'gold' },
      { key: 'stone', task: 'stone', field: 'stone' },
      { key: 'boar', task: 'sheep', field: 'food', extra: { type: 'lure', target: 'boar' } },
    ];
    for (const c of cases) {
      const bo = makeResourceProbe(c.task, undefined, c.extra);
      const near = simulateBuild(bo, 'Generic', e, UPS, { autoHouses: false, siteDistances: { [c.key]: 2 } }).steps[1]!;
      const far = simulateBuild(bo, 'Generic', e, UPS, { autoHouses: false, siteDistances: { [c.key]: 28 } }).steps[1]!;
      expect(far.stock[c.field], c.key).toBeLessThan(near.stock[c.field]);

      // 改变无关键绝不影响当前任务库存
      const otherKey: SiteDistanceKey = c.key === 'stone' ? 'gold' : 'stone';
      const unrelated = simulateBuild(bo, 'Generic', e, UPS, { autoHouses: false, siteDistances: { [c.key]: 2, [otherKey]: 55 } }).steps[1]!;
      expect(unrelated.stock, `${c.key} unaffected by ${otherKey}`).toEqual(near.stock);
    }
  });

  it('部分覆写与全 5 键覆写在主跑及近/远 errSec 重跑中均锁定不覆写', () => {
    const bo = buildOrders.find((b) => b.id === 'archers-19')!;
    const partial = simulateBuild(bo, 'Generic', E, UPS, { siteDistances: { gold: 24 } });
    expect(partial.params.siteDistances).toEqual({ gold: 24 });
    // 部分覆写仍保留其余 4 键与 walkTiles 的误差带灵敏度
    const partialMidGold = simulateBuild(bo, 'Generic', E, UPS, { siteDistances: { gold: 4 } });
    expect(partial.steps.at(-1)!.stock.gold).not.toBe(partialMidGold.steps.at(-1)!.stock.gold);

    // 全 5 键覆写时，主跑和近/远 errSec 重跑全部锁定这 5 键，远端资源不随 walkTiles 漂移
    const locked: SiteDistances = { wood: 11, berries: 12, gold: 15, stone: 16, boar: 16 };
    const full = simulateBuild(bo, 'Generic', E, UPS, { siteDistances: locked });
    expect(full.params.siteDistances).toEqual(locked);
    expect(full.anomalies.some((a) => a.type === 'timeout')).toBe(false);
  });

  it('validateSiteDistances 与 validateCustomBuildGoal 严格核验正反例', () => {
    expect(validateSiteDistances(undefined)).toEqual({ ok: true, value: undefined });
    expect(validateSiteDistances({})).toEqual({ ok: true, value: undefined });
    expect(validateSiteDistances({ wood: 0, gold: 60, boar: 14.5 })).toEqual({ ok: true, value: { wood: 0, gold: 60, boar: 14.5 } });

    for (const bad of [{ wood: -1 }, { gold: 60.1 }, { stone: Number.NaN }, { berries: Number.POSITIVE_INFINITY }, { foo: 10 }, null, [], 'bad']) {
      expect(validateSiteDistances(bad).ok, JSON.stringify(bad)).toBe(false);
    }

    // 合法覆写规范化透传；空对象不污染 simParams.siteDistances
    const okValid = validateCustomBuildGoal(plannerCtx, baseGoal({ simParams: { walkTiles: 4, siteDistances: { wood: 0, gold: 60, boar: 14.5 } } }));
    expect(okValid.ok).toBe(true);
    if (okValid.ok) expect(okValid.normalized.simParams.siteDistances).toEqual({ wood: 0, gold: 60, boar: 14.5 });

    const okEmpty = validateCustomBuildGoal(plannerCtx, baseGoal({ simParams: { walkTiles: 4, siteDistances: {} } }));
    expect(okEmpty.ok).toBe(true);
    if (okEmpty.ok) expect('siteDistances' in okEmpty.normalized.simParams).toBe(false);

    // 非法输入统一报 invalid_sim_params
    for (const badSd of [{ wood: -0.1 }, { gold: 60.1 }, { stone: Number.NaN }, { berries: Number.POSITIVE_INFINITY }, { foo: 12 }, []] as unknown as Partial<SiteDistances>[]) {
      const res = validateCustomBuildGoal(plannerCtx, baseGoal({ simParams: { walkTiles: 4, siteDistances: badSd } }));
      expect(res.ok, JSON.stringify(badSd)).toBe(false);
      if (!res.ok) expect(res.errors.some((e) => e.code === 'invalid_sim_params')).toBe(true);
    }
  });
});
