import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { BOARD_META } from '../../src/features/dashboard/boardMeta';
import {
  boardAnchorTarget,
  dashboardLocationIsCurrent,
  dashboardPageKey,
  dashboardSlugFromPath,
  defaultBoardSubTab,
  isDashboardPathname,
  normalizeBoardParams,
  resolveBoardQuery,
  updateBoardSearch,
} from '../../src/domain/dashboardUrl';

describe('dashboardUrl atomic 9-board protocol (issue 2643)', () => {
  it('recognizes all 9 dashboard paths and derives page keys', () => {
    for (const slug of [
      'ceilings', 'early-unlocks', 'team-bonuses', 'breakpoints', 'mechanisms', 'gathering', 'gold-and-cost', 'eco-benchmarks', 'civ-model',
    ] as const) {
      expect(isDashboardPathname(`/dashboards/${slug}`)).toBe(true);
      expect(dashboardSlugFromPath(`/dashboards/${slug}/`)).toBe(slug);
      expect(dashboardPageKey(`/dashboards/${slug}`)).toBe(`tool:dashboards/${slug}`);
    }
    expect(isDashboardPathname('/dashboard')).toBe(false);
    expect(dashboardSlugFromPath('/dashboards/unknown')).toBeNull();
    expect(defaultBoardSubTab('gold-and-cost')).toBe('relic');
    expect(defaultBoardSubTab('gathering')).toBe('physical');
    expect(defaultBoardSubTab('eco-benchmarks')).toBe('payoff');
    expect(defaultBoardSubTab('civ-model')).toBe('windows');
  });

  it('omits defaults and preserves valid params and matching anchors', () => {
    expect(resolveBoardQuery('gathering', '?farms=24&hc=1', '#dash-econ-farm')).toMatchObject({
      slug: 'gathering', sub: 'physical', search: '?farms=24&hc=1', anchorId: 'dash-econ-farm', needsReplace: false, invalidNotice: false,
    });
    expect(resolveBoardQuery('gathering', '?sub=physical&farms=36&hc=0')).toMatchObject({
      slug: 'gathering', sub: 'physical', search: '', needsReplace: true, invalidNotice: false,
    });
    expect(resolveBoardQuery('gold-and-cost', '?sub=relic', '#dash-econ-trade')).toMatchObject({
      slug: 'gold-and-cost', sub: 'relic', search: '', anchorId: 'dash-econ-trade', needsReplace: true, invalidNotice: false,
    });
    expect(resolveBoardQuery('team-bonuses', '?use=trade&scope=team-trade&water=1&limited=1&q=西班牙')).toMatchObject({
      slug: 'team-bonuses', search: '?use=trade&scope=team-trade&q=%E8%A5%BF%E7%8F%AD%E7%89%99&water=1&limited=1', invalidNotice: false,
    });
  });

  it('rejects legacy tab/view/focus query params and incompatible anchors on new boards', () => {
    expect(resolveBoardQuery('gathering', '?tab=economy&farms=24')).toMatchObject({
      slug: 'gathering', sub: 'physical', search: '?farms=24', invalidNotice: true, invalidKeys: ['tab'],
    });
    expect(resolveBoardQuery('gold-and-cost', '?focus=dash-econ-a2')).toMatchObject({
      slug: 'gold-and-cost', sub: 'relic', search: '', invalidNotice: true, invalidKeys: ['focus'],
    });
    const crossAnchor = resolveBoardQuery('gathering', '?sub=physical', '#dash-econ-payoff');
    expect(crossAnchor).toMatchObject({ slug: 'gathering', sub: 'physical', invalidNotice: true, needsReplace: true });
    expect(crossAnchor.anchorId).toBeUndefined();
    const navalConflict = resolveBoardQuery('civ-model', '?theater=naval', '#dash-polarization');
    expect(navalConflict).toMatchObject({ slug: 'civ-model', sub: 'windows', theater: 'naval', invalidNotice: true, needsReplace: true });
    expect(navalConflict.anchorId).toBeUndefined();
    for (const landQuery of ['?span=24', '?scope=all'] as const) {
      const landVsNaval = resolveBoardQuery('civ-model', landQuery, '#dash-naval');
      expect(landVsNaval, landQuery).toMatchObject({
        slug: 'civ-model',
        sub: 'windows',
        theater: 'land',
        search: landQuery,
        invalidNotice: true,
        needsReplace: true,
      });
      expect(landVsNaval.anchorId, landQuery).toBeUndefined();
    }
    expect(resolveBoardQuery('civ-model', '', '#dash-naval')).toMatchObject({
      slug: 'civ-model', sub: 'windows', theater: 'naval', search: '?theater=naval', anchorId: 'dash-naval', needsReplace: true,
    });
  });

  it('normalizes params and updates board search cleanly', () => {
    expect(normalizeBoardParams('ceilings', '?dc=bogus&metric=food').invalidKeys).toEqual(['dc', 'metric']);
    expect(normalizeBoardParams('team-bonuses', { q: 'x'.repeat(81) }).invalidKeys).toEqual(['q']);
    expect(normalizeBoardParams('team-bonuses', '?scope=all&use=all').params).toEqual({});
    expect(updateBoardSearch('gathering', '?farms=24&hc=1', { farms: '36' })).toBe('?hc=1');
    expect(updateBoardSearch('civ-model', '?sub=nogold&age=3&sort=noneAvg', { sort: 'drop' })).toBe('?sub=nogold&age=3');
    expect(boardAnchorTarget('#dash-econ-trade')).toEqual({ slug: 'gold-and-cost', sub: 'relic', anchorId: 'dash-econ-trade' });
    expect(dashboardLocationIsCurrent({ pathname: '/dashboards/gathering', search: '?farms=24', hash: '#dash-econ-farm' }, '#/dashboards/gathering?farms=24#dash-econ-farm')).toBe(true);
    expect(dashboardLocationIsCurrent({ pathname: '/dashboard', search: '', hash: '' }, '#/dashboard')).toBe(false);
  });
});

