/**
 * Military math unit tests: ignore-armor, DAT splash/volleys, BDR exposure share,
 * pool audit, tierFactor, missing-tech dedup, and no-gold branch/coverage formulas.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { trainingUnitAge } from '../../src/domain/availabilityAge';
import { auditMilitaryUnitPool } from '../../src/domain/civEvaluation';
import {
  ALL_MIL_BRANCHES,
  bdrExposureShare,
  computeEffectiveMissing,
  computeUnitPower,
  resolveUnitAoeProfile,
} from '../../src/domain/civEvaluationMilitary';
import type { CivBranchEval } from '../../src/domain/civEvaluationMilitaryEvidence';
import {
  computeNoneCoverage,
  computeNoneUnitPower,
  computeUnitAoeMultipliers,
  isNonFieldCombatTech,
  isStatModeledMissingTech,
  scoreMilitaryNoneBranch,
  tierFactor,
} from '../../src/domain/civEvaluationMilitaryMath';
import type { EvalAge, MilAxisKey } from '../../src/domain/civEvaluationTypes';
import { hasIgnoreArmor } from '../../src/domain/damageCore';
import { DAT } from '../../src/domain/datEffects';
import { detectUnitUnmodeled } from '../../src/domain/duelUnmodeled';
import { simulate } from '../../src/domain/simulator';
import { buildUnitCivRank } from '../../src/domain/unitCivRank';
import { SIM_CTX } from './helpers/coreContext';

const rankCache = new Map<string, ReturnType<typeof buildUnitCivRank>>();
function rankFor(unitId: number, age: EvalAge) {
  const unit = CORE.unitById[unitId]!;
  const key = `${age}:${unitId}`;
  let rank = rankCache.get(key);
  if (!rank) {
    rank = buildUnitCivRank(SIM_CTX, unit, age);
    rankCache.set(key, rank);
  }
  return { unit, rank };
}

function powerProbe(
  axis: MilAxisKey,
  unitId: number,
  civEn: string,
  age: EvalAge,
  omitTechIds: readonly number[] = [],
) {
  const { unit, rank } = rankFor(unitId, age);
  const row = rank.rows.find((r) => r.civ === civEn)!;
  const ids = omitTechIds.length ? row.selTechIds.filter((id) => !omitTechIds.includes(id)) : row.selTechIds;
  const stats = simulate(SIM_CTX, unit, civEn, age, new Set(ids), new Set(), undefined, 0);
  const selTechs = ids.map((id) => CORE.techById[id]!).filter(Boolean);
  const aoe = resolveUnitAoeProfile(unit, civEn, age, selTechs);
  return {
    row,
    stats,
    aoe,
    selTechs,
    base: computeUnitPower(axis, row, stats.bonus, stats.acc),
    withCa: computeUnitPower(axis, row, stats.bonus, stats.acc, stats.ca),
    withAoe: computeUnitPower(axis, row, stats.bonus, stats.acc, stats.ca, aoe),
    full: computeUnitPower(axis, row, stats.bonus, stats.acc, stats.ca, aoe, age, unit.armc),
  };
}

const mkBranch = (branchId: string, unitId: number, branchScore: number): CivBranchEval => {
  const def = Object.values(ALL_MIL_BRANCHES)
    .flat()
    .find((x) => x.id === branchId)!;
  return {
    branchId,
    branchZh: def.zh,
    core: def.core,
    bestUnit: { unit: CORE.unitById[unitId]! } as CivBranchEval['bestUnit'],
    branchScore,
    upgradeCompleteness: 1,
  };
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
    expect([...new Set(hits.filter((h) => h.civ !== 'Dravidians').map((h) => h.uid))].sort((a, b) => a - b)).toEqual([
      1234, 1236, 1800, 1802,
    ]);
    expect(hits.every((h) => h.diff > 0 && (h.civ !== 'Dravidians' || h.age === 4))).toBe(true);
    expect(rankFor(567, 4).rank.rows.find((r) => r.civ === 'Dravidians')!.ignoreArmorTech).toBe('乌兹钢');
  });

  it('models DAT splash/volleys, siege anti-building projMult, BDR exposure share & pool audit without civ hardcoding', () => {
    expect(auditMilitaryUnitPool(CORE)).toMatchObject({ assignedCount: 197, duplicates: [], unassigned: [] });
    expect(ALL_MIL_BRANCHES.cavalry.map((b) => b.id)).toEqual([
      'cav_light',
      'cav_heavy',
      'cav_camel',
      'cav_lancer',
      'cav_unique',
    ]);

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
    expect(
      computeUnitAoeMultipliers('cavalry', 10, 2, {
        effBlast: 0.5,
        blastDamage: 0,
        baseProj: 1,
        effProj: 1,
        hasSecondaryProjectile: false,
      }),
    ).toEqual({ splashMult: 1, projMult: 1 });

    const [wuOff, wuOn] = [powerProbe('siege', 1942, 'Wu', 4, [1081]), powerProbe('siege', 1942, 'Wu', 4)];
    expect([wuOn.aoe.effProj, (wuOn.full / wuOff.full - 1) * 100]).toEqual([3, expect.closeTo(9.83, 2)]);
    expect(powerProbe('siege', 1907, 'Koreans', 4).full).toBeGreaterThan(powerProbe('siege', 1907, 'Koreans', 4, [445]).full);
    expect(
      detectUnitUnmodeled({ unit: CORE.unitById[1942]!, civ: 'Wu', age: 4, selectedTechs: wuOn.selTechs }).some((m) =>
        m.pill.includes('卧虎'),
      ),
    ).toBe(true);
    expect(
      detectUnitUnmodeled({
        unit: CORE.unitById[6]!,
        civ: 'Mayans',
        age: 4,
        selectedTechs: powerProbe('ranged', 6, 'Mayans', 4).selTechs,
      }).map((x) => x.kind),
    ).toContain('multi-projectile');

    expect([
      bdrExposureShare('cavalry', 2, [['骑兵', 0]]),
      bdrExposureShare('cavalry', 3, [['骑兵', 0]]),
      bdrExposureShare('cavalry', 4, [['战象', 0], ['骑兵', 0]]),
      bdrExposureShare('ranged', 3, [['弓手', 0], ['骑射手', 0]]),
      bdrExposureShare('infantry', 2, [['步兵', 0]]),
      bdrExposureShare('siege', 4, [['攻城武器', 0]]),
    ]).toEqual([0.15, 0.35, 0.45, 0.25, 0.12, 0.35]);
    expect(powerProbe('ranged', 4, 'Mayans', 2).full).toBeGreaterThan(powerProbe('ranged', 4, 'Sicilians', 2).full);
    expect(powerProbe('cavalry', 448, 'Magyars', 2).full).toBeGreaterThan(powerProbe('cavalry', 448, 'Sicilians', 2).full);
    expect((powerProbe('cavalry', 38, 'Sicilians', 3).full / powerProbe('cavalry', 38, 'Italians', 3).full - 1) * 100).toBeCloseTo(
      5.26,
      1,
    );
    expect(powerProbe('cavalry', 283, 'Sicilians', 4).full).toBeCloseTo(19.8212, 3);

    for (const file of [
      'src/domain/civEvaluationMilitaryMath.ts',
      'src/domain/civEvaluationMilitaryAoe.ts',
      'src/domain/civEvaluationMilitary.ts',
    ]) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(
        /\b(?:832|1234|1236|1800|1802)\b|Armenians|Lithuanians|Dravidians|Sicilians|Bengalis|Jurchens|\bWu\b|乌兹钢|#\d{3,4}\b/u,
      );
    }
  });

  it('enforces tierFactor, Arson-only non-field exclusion, stat-modeled missing tech dedup & no-gold coverage/branch formula', () => {
    expect([
      tierFactor('infantry', 4, { id: 546, age: 3 }, 'none'),
      tierFactor('infantry', 4, { id: 546, age: 3 }, 'full'),
      tierFactor('infantry', 4, { id: 358, age: 2 }, 'none'),
      tierFactor('siege', 4, { id: 6, age: 3 }, 'none'),
    ]).toEqual([1, 0.55, 0.25, 0.2]);
    expect(Object.values(DAT.techs).filter((t) => isNonFieldCombatTech(t.id, 'infantry')).map((t) => t.id)).toEqual([602]);
    expect(isNonFieldCombatTech(602, 'siege')).toBe(false);

    const modeled: [number, number][] = [
      [39, 1707], [68, 359], [75, 359], [76, 359], [77, 359], [80, 1707], [82, 1707], [201, 24],
      [212, 6], [215, 359], [219, 6], [377, 36], [435, 1707], [436, 39], [437, 6], [875, 473], [1452, 2700],
    ];
    for (const [tid, uid] of modeled) {
      expect(isStatModeledMissingTech(tid, CORE.unitById[uid]!, CORE.techById), String(tid)).toBe(true);
    }
    expect(isStatModeledMissingTech(201, CORE.unitById[2705]!, CORE.techById)).toBe(false);
    expect(isStatModeledMissingTech(93, undefined, CORE.techById)).toBe(false);

    const persianXbow = rankFor(24, 4);
    const pRow = persianXbow.rank.rows.find((r) => r.civ === 'Persians')!;
    expect(computeEffectiveMissing(persianXbow.rank, pRow, { axis: 'ranged', unit: persianXbow.unit, techById: CORE.techById })).toEqual({
      count: 1,
      bloodlinesCompensated: false,
    });
    expect(
      computeEffectiveMissing(persianXbow.rank, pRow, {
        axis: 'ranged',
        unit: persianXbow.unit,
        techById: CORE.techById,
        goldState: 'none',
      }),
    ).toEqual({ count: 0, bloodlinesCompensated: false });
    const khitanLancer = rankFor(1372, 4);
    expect(computeEffectiveMissing(khitanLancer.rank, khitanLancer.rank.rows.find((r) => r.civ === 'Khitans')!)).toEqual({
      count: 1,
      bloodlinesCompensated: false,
    });
    const frankPaladin = rankFor(569, 4);
    expect(
      computeEffectiveMissing(frankPaladin.rank, frankPaladin.rank.rows.find((r) => r.civ === 'Franks')!, {
        axis: 'cavalry',
        unit: frankPaladin.unit,
        techById: CORE.techById,
      }),
    ).toEqual({ count: 0, bloodlinesCompensated: true });

    const dummyRow = { hp: 60, ma: 0, pa: 1, atk: 7, rof: 2, rng: 0, spd: 1, dps: 3.5, totalCost: 60 } as never;
    expect(computeNoneUnitPower('infantry', 10, dummyRow, { 步兵: 4, 建筑: 8 })).toBeGreaterThan(10);
    expect(computeNoneUnitPower('cavalry', 10, dummyRow, { 步兵: 4 })).toBe(10);
    const bParams = {
      power: 10,
      origPower: 20,
      comp: 1,
      p95Full: 40,
      p05None: 2,
      p50None: 7,
      p95None: 15,
      noneTopPowers: [4, 7, 10, 15],
      fullTopPowers: [20, 40],
    };
    const bScore = scoreMilitaryNoneBranch(bParams)!;
    expect(scoreMilitaryNoneBranch({ ...bParams, comp: 0.55 })!).toBeCloseTo((bScore * (0.62 + 0.38 * 0.55)) / (0.62 + 0.38), 6);

    const rngCore = ALL_MIL_BRANCHES.ranged.filter((x) => x.core);
    expect(computeNoneCoverage('ranged', 4, rngCore, [mkBranch('rng_foot', 24, 9.191), mkBranch('rng_skirm', 6, 2.639)])).toBeCloseTo(
      8.16,
      3,
    );
    expect(computeNoneCoverage('ranged', 4, rngCore, [mkBranch('rng_skirm', 7, 1.983)])).toBeCloseTo(1.033, 3);
    expect(
      computeNoneCoverage('cavalry', 4, ALL_MIL_BRANCHES.cavalry.filter((x) => x.core), [mkBranch('cav_light', 448, 2.69)]),
    ).toBeCloseTo(1.401, 3);
  });
});
