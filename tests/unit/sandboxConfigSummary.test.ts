import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { buildingShortfalls, fillBuildingShortfall, reconcileDraftForCivAge } from '../../src/features/builds/custom/customBuildCatalog';
import { cloneCustomBuildDraft, DEFAULT_CUSTOM_BUILD_DRAFT } from '../../src/features/builds/custom/customBuildCodec';
import { previewSteadyState } from '../../src/features/builds/custom/plannerAdapter';
import { resolveSandboxStartState } from '../../src/features/builds/custom/sandboxStartState';
import { buildSandboxGoalSummary } from '../../src/features/builds/custom/sandboxSummaryModel';
import { CORE_CATALOG, TREES } from './helpers/sandboxFixtures';

const ARROW = String.fromCharCode(0x2192);
const draftWith = (patch: Partial<typeof DEFAULT_CUSTOM_BUILD_DRAFT>) => cloneCustomBuildDraft({ ...DEFAULT_CUSTOM_BUILD_DRAFT, ...patch });
const previewModel = (patch: Partial<typeof DEFAULT_CUSTOM_BUILD_DRAFT>) => {
  const draft = draftWith(patch);
  const preview = previewSteadyState(CORE_CATALOG, draft);
  if (!preview.ok || preview.mode !== 'plan') throw new Error(preview.ok ? 'unexpected mode' : preview.errors.join(';'));
  const start = resolveSandboxStartState(draft.civ, null, CORE, TREES);
  const model = buildSandboxGoalSummary({ draft, normalized: preview.normalized, steady: preview.steady, start, core: CORE });
  return { draft, preview, start, model };
};

