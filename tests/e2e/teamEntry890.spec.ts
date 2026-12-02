import { expect, test } from '@playwright/test';

test('首页、工具菜单和搜索只有一个团队加成入口', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('#home [data-testid="home-catalog"]')).toBeVisible();
  await expect(page.locator('#home a[href="#/team-bonuses"]')).toHaveCount(1);
  await expect(page.locator('#home a[href="#/team-fit"], #home a[href="#/team-plan"], #home a[href="#/ladder"]')).toHaveCount(0);
  await page.getByRole('button', { name: '工具', exact: true }).click();
  const tools = page.locator('#tools-menu');
  await expect(tools.getByRole('link', { name: '团队加成', exact: true })).toHaveAttribute('href', '#/team-bonuses');
  await expect(tools.getByRole('link', { name: '团队', exact: true })).toHaveCount(0);
  await expect(tools.getByRole('link', { name: '文明搭配', exact: true })).toHaveCount(0);
  await expect(tools.getByRole('link', { name: '天梯数据', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+k');
  const search = page.getByRole('combobox', { name: '全局搜索', exact: true });
  for (const query of ['团队', '团队加成', '队伍加成']) {
    await search.fill(query);
    await expect(page.locator('.cmdk-list [role="option"]').first()).toContainText('团队加成');
  }
  for (const query of ['文明搭配', 'team fit', '天梯数据']) {
    await search.fill(query);
    await expect(page.locator('.cmdk-list [role="option"]')).toHaveCount(0);
  }
});

test('旧团队搭配地址单次重定向到洁净团队加成页，无分区页签或自环面包屑', async ({ page }) => {
  await page.goto('./#/team-fit?v=1&mates=Britons&candidate=Franks');
  await expect.poll(() => new URL(page.url()).hash).toBe('#/team-bonuses');
  await expect(page.getByRole('heading', { level: 1, name: '团队加成一屏汇总', exact: true })).toBeVisible();
  await expect(page.locator('header.tool-head nav.crumbs')).toHaveText(/首页\s*团队加成/);
  await expect(page.getByTestId('team-sections')).toHaveCount(0);
  await expect(page.locator('nav.team-sections')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '玩家 1 文明：法兰克', exact: true })).toBeVisible();
  await expect(page.locator('.team-error')).toHaveCount(0);
});

test('对比页深链与团队计划退役规则保持', async ({ page }) => {
  await page.goto('./#/team-plan');
  await expect.poll(() => new URL(page.url()).hash).toBe('#/');
  await expect(page.locator('#home')).toBeVisible();
  await page.goto('./#/compare');
  await page.getByRole('link', { name: '查看这两个文明的团队加成来源', exact: true }).click();
  await expect(page).toHaveURL(/#\/team-bonuses\?/);
  await expect(page.getByRole('heading', { level: 1, name: '团队加成一屏汇总', exact: true })).toBeVisible();
});
