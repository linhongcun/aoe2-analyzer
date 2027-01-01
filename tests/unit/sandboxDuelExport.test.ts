import { resolve as resolvePath } from 'node:path';
import { describe, expect, it } from 'vitest';
import { civs, civByEn } from '../../src/data';
import { buildOrders } from '../../src/data/buildOrders';
import { CORE } from '../../src/data/core';
import { simulateBuild } from '../../src/domain/buildSim';
import { contactFight, contactFighterError } from '../../src/domain/contactFight';
import { costSum } from '../../src/domain/duel';
import { fighterFrom, unitHasNormalAttack, unitIsNonAttackingCaster } from '../../src/domain/duelFighter';
import { isDuelExcludedUnit } from '../../src/domain/gameIds';
import { adjustedDuelNumericParams, decodeDuelParams } from '../../src/domain/duelParams';
import { parseSide } from '../../src/domain/duelState';
import { MIXED_RULE } from '../../src/domain/mixedFight';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { AGE_SHORT_ZH } from '../../src/domain/ratings';
import { evaluateUnitCombatEligibility as evaluateLeafEligibility } from '../../src/domain/sandboxCombatEligibility';
import {
  buildSandboxDuelExport, civSupportsSnapshotUnits, describeStartingScoutControl,
  evaluateUnitCombatEligibility, extractTimelineKeyNodes, filterExplicitMilitaryTechs,
  findDefaultSnapshotSec, findFirstCombatUnitTime, formatSandboxClock,
  getBenchmarkOpponentsForAge, parseSandboxTimeInput, reconcileSandboxDuelOverrides,
  scaleRowsToCap, type SandboxDuelAge, type StartingScoutStatus,
} from '../../src/domain/sandboxDuelExport';
import { extractSandboxSnapshotAt, NON_COMBAT_ECO_UNIT_IDS, timelineEndSec, VILLAGER_FORM_UNIT_IDS, type SandboxTimeSnapshot } from '../../src/domain/sandboxSnapshot';
import { baseStats } from '../../src/domain/simulator';
import { unitAvailable } from '../../src/domain/unitAvailability';
import type { Unit } from '../../src/domain/types';
import { canonicalizeDuelSide, isUnavail, resolve } from '../../src/features/duel/logic/duelSide';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
// @ts-expect-error 纯 JS 脚本，没有类型声明
import { parseImports } from '../../scripts/check-layers.mjs';
import {
  DATA_VER, ECO_DATA, LOOKUP, makeSyntheticTimeline, makeSynthSnap, SIM_CTX, TREES, UPS,
} from './helpers/sandboxFixtures';

const baseExportArgs = { core: CORE, trees: TREES, dataVersion: DATA_VER };

function assertDuelParamsValid(sp: URLSearchParams, protocol: 'n' | 'mix') {
  if (protocol === 'n') {
    const [aStr, bStr] = [sp.get('a')!, sp.get('b')!];
    expect(aStr.split('.')[3]).not.toMatch(/^[cf]$/);
    expect(bStr.split('.')[3]).not.toMatch(/^[cf]$/);
    expect(adjustedDuelNumericParams(sp, decodeDuelParams(sp))).toEqual([]);
    const defSide = { uid: 38, civ: 'Franks', age: 3, ageSet: true, techs: [] as number[] };
    for (const raw of [aStr, bStr]) {
      const res = resolve(SIM_CTX, CORE.unitById, canonicalizeDuelSide(CORE, parseSide(raw, defSide), defSide), 38);
      expect(!isUnavail(res) && contactFighterError(res.F)).toBeNull();
    }
  } else {
    const decoded = decodeMixedDuel(sp);
    expect([decoded.errors, decoded.input]).toEqual([[], expect.objectContaining({ rule: MIXED_RULE, data: DATA_VER })]);
    const [viewA, viewB] = [resolveMixedSide(SIM_CTX, CORE, decoded.input.a, 'a'), resolveMixedSide(SIM_CTX, CORE, decoded.input.b, 'b')];
    expect([viewA.errors, viewB.errors]).toEqual([[], []]);
    expect(contactFight(viewA.army!, viewB.army!).status).not.toBe('error');
  }
}

