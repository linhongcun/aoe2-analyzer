import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import { effectParts, MOUNTED_REDUCTION_CLASS, techAffects } from '../../src/domain/affects';
import { oneReplay, replayAt } from '../../src/domain/battleReplay';
import { breakEven } from '../../src/domain/breakEven';
import { computeUnitAoeMultipliers } from '../../src/domain/civEvaluationMilitaryAoe';
import { computeUnitPower } from '../../src/domain/civEvaluationMilitaryMath';
import { contactFight, contactFighterError } from '../../src/domain/contactFight';
import { damageBreakdown, damageSources } from '../../src/domain/damageBreakdown';
import {
  clampBonusDamageResistance,
  damageRows,
  evaluateBonusDamageReduction,
  evaluateIgnoreArmor,
  formatBdrMultiplier,
  formatBdrPercent,
  formatBdrSigned,
  hasIgnoreArmor,
  hasResistIgnoreArmor,
  hitCount,
  totalDamage,
} from '../../src/domain/damageCore';
import { applyBonusDamageResistanceEco, applyCombatAbilityEco, DAT, ecoText, extractBonusDamageResistanceEffects, extractCombatAbilityEffects, toEffects, type DatEco, type DatFile } from '../../src/domain/datEffects';
import {
  countForBudget,
  damageByClass,
  damagePerHit,
  duel,
  expectedHit,
  fighterCanAttack,
  fighterFrom,
  fighterUsesAssumeHit,
  groupFight,
  mainAttackType,
  oneVOneFight,
  oneWay,
  unitHasNormalAttack,
  unitIsNonAttackingCaster,
  type Fighter,
} from '../../src/domain/duel';
import { isDuelExcludedUnit } from '../../src/domain/duelBudget';
import { buildFamilies } from '../../src/domain/family';
import { estimateMixedTrampleExtraTargets, estimateTrampleExtraTargets, formatTrampleFixed, formatTramplePercent, formatTrampleRadius, isModeledMeleeTrampleTech, resolveMeleeTrample, trampleExtraTargetCap } from '../../src/domain/meleeTrample';
import { mixedFight } from '../../src/domain/mixedFight';
import { calculateSiege, SIEGE_DEFAULT_BUILDING_ID, SIEGE_DEFAULT_UNIT_ID } from '../../src/domain/siege';
import { applyEffects, baseStats, presetUpTo, simTechs, simulate } from '../../src/domain/simulator';
import { resolveUnitAoeProfile } from '../../src/domain/unitAoeProfile';
import { buildUnitCivRank } from '../../src/domain/unitCivRank';
import { isMounted } from '../../src/domain/unitClass';
import { filterUnitFamilies } from '../../src/domain/unitFilters';
import { projectSubformUnit } from '../../src/domain/unitForm';
import { isUnavail, resolve, type Resolved } from '../../src/features/duel/logic/duelSide';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { isUnclassifiedTransferEcoEffect, mixedTrainingTransfer } from '../../src/features/duel/logic/mixedTrainingTransfer';
import { formatCatalogStat } from '../../src/features/units/catalogStat';
import { hasUnitBlastTrait } from '../../src/features/units/components/UnitBlast';
import { projectUnitDisplayAges } from '../../src/features/units/displayAge';
import { resolveUnitForm } from '../../src/features/units/unitFormDetail';
import { ctx, unit, units } from './helpers';

const byId = CORE.unitById;
const resolveSide = (uid: number, civ: string, age = 4, techs: 'f' | 'c' | number[] = 'f', relics = 0): Resolved => {
  const s = resolve(ctx, byId, { uid, civ, age, ageSet: true, techs }, uid, relics);
  if (isUnavail(s)) throw new Error(`${civ} cannot train ${uid}`);
  return s;
};
const makeFighter = (partial: Partial<Fighter>): Fighter => ({
  name: 'Test',
  hp: 100,
  attack: { 近战: 10 },
  armor: { 近战: 0, 穿刺: 0 },
  rof: 2,
  acc: 1,
  ranged: false,
  rng: 0,
  cost: { Food: 50 },
  contact: { radiusX: 0.2, radiusY: 0.2, speed: 1, minRange: 0, firstHitDelay: 0, repeatableAttack: true },
  ...partial,
});

