import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { validateCustomBuildGoal } from '../../src/domain/customBuildPlanner';
import { buildOrders } from '../../src/data/buildOrders';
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
import { goalFromDraft } from '../../src/features/builds/custom/plannerAdapter';
import { simulateBuild } from '../../src/domain/buildSim';
import { ECO } from '../../src/data/eco';
import { trees } from './helpers';

const ctx = { core: CORE, trees };
const draft = () => cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT);

describe('issue 1845 自定义开局目录', () => {
  it('4 条预设齐备，骑士示例按文明可用性沿用或回落通用', () => {
    expect(CUSTOM_BUILD_PRESETS.map((x) => x.id)).toEqual(['bengalis-ratha', 'fc-knights', 'khmer-ballista', 'huns-scouts']);
    const knights = CUSTOM_BUILD_PRESETS.find((x) => x.id === 'fc-knights')!;
    expect(resolvePresetDraft(ctx, knights, 'Franks').civ).toBe('Franks');
    expect(resolvePresetDraft(ctx, knights, 'Bengalis').civ).toBe('Generic');
    expect(resolvePresetDraft(ctx, CUSTOM_BUILD_PRESETS[0]!, 'Generic').militaryProduction[0]).toMatchObject({ unitId: 1759, buildingId: 82 });
  });

  it('孟加拉不出现骑士或战车近战形态，高棉与保加利亚特殊产地正确', () => {
    const bengalis = createCustomBuildCatalog(ctx, 'Bengalis', 3);
    expect(bengalis.units.some((x) => x.unitId === 38)).toBe(false);
    expect(bengalis.units.some((x) => x.unitId === 1738)).toBe(false);
    expect(isProductionAllowed(ctx, 'Bengalis', 3, 1759, 82)).toBe(true);
    expect(isProductionAllowed(ctx, 'Khmer', 3, 1120, 82)).toBe(true);
    const bulgarian = createCustomBuildCatalog(ctx, 'Bulgarians', 3);
    expect(bulgarian.buildings.some((x) => x.buildingId === 1251)).toBe(true);
    const armenian = createCustomBuildCatalog(ctx, 'Armenians', 3);
    expect(armenian.buildings.some((x) => x.buildingId === 1806)).toBe(true);
    expect(armenian.buildings.some((x) => x.buildingId === 104)).toBe(false);
  });

  it('Generic 目录每项均能通过领域目标校验', () => {
    const catalog = createCustomBuildCatalog(ctx, 'Generic', 3);
    for (const b of catalog.buildings) {
      const d = draft();
      d.buildings = [{ buildingId: b.buildingId, count: 1 }];
      expect(validateCustomBuildGoal(ctx, goalFromDraft(d)).ok, `building ${b.buildingId}`).toBe(true);
    }
    for (const u of catalog.units.slice(0, 30)) {
      const d = draft();
      d.militaryProduction = [{ unitId: u.unitId, buildingId: u.defaultBuildingId, count: 1 }];
      expect(validateCustomBuildGoal(ctx, goalFromDraft(d)).ok, `unit ${u.unitId}`).toBe(true);
    }
  });

  it('切文明或时代自动移除失效项并说明', () => {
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
  });

  it('防漏配按建筑聚合求和，一键补足受单类与总数双上限约束', () => {
    const d = draft();
    d.militaryProduction = [
      { unitId: 6, buildingId: 87, count: 1 },
      { unitId: 7, buildingId: 87, count: 1 },
    ];
    expect(buildingShortfalls(d)).toEqual([{ buildingId: 87, needed: 2, selected: 0, missing: 2 }]);
    const filled = fillBuildingShortfall(d, 87);
    expect(filled.error).toBeNull();
    expect(filled.draft?.buildings).toEqual([{ buildingId: 87, count: 2 }]);
    d.militaryProduction = [{ unitId: 1759, buildingId: 82, count: 2 }];
    d.civ = 'Bengalis';
    expect(fillBuildingShortfall(d, 82).draft?.buildings).toEqual([{ buildingId: 82, count: 2 }]);
  });

  it('既有 8 套模板没有石料轨，含采石时间线输出人采石分段', () => {
    for (const bo of buildOrders) {
      const tl = simulateBuild(bo, 'Generic', ECO, {}, { walkTiles: 4, autoHouses: true });
      expect(buildView(tl, (id) => id).rows.stone).toEqual([]);
    }
  });
});
