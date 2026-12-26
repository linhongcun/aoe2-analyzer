import { expect, expectAxeClean, expectNoHorizontalOverflow, test, wrappedNums } from './fixtures';

/**
 * 全站参数化健康巡检：
 * 覆盖 pageRegistry.ts 中全部 20 个活跃页面 + 5 类代表性详情路由的：
 * 1. 无运行时/控制台错误加载与唯一可见 h1；
 * 2. 桌面（1280×900）与 360px 窄屏零横向溢出、`.num`/`.nw` 零折行；
 * 3. 代表性页面双主题 Axe WCAG 2.0 AA 无障碍扫描；
 * 4. 全量历史下线路由重定向表与 404 恢复体验。
 */

interface RouteCheck {
  readonly path: string;
  readonly ready: string;
  readonly h1?: RegExp;
  readonly axe?: boolean;
}

const ACTIVE_ROUTES: readonly RouteCheck[] = [
  { path: '/', ready: '#home [data-testid="home-catalog"]', h1: /帝国时代/, axe: true },
  { path: '/civs', ready: '#grid .card', h1: /文明/, axe: true },
  { path: '/units', ready: '#ugrid .unit-row', h1: /单位/, axe: true },
  { path: '/buildings', ready: '#bgrid .card', h1: /建筑/ },
  { path: '/techs', ready: '#tgrid .tech-row', h1: /科技/ },
  { path: '/maps', ready: '.map-guide', h1: /地图/ },
  { path: '/bonuses', ready: '#blist li', h1: /文明加成/ },
  { path: '/sandbox', ready: '#builds [data-testid="sbx-reading-tabs"]', h1: /沙盘/, axe: true },
  { path: '/dashboards/ceilings', ready: '#dashboard', h1: /满科之最/ },
  { path: '/dashboards/early-unlocks', ready: '#dashboard', h1: /提前解锁/ },
  { path: '/dashboards/team-bonuses', ready: '#dashboard', h1: /全文明团队加成/ },
  { path: '/dashboards/breakpoints', ready: '#dashboard', h1: /关键升级断点/ },
  { path: '/dashboards/mechanisms', ready: '#dashboard', h1: /高倍克制与特殊机制/ },
  { path: '/dashboards/gathering', ready: '#dashboard', h1: /采集与农田实效/ },
  { path: '/dashboards/gold-and-cost', ready: '#dashboard', h1: /造价折扣与多元金流/ },
  { path: '/dashboards/eco-benchmarks', ready: '#dashboard', h1: /科技回本与爆兵基建/ },
  { path: '/dashboards/civ-model', ready: '#dashboard', h1: /时代与缺金模型/ },
  { path: '/simulator', ready: '#simwork .simtab', h1: /科技模拟器/, axe: true },
  { path: '/duel', ready: '#duel-res .duel-win', h1: /单位 PK/, axe: true },
  { path: '/formations', ready: '[data-testid="formations-page"]', h1: /阵容推荐/, axe: true },
  { path: '/siege', ready: '[data-testid="siege-page"]', h1: /攻城拆建筑/ },
  { path: '/production', ready: '[data-testid="production-page"]', h1: /持续生产/, axe: true },
  { path: '/construction', ready: '[data-testid="construction-page"]', h1: /多人施工/ },
  { path: '/eco-payoff', ready: '[data-testid="eco-payoff-page"]', h1: /经济科技收益/ },
  { path: '/market', ready: '.market-page', h1: /市场买卖/ },
  { path: '/about-data', ready: 'main table.stat', h1: /关于数据/ },
  // 代表性详情路由
  { path: '/civ/Franks', ready: '#detail h1', h1: /法兰克/, axe: true },
  { path: '/civ/Franks/bonus/2', ready: '#bonus h1' },
  { path: '/unit/569', ready: '#unit h1', h1: /游侠/, axe: true },
  { path: '/building/82', ready: '#building h1', h1: /城堡/ },
  { path: '/tech/12', ready: '#tech h1' },
];

const AXE_ROUTES = ACTIVE_ROUTES.filter((r) => r.axe);

interface SummaryAuditIssue {
  readonly text: string;
  readonly reason: string;
}