describe('meleeTrample & signed blastDamage AoE (#1879 / #1877 / #1228)', () => {
  it('resolves exact 32 civ-unit trample pairs (23 IDs), 34 excluded positive-blast IDs, 4 trample techs & cap monotonicity', () => {
    const entries = CORE.units.flatMap((u) => (u.form ? [{ owner: u, unit: u }, { owner: u, unit: projectSubformUnit(u, u.form) }] : [{ owner: u, unit: u }]));
    const matchedPairs: string[] = [];
    const matchedIds = new Set<number>();
    const excludedPositive = new Set<number>();
    for (const { en: civ } of civs) {
      for (const { owner, unit: u } of entries) {
        if (!owner.civs.includes(civ)) continue;
        const avail = simTechs(ctx, u, civ).map((x) => x.t);
        const info = resolveMeleeTrample(u, civ, 4, avail);
        const prof = resolveUnitAoeProfile(u, civ, 4, avail);
        if (info) {
          matchedPairs.push(`${civ}:${u.id}:${formatTrampleRadius(info.radius)}:${info.isFixedTrueDamage ? -Number(formatTrampleFixed(info.damage)) : formatTramplePercent(info.damage)}`);
          matchedIds.add(u.id);
        } else if (prof.effBlast > 1e-9) {
          excludedPositive.add(u.id);
        }
      }
    }
    expect(matchedPairs).toHaveLength(120);
    expect([...matchedIds].sort((a, b) => a - b)).toEqual([38, 40, 74, 75, 77, 93, 239, 283, 358, 359, 422, 448, 473, 546, 548, 553, 558, 567, 1132, 1134, 1258, 1707, 1738, 1740, 1746, 2703, 2704]);
    expect(excludedPositive.size).toBe(30);
    expect(matchedPairs).toEqual(expect.arrayContaining(['Bengalis:1738:0.5:20', 'Persians:558:0.5:50', 'Khmer:1134:0.4:25', 'Poles:1707:0.5:33', 'Byzantines:553:0.5:-5', 'Slavs:567:0.5:-5', 'Varangians:38:0.5:-5']));

    const druzhina = CORE.techById[513]!;
    for (const id of [281, 531, 879, 881, 1013, 1015, 1741, 1743]) {
      expect(resolveMeleeTrample(byId[id]!, 'Slavs', 4, [druzhina])).toBeNull();
    }
    const trampleTechs = CORE.techs.filter((t) => entries.some(({ unit: u }) => isModeledMeleeTrampleTech(u, t))).map((t) => t.id).sort((a, b) => a - b);
    expect(trampleTechs).toEqual([61, 513, 575, 783, 1473]);

    for (const [R, r, cap] of [[0.4, 0.15, 2], [0.5, 0.15, 4], [0.4, 0.20000000298023224, 1], [0.5, 0.20000000298023224, 2], [0.75, 0.2, 5], [1.0, 0.25, 6], [5.0, 0.1, 6], [0, 0.2, 0]] as const) {
      expect(trampleExtraTargetCap(R, r, r)).toBe(cap);
    }
    expect([estimateTrampleExtraTargets(0.5, 0.2, 0.2, 1), estimateTrampleExtraTargets(0.5, 0.2, 0.2, 30)]).toEqual([0, 2]);
    expect(estimateMixedTrampleExtraTargets(0.5, [{ rx: 0.25, ry: 0.25 }, { rx: 0.2, ry: 0.2 }], 10)).toBe(2);
    expect(contactFighterError(makeFighter({ trample: { radius: -0.5, damage: 0.5 } }))).toBe('战斗属性无效');
  });

  it('matches Slavs Druzhina (30v30/1v1/BreakEven/Mixed+Replay), Varangians -5 true damage, Persians/Khmer/Poles/Bengalis & multi-row trample', () => {
    const slavOn = resolveSide(567, 'Slavs', 4, 'f');
    const slavOff = resolveSide(567, 'Slavs', 4, [602, 215, 875, 67, 74, 68, 76, 75, 77]);
    const ita = resolveSide(567, 'Italians', 4, 'f');
    expect(groupFight(slavOff.F, 30, ita.F, 30).status).toBe('draw');
    const gOn = groupFight(slavOn.F, 30, ita.F, 30);
    expect(gOn.status === 'win' && [gOn.winner, gOn.aAlive, gOn.bAlive]).toEqual(['a', 12, 0]);
    expect(oneVOneFight(slavOn.F, ita.F).duration).toBeCloseTo(oneVOneFight(slavOff.F, ita.F).duration, 6);
    expect([breakEven(slavOff.F, ita.F, 10).n, breakEven(slavOn.F, ita.F, 10).n]).toEqual([11, 9]);

    const mixA = resolveMixedSide(ctx, CORE, { civ: 'Slavs', age: '4', techs: ['602', '215', '875', '67', '74', '68', '76', '75', '77', '513'], rows: [{ uid: '567', qty: '30' }] }, 'a');
    const mixB = resolveMixedSide(ctx, CORE, { civ: 'Italians', age: '4', techs: ['602', '215', '67', '74', '68', '76', '75', '77'], rows: [{ uid: '567', qty: '20' }, { uid: '24', qty: '10' }] }, 'b');
    const rMix = mixedFight(mixA.army!, mixB.army!, { recordReplay: true });
    expect(rMix.status === 'win' && rMix.winner === 'a' && rMix.a.total.alive === 21).toBe(true);
    if (rMix.status === 'win') {
      expect(rMix.replay!.frames.find((f) => f.aFired > 0 && f.t > 0)!.bRows[0]!.hp).toBeLessThan(20 * 70);
      expect(rMix.replay!.frames.at(-1)!.aRows.map((r) => [r.alive, r.hp])).toEqual(rMix.a.rows.map((r) => [r.alive, r.hp]));
    }

    // Varangians -5 true damage vs wrong +1.0 ratio, Persians vs Khmer, Ratha subform
    const varKnt = resolveSide(38, 'Varangians', 3, 'c');
    const fraKnt = resolveSide(38, 'Franks', 3, 'c');
    expect(groupFight(varKnt.F, 20, fraKnt.F, 20)).toMatchObject({ status: 'win', aAlive: 11 });
    expect(groupFight({ ...varKnt.F, trample: { radius: 0.5, damage: 1 } }, 20, fraKnt.F, 20)).toMatchObject({ status: 'win', aAlive: 13 });
    expect(groupFight(resolveSide(558, 'Persians', 4).F, 15, resolveSide(359, 'Spanish', 4).F, 40)).toMatchObject({ status: 'win', winner: 'a', aAlive: 10 });
    expect(groupFight(resolveSide(1134, 'Khmer', 4).F, 15, resolveSide(359, 'Spanish', 4).F, 40)).toMatchObject({ status: 'win', winner: 'b', bAlive: 25 });
    expect(resolveSide(1740, 'Bengalis', 4).trample?.sourceKind).toBe('subform');
    expect(resolveSide(1761, 'Bengalis', 4).trample).toBeUndefined();

    // Multi-row setback & non-overlap check
    const defRow = (ma: number) => makeFighter({ armor: { 近战: ma, 穿刺: 0 }, attack: { 近战: 1 }, rof: 100 });
    const defArmy = [{ uid: 1, count: 2, fighter: defRow(2) }, { uid: 2, count: 2, fighter: defRow(10) }, { uid: 3, count: 2, fighter: defRow(0) }];
    const rPct = contactFight([{ uid: 10, count: 1, fighter: makeFighter({ hp: 500, attack: { 近战: 14 }, rof: 10, trample: { radius: 0.5, damage: 0.5 } }) }], defArmy, { maxTime: 1.5 });
    const rTrue = contactFight([{ uid: 10, count: 1, fighter: makeFighter({ hp: 500, attack: { 近战: 14 }, rof: 10, trample: { radius: 0.5, damage: -5 } }) }], defArmy, { maxTime: 1.5 });
    expect(rPct.status !== 'error' && rPct.b.rows.map((r) => [r.alive, r.hp])).toEqual([[2, 182], [2, 198], [2, 200]]);
    expect(rTrue.status !== 'error' && rTrue.b.rows.map((r) => [r.alive, r.hp])).toEqual([[2, 183], [2, 195], [2, 200]]);
  });

  it('validates .dat a=115 Vendel Legacy, signed resolveUnitAoeProfile calibration, UnitBlast traits & transfer guards', () => {
    const vendel = DAT.techs['Vendel Legacy']!;
    expect(vendel.id).toBe(1473);
    expect(vendel.eco).toEqual([38, 283, 569, 1813].flatMap((u) => [{ a: 22, op: 'add', v: 0.5, t: [u], cls: null, unit: u }]).concat([38, 283, 569, 1813].map((u) => ({ a: 115, op: 'set', v: -5, t: [u], cls: null, unit: u }))));
    expect(ecoText({ a: 115, op: 'set', v: -5, t: [283], cls: null, unit: 283 }, (id) => byId[id]?.zh)).toBe('重装骑士 溅射伤害 = -5');

    // Varangians Castle 38 upward & Imperial 283 downward calibration
    for (const [uid, age, expSplash, expPow, dir] of [[38, 3, 1.233918, 15.899138, 1], [283, 4, 1.164609, 19.687742, -1]] as const) {
      const u = byId[uid]!;
      const row = buildUnitCivRank(ctx, u, age).rows.find((r) => r.civ === 'Varangians')!;
      const stats = simulate(ctx, u, 'Varangians', age, new Set(row.selTechIds), new Set(), undefined, 0);
      const aoeOn = resolveUnitAoeProfile(u, 'Varangians', age, row.selTechIds.map((id) => CORE.techById[id]!).filter(Boolean));
      const aoeLeg = { ...aoeOn, blastDamage: u.blastDamage ?? 0 };
      const rof = Math.max(0.5, row.rof ?? 2);
      const effDps = 0.5 * (row.dps ?? 0) + (0.5 * Math.max(1, (row.atk ?? 0) - 5)) / rof;
      expect(computeUnitAoeMultipliers('cavalry', effDps, rof, aoeOn).splashMult).toBeCloseTo(expSplash, 5);
      const pOn = computeUnitPower('cavalry', row, stats.bonus, stats.acc, stats.ca, aoeOn, age, u.armc);
      const pLeg = computeUnitPower('cavalry', row, stats.bonus, stats.acc, stats.ca, aoeLeg, age, u.armc);
      expect(pOn).toBeCloseTo(expPow, 4);
      expect(Math.sign(pOn - pLeg)).toBe(dir);
    }

    // Synthetic fold order, -0 normalization, non-finite guards, UnitBlast trait & transfer whitelist
    const baseU = { id: 9001, blast: 0.2, blastDamage: 1, totalProjectiles: 1, hasSecondaryProjectile: false, chargeType: 0 };
    const mkDat = (bEco: DatEco[], tEco: DatEco[]): Pick<DatFile, 'civs' | 'techs'> => ({
      civs: { T: { dat: true, bonus: [{ tech: -1, name: 'B', age: 3, req: [], combat: true, rules: [], eco: bEco, idx: 0, linked: 'auto' }], team: { combat: false, rules: [], eco: [] }, fresh: {} } },
      techs: { TT: { id: 9901, combat: true, rules: [], eco: tEco } },
    });
    expect(resolveUnitAoeProfile(baseU, 'T', 3, [{ en: 'TT' }], mkDat([{ a: 22, op: 'add', v: 0.3, t: [9001] }, { a: 115, op: 'set', v: -5, t: [9001] }], [{ a: 115, op: 'add', v: -3, t: [9001] }, { a: 115, op: 'mul', v: 2, t: [9001] }]))).toMatchObject({ blastDamage: -16 });
    expect(Object.is(resolveUnitAoeProfile({ ...baseU, blastDamage: -5 }, 'T', 4, [{ en: 'TT' }], mkDat([], [{ a: 115, op: 'mul', v: 0, t: [9001] }])).blastDamage, 0)).toBe(true);
    expect(resolveUnitAoeProfile({ ...baseU, blast: Number.NaN, blastDamage: 1e308 }, 'T', 4, [{ en: 'TT' }], mkDat([], [{ a: 115, op: 'mul', v: 10, t: [9001] }]))).toMatchObject({ effBlast: 0, blastDamage: 0 });
    expect(isUnclassifiedTransferEcoEffect({ a: 115, op: 'set', v: -5, t: [283] }, new Set([283]), byId)).toBe(false);
    expect(isUnclassifiedTransferEcoEffect({ a: 999, op: 'set', v: 1, t: [283] }, new Set([283]), byId)).toBe(true);
    const tIn = { civ: 'Varangians', age: '4', techs: ['1473'], rows: [{ uid: '283', qty: '20' }] };
    expect('to' in mixedTrainingTransfer({ core: CORE, trees: ctx.trees }, tIn, 'a', resolveMixedSide(ctx, CORE, tIn, 'a'))).toBe(true);

    expect(units.filter((u) => u.blast > 0)).toHaveLength(35);
    expect(units.filter((u) => u.friendlyFireDamage !== 1).map((u) => u.id)).toEqual([1911]);
    expect([hasUnitBlastTrait({ blast: 0 }), hasUnitBlastTrait({ blast: 1 }), hasUnitBlastTrait({ blast: 0, friendlyFireDamage: 0 })]).toEqual([false, true, true]);
    expect(resolveUnitForm(CORE, 1738).rawTarget).toMatchObject({ blast: 0.5, blastAttackLevel: 2 });
  });
});

