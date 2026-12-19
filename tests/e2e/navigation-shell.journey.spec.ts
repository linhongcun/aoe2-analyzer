/**
 * Navigation shell & portal journey: desktop dual-dropdown menus covering all home modules,
 * keyboard navigation & Esc focus return, 360px mobile drawer, theme toggle, home quick tools,
 * compare retirement redirects, share receipts & topbar a11y hygiene.
 */
import {
  applyTheme,
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectResponsiveClean,
  openRoute,
  test,
} from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

test('desktop dual-dropdown navigation covers all home modules with full keyboard support', async ({ page }) => {
  await openRoute(page, '/', '#home [data-testid="home-catalog"]', { viewport: { width: 1280, height: 900 } });
  const home = page.locator('#home');
  await expect(home.locator('.home-group-title')).toHaveText(['战斗模拟', '经济与建造', '资料与数据']);

  // Wiki menu: 6 links + Esc returns focus
  const wikiTrigger = page.getByRole('button', { name: '百科', exact: true });
  const wikiPanel = page.locator('#wiki-menu');
  await wikiTrigger.click();
  await expect(wikiPanel).toBeVisible();
  await expect(wikiPanel.getByRole('link')).toHaveCount(6);
  await page.keyboard.press('Escape');
  await expect(wikiPanel).toBeHidden();
  await expect(wikiTrigger).toBeFocused();

  // Tools menu: 3 groups, 9 links, keyboard Home/End/ArrowDown/Esc
  const toolsTrigger = page.getByRole('button', { name: '工具', exact: true });
  const toolsPanel = page.locator('#tools-menu');
  await toolsTrigger.focus();
  await page.keyboard.press('Enter');
  await expect(toolsPanel).toBeVisible();
  await expect(toolsPanel.locator('.tools-group-name')).toHaveText(['战斗模拟', '经济与建造', '资料与数据']);
  await expect(toolsPanel.getByRole('link')).toHaveCount(9);

  // Union of topbar nav links covers every active home route
  const homeHrefs = await home
    .locator('a[href^="#/"]')
    .evaluateAll((links) => [...new Set(links.map((l) => l.getAttribute('href')).filter((h) => h && h !== '#/about-data'))].sort());
  const navHrefs = await page
    .locator('nav.mainnav a:not(.drawer-data-link):not(.drawer-repo-link)')
    .evaluateAll((links) => [...new Set(links.map((l) => l.getAttribute('href')).filter((h) => h && h !== '#/'))].sort());
  expect(navHrefs).toEqual(homeHrefs);

  await page.keyboard.press('Tab');
  await expect(toolsPanel.getByRole('link').first()).toBeFocused();
  await page.keyboard.press('End');
  await expect(toolsPanel.getByRole('link').last()).toBeFocused();
  await page.keyboard.press('Home');
  await expect(toolsPanel.getByRole('link').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(toolsPanel).toBeHidden();
  await expect(toolsTrigger).toBeFocused();
});

test('360px mobile drawer, active group expansion, theme toggle & compare retirement redirects', async ({ page }) => {
  await openRoute(page, '/siege', 'main h1', { viewport: { width: 360, height: 900 } });
  const menuBtn = page.getByRole('button', { name: '菜单', exact: true });
  await menuBtn.click();
  const nav = page.getByRole('dialog', { name: '主导航', exact: true });
  await expect(nav).toBeVisible();
  await expect(nav.locator('.drawer-quick a')).toHaveCount(6);

  const groups = page.locator('#tools-menu > details');
  await expect(groups).toHaveCount(2);
  await expect(groups.nth(0)).toHaveJSProperty('open', true);
  await expect(groups.nth(1)).toHaveJSProperty('open', false);
  await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(menuBtn).toBeFocused();

  // Compare retirement routes land cleanly on home without history loop
  for (const legacy of ['/compare', '/compare?a=Franks&b=Britons', '/compare?theater=naval#compare-eval']) {
    await openRoute(page, legacy, '#home');
    await expect(page).toHaveURL(/#\/$/);
  }

  // Theme toggle & WCAG AA across home shell
  await applyTheme(page, 'dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await applyTheme(page, 'light');
  await expectResponsiveClean(page, { scope: 'body', widths: [360, 1280], themes: ['light', 'dark'], label: 'nav-shell' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectAxeClean(page, { include: 'header.topbar', tags: AXE_TAGS, label: 'topbar axe' });
  await expectNoHorizontalOverflow(page);
});

test('share receipts reset cleanly when switching entities or parameters', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openRoute(page, '/duel?m=r&bud=1500', '[data-t="duel-compare-a"]', { viewport: { width: 1280, height: 900 } });
  const copyBtn = page.getByRole('button', { name: /复制页面链接|链接已复制/ }).first();
  await expect(copyBtn).toHaveText('复制页面链接');
  await copyBtn.click();
  await expect(copyBtn).toHaveText('链接已复制');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('bud=1500');

  await page.locator('#duel-bud').fill('1501');
  await expect(copyBtn).toHaveText('复制页面链接');
  await copyBtn.click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('bud=1501');
});
