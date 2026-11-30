import { expect, test } from '@playwright/test';

for (const width of [390, 1280]) {
  test(`#634 ${width} 统计条件原生控件与来源按阅读顺序可 Tab`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('./#/ladder?mode=4v4&map=arabia&elo=1200-1400&period=90d');
    const mode = page.getByRole('combobox', { name: '模式', exact: true });
    const map = page.getByRole('combobox', { name: '地图', exact: true });
    await page.getByRole('button', { name: '复制分享链接' }).focus();
    await page.keyboard.press('Tab');
    await expect(mode).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(map).toBeFocused();
    await map.selectOption('all');
    await expect(map).toBeFocused();
    await expect(page.getByTestId('ladder-table')).toBeVisible();
    await map.selectOption('arabia');
    await expect(map).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: '在 AoE2Scout 查看此条件（新标签页）' })).toBeFocused();
  });
}
