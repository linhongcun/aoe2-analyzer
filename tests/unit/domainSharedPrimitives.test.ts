import { describe, expect, it } from 'vitest';
import * as civRankShared from '../../src/domain/civRankShared';
import * as dashboardRank from '../../src/domain/dashboardRank';
import {
  civZhOf, clamp, costTotal, emptyCost, finiteOr, fmtFixed, fmtSignedFixed, fmtSignedTrim,
  fmtTrim, MINUS, normalizeCost, normalizeZero, RESOURCE_KEYS, round2, roundTo, toDisplayMinus,
} from '../../src/domain/shared/formatNumbers';
import {
  asSearchParams, encodeCompactParams, parseBoolParam, parseEnumParam, parseIdListParam, parseIntInRange, parseIntParam,
} from '../../src/shared/utils/queryCodec';
import {
  buildGridRingPaths, buildRadarSegments, buildRadarVertices, buildRegularPolygonPath,
  clampAxisRatio, polarPoint, type RadarPolygonSpec,
} from '../../src/domain/shared/radarGeometry';
import {
  cmpNum, collapseRankingSummary, computeChampions, computeRankAgeBounds, extractCommonRankTags,
  filterRankRows, formatAvgFromSum10, formatSignedAvgDelta, formatSignedTenth, formatTenth,
  isRankBestCell, makeMissingTechList, rankCompetition, sliceTopWithTies, sortRankRows,
  splitMechTagSegments, sumTenths, toTenth, uniqueBy,
} from '../../src/domain/shared/rankViewHelpers';

describe('domain/shared/formatNumbers', () => {
  it('normalizes zero, rounds, clamps, formats signed/trimmed/fixed values and costs', () => {
    expect(Object.is(normalizeZero(-0), 0)).toBe(true);
    expect(normalizeZero(-3.5)).toBe(-3.5);
    expect([finiteOr(42), finiteOr(Number.NaN, 7), finiteOr(Number.POSITIVE_INFINITY, -1)]).toEqual([42, 7, -1]);
    expect([roundTo(1.2345, 2), roundTo(-0.001, 2), roundTo(Number.NaN, 2), round2(3.456)]).toEqual([1.23, 0, 0, 3.46]);
    expect(round2(-1.797693134862316e+306)).toBe(-1.797693134862316e+306);
    expect(Number.isFinite(round2(-1.797693134862316e+306))).toBe(true);
    expect(Object.is(round2(-0.0001), 0)).toBe(true);
    expect([clamp(5, 0, 10), clamp(-2, 0, 10), clamp(20, 0, 10), clamp(5, 10, 0), clamp(Number.NaN, 2, 8), clamp(Infinity, 2, 8)]).toEqual([
      5, 0, 10, 5, 2, 8,
    ]);

    expect(MINUS).toBe('\u2212');
    expect([fmtTrim(12.3), fmtTrim(12.0), fmtTrim(-0.001, 2), fmtTrim(1.2345, 3), fmtTrim(Number.NaN)]).toEqual(['12.3', '12', '0', '1.235', '—']);
    expect([fmtFixed(12.3, 2), fmtFixed(-0.001, 2), fmtFixed(Number.POSITIVE_INFINITY, 2)]).toEqual(['12.30', '0.00', '—']);
    expect([fmtSignedTrim(1.5), fmtSignedTrim(-1.5), fmtSignedTrim(-0.001), fmtSignedTrim(Number.NaN)]).toEqual(['+1.5', `${MINUS}1.5`, '0', '—']);
    expect([fmtSignedFixed(1.5, 2), fmtSignedFixed(-1.5, 2), fmtSignedFixed(-0.001, 2), fmtSignedFixed(Number.NaN, 1)]).toEqual([
      '+1.50', `${MINUS}1.50`, '0.00', '—',
    ]);
    expect([toDisplayMinus('-3.5'), toDisplayMinus('-0'), toDisplayMinus('-0.00%')]).toEqual([`${MINUS}3.5`, '0', '0.00%']);
    expect([civZhOf('Franks'), civZhOf('UnknownCiv')]).toEqual(['法兰克', 'UnknownCiv']);

    expect(RESOURCE_KEYS).toEqual(['Food', 'Wood', 'Gold', 'Stone']);
    const zero = emptyCost();
    zero.Food = 99;
    expect(emptyCost()).toEqual({ Food: 0, Wood: 0, Gold: 0, Stone: 0 });
    expect(normalizeCost({ Food: 60, Gold: 75, Extra: 999, Wood: Number.NaN })).toEqual({ Food: 60, Wood: 0, Gold: 75, Stone: 0 });
    expect(normalizeCost(null)).toEqual({ Food: 0, Wood: 0, Gold: 0, Stone: 0 });
    expect([costTotal({ Food: 60, Gold: 75, Extra: 100 }), costTotal(undefined), costTotal({ Wood: Number.NaN, Stone: 50 })]).toEqual([135, 0, 50]);
  });
});

