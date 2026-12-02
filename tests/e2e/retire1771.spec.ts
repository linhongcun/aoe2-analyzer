import { expect, test, type Page } from '@playwright/test';

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(String(error)));
  return errors;
}

const LEGACY_HASHES = [
  '#/team-bonuses',
  '#/team-bonuses/',
  '#/team-bonuses?v=1&players=Franks%2CBritons',
  '#/team-bonuses/?v=1&players=%E0%A4%A',
  '#/team-fit?v=1&mates=Britons&candidate=Franks',
  '#/team-fit/',
];

test('六组团队旧地址单次替换到洁净首页，后退不回环且无控制台或页面错误', async ({ page }) => {
  const errors = watchErrors(page);
  for (const hash of LEGACY_HASHES) {
    await page.goto(`./${hash}`);
    await expect.poll(() => new URL(page.url()).hash, hash).toBe('#/');
    await expect(page.locator('#home')).toBeVisible();
    expect(page.url()).not.toContain('team-bonuses');
    expect(page.url()).not.toContain('team-fit');
  }

  await page.goto('./');
  await expect(page.locator('#home')).toBeVisible();
  await page.evaluate(() => {
    location.hash = '/team-bonuses?v=1&players=Franks';
  });
  await expect.poll(() => new URL(page.url()).hash).toBe('#/');
  await page.goBack();
  await expect.poll(() => new URL(page.url()).hash).toBe('#/');
  await expect(page.locator('#home')).toBeVisible();
  expect(errors).toEqual([]);
});

test('首页、桌面工具、移动抽屉和全局搜索均无团队汇总入口', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('./');
  await expect(page.locator('#home a[href="#/team-bonuses"], #home a[href="#/team-fit"], #home a[href="#/team-plan"], #home a[href="#/ladder"]')).toHaveCount(0);
  await page.getByRole('button', { name: '工具', exact: true }).click();
  const tools = page.locator('#tools-menu');
  await expect(tools.locator('a[href="#/team-bonuses"], a[href="#/team-fit"], a[href="#/team-plan"], a[href="#/ladder"]')).toHaveCount(0);
  await expect(tools.getByRole('link', { name: '文明对比', exact: true })).toHaveAttribute('href', '#/compare');
  await page.keyboard.press('Escape');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: '菜单', exact: true }).click();
  const drawer = page.locator('#main-navigation #tools-menu');
  await expect(drawer.locator('a[href="#/team-bonuses"], a[href="#/team-fit"], a[href="#/team-plan"], a[href="#/ladder"]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1280, height: 800 });

  await page.keyboard.press('Control+k');
  const search = page.getByRole('combobox', { name: '全局搜索', exact: true });
  for (const query of ['团队', '团队加成', '队伍加成', 'team bonuses']) {
    await search.fill(query);
    await expect(page.locator('.cmdk-list [role="option"]').filter({ hasText: '团队加成' })).toHaveCount(0);
  }
  await search.fill('文明对比');
  await expect(page.locator('.cmdk-list [role="option"]').first()).toContainText('文明对比');
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});

test('相近拼写 404 不推荐退役页，文明对比建议保留', async ({ page }) => {
  const errors = watchErrors(page);
  for (const hash of ['#/team-bonuse', '#/team-fitt']) {
    await page.goto(`./${hash}`);
    await expect(page.getByRole('heading', { name: '找不到该页', exact: true })).toBeVisible();
    await expect(page.locator('main a[href="#/team-bonuses"]')).toHaveCount(0);
  }
  await page.goto('./#/compar');
  await expect(page.locator('main a[href="#/compare"]')).toBeVisible();
  expect(errors).toEqual([]);
});
