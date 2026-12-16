import type { Locator } from '@playwright/test';
import { expect, expectNoHorizontalOverflow, expectUnobscured44Targets, hashParams, test, type OpenHashOptions } from './fixtures';

async function visibleBox(locator: Locator, label: string) {
  const rect = await locator.boundingBox();
  if (!rect) throw new Error(`${label} 没有可见边界`);
  return { top: rect.y, bottom: rect.y + rect.height, left: rect.x, right: rect.x + rect.width, width: rect.width, height: rect.height };
}

async function expectBottomInside(locator: Locator, height: number, label: string): Promise<void> {
  const rect = await visibleBox(locator, label);
  expect(rect.bottom, label).toBeLessThanOrEqual(height);
}

async function openCatalog(openHash: (hash: string, opts?: OpenHashOptions) => Promise<void>, viewport: { width: number; height: number; hash?: string }): Promise<void> {
  const { hash = '/maps', ...size } = viewport;
  await openHash(hash, { ready: '#map-list', viewport: size, waitFonts: true });
}

test('390 与 360 冷开网格和紧凑首屏完整露出首卡（#2302）', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 360, height: 800 },
  ] as const) {
    await openCatalog(openHash, viewport);
    await expectNoHorizontalOverflow(page, `catalog ${viewport.width}`);
    await expect(page.locator('.cat-banner-metric')).toHaveCount(0);
    await expect(page.locator('.map-result-count')).toHaveText('共 83 张地图');
    await expect(page.locator('.map-catalog-toolbar .map-type-field select')).toHaveCount(0);

    const searchBox = await visibleBox(page.locator('.map-search-field'), '搜索框');
    const filterBox = await visibleBox(page.locator('.map-mobile-filter-btn'), '筛选按钮');
    expect(Math.abs(searchBox.top - filterBox.top), '搜索与筛选同行').toBeLessThanOrEqual(1);
    expect(filterBox.left, '筛选按钮位于搜索右侧').toBeGreaterThanOrEqual(searchBox.right);

    const resultBarBox = await visibleBox(page.locator('.map-result-bar'), '结果栏');
    const helpBox = await visibleBox(page.locator('.map-catalog-help > summary'), '目录说明');
    expect(helpBox.left - resultBarBox.left, '目录说明左距').toBeGreaterThanOrEqual(90);
    expect(helpBox.left - resultBarBox.left, '目录说明左距').toBeLessThanOrEqual(106);
    await expectBottomInside(page.locator('.map-result-actions .cat-view-toggle'), viewport.height, '视图切换');

    const firstCard = page.locator('[data-map-card="arabia"]');
    const firstCardBox = await visibleBox(firstCard, '首张地图卡');
    expect(firstCardBox.top, '首卡顶边上移').toBeLessThanOrEqual(470);
    expect(firstCardBox.top, '首卡在顶栏下方').toBeGreaterThanOrEqual(60);
    await expectBottomInside(firstCard.locator('.map-card-thumb'), viewport.height, '首卡缩略图');
    await expectBottomInside(page.locator('[data-map-link="arabia"]'), viewport.height, '首卡双语名称');
    await expectBottomInside(page.locator('[data-map-preview-btn="arabia"]'), viewport.height, '首卡速览');
    await expect(page.locator('[data-map-link="arabia"]')).toContainText('阿拉伯半岛');
    await expect(page.locator('[data-map-link="arabia"]')).toContainText('Arabia');

    const gridHeight = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.getByRole('button', { name: '紧凑' }).click();
    await expect(firstCard).toHaveClass(/is-compact/);
    await expectBottomInside(firstCard.locator('.map-card-thumb'), viewport.height, '紧凑首卡缩略图');
    await expectBottomInside(page.locator('[data-map-link="arabia"]'), viewport.height, '紧凑首卡名称');
    await expectBottomInside(page.locator('[data-map-preview-btn="arabia"]'), viewport.height, '紧凑首卡速览');
    await expectBottomInside(page.locator('#map-list > article:nth-child(2)'), viewport.height, '紧凑第二张完整卡');
    const compactHeight = await page.evaluate(() => document.documentElement.scrollHeight);
    expect(compactHeight, '紧凑视图显著减低整页高度').toBeLessThan(gridHeight * 0.65);
    await page.getByRole('button', { name: '网格' }).click();
    await expect(firstCard).toHaveClass(/is-grid/);
  }
});

