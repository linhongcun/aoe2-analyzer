import { expect, test, type Page } from '@playwright/test';
import { guardPage, noOverflow, WIDTHS, wrappedNums } from './v0290-helpers';

/**
 * v0.29.0 验收（#329）B 组 #316 部分：取自 Kent Beck test/v0290-acceptance @ b34fc4c tests/e2e/v0290-B.spec.ts，断言原样未改。
 */
guardPage();

// ---------- #316 ----------
const menuButton = (page: Page) => page.getByRole('button', { name: '菜单', exact: true });
const toolsButton = (page: Page) => page.getByRole('button', { name: '工具', exact: true });
test.describe('#316 首页与导航', () => {
  test('首页三组卡片的「打开」提示一致（全显示或全不显示），读屏名称不重复「打开」', async ({ page }) => {
    await page.goto('./#/');
    const cards = page.locator('#home .home-group a');
    await expect(cards.first()).toBeVisible();
    // 按实际是否看得见判断（用 CSS 统一隐藏也算「都不显示」）
    const flags = await cards.evaluateAll((els) =>
      els.map((e) => [...e.querySelectorAll('.hc-open')].some((x) => x.getClientRects().length > 0 && getComputedStyle(x).visibility !== 'hidden')),
    );
    expect(new Set(flags).size, '全显示或全不显示').toBe(1);
    const names = await cards.evaluateAll((els) =>
      els.map((e) => {
        const clone = e.cloneNode(true) as HTMLElement;
        clone.querySelectorAll('[aria-hidden="true"]').forEach((x) => x.remove());
        return e.getAttribute('aria-label') ?? clone.textContent ?? '';
      }),
    );
    expect(names.filter((n) => (n.match(/打开/g) ?? []).length > 1)).toEqual([]);
  });

  test('「侦察辨析」不再列入首页和工具菜单', async ({ page }) => {
    await page.goto('./#/');
    await expect(page.locator('#home .home-group a[href$="/scouting"]')).toHaveCount(0);
    await toolsButton(page).click();
    const panel = page.locator('#tools-menu');
    await expect(panel).toBeVisible();
    await expect(panel).not.toContainText('侦察辨析');
    await expect(panel).not.toContainText('对照相容解释');
  });

  for (const width of [360, 375, 390])
    test(`@${width} 在工具页打开抽屉：工具组直展、当前页高亮唯一；单次 Esc 关闭后焦点回到菜单按钮`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      for (const [route, label] of [
        ['/sandbox', '沙盘'],
        ['/market', '市场买卖'],
        ['/duel', '单位 PK'],
      ] as const) {
        void label; // 按 href 定位，链接里加说明文字也不影响
        await page.goto('./#' + route);
        await menuButton(page).click();
        await expect(toolsButton(page), route).toHaveCount(0);
        await expect(page.locator('nav.mainnav [aria-current="page"]'), route).toHaveCount(1);
        const current =
          route === '/sandbox'
            ? page.locator(`.ngroup a[href$="#${route}"]`)
            : route === '/duel'
              ? page.locator(`.drawer-quick a[href$="#${route}"]`)
              : page.locator(`#tools-menu a[href$="#${route}"]`);
        await expect(current).toBeVisible();
        await expect(current).toHaveAttribute('aria-current', 'page');
        await noOverflow(page);
      }
      await page.keyboard.press('Escape');
      await expect(page.locator('#main-navigation.open')).toHaveCount(0);
      await expect(menuButton(page)).toBeFocused();
    });

  for (const width of [360, 390])
    test(`守卫 @${width}：在首页、百科页打开抽屉，无二级工具按钮、常用工具可见且三组默认折叠`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      for (const route of ['/', '/civs', '/units']) {
        await page.goto('./#' + route);
        await menuButton(page).click();
        await expect(toolsButton(page), route).toHaveCount(0);
        const quickLinks = page.locator('nav.mainnav .drawer-quick a');
        await expect(quickLinks, route).toHaveCount(4);
        await expect(quickLinks.first(), route).toBeVisible();
        const groups = page.locator('#tools-menu > details');
        await expect(groups, route).toHaveCount(3);
        for (let i = 0; i < 3; i++) await expect(groups.nth(i), `${route}[${i}]`).toHaveJSProperty('open', false);
        await page.keyboard.press('Escape');
      }
    });

  test('守卫 @360：工具页抽屉按一次 Esc 关闭，焦点回到菜单按钮', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('./#/sandbox');
    await menuButton(page).click();
    await expect(page.locator('#main-navigation.open')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.locator('#main-navigation.open')).toHaveCount(0);
    await expect(menuButton(page)).toBeFocused();
  });

  test('守卫 @1280：工具页上的桌面下拉菜单仍是点击才展开', async ({ page }) => {
    await page.goto('./#/sandbox');
    await expect(toolsButton(page)).toHaveAttribute('aria-expanded', 'false');
    await toolsButton(page).click();
    await expect(toolsButton(page)).toHaveAttribute('aria-expanded', 'true');
  });

  for (const width of WIDTHS)
    test(`首页 @${width}：.num 不折行`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('./#/');
      await expect(page.locator('#home .home-group a').first()).toBeVisible();
      expect(await wrappedNums(page, 'main')).toEqual([]);
    });
});
