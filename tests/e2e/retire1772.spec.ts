import { expect, test, type Page } from '@playwright/test';

const errors = new WeakMap<Page, string[]>();
test.beforeEach(({ page }) => {
  const caught: string[] = [];
  errors.set(page, caught);
  page.on('pageerror', (error) => caught.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') caught.push(message.text());
  });
});
test.afterEach(async ({ page }) => {
  expect(errors.get(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('issue 1772 旧商路地址与查询单次 replace 回洁净首页且后退无循环', async ({ page }) => {
  for (const path of ['/trade-income', '/trade-income/', '/trade-income?mode=production&source=x', '/trade', '/trade/', '/trade?x=1']) {
    await page.goto('./#/market');
    await expect(page.getByTestId('market-page')).toBeVisible();
    await page.evaluate((value) => {
      location.hash = value;
    }, path);
    await expect.poll(() => new URL(page.url()).hash).toBe('#/');
    await expect(page.locator('#home')).toBeVisible();
    await page.goBack();
    await expect.poll(() => new URL(page.url()).hash.split('?')[0]).toBe('#/market');
    await expect(page.getByTestId('market-page')).toBeVisible();
  }
});

test('issue 1772 错拼商路地址 404 空建议，构造错拼仍推荐多人施工', async ({ page }) => {
  for (const path of ['/tradeincome', '/trade-incom']) {
    await page.goto('./#' + path);
    await expect(page.getByRole('heading', { level: 1, name: '找不到该页', exact: true })).toBeVisible();
    await expect(page.locator('.not-found-page')).toContainText(path);
    await expect(page.getByRole('heading', { name: '你是不是要找' })).toHaveCount(0);
    await expect(page.locator('.not-found-suggestions')).toHaveCount(0);
  }
  await page.goto('./#/construct');
  await expect(page.getByRole('heading', { level: 1, name: '找不到该页' })).toBeVisible();
  await expect(page.locator('.not-found-suggestions a').first()).toHaveText('多人施工');
});

test('issue 1772 三端导航收口：首页 6/3 角标、桌面 12 项、移动抽屉经济 5 项', async ({ page }) => {
  for (const theme of ['light', 'dark'] as const) {
    await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('./#/');
    await expect(page.locator('#home [data-group="economy"] .home-group-count')).toContainText('6 项');
    await expect(page.locator('#home [data-group="economy"] .home-subgroup-title')).toHaveText(['产能与开局 · 3 项', '建造与金流 · 3 项']);
    await expect(page.locator('#home [data-group="economy"]')).toContainText('核算产能配比、科技回本、开局时点、施工、圣物与市场。');
    await expect(page.locator('#home a[href="#/trade-income"]')).toHaveCount(0);

    await page.getByRole('button', { name: '工具', exact: true }).click();
    const panel = page.locator('#tools-menu');
    await expect(panel.getByRole('link')).toHaveCount(12);
    await expect(panel.locator('a[href="#/trade-income"]')).toHaveCount(0);
    await page.keyboard.press('Escape');

    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await page.getByRole('button', { name: '菜单', exact: true }).click();
    const economy = page.locator('#tools-menu > details').nth(1);
    await economy.locator('summary').click();
    await expect(economy.locator('.tools-group-items a')).toHaveCount(5);
    await expect(economy.locator('a[href="#/trade-income"]')).toHaveCount(0);
    await expect(economy.getByRole('link', { name: '市场买卖', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
  }
});

test('issue 1772 生产页正常与非法态均只有 3 条 1v1 外链且无商路占位', async ({ page }) => {
  const related = page.getByRole('navigation', { name: '相关工具' });
  await page.goto('./#/production?rows=83:109:1,38:101:3');
  await expect(related.getByRole('link')).toHaveCount(3);
  await expect(related.getByRole('link', { name: '市场买卖预算', exact: true })).toHaveAttribute('href', '#/market');
  await expect(related.getByRole('link', { name: '经济科技收益：固定村民对比研究投入与增量', exact: true })).toHaveAttribute(
    'href',
    '#/eco-payoff?civ=Franks&age=3',
  );
  await expect(related.getByRole('link', { name: '另查固定圣物收益', exact: true })).toHaveAttribute('href', '#/relic-income');
  await expect(related).not.toContainText('商路供给');

  await page.goto('./#/production?civ=Nope&rows=83:109:1');
  await expect(page.locator('.production-summary').getByRole('alert')).toContainText('链接中的文明无效');
  await expect(related.getByRole('link')).toHaveCount(3);
  await expect(related.getByRole('link', { name: '经济科技收益：固定村民对比研究投入与增量', exact: true })).toHaveAttribute('href', '#/eco-payoff');
  await expect(related).not.toContainText('商路供给');
});

test('issue 1772 搜索六词无商路工具且合法贸易实体保留，1v1 保留页冒烟', async ({ page }) => {
  await page.goto('./#/');
  await page.getByRole('button', { name: '全局搜索', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '全局搜索' });
  const input = dialog.getByRole('combobox');
  for (const query of ['商车', '商船', '商路收益', '商路供给', '贸易', 'trade']) {
    await input.fill(query);
    await expect(dialog.locator('[role="option"]', { hasText: '商路供给' }), query).toHaveCount(0);
  }
  await input.fill('贸易');
  await expect(dialog.locator('[role="option"]', { hasText: '贸易车' }).first()).toBeVisible();
  await expect(dialog.locator('[role="option"]', { hasText: '贸易船' }).first()).toBeVisible();
  await page.keyboard.press('Escape');

  for (const [path, selector] of [
    ['/market', '[data-testid="market-page"]'],
    ['/relic-income', '[data-testid="relic-income-page"]'],
    ['/construction', '[data-testid="construction-page"]'],
    ['/garrison-healing', '[data-testid="garrison-healing-page"]'],
    ['/duel', '#duel'],
  ] as const) {
    await page.goto('./#' + path);
    await expect(page.locator(selector)).toBeVisible();
  }
  await page.goto('./#/building/84#market-fees');
  await expect(page.locator('#building')).toBeVisible();
});