test('覆盖三选一、精选叠加、无效占位与折叠目录说明（#2302）', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  await openCatalog(openHash, { width: 1280, height: 900 });
  await expect(page.locator('.cat-banner-metric')).toHaveCount(0);
  await expect(page.locator('.map-scope-note, .map-result-hint')).toHaveCount(0);
  await expect(page.locator('.map-result-count')).toHaveText('共 83 张地图');
  await expect(page.locator('[data-coverage-card="all"] .map-coverage-count')).toHaveCount(0);
  await expect(page.locator('[data-coverage-card="model"] .map-coverage-count')).toHaveText('4');
  await expect(page.locator('[data-coverage-card="basic"] .map-coverage-count')).toHaveText('79');
  await expect(page.locator('[data-coverage-card="featured"] .map-coverage-count')).toHaveText('30');
  await expect(page.locator('[data-coverage-card="all"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-coverage-card="model"]')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('[data-coverage-card="basic"]')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('[data-coverage-card="featured"]')).toHaveAttribute('aria-pressed', 'false');
  await expectUnobscured44Targets(
    page.locator(
      '.map-coverage-seg [data-coverage-card], [data-coverage-card="featured"], .map-catalog-help > summary, .map-result-actions .cat-view-toggle button',
    ),
    '覆盖精选说明与视图热区',
  );

  const help = page.locator('.map-catalog-help');
  const helpList = page.locator('.map-catalog-help-list');
  await expect(helpList).toBeHidden();
  const firstBefore = await visibleBox(page.locator('[data-map-card="arabia"]'), '说明展开前首卡');
  await page.locator('.map-catalog-help > summary').click();
  await expect(help).toHaveAttribute('open', '');
  await expect(helpList).toBeVisible();
  await expect(helpList).toContainText('AoE2 Companion 固定版本');
  await expect(helpList).toContainText('点卡面看速览，点地图名称或「查看详情」读完整资料。');
  const barBox = await visibleBox(page.locator('.map-result-bar'), '结果栏');
  const helpListBox = await visibleBox(helpList, '目录说明内容');
  expect(helpListBox.width, '目录说明展开占整行').toBeGreaterThanOrEqual(barBox.width - 6);
  const firstAfter = await visibleBox(page.locator('[data-map-card="arabia"]'), '说明展开后首卡');
  expect(firstAfter.top - firstBefore.top, '目录说明顺延结果列表').toBeGreaterThan(80);
  await expectNoHorizontalOverflow(page, '目录说明展开');
  await page.locator('.map-catalog-help > summary').click();
  await expect(helpList).toBeHidden();

  await page.locator('[data-coverage-card="featured"]').click();
  await expect(page.locator('.map-result-count')).toHaveText('30 / 83 张地图');
  await page.locator('[data-coverage-card="basic"]').click();
  await expect(page.locator('.map-result-count')).toHaveText('26 / 83 张地图');
  await expect(page.locator('[data-coverage-card="featured"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-coverage-card="basic"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-coverage-card="all"]').click();
  await expect(page.locator('.map-result-count')).toHaveText('30 / 83 张地图');
  await expect(page.locator('[data-coverage-card="featured"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-coverage-card="model"]').click();
  await expect(page.locator('.map-result-count')).toHaveText('4 / 83 张地图');
  await expect(page.locator('[data-coverage-card="featured"]')).toHaveAttribute('aria-pressed', 'true');

  await openHash('/maps?coverage=invalid&featured=1', { ready: '[data-testid="map-invalid-state"]', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('.map-result-count')).toHaveText('无效条件');
  await expect(page.locator('[data-coverage-card="model"] .map-coverage-count')).toHaveText('—');
  await expect(page.locator('[data-coverage-card="basic"] .map-coverage-count')).toHaveText('—');
  await expect(page.locator('[data-coverage-card="featured"] .map-coverage-count')).toHaveText('—');
  await page.getByTestId('map-invalid-chip-coverage').getByRole('button').click();
  await expect(page.locator('.map-result-count')).toHaveText('30 / 83 张地图');
  await expect(page.locator('[data-coverage-card="featured"] .map-coverage-count')).toHaveText('30');
});

test('390 覆盖精选说明视图与抽屉控件连续热区达标（#2302）', async ({ page, openHash }) => {
  await openCatalog(openHash, { width: 390, height: 844 });
  await expectUnobscured44Targets(
    page.locator(
      '.map-coverage-seg [data-coverage-card], [data-coverage-card="featured"], .map-catalog-help > summary, .map-result-actions .cat-view-toggle button, .map-catalog-toolbar .map-mobile-filter-btn',
    ),
    '手机目录顶部热区',
  );
  await page.locator('.map-catalog-toolbar .map-mobile-filter-btn').click();
  const drawer = page.locator('#map-filter-drawer');
  await expect(drawer).toBeVisible();
  await expectUnobscured44Targets(
    drawer.locator('select, .map-size-pill, .map-sort-btn, .map-share-btn, .map-drawer-done-btn, .map-preview-close'),
    '筛选抽屉控件热区',
  );
});

test('390 抽屉复制筛选链接成功反馈与拒绝后手动降级（#2302）', async ({ page, openHash }) => {
  let copied = '';
  await page.exposeFunction('recordCopiedCatalogLink', (text: string) => {
    copied = text;
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (text: string) => (window as unknown as { recordCopiedCatalogLink: (value: string) => Promise<void> }).recordCopiedCatalogLink(text),
      },
    });
  });
  await openCatalog(openHash, { width: 390, height: 844, hash: '/maps?coverage=basic&featured=1' });
  await page.locator('.map-catalog-toolbar .map-mobile-filter-btn').click();
  const drawer = page.locator('#map-filter-drawer');
  const copyButton = drawer.getByTestId('map-copy-filter-link').getByRole('button');
  await copyButton.click();
  await expect(copyButton).toContainText('已复制筛选链接');
  await expect.poll(() => copied).toContain('#/maps?coverage=basic&featured=1');
  await expect(copyButton).toHaveText(/^\s*复制筛选链接\s*$/, { timeout: 2_800 });

  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: () => Promise.reject(new Error('denied')) },
    });
  });
  await copyButton.click();
  const fallback = drawer.getByTestId('map-share-fallback');
  await expect(fallback).toBeVisible();
  await expect(fallback).toContainText('未能自动复制，已选中完整链接。请手动复制。');
  await expect(fallback.getByLabel('手动复制完整链接')).toHaveValue(/#\/maps\?coverage=basic&featured=1$/);
});

