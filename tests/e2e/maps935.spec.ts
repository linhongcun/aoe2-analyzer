import { expect, test, type Locator, type Page } from '@playwright/test';
import { pickCiv } from './helpers/civPicker';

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
    const l1 = luminance([fg[0], fg[1], fg[2]]);
    const l2 = luminance([composited[0], composited[1], composited[2]]);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  });
}

test('#935/#1757 @1280 空地址、点选、统一 4 层客观详情、无效链接与筛选恢复', async ({ page }, testInfo) => {
  const errors = trackErrors(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/maps');
  await expect(page.getByRole('heading', { level: 1, name: '标准随机地图', exact: true })).toBeVisible();
  await expect(page.locator('.cat-banner-metric')).toContainText('83');
  await expect(page.locator('.cat-banner-metric')).toContainText('张标准随机地图');
  await expect(page.locator('.map-source')).toContainText(
    '图像与官方说明来自 AoE2 Companion。预览用于辨认地形，实际布局随版本和随机种子变化；这里不表示当前天梯地图池。',
  );
  await expect(page.locator('.map-source')).not.toContainText('收录 83 张标准随机地图');
  const search = page.getByRole('searchbox', { name: '搜索地图', exact: true });
  await expect(search).toBeVisible();
  await expect(page.locator('a.nitem[data-t="maps"]').first()).toBeVisible();
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'arabia');
  expect(page.url()).not.toMatch(/[?&]map=/);
  await expect(page.getByText('推荐', { exact: true })).toHaveCount(0);
  await expect(page.locator('[data-testid="map-sd3"], [data-testid="map-tactics"], [data-testid="map-positions"]')).toHaveCount(0);
  await expect(page.locator('.map-detail-jump, .map-tag-guide, .map-tag-topic')).toHaveCount(0);
  const searchBox = await search.boundingBox();
  expect((searchBox?.y ?? 999) + (searchBox?.height ?? 0)).toBeLessThan(900);
  await page.screenshot({ path: testInfo.outputPath('maps-1280-arabia.png') });
  const list = await page.locator('.map-list-pane').boundingBox();
  const detail = await page.locator('.map-detail-pane').boundingBox();
  expect(list && detail && list.x + list.width <= detail.x + 1).toBeTruthy();

  await page.getByRole('button', { name: '黑森林 Black Forest', exact: true }).click();
  await expect(page).toHaveURL(/#\/maps\?map=black-forest$/);
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'black-forest');
  await expect(page.locator('#map-details .map-overview h4')).toHaveText(['地图特点', '地形与侦察', '开局参考']);
  const provenance = page.locator('#map-details .map-detail-provenance');
  await expect(provenance).not.toHaveAttribute('open');
  await provenance.locator('summary').click();
  await expect(provenance).toHaveAttribute('open');
  await expect(provenance.locator('ul li a')).toHaveCount(3);
  await expect(provenance).toContainText('© Microsoft');
  await page.screenshot({ path: testInfo.outputPath('maps-1280-black-forest.png') });

  for (const invalidId of ['not-a-map', 'sd3-thin-ice']) {
    await page.goto(`./#/maps?map=${invalidId}`);
    await expect(page.getByRole('alert')).toHaveText('链接里的地图不存在');
    await expect(page.locator('#map-details')).toHaveCount(0);
    expect(page.url()).toContain(`map=${invalidId}`);
    await page.getByRole('button', { name: '阿拉伯半岛 Arabia', exact: true }).click();
    await expect(page).toHaveURL(/#\/maps\?map=arabia$/);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'arabia');
  }

  await page.getByRole('combobox', { name: '地图类型', exact: true }).selectOption('closed');
  await expect(page.locator('.map-result-count')).toContainText('11 / 83 张');
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'arena');
  await expect(page).toHaveURL(/#\/maps\?map=arena$/);
  await page.getByRole('button', { name: '清除筛选', exact: true }).click();
  await page.goto('./#/maps');
  await page.getByRole('combobox', { name: '地图类型', exact: true }).selectOption('closed');
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'arena');
  expect(page.url()).not.toMatch(/[?&]map=/);

  await search.fill('没有这张图');
  await expect(page.locator('.map-result-count')).toHaveText('没有匹配的地图，请换一个名称或清除筛选。');
  await expect(page.locator('#map-details')).toHaveCount(0);
  expect(page.url()).not.toMatch(/[?&]map=/);
  await page.screenshot({ path: testInfo.outputPath('maps-1280-empty.png') });
  await page.getByRole('button', { name: '清除筛选', exact: true }).click();

  await page.goto('./#/maps?map=islands');
  const islands = page.locator('#map-details');
  await expect(islands).toHaveAttribute('data-map-id', 'islands');
  await expect(islands.locator('.map-overview h4')).toHaveText(['地图特点', '地形与侦察', '开局参考']);
  await expect(islands.getByRole('region', { name: '码头与渔船经济' })).toHaveCount(0);
  await expect(islands.locator('a[href^="#/builds"], a[href^="#/civ/"]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('#935/#1757 @1280 深色下点选只写 map 且选中行英文名满足 AA/AAA 对比度', async ({ page }, testInfo) => {
  const errors = trackErrors(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.addInitScript(() => localStorage.setItem('aoe2-theme', 'dark'));
  await page.goto('./#/maps');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: '游牧 Nomad', exact: true }).click();
  await expect(page).toHaveURL(/#\/maps\?map=nomad$/);
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'nomad');
  await expect(page.locator('#map-details')).not.toContainText('入门示例文明');
  const selectedEn = page.locator('.map-catalog button[aria-pressed="true"] .map-row-en');
  const ratio = await contrastRatio(selectedEn);
  expect(ratio).toBeGreaterThanOrEqual(7.0);
  await page.screenshot({ path: testInfo.outputPath('maps-1280-dark.png') });
  expect(errors).toEqual([]);
});

test('#1571/#1757 @1280 左侧粘性目录独立滚动与条件式切图回顶（紧凑详情高度适配）', async ({ page }) => {
  const errors = trackErrors(page);

  // 1) 在 1280×600 下展开来源区块使详情高于目录面板，实测目录 sticky 固定在 top=80px 且内部可独立滚动
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto('./#/maps?map=arabia');
  await page.locator('#map-details .map-detail-provenance > summary').click();
  const stickyStyle = await page.locator('.map-list-pane').evaluate((el) => {
    const s = getComputedStyle(el);
    return {
      position: s.position,
      top: s.top,
      overflowY: s.overflowY,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    };
  });
  expect(stickyStyle.position).toBe('sticky');
  expect(stickyStyle.top).toBe('80px');
  expect(stickyStyle.overflowY).toBe('auto');
  expect(stickyStyle.scrollHeight).toBeGreaterThan(stickyStyle.clientHeight);

  const stickyMetrics = await page.evaluate(() => {
    const workspace = document.querySelector('.map-workspace')!;
    const listPane = document.querySelector('.map-list-pane')!;
    const detailPane = document.querySelector('.map-detail-pane')!;
    const workspaceTop = workspace.getBoundingClientRect().top + window.scrollY;
    const listHeight = listPane.getBoundingClientRect().height;
    const detailHeight = detailPane.getBoundingClientRect().height;
    const maxStickyScroll = Math.max(0, detailHeight - listHeight);
    const targetScroll = Math.round(workspaceTop - 80 + Math.min(40, maxStickyScroll / 2));
    window.scrollTo(0, targetScroll);
    return {
      listHeight,
      detailHeight,
      scrollY: window.scrollY,
      pinnedTop: Math.round(listPane.getBoundingClientRect().top),
    };
  });
  expect(stickyMetrics.detailHeight).toBeGreaterThan(stickyMetrics.listHeight);
  expect(stickyMetrics.pinnedTop).toBeGreaterThanOrEqual(78);
  expect(stickyMetrics.pinnedTop).toBeLessThanOrEqual(82);

  // 2) 在 1280×800 下：微滚（详情顶边仍在 80px 下方）切图不跳顶；深滚到底（详情顶边滚出 80px 之上）点击与 Enter 切图回滚对齐 80px
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./#/maps?map=arabia');
  await page.evaluate(() => window.scrollTo(0, 40));
  const beforeMinor = await page.evaluate(() => window.scrollY);
  expect(beforeMinor).toBeGreaterThanOrEqual(35);
  await page.getByRole('button', { name: '竞技场 Arena', exact: true }).click();
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'arena');
  const afterMinor = await page.evaluate(() => window.scrollY);
  expect(Math.abs(afterMinor - beforeMinor)).toBeLessThanOrEqual(2);

  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const deepDetailTop = await page.locator('.map-detail-pane').evaluate((el) => el.getBoundingClientRect().top);
  expect(deepDetailTop).toBeLessThan(80);
  await page.getByRole('button', { name: '游牧 Nomad', exact: true }).click();
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'nomad');
  const alignedAfterClick = await page.locator('.map-detail-pane').evaluate((el) => el.getBoundingClientRect().top);
  expect(Math.abs(alignedAfterClick - 80)).toBeLessThanOrEqual(4);

  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const blackForestBtn = page.getByRole('button', { name: '黑森林 Black Forest', exact: true });
  await blackForestBtn.focus();
  await blackForestBtn.press('Enter');
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'black-forest');
  await expect(page.locator('#map-details')).toBeFocused();
  const alignedAfterEnter = await page.locator('.map-detail-pane').evaluate((el) => el.getBoundingClientRect().top);
  expect(Math.abs(alignedAfterEnter - 80)).toBeLessThanOrEqual(4);
  expect(errors).toEqual([]);
});

