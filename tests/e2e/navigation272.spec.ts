import { expect, test, type Page } from '@playwright/test';

const groups = ['战斗模拟', '经济与建造', '资料与对比'];

async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

for (const width of [360, 375, 390, 1280])
  for (const theme of ['light', 'dark'])
    test(`#272 分组入口、导航与计算页 ${width} ${theme}`, async ({ page }, info) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
      await page.goto('./#/');
      const home = page.locator('#home');
      await expect(home.locator('.home-group-title')).toHaveText(groups);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await noOverflow(page);
      expect(
        await home.locator('.num').evaluateAll((items) =>
          items.every((item) => {
            const range = document.createRange();
            range.selectNodeContents(item);
            return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size <= 1;
          }),
        ),
      ).toBe(true);
      await page.screenshot({ path: info.outputPath(`home-${theme}-${width}.png`), fullPage: true });

      if (width < 900) await page.getByRole('button', { name: '菜单', exact: true }).click();
      else await page.getByRole('button', { name: '工具', exact: true }).click();
      const panel = page.locator('#tools-menu');
      // 菜单分组名不用标题元素，避免页头的隐藏面板打乱页面标题层级。
      // #774 起手机抽屉里这些标题是可折叠的 summary，桌面仍是平铺分组标题，文案一致。
      await expect(panel.locator('.tools-group-title')).toHaveText(width < 900 ? ['战斗模拟（余 2 项）', '经济与建造（余 4 项）', '资料与对比（余 2 项）'] : groups);
      // 首页所有已上线模块入口在顶栏百科 + 去重后的工具面板并集中完整覆盖（Issue 1282）。
      const paths = await home.locator('a[href^="#/"]').evaluateAll((links) => [...new Set(links.map((link) => link.getAttribute('href')).filter((href) => href !== '#/about-data'))].sort());
      const entryHrefs = await page
        .locator('nav.mainnav a:not(.drawer-data-link):not(.drawer-repo-link)')
        .evaluateAll((links) => links.map((link) => link.getAttribute('href')));
      // Issue 1750：主导航「文明」与首页/搜索一样直达规范列表路径，无视图覆盖参数。
      expect(entryHrefs.filter((href) => href === '#/civs?view=globe')).toHaveLength(0);
      expect(entryHrefs.filter((href) => href === '#/civs')).toHaveLength(1);
      expect([...new Set(entryHrefs)].filter((href) => href !== '#/').sort()).toEqual(paths);
      // 手机抽屉先展开全部组，才能检查每组链接文字不折行（桌面本来就全展开）。
      if (width < 900) for (const group of await panel.locator('details').all()) await group.locator('summary').click();
      expect(
        await panel.getByRole('link').evaluateAll((links) =>
          links.every((link) => {
            const range = document.createRange();
            const text = [...link.childNodes].find((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim());
            if (!text) return false;
            range.selectNodeContents(text);
            return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size === 1;
          }),
        ),
      ).toBe(true);
      if (width === 1280) {
        const tops = await page
          .locator('.ngroup > .nitem, .tools > button')
          .evaluateAll((items) => items.map((item) => Math.round(item.getBoundingClientRect().top)));
        expect(new Set(tops).size).toBe(1);
      }
      await noOverflow(page);
      await panel.getByRole('link', { name: '市场买卖', exact: true }).click();
      await expect(page).toHaveURL(/#\/market(?:\?|$)/);
      await expect(panel).toBeHidden();
      await expect(page.locator('main h1')).toContainText('市场买卖');
      await noOverflow(page);

      for (const [label, route] of [
        ['市场买卖', 'market'],
        ['经济科技收益', 'eco-payoff'],
      ] as const) {
        await page.goto('./#/');
        await home.getByRole('link', { name: new RegExp(label) }).click();
        await expect(page).toHaveURL(new RegExp(`#/${route}(?:\\?|$)`));
        await expect(page.locator('main h1')).toContainText(label);
        await noOverflow(page);
      }
      expect(errors).toEqual([]);
    });

test('#272 工具菜单键盘可达，Esc 和移出焦点收起', async ({ page }) => {
  await page.goto('./#/');
  const trigger = page.getByRole('button', { name: '工具', exact: true });
  const panel = page.locator('#tools-menu');
  await trigger.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(panel.getByRole('link').first()).toBeFocused();
  await page.keyboard.press('End');
  await expect(panel.getByRole('link').last()).toBeFocused();
  await page.keyboard.press('Home');
  await expect(panel.getByRole('link').first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(panel.getByRole('link').nth(1)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(trigger).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(panel.getByRole('link').last()).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(panel).toBeHidden();
});

test('#272 / #1752 退役的 /dlc 与 /content-guide 声明式重定向且丢弃查询、后退不回环', async ({ page }) => {
  await page.goto('./#/civs');
  await expect(page.locator('#grid .card').first()).toBeVisible();
  await page.goto('./#/dlc?x=1');
  await expect(page).toHaveURL(/#\/civs$/);
  await expect(page.locator('#grid .card').first()).toBeVisible();

  await page.goto('./#/content-guide?pack=base');
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.locator('#home [data-testid="home-catalog"]')).toBeVisible();

  await page.goto('./#/content-guide?v=1&q=&mode=all&kind=all&pack=base');
  await expect(page).toHaveURL(/#\/$/);

  // replace 不新增历史栈：从重定向落地页单步后退回到重定向前一页，不在退役地址间回环。
  await page.goto('./#/civs');
  await expect(page.locator('#grid .card').first()).toBeVisible();
  await page.goto('./#/dlc');
  await expect(page).toHaveURL(/#\/civs$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/civs$/);
  await page.goto('./#/about-data');
  await expect(page.locator('main')).not.toBeEmpty();
  await page.goto('./#/content-guide');
  await expect(page).toHaveURL(/#\/$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/about-data/);
});
