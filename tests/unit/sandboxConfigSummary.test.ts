// 沙盘初始情况与起点到目标摘要模型：文明起点联动、双厩骑士 41/42 口径与木材拆项。
import { beforeAll, describe, expect, it } from 'vitest';
import { loadCore, loadTrees, type Core } from '../../src/data';
import type { Trees } from '../../src/domain/types';
import { DEFAULT_CUSTOM_BUILD_DRAFT, cloneCustomBuildDraft } from '../../src/features/builds/custom/customBuildCodec';
import { previewSteadyState } from '../../src/features/builds/custom/plannerAdapter';
import { buildingShortfalls, fillBuildingShortfall, reconcileDraftForCivAge } from '../../src/features/builds/custom/customBuildCatalog';
import { buildSandboxGoalSummary } from '../../src/features/builds/custom/sandboxSummaryModel';
import { resolveSandboxStartState } from '../../src/features/builds/custom/sandboxStartState';

const ARROW = String.fromCharCode(0x2192);

let core: Core;
let trees: Trees;
beforeAll(async () => {
  core = await loadCore();
  trees = await loadTrees();
});

const draftWith = (patch: Partial<typeof DEFAULT_CUSTOM_BUILD_DRAFT>) => cloneCustomBuildDraft({ ...DEFAULT_CUSTOM_BUILD_DRAFT, ...patch });

describe('沙盘初始情况标准开局', () => {
  it('中文与玛雅起始村民数来自文明初始化机制，而非页面硬编码', () => {
    expect(resolveSandboxStartState('Chinese', null, core, trees).villagers).toBe(6);
    expect(resolveSandboxStartState('Mayans', null, core, trees).villagers).toBe(4);
    expect(resolveSandboxStartState('Franks', null, core, trees).villagers).toBe(3);
  });

  it('玛雅按文明机制扣减开局食物，格鲁吉亚保留额外建筑', () => {
    expect(resolveSandboxStartState('Mayans', null, core, trees).stock.food).toBe(150);
    expect(resolveSandboxStartState('Georgians', null, core, trees).extraBuildings.length).toBeGreaterThan(0);
  });

  it('通用文明保持标准 1 城镇中心、1 侦察与标准四资源库存', () => {
    const start = resolveSandboxStartState('Generic', null, core, trees);
    expect([start.townCenterCount, start.scoutCount, start.villagers]).toEqual([1, 1, 3]);
    expect(start.stock).toEqual({ food: 200, wood: 200, gold: 100, stone: 200 });
  });

  it('格鲁吉亚额外起始建筑与文明库存调整经机制暴露', () => {
    const start = resolveSandboxStartState('Georgians', null, core, trees);
    expect(start.extraBuildings.length).toBeGreaterThan(0);
    expect(start.extraBuildings.every((row) => core.buildingById[row.buildingId])).toBe(true);
  });
});

