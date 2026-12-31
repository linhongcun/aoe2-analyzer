import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { applyVolleyAttacks } from '../../src/domain/contactValidate';
import { damageBreakdown } from '../../src/domain/damageBreakdown';
import { hitCount } from '../../src/domain/damageCore';
import { damagePerHit, expectedHit, fighterCycleRof, primaryExpectedHit, type Fighter } from '../../src/domain/duel';
import {
  BURST_STEP_SECONDS,
  computeEffectiveCycleRof,
  computeSecondaryProjectileExtraCount,
  damagePerHitWithElevation,
  resolveSecondaryVolley,
  secondaryDamageByClass,
  toSim2dSecondaryConfig,
} from '../../src/domain/secondaryProjectileModel';
import { baseStats } from '../../src/domain/simulator';
import { buildArabiaHillStatic56 } from '../../src/domain/strategyArabiaHillStatic';
import { computeArabiaHill } from '../../src/domain/strategyArabiaHill';
import { collectDuelUnmodeled } from '../../src/domain/duelUnmodeled';
import { partitionDuelSpecialMechanisms } from '../../src/domain/duelUnmodeledPartition';
import type { Unit } from '../../src/domain/types';
import { isUnavail, resolve } from '../../src/features/duel/logic/duelSide';
import { buildStaticSecondaryRows } from '../../src/features/duel/logic/duelMechLedgerStatic';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { buildMixedRowTechReceipts, buildMixedTechOptionReceipt } from '../../src/features/duel/logic/mixedTechReceipt';
import { ctx, techById, trees } from './helpers';

const SECONDARY_IDS = [4, 6, 7, 21, 24, 73, 279, 442, 492, 539, 542, 559, 1010, 1012, 1120, 1122, 1155, 1231, 1233, 1260, 1704, 1706, 1750];
const INTRINSIC_COUNTS = new Map([
  [73, 2], [559, 4], [1231, 2], [1233, 3], [1260, 3], [1704, 5], [1706, 5], [1750, 4],
]);

function techs(ids: readonly number[]) {
  return ids.map((id) => techById[id]!);
}

function countFor(uid: number, civ: string, ids: readonly number[] = [], age = 4) {
  return computeSecondaryProjectileExtraCount(civ, age, CORE.unitById[uid]!, techs(ids));
}

function resolveF(uid: number, civ: string, age: number, specTechs: 'f' | number[]): Fighter {
  const r = resolve(ctx, CORE.unitById, { uid, civ, age, ageSet: true, techs: specTechs }, uid);
  if (isUnavail(r)) throw new Error(`unavailable ${uid} ${civ}`);
  return r.F;
}

function fullSelectionWithout(uid: number, civ: string, excluded: readonly number[] = []) {
  const full = resolve(ctx, CORE.unitById, { uid, civ, age: 4, ageSet: true, techs: 'f' }, uid);
  if (isUnavail(full)) throw new Error(`unavailable ${uid} ${civ}`);
  return [...full.sel].filter((id) => !excluded.includes(id));
}

function closeActual(value: number, expected: number, digits = 6) {
  expect(value).toBeCloseTo(expected, digits);
}

function expectTiming(att: Fighter, def: Fighter, damage: number, expectedDamage: number, cycle: number, hits: number, seconds: number, dps?: number) {
  closeActual(expectedHit(att, def), expectedDamage, 8);
  closeActual(damagePerHit(att, def), damage, 8);
  closeActual(fighterCycleRof(att), cycle);
  expect(hitCount(def.hp, expectedHit(att, def))).toBe(hits);
  closeActual((hitCount(def.hp, expectedHit(att, def)) - 1) * fighterCycleRof(att), seconds);
  if (dps !== undefined) closeActual(expectedHit(att, def) / fighterCycleRof(att), dps);
}

