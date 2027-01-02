import { beforeAll, describe, expect, it } from 'vitest';
import { civs, loadTrees } from '../../src/data';
import { CORE } from '../../src/data/core';
import { getMapPhysicalModel } from '../../src/data/mapModels';
import type { BuildTimeline } from '../../src/domain/buildSim';
import { planCustomBuild, solveCustomBuildPlan, validateCustomBuildGoal, type CustomBuildGoal } from '../../src/domain/customBuildPlanner';
import { createCustomSimRuntime } from '../../src/domain/customBuildPlanner/customSimState';
import { evaluatePlan } from '../../src/domain/customBuildPlanner/evaluatePlan';
import type { AnomalyMetric, IdleMetric } from '../../src/domain/customBuildPlanner/openingExemption';
import { computeSteadyState } from '../../src/domain/customBuildPlanner/steadyState';
import { computeFarmRingsLeaderboard, computeWoodlineRetreatLeaderboard } from '../../src/domain/dashboardEconomyPhysical';
import type { EconomyContext } from '../../src/domain/dashboardEconomyTypes';
import { DEFAULT_INITIAL_SETUP_CONFIG } from '../../src/domain/sandboxStartConfig';
import { rulesForCustomBuild } from '../../src/features/builds/custom/customBuildCatalog';
import { decodeCustomBuildQuery } from '../../src/features/builds/custom/customBuildCodec';
import { goalFromDraft } from '../../src/features/builds/custom/plannerAdapter';
import { ECO_DATA, PLANNER_CTX } from './helpers/sandboxFixtures';

let ecoCtx: EconomyContext;

const makeMayaGoal = (overrides: Partial<CustomBuildGoal> = {}): CustomBuildGoal => ({
  schemaVersion: 1,
  civ: 'Mayans',
  targetAge: 2,
  milestoneBuildings: [],
  steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }],
  techs: { ecoTechs: [202], loom: 'feudal' },
  simParams: { autoHouses: true },
  opening: DEFAULT_INITIAL_SETUP_CONFIG,
  ...overrides,
});

function flattenStepActions(steps: readonly { phase?: string; actions: readonly { type: string; building?: number; tech?: number; count?: number }[] }[]) {
  const flat: { stepIndex: number; phase?: string; type: string; building?: number; tech?: number; count?: number }[] = [];
  steps.forEach((step, stepIndex) => {
    for (const action of step.actions) {
      flat.push({
        stepIndex,
        phase: step.phase,
        type: action.type,
        building: action.building,
        tech: action.tech,
        count: action.count,
      });
    }
  });
  return flat;
}

beforeAll(async () => {
  ecoCtx = { core: CORE, trees: await loadTrees() };
});

