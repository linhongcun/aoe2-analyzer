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
  await expect(page.locator('#home .home-card')).toHaveCount(18);
  for (const retired of ['matchup', 'team-bonuses', 'trade-income', 'team-fit', 'team-plan', 'ladder', 'match-review', 'campaigns']) {
    await expect(page.locator(`#home a[href="#/${retired}"]`)).toHaveCount(0);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('#876 390 顺读、目录标题不挤压且数字不折行', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHome(page);
  const home = page.locator('#home');
  const order = await home.evaluate((root) =>
    ['site-title', 'home-core-title', 'home-catalog-title'].map((id) => root.querySelector('#' + id)?.getBoundingClientRect().top ?? -1),
  );
  expect(order.every((top, index) => index === 0 || top > order[index - 1]!)).toBe(true);
  await expect(page.getByRole('heading', { name: '全站工具与资料目录', exact: true })).toBeVisible();
  expect(
    await home.locator('.num').evaluateAll((items) =>
      items.every((item) => {
        const range = document.createRange();
        range.selectNodeContents(item);
        return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size <= 1;
      }),
    ),
  ).toBe(true);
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

test('#876 浅色与深色首页 Hero 都使用独立深幕浅字且满足 AA', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  for (const theme of ['light', 'dark'] as const) {
    await page.goto('./#/');
    await page.evaluate((value) => localStorage.setItem('aoe2-theme', value), theme);
    await page.reload();
    await expect(page.locator('#home')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const colors = await page.locator('#site-title').evaluate((node) => ({
      text: getComputedStyle(node).color,
      mast: getComputedStyle(document.querySelector('.home-mast')!).backgroundColor,
      body: getComputedStyle(document.body).backgroundColor,
      coreTitle: getComputedStyle(document.querySelector('#home-core-title')!).color,
    }));
    expect(colors.text).toBe('rgb(241, 239, 230)');
    expect(colors.mast).toBe('rgb(15, 23, 18)');
    expect(colors.body).not.toBe(colors.mast);
    const [tr, tg, tb] = colors.text.match(/\d+/g)!.map(Number);
    const [br, bg, bb] = colors.mast.match(/\d+/g)!.map(Number);
    const lum = (r: number, g: number, b: number) => {
      const channels = [r, g, b].map((v) => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
    };
    const ratio = (lum(tr!, tg!, tb!) + 0.05) / (lum(br!, bg!, bb!) + 0.05);
    expect(ratio).toBeGreaterThanOrEqual(4.5);
    const [cr, cg, cb] = colors.coreTitle.match(/\d+/g)!.map(Number);
    const [pbr, pbg, pbb] = colors.body.match(/\d+/g)!.map(Number);
    const bodyLum = lum(pbr!, pbg!, pbb!);
    const coreLum = lum(cr!, cg!, cb!);
    if (theme === 'light') expect(coreLum).toBeLessThan(bodyLum);
    else expect(coreLum).toBeGreaterThan(bodyLum);
  }
});
