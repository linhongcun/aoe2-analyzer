import {
  applyTheme,
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  openHash as openHashPage,
  test,
  type Locator,
  type Page,
} from './fixtures';

async function openPalette(page: Page, query?: string) {
  await page.keyboard.press('Control+k');
  const dialog = page.getByRole('dialog', { name: '全局搜索', exact: true });
  const box = dialog.getByRole('combobox', { name: '全局搜索', exact: true });
  await expect(box).toBeVisible();
  await expect(box).toBeFocused();
  if (query !== undefined) await box.fill(query);
  return { dialog, box, options: dialog.locator('.cmdk-list li[role="option"]') };
}

async function expectActiveVisible(list: Locator, index: number) {
  const metrics = await list.evaluate((el, dataIdx) => {
    const item = el.querySelector<HTMLElement>(`[data-idx="${dataIdx}"]`);
    if (!item) return null;
    const lr = el.getBoundingClientRect();
    const ir = item.getBoundingClientRect();
    return {
      scrollTop: el.scrollTop,
      ratio: (ir.top - lr.top) / lr.height,
      visible: ir.top >= lr.top - 1 && ir.bottom <= lr.bottom + 1,
    };
  }, index);
  expect(metrics).not.toBeNull();
  expect(metrics!.scrollTop).toBeGreaterThan(0);
  expect(metrics!.visible).toBe(true);
  expect(metrics!.ratio).toBeGreaterThan(0.2);
  expect(metrics!.ratio).toBeLessThan(0.62);
}

async function expectReadableFontSizes(dialog: Locator) {
  const bad = await dialog.evaluate((root) =>
    [...root.querySelectorAll<HTMLElement>('*')]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return false;
        const size = Number.parseFloat(getComputedStyle(el).fontSize);
        return size > 0 && size < 12;
      })
      .map((el) => `${el.tagName}.${el.className}:${getComputedStyle(el).fontSize}`),
  );
  expect(bad).toEqual([]);
}

