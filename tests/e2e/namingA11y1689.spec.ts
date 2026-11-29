import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { guardPage, noOverflow, setTheme, wrappedNums } from './v0290-helpers';

guardPage();

async function contrastRatio(locator: Locator): Promise<number> {
  return locator.evaluate((el) => {
    const parse = (input: string): [number, number, number, number] => {
      const parts = input.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0, 1];
      return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0, parts[3] ?? 1];
    };
    const over = (top: [number, number, number, number], under: [number, number, number, number]): [number, number, number, number] => {
      const alpha = top[3] + under[3] * (1 - top[3]);
      const rgb = [0, 1, 2].map((i) => (top[i] * top[3] + under[i] * under[3] * (1 - top[3])) / alpha) as [number, number, number];
      return [...rgb, alpha];
    };
    const luminance = ([r, g, b]: [number, number, number]) => {
      const channel = (value: number) => {
        const c = value / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    };
    const fg = parse(getComputedStyle(el).color);
    const ownBg = parse(getComputedStyle(el).backgroundColor);
    let ancestor = el.parentElement;
    const layers: [number, number, number, number][] = [];
    while (ancestor) {
      const bg = parse(getComputedStyle(ancestor).backgroundColor);
      if (bg[3] > 0) layers.push(bg);
      if (bg[3] === 1) break;
      ancestor = ancestor.parentElement;
    }
    let under: [number, number, number, number] = [255, 255, 255, 1];
    for (let i = layers.length - 1; i >= 0; i -= 1) under = over(layers[i]!, under);
    const composited = over(ownBg, under);
    const bg: [number, number, number] = [composited[0], composited[1], composited[2]];
    const l1 = luminance([fg[0], fg[1], fg[2]]);
    const l2 = luminance(bg);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  });
}

async function expectAa(locator: Locator, label: string) {
  await expect(locator).toBeVisible();
  const ratio = await contrastRatio(locator);
  expect(ratio, label).toBeGreaterThanOrEqual(4.5);
  return ratio;
}

async function openSearch(page: Page, query: string) {
  await page.goto('./#/civs');
  await page.locator('header .searchbtn').click();
  const dialog = page.getByRole('dialog', { name: '全局搜索', exact: true });
  await dialog.getByRole('combobox', { name: '全局搜索' }).fill(query);
  return dialog;
}

test('1689 版本更新公共命名、旧词搜索兼容与单位建筑章节文案', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./#/patches');
  await expect(page.getByRole('heading', { level: 1, name: '版本更新', exact: true })).toBeVisible();
  await expect(page.getByText('按版本浏览已收录的官方更新档案。', { exact: true })).toBeVisible();
  await expect(page.locator('nav.crumbs')).toContainText('版本更新');
  await expect(page.locator('header nav')).toContainText('版本更新');
  await expect(page.locator('header nav')).not.toContainText('更新历史');

  await page.goto('./#/about-data');
  await expect(page.getByRole('link', { name: '查看版本更新', exact: true })).toBeVisible();
  await page.goto('./#/patches/not-a-version');
  await expect(page.getByRole('link', { name: '返回版本更新', exact: true })).toBeVisible();

  for (const query of ['更新历史', '版本补丁', '补丁', '版本档案', '版本更新', 'gengxin', 'buding', 'banben']) {
    const dialog = await openSearch(page, query);
    const first = dialog.getByRole('option').first();
    await expect(first, query).toContainText('版本更新');
    await page.keyboard.press('Escape');
  }
  const dialog = await openSearch(page, '补丁 188329');
  await expect(dialog.getByRole('option').first()).toContainText('DE Update 188329');

  await page.goto('./#/unit/1699');
  await expect(page.locator('.ud-jump')).toContainText('科技模拟器');
  await expect(page.locator('.ud-jump')).toContainText('更新日志');
  await expect(page.locator('#unit-history').getByRole('heading', { level: 2, name: '更新日志', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '打开科技模拟器', exact: true }).first()).toBeVisible();

  await page.goto('./#/building/82');
  await expect(page.locator('.bd-jump')).toContainText('更新日志');
  await expect(page.locator('#building-history').getByRole('heading', { level: 2, name: '更新日志', exact: true })).toBeVisible();
  expect(await wrappedNums(page, '#building')).toEqual([]);
  await noOverflow(page);
});

