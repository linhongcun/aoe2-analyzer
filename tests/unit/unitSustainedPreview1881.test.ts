import { beforeAll, describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { civByEn, loadTrees } from '../../src/data';
import { displayUnitAge } from '../../src/domain/availabilityAge';
import { formatProductionNumber, ratePerMinute } from '../../src/domain/formatTime';
import { CUMAN_MERCENARY_KIPCHAK_ID } from '../../src/domain/gameIds';
import { calculateProduction, decodeProduction, encodeProduction, PRODUCTION_RES } from '../../src/domain/production';
import { gatherModel, RES_TASK } from '../../src/domain/realCost';
import type { Trees, Unit } from '../../src/domain/types';
import { computeUnitSustainedPreview, PRODUCTION_PREVIEW_RES_TASK } from '../../src/domain/unitSustainedPreview';

let trees: Trees;

beforeAll(async () => {
  trees = await loadTrees();
});

const unitOf = (id: number): Unit => {
  const u = CORE.unitById[id];
  if (!u) throw new Error(`Missing unit ${id}`);
  return u;
};

describe('#1881 单位详情右栏单建筑持续出兵所需村民纯领域计算', () => {
  it('导出固定资源工种映射（农田 / 伐木 / 采金 / 采石）', () => {
    expect(PRODUCTION_PREVIEW_RES_TASK).toEqual({
      Food: '农田',
      Wood: '伐木',
      Gold: '采金',
      Stone: '采石',
    });
  });

  it('单文明专属单位未传 context 时自动锁定唯一文明，结果与 calculateProduction 逐位一致', () => {
    const u = unitOf(1699); // 弗拉芒民兵（勃艮第，封建时代，兵营）
    const preview = computeUnitSustainedPreview({
      u,
      core: CORE,
      trees,
      canTrain: false,
      isAlternateForm: false,
    });
    expect(preview?.kind).toBe('ready');
    if (!preview || preview.kind !== 'ready') return;

    expect(preview.mode).toBe('civ');
    expect(preview.civEn).toBe('Burgundians');
    expect(preview.civZh).toBe('勃艮第');
    expect(preview.age).toBe(2);
    expect(preview.ageLabel).toBe('封建时代');
    expect(preview.buildingId).toBe(12);
    expect(preview.buildingName).toBe('兵营');
    expect(preview.unlockTechId).toBeNull();
    expect(preview.unlockTechName).toBeNull();
    expect(preview.total).toBe(11);
    expect(preview.resources.map((r) => [r.key, r.taskLabel, r.rounded])).toEqual([
      ['Food', '农田', 5],
      ['Gold', '采金', 6],
    ]);
    expect(preview.hasEcoWarnings).toBe(false);
    expect(preview.productionConfig).not.toBeNull();

    const direct = calculateProduction({ core: CORE, trees }, preview.productionConfig!);
    expect(direct.errors).toEqual([]);
    expect(preview.total).toBe(direct.total);
    expect(preview.productionHref).toBe(`/production?${encodeProduction(preview.productionConfig!)}`);
    expect(preview.productionHref).toContain('civ=Burgundians');
    expect(preview.productionHref).toContain('age=2');
    expect(preview.productionHref).toContain('rows=1699%3A12%3A1');

    const decoded = decodeProduction(preview.productionHref.slice('/production'.length));
    expect(decoded.errors).toEqual([]);
    expect(decoded.config).toEqual(preview.productionConfig);
  });

  it('法兰克骑士与 calculateProduction 逐位对齐并识别未计入经济机制告警', () => {
    const u = unitOf(38);
    const franks = civByEn('Franks')!;
    const preview = computeUnitSustainedPreview({
      u,
      core: CORE,
      trees,
      context: franks,
      canTrain: true,
      isAlternateForm: false,
    });
    expect(preview?.kind).toBe('ready');
    if (!preview || preview.kind !== 'ready') return;

    const direct = calculateProduction({ core: CORE, trees }, preview.productionConfig!);
    expect(direct.errors).toEqual([]);
    expect(preview.mode).toBe('civ');
    expect(preview.civEn).toBe('Franks');
    expect(preview.civZh).toBe('法兰克');
    expect(preview.age).toBe(3);
    expect(preview.buildingId).toBe(101);
    expect(preview.buildingName).toBe('马厩');
    expect(preview.total).toBe(14);
    expect(preview.total).toBe(direct.total);
    expect(preview.resources.map((r) => [r.key, r.rounded])).toEqual([
      ['Food', 5],
      ['Gold', 9],
    ]);
    expect(preview.hasEcoWarnings).toBe(true);
    expect(direct.warnings.length).toBeGreaterThan(0);
  });

  it('成对训练单位（图皮 2579）沿用 production.ts 原口径不翻倍不拆半，暴露 trainCount 与 perMinute', () => {
    const u = unitOf(2579);
    const tupi = civByEn('Tupi')!;
    const autoPreview = computeUnitSustainedPreview({
      u,
      core: CORE,
      trees,
      canTrain: false,
      isAlternateForm: false,
    });
    const explicitPreview = computeUnitSustainedPreview({
      u,
      core: CORE,
      trees,
      context: tupi,
      canTrain: true,
      isAlternateForm: false,
    });
    expect(autoPreview).toEqual(explicitPreview);
    expect(explicitPreview?.kind).toBe('ready');
    if (!explicitPreview || explicitPreview.kind !== 'ready') return;

    const direct = calculateProduction({ core: CORE, trees }, explicitPreview.productionConfig!);
    expect(direct.errors).toEqual([]);
    expect(explicitPreview.buildingName).toBe('城堡');
    expect(explicitPreview.total).toBe(17);
    expect(explicitPreview.total).toBe(direct.total);
    expect(explicitPreview.resources.map((r) => [r.key, r.taskLabel, r.rounded])).toEqual([
      ['Wood', '伐木', 8],
      ['Gold', '采金', 9],
    ]);
    expect(explicitPreview.trainCount).toBe(2);
    expect(explicitPreview.perMinute).toBeCloseTo(direct.lines[0]!.perMinute, 10);
    expect(formatProductionNumber(explicitPreview.perMinute)).toBe('6.67');
  });

  it('火药与条件建筑解锁门控自动补入必需前置科技且计算零报错', () => {
    // 土耳其火枪手：化学 47
    const hc = unitOf(5);
    const turks = civByEn('Turks')!;
    const turksHc = computeUnitSustainedPreview({
      u: hc,
      core: CORE,
      trees,
      context: turks,
      canTrain: true,
      isAlternateForm: false,
    });
    expect(turksHc?.kind).toBe('ready');
    if (!turksHc || turksHc.kind !== 'ready') return;
    expect(turksHc.age).toBe(4);
    expect(turksHc.buildingId).toBe(87);
    expect(turksHc.buildingName).toBe('靶场');
    expect(turksHc.unlockTechId).toBe(47);
    expect(turksHc.unlockTechName).toBe('化学');
    expect(turksHc.total).toBe(10);
    expect(turksHc.resources.map((r) => [r.key, r.rounded])).toEqual([
      ['Food', 4],
      ['Gold', 6],
    ]);
    expect(turksHc.productionHref).toContain('civ=Turks');
    expect(turksHc.productionHref).toContain('techs=47');
    expect(turksHc.productionHref).toContain('rows=5%3A87%3A1');
    expect(calculateProduction({ core: CORE, trees }, turksHc.productionConfig!).errors).toEqual([]);

    // 波希米亚火枪手：城堡时代提前解锁 + 化学 47
    const bohemians = civByEn('Bohemians')!;
    const bohHc = computeUnitSustainedPreview({
      u: hc,
      core: CORE,
      trees,
      context: bohemians,
      canTrain: true,
      isAlternateForm: false,
    });
    expect(bohHc?.kind).toBe('ready');
    if (bohHc?.kind === 'ready') {
      expect(bohHc.age).toBe(3);
      expect(bohHc.unlockTechId).toBe(47);
      expect(bohHc.unlockTechName).toBe('化学');
      expect(calculateProduction({ core: CORE, trees }, bohHc.productionConfig!).errors).toEqual([]);
    }

    // 哥特兵营近卫军 759：自动补 16 无政府；城堡近卫军 41 无需前置
    const barracksHuskarl = computeUnitSustainedPreview({
      u: unitOf(759),
      core: CORE,
      trees,
      canTrain: false,
      isAlternateForm: false,
    });
    expect(barracksHuskarl?.kind).toBe('ready');
    if (barracksHuskarl?.kind === 'ready') {
      expect(barracksHuskarl.buildingId).toBe(12);
      expect(barracksHuskarl.buildingName).toBe('兵营');
      expect(barracksHuskarl.unlockTechId).toBe(16);
      expect(barracksHuskarl.unlockTechName).toBe('无政府');
      expect(barracksHuskarl.productionHref).toContain('techs=16');
      expect(calculateProduction({ core: CORE, trees }, barracksHuskarl.productionConfig!).errors).toEqual([]);
    }

    const castleHuskarl = computeUnitSustainedPreview({
      u: unitOf(41),
      core: CORE,
      trees,
      canTrain: false,
      isAlternateForm: false,
    });
    expect(castleHuskarl?.kind).toBe('ready');
    if (castleHuskarl?.kind === 'ready') {
      expect(castleHuskarl.buildingId).toBe(82);
      expect(castleHuskarl.unlockTechId).toBeNull();
    }

    // 匈奴马厩答刺罕 886：自动补 483 掠夺者
    const stableTarkan = computeUnitSustainedPreview({
      u: unitOf(886),
      core: CORE,
      trees,
      canTrain: false,
      isAlternateForm: false,
    });
    expect(stableTarkan?.kind).toBe('ready');
    if (stableTarkan?.kind === 'ready') {
      expect(stableTarkan.buildingId).toBe(101);
      expect(stableTarkan.buildingName).toBe('马厩');
      expect(stableTarkan.unlockTechId).toBe(483);
      expect(stableTarkan.unlockTechName).toBe('掠夺者');
      expect(stableTarkan.productionHref).toContain('techs=483');
      expect(calculateProduction({ core: CORE, trees }, stableTarkan.productionConfig!).errors).toEqual([]);
    }

    // 亚美尼亚僧侣主建筑为强化教堂 1806
    const armenianMonk = computeUnitSustainedPreview({
      u: unitOf(125),
      core: CORE,
      trees,
      context: civByEn('Armenians')!,
      canTrain: true,
      isAlternateForm: false,
    });
    expect(armenianMonk?.kind).toBe('ready');
    if (armenianMonk?.kind === 'ready') {
      expect(armenianMonk.buildingId).toBe(1806);
      expect(armenianMonk.buildingName).toBe('强化教堂');
    }
  });

  it('未选文明多文明通用单位不依赖 trees 首帧产出通用基准，且次按钮直连 /production 不伪造默认文明', () => {
    for (const [id, expectedAge, expectedBuilding, expectedTotal] of [
      [38, 3, '马厩', 14], // 骑士
      [569, 4, '马厩', 14], // 游侠
      [6, 3, '靶场', null], // 精锐掷矛手
    ] as const) {
      const u = unitOf(id);
      const preview = computeUnitSustainedPreview({
        u,
        core: CORE,
        trees: null,
        treesPending: true,
        canTrain: false,
        isAlternateForm: false,
      });
      expect(preview?.kind).toBe('ready');
      if (!preview || preview.kind !== 'ready') continue;

      expect(preview.mode).toBe('generic');
      expect(preview.civEn).toBeNull();
      expect(preview.civZh).toBeNull();
      expect(preview.age).toBe(expectedAge);
      expect(preview.buildingName).toBe(expectedBuilding);
      expect(preview.unlockTechId).toBeNull();
      expect(preview.hasEcoWarnings).toBe(false);
      expect(preview.productionConfig).toBeNull();
      expect(preview.productionHref).toBe('/production');
      if (expectedTotal !== null) expect(preview.total).toBe(expectedTotal);

      // 与 gatherModel + ratePerMinute 同源手算核对
      const ecoUnit = ECO.units[u.id]!;
      const gather = gatherModel(expectedAge, '', { techIds: new Set(), walkTiles: 3, farmTiles: 1 });
      const bpm = ratePerMinute(1, ecoUnit.trainTime);
      const expectedResources = PRODUCTION_RES.filter((k) => (ecoUnit.cost[k] ?? 0) > 0).map((k) => {
        const spend = (ecoUnit.cost[k] ?? 0) * bpm;
        const income = ratePerMinute(gather.rate[RES_TASK[k]], 1);
        const villagers = spend / income;
        return { key: k, rounded: Math.ceil(villagers - 1e-9) };
      });
      expect(preview.resources.map((r) => ({ key: r.key, rounded: r.rounded }))).toEqual(expectedResources);
      expect(preview.total).toBe(expectedResources.reduce((s, r) => s + r.rounded, 0));
    }
  });

  it('建筑名回退 u.bz 时去除所有空白与尾随换行（如 5/6/36）', () => {
    const emptyBuildingCore = { ...CORE, buildingById: {} };
    const hc = unitOf(5);
    expect(hc.bz).toContain('\n');
    const preview = computeUnitSustainedPreview({
      u: hc,
      core: emptyBuildingCore,
      trees: null,
      canTrain: false,
      isAlternateForm: false,
    });
    expect(preview?.kind).toBe('ready');
    if (preview?.kind === 'ready') expect(preview.buildingName).toBe('靶场');

    const bc = unitOf(36);
    expect(bc.bz).toContain('\n');
    const bcPreview = computeUnitSustainedPreview({
      u: bc,
      core: emptyBuildingCore,
      trees: null,
      canTrain: false,
      isAlternateForm: false,
    });
    expect(bcPreview?.kind).toBe('ready');
    if (bcPreview?.kind === 'ready') expect(bcPreview.buildingName).toBe('攻城武器厂');
  });

  it('边界隐藏与科技树异步加载态符合规范', () => {
    const knight = unitOf(38);
    const aztecs = civByEn('Aztecs')!;

    // 不可训练文明：即使 treesPending=true 仍静默隐藏
    expect(
      computeUnitSustainedPreview({
        u: knight,
        core: CORE,
        trees: null,
        treesPending: true,
        context: aztecs,
        canTrain: false,
        isAlternateForm: false,
      }),
    ).toBeNull();
    expect(
      computeUnitSustainedPreview({
        u: knight,
        core: CORE,
        trees,
        context: aztecs,
        canTrain: false,
        isAlternateForm: false,
      }),
    ).toBeNull();

    // 非独立子形态（下马/副武器）
    expect(
      computeUnitSustainedPreview({
        u: knight,
        core: CORE,
        trees,
        canTrain: false,
        isAlternateForm: true,
      }),
    ).toBeNull();

    // 库曼雇佣精锐钦察（1260）
    const kipchakMerc = unitOf(CUMAN_MERCENARY_KIPCHAK_ID);
    expect(
      computeUnitSustainedPreview({
        u: kipchakMerc,
        core: CORE,
        trees,
        canTrain: false,
        isAlternateForm: false,
      }),
    ).toBeNull();
    expect(
      computeUnitSustainedPreview({
        u: kipchakMerc,
        core: CORE,
        trees,
        context: civByEn('Cumans')!,
        canTrain: true,
        isAlternateForm: false,
      }),
    ).toBeNull();

    // eco.units 缺失的无效单位
    const ghostUnit: Unit = { ...knight, id: 999999 };
    expect(
      computeUnitSustainedPreview({
        u: ghostUnit,
        core: CORE,
        trees,
        canTrain: false,
        isAlternateForm: false,
      }),
    ).toBeNull();

    // 有文明/单文明单位在 treesPending=true 时返回轻态 loading，绝不输出虚假数字
    const flemish = unitOf(1699);
    const loading = computeUnitSustainedPreview({
      u: flemish,
      core: CORE,
      trees: null,
      treesPending: true,
      canTrain: false,
      isAlternateForm: false,
    });
    expect(loading).toEqual({
      kind: 'loading',
      buildingId: 12,
      buildingName: '兵营',
      productionHref: '/production',
    });

    // trees 加载失败（trees=null, treesPending=false）静默隐藏
    expect(
      computeUnitSustainedPreview({
        u: flemish,
        core: CORE,
        trees: null,
        treesPending: false,
        canTrain: false,
        isAlternateForm: false,
      }),
    ).toBeNull();
  });

  it('严禁传入 displayAge 回归：长矛兵与提前解锁单位按真实训练时代与 routeAge 钳位', () => {
    const spear = unitOf(93);
    // displayUnitAge('', 93) 为 2（封建），通用基准须用 u.age = 1（黑暗）
    expect(displayUnitAge(spear.id, spear.age, '')).toBe(2);
    const genericSpear = computeUnitSustainedPreview({
      u: spear,
      core: CORE,
      trees: null,
      canTrain: false,
      isAlternateForm: false,
    });
    expect(genericSpear?.kind).toBe('ready');
    if (genericSpear?.kind === 'ready') expect(genericSpear.age).toBe(1);

    // 亚美尼亚长矛兵黑暗时代可训练（age=1）；法兰克长矛兵最低封建（age=2）
    const armSpear = computeUnitSustainedPreview({
      u: spear,
      core: CORE,
      trees,
      context: civByEn('Armenians')!,
      canTrain: true,
      isAlternateForm: false,
    });
    expect(armSpear?.kind).toBe('ready');
    if (armSpear?.kind === 'ready') expect(armSpear.age).toBe(1);

    const franksSpear = computeUnitSustainedPreview({
      u: spear,
      core: CORE,
      trees,
      context: civByEn('Franks')!,
      canTrain: true,
      isAlternateForm: false,
      routeAge: 1, // 低于最低训练时代时仍钳位至 2
    });
    expect(franksSpear?.kind).toBe('ready');
    if (franksSpear?.kind === 'ready') expect(franksSpear.age).toBe(2);

    // 勃艮第重装骑士 283 提前至城堡时代 3（displayAge 为 4）；routeAge=4 可上浮至帝王时代
    const cavalier = unitOf(283);
    expect(displayUnitAge(cavalier.id, cavalier.age, 'Burgundians')).toBe(4);
    const burgCavalier = computeUnitSustainedPreview({
      u: cavalier,
      core: CORE,
      trees,
      context: civByEn('Burgundians')!,
      canTrain: true,
      isAlternateForm: false,
    });
    expect(burgCavalier?.kind).toBe('ready');
    if (burgCavalier?.kind === 'ready') expect(burgCavalier.age).toBe(3);

    const burgCavalierImp = computeUnitSustainedPreview({
      u: cavalier,
      core: CORE,
      trees,
      context: civByEn('Burgundians')!,
      canTrain: true,
      isAlternateForm: false,
      routeAge: 4,
    });
    expect(burgCavalierImp?.kind).toBe('ready');
    if (burgCavalierImp?.kind === 'ready') expect(burgCavalierImp.age).toBe(4);
  });

  it('全站常规目录单位巡检：首可用文明与 calculateProduction 零报错逐位一致且建筑名无空白', () => {
    for (const u of CORE.units) {
      if (u.id === CUMAN_MERCENARY_KIPCHAK_ID) continue;
      const firstCiv = civByEn(u.civs[0] ?? '');
      expect(firstCiv, `unit ${u.id}`).toBeDefined();
      const preview = computeUnitSustainedPreview({
        u,
        core: CORE,
        trees,
        context: firstCiv,
        canTrain: true,
        isAlternateForm: false,
      });
      expect(preview?.kind, `unit ${u.id} (${u.zh})`).toBe('ready');
      if (!preview || preview.kind !== 'ready') continue;
      expect(preview.buildingName, `unit ${u.id} buildingName`).not.toMatch(/\s/);
      expect(preview.total, `unit ${u.id} total`).toBeGreaterThan(0);
      expect(preview.resources.length, `unit ${u.id} resources`).toBeGreaterThan(0);
      const direct = calculateProduction({ core: CORE, trees }, preview.productionConfig!);
      expect(direct.errors, `unit ${u.id} direct errors`).toEqual([]);
      expect(preview.total, `unit ${u.id} direct total`).toBe(direct.total);
    }
  });
});
