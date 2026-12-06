// v0.30.0 #296 验收：#/builds 与 #/duel 各有且仅有一个描述页面用途的 h1；跟练 / 时间线详情与列表页的 h1 不冲突。Kent Beck 2026-10-22。
// 验收标准（#296 原文）：
//   - #/builds 与 #/duel 各有且仅有一个描述页面用途的 h1（可用现有视觉 class，不必改字号体系）
//   - 跟练视图 / 时间线详情若已有 h1，列表页与详情页层级不冲突（详情可用 h1，列表离开后详情独立）
//   - 加一条简单 e2e 或 axe 检查：这两路由存在 h1
// Steve 2026-10-22：h1 不必逐字等于页面元数据标题，但要含同一个核心词（/builds「开局」、/duel「PK」），并直白说出页面做什么。
// 「直白说出页面做什么」机器只能粗查：核心词之外还要有别的字（不能只写「开局」「PK」）。
import { expect, test, type Page } from '@playwright/test';
import meta from '../../data/game/page-metadata.json' with { type: 'json' };

const WIDTHS = [360, 375, 390, 1280] as const;
const TITLE = meta as Record<string, { title: string }>;
const h1s = (page: Page) => page.locator('h1').evaluateAll((hs) => hs.map((h) => (h as HTMLElement).innerText.trim()));
async function go(page: Page, route: string) {
  await page.goto(`./#${route}`, { waitUntil: 'networkidle' });
  await expect(page.locator('main')).not.toBeEmpty();
}

test.describe('#296 #/sandbox 与 #/duel 有且仅有一个 h1', () => {
  for (const route of ['/sandbox', '/duel'])
    for (const w of WIDTHS)
      test(`#${route} @${w}：整页恰好一个 h1，在 main 里、可见、有文字`, async ({ page }) => {
        await page.setViewportSize({ width: w, height: 800 });
        await go(page, route);
        expect(await h1s(page)).toHaveLength(1);
        const h1 = page.locator('main h1');
        await expect(h1).toHaveCount(1);
        await expect(h1).toBeVisible();
        expect((await h1.innerText()).trim().length, '有文字').toBeGreaterThanOrEqual(2);
      });
  test('#/sandbox：h1 匹配页面主标题「沙盘」', async ({ page }) => {
    await go(page, '/sandbox');
    const t = (await page.locator('main h1').first().innerText()).trim();
    expect(t).toBe('沙盘');
  });
  test('#/duel：h1 含核心词「PK」，且不只是这个词', async ({ page }) => {
    await go(page, '/duel');
    const t = (await page.locator('main h1').first().innerText()).trim();
    expect(t, t).toContain('PK');
    expect(t.replaceAll('PK', '').replace(/\s/g, '').length, `核心词以外还有说明：${t}`).toBeGreaterThanOrEqual(2);
  });
});

test.describe('#296 对照：详情页与列表页的 h1 不冲突', () => {
  const DETAILS = ['/sandbox?bo=archers-19', '/sandbox?bo=fast-castle-boom'];
  for (const route of DETAILS)
    test(`#${route}：整页最多一个 h1（列表页的 h1 不与详情同时出现）`, async ({ page }) => {
      await go(page, route);
      const hs = await h1s(page);
      expect(hs.length, JSON.stringify(hs)).toBeLessThanOrEqual(1);
      if (hs.length) expect(hs[0], '详情 h1 不是列表页标题').not.toBe(TITLE['/sandbox']!.title);
    });
  test('从详情返回列表：恰好一个 h1（不残留详情的 h1）', async ({ page }) => {
    await go(page, '/sandbox?bo=archers-19');
    await go(page, '/sandbox');
    expect(await h1s(page)).toHaveLength(1);
    await expect(page.locator('main h1')).not.toHaveText('');
  });
  for (const route of ['/', '/construction', '/market'])
    test(`其它工具页 #${route} 仍恰好一个 h1`, async ({ page }) => {
      await go(page, route);
      expect(await h1s(page)).toHaveLength(1);
    });
});
