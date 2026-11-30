import { expect, test } from '@playwright/test';

test('#625 旧 Elo 缺档可用键盘回到同一归档的全部', async ({ page }) => {
  await page.goto('./#/ladder?mode=arabia1v1&elo=1200-1400&view=meta');
  await expect(page.getByTestId('ladder-empty')).toBeVisible();
  const missing = page.getByTestId('ladder-elo-disabled');
  await expect(missing).toHaveAttribute('aria-checked', 'true');
  await missing.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('ladder-meta-map')).toBeVisible();
  await expect(page.getByTestId('ladder-elo-option')).toBeFocused();
  await expect(page).toHaveURL(/archive=185872&view=meta$/);
});

for (const theme of ['light', 'dark']) {
  test(`#625 360 宽 ${theme} 数值与单位不换行、只有排行表可横滑`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 844 });
    await page.addInitScript((theme) => localStorage.setItem('aoe2-theme', theme), theme);
    await page.goto('./#/ladder');
    await expect(page.getByTestId('ladder-table')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    const wrapped = await page.locator('.ladder-page .num.nw').evaluateAll((nodes) =>
      nodes
        .filter((node) => {
          const range = document.createRange();
          range.selectNodeContents(node);
          const rects = [...range.getClientRects()].filter((rect) => rect.width > 0);
          return rects.some((rect) => Math.abs(rect.y - rects[0]!.y) > 2);
        })
        .map((node) => node.textContent),
    );
    expect(wrapped).toEqual([]);
    await expect(page.getByRole('region', { name: '文明排行表' })).toHaveAttribute('tabindex', '0');
  });
}
