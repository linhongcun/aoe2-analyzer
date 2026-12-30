/** SSR contract checks for CombatTeamBonusSection layout separation and async states (issue 2692). */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { bonusLevel } from '../../src/domain/bonusUsage';
import { computeTeamBonusHighlights } from '../../src/domain/dashboardCombatTeamBonuses';
import { CombatTeamBonusSection } from '../../src/features/dashboard/views/CombatTeamBonusSection';

function renderSection(
  props: Partial<Parameters<typeof CombatTeamBonusSection>[0]> = {},
  levelState: 'loading' | 'ready' | 'unavailable' = 'ready',
) {
  const catalog = computeTeamBonusHighlights(
    civs,
    (bonus) => (levelState === 'ready' ? bonusLevel(bonus) : null),
    levelState,
  );
  return renderToStaticMarkup(
    createElement(
      StaticRouter,
      { location: '/dashboards/team-bonuses' },
      createElement(CombatTeamBonusSection, {
        catalog,
        category: 'all',
        scope: 'all',
        query: '',
        waterOnly: false,
        ageOnly: false,
        levelState,
        onRetryLevels: () => {},
        onCategoryChange: () => {},
        onScopeChange: () => {},
        onQueryChange: () => {},
        onWaterOnlyChange: () => {},
        onAgeOnlyChange: () => {},
        onClearFilters: () => {},
        ...props,
      }),
    ),
  );
}

describe('CombatTeamBonusSection (issue 2692)', () => {
  it('separates filter feedback from global 56-civ coverage and removes duplicate header copy', () => {
    const html = renderSection();
    expect(html).not.toContain('TEAM BONUS');
    expect(html).not.toContain('全 56 国团队加成');
    expect(html).not.toContain('<table');
    expect(html).toContain('id="combat-team-title"');
    expect(html).toContain('tabindex="-1"');
    expect(html).toContain('团队加成筛选与</span>商路规则');
    expect(html).toContain('西班牙与孟加拉仅在团战商路生效。');
    expect(html).toContain('波希米亚市场效率在单挑和团战均生效。');
    expect(html).toContain('/dashboards/gold-and-cost#dash-econ-trade');
    expect(html).toContain('查看商路对照');

    const summaryMatch = html.match(/<div class="combat-team-summary" role="status" aria-atomic="true">([\s\S]*?)<\/div>/);
    expect(summaryMatch).not.toBeNull();
    const summaryText = summaryMatch![1]!.replace(/<[^>]+>/g, '');
    expect(summaryText).toBe('命中 56 条 已显示 12 条');
    expect(summaryText).not.toMatch(/27|10|19|仅文本/);

    const coverageIdx = html.indexOf('class="team-coverage"');
    const gridIdx = html.indexOf('class="combat-card-grid combat-team-grid"');
    const expandIdx = html.indexOf('class="combat-expand-row"');
    const scopeEndIdx = html.indexOf('class="team-coverage"');
    expect(gridIdx).toBeGreaterThan(html.indexOf('combat-team-summary'));
    expect(expandIdx).toBeGreaterThan(gridIdx);
    expect(coverageIdx).toBeGreaterThan(expandIdx);
    expect(scopeEndIdx).toBeGreaterThan(html.indexOf('展开全部'));

    const coverageHtml = html.slice(coverageIdx);
    expect(coverageHtml).toContain('全部 <span class="num nw">56 个文明</span>（不随筛选变化）');
    expect(coverageHtml).toContain('<dt>工具已计入</dt><dd class="num nw">27</dd>');
    expect(coverageHtml).toContain('<dt>部分计入</dt><dd class="num nw">10</dd>');
    expect(coverageHtml).toContain('<dt>仅文本</dt><dd class="num nw">19</dd>');
    expect(coverageHtml).toContain('计入状态仅说明站内工具建模覆盖度，不代表实战强弱。');
  });

  it('lists exact active conditions in empty state for 0-keyword, 3-filter, 5-filter, and 80-char queries', () => {
    const htmlNoQuery = renderSection({ scope: 'team-trade', waterOnly: true });
    expect(htmlNoQuery).toContain('命中 <span class="num nw">0 条</span>');
    expect(htmlNoQuery).toContain('已显示 <span class="num nw">0 条</span>');
    expect(htmlNoQuery).toContain('没有同时符合以下条件的团队加成');
    expect(htmlNoQuery).toContain('适用场景：团战商路');
    expect(htmlNoQuery).toContain('只看水图');
    expect(htmlNoQuery).not.toContain('关键词：');
    expect(htmlNoQuery).not.toContain('combat-expand-row');
    expect(htmlNoQuery).toContain('全部 <span class="num nw">56 个文明</span>（不随筛选变化）');

    const longQuery = '西'.repeat(80);
    const htmlAllFive = renderSection({
      scope: 'team-trade',
      category: 'trade',
      query: longQuery,
      waterOnly: true,
      ageOnly: true,
    });
    const order = [
      '适用场景：团战商路',
      '用途：商路与市场',
      `关键词：${longQuery}`,
      '只看水图',
      '只看有时代限制',
      '清除筛选',
    ];
    let cursor = htmlAllFive.indexOf('没有同时符合以下条件的团队加成');
    for (const token of order) {
      const next = htmlAllFive.indexOf(token, cursor);
      expect(next, token).toBeGreaterThan(cursor);
      cursor = next;
    }
  });

  it('strictly distinguishes loading, unavailable, and ready coverage states without placeholder zeros', () => {
    const loadingHtml = renderSection({}, 'loading');
    const loadingCoverage = loadingHtml.slice(loadingHtml.indexOf('class="team-coverage"'));
    expect(loadingCoverage).toContain('正在加载全部 <span class="num nw">56 个文明</span>的计入状态…');
    expect(loadingCoverage).not.toMatch(/27|10|19|仅文本|<dd>/);
    expect(loadingHtml).toContain('计入状态加载中');
    expect(loadingHtml).not.toContain('team-fallback-banner');

    const unavailHtml = renderSection({}, 'unavailable');
    const unavailCoverage = unavailHtml.slice(unavailHtml.indexOf('class="team-coverage"'));
    expect(unavailCoverage).toContain('全部 <span class="num nw">56 个文明</span>的计入状态暂不可用');
    expect(unavailCoverage).not.toMatch(/27|10|19|仅文本|<dd>/);
    expect(unavailHtml).toContain('计入状态暂不可用，仍可筛选团队加成。');
    expect(unavailHtml).toContain('重试计入状态');
    expect(unavailHtml).toContain('combat-level-pill level-pending');
  });

  it('preserves team-trade tags and return keys for Bohemians, Bengalis, and Spanish', () => {
    const html = renderSection({ scope: 'team-trade' });
    expect(html).toContain('命中 <span class="num nw">3 条</span>');
    expect(html).toContain('已显示 <span class="num nw">3 条</span>');
    expect(html).toContain('含单挑市场');
    expect(html).toContain('纯团战商路');
    for (const civ of ['Bohemians', 'Bengalis', 'Spanish']) {
      expect(html).toContain(`data-team-civ="${civ}"`);
      expect(html).toContain(`data-dash-return-key="team:${civ}:bonus"`);
      expect(html).toContain(`data-dash-return-key="team:${civ}:civ"`);
      expect(html).toContain(`/civ/${civ}/bonus/team`);
    }
  });
});
