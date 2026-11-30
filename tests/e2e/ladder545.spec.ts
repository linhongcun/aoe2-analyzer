import { expect, test } from '@playwright/test';

test('#545 空 Elo 的旧入口仍还原独立的全 Elo 归档', async ({ page }) => {
  for (const search of ['?elo=', '?elo=all', '?mode=arabia1v1']) {
    await page.goto(`./#/ladder${search}`);
    await expect(page.getByRole('heading', { name: '历史资料 · Age of Notes' })).toBeVisible();
    await expect(page).toHaveURL(/mode=arabia1v1&archive=185872$/);
    await expect(page.getByTestId('ladder-elo-option')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('ladder-elo-disabled')).toHaveCount(0);
    await expect(page.getByTestId('ladder-table')).toBeVisible();
  }
});

test('#545 旧合法却缺档的分段不借用全 Elo，非法分段不重写地址', async ({ page }) => {
  for (const elo of ['lt850', '850-1000', '1000-1200', '1200+', '1900+']) {
    await page.goto(`./#/ladder?elo=${encodeURIComponent(elo)}`);
    await expect(page.getByTestId('ladder-elo-disabled')).toHaveAttribute('data-elo', elo);
    await expect(page.getByTestId('ladder-empty')).toBeVisible();
    await expect(page.getByTestId('ladder-table')).toHaveCount(0);
    await expect(page.getByTestId('ladder-sample')).toHaveCount(0);
  }
  await page.goto('./#/ladder?elo=unknown');
  await expect(page.getByTestId('stats-feedback')).toHaveAttribute('data-status', 'unsupported');
  await expect(page).toHaveURL(/\?elo=unknown$/);
  await expect(page.getByTestId('ladder-table')).toHaveCount(0);
});

test('#545 首页与天梯元数据明示固定旧快照和独立历史，不承诺走势', async ({ page }) => {
  await page.goto('./#/');
  await expect(page.locator('main a[href="#/ladder"]')).toContainText('全图 4v4 旧快照的胜率、出场率与分布，另有独立历史');
  await page.goto('./#/ladder');
  await expect(page.getByRole('heading', { name: /天梯数据/ })).toBeVisible();
  const description = page.locator('meta[name="description"]');
  await expect(description).toHaveAttribute('content', /全图 4v4 随机地图旧快照.*胜率、出场率与分布.*独立的阿拉伯 1v1 历史资料/);
  await expect(description).not.toHaveAttribute('content', /走势/);
});