test('900 内抽屉统一筛选、901 起桌面直显且覆盖控件断点正确（#2302）', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  for (const width of [390, 900] as const) {
    await openCatalog(openHash, { width, height: 844 });
    await expect(page.locator('.map-catalog-toolbar .map-type-field select')).toHaveCount(0);
    const filterButton = page.locator('.map-catalog-toolbar .map-mobile-filter-btn');
    await expect(filterButton).toBeVisible();
    const searchBox = await visibleBox(page.locator('.map-search-field'), '搜索框');
    const filterBox = await visibleBox(filterButton, '筛选按钮');
    expect(Math.abs(searchBox.top - filterBox.top), `${width} 搜索筛选同行`).toBeLessThanOrEqual(1);

    await filterButton.click();
    const drawer = page.locator('#map-filter-drawer');
    await expect(drawer).toBeVisible();
    await expect(drawer.locator('.map-preview-titles small')).toHaveText('共 83 张地图');
    await expect(drawer.getByRole('button', { name: '关闭地图筛选' })).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(drawer.getByRole('button', { name: '查看结果' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(drawer.getByRole('button', { name: '关闭地图筛选' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);
    await expect(filterButton).toBeFocused();

    await filterButton.click();
    await expect(drawer).toBeVisible();
    const sections = await drawer.locator('.map-filter-drawer-body .map-drawer-section').allTextContents();
    expect(sections[0]).toContain('地图类型');
    expect(sections[1]).toContain('有资料的人数');
    expect(sections[2]).toContain('排序方式');
    await expect(drawer.getByTestId('map-copy-filter-link').getByRole('button')).toBeVisible();
    await drawer.getByLabel('地图类型').selectOption('closed');
    await expect(drawer.locator('.map-preview-titles small')).toHaveText('11 / 83 张地图');
    await drawer.getByRole('button', { name: '查看结果' }).click();
    await expect(drawer).toHaveCount(0);
    await expect(page.locator('#map-search-input')).toBeFocused();
    await expect(filterButton).toContainText('筛选（1）');
    await expect(page.getByTestId('map-active-chips')).toContainText('类型：封闭陆图');
    await openHash('/maps', { ready: '#map-list', viewport: { width, height: 844 } });
  }

  for (const viewport of [
    { width: 559, height: 844, stacked: true },
    { width: 560, height: 844, stacked: false },
    { width: 720, height: 900, stacked: false },
  ] as const) {
    await openCatalog(openHash, viewport);
    const segBox = await visibleBox(page.locator('.map-coverage-seg'), '覆盖分段');
    const featuredBox = await visibleBox(page.locator('[data-coverage-card="featured"]'), '精选开关');
    if (viewport.stacked) expect(featuredBox.top, '559 精选另占整行').toBeGreaterThanOrEqual(segBox.bottom);
    else expect(Math.abs(featuredBox.top - segBox.top), `${viewport.width} 覆盖精选同排`).toBeLessThanOrEqual(1);
  }

  await openCatalog(openHash, { width: 901, height: 900 });
  await expect(page.locator('.map-catalog-toolbar .map-mobile-filter-btn')).toHaveCount(0);
  await expect(page.locator('.map-catalog-toolbar .map-type-field select')).toHaveCount(1);
  await expect(page.locator('.map-filter-row-main .map-sort-seg')).toBeVisible();
  await expect(page.getByTestId('map-copy-filter-link').getByRole('button')).toBeVisible();
  await expect(page.locator('.map-filter-row-sizes')).toBeVisible();
});

test('筛空空态清空筛选与移除人数在手机首屏零裁切（#2302）', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 360, height: 800 },
  ] as const) {
    await openHash('/maps?coverage=basic&forSize=3v3&sort=name', { ready: '[data-testid="map-empty-state"]', viewport, waitFonts: true });
    await expectNoHorizontalOverflow(page, `empty ${viewport.width}`);
    await expect(page.getByTestId('map-quick-preview')).toHaveCount(0);
    await expect(page.locator('[data-coverage-card="model"] .map-coverage-count')).toHaveText('4');
    await expect(page.locator('[data-coverage-card="basic"] .map-coverage-count')).toHaveText('0');
    await expect(page.locator('[data-coverage-card="featured"] .map-coverage-count')).toHaveText('0');
    await expect(page.locator('main').getByRole('button', { name: '清空筛选', exact: true })).toHaveCount(1);
    await expectBottomInside(page.getByTestId('map-active-chips'), viewport.height, '已选条件条');
    const empty = page.getByTestId('map-empty-state');
    await expect(empty).toContainText('仅基础资料的地图没有分人数的物理资料。');
    await expectBottomInside(empty.getByRole('button', { name: '移除人数' }), viewport.height, '移除人数按钮');
    await expectBottomInside(empty.getByRole('button', { name: '清空筛选' }), viewport.height, '清空筛选按钮');
    await empty.getByRole('button', { name: '清空筛选' }).click();
    await expect(page.locator('.map-result-count')).toHaveText('共 83 张地图');
    expect(hashParams(page).get('sort')).toBe('name');
  }
});