describe('双厩骑士起点到目标摘要模型', () => {
  const makePreview = () => {
    const draft = draftWith({
      civ: 'Franks',
      targetAge: 3,
      militaryProduction: [{ unitId: 38, buildingId: 101, count: 2 }],
    });
    const preview = previewSteadyState({ core, trees }, draft);
    if (!preview.ok || preview.mode !== 'plan') throw new Error(preview.ok ? 'unexpected mode' : preview.errors.join(';'));
    return { draft, preview };
  };

  it('稳态 40 人与逐项全额 40 人（含二圈农田外溢）严格分列', () => {
    const { draft, preview } = makePreview();
    expect(preview.steady.requiredTotalVillagers).toBe(40);
    expect(preview.steady.landingVillagers).toEqual({ food: 18, wood: 4, gold: 18, stone: 0 });
    expect(preview.steady.requiredVillagersCeil).toEqual({ food: 18, wood: 4, gold: 18, stone: 0 });
    const model = buildSandboxGoalSummary({
      draft,
      normalized: preview.normalized,
      steady: preview.steady,
      start: resolveSandboxStartState('Franks', null, core, trees),
      core,
    });
    expect(model.requiredTotalVillagers).toBe(40);
    expect(model.ceilTotalVillagers).toBe(40);
    expect(model.ceilVillagers).toEqual({ food: 18, wood: 4, gold: 18, stone: 0 });
  });

  it('目标建筑合并起始城镇中心与持续训练所需，木材拆出训练住房续田', () => {
    const { draft, preview } = makePreview();
    const model = buildSandboxGoalSummary({
      draft,
      normalized: preview.normalized,
      steady: preview.steady,
      start: resolveSandboxStartState('Franks', null, core, trees),
      core,
    });
    expect(model.targetBuildings).toEqual([
      { buildingId: 109, count: 1 },
      { buildingId: 101, count: 2 },
    ]);
    expect(model.targetBuildingCount).toBe(3);
    expect(model.manualBuildingCount).toBe(0);
    expect(model.woodSplit.training).toBeCloseTo(preview.steady.trainingSpendPerMin.wood, 8);
    expect(model.woodSplit.houses).toBeCloseTo(preview.steady.houseMaintenancePerMin.wood, 8);
    expect(model.woodSplit.farms).toBeCloseTo(preview.steady.farmReseedMaintenancePerMin.wood, 8);
    expect(model.woodSplit.training + model.woodSplit.houses + model.woodSplit.farms).toBeCloseTo(preview.steady.totalSpendPerMin.wood, 8);
  });

  it(`双厩加铁匠铺按验收口径为 1 ${ARROW} 4、手选 3/6、目录价 500 木`, () => {
    const draft = draftWith({
      civ: 'Franks',
      targetAge: 3,
      buildings: [{ buildingId: 101, count: 2 }, { buildingId: 103, count: 1 }],
      militaryProduction: [{ unitId: 38, buildingId: 101, count: 2 }],
    });
    const preview = previewSteadyState({ core, trees }, draft);
    if (!preview.ok || preview.mode !== 'plan') throw new Error(preview.ok ? 'unexpected mode' : preview.errors.join(';'));
    const model = buildSandboxGoalSummary({
      draft,
      normalized: preview.normalized,
      steady: preview.steady,
      start: resolveSandboxStartState('Franks', null, core, trees),
      core,
    });
    expect(model.targetBuildingCount).toBe(4);
    expect(model.manualBuildingCount).toBe(3);
    expect(model.manualCost).toMatchObject({ food: 0, wood: 500, gold: 0, stone: 0 });
    expect(model.targetBuildings).toEqual([
      { buildingId: 109, count: 1 },
      { buildingId: 101, count: 2 },
      { buildingId: 103, count: 1 },
    ]);
    expect(preview.steady.totalSpendPerMin.food).toBeCloseTo(360, 4);
    expect(preview.steady.totalSpendPerMin.wood).toBeCloseTo(89.6, 4);
    expect(preview.steady.totalSpendPerMin.gold).toBeCloseTo(300, 4);
    expect(preview.steady.effectiveIncomePerMin.gold).toBeCloseTo(305.8, 2);
    expect(model.resources.gold.coveragePct).toBeCloseTo(101.93, 2);
    expect(model.resources.gold.shortagePerMin).toBeCloseTo(0, 2);
    expect(preview.steady.effectiveIncomePerMin.food).toBeCloseTo(366.88, 2);
    expect(preview.steady.effectiveIncomePerMin.wood).toBeCloseTo(97.74, 2);
    expect(model.woodSplit).toMatchObject({ training: 0 });
    expect(model.woodSplit.houses).toBeCloseTo(32, 4);
    expect(model.woodSplit.farms).toBeCloseTo(57.6, 4);
  });

  it('运营双厩不加铁匠铺时为 1 到 3、手选 2/6、目录价 350 木', () => {
    const draft = draftWith({
      civ: 'Franks',
      targetAge: 3,
      buildings: [{ buildingId: 101, count: 2 }],
      militaryProduction: [{ unitId: 38, buildingId: 101, count: 2 }],
    });
    const preview = previewSteadyState({ core, trees }, draft);
    if (!preview.ok || preview.mode !== 'plan') throw new Error(preview.ok ? 'unexpected mode' : preview.errors.join(';'));
    const model = buildSandboxGoalSummary({
      draft,
      normalized: preview.normalized,
      steady: preview.steady,
      start: resolveSandboxStartState('Franks', null, core, trees),
      core,
    });
    expect(model.targetBuildingCount).toBe(3);
    expect(model.manualBuildingCount).toBe(2);
    expect(model.manualCost.wood).toBe(350);
  });

  it('关闭住房与续田维护后双厩木耗降为 0', () => {
    const draft = draftWith({
      civ: 'Franks',
      targetAge: 3,
      maintenance: false,
      militaryProduction: [{ unitId: 38, buildingId: 101, count: 2 }],
    });
    const preview = previewSteadyState({ core, trees }, draft);
    if (!preview.ok || preview.mode !== 'plan') throw new Error(preview.ok ? 'unexpected mode' : preview.errors.join(';'));
    expect(preview.steady.totalSpendPerMin.wood).toBeCloseTo(0, 8);
  });

  it('一厩与三厩稳态、全额取整、收支与木材维护保持验收口径', () => {
    for (const row of [
      {
        count: 1,
        total: 23,
        landing: { food: 12, wood: 3, gold: 8, stone: 0 },
        ceil: { food: 12, wood: 3, gold: 9, stone: 0 },
        need: { food: 240, wood: 60.4, gold: 150 },
        output: { food: 249.9, wood: 74.55, gold: 149.2 },
        woodSplit: { houses: 22, farms: 38.4 },
      },
      {
        count: 3,
        total: 57,
        landing: { food: 25, wood: 5, gold: 27, stone: 0 },
        ceil: { food: 25, wood: 6, gold: 28, stone: 0 },
        need: { food: 480, wood: 118.8, gold: 450 },
        output: { food: 484.77, wood: 118.17, gold: 446.73 },
        woodSplit: { houses: 42, farms: 76.8 },
      },
    ] as const) {
      const draft = draftWith({ civ: 'Franks', targetAge: 3, militaryProduction: [{ unitId: 38, buildingId: 101, count: row.count }] });
      const preview = previewSteadyState({ core, trees }, draft);
      if (!preview.ok || preview.mode !== 'plan') throw new Error(preview.ok ? 'unexpected mode' : preview.errors.join(';'));
      const model = buildSandboxGoalSummary({
        draft,
        normalized: preview.normalized,
        steady: preview.steady,
        start: resolveSandboxStartState('Franks', null, core, trees),
        core,
      });
      expect(preview.steady.requiredTotalVillagers).toBe(row.total);
      expect(preview.steady.landingVillagers).toEqual(row.landing);
      expect(preview.steady.requiredVillagersCeil).toEqual(row.ceil);
      for (const res of ['food', 'wood', 'gold'] as const) {
        expect(model.resources[res].needPerMin).toBeCloseTo(row.need[res], 2);
        expect(model.resources[res].outputPerMin).toBeCloseTo(row.output[res], 2);
      }
      expect(model.woodSplit.training).toBeCloseTo(0, 8);
      expect(model.woodSplit.houses).toBeCloseTo(row.woodSplit.houses, 2);
      expect(model.woodSplit.farms).toBeCloseTo(row.woodSplit.farms, 2);
    }
  });

  it('成对训练按批计费、按只展示产出', () => {
    const draft = draftWith({ civ: 'Tupi', targetAge: 4, militaryProduction: [{ unitId: 2581, buildingId: 82, count: 1 }] });
    const preview = previewSteadyState({ core, trees }, draft);
    if (!preview.ok || preview.mode !== 'plan') throw new Error(preview.ok ? 'unexpected mode' : preview.errors.join(';'));
    const line = preview.steady.productionLines.find((x) => x.unitId === 2581);
    expect(line?.batchesPerMinute).toBeCloseTo(4.2857, 3);
    expect(line?.perMinute).toBeCloseTo(8.5714, 3);
    expect(line?.spendPerMin.wood).toBeCloseTo(171.43, 2);
    expect(line?.spendPerMin.gold).toBeCloseTo(192.86, 2);
  });

  it('格鲁吉亚额外起始建筑同范围计入目标建筑基线', () => {
    const draft = draftWith({ civ: 'Georgians', targetAge: 3 });
    const preview = previewSteadyState({ core, trees }, draft);
    if (!preview.ok || preview.mode !== 'plan') throw new Error(preview.ok ? 'unexpected mode' : preview.errors.join(';'));
    const start = resolveSandboxStartState('Georgians', null, core, trees);
    const model = buildSandboxGoalSummary({ draft, normalized: preview.normalized, steady: preview.steady, start, core });
    expect(start.townCenterCount + start.extraBuildings.reduce((sum, row) => sum + row.count, 0)).toBeGreaterThan(1);
    expect(model.targetBuildings).toEqual(expect.arrayContaining([expect.objectContaining({ buildingId: 1808, count: 1 })]));
    expect(model.targetBuildingCount).toBeGreaterThanOrEqual(2);
  });


  it('格鲁吉亚自带骡车在仅产民、双厩骑士铁匠铺与仅铁匠铺三档目标列全部对齐', () => {
    const modelFor = (patch: Partial<typeof DEFAULT_CUSTOM_BUILD_DRAFT>) => {
      const draft = draftWith({ civ: 'Georgians', targetAge: 3, ...patch });
      const preview = previewSteadyState({ core, trees }, draft);
      if (!preview.ok || preview.mode !== 'plan') throw new Error(preview.ok ? 'unexpected mode' : preview.errors.join(';'));
      return buildSandboxGoalSummary({
        draft,
        normalized: preview.normalized,
        steady: preview.steady,
        start: resolveSandboxStartState('Georgians', null, core, trees),
        core,
      });
    };

    expect(modelFor({}).targetBuildings).toEqual([
      { buildingId: 109, count: 1 },
      { buildingId: 1808, count: 1 },
    ]);
    expect(modelFor({}).targetBuildingCount).toBe(2);

    const knight = modelFor({
      buildings: [{ buildingId: 101, count: 2 }, { buildingId: 103, count: 1 }],
      militaryProduction: [{ unitId: 38, buildingId: 101, count: 2 }],
    });
    expect(knight.targetBuildings).toEqual([
      { buildingId: 109, count: 1 },
      { buildingId: 1808, count: 1 },
      { buildingId: 101, count: 2 },
      { buildingId: 103, count: 1 },
    ]);
    expect(knight.targetBuildingCount).toBe(5);

    const smith = modelFor({ buildings: [{ buildingId: 103, count: 1 }] });
    expect(smith.targetBuildings).toEqual([
      { buildingId: 109, count: 1 },
      { buildingId: 1808, count: 1 },
      { buildingId: 103, count: 1 },
    ]);
    expect(smith.targetBuildingCount).toBe(3);
  });


  it('同产地多条生产合并缺额；超单类或总手选上限时只禁补足并说明', () => {
    const shared = draftWith({
      civ: 'Franks',
      targetAge: 3,
      buildings: [{ buildingId: 101, count: 2 }],
      militaryProduction: [
        { unitId: 38, buildingId: 101, count: 2 },
        { unitId: 448, buildingId: 101, count: 1 },
      ],
    });
    expect(buildingShortfalls(shared)).toEqual([{ buildingId: 101, needed: 3, selected: 2, missing: 1 }]);
    const filled = fillBuildingShortfall(shared, 101, '马厩');
    expect(filled.error).toBeNull();
    expect(filled.draft?.buildings).toEqual([{ buildingId: 101, count: 3 }]);

    const overClass = draftWith({
      civ: 'Franks',
      targetAge: 3,
      buildings: [{ buildingId: 101, count: 2 }],
      militaryProduction: [{ unitId: 38, buildingId: 101, count: 4 }],
    });
    expect(fillBuildingShortfall(overClass, 101, '马厩')).toEqual({ draft: null, error: '马厩落地建筑上限为 3 座，请先降低产兵数量。' });

    const overTotal = draftWith({
      civ: 'Franks',
      targetAge: 3,
      buildings: [
        { buildingId: 101, count: 1 },
        { buildingId: 12, count: 1 },
        { buildingId: 87, count: 1 },
        { buildingId: 103, count: 1 },
        { buildingId: 84, count: 1 },
        { buildingId: 109, count: 1 },
      ],
      militaryProduction: [{ unitId: 38, buildingId: 101, count: 2 }],
    });
    expect(fillBuildingShortfall(overTotal, 101, '马厩')).toEqual({ draft: null, error: '补足后落地建筑总数将超过 6 座，请先减少其他落地建筑。' });
  });

  it('手选建筑目录价只计手选，不混入生产需求自动补建', () => {
    const draft = draftWith({
      civ: 'Franks',
      targetAge: 3,
      buildings: [{ buildingId: 101, count: 1 }, { buildingId: 103, count: 1 }],
      militaryProduction: [{ unitId: 38, buildingId: 101, count: 2 }],
    });
    const preview = previewSteadyState({ core, trees }, draft);
    if (!preview.ok || preview.mode !== 'plan') throw new Error(preview.ok ? 'unexpected mode' : preview.errors.join(';'));
    const model = buildSandboxGoalSummary({
      draft,
      normalized: preview.normalized,
      steady: preview.steady,
      start: resolveSandboxStartState('Franks', null, core, trees),
      core,
    });
    expect(model.manualBuildingCount).toBe(2);
    expect(model.manualCost.wood).toBe(325);
    expect(model.manualCost.stone).toBe(0);
  });
});

