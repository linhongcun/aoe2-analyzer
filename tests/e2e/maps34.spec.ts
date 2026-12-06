import { expect, test } from '@playwright/test';

const LEGACY_MAPS = [
  { name: '阿拉伯半岛', en: 'Arabia' },
  { name: '竞技场', en: 'Arena' },
  { name: '游牧', en: 'Nomad' },
  { name: '岛屿', en: 'Islands' },
];

for (const width of [360, 375, 390, 1280]) {
  test(`地图资料 ${width}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (e) => {
      if (e.type() === 'error') errors.push(e.text());
    });
    await page.goto('./#/maps');
    const search = page.getByRole('searchbox', { name: '搜索地图', exact: true });
    const nav = page.getByRole('navigation', { name: '选择地图' });
    await expect(page.locator('.map-guide article')).toHaveCount(1);
    for (const [index, map] of LEGACY_MAPS.entries()) {
      if (width < 900 && index > 0) await page.getByRole('button', { name: '返回目录', exact: true }).click();
      await search.fill(map.en);
      await nav.getByRole('button', { name: `${map.name} ${map.en}`, exact: true }).click();
      const section = page.getByRole('article', { name: `${map.name} ${map.en}`, exact: true });
      await expect(section.getByRole('img', { name: /地图预览/ })).toBeVisible();
      await expect(section.locator('.map-overview').getByRole('heading', { name: '地图特点', exact: true })).toBeVisible();
      await expect(section.locator('.map-overview').getByRole('heading', { name: '地形与侦察', exact: true })).toBeVisible();
      await expect(section.locator('.map-overview').getByRole('heading', { name: '开局参考', exact: true })).toBeVisible();
      await expect(section.getByRole('heading', { name: '资源特点' })).toHaveCount(0);
      await expect(section.locator('a[href^="#/civ/"]')).toHaveCount(0);
      await expect(section.locator('a[href^="#/builds?bo="]')).toHaveCount(0);
      await expect(section.getByRole('region', { name: '码头与渔船经济' })).toHaveCount(0);
      const provenance = section.locator('.map-detail-provenance');
      await expect(provenance).not.toHaveAttribute('open');
      await provenance.locator('summary').click();
      await expect(provenance).toHaveAttribute('open');
      await expect(provenance.locator('a[href^="https://"]')).toHaveCount(3);
      await provenance.locator('summary').click();
      await expect(provenance).not.toHaveAttribute('open');
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`maps-${width}.png`), fullPage: true });
    expect(errors).toEqual([]);
  });
}
