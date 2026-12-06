import { beforeAll, describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { civByEn, loadTrees } from '../../src/data';
import { displayUnitAge } from '../../src/domain/availabilityAge';
import { formatProductionNumber, ratePerMinute } from '../../src/domain/formatTime';
import { CUMAN_MERCENARY_KIPCHAK_ID } from '../../src/domain/gameIds';
import { calculateProduction, decodeProduction, DEFAULT_PRODUCTION, encodeProduction, productionBuildings, PRODUCTION_RES } from '../../src/domain/production';
import { gatherModel, RES_TASK } from '../../src/domain/realCost';
import type { Trees, Unit } from '../../src/domain/types';
import { computeUnitSustainedPreview, PRODUCTION_PREVIEW_RES_TASK, type UnitSustainedPreviewInput } from '../../src/domain/unitSustainedPreview';

let trees: Trees;

beforeAll(async () => {
  trees = await loadTrees();
});

const unitOf = (id: number): Unit => {
  const u = CORE.unitById[id];
  if (!u) throw new Error(`Missing unit ${id}`);
  return u;
};

const previewOf = (u: Unit, overrides: Partial<Omit<UnitSustainedPreviewInput, 'u'>> = {}) =>
  computeUnitSustainedPreview({
    u,
    core: CORE,
    trees,
    canTrain: false,
    isAlternateForm: false,
    ...overrides,
  });

describe('单位详情右栏单建筑持续出兵所需村民纯领域计算', () => {
  it('导出固定资源工种映射（农田 / 伐木 / 采金 / 采石）', () => {
    expect(PRODUCTION_PREVIEW_RES_TASK).toEqual({ Food: '农田', Wood: '伐木', Gold: '采金', Stone: '采石' });
  });

  it('单文明专属单位未传 context 时自动锁定唯一文明，结果与 calculateProduction 逐位一致', () => {
    const preview = previewOf(unitOf(1699));
    expect(preview?.kind).toBe('ready');
    if (!preview || preview.kind !== 'ready') return;

    expect(preview.mode).toBe('civ');
    expect(preview.civEn).toBe('Burgundians');
    expect(preview.civZh).toBe('勃艮第');
    expect(preview.defaultProductionCiv).toBeNull();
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
    const preview = previewOf(unitOf(38), { context: civByEn('Franks')!, canTrain: true });
    expect(preview?.kind).toBe('ready');
    if (!preview || preview.kind !== 'ready') return;

    const direct = calculateProduction({ core: CORE, trees }, preview.productionConfig!);
    expect(direct.errors).toEqual([]);
    expect(preview.mode).toBe('civ');
    expect(preview.civEn).toBe('Franks');
    expect(preview.civZh).toBe('法兰克');
    expect(preview.defaultProductionCiv).toBeNull();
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
    const autoPreview = previewOf(u);
    const explicitPreview = previewOf(u, { context: civByEn('Tupi')!, canTrain: true });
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
    const hc = unitOf(5);
    const turksHc = previewOf(hc, { context: civByEn('Turks')!, canTrain: true });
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

    const bohHc = previewOf(hc, { context: civByEn('Bohemians')!, canTrain: true });
    expect(bohHc?.kind).toBe('ready');
    if (bohHc?.kind === 'ready') {
      expect(bohHc.age).toBe(3);
      expect(bohHc.unlockTechId).toBe(47);
      expect(bohHc.unlockTechName).toBe('化学');
      expect(calculateProduction({ core: CORE, trees }, bohHc.productionConfig!).errors).toEqual([]);
    }

    const barracksHuskarl = previewOf(unitOf(759));
    expect(barracksHuskarl?.kind).toBe('ready');
    if (barracksHuskarl?.kind === 'ready') {
      expect(barracksHuskarl.buildingId).toBe(12);
      expect(barracksHuskarl.buildingName).toBe('兵营');
      expect(barracksHuskarl.unlockTechId).toBe(16);
      expect(barracksHuskarl.unlockTechName).toBe('无政府');
      expect(barracksHuskarl.productionHref).toContain('techs=16');
      expect(calculateProduction({ core: CORE, trees }, barracksHuskarl.productionConfig!).errors).toEqual([]);
    }

    const castleHuskarl = previewOf(unitOf(41));
    expect(castleHuskarl?.kind).toBe('ready');
    if (castleHuskarl?.kind === 'ready') {
      expect(castleHuskarl.buildingId).toBe(82);
      expect(castleHuskarl.unlockTechId).toBeNull();
    }

    const stableTarkan = previewOf(unitOf(886));
    expect(stableTarkan?.kind).toBe('ready');
    if (stableTarkan?.kind === 'ready') {
      expect(stableTarkan.buildingId).toBe(101);
      expect(stableTarkan.buildingName).toBe('马厩');
      expect(stableTarkan.unlockTechId).toBe(483);
      expect(stableTarkan.unlockTechName).toBe('掠夺者');
      expect(stableTarkan.productionHref).toContain('techs=483');
      expect(calculateProduction({ core: CORE, trees }, stableTarkan.productionConfig!).errors).toEqual([]);
    }

    const armenianMonk = previewOf(unitOf(125), { context: civByEn('Armenians')!, canTrain: true });
    expect(armenianMonk?.kind).toBe('ready');
    if (armenianMonk?.kind === 'ready') {
      expect(armenianMonk.buildingId).toBe(1806);
      expect(armenianMonk.buildingName).toBe('强化教堂');
    }
  });

  it('未选文明多文明通用单位首帧产出通用基准数字，同时输出合法默认文明的持续生产带参链接', () => {
    for (const [id, expectedAge, expectedBuilding, expectedTotal, expectedDefaultCiv, expectedLinkAge, expectedTechs] of [
      [38, 3, '马厩', 14, 'Franks', 3, []],
      [569, 4, '马厩', 14, 'Franks', 4, []],
      [6, 3, '靶场', null, 'Franks', 3, []],
      [329, 3, '马厩', null, 'Berbers', 3, []],
      [93, 1, '兵营', null, 'Franks', 2, []],
      [5, 4, '靶场', null, 'Franks', 4, [47]],
    ] as const) {
      const u = unitOf(id);
      const preview = previewOf(u, { trees: null, treesPending: true });
      expect(preview?.kind).toBe('ready');
      if (!preview || preview.kind !== 'ready') continue;

      expect(preview.mode).toBe('generic');
      expect(preview.civEn).toBeNull();
      expect(preview.civZh).toBeNull();
      expect(preview.defaultProductionCiv).toEqual({ en: expectedDefaultCiv, zh: civByEn(expectedDefaultCiv)!.zh });
      expect(preview.age).toBe(expectedAge);
      expect(preview.buildingName).toBe(expectedBuilding);
      expect(preview.unlockTechId).toBeNull();
      expect(preview.hasEcoWarnings).toBe(false);
      expect(preview.productionConfig).toEqual({
        civ: expectedDefaultCiv,
        age: expectedLinkAge,
        techs: [...expectedTechs],
        walk: DEFAULT_PRODUCTION.walk,
        farm: DEFAULT_PRODUCTION.farm,
        rows: [{ unit: id, building: preview.buildingId, count: '1' }],
      });
      expect(preview.productionHref).toBe(`/production?${encodeProduction(preview.productionConfig!)}`);
      if (expectedTotal !== null) expect(preview.total).toBe(expectedTotal);

      const ecoUnit = ECO.units[u.id]!;
      const gather = gatherModel(expectedAge, '', { techIds: new Set(), walkTiles: 3, farmTiles: 1 });
      const bpm = ratePerMinute(1, ecoUnit.trainTime);
      const expectedResources = PRODUCTION_RES.filter((k) => (ecoUnit.cost[k] ?? 0) > 0).map((k) => {
        const spend = (ecoUnit.cost[k] ?? 0) * bpm;
        const income = ratePerMinute(gather.rate[RES_TASK[k]], 1);
        return { key: k, rounded: Math.ceil(spend / income - 1e-9) };
      });
      expect(preview.resources.map((r) => ({ key: r.key, rounded: r.rounded }))).toEqual(expectedResources);
      expect(preview.total).toBe(expectedResources.reduce((s, r) => s + r.rounded, 0));
    }
  });

  it('建筑名回退 u.bz 时去除所有空白与尾随换行（如 5/6/36）', () => {
    const emptyBuildingCore = { ...CORE, buildingById: {} };
    for (const [id, expectedName] of [
      [5, '靶场'],
      [36, '攻城武器厂'],
    ] as const) {
      const u = unitOf(id);
      expect(u.bz).toContain('\n');
      const preview = previewOf(u, { core: emptyBuildingCore, trees: null });
      expect(preview?.kind).toBe('ready');
      if (preview?.kind === 'ready') expect(preview.buildingName).toBe(expectedName);
    }
  });

  it('边界隐藏与科技树异步加载态符合规范', () => {
    const knight = unitOf(38);
    const aztecs = civByEn('Aztecs')!;

    expect(previewOf(knight, { trees: null, treesPending: true, context: aztecs })).toBeNull();
    expect(previewOf(knight, { context: aztecs })).toBeNull();
    expect(previewOf(knight, { isAlternateForm: true })).toBeNull();

    const kipchakMerc = unitOf(CUMAN_MERCENARY_KIPCHAK_ID);
    expect(previewOf(kipchakMerc)).toBeNull();
    expect(previewOf(kipchakMerc, { context: civByEn('Cumans')!, canTrain: true })).toBeNull();

    expect(previewOf({ ...knight, id: 999999 })).toBeNull();

    const flemish = unitOf(1699);
    expect(previewOf(flemish, { trees: null, treesPending: true })).toEqual({
      kind: 'loading',
      buildingId: 12,
      buildingName: '兵营',
      productionHref: '/production',
    });
    expect(previewOf(flemish, { trees: null, treesPending: false })).toBeNull();
  });

  it('严禁传入 displayAge 回归：长矛兵与提前解锁单位按真实训练时代与 routeAge 钳位', () => {
    const spear = unitOf(93);
    expect(displayUnitAge(spear.id, spear.age, '')).toBe(2);
    const genericSpear = previewOf(spear, { trees: null });
    expect(genericSpear?.kind).toBe('ready');
    if (genericSpear?.kind === 'ready') {
      expect(genericSpear.age).toBe(1);
      expect(genericSpear.productionConfig?.age).toBe(2);
    }

    const armSpear = previewOf(spear, { context: civByEn('Armenians')!, canTrain: true });
    expect(armSpear?.kind).toBe('ready');
    if (armSpear?.kind === 'ready') expect(armSpear.age).toBe(1);

    const franksSpear = previewOf(spear, { context: civByEn('Franks')!, canTrain: true, routeAge: 1 });
    expect(franksSpear?.kind).toBe('ready');
    if (franksSpear?.kind === 'ready') expect(franksSpear.age).toBe(2);

    const cavalier = unitOf(283);
    expect(displayUnitAge(cavalier.id, cavalier.age, 'Burgundians')).toBe(4);
    const burgCavalier = previewOf(cavalier, { context: civByEn('Burgundians')!, canTrain: true });
    expect(burgCavalier?.kind).toBe('ready');
    if (burgCavalier?.kind === 'ready') expect(burgCavalier.age).toBe(3);

    const burgCavalierImp = previewOf(cavalier, { context: civByEn('Burgundians')!, canTrain: true, routeAge: 4 });
    expect(burgCavalierImp?.kind).toBe('ready');
    if (burgCavalierImp?.kind === 'ready') expect(burgCavalierImp.age).toBe(4);
  });

  it('全库多文明单位未选文明持续生产带参巡检：无树与有树均零报错且第 1 行建筑合法', () => {
    const multiCivUnits = CORE.units.filter((u) => u.civs.length >= 2 && u.id !== CUMAN_MERCENARY_KIPCHAK_ID);
    expect(multiCivUnits.length).toBeGreaterThanOrEqual(80);

    for (const u of multiCivUnits) {
      const expectedCiv = u.civs.includes(DEFAULT_PRODUCTION.civ) ? DEFAULT_PRODUCTION.civ : u.civs[0]!;
      for (const treeInput of [null, trees] as const) {
        const preview = previewOf(u, { trees: treeInput });
        expect(preview?.kind, `unit ${u.id} (${u.zh})`).toBe('ready');
        if (!preview || preview.kind !== 'ready') continue;

        expect(preview.mode).toBe('generic');
        expect(preview.civEn).toBeNull();
        expect(preview.civZh).toBeNull();
        expect(preview.defaultProductionCiv).toEqual({ en: expectedCiv, zh: civByEn(expectedCiv)!.zh });
        expect(preview.productionConfig, `unit ${u.id} config`).not.toBeNull();
        expect(preview.productionHref.startsWith('/production?'), `unit ${u.id} href`).toBe(true);

        const decoded = decodeProduction(preview.productionHref.slice('/production'.length));
        expect(decoded.errors, `unit ${u.id} decode errors`).toEqual([]);
        expect(decoded.config.civ, `unit ${u.id} civ`).toBe(expectedCiv);
        expect(decoded.config.rows, `unit ${u.id} rows length`).toHaveLength(1);

        const row = decoded.config.rows[0]!;
        const validBuildings = productionBuildings({ core: CORE, trees }, decoded.config, u);
        expect(validBuildings, `unit ${u.id} validBuildings`).toContain(row.building);
        expect(row).toEqual({ unit: u.id, building: row.building, count: '1' });

        const calculated = calculateProduction({ core: CORE, trees }, decoded.config);
        expect(calculated.errors, `unit ${u.id} calc errors`).toEqual([]);
        expect(calculated.lines, `unit ${u.id} calc lines`).toHaveLength(1);
      }
    }
  });

  it('全站常规目录单位巡检：首可用文明与 calculateProduction 零报错逐位一致且建筑名无空白', () => {
    for (const u of CORE.units) {
      if (u.id === CUMAN_MERCENARY_KIPCHAK_ID) continue;
      const firstCiv = civByEn(u.civs[0] ?? '');
      expect(firstCiv, `unit ${u.id}`).toBeDefined();
      const preview = previewOf(u, { context: firstCiv, canTrain: true });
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