describe('sandboxDuelExport: timing, default snapshot, dual protocols, 24 benchmarks & C5 techs', () => {
  it('enforces 16:59.9 / 17:00.0 / 17:00.1 export, maa-archers-18 74->75 & findDefaultSnapshotSec tails', () => {
    const tl = makeSyntheticTimeline();
    const rBefore = buildSandboxDuelExport({ mode: 'single', ...baseExportArgs, snapshotA: extractSandboxSnapshotAt(tl, 1019.9, { lookup: LOOKUP }) });
    expect(rBefore).toMatchObject({ status: 'empty_army', ready: false, routePath: null });
    expect(rBefore.sideA.inTraining).toEqual([{ unitId: 38, unitZh: '骑士', count: 3 }]);

    for (const [sec, qty] of [[1020.0, 1], [1020.1, 2]] as const) {
      const r = buildSandboxDuelExport({ mode: 'single', ...baseExportArgs, snapshotA: extractSandboxSnapshotAt(tl, sec, { lookup: LOOKUP }) });
      expect(r.ready && r.protocol === 'n' && r.sideA.rows[0]?.qty).toBe(qty);
      expect(r.sideA.techIds).toContain(67);
      assertDuelParamsValid(r.searchParams!, 'n');
    }

    const maaTl = simulateBuild(buildOrders.find((b) => b.id === 'maa-archers-18')!, 'Generic', ECO_DATA, UPS);
    const upAt = maaTl.combatTrace!.unitUpgrades.find((u) => u.toUnitId === 75)!.doneAt;
    const defSec = findDefaultSnapshotSec(maaTl, { core: CORE, trees: TREES, civ: 'Franks', lookup: LOOKUP });
    expect(defSec).toBeGreaterThanOrEqual(maaTl.combatTrace!.techDoneAt[199]! - 1e-6);
    expect(buildSandboxDuelExport({ mode: 'single', ...baseExportArgs, snapshotA: extractSandboxSnapshotAt(maaTl, upAt - 0.1, { lookup: LOOKUP, civ: 'Franks' }) }).sideA.rows.find((r) => r.unitId === 74)?.qty).toBe(3);
    const expDef = buildSandboxDuelExport({
      mode: 'single', ...baseExportArgs,
      snapshotA: extractSandboxSnapshotAt(maaTl, defSec, { lookup: LOOKUP, civ: 'Franks' }),
      optionsA: { originalCiv: 'Generic', civOverride: 'Franks' },
    });
    expect(expDef.ready && expDef.protocol).toBe('mix');
    expect(expDef.sideA.techIds).toContain(199);
    expect(expDef.sideA.techIds).not.toContain(202);
    assertDuelParamsValid(expDef.searchParams!, 'mix');
    expect(extractTimelineKeyNodes({ timelineA: maaTl, core: CORE, trees: TREES, civA: 'Franks', lookup: LOOKUP }).some((n) => n.kind === 'upgrade')).toBe(true);

    const tlTech = makeSyntheticTimeline({ combatTrace: { startVillagers: 3, armyBatches: [{ unitId: 4, buildingId: 87, startedAt: 765, doneAt: 800, source: 'order_step' }, { unitId: 125, buildingId: 104, startedAt: 869, doneAt: 920, source: 'order_step' }], unitUpgrades: [], techDoneAt: { 199: 840, 203: 900 } } });
    expect(findDefaultSnapshotSec(tlTech, { core: CORE, trees: TREES, civ: 'Britons', lookup: LOOKUP })).toBe(840);
    const tlUp = makeSyntheticTimeline({
      ageUps: [{ age: 'feudal', clickAt: 470, reachAt: 600, errSec: { early: 0, late: 0 } }],
      steps: [{ ...makeSyntheticTimeline().steps[0]!, doneAt: 700 }],
      combatTrace: { startVillagers: 3, armyBatches: [{ unitId: 74, buildingId: 12, startedAt: 520, doneAt: 550, source: 'order_step' }], unitUpgrades: [{ toUnitId: 75, doneAt: 640 }], techDoneAt: { 202: 700 } },
    });
    expect(findDefaultSnapshotSec(tlUp, { core: CORE, trees: TREES, civ: 'Franks', lookup: LOOKUP })).toBe(640);
    const ecoTl = simulateBuild(buildOrders.find((b) => b.id === 'fast-castle-boom')!, 'Generic', ECO_DATA, UPS);
    expect(findDefaultSnapshotSec(ecoTl, { core: CORE, trees: TREES, civ: 'Generic', lookup: LOOKUP })).toBe(timelineEndSec(ecoTl));
    const monkFirst = makeSyntheticTimeline({ combatTrace: { startVillagers: 3, armyBatches: [{ unitId: 125, buildingId: 104, startedAt: 850, doneAt: 900, source: 'steady' }, { unitId: 38, buildingId: 101, startedAt: 960, doneAt: 990, source: 'steady' }], unitUpgrades: [], techDoneAt: {} } });
    expect(findFirstCombatUnitTime(monkFirst, { core: CORE, trees: TREES, civ: 'Franks', lookup: LOOKUP })).toBe(990);
  });

  it('passes all 24 benchmark opponents (4 ages x 3 presets x tech off/on), A/B dual protocols & C5 tech pruning', () => {
    const snapA = makeSynthSnap({ civ: 'Franks', reachedAge: 3, army: [{ unitId: 38, count: 6, source: 'steady', bySource: { steady: 6 } }], completedTechIds: [67, 202] });
    const snapB = makeSynthSnap({ civ: 'Britons', reachedAge: 3, army: [{ unitId: 24, count: 10, source: 'steady', bySource: { steady: 10 } }], completedTechIds: [199] });
    const abSingle = buildSandboxDuelExport({ mode: 'ab', ...baseExportArgs, snapshotA: snapA, snapshotB: snapB });
    expect(abSingle.protocol).toBe('n');
    assertDuelParamsValid(abSingle.searchParams!, 'n');

    const abMix = buildSandboxDuelExport({
      mode: 'ab', ...baseExportArgs, snapshotA: snapA,
      snapshotB: makeSynthSnap({ civ: 'Britons', reachedAge: 3, army: [{ unitId: 24, count: 10, source: 'steady', bySource: { steady: 10 } }, { unitId: 358, count: 4, source: 'steady', bySource: { steady: 4 } }], completedTechIds: [199] }),
    });
    expect(abMix.sideB.rows.map((r) => r.unitId)).toEqual([358, 24]);
    assertDuelParamsValid(abMix.searchParams!, 'mix');

    const sampleA: Record<SandboxDuelAge, SandboxTimeSnapshot> = {
      1: makeSynthSnap({ reachedAge: 1, army: [{ unitId: 74, count: 3, source: 'order_step', bySource: { order_step: 3 } }] }),
      2: makeSynthSnap({ reachedAge: 2, army: [{ unitId: 448, count: 4, source: 'steady', bySource: { steady: 4 } }, { unitId: 93, count: 2, source: 'steady', bySource: { steady: 2 } }] }),
      3: snapA,
      4: makeSynthSnap({ reachedAge: 4, army: [{ unitId: 569, count: 12, source: 'steady', bySource: { steady: 12 } }, { unitId: 359, count: 8, source: 'steady', bySource: { steady: 8 } }] }),
    };
    let checked = 0;
    for (const age of [1, 2, 3, 4] as const) {
      for (const preset of getBenchmarkOpponentsForAge(age, { core: CORE, trees: TREES, simCtx: SIM_CTX })) {
        for (const withStandardTechs of [false, true]) {
          const res = buildSandboxDuelExport({ mode: 'single', ...baseExportArgs, snapshotA: sampleA[age], opponentB: { civ: preset.civ, age: preset.age, unitId: preset.unitId, qty: preset.qty, withStandardTechs } });
          expect(res.ready, `${preset.id}:${withStandardTechs}`).toBe(true);
          expect(res.routePath).not.toMatch(/\.[cf](?:&|$)/);
          assertDuelParamsValid(res.searchParams!, res.protocol!);
          checked++;
        }
      }
    }
    expect(checked).toBe(24);

    const pruned = filterExplicitMilitaryTechs({ simCtx: SIM_CTX, core: CORE, trees: TREES, civ: 'Franks', age: 3, keptUnits: [CORE.unitById[38]!], completedTechIds: [68, 75, 202] });
    expect(pruned.techIds).toEqual([]);
    expect(pruned.omittedTechs).toEqual(expect.arrayContaining([expect.objectContaining({ techId: 68, kind: 'missing_prereq' }), expect.objectContaining({ techId: 75, kind: 'above_age' })]));
    const magTl = makeSyntheticTimeline({ civ: 'Magyars', ageUps: [{ age: 'feudal', clickAt: 470, reachAt: 600, errSec: { early: 0, late: 0 } }], combatTrace: { startVillagers: 3, armyBatches: [{ unitId: 74, buildingId: 12, startedAt: 400, doneAt: 421, source: 'order_step' }], unitUpgrades: [], techDoneAt: {} } });
    expect(buildSandboxDuelExport({ mode: 'single', ...baseExportArgs, snapshotA: extractSandboxSnapshotAt(magTl, 500, { lookup: LOOKUP, civ: 'Magyars' }) }).sideA.techIds).not.toContain(67);
    expect(buildSandboxDuelExport({ mode: 'single', ...baseExportArgs, snapshotA: extractSandboxSnapshotAt(magTl, 620, { lookup: LOOKUP, civ: 'Magyars' }) }).sideA.techIds).toContain(67);
  });
});

