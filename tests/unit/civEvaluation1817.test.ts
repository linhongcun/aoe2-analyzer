/**
 * Issue 1817: no-gold military engine calibration regression suite covering DAT splash / regular volleys,
 * panel-modeled missing tech de-duplication, no-gold coverage repair, hard civilization oracles, and slice invariants.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { buildLandRubric } from '../../src/domain/civEvaluationMeta';
import {
  computeEffectiveMissing,
  computeNoneCoverage,
  computeUnitAoeMultipliers,
  computeUnitPower,
  isStatModeledMissingTech,
  resolveUnitAoeProfile,
} from '../../src/domain/civEvaluationMilitaryMath';
import { ALL_MIL_BRANCHES } from '../../src/domain/civEvaluationPool';
import type { CivBranchEval } from '../../src/domain/civEvaluationMilitaryEvidence';
import type { CivEvaluationData, EvalAge, MilAxisKey } from '../../src/domain/civEvaluationTypes';
import { detectUnitUnmodeled } from '../../src/domain/duelUnmodeled';
import { makeSimContext, simulate } from '../../src/domain/simulator';
import { buildUnitCivRank } from '../../src/domain/unitCivRank';
import { formatCivEvaluationJson, loadCivEvalContext } from '../../scripts/civ_evaluation_lib';

const loadLand = (file: string) => JSON.parse(readFileSync(`data/game/${file}`, 'utf8')) as CivEvaluationData;
const landFiles = [
  'civ_evaluation.json',
  'civ_evaluation_a4_none.json',
  'civ_evaluation_a3_full.json',
  'civ_evaluation_a3_none.json',
  'civ_evaluation_a2_full.json',
  'civ_evaluation_a2_none.json',
] as const;
const land = Object.fromEntries(landFiles.map((file) => [file, loadLand(file)]));
const a4Full = land['civ_evaluation.json']!;
const a4None = land['civ_evaluation_a4_none.json']!;
const ctx = loadCivEvalContext();
const simCtx = makeSimContext(CORE.techs, ctx.trees);
const rankCache = new Map<string, ReturnType<typeof buildUnitCivRank>>();

function rankFor(unitId: number, age: EvalAge) {
  const unit = CORE.unitById[unitId];
  if (!unit) throw new Error(`missing unit ${unitId}`);
  const key = `${age}:${unitId}`;
  let rank = rankCache.get(key);
  if (!rank) {
    rank = buildUnitCivRank(simCtx, unit, age);
    rankCache.set(key, rank);
  }
  return { unit, rank };
}

function powerProbe(axis: MilAxisKey, unitId: number, civEn: string, age: EvalAge, omitTechId?: number) {
  const { unit, rank } = rankFor(unitId, age);
  const row = rank.rows.find((x) => x.civ === civEn);
  if (!row) throw new Error(`missing row ${civEn}/${unitId}`);
  const ids = omitTechId === undefined ? row.selTechIds : row.selTechIds.filter((id) => id !== omitTechId);
  const stats = simulate(simCtx, unit, civEn, age, new Set(ids), new Set(), undefined, 0);
  const selTechs = ids.map((id) => CORE.techById[id]!).filter(Boolean);
  const aoe = resolveUnitAoeProfile(unit, civEn, age, selTechs);
  return { row, stats, aoe, power: computeUnitPower(axis, row, stats.bonus, stats.acc, stats.ca, aoe), selTechs };
}

function branch(branchId: string, unitId: number, branchScore: number): CivBranchEval {
  const def = Object.values(ALL_MIL_BRANCHES)
    .flat()
    .find((x) => x.id === branchId);
  if (!def) throw new Error(`missing branch ${branchId}`);
  return {
    branchId,
    branchZh: def.zh,
    core: def.core,
    bestUnit: { unit: CORE.unitById[unitId]! } as CivBranchEval['bestUnit'],
    branchScore,
    upgradeCompleteness: 1,
  };
}

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
const nonMilitaryProjection = (data: CivEvaluationData) =>
  JSON.stringify(
    Object.fromEntries(
      Object.entries(data.civs).map(([civ, entry]) => [
        civ,
        {
          scores: [entry.scores[4], entry.scores[5], entry.scores[6]],
          deltas: [4, 5, 6].map((i) => entry.deltas?.[i] ?? null),
          axes: { monk: entry.axes.monk, defense: entry.axes.defense, economy: entry.axes.economy },
        },
      ]),
    ),
  );

describe('Issue 1817 AC-1 DAT splash / regular volleys and precise unmodeled cleanup', () => {
  it('locks positive single-factor power lifts for splash and regular volleys', () => {
    const cases: [string, MilAxisKey, number, string, EvalAge, number, number, number][] = [
      ['Poland splash', 'cavalry', 1707, 'Poles', 4, 783, 18.1442, 19.1128],
      ['Slavic fixed splash', 'infantry', 359, 'Slavs', 4, 513, 11.4253, 12.4991],
      ['Mayan imperial volley', 'ranged', 6, 'Mayans', 4, 485, 5.2317, 5.7018],
      ['Mayan castle volley', 'ranged', 6, 'Mayans', 3, 485, 4.3624, 4.7544],
    ];
    for (const [label, axis, unitId, civEn, age, techId, offExpected, onExpected] of cases) {
      const off = powerProbe(axis, unitId, civEn, age, techId);
      const on = powerProbe(axis, unitId, civEn, age);
      expect(on.power, label).toBeGreaterThan(off.power);
      expect(off.power, `${label} off`).toBeCloseTo(offExpected, 4);
      expect(on.power, `${label} on`).toBeCloseTo(onExpected, 4);
    }
    for (const unitId of [36, 588, 548] as const) {
      const off = powerProbe('siege', unitId, 'Ethiopians', 4, 575);
      const on = powerProbe('siege', unitId, 'Ethiopians', 4);
      expect(on.aoe.effBlast, `torsion ${unitId}`).toBeGreaterThan(off.aoe.effBlast);
      expect(on.power, `torsion power ${unitId}`).toBeGreaterThan(off.power);
    }
  });

  it('locks negative controls, exact Druzhina cancellation, and zero blastDamage neutrality', () => {
    expect(powerProbe('ranged', 6, 'Mayans', 4).aoe.effProj).toBe(2);
    expect(powerProbe('cavalry', 1707, 'Lithuanians', 4).aoe.effBlast).toBe(0);
    expect(powerProbe('ranged', 1155, 'Vietnamese', 4).aoe.effProj).toBe(1);
    expect(powerProbe('infantry', 2704, 'Varangians', 4).aoe.effProj).toBe(1);
    const druzhina = CORE.techById[513]!;
    for (const uid of [281, 531, 879, 881, 1013, 1015, 1741, 1743]) {
      expect(resolveUnitAoeProfile(CORE.unitById[uid]!, 'Slavs', 4, [druzhina]).effBlast, String(uid)).toBe(0);
    }
    for (const uid of [280, 550, 588, 1901, 1903, 1952, 1968, 1970]) {
      const unit = CORE.unitById[uid]!;
      const civEn = unit.civs[0]!;
      expect(powerProbe('siege', uid, civEn, 4).aoe.effProj, String(uid)).toBe(1);
    }
    expect(computeUnitAoeMultipliers('cavalry', 10, 2, { effBlast: 0.5, blastDamage: 0, baseProj: 1, effProj: 1, hasSecondaryProjectile: false })).toEqual({
      splashMult: 1,
      projMult: 1,
    });
  });

  it('clears only modeled evaluation pills while detectUnitUnmodeled and other mechanisms stay intact', () => {
    expect(a4None.civs.Poles!.axes.cavalry.unmodeled).toEqual([]);
    expect(a4None.civs.Slavs!.axes.infantry.unmodeled).toEqual([]);
    expect(a4None.civs.Mayans!.axes.ranged.unmodeled).toEqual([]);
    expect(land['civ_evaluation_a3_none.json']!.civs.Mayans!.axes.ranged.unmodeled).toEqual([]);
    expect(a4Full.civs.Dravidians!.axes.infantry.unmodeled).toEqual(['精锐乌鲁米剑士：蓄力增伤攻击']);
    expect(a4Full.civs.Dravidians!.axes.cavalry.unmodeled).toEqual(['象兵：生命回复 · 医疗部队']);
    expect(a4Full.civs.Wu!.axes.ranged.unmodeled).toEqual(['精锐火焰弓箭手：充能多箭齐射']);
    expect(a4Full.civs.Khmer!.axes.siege.unmodeled.join(' ')).toContain('直线穿透');
    expect(a4Full.civs.Shu!.axes.siege.unmodeled.join(' ')).toContain('可切换形态');
    expect(a4Full.civs.Lithuanians!.axes.cavalry.unmodeled.join(' ')).toContain('圣物加攻');
    expect(a4Full.civs.Georgians!.axes.cavalry.unmodeled.join(' ')).toContain('生命回复');
    expect(a4Full.civs.Khitans!.axes.infantry.unmodeled.join(' ')).toContain('近战伤害反弹');
    expect(a4Full.civs.Danes!.axes.infantry.unmodeled.join(' ')).toContain('失血提高攻击');
    expect(a4Full.civs.Mapuche!.axes.ranged.unmodeled.join(' ')).toContain('直线穿透 · 突袭');

    const mayan = powerProbe('ranged', 6, 'Mayans', 4);
    expect(detectUnitUnmodeled({ unit: CORE.unitById[6]!, civ: 'Mayans', age: 4, selectedTechs: mayan.selTechs }).map((x) => x.kind)).toContain(
      'multi-projectile',
    );
    const slav = powerProbe('infantry', 359, 'Slavs', 4);
    expect(detectUnitUnmodeled({ unit: CORE.unitById[359]!, civ: 'Slavs', age: 4, selectedTechs: slav.selTechs }).map((x) => x.kind)).toContain('splash');

    const forbidden = /\b(?:832|1234|1236|1800|1802)\b|Armenians|Lithuanians|Dravidians|乌兹钢|#\d{3,4}\b/u;
    for (const file of ['src/domain/civEvaluationMilitaryMath.ts', 'src/domain/civEvaluationMilitaryAoe.ts', 'src/domain/civEvaluationMilitary.ts']) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(forbidden);
    }
  });
});

describe('Issue 1817 AC-2 panel-modeled missing-tech de-duplication', () => {
  it('accepts all 17 modeled generic techs on representative units and rejects functional fallback techs', () => {
    const modeled: [number, number][] = [
      [39, 1707],
      [68, 359],
      [75, 359],
      [76, 359],
      [77, 359],
      [80, 1707],
      [82, 1707],
      [201, 24],
      [212, 6],
      [215, 359],
      [219, 6],
      [377, 36],
      [435, 1707],
      [436, 39],
      [437, 6],
      [875, 473],
      [1452, 2700],
    ];
    for (const [techId, unitId] of modeled) expect(isStatModeledMissingTech(techId, CORE.unitById[unitId]!, CORE.techById), String(techId)).toBe(true);
    expect(isStatModeledMissingTech(201, CORE.unitById[2705]!, CORE.techById)).toBe(false);
    for (const techId of [93, 315, 373, 441, 233, 48, 213, 249, 906, 65, 907, 908, 909]) {
      expect(isStatModeledMissingTech(techId, undefined, CORE.techById), String(techId)).toBe(false);
    }
  });

  it('uses the none-only count without erasing gaps, full comp, Arson handling, or Bloodlines compensation', () => {
    const { unit, rank } = rankFor(24, 4);
    const row = rank.rows.find((x) => x.civ === 'Persians')!;
    expect(computeEffectiveMissing(rank, row, { axis: 'ranged', unit, techById: CORE.techById })).toEqual({ count: 1, bloodlinesCompensated: false });
    expect(computeEffectiveMissing(rank, row, { axis: 'ranged', unit, techById: CORE.techById, goldState: 'none' })).toEqual({
      count: 0,
      bloodlinesCompensated: false,
    });
    const franks = rankFor(569, 4);
    const franksRow = franks.rank.rows.find((x) => x.civ === 'Franks')!;
    const bloodlinesOpts = { axis: 'cavalry' as const, unit: franks.unit, techById: CORE.techById };
    expect(computeEffectiveMissing(franks.rank, franksRow, bloodlinesOpts)).toEqual({ count: 0, bloodlinesCompensated: true });
    expect(computeEffectiveMissing(franks.rank, franksRow, { ...bloodlinesOpts, goldState: 'none' })).toEqual({ count: 0, bloodlinesCompensated: true });
    expect(a4None.civs.Poles!.axes.cavalry.gaps).toContain('缺骑兵钢甲');
    expect(a4None.civs.Persians!.axes.ranged.gaps).toContain('缺护腕');
    expect(a4None.civs.Byzantines!.axes.infantry.gaps).toContain('缺鼓风炉');
    expect(a4None.civs.Goths!.axes.infantry.gaps).toContain('缺步兵钢甲');
    expect(a4None.civs.Tupi!.axes.ranged.gaps).toContain('缺扳指');
    expect(a4Full.civs.Poles!.axes.cavalry.gaps).toContain('缺骑兵钢甲');
  });
});

describe('Issue 1817 AC-3 no-gold coverage core-slot repair', () => {
  it('restores Persian core quality while preserving low-tier degradation and single-branch breadth loss', () => {
    const rangedCore = ALL_MIL_BRANCHES.ranged.filter((x) => x.core);
    const persian = computeNoneCoverage('ranged', 4, rangedCore, [branch('rng_foot', 24, 9.191), branch('rng_skirm', 6, 2.639)]);
    expect(persian).toBeCloseTo(8.16, 3);
    const single = computeNoneCoverage('ranged', 4, rangedCore, [branch('rng_skirm', 185, 9)]);
    expect(single).toBeCloseTo(7.5, 3);
    const turks = computeNoneCoverage('ranged', 4, rangedCore, [branch('rng_skirm', 7, 1.983)]);
    expect(turks).toBeCloseTo(1.033, 3);
    const cavCore = ALL_MIL_BRANCHES.cavalry.filter((x) => x.core);
    const teutons = computeNoneCoverage('cavalry', 4, cavCore, [branch('cav_light', 448, 2.69)]);
    expect(teutons).toBeCloseTo(1.401, 3);
    const malay = computeNoneCoverage(
      'infantry',
      4,
      ALL_MIL_BRANCHES.infantry.filter((x) => x.core),
      [branch('inf_militia', 473, 9.5), branch('inf_spear', 359, 5.19)],
    );
    expect(malay).toBeGreaterThan(8.7);
  });
});

describe('Issue 1817 AC-4 cross-axis no-gold scale and hard civilization oracles', () => {
  it('locks 17-civilization imperial benchmarks, ladder order, density, and positive-delta convergence', () => {
    const score = (en: string, axis: 0 | 1 | 2) => a4None.civs[en]!.scores[axis]!;
    const expected: Record<string, [number, number, number]> = {
      Magyars: [9.6, 4.6, 3.1],
      Poles: [9.1, 4.1, 3.2],
      Malay: [3.9, 4.6, 9.0],
      Persians: [6.6, 9.0, 2.5],
      Bulgarians: [8.6, 4.2, 5.7],
      Incas: [0, 8.4, 7.6],
      Jurchens: [8.1, 4.4, 4.2],
      Berbers: [8.0, 6.8, 3.2],
      Japanese: [3.7, 4.6, 8.0],
      Lithuanians: [7.9, 5.0, 5.6],
      Tupi: [0, 7.8, 4.1],
      Byzantines: [4.8, 5.7, 7.7],
      Slavs: [6.6, 2.0, 7.6],
      Goths: [3.9, 4.4, 7.5],
      Muisca: [0, 7.2, 2.5],
      Vietnamese: [4.8, 6.5, 3.9],
      Mayans: [0, 5.7, 5.7],
    };
    for (const [en, scores] of Object.entries(expected)) expect(a4None.civs[en]!.scores.slice(0, 3), en).toEqual(scores);
    const peaks = Object.entries(a4None.civs)
      .map(([en, entry]) => ({ en, peak: Math.max(...entry.scores.slice(0, 3)) }))
      .sort((a, b) => b.peak - a.peak || a.en.localeCompare(b.en));
    expect(peaks.slice(0, 5).map((x) => x.en)).toEqual(['Magyars', 'Poles', 'Malay', 'Persians', 'Bulgarians']);
    expect(peaks[4]!.peak).toBeGreaterThan(peaks[5]!.peak);
    expect(score('Persians', 1) - score('Tupi', 1)).toBeCloseTo(1.2, 5);
    expect(score('Slavs', 2) - score('Spanish', 2)).toBeGreaterThanOrEqual(1.2);
    expect(score('Mayans', 1) - score('Spanish', 1)).toBeGreaterThanOrEqual(0.8);
    expect(score('Mayans', 1)).toBeLessThan(score('Vietnamese', 1));
    expect(score('Magyars', 0)).toBeGreaterThan(score('Poles', 0));
    expect(score('Poles', 0)).toBeGreaterThan(score('Bulgarians', 0));
    expect(score('Bulgarians', 0)).toBeGreaterThan(score('Jurchens', 0));
    expect(score('Jurchens', 0)).toBeGreaterThanOrEqual(score('Berbers', 0));
    expect(score('Berbers', 0)).toBeGreaterThanOrEqual(score('Lithuanians', 0));
    expect(score('Lithuanians', 0)).toBeGreaterThan(score('Spanish', 0));
    expect(score('Persians', 1)).toBeGreaterThan(score('Incas', 1));
    expect(score('Incas', 1)).toBeGreaterThan(score('Tupi', 1));
    expect(score('Tupi', 1)).toBeGreaterThan(score('Muisca', 1));
    expect(score('Muisca', 1)).toBeGreaterThanOrEqual(score('Berbers', 1));
    expect(score('Byzantines', 1)).toBeGreaterThan(score('Spanish', 1));
    expect(score('Malay', 2)).toBeGreaterThan(score('Japanese', 2));
    expect(score('Japanese', 2)).toBeGreaterThan(score('Byzantines', 2));
    expect(score('Byzantines', 2)).toBeGreaterThan(score('Goths', 2));
    expect(score('Spanish', 2)).toBeGreaterThanOrEqual(5);
    expect(score('Lithuanians', 2)).toBeGreaterThanOrEqual(5);

    for (const axis of [0, 1, 2] as const) {
      const vals = Object.values(a4None.civs)
        .map((entry) => entry.scores[axis]!)
        .filter((x) => x > 0);
      let maxCount = 0;
      for (let start = 0; start <= 80; start++) {
        maxCount = Math.max(maxCount, vals.filter((x) => x >= start / 10 - 1e-9 && x <= (start + 20) / 10 + 1e-9).length);
      }
      expect(maxCount / vals.length, `density ${axis}`).toBeLessThan(0.8);
    }
    expect(a4None.civs.Italians!.deltas![0]).toBe(0);
    expect(a4None.civs.Wu!.deltas![0]).toBe(0);
    expect(a4None.civs.Varangians!.deltas![0]).toBe(-0.4);
    expect(a4None.civs.Magyars!.deltas![0]).toBe(-0.2);
    let positive = 0;
    let largePositive = 0;
    for (const entry of Object.values(a4None.civs)) {
      for (const index of [0, 1, 2] as const) {
        const delta = entry.deltas![index] ?? 0;
        if (delta > 0) positive++;
        if (delta >= 1) largePositive++;
      }
    }
    expect(positive).toBe(19);
    expect(largePositive).toBe(13);
  });
});

describe('Issue 1817 AC-5 slice invariants, rubric, and byte-stable boundaries', () => {
  it('locks zero NaN, all 1176 delta identities, non-military hashes, and byte-stable naval payloads', () => {
    const nonMilHashes: Record<(typeof landFiles)[number], string> = {
      'civ_evaluation.json': 'a67b1f7df083627ca49ef5eaab21a943670d35b385ee2f20fd5fde0988acad85',
      'civ_evaluation_a4_none.json': '21b8ed97ca48236b7124113c3f9e4ba8740fcd839f4978bae0ba412fa3859ccd',
      'civ_evaluation_a3_full.json': '9ffc357569ee4cecd511262bb1efe4b1eea56688160cc38b5d94fe7f6fcc2d63',
      'civ_evaluation_a3_none.json': '6251c1eac2ed636fc6c02820f355c900afb3a3a658bc0da31b5ce4c0f6765995',
      'civ_evaluation_a2_full.json': '162a2dcc7ae85a68fddc276a55748b35fa7bbb78e323c61901f328b7ece814e9',
      'civ_evaluation_a2_none.json': 'f8d3950c639739975647f6b7527dac9c63d21b64bf3e2deee3ed7da2a54009c4',
    };
    for (const file of landFiles) {
      const data = land[file]!;
      for (const entry of Object.values(data.civs)) {
        expect(entry.scores.every(Number.isFinite), `${file} finite scores`).toBe(true);
        expect(
          (entry.deltas ?? []).every((x) => x === null || Number.isFinite(x)),
          `${file} finite deltas`,
        ).toBe(true);
      }
      expect(sha256(nonMilitaryProjection(data)), file).toBe(nonMilHashes[file]);
    }
    let deltaCells = 0;
    for (const [fullFile, noneFile] of [
      ['civ_evaluation.json', 'civ_evaluation_a4_none.json'],
      ['civ_evaluation_a3_full.json', 'civ_evaluation_a3_none.json'],
      ['civ_evaluation_a2_full.json', 'civ_evaluation_a2_none.json'],
    ] as const) {
      const full = land[fullFile]!;
      const none = land[noneFile]!;
      for (const [civ, entry] of Object.entries(none.civs)) {
        for (const [index, axis] of none.axes.entries()) {
          deltaCells++;
          const fullAxis = full.civs[civ]!.axes[axis.key];
          const noneAxis = entry.axes[axis.key];
          const expected = fullAxis.status === 'ok' && noneAxis.status === 'ok' ? Math.round((noneAxis.score - fullAxis.score) * 10) / 10 : null;
          expect(entry.deltas![index] ?? null, `${noneFile}:${civ}:${axis.key}`).toBe(expected);
        }
      }
    }
    expect(deltaCells).toBe(1176);
    const navalHashes: Record<string, string> = {
      'civ_evaluation_naval_a4.json': 'ffe08f7329f6b92b34aa4b91feffea86926d455c20be50e143af91d77e99a2f6',
      'civ_evaluation_naval_a3.json': 'e0e758d72683bc5fb5c4d1ac34dec602db0f8b753729a1730dc21f6ab780d13f',
      'civ_evaluation_naval_a2.json': '7abae25e2ff001457ef53c60c7f89ae109fb8a5f72e19ab1790bea633976449d',
    };
    for (const [file, hash] of Object.entries(navalHashes)) {
      const raw = readFileSync(`data/game/${file}`, 'utf8');
      expect(sha256(raw), file).toBe(hash);
      expect(formatCivEvaluationJson(JSON.parse(raw)), `${file} deterministic`).toBe(raw);
    }
  });

  it('keeps the four-card rubric contract and updates only the third card body', () => {
    const rubric = buildLandRubric('188329', '2026-10-28', { age: 4, goldState: 'none', theater: 'land' });
    expect(rubric.cards.map((card) => card.title)).toEqual([
      '1. 数据来源与非胜率声明',
      '2. 陆海解耦与 3 档时代门控',
      '3. 军事聚合与后期缺金口径',
      '4. 空轴标注与非贸易金流边界',
    ]);
    const body = rubric.cards[2]!.body;
    expect(body).toContain('纳入溅射范围与常规多发弹丸估算（攻城轴同步计入反单位与拆建筑项');
    expect(body).toContain('不再对已在面板折算的常规攻防缺科二次扣分');
    expect(body).toContain('融合本轴无金生态与满金物理跨轴锚定');
    expect(body).toContain('表格与证据卡以 + / − / 0.0 标出较同年代黄金充足态的相对变化');
    expect(body).not.toMatch(/[\u2190-\u21FF]/u);
    expect(body).not.toContain('剪刀差');
    expect(body).not.toContain('权力窗口');
    expect(body).not.toContain('极化度');
  });
});
