import { expect, test, type Page } from '@playwright/test';

async function openHome(page: Page) {
  await page.goto('./#/');
  await expect(page.locator('#home')).toBeVisible();
}

test('#876 首页保留全部在役入口、零退役入口且无横向溢出', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openHome(page);
  await expect(page.locator('#home a[href="#/start"]')).toHaveCount(0);
  await expect(page.locator('#home [data-testid="start-game"]')).toHaveCount(0);
  await expect(page.locator('#home .home-core-card')).toHaveCount(4);
  await expect(page.locator('#home .home-group')).toHaveCount(3);
  await expect(page.locator('#home .home-card')).toHaveCount(17);
  for (const retired of ['matchup', 'team-bonuses', 'trade-income', 'team-fit', 'team-plan', 'ladder', 'match-review', 'campaigns']) {
    await expect(page.locator(`#home a[href="#/${retired}"]`)).toHaveCount(0);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('#876 390 顺读、目录标题不挤压且数字不折行', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHome(page);
  const home = page.locator('#home');
  const order = await home.evaluate((root) => ['site-title', 'home-core-title', 'home-catalog-title'].map((id) => root.querySelector('#' + id)?.getBoundingClientRect().top ?? -1));
  expect(order.every((top, index) => index === 0 || top > order[index - 1]!)).toBe(true);
  await expect(page.getByRole('heading', { name: '全站工具与资料目录', exact: true })).toBeVisible();
  expect(await home.locator('.num').evaluateAll((items) => items.every((item) => {
    const range = document.createRange();
    range.selectNodeContents(item);
    return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size <= 1;
  }))).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.locator('header.topbar .searchbtn')).toHaveCount(1);
});

test('#876 常驻顶栏搜索打开现有全局搜索', async ({ page }) => {
  await openHome(page);
  await page.locator('header.topbar .searchbtn').click();
  const dialog = page.getByRole('dialog', { name: '全局搜索' });
  await dialog.getByRole('combobox').fill('paladin');
  await expect(dialog.locator('.cmdk-list [role="option"]').first()).toContainText('Paladin');
  await expect(dialog).not.toContainText('演示范围');
});

test('#876 浅色与深色都使用主题前景，不是固定深色字', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  for (const theme of ['light', 'dark'] as const) {
    await page.goto('./#/');
    await page.evaluate((value) => localStorage.setItem('aoe2-theme', value), theme);
    await page.reload();
    await expect(page.locator('#home')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const colors = await page.locator('#site-title').evaluate((node) => ({ text: getComputedStyle(node).color, background: getComputedStyle(document.body).backgroundColor }));
    const [tr, tg, tb] = colors.text.match(/\d+/g)!.map(Number);
    const [br, bg, bb] = colors.background.match(/\d+/g)!.map(Number);
    const textLum = tr! * 0.2126 + tg! * 0.7152 + tb! * 0.0722;
    const bgLum = br! * 0.2126 + bg! * 0.7152 + bb! * 0.0722;
    expect(theme === 'light' ? textLum < bgLum : textLum > bgLum).toBe(true);
  }
});
