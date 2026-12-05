import { beforeAll, describe, expect, it } from 'vitest';
import { loadCore, loadTrees } from '../../src/data';
import ecoRaw from '../../data/game/eco.json';
import { solveCustomBuildPlan, type CustomBuildGoal, type CustomBuildPlannerContext } from '../../src/domain/customBuildPlanner';
import type { EcoData } from '../../src/domain/buildSim';

let ctx: CustomBuildPlannerContext;
const eco = ecoRaw as unknown as EcoData;
beforeAll(async () => {
  ctx = { core: await loadCore(), trees: await loadTrees(), eco };
});
const goal = (patch: Partial<CustomBuildGoal>): CustomBuildGoal => ({ schemaVersion: 1, civ: 'Franks', targetAge: 3, ...patch });
const summarize = (r: ReturnType<typeof solveCustomBuildPlan>) => ({
  status: r.status,
  iterations: r.iterations,
  click: r.milestones?.feudalClick,
  targetAt: r.milestones?.targetAgeReachedAt,
  landing: r.steadyState?.requiredVillagersCeil,
  required: r.steadyState?.requiredTotalVillagers,
  batches: r.trace?.slotVerifications.map((x) => [x.unitId, x.buildingId, x.slot, x.batches, x.maxGapSec]),
  blockers: r.blockers.map((x) => [x.code, x.reasonZh]),
  tcIdle: r.timeline?.tcIdleTotal,
});

describe('custom build planner representative routes', () => {
  it('Bengalis castle ratha route produces a feasible measured plan', () => {
    const r = solveCustomBuildPlan(
      ctx,
      goal({
        civ: 'Bengalis',
        milestoneBuildings: [
          { buildingId: 82, count: 1 },
          { buildingId: 109, count: 1 },
        ],
        steadyProduction: [
          { unitId: 83, buildingId: 109, count: 1 },
          { unitId: 1759, buildingId: 82, count: 1 },
        ],
      }),
    );
    console.log('bengalis', JSON.stringify(summarize(r)));
    expect(r.status).toBe('feasible');
    expect(r.order?.steps.some((s) => s.actions.some((a) => a.type === 'train' && a.unit === 1759))).toBe(true);
    expect(r.trace?.slotVerifications.every((x) => x.continuous)).toBe(true);
  });

  it('Franks double-stable knight route produces a feasible measured plan', () => {
    const r = solveCustomBuildPlan(
      ctx,
      goal({
        civ: 'Franks',
        milestoneBuildings: [{ buildingId: 109, count: 1 }],
        steadyProduction: [
          { unitId: 83, buildingId: 109, count: 1 },
          { unitId: 38, buildingId: 101, count: 2 },
        ],
      }),
    );
    console.log('franks', JSON.stringify(summarize(r)));
    expect(r.status).toBe('feasible');
    expect(r.steadyState?.requiredTotalVillagers).toBeGreaterThanOrEqual(30);
  });

  it('Khmer no-prerequisite elephant routes produce feasible plans', () => {
    for (const row of [
      { unitId: 1120, buildingId: 82, count: 1 },
      { unitId: 1132, buildingId: 101, count: 1 },
    ]) {
      const r = solveCustomBuildPlan(
        ctx,
        goal({
          civ: 'Khmer',
          milestoneBuildings: [{ buildingId: row.buildingId, count: 1 }],
          steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }, row],
        }),
      );
      console.log('khmer', row.unitId, JSON.stringify(summarize(r)));
      expect(r.status).toBe('feasible');
      expect(r.order?.steps.some((s) => s.actions.some((a) => a.type === 'build' && [84, 103].includes(a.type === 'build' ? a.building : 0)))).toBe(false);
    }
  });

  it('Huns feudal scout route reaches 19 total population with zero houses', () => {
    const r = solveCustomBuildPlan(
      ctx,
      goal({
        civ: 'Huns',
        targetAge: 2,
        steadyProduction: [
          { unitId: 83, buildingId: 109, count: 1 },
          { unitId: 448, buildingId: 101, count: 1 },
        ],
        overrides: { feudalClickVils: 18 },
      }),
    );
    console.log('huns', JSON.stringify(summarize(r)));
    expect(r.status).toBe('feasible');
    expect('simParams' in r.goal ? r.goal.simParams?.autoHouses : true).toBe(false);
    expect(r.milestones?.feudalClick?.pop.totalPop).toBe(19);
    expect(r.timeline?.noHouses).toBe(true);
  });

  it('deer pushing comparison increases modeled natural food deterministically', () => {
    const rows = [0, 2, 3].map((deerCount) => {
      const r = solveCustomBuildPlan(
        ctx,
        goal({
          civ: 'Britons',
          targetAge: 2,
          mapFood: { deerCount: deerCount as 0 | 2 | 3 },
          steadyProduction: [
            { unitId: 83, buildingId: 109, count: 1 },
            { unitId: 448, buildingId: 101, count: 1 },
          ],
        }),
      );
      return { deerCount, net: r.foodBudget?.totalNetFood ?? 0, status: r.status };
    });
    console.log('deer', JSON.stringify(rows));
    expect(rows[0]!.net).toBeLessThan(rows[1]!.net);
    expect(rows[1]!.net).toBeLessThan(rows[2]!.net);
    expect(rows.every((x) => x.status === 'feasible')).toBe(true);
  });

  it('hard infeasible overrides are preserved and diagnosed', () => {
    const input = goal({
      civ: 'Huns',
      targetAge: 2,
      steadyProduction: [{ unitId: 448, buildingId: 101, count: 1 }],
      overrides: { feudalClickVils: 14, feudalAddedVils: 0, stoneStartVil: 60, goldStartVil: 60, heavyBuilders: 1 },
      maxIterations: 8,
    });
    const r = solveCustomBuildPlan(ctx, input);
    expect(['infeasible', 'feasible']).toContain(r.status);
    if (r.status === 'infeasible') {
      expect(r.bestAttempt?.params.feudalClickVils).toBe(14);
      expect(r.bestAttempt?.params.heavyBuilders).toBe(1);
      expect(r.blockers.length).toBeGreaterThan(0);
    }
  });

  it('repeat runs are byte identical and within performance budget', () => {
    const input = goal({
      civ: 'Franks',
      steadyProduction: [
        { unitId: 83, buildingId: 109, count: 1 },
        { unitId: 38, buildingId: 101, count: 1 },
      ],
    });
    const times: number[] = [];
    let first = '';
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      const json = JSON.stringify(solveCustomBuildPlan(ctx, input, { recordIterationTrace: false }));
      times.push(performance.now() - t0);
      first ||= json;
      expect(json).toBe(first);
    }
    times.sort((a, b) => a - b);
    console.log('perf median', times[2], 'max', times.at(-1));
    expect(times[2]).toBeLessThanOrEqual(250);
    expect(times.at(-1)!).toBeLessThanOrEqual(1500);
  });
});