const AUDIT_SUMMARIES_JS = () => {
  const isVisibleEl = (el: Element): boolean => {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) === 0) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  };
  const hasVisibleChevron = (summary: Element): boolean => {
    const icons = summary.querySelectorAll('.ds-disclosure-chevron, svg.lucide-chevron-down, svg.lucide-chevron-up, svg.lucide-chevron-right');
    for (const icon of icons) {
      if (isVisibleEl(icon)) return true;
    }
    return false;
  };
  const hasShapedPseudo = (summary: Element, pseudo: '::before' | '::after'): boolean => {
    const cs = getComputedStyle(summary, pseudo);
    if (cs.content === 'none' || cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
    const w = parseFloat(cs.width);
    const h = parseFloat(cs.height);
    if (!(w > 0 && h > 0)) return false;
    const hasBorder = [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth].some((bw) => parseFloat(bw) > 0);
    const hasBg = cs.backgroundImage !== 'none' || (cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent');
    return hasBorder || hasBg;
  };
  const hasDualStateAction = (summary: Element): boolean => {
    const pairs: readonly [string, string][] = [
      ['.bd-armour-action-expand', '.bd-armour-action-collapse'],
      ['.mix-rules-more', '.mix-rules-less'],
    ];
    for (const [a, b] of pairs) {
      const elA = summary.querySelector(a);
      const elB = summary.querySelector(b);
      if (elA && elB && (isVisibleEl(elA) || isVisibleEl(elB))) return true;
    }
    const dual = summary.querySelectorAll('[data-disclosure-state]');
    if (dual.length >= 2) {
      for (const node of dual) {
        if (isVisibleEl(node)) return true;
      }
    }
    return false;
  };
  const isMarkerCleared = (summary: Element): boolean => {
    const cs = getComputedStyle(summary);
    if (cs.display !== 'list-item' || cs.listStyleType === 'none') return true;
    const markerContent = getComputedStyle(summary, '::marker').content;
    return markerContent === '""' || markerContent === 'none';
  };
  const issues: SummaryAuditIssue[] = [];
  const summaries = document.querySelectorAll('main details > summary');
  for (const summary of summaries) {
    if (!isVisibleEl(summary)) continue;
    const label = (summary.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (summary.hasAttribute('aria-expanded')) {
      issues.push({ text: label, reason: 'native summary has forbidden aria-expanded' });
    }
    if (isMarkerCleared(summary) && !hasVisibleChevron(summary) && !hasShapedPseudo(summary, '::before') && !hasShapedPseudo(summary, '::after') && !hasDualStateAction(summary)) {
      issues.push({ text: label, reason: 'marker cleared without visible disclosure indicator' });
    }
  }
  return issues;
};

test('全站 25 条活跃路由桌面端（1280×900）加载、唯一 h1、无溢出、数字不折行与折叠提示守卫', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  for (const route of ACTIVE_ROUTES) {
    await openHash(route.path, { ready: route.ready, waitFonts: true });
    const h1 = page.locator('main h1:visible');
    await expect(h1, `unique h1 on ${route.path}`).toHaveCount(1);
    if (route.h1) await expect(h1, `h1 text on ${route.path}`).toContainText(route.h1);
    await expectNoHorizontalOverflow(page, `1280 overflow on ${route.path}`);
    expect(await wrappedNums(page, 'main', ':is(.num, .nw):not(:has(.healing-metric-sub))'), `1280 wrapped nums on ${route.path}`).toEqual([]);
    expect(await page.evaluate(AUDIT_SUMMARIES_JS), `disclosure hints on ${route.path}`).toEqual([]);
  }
});

test('折叠提示计算样式守卫反向自检：装饰图标、隐藏箭头与手写 aria-expanded 必被捕获', async ({ page, openHash }) => {
  await openHash('/siege', { ready: '[data-testid="siege-page"]' });
  const issues = await page.evaluate(() => {
    const host = document.createElement('div');
    host.id = '__disclosure_probe__';
    host.innerHTML = [
      '<details><summary style="display:flex"><svg class="lucide lucide-info" width="16" height="16" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/></svg>查看说明</summary></details>',
      '<details><summary style="display:flex"><svg class="lucide lucide-chevron-down" style="display:none" width="16" height="16" viewBox="0 0 24 24"></svg>隐藏箭头</summary></details>',
      '<details><summary aria-expanded="false" style="display:list-item">禁用属性</summary></details>',
    ].join('');
    document.querySelector('main')?.appendChild(host);
    return true;
  });
  expect(issues).toBe(true);
  const found = await page.evaluate(AUDIT_SUMMARIES_JS);
  await page.evaluate(() => document.getElementById('__disclosure_probe__')?.remove());
  expect(found).toHaveLength(3);
  expect(found.map((x) => x.text)).toEqual(expect.arrayContaining(['查看说明', '隐藏箭头', '禁用属性']));
});

test('全站 25 条活跃路由窄屏（360×760）加载、无水平溢出与数字不折行', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 360, height: 760 });
  for (const route of ACTIVE_ROUTES) {
    await openHash(route.path, { ready: route.ready, waitFonts: true });
    await expectNoHorizontalOverflow(page, `360 overflow on ${route.path}`);
    expect(await wrappedNums(page, 'main', ':is(.num, .nw):not(:has(.healing-metric-sub))'), `360 wrapped nums on ${route.path}`).toEqual([]);
  }
});

