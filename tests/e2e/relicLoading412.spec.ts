import { expect, test } from '@playwright/test';
import { guardPage, WIDTHS } from './fixtures';

guardPage();

for (const width of WIDTHS)
  test(`#412 @${width}：造价与金流看板扣住圣物数据分包时显示加载态，释放后呈现 7 条持续生产示例入口`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    let release!: () => void;
    let requests = 0;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(/\/assets\/relicIncome-[^/]+\.js(?:\?.*)?$/, async (route) => {
      requests++;
      await held;
      await route.continue();
    });
    try {
      await page.goto('./#/dashboards/gold-and-cost');
      await expect.poll(() => requests, '必须实际扣住圣物数据分包，避免资源改名后空转').toBe(1);
      await expect(page.locator('main h1').first()).toBeVisible();
      await expect(page.locator('#dash-econ-relic .econ-loading').first()).toBeVisible();

      release();
      await expect(page.locator('#dash-econ-relic .econ-relic-grid')).toBeVisible();
      const prodLinks = page.locator('#dash-econ-relic a[href^="#/production?"]');
      expect(await prodLinks.count()).toBeGreaterThanOrEqual(7);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    } finally {
      release();
      await page.unrouteAll({ behavior: 'wait' });
    }
  });