describe('domain/shared/radarGeometry', () => {
  it('computes polar points, regular polygons, grid rings, vertices, ring segments and axis clamping', () => {
    expect([polarPoint(120, 112, 80, 0, 6), polarPoint(120, 112, 0, 3, 6), polarPoint(120, 112, 80, 0, 0)]).toEqual([
      [120, 32], [120, 112], [120, 112],
    ]);
    const hex = buildRegularPolygonPath(100, 100, 50, 6);
    expect([hex.startsWith('M 100 50 L '), hex.endsWith(' Z'), buildRegularPolygonPath(100, 100, 50, 2)]).toEqual([true, true, '']);

    const ringsArr = buildGridRingPaths(100, 100, 80, 7, [0.25, 0.5, 1]);
    const ringsCount = buildGridRingPaths(100, 100, 80, 7, 4);
    expect([ringsArr.length, ringsCount.length, buildGridRingPaths(100, 100, 0, 6, 4).length, ringsArr[2] === ringsCount[3]]).toEqual([3, 4, 0, true]);

    const spec: RadarPolygonSpec = { cx: 100, cy: 100, radius: 50, sides: 4 };
    const verts = buildRadarVertices(spec, [1, null, 0.5, 1.4]);
    expect(verts.map((v) => [v.index, v.plottable, v.ratio])).toEqual([[0, true, 1], [1, false, null], [2, true, 0.5], [3, true, 1]]);
    expect([verts[0]!.x, verts[0]!.y, verts[2]!.x, verts[2]!.y]).toEqual([100, 50, 100, 125]);

    const fullPts: readonly [number, number][] = [[10, 0], [20, 10], [10, 20], [0, 10]];
    expect(buildRadarSegments(fullPts)).toEqual([{ axisIndices: [0, 1, 2, 3], d: 'M 10 0 L 20 10 L 10 20 L 0 10 Z', closed: true }]);
    // Wraps 5 -> 0 across seam and skips isolated vertex 2
    const sixWithGaps: (readonly [number, number] | null)[] = [[10, 0], null, [20, 10], null, [5, 15], [0, 5]];
    expect(buildRadarSegments(sixWithGaps)).toEqual([{ axisIndices: [4, 5, 0], d: 'M 5 15 L 0 5 L 10 0', closed: false }]);
    expect(buildRadarSegments(fullPts, [0, 2])).toEqual([]);
    expect(buildRadarSegments(fullPts, [0, 3])).toEqual([{ axisIndices: [3, 0], d: 'M 0 10 L 10 0', closed: false }]);

    expect([
      clampAxisRatio(6, 12),
      clampAxisRatio(15, 12),
      clampAxisRatio(-2, 12),
      clampAxisRatio(0, 12),
      clampAxisRatio(5, 0),
      clampAxisRatio(Number.NaN, 12),
    ]).toEqual([
      { ratio: 0.5, clampKind: null, exceedsPeak: false },
      { ratio: 1, clampKind: 'high', exceedsPeak: true },
      { ratio: 0, clampKind: 'negative', exceedsPeak: false },
      { ratio: 0, clampKind: null, exceedsPeak: false },
      { ratio: 0, clampKind: null, exceedsPeak: false },
      { ratio: 0, clampKind: null, exceedsPeak: false },
    ]);
  });
});

