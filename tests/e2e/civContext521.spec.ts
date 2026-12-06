import { expect, test, type Page, type TestInfo } from '@playwright/test';

const runtimeErrors = new WeakMap<Page, string[]>();
test.beforeEach(({ page }) => {
  const errors: string[] = [];
  runtimeErrors.set(page, errors);
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
});
async function healthy(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(runtimeErrors.get(page)).toEqual([]);
}
test.afterEach(async ({ page }) => healthy(page));
const params = (page: Page) => new URLSearchParams(new URL(page.url()).hash.split('?')[1]);
async function capture(page: Page, info: TestInfo, name: string) {
  await healthy(page);
  await page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true });
}

test('#521 文明情境入口预填当前文明，单边对比和生产可刷新', async ({ page }) => {
  await page.goto('./#/civ/Jurchens');
  const nav = page.getByTestId('civ-related-tools');
  for (const [name, href] of [
    ['开局流程', '#/sandbox?civ=Jurchens'],
    ['持续生产', '#/production?civ=Jurchens'],
    ['训练总价', '#/production?mode=train-total&civ=Jurchens'],
    ['文明对比', '#/compare?a=Jurchens'],
  ])
    await expect(nav.getByRole('link', { name, exact: true })).toHaveAttribute('href', href!);
  await expect(nav.getByRole('link', { name: '对局助手', exact: true })).toHaveCount(0);
  await nav.getByRole('link', { name: '持续生产', exact: true }).click();
  await expect(page.locator('#production-civ')).toHaveAttribute('data-value', 'Jurchens');
  await page.reload();
  await expect(page.locator('#production-civ')).toHaveAttribute('data-value', 'Jurchens');
  await healthy(page);
  await page.goBack();
  await nav.getByRole('link', { name: '文明对比', exact: true }).click();
  await expect(page.locator('#ca')).toHaveAttribute('data-value', 'Jurchens');
  // issue 772：缺 b 时补目录里第一个不同文明（Armenians），不再固定回落默认侧。
  await expect(page.locator('#cb')).toHaveAttribute('data-value', 'Armenians');
  await expect(page.locator('#ctab th').nth(1).getByRole('link')).toHaveAttribute('href', '#/civ/Jurchens');
  await expect.poll(() => params(page).get('a')).toBe('Jurchens');
  await expect.poll(() => params(page).get('b')).toBe('Armenians');
  await page.reload();
  await expect(page.locator('#ca')).toHaveAttribute('data-value', 'Jurchens');
  await page.goBack();
  await expect(page.locator('header.civ-identity h1')).toContainText('女真');
});

