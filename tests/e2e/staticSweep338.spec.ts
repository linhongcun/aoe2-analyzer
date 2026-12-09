import { expect, test } from '@playwright/test';
import { coldStaticPage } from './staticSweep338';
import { guardPage } from './fixtures';

guardPage();
for (const width of [360, 1280])
  test(`#338 cold sandbox readiness keeps the single h1 @${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    let visited = false;
    await coldStaticPage(page, '/sandbox', async () => {
      await expect(page.locator('main h1')).toContainText('沙盘');
      await expect(page.locator('main h1')).toHaveCount(1);
      visited = true;
    });
    expect(visited).toBe(true);
  });
