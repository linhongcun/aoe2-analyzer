import { expect, test } from '@playwright/test';

test('#1228/#1816 范围溅射紧凑行覆盖战象、投石车与子形态边界', async ({ page }) => {
  const panel = page.locator('[data-trait="blast"]');
  await page.goto('./#/unit/239');
  await expect(panel.locator('[data-blast-field="radius"]')).toHaveText('0.5');
  await expect(panel.locator('[data-blast-field="damage"]')).toContainText('×0.5');
  await expect(panel.locator('[data-blast-field="level"]')).toHaveText('周边单位');
  await expect(page.locator('[data-trait="friendly-fire"]')).toHaveCount(0);
  await expect(page.locator('#unit-notes')).not.toContainText('AGE 释义');

  await page.goto('./#/unit/550');
  await expect(panel.locator('[data-blast-field="radius"]')).toHaveText('1.25');
  await expect(panel.locator('[data-blast-field="level"]')).toHaveText('含树木');
  await expect(page.getByRole('region', { name: '溅射与最小射程', exact: true })).toHaveCount(0);

  for (const id of [441, 546, 279, 542, 1980, 1252, 1253]) {
    await page.goto('./#/unit/' + id);
    await expect(page.locator('#unit-notes')).toBeVisible();
    await expect(panel).toHaveCount(0);
  }
  for (const id of [1738, 1740]) {
    await page.goto('./#/unit/' + id);
    await expect(panel).toBeVisible();
    await expect(panel.locator('[data-blast-field="radius"]')).toHaveText('0.5');
    await expect(panel.locator('[data-blast-field="damage"]')).toContainText('×0.2');
    await expect(panel.locator('[data-blast-field="level"]')).toHaveText('周边单位');
    await expect(page.locator('[data-trait="friendly-fire"]')).toHaveCount(0);
  }
});

test('#1228/#1816 掷弹兵位掩码静默省略且友军溅射紧凑呈现', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 840 });
  await page.addInitScript(() => localStorage.setItem('aoe2-theme', 'dark'));
  await page.goto('./#/unit/1911?civ=Chinese');
  const panel = page.locator('[data-trait="blast"]');
  await expect(panel.locator('[data-blast-field="damage"]')).toContainText('×1');
  await expect(panel.locator('[data-blast-field="level"]')).toHaveCount(0);
  await expect(panel).not.toContainText('编码 11');
  await expect(panel).not.toContainText('未解码');
  const friendly = page.locator('[data-trait="friendly-fire"]');
  await expect(friendly.locator('[data-blast-field="friendly-fire"]')).toContainText('×0.5');
  await expect(friendly).toContainText('仅受方减伤，不影响打出误伤。');
  await expect(friendly.locator('.num.nw').first()).toHaveCSS('white-space', 'nowrap');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
