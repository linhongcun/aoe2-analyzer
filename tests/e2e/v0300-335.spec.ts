// v0.30.0 #335 验收（页面）：「页面上每一处日期都改对了」。来源时间戳与换算见 tests/unit/v0300-335.test.ts。Kent Beck 2026-10-22。
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const PINS = JSON.parse(
  readFileSync(new URL('../../data/sources/data_sources.json', import.meta.url), 'utf8'),
) as typeof import('../../data/sources/data_sources.json');

const DATA_VERSION = `DE ${PINS.patch.build}（${PINS.patch.date}）`;

async function mainText(page: Page, route: string): Promise<string> {
  await page.goto(`./#${route}`, { waitUntil: 'networkidle' });
  await expect(page.locator('main')).not.toBeEmpty();
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.querySelectorAll('main details').forEach((d) => ((d as HTMLDetailsElement).open = true)));
  return (await page.locator('main').innerText()) ?? '';
}

// Steve 2026-10-22 确认：站内日期一律北京时间，185872 于 2026-09-23 01:17（北京时间）发布。
// #486：当前元信息随固定来源更新；上方历史页面的日期断言继续验证当前站点。
test('#/about-data：当前数据版本的日期与固定来源一致', async ({ page }) => {
  const text = await mainText(page, '/about-data');
  expect(text).toContain(DATA_VERSION);
  expect(text).not.toContain('DE 185872（2026-09-22）');
});
test('首页数据注记与页脚的数据版本与固定来源一致', async ({ page }) => {
  await page.goto('./#/', { waitUntil: 'networkidle' });
  await expect(page.locator('header.topbar .verbadge')).toHaveCount(0);
  expect(await page.locator('.home-data-note').textContent()).toContain(DATA_VERSION);
  const footerLink = page.locator('footer a[href$="#/about-data"]').first();
  await expect(footerLink).toHaveAttribute('href', /#\/about-data$/);
  expect(await footerLink.textContent()).toContain(DATA_VERSION);
});

// Steve 2026-10-22（PR #351 范围追加）：「关于数据」来源表的提交日期按北京时间。
// 历史来源的 2026-09-22T19:2xZ → 2026-09-23 换算仍由 tests/unit/v0300-335.test.ts 固定验证。
test('#/about-data 来源表：当前固定提交和北京时间日期与来源清单一致', async ({ page }) => {
  await mainText(page, '/about-data');
  const rows = Object.entries(PINS.sources);
  await expect(page.locator('main .src-table tbody tr')).toHaveCount(rows.length);
  for (const [k, source] of rows) {
    const repo = `${source.repo}@${source.commit.slice(0, 7)}`;
    const cells = page.locator(`main tr[data-t="src-${k}"] td`);
    await expect(cells, `src-${k} 那一行`).toHaveCount(4);
    await expect(cells.nth(1)).toContainText(repo);
    await expect(cells.nth(1).locator('a')).toHaveAttribute('href', `https://github.com/${source.repo}/tree/${source.commit}/${source.path}`);
    expect((await cells.nth(2).innerText()).trim(), `${repo} 的日期`).toBe(source.date);
  }
});