test('1689 三处浅色 AA 对比度、深色不低退、目标容器 Axe 与键盘焦点', async ({ page }) => {
  for (const theme of ['light', 'dark'] as const) {
    await setTheme(page, theme);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('./#/maps');
    await expect(page.locator('.map-catalog .map-tag-guide').first()).toBeVisible();
    const catalogGuide = page.locator('.map-catalog .map-tag-guide').first();
    await expectAa(catalogGuide, `${theme} map catalog`);
    await catalogGuide.hover();
    await expectAa(catalogGuide, `${theme} map catalog hover`);
    await catalogGuide.evaluate((el) => (el.closest('button') as HTMLButtonElement | null)?.focus());
    await expectAa(catalogGuide, `${theme} map catalog focus`);
    const selected = page.locator('.map-catalog button[aria-pressed="true"] .map-tag-guide').first();
    if ((await selected.count()) > 0) await expectAa(selected, `${theme} map selected`);
    await expect(page.locator('.map-catalog button[aria-pressed="true"]').first()).toBeVisible();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await noOverflow(page);
    let axe = await new AxeBuilder({ page }).include('.map-list-pane').withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(axe.violations, `${theme} map axe`).toEqual([]);

    await page.goto('./#/unit/38');
    await expectAa(page.locator('.ud-reverse-source').first(), `${theme} reverse badge`);
    await expectAa(page.locator('.ud-sim-entry .ud-btn').first(), `${theme} simulator button`);
    const simButton = page.getByRole('button', { name: '打开科技模拟器', exact: true }).first();
    await simButton.hover();
    await expectAa(page.locator('.ud-sim-entry .ud-btn').first(), `${theme} simulator hover`);
    await simButton.focus();
    await expect(simButton).toBeFocused();
    await expectAa(page.locator('.ud-sim-entry .ud-btn').first(), `${theme} simulator focus`);
    axe = await new AxeBuilder({ page }).include('#unit-reverse-counters').withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(axe.violations, `${theme} reverse axe`).toEqual([]);
    axe = await new AxeBuilder({ page }).include('.ud-sim-entry').withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(axe.violations, `${theme} simulator axe`).toEqual([]);
  }

  for (const theme of ['light', 'dark'] as const) {
    await setTheme(page, theme);
    for (const width of [1280, 390, 360] as const) {
      await page.setViewportSize({ width, height: width === 1280 ? 800 : width === 390 ? 844 : 760 });
      await page.goto('./#/maps?map=arena');
      await expect(page.locator('#map-details .map-tag-guide')).toBeVisible();
      await expectAa(page.locator('#map-details .map-tag-guide'), `${theme} ${width} detail guide`);
      await page.goto('./#/unit/38');
      await expectAa(page.locator('.ud-reverse-source').first(), `${theme} ${width} reverse badge`);
      await expectAa(page.locator('.ud-sim-entry .ud-btn').first(), `${theme} ${width} simulator button`);
      await noOverflow(page);
    }
  }
});

test('1689 章节再次点击重新激活定位，明确键盘滚屏后不被自动抢回', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./#/unit/38');
  const chapter = page.locator('.ud-jump').getByRole('button', { name: '更新日志', exact: true });
  await chapter.click();
  await expect(page).toHaveURL(/tab=history/);
  await expect.poll(async () => page.locator('#unit-history').evaluate((el) => el.getBoundingClientRect().top)).toBeLessThan(150);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  const beforeKeyScroll = await page.evaluate(() => window.scrollY);
  await page.keyboard.press('PageUp');
  await expect.poll(async () => page.evaluate(() => window.scrollY)).toBeLessThan(beforeKeyScroll - 80);
  await page.waitForTimeout(500);
  const movedTop = await page.locator('#unit-history').evaluate((el) => el.getBoundingClientRect().top);
  expect(movedTop).toBeGreaterThan(200);
  await page.waitForTimeout(400);
  expect(await page.locator('#unit-history').evaluate((el) => el.getBoundingClientRect().top)).toBeCloseTo(movedTop, 1);
  await chapter.click();
  await expect.poll(async () => page.locator('#unit-history').evaluate((el) => el.getBoundingClientRect().top)).toBeLessThan(150);
  expect(new URL(page.url()).hash).toContain('tab=history');
});
