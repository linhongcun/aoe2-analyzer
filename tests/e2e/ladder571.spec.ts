import { expect, test } from '@playwright/test';

test('#571 滚动模式切换保留合法范围；两档阿拉伯从不借用全图或历史', async ({ page }) => {
  await page.goto('./#/ladder');
  await expect(page.getByTestId('ladder-table')).toBeVisible();
  const mode = page.getByRole('combobox', { name: '模式', exact: true });
  const map = page.getByRole('combobox', { name: '地图', exact: true });
  await expect(mode.locator('option')).toHaveCount(2);
  await map.selectOption('arabia');
  await expect(page).toHaveURL(/mode=4v4&map=arabia&elo=1200-1400&period=90d$/);
  await expect(page.getByTestId('stats-feedback')).toContainText('此条件尚无已核验数据。');
  await mode.selectOption('1v1');
  await expect(page).toHaveURL(/mode=1v1&map=arabia&elo=all&period=90d$/);
  await expect(page.getByTestId('stats-feedback')).toContainText('此条件尚无已核验数据。');
  await expect(page.getByTestId('ladder-sample')).toHaveCount(0);
  await expect(page.getByTestId('ladder-table')).toHaveCount(0);
  await expect(page.getByText('全 Elo', { exact: true })).toBeVisible();
  await map.selectOption('all');
  await expect(mode).toHaveValue('4v4');
  await expect(page.getByTestId('ladder-table')).toBeVisible();
});

test('#571 滚动非法组合与合法历史缺档都不显示另一份榜', async ({ page }) => {
  await page.goto('./#/ladder?mode=4v4&elo=lt850');
  await expect(page.getByTestId('stats-feedback')).toHaveAttribute('data-status', 'unsupported');
  await expect(page.getByTestId('ladder-table')).toHaveCount(0);
  await page.goto('./#/ladder?mode=arabia1v1&elo=1200-1400');
  await expect(page.getByTestId('ladder-empty')).toBeVisible();
  await expect(page.getByTestId('ladder-table')).toHaveCount(0);
  await expect(page.getByTestId('ladder-sample')).toHaveCount(0);
});

test('#1143 窄屏历史资料只有表视图提示友好度来源', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./#/ladder?mode=arabia1v1');
  await expect(page.getByTestId('ladder-tier-source-note')).toBeVisible();
  await page.getByTestId('ladder-view-tiers').click();
  await expect(page.getByTestId('ladder-tiers')).toBeVisible();
  await expect(page.getByTestId('ladder-tier-source-note')).toHaveCount(0);
});
