import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { civs, loadCore, loadTrees, type Core } from '../../src/data';
import type { CivEvaluationData, NavalEvaluationData } from '../../src/domain/civEvaluationTypes';
import {
  computeDominance,
  computeEarlyUnlocks,
  computeRangeBreakers,
  getCachedRangeCount,
  projectDominanceView,
  strictUniqueMode,
} from '../../src/domain/dashboardCeilings';
import { buildCeilingsDuelHref, computeModeMinTie, getCeilingsPool } from '../../src/domain/dashboardCeilingsPool';
import {
  formatAvgFromSum10,
  formatSignedAvgDelta,
  formatSignedTenth,
  formatTenth,
  rankCompetition,
  sliceTopWithTies,
  toTenth,
} from '../../src/domain/dashboardRank';
import {
  DASHBOARD_RESERVED_LABELS,
  dashboardLocationIsCurrent,
  dashboardTabSearch,
  resolveDashboardQuery,
  updateDashboardViewSearch,
  type DashboardViewMeta,
} from '../../src/domain/dashboardUrl';
import {
  computeAgeWindows,
  computeLandEcoCliff,
  computeNavalWindow,
  computeNoGoldEcoShift,
  computePolarization,
  computeScissorsRanking,
} from '../../src/domain/dashboardWindows';
import type { Trees } from '../../src/domain/types';
// @ts-expect-error 分层脚本为纯 JS 模块。
import { coreStaticViolations, parseImports, sourceFiles } from '../../scripts/check-layers.mjs';

const readLand = (f: string) => JSON.parse(readFileSync(`data/game/${f}`, 'utf8')) as CivEvaluationData;
const readNaval = (f: string) => JSON.parse(readFileSync(`data/game/${f}`, 'utf8')) as NavalEvaluationData;
const [a4Full, a4None, a3Full, a3None, a2Full, a2None] = [
  readLand('civ_evaluation.json'),
  readLand('civ_evaluation_a4_none.json'),
  readLand('civ_evaluation_a3_full.json'),
  readLand('civ_evaluation_a3_none.json'),
  readLand('civ_evaluation_a2_full.json'),
  readLand('civ_evaluation_a2_none.json'),
];
const [naval4, naval3, naval2] = [
  readNaval('civ_evaluation_naval_a4.json'),
  readNaval('civ_evaluation_naval_a3.json'),
  readNaval('civ_evaluation_naval_a2.json'),
];

let core: Core;
let trees: Trees;
beforeAll(async () => {
  [core, trees] = await Promise.all([loadCore(), loadTrees()]);
}, 30000);

