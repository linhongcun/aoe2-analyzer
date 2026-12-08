import { readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { civs, loadTrees } from '../../src/data';
import { buildOrders } from '../../src/data/buildOrders';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { DATA_SOURCES } from '../../src/data/sources';
import { simulateBuild, type BuildTimeline, type UpgradeData } from '../../src/domain/buildSim';
import { contactFight, contactFighterError } from '../../src/domain/contactFight';
import { DAT } from '../../src/domain/datEffects';
import { costSum } from '../../src/domain/duel';
import { adjustedDuelNumericParams, decodeDuelParams } from '../../src/domain/duelParams';
import { parseSide } from '../../src/domain/duelState';
import { MIXED_RULE } from '../../src/domain/mixedFight';
import { decodeMixedDuel, mixedDataVersion } from '../../src/domain/mixedDuelParams';
import {
  buildSandboxDuelExport,
  civSupportsSnapshotUnits,
  describeStartingScoutControl,
  evaluateUnitCombatEligibility,
  extractTimelineKeyNodes,
  filterExplicitMilitaryTechs,
  findDefaultSnapshotSec,
  findFirstCombatUnitTime,
  formatSandboxClock,
  getBenchmarkOpponentsForAge,
  parseSandboxTimeInput,
  reconcileSandboxDuelOverrides,
  scaleRowsToCap,
  type SandboxDuelAge,
  type StartingScoutStatus,
} from '../../src/domain/sandboxDuelExport';
import { extractSandboxSnapshotAt, timelineEndSec, type SandboxTimeSnapshot } from '../../src/domain/sandboxSnapshot';
import { buildSnapshotDataLookup } from '../../src/domain/sandboxSnapshotLookup';
import { makeSimContext, type SimContext } from '../../src/domain/simulator';
import type { Trees } from '../../src/domain/types';
import { canonicalizeDuelSide, isUnavail, resolve } from '../../src/features/duel/logic/duelSide';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';

const UPS = Object.fromEntries(CORE.units.filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;
const LOOKUP = buildSnapshotDataLookup(CORE, DAT.civs);
const DATA_VER = mixedDataVersion(DATA_SOURCES);
let trees: Trees;
let simCtx: SimContext;

beforeAll(async () => {
  trees = await loadTrees();
  simCtx = makeSimContext(CORE.techs, trees);
});

const makeTimeline = (overrides: Partial<BuildTimeline> = {}): BuildTimeline => ({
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
      index: 0,
      vils: 3,
      action: 'assign',
      startAt: 0,
      doneAt: 10,
      errSec: { early: 0, late: 0 },
      stock: { food: 200, wood: 200, gold: 100, stone: 200 },
      pop: { used: 4, cap: 5 },
      villagers: { food: 3, wood: 0, gold: 0, stone: 0, build: 0, idle: 0 },
      anomalies: [],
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

const makeSnap = (partial: Partial<SandboxTimeSnapshot>): SandboxTimeSnapshot => {
  const z = { food: 0, wood: 0, gold: 0, stone: 0 };
  return {
    atSec: 1200,
    requestedSec: 1200,
    clamped: false,
    timelineEndSec: 1500,
    civ: 'Franks',
    buildId: 'snap-test',
    reachedAge: 3,
    villagers: { alive: 40, start: 3, paid: 37, bonus: 0, byTask: { food: 16, wood: 14, gold: 10, stone: 0, build: 0, idle: 0 }, byTaskExact: true },
    activeTcCount: 1,
    startingScoutIncluded: false,
    startingScoutCount: 1,
    army: [],
    inTrainingArmy: [],
    completedTechIds: [],
    economy: { stock: z, cumulativeGathered: z, spentEco: z, spentMilitary: z, marketNet: z, hasMacroLedger: false },
    firstCombatUnitAt: null,
    ...partial,
  };
};

function assertDuelParamsValid(sp: URLSearchParams, protocol: 'n' | 'mix') {
  if (protocol === 'n') {
    const aStr = sp.get('a')!;
    const bStr = sp.get('b')!;
    expect(aStr.split('.')[3]).not.toMatch(/^[cf]$/);
    expect(bStr.split('.')[3]).not.toMatch(/^[cf]$/);
    const decoded = decodeDuelParams(sp);
    expect(adjustedDuelNumericParams(sp, decoded)).toEqual([]);
    const defSide = { uid: 38, civ: 'Franks', age: 3, ageSet: true, techs: [] as number[] };
    for (const raw of [aStr, bStr]) {
      const res = resolve(simCtx, CORE.unitById, canonicalizeDuelSide(CORE, parseSide(raw, defSide), defSide), 38);
      expect(!isUnavail(res) && contactFighterError(res.F)).toBeNull();
    }
  } else {
    const decoded = decodeMixedDuel(sp);
    expect(decoded.errors).toEqual([]);
    expect(decoded.input).toMatchObject({ rule: MIXED_RULE, data: DATA_VER });
    const [viewA, viewB] = [resolveMixedSide(simCtx, CORE, decoded.input.a, 'a'), resolveMixedSide(simCtx, CORE, decoded.input.b, 'b')];
    expect(viewA.errors).toEqual([]);
    expect(viewB.errors).toEqual([]);
    expect(contactFight(viewA.army!, viewB.army!).status).not.toBe('error');
  }
}

describe('sandboxDuelExport: timing, default snapshot, dual protocols, 24 benchmarks & C5 techs', () => {
  it('enforces 16:59.9 / 17:00.0 / 17:00.1 export, maa-archers-18 74->75 & findDefaultSnapshotSec tails', () => {
    const tl = makeTimeline();
    const rBefore = buildSandboxDuelExport({ mode: 'single', core: CORE, trees, dataVersion: DATA_VER, snapshotA: extractSandboxSnapshotAt(tl, 1019.9, { lookup: LOOKUP }) });
    expect(rBefore).toMatchObject({ status: 'empty_army', ready: false, routePath: null });
    expect(rBefore.sideA.inTraining).toEqual([{ unitId: 38, unitZh: '骑士', count: 3 }]);

    for (const [sec, qty] of [[1020.0, 1], [1020.1, 2]] as const) {
      const r = buildSandboxDuelExport({ mode: 'single', core: CORE, trees, dataVersion: DATA_VER, snapshotA: extractSandboxSnapshotAt(tl, sec, { lookup: LOOKUP }) });
      expect(r.ready && r.protocol === 'n' && r.sideA.rows[0]?.qty).toBe(qty);
      expect(r.sideA.techIds).toContain(67);
      assertDuelParamsValid(r.searchParams!, 'n');
    }

    const maaTl = simulateBuild(buildOrders.find((b) => b.id === 'maa-archers-18')!, 'Generic', ECO, UPS);
    const upAt = maaTl.combatTrace!.unitUpgrades.find((u) => u.toUnitId === 75)!.doneAt;
    const defSec = findDefaultSnapshotSec(maaTl, { core: CORE, trees, civ: 'Franks', lookup: LOOKUP });
    expect(defSec).toBeGreaterThanOrEqual(maaTl.combatTrace!.techDoneAt[199]! - 1e-6);
    expect(buildSandboxDuelExport({ mode: 'single', core: CORE, trees, dataVersion: DATA_VER, snapshotA: extractSandboxSnapshotAt(maaTl, upAt - 0.1, { lookup: LOOKUP, civ: 'Franks' }) }).sideA.rows.find((r) => r.unitId === 74)?.qty).toBe(3);
    const expDef = buildSandboxDuelExport({
      mode: 'single',
      core: CORE,
      trees,
      dataVersion: DATA_VER,
      snapshotA: extractSandboxSnapshotAt(maaTl, defSec, { lookup: LOOKUP, civ: 'Franks' }),
      optionsA: { originalCiv: 'Generic', civOverride: 'Franks' },
    });
    expect(expDef.ready && expDef.protocol).toBe('mix');
    expect(expDef.sideA.techIds).toContain(199);
    expect(expDef.sideA.techIds).not.toContain(202);
    assertDuelParamsValid(expDef.searchParams!, 'mix');
    expect(extractTimelineKeyNodes({ timelineA: maaTl, core: CORE, trees, civA: 'Franks', lookup: LOOKUP }).some((n) => n.kind === 'upgrade')).toBe(true);

    // Tech tail, upgrade tail, eco fallback & monk-before-knight
    const tlTech = makeTimeline({ combatTrace: { startVillagers: 3, armyBatches: [{ unitId: 4, buildingId: 87, startedAt: 765, doneAt: 800, source: 'order_step' }, { unitId: 125, buildingId: 104, startedAt: 869, doneAt: 920, source: 'order_step' }], unitUpgrades: [], techDoneAt: { 199: 840, 203: 900 } } });
    expect(findDefaultSnapshotSec(tlTech, { core: CORE, trees, civ: 'Britons', lookup: LOOKUP })).toBe(840);
    const tlUp = makeTimeline({
      ageUps: [{ age: 'feudal', clickAt: 470, reachAt: 600, errSec: { early: 0, late: 0 } }],
      steps: [{ ...makeTimeline().steps[0]!, doneAt: 700 }],
      combatTrace: { startVillagers: 3, armyBatches: [{ unitId: 74, buildingId: 12, startedAt: 520, doneAt: 550, source: 'order_step' }], unitUpgrades: [{ toUnitId: 75, doneAt: 640 }], techDoneAt: { 202: 700 } },
    });
    expect(findDefaultSnapshotSec(tlUp, { core: CORE, trees, civ: 'Franks', lookup: LOOKUP })).toBe(640);
    const ecoTl = simulateBuild(buildOrders.find((b) => b.id === 'fast-castle-boom')!, 'Generic', ECO, UPS);
    expect(findDefaultSnapshotSec(ecoTl, { core: CORE, trees, civ: 'Generic', lookup: LOOKUP })).toBe(timelineEndSec(ecoTl));
    const monkFirst = makeTimeline({ combatTrace: { startVillagers: 3, armyBatches: [{ unitId: 125, buildingId: 104, startedAt: 850, doneAt: 900, source: 'steady' }, { unitId: 38, buildingId: 101, startedAt: 960, doneAt: 990, source: 'steady' }], unitUpgrades: [], techDoneAt: {} } });
    expect(findFirstCombatUnitTime(monkFirst, { core: CORE, trees, civ: 'Franks', lookup: LOOKUP })).toBe(990);
  });

  it('passes all 24 benchmark opponents (4 ages x 3 presets x tech off/on), A/B dual protocols & C5 tech pruning', () => {
    const snapA = makeSnap({ civ: 'Franks', reachedAge: 3, army: [{ unitId: 38, count: 6, source: 'steady', bySource: { steady: 6 } }], completedTechIds: [67, 202] });
    const snapB = makeSnap({ civ: 'Britons', reachedAge: 3, army: [{ unitId: 24, count: 10, source: 'steady', bySource: { steady: 10 } }], completedTechIds: [199] });
    const abSingle = buildSandboxDuelExport({ mode: 'ab', core: CORE, trees, dataVersion: DATA_VER, snapshotA: snapA, snapshotB: snapB });
    expect(abSingle.protocol).toBe('n');
    assertDuelParamsValid(abSingle.searchParams!, 'n');

    const abMix = buildSandboxDuelExport({
      mode: 'ab',
      core: CORE,
      trees,
      dataVersion: DATA_VER,
      snapshotA: snapA,
      snapshotB: makeSnap({ civ: 'Britons', reachedAge: 3, army: [{ unitId: 24, count: 10, source: 'steady', bySource: { steady: 10 } }, { unitId: 358, count: 4, source: 'steady', bySource: { steady: 4 } }], completedTechIds: [199] }),
    });
    expect(abMix.sideB.rows.map((r) => r.unitId)).toEqual([358, 24]);
    assertDuelParamsValid(abMix.searchParams!, 'mix');

    const sampleA: Record<SandboxDuelAge, SandboxTimeSnapshot> = {
      1: makeSnap({ reachedAge: 1, army: [{ unitId: 74, count: 3, source: 'order_step', bySource: { order_step: 3 } }] }),
      2: makeSnap({ reachedAge: 2, army: [{ unitId: 448, count: 4, source: 'steady', bySource: { steady: 4 } }, { unitId: 93, count: 2, source: 'steady', bySource: { steady: 2 } }] }),
      3: snapA,
      4: makeSnap({ reachedAge: 4, army: [{ unitId: 569, count: 12, source: 'steady', bySource: { steady: 12 } }, { unitId: 359, count: 8, source: 'steady', bySource: { steady: 8 } }] }),
    };
    let checked = 0;
    for (const age of [1, 2, 3, 4] as const) {
      for (const preset of getBenchmarkOpponentsForAge(age, { core: CORE, trees, simCtx })) {
        for (const withStandardTechs of [false, true]) {
          const res = buildSandboxDuelExport({ mode: 'single', core: CORE, trees, dataVersion: DATA_VER, snapshotA: sampleA[age], opponentB: { civ: preset.civ, age: preset.age, unitId: preset.unitId, qty: preset.qty, withStandardTechs } });
          expect(res.ready, `${preset.id}:${withStandardTechs}`).toBe(true);
          expect(res.routePath).not.toMatch(/\.[cf](?:&|$)/);
          assertDuelParamsValid(res.searchParams!, res.protocol!);
          checked++;
        }
      }
    }
    expect(checked).toBe(24);

    // C5 tech pruning & Magyars free 67 age boundary
    const pruned = filterExplicitMilitaryTechs({ simCtx, core: CORE, trees, civ: 'Franks', age: 3, keptUnits: [CORE.unitById[38]!], completedTechIds: [68, 75, 202] });
    expect(pruned.techIds).toEqual([]);
    expect(pruned.omittedTechs).toEqual(expect.arrayContaining([expect.objectContaining({ techId: 68, kind: 'missing_prereq' }), expect.objectContaining({ techId: 75, kind: 'above_age' })]));
    const magTl = makeTimeline({ civ: 'Magyars', ageUps: [{ age: 'feudal', clickAt: 470, reachAt: 600, errSec: { early: 0, late: 0 } }], combatTrace: { startVillagers: 3, armyBatches: [{ unitId: 74, buildingId: 12, startedAt: 400, doneAt: 421, source: 'order_step' }], unitUpgrades: [], techDoneAt: {} } });
    expect(buildSandboxDuelExport({ mode: 'single', core: CORE, trees, dataVersion: DATA_VER, snapshotA: extractSandboxSnapshotAt(magTl, 500, { lookup: LOOKUP, civ: 'Magyars' }) }).sideA.techIds).not.toContain(67);
    expect(buildSandboxDuelExport({ mode: 'single', core: CORE, trees, dataVersion: DATA_VER, snapshotA: extractSandboxSnapshotAt(magTl, 620, { lookup: LOOKUP, civ: 'Magyars' }) }).sideA.techIds).toContain(67);
  });
});

describe('sandboxDuelExport: boundaries, 56 civs starting scout, cap scaling, clock & cold-load guard', () => {
  it('filters 14 non-combat/excluded units, Generic/SouthAm civ checks, 56 civ starting scouts & describeStartingScoutControl', () => {
    const nonCombatIds = CORE.units.filter((u) => u.civs.length > 0 && !evaluateUnitCombatEligibility(u).eligible).map((u) => u.id).sort((a, b) => a - b);
    expect(nonCombatIds).toEqual([13, 17, 83, 125, 128, 440, 527, 528, 545, 775, 1104, 1105, 1260, 1263]);
    expect(evaluateUnitCombatEligibility(CORE.unitById[1811]).eligible).toBe(true);

    const monkMix = buildSandboxDuelExport({
      mode: 'single',
      core: CORE,
      trees,
      dataVersion: DATA_VER,
      snapshotA: makeSnap({ army: [{ unitId: 38, count: 6, source: 'steady', bySource: { steady: 6 } }, { unitId: 125, count: 3, source: 'steady', bySource: { steady: 3 } }, { unitId: 1105, count: 1, source: 'steady', bySource: { steady: 1 } }], completedTechIds: [67, 231, 252, 202] }),
    });
    expect(monkMix.sideA.omittedUnits.map((u) => u.unitId)).toEqual([125, 1105]);
    expect(monkMix.sideA.omittedTechs.map((t) => t.techId)).toEqual([231, 252]);

    const snapGen = makeSnap({ civ: 'Generic', reachedAge: 2, army: [{ unitId: 75, count: 3, source: 'order_step', bySource: { order_step: 3 } }, { unitId: 4, count: 1, source: 'order_step', bySource: { order_step: 1 } }, { unitId: 93, count: 1, source: 'order_step', bySource: { order_step: 1 } }] });
    expect(buildSandboxDuelExport({ mode: 'single', core: CORE, trees, dataVersion: DATA_VER, snapshotA: snapGen })).toMatchObject({ ready: false, status: 'needs_civ', routePath: null });
    for (const southAm of ['Incas', 'Mapuche', 'Muisca', 'Tupi'] as const) {
      expect(civSupportsSnapshotUnits(CORE, trees, southAm, [75, 4, 93], 2).supported).toBe(false);
    }

    expect(civs).toHaveLength(56);
    const darkAllowed = civs
      .filter((c) => buildSandboxDuelExport({ mode: 'single', core: CORE, trees, dataVersion: DATA_VER, snapshotA: makeSnap({ civ: c.en, reachedAge: 1, army: [{ unitId: 74, count: 3, source: 'order_step', bySource: { order_step: 3 } }] }), optionsA: { includeStartingScout: true } }).sideA.startingScout.available)
      .map((c) => c.en)
      .sort();
    expect(darkAllowed).toEqual(['Incas', 'Mapuche', 'Muisca', 'Tupi']);

    const merged = buildSandboxDuelExport({ mode: 'single', core: CORE, trees, dataVersion: DATA_VER, snapshotA: makeSnap({ civ: 'Magyars', reachedAge: 2, army: [{ unitId: 448, count: 1, source: 'order_step', bySource: { order_step: 1 } }] }), optionsA: { includeStartingScout: true } });
    expect(merged.sideA.startingScout.mergedIntoExisting).toBe(true);
    expect(merged.sideA.rows).toEqual([expect.objectContaining({ unitId: 448, qty: 2 })]);

    const okScout: StartingScoutStatus = { unitId: 448, unitZh: '斥候骑兵', available: true, included: false, mergedIntoExisting: false };
    const darkEagle: StartingScoutStatus = { unitId: 751, unitZh: '鹰斥候', available: false, included: false, mergedIntoExisting: false, unavailableKind: 'dark_age_locked', disabledReasonZh: 'lock' };
    const gen: StartingScoutStatus = { unitId: null, unitZh: null, available: false, included: false, mergedIntoExisting: false, unavailableKind: 'generic_civ', disabledReasonZh: 'gen' };
    expect(describeStartingScoutControl('single', gen)).toMatchObject({ disabled: true, tone: 'disabled' });
    expect(describeStartingScoutControl('ab', okScout, darkEagle)).toMatchObject({ disabled: false, tone: 'partial' });
    expect(describeStartingScoutControl('ab', darkEagle, darkEagle)).toMatchObject({ disabled: true, noteZh: 'lock' });
  });

  it('handles >3 unit cost-rank, paired unit 2579 half-cost, >200 cap scaling, overrides reconcile, clock roundtrip & cold-load guard', () => {
    const snap4 = makeSnap({
      reachedAge: 4,
      army: [
        { unitId: 569, count: 110, source: 'steady', bySource: { steady: 110 } },
        { unitId: 531, count: 85, source: 'steady', bySource: { steady: 85 } },
        { unitId: 280, count: 35, source: 'steady', bySource: { steady: 35 } },
        { unitId: 359, count: 60, source: 'steady', bySource: { steady: 60 } },
      ],
    });
    const res4 = buildSandboxDuelExport({ mode: 'single', core: CORE, trees, dataVersion: DATA_VER, snapshotA: snap4 });
    expect(res4.sideA.rows.map((r) => [r.unitId, r.qty])).toEqual([[569, 96], [531, 74], [280, 30]]);
    expect(res4.sideA.omittedUnits).toEqual([expect.objectContaining({ unitId: 359, code: 'over_row_limit' })]);
    expect(scaleRowsToCap([{ unitId: 1, qty: 1000 }, { unitId: 2, qty: 1 }, { unitId: 3, qty: 1 }]).rows.map((r) => r.qty)).toEqual([198, 1, 1]);
    expect(buildSandboxDuelExport({ mode: 'single', core: CORE, trees, dataVersion: DATA_VER, snapshotA: snap4, optionsA: { capMode: 'manual', manualQtyByUnitId: { 569: '120', 531: '90', 280: '10' } } })).toMatchObject({ ready: false, status: 'invalid_qty' });

    const pairUnit = CORE.unitById[2579];
    if (pairUnit) {
      const resPair = buildSandboxDuelExport({ mode: 'single', core: CORE, trees, dataVersion: DATA_VER, snapshotA: makeSnap({ civ: pairUnit.civs[0]!, reachedAge: 3, army: [{ unitId: 2579, count: 2, source: 'steady', bySource: { steady: 2 } }] }) });
      expect(resPair.sideA.rows[0]!.unitEffectiveCost).toBeCloseTo(costSum(pairUnit.cost) / 2, 2);
    }

    // Reconcile stale overrides & auto-exit manual mode when <= 200
    const prev = { civOverride: 'Franks', selectedUnitIds: [75, 448, 93], rowOrder: [448, 75, 93], capMode: 'scale' as const, manualQtyByUnitId: { 448: '1', 75: '3' } };
    expect(reconcileSandboxDuelOverrides(prev, new Set([75, 4, 93]))).toMatchObject({ selectedUnitIds: undefined, rowOrder: [75, 93], manualQtyByUnitId: { 75: '3' } });
    expect(reconcileSandboxDuelOverrides(prev, new Set([75, 751, 4, 93])).selectedUnitIds).toEqual([75, 93]);
    expect(buildSandboxDuelExport({ mode: 'single', core: CORE, trees, dataVersion: DATA_VER, snapshotA: makeSnap({ army: [{ unitId: 38, count: 8, source: 'steady', bySource: { steady: 8 } }] }), optionsA: { capMode: 'manual', manualQtyByUnitId: { 38: 'abc' } } })).toMatchObject({ ready: true, sideA: { capMode: 'scale' } });

    // 0.1s lossless clock roundtrip + 10 invalid inputs
    expect(formatSandboxClock(59.96)).toBe('1:00');
    for (const sec of [0, 0.1, 59.9, 741.2, 885.5, 1020.1, 1200.0]) {
      const text = formatSandboxClock(sec);
      expect(text).not.toContain(':60');
      expect(parseSandboxTimeInput(text, 1500)).toEqual({ ok: true, sec });
    }
    expect(parseSandboxTimeInput(formatSandboxClock(895.46), 895.46)).toEqual({ ok: true, sec: 895.46 });
    for (const bad of ['', '   ', '-1', '99:99', '18:60', '1:5', '1:05.12', '10:00:00', 'abc', '1500.1']) {
      expect(parseSandboxTimeInput(bad, 1500)).toEqual({ ok: false });
    }

    // Cold-load zero static import guard on BuildTimelineDuelTrigger
    const src = readFileSync(resolvePath(process.cwd(), 'src/features/builds/custom/BuildTimelineDuelTrigger.tsx'), 'utf8');
    const staticImports = [...src.matchAll(/^import\s+(?!type\b)[^;]+from\s+['"]([^'"]+)['"]/gm)].map((m) => m[1]);
    for (const forbidden of ['sandboxDuelExport', 'sandboxDuelBenchmarks', 'SandboxDuelExportModal', 'sandboxSnapshotLookup', 'datEffects', 'trees']) {
      expect(staticImports.some((s) => s?.includes(forbidden)), forbidden).toBe(false);
    }
  });
});
