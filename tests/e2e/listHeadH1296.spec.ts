// #296 自测（Linus）：#/builds、#/duel 的主标题改为 h1 后，外观与其它列表页的 h2 标题一致。
// #770 把 #/civs、#/units、#/techs 等列表页也升级为 h1，参照页改用仍用 h2 的 #/compare。
// Issue 1471 把 #/compare 也升级为 h1 后，全站活跃登记页已无 .lhead h2；改为断言 #/compare 与活跃 .lhead h1 列表页主标题外观一致且 .lhead h2 为 0。
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const THEMES = ['light', 'dark'] as const;
const look = (page: Page, sel: string) =>
  page
    .locator(sel)
    .first()
    .evaluate((h) => {
      const s = getComputedStyle(h);
      return { fs: s.fontSize, lh: s.lineHeight, fw: s.fontWeight, ls: s.letterSpacing, color: s.color, margin: s.margin, ff: s.fontFamily };
    });
async function go(page: Page, route: string, theme: (typeof THEMES)[number]) {
  await page.addInitScript((v) => localStorage.setItem('aoe2-theme', v), theme);
  await page.goto(`./#${route}`, { waitUntil: 'networkidle' });
  await expect(page.locator('h1').first()).toBeVisible();
}

for (const theme of THEMES)
  for (const w of [360, 1280])
    test(`${theme} @${w}：#/compare 与活跃 .lhead h1 列表页主标题外观相同`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: 800 });
      await go(page, '/compare', theme);
      await expect(page.locator('.lhead h1'), '/compare').toHaveCount(1);
      await expect(page.locator('.lhead h2'), '/compare').toHaveCount(0);
      const ref = await look(page, '.lhead h1');
      for (const route of ['/duel']) {
        await go(page, route, theme);
        expect(await look(page, '.lhead h1'), route).toEqual(ref);
        await expect(page.locator('.lhead h2'), route).toHaveCount(0);
      }
    });

test('读屏可按一级标题找到两页主标题', async ({ page }) => {
  await go(page, '/builds', 'light');
  await expect(page.getByRole('heading', { level: 1, name: '开局流程', exact: true })).toBeVisible();
  await go(page, '/duel', 'light');
  await expect(page.getByRole('heading', { level: 1, name: '单位 PK', exact: true })).toBeVisible();
});

test('#/builds、#/duel 通过 axe page-has-heading-one；两页标题层级无跳级', async ({ page }) => {
  for (const route of ['/builds', '/duel']) {
    await go(page, route, 'light');
    const r = await new AxeBuilder({ page }).withRules(['page-has-heading-one']).analyze();
    expect(
      r.violations.map((v) => v.id),
      route,
    ).toEqual([]);
  }
  for (const route of ['/builds', '/duel']) {
    await go(page, route, 'light');
    const r = await new AxeBuilder({ page }).withRules(['heading-order']).analyze();
    expect(
      r.violations.map((v) => v.id),
      route,
    ).toEqual([]);
    if (route === '/duel') {
      await page.locator('#duel details').evaluateAll((elements) =>
        elements.forEach((element) => {
          (element as HTMLDetailsElement).open = true;
        }),
      );
      const expanded = await new AxeBuilder({ page }).withRules(['heading-order']).analyze();
      expect(
        expanded.violations.map((v) => v.id),
        '展开后的单位 PK',
      ).toEqual([]);
    }
  }
});

test('#770 把原 #296 例外清单里的列表页升级为 h1 主标题', async ({ page }) => {
  for (const route of ['/civs', '/units', '/techs', '/buildings', '/bonuses']) {
    await go(page, route, 'light');
    await expect(page.locator('.lhead h1'), route).toHaveCount(1);
    await expect(page.locator('.lhead h2'), route).toHaveCount(0);
  }
});

test('issue 1778 六个百科目录页 shell h1 字阶一致', async ({ page }) => {
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    for (const route of ['/civs', '/units', '/techs', '/buildings', '/bonuses', '/maps']) {
      if (route === '/maps' && width < 900) {
        await page.addInitScript((v) => localStorage.setItem('aoe2-theme', v), 'light');
        await page.goto(`./#${route}`, { waitUntil: 'networkidle' });
        await page.getByRole('button', { name: '返回目录', exact: true }).click();
      } else {
        await go(page, route, 'light');
      }
      const h1 = page.locator('.cat-banner .lhead h1');
      await expect(h1, route).toHaveCount(1);
      await expect(h1).toHaveCSS('font-size', width >= 900 ? '32px' : '24px');
      await expect(page.locator('.lhead h2'), route).toHaveCount(0);
    }
  }
});