describe('dashboard windows, scissors, eco-cliff & URL codec (#1794 / #1872)', () => {
  it('computes competition ranks, scissors baselines across 3 ages, ok-axis filtering & synthetic fallbacks', () => {
    expect([toTenth(32.1 / 7), formatSignedTenth(-54), formatSignedAvgDelta(73, 7), formatAvgFromSum10(390, 7)]).toEqual([46, '−5.4', '+1.04', '5.57']);
    const ranked = rankCompetition(
      [4, 3, 2, 2, 1, 1, 0, -1, -1, -1].map((v, i) => ({ v, en: String(i) })),
      (r) => r.v,
      (a, b) => b.v - a.v || a.en.localeCompare(b.en),
    );
    expect(ranked.map((r) => r.rank)).toEqual([1, 2, 3, 3, 5, 5, 7, 8, 8, 8]);
    expect(sliceTopWithTies(ranked)).toHaveLength(10);

    const imp = computeScissorsRanking(a4Full, a4None, civs);
    expect([imp.rankings.drop[0]!.item.en, formatSignedAvgDelta(imp.rankings.drop[0]!.item.diffSum10, 7), imp.rankings.noneAvg[0]!.item.en]).toEqual([
      'Hindustanis',
      '−3.70',
      'Byzantines',
    ]);
    expect(imp.kpis.bestNoneMilPeak).toEqual({
      value10: 96,
      ens: ['Magyars'],
      leaders: [{ en: 'Magyars', peaks: [{ axis: 'cavalry', unitId: 871, unitZh: '精锐马扎尔骠骑' }] }],
    });
    expect(imp.rows.filter((r) => r.noneMilPeakAxes.some((p) => p.axis === 'monk')).map((r) => r.en)).toEqual(['Bohemians']);
    expect(imp.representative).toEqual({ a: 'Hindustanis', b: 'Byzantines' });
    expect(imp.kpis.largestDrop.ens).toEqual(['Hindustanis', 'Teutons']);
    expect(sliceTopWithTies(imp.rankings.drop)).toHaveLength(9);
    expect(sliceTopWithTies(computeScissorsRanking(a3Full, a3None, civs).rankings.drop, 5)).toHaveLength(6);
    expect(sliceTopWithTies(computeScissorsRanking(a2Full, a2None, civs).rankings.noneMilPeak)).toHaveLength(10);
    expect(sliceTopWithTies(computeScissorsRanking(a3Full, a3None, civs).rankings.noneMilPeak)).toHaveLength(9);
    const castlePersians = computeScissorsRanking(a3Full, a3None, civs).rows.find((row) => row.en === 'Persians')!;
    expect([
      formatAvgFromSum10(castlePersians.fullSum10, 7),
      formatAvgFromSum10(castlePersians.noneSum10, 7),
      formatSignedAvgDelta(castlePersians.diffSum10, 7),
      formatTenth(castlePersians.noneMilPeak10),
      castlePersians.noneMilPeakAxes[0]?.unitZh,
    ]).toEqual(['6.11', '4.89', '−1.23', '9.4', '弩手']);

    const cas = computeScissorsRanking(a3Full, a3None, civs);
    const feu = computeScissorsRanking(a2Full, a2None, civs);
    expect([cas.rankings.drop[0]!.item.en, cas.rankings.noneMilPeak[0]!.item.en, feu.rankings.drop[0]!.item.en, feu.rankings.noneMilPeak[0]!.item.en]).toEqual([
      'Bengalis',
      'Magyars',
      'Portuguese',
      'Jurchens',
    ]);
    expect(cas.rows.some((r) => r.noneMilPeakAxes.some((p) => p.axis === 'monk'))).toBe(false);

    // Empty lines / disabled field axes fallbacks
    const emptyNone = structuredClone(a4None);
    emptyNone.civs.Magyars!.axes.cavalry.lines = [];
    expect(computeScissorsRanking(a4Full, emptyNone, civs).rows.find((r) => r.en === 'Magyars')?.noneMilPeakAxes).toEqual([
      { axis: 'cavalry', unitId: null, unitZh: null },
    ]);
    const disNone = structuredClone(a4None);
    for (const ax of ['cavalry', 'ranged', 'infantry', 'siege', 'monk'] as const) disNone.civs.Magyars!.axes[ax].status = 'locked';
    expect(computeScissorsRanking(a4Full, disNone, civs).rows.find((r) => r.en === 'Magyars')).toMatchObject({ noneMilPeak10: 0, noneMilPeakAxes: [] });
  });

  it('computes age windows (22/33/1), naval window, polarization, eco-cliff, no-gold shift & URL resolver', () => {
    const aw = computeAgeWindows(a2Full, a3Full, a4Full, civs);
    expect([aw.castlePeak.length, aw.lateBloom.length, aw.flatCount]).toEqual([22, 33, 1]);
    expect(aw.feudal.slice(0, 3).map((r) => [r.item.en, r.item.a2Sum10])).toEqual([
      ['Cumans', 392],
      ['Sicilians', 356],
      ['Portuguese', 343],
    ]);
    expect(formatAvgFromSum10(aw.feudal[0]!.item.a2Sum10, 7)).toBe('5.60');
    const naval3Result = computeNavalWindow(naval3, civs);
    expect([naval3Result.overall[0]!.item.en, formatAvgFromSum10(naval3Result.overall[0]!.item.sum10, 6)]).toEqual(['Malay', '5.60']);
    expect(naval3Result.overall.find((row) => row.item.en === 'Vikings')).toMatchObject({ rank: 3, tied: true });
    expect(naval3Result.overall.find((row) => row.item.en === 'Italians')).toMatchObject({ rank: 3, tied: true });
    expect(naval3Result.overall.find((row) => row.item.en === 'Berbers')?.rank).toBe(5);
    expect(computePolarization(a4Full, civs).allOkCount).toBe(51);
    expect(computeNavalWindow(naval4, civs).overall).toHaveLength(56);
    expect(computeNavalWindow(naval3, civs).overall).toHaveLength(56);
    expect(computeNavalWindow(naval2, civs).overall).toHaveLength(56);
    expect(computePolarization(a4Full, civs).rows).toHaveLength(56);

    const cliff34 = computeLandEcoCliff(a3Full, a4Full, '34', civs);
    expect(cliff34.topWithTies.slice(0, 4).map((r) => [r.item.en, r.item.delta10])).toEqual([
      ['Armenians', -25],
      ['Celts', -20],
      ['Danes', -14],
      ['Romans', -13],
    ]);
    expect(computeLandEcoCliff(a2Full, a4Full, '24', civs).maxAbsDelta10).toBe(45);
    expect(cliff34.topWithTies).toHaveLength(6);

    const shift4 = computeNoGoldEcoShift(a4Full, a4None, civs);
    expect([shift4.gains.length, shift4.topGains[0]!.item.en, shift4.topDrops[0]!.item.en, shift4.topDrops[0]!.item.delta10]).toEqual([
      6,
      'Vietnamese',
      'Bohemians',
      -48,
    ]);
    expect(computeNoGoldEcoShift(a3Full, a3None, civs).gains.map((r) => r.item.en)).toEqual(['Saracens', 'Burgundians']);
    expect(computeNoGoldEcoShift(a2Full, a2None, civs).gains.map((r) => r.item.en)).toEqual(['Saracens', 'Burgundians', 'Danes']);

    const views: readonly DashboardViewMeta[] = [
      { key: 'windows', label: DASHBOARD_RESERVED_LABELS.windows, shortDesc: '', ownedParams: ['theater'] },
      { key: 'nogold', label: DASHBOARD_RESERVED_LABELS.nogold, shortDesc: '', ownedParams: [] },
      { key: 'ceilings', label: DASHBOARD_RESERVED_LABELS.ceilings, shortDesc: '', ownedParams: ['scope'] },
      { key: 'early', label: DASHBOARD_RESERVED_LABELS.early, shortDesc: '', ownedParams: [] },
    ];
    expect(resolveDashboardQuery('?tab=windows&theater=naval', views)).toMatchObject({
      tab: 'windows',
      theater: 'naval',
      search: '?theater=naval',
      needsReplace: true,
    });
    expect(resolveDashboardQuery('', views, '#dash-scissors')).toMatchObject({ tab: 'nogold', search: '?tab=nogold', needsReplace: true });
    expect(resolveDashboardQuery('?tab=bogus', views)).toMatchObject({ tab: 'windows', search: '', fallbackTab: 'bogus' });
    expect([dashboardTabSearch('windows'), dashboardTabSearch('ceilings')]).toEqual(['', '?tab=ceilings']);
    expect(updateDashboardViewSearch(views[0]!, '', { theater: 'naval' })).toBe('?theater=naval');
    expect(dashboardLocationIsCurrent({ pathname: '/dashboard', search: '?tab=ceilings', hash: '' }, '#/dashboard?tab=ceilings')).toBe(true);
    const allViews = (['windows', 'nogold', 'ceilings', 'early', 'economy', 'combat'] as const).map((key) => ({
      key,
      label: DASHBOARD_RESERVED_LABELS[key],
      shortDesc: '',
      ownedParams: [],
    }));
    expect(resolveDashboardQuery('?tab=nogold&age=3&sort=noneAvg', allViews)).toMatchObject({
      tab: 'nogold',
      search: '?tab=nogold&age=3&sort=noneAvg',
      invalidNotice: false,
    });
    expect(resolveDashboardQuery('?tab=nogold&age=4&sort=drop', allViews)).toMatchObject({ search: '?tab=nogold', invalidNotice: false, needsReplace: true });
    expect(resolveDashboardQuery('?tab=nogold&age=1&sort=bogus&extra=1', allViews)).toMatchObject({ search: '?tab=nogold', invalidNotice: true });
    expect(resolveDashboardQuery('?tab=nogold&sort=drop&sort=noneAvg', allViews)).toMatchObject({ search: '?tab=nogold', invalidNotice: true });
    expect(resolveDashboardQuery('?theater=naval&span=24&age=3', allViews)).toMatchObject({ search: '?theater=naval&age=3', invalidNotice: true });
    expect(resolveDashboardQuery('?age=3', allViews)).toMatchObject({ search: '', invalidNotice: true });
    expect(resolveDashboardQuery('?tab=ceilings&ra=3&rc=naval&rl=1&da=2&dc=building&metric=hp&civ=Vikings', allViews)).toMatchObject({
      sub: 'range',
      search: '?tab=ceilings&ra=3&rc=naval&rl=1',
      invalidNotice: true,
    });
    expect(resolveDashboardQuery('?tab=ceilings&sub=dominance&da=2&dc=building&metric=hp&civ=Vikings', allViews)).toMatchObject({
      sub: 'dominance',
      search: '?tab=ceilings&sub=dominance&da=2&dc=building&metric=hp&civ=Vikings',
      invalidNotice: false,
    });
    expect(resolveDashboardQuery('?tab=ceilings&dc=building&metric=spd&civ=NotACiv', allViews)).toMatchObject({
      sub: 'dominance',
      search: '?tab=ceilings&sub=dominance&dc=building',
      invalidNotice: true,
    });
    expect(resolveDashboardQuery('?tab=early&age=1&kind=building', allViews)).toMatchObject({ search: '?tab=early&age=1&kind=building', invalidNotice: false });
    expect(
      resolveDashboardQuery(
        '?tab=economy&age=2&cost=single&tech=203&order=slow&knight=villagers&xbow=villagers&pike=villagers&scout=villagers&res=Gold',
        allViews,
      ),
    ).toMatchObject({
      sub: 'resources',
      search: '?tab=economy&age=2&cost=single',
      invalidNotice: true,
    });
    expect(resolveDashboardQuery('?tab=economy&sub=production&knight=villagers&xbow=villagers&pike=villagers&scout=villagers', allViews)).toMatchObject({
      sub: 'production',
      search: '?tab=economy&sub=production&knight=villagers&xbow=villagers&pike=villagers&scout=villagers',
      invalidNotice: false,
    });
    expect(resolveDashboardQuery('?tab=combat&age=3&effect=crossed&armor=all&use=vision&q=%E8%A7%86%E9%87%8E&water=1&limited=1', allViews)).toMatchObject({
      sub: 'breakpoints',
      search: '?tab=combat&age=3&effect=crossed',
      invalidNotice: true,
    });
    expect(resolveDashboardQuery('?tab=combat&sub=team-bonuses&use=vision&q=%E8%A7%86%E9%87%8E&water=1&limited=1', allViews)).toMatchObject({
      sub: 'team-bonuses',
      search: '?tab=combat&sub=team-bonuses&use=vision&q=%E8%A7%86%E9%87%8E&water=1&limited=1',
      invalidNotice: false,
    });
    expect(resolveDashboardQuery('?tab=combat&water=0&limited=0', allViews)).toMatchObject({
      sub: 'team-bonuses',
      search: '?tab=combat&sub=team-bonuses',
      invalidNotice: true,
    });
  });
  it('blocks incomplete evaluation records instead of backfilling zeros or shrinking the 56-civ board', () => {
    const missingVikings = structuredClone(naval3);
    delete missingVikings.civs.Vikings;
    expect(() => computeNavalWindow(missingVikings, civs)).toThrow(/Vikings|不完整/);

    const missingPersiansRanged = structuredClone(a3Full);
    delete (missingPersiansRanged.civs.Persians!.axes as unknown as Record<string, unknown>).ranged;
    expect(() => computeScissorsRanking(missingPersiansRanged, a3None, civs)).toThrow(/波斯|Persians|分项/);

    const mismatchedAge = structuredClone(a3None);
    mismatchedAge.meta.slice.age = 4;
    expect(() => computeScissorsRanking(a3Full, mismatchedAge, civs)).toThrow(/时代/);
    expect(() => computeNoGoldEcoShift(a3Full, mismatchedAge, civs)).toThrow(/时代/);
    const wrongPolarizationAge = structuredClone(a4Full);
    wrongPolarizationAge.meta.slice.age = 3;
    expect(() => computePolarization(wrongPolarizationAge, civs)).toThrow(/时代/);
    expect(civs).toHaveLength(56);
  });
});