describe('sandboxDuelExport: boundaries, 56 civs starting scout, cap scaling, clock & cold-load guard', () => {
  it('filters 14 non-combat/excluded units, Generic/SouthAm civ checks, 56 civ starting scouts & describeStartingScoutControl', () => {
    expect(CORE.units.filter((u) => u.civs.length > 0 && !evaluateUnitCombatEligibility(u).eligible).map((u) => u.id).sort((a, b) => a - b)).toEqual([
      13, 17, 83, 125, 128, 440, 527, 528, 545, 775, 1104, 1105, 1260, 1263,
    ]);
    expect(evaluateUnitCombatEligibility(CORE.unitById[1811]).eligible).toBe(true);

    const monkMix = buildSandboxDuelExport({
      mode: 'single', ...baseExportArgs,
      snapshotA: makeSynthSnap({ army: [{ unitId: 38, count: 6, source: 'steady', bySource: { steady: 6 } }, { unitId: 125, count: 3, source: 'steady', bySource: { steady: 3 } }, { unitId: 1105, count: 1, source: 'steady', bySource: { steady: 1 } }], completedTechIds: [67, 231, 252, 202] }),
    });
    expect([monkMix.sideA.omittedUnits.map((u) => u.unitId), monkMix.sideA.omittedTechs.map((t) => t.techId)]).toEqual([[125, 1105], [231, 252]]);

    const snapGen = makeSynthSnap({ civ: 'Generic', reachedAge: 2, army: [{ unitId: 75, count: 3, source: 'order_step', bySource: { order_step: 3 } }, { unitId: 4, count: 1, source: 'order_step', bySource: { order_step: 1 } }, { unitId: 93, count: 1, source: 'order_step', bySource: { order_step: 1 } }] });
    expect(buildSandboxDuelExport({ mode: 'single', ...baseExportArgs, snapshotA: snapGen })).toMatchObject({ ready: false, status: 'needs_civ', routePath: null });
    for (const southAm of ['Incas', 'Mapuche', 'Muisca', 'Tupi'] as const) expect(civSupportsSnapshotUnits(CORE, TREES, southAm, [75, 4, 93], 2).supported).toBe(false);

    expect(civs).toHaveLength(56);
    const darkAllowed = civs
      .filter((c) => buildSandboxDuelExport({ mode: 'single', ...baseExportArgs, snapshotA: makeSynthSnap({ civ: c.en, reachedAge: 1, army: [{ unitId: 74, count: 3, source: 'order_step', bySource: { order_step: 3 } }] }), optionsA: { includeStartingScout: true } }).sideA.startingScout.available)
      .map((c) => c.en).sort();
    expect(darkAllowed).toEqual(['Incas', 'Mapuche', 'Muisca', 'Tupi']);

    const merged = buildSandboxDuelExport({ mode: 'single', ...baseExportArgs, snapshotA: makeSynthSnap({ civ: 'Magyars', reachedAge: 2, army: [{ unitId: 448, count: 1, source: 'order_step', bySource: { order_step: 1 } }] }), optionsA: { includeStartingScout: true } });
    expect(merged.sideA.startingScout.mergedIntoExisting).toBe(true);
    expect(merged.sideA.rows).toEqual([expect.objectContaining({ unitId: 448, qty: 2 })]);

    const okScout: StartingScoutStatus = { unitId: 448, unitZh: '斥候骑兵', count: 1, available: true, included: false, mergedIntoExisting: false };
    const darkEagle: StartingScoutStatus = { unitId: 751, unitZh: '鹰斥候', count: 1, available: false, included: false, mergedIntoExisting: false, unavailableKind: 'dark_age_locked', disabledReasonZh: 'lock' };
    const gen: StartingScoutStatus = { unitId: null, unitZh: null, count: 1, available: false, included: false, mergedIntoExisting: false, unavailableKind: 'generic_civ', disabledReasonZh: 'gen' };
    expect(describeStartingScoutControl('single', gen)).toMatchObject({ disabled: true, tone: 'disabled' });
    expect(describeStartingScoutControl('ab', okScout, darkEagle)).toMatchObject({ disabled: false, tone: 'partial' });
    expect(describeStartingScoutControl('ab', darkEagle, darkEagle)).toMatchObject({ disabled: true, noteZh: 'lock' });
  });

  it('handles >3 unit cost-rank, paired unit 2579 half-cost, >200 cap scaling, overrides reconcile & clock roundtrip', () => {
    const snap4 = makeSynthSnap({
      reachedAge: 4,
      army: [
        { unitId: 569, count: 110, source: 'steady', bySource: { steady: 110 } },
        { unitId: 531, count: 85, source: 'steady', bySource: { steady: 85 } },
        { unitId: 280, count: 35, source: 'steady', bySource: { steady: 35 } },
        { unitId: 359, count: 60, source: 'steady', bySource: { steady: 60 } },
      ],
    });
    const res4 = buildSandboxDuelExport({ mode: 'single', ...baseExportArgs, snapshotA: snap4 });
    expect(res4.sideA.rows.map((r) => [r.unitId, r.qty])).toEqual([[569, 96], [531, 74], [280, 30]]);
    expect(res4.sideA.omittedUnits).toEqual([expect.objectContaining({ unitId: 359, code: 'over_row_limit' })]);
    expect(scaleRowsToCap([{ unitId: 1, qty: 1000 }, { unitId: 2, qty: 1 }, { unitId: 3, qty: 1 }]).rows.map((r) => r.qty)).toEqual([198, 1, 1]);
    expect(buildSandboxDuelExport({ mode: 'single', ...baseExportArgs, snapshotA: snap4, optionsA: { capMode: 'manual', manualQtyByUnitId: { 569: '120', 531: '90', 280: '10' } } })).toMatchObject({ ready: false, status: 'invalid_qty' });

    const pairUnit = CORE.unitById[2579];
    if (pairUnit) {
      const resPair = buildSandboxDuelExport({ mode: 'single', ...baseExportArgs, snapshotA: makeSynthSnap({ civ: pairUnit.civs[0]!, reachedAge: 3, army: [{ unitId: 2579, count: 2, source: 'steady', bySource: { steady: 2 } }] }) });
      expect(resPair.sideA.rows[0]!.unitEffectiveCost).toBeCloseTo(costSum(pairUnit.cost) / 2, 2);
    }

    const prev = { civOverride: 'Franks', selectedUnitIds: [75, 448, 93], rowOrder: [448, 75, 93], capMode: 'scale' as const, manualQtyByUnitId: { 448: '1', 75: '3' } };
    expect(reconcileSandboxDuelOverrides(prev, new Set([75, 4, 93]))).toMatchObject({ selectedUnitIds: undefined, rowOrder: [75, 93], manualQtyByUnitId: { 75: '3' } });
    expect(reconcileSandboxDuelOverrides(prev, new Set([75, 751, 4, 93])).selectedUnitIds).toEqual([75, 93]);
    expect(buildSandboxDuelExport({ mode: 'single', ...baseExportArgs, snapshotA: makeSynthSnap({ army: [{ unitId: 38, count: 8, source: 'steady', bySource: { steady: 8 } }] }), optionsA: { capMode: 'manual', manualQtyByUnitId: { 38: 'abc' } } })).toMatchObject({ ready: true, sideA: { capMode: 'scale' } });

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
  });

  it('matches reference contactFighterError across 248 catalog + 14 synthetic units x 6 contexts & blocks P1 static leaks', () => {
    const k = CORE.unitById[38]!, mk = (patch: Partial<Unit>, id: number): Unit => ({ ...k, ...patch, id });
    const synth: Unit[] = [
      mk({ hp: 1e-9 }, -1), mk({ hp: 1e-9 + 1e-12 }, -2), mk({ collisionRadiusX: 1e308 }, -3), mk({ collisionRadiusY: 1e308 }, -4),
      mk({ acc: Infinity }, -5), mk({ acc: Number.NaN }, -6), mk({ rng: 4, attackDelaySeconds: -0.1 }, -7), mk({ rof: 0 }, -8),
      mk({ rng: 2, minr: 3 }, -9), mk({ armc: [['近战', 2], ['近战', Number.NaN]] }, -10), mk({ armc: [['穿刺', 1], ['穿刺', 9]] }, -11),
      mk({ atks: [['近战', 10], ['穿刺', 5], ['穿刺', Number.NaN]] }, -12), mk({ atks: [['近战', 10], ['骑士', 4], ['骑士', Number.NaN]] }, -13), mk({ atk: 0, atks: [['近战', 0], ['骑兵', 5]] }, -14),
    ];
    const refEval = (u: Unit, ctx?: { civ?: string; reachedAge?: SandboxDuelAge }) => {
      if (VILLAGER_FORM_UNIT_IDS.has(u.id) || NON_COMBAT_ECO_UNIT_IDS.has(u.id)) return { eligible: false, code: 'eco_or_villager', reasonZh: '经济或运输单位，不参与单位 PK 战斗验算' };
      if (isDuelExcludedUnit(u.id)) return { eligible: false, code: 'excluded_unit', reasonZh: '免费召唤单位（无训练造价），单位 PK 已排除' };
      if (contactFighterError(fighterFrom(u, baseStats(u))) !== null) {
        if (unitIsNonAttackingCaster(u)) return { eligible: false, code: 'non_attacking_caster', reasonZh: '无常规普通攻击，治疗与招降不在单位 PK 模型内' };
        if (u.rof <= 0 && unitHasNormalAttack(u)) return { eligible: false, code: 'self_destruct', reasonZh: '单次爆炸单位，无常规可重复普通攻击' };
        return { eligible: false, code: 'no_repeatable_attack', reasonZh: '无常规可重复普通攻击，无法参与单位 PK 验算' };
      }
      if (ctx?.civ && ctx.civ !== 'Generic' && civByEn(ctx.civ) && TREES.t[ctx.civ]) {
        if (!u.civs.includes(ctx.civ)) return { eligible: false, code: 'civ_unavailable', reasonZh: `${civByEn(ctx.civ)?.zh ?? ctx.civ}无法训练该兵种` };
        if (ctx.reachedAge && !unitAvailable({ core: CORE, trees: TREES }, ctx.civ, u.id, ctx.reachedAge)) return { eligible: false, code: 'age_unavailable', reasonZh: `在${AGE_SHORT_ZH[ctx.reachedAge]}时代尚未解锁，无法送入单位 PK` };
      }
      return { eligible: true };
    };
    const ctxs = [undefined, { civ: 'Generic' }, ...([1, 2, 3, 4] as const).map((reachedAge) => ({ civ: 'Franks', reachedAge }))];
    let total = 0;
    for (const u of [...CORE.units, ...synth]) for (const c of ctxs) { expect(evaluateLeafEligibility(u, c ? { core: CORE, trees: TREES, ...c } : undefined)).toEqual(refEval(u, c)); total += 1; }
    expect(total).toBe((CORE.units.length + 14) * 6);
    const seen = new Set<string>(), q = [
      'src/domain/sandboxClock.ts', 'src/domain/sandboxCombatEligibility.ts', 'src/features/builds/TimelineChartReadout.tsx', 'src/features/builds/timelineChartModel.ts',
      'src/features/builds/custom/CustomBuildResult.tsx', 'src/features/builds/custom/SandboxBaseStage.tsx', 'src/features/builds/custom/SandboxDuelLaunchButton.tsx', 'src/features/builds/custom/SandboxExtensionEventsList.tsx',
      'src/features/builds/custom/SandboxMiniPlayer.tsx', 'src/features/builds/custom/SandboxPlanHeader.tsx', 'src/features/builds/custom/SandboxPlanKpiGrid.tsx', 'src/features/builds/custom/SandboxResourceLedger.tsx',
      'src/features/builds/custom/SandboxResultFooter.tsx', 'src/features/builds/custom/SandboxResultTimePlayer.tsx', 'src/features/builds/custom/SandboxStepFinance.tsx', 'src/features/builds/custom/SandboxStepList.tsx',
      'src/features/builds/custom/SandboxTimePlayer.tsx', 'src/features/builds/custom/serializeOpening.ts',
    ];
    while (q.length) { const f = q.shift()!; if (seen.has(f)) continue; seen.add(f); if (/\.(?:ts|tsx)$/.test(f)) for (const e of parseImports(resolvePath(f))) if (e.to && !e.dynamic && !e.typeOnly && !seen.has(e.to)) q.push(e.to); }
    for (const ban of ['sandboxDuelCore.ts', 'sandboxDuelTimeline.ts', 'sandboxDuelExport.ts', 'duel.ts', 'contactValidate.ts', 'duelFighter.ts', 'simulator.ts']) expect([...seen].filter((f) => f.endsWith(`/${ban}`))).toEqual([]);
  });
});