test('#1757 旧书签静默回退、同图重选清参聚焦、3 条 UX CSS 防错与跨页无残留', async ({ page }) => {
  const errors = trackErrors(page);

  // 1) 桌面端旧战术/天梯书签静默忽略，同图重选立即清参并聚焦详情，换图写洁净 ?map=
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./#/maps?map=arena&civ=Muisca&role=self&tier=framework&age=castle');
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'arena');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByRole('button', { name: '竞技场 Arena', exact: true }).click();
  await expect(page).toHaveURL(/#\/maps\?map=arena$/);
  await expect(page.locator('#map-details')).toBeFocused();

  await page.goto('./#/maps?map=arabia&statsMode=1v1&statsElo=all&statsPeriod=90d');
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'arabia');
  await expect(page.getByRole('alert')).toHaveCount(0);

  await page.goto('./#/maps?civ=Khmer');
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'arabia');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByRole('button', { name: '四片湖泊 Four Lakes', exact: true }).click();
  await expect(page).toHaveURL(/#\/maps\?map=four-lakes$/);

  // 2) UX CSS 防错条款 2 & 3：summary 原生 list-item + >=44px；390px 页头行内链接 inline 不撑高行距，来源列表链接仍 >=44px
  const summaryCheck = await page.locator('#map-details .map-detail-provenance > summary').evaluate((el) => {
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return { display: s.display, listStylePosition: s.listStylePosition, height: r.height };
  });
  expect(summaryCheck.display).toBe('list-item');
  expect(summaryCheck.listStylePosition).toBe('inside');
  expect(summaryCheck.height).toBeGreaterThanOrEqual(44);

  await page.locator('#map-details .map-detail-provenance > summary').click();
  const sourceLinkHeight = await page
    .locator('#map-details .map-detail-provenance ul li a')
    .first()
    .evaluate((el) => el.getBoundingClientRect().height);
  expect(sourceLinkHeight).toBeGreaterThanOrEqual(44);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./#/maps');
  const inlineLinkCheck = await page.locator('.map-source a').evaluate((el) => {
    const s = getComputedStyle(el);
    const lineHeights = Array.from(el.getClientRects()).map((rect) => rect.height);
    return {
      display: s.display,
      minHeight: s.minHeight,
      lineCount: lineHeights.length,
      maxLineHeight: Math.max(...lineHeights),
    };
  });
  expect(inlineLinkCheck.display).toBe('inline');
  expect(inlineLinkCheck.minHeight).toBe('0px');
  expect(inlineLinkCheck.lineCount).toBeGreaterThanOrEqual(1);
  expect(inlineLinkCheck.maxLineHeight).toBeLessThan(28);

  // 3) 13 国代表文明详情不含 civ-tool-map-* 入口
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const civ of ['Muisca', 'Vietnamese', 'Khmer']) {
    await page.goto(`./#/civ/${civ}#more`);
    await expect(page.locator('#more')).toBeVisible();
    await expect(page.locator('[data-testid^="civ-tool-map-"]')).toHaveCount(0);
    await expect(page.getByTestId('civ-tool-builds')).toBeVisible();
  }

  // 4) 预置遗留 sessionStorage aoe2.mapTacticReturn.v1 与 history state mapTacticReturnId，Duel/MixedDuel/Siege 均零返回条且正常计算
  await page.addInitScript(() => {
    sessionStorage.setItem(
      'aoe2.mapTacticReturn.v1',
      JSON.stringify([
        {
          id: 'legacy-1757',
          mapId: 'arena',
          mapNameZh: '竞技场',
          tacticId: 'arena-forward-castle',
          tacticTitle: '前堡',
          returnTo: '/maps?map=arena',
          createdAt: Date.now(),
        },
      ]),
    );
  });
  await page.goto('./#/duel?a=569.Franks.4.f.&b=359.Japanese.4.f.&m=1');
  await page.evaluate(() => history.replaceState({ ...(history.state ?? {}), mapTacticReturnId: 'legacy-1757' }, ''));
  await page.reload();
  await expect(page.locator('#duel-res')).toBeVisible();
  await expect(page.getByTestId('map-tactic-return-bar')).toHaveCount(0);

  await page.goto('./#/duel?m=mix');
  await expect(page.getByTestId('mixed-duel')).toBeVisible();
  await expect(page.getByTestId('map-tactic-return-bar')).toHaveCount(0);

  for (const siegeUrl of ['./#/siege?unit=1258&n=1&bldg=117&bage=2', './#/siege?unit=1258&n=1&bldg=109']) {
    await page.goto(siegeUrl);
    await expect(page.getByTestId('siege-result')).toBeVisible();
    await expect(page.getByTestId('map-tactic-return-bar')).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});

