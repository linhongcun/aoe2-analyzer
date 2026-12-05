import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { computeAgeWindows, computeNavalWindow, computePolarization, computeScissorsRanking } from '../../src/domain/dashboardWindows';
import { formatAvgFromSum10, formatSignedAvgDelta, formatSignedTenth, rankCompetition, sliceTopWithTies, toTenth } from '../../src/domain/dashboardRank';
import {
  buildCompareEvalHref,
  DASHBOARD_RESERVED_LABELS,
  dashboardLocationIsCurrent,
  dashboardTabSearch,
  resolveDashboardQuery,
  updateDashboardViewSearch,
  type DashboardViewMeta,
} from '../../src/domain/dashboardUrl';
import type { CivEvalEntry, CivEvaluationData, LandAxisKey, NavalEvaluationData } from '../../src/domain/civEvaluationTypes';

const loadLand = (file: string) => JSON.parse(readFileSync(`data/game/${file}`, 'utf8')) as CivEvaluationData;
const loadNaval = (file: string) => JSON.parse(readFileSync(`data/game/${file}`, 'utf8')) as NavalEvaluationData;
const a4Full = loadLand('civ_evaluation.json');
const a4None = loadLand('civ_evaluation_a4_none.json');
const a3Full = loadLand('civ_evaluation_a3_full.json');
const a3None = loadLand('civ_evaluation_a3_none.json');
const a2Full = loadLand('civ_evaluation_a2_full.json');
const a2None = loadLand('civ_evaluation_a2_none.json');
const naval4 = loadNaval('civ_evaluation_naval_a4.json');
const naval3 = loadNaval('civ_evaluation_naval_a3.json');
const naval2 = loadNaval('civ_evaluation_naval_a2.json');

const fieldMilAxisKeys = ['cavalry', 'ranged', 'infantry', 'siege', 'monk'] as const;
type FieldMilAxisKey = (typeof fieldMilAxisKeys)[number];
const isFieldMilAxis = (axis: LandAxisKey): axis is FieldMilAxisKey => (fieldMilAxisKeys as readonly LandAxisKey[]).includes(axis);

function setSyntheticPeak(entry: CivEvalEntry, axis: FieldMilAxisKey, score: number, unitId: number, unitZh: string): void {
  const index = fieldMilAxisKeys.indexOf(axis);
  entry.scores[index] = score;
  const evidence = entry.axes[axis];
  evidence.score = score;
  evidence.status = 'ok';
  evidence.lines = [{ id: unitId, zh: unitZh, summary: `${unitZh} 合成证据` }];
}

function disableFieldMilAxes(entry: CivEvalEntry): void {
  for (const axis of fieldMilAxisKeys) {
    entry.axes[axis].status = axis === 'monk' ? 'no-free-unit' : 'locked';
  }
  for (let index = 0; index < entry.scores.length; index += 1) entry.scores[index] = 9.5;
}

const views: readonly DashboardViewMeta[] = [
  { key: 'windows', label: DASHBOARD_RESERVED_LABELS.windows, shortDesc: '', ownedParams: ['theater'] },
  { key: 'ceilings', label: DASHBOARD_RESERVED_LABELS.ceilings, shortDesc: '', ownedParams: ['scope'] },
];

