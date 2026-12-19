import { expect } from 'vitest';
import { CORE } from '../../../src/data/core';
import { ECO } from '../../../src/data/eco';
import { DATA_SOURCES } from '../../../src/data/sources';
import {
  findTimelineSeriesSampleAt,
  simulateBuild,
  type BuildTimeline,
  type EcoData,
  type Res,
  type Stock,
  type UpgradeData,
} from '../../../src/domain/buildSim';
import type { TimelineSeriesTrace } from '../../../src/domain/buildSimTimelineSeries';
import type { CustomBuildGoal, CustomBuildPlannerContext } from '../../../src/domain/customBuildPlanner';
import { DAT } from '../../../src/domain/datEffects';
import { mixedDataVersion } from '../../../src/domain/mixedDuelParams';
import { effectiveTimelineEndSec } from '../../../src/domain/sandboxDuelExport';
import type { SandboxTimeSnapshot } from '../../../src/domain/sandboxSnapshot';
import { buildSnapshotDataLookup } from '../../../src/domain/sandboxSnapshotLookup';
import { CORE_CATALOG, SIM_CTX, TREES } from './coreContext';

export { CORE_CATALOG, SIM_CTX, TREES };
export const ECO_DATA = ECO as unknown as EcoData;
export const UPS = Object.fromEntries(CORE.units.filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;
export const UNIT_ZH = Object.fromEntries(CORE.units.map((u) => [String(u.id), u.zh]));
export const LOOKUP = buildSnapshotDataLookup(CORE, DAT.civs);
export const DATA_VER = mixedDataVersion(DATA_SOURCES);
export const RES4: readonly Res[] = ['food', 'wood', 'gold', 'stone'];
export const ZERO_STOCK: Stock = { food: 0, wood: 0, gold: 0, stone: 0 };
export const ZERO_VILS = { food: 0, wood: 0, gold: 0, stone: 0, build: 0, harassed: 0, idle: 0 };
export const PLANNER_CTX: CustomBuildPlannerContext = { core: CORE, trees: TREES, eco: ECO_DATA };

export function franksMainGoal(overrides: Partial<CustomBuildGoal> = {}): CustomBuildGoal {
  return {
    civ: 'Franks',
    targetAge: 3,
    milestoneBuildings: [
      { buildingId: 101, count: 1 },
      { buildingId: 104, count: 1 },
    ],
    techs: { ecoTechs: [14, 202] },
    steadyProduction: [
      { unitId: 83, buildingId: 109, count: 1 },
      { unitId: 38, buildingId: 101, count: 1 },
      { unitId: 125, buildingId: 104, count: 1 },
    ],
    horizonSec: 1500,
    ...overrides,
  };
}

export function assertFullConservation(tl: BuildTimeline, label: string, stride = 1) {
  const obs = tl.observationTrace;
  const series = tl.timelineSeries;
  expect(obs, `${label} 应产出 observationTrace`).toBeDefined();
  expect(obs!.ledgerComplete, `${label} ledgerComplete 应为 true`).toBe(true);
  expect(series, `${label} 应产出 timelineSeries`).toBeDefined();
  const endTenth = Math.round(effectiveTimelineEndSec(tl) * 10);

  const running: Stock = { ...obs!.preSpendStock };
  let evIdx = 0;
  const evs = obs!.cashflowEvents;
  for (let tenth = 0; tenth <= endTenth; tenth++) {
    const sec = tenth / 10;
    while (evIdx < evs.length && evs[evIdx]!.atSec <= sec + 1e-6) {
      const d = evs[evIdx]!.delta;
      running.food += d.food;
      running.wood += d.wood;
      running.gold += d.gold;
      running.stone += d.stone;
      evIdx++;
    }
    if (tenth % stride !== 0 && tenth !== endTenth) continue;
    const sample = findTimelineSeriesSampleAt(series!.samples, sec)!;
    for (const r of RES4) {
      expect(Math.abs(running[r] - sample.stock[r]), `${label} @ ${sec}s ${r} 累计守恒残差`).toBeLessThan(1e-5);
    }
  }
}

export function assertCashflowIdentity(sim: ReturnType<typeof simulateBuild>, resList: readonly (keyof Stock)[] = RES4) {
  const obs = sim.observationTrace;
  expect(obs).toBeDefined();
  const lastStep = sim.steps[sim.steps.length - 1]!;
  for (const r of resList) {
    const deltaSum = obs!.cashflowEvents.reduce((acc, ev) => acc + ev.delta[r], 0);
    expect(obs!.preSpendStock[r] + deltaSum, `cashflow identity ${r}`).toBeCloseTo(lastStep.stock[r], 2);
  }
}

export function assertSeriesInvariants(trace: TimelineSeriesTrace | undefined, label: string) {
  expect(trace, `${label} 应生成 timelineSeries`).toBeDefined();
  const s = trace!.samples;
  expect([s.length >= 2, s[0]!.atSec, Number.isFinite(trace!.endSec) && trace!.endSec > 0, trace!.landingEndSec <= trace!.endSec + 1e-6], label).toEqual([true, 0, true, true]);
  expect(s[s.length - 1]!.atSec, `${label} 末帧等于 endSec`).toBeCloseTo(trace!.endSec, 6);
  for (let i = 0; i < s.length; i++) {
    const f = s[i]!;
    if (i > 0) expect(f.atSec, `${label} 第 ${i} 帧时间严格递增`).toBeGreaterThan(s[i - 1]!.atSec);
    const v = f.villagers;
    const buckets = [v.food, v.wood, v.gold, v.stone, v.build, v.harassed, v.idle];
    for (const b of buckets) expect(Number.isInteger(b) && b >= 0, `${label} @${f.atSec} 桶为非负整数`).toBe(true);
    expect(v.food + v.wood + v.gold + v.stone + v.build + v.harassed + v.idle, `${label} @${f.atSec} 7 桶守恒`).toBe(f.aliveVillagers);
    expect([
      Number.isFinite(f.popUsed) && Number.isFinite(f.popCap) && f.popUsed >= f.aliveVillagers,
      Number.isInteger(f.combatArmyCount) && f.combatArmyCount >= 0,
      Number.isInteger(f.fishingShips) && f.fishingShips >= 0,
    ], label).toEqual([true, true, true]);
    for (const r of RES4) {
      expect(Number.isFinite(f.stock[r]) && Number.isFinite(f.cumulativeGathered[r]) && f.cumulativeGathered[r] >= -1e-9, `${label}@${f.atSec} ${r}`).toBe(true);
    }
  }
}

export const makeSyntheticTimeline = (overrides: Partial<BuildTimeline> = {}): BuildTimeline => ({
  buildId: 'synthetic-1959',
  civ: 'Franks',
  variant: null,
  params: { walkTiles: 4, nearTiles: 2, idleThreshold: 2, team: false, autoHouses: true, carryModel: 'discrete-trip' },
  ageUps: [
    { age: 'feudal', clickAt: 480, reachAt: 610, errSec: { early: 0, late: 0 } },
    { age: 'castle', clickAt: 760, reachAt: 920, errSec: { early: 0, late: 0 } },
  ],
  steps: [
    {
      index: 0, vils: 3, action: 'assign', startAt: 0, doneAt: 10, errSec: { early: 0, late: 0 },
      stock: { food: 200, wood: 200, gold: 100, stone: 200 }, pop: { used: 4, cap: 5 },
      villagers: { food: 3, wood: 0, gold: 0, stone: 0, build: 0, idle: 0 }, anomalies: [],
    },
  ],
  buildingsDone: [],
  anomalies: [],
  tcIdleTotal: 0,
  noHouses: false,
  housePaidAt: [],
  skippedHouseSteps: [],
  villagerEvents: [{ from: 0, to: 25, step: 0 }],
  combatTrace: {
    startVillagers: 3,
    armyBatches: [
      { unitId: 38, buildingId: 101, startedAt: 990.0, doneAt: 1020.0, source: 'steady' },
      { unitId: 38, buildingId: 101, startedAt: 990.1, doneAt: 1020.1, source: 'steady' },
      { unitId: 38, buildingId: 101, startedAt: 1000.0, doneAt: 1030.0, source: 'steady' },
    ],
    unitUpgrades: [],
    techDoneAt: { 67: 1020.0 },
  },
  model: { version: 'm2-0.2', assumptions: [] },
  ...overrides,
});

export const makeSynthSnap = (partial: Partial<SandboxTimeSnapshot>): SandboxTimeSnapshot => ({
  atSec: 1200, requestedSec: 1200, clamped: false, timelineEndSec: 1500,
  civ: 'Franks', buildId: 'snap-test', reachedAge: 3,
  villagers: { alive: 40, start: 3, paid: 37, bonus: 0, byTask: { food: 16, wood: 14, gold: 10, stone: 0, build: 0, idle: 0 }, byTaskExact: true },
  activeTcCount: 1, startingScoutIncluded: false, startingScoutCount: 1,
  army: [], inTrainingArmy: [], completedTechIds: [],
  economy: { stock: ZERO_STOCK, cumulativeGathered: ZERO_STOCK, spentEco: ZERO_STOCK, spentMilitary: ZERO_STOCK, marketNet: ZERO_STOCK, hasMacroLedger: false },
  firstCombatUnitAt: null,
  ...partial,
});