function trackErrors(page: Page, errors: string[] = []) {
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const mapUi = (page: Page) => ({
  search: page.getByRole('searchbox', { name: '搜索地图', exact: true }),
  type: page.getByRole('combobox', { name: '地图类型', exact: true }),
  back: page.getByRole('button', { name: '返回目录', exact: true }),
  clear: page.getByRole('button', { name: '清除筛选', exact: true }),
  details: page.locator('#map-details'),
  list: page.locator('#map-list'),
  row: (name: string) => page.locator('#map-list').getByRole('button', { name, exact: true }),
});
const expectRowFocus = (row: Locator) => Promise.all([expect(row).toBeFocused(), expect(row).toBeInViewport()]);

async function expectMobileCatalogFirstScreen(page: Page, height: number, checkBodyFocus: boolean) {
  const m = mapUi(page);
  const h1 = page.locator('.cat-banner h1');
  const rows = m.list.locator('button');
  await Promise.all([expect(page).toHaveURL(/#\/maps$/), expect(page.locator('.map-guide')).toHaveClass(/\bis-list\b/)]);
  await Promise.all([expect(h1).toHaveText('标准随机地图'), expect(h1).toBeVisible(), expect(m.search).toBeVisible(), expect(m.type).toBeVisible()]);
  await Promise.all([expect(page.locator('.map-result-count')).toContainText('83 / 83'), expect(rows).toHaveCount(83)]);
  await Promise.all([expect(rows.first()).toHaveAccessibleName('阿拉伯半岛 Arabia'), expect(page.locator('.map-detail-pane')).toBeHidden()]);
  await expect(m.back).toBeHidden();
  if (checkBodyFocus) expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('BODY');
  if (height <= 844) {
    const [sb, fb] = await Promise.all([m.search.boundingBox(), rows.first().boundingBox()]);
    expect(Math.max((sb?.y ?? 999) + (sb?.height ?? 0), (fb?.y ?? 999) + (fb?.height ?? 0))).toBeLessThanOrEqual(height);
  }
  expect(await noOverflow(page)).toBe(true);
}

async function expectInvalidMapRecovery(page: Page, query: string) {
  const m = mapUi(page);
  const alert = page.getByRole('alert');
  await page.goto(`./#/maps${query}`);
  expect(page.url().endsWith(`#/maps${query}`)).toBe(true);
  await Promise.all([expect(m.details).toHaveCount(0), expect(alert).toHaveText('链接里的地图不存在'), expect(alert).toBeInViewport()]);
  await Promise.all([expect(m.back).toBeVisible(), expect(m.back).toBeInViewport(), expect(m.search).toBeHidden(), expect(m.list).toBeHidden()]);
  expect((await m.back.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await noOverflow(page)).toBe(true);
  await m.back.click();
  await Promise.all([expect(page).toHaveURL(/#\/maps$/), expect(alert).toHaveCount(0), expect(m.list).toBeVisible()]);
  await expectRowFocus(m.search);
  expect(await noOverflow(page)).toBe(true);
}

test('#1914 E1/E2/E4/E8 单栏首屏目录、桌面双栏、缺 map 与跨断点降级', async ({ page }) => {
  const errors = trackErrors(page);
  const m = mapUi(page);
  // E1: 360/390/768/899 冷开无参首屏目录 + 首页实点菜单进地图
  for (const spec of ['360x800', '390x844', '768x1024', '899x900']) {
    const [width, height] = spec.split('x').map(Number) as [number, number];
    await page.setViewportSize({ width, height });
    await page.goto('about:blank');
    await page.goto('./#/maps');
    await expectMobileCatalogFirstScreen(page, height, true);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./#/');
  await page.getByRole('button', { name: '菜单', exact: true }).click();
  await page.locator('#main-navigation').getByRole('link', { name: '地图', exact: true }).click();
  await expectMobileCatalogFirstScreen(page, 844, false);
  // E2: 900/1280 桌面双栏无参默选阿拉伯，选黑森林后浏览器后退回阿拉伯
  for (const width of [900, 1280] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('about:blank');
    await page.goto('./#/maps');
    await Promise.all([expect(m.list).toBeVisible(), expect(m.details).toHaveAttribute('data-map-id', 'arabia'), expect(m.back).toBeHidden()]);
    await expect(page).toHaveURL(/#\/maps$/);
    await m.row('黑森林 Black Forest').click();
    await Promise.all([expect(page).toHaveURL(/#\/maps\?map=black-forest$/), expect(m.details).toHaveAttribute('data-map-id', 'black-forest')]);
    await page.goBack();
    await Promise.all([expect(page).toHaveURL(/#\/maps$/), expect(m.details).toHaveAttribute('data-map-id', 'arabia')]);
    await expect(m.list.locator('button[aria-pressed="true"]')).toHaveAccessibleName('阿拉伯半岛 Arabia');
    expect(await noOverflow(page)).toBe(true);
  }
  // E4: 缺 map 参数（?civ=Khmer）390 先显目录无告警，选四片湖泊写洁净深链；1280 右栏阿拉伯
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./#/maps?civ=Khmer');
  await Promise.all([expect(m.list).toBeVisible(), expect(page.getByRole('alert')).toHaveCount(0)]);
  expect(page.url()).toMatch(/#\/maps\?civ=Khmer$/);
  await m.row('四片湖泊 Four Lakes').click();
  await Promise.all([expect(page).toHaveURL(/#\/maps\?map=four-lakes$/), expect(m.details).toHaveAttribute('data-map-id', 'four-lakes')]);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/maps?civ=Khmer');
  await Promise.all([expect(m.details).toHaveAttribute('data-map-id', 'arabia'), expect(page.getByRole('alert')).toHaveCount(0)]);
  // E8: 1280 ?map=arabia 搜无结果后缩至 390 降级为目录无结果文案
  await page.goto('./#/maps?map=arabia');
  await m.search.fill('zzzz');
  await page.setViewportSize({ width: 390, height: 844 });
  await Promise.all([expect(page.locator('.map-guide')).toHaveClass(/\bis-list\b/), expect(m.search).toBeVisible()]);
  await expect(page.locator('.map-result-count')).toHaveText('没有匹配的地图，请换一个名称或清除筛选。');
  expect(await noOverflow(page)).toBe(true);
  expect(errors).toEqual([]);
});

test('#1914 E3/E5/E9 有效深链复制复开、无效 map 回搜索框与深色热区', async ({ page, browser }) => {
  const errors = trackErrors(page);
  const m = mapUi(page);
  const arenaQuery = '?map=arena&seed=max&civ=Britons&opp=Aztecs&age=2';
  const expectArena = async (target: Page) => {
    const wb = target.getByTestId('map-physical-workbench');
    await expect(wb).toBeVisible({ timeout: 15000 });
    await Promise.all([expect(target.locator('#map-wb-civ')).toContainText('不列颠'), expect(target.locator('#map-wb-opp')).toContainText('阿兹特克')]);
    await expect(wb.getByRole('radio', { name: '封建', exact: true })).toHaveAttribute('aria-checked', 'true');
    await expect(wb.getByRole('button', { name: '偏远', exact: true })).toHaveAttribute('aria-pressed', 'true');
  };
  // E3: 390/768 有效深链直达 + 竞技场四项参数还原与复制链接新上下文还原
  for (const spec of ['390x844', '768x1024']) {
    const [width, height] = spec.split('x').map(Number) as [number, number];
    await page.setViewportSize({ width, height });
    for (const query of ['?map=arabia', '?map=black-forest', arenaQuery]) {
      const mapId = new URLSearchParams(query).get('map')!;
      await page.goto('about:blank');
      await page.goto(`./#/maps${query}`);
      await Promise.all([expect(m.details).toBeVisible(), expect(m.details).toHaveAttribute('data-map-id', mapId), expect(m.back).toBeVisible()]);
      await expect(m.search).toBeHidden();
      expect(page.url().endsWith(`#/maps${query}`)).toBe(true);
      expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('BODY');
      if (mapId === 'arena') await expectArena(page);
      expect(await noOverflow(page)).toBe(true);
    }
  }
  await page.evaluate(() => {
    const win = window as unknown as { __copied1914?: string };
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => void (win.__copied1914 = text) } });
  });
  await page.getByRole('button', { name: '复制分析链接', exact: true }).click();
  await expect(page.locator('.share-link-status')).toContainText('已复制分析链接');
  const copied = await page.evaluate(() => (window as unknown as { __copied1914?: string }).__copied1914 ?? '');
  const freshCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const freshPage = await freshCtx.newPage();
  trackErrors(freshPage, errors);
  await freshPage.goto(copied);
  await expect(freshPage.locator('#map-details')).toHaveAttribute('data-map-id', 'arena');
  await expectArena(freshPage);
  await freshCtx.close();
  // E5: 390 无效 ?map=not-a-map 与 ?map= 保留原址告警，点返回目录清参聚焦搜索框
  await page.setViewportSize({ width: 390, height: 844 });
  await expectInvalidMapRecovery(page, '?map=not-a-map');
  await expectInvalidMapRecovery(page, '?map=');
  // E9: 深色主题下 E1 与 E5 零报错零溢出，核心交互热区 >= 44px
  const darkCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await darkCtx.addInitScript(() => localStorage.setItem('aoe2-theme', 'dark'));
  const darkPage = await darkCtx.newPage();
  const dm = mapUi(darkPage);
  trackErrors(darkPage, errors);
  await darkPage.goto('./#/maps');
  await expect(darkPage.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expectMobileCatalogFirstScreen(darkPage, 844, true);
  for (const ctl of [dm.search, dm.type, dm.clear]) expect((await ctl.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expectInvalidMapRecovery(darkPage, '?map=not-a-map');
  await darkCtx.close();
  expect(errors).toEqual([]);
});

test('#1914 E6/E7 站内往返不跳动保焦点、竞技场前进后退与外部深链替换', async ({ page }) => {
  const errors = trackErrors(page);
  const m = mapUi(page);
  await page.setViewportSize({ width: 390, height: 844 });
  // E6: 首页进目录 -> 300px 切海图不跳动 -> 搜黑森林往返 -> 竞技场改配置前进后退 -> 狼山返回
  await page.goto('./#/');
  await page.getByRole('button', { name: '菜单', exact: true }).click();
  await page.locator('#main-navigation').getByRole('link', { name: '地图', exact: true }).click();
  await expect(m.list).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 300));
  await m.type.selectOption('water');
  expect(await page.evaluate(() => Math.round(window.scrollY))).toBe(300);
  await m.type.selectOption('all');
  await m.search.focus();
  for (const ch of '黑森林') {
    await m.search.pressSequentially(ch);
    await expect(m.search).toBeFocused();
  }
  await expect(m.search).toHaveValue('黑森林');
  const bfRow = m.row('黑森林 Black Forest');
  await bfRow.click();
  await Promise.all([expect(page).toHaveURL(/#\/maps\?map=black-forest$/), expect(m.details).toBeFocused()]);
  await m.back.click();
  await Promise.all([expect(page).toHaveURL(/#\/maps$/), expect(m.search).toHaveValue('黑森林'), expect(bfRow).toHaveAttribute('aria-pressed', 'true')]);
  await expectRowFocus(bfRow);
  await page.keyboard.press('Enter');
  await Promise.all([expect(page).toHaveURL(/#\/maps\?map=black-forest$/), expect(m.details).toBeFocused()]);
  await page.goBack();
  await Promise.all([expect(page).toHaveURL(/#\/maps$/), expectRowFocus(bfRow)]);
  await m.clear.click();
  const arenaRow = m.row('竞技场 Arena');
  await arenaRow.click();
  const wb = page.getByTestId('map-physical-workbench');
  await expect(wb).toBeVisible({ timeout: 15000 });
  await wb.getByRole('group', { name: '随机生成档位' }).getByRole('button', { name: '偏远', exact: true }).click();
  await expect(page).toHaveURL(/#\/maps\?map=arena&seed=max$/);
  await m.back.click();
  await Promise.all([expect(page).toHaveURL(/#\/maps$/), expectRowFocus(arenaRow)]);
  await page.goForward();
  await Promise.all([expect(page).toHaveURL(/#\/maps\?map=arena&seed=max$/), expect(m.details).toHaveAttribute('data-map-id', 'arena')]);
  await page.goBack();
  await expect(page).toHaveURL(/#\/maps$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/$/);
  await page.goForward();
  await expect(m.list).toBeVisible();
  const lastRow = m.row('狼山 Wolf Hill');
  await lastRow.scrollIntoViewIfNeeded();
  await lastRow.click();
  await expect(m.details).toHaveAttribute('data-map-id', 'wolf-hill');
  await m.back.click();
  await Promise.all([expect(page).toHaveURL(/#\/maps$/), expectRowFocus(lastRow)]);
  // E7: 外部深链（#/sandbox 直达，旧 #/builds 重定向至 #/sandbox）点返回目录替换回 #/maps，再后退一步回 #/sandbox
  await page.goto('./#/builds');
  await expect(page.locator('#builds')).toBeVisible();
  await page.goto('./#/maps?map=arena&civ=Franks&seed=max');
  await expect(wb).toBeVisible({ timeout: 15000 });
  await m.back.click();
  await Promise.all([expect(page).toHaveURL(/#\/maps$/), expectRowFocus(arenaRow)]);
  await page.goBack();
  await expect(page).toHaveURL(/#\/sandbox$/);
  expect(await noOverflow(page)).toBe(true);
  expect(errors).toEqual([]);
});

test('issue 1895 AC5 @1280/@390 同图重选无参变化清空旧提示、正常联动与热切回复制链接零回归', async ({ page }) => {
  const errors = trackErrors(page);

  // 1) 1280px：西西里城楼 -> 切法兰克回 ?map=arena 并显示切换提示 -> 点击目录「竞技场 Arena」清空旧提示且详情聚焦
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/maps?map=arena&civ=Sicilians&overlay=1665');
  const wb = page.getByTestId('map-physical-workbench');
  await expect(wb).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.map-guide article')).toHaveCount(1);
  await expect(page.getByTestId('map-zone-ledger')).toContainText('距 TC 请求半径');

  await pickCiv(page, '#map-wb-civ', 'Franks');
  await expect(page).toHaveURL(/#\/maps\?map=arena$/);
  const statusNotice = page.getByTestId('map-wb-status-notice');
  await expect(statusNotice).toContainText('叠加建筑已从城楼切换为城堡');

  await page.locator('#map-list').getByRole('button', { name: '竞技场 Arena', exact: true }).click();
  await expect(page).toHaveURL(/#\/maps\?map=arena$/);
  await expect(statusNotice).toHaveCount(0);
  await expect(page.locator('#map-details')).toBeFocused();

  // 正常同页控件联动提示零退化
  await pickCiv(page, '#map-wb-civ', 'Sicilians');
  await wb.getByRole('group', { name: '叠加建筑' }).getByRole('button', { name: '城楼' }).click();
  await pickCiv(page, '#map-wb-civ', 'Franks');
  await expect(statusNotice).toContainText('叠加建筑已从城楼切换为城堡');

  // 热缓存 SPA 切走再切回后立即复制规范化链接（含非法 rtech=201 剔除）
  await page.goto('./#/builds');
  await expect(page.locator('#builds')).toBeVisible();
  await page.goto('./#/maps?map=arena&age=4&rtech=199,200,201');
  await expect(wb).toBeVisible({ timeout: 15000 });
  await page.evaluate(() => {
    const win = window as unknown as { __copied?: string };
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          win.__copied = text;
        },
      },
    });
  });
  await page.getByRole('button', { name: /复制分析链接/ }).click();
  await expect(page.locator('.share-link-status')).toContainText('已复制分析链接');
  const copied = await page.evaluate(() => (window as unknown as { __copied?: string }).__copied ?? '');
  expect(copied).toContain('rtech=199%2C200');
  expect(copied).not.toContain('201');

  // 2) 390px：切法兰克后返回目录再点「竞技场 Arena」同样清空旧提示且零横向溢出
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./#/maps?map=arena&civ=Sicilians&overlay=1665');
  await expect(wb).toBeVisible({ timeout: 15000 });
  await pickCiv(page, '#map-wb-civ', 'Franks');
  await expect(statusNotice).toContainText('叠加建筑已从城楼切换为城堡');
  await page.getByRole('button', { name: '返回目录', exact: true }).click();
  await page.locator('#map-list').getByRole('button', { name: '竞技场 Arena', exact: true }).click();
  await expect(statusNotice).toHaveCount(0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
  expect(errors).toEqual([]);
});