describe('civ-model metadata copy trim (issue 2744, issue 2780)', () => {
  it('keeps single win-rate disclaimer in scopeBrief while preserving scoring boundaries', () => {
    const meta = BOARD_META['civ-model'];
    expect(meta.headerDesc).toBe('比较各时代强弱和后期缺金表现。');
    expect(meta.headerDesc).not.toContain('1v1');
    expect(meta.title).toBe('时代与缺金模型（1v1 参考）');
    expect(meta.defaultScopeOpen).toBe(true);
    expect(meta.scopeBrief).toBe('模型评分 · 1v1 无贸易启发式模型，不代表实战胜率');

    const scopeBody = renderToStaticMarkup(meta.renderScopeDetail(188329));
    expect(scopeBody).not.toContain('不代表实战胜率');
    expect(scopeBody).not.toContain('1v1 无贸易');
    expect(scopeBody).toContain('陆战');
    expect(scopeBody).toContain('7 类');
    expect(scopeBody).toContain('海战');
    expect(scopeBody).toContain('6 类');
    expect(scopeBody).toContain(`${civs.length} 国`);
    expect(scopeBody).toContain('0–10 分');
    expect(scopeBody).toContain('面板与科技树覆盖度');
    expect(scopeBody).toContain('团战商路');

    for (const [file, required] of [
      ['src/features/dashboard/views/AgeWindowsSection.tsx', '封建时代攻城与僧侣尚未解锁'],
      ['src/features/dashboard/views/NavalWindowsSection.tsx', '海战主力需要黄金'],
      ['src/features/dashboard/views/ScissorsSection.tsx', '落差 = 缺金均分 − 有金均分'],
    ] as const) {
      const src = readFileSync(file, 'utf8');
      expect(src, file).not.toContain('不代表实战胜率');
      expect(src, file).toContain(required);
    }
  });
});