describe('domain/shared/rankViewHelpers & backward-compatible shims', () => {
  type Col = 'hp' | 'atk' | 'totalCost';
  interface Row { civ: string; civZh: string; hp: number; atk: number | null; totalCost: number; tags: string[]; }
  const q = (_col: Col, v: number) => Math.round(v * 100) / 100;
  const rows: Row[] = [
    { civ: 'Franks', civZh: '法兰克', hp: 192, atk: 18, totalCost: 135, tags: ['A', 'B'] },
    { civ: 'Britons', civZh: '不列颠', hp: 160, atk: null, totalCost: 135, tags: ['A', 'C'] },
    { civ: 'Persians', civZh: '波斯', hp: 160, atk: 18, totalCost: 120, tags: ['A'] },
  ];

  it('computes age bounds, sorting, filtering, champions, tags, dedup and missing techs', () => {
    expect([computeRankAgeBounds([2, 3, 3], 3), computeRankAgeBounds([], 5)]).toEqual([
      { minAge: 2, standardAge: 3, availableAges: [2, 3, 4] },
      { minAge: 4, standardAge: 4, availableAges: [4] },
    ]);
    expect([
      sortRankRows(rows, 'atk', 'desc', q).map((r) => r.civ),
      sortRankRows(rows, 'hp', 'desc', q).map((r) => r.civ),
      sortRankRows(rows, 'civ', 'asc', q).map((r) => r.civ),
      cmpNum(10, 10 + 1e-8, 'desc'),
    ]).toEqual([['Franks', 'Persians', 'Britons'], ['Franks', 'Persians', 'Britons'], ['Britons', 'Franks', 'Persians'], 0]);

    const entity = { zh: '圣骑士', civs: ['Franks', 'Persians', 'Teutons'] };
    expect([
      filterRankRows(rows, 'flk', entity, 3, '训练').rows.map((r) => r.civ),
      filterRankRows(rows, '条顿', entity, 3, '训练').emptyMessage,
      filterRankRows(rows, '阿兹特克', entity, 3, '训练').emptyMessage,
      filterRankRows(rows, 'zzz', entity, 3, '训练').emptyMessage,
    ]).toEqual([['Franks'], '条顿在城堡时代不能训练圣骑士。', '阿兹特克不能训练圣骑士。', '没有匹配「zzz」的文明。']);

    const meta: Record<Col, { championLabel: string; bestDir: 'asc' | 'desc' }> = {
      hp: { championLabel: '最高生命', bestDir: 'desc' },
      atk: { championLabel: '最高攻击', bestDir: 'desc' },
      totalCost: { championLabel: '最低造价', bestDir: 'asc' },
    };
    const summary = computeChampions(rows, ['hp', 'atk', 'totalCost'], meta, q, (_c, v) => String(v));
    expect(summary.champions.map((c) => [c.col, c.civs.map((x) => x.civ)])).toEqual([['hp', ['Franks']], ['totalCost', ['Persians']]]);
    expect([isRankBestCell(summary.bestValues, 'hp', 192, q), isRankBestCell(summary.bestValues, 'atk', 18, q)]).toEqual([true, false]);

    const cloned = rows.map((r) => ({ ...r, tags: [...r.tags] }));
    expect(extractCommonRankTags(cloned, (r) => r.tags, (r, next) => { r.tags = next; })).toEqual(['A']);
    expect(cloned.map((r) => r.tags)).toEqual([['B'], ['C'], []]);
    expect(splitMechTagSegments('未计入：践踏 · 充能')).toEqual([
      { text: '未计入：', spaceAfter: false }, { text: '践踏 ·', spaceAfter: true }, { text: '充能', spaceAfter: false },
    ]);
    expect(uniqueBy([{ k: 'a', v: 1 }, { k: 'b', v: 2 }, { k: 'a', v: 3 }], (x) => x.k)).toEqual([{ k: 'a', v: 1 }, { k: 'b', v: 2 }]);
    expect(makeMissingTechList([{ id: 1, zh: '血统', age: 2 }, { id: 2, zh: '畜牧', age: 3 }], (t) => t.id === 1)).toEqual([
      { id: 2, zh: '畜牧', age: 3 },
    ]);
  });

  it('computes competition ranking, top-with-ties, summary collapse and preserves legacy shims', () => {
    const items = [
      { id: 'a', score: 90 }, { id: 'b', score: 80 }, { id: 'c', score: 80 }, { id: 'd', score: 70 },
      { id: 'e', score: 70 }, { id: 'f', score: 70 }, { id: 'g', score: 70 },
    ];
    const ranked = rankCompetition(items, (x) => x.score, (a, b) => b.score - a.score || a.id.localeCompare(b.id));
    expect(ranked.map((r) => [r.item.id, r.rank, r.tied])).toEqual([
      ['a', 1, false], ['b', 2, true], ['c', 2, true], ['d', 4, true], ['e', 4, true], ['f', 4, true], ['g', 4, true],
    ]);
    expect(sliceTopWithTies(ranked, 2).map((r) => r.item.id)).toEqual(['a', 'b', 'c']);

    const collapsed = collapseRankingSummary(ranked, { limit: 6, maxInlineTie: 3 });
    expect([collapsed.rows.map((r) => r.item.id), collapsed.baselineGroup?.rank, collapsed.baselineGroup?.count, collapsed.total]).toEqual([
      ['a', 'b', 'c'], 4, 4, 7,
    ]);
    expect([
      toTenth(7.35), sumTenths([7.3, 8.2]), formatTenth(73), formatSignedTenth(-12), formatSignedTenth(0),
      formatAvgFromSum10(420, 6), formatSignedAvgDelta(-70, 7), formatSignedAvgDelta(0, 7),
    ]).toEqual([74, 155, '7.3', `${MINUS}1.2`, '0.0', '7.00', `${MINUS}1.00`, '0.00']);
    expect([
      civRankShared.computeRankAgeBounds === computeRankAgeBounds,
      civRankShared.fmtTrim === fmtTrim,
      dashboardRank.rankCompetition === rankCompetition,
      dashboardRank.sliceTopWithTies === sliceTopWithTies,
    ]).toEqual([true, true, true, true]);
  });
});

