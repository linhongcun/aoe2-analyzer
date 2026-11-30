import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

interface Row {
  en: string;
  winRate: number;
  playRate: number;
  games: number;
  ci95Low: number;
  ci95High: number;
}
const snapshot = JSON.parse(readFileSync('data/game/ladder-4v4-rm-e1200-1400-90d.json', 'utf8')) as { brackets: { civs: Row[] }[] };
const ranked = [...snapshot.brackets[0]!.civs].sort((a, b) => b.winRate - a.winRate || b.games - a.games || a.en.localeCompare(b.en, 'en'));
const ids = (page: Page, prefix: string) =>
  page
    .locator(`[data-testid^="${prefix}"]`)
    .evaluateAll((nodes, prefix) => nodes.map((node) => node.getAttribute('data-testid')!.slice(prefix.length)), prefix);
const pct = (x: number) => `${x.toFixed(1)}%`;

test('#577 默认旧全图、来源、原样本和排行榜必须来自同一份已知切片', async ({ page }) => {
  await page.goto('./#/ladder');
  await expect(page.getByTestId('stats-feedback')).toContainText('旧快照 · 非当前平衡');
  await expect(page.getByRole('combobox', { name: '模式' })).toHaveValue('4v4');
  await expect(page.getByRole('combobox', { name: '地图' })).toHaveValue('all');
  await expect(page.getByText('1200–1400', { exact: true })).toBeVisible();
  await expect(page.getByText('近 90 天', { exact: true })).toBeVisible();
  await expect(page.getByTestId('ladder-hide-low')).toHaveAttribute('data-threshold', '50');
  await expect(page.getByTestId('ladder-series-note')).toContainText('走势：本快照未收录');
  await expect(page.getByTestId('ladder-footer')).toContainText('胜率不是平衡建议');
  expect(await ids(page, 'ladder-row-')).toEqual(ranked.filter(({ games }) => games >= 50).map(({ en }) => en));
  const row = ranked[0]!;
  const cell = page.getByTestId(`ladder-row-${row.en}`).getByRole('cell');
  await expect(cell.nth(2)).toHaveText(pct(row.winRate));
  await expect(cell.nth(3)).toHaveText(row.games.toLocaleString('en-US'));
  await expect(cell.nth(4)).toHaveText(pct(row.playRate));
  await expect(cell.nth(5)).toHaveText(`${pct(row.ci95Low)}–${pct(row.ci95High)}`);
});

test('#577 表、分层、分布共用同一批数据和分母；切视图不带排序/低样本参数', async ({ page }) => {
  await page.goto('./#/ladder?mode=4v4&elo=all');
  await expect(page.getByTestId('ladder-table')).toBeVisible();
  const hide = page.getByTestId('ladder-hide-low');
  await hide.uncheck();
  const rows = await ids(page, 'ladder-row-');
  await page.getByTestId('ladder-sort-games').click();
  await page.getByTestId('ladder-view-tiers').click();
  const tiers = page.getByTestId('ladder-tiers');
  await expect(tiers).toBeVisible();
  await expect(tiers.locator('.ladder-tier-band')).toHaveCount(5);
  expect(await tiers.locator('a').evaluateAll((links) => links.map((link) => link.getAttribute('href')?.split('/').at(-1)).sort())).toEqual([...rows].sort());
  await page.getByTestId('ladder-view-meta').click();
  await expect(page.getByTestId('ladder-meta-map')).toBeVisible();
  expect(await ids(page, 'ladder-meta-bubble-')).toEqual(rows);
  await expect(page).toHaveURL(/#\/ladder\?view=meta$/);
  await expect(hide).not.toBeChecked();
  await expect(page.getByTestId('ladder-sample')).toContainText('867,358 玩家出场人次');
  await page.getByTestId('ladder-view-table').click();
  await expect(page.getByTestId('ladder-sort-games').locator('..')).toHaveAttribute('aria-sort', 'descending');
});
