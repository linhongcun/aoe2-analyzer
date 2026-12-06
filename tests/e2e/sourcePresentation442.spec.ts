import { expect, test, type Page } from '@playwright/test';

const BUILD_IDS = ['archers-19', 'drush-fc', 'fast-castle-boom', 'fast-castle-knights', 'feudal-drush-18', 'hybrid-fish-18', 'maa-archers-18', 'scouts-18'];
const internalText = /f09ed56|main\s+8d669ac|src\/content\/build-orders\/|themkdemiiir\/aoe2-guide@|\b(?:SHA256|CSV|commit)\b/i;
const buildSources = (page: Page) => page.getByRole('region', { name: '开局来源与估算限制', exact: true });

async function expectPublicBuildSource(page: Page, id: string) {
  const sources = buildSources(page);
  await expect(sources).toBeVisible();
  await expect(sources).not.toContainText(internalText);
  await expect(sources).toContainText('Microsoft');
  if (id !== 'hybrid-fish-18') {
    await expect(sources).toContainText('MIT License');
    await expect(sources).toContainText('Mehmet Kaan Demir');
    await expect(sources.getByRole('link').first()).toHaveAttribute('href', /^https:\/\/aoe2guide\.com\/en\/builds\//);
    await expect(sources.locator('.tl-source-url').first()).toContainText('https://aoe2guide.com/en/builds/');
    await expect(sources).toContainText('2026-10-11');
  }
}

for (const id of BUILD_IDS) {
  test(`#442 ${id} 时间线底部来源公开且完整`, async ({ page }) => {
    await page.goto(`./#/builds?bo=${id}`);
    await expectPublicBuildSource(page, id);
  });
}

for (const view of ['practice', 'print'] as const) {
  test(`#442 旧链接 view=${view} 清除 view 后仍展示完整公开来源`, async ({ page }) => {
    await page.goto(`./#/builds?bo=scouts-18&view=${view}`);
    await expect.poll(() => new URL(page.url()).hash).toBe('#/sandbox?bo=scouts-18');
    await expectPublicBuildSource(page, 'scouts-18');
  });
}

for (const width of [360, 375, 390, 1280])
  for (const theme of ['light', 'dark']) {
    test(`#442 来源布局 ${width} ${theme}`, async ({ page }, info) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
      await page.goto('./#/builds?bo=fast-castle-knights');
      await expectPublicBuildSource(page, 'fast-castle-knights');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await buildSources(page).screenshot({ path: info.outputPath(`build-source-timeline-${width}-${theme}.png`) });
      expect(errors).toEqual([]);
    });
  }