for (const theme of ['light', 'dark'] as const) {
  test(`代表性核心页面 WCAG 2.0 AA 无障碍扫描（${theme}）`, async ({ page, openHash }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    for (const route of AXE_ROUTES) {
      await openHash(route.path, { ready: route.ready, theme, waitFonts: true });
      await expectAxeClean(page, { include: 'main', label: `axe ${theme} ${route.path}` });
    }
  });
}

test('活跃别名与保留兼容重定向路由单次 replace 落地且不污染历史栈', async ({ page, openHash }) => {
  test.setTimeout(60_000);
  const redirects: readonly [string, string, string][] = [
    ['/tree', '#/civs', '#grid .card'],
    ['/dlc', '#/civs', '#grid .card'],
    ['/list', '#/civs', '#grid .card'],
    ['/tree/Britons', '#/civ/Britons#techtree', '#detail h1'],
    ['/garrison', '#/building/109?tab=garrison&gmode=heal&civ=Britons&age=3', '[data-testid="building-healing-panel"]'],
    ['/garrison-general', '#/building/109?tab=garrison&gmode=heal&civ=Britons&age=3', '[data-testid="building-healing-panel"]'],
    ['/garrison-healing', '#/building/109?tab=garrison&gmode=heal&civ=Britons&age=3', '[data-testid="building-healing-panel"]'],
    ['/relic-income', '#/dashboards/gold-and-cost', '[data-testid="dashboard-migration-banner"]'],
    ['/compare', '#/', '#home'],
    ['/compare?a=Franks&b=Britons', '#/', '#home'],
    ['/compare?theater=naval#compare-eval', '#/', '#home'],
    ['/builds?bo=scouts-18&civ=Franks', '#/sandbox?civ=Franks', '[data-testid="bo-legacy-notice"]'],
    ['/dashboard?tab=economy&farms=24&hc=1', '#/dashboards/gathering?farms=24&hc=1', '#dash-econ-physical'],
    ['/civ/Armenians#formations', '#/formations?civ=Armenians', '[data-testid="formations-result"]'],
  ];

  for (const [oldPath, expectedHash, ready] of redirects) {
    await openHash('/civs', { ready: '#grid .card' });
    await page.goto(`./#${oldPath}`);
    await expect(page.locator(ready).first(), `redirect ready for ${oldPath}`).toBeVisible();
    await expect.poll(() => new URL(page.url()).hash, `redirect target for ${oldPath}`).toBe(expectedHash);
    await expect(page.locator('.not-found-page')).toHaveCount(0);
    await page.goBack();
    await expect(page, `back from ${oldPath}`).toHaveURL(/#\/civs$/);
  }
});

test('404 未知路由、拼写建议、退役页零残留与恢复入口', async ({ page, openHash }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHash('/this-page-does-not-exist-xyz', { ready: '.not-found-page' });
  await expect(page.getByRole('heading', { level: 1, name: '找不到该页', exact: true })).toBeVisible();
  await expect(page).toHaveTitle('找不到该页 | 帝国时代 II 分析器');
  await expectNoHorizontalOverflow(page);

  // 打开全局搜索并 Esc 关闭，回首页
  const content = page.locator('.not-found-page');
  await content.getByRole('button', { name: '打开全局搜索', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '全局搜索', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await content.getByRole('link', { name: '回首页', exact: true }).click();
  await expect(page.locator('#home')).toBeVisible();

  // 有效拼写建议跳转 + 退役路径不出现在建议中
  await openHash('/simulat', { ready: '.not-found-page' });
  const simulatorSuggestion = page.locator('.not-found-suggestions a[href="#/simulator"]');
  await expect(simulatorSuggestion).toBeVisible();
  await simulatorSuggestion.click();
  await expect(page).toHaveURL(/#\/simulator$/);

  for (const retiredTypo of ['/team-bonuse', '/mathcup', '/trade-incom', '/match-revie', '/compar']) {
    await openHash(retiredTypo, { ready: '.not-found-page' });
    const hrefs = await page.locator('.not-found-suggestions a').evaluateAll((els) => els.map((e) => e.getAttribute('href') ?? ''));
    for (const href of hrefs) {
      const route = href.includes('#') ? href.slice(href.indexOf('#') + 1) : href;
      expect(route).not.toMatch(/^\/(compare|matchup|team-bonuses|team-fit|trade-income|match-review|team-plan|start)(\/|$|\?)/);
    }
  }

  // 非法静态深链不冒充页面
  await openHash('/builds/scouts-18', { ready: '.not-found-page' });
  await expect(page.getByRole('heading', { level: 1, name: '找不到该页', exact: true })).toBeVisible();
});