describe('issue 1794 dashboard domain deterministic aggregations', () => {
  it('整数十分位、竞赛并列与 Top 8 边界并列完整保留', () => {
    expect(toTenth(32.1 / 7)).toBe(46);
    expect(formatSignedTenth(-54)).toBe('−5.4');
    expect(formatSignedTenth(0)).toBe('0.0');
    expect(formatSignedAvgDelta(73, 7)).toBe('+1.04');
    expect(formatAvgFromSum10(390, 7)).toBe('5.57');
    const rows = [4, 3, 2, 2, 1, 1, 0, -1, -1, -1].map((value, index) => ({ value, index, en: String(index) }));
    const ranked = rankCompetition(
      rows,
      (row) => row.value,
      (a, b) => b.value - a.value || a.en.localeCompare(b.en),
    );
    expect(ranked.map((row) => row.rank)).toEqual([1, 2, 3, 3, 5, 5, 7, 8, 8, 8]);
    expect(sliceTopWithTies(ranked)).toHaveLength(10);
  });

  it('帝王/城堡/封建剪刀差回归基线与代表对照正确', () => {
    const imperial = computeScissorsRanking(a4Full, a4None, civs);
    expect(imperial.rankings.drop[0]!.item.en).toBe('Hindustanis');
    expect(formatAvgFromSum10(imperial.rankings.drop[0]!.item.fullSum10, 7)).toBe('7.34');
    expect(formatAvgFromSum10(imperial.rankings.drop[0]!.item.noneSum10, 7)).toBe('3.64');
    expect(formatSignedAvgDelta(imperial.rankings.drop[0]!.item.diffSum10, 7)).toBe('−3.70');
    expect(imperial.rankings.drop.slice(0, 6).map((row) => [row.item.en, formatSignedAvgDelta(row.item.diffSum10, 7)])).toEqual([
      ['Hindustanis', '−3.70'],
      ['Teutons', '−3.70'],
      ['Turks', '−3.61'],
      ['Saracens', '−3.51'],
      ['Bengalis', '−3.46'],
      ['Spanish', '−3.41'],
    ]);
    expect(imperial.rankings.noneAvg[0]!.item.en).toBe('Byzantines');
    expect(formatAvgFromSum10(imperial.rankings.noneAvg[0]!.item.noneSum10, 7)).toBe('4.81');
    expect(imperial.rankings.noneMilPeak[0]!.item.en).toBe('Magyars');
    expect(imperial.rankings.noneMilPeak[0]!.item.noneMilPeak10).toBe(96);
    expect(sliceTopWithTies(imperial.rankings.noneMilPeak).map((row) => [row.rank, row.item.en, row.item.noneMilPeak10])).toEqual([
      [1, 'Magyars', 96],
      [2, 'Poles', 91],
      [3, 'Persians', 90],
      [3, 'Malay', 90],
      [5, 'Bohemians', 88],
      [6, 'Bulgarians', 86],
      [7, 'Incas', 84],
      [8, 'Jurchens', 81],
    ]);
    expect(imperial.kpis.bestNoneMilPeak).toEqual({
      value10: 96,
      ens: ['Magyars'],
      leaders: [{ en: 'Magyars', peaks: [{ axis: 'cavalry', unitId: 871, unitZh: '精锐马扎尔骠骑' }] }],
    });
    expect(imperial.representative).toEqual({ a: 'Hindustanis', b: 'Byzantines' });

    const castle = computeScissorsRanking(a3Full, a3None, civs);
    expect(formatSignedAvgDelta(castle.rankings.drop[0]!.item.diffSum10, 7)).toBe('−3.46');
    expect(castle.rankings.drop[0]!.item.en).toBe('Bengalis');
    expect(castle.rankings.noneAvg[0]!.item.en).toBe('Persians');
    expect(castle.rankings.noneMilPeak[0]!.item.en).toBe('Magyars');
    expect(castle.rankings.noneMilPeak[1]!.item.en).toBe('Persians');
    expect(sliceTopWithTies(castle.rankings.noneMilPeak).map((row) => [row.rank, row.item.en, row.item.noneMilPeak10])).toEqual([
      [1, 'Magyars', 96],
      [2, 'Persians', 94],
      [3, 'Bulgarians', 86],
      [3, 'Gurjaras', 86],
      [5, 'Incas', 84],
      [6, 'Tupi', 83],
      [7, 'Byzantines', 81],
      [8, 'Jurchens', 80],
      [8, 'Goths', 80],
    ]);
    expect(castle.kpis.bestNoneMilPeak).toEqual({
      value10: 96,
      ens: ['Magyars'],
      leaders: [{ en: 'Magyars', peaks: [{ axis: 'cavalry', unitId: 869, unitZh: '马扎尔骠骑' }] }],
    });

    const feudal = computeScissorsRanking(a2Full, a2None, civs);
    expect(feudal.rankings.drop[0]!.item.en).toBe('Portuguese');
    expect(feudal.rankings.noneAvg[0]!.item.en).toBe('Byzantines');
    expect(feudal.rankings.noneMilPeak[0]!.item.en).toBe('Jurchens');
    expect(sliceTopWithTies(feudal.rankings.noneMilPeak).map((row) => [row.rank, row.item.en, row.item.noneMilPeak10])).toEqual([
      [1, 'Jurchens', 93],
      [2, 'Magyars', 92],
      [3, 'Varangians', 91],
      [4, 'Armenians', 90],
      [5, 'Turks', 89],
      [6, 'Cumans', 88],
      [7, 'Sicilians', 87],
      [8, 'Byzantines', 86],
      [8, 'Koreans', 86],
      [8, 'Dravidians', 86],
    ]);
    expect(feudal.kpis.bestNoneMilPeak).toEqual({
      value10: 93,
      ens: ['Jurchens'],
      leaders: [{ en: 'Jurchens', peaks: [{ axis: 'cavalry', unitId: 448, unitZh: '斥候骑兵' }] }],
    });
  });

  it('前 5 轴严格按 ok 过滤：帝王波希米亚僧侣单列第 5，城堡与封建零污染，旧字段彻底移除', () => {
    const imperial = computeScissorsRanking(a4Full, a4None, civs);
    const bohemians = imperial.rankings.noneMilPeak.find((row) => row.item.en === 'Bohemians');
    expect(bohemians).toMatchObject({
      rank: 5,
      tied: false,
      item: {
        noneMilPeak10: 88,
        noneMilPeakAxes: [{ axis: 'monk', unitId: 125, unitZh: '僧侣' }],
      },
    });
    expect(imperial.rows.filter((row) => row.noneMilPeakAxes.some((peak) => peak.axis === 'monk')).map((row) => row.en)).toEqual(['Bohemians']);

    const castle = computeScissorsRanking(a3Full, a3None, civs);
    const feudal = computeScissorsRanking(a2Full, a2None, civs);
    for (const result of [castle, feudal]) {
      expect(result.rows.some((row) => row.noneMilPeakAxes.some((peak) => peak.axis === 'monk'))).toBe(false);
      expect(result.rows).toHaveLength(56);
    }

    expect(imperial.rows[0]).not.toHaveProperty('milPeakDiff10');
    expect(imperial.rows[0]).not.toHaveProperty('fullMilPeak10');
    expect(imperial.kpis).not.toHaveProperty('largestMilPeakDrop');
  });

  it('三时代 168 行代表兵种与 lines[0] 一致，新切片全部多轴并列按固定陆战轴顺序完整保留', () => {
    const cases = [
      { full: a4Full, none: a4None },
      { full: a3Full, none: a3None },
      { full: a2Full, none: a2None },
    ] as const;
    for (const { full, none } of cases) {
      const result = computeScissorsRanking(full, none, civs);
      expect(result.rows).toHaveLength(56);
      for (const row of result.rows) {
        for (const peak of row.noneMilPeakAxes) {
          if (!isFieldMilAxis(peak.axis)) throw new Error(`非前 5 轴进入峰值：${peak.axis}`);
          const evidence = none.civs[row.en]!.axes[peak.axis];
          expect(evidence.status).toBe('ok');
          const firstLine = evidence.lines[0];
          expect(peak.unitId).toBe(firstLine?.id ?? null);
          expect(peak.unitZh).toBe(firstLine?.zh ?? null);
        }
      }
    }

    const imperial = computeScissorsRanking(a4Full, a4None, civs);
    expect(Object.fromEntries(imperial.rows.filter((row) => row.noneMilPeakAxes.length > 1).map((row) => [row.en, row.noneMilPeakAxes]))).toEqual({
      Mayans: [
        { axis: 'ranged', unitId: 6, unitZh: '精锐掷矛手' },
        { axis: 'infantry', unitId: 359, unitZh: '长戟兵' },
      ],
      Vikings: [
        { axis: 'ranged', unitId: 6, unitZh: '精锐掷矛手' },
        { axis: 'infantry', unitId: 358, unitZh: '长枪兵' },
      ],
    });

    const castle = computeScissorsRanking(a3Full, a3None, civs);
    expect(Object.fromEntries(castle.rows.filter((row) => row.noneMilPeakAxes.length > 1).map((row) => [row.en, row.noneMilPeakAxes]))).toEqual({
      Shu: [
        { axis: 'ranged', unitId: 6, unitZh: '精锐掷矛手' },
        { axis: 'infantry', unitId: 358, unitZh: '长枪兵' },
      ],
    });
    const khitans = castle.rows.find((row) => row.en === 'Khitans');
    expect(khitans?.noneMilPeak10).toBe(63);
    expect(khitans?.noneMilPeakAxes).toEqual([{ axis: 'cavalry', unitId: 546, unitZh: '轻型骑兵' }]);

    const feudal = computeScissorsRanking(a2Full, a2None, civs);
    expect(feudal.rows.some((row) => row.noneMilPeakAxes.length > 1)).toBe(false);
  });

  it('computeAgeWindows 封建 56 国 a2MilPeak10 与旧前 4 轴峰值逐国零回归', () => {
    const result = computeAgeWindows(a2Full, a3Full, a4Full, civs);
    expect(result.rows).toHaveLength(56);
    for (const row of result.rows) {
      const legacyPeak = Math.max(...a2Full.civs[row.en]!.scores.slice(0, 4).map(toTenth));
      expect(row.a2MilPeak10).toBe(legacyPeak);
    }
  });

  it('单轴空 lines 与空白 zh 均安全回退为无代表兵种且不暴露孤立 unitId', () => {
    const emptyLinesNone = structuredClone(a4None);
    emptyLinesNone.civs.Magyars!.axes.cavalry.lines = [];
    const emptyLines = computeScissorsRanking(a4Full, emptyLinesNone, civs).rows.find((row) => row.en === 'Magyars');
    expect(emptyLines?.noneMilPeak10).toBe(96);
    expect(emptyLines?.noneMilPeakAxes).toEqual([{ axis: 'cavalry', unitId: null, unitZh: null }]);

    const blankZhNone = structuredClone(a4None);
    blankZhNone.civs.Magyars!.axes.cavalry.lines[0]!.zh = '   ';
    const blankZh = computeScissorsRanking(a4Full, blankZhNone, civs).rows.find((row) => row.en === 'Magyars');
    expect(blankZh?.noneMilPeakAxes).toEqual([{ axis: 'cavalry', unitId: null, unitZh: null }]);
  });

  it('全 5 轴非 ok 且防御/经济高分时安全返回 0 与空数组', () => {
    const none = structuredClone(a4None);
    disableFieldMilAxes(none.civs.Magyars!);
    const row = computeScissorsRanking(a4Full, none, civs).rows.find((item) => item.en === 'Magyars');
    expect(row?.noneMilPeak10).toBe(0);
    expect(row?.noneMilPeakAxes).toEqual([]);
  });

  it('多国并列 bestNoneMilPeak 完整保留全部文明、双轴并列与英文 deterministic 次序', () => {
    const none = structuredClone(a4None);
    setSyntheticPeak(none.civs.Bengalis!, 'cavalry', 9.9, 9101, '合成骠骑');
    setSyntheticPeak(none.civs.Aztecs!, 'cavalry', 9.9, 9102, '合成步骑');
    setSyntheticPeak(none.civs.Celts!, 'cavalry', 9.9, 9103, '合成骑士');
    setSyntheticPeak(none.civs.Celts!, 'infantry', 9.9, 9104, '合成剑士');
    const result = computeScissorsRanking(a4Full, none, civs);
    expect(result.kpis.bestNoneMilPeak.value10).toBe(99);
    expect(result.kpis.bestNoneMilPeak.ens).toEqual(['Aztecs', 'Bengalis', 'Celts']);
    expect(result.kpis.bestNoneMilPeak.leaders).toEqual([
      { en: 'Aztecs', peaks: [{ axis: 'cavalry', unitId: 9102, unitZh: '合成步骑' }] },
      { en: 'Bengalis', peaks: [{ axis: 'cavalry', unitId: 9101, unitZh: '合成骠骑' }] },
      {
        en: 'Celts',
        peaks: [
          { axis: 'cavalry', unitId: 9103, unitZh: '合成骑士' },
          { axis: 'infantry', unitId: 9104, unitZh: '合成剑士' },
        ],
      },
    ]);
  });

  it('跨时代权力窗口 22/33/1 分组、精确并列与行时代字段正确', () => {
    const result = computeAgeWindows(a2Full, a3Full, a4Full, civs);
    expect(result.feudal.slice(0, 6).map((row) => [row.item.en, row.item.a2Sum10])).toEqual([
      ['Cumans', 392],
      ['Sicilians', 356],
      ['Portuguese', 343],
      ['Persians', 322],
      ['Poles', 321],
      ['Armenians', 320],
    ]);
    expect(result.feudal[3]!.rank).toBe(4);
    expect(result.feudal[4]!.rank).toBe(5);
    expect(result.feudal[5]!.rank).toBe(6);
    expect(result.feudal[6]!.rank).toBe(7);
    expect(result.feudal.find((row) => row.item.en === 'Cumans')!.item.a2LockedCount).toBe(1);
    expect(result.feudal.find((row) => row.item.en === 'Mapuche')!.item.a2LockedCount).toBe(3);
    expect(result.rows.filter((row) => row.a2LockedCount === 2)).toHaveLength(54);
    expect(result.castlePeak).toHaveLength(22);
    expect(result.lateBloom).toHaveLength(33);
    expect(result.flatCount).toBe(1);
    expect(result.castlePeak.slice(0, 5).map((row) => [row.item.en, formatSignedAvgDelta(row.item.delta34Sum10, 7)])).toEqual([
      ['Gurjaras', '−1.49'],
      ['Armenians', '−1.20'],
      ['Khitans', '−1.17'],
      ['Cumans', '−0.89'],
      ['Persians', '−0.81'],
    ]);
    expect(result.lateBloom.slice(0, 4).map((row) => [row.item.en, formatSignedAvgDelta(row.item.delta34Sum10, 7)])).toEqual([
      ['Burgundians', '+1.11'],
      ['Saracens', '+0.99'],
      ['Spanish', '+0.99'],
      ['Turks', '+0.99'],
    ]);
    expect(result.representative).toEqual({ a: 'Gurjaras', b: 'Burgundians' });
  });

  it('7 维极化度 51/56 样本、三维排序与 Top 8 边界并列正确', () => {
    const result = computePolarization(a4Full, civs);
    expect(result.allOkCount).toBe(51);
    expect(result.totalCount).toBe(56);
    expect(result.noShortage.slice(0, 3).map((row) => [row.item.en, row.item.min10])).toEqual([
      ['Portuguese', 55],
      ['Spanish', 50],
      ['Chinese', 48],
    ]);
    expect(result.balanced.slice(0, 3).map((row) => [row.item.en, row.item.spread10])).toEqual([
      ['Khitans', 24],
      ['Mapuche', 26],
      ['Poles', 27],
    ]);
    expect(sliceTopWithTies(result.balanced)).toHaveLength(8);
    expect(result.polarizedAllOk.slice(0, 8).map((row) => row.item.en)).toEqual([
      'Celts',
      'Persians',
      'Magyars',
      'Mongols',
      'Teutons',
      'Khmer',
      'Bohemians',
      'Armenians',
    ]);
    expect(sliceTopWithTies(result.polarizedAllOk)).toHaveLength(9);
    expect(result.polarizedAll.slice(0, 4).map((row) => [row.item.en, row.item.spread10])).toEqual([
      ['Aztecs', 96],
      ['Mayans', 90],
      ['Muisca', 85],
      ['Celts', 78],
    ]);
    expect(result.polarizedAll[0]!.item.missingAxes).toEqual([{ key: 'cavalry', status: 'none' }]);
  });

  it('海战三时代综合、单项并列领跑、攻城舰船未解锁与城堡并列次序正确', () => {
    const imperial = computeNavalWindow(naval4, civs);
    expect(imperial.overall.slice(0, 8).map((row) => row.item.en)).toEqual([
      'Berbers',
      'Dravidians',
      'Malay',
      'Spanish',
      'Sicilians',
      'Chinese',
      'Italians',
      'Japanese',
    ]);
    const leaders = Object.fromEntries(imperial.leaders.map((leader) => [leader.axis, leader]));
    expect(leaders.galley!.leaders).toEqual(['Varangians', 'Vikings']);
    expect(leaders.fire!.leaders).toEqual(['Byzantines']);
    expect(leaders.hulk!.leaders).toEqual(['Berbers', 'Portuguese']);
    expect(leaders.demo!.leaders).toEqual(['Berbers']);
    expect(leaders.siege_ship!.leaders).toEqual(['Shu', 'Turks']);
    expect(leaders.water_eco!.leaders).toEqual(['Malay']);

    const castle = computeNavalWindow(naval3, civs);
    expect(castle.overall.slice(0, 4).map((row) => row.item.en)).toEqual(['Malay', 'Portuguese', 'Vikings', 'Italians']);
    expect(castle.overall[2]!.rank).toBe(3);
    expect(castle.overall[3]!.rank).toBe(3);
    expect(castle.leaders.find((leader) => leader.axis === 'siege_ship')!.unlocked).toBe(false);
    expect(castle.leaders.find((leader) => leader.axis === 'siege_ship')!.leaders).toEqual([]);

    const feudal = computeNavalWindow(naval2, civs);
    expect(feudal.overall.slice(0, 3).map((row) => row.item.en)).toEqual(['Malay', 'Persians', 'Berbers']);
    expect(feudal.leaders.find((leader) => leader.axis === 'galley')!.leaders).toEqual(['Saracens']);
    expect(feudal.leaders.find((leader) => leader.axis === 'siege_ship')!.unlocked).toBe(false);
    expect(feudal.representative).toEqual({ a: 'Malay', b: 'Persians' });
  });
});