test('桌面键盘与鼠标分批展开百科条目，落点、滚位、播报与双主题无障碍稳定', async ({ page, openHash }) => {
  await openHash('/', { ready: '#home h1', viewport: { width: 1280, height: 900 }, theme: 'light' });
  const { dialog, box, options } = await openPalette(page, '骑');
  const list = dialog.locator('.cmdk-list');
  const entitiesSec = dialog.locator('.cmdk-sec[data-group="entities"]');
  const bonusSec = dialog.locator('.cmdk-sec[data-group="bonuses"]');
  const expand = dialog.locator('[data-cmdk-action="entities-more"]');
  const live = dialog.locator('.sr-only[aria-live="polite"]');

  await expect(entitiesSec).toContainText('已显示 30 / 67 条');
  await expect(bonusSec).toContainText('已显示 0 / 34 条');
  await expect(expand).toHaveCount(1);
  await expect(expand).toContainText('再展开 30 条');
  await expect(expand).toContainText('共 67 条，还剩 37 条');
  await expect(expand.locator('.cmdk-expand-tag')).toHaveText('百科条目');
  expect(await expand.getAttribute('data-idx')).toBe('30');
  const actionBox = await expand.boundingBox();
  expect(actionBox!.width).toBeGreaterThanOrEqual(44);
  expect(actionBox!.height).toBeGreaterThanOrEqual(44);
  const actionBeforeBonus = await page.evaluate(() => {
    const action = document.querySelector('[data-cmdk-action="entities-more"]');
    const bonus = document.querySelector('[data-cmdk-action="bonus-more"]');
    return Boolean(action && bonus && action.compareDocumentPosition(bonus) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  expect(actionBeforeBonus).toBe(true);

  for (let i = 0; i < 30; i++) await page.keyboard.press('ArrowDown');
  await expect(box).toHaveAttribute('aria-activedescendant', (await expand.getAttribute('id'))!);
  await expect(dialog.locator('.cmdk-foot')).toContainText('Enter 展开');
  await page.keyboard.press('ArrowDown');
  await expect(dialog.locator('[data-cmdk-action="bonus-more"]')).toHaveClass(/\bon\b/);
  await expect(dialog.locator('.cmdk-foot')).toContainText('Enter 打开');
  await page.keyboard.press('ArrowUp');
  await expect(box).toHaveAttribute('aria-activedescendant', (await expand.getAttribute('id'))!);
  await expect(dialog.locator('.cmdk-foot')).toContainText('Enter 展开');
  await page.keyboard.press('Enter');

  const firstNew = options.nth(30);
  await expect(entitiesSec).toContainText('已显示 60 / 67 条');
  await expect(firstNew).toContainText('重装黑光铠骑兵');
  await expect(firstNew).toHaveClass(/\bon\b/);
  await expect(box).toHaveAttribute('aria-activedescendant', (await firstNew.getAttribute('id'))!);
  await expect(box).toBeFocused();
  await expect(live).toHaveText('百科条目本次展开 30 条，已显示 60 条，共 67 条。');
  await expectActiveVisible(list, 30);
  await expect(expand).toContainText('展开剩余 7 条');
  await expect(expand).toContainText('已显示 60 / 67 条');
  const chariotRows = options.filter({ hasText: '战车' });
  await expect(chariotRows).toHaveCount(3);
  await expect(chariotRows.filter({ hasText: '蜀' }).first()).toContainText('战车');
  await expect(chariotRows.filter({ hasText: '孟加拉' }).first()).toContainText('战车');

  const secondExpand = dialog.locator('[data-cmdk-action="entities-more"]');
  await secondExpand.scrollIntoViewIfNeeded();
  const clickPoint = await secondExpand.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await secondExpand.click();
  const secondNew = options.nth(60);
  await expect(entitiesSec).toContainText('67 条');
  await expect(dialog.locator('[data-cmdk-action="entities-more"]')).toHaveCount(0);
  await expect(secondNew).toContainText('攻城战象');
  await expect(secondNew).toHaveClass(/\bon\b/);
  await expect(box).toHaveAttribute('aria-activedescendant', (await secondNew.getAttribute('id'))!);
  await expect(box).toBeFocused();
  await expect(live).toHaveText('百科条目本次展开 7 条，已显示全部 67 条。');
  await expectActiveVisible(list, 60);

  await options.nth(61).dispatchEvent('mousemove', { bubbles: true, clientX: clickPoint.x, clientY: clickPoint.y });
  await expect(secondNew).toHaveClass(/\bon\b/);
  await page.keyboard.press('ArrowUp');
  await expect(box).toHaveAttribute('aria-activedescendant', (await options.nth(59).getAttribute('id'))!);
  await page.keyboard.press('ArrowDown');
  await expect(box).toHaveAttribute('aria-activedescendant', (await secondNew.getAttribute('id'))!);
  await expect(bonusSec).toContainText('已显示 0 / 34 条');
  await expect(dialog.locator('[data-cmdk-action="bonus-more"]')).toContainText('前 30 条结果已满');

  await expectNoHorizontalOverflow(page);
  await expectNoWrappedNums(page, '.cmdk', '展开行数字不折行');
  await expectReadableFontSizes(dialog);
  await expectAxeClean(page, { include: '.cmdk', tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], label: 'search-expand-1280-light' });
  await applyTheme(page, 'dark');
  await expectAxeClean(page, { include: '.cmdk', tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], label: 'search-expand-1280-dark' });
});

test('零展示页面与工具分组恢复、触控不强制聚焦、跨组解耦与查询重置', async ({ page, browser, openHash }) => {
  await openHash('/', { ready: '#home h1', viewport: { width: 390, height: 844 }, theme: 'light' });
  const { dialog, box, options } = await openPalette(page, '骑');
  await expect(dialog.locator('[data-cmdk-action="entities-more"]')).toBeVisible();
  await dialog.locator('[data-cmdk-action="entities-more"]').click();
  await expect(dialog.locator('.cmdk-sec[data-group="entities"]')).toContainText('已显示 60 / 67 条');

  await box.fill('兵');
  const pagesSec = dialog.locator('.cmdk-sec[data-group="pages"]');
  const entitiesSec = dialog.locator('.cmdk-sec[data-group="entities"]');
  const pagesMore = dialog.locator('[data-cmdk-action="pages-more"]');
  await expect(entitiesSec).toContainText('已显示 30 / 115 条');
  await expect(pagesSec).toContainText('已显示 0 / 4 条');
  await expect(dialog.locator('.cmdk-sec[data-group="bonuses"]')).toContainText('已显示 0 / 59 条');
  await expect(pagesMore).toContainText('展开全部 4 条');
  await expect(pagesMore).toContainText('前 30 条均为百科条目');
  await expect(dialog.locator('[data-cmdk-action="entities-more"]')).toContainText('还剩 85 条，可继续输入缩小范围');
  const groupOrder = await dialog.locator('.cmdk-sec').evaluateAll((els) => els.map((el) => el.getAttribute('data-group')));
  expect(groupOrder).toEqual(['entities', 'pages', 'bonuses']);

  await box.evaluate((el) => el.blur());
  await expect(box).not.toBeFocused();
  await pagesMore.dispatchEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerType: 'touch' });
  await pagesMore.dispatchEvent('mousedown', { bubbles: true, cancelable: true, button: 0 });
  await pagesMore.dispatchEvent('click', { bubbles: true, cancelable: true, button: 0 });
  await expect(pagesSec).toContainText('4 条');
  await expect(box).not.toBeFocused();
  for (const [index, label] of [
    [31, '阵容推荐'],
    [32, '训练总价'],
    [33, '混编对战'],
    [34, '1v1 数据看板'],
  ] as const) {
    await expect(options.nth(index)).toContainText(label);
  }
  await expect(options.nth(31)).toHaveClass(/\bon\b/);
  await expect(box).toHaveAttribute('aria-activedescendant', (await options.nth(31).getAttribute('id'))!);
  await expect(dialog.locator('.sr-only[aria-live="polite"]')).toHaveText('页面与工具本次已展开全部 4 条。');
  await expect(entitiesSec).toContainText('已显示 30 / 115 条');
  await expect(dialog.locator('.cmdk-sec[data-group="bonuses"]')).toContainText('已显示 0 / 59 条');

  await box.click();
  await box.fill('s');
  await expect(dialog.locator('.cmdk-sec[data-group="pages"]')).toContainText('已显示 3 / 19 条');
  await expect(dialog.locator('.cmdk-sec[data-group="entities"]')).toContainText('已显示 27 / 256 条');
  await dialog.locator('[data-cmdk-action="pages-more"]').click();
  await expect(dialog.locator('.cmdk-sec[data-group="pages"]')).toContainText('19 条');
  await expect(dialog.locator('.cmdk-sec[data-group="entities"]')).toContainText('已显示 27 / 256 条');
  await expect(dialog.locator('[data-cmdk-action="pages-more"]')).toHaveCount(0);

  await box.fill('骑');
  await expect(dialog.locator('.cmdk-sec[data-group="entities"]')).toContainText('已显示 30 / 67 条');
  await expect(dialog.locator('[data-cmdk-action="entities-more"]')).toBeVisible();
  await expect(dialog.locator('.sr-only[aria-live="polite"]')).toHaveText('');
  expect(await dialog.locator('.cmdk-list').evaluate((el) => el.scrollTop)).toBe(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  const reopened = await openPalette(page, '骑');
  await expect(reopened.dialog.locator('.cmdk-sec[data-group="entities"]')).toContainText('已显示 30 / 67 条');
  await expect(reopened.dialog.locator('[data-cmdk-action="entities-more"]')).toBeVisible();
  expect(await reopened.dialog.locator('.cmdk-list').evaluate((el) => el.scrollTop)).toBe(0);

  const touchContext = await browser.newContext({
    baseURL: `${new URL(page.url()).origin}/`,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    const touchPage = await touchContext.newPage();
    await openHashPage(touchPage, '/', { ready: '#home h1' });
    const touchPalette = await openPalette(touchPage, '兵');
    const touchBox = touchPalette.box;
    const touchPagesMore = touchPalette.dialog.locator('[data-cmdk-action="pages-more"]');
    await expect(touchPagesMore).toBeVisible();
    await touchBox.evaluate((el) => el.blur());
    await touchPagesMore.tap();
    await expect(touchPalette.dialog.locator('.cmdk-sec[data-group="pages"]')).toContainText('4 条');
    expect(await touchPage.evaluate(() => document.activeElement?.tagName)).toBe('BODY');
    await expect(touchPalette.options.nth(31)).toContainText('阵容推荐');
    await expect(touchPalette.options.nth(31)).toHaveClass(/\bon\b/);
  } finally {
    await touchContext.close();
  }

  await expectNoHorizontalOverflow(page);
  await expectNoWrappedNums(page, '.cmdk', '390px 展开行数字不折行');
  await expectAxeClean(page, { include: '.cmdk', tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], label: 'search-expand-390-light' });
});

