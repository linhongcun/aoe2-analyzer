import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import { getMapPhysicalModel } from '../../src/data/mapModels';
import type { Action, BuildOrder } from '../../src/domain/buildOrder';
import { simulateBuild } from '../../src/domain/buildSim';
import { solveCustomBuildPlan, validateCustomBuildGoal, type CustomBuildGoal } from '../../src/domain/customBuildPlanner';
import { evaluatePlan } from '../../src/domain/customBuildPlanner/evaluatePlan';
import { computeSteadyState } from '../../src/domain/customBuildPlanner/steadyState';
import { DEFAULT_INITIAL_SETUP_CONFIG, resolveOpeningState } from '../../src/domain/sandboxStartConfig';
import { ECO_DATA, PLANNER_CTX, UPS } from './helpers/sandboxFixtures';

const makeGoal = (civ: string, overrides: Partial<CustomBuildGoal> = {}): CustomBuildGoal => ({
  schemaVersion: 1, civ, targetAge: 2, milestoneBuildings: [],
  steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }],
  techs: { ecoTechs: [202], loom: 'dark' }, simParams: { autoHouses: true },
  opening: DEFAULT_INITIAL_SETUP_CONFIG, ...overrides,
});

function mustValidate(goal: CustomBuildGoal) {
  const v = validateCustomBuildGoal(PLANNER_CTX, goal);
  expect(v.ok, JSON.stringify(goal)).toBe(true);
  if (!v.ok) throw new Error(v.errors.map((e) => e.messageZh).join('; '));
  return v.normalized;
}

function adjustFirstGather(actions: readonly Action[], delta: number): Action[] {
  let done = false;
  const out: Action[] = [];
  for (const a of actions) {
    if (!done && a.type === 'gather' && !a.from) {
      done = true;
      if (a.count + delta > 0) out.push({ ...a, count: a.count + delta });
      continue;
    }
    out.push(a);
  }
  return out;
}

function withOpeningSplit(base: BuildOrder, mode: 'hunt-first' | 'wood-first', f: number, rec: 7 | 8 | 9, loom: 'dark' | 'feudal' | 'none'): BuildOrder {
  const hunt: Action = { type: 'gather', task: 'hunt', count: f };
  const wood: Action = { type: 'gather', task: 'wood', count: 6 - f };
  const first: Action[] = [...(mode === 'hunt-first' ? [hunt, wood] : [wood, hunt]), { type: 'build', building: 70, count: 1 }];
  if (loom === 'dark') first.push({ type: 'research', tech: 22 });
  const move: Action = { type: 'gather', task: 'hunt', count: 6 - f, from: 'wood' };
  const steps: BuildOrder['steps'] = [{ ...base.steps[0]!, vils: 6, actions: first }];
  let inserted = false;
  for (const st of base.steps.slice(1)) {
    if (!inserted && st.vils === rec) { steps.push({ ...st, actions: [...st.actions, move] }); inserted = true; }
    else if (!inserted && st.vils > rec) {
      steps.push({ vils: rec, actions: [{ type: 'gather', task: 'hunt', count: 1 }, move], note: 'recover' });
      const adjusted = adjustFirstGather(st.actions, -1);
      if (adjusted.length) steps.push({ ...st, actions: adjusted });
      inserted = true;
    } else steps.push(st);
  }
  return { ...base, id: `${mode}-${f}-${rec}-${loom}`, steps };
}

function withStepInsertedAt(base: BuildOrder, vils: number, extra: Action[], consumeNewVil: boolean): BuildOrder {
  const steps: BuildOrder['steps'] = [];
  let inserted = false;
  for (const st of base.steps) {
    if (!inserted && st.vils >= vils) {
      if (st.vils === vils) steps.push({ ...st, actions: [...st.actions, ...extra] });
      else {
        steps.push({ vils, actions: extra, note: 'inject' });
        const actions = consumeNewVil ? adjustFirstGather(st.actions, -1) : st.actions;
        if (actions.length) steps.push({ ...st, actions });
      }
      inserted = true;
    } else {
      steps.push(st);
    }
  }
  return { ...base, id: `inject-${vils}`, steps };
}