describe('目标生产行自动校正播报', () => {
  it('生产座数超上限时下夹并给出建筑与数量说明', () => {
    const draft = draftWith({
      civ: 'Franks',
      targetAge: 3,
      militaryProduction: [{ unitId: 38, buildingId: 101, count: 5 }],
    });
    const out = reconcileDraftForCivAge({ core, trees }, draft);
    expect(out.draft.militaryProduction).toEqual([{ unitId: 38, buildingId: 101, count: 4 }]);
    expect(out.notices).toContain('已将马厩生产数量调整为 4 座。');
  });

  it('唯一其他目标失效且产民为 0 时恢复一座产民并提示原因', () => {
    const draft = draftWith({
      civ: 'Franks',
      targetAge: 2,
      tcVillagers: 0,
      militaryProduction: [{ unitId: 38, buildingId: 101, count: 2 }],
      buildings: [{ buildingId: 101, count: 2 }],
    });
    const out = reconcileDraftForCivAge({ core, trees }, draft);
    expect(out.draft.militaryProduction).toEqual([]);
    expect(out.draft.tcVillagers).toBe(1);
    expect(out.notices).toContain('骑士不可由当前文明或目标时代在马厩训练，已从持续产兵中移除。');
    expect(out.notices).toContain('已恢复 1 座城镇中心产民，至少保留一条生产线。');
    expect(out.draft.buildings).toEqual([{ buildingId: 101, count: 2 }]);
  });
});