test('窄屏大组提示、单批展完、纯百科分组与未截断查询零冗余入口', async ({ page, openHash }) => {
  await openHash('/', { ready: '#home h1', viewport: { width: 360, height: 800 }, theme: 'dark' });
  const { dialog, box } = await openPalette(page, '战');
  const entitiesSec = dialog.locator('.cmdk-sec[data-group="entities"]');
  const entitiesMore = dialog.locator('[data-cmdk-action="entities-more"]');
  await expect(entitiesSec).toContainText('已显示 28 / 169 条');
  await expect(entitiesMore).toContainText('再展开 30 条');
  await expect(entitiesMore).toContainText('还剩 141 条，可继续输入缩小范围');
  const warBox = await entitiesMore.boundingBox();
  expect(warBox!.height).toBeGreaterThanOrEqual(44);
  await expectNoHorizontalOverflow(page);
  await expectNoWrappedNums(page, '.cmdk', '360px 大组提示数字不折行');
  await expectReadableFontSizes(dialog);
  await expectAxeClean(page, { include: '.cmdk', tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], label: 'search-expand-360-dark' });
  await applyTheme(page, 'light');
  await expectAxeClean(page, { include: '.cmdk', tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], label: 'search-expand-360-light' });

  await box.fill('p');
  await expect(dialog.locator('.cmdk-sec[data-group="entities"]')).toContainText('已显示 27 / 100 条');
  await expect(entitiesMore).toContainText('还剩 73 条，可继续输入缩小范围');
  await entitiesMore.scrollIntoViewIfNeeded();
  await entitiesMore.click();
  await expect(dialog.locator('.cmdk-sec[data-group="entities"]')).toContainText('已显示 57 / 100 条');
  await expect(entitiesMore).toContainText('还剩 43 条，可继续输入缩小范围');
  await entitiesMore.scrollIntoViewIfNeeded();
  await entitiesMore.click();
  await expect(dialog.locator('.cmdk-sec[data-group="entities"]')).toContainText('已显示 87 / 100 条');
  await expect(entitiesMore).toContainText('展开剩余 13 条');
  await expect(entitiesMore).toContainText('已显示 87 / 100 条');
  await expect(entitiesMore).not.toContainText('可继续输入缩小范围');
  await entitiesMore.scrollIntoViewIfNeeded();
  await entitiesMore.click();
  await expect(dialog.locator('.cmdk-sec[data-group="entities"]')).toContainText('100 条');
  await expect(dialog.locator('[data-cmdk-action="entities-more"]')).toHaveCount(0);

  for (const [q, total] of [
    ['船', 31],
    ['弓', 37],
  ] as const) {
    await box.fill(q);
    const more = dialog.locator('[data-cmdk-action="entities-more"]');
    await expect(more).toContainText(`展开剩余 ${total - 30} 条`);
    await more.click();
    await expect(dialog.locator('.cmdk-sec[data-group="entities"]')).toContainText(`${total} 条`);
    await expect(dialog.locator('[data-cmdk-action="entities-more"]')).toHaveCount(0);
  }

  await box.fill('精锐');
  await expect(dialog.locator('.cmdk-sec[data-group="entities"]')).toContainText('已显示 30 / 73 条');
  await expect(dialog.locator('.cmdk-sec[data-group="bonuses"]')).toHaveCount(0);
  await dialog.locator('[data-cmdk-action="entities-more"]').click();
  await expect(dialog.locator('.cmdk-sec[data-group="entities"]')).toContainText('已显示 60 / 73 条');
  await expect(dialog.locator('[data-cmdk-action="entities-more"]')).toContainText('展开剩余 13 条');

  for (const q of ['骑士', '市场', '塔', '视野', '攻击']) {
    await box.fill(q);
    await expect(dialog.locator('[data-cmdk-action="entities-more"]')).toHaveCount(0);
    await expect(dialog.locator('[data-cmdk-action="pages-more"]')).toHaveCount(0);
  }
  await expectNoHorizontalOverflow(page);
});