describe('sandboxChineseOpening: standard low-food dual cap and fail-closed guards', () => {
  it('selects only Chinese among 56 standard civs and keeps non-Chinese controls and nomad zero-drift', () => {
    expect(civs).toHaveLength(56);
    expect(getMapPhysicalModel('arabia')).toBeDefined();
    const lowFood = civs
      .map((c) => ({ civ: c.en, food: resolveOpeningState({ civ: c.en, effectiveMapId: null, core: CORE, eco: ECO_DATA }).stock.food }))
      .filter((x) => x.food < 50);
    expect(lowFood).toEqual([{ civ: 'Chinese', food: 0 }]);

    for (const civ of ['Franks', 'Mayans']) {
      const res = solveCustomBuildPlan(PLANNER_CTX, makeGoal(civ, { targetAge: 3, horizonSec: 1500 }));
      expect([res.status, res.blockers], civ).toEqual(['feasible', []]);
      expect(res.trace?.effectiveTcIdleTotal, civ).toBeUndefined();
      expect(res.trace?.effectiveDarkMaxSingleTcIdleSec, civ).toBeUndefined();
      expect(res.trace?.effectivePreTargetAgePopBlockSec, civ).toBeUndefined();
    }

    const nomad = solveCustomBuildPlan(PLANNER_CTX, makeGoal('Chinese', { targetAge: 2, opening: { version: 1, preset: 'nomad', overrides: {} } }));
    expect([nomad.status, nomad.blockers]).toEqual(['feasible', []]);
    expect(nomad.trace?.effectiveTcIdleTotal).toBeDefined();
    expect(nomad.trace?.effectivePreTargetAgePopBlockSec).toBeDefined();
  });

  it('passes Chinese gathering replays, land map matrix, qualified imperial goals, and worst legal nearTiles=3', () => {
    for (const ecoTechs of [[202, 203, 14, 13, 213], [202, 203, 14, 13, 213, 249], [202, 203, 213]]) {
      const res = solveCustomBuildPlan(
        PLANNER_CTX,
        makeGoal('Chinese', {
          targetAge: 3, mapContext: { mapId: 'arabia' },
          milestoneBuildings: [{ buildingId: 109, count: 2 }], steadyProduction: [{ unitId: 83, buildingId: 109, count: 3 }],
          horizonSec: 1500, techs: { ecoTechs: [...ecoTechs], loom: 'dark' },
        }),
      );
      expect([res.status, res.blockers], ecoTechs.join(',')).toEqual(['feasible', []]);
      expect(res.trace!.effectiveDarkMaxSingleTcIdleSec!).toBeLessThanOrEqual(5);
      expect(res.trace!.effectiveTcIdleTotal!).toBeLessThanOrEqual(15);
      expect(res.trace!.effectivePreTargetAgePopBlockSec).toBeUndefined();
    }

    for (const mapId of ['arabia', 'arena', 'black-forest'] as const) for (const loom of ['dark', 'feudal', 'none'] as const) {
      for (const cfg of [{ targetAge: 2, ecoTechs: [202], bld: [] }, { targetAge: 3, ecoTechs: [202], bld: [] }, { targetAge: 4, ecoTechs: [202, 203], bld: [] }, { targetAge: 4, ecoTechs: [202], bld: [{ buildingId: 82, count: 1 }] }]) {
        const res = solveCustomBuildPlan(PLANNER_CTX, makeGoal('Chinese', { targetAge: cfg.targetAge, mapContext: { mapId }, milestoneBuildings: cfg.bld, techs: { ecoTechs: cfg.ecoTechs, loom } }));
        expect([res.status, res.blockers], `${mapId}:age${cfg.targetAge}:${loom}:${cfg.ecoTechs.join(',')}:${cfg.bld.length}`).toEqual(['feasible', []]);
      }
    }
    for (const herd of ['cow', 'sheep'] as const) for (const loom of ['dark', 'feudal', 'none'] as const) {
      const res = solveCustomBuildPlan(PLANNER_CTX, makeGoal('Chinese', {
        targetAge: 2, mapContext: { mapId: 'arabia', tier: 'max', herd },
        simParams: { autoHouses: true, nearTiles: 3, walkTiles: 10 }, techs: { ecoTechs: [202], loom },
      }));
      expect([res.status, res.blockers], `near3:${herd}:${loom}`).toEqual(['feasible', []]);
      expect(res.trace!.effectiveDarkMaxSingleTcIdleSec!).toBeLessThanOrEqual(5);
      expect(res.trace!.effectiveTcIdleTotal!).toBeLessThanOrEqual(15);
    }
  });

  it('keeps engine contract fail-closed for starved splits, late loom, missing food, autoHouses off, and forged pop block', () => {
    const looms = ['dark', 'feudal', 'none'] as const;
    const baseByLoom = Object.fromEntries(looms.map((loom) => {
      const goal = makeGoal('Chinese', { techs: { ecoTechs: [202], loom } });
      const norm = mustValidate(goal);
      const solved = solveCustomBuildPlan(PLANNER_CTX, goal);
      expect(solved.status, loom).toBe('feasible');
      return [loom, { norm, steady: computeSteadyState(PLANNER_CTX, norm, ECO_DATA), solved }] as const;
    })) as Record<(typeof looms)[number], { norm: ReturnType<typeof mustValidate>; steady: ReturnType<typeof computeSteadyState>; solved: ReturnType<typeof solveCustomBuildPlan> }>;

    const evalCustom = (loom: (typeof looms)[number], bo: BuildOrder, sheepOverride?: number) => {
      const { norm, steady, solved } = baseByLoom[loom];
      const baseOpts = solved.simOptions!;
      const opts = sheepOverride === undefined ? baseOpts : { ...baseOpts, naturalFood: { ...baseOpts.naturalFood, sheep: sheepOverride } };
      const tl = simulateBuild(bo, 'Chinese', ECO_DATA, UPS, { autoHouses: true, nearTiles: 2, walkTiles: 4 }, opts);
      return evaluatePlan(norm, steady, [], tl);
    };

    for (const loom of looms) {
      const order = baseByLoom[loom].solved.order!;
      for (const f of [1, 2, 3, 4, 5]) for (const rec of [7, 8, 9] as const) {
        const ev = evalCustom(loom, withOpeningSplit(order, 'hunt-first', f, rec, loom));
        expect([ev.feasible, ev.blockers.some((b) => b.code === 'tc_idle')], `hunt:${loom}:f${f}:r${rec}`).toEqual([false, true]);
      }
      for (const f of [1, 2, 3, 4]) for (const rec of [7, 8, 9] as const) {
        const ev = evalCustom(loom, withOpeningSplit(order, 'wood-first', f, rec, loom));
        expect([ev.feasible, ev.blockers.some((b) => b.code === 'tc_idle')], `wood:${loom}:f${f}:r${rec}`).toEqual([false, true]);
      }
    }

    const lateLoom = evalCustom('none', withStepInsertedAt(baseByLoom.none.solved.order!, 7, [{ type: 'gather', task: 'hunt', count: 1 }, { type: 'research', tech: 22 }], true));
    const lateCut = evalCustom('dark', withStepInsertedAt(baseByLoom.dark.solved.order!, 10, [{ type: 'gather', task: 'wood', count: 5, from: 'hunt' }], false));
    const noSheep = evalCustom('dark', baseByLoom.dark.solved.order!, 0);
    const noHouse = solveCustomBuildPlan(PLANNER_CTX, makeGoal('Chinese', { simParams: { autoHouses: false } }));
    const baseTl = baseByLoom.dark.solved.timeline!;
    const forged = evaluatePlan(baseByLoom.dark.norm, baseByLoom.dark.steady, [], {
      ...baseTl, customTrace: { ...baseTl.customTrace!, preTargetAgePopBlockSec: 3.5, effectivePreTargetAgePopBlockSec: 0 },
    });
    expect([
      lateLoom.feasible, lateLoom.blockers.some((b) => b.code === 'tc_idle'),
      lateCut.feasible, lateCut.blockers.some((b) => b.code === 'tc_idle'),
      noSheep.feasible, noSheep.blockers.some((b) => b.code === 'tc_idle'),
      noHouse.status, noHouse.blockers.some((b) => b.code === 'pop_block'),
      forged.feasible, forged.blockers.some((b) => b.code === 'pop_block'),
    ]).toEqual([false, true, false, true, false, true, 'infeasible', true, false, true]);
  });
});
