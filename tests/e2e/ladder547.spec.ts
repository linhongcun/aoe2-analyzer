import { expect, test } from '@playwright/test';

test('#547 默认旧档和历史档都在首屏标明非当前平衡，区分两类日期证据', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./#/ladder');
  const old = page.getByTestId('stats-feedback');
  await expect(old.getByRole('heading', { name: '旧快照 · 非当前平衡' })).toBeInViewport();
  await expect(old.getByTestId('ladder-cutoff')).toBeInViewport();
  await expect(old).toContainText('对局统计截至 2026-10-30');
  await expect(old).toContainText('适用补丁未知');
  await expect(page.getByTestId('ladder-footer')).toContainText('胜率不是平衡建议');

  await page.goto('./#/ladder?mode=arabia1v1');
  const history = page.getByTestId('ladder-source');
  await expect(history.getByRole('heading', { name: '历史资料 · Age of Notes' })).toBeInViewport();
  await expect(history).toContainText('窗口止日 2026-11-01（推定）');
  await expect(history).toContainText('历史获取 2026-11-01');
  await expect(history).toContainText('补丁 185872');
  await expect(history).not.toContainText('对局统计截至');
  await expect(page.getByTestId('ladder-footer')).toContainText('胜率不是平衡建议');
});