describe('dashboard ceilings: range breakers, dominance & early unlocks (#1795)', () => {
  it('locks DE 188329 range breakers (23/9/0), dominance (751/6 large ties), early unlocks (31) & static chunk isolation', () => {
    const pool = getCeilingsPool(core, trees);
    const [r4, r3, r2] = [computeRangeBreakers(pool, 4), computeRangeBreakers(pool, 3), computeRangeBreakers(pool, 2)];
    expect([r4.folded.length, r4.unfolded.length, r3.folded.length, r2.folded.length]).toEqual([23, 38, 9, 0]);
    expect([getCachedRangeCount(pool, 4), getCachedRangeCount(pool, 3), getCachedRangeCount(pool, 2)]).toEqual([23, 9, 0]);
    expect(r4.unfolded.find((x) => x.id === 36)).toMatchObject({
      maxRng: 14,
      modeRng: 13,
      leaders: ['Turks'],
      duelHref: '/duel?a=36.Turks.4.f&b=36.Berbers.4.f&m=1',
    });
    expect(r4.unfolded.find((x) => x.id === 82)).toMatchObject({ maxRng: 13, leaders: ['Teutons'], duelHref: null });
    expect(r4.unfolded.find((x) => x.id === 125)).toMatchObject({ isMonkConversionRange: true, duelHref: null });

    const dom = computeDominance(pool, 4, true);
    expect([dom.items.length, dom.filteredLargeTies.length]).toEqual([751, 6]);
    expect(
      (['land', 'naval', 'building', 'all'] as const).map(
        (c) => projectDominanceView(dom, { category: c, metricCol: 'all', selectedCiv: null, showLowerForms: false }).items.length,
      ),
    ).toEqual([253, 66, 110, 429]);
    const navalView = projectDominanceView(dom, { category: 'naval', metricCol: 'all', selectedCiv: null, showLowerForms: false });
    expect([navalView.totalCount, navalView.items.length, navalView.summaries.length]).toEqual([129, 66, 23]);
    const navalSummaryRanked = rankCompetition(
      navalView.summaries,
      (summary) => summary.lines,
      (a, b) => b.lines - a.lines || b.solo - a.solo || b.total - a.total || a.civ.localeCompare(b.civ),
    );
    expect(sliceTopWithTies(navalSummaryRanked, 8)).toHaveLength(13);
    expect(
      sliceTopWithTies(navalSummaryRanked, 8)
        .slice(5)
        .every((row) => row.item.lines === 2),
    ).toBe(true);
    const vikingsView = projectDominanceView(dom, { category: 'naval', metricCol: 'all', selectedCiv: 'Vikings', showLowerForms: false });
    expect([vikingsView.matchedCount, vikingsView.items.length]).toEqual([17, 9]);
    const turkView = projectDominanceView(dom, { category: 'land', metricCol: 'all', selectedCiv: 'Turks', showLowerForms: false });
    expect([turkView.matchedCount, turkView.items.length]).toEqual([10, 7]);

    const early = computeEarlyUnlocks(pool);
    expect([
      early.length,
      early.filter((x) => x.kind === 'building').length,
      early.filter((x) => x.kind === 'unit').length,
      early.filter((x) => x.kind === 'tech').length,
    ]).toEqual([31, 1, 11, 19]);
    expect(early.find((x) => x.key === 'building:49:Cumans')).toMatchObject({ earlyAge: 2, modeAge: 3 });
    expect(early.find((x) => x.key === 'tech:47:Bohemians')).toMatchObject({ earlyAge: 3, modeAge: 4, techHref: '/tech/47?civ=Bohemians' });
    expect([computeModeMinTie([8, 8, 9, 9, 7])?.mode, strictUniqueMode([2, 2, 3])?.mode, strictUniqueMode([2, 3])]).toEqual([8, 2, null]);
    expect(
      buildCeilingsDuelHref(
        36,
        { civ: 'Turks', selTechIds: [10], activeUnmodeledTechIds: [] },
        { civ: 'Berbers', selTechIds: [10], activeUnmodeledTechIds: [] },
        4,
      ),
    ).toBe('/duel?a=36.Turks.4.f&b=36.Berbers.4.f&m=1');

    // Static chunk isolation for CeilingsView entries
    const entries = [
      'src/features/dashboard/views/CeilingsView.tsx',
      'src/features/dashboard/views/EarlyView.tsx',
      'src/features/dashboard/views/CeilingsShared.tsx',
      'src/features/dashboard/views/CeilingsRangeSection.tsx',
      'src/features/dashboard/views/CeilingsDominanceSection.tsx',
      'src/features/dashboard/views/CeilingsEarlySection.tsx',
    ];
    const edges = (sourceFiles as () => string[])().flatMap((file) => (parseImports as (f: string) => unknown[])(file));
    expect((coreStaticViolations as (e: unknown[], iso: readonly string[]) => unknown[])(edges, entries)).toEqual([]);
  }, 30000);
});