function mkRow(f: Fighter, n: number) {
  return {
    alive: n,
    headHp: f.hp,
    unitHps: new Array<number>(n).fill(f.hp),
    splashCursor: 0,
    radiusX: f.contact!.radiusX!,
    radiusY: f.contact!.radiusY!,
    minRange: f.contact!.minRange,
    fighter: f,
  };
}

function khmerVolley(rows: readonly number[], withDoubleBolt: boolean) {
  const attacker = resolveF(542, 'Khmer', 4, withDoubleBolt ? [47, 623] : [47]);
  const defender = resolveF(1001, 'Portuguese', 4, []);
  const targetRows = rows.map((n) => mkRow(defender, n));
  const sourceRows = [mkRow(attacker, 1)];
  const exp = rows.map(() => expectedHit(attacker, defender));
  const primary = rows.map(() => primaryExpectedHit(attacker, defender));
  applyVolleyAttacks([[{ count: 1, distance: 4, minDist: 4 }]], sourceRows, targetRows, rows.map((_, i) => i), [exp], [primary]);
  return targetRows.map((r) => r.unitHps!.slice(0, 3));
}

describe('secondary projectile static/domain model', () => {
  it('inventories exactly the 23 secondary-projectile unit entries and their activation families', () => {
    const actual = CORE.units.filter((u) => u.secondaryProjectile).map((u) => u.id).sort((a, b) => a - b);
    expect(actual).toEqual([...SECONDARY_IDS].sort((a, b) => a - b));
    expect(actual).toHaveLength(23);

    for (const [uid, count] of INTRINSIC_COUNTS) expect(countFor(uid, 'Chinese')).toBe(count);
    for (const uid of [7, 6, 1155, 1010, 1012]) {
      expect(countFor(uid, 'Mayans')).toBe(0);
      expect(countFor(uid, 'Mayans', [485])).toBe(1);
      expect(countFor(uid, 'Spanish', [485])).toBe(0);
    }
    for (const uid of [539, 21, 442]) {
      expect(countFor(uid, 'Armenians')).toBe(1);
      expect(countFor(uid, 'Franks')).toBe(0);
    }
    for (const uid of [1120, 1122, 279, 542]) {
      expect(countFor(uid, 'Khmer')).toBe(0);
      expect(countFor(uid, 'Khmer', [623])).toBe(1);
    }
    for (const uid of [4, 24, 492]) {
      expect(countFor(uid, 'Shu')).toBe(0);
      expect(countFor(uid, 'Shu', [1069])).toBe(2);
    }
  });

  it('uses positive a=107 deltas only and never double-counts adjacent a=102 projectile-cap effects', () => {
    expect(countFor(6, 'Mayans', [485])).toBe(1);
    expect(countFor(492, 'Shu', [1069])).toBe(2);
    expect(countFor(542, 'Khmer', [623])).toBe(1);
    expect(countFor(539, 'Armenians')).toBe(1);
    expect(countFor(442, 'Armenians')).toBe(1);
    expect(countFor(21, 'Armenians')).toBe(1);
  });

  it('derives burst flags, independent accuracy, effective cycle and pure 2D config from one source', () => {
    const chu = CORE.unitById[559]!;
    const chuVolley = resolveSecondaryVolley(chu, baseStats(chu), { civ: 'Chinese', age: 4, selectedTechs: [] })!;
    expect(chuVolley.count).toBe(4);
    expect(chuVolley.isBurstSequential).toBe(true);
    closeActual(chuVolley.burstStepSeconds, BURST_STEP_SECONDS);
    closeActual(chuVolley.effectiveCycleRof, baseStats(chu).rof + 4 * BURST_STEP_SECONDS);
    expect(toSim2dSecondaryConfig(chu, chuVolley).burstStepSeconds).toBe(BURST_STEP_SECONDS);

    const shu = CORE.unitById[492]!;
    const dormant = resolveSecondaryVolley(shu, baseStats(shu), { civ: 'Shu', age: 4, selectedTechs: [] });
    const active = resolveSecondaryVolley(shu, baseStats(shu), { civ: 'Shu', age: 4, selectedTechs: techs([1069]) })!;
    expect(dormant).toBeUndefined();
    expect(active.count).toBe(2);
    expect(active.acc).toBeCloseTo(0.33, 8);
    expect(active.hasIndependentAcc).toBe(true);
    expect(active.isBurstSequential).toBe(true);
    closeActual(computeEffectiveCycleRof(1.7, 2, true), 2.143334);

    const maya = CORE.unitById[6]!;
    const mayaVolley = resolveSecondaryVolley(maya, baseStats(maya), { civ: 'Mayans', age: 4, selectedTechs: techs([485]) })!;
    expect(mayaVolley.isBurstSequential).toBe(false);
    expect(mayaVolley.effectiveCycleRof).toBe(baseStats(maya).rof);
    expect(toSim2dSecondaryConfig(maya, mayaVolley)).not.toHaveProperty('burstStepSeconds');
  });

  it('locks the frozen analytic goldens for Chu Ko Nu, Kipchak, Shu, Mayan and Hussite families', () => {
    const arb = resolveF(1258, 'Britons', 3, []);
    const basicRam = resolveF(548, 'Chinese', 3, []);
    const celtRam = resolveF(548, 'Celts', 4, 'f');
    const elephant = resolveF(1744, 'Bengalis', 4, []);

    const eliteChu = resolveF(559, 'Chinese', 4, 'f');
    expectTiming(eliteChu, arb, 15, 15, 3.286668, 12, 36.153348, 4.563893);
    expect(eliteChu.secondaryVolley?.count).toBe(4);
    expect(eliteChu.secondaryVolley?.attack['穿刺']).toBe(3);

    const chu = resolveF(73, 'Chinese', 4, 'f');
    expectTiming(chu, arb, 9, 9, 2.843334, 20, 54.023346, 3.165298);
    expectTiming(eliteChu, basicRam, 5, 5, 3.286668, 54, 174.193404, 1.521298);
    expectTiming(eliteChu, celtRam, 5, 5, 3.286668, 76, 246.5001);
    expectTiming(eliteChu, elephant, 10, 10, 3.286668, 18, 55.873356);

    const kipchak = resolveF(1231, 'Cumans', 4, 'f');
    expectTiming(kipchak, arb, 7, 7, 2.313334, 25, 55.520016, 3.025936);

    const shuNoThumb = resolveF(492, 'Shu', 4, [1069]);
    closeActual(expectedHit(shuNoThumb, arb), 2.88, 8);
    closeActual(fighterCycleRof(shuNoThumb), 2.443334);
    expect(hitCount(arb.hp, expectedHit(shuNoThumb, arb))).toBe(61);
    const shuThumb = resolveF(492, 'Shu', 4, [1069, 437]);
    expectTiming(shuThumb, arb, 7, 2.98, 2.143334, 59, 124.313372, 1.390357);
    expect(shuThumb.secondaryVolley?.acc).toBeCloseTo(0.33, 8);
    closeActual(expectedHit(shuNoThumb, basicRam), 1.56, 8);
    closeActual(expectedHit(shuThumb, basicRam), 1.66, 8);

    const mayan = resolveF(6, 'Mayans', 4, [485]);
    closeActual(damagePerHit(mayan, resolveF(569, 'Franks', 4, [])), 2, 8);
    closeActual(expectedHit(mayan, resolveF(569, 'Franks', 4, [])), 1.8, 8);
    closeActual(fighterCycleRof(mayan), 3.0);
    const hussite = resolveF(1704, 'Bohemians', 4, 'f');
    closeActual(damagePerHit(hussite, arb), 18, 8);
    closeActual(expectedHit(hussite, arb), 15.3, 8);
    closeActual(fighterCycleRof(hussite), 3.45);
    expect(hussite.secondaryVolley?.count).toBe(5);
  });

  it('keeps Khmer chemistry scoped to elephant secondary bolts, including the 7+3 versus 6+2 counterexample', () => {
    const target = resolveF(492, 'Britons', 4, 'f');
    const withChem = resolveF(1122, 'Khmer', 4, 'f');
    const withoutChem = resolveF(1122, 'Khmer', 4, fullSelectionWithout(1122, 'Khmer', [47]));
    expect(target.armor['穿刺']).toBe(4);
    expect(withChem.attack['穿刺']).toBe(11);
    expect(withoutChem.attack['穿刺']).toBe(10);
    expect(withChem.secondaryVolley?.attack['穿刺']).toBe(7);
    expect(withoutChem.secondaryVolley?.attack['穿刺']).toBe(6);
    closeActual(expectedHit(withChem, target), 10, 8);
    closeActual(expectedHit(withoutChem, target), 8, 8);

    const source = CORE.unitById[1122]!;
    const cloned: Unit = {
      ...source,
      secondaryProjectile: { ...source.secondaryProjectile!, atks: source.secondaryProjectile!.atks.map(([k, v]) => [k, k === '穿刺' ? 2 : v]) },
    };
    const fixed = baseStats(cloned);
    const noChemVolley = resolveSecondaryVolley(cloned, fixed, { civ: 'Khmer', age: 4, selectedTechs: techs([623]) })!;
    const chemVolley = resolveSecondaryVolley(cloned, fixed, { civ: 'Khmer', age: 4, selectedTechs: techs([47, 623]) })!;
    expect(noChemVolley.attack['穿刺']).toBe(2);
    expect(chemVolley.attack['穿刺']).toBe(3);
  });

  it('isolates Khmer pass-through secondary-target damage to the primary bolt in both formations', () => {
    expect(khmerVolley([121], false)).toEqual([[39, 44.5, 44.5]]);
    expect(khmerVolley([121], true)).toEqual([[33, 44.5, 44.5]]);
    expect(khmerVolley([1, 120], false)).toEqual([[39], [44.5, 44.5, 50]]);
    expect(khmerVolley([1, 120], true)).toEqual([[33], [44.5, 44.5, 50]]);
    const khmer = resolveF(542, 'Khmer', 4, [47, 623]);
    const organ = resolveF(1001, 'Portuguese', 4, []);
    const bd = damageBreakdown(khmer, organ);
    expect(bd.canAttack).toBe(true);
    if (bd.canAttack) {
      closeActual(bd.primaryExpected, 11, 8);
      closeActual(bd.expected, 17, 8);
      closeActual(bd.primaryExpected * 0.5, 5.5, 8);
    }
  });

  it('keeps elevation multiplication on primary damage only in static and dynamic Arabia hill paths', () => {
    const chu73 = resolveF(73, 'Chinese', 4, 'f');
    const ram = resolveF(1258, 'Britons', 3, []);
    closeActual(damagePerHit(chu73, ram), 9, 8);
    closeActual(damagePerHitWithElevation(chu73, ram, 1.25), 3 * 1.25 + 6, 8);
    closeActual(damagePerHitWithElevation(chu73, ram, 0.75), 3 * 0.75 + 6, 8);

    const mayaStatic = buildArabiaHillStatic56(CORE, trees, 6, 4, 'full');
    const mayaRow = mayaStatic.rows.find((r) => r.civEn === 'Mayans')!;
    expect(mayaStatic.baselineDmgHigh).toBe(5);
    expect(mayaRow.dmgHigh).toBe(6);
    expect(mayaRow.htkHigh).toBe(6);

    const shuStatic = buildArabiaHillStatic56(CORE, trees, 492, 4, 'full');
    const shuRow = shuStatic.rows.find((r) => r.civEn === 'Shu')!;
    expect(shuStatic.baselineDmgHigh).toBe(7.5);
    expect(shuRow.dmgHigh).toBe(9.5);
    expect(shuRow.htkHigh).toBe(5);

    const mayaDyn = computeArabiaHill({ unitId: 6, hillPos: 'flat', techTier: 'full' }, 'Mayans', 4, CORE, trees);
    expect(mayaDyn.hasIndependentSecondary).toBe(true);
    expect(mayaDyn.hasRandomAccuracy).toBe(false);
    const mayaFlat = mayaDyn.scenarios!.find((s) => s.pos === 'flat')!;
    expect(mayaFlat.winner).toBe('a');
    expect(mayaFlat.hpLeftA).toBe(7);
    expect(mayaFlat.durationSec).toBeCloseTo(20.3, 6);
    expect(mayaFlat.dmgAB).toBe(5);

    const shuDyn = computeArabiaHill({ unitId: 492, hillPos: 'flat', techTier: 'full' }, 'Shu', 4, CORE, trees);
    expect(shuDyn.hasIndependentSecondary).toBe(true);
    expect(shuDyn.hasRandomAccuracy).toBe(true);
    expect(shuDyn.scenarios!.find((s) => s.pos === 'high')?.dmgAB).toBe(9.5);
  });


  it('threads static-modeled partition rows and mixed tech receipts without fallback warnings', () => {
    const attackerResolved = resolve(ctx, CORE.unitById, { uid: 559, civ: 'Chinese', age: 4, ageSet: true, techs: 'f' }, 559);
    const defenderResolved = resolve(ctx, CORE.unitById, { uid: 1258, civ: 'Britons', age: 3, ageSet: true, techs: [] }, 1258);
    if (isUnavail(attackerResolved) || isUnavail(defenderResolved)) throw new Error('ledger fixture unavailable');
    const entries = [
      { side: 'a' as const, badge: 'A', unit: attackerResolved.u, civ: 'Chinese', age: 4, selectedTechs: [], fighter: attackerResolved.F },
      { side: 'b' as const, badge: 'B', unit: defenderResolved.u, civ: 'Britons', age: 3, selectedTechs: [], fighter: defenderResolved.F },
    ];
    const partition = partitionDuelSpecialMechanisms(collectDuelUnmodeled(entries), { engineMode: 'analytic' });
    expect(partition.hasRecoverable).toBe(false);
    expect(partition.unmodeled).toEqual([]);
    expect(partition.staticModeled).toHaveLength(1);
    const ledger = buildStaticSecondaryRows({ entries, staticModeled: partition.staticModeled, engineMode: 'analytic' });
    expect(ledger.rows).toHaveLength(1);
    expect(ledger.rows[0]).toMatchObject({ status: 'static-modeled', statusLabel: '已计入', rowNote: '快速解析单目标口径' });
    expect(ledger.rows[0]!.contribution).toBe('主弹期望 3 点 · 副弹期望 12 点');
    expect(ledger.rows[0]!.detail).toContain('每轮最多依次发射 4 支副箭');
    expect(ledger.rows[0]!.detail).toContain('已计入每轮期望 15 点，周期 3.287 秒');
    expect(ledger.rows[0]!.detail).toContain('不记录逐发命中和实际贡献');
    expect(ledger.chipsA[0]?.tone).toBe('neutral');
    expect(ledger.chipsA[0]?.label).toContain('主 3 / 副 12');

    const mayaInput = { civ: 'Mayans', age: '4', techs: ['485'], rows: [{ uid: '6', qty: '121' }] };
    const mayaView = resolveMixedSide(ctx, CORE, mayaInput, 'a');
    const mayaOpt = mayaView.techs.find((o) => o.t.id === 485)!;
    const draftReceiptCtx = { phase: 'stale' as const, predictedOverCap: true, outcome: null };
    const mayaDraftReceipt = buildMixedTechOptionReceipt({ ctx, side: 'a', opt: mayaOpt, input: mayaInput, sideView: mayaView, receiptCtx: draftReceiptCtx });
    expect(mayaDraftReceipt.pills).toEqual([{ text: 'A1 快速解析将计入', tone: 'neutral' }]);
    expect(mayaDraftReceipt.segments).toMatchObject([{ kind: 'effect', rowCodes: ['A1'], text: '额外独立副弹丸' }]);
    expect(buildMixedRowTechReceipts({ ctx, side: 'a', rowIndex: 0, input: mayaInput, sideView: mayaView, receiptCtx: draftReceiptCtx })).toEqual([
      expect.objectContaining({ techId: 485, effectText: '额外独立副弹丸', pill: { text: '快速解析将计入', tone: 'neutral' } }),
    ]);

    const resultReceiptCtx = {
      phase: 'result' as const,
      predictedOverCap: true,
      outcome: { engineKind: 'analytic-fallback' as const },
    } as Parameters<typeof buildMixedTechOptionReceipt>[0]['receiptCtx'];
    const mayaResultReceipt = buildMixedTechOptionReceipt({ ctx, side: 'a', opt: mayaOpt, input: mayaInput, sideView: mayaView, receiptCtx: resultReceiptCtx });
    expect(mayaResultReceipt.pills).toEqual([{ text: 'A1 快速解析已计入', tone: 'neutral' }]);
    expect(buildMixedRowTechReceipts({ ctx, side: 'a', rowIndex: 0, input: mayaInput, sideView: mayaView, receiptCtx: resultReceiptCtx })).toEqual([
      expect.objectContaining({ techId: 485, effectText: '额外独立副弹丸', pill: { text: '快速解析已计入', tone: 'neutral' } }),
    ]);

    const khmerInput = { civ: 'Khmer', age: '4', techs: ['623'], rows: [{ uid: '542', qty: '121' }] };
    const khmerView = resolveMixedSide(ctx, CORE, khmerInput, 'a');
    const khmerOpt = khmerView.techs.find((o) => o.t.id === 623)!;
    const khmerReceipt = buildMixedTechOptionReceipt({ ctx, side: 'a', opt: khmerOpt, input: khmerInput, sideView: khmerView, receiptCtx: draftReceiptCtx });
    expect(khmerReceipt.pills).toEqual([
      { text: 'A1 快速解析将计入', tone: 'neutral' },
      { text: 'A1 仅 2D 实算', tone: 'neutral' },
    ]);
    expect(khmerReceipt.segments).toMatchObject([
      { kind: 'effect', rowCodes: ['A1'], text: '单目标副弹伤害' },
      { kind: 'effect', modePrefix: '仅 2D', rowCodes: ['A1'], text: '副弹穿透后排' },
    ]);
    expect(buildMixedTechOptionReceipt({ ctx, side: 'a', opt: khmerOpt, input: khmerInput, sideView: khmerView, receiptCtx: resultReceiptCtx }).pills).toEqual([
      { text: 'A1 快速解析已计入', tone: 'neutral' },
      { text: 'A1 仅 2D 实算', tone: 'neutral' },
    ]);
  });

  it('exposes independent secondary damage rows without applying attacker primary accuracy to them', () => {
    const attacker = resolveF(492, 'Shu', 4, [1069, 437]);
    const defender = resolveF(1258, 'Britons', 3, []);
    const rows = secondaryDamageByClass(attacker, defender);
    expect(rows).toHaveLength(2);
    expect(rows.reduce((sum, row) => sum + row.damage, 0)).toBe(3);
    expect(rows.find((row) => row.category === '近战')?.damage).toBe(3);
    expect(attacker.acc).toBe(1);
    expect(attacker.secondaryVolley?.acc).toBeCloseTo(0.33, 8);
    expect(attacker.secondaryVolley?.hasIndependentAcc).toBe(true);
  });
});
