import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { buildOrders } from '../../src/data/buildOrders';
import { simulateBuild } from '../../src/domain/buildSim';
import { validateCustomBuildGoal } from '../../src/domain/customBuildPlanner';
import { buildView } from '../../src/features/builds/timelineModel';
import { cloneCustomBuildDraft, DEFAULT_CUSTOM_BUILD_DRAFT } from '../../src/features/builds/custom/customBuildCodec';
import {
  buildingShortfalls,
  createCustomBuildCatalog,
  CUSTOM_BUILD_PRESETS,
  fillBuildingShortfall,
  isProductionAllowed,
  reconcileDraftForCivAge,
  resolvePresetDraft,
} from '../../src/features/builds/custom/customBuildCatalog';
import { goalFromDraft, planDraft } from '../../src/features/builds/custom/plannerAdapter';
import { trees } from './helpers';

const ctx = { core: CORE, trees };
const draft = () => cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT);

describe('issue 1845 自定义开局目录与条件石料轨', () => {
  it('4 条预设齐备，骑士示例按文明可用性沿用或回落通用', () => {
    expect(CUSTOM_BUILD_PRESETS.map((x) => x.id)).toEqual(['bengalis-ratha', 'fc-knights', 'khmer-ballista', 'huns-scouts']);
    const knights = CUSTOM_BUILD_PRESETS.find((x) => x.id === 'fc-knights')!;
    expect(resolvePresetDraft(ctx, knights, 'Franks').civ).toBe('Franks');
    expect(resolvePresetDraft(ctx, knights, 'Bengalis').civ).toBe('Generic');
    expect(resolvePresetDraft(ctx, CUSTOM_BUILD_PRESETS[0]!, 'Generic').militaryProduction[0]).toMatchObject({ unitId: 1759, buildingId: 82 });
    expect(resolvePresetDraft(ctx, CUSTOM_BUILD_PRESETS[2]!, 'Generic').civ).toBe('Khmer');
    expect(resolvePresetDraft(ctx, CUSTOM_BUILD_PRESETS[3]!, 'Generic').targetAge).toBe(2);
  });

  it('孟加拉无骑士与战车近战形态，高棉、保加利亚、亚美尼亚产地与建筑过滤正确', () => {
    const bengalis = createCustomBuildCatalog(ctx, 'Bengalis', 3);
    expect(bengalis.units.some((x) => x.unitId === 38)).toBe(false);
    expect(bengalis.units.some((x) => x.unitId === 1738)).toBe(false);
    expect(isProductionAllowed(ctx, 'Bengalis', 3, 1759, 82)).toBe(true);
    expect(isProductionAllowed(ctx, 'Khmer', 3, 1120, 82)).toBe(true);
    expect(isProductionAllowed(ctx, 'Khmer', 3, 1132, 101)).toBe(true);
    expect(isProductionAllowed(ctx, 'Khmer', 3, 1120, 101)).toBe(false);

    const bulgarian = createCustomBuildCatalog(ctx, 'Bulgarians', 3);
    expect(bulgarian.buildings.some((x) => x.buildingId === 1251)).toBe(true);
    const krepostKonnik = bulgarian.units.find((x) => x.unitId === 1254);
    expect(krepostKonnik?.sites).toEqual([1251]);
    const mapuche = createCustomBuildCatalog(ctx, 'Mapuche', 3);
    const spear = mapuche.units.find((x) => x.unitId === 93);
    expect(spear?.sites).toEqual(expect.arrayContaining([12, 2556]));
    expect(spear?.siteOptions.length).toBeGreaterThanOrEqual(2);

    const armenian = createCustomBuildCatalog(ctx, 'Armenians', 3);
    expect(armenian.buildings.some((x) => x.buildingId === 1806)).toBe(true);
    expect(armenian.buildings.some((x) => x.buildingId === 104)).toBe(false);
  });

  it('Generic 目录每项建筑、科技与兵种均能通过领域目标校验', () => {
    for (const age of [2, 3] as const) {
      const catalog = createCustomBuildCatalog(ctx, 'Generic', age);
      for (const b of catalog.buildings) {
        const d = draft();
        d.targetAge = age;
        d.buildings = [{ buildingId: b.buildingId, count: 1 }];
        expect(validateCustomBuildGoal(ctx, goalFromDraft(d)).ok, `age ${age} building ${b.buildingId}`).toBe(true);
      }
      for (const t of catalog.techs.filter((x) => x.available)) {
        const d = draft();
        d.targetAge = age;
        d.ecoTechs = [t.techId];
        expect(validateCustomBuildGoal(ctx, goalFromDraft(d)).ok, `age ${age} tech ${t.techId}`).toBe(true);
      }
      for (const u of catalog.units) {
        for (const site of u.sites) {
          const d = draft();
          d.targetAge = age;
          d.militaryProduction = [{ unitId: u.unitId, buildingId: site, count: 1 }];
          expect(validateCustomBuildGoal(ctx, goalFromDraft(d)).ok, `age ${age} unit ${u.unitId}@${site}`).toBe(true);
        }
      }
    }
  });

  it('切文明或时代自动移除失效项并合并规范化建筑', () => {
    const d = draft();
    d.civ = 'Bengalis';
    d.targetAge = 3;
    d.buildings = [{ buildingId: 82, count: 1 }];
    d.ecoTechs = [202, 203];
    d.militaryProduction = [{ unitId: 1759, buildingId: 82, count: 1 }];
    d.targetAge = 2;
    const r = reconcileDraftForCivAge(ctx, d);
    expect(r.draft.buildings).toEqual([]);
    expect(r.draft.ecoTechs).toEqual([202]);
    expect(r.draft.militaryProduction).toEqual([]);
    expect(r.notices.join(' ')).toContain('已从落地建筑移除');

    const arm = draft();
    arm.civ = 'Armenians';
    arm.buildings = [
      { buildingId: 104, count: 1 },
      { buildingId: 1806, count: 1 },
    ];
    const armReconciled = reconcileDraftForCivAge(ctx, arm);
    expect(armReconciled.draft.buildings).toEqual([{ buildingId: 1806, count: 2 }]);

    // P2-2 防回归：城堡切封建时清理仅城堡有效的 feudalAddedVils 与 phaseSplits.castle
    const castleOv = draft();
    castleOv.targetAge = 2;
    castleOv.overrides = {
      feudalClickVils: 22,
      feudalAddedVils: 6,
      phaseSplits: {
        dark: { food: 12, wood: 8, gold: 2, stone: 0 },
        castle: { food: 14, wood: 14, gold: 8, stone: 0 },
      },
    };
    const cleared = reconcileDraftForCivAge(ctx, castleOv);
    expect(cleared.draft.overrides.feudalClickVils).toBe(22);
    expect(cleared.draft.overrides.feudalAddedVils).toBeUndefined();
    expect(cleared.draft.overrides.phaseSplits?.dark).toEqual({ food: 12, wood: 8, gold: 2, stone: 0 });
    expect(cleared.draft.overrides.phaseSplits?.castle).toBeUndefined();
    expect(cleared.notices.join(' ')).toContain('已清理仅城堡时代有效的微调项');
  });

  it('防漏配按 buildingId 聚合求和，一键补足受单类上限与总建筑 6 座双约束', () => {
    const d = draft();
    d.militaryProduction = [
      { unitId: 6, buildingId: 87, count: 1 },
      { unitId: 7, buildingId: 87, count: 1 },
    ];
    expect(buildingShortfalls(d)).toEqual([{ buildingId: 87, needed: 2, selected: 0, missing: 2 }]);
    const filled = fillBuildingShortfall(d, 87, '靶场');
    expect(filled.error).toBeNull();
    expect(filled.draft?.buildings).toEqual([{ buildingId: 87, count: 2 }]);

    // 单类上限护栏：4 座靶场需求超出靶场落地建筑上限 3 座
    const overSingle = draft();
    overSingle.militaryProduction = [
      { unitId: 6, buildingId: 87, count: 2 },
      { unitId: 7, buildingId: 87, count: 2 },
    ];
    const singleBlocked = fillBuildingShortfall(overSingle, 87, '靶场');
    expect(singleBlocked.draft).toBeNull();
    expect(singleBlocked.error).toContain('靶场落地建筑上限为 3 座');

    // 总数上限护栏：已有 5 座其他建筑，再补 2 座靶场将超 6 座
    const overTotal = draft();
    overTotal.buildings = [
      { buildingId: 82, count: 2 },
      { buildingId: 101, count: 3 },
    ];
    overTotal.militaryProduction = [{ unitId: 6, buildingId: 87, count: 2 }];
    const totalBlocked = fillBuildingShortfall(overTotal, 87, '靶场');
    expect(totalBlocked.draft).toBeNull();
    expect(totalBlocked.error).toContain('超过 6 座');
  });

  it('既有 8 套模板无石料轨；含采石自定义时间线合并相邻同人数石料分段', () => {
    for (const bo of buildOrders) {
      const tl = simulateBuild(bo, 'Generic', ECO, {}, { walkTiles: 4, autoHouses: true });
      expect(buildView(tl, (id) => id).rows.stone).toEqual([]);
    }
    const bengalisCastle = draft();
    bengalisCastle.civ = 'Bengalis';
    bengalisCastle.buildings = [{ buildingId: 82, count: 1 }];
    bengalisCastle.militaryProduction = [{ unitId: 1759, buildingId: 82, count: 1 }];
    const plan = planDraft(ctx, bengalisCastle);
    expect(plan.status).toBe('feasible');
    const view = buildView(plan.timeline!, (id) => CORE.unitById[Number(id)]?.zh ?? id);
    expect(view.rows.stone.length).toBeGreaterThan(0);
    expect(view.rows.stone.every((seg) => /^\d+ 人采石$/.test(seg.label))).toBe(true);
    // 确认相邻同人数石料分段已正确合并（无连续相邻同 label 分段）
    for (let i = 1; i < view.rows.stone.length; i++) {
      const prev = view.rows.stone[i - 1]!;
      const curr = view.rows.stone[i]!;
      if (Math.abs(prev.to - curr.from) < 1e-6) {
        expect(curr.label).not.toBe(prev.label);
      }
    }
  });
});