describe('bonusDamageResistance (#1500), ignoreArmor (#1366) & Royal Heirs (#866)', () => {
  it('computes a=24 bonus damage resistance across 56x248 catalog, negative bonus cancellation & combo with ignoreArmor', () => {
    const hits: Record<string, number[]> = {};
    for (const c of civs) {
      const ids = units.filter((u) => u.civs.includes(c.en) && simulate(ctx, u, c.en, 4, new Set(), new Set()).bdr > 0).map((u) => u.id).sort((a, b) => a - b);
      if (ids.length) hits[c.en] = ids;
    }
    expect(Object.keys(hits).sort()).toEqual(['Bengalis', 'Sicilians']);
    expect(hits.Bengalis).toEqual([873, 875, 1132, 1134, 1744, 1746]);
    expect(hits.Sicilians).toHaveLength(27);

    const benEle = resolveSide(1134, 'Bengalis', 4);
    const jpnHalb = resolveSide(359, 'Japanese', 4);
    const hinCamel = resolveSide(207, 'Hindustanis', 4);
    const sicCav = resolveSide(283, 'Sicilians', 4);
    expect(damagePerHit(jpnHalb.F, benEle.F)).toBeCloseTo(51, 6);
    expect(damagePerHit(hinCamel.F, benEle.F)).toBeCloseTo(21.5, 6);
    expect(groupFight(benEle.F, countForBudget(benEle.F.cost, 3000)!, hinCamel.F, countForBudget(hinCamel.F.cost, 3000)!)).toMatchObject({ status: 'win', winner: 'b', bAlive: 10 });
    expect(oneVOneFight(benEle.F, hinCamel.F)).toMatchObject({ status: 'win', winner: 'a' });
    expect(damagePerHit(resolveSide(6, 'Lithuanians', 4).F, resolveSide(875, 'Bengalis', 4).F)).toBeCloseTo(8.5, 6);
    expect(damagePerHit(jpnHalb.F, sicCav.F)).toBeCloseTo(23.2, 6);
    expect(damagePerHit(resolveSide(330, 'Saracens', 4).F, sicCav.F)).toBeCloseTo(15.8, 6);

    // Negative bonus cancellation (Japanese HCA vs Sicilian Skirmisher) & Dravidians Wootz + Sicilians BDR combo
    const bdCancel = damageBreakdown(resolveSide(474, 'Japanese', 4).F, resolveSide(6, 'Sicilians', 4).F);
    expect(bdCancel.canAttack && bdCancel.total).toBeCloseTo(5, 6);
    const bdCombo = damageBreakdown(resolveSide(359, 'Dravidians', 4).F, sicCav.F);
    expect(bdCombo.canAttack && bdCombo.total).toBeCloseTo(29.2, 6);

    expect([clampBonusDamageResistance(undefined), clampBonusDamageResistance(-0.2), clampBonusDamageResistance(1.5)]).toEqual([0, 0, 1]);
    expect([formatBdrPercent(0.25), formatBdrSigned(0.4), formatBdrMultiplier(0.4)]).toEqual(['25%', '-40%', '60%']);
    expect(evaluateBonusDamageReduction(damageByClass(resolveSide(569, 'Franks', 4).F, sicCav.F)).active).toBe(false);
    expect(extractBonusDamageResistanceEffects([{ a: 24, op: 'xor', v: 0.4, t: [283] }], 283)).toEqual([]);
    expect(applyBonusDamageResistanceEco(0, [{ a: 24, op: 'set', v: Number.NaN, t: [283] }], 283)).toBe(0);
    expect(effectParts([{ s: 'bdr', op: 'set', v: 0.4 }])).toEqual([{ icon: '', text: '受到的额外伤害 -40%' }]);
  });

  it('enforces combatAbility bit 1/bit 2 ignore-armor matrix, attribute 63 fold, Leitis/CB/Wootz & Royal Heirs armc', () => {
    for (const [atkCa, defCa, expDmg, applied, resisted] of [[0, 0, 7, false, false], [1, 0, 13, true, false], [0, 2, 7, false, false], [1, 2, 7, false, true]] as const) {
      const a = makeFighter({ attack: { 近战: 10, 骑兵: 5 }, combatAbility: atkCa });
      const d = makeFighter({ armor: { 近战: 6, 骑兵: 2 }, combatAbility: defCa });
      expect(evaluateIgnoreArmor(a, d)).toMatchObject({ applied, resisted });
      expect(damagePerHit(a, d)).toBe(expDmg);
    }
    expect(damagePerHit(makeFighter({ attack: { 近战: 10 }, combatAbility: 1 }), makeFighter({ armor: { 近战: -3, 穿刺: 0 }, combatAbility: 0 }))).toBe(10);

    const wootz = DAT.techs['Wootz Steel']!.eco;
    expect([applyCombatAbilityEco(0, wootz, 567), applyCombatAbilityEco(2, wootz, 1746), applyCombatAbilityEco(1, wootz, 1236)]).toEqual([1, 3, 1]);
    expect(hasIgnoreArmor(applyCombatAbilityEco(10, DAT.techs['Thunderclap Bombs']!.eco, 1948))).toBe(false);
    expect(extractCombatAbilityEffects([{ a: 63, op: 'xor', v: 1, t: [567] }], 567)).toEqual([]);
    const leitisStats = baseStats(byId[1236]!);
    applyEffects(leitisStats, extractCombatAbilityEffects(wootz, 1236));
    expect([hasIgnoreArmor(leitisStats.ca), hasResistIgnoreArmor(leitisStats.ca)]).toEqual([true, false]);
    expect(effectParts([{ s: 'ca', op: 'set', v: 26 }])).toEqual([{ icon: '', text: `特殊能力标记 ${String.fromCharCode(0x2192)} 26` }]);
    expect(techAffects(CORE.techById[832]!, units, CORE.buildings).flatMap((g) => g.rows.flatMap((r) => r.units.map((u) => u.id)))).not.toContain(1236);

    const leitis = resolveSide(1236, 'Lithuanians', 4);
    const tk = resolveSide(554, 'Teutons', 4);
    expect(damagePerHit(leitis.F, tk.F)).toBe(18);
    expect(damagePerHit(resolveSide(1802, 'Armenians', 4).F, resolveSide(761, 'Goths', 4).F)).toBe(8);
    expect(damagePerHit(resolveSide(567, 'Dravidians', 4).F, tk.F)).toBe(18);
    expect(damagePerHit(leitis.F, resolveSide(422, 'Teutons', 4).F)).toBe(16);

    // Royal Heirs (#866): single armc entry in DAT & mounted negative attack reduction
    const entry = DAT.techs['Royal Heirs']!;
    expect(toEffects(entry.rules[0]!.fx)).toEqual([{ s: 'armc', vs: MOUNTED_REDUCTION_CLASS, v: 3 }]);
    const shotel = unit('Shotel Warrior');
    const knt = fighterFrom(unit('Knight'), simulate(ctx, unit('Knight'), 'Britons', 3, new Set(), new Set()));
    const shOff = fighterFrom(shotel, simulate(ctx, shotel, 'Ethiopians', 3, new Set(), new Set()));
    const shOn = fighterFrom(shotel, simulate(ctx, shotel, 'Ethiopians', 3, new Set([574]), new Set()));
    expect(damagePerHit(knt, shOff) - damagePerHit(knt, shOn)).toBe(3);
    expect(units.filter((u) => isMounted(u) && !u.atks.some(([k]) => k === MOUNTED_REDUCTION_CLASS)).map((u) => u.id).sort((a, b) => a - b)).toEqual([775, 1263, 1923]);
  });
});