test('#521 文明目录卡详情入口是真链接，键盘与新标签可打开', async ({ page, context }) => {
  await page.goto('./#/civs');
  await page.locator('#q').fill('Jurchens');
  const link = page.locator('#grid [data-civ="Jurchens"] a.civ-card-link');
  await expect(link).toHaveAttribute('href', /^#\/civ\/Jurchens(\?|$)/);
  await expect(link).toHaveJSProperty('tagName', 'A');
  await link.focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(link).toBeFocused();
  const focus = await link.evaluate((el) => {
    const style = getComputedStyle(el);
    return { visible: el.matches(':focus-visible'), width: parseFloat(style.outlineWidth), style: style.outlineStyle };
  });
  expect(focus.visible).toBe(true);
  expect(focus.width).toBeGreaterThan(0);
  expect(focus.style).not.toBe('none');
  const popupPromise = context.waitForEvent('page');
  await link.click({ modifiers: ['ControlOrMeta'] });
  const popup = await popupPromise;
  await expect(popup.locator('header.civ-identity h1')).toContainText('女真');
  await popup.close();
  await link.press('Enter');
  await expect(page.locator('header.civ-identity h1')).toContainText('女真');
});

test('#521 单位查询文明、模拟器改选、完整文明列表且不显示回对局助手', async ({ page }) => {
  await page.goto('./#/unit/4?civ=Mongols&from=matchup&me=Mongols&opp=Chinese');
  await expect(page.locator('#unit').getByRole('link', { name: '回对局助手', exact: true })).toHaveCount(0);
  await page
    .locator('#unit-sim')
    .getByRole('button', { name: /打开科技模拟器/ })
    .click();
  await expect(page.locator('#simciv')).toHaveAttribute('data-value', 'Mongols');
  await page.locator('#simciv').click();
  await page.getByRole('dialog', { name: '文明', exact: true }).locator('[role="option"][data-civ="Chinese"]').click();
  await expect(page.locator('#simciv')).toHaveAttribute('data-value', 'Chinese');
  await page.locator('#unit-related .ca-all-toggle').click();
  await expect(page.locator('#unit-related a[href^="#/civ/"]').first()).toBeVisible();
  await expect(page.locator('#unit').getByRole('link', { name: '回对局助手', exact: true })).toHaveCount(0);
});

test('#521 科技文明上下文与概览文明列表可导航，非法文明不造链接且不显示回对局助手', async ({ page }) => {
  await page.goto('./#/tech/996?civ=Jurchens&me=Mongols&opp=Chinese');
  const nav = page.locator('#tech').getByRole('navigation', { name: '文明相关入口', exact: true });
  await expect(nav.locator('a[href="#/civ/Jurchens"]')).toContainText('女真');
  await expect(page.locator('#tech').getByRole('link', { name: '回对局助手', exact: true })).toHaveCount(0);
  expect(params(page).get('civ')).toBe('Jurchens');
  await expect(page.locator('#tech-civs a[href="#/civ/Jurchens"]')).toBeVisible();
  await nav.locator('a[href="#/civ/Jurchens"]').click();
  await expect(page.locator('header.civ-identity h1')).toContainText('女真');
  await page.goto('./#/tech/996?civ=Unknown&me=Mongols&opp=Unknown');
  await expect(page.locator('#tech h1')).toContainText('强化堡垒');
  await expect(page.locator('#tech a[href^="#/"][href*="Unknown"]')).toHaveCount(0);
  await expect(page.locator('#tech').getByRole('link', { name: '回对局助手', exact: true })).toHaveCount(0);
});

test('#521 不可用的查询文明拦截模拟并可切回归属文明，显式模拟器路径优先', async ({ page }) => {
  await page.goto('./#/unit/281?civ=Britons&tab=sim');
  await expect(page.locator('#unit-sim')).toContainText('该文明无法训练本单位，因此不给出该文明的近似模拟值。');
  await page.getByRole('region', { name: '实时战力画像' }).getByRole('button', { name: '切回法兰克', exact: true }).click();
  await expect(page.locator('#simciv')).toHaveAttribute('data-value', 'Franks');
  await page.goto('./#/unit/4/Chinese/3/199/?civ=Mongols&tab=sim&x=1&x=2');
  await expect(page.locator('#simciv')).toHaveAttribute('data-value', 'Chinese');
  await expect(page.locator('#simage')).toHaveAttribute('data-value', '3');
  await page.locator('#unit-related .ca-all-toggle').click();
  await expect(page.locator('#unit-related a[href^="#/civ/"]').first()).toBeVisible();
});

for (const width of [360, 375, 390, 1280])
  for (const theme of ['light', 'dark'])
    test(`#521 @${width} ${theme} 情境入口、目录、对比及详情文明链接`, async ({ page }, info) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
      await page.goto('./#/civ/Jurchens');
      const nav = page.getByTestId('civ-related-tools');
      await expect(nav.getByRole('link')).toHaveCount(4);
      await expect(nav.getByRole('link', { name: '职业选手视角', exact: true })).toHaveCount(0);
      await expect(page.locator('.civ-read a[href*="/players"], .civ-read a[href*="/events"]')).toHaveCount(0);
      for (const link of await nav.getByRole('link').all()) {
        const box = await link.boundingBox();
        expect(box!.width).toBeGreaterThanOrEqual(44);
        expect(box!.height).toBeGreaterThanOrEqual(44);
      }
      await capture(page, info, `civ-${width}-${theme}`);
      await expect(page.getByRole('heading', { name: '职业选手原始资料', exact: true })).toHaveCount(0);
      await healthy(page);
      await page.goto('./#/civs');
      await page.locator('#q').fill('Jurchens');
      await expect(page.locator('#grid [data-civ="Jurchens"] a.civ-card-link')).toHaveAttribute('href', /^#\/civ\/Jurchens(\?|$)/);
      await capture(page, info, `directory-${width}-${theme}`);
      await page.goto('./#/compare?a=Jurchens');
      await expect(page.locator('#ca')).toHaveAttribute('data-value', 'Jurchens');
      await expect(page.locator('#ctab th').nth(1).getByRole('link')).toHaveAttribute('href', '#/civ/Jurchens');
      const compareBox = await page.locator('#ctab th').nth(1).getByRole('link').boundingBox();
      expect(compareBox!.width).toBeGreaterThanOrEqual(44);
      expect(compareBox!.height).toBeGreaterThanOrEqual(44);
      await capture(page, info, `compare-${width}-${theme}`);
      await page.goto('./#/unit/4?civ=Mongols');
      await page.locator('#unit-related .ca-all-toggle').click();
      await expect(page.locator('#unit-related a[href^="#/civ/"]').first()).toBeVisible();
      await capture(page, info, `unit-${width}-${theme}`);
      await page.goto('./#/tech/996?civ=Jurchens');
      await expect(page.locator('#tech nav[aria-label="文明相关入口"] a[href="#/civ/Jurchens"]')).toBeVisible();
      const techBox = await page.locator('#tech-civs a[href^="#/civ/"]').first().boundingBox();
      expect(techBox!.width).toBeGreaterThanOrEqual(44);
      expect(techBox!.height).toBeGreaterThanOrEqual(44);
      await capture(page, info, `tech-${width}-${theme}`);
    });