describe('sandbox feasibility regressions', () => {
  it('verifies all 165 unique leaderboard deep links including Wei no-handcart and Malay handcart', () => {
    const farmNoHc = computeFarmRingsLeaderboard(ecoCtx, 24, false);
    const farmHc = computeFarmRingsLeaderboard(ecoCtx, 24, true);
    const wood = computeWoodlineRetreatLeaderboard(ecoCtx);

    const allLinks = [
      ...farmNoHc.ranked.map((r) => r.sandboxHref),
      farmNoHc.khitansExcluded.sandboxHref,
      ...farmHc.ranked.map((r) => r.sandboxHref),
      farmHc.khitansExcluded.sandboxHref,
      ...wood.ranked.map((r) => r.sandboxHref),
    ];
    expect(allLinks).toHaveLength(168);

    const uniqueLinks = [...new Set(allLinks)];
    expect(uniqueLinks).toHaveLength(165);

    const rules = rulesForCustomBuild(ecoCtx);
    const pctx = { ...PLANNER_CTX, mapModelOverride: getMapPhysicalModel('arabia')! };

    for (const href of uniqueLinks) {
      const parsed = decodeCustomBuildQuery(new URLSearchParams(href.slice(href.indexOf('?') + 1)), rules);
      expect(parsed.notices, href).toEqual([]);
      const res = planCustomBuild(pctx, goalFromDraft(parsed.draft));
      expect([res.status, res.blockers], href).toEqual(['feasible', []]);
    }

    const weiHref = farmNoHc.ranked.find((r) => r.civ === 'Wei')!.sandboxHref;
    const malayHref = farmHc.ranked.find((r) => r.civ === 'Malay')!.sandboxHref;
    for (const [label, href] of [
      ['Wei farm_no_hc', weiHref],
      ['Malay farm_hc', malayHref],
    ] as const) {
      const parsed = decodeCustomBuildQuery(new URLSearchParams(href.slice(href.indexOf('?') + 1)), rules);
      const res = planCustomBuild(pctx, goalFromDraft(parsed.draft));
      expect(res.status, label).toBe('feasible');
      expect(res.blockers, label).toEqual([]);
      expect(
        res.blockers.some((b) => b.code === 'timeout' || b.code === 'steady_gap' || b.code === 'resource_short'),
        label,
      ).toBe(false);
    }
  }, 180_000);

  it('verifies Maya 36-cell map x loom x targetAge matrix and keeps dark loom unexempted', () => {
    const maps = ['generic', 'arabia', 'arena', 'black-forest'] as const;
    const looms = ['dark', 'feudal', 'none'] as const;
    const ages = [2, 3, 4] as const;

    let checked = 0;
    let darkCount = 0;
    for (const mapId of maps) {
      for (const loom of looms) {
        for (const targetAge of ages) {
          const goal = makeMayaGoal({
            targetAge,
            mapContext: mapId === 'generic' ? undefined : { mapId },
            techs: { ecoTechs: targetAge >= 3 ? [202, 203] : [202], loom },
          });
          const res = solveCustomBuildPlan(PLANNER_CTX, goal);
          const label = `${mapId}:${loom}:age${targetAge}`;
          expect([res.status, res.blockers], label).toEqual(['feasible', []]);
          checked++;
          if (loom === 'dark') {
            darkCount++;
            expect(res.trace?.effectiveTcIdleTotal, label).toBeUndefined();
            expect(res.trace?.effectiveDarkMaxSingleTcIdleSec, label).toBeUndefined();
            expect(res.trace?.effectivePreTargetAgePopBlockSec, label).toBeUndefined();
          }
        }
      }
    }
    expect(checked).toBe(36);
    expect(darkCount).toBe(12);
  }, 120_000);

  it('verifies all 56 civs on Arabia Castle Age with feudal and no loom (112 runs)', () => {
    expect(civs).toHaveLength(56);
    let checked = 0;
    for (const civ of civs) {
      for (const loom of ['feudal', 'none'] as const) {
        const res = solveCustomBuildPlan(PLANNER_CTX, {
          schemaVersion: 1,
          civ: civ.en,
          targetAge: 3,
          mapContext: { mapId: 'arabia' },
          milestoneBuildings: [],
          steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }],
          techs: { ecoTechs: [202], loom },
          simParams: { autoHouses: true },
          opening: DEFAULT_INITIAL_SETUP_CONFIG,
        });
        expect([res.status, res.blockers], `${civ.en}:${loom}`).toEqual(['feasible', []]);
        checked++;
      }
    }
    expect(checked).toBe(112);
  }, 180_000);

  it('keeps Maya autoHouses=false infeasible and enforces all 5 fail-closed runtime probes', () => {
    const noHouse = solveCustomBuildPlan(PLANNER_CTX, makeMayaGoal({ simParams: { autoHouses: false } }));
    expect(noHouse.status).toBe('infeasible');
    expect(noHouse.blockers.some((b) => b.code === 'pop_block')).toBe(true);

    const baseGoal = makeMayaGoal();
    const validated = validateCustomBuildGoal(PLANNER_CTX, baseGoal);
    expect(validated.ok).toBe(true);
    if (!validated.ok) throw new Error(validated.errors.map((e) => e.messageZh).join('; '));
    const norm = validated.normalized;
    const steady = computeSteadyState(PLANNER_CTX, norm, ECO_DATA);
    const solved = solveCustomBuildPlan(PLANNER_CTX, baseGoal);
    expect(solved.status).toBe('feasible');
    const baseOpts = solved.simOptions!;
    const baseTl = solved.timeline!;

    const runProbe = (spec: { idle: IdleMetric[]; anomalies: AnomalyMetric[]; firstPopReadyAt: number | null; tcResearch?: [number, number] }) => {
      const runtime = createCustomSimRuntime(baseOpts);
      runtime.noteAgeReached(2, 600);
      runtime.noteAgeReached(3, 900);
      if (spec.tcResearch) runtime.noteTcResearchInterval(spec.tcResearch[0], spec.tcResearch[1]);
      runtime.noteMetrics(spec.idle, spec.anomalies, undefined, spec.firstPopReadyAt);
      const probeTrace = runtime.finish(900, 30, { food: 10, wood: 10, gold: 5, stone: 0 });
      const rawIdle = spec.idle.reduce((s, x) => s + Math.max(0, x.to - x.from), 0);
      const tl: BuildTimeline = {
        ...baseTl,
        tcIdleTotal: rawIdle,
        customTrace: {
          ...baseTl.customTrace!,
          preTargetAgePopBlockSec: probeTrace.preTargetAgePopBlockSec,
          darkMaxSingleTcIdleSec: probeTrace.darkMaxSingleTcIdleSec,
          effectiveTcIdleTotal: probeTrace.effectiveTcIdleTotal,
          effectiveDarkMaxSingleTcIdleSec: probeTrace.effectiveDarkMaxSingleTcIdleSec,
          effectivePreTargetAgePopBlockSec: probeTrace.effectivePreTargetAgePopBlockSec,
        },
      };
      return { trace: probeTrace, evalResult: evaluatePlan(norm, steady, [], tl) };
    };

    const delayedHouse = runProbe({
      idle: [{ from: 0, to: 40, cause: 'pop' }],
      anomalies: [{ type: 'pop_block', from: 0, to: 40, waitSec: 40 }],
      firstPopReadyAt: 40,
    });
    expect([
      delayedHouse.trace.effectiveTcIdleTotal,
      delayedHouse.trace.effectiveDarkMaxSingleTcIdleSec,
      delayedHouse.trace.effectivePreTargetAgePopBlockSec,
    ]).toEqual([14, 14, 14]);
    expect(delayedHouse.evalResult.feasible).toBe(false);
    expect(delayedHouse.evalResult.blockers.some((b) => b.code === 'tc_idle')).toBe(true);
    expect(delayedHouse.evalResult.blockers.some((b) => b.code === 'pop_block')).toBe(true);

    const missingHouse = runProbe({
      idle: [{ from: 0, to: 25, cause: 'pop' }],
      anomalies: [{ type: 'pop_block', from: 0, to: 25, waitSec: 25 }],
      firstPopReadyAt: null,
    });
    expect([
      missingHouse.trace.effectiveTcIdleTotal,
      missingHouse.trace.effectiveDarkMaxSingleTcIdleSec,
      missingHouse.trace.effectivePreTargetAgePopBlockSec,
    ]).toEqual([undefined, undefined, undefined]);
    expect(missingHouse.evalResult.feasible).toBe(false);
    expect(missingHouse.evalResult.blockers.some((b) => b.code === 'tc_idle')).toBe(true);
    expect(missingHouse.evalResult.blockers.some((b) => b.code === 'pop_block')).toBe(true);

    const earlyFoodIdle = runProbe({
      idle: [{ from: 0, to: 25, cause: 'food' }],
      anomalies: [],
      firstPopReadyAt: 25,
    });
    expect([
      earlyFoodIdle.trace.effectiveTcIdleTotal,
      earlyFoodIdle.trace.effectiveDarkMaxSingleTcIdleSec,
      earlyFoodIdle.trace.effectivePreTargetAgePopBlockSec,
    ]).toEqual([25, 25, 0]);
    expect(earlyFoodIdle.evalResult.feasible).toBe(false);
    expect(earlyFoodIdle.evalResult.blockers.some((b) => b.code === 'tc_idle')).toBe(true);

    const secondPopBlock = runProbe({
      idle: [
        { from: 0, to: 25, cause: 'pop' },
        { from: 120, to: 135, cause: 'pop' },
      ],
      anomalies: [
        { type: 'pop_block', from: 0, to: 25, waitSec: 25 },
        { type: 'pop_block', from: 120, to: 135, waitSec: 15 },
      ],
      firstPopReadyAt: 25,
    });
    expect([
      secondPopBlock.trace.effectiveTcIdleTotal,
      secondPopBlock.trace.effectiveDarkMaxSingleTcIdleSec,
      secondPopBlock.trace.effectivePreTargetAgePopBlockSec,
    ]).toEqual([15, 15, 15]);
    expect(secondPopBlock.evalResult.feasible).toBe(false);
    expect(secondPopBlock.evalResult.blockers.some((b) => b.code === 'tc_idle')).toBe(true);
    expect(secondPopBlock.evalResult.blockers.some((b) => b.code === 'pop_block')).toBe(true);

    const darkLoomDelayedHouse = runProbe({
      idle: [{ from: 25, to: 50, cause: 'pop' }],
      anomalies: [{ type: 'pop_block', from: 25, to: 50, waitSec: 25 }],
      firstPopReadyAt: 50,
      tcResearch: [0, 25],
    });
    expect([
      darkLoomDelayedHouse.trace.effectiveTcIdleTotal,
      darkLoomDelayedHouse.trace.effectiveDarkMaxSingleTcIdleSec,
      darkLoomDelayedHouse.trace.effectivePreTargetAgePopBlockSec,
    ]).toEqual([undefined, undefined, undefined]);
    expect(darkLoomDelayedHouse.evalResult.feasible).toBe(false);
    expect(darkLoomDelayedHouse.evalResult.blockers.some((b) => b.code === 'tc_idle')).toBe(true);
    expect(darkLoomDelayedHouse.evalResult.blockers.some((b) => b.code === 'pop_block')).toBe(true);
  }, 60_000);

  it('preserves Bohemian castle heavy, bow saw, university, and chemistry payment order without duplicate universities', () => {
    const autoGoal: CustomBuildGoal = {
      schemaVersion: 1,
      civ: 'Bohemians',
      targetAge: 3,
      milestoneBuildings: [{ buildingId: 109, count: 1 }],
      techs: { ecoTechs: [202, 203] },
      steadyProduction: [{ unitId: 5, buildingId: 87, count: 1 }],
    };
    const autoRes = solveCustomBuildPlan(PLANNER_CTX, autoGoal);
    expect(autoRes.order).not.toBeNull();
    const autoFlat = flattenStepActions(autoRes.order!.steps);
    const tcIdx = autoFlat.findIndex((x) => x.type === 'build' && x.building === 109);
    const bowIdx = autoFlat.findIndex((x) => x.type === 'research' && x.tech === 203);
    const uniIdx = autoFlat.findIndex((x) => x.type === 'build' && x.building === 209);
    const chemIdx = autoFlat.findIndex((x) => x.type === 'research' && x.tech === 47);
    expect(Math.min(tcIdx, bowIdx, uniIdx, chemIdx)).toBeGreaterThanOrEqual(0);
    expect(autoFlat[tcIdx]!.phase).toBe('castle');
    expect(autoFlat[bowIdx]!.stepIndex).toBe(autoFlat[tcIdx]!.stepIndex + 1);
    expect(autoFlat[bowIdx]!.phase).toBeUndefined();
    expect(tcIdx).toBeLessThan(bowIdx);
    expect(bowIdx).toBeLessThan(uniIdx);
    expect(uniIdx).toBeLessThan(chemIdx);
    const autoUniCount = autoFlat.filter((x) => x.type === 'build' && x.building === 209).reduce((s, x) => s + (x.count ?? 1), 0);
    expect(autoUniCount).toBe(1);

    const explicitGoal: CustomBuildGoal = {
      ...autoGoal,
      milestoneBuildings: [
        { buildingId: 109, count: 1 },
        { buildingId: 209, count: 1 },
      ],
    };
    const explicitRes = solveCustomBuildPlan(PLANNER_CTX, explicitGoal);
    expect(explicitRes.order).not.toBeNull();
    const expFlat = flattenStepActions(explicitRes.order!.steps);
    const expTc = expFlat.findIndex((x) => x.type === 'build' && x.building === 109);
    const expUni = expFlat.findIndex((x) => x.type === 'build' && x.building === 209);
    const expBow = expFlat.findIndex((x) => x.type === 'research' && x.tech === 203);
    const expChem = expFlat.findIndex((x) => x.type === 'research' && x.tech === 47);
    expect(Math.min(expTc, expUni, expBow, expChem)).toBeGreaterThanOrEqual(0);
    expect(expTc).toBeLessThan(expUni);
    expect(expUni).toBeLessThan(expBow);
    expect(expBow).toBeLessThan(expChem);
    const expUniCount = expFlat.filter((x) => x.type === 'build' && x.building === 209).reduce((s, x) => s + (x.count ?? 1), 0);
    expect(expUniCount).toBe(1);
  }, 60_000);
});
