import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { CUSTOM_BUILD_SCHEMA_VERSION, type CustomBuildGoal } from '../../src/domain/customBuildPlanner';
import { cloneCustomBuildDraft, DEFAULT_CUSTOM_BUILD_DRAFT } from '../../src/features/builds/custom/customBuildCodec';
import { goalFromDraft, planDraft, previewSteadyState, recommendationsFromResult } from '../../src/features/builds/custom/plannerAdapter';
import { trees } from './helpers';

const ctx = { core: CORE, trees };
const draft = () => cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT);
const bengalis = () => {
  const d = draft();
  d.civ = 'Bengalis';
  d.buildings = [{ buildingId: 82, count: 1 }];
  d.militaryProduction = [{ unitId: 1759, buildingId: 82, count: 1 }];
  return d;
};

describe('issue 1845 plannerAdapter', () => {
  it('经济科技显式透传，schema 与维护口径完整进入领域目标', () => {
    const d = bengalis();
    d.ecoTechs = [];
    d.maintenance = false;
    const goal = goalFromDraft(d) as CustomBuildGoal;
    expect(goal.schemaVersion).toBe(CUSTOM_BUILD_SCHEMA_VERSION);
    expect(goal.techs).toEqual({ loom: 'dark', ecoTechs: [] });
    expect(goal.maintenance).toEqual({ includeHouses: false, includeFarmReseed: false });
  });

  it('默认双刃斧与训练维护木耗进入孟加拉战车稳态预览', () => {
    const preview = previewSteadyState(ctx, bengalis());
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(preview.steady.requiredVillagersCeil.stone).toBe(0);
    expect(preview.steady.houseMaintenancePerMin.wood).toBeGreaterThan(0);
    expect(preview.steady.requiredTotalVillagers).toBeGreaterThan(20);
  });

  it('孟加拉一堡战车可求解，推荐值提取完整', () => {
    const result = planDraft(ctx, bengalis());
    expect(result.status).toBe('feasible');
    expect(result.timeline?.steps.some((x) => x.action === 'train' && x.entity?.id === '1759')).toBe(true);
    expect(result.milestones?.steadyWindowVerified).toBe(true);
    const rec = recommendationsFromResult(result);
    expect(rec.feudalClickVils).toBeGreaterThanOrEqual(14);
    expect(rec.feudalClickVils).toBeLessThanOrEqual(40);
    expect(rec.phaseSplits.dark).toBeTruthy();
    expect(rec.phaseSplits.castle).toBeTruthy();
  });

  it('纯军事停农目标不静默追加 TC 产民', () => {
    const d = bengalis();
    d.tcVillagers = 0;
    const goal = goalFromDraft(d);
    expect(goal.steadyProduction!.some((x) => x.unitId === 83)).toBe(false);
  });
});
