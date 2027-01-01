/**
 * Consolidated land & naval 1v1 evaluation calibration, military math (ignore-armor, AoE/volleys, BDR,
 * no-gold scaling, coverage, missing-tech dedup), economy counterfactuals, defense bdr/regen, radar geometry,
 * and 6-land + 3-naval slice invariants.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { effectParts } from '../../src/domain/affects';
import { trainingUnitAge, treeBlocks } from '../../src/domain/availabilityAge';
import { buildBuildingCivRank } from '../../src/domain/buildingCivRank';
import { buildingSimTechs, simulateBuilding } from '../../src/domain/buildingSim';
import { auditMilitaryUnitPool, topLandAxes } from '../../src/domain/civEvaluation';
import { effectiveDefenseHp, evaluateDefenseAxis } from '../../src/domain/civEvaluationDefense';
import { evaluateEconomyAxis, GENERIC_GATHER_NO_GOLD_7, isGsEcoRow, MINING_GATHER_TECH_IDS } from '../../src/domain/civEvaluationEco';
import { buildLandRubric, buildSliceSummary, formatEvalDelta } from '../../src/domain/civEvaluationMeta';
import { ALL_MIL_BRANCHES, bdrExposureShare, computeEffectiveMissing, computeUnitPower, resolveUnitAoeProfile } from '../../src/domain/civEvaluationMilitary';
import {
  computeNoneCoverage, computeNoneUnitPower, computeUnitAoeMultipliers,
  isNonFieldCombatTech, isStatModeledMissingTech, scoreMilitaryNoneBranch, tierFactor,
} from '../../src/domain/civEvaluationMilitaryMath';
import { bonusTargetMinAge, isBonusActiveAtAge, isBonusTargetAvailableAtAge, isEarlyMilitaryBonusActiveAtAge, type CivBranchEval } from '../../src/domain/civEvaluationMilitaryEvidence';
import { matchingLandAxisBonusRules } from '../../src/domain/civEvaluationPool';
import { buildNonTradeGoldProfile } from '../../src/domain/civEvaluationNonTradeGold';
import {
  ALL_LAND_SLICES, landSliceKey,
  type CivEvalContext, type CivEvaluationData, type EconomyAxisEvidence, type EvalAge, type LandEvalSliceKey, type MilAxisKey,
} from '../../src/domain/civEvaluationTypes';
import { hasIgnoreArmor } from '../../src/domain/damageCore';
import { marketHasGuilds } from '../../src/domain/market';
import { computeDominance, computeRangeBreakers, getCeilingsPool, projectDominanceView } from '../../src/domain/dashboardCeilings';
import { DAT } from '../../src/domain/datEffects';
import { detectUnitUnmodeled } from '../../src/domain/duelUnmodeled';
import { BUILDING_EFFECTS } from '../../src/domain/effects';
import { allNumeric, baseStats, simTechs, simulate } from '../../src/domain/simulator';
import { buildUnitCivRank, supportsUnitCivRank, unitHasApplicableRange } from '../../src/domain/unitCivRank';
import { civEvaluationDestForSlice, formatCivEvaluationJson, loadCivEvalContext } from '../../scripts/civ_evaluation_lib';
import { SIM_CTX } from './helpers/coreContext';

const ctx = loadCivEvalContext();
const pinned = Object.fromEntries(
  ALL_LAND_SLICES.map((s) => [landSliceKey(s.age, s.goldState), JSON.parse(readFileSync(civEvaluationDestForSlice(s), 'utf8')) as CivEvaluationData]),
) as Record<LandEvalSliceKey, CivEvaluationData>;
const { a4_full: a4Full, a4_none: a4None, a3_full: a3Full, a3_none: a3None, a2_full: a2Full, a2_none: a2None } = pinned;

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
const rankCache = new Map<string, ReturnType<typeof buildUnitCivRank>>();
function rankFor(unitId: number, age: EvalAge) {
  const unit = CORE.unitById[unitId]!;
  const key = `${age}:${unitId}`;
  let rank = rankCache.get(key);
  if (!rank) { rank = buildUnitCivRank(SIM_CTX, unit, age); rankCache.set(key, rank); }
  return { unit, rank };
}

function powerProbe(axis: MilAxisKey, unitId: number, civEn: string, age: EvalAge, omitTechIds: readonly number[] = []) {
  const { unit, rank } = rankFor(unitId, age);
  const row = rank.rows.find((r) => r.civ === civEn)!;
  const ids = omitTechIds.length ? row.selTechIds.filter((id) => !omitTechIds.includes(id)) : row.selTechIds;
  const stats = simulate(SIM_CTX, unit, civEn, age, new Set(ids), new Set(), undefined, 0);
  const selTechs = ids.map((id) => CORE.techById[id]!).filter(Boolean);
  const aoe = resolveUnitAoeProfile(unit, civEn, age, selTechs);
  return {
    row, stats, aoe, selTechs,
    base: computeUnitPower(axis, row, stats.bonus, stats.acc),
    withCa: computeUnitPower(axis, row, stats.bonus, stats.acc, stats.ca),
    withAoe: computeUnitPower(axis, row, stats.bonus, stats.acc, stats.ca, aoe),
    full: computeUnitPower(axis, row, stats.bonus, stats.acc, stats.ca, aoe, age, unit.armc),
  };
}

function max2PtDensity(values: readonly number[]): number {
  let max = 0;
  for (let lo = 0; lo <= 80; lo++) {
    const c = values.filter((v) => v >= lo / 10 - 1e-9 && v <= (lo + 20) / 10 + 1e-9).length;
    if (c > max) max = c;
  }
  return max / values.length;
}

const mkBranch = (branchId: string, unitId: number, branchScore: number): CivBranchEval => {
  const def = Object.values(ALL_MIL_BRANCHES).flat().find((x) => x.id === branchId)!;
  return { branchId, branchZh: def.zh, core: def.core, bestUnit: { unit: CORE.unitById[unitId]! } as CivBranchEval['bestUnit'], branchScore, upgradeCompleteness: 1 };
};

describe('Land evaluation military math: ignore-armor, AoE/volleys, BDR, missing-tech & no-gold formulas', () => {
  it.each<[string, number, EvalAge, MilAxisKey, number, number]>([
    ['Armenians', 1802, 4, 'ranged', 6.0616, 7.6992],
    ['Armenians', 1800, 3, 'ranged', 4.5761, 6.0382],
    ['Lithuanians', 1234, 3, 'cavalry', 15.7069, 16.8337],
    ['Lithuanians', 1236, 4, 'cavalry', 19.7946, 20.9519],
    ['Dravidians', 546, 4, 'cavalry', 12.9939, 14.3314],
    ['Dravidians', 567, 4, 'infantry', 16.8119, 17.5814],
    ['Dravidians', 359, 4, 'infantry', 11.4253, 12.4364],
  ])('models ignore-armor power boost for %s unit %d (age %d)', (civEn, uid, age, axis, before, after) => {
    const p = powerProbe(axis, uid, civEn, age);
    expect([p.stats.ca, p.base, p.withCa]).toEqual([1, expect.closeTo(before, 4), expect.closeTo(after, 4)]);
  });

  it('models ignore-armor negative controls and exhaustive 2,342-row catalog scan (4 inherent + 13 Dravidian Imperial)', () => {
    expect(powerProbe('cavalry', 546, 'Dravidians', 4, [832]).withCa).toBeCloseTo(12.9939, 4);
    expect(powerProbe('cavalry', 546, 'Dravidians', 3).stats.ca).toBe(0);
    const xbow = powerProbe('ranged', 492, 'Armenians', 4);
    expect([hasIgnoreArmor(18), hasIgnoreArmor(26)]).toEqual([false, false]);
    expect(computeUnitPower('ranged', xbow.row, xbow.stats.bonus, xbow.stats.acc, 18)).toBe(xbow.base);
    expect(computeUnitPower('ranged', { ...xbow.row, atk: 0 }, xbow.stats.bonus, xbow.stats.acc, 1)).toBe(
      computeUnitPower('ranged', { ...xbow.row, atk: 0 }, xbow.stats.bonus, xbow.stats.acc),
    );
    expect(powerProbe('siege', 1907, 'Koreans', 4).withCa).toBe(powerProbe('siege', 1907, 'Koreans', 4).base);

    const hits: { civ: string; uid: number; age: EvalAge; diff: number }[] = [];
    let scanned = 0;
    for (const axis of ['cavalry', 'ranged', 'infantry'] as const) {
      for (const uid of [...new Set(ALL_MIL_BRANCHES[axis].flatMap((b) => b.unitIds))]) {
        const unit = CORE.unitById[uid];
        if (!unit) continue;
        for (const age of [2, 3, 4] as const) {
          if (!unit.civs.some((c) => trainingUnitAge(c, uid, unit.age) <= age)) continue;
          for (const row of rankFor(uid, age).rank.rows) {
            if (trainingUnitAge(row.civ, uid, unit.age) > age) continue;
            scanned++;
            const st = simulate(SIM_CTX, unit, row.civ, age, new Set(row.selTechIds), new Set(), undefined, 0);
            const diff = computeUnitPower(axis, row, st.bonus, st.acc, st.ca) - computeUnitPower(axis, row, st.bonus, st.acc);
            if (hasIgnoreArmor(st.ca) && (row.atk ?? 0) > 0) hits.push({ civ: row.civ, uid, age, diff });
          }
        }
      }
    }
    expect(scanned).toBe(2342);
    expect([...new Set(hits.map((h) => h.uid))].sort((a, b) => a - b)).toEqual([
      74, 75, 77, 93, 358, 359, 448, 473, 546, 567, 1132, 1234, 1236, 1735, 1737, 1800, 1802,
    ]);
    expect([...new Set(hits.filter((h) => h.civ !== 'Dravidians').map((h) => h.uid))].sort((a, b) => a - b)).toEqual([1234, 1236, 1800, 1802]);
    expect(hits.every((h) => h.diff > 0 && (h.civ !== 'Dravidians' || h.age === 4))).toBe(true);
    expect(rankFor(567, 4).rank.rows.find((r) => r.civ === 'Dravidians')!.ignoreArmorTech).toBe('乌兹钢');
  });

  it('models DAT splash/volleys, siege anti-building projMult, BDR exposure share & pool audit without civ hardcoding', () => {
    expect(auditMilitaryUnitPool(CORE)).toMatchObject({ assignedCount: 197, duplicates: [], unassigned: [] });
    expect(ALL_MIL_BRANCHES.cavalry.map((b) => b.id)).toEqual(['cav_light', 'cav_heavy', 'cav_camel', 'cav_lancer', 'cav_unique']);

    for (const [axis, uid, civEn, age, techId, offExp, onExp] of [
      ['cavalry', 1707, 'Poles', 4, 783, 18.1442, 19.1128],
      ['infantry', 359, 'Slavs', 4, 513, 11.4253, 12.4991],
      ['ranged', 6, 'Mayans', 4, 485, 5.2317, 5.7018],
      ['ranged', 6, 'Mayans', 3, 485, 4.3624, 4.7544],
    ] as [MilAxisKey, number, string, EvalAge, number, number, number][]) {
      expect(powerProbe(axis, uid, civEn, age, [techId]).withAoe, `${civEn} off`).toBeCloseTo(offExp, 4);
      expect(powerProbe(axis, uid, civEn, age).withAoe, `${civEn} on`).toBeCloseTo(onExp, 4);
    }
    for (const uid of [36, 588, 548] as const) {
      const [off, on] = [powerProbe('siege', uid, 'Ethiopians', 4, [575]), powerProbe('siege', uid, 'Ethiopians', 4)];
      expect(on.aoe.effBlast).toBeGreaterThan(off.aoe.effBlast);
      expect(on.withAoe).toBeGreaterThan(off.withAoe);
    }
    const druzhina = CORE.techById[513]!;
    for (const uid of [281, 531, 879, 881, 1013, 1015, 1741, 1743]) {
      expect(resolveUnitAoeProfile(CORE.unitById[uid]!, 'Slavs', 4, [druzhina]).effBlast).toBe(0);
    }
    expect(computeUnitAoeMultipliers('cavalry', 10, 2, { effBlast: 0.5, blastDamage: 0, baseProj: 1, effProj: 1, hasSecondaryProjectile: false })).toEqual({
      splashMult: 1, projMult: 1,
    });

    const [wuOff, wuOn] = [powerProbe('siege', 1942, 'Wu', 4, [1081]), powerProbe('siege', 1942, 'Wu', 4)];
    expect([wuOn.aoe.effProj, (wuOn.full / wuOff.full - 1) * 100]).toEqual([3, expect.closeTo(9.83, 2)]);
    expect(powerProbe('siege', 1907, 'Koreans', 4).full).toBeGreaterThan(powerProbe('siege', 1907, 'Koreans', 4, [445]).full);
    expect(detectUnitUnmodeled({ unit: CORE.unitById[1942]!, civ: 'Wu', age: 4, selectedTechs: wuOn.selTechs }).some((m) => m.pill.includes('卧虎'))).toBe(true);
    expect(detectUnitUnmodeled({ unit: CORE.unitById[6]!, civ: 'Mayans', age: 4, selectedTechs: powerProbe('ranged', 6, 'Mayans', 4).selTechs }).map((x) => x.kind)).toContain('multi-projectile');

    expect([
      bdrExposureShare('cavalry', 2, [['骑兵', 0]]), bdrExposureShare('cavalry', 3, [['骑兵', 0]]),
      bdrExposureShare('cavalry', 4, [['战象', 0], ['骑兵', 0]]), bdrExposureShare('ranged', 3, [['弓手', 0], ['骑射手', 0]]),
      bdrExposureShare('infantry', 2, [['步兵', 0]]), bdrExposureShare('siege', 4, [['攻城武器', 0]]),
    ]).toEqual([0.15, 0.35, 0.45, 0.25, 0.12, 0.35]);
    expect(powerProbe('ranged', 4, 'Mayans', 2).full).toBeGreaterThan(powerProbe('ranged', 4, 'Sicilians', 2).full);
    expect(powerProbe('cavalry', 448, 'Magyars', 2).full).toBeGreaterThan(powerProbe('cavalry', 448, 'Sicilians', 2).full);
    expect((powerProbe('cavalry', 38, 'Sicilians', 3).full / powerProbe('cavalry', 38, 'Italians', 3).full - 1) * 100).toBeCloseTo(5.26, 1);
    expect(powerProbe('cavalry', 283, 'Sicilians', 4).full).toBeCloseTo(19.8212, 3);

    for (const file of ['src/domain/civEvaluationMilitaryMath.ts', 'src/domain/civEvaluationMilitaryAoe.ts', 'src/domain/civEvaluationMilitary.ts']) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(
        /\b(?:832|1234|1236|1800|1802)\b|Armenians|Lithuanians|Dravidians|Sicilians|Bengalis|Jurchens|\bWu\b|乌兹钢|#\d{3,4}\b/u,
      );
    }
  });

  it('enforces tierFactor, Arson-only non-field exclusion, stat-modeled missing tech dedup & no-gold coverage/branch formula', () => {
    expect([
      tierFactor('infantry', 4, { id: 546, age: 3 }, 'none'), tierFactor('infantry', 4, { id: 546, age: 3 }, 'full'),
      tierFactor('infantry', 4, { id: 358, age: 2 }, 'none'), tierFactor('siege', 4, { id: 6, age: 3 }, 'none'),
    ]).toEqual([1, 0.55, 0.25, 0.2]);
    expect(Object.values(DAT.techs).filter((t) => isNonFieldCombatTech(t.id, 'infantry')).map((t) => t.id)).toEqual([602]);
    expect(isNonFieldCombatTech(602, 'siege')).toBe(false);

    const modeled: [number, number][] = [
      [39, 1707], [68, 359], [75, 359], [76, 359], [77, 359], [80, 1707], [82, 1707], [201, 24],
      [212, 6], [215, 359], [219, 6], [377, 36], [435, 1707], [436, 39], [437, 6], [875, 473], [1452, 2700],
    ];
    for (const [tid, uid] of modeled) expect(isStatModeledMissingTech(tid, CORE.unitById[uid]!, CORE.techById), String(tid)).toBe(true);
    expect(isStatModeledMissingTech(201, CORE.unitById[2705]!, CORE.techById)).toBe(false);
    expect(isStatModeledMissingTech(93, undefined, CORE.techById)).toBe(false);

    const persianXbow = rankFor(24, 4);
    const pRow = persianXbow.rank.rows.find((r) => r.civ === 'Persians')!;
    expect(computeEffectiveMissing(persianXbow.rank, pRow, { axis: 'ranged', unit: persianXbow.unit, techById: CORE.techById })).toEqual({ count: 1, bloodlinesCompensated: false });
    expect(computeEffectiveMissing(persianXbow.rank, pRow, { axis: 'ranged', unit: persianXbow.unit, techById: CORE.techById, goldState: 'none' })).toEqual({ count: 0, bloodlinesCompensated: false });
    const khitanLancer = rankFor(1372, 4);
    expect(computeEffectiveMissing(khitanLancer.rank, khitanLancer.rank.rows.find((r) => r.civ === 'Khitans')!)).toEqual({ count: 1, bloodlinesCompensated: false });
    const frankPaladin = rankFor(569, 4);
    expect(computeEffectiveMissing(frankPaladin.rank, frankPaladin.rank.rows.find((r) => r.civ === 'Franks')!, { axis: 'cavalry', unit: frankPaladin.unit, techById: CORE.techById })).toEqual({
      count: 0, bloodlinesCompensated: true,
    });

    const dummyRow = { hp: 60, ma: 0, pa: 1, atk: 7, rof: 2, rng: 0, spd: 1, dps: 3.5, totalCost: 60 } as never;
    expect(computeNoneUnitPower('infantry', 10, dummyRow, { 步兵: 4, 建筑: 8 })).toBeGreaterThan(10);
    expect(computeNoneUnitPower('cavalry', 10, dummyRow, { 步兵: 4 })).toBe(10);
    const bParams = { power: 10, origPower: 20, comp: 1, p95Full: 40, p05None: 2, p50None: 7, p95None: 15, noneTopPowers: [4, 7, 10, 15], fullTopPowers: [20, 40] };
    const bScore = scoreMilitaryNoneBranch(bParams)!;
    expect(scoreMilitaryNoneBranch({ ...bParams, comp: 0.55 })!).toBeCloseTo((bScore * (0.62 + 0.38 * 0.55)) / (0.62 + 0.38), 6);

    const rngCore = ALL_MIL_BRANCHES.ranged.filter((x) => x.core);
    expect(computeNoneCoverage('ranged', 4, rngCore, [mkBranch('rng_foot', 24, 9.191), mkBranch('rng_skirm', 6, 2.639)])).toBeCloseTo(8.16, 3);
    expect(computeNoneCoverage('ranged', 4, rngCore, [mkBranch('rng_skirm', 7, 1.983)])).toBeCloseTo(1.033, 3);
    expect(computeNoneCoverage('cavalry', 4, ALL_MIL_BRANCHES.cavalry.filter((x) => x.core), [mkBranch('cav_light', 448, 2.69)])).toBeCloseTo(1.401, 3);
  });
});

describe('Economy counterfactual invariance, defense bdr/regen, non-attacking rng exclusion & radar geometry', () => {
  it('enforces no-gold mining counterfactual invariance, Mahayana/Aznauri isolation & non-trade gold profiles', () => {
    expect(GENERIC_GATHER_NO_GOLD_7).toEqual([13, 14, 202, 203, 213, 221, 249]);
    expect([...MINING_GATHER_TECH_IDS].sort((a, b) => a - b)).toEqual([55, 182, 278, 279]);
    const proj = (e: EconomyAxisEvidence) => ({ score: e.score, gatherTotal: e.gatherTotal, factors: e.factors, gaps: e.gaps });
    const [beforeFull, beforeNone] = [evaluateEconomyAxis(ctx, 4, 'full'), evaluateEconomyAxis(ctx, 4, 'none')];
    const mut = structuredClone(ctx) as CivEvalContext;
    for (const id of MINING_GATHER_TECH_IDS) delete mut.core.techById[id];
    const ecoMut = mut.eco as unknown as {
      civEcoTechs?: Record<string, { effects?: { target?: string }[] }>;
      civEco: Record<string, { effects: readonly { kind: string; res?: number | string }[] }[]>;
    };
    if (ecoMut.civEcoTechs?.['506']?.effects) ecoMut.civEcoTechs['506'].effects = ecoMut.civEcoTechs['506'].effects.filter((e) => e.target !== 'task:gold');
    ecoMut.civEco.Malians = (ecoMut.civEco.Malians ?? []).filter((r) => !r.effects.some((e) => e.kind === 'res' && e.res === 276));
    ecoMut.civEco.Spanish = (ecoMut.civEco.Spanish ?? []).filter((r) => !r.effects.some((e) => e.kind === 'res' && e.res === 269));
    const [afterFull, afterNone] = [evaluateEconomyAxis(mut, 4, 'full'), evaluateEconomyAxis(mut, 4, 'none')];
    for (const en of ['Bohemians', 'Hindustanis', 'Malians', 'Spanish']) expect(afterFull[en]!.score, en).not.toBe(beforeFull[en]!.score);
    for (const c of ctx.civs) expect(proj(afterNone[c.en]!), c.en).toEqual(proj(beforeNone[c.en]!));

    const mutMah = structuredClone(ctx) as CivEvalContext;
    if (mutMah.core.techById[834]) mutMah.core.techById[834]!.age = 99;
    const mahEntry = mutMah.core.techs.find((t) => t.id === 834);
    if (mahEntry) mahEntry.age = 99;
    expect([
      beforeFull.Bengalis!.score, beforeNone.Bengalis!.score,
      evaluateEconomyAxis(mutMah, 4, 'full').Bengalis!.score, evaluateEconomyAxis(mutMah, 4, 'none').Bengalis!.score,
    ]).toEqual([8.5, 9.1, 7.0, 6.7]);
    expect(readFileSync('src/domain/civEvaluationEco.ts', 'utf8')).not.toContain("c.en === 'Bengalis'");
    expect(a4Full.civs.Georgians!.axes.economy.factors.join(' ')).not.toMatch(/阿兹瑙里|924/);

    const spRows = (ECO.civEco.Spanish ?? []).filter((r) => !isGsEcoRow(r) && r.source !== 'team' && r.age <= 4);
    expect(buildNonTradeGoldProfile(ctx, 'Spanish', 4, spRows).passiveGold).toContain('一次性上限');
    expect(a4None.civs.Aztecs!.axes.economy.nonTradeGold?.relicIncome).toContain('39.9 金/分');
    expect(a4None.civs.Hindustanis!.axes.economy.nonTradeGold?.relicIncome).toContain('33 金/分');
    expect([a4Full.civs.Khitans!.axes.economy.gatherTotal, a4None.civs.Khitans!.axes.economy.gatherTotal]).toEqual([9, 5]);
    const mutT15 = structuredClone(ctx) as CivEvalContext;
    let flips = 0;
    for (const en of ['Bulgarians', 'Japanese', 'Malay']) {
      for (const b of treeBlocks(mutT15.trees, en) ?? []) for (const cell of b[3]) if (cell[2] === 't' && cell[3] === 15) { cell[4] = cell[4] === 1 ? 0 : 1; flips++; }
    }
    const afterT15 = evaluateEconomyAxis(mutT15, 4, 'full');
    expect(flips).toBe(3);
    for (const [en, guilds, score] of [['Bulgarians', false, 3.0], ['Japanese', false, 2.4], ['Malay', true, 9.0]] as const) {
      expect([marketHasGuilds(en), beforeFull[en]!.score, afterT15[en]!.score], en).toEqual([guilds, score, score]);
    }
    for (const k of [a4Full, a3Full]) {
      const sum = k.civs.Spanish!.axes.monk.lines.find((l) => l.id === 775)?.summary ?? '';
      expect([k.civs.Spanish!.axes.monk.score, sum.includes('不可拾取圣物'), sum.includes('可拾取圣物')]).toEqual([k === a4Full ? 9.6 : 9.3, false, true]);
    }
  });

  it('models buildingSim bdr/regenPerMin, effectiveDefenseHp, and excludes exact 5 non-attacking non-caster units from rng', () => {
    const bCastle = CORE.buildingById[82]!;
    const fullBld = (b: typeof bCastle, civEn: string, age: number) =>
      simulateBuilding(SIM_CTX, b, civEn, age, new Set(buildingSimTechs(SIM_CTX, b, civEn).filter((x) => x.ef && x.t.age <= age).map((x) => x.t.id)));
    const persCastle = fullBld(bCastle, 'Persians', 4);
    expect([persCastle.hp, persCastle.atk, persCastle.rng, persCastle.bdr, persCastle.regenPerMin]).toEqual([expect.closeTo(7027.68, 2), 18, 10, 0.25, 0]);
    expect(fullBld(CORE.buildingById[1665]!, 'Sicilians', 4)).toMatchObject({ atk: 12, rng: 11, bdr: 0, regenPerMin: 0 });
    for (const bid of [72, 79, 82, 109, 117, 155, 234, 235, 487, 792]) {
      expect(simulateBuilding(SIM_CTX, CORE.buildingById[bid]!, 'Jurchens', 3, new Set([996])).regenPerMin).toBe(500);
    }
    expect(simulateBuilding(SIM_CTX, CORE.buildingById[12]!, 'Jurchens', 4, new Set([996])).regenPerMin).toBe(0);
    expect(baseStats(CORE.unitById[1132]!).regenPerMin).toBe(0);
    expect(simulate(SIM_CTX, CORE.unitById[1132]!, 'Dravidians', 4, allNumeric(simTechs(SIM_CTX, CORE.unitById[1132]!, 'Dravidians')), new Set()).regenPerMin).toBe(0);
    expect(effectParts([{ s: 'regenPerMin', op: 'add', v: 500 }])[0]!.text).toBe('生命回复 +500 HP/游戏分钟');
    for (const [techEn, rules] of Object.entries(BUILDING_EFFECTS)) {
      for (const [pred, fx] of rules) {
        if (fx.some((e) => e.s === 'bdr' || e.s === 'regenPerMin')) expect(CORE.buildings.filter(pred).length, techEn).toBeGreaterThan(0);
      }
    }

    expect([effectiveDefenseHp(4800, 0, Number.NaN), effectiveDefenseHp(4800, 0, -50)]).toEqual([4800, 4800]);
    expect(effectiveDefenseHp(7027.68, 0.25, 0)).toBeCloseTo(7027.68 * 1.25, 6);
    expect(effectiveDefenseHp(7027.68, 0, 500)).toBeCloseTo(7027.68 * (3600 / 3100), 6);
    const castleRank = buildBuildingCivRank({ core: CORE, trees: ctx.trees }, bCastle, 4);
    expect([castleRank.rows.find((r) => r.civ === 'Persians')?.bdr, castleRank.rows.find((r) => r.civ === 'Jurchens')?.regenPerMin]).toEqual([0.25, 500]);
    const def4 = evaluateDefenseAxis(ctx, SIM_CTX, 4, 'full');
    expect([def4.Persians!.score, def4.Jurchens!.score, def4.Persians!.unmodeled, def4.Jurchens!.unmodeled]).toEqual([5.4, 8.3, [], []]);
    expect(topLandAxes(a4Full.civs.Turks!)[0]?.key).toBe('ranged');

    const excluded = CORE.units.filter((u) => !unitHasApplicableRange(u)).map((u) => u.id).sort((a, b) => a - b);
    expect(excluded).toEqual([13, 17, 128, 545, 1105]);
    expect([unitHasApplicableRange(CORE.unitById[125]!), unitHasApplicableRange(CORE.unitById[775]!)]).toEqual([true, true]);
    for (const u of CORE.units) {
      if (!supportsUnitCivRank(u, false, false)) continue;
      expect(buildUnitCivRank(SIM_CTX, u, 4).applicableCols.includes('rng'), String(u.id)).toBe(!excluded.includes(u.id));
    }
    const pool = getCeilingsPool(CORE, ctx.trees);
    const dom3 = computeDominance(pool, 3);
    expect(dom3.items.some((i) => i.key === 'u:1105:rng')).toBe(false);
    expect(projectDominanceView(dom3, { category: 'all', metricCol: 'all', selectedCiv: 'Jurchens', showLowerForms: false }).items).toHaveLength(7);
    expect(computeRangeBreakers(pool, 4).folded.some((x) => x.id === 125 && x.leaders.includes('Saxons') && x.maxRng === 13)).toBe(true);
  });

  it('validates formatEvalDelta, dynamic radar symmetry/geometry/fallback & rubric metadata contracts', () => {
    expect(formatEvalDelta(3.1)).toEqual({ kind: 'pos', text: '+3.1', ariaLabel: '较同年代黄金充足态变化 +3.1' });
    expect(formatEvalDelta(-0.1)).toEqual({ kind: 'neg', text: '−0.1', ariaLabel: '较同年代黄金充足态变化 −0.1' });
    for (const v of [0, -0, -0.04, 0.04]) expect(formatEvalDelta(v).kind).toBe('zero');
    expect(buildSliceSummary('188329', 4, 'none')).toContain('分值与变化反映无金生态下的相对强弱');
    const rubric = buildLandRubric('188329', '2026-10-28', { age: 4, goldState: 'none', theater: 'land' });
    expect(rubric.cards).toHaveLength(4);
    expect(rubric.cards[2]!.body).toContain('额外伤害减免按分轴、时代与兵种护甲类别的额外伤害暴露占比分级折算');
    expect(rubric.cards[3]!.body).toContain('西班牙研究科技产金为一次性上限');
  });
});

describe('Generated 6-land & 3-naval slice benchmarks, 504 no-gold cells, 1176 deltas & byte-stable boundaries', () => {
  it('locks headline no-gold & economy benchmarks, obsolete early-unlock filtering, 55/504 positive edges & 1176 deltas', () => {
    const milOracles: Record<string, [number, number, number]> = {
      Magyars: [9.6, 4.6, 3.1], Poles: [9.1, 4.1, 3.2], Malay: [3.9, 4.6, 9.0], Persians: [6.6, 9.0, 2.5],
      Bulgarians: [8.6, 4.2, 5.7], Incas: [0, 8.4, 7.6], Jurchens: [8.1, 4.4, 4.2], Berbers: [8.0, 6.8, 3.2],
      Japanese: [3.7, 4.6, 8.0], Lithuanians: [7.9, 5.0, 5.6], Tupi: [0, 7.8, 4.1], Byzantines: [4.8, 5.7, 7.7],
      Slavs: [6.6, 2.0, 7.6], Goths: [3.9, 4.4, 7.5], Muisca: [0, 7.2, 2.5], Vietnamese: [4.8, 6.5, 3.9],
      Mayans: [0, 5.7, 5.7], Bohemians: [2.7, 3.2, 6.0], Armenians: [3.7, 3.9, 5.7], Bengalis: [5.9, 4.4, 4.2],
    };
    for (const [en, scores] of Object.entries(milOracles)) expect(a4None.civs[en]!.scores.slice(0, 3), en).toEqual(scores);

    const ecoOracles: Record<string, [number, number]> = {
      Armenians: [4.3, 1.5], Bengalis: [8.5, 9.1], Khmer: [7.2, 7.2], Burgundians: [9.5, 9.6], Hindustanis: [9.0, 7.1],
      Chinese: [9.5, 8.5], Bohemians: [9.1, 4.4], Poles: [6.3, 5.6], Vietnamese: [4.9, 7.5], Portuguese: [7.5, 8.4], Georgians: [3.6, 3.1],
    };
    for (const [en, [full, none]] of Object.entries(ecoOracles)) {
      expect([a4Full.civs[en]!.axes.economy.score, a4None.civs[en]!.axes.economy.score], en).toEqual([full, none]);
    }
    // 撒克逊控建筑徒步士兵折价（Tech 1469，1 座初始 TC 保底 -5% / 披露 2-4 座 -20%，issue 2738）
    expect([
      a2Full.civs.Saxons!.axes.economy.score,
      a3Full.civs.Saxons!.axes.economy.score,
      a4Full.civs.Saxons!.axes.economy.score,
      a2None.civs.Saxons!.axes.economy.score,
      a3None.civs.Saxons!.axes.economy.score,
      a4None.civs.Saxons!.axes.economy.score,
    ]).toEqual([3.7, 3.7, 4.4, 3.3, 3.6, 4.1]);
    for (const [key, data] of Object.entries(pinned) as [LandEvalSliceKey, CivEvaluationData][]) {
      const saxEco = data.civs.Saxons!.axes.economy;
      expect(saxEco.factors.some((f) => f.includes('1469')), key).toBe(true);
      expect(saxEco.unmodeled.length, key).toBeLessThanOrEqual(3);
      expect(saxEco.unmodeled.some((u) => u.includes('2–4') && u.includes('-20%')), key).toBe(true);
    }

    let [cells, totalPos, impPos, impLarge] = [0, 0, 0, 0];
    for (const slice of [a2None, a3None, a4None]) {
      for (const entry of Object.values(slice.civs)) {
        for (const i of [0, 1, 2] as const) {
          cells++;
          const d = entry.deltas![i] ?? 0;
          if (d > 0) { totalPos++; if (slice === a4None) { impPos++; if (d >= 1) impLarge++; } }
        }
      }
    }
    expect([cells, totalPos, impPos, impLarge]).toEqual([504, 55, 20, 13]);

    expect(a3Full.civs.Bohemians!.axes.ranged.bonuses.join(' ')).toContain('在城堡时代可使用化学和火枪手');
    expect(a4Full.civs.Bohemians!.axes.ranged.bonuses.join(' ')).not.toContain('在城堡时代可使用化学');
    expect(a4Full.civs.Armenians!.axes.infantry.bonuses.join(' ')).toContain('独特科技「费雷特斯」');
    expect(a4Full.civs.Armenians!.axes.infantry.bonuses.join(' ')).not.toContain('提前一个时代');

    for (const [key, data] of Object.entries(pinned) as [LandEvalSliceKey, CivEvaluationData][]) {
      expect(Object.keys(data.civs), key).toHaveLength(56);
      const ecoVals = Object.values(data.civs).map((e) => e.axes.economy.score);
      const sorted = [...ecoVals].sort((a, b) => b - a);
      expect(sorted[0]! - sorted[1]!, key).toBeLessThanOrEqual(0.8);
      expect(max2PtDensity(ecoVals), key).toBeLessThan(0.8);
      for (const entry of Object.values(data.civs)) expect(entry.scores.every((v) => Number.isFinite(v) && v >= 0 && v <= 10), key).toBe(true);
    }
    let deltaCells = 0;
    for (const [full, none] of [[a4Full, a4None], [a3Full, a3None], [a2Full, a2None]] as const) {
      for (const [en, entry] of Object.entries(none.civs)) {
        for (const [i, ax] of none.axes.entries()) {
          deltaCells++;
          const expected = full.civs[en]!.axes[ax.key].status === 'ok' && entry.axes[ax.key].status === 'ok'
            ? Math.round((entry.axes[ax.key].score - full.civs[en]!.axes[ax.key].score) * 10) / 10 : null;
          expect(entry.deltas![i] ?? null).toBe(expected);
        }
      }
    }
    expect(deltaCells).toBe(1176);
  });

  it.each<[string, string]>([
    ['civ_evaluation_naval_a2.json', '722e0be25e676cf2a675b24810c61583473a2aa9f1d1687ed7947c5db62b443a'],
    ['civ_evaluation_naval_a3.json', 'f66c7f024edfbdebe79b7c680c8f8c324e94d09a6b74910a3cc615b6ab7a04db'],
    ['civ_evaluation_naval_a4.json', '8ddfd69176cccc56afec22c2b0d234eb373400226ec3337b636d9a2ef39f9e31'],
  ])('locks byte-stable naval payload %s', (file, hash) => {
    const raw = readFileSync(`data/game/${file}`, 'utf8');
    expect(sha256(raw)).toBe(hash);
    expect(formatCivEvaluationJson(JSON.parse(raw))).toBe(raw);
  });

  it.each<[LandEvalSliceKey, string]>([
    ['a4_full', '6cb814a2b65e447bfa783e07710b0747886f612eeb27eb377c01089ac88589ab'],
    ['a4_none', 'fd0f226c10e8cb42d59d31c8fabc8c942553d88b1732c7a8bac2c8b7eb0644d9'],
    ['a3_full', 'f356a4283ebb9d51e2f4d03e432afc410678bc0703997cc939eec51a750786fd'],
    ['a3_none', 'd696fdf647980397274f70ab050da46d2c33df98f06d71eea1554aec2242c4f7'],
    ['a2_full', '29e941c3ea8c06be1210221b7d8f728434b3cde41c897f80a9ddf6e1f8ed9d7a'],
    ['a2_none', '7dab868d51f0d9042fc4b04f044bc0c05a7496a71990b4f984d6ca22d592d9d8'],
  ])('locks monk+eco hash for land slice %s', (key, hash) => {
    const proj = JSON.stringify(Object.fromEntries(civs.map((c) => [
      c.en,
      {
        scores: [pinned[key].civs[c.en]!.scores[4], pinned[key].civs[c.en]!.scores[6]],
        deltas: [4, 6].map((i) => pinned[key].civs[c.en]!.deltas?.[i] ?? null),
        axes: { monk: pinned[key].civs[c.en]!.axes.monk, economy: pinned[key].civs[c.en]!.axes.economy },
      },
    ])));
    expect(sha256(proj)).toBe(hash);
  });

  it('locks declarative 16-civ/19-line land bonus union, 5 fixed empties, Persians A3 window, 7 multi-axis cases & 0 cross-age leakage', () => {
    const civByEn = new Map(civs.map((c) => [c.en, c]));
    const added19: readonly [string, MilAxisKey, number][] = [
      ['Bengalis', 'cavalry', 2], ['Burmese', 'cavalry', 2], ['Khitans', 'cavalry', 1], ['Khmer', 'cavalry', 3],
      ['Magyars', 'cavalry', 2], ['Malay', 'cavalry', 2], ['Varangians', 'cavalry', 1],
      ['Koreans', 'ranged', 1], ['Persians', 'ranged', 2], ['Tatars', 'ranged', 3], ['Wei', 'ranged', 1],
      ['Chinese', 'infantry', 3], ['Danes', 'infantry', 3], ['Italians', 'infantry', 1], ['Jurchens', 'infantry', 1],
      ['Khitans', 'infantry', 1], ['Magyars', 'infantry', 2], ['Muisca', 'infantry', 2], ['Varangians', 'infantry', 2],
    ];
    // R1 P2: A4 covers 15 civs / 18 lines; cross-age union incl. Castle-only Persians[2] covers 16 civs / 19 lines.
    expect([added19.length, new Set(added19.map(([en]) => en)).size]).toEqual([19, 16]);
    const a4Rows = added19.filter(([en, , idx]) => !(en === 'Persians' && idx === 2));
    expect([a4Rows.length, new Set(a4Rows.map(([en]) => en)).size]).toEqual([18, 15]);
    for (const [en, ax, idx] of added19) {
      const line = civByEn.get(en)!.bon[idx]!;
      const present = Object.entries(pinned).filter(([, d]) => d.civs[en]!.axes[ax].bonuses.includes(line)).map(([k]) => k).sort();
      expect(present.length, `${en}.${ax}[${idx}]`).toBeGreaterThan(0);
      if (en === 'Persians' && idx === 2) expect(present).toEqual(['a3_full', 'a3_none']);
      else if (en === 'Italians' && idx === 1) expect(present).toEqual(['a4_full', 'a4_none']);
      else expect(present, `${en}.${ax}[${idx}]`).toContain('a4_full');
    }
    for (const [en, ax] of [['Malay', 'cavalry'], ['Chinese', 'infantry'], ['Jurchens', 'infantry'], ['Italians', 'infantry'], ['Magyars', 'infantry']] as const) {
      expect(a4Full.civs[en]!.axes[ax].bonuses.length, `${en}.${ax}`).toBeGreaterThan(0);
    }
    const checkMin = (en: string, idx: number, ax: MilAxisKey | 'defense') =>
      bonusTargetMinAge(ctx, en, idx, ax, ax === 'defense' ? [] : matchingLandAxisBonusRules(ax, civByEn.get(en)!.bon[idx]!));
    expect([
      checkMin('Byzantines', 1, 'cavalry'), checkMin('Byzantines', 1, 'ranged'), checkMin('Byzantines', 1, 'infantry'),
      checkMin('Koreans', 2, 'defense'), checkMin('Koreans', 2, 'ranged'),
      checkMin('Tupi', 3, 'ranged'), checkMin('Tupi', 3, 'infantry'),
      checkMin('Danes', 2, 'siege'), checkMin('Danes', 2, 'infantry'),
      checkMin('Bulgarians', 1, 'siege'),
      checkMin('Jurchens', 1, 'infantry'), checkMin('Jurchens', 1, 'cavalry'),
      checkMin('Italians', 1, 'infantry'), checkMin('Italians', 1, 'ranged'),
      checkMin('Huns', 2, 'siege'), checkMin('Burmese', 2, 'cavalry'), checkMin('Persians', 2, 'ranged'),
    ]).toEqual([3, 2, 2, 3, 2, 3, 1, 4, 2, 4, 3, 2, 4, 2, 4, 3, 3]);
    expect(matchingLandAxisBonusRules('cavalry', civByEn.get('Dravidians')!.bon[2]!)).toEqual([]);
    expect(matchingLandAxisBonusRules('ranged', civByEn.get('Japanese')!.bon[2]!).length).toBeGreaterThan(0);
    for (const protoKey of ['toString', 'constructor', '__proto__']) {
      expect(bonusTargetMinAge(ctx, protoKey, 0, 'cavalry')).toBeNull();
      expect(isBonusTargetAvailableAtAge(ctx, protoKey, 0, 'defense', 2)).toBe(true);
    }
    const leaks: string[] = [];
    for (const [sk, data] of Object.entries(pinned) as [LandEvalSliceKey, CivEvaluationData][]) {
      const age = data.meta.slice.age;
      for (const c of civs) {
        for (const ax of ['cavalry', 'ranged', 'infantry', 'siege', 'defense'] as const) {
          for (const b of data.civs[c.en]!.axes[ax].bonuses) {
            const idx = c.bon.indexOf(b);
            if (idx < 0) continue;
            const rules = ax === 'defense' ? [] : matchingLandAxisBonusRules(ax, b);
            const badText = !isBonusActiveAtAge(c.bonEn?.[idx], age);
            const badTarget = !isBonusTargetAvailableAtAge(ctx, c.en, idx, ax, age, rules);
            const badEarly = ax !== 'defense' && !isEarlyMilitaryBonusActiveAtAge(c.en, ax, b, age, CORE);
            if (badText || badTarget || badEarly) leaks.push(`${sk}:${c.en}.${ax}[${idx}]`);
          }
        }
      }
    }
    expect(leaks).toEqual([]);
  });
});
