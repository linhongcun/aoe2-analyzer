/**
 * Generated 6-land & 3-naval slice benchmarks, 504 no-gold cells, 1,176 deltas,
 * 16-civ/19-line bonus union, 6-land full diagnostic monk+eco hashes,
 * and 9-file slim runtime JSON SHA-256 / dead-field / memory-equivalence locks.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  buildAllLandEvaluations,
  buildAllNavalEvaluations,
  civEvaluationDestForSlice,
  civEvaluationNavalDestForAge,
  formatCivEvaluationJson,
  loadCivEvalContext,
  slimCivEvaluation,
  slimNavalEvaluation,
} from '../../scripts/civ_evaluation_lib';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import {
  bonusTargetMinAge,
  isBonusActiveAtAge,
  isBonusTargetAvailableAtAge,
  isEarlyMilitaryBonusActiveAtAge,
} from '../../src/domain/civEvaluationMilitaryEvidence';
import { matchingLandAxisBonusRules } from '../../src/domain/civEvaluationPool';
import {
  ALL_LAND_SLICES,
  ALL_NAVAL_SLICES,
  landSliceFilename,
  landSliceKey,
  navalSliceFilename,
  navalSliceKey,
  type CivEvaluationData,
  type CivEvaluationRuntimeData,
  type LandEvalSliceKey,
  type MilAxisKey,
  type NavalEvaluationRuntimeData,
  type UnitRankCache,
} from '../../src/domain/civEvaluationTypes';

const ctx = loadCivEvalContext();
const sharedCache: UnitRankCache = new Map();
const fullLand = buildAllLandEvaluations(ctx, sharedCache);
const fullNaval = buildAllNavalEvaluations(ctx, sharedCache);
const { a4_full: a4Full, a4_none: a4None, a3_full: a3Full, a3_none: a3None, a2_full: a2Full, a2_none: a2None } = fullLand;

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

function max2PtDensity(values: readonly number[]): number {
  let max = 0;
  for (let lo = 0; lo <= 80; lo++) {
    const c = values.filter((v) => v >= lo / 10 - 1e-9 && v <= (lo + 20) / 10 + 1e-9).length;
    if (c > max) max = c;
  }
  return max / values.length;
}

const SLIM_SHA256_LOCK: readonly [string, string][] = [
  ['civ_evaluation.json', 'e19594f5c8bcfa2fc558d91393ca44efc0be4141cf411457f1a18683110ac949'],
  ['civ_evaluation_a4_none.json', '324d20667817fd42a4acfd1e77ae40ad35c0710ca5dc3762b4fa9af062e067d7'],
  ['civ_evaluation_a3_full.json', 'bed3ed3f81403a81a305927be684a070bcc8b3a81775d86ce5d8f2312d0b2b65'],
  ['civ_evaluation_a3_none.json', '1c353c4b06523b89a87596f15f3ac491025fdb7f8a532d1f7c6d87dee762a55f'],
  ['civ_evaluation_a2_full.json', 'ecebe6d88f8ee26d3052c8c9fc214dc6b65e4b2796a3d78c2d827ed5400a745e'],
  ['civ_evaluation_a2_none.json', 'f9ef1c5b76156a32fc577f18e5729b8e5b014119d1371bb666c9e909ef84ea92'],
  ['civ_evaluation_naval_a4.json', 'd64afc080ec970f8efd70aa4a482a24efbad5a37ab5818f8660a70015555b49d'],
  ['civ_evaluation_naval_a3.json', 'c6df5da54a74627484ae10288eaee952650ad6963274ee7c0c89d1f5bc7bb614'],
  ['civ_evaluation_naval_a2.json', '4eee8cf89c354032441a70421733b0cb2d49dc1bd8d3d8c6c4f4be9af7cc76f3'],
];

const DEAD_KEYS = [
  'rubric',
  'deltas',
  'bonuses',
  'factors',
  'gaps',
  'unmodeled',
  'emptyReason',
  'nonTradeGold',
  'defenseCheck',
  'ownedTechs',
  'missingTechs',
  'freeGoldTechs',
  'gatherTotal',
  'summary',
  'regional',
  'unique',
] as const;

describe('Generated 6-land & 3-naval slice benchmarks, 504 no-gold cells, 1176 deltas & slim runtime locks', () => {
  it('locks headline no-gold & economy benchmarks, obsolete early-unlock filtering, 55/504 positive edges & 1176 deltas', () => {
    const milOracles: Record<string, [number, number, number]> = {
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
      Bohemians: [2.7, 3.2, 6.0],
      Armenians: [3.7, 3.9, 5.7],
      Bengalis: [5.9, 4.4, 4.2],
    };
    for (const [en, scores] of Object.entries(milOracles)) expect(a4None.civs[en]!.scores.slice(0, 3), en).toEqual(scores);

    const ecoOracles: Record<string, [number, number]> = {
      Armenians: [4.3, 1.5],
      Bengalis: [8.5, 9.1],
      Khmer: [7.2, 7.2],
      Burgundians: [9.5, 9.6],
      Hindustanis: [9.0, 7.1],
      Chinese: [9.5, 8.5],
      Bohemians: [9.1, 4.3],
      Poles: [6.3, 5.6],
      Vietnamese: [4.9, 7.5],
      Portuguese: [7.5, 8.4],
      Georgians: [3.7, 3.1],
    };
    for (const [en, [full, none]] of Object.entries(ecoOracles)) {
      expect([a4Full.civs[en]!.axes.economy.score, a4None.civs[en]!.axes.economy.score], en).toEqual([full, none]);
    }
    expect([
      a2Full.civs.Saxons!.axes.economy.score,
      a3Full.civs.Saxons!.axes.economy.score,
      a4Full.civs.Saxons!.axes.economy.score,
      a2None.civs.Saxons!.axes.economy.score,
      a3None.civs.Saxons!.axes.economy.score,
      a4None.civs.Saxons!.axes.economy.score,
    ]).toEqual([3.7, 3.7, 4.4, 3.3, 3.6, 4.0]);
    for (const [key, data] of Object.entries(fullLand) as [LandEvalSliceKey, CivEvaluationData][]) {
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
          if (d > 0) {
            totalPos++;
            if (slice === a4None) {
              impPos++;
              if (d >= 1) impLarge++;
            }
          }
        }
      }
    }
    expect([cells, totalPos, impPos, impLarge]).toEqual([504, 55, 20, 13]);

    expect(a3Full.civs.Bohemians!.axes.ranged.bonuses.join(' ')).toContain('在城堡时代可使用化学和火枪手');
    expect(a4Full.civs.Bohemians!.axes.ranged.bonuses.join(' ')).not.toContain('在城堡时代可使用化学');
    expect(a4Full.civs.Armenians!.axes.infantry.bonuses.join(' ')).toContain('独特科技「费雷特斯」');
    expect(a4Full.civs.Armenians!.axes.infantry.bonuses.join(' ')).not.toContain('提前一个时代');

    for (const [key, data] of Object.entries(fullLand) as [LandEvalSliceKey, CivEvaluationData][]) {
      expect(Object.keys(data.civs), key).toHaveLength(56);
      const ecoVals = Object.values(data.civs).map((e) => e.axes.economy.score);
      const sorted = [...ecoVals].sort((a, b) => b - a);
      expect(sorted[0]! - sorted[1]!, key).toBeLessThanOrEqual(0.8);
      expect(max2PtDensity(ecoVals), key).toBeLessThan(0.8);
      for (const entry of Object.values(data.civs)) {
        expect(entry.scores.every((v) => Number.isFinite(v) && v >= 0 && v <= 10), key).toBe(true);
      }
    }
    let deltaCells = 0;
    for (const [full, none] of [
      [a4Full, a4None],
      [a3Full, a3None],
      [a2Full, a2None],
    ] as const) {
      for (const [en, entry] of Object.entries(none.civs)) {
        for (const [i, ax] of none.axes.entries()) {
          deltaCells++;
          const expected =
            full.civs[en]!.axes[ax.key].status === 'ok' && entry.axes[ax.key].status === 'ok'
              ? Math.round((entry.axes[ax.key].score - full.civs[en]!.axes[ax.key].score) * 10) / 10
              : null;
          expect(entry.deltas![i] ?? null).toBe(expected);
        }
      }
    }
    expect(deltaCells).toBe(1176);
  });

  it.each<[string, string]>(SLIM_SHA256_LOCK.map((x) => [x[0], x[1]]))(
    'locks slim runtime payload SHA-256, canonical formatting & zero dead fields for %s',
    (file, hash) => {
      const raw = readFileSync(`data/game/${file}`, 'utf8');
      const parsed = JSON.parse(raw) as CivEvaluationRuntimeData | NavalEvaluationRuntimeData;
      expect(sha256(raw)).toBe(hash);
      expect(formatCivEvaluationJson(parsed)).toBe(raw);
      for (const dead of DEAD_KEYS) expect(raw.includes(`"${dead}"`), `${file}:${dead}`).toBe(false);
    },
  );

  it('verifies 56-civ equivalence between slim disk snapshots and full in-memory projections across all 9 slices', () => {
    let slots = 0;
    for (const s of ALL_LAND_SLICES) {
      const k = landSliceKey(s.age, s.goldState);
      const disk = JSON.parse(readFileSync(civEvaluationDestForSlice(s), 'utf8')) as CivEvaluationRuntimeData;
      const mem = slimCivEvaluation(fullLand[k]);
      expect(disk, landSliceFilename(s.age, s.goldState)).toEqual(mem);
      for (const c of civs) {
        for (const ax of ['cavalry', 'ranged', 'infantry', 'siege', 'monk', 'defense', 'economy'] as const) {
          slots++;
          const d = disk.civs[c.en]!.axes[ax];
          const m = fullLand[k].civs[c.en]!.axes[ax];
          expect([d.score, d.status]).toEqual([m.score, m.status]);
          if (ax !== 'defense' && ax !== 'economy') {
            const mf = fullLand[k].civs[c.en]!.axes[ax];
            if (d.status === 'ok') {
              const dl = (d as { lines?: { id: number; zh: string }[] }).lines!;
              expect(dl).toEqual([{ id: mf.lines[0]!.id, zh: mf.lines[0]!.zh }]);
            } else {
              expect('lines' in d).toBe(false);
            }
          }
        }
      }
    }
    for (const s of ALL_NAVAL_SLICES) {
      const k = navalSliceKey(s.age);
      const disk = JSON.parse(readFileSync(civEvaluationNavalDestForAge(s.age), 'utf8')) as NavalEvaluationRuntimeData;
      const mem = slimNavalEvaluation(fullNaval[k]);
      expect(disk, navalSliceFilename(s.age)).toEqual(mem);
      for (const c of civs) {
        for (const ax of ['galley', 'fire', 'hulk', 'demo', 'siege_ship', 'water_eco'] as const) {
          slots++;
          expect([disk.civs[c.en]!.axes[ax].score, disk.civs[c.en]!.axes[ax].status]).toEqual([
            fullNaval[k].civs[c.en]!.axes[ax].score,
            fullNaval[k].civs[c.en]!.axes[ax].status,
          ]);
        }
      }
    }
    expect(slots).toBe(56 * (6 * 7 + 3 * 6));
  });

  it.each<[LandEvalSliceKey, string]>([
    ['a4_full', '83f2ddcdd3ab2af1bcddb75f5cc7a19c0d6ccfff08bc981a91b4ae354e02b5a2'],
    ['a4_none', 'c2f86936a341d823d3b3b04abbc0adbec11c36bfacd49639468751e90a174d96'],
    ['a3_full', '115738e551e9981cb3fdde03d64598febb78f440afcc7166b1bf06c618493937'],
    ['a3_none', '8f02af9618536df775fbecf4aa050c8daec400366a6646ef5aefcc1ecaa746f9'],
    ['a2_full', '3df199b7fbc2b891a2973e909658e3b594ab1092b0dcd41229224be687c08082'],
    ['a2_none', 'b0a9afd1a0c6f68df6998caef858f41b4531e5b2cd9fad7c7ec6555cf22b8fc2'],
  ])('locks full diagnostic monk+eco hash for land slice %s', (key, hash) => {
    const proj = JSON.stringify(
      Object.fromEntries(
        civs.map((c) => [
          c.en,
          {
            scores: [fullLand[key].civs[c.en]!.scores[4], fullLand[key].civs[c.en]!.scores[6]],
            deltas: [4, 6].map((i) => fullLand[key].civs[c.en]!.deltas?.[i] ?? null),
            axes: { monk: fullLand[key].civs[c.en]!.axes.monk, economy: fullLand[key].civs[c.en]!.axes.economy },
          },
        ]),
      ),
    );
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
    expect([added19.length, new Set(added19.map(([en]) => en)).size]).toEqual([19, 16]);
    const a4Rows = added19.filter(([en, , idx]) => !(en === 'Persians' && idx === 2));
    expect([a4Rows.length, new Set(a4Rows.map(([en]) => en)).size]).toEqual([18, 15]);
    for (const [en, ax, idx] of added19) {
      const line = civByEn.get(en)!.bon[idx]!;
      const present = Object.entries(fullLand)
        .filter(([, d]) => d.civs[en]!.axes[ax].bonuses.includes(line))
        .map(([k]) => k)
        .sort();
      expect(present.length, `${en}.${ax}[${idx}]`).toBeGreaterThan(0);
      if (en === 'Persians' && idx === 2) expect(present).toEqual(['a3_full', 'a3_none']);
      else if (en === 'Italians' && idx === 1) expect(present).toEqual(['a4_full', 'a4_none']);
      else expect(present, `${en}.${ax}[${idx}]`).toContain('a4_full');
    }
    for (const [en, ax] of [
      ['Malay', 'cavalry'], ['Chinese', 'infantry'], ['Jurchens', 'infantry'], ['Italians', 'infantry'], ['Magyars', 'infantry'],
    ] as const) {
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
    for (const [sk, data] of Object.entries(fullLand) as [LandEvalSliceKey, CivEvaluationData][]) {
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
