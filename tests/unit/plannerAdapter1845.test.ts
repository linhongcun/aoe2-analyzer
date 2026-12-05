import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { CUSTOM_BUILD_SCHEMA_VERSION, type CustomBuildGoal } from '../../src/domain/customBuildPlanner';
import { cloneCustomBuildDraft, DEFAULT_CUSTOM_BUILD_DRAFT } from '../../src/features/builds/custom/customBuildCodec';
import {
  goalFromDraft,
  planDraft,
  previewSteadyState,
  pureTrainingVillagersCeil,
  recommendationsFromResult,
  targetAgeTiming,
} from '../../src/features/builds/custom/plannerAdapter';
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

  it('关双刃斧且关维护时，孟加拉一堡战车+1TC 稳态：木/金/石与持续生产页同源一致，农田按本页校准计为 6 人', () => {
    const d = bengalis();
    d.ecoTechs = [];
    d.maintenance = false;
    const preview = previewSteadyState(ctx, d);
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(preview.steady.requiredVillagersCeil).toEqual({ food: 6, wood: 9, gold: 10, stone: 0 });
    expect(pureTrainingVillagersCeil(preview.steady)).toEqual({ food: 6, wood: 9, gold: 10, stone: 0 });
  });

  it('开启维护时 pureTrainingVillagersCeil 与含维护总量严格分列', () => {
    const preview = previewSteadyState(ctx, bengalis());
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    const pure = pureTrainingVillagersCeil(preview.steady);
    expect(preview.steady.requiredVillagersCeil.stone).toBe(0);
    expect(preview.steady.houseMaintenancePerMin.wood).toBeGreaterThan(0);
    expect(preview.steady.requiredVillagersCeil.wood).toBeGreaterThan(pure.wood);
  });

  it('孟加拉一堡战车可求解，推荐值优先读取 bestAttempt 并输出点时代双人口', () => {
    const result = planDraft(ctx, bengalis());
    expect(result.status).toBe('feasible');
    expect(result.timeline?.steps.some((x) => x.action === 'train' && x.entity?.id === '1759')).toBe(true);
    expect(result.milestones?.steadyWindowVerified).toBe(true);
    const rec = recommendationsFromResult(result);
    const finalIter = result.iterationTrace?.at(-1);
    expect(rec.feudalClickVils).toBe(finalIter?.feudalClickVils);
    expect(rec.stoneStartVil).toBe(finalIter?.stoneStartVil);
    expect(rec.phaseSplits.dark).toBeTruthy();
    expect(rec.phaseSplits.castle).toBeTruthy();
    const timing = targetAgeTiming(result);
    expect(timing.at).toBeGreaterThan(0);
    expect(timing.clickPop?.villagers).toBeGreaterThan(0);
    expect(timing.clickPop?.totalPop).toBe((timing.clickPop?.villagers ?? 0) + 1);
  });

  it('纯军事停农目标不静默追加 TC 产民', () => {
    const d = bengalis();
    d.tcVillagers = 0;
    const goal = goalFromDraft(d);
    expect(goal.steadyProduction!.some((x) => x.unitId === 83)).toBe(false);
  });
});
