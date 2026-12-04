import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

const buildings: { id: number; zh: string }[] = JSON.parse(readFileSync('data/game/buildings.json', 'utf8'));
const splashRegion = (page: import('@playwright/test').Page) => page.getByRole('region', { name: '溅射与最小射程', exact: true });

test('#712/#1816 投石车无重复溅射区块，说明区紧凑保留溅射事实与原生链接', async ({ page }) => {
  for (const [id, radius, name, level] of [
    [280, '1', '轻型投石车', '周边单位'],
    [550, '1.25', '中型投石车', '含树木'],
    [588, '1.5', '重型投石车', '含树木'],
  ] as const) {
    await page.goto(`./#/unit/${id}`);
    await expect(page.locator('#unit h1')).toContainText(name);
    await expect(splashRegion(page)).toHaveCount(0);
    await expect(page.locator('#unit-core')).toContainText('最小射程 3');
    const blast = page.locator('[data-trait="blast"]');
    await expect(blast.locator('[data-blast-field="radius"]')).toHaveText(radius);
    await expect(blast.locator('[data-blast-field="level"]')).toHaveText(level);
    const desc = page.locator('#unit-notes .ud-desc');
    await expect(desc).not.toContainText(/\([ \t]*\)|（[ \t]*）/);
    for (const word of ['大学', '修道院', ...(id === 588 ? [] : ['攻城武器厂'])]) {
      await expect(desc).toContainText(`(${word})`);
      await expect(desc.getByRole('link', { name: word, exact: true })).toHaveAttribute('href', `#/building/${buildings.find((b) => b.zh === word)!.id}`);
    }
  }
  await page.goto('./#/unit/38');
  await expect(splashRegion(page)).toHaveCount(0);
  await page.goto('./#/unit/331');
  await expect(splashRegion(page)).toHaveCount(0);
  await expect(page.locator('#unit-notes .ud-desc')).toContainText('打包后可移动，展开后可攻击');
  await expect(page.locator('#unit-notes .ud-desc')).not.toContainText('组装后才能移动');
});
