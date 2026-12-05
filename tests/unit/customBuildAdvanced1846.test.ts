import { beforeAll, describe, expect, it } from 'vitest';
import ecoRaw from '../../data/game/eco.json';
import { loadCore, loadTrees } from '../../src/data';
import type { EcoData } from '../../src/domain/buildSim';
import {
  planCustomBuild,
  validateCustomBuildGoal,
  type CustomBuildGoal,
  type CustomBuildPlannerContext,
} from '../../src/domain/customBuildPlanner';

let ctx: CustomBuildPlannerContext;
const eco = ecoRaw as unknown as EcoData;

beforeAll(async () => {
  ctx = { core: await loadCore(), trees: await loadTrees(), eco };
});

describe('issue 1846 自定义规划器：市场买卖、封建过渡与第 4 时代直帝', () => {
  it('市场策略校验与孟加拉买石拍堡 / 卖初始石抢升城闭环', () => {
    // 卖初始石与城堡互斥；自定义超 4 项或超 10 手拦截
    const badSell = validateCustomBuildGoal(ctx, {
      civ: 'Bengalis',
      targetAge: 3,
      milestoneBuildings: [{ buildingId: 82, count: 1 }],
      market: { strategy: 'sell-stone-fast-castle', sellStoneLots: 2 },
    });
    expect(badSell.ok).toBe(false);
    if (!badSell.ok) expect(badSell.errors.some((e) => e.code === 'invalid_market')).toBe(true);

    const badOver10 = validateCustomBuildGoal(ctx, {
      civ: 'Saracens',
      targetAge: 3,
      market: {
        strategy: 'custom',
        orders: [
          { timing: 'feudal-market', resource: 'Stone', direction: 'sell', lots: 5 },
          { timing: 'castle-research', resource: 'Food', direction: 'buy', lots: 4 },
          { timing: 'castle-arrival', resource: 'Wood', direction: 'buy', lots: 2 },
        ],
      },
    });
    expect(badOver10.ok).toBe(false);
    if (!badOver10.ok) expect(badOver10.errors.some((e) => e.code === 'invalid_market')).toBe(true);

    // 孟加拉买 2 手石拍堡（仅需采 250 石 + 初始 200 石 + 买 200 石 = 650 石）
    const bengBuy = planCustomBuild(ctx, {
      civ: 'Bengalis',
      targetAge: 3,
      milestoneBuildings: [{ buildingId: 82, count: 1 }],
      steadyProduction: [
        { unitId: 83, buildingId: 109, count: 1 },
        { unitId: 1759, buildingId: 82, count: 1 },
      ],
      techs: { loom: 'dark', ecoTechs: [202] },
      market: { strategy: 'buy-stone-castle', buyStoneLots: 2 },
    });
    expect(bengBuy.status).toBe('feasible');
    expect(bengBuy.timeline?.marketTrades?.length).toBe(2);
    expect(bengBuy.milestones?.marketSummary?.executedLots).toBe(2);
    expect(bengBuy.milestones?.marketSummary?.netDelta.stone).toBe(200);

    // 萨拉森卖 2 手石 + 买 1 手食直城双马厩骑士
    const sarSell = planCustomBuild(ctx, {
      civ: 'Saracens',
      targetAge: 3,
      milestoneBuildings: [{ buildingId: 101, count: 2 }],
      steadyProduction: [
        { unitId: 83, buildingId: 109, count: 1 },
        { unitId: 38, buildingId: 101, count: 2 },
      ],
      techs: { loom: 'dark', ecoTechs: [202] },
      market: { strategy: 'sell-stone-fast-castle', sellStoneLots: 2, buyFoodLots: 1 },
    });
    expect(sarSell.status).toBe('feasible');
    expect(sarSell.timeline?.marketTrades?.length).toBe(3);
    expect(sarSell.timeline?.marketTrades![0]!.fee).toBe(0.05);
    expect(sarSell.milestones?.marketSummary?.netDelta.stone).toBe(-200);
    expect(sarSell.milestones?.marketSummary?.netDelta.food).toBe(100);
    expect(sarSell.milestones?.marketSummary?.netDelta.gold).toBe(125);
  });

  it('封建进攻转城堡：1 马厩 4 斥候与 1 靶场 6 弓手四节点里程碑 + 同兵种零污染 + 美洲无斥候', () => {
    // 美洲文明拦截 448 斥候骑兵，允许 751 鹰斥候
    const aztecScout = validateCustomBuildGoal(ctx, {
      civ: 'Aztecs',
      targetAge: 3,
      feudalTransition: { unitId: 448, buildingId: 101, buildingCount: 1, count: 4 },
    });
    expect(aztecScout.ok).toBe(false);
    const aztecEagle = validateCustomBuildGoal(ctx, {
      civ: 'Aztecs',
      targetAge: 3,
      feudalTransition: { unitId: 751, buildingId: 12, buildingCount: 1, count: 3 },
    });
    expect(aztecEagle.ok).toBe(true);

    // 法兰克 1 马厩 4 斥候转城堡双马厩骑士
    const franksFt = planCustomBuild(ctx, {
      civ: 'Franks',
      targetAge: 3,
      milestoneBuildings: [{ buildingId: 101, count: 2 }],
      steadyProduction: [
        { unitId: 83, buildingId: 109, count: 1 },
        { unitId: 38, buildingId: 101, count: 2 },
      ],
      techs: { loom: 'dark', ecoTechs: [202, 14] },
      feudalTransition: { unitId: 448, buildingId: 101, buildingCount: 1, count: 4 },
    });
    expect(franksFt.status, JSON.stringify(franksFt.blockers)).toBe('feasible');
    const ftM = franksFt.milestones?.feudalTransition;
    expect(ftM).not.toBeNull();
    expect(ftM?.completedCount).toBe(4);
    expect(ftM?.lastUnitQueuedAt).not.toBeNull();
    expect(ftM?.castleClickAt).not.toBeNull();
    expect(ftM?.lastUnitDoneAt).not.toBeNull();
    expect(ftM?.castleReachAt).not.toBeNull();
    expect(franksFt.milestones?.castleReach?.pop.military).toBe(5); // 1 开局斥候 + 4 新训斥候

    // 同一兵种（封建 6 步弓手 4 转城堡双靶场步弓手 4）：过渡兵零污染 productionBatches 与 firstUnitDoneAt（R2 P2-2）
    const sameUnit = planCustomBuild(ctx, {
      civ: 'Britons',
      targetAge: 3,
      milestoneBuildings: [{ buildingId: 87, count: 2 }],
      steadyProduction: [
        { unitId: 83, buildingId: 109, count: 1 },
        { unitId: 4, buildingId: 87, count: 2 },
      ],
      techs: { loom: 'dark', ecoTechs: [202] },
      feudalTransition: { unitId: 4, buildingId: 87, buildingCount: 1, count: 6 },
    });
    expect(sameUnit.status, JSON.stringify(sameUnit.blockers)).toBe('feasible');
    expect(sameUnit.trace?.transitionBatches?.length).toBe(6);
    expect(sameUnit.milestones?.feudalTransition?.completedCount).toBe(6);
    expect(sameUnit.milestones?.firstUnitDoneAt).toBeGreaterThanOrEqual(sameUnit.milestones!.castleReach!.at);
    expect(sameUnit.milestones?.castleReach?.pop.military).toBe(7); // 1 开局斥候 + 6 新训弓手，不重复计数
  });

  it('第 4 时代直帝：土耳其免费化学、非土耳其火药 P0-1/P0-2 闭环、波希米亚城堡/帝王火药门槛、印度斯坦 506 与格鲁吉亚边界', () => {
    // 波希米亚城堡时代可训火枪手 5，但严格拦截手推炮 36 与榴弹炮 1709
    expect(
      validateCustomBuildGoal(ctx, {
        civ: 'Bohemians',
        targetAge: 3,
        steadyProduction: [{ unitId: 5, buildingId: 87, count: 1 }],
      }).ok,
    ).toBe(true);
    expect(
      validateCustomBuildGoal(ctx, {
        civ: 'Bohemians',
        targetAge: 3,
        steadyProduction: [{ unitId: 36, buildingId: 49, count: 1 }],
      }).ok,
    ).toBe(false);
    expect(
      validateCustomBuildGoal(ctx, {
        civ: 'Bohemians',
        targetAge: 3,
        steadyProduction: [{ unitId: 1709, buildingId: 49, count: 1 }],
      }).ok,
    ).toBe(false);

    // 印度斯坦大干道 506 需要城堡 82
    expect(
      validateCustomBuildGoal(ctx, {
        civ: 'Hindustanis',
        targetAge: 3,
        techs: { ecoTechs: [506] },
      }).ok,
    ).toBe(false);
    expect(
      validateCustomBuildGoal(ctx, {
        civ: 'Hindustanis',
        targetAge: 3,
        milestoneBuildings: [{ buildingId: 82, count: 1 }],
        techs: { ecoTechs: [506] },
      }).ok,
    ).toBe(true);

    // 土耳其直帝火枪手 + 手推炮（到帝免费化学 47，默认 team=false）
    const t0 = performance.now();
    const turks = planCustomBuild(ctx, {
      civ: 'Turks',
      targetAge: 4,
      milestoneBuildings: [
        { buildingId: 87, count: 1 },
        { buildingId: 49, count: 1 },
      ],
      steadyProduction: [
        { unitId: 83, buildingId: 109, count: 1 },
        { unitId: 5, buildingId: 87, count: 1 },
        { unitId: 36, buildingId: 49, count: 1 },
      ],
      techs: { loom: 'dark', ecoTechs: [202, 203] },
    });
    const turksMs = performance.now() - t0;
    expect(turks.status, JSON.stringify(turks.blockers)).toBe('feasible');
    expect(turks.milestones?.fastImperial?.chemistryFree).toBe(true);
    expect(turks.milestones?.fastImperial?.chemistryReadyAt).toBe(turks.milestones?.imperialReach?.at);
    expect(turks.milestones?.fastImperial?.firstUnitDoneAt).not.toBeNull();
    expect(turks.iterations).toBeLessThanOrEqual(16);
    expect(turksMs).toBeLessThan(1500);

    // 非土耳其直帝火药（西班牙火枪手 5 + 手推炮 36）：完整研究化学 47 并达成 feasible（P0-1 / P0-2 闭环）
    const spanish = planCustomBuild(ctx, {
      civ: 'Spanish',
      targetAge: 4,
      milestoneBuildings: [
        { buildingId: 87, count: 1 },
        { buildingId: 49, count: 1 },
      ],
      steadyProduction: [
        { unitId: 83, buildingId: 109, count: 1 },
        { unitId: 5, buildingId: 87, count: 1 },
        { unitId: 36, buildingId: 49, count: 1 },
      ],
      techs: { loom: 'dark', ecoTechs: [202, 203] },
    });
    expect(spanish.status, JSON.stringify(spanish.blockers)).toBe('feasible');
    expect(spanish.milestones?.fastImperial?.chemistryRequired).toBe(true);
    expect(spanish.milestones?.fastImperial?.chemistryFree).toBe(false);
    expect(spanish.milestones?.fastImperial?.chemistryReadyAt).toBeGreaterThan(spanish.milestones!.imperialReach!.at);
    expect(spanish.milestones?.steadyWindowVerified).toBe(true);

    // 勾选行会 15 但未启市场策略 -> 自动补建市场 84；双人锯 221 + 轮作 12 说明
    const guildsImp = planCustomBuild(ctx, {
      civ: 'Byzantines',
      targetAge: 4,
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }],
      techs: { loom: 'dark', ecoTechs: [202, 221, 15, 12] },
    });
    expect(guildsImp.status, JSON.stringify(guildsImp.blockers)).toBe('feasible');
    expect(guildsImp.timeline?.buildingsDone.some((b) => b.building === 84)).toBe(true);
    expect(guildsImp.feasibilityNotes.some((n) => n.includes('轮作'))).toBe(true);

    // 亚美尼亚普通直帝默认 209 + 49 避开强化教堂；格鲁吉亚火枪手因 researchSites 不含化学 47 合法降级
    const armImp = planCustomBuild(ctx, {
      civ: 'Armenians',
      targetAge: 4,
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }],
      techs: { loom: 'dark', ecoTechs: [202] },
    });
    expect(armImp.status, JSON.stringify(armImp.blockers)).toBe('feasible');
    expect(armImp.civSupport?.supported).toBe(true);

    const geoHc = planCustomBuild(ctx, {
      civ: 'Georgians',
      targetAge: 4,
      milestoneBuildings: [{ buildingId: 87, count: 1 }],
      steadyProduction: [
        { unitId: 83, buildingId: 109, count: 1 },
        { unitId: 5, buildingId: 87, count: 1 },
      ],
      techs: { loom: 'dark', ecoTechs: [202] },
    });
    expect(geoHc.civSupport?.degradedToGenericEco).toBe(true);

    // 孟加拉直帝：城堡 +2 与帝王 +2 赠村均生效
    const bengImp = planCustomBuild(ctx, {
      civ: 'Bengalis',
      targetAge: 4,
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }],
      techs: { loom: 'dark', ecoTechs: [202] },
    });
    expect(bengImp.status, JSON.stringify(bengImp.blockers)).toBe('feasible');
    expect((bengImp.timeline?.bonusVillagerEvents ?? []).reduce((s, e) => s + e.count, 0)).toBeGreaterThanOrEqual(4);

    // 24 轮不可行直帝最坏性能 <= 1500ms
    const tBad = performance.now();
    const infeasibleGoal: CustomBuildGoal = {
      civ: 'Generic',
      targetAge: 4,
      milestoneBuildings: [{ buildingId: 82, count: 2 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }],
      overrides: { feudalClickVils: 15, feudalAddedVils: 0, castleAddedVils: 0 },
    };
    const badRes = planCustomBuild(ctx, infeasibleGoal);
    expect(badRes.status).toBe('infeasible');
    expect(performance.now() - tBad).toBeLessThan(1500);
  });
});