test('390 与 1280 沿海中段两种详情回程卡位偏移不超 4px（#2302）', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1280, height: 900 },
  ] as const) {
    await openHash('/maps', { ready: '#map-list', viewport, waitFonts: true });
    const coastalCard = page.locator('[data-map-card="coastal"]');
    await coastalCard.scrollIntoViewIfNeeded();
    await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>('[data-map-card="coastal"]');
      if (el) window.scrollTo(0, Math.max(0, window.scrollY + el.getBoundingClientRect().top - 320));
    });
    const topBefore = await coastalCard.evaluate((el) => Math.round(el.getBoundingClientRect().top));

    await page.locator('[data-map-link="coastal"]').click();
    await expect(page).toHaveURL(/#\/maps\?map=coastal$/);
    await page.getByRole('button', { name: '返回目录' }).click();
    await expect(page.locator('[data-map-link="coastal"]')).toBeFocused();
    await expect(page.getByTestId('map-return-pill-coastal')).toBeVisible();
    await page.waitForTimeout(140);
    const topAfterBackButton = await coastalCard.evaluate((el) => Math.round(el.getBoundingClientRect().top));
    expect(Math.abs(topAfterBackButton - topBefore), `${viewport.width} 返回目录卡位`).toBeLessThanOrEqual(4);

    await page.locator('[data-map-link="coastal"]').click();
    await expect(page).toHaveURL(/#\/maps\?map=coastal$/);
    await page.goBack();
    await expect(page.locator('[data-map-link="coastal"]')).toBeFocused();
    await page.waitForTimeout(140);
    const topAfterPopstate = await coastalCard.evaluate((el) => Math.round(el.getBoundingClientRect().top));
    expect(Math.abs(topAfterPopstate - topBefore), `${viewport.width} 浏览器后退卡位`).toBeLessThanOrEqual(4);
  }
});

