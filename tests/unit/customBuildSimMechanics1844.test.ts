import { beforeAll, describe, expect, it } from 'vitest';
import { loadCore, loadTrees } from '../../src/data';
import ecoRaw from '../../data/game/eco.json';
import units from '../../data/game/units.json';
import { buildOrders } from '../../src/data/buildOrders';
import { simulateBuild, type EcoData, type UpgradeData } from '../../src/domain/buildSim';
import { solveCustomBuildPlan, type CustomBuildPlannerContext } from '../../src/domain/customBuildPlanner';

let ctx: CustomBuildPlannerContext;
const eco = ecoRaw as unknown as EcoData;
const ups = Object.fromEntries((units as { id: number; up?: unknown }[]).filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;
beforeAll(async () => {
  ctx = { core: await loadCore(), trees: await loadTrees(), eco };
});

describe('custom build simulator mechanics', () => {
  it('legacy static build orders have no custom trace and remain deterministic', () => {
    for (const bo of buildOrders) {
      const a = simulateBuild(bo, 'Britons', eco, ups);
      const b = simulateBuild(bo, 'Britons', eco, ups);
      expect(a.customTrace).toBeUndefined();
      expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    }
  });

  it('finite natural food depletes and Huns can use a legal zero-house opening', () => {
    const r = solveCustomBuildPlan(ctx, {
      schemaVersion: 1,
      civ: 'Huns',
      targetAge: 2,
      steadyProduction: [
        { unitId: 83, buildingId: 109, count: 1 },
        { unitId: 448, buildingId: 101, count: 1 },
      ],
      overrides: { feudalClickVils: 18 },
    });
    expect(r.status).toBe('feasible');
    expect(r.timeline?.noHouses).toBe(true);
    expect(r.trace?.naturalFood.sheep.depletedAt).not.toBeNull();
    expect(r.trace?.naturalFood.sheep.remaining).toBe(0);
    expect(r.trace?.farms.built).toBeGreaterThan(0);
  });

  it('heavy construction is locked, extra population is granted, and castle production is observed', () => {
    const r = solveCustomBuildPlan(ctx, {
      schemaVersion: 1,
      civ: 'Khmer',
      targetAge: 3,
      milestoneBuildings: [{ buildingId: 82, count: 1 }],
      steadyProduction: [
        { unitId: 83, buildingId: 109, count: 1 },
        { unitId: 1120, buildingId: 82, count: 1 },
      ],
    });
    expect(r.status).toBe('feasible');
    const castleEvent = r.trace?.buildingEvents.find((x) => x.building === 82);
    expect(castleEvent).toBeDefined();
    expect(castleEvent?.builders).toBe(4);
    expect((castleEvent?.doneAt ?? 0) - (castleEvent?.startedAt ?? 0)).toBeGreaterThan(90);
    const castleSlot = r.trace?.slotVerifications.find((x) => x.buildingId === 82);
    expect(castleSlot?.batches).toBeGreaterThanOrEqual(3);
    expect(r.timeline?.steps.some((s) => s.pop.cap > 5)).toBe(true);
  });

  it('steady production records at least three consecutive batches on a feasible route', () => {
    const r = solveCustomBuildPlan(ctx, {
      schemaVersion: 1,
      civ: 'Huns',
      targetAge: 2,
      steadyProduction: [
        { unitId: 83, buildingId: 109, count: 1 },
        { unitId: 448, buildingId: 101, count: 1 },
      ],
    });
    expect(r.status).toBe('feasible');
    for (const slot of r.trace?.slotVerifications ?? []) {
      expect(slot.batches).toBeGreaterThanOrEqual(3);
      expect(slot.maxGapSec).toBeGreaterThanOrEqual(0);
    }
  });
});
