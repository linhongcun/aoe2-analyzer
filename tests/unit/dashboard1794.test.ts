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
import type { CivEvaluationData, NavalEvaluationData } from '../../src/domain/civEvaluationTypes';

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
    expect(imperial.rankings.drop[0]!.item.en).toBe('Teutons');
    expect(formatAvgFromSum10(imperial.rankings.drop[0]!.item.fullSum10, 7)).toBe('7.13');
    expect(formatAvgFromSum10(imperial.rankings.drop[0]!.item.noneSum10, 7)).toBe('3.30');
    expect(formatSignedAvgDelta(imperial.rankings.drop[0]!.item.diffSum10, 7)).toBe('−3.83');
    expect(imperial.rankings.drop.slice(0, 6).map((row) => [row.item.en, formatSignedAvgDelta(row.item.diffSum10, 7)])).toEqual([
      ['Teutons', '−3.83'],
      ['Turks', '−3.73'],
      ['Saracens', '−3.63'],
      ['Bengalis', '−3.53'],
      ['Hindustanis', '−3.47'],
      ['Spanish', '−3.46'],
    ]);
    expect(imperial.rankings.noneAvg[0]!.item.en).toBe('Byzantines');
    expect(formatAvgFromSum10(imperial.rankings.noneAvg[0]!.item.noneSum10, 7)).toBe('4.89');
    expect(imperial.rankings.noneMilPeak[0]!.item.en).toBe('Magyars');
    expect(imperial.rankings.noneMilPeak[0]!.item.noneMilPeak10).toBe(96);
    expect(imperial.kpis.largestMilPeakDrop.ens).toEqual(['Armenians', 'Danes', 'Vikings']);
    expect(imperial.representative).toEqual({ a: 'Teutons', b: 'Byzantines' });

    const castle = computeScissorsRanking(a3Full, a3None, civs);
    expect(formatSignedAvgDelta(castle.rankings.drop[0]!.item.diffSum10, 7)).toBe('−3.71');
    expect(castle.rankings.drop[0]!.item.en).toBe('Bengalis');
    expect(castle.rankings.noneAvg[0]!.item.en).toBe('Persians');
    expect(castle.rankings.noneMilPeak[0]!.item.en).toBe('Magyars');
    expect(castle.rankings.noneMilPeak[1]!.item.en).toBe('Byzantines');
    expect(castle.kpis.largestMilPeakDrop.ens).toEqual(['Shu']);

    const feudal = computeScissorsRanking(a2Full, a2None, civs);
    expect(feudal.rankings.drop[0]!.item.en).toBe('Portuguese');
    expect(feudal.rankings.noneAvg[0]!.item.en).toBe('Sicilians');
    expect(feudal.rankings.noneMilPeak[0]!.item.en).toBe('Jurchens');
    expect(feudal.kpis.largestMilPeakDrop.ens).toEqual(['Ethiopians']);
  });

  it('跨时代权力窗口 21/35/0 分组、精确并列与行时代字段正确', () => {
    const result = computeAgeWindows(a2Full, a3Full, a4Full, civs);
    expect(result.feudal.slice(0, 6).map((row) => [row.item.en, row.item.a2Sum10])).toEqual([
      ['Sicilians', 402],
      ['Cumans', 391],
      ['Portuguese', 341],
      ['Poles', 321],
      ['Persians', 321],
      ['Armenians', 319],
    ]);
    expect(result.feudal[3]!.rank).toBe(4);
    expect(result.feudal[4]!.rank).toBe(4);
    expect(result.feudal[5]!.rank).toBe(6);
    expect(result.feudal[6]!.rank).toBe(7);
    expect(result.feudal.find((row) => row.item.en === 'Cumans')!.item.a2LockedCount).toBe(1);
    expect(result.feudal.find((row) => row.item.en === 'Mapuche')!.item.a2LockedCount).toBe(3);
    expect(result.rows.filter((row) => row.a2LockedCount === 2)).toHaveLength(54);
    expect(result.castlePeak).toHaveLength(21);
    expect(result.lateBloom).toHaveLength(35);
    expect(result.flatCount).toBe(0);
    expect(result.castlePeak.slice(0, 5).map((row) => [row.item.en, formatSignedAvgDelta(row.item.delta34Sum10, 7)])).toEqual([
      ['Gurjaras', '−1.46'],
      ['Armenians', '−1.17'],
      ['Khitans', '−1.11'],
      ['Cumans', '−0.80'],
      ['Romans', '−0.64'],
    ]);
    expect(result.lateBloom.slice(0, 4).map((row) => [row.item.en, formatSignedAvgDelta(row.item.delta34Sum10, 7)])).toEqual([
      ['Burgundians', '+1.04'],
      ['Saracens', '+1.03'],
      ['Spanish', '+1.03'],
      ['Turks', '+1.00'],
    ]);
    expect(result.representative).toEqual({ a: 'Gurjaras', b: 'Burgundians' });
  });

  it('7 维极化度 51/56 样本、三维排序与 Top 8 边界并列正确', () => {
    const result = computePolarization(a4Full, civs);
    expect(result.allOkCount).toBe(51);
    expect(result.totalCount).toBe(56);
    expect(result.noShortage.slice(0, 3).map((row) => [row.item.en, row.item.min10])).toEqual([
      ['Portuguese', 56],
      ['Spanish', 50],
      ['Chinese', 49],
    ]);
    expect(result.balanced.slice(0, 3).map((row) => [row.item.en, row.item.spread10])).toEqual([
      ['Khitans', 25],
      ['Portuguese', 28],
      ['Poles', 30],
    ]);
    expect(sliceTopWithTies(result.balanced)).toHaveLength(9);
    expect(result.polarizedAllOk.slice(0, 8).map((row) => row.item.en)).toEqual([
      'Celts',
      'Persians',
      'Magyars',
      'Mongols',
      'Teutons',
      'Dravidians',
      'Khmer',
      'Slavs',
    ]);
    expect(sliceTopWithTies(result.polarizedAllOk)).toHaveLength(8);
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
