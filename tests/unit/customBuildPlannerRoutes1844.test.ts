import { beforeAll, describe, expect, it } from 'vitest';
import { loadCore, loadTrees } from '../../src/data';
import ecoRaw from '../../data/game/eco.json';
import type { EcoData } from '../../src/domain/buildSim';
import { planCustomBuild, type CustomBuildGoal, type CustomBuildPlannerContext } from '../../src/domain/customBuildPlanner';

let ctx: CustomBuildPlannerContext;
const eco = ecoRaw as unknown as EcoData;

beforeAll(async () => {
  ctx = { core: await loadCore(), trees: await loadTrees(), eco };
});

const goal = (patch: Partial<CustomBuildGoal>): CustomBuildGoal => ({
  schemaVersion: 1,
  civ: 'Franks',
  targetAge: 3,
  ...patch,
});

describe('custom build planner representative routes', () => {
  it('Bengalis castle ratha route passes strict C1-C8 with realistic milestones and locked Castle builders', () => {
    const r = planCustomBuild(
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
    expect(r.status).toBe('feasible');
    expect(r.timeline?.tcIdleTotal ?? 99).toBeLessThanOrEqual(15);
    expect(r.trace?.darkMaxSingleTcIdleSec ?? 99).toBeLessThanOrEqual(5);
    expect(r.milestones?.targetAgeReachedAt ?? 0).toBeGreaterThan(800);
    expect(r.milestones?.targetAgeReachedAt ?? 9999).toBeLessThan(1150);
    expect(r.milestones?.feudalClick?.pop.military).toBe(1);
    expect(r.milestones?.castleReach?.pop.military).toBe(1);
    expect(r.milestones?.castleReach?.pop.villagers ?? 0).toBeGreaterThanOrEqual(28);
    expect(r.milestones?.milestonesStartedAt ?? 0).toBeGreaterThanOrEqual(r.milestones?.targetAgeReachedAt ?? 9999);
    expect(r.milestones?.milestonesCompletedAt ?? 0).toBeGreaterThanOrEqual((r.milestones?.milestonesStartedAt ?? 0) + 95);
    expect(r.milestones?.firstUnitDoneAt ?? 0).toBeGreaterThan(r.milestones?.milestonesCompletedAt ?? 0);
    const castleEv = r.trace?.buildingEvents.find((e) => e.building === 82);
    expect(castleEv?.builders).toBe(4);
    expect((castleEv?.doneAt ?? 0) - (castleEv?.startedAt ?? 0)).toBeGreaterThanOrEqual(99);
    expect(r.trace?.slotVerifications.every((s) => s.continuous && s.batches >= 3 && s.maxGapSec <= 2)).toBe(true);
    expect(r.steadyState?.coversSteadySpend).toBe(true);
  });

  it('Franks double-stable knight route builds Barracks prereq and sustains two continuous stables + TC', () => {
    const r = planCustomBuild(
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
    expect(r.status).toBe('feasible');
    expect(r.timeline?.buildingsDone.some((b) => b.building === 12)).toBe(true);
    expect(r.timeline?.buildingsDone.filter((b) => b.building === 101).length).toBeGreaterThanOrEqual(2);
    expect(r.timeline?.tcIdleTotal ?? 99).toBeLessThanOrEqual(15);
    expect(r.steadyState?.requiredTotalVillagers).toBeGreaterThanOrEqual(30);
    expect(r.steadyState?.coversSteadySpend).toBe(true);
    const stableSlots = r.trace?.slotVerifications.filter((s) => s.buildingId === 101) ?? [];
    expect(stableSlots.length).toBe(2);
    expect(stableSlots.every((s) => s.continuous && s.batches >= 3 && s.maxGapSec <= 2)).toBe(true);
  });

  it('Khmer skips auto prerequisites yet honors explicit Blacksmith 103 when requested', () => {
    for (const row of [
      { unitId: 1120, buildingId: 82, count: 1 },
      { unitId: 1132, buildingId: 101, count: 1 },
    ]) {
      const r = planCustomBuild(
        ctx,
        goal({
          civ: 'Khmer',
          milestoneBuildings: [{ buildingId: row.buildingId, count: 1 }],
          steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }, row],
        }),
      );
      expect(r.status).toBe('feasible');
      expect(r.order?.steps.some((s) => s.actions.some((a) => a.type === 'build' && [12, 84, 103].includes(a.building)))).toBe(false);
      expect(r.trace?.slotVerifications.every((s) => s.continuous && s.batches >= 3 && s.maxGapSec <= 2)).toBe(true);
    }
    const withExplicit = planCustomBuild(
      ctx,
      goal({
        civ: 'Khmer',
        milestoneBuildings: [{ buildingId: 103, count: 1 }],
        steadyProduction: [
          { unitId: 83, buildingId: 109, count: 1 },
          { unitId: 1132, buildingId: 101, count: 1 },
        ],
      }),
    );
    expect(withExplicit.status).toBe('feasible');
    expect(withExplicit.timeline?.buildingsDone.some((b) => b.building === 103)).toBe(true);
  });

  it('Huns 19-pop feudal scouts hits realistic feudal window with zero houses and strict C1-C8', () => {
    const r = planCustomBuild(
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
    expect(r.status).toBe('feasible');
    expect('simParams' in r.goal ? r.goal.simParams?.autoHouses : true).toBe(false);
    expect(r.milestones?.feudalClick?.pop).toEqual({ villagers: 18, military: 1, totalPop: 19 });
    expect(r.milestones?.targetAgeReachedAt ?? 0).toBeGreaterThanOrEqual(480);
    expect(r.milestones?.targetAgeReachedAt ?? 9999).toBeLessThanOrEqual(580);
    expect(r.timeline?.noHouses).toBe(true);
    expect(r.order?.steps.some((s) => s.actions.some((a) => a.type === 'build' && a.building === 70))).toBe(false);
    expect(r.timeline?.tcIdleTotal ?? 99).toBeLessThanOrEqual(15);
    expect(r.trace?.slotVerifications.every((s) => s.continuous && s.batches >= 3 && s.maxGapSec <= 2)).toBe(true);
  });

  it('deer pushing 0 / 2 / 3 shifts net food and reduces transition farms deterministically', () => {
    const rows = ([0, 2, 3] as const).map((deerCount) => {
      const r = planCustomBuild(
        ctx,
        goal({
          civ: 'Britons',
          targetAge: 2,
          mapFood: { deerCount },
          steadyProduction: [
            { unitId: 83, buildingId: 109, count: 1 },
            { unitId: 4, buildingId: 87, count: 1 },
          ],
        }),
      );
      return {
        deerCount,
        status: r.status,
        net: r.foodBudget?.totalNetFood ?? 0,
        trans: r.foodBudget?.transitionFarmsBuilt ?? 0,
      };
    });
    expect(rows.every((x) => x.status === 'feasible')).toBe(true);
    expect(rows[0]!.net).toBeCloseTo(2068.4, 1);
    expect(rows[1]!.net).toBeCloseTo(2314.8, 1);
    expect(rows[2]!.net).toBeCloseTo(2438.0, 1);
    expect(rows[0]!.trans).toBeGreaterThan(rows[1]!.trans);
    expect(rows[1]!.trans).toBeGreaterThan(rows[2]!.trans);
  });

  it('contrasts Armenian supported route vs fortified church 1806 degraded route with deduplicated reasons', () => {
    const supported = planCustomBuild(
      ctx,
      goal({
        civ: 'Armenians',
        steadyProduction: [
          { unitId: 38, buildingId: 101, count: 1 },
          { unitId: 83, buildingId: 109, count: 1 },
        ],
      }),
    );
    expect(supported.status).toBe('feasible');
    expect(supported.civSupport?.supported).toBe(true);
    expect(supported.civSupport?.degradedToGenericEco).toBe(false);
    expect(supported.timeline?.buildingsDone.some((b) => b.building === 1808)).toBe(true);
    expect(supported.timeline?.buildingsDone.some((b) => b.building === 562)).toBe(false);

    for (const unitId of [125, 1811] as const) {
      const degraded = planCustomBuild(
        ctx,
        goal({
          civ: 'Armenians',
          milestoneBuildings: [{ buildingId: 1806, count: 1 }],
          steadyProduction: [
            { unitId, buildingId: 1806, count: 1 },
            { unitId: 83, buildingId: 109, count: 1 },
          ],
        }),
      );
      expect(degraded.status).toBe('feasible');
      expect(degraded.civSupport?.supported).toBe(false);
      expect(degraded.civSupport?.degradedToGenericEco).toBe(true);
      expect(degraded.civSupport?.simulatedEcoCiv).toBe('Generic');
      expect(degraded.civSupport?.reasons.length).toBe(1);
      expect(degraded.civSupport?.stillValidNotes.length).toBeGreaterThanOrEqual(4);
    }
  });

  it('handles special civ infrastructures (Poles, Georgians, Chinese, Franks 2-TC and feudalAddedVils=0)', () => {
    const poles = planCustomBuild(
      ctx,
      goal({
        civ: 'Poles',
        steadyProduction: [
          { unitId: 38, buildingId: 101, count: 1 },
          { unitId: 83, buildingId: 109, count: 1 },
        ],
      }),
    );
    expect(poles.status).toBe('feasible');
    expect(poles.timeline?.buildingsDone.some((b) => b.building === 562)).toBe(true);
    expect(poles.timeline?.buildingsDone.some((b) => b.building === 1734)).toBe(true);
    expect(poles.timeline?.buildingsDone.some((b) => b.building === 2556)).toBe(false);

    const georgians = planCustomBuild(
      ctx,
      goal({
        civ: 'Georgians',
        steadyProduction: [
          { unitId: 38, buildingId: 101, count: 1 },
          { unitId: 83, buildingId: 109, count: 1 },
        ],
      }),
    );
    expect(georgians.status).toBe('feasible');
    expect(georgians.timeline?.buildingsDone.some((b) => b.building === 1808)).toBe(true);

    const chinese = planCustomBuild(
      ctx,
      goal({
        civ: 'Chinese',
        steadyProduction: [
          { unitId: 38, buildingId: 101, count: 1 },
          { unitId: 83, buildingId: 109, count: 1 },
        ],
      }),
    );
    expect(chinese.timeline?.anomalies.some((a) => a.type === 'timeout')).toBe(false);
    expect(chinese.milestones?.targetAgeReachedAt ?? 9999).toBeLessThan(1500);
    expect(chinese.timeline?.tcIdleTotal ?? 99).toBeLessThanOrEqual(15);

    const franks2tc = planCustomBuild(
      ctx,
      goal({ civ: 'Franks', milestoneBuildings: [{ buildingId: 109, count: 1 }], steadyProduction: [{ unitId: 83, buildingId: 109, count: 2 }] }),
    );
    expect(franks2tc.status).toBe('feasible');
    expect(franks2tc.trace?.slotVerifications.every((s) => s.continuous && s.batches >= 3)).toBe(true);

    // feudalAddedVils = 0 必须合法进入仿真，不得报 shape_invalid
    const zeroAdded = planCustomBuild(
      ctx,
      goal({
        civ: 'Franks',
        milestoneBuildings: [{ buildingId: 109, count: 1 }],
        steadyProduction: [{ unitId: 83, buildingId: 109, count: 2 }],
        overrides: { feudalAddedVils: 0 },
      }),
    );
    expect(zeroAdded.blockers.some((b) => b.code === 'shape_invalid')).toBe(false);
    expect(zeroAdded.timeline).not.toBeNull();
  });

  it('meets uncached performance budget (median <= 250ms, real 24-iteration worst-case <= 1500ms)', () => {
    const standard = goal({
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
      const json = JSON.stringify(planCustomBuild(ctx, standard, { recordIterationTrace: false }));
      times.push(performance.now() - t0);
      first ||= json;
      expect(json).toBe(first);
    }
    times.sort((a, b) => a - b);
    expect(times[2]).toBeLessThanOrEqual(250);

    const tWorst = performance.now();
    const worst = planCustomBuild(
      ctx,
      goal({
        civ: 'Franks',
        milestoneBuildings: [{ buildingId: 109, count: 1 }],
        steadyProduction: [{ unitId: 83, buildingId: 109, count: 2 }],
        overrides: { feudalAddedVils: 0 },
        maxIterations: 24,
      }),
    );
    const worstMs = performance.now() - tWorst;
    expect(worst.status).toBe('infeasible');
    expect(worst.iterations).toBe(24);
    expect(worstMs).toBeLessThanOrEqual(1500);
  });
});