describe('沙盘初始情况、起点到目标摘要模型与目标生产行校正', () => {
  it('文明起始村民、库存与额外建筑来自文明初始化机制', () => {
    const gen = resolveSandboxStartState('Generic', null, CORE, TREES);
    const geo = resolveSandboxStartState('Georgians', null, CORE, TREES);
    expect([
      resolveSandboxStartState('Chinese', null, CORE, TREES).villagers,
      resolveSandboxStartState('Mayans', null, CORE, TREES).villagers,
      resolveSandboxStartState('Franks', null, CORE, TREES).villagers,
      resolveSandboxStartState('Mayans', null, CORE, TREES).stock.food,
      [gen.townCenterCount, gen.scoutCount, gen.villagers, gen.stock],
      geo.extraBuildings.length > 0 && geo.extraBuildings.every((row) => Boolean(CORE.buildingById[row.buildingId])),
    ]).toEqual([6, 4, 3, 150, [1, 1, 3, { food: 200, wood: 200, gold: 100, stone: 200 }], true]);
  });

  it(`双厩骑士、双厩加铁匠铺（1 ${ARROW} 4）、无铁匠铺与关维护口径及成对训练批计费`, () => {
    const base = previewModel({ civ: 'Franks', targetAge: 3, militaryProduction: [{ unitId: 38, buildingId: 101, count: 2 }] });
    expect([
      base.preview.steady.requiredTotalVillagers, base.preview.steady.landingVillagers, base.preview.steady.requiredVillagersCeil,
      base.model.requiredTotalVillagers, base.model.ceilTotalVillagers, base.model.ceilVillagers,
      base.model.targetBuildings, base.model.targetBuildingCount, base.model.manualBuildingCount,
    ]).toEqual([
      40, { food: 18, wood: 4, gold: 18, stone: 0 }, { food: 18, wood: 4, gold: 18, stone: 0 },
      40, 40, { food: 18, wood: 4, gold: 18, stone: 0 }, [{ buildingId: 109, count: 1 }, { buildingId: 101, count: 2 }], 3, 0,
    ]);
    expect(base.model.woodSplit.training).toBeCloseTo(base.preview.steady.trainingSpendPerMin.wood, 8);
    expect(base.model.woodSplit.houses).toBeCloseTo(base.preview.steady.houseMaintenancePerMin.wood, 8);
    expect(base.model.woodSplit.farms).toBeCloseTo(base.preview.steady.farmReseedMaintenancePerMin.wood, 8);
    expect(base.model.woodSplit.training + base.model.woodSplit.houses + base.model.woodSplit.farms).toBeCloseTo(base.preview.steady.totalSpendPerMin.wood, 8);

    const bs = previewModel({ civ: 'Franks', targetAge: 3, buildings: [{ buildingId: 101, count: 2 }, { buildingId: 103, count: 1 }], militaryProduction: [{ unitId: 38, buildingId: 101, count: 2 }] });
    expect([bs.model.targetBuildingCount, bs.model.manualBuildingCount, bs.model.targetBuildings, bs.model.woodSplit.training]).toEqual([
      4, 3, [{ buildingId: 109, count: 1 }, { buildingId: 101, count: 2 }, { buildingId: 103, count: 1 }], 0,
    ]);
    expect(bs.model.manualCost).toMatchObject({ food: 0, wood: 500, gold: 0, stone: 0 });
    for (const [actual, want, prec] of [
      [bs.preview.steady.totalSpendPerMin.food, 360, 4], [bs.preview.steady.totalSpendPerMin.wood, 89.6, 4], [bs.preview.steady.totalSpendPerMin.gold, 300, 4],
      [bs.preview.steady.effectiveIncomePerMin.gold, 305.8, 2], [bs.model.resources.gold.coveragePct, 101.93, 2], [bs.model.resources.gold.shortagePerMin, 0, 2],
      [bs.preview.steady.effectiveIncomePerMin.food, 366.88, 2], [bs.preview.steady.effectiveIncomePerMin.wood, 97.74, 2],
      [bs.model.woodSplit.houses, 32, 4], [bs.model.woodSplit.farms, 57.6, 4],
    ] as const) expect(actual).toBeCloseTo(want, prec);

    const noBs = previewModel({ civ: 'Franks', targetAge: 3, buildings: [{ buildingId: 101, count: 2 }], militaryProduction: [{ unitId: 38, buildingId: 101, count: 2 }] });
    const noMaint = previewModel({ civ: 'Franks', targetAge: 3, maintenance: false, militaryProduction: [{ unitId: 38, buildingId: 101, count: 2 }] });
    const manualOnly = previewModel({ civ: 'Franks', targetAge: 3, buildings: [{ buildingId: 101, count: 1 }, { buildingId: 103, count: 1 }], militaryProduction: [{ unitId: 38, buildingId: 101, count: 2 }] });
    expect([noBs.model.targetBuildingCount, noBs.model.manualBuildingCount, noBs.model.manualCost.wood, manualOnly.model.manualBuildingCount, manualOnly.model.manualCost.wood, manualOnly.model.manualCost.stone]).toEqual([
      3, 2, 350, 2, 325, 0,
    ]);
    expect(noMaint.preview.steady.totalSpendPerMin.wood).toBeCloseTo(0, 8);

    const line = previewModel({ civ: 'Tupi', targetAge: 4, militaryProduction: [{ unitId: 2581, buildingId: 82, count: 1 }] }).preview.steady.productionLines.find((x) => x.unitId === 2581)!;
    expect(line.batchesPerMinute).toBeCloseTo(4.2857, 3);
    expect(line.perMinute).toBeCloseTo(8.5714, 3);
    expect(line.spendPerMin.wood).toBeCloseTo(171.43, 2);
    expect(line.spendPerMin.gold).toBeCloseTo(192.86, 2);
  });

  it.each([
    { count: 1, total: 23, landing: { food: 12, wood: 3, gold: 8, stone: 0 }, ceil: { food: 12, wood: 3, gold: 9, stone: 0 }, need: { food: 240, wood: 60.4, gold: 150 }, output: { food: 249.9, wood: 74.55, gold: 149.2 }, woodSplit: { houses: 22, farms: 38.4 } },
    { count: 3, total: 57, landing: { food: 25, wood: 5, gold: 27, stone: 0 }, ceil: { food: 25, wood: 6, gold: 28, stone: 0 }, need: { food: 480, wood: 118.8, gold: 450 }, output: { food: 484.77, wood: 118.17, gold: 446.73 }, woodSplit: { houses: 42, farms: 76.8 } },
  ] as const)('$count 厩骑士稳态、取整、收支与木材维护', (row) => {
    const { preview, model } = previewModel({ civ: 'Franks', targetAge: 3, militaryProduction: [{ unitId: 38, buildingId: 101, count: row.count }] });
    expect([preview.steady.requiredTotalVillagers, preview.steady.landingVillagers, preview.steady.requiredVillagersCeil]).toEqual([row.total, row.landing, row.ceil]);
    for (const res of ['food', 'wood', 'gold'] as const) {
      expect(model.resources[res].needPerMin).toBeCloseTo(row.need[res], 2);
      expect(model.resources[res].outputPerMin).toBeCloseTo(row.output[res], 2);
    }
    expect(model.woodSplit.training).toBeCloseTo(0, 8);
    expect(model.woodSplit.houses).toBeCloseTo(row.woodSplit.houses, 2);
    expect(model.woodSplit.farms).toBeCloseTo(row.woodSplit.farms, 2);
  });

  it('格鲁吉亚自带骡车三档目标列对齐、建筑缺额补足与自动校正播报', () => {
    const geoBase = previewModel({ civ: 'Georgians', targetAge: 3 });
    const geoKnt = previewModel({ civ: 'Georgians', targetAge: 3, buildings: [{ buildingId: 101, count: 2 }, { buildingId: 103, count: 1 }], militaryProduction: [{ unitId: 38, buildingId: 101, count: 2 }] });
    const geoSmith = previewModel({ civ: 'Georgians', targetAge: 3, buildings: [{ buildingId: 103, count: 1 }] });
    expect([
      geoBase.start.townCenterCount + geoBase.start.extraBuildings.reduce((s, r) => s + r.count, 0) > 1,
      geoBase.model.targetBuildings, geoBase.model.targetBuildingCount,
      geoKnt.model.targetBuildings, geoKnt.model.targetBuildingCount,
      geoSmith.model.targetBuildings, geoSmith.model.targetBuildingCount,
    ]).toEqual([
      true, [{ buildingId: 109, count: 1 }, { buildingId: 1808, count: 1 }], 2,
      [{ buildingId: 109, count: 1 }, { buildingId: 1808, count: 1 }, { buildingId: 101, count: 2 }, { buildingId: 103, count: 1 }], 5,
      [{ buildingId: 109, count: 1 }, { buildingId: 1808, count: 1 }, { buildingId: 103, count: 1 }], 3,
    ]);

    const shared = draftWith({ civ: 'Franks', targetAge: 3, buildings: [{ buildingId: 101, count: 2 }], militaryProduction: [{ unitId: 38, buildingId: 101, count: 2 }, { unitId: 448, buildingId: 101, count: 1 }] });
    const filled = fillBuildingShortfall(shared, 101, '马厩');
    const overClass = draftWith({ civ: 'Franks', targetAge: 3, buildings: [{ buildingId: 101, count: 2 }], militaryProduction: [{ unitId: 38, buildingId: 101, count: 4 }] });
    const overTotal = draftWith({ civ: 'Franks', targetAge: 3, buildings: [101, 12, 87, 103, 84, 109].map((buildingId) => ({ buildingId, count: 1 })), militaryProduction: [{ unitId: 38, buildingId: 101, count: 2 }] });
    const clampOut = reconcileDraftForCivAge(CORE_CATALOG, draftWith({ civ: 'Franks', targetAge: 3, militaryProduction: [{ unitId: 38, buildingId: 101, count: 5 }] }));
    const recOut = reconcileDraftForCivAge(CORE_CATALOG, draftWith({ civ: 'Franks', targetAge: 2, tcVillagers: 0, militaryProduction: [{ unitId: 38, buildingId: 101, count: 2 }], buildings: [{ buildingId: 101, count: 2 }] }));
    expect([
      buildingShortfalls(shared), filled.error, filled.draft?.buildings,
      fillBuildingShortfall(overClass, 101, '马厩'), fillBuildingShortfall(overTotal, 101, '马厩'),
      clampOut.draft.militaryProduction, clampOut.notices.includes('已将马厩生产数量调整为 4 座。'),
      recOut.draft.militaryProduction, recOut.draft.tcVillagers, recOut.draft.buildings,
      recOut.notices.includes('骑士不可由当前文明或目标时代在马厩训练，已从持续产兵中移除。'),
      recOut.notices.includes('已恢复 1 座城镇中心产民，至少保留一条生产线。'),
    ]).toEqual([
      [{ buildingId: 101, needed: 3, selected: 2, missing: 1 }], null, [{ buildingId: 101, count: 3 }],
      { draft: null, error: '马厩落地建筑上限为 3 座，请先降低产兵数量。' },
      { draft: null, error: '补足后落地建筑总数将超过 6 座，请先减少其他落地建筑。' },
      [{ unitId: 38, buildingId: 101, count: 4 }], true, [], 1, [{ buildingId: 101, count: 2 }], true, true,
    ]);
  });
});
