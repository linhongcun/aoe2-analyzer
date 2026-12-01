// v0.30.0 #335 验收（页面）：「页面上每一处日期都改对了」。来源时间戳与换算见 tests/unit/v0300-335.test.ts。Kent Beck 2026-10-22。
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const PINS = JSON.parse(readFileSync(new URL('../../data/sources/data_sources.json', import.meta.url), 'utf8')) as typeof import('../../data/sources/data_sources.json');

const DATA_VERSION = `DE ${PINS.patch.build}（${PINS.patch.date}）`;

async function mainText(page: Page, route: string): Promise<string> {
  await page.goto(`./#${route}`, { waitUntil: 'networkidle' });
  await expect(page.locator('main')).not.toBeEmpty();
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.querySelectorAll('main details').forEach((d) => ((d as HTMLDetailsElement).open = true)));
  return (await page.locator('main').innerText()) ?? '';
}

// [路由, 该来源所在行能定位的文字, 旧日期（不应再出现）, 北京时间日期]
const PAGES: [string, string, string, string][] = [
  ['/team-plan', '官方赛事说明', '2021-03-30', '2021-03-31'],
  ['/mixed-army', '官方补丁', '发布 2026-09-22', '发布 2026-09-23'],
];
test.describe('#335 页面上的来源日期按北京时间', () => {
  for (const [route, anchor, oldDate, newDate] of PAGES)
    test(`#${route}：「${anchor}」那一行显示 ${newDate}，不再显示 ${oldDate}`, async ({ page }) => {
      const lines = (await mainText(page, route)).split('\n').filter((l) => l.includes(anchor));
      expect(lines.length, `找到「${anchor}」那一行`).toBeGreaterThan(0);
      expect(
        lines.some((l) => l.includes(newDate)),
        lines.join(' | '),
      ).toBe(true);
      expect(
        lines.filter((l) => l.includes(oldDate)),
        '同一行不再有旧日期',
      ).toEqual([]);
    });


  test('对照 #/team-plan：官方论坛讨论 2021-01-03 不变', async ({ page }) => {
    expect(await mainText(page, '/team-plan')).toContain('2021-01-03 · 官方论坛社区讨论');
  });
  test('对照 #/mixed-army：其他来源发布日期不变（2022-04-18、2023-02-22、2024-07-06、2024-09-30、2023-01-20）', async ({ page }) => {
    const text = await mainText(page, '/mixed-army');
    for (const d of ['2022-04-18', '2023-02-22', '2024-07-06', '2024-09-30', '2023-01-20']) expect(text).toContain(`发布 ${d}`);
  });
});

// Steve 2026-10-22 确认：站内日期一律北京时间，185872 于 2026-09-23 01:17（北京时间）发布。
// #486：当前元信息随固定来源更新；上方历史页面的日期断言继续验证当前站点。
test('#/about-data：当前数据版本的日期与固定来源一致', async ({ page }) => {
  const text = await mainText(page, '/about-data');
  expect(text).toContain(DATA_VERSION);
  expect(text).not.toContain('DE 185872（2026-09-22）');
});
test('顶栏徽章与页脚的数据版本与固定来源一致', async ({ page }) => {
  await page.goto('./#/market', { waitUntil: 'networkidle' });
  for (const loc of [page.locator('.verbadge'), page.locator('footer a[href$="#/about-data"]')]) {
    await expect(loc.first()).toHaveAttribute('href', /#\/about-data$/);
    expect(await loc.first().textContent()).toContain(DATA_VERSION);
  }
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