describe('issue 1794 dashboard URL protocol', () => {
  it('默认参数省略、战场稳定、未知 tab 单次回退与 ownedParams 隔离正确', () => {
    expect(resolveDashboardQuery('', views)).toMatchObject({ tab: 'windows', theater: 'land', search: '', needsReplace: false });
    expect(resolveDashboardQuery('?tab=windows', views)).toMatchObject({ search: '', needsReplace: true });
    expect(resolveDashboardQuery('?theater=land', views)).toMatchObject({ search: '', needsReplace: true });
    expect(resolveDashboardQuery('?tab=windows&theater=naval', views)).toMatchObject({ theater: 'naval', search: '?theater=naval' });
    expect(resolveDashboardQuery('?theater=naval', views).needsReplace).toBe(false);
    expect(resolveDashboardQuery('?tab=ceilings&scope=x&theater=naval', views)).toMatchObject({
      tab: 'ceilings',
      theater: 'land',
      search: '?tab=ceilings&scope=x',
    });
    expect(resolveDashboardQuery('?tab=nope&theater=naval', views)).toMatchObject({ tab: 'windows', fallbackTab: 'nope', search: '' });
    expect(resolveDashboardQuery('?tab=windows&tab=nope', views).fallbackTab).toBe('nope');
    expect(resolveDashboardQuery('?tab=', views)).toMatchObject({ search: '' });
    expect(resolveDashboardQuery('?theater=naval&theater=land', views).search).toBe('');
    expect(dashboardTabSearch('ceilings')).toBe('?tab=ceilings');
    expect(updateDashboardViewSearch(views[0]!, '', { theater: 'naval' })).toBe('?theater=naval');
    expect(updateDashboardViewSearch(views[0]!, '?theater=naval', { theater: undefined })).toBe('');
    expect(updateDashboardViewSearch(views[1]!, '?tab=ceilings&scope=x', { scope: 'y' })).toBe('?tab=ceilings&scope=y');
  });

  it('compare 深链省略默认值且海战绝不带 gold=none', () => {
    expect(buildCompareEvalHref({ a: 'Bengalis', b: 'Bohemians', gold: 'none' })).toBe('/compare?a=Bengalis&b=Bohemians&gold=none#compare-eval');
    expect(buildCompareEvalHref({ a: 'Gurjaras', b: 'Spanish', age: 3 })).toBe('/compare?a=Gurjaras&b=Spanish&age=3#compare-eval');
    expect(buildCompareEvalHref({ a: 'Malay', b: 'Persians', theater: 'naval', age: 2, gold: 'none' })).toBe(
      '/compare?a=Malay&b=Persians&theater=naval&age=2#compare-eval',
    );
  });

  it('纯 TS stale guard 精确识别当前 dashboard hash 位置', () => {
    const snapshot = { pathname: '/dashboard', search: '?theater=naval', hash: '' };
    expect(dashboardLocationIsCurrent(snapshot, '#/dashboard?theater=naval')).toBe(true);
    expect(dashboardLocationIsCurrent(snapshot, '#/dashboard')).toBe(false);
    expect(dashboardLocationIsCurrent(snapshot, '#/compare?a=Franks')).toBe(false);
  });
});