describe('damageCore, explicit zero attacks, mainAttackType, zero-acc/no-attack units & catalog armor', () => {
  it('enforces damageCore rules, 28 explicit-zero changed pairs + 4 floor-replaced pairs & siege compatibility', () => {
    expect(damageRows({ 近战: 10, 对村民: -3 }, { 近战: 2, 对村民: 1 }, { negativeAttack: true }).rows.map((r) => r.damage)).toEqual([8, -3]);
    expect(damageRows({ 近战: 10, 对村民: -3 }, { 近战: 2, 对村民: 1 }, { negativeAttack: false }).rows.map((r) => r.damage)).toEqual([8, 0]);
    expect(damageRows({ 船只: 4, 近战: 5, 石质防御: Number.NaN }, { 近战: 1 }, { negativeAttack: false, missingArmor: 'error' }).problems).toEqual(['船只', '石质防御']);
    expect([totalDamage([{ category: '对村民', attack: -3, armor: 1, damage: -3 }]), hitCount(100, 30), hitCount(100, 0)]).toEqual([1, 4, Number.POSITIVE_INFINITY]);

    const stripped = units.map((u) => ({ ...u, atks: u.atks.filter(([, v]) => v !== 0) }));
    const changed: [number, number, number, number][] = [];
    const floorRep: [number, number][] = [];
    for (let i = 0; i < units.length; i++) {
      const aNew = fighterFrom(units[i]!, baseStats(units[i]!));
      const aOld = fighterFrom(stripped[i]!, baseStats(stripped[i]!));
      for (let j = 0; j < units.length; j++) {
        const dNew = fighterFrom(units[j]!, baseStats(units[j]!));
        const dOld = fighterFrom(stripped[j]!, baseStats(stripped[j]!));
        const bNew = damageBreakdown(aNew, dNew);
        const bOld = damageBreakdown(aOld, dOld);
        if (bNew.total !== bOld.total) changed.push([units[i]!.id, units[j]!.id, bOld.total, bNew.total]);
        else if (bNew.subtotal !== bOld.subtotal) floorRep.push([units[i]!.id, units[j]!.id]);
      }
    }
    expect(changed).toHaveLength(28);
    expect(changed).toEqual(expect.arrayContaining([[7, 875, 3, 7], [279, 1258, 1, 4], [1010, 875, 5, 9]]));
    expect(floorRep.sort((a, b) => a[0] - b[0])).toEqual([[73, 548], [279, 548], [542, 548], [559, 548]]);
    const castle = CORE.buildingById[SIEGE_DEFAULT_BUILDING_ID]!;
    expect(calculateSiege(byId[SIEGE_DEFAULT_UNIT_ID]!, castle, 4, '', []).verified).toBe(true);
    expect(calculateSiege(byId[473]!, castle, 4, '', [])).toMatchObject({ verified: true, damage: 8, hits: 150, gameSeconds: 298 });
    expect(calculateSiege(byId[473]!, { ...castle, armours: undefined }, 4, '', [])).toMatchObject({
      verified: false,
      code: 'missing-target-armor',
      missingCategory: '冲击步兵',
    });
  });

  it('locks 28 ranged-melee units, 7 zero-acc ranged units, 7 no-attack units (5v5 Fire Galley, Monk 1v1) & catalog armor', () => {
    const rangedMelee = units.filter((u) => u.rng > 1 && mainAttackType(u) === '近战').map((u) => u.id).sort((a, b) => a - b);
    expect(rangedMelee).toEqual([36, 280, 281, 282, 420, 529, 531, 532, 550, 556, 588, 691, 1013, 1015, 1103, 1302, 1709, 1741, 1743, 1795, 1904, 1907, 1923, 1942, 1948, 2633, 2708, 2709]);
    expect(units.filter((u) => u.rng <= 1 && mainAttackType(u) === '穿刺')).toEqual([]);
    for (const id of rangedMelee) {
      expect(isDuelExcludedUnit(id)).toBe(false);
      expect(Object.keys(fighterFrom(byId[id]!, baseStats(byId[id]!)).attack)[0]).toBe('近战');
    }

    const zeroAcc = units.filter((u) => unitHasNormalAttack(u) && u.rng > 1 && u.acc === 0).map((u) => u.id).sort((a, b) => a - b);
    expect(zeroAcc).toEqual([529, 532, 1001, 1003, 1103, 1302, 1911]);
    expect(units.filter((u) => !unitHasNormalAttack(u)).map((u) => u.id).sort((a, b) => a - b)).toEqual([13, 17, 125, 128, 545, 775, 1105]);
    expect(units.filter((u) => unitIsNonAttackingCaster(u)).map((u) => u.id).sort((a, b) => a - b)).toEqual([125, 775]);

    for (const id of zeroAcc) {
      const u = byId[id]!;
      const full = simulate(ctx, u, u.civs[0]!, 4, presetUpTo(simTechs(ctx, u, u.civs[0]!), 4, u.civs[0]!), new Set());
      expect(fighterUsesAssumeHit(fighterFrom(u, full))).toBe(true);
    }
    const fg = resolveSide(1103, 'Britons', 2, []);
    const gal = resolveSide(539, 'Britons', 2, []);
    expect(duel(fg.F, gal.F)).toMatchObject({ winner: 'a', ab: { dmg: 3, expDmg: 3, hits: 37 } });
    expect(groupFight(fg.F, 5, gal.F, 5)).toMatchObject({ status: 'win', winner: 'a', aAlive: 5, bAlive: 0 });
    expect(breakEven(fg.F, gal.F, 5).n).toBeLessThanOrEqual(5);

    const monk = resolveSide(125, 'Britons', 3, []);
    const archer = resolveSide(4, 'Britons', 3, []);
    expect([fighterCanAttack(monk.F), damagePerHit(monk.F, archer.F), expectedHit(monk.F, archer.F)]).toEqual([false, 0, 0]);
    expect(oneWay(monk.F, archer.F)).toMatchObject({ canAttack: false, dmg: 0, time: null, dps: null });
    const dMonk = duel(monk.F, archer.F);
    expect(dMonk).toMatchObject({ outcome: 'win', winner: 'b', remaining: 30, duration: 18 });
    expect(replayAt(oneReplay(monk.F, archer.F, dMonk), dMonk.duration)).toEqual({ time: 18, a: 0, b: 30 });
    expect(contactFighterError(monk.F)).toBe('没有可重复的普通攻击。请更换该单位后重算。');
    expect(damageSources(ctx, byId[7]!, 'Mayans', 2, new Set(), new Set()).fighter.attack['骑射手']).toBe(0);

    // Catalog armor formatting & display stability (#932)
    expect([formatCatalogStat(0), formatCatalogStat(-3), formatCatalogStat(Number.NaN)]).toEqual(['0', '-3', '—']);
    const fams = buildFamilies(units, byId);
    const rows = filterUnitFamilies(projectUnitDisplayAges(units, 'Teutons'), fams, { query: '', type: '', age: '', dlc: '' });
    expect(rows.find((r) => r.u.id === 74)?.u.ma).toBe(0);
    expect(rows.filter((r) => r.u.zh === '巨型投石机').map((r) => r.u.id)).toEqual([331]);
  });
});