test('360 搜索无匹配与 96 字符五项压力零溢出零裁切（#2302）', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  const viewport = { width: 360, height: 800 };
  await openHash('/maps?q=zzzzzz&sort=name', { ready: '[data-testid="map-empty-state"]', viewport, waitFonts: true });
  await expectNoHorizontalOverflow(page, 'search empty 360');
  await expectBottomInside(page.getByTestId('map-empty-state').getByRole('button', { name: '清空筛选' }), viewport.height, '搜索空态清空按钮');

  const longQuery = 'z'.repeat(96);
  await openHash(`/maps?q=${longQuery}&coverage=basic&featured=1&group=closed&forSize=3v3&sort=name`, {
    ready: '[data-testid="map-empty-state"]',
    viewport,
    waitFonts: true,
  });
  await expectNoHorizontalOverflow(page, 'long pressure 360');
  const firstChipBox = await visibleBox(page.locator('.map-chip').first(), '长搜索条件');
  expect(firstChipBox.width, '长搜索条件单行省略').toBeLessThanOrEqual(viewport.width - 32);
  await expectBottomInside(page.getByTestId('map-active-chips'), viewport.height, '五项压力条件条');
  await expectBottomInside(page.getByTestId('map-empty-state').getByRole('button', { name: '移除人数' }), viewport.height, '五项压力移除人数');
  await expectBottomInside(page.getByTestId('map-empty-state').getByRole('button', { name: '清空筛选' }), viewport.height, '五项压力清空筛选');
});

test('1280 桌面首卡上移、三列同排、直显控件与常驻速览保留（#2302）', async ({ page, openHash }) => {
  await openCatalog(openHash, { width: 1280, height: 900 });
  await expectNoHorizontalOverflow(page, 'desktop catalog');
  const firstBox = await visibleBox(page.locator('[data-map-card="arabia"]'), '桌面首卡');
  expect(firstBox.top, '桌面首卡顶边').toBeLessThanOrEqual(490);
  expect(firstBox.top, '桌面首卡接近设计位置').toBeGreaterThanOrEqual(430);
  const secondBox = await visibleBox(page.locator('#map-list > article:nth-child(2)'), '桌面第二卡');
  const thirdBox = await visibleBox(page.locator('#map-list > article:nth-child(3)'), '桌面第三卡');
  expect(Math.abs(secondBox.top - firstBox.top), '前三卡同排').toBeLessThanOrEqual(1);
  expect(Math.abs(thirdBox.top - firstBox.top), '前三卡同排').toBeLessThanOrEqual(1);
  await expect(page.locator('.map-catalog-toolbar .map-type-field select')).toHaveCount(1);
  await expect(page.locator('.map-filter-row-main .map-sort-seg')).toBeVisible();
  await expect(page.getByTestId('map-copy-filter-link').getByRole('button')).toBeVisible();
  await expect(page.locator('.map-filter-row-sizes')).toBeVisible();
  await expect(page.getByTestId('map-quick-preview')).toBeVisible();
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'arabia');

  const coverageBox = await visibleBox(page.locator('.map-coverage-layout'), '覆盖精选组');
  const sizesBox = await visibleBox(page.locator('.map-filter-row-sizes'), '人数快捷行');
  expect(Math.abs(coverageBox.top - sizesBox.top), '1081 以上人数与覆盖同排').toBeLessThanOrEqual(1);
  const resultBarBox = await visibleBox(page.locator('.map-result-bar'), '桌面结果栏');
  const helpBox = await visibleBox(page.locator('.map-catalog-help > summary'), '桌面目录说明');
  expect(helpBox.left - resultBarBox.left, '桌面目录说明左距').toBeGreaterThanOrEqual(110);
  expect(helpBox.left - resultBarBox.left, '桌面目录说明左距').toBeLessThanOrEqual(122);
});