describe('shared/utils/queryCodec', () => {
  it('parses ints, enums, id lists, booleans and encodes compact deterministic queries', () => {
    expect([
      parseIntParam('3', 1, 4, 2), parseIntParam(' 4 ', 1, 4, 2), parseIntParam('9', 1, 4, 2),
      parseIntParam('9', 1, 4, 2, { clamp: true }), parseIntParam('-5', 1, 4, 2, { clamp: true }),
      parseIntParam('3.5', 1, 4, 2), parseIntParam(null, 1, 4, 2),
    ]).toEqual([3, 4, 2, 4, 1, 2, 2]);
    expect(Object.is(parseIntParam('-0', -10, 10, 0), 0)).toBe(true);
    expect(Object.is(parseIntInRange('-0', -10, 10), 0)).toBe(true);

    const modes = ['land', 'naval'] as const;
    expect([
      parseEnumParam('naval', modes, 'land'), parseEnumParam(' land ', new Set(modes), 'naval'),
      parseEnumParam('air', modes, 'land'), parseEnumParam(undefined, modes, 'land'),
    ]).toEqual(['naval', 'land', 'land', 'land']);

    expect([
      parseIdListParam('211, 47, 211, abc, 0, -3, 99'),
      parseIdListParam('211,47,99', 2),
      parseIdListParam('211.47.99', undefined, { sep: '.', sort: true }),
      parseIdListParam(''), parseIdListParam(null), parseIdListParam('1,2', 0),
    ]).toEqual([[211, 47, 99], [211, 47], [47, 99, 211], [], [], []]);

    expect([
      parseBoolParam('1', false), parseBoolParam('TRUE', false), parseBoolParam('yes', false),
      parseBoolParam('0', true), parseBoolParam('off', true), parseBoolParam('maybe', true), parseBoolParam(null, false),
    ]).toEqual([true, true, true, false, false, true, false]);
    expect(asSearchParams('?a=1&b=2').get('b')).toBe('2');

    const query = encodeCompactParams([
      { key: 'z', value: 'x' },
      { key: 'age', value: 4, defaultValue: 4 },
      { key: 'civ', value: 'Franks', defaultValue: 'Generic' },
      { key: 'techs', value: [47, 211], defaultValue: [] },
      { key: 'flag', value: true, defaultValue: false },
      { key: 'empty', value: '' },
      { key: 'missing', value: null },
      { key: 'civ', value: 'Byzantines', defaultValue: 'Generic' },
    ]);
    expect(query).toBe('civ=Byzantines&flag=1&techs=47%2C211&z=x');
    expect(encodeCompactParams([{ key: 'b', value: 2 }, { key: 'a', value: 1 }], { sortKeys: false, leadingQuestionMark: true })).toBe('?b=2&a=1');
    expect(encodeCompactParams([{ key: 'age', value: 4, defaultValue: 4 }], { leadingQuestionMark: true })).toBe('');
  });
});
