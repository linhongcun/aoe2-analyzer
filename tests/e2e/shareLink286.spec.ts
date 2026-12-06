import { expect, test } from '@playwright/test';

for (const width of [360, 375, 390, 1280]) {
  test(`#286 开局与盈亏平衡手动链接及数量变化 ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined }));
    for (const [route, button, label] of [
      ['/sandbox?bo=scouts-18&civ=Huns', '复制链接', '手动复制开局链接'],
      ['/duel?a=359.Byzantines.4.f.&b=569.Franks.4.f.&m=n&na=10&nb=10&be=1', '复制链接', '手动复制盈亏平衡链接'],
    ]) {
      await page.goto('./#' + route);
      await page.getByRole('button', { name: button, exact: true }).filter({ visible: true }).first().click();
      const manual = page.getByLabel(label!, { exact: true });
      await expect(manual).toBeVisible();
      const value = await manual.inputValue();
      if (route!.startsWith('/duel')) expect(value).toBe(page.url());
      else expect(new URL(value).pathname).toContain(route!.split('?')[0]!.replace('/sandbox', '/sandbox/'));
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    const manual = page.getByLabel('手动复制盈亏平衡链接', { exact: true });
    await page.locator('#duel-na').fill('11');
    await expect(manual).toHaveCount(0);
  });
}
