import { expect, test } from '@playwright/test';

test('#569 固定历史获取日不随访问日期变动，统计截止与人次分开', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-15T12:00:00Z'));
  await page.goto('./#/ladder');
  const summary = page.getByTestId('stats-feedback');
  await expect(summary).toContainText('对局统计截至 2026-10-30');
  await expect(summary).toContainText('最近成功获取 2026-11-01');
  await expect(summary).toContainText('适用补丁未知');
  await expect(summary).not.toContainText(/更新于|867,358/);
  await expect(page.getByTestId('ladder-sample')).toContainText('867,358 玩家出场人次');
  await page.clock.setFixedTime(new Date('2026-12-15T12:00:00Z'));
  await page.reload();
  await expect(summary).toContainText('最近成功获取 2026-11-01');
  await expect(summary).not.toContainText('更新于');
});

test('#569 打开默认天梯和历史资料不请求外部来源', async ({ page }) => {
  const hits: string[] = [];
  page.on('request', (request) => {
    if (/aoestats\.io|ageofnotes\.com|aoe2scout\.com|web\.archive\.org/i.test(request.url())) hits.push(request.url());
  });
  await page.goto('./#/ladder');
  await expect(page.getByTestId('ladder-table')).toBeVisible();
  await page.getByRole('link', { name: '阿拉伯 1v1 历史资料' }).click();
  await expect(page.getByTestId('ladder-table')).toBeVisible();
  expect(hits).toEqual([]);
});
