import { expect, test, type Page } from '@playwright/test';
import { ALL, HOME_QUICK_SECTIONS } from '../../src/shared/nav/sections';

async function openHome(page: Page) {
  await page.goto('./#/');
  await expect(page.locator('#home')).toBeVisible();
}

test('首页保留全部在役入口、零退役入口且无横向溢出', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openHome(page);
  await expect(page.locator('#home a[href="#/start"]')).toHaveCount(0);
  await expect(page.locator('#home [data-testid="start-game"]')).toHaveCount(0);
  await expect(page.locator('#home .home-bento-card')).toHaveCount(3);
  await expect(page.locator('#home .home-wiki-tile')).toHaveCount(6);
  await expect(page.locator('#home .home-quick-card')).toHaveCount(HOME_QUICK_SECTIONS.length);
  await expect(page.locator('#home .home-group')).toHaveCount(3);
  await expect(page.locator('#home .home-card')).toHaveCount(ALL.filter((section) => section.status !== 'planned').length);
  for (const retired of ['compare', 'matchup', 'team-bonuses', 'trade-income', 'team-fit', 'team-plan', 'ladder', 'match-review', 'campaigns']) {
    await expect(page.locator(`#home a[href="#/${retired}"]`)).toHaveCount(0);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('390 顺读、目录标题不挤压且数字不折行', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHome(page);
  const home = page.locator('#home');
  const order = await home.evaluate((root) =>
    ['site-title', 'home-catalog-title'].map((id) => root.querySelector('#' + id)?.getBoundingClientRect().top ?? -1),
  );
  expect(order[1]!).toBeGreaterThan(order[0]!);
  await expect(page.getByRole('heading', { name: '全部工具与资料', exact: true })).toBeVisible();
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
  await expect(page.locator('header.topbar .searchbtn')).toBeVisible();
});

test('首页居中搜索条与热门词游侠直连全局搜索', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openHome(page);
  await page.locator('.home-search-bar').click();
  const dialog = page.getByRole('dialog', { name: '全局搜索' });
  await dialog.getByRole('combobox').fill('paladin');
  await expect(dialog.locator('.cmdk-list [role="option"]').first()).toContainText('Paladin');
  await expect(dialog).not.toContainText('演示范围');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  await page.locator('.home-hot-chip', { hasText: '游侠' }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('combobox')).toHaveValue('游侠');
  await expect(dialog.locator('.cmdk-list [role="option"]').first()).toContainText('游侠');
});

test('浅深双主题首页画布主标与百科卡均满足 AA', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const lum = (r: number, g: number, b: number) => {
    const channels = [r, g, b].map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
  };
  const ratio = (a: string, b: string) => {
    const [ar, ag, ab] = a.match(/\d+/g)!.map(Number);
    const [br, bg, bb] = b.match(/\d+/g)!.map(Number);
    const [hi, lo] = [lum(ar!, ag!, ab!), lum(br!, bg!, bb!)].sort((x, y) => y - x);
    return (hi! + 0.05) / (lo! + 0.05);
  };
  for (const theme of ['light', 'dark'] as const) {
    await page.goto('./#/');
    await page.evaluate((value) => localStorage.setItem('aoe2-theme', value), theme);
    await page.reload();
    await expect(page.locator('#home')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const colors = await page.evaluate(() => ({
      title: getComputedStyle(document.querySelector('#site-title')!).color,
      body: getComputedStyle(document.body).backgroundColor,
      wikiBg: getComputedStyle(document.querySelector('.home-wiki-card')!).backgroundColor,
      wikiTitle: getComputedStyle(document.querySelector('.home-wiki-card h2')!).color,
    }));
    expect(colors.body).toBe(theme === 'light' ? 'rgb(246, 245, 241)' : 'rgb(11, 17, 32)');
    expect(ratio(colors.title, colors.body)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(colors.wikiTitle, colors.wikiBg)).toBeGreaterThanOrEqual(4.5);
  }
});
