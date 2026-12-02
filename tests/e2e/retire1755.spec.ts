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
test.afterEach(({ page }) => expect(errors.get(page)).toEqual([]));

test('#1755 旧天梯与团队搭配地址单次 replace 重定向并丢弃旧查询', async ({ page }) => {
  await page.goto('./#/ladder?mode=arabia1v1');
  await expect.poll(() => new URL(page.url()).hash).toBe('#/');
  await expect(page.locator('#home h1')).toBeVisible();
  expect(await page.evaluate(() => history.length)).toBeGreaterThan(0);

  await page.goto('./#/team-fit?v=1&mates=Britons&candidate=Franks');
  await expect.poll(() => new URL(page.url()).hash).toBe('#/team-bonuses');
  await expect(page.getByTestId('team-bonuses-page')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: '团队加成一屏汇总', exact: true })).toBeVisible();
});

test('#1755 阿拉伯地图忽略旧天梯统计参数且不渲染天梯推荐', async ({ page }) => {
  await page.goto('./#/maps?map=arabia&statsMode=1v1&statsElo=all&statsPeriod=90d');
  const article = page.getByRole('article', { name: /阿拉伯半岛 Arabia/ });
  await expect(article).toBeVisible();
  await expect(article.locator('.map-overview')).toBeVisible();
  await expect(page.locator('[data-testid="map-positions"]')).toHaveCount(0);
  await expect(page.locator('[data-testid^="map-ladder"], [data-testid^="ladder"]')).toHaveCount(0);
  await expect(page.locator('a[href*="#/ladder"]')).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText('天梯数据');
  const gap = await page.evaluate(() => {
    const head = document.querySelector('.map-detail-head')!.getBoundingClientRect();
    const overview = document.querySelector('.map-overview')!.getBoundingClientRect();
    return overview.top - head.bottom;
  });
  expect(gap).toBe(12);
});

test('#1755 下线词不再进入搜索，保留别名仍直达团队加成', async ({ page }) => {
  await page.goto('./#/');
  await page.getByRole('button', { name: '全局搜索', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '全局搜索' });
  for (const term of ['天梯', '天梯数据', '文明搭配']) {
    await dialog.getByRole('combobox').fill(term);
    await expect(dialog.getByRole('option')).toHaveCount(0);
  }
  for (const term of ['团队', '团队加成', '队伍加成']) {
    await dialog.getByRole('combobox').fill(term);
    await expect(dialog.getByRole('option', { name: /团队加成/ }).first()).toBeVisible();
  }
  await dialog.getByRole('combobox').press('Enter');
  await expect.poll(() => new URL(page.url()).hash.split('?')[0]).toBe('#/team-bonuses');
});
