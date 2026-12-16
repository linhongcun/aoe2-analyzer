import { applyTheme, expect, expectAxeClean, openHash as openHashPage, pickCiv, test, watchPageErrors, type Page } from './fixtures';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const DESKTOP = { width: 1280, height: 900 };
const TABLET = { width: 390, height: 844 };
const PHONE = { width: 360, height: 800 };

const REPRESENTATIVE_ROUTES = [
  { path: '/', ready: '#home [data-testid="home-catalog"]' },
  { path: '/unit/77', ready: '#unit .et-vtag.is-link' },
  { path: '/unit/83?civ=Franks', ready: '.ud-garrison-row a.ud-btn' },
  { path: '/civ/Franks', ready: '#civ-tt-civ' },
  { path: '/civ/Portuguese', ready: '#civ-tt-civ' },
  { path: '/civ/Persians', ready: '#civ-tt-civ' },
  { path: '/building/12', ready: '#building .et-vtag.is-link' },
  { path: '/tech/202', ready: '#tech h1' },
  { path: '/maps?map=arabia', ready: '[data-testid="map-detail-page"]' },
  { path: '/civ/Armenians/bonus/0', ready: '#bonus h1' },
  { path: '/duel', ready: '#duel-res' },
  { path: '/sandbox?v=1&civ=Franks', ready: '[data-testid="sbx-edit-config-btn"]' },
  { path: '/about-data', ready: '#about-data' },
  { path: '/not-found-check-2315', ready: '.not-found-page' },
] as const;

async function expectFullPageAxeClean(page: Page, label: string): Promise<void> {
  await expectAxeClean(page, { tags: [...AXE_TAGS], label });
}

async function tabToNextPeerLink(page: Page): Promise<void> {
  await page.keyboard.press('Tab');
  await expect(page.locator('.upeers-head-link:focus')).toHaveCount(1);
  await page.waitForTimeout(80);
}

test('代表路由三宽双主题全页 Axe 与顶栏名称清零', async ({ page, openHash }) => {
  test.setTimeout(360_000);
  for (const route of REPRESENTATIVE_ROUTES) {
    await openHash(route.path, { ready: route.ready, viewport: DESKTOP, theme: 'light' });
    if (route.path.startsWith('/sandbox')) {
      await page.getByTestId('sbx-edit-config-btn').click();
      await expect(page.locator('#bociv')).toBeVisible();
    }
    for (const viewport of [DESKTOP, TABLET, PHONE] as const) {
      await page.setViewportSize(viewport);
      await page.waitForTimeout(60);
      for (const theme of ['light', 'dark'] as const) {
        await applyTheme(page, theme);
        await page.waitForTimeout(220);
        const label = `${route.path} ${viewport.width}px ${theme}`;
        await expect(page.locator('a.brand[data-t="home-brand"]'), label).toHaveAccessibleName('AoE2 分析器，首页');
        await expectFullPageAxeClean(page, `${label} 全页 Axe 零违规`);
      }
    }
  }
});

test('顶栏品牌用途、搜索键帽隐藏语义与快捷键属性', async ({ page, openHash }) => {
  await openHash('/unit/77', { ready: '#unit h1', viewport: DESKTOP, theme: 'light' });
  const brand = page.locator('a.brand[data-t="home-brand"]');
  await expect(brand).toHaveText('AoE2 分析器');
  await expect(brand).toHaveAccessibleName('AoE2 分析器，首页');
  await brand.focus();
  await expect(brand).toBeFocused();
  await brand.click();
  await expect(page).toHaveURL(/#\/$/);

  await openHash('/unit/77', { ready: '#unit h1', viewport: DESKTOP, theme: 'dark' });
  const search = page.getByRole('button', { name: '全局搜索', exact: true });
  await expect(search).toHaveAttribute('aria-keyshortcuts', 'Meta+K Control+K');
  const kbd = search.locator('kbd');
  await expect(kbd).toHaveAttribute('aria-hidden', 'true');
  await expect(kbd).toHaveText('');
  const keycap = await kbd.evaluate((el) => {
    const shortcut = el.getAttribute('data-shortcut') ?? '';
    return { shortcut, rendered: getComputedStyle(el, '::before').content, text: el.textContent ?? '' };
  });
  expect(keycap.shortcut.length).toBeGreaterThan(0);
  expect(keycap.rendered).toBe(`"${keycap.shortcut}"`);

  await search.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('combobox', { name: '全局搜索', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(search).toBeFocused();
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('combobox', { name: '全局搜索', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Meta+k');
  await expect(page.getByRole('combobox', { name: '全局搜索', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
});

test('更新公告、驻军、树外建筑与文明选择器名称精确匹配', async ({ page, openHash, browser }) => {
  await openHash('/unit/77', { ready: '#unit .et-vtag.is-link', viewport: DESKTOP });
  const update = page.locator('a.et-vtag.is-link[href*="update-185872"]').first();
  await expect(update).toHaveAttribute('aria-label', '185872 2026-09-22，版本发布，打开官方更新公告（新窗口）');
  await expect(update).toHaveAttribute('target', '_blank');
  await expect(update).toHaveAttribute('rel', 'noopener noreferrer');
  expect(await update.locator('.et-vtag-pill').evaluate((el) => el.textContent)).toBe('185872 2026-09-22');

  await openHash('/civ/Franks', readyOptions('#civ-tt-civ'));
  const mapped = page.locator('a.et-vtag.is-link[href*="update-153015"]').first();
  await expect(mapped).toHaveAttribute('aria-label', '151401 2025-08-12，版本发布（对应正式版本 153015），打开官方更新公告（新窗口）');

  await openHash('/unit/83?civ=Franks', readyOptions('.ud-garrison-row a.ud-btn'));
  const garrison = page.getByRole('link', { name: '查看驻军预览：城堡', exact: true });
  await expect(garrison).toHaveText('查看驻军预览');
  await expect(garrison).toHaveAttribute('href', /#\/building\/82\?/);
  await expect(page.locator('#unitciv')).toHaveAccessibleName('选择文明：法兰克（Franks）');

  await openHash('/civ/Portuguese', readyOptions('.tother-link'));
  const feitoria = page.locator('.tother-link', { hasText: '大商站' }).first();
  await expect(feitoria).toHaveAttribute('aria-label', '大商站，独特建筑，详情（打开建筑详情）。此建筑不在科技树列中。');
  await feitoria.click();
  await expect(page).toHaveURL(/#\/building\/1021\?civ=Portuguese$/);
  await expect(page.locator('#building h1')).toContainText('大商站');

  await openHash('/civ/Franks', readyOptions('#civ-tt-civ'));
  await expect(page.locator('#civ-tt-civ')).toHaveAccessibleName('换文明看科技树：法兰克 Franks');
  await expect(page.locator('#civ-head-switch')).toHaveAccessibleName('切换文明：法兰克（Franks）');
  await expect(page.locator('#civ-tt-cmp')).toHaveAccessibleName('差异对照');
  await pickCiv(page, '#civ-tt-cmp', 'Britons');
  await expect(page.locator('#civ-tt-cmp')).toHaveAccessibleName('差异对照：不列颠 Britons');
  await expectFullPageAxeClean(page, '文明树已选差异对照全页 Axe 零违规');
  await page.getByRole('button', { name: '取消差异对照', exact: true }).click();
  await expect(page.locator('#civ-tt-cmp')).toHaveAccessibleName('差异对照');
  await page.setViewportSize(TABLET);
  await expect(page.locator('#civ-tt-civ small')).toBeHidden();
  await expect(page.locator('#civ-tt-civ')).toHaveAccessibleName('换文明看科技树：法兰克 Franks');
  await page.setViewportSize(DESKTOP);

  await openHash('/sandbox?v=1&civ=Franks', readyOptions('[data-testid="sbx-edit-config-btn"]'));
  await page.getByTestId('sbx-edit-config-btn').click();
  await expect(page.locator('#bociv')).toHaveAccessibleName('文明：法兰克 Franks');

  const baseURL = process.env.BASE_URL ?? 'http://localhost:4173/';
  const context = await browser.newContext({ baseURL, viewport: TABLET, hasTouch: true, isMobile: true });
  const touchPage = await context.newPage();
  const assertNoErrors = watchPageErrors(touchPage);
  await openHashPage(touchPage, '/civ/Persians', { ready: '.tother-link', viewport: TABLET });
  const touchCaravanserai = touchPage.locator('.tother-link', { hasText: '商队旅馆' }).first();
  await expect(touchCaravanserai).toHaveAttribute('aria-label', '商队旅馆，区域建筑，预览（预览建筑）。此建筑不在科技树列中。');
  await touchCaravanserai.tap();
  await expect(touchPage).toHaveURL(/#\/civ\/Persians/);
  const preview = touchPage.getByTestId('tree-node-preview');
  await expect(preview).toHaveAttribute('data-input', 'touch');
  await expect(preview).toContainText('商队旅馆');
  await preview.getByRole('link', { name: '查看详情', exact: true }).tap();
  await expect(touchPage).toHaveURL(/#\/building\/1754\?civ=Persians$/);
  assertNoErrors();
  await context.close();
});

function readyOptions(ready: string) {
  return { ready, viewport: DESKTOP } as const;
}


test('同类对照补充样本覆盖三列、形态、长名称与跨代双徽章', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  const samples = [
    { id: 74, total: 3, names: ['武士', '蔷琵斥候'], roles: ['下一阶', '同类竞品'] },
    { id: 1759, total: 4, names: ['战车（近战）', '骑射手', '骑象射手'], roles: ['另一形态', '同龄标杆', '同类竞品'] },
    { id: 531, total: 4, names: ['冠军剑士', '精锐飞刀女兵', '精锐飞轮刃投掷手'], roles: ['同龄标杆', '同类竞品', '同类竞品'] },
    { id: 1660, total: 4, names: ['长剑士', '精锐萨金特卫兵', '条顿骑士'], roles: ['跨代标杆', '精锐升级', '同类竞品跨代'] },
  ] as const;
  for (const sample of samples) {
    await openHash(`/unit/${sample.id}`, { ready: '[data-t="peers-table"]', viewport: DESKTOP, theme: 'light' });
    await expect(page.locator('.upeers-unit-head'), `单位 ${sample.id} 列数`).toHaveCount(sample.total);
    const links = page.locator('.upeers-head-link');
    await expect(links).toHaveCount(sample.names.length);
    for (const [index, name] of sample.names.entries()) {
      const link = links.nth(index);
      await expect(link).toHaveAccessibleName(name);
      await expect(link).not.toHaveAttribute('aria-label', /./);
      const described = await link.evaluate((el) =>
        (el.getAttribute('aria-describedby') ?? '')
          .split(/\s+/)
          .filter(Boolean)
          .map((id) => (document.getElementById(id)?.textContent ?? '').replace(/\s+/g, ' ').trim()),
      );
      expect(described, `单位 ${sample.id} ${name} 四段说明`).toHaveLength(4);
      expect(described[0]).toContain(sample.roles[index]);
      expect(described[1].length).toBeGreaterThan(0);
      expect(described[2]).toMatch(/时代$/);
      expect(described[3].length).toBeGreaterThan(0);
    }
    await expectFullPageAxeClean(page, `单位 ${sample.id} 同类对照补充样本全页 Axe 零违规`);
  }
});

test('同类对照列头语义收窄、整卡热区、焦点环与窄屏反向避让', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  await openHash('/unit/77', { ready: '[data-t="peers-table"]', viewport: DESKTOP, theme: 'light' });
  const heads = page.locator('.upeers-unit-head');
  const links = page.locator('.upeers-head-link');
  await expect(heads).toHaveCount(4);
  await expect(links).toHaveCount(3);
  await expect(heads.first().locator('.upeers-head-link')).toHaveCount(0);

  const first = links.first();
  await expect(first).toHaveAccessibleName('双手剑士');
  await expect(first).not.toHaveAttribute('aria-label', /./);
  const described = await first.evaluate((el) =>
    (el.getAttribute('aria-describedby') ?? '')
      .split(/\s+/)
      .filter(Boolean)
      .map((id) => (document.getElementById(id)?.textContent ?? '').replace(/\s+/g, ' ').trim()),
  );
  expect(described).toEqual(['下一阶', 'Two-Handed Swordsman', '帝王时代', '通用 · 49 文明']);
  await expect(first).toHaveAccessibleDescription('下一阶 Two-Handed Swordsman 帝王时代 通用 · 49 文明');

  await heads.nth(1).scrollIntoViewIfNeeded();
  await page.waitForTimeout(80);
  const hitSamples = await heads.nth(1).evaluate((head) => {
    const rect = head.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const samples = [];
    for (const dx of [-22, -11, 0, 11, 22]) {
      for (const dy of [-22, -11, 0, 11, 22]) {
        const hit = document.elementFromPoint(cx + dx, cy + dy);
        const link = hit?.closest('a.upeers-head-link');
        samples.push({ dx, dy, hit: !!link && head.contains(link), tag: hit?.tagName ?? '' });
      }
    }
    for (const [x, y] of [
      [rect.left + 2, rect.top + 2],
      [rect.right - 2, rect.top + 2],
      [rect.left + 2, rect.bottom - 3],
      [rect.right - 2, rect.bottom - 3],
    ]) {
      const hit = document.elementFromPoint(x, y);
      const link = hit?.closest('a.upeers-head-link');
      samples.push({ dx: 0, dy: 0, hit: !!link && head.contains(link), tag: `edge:${hit?.tagName ?? ''}` });
    }
    return samples;
  });
  expect(
    hitSamples.every((sample) => sample.hit),
    '列头中央连续 44×44 均应命中同一链接',
  ).toBe(true);

  const blank = await heads.nth(1).boundingBox();
  expect(blank).not.toBeNull();
  await page.mouse.click(blank!.x + blank!.width - 5, blank!.y + 5);
  await expect(page).toHaveURL(/#\/unit\/473$/);

  await openHash('/unit/77', { ready: '[data-t="peers-table"]', viewport: DESKTOP, theme: 'light' });
  await links.last().focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/unit\/291$/);

  for (const theme of ['light', 'dark'] as const) {
    await openHash('/unit/77', { ready: '[data-t="peers-table"]', viewport: TABLET, theme });
    await page.locator('[data-t="peers-table-wrap"]').focus();
    await tabToNextPeerLink(page);
    const focused = page.locator('.upeers-head-link:focus');
    await expect(focused).toHaveAccessibleName('双手剑士');
    const ring = await focused.evaluate((el) => {
      const style = getComputedStyle(el, '::before');
      const head = el.closest('th')!;
      const wrap = el.closest('.upeers-table-wrap')!;
      const headRect = head.getBoundingClientRect();
      const wrapRect = wrap.getBoundingClientRect();
      return {
        focusVisible: el.matches(':focus-visible'),
        content: style.content,
        borderWidth: style.borderTopWidth,
        zIndex: style.zIndex,
        left: style.left,
        top: style.top,
        inside: headRect.left >= wrapRect.left - 0.5 && headRect.right <= wrapRect.right + 0.5,
      };
    });
    expect(ring, `${theme} 焦点环`).toEqual({
      focusVisible: true,
      content: '""',
      borderWidth: '2px',
      zIndex: '2',
      left: '2px',
      top: '2px',
      inside: true,
    });
  }

  await openHash('/unit/77', { ready: '[data-t="peers-table"]', viewport: PHONE, theme: 'light' });
  await page.locator('[data-t="peers-table-wrap"]').focus();
  await tabToNextPeerLink(page);
  await tabToNextPeerLink(page);
  await tabToNextPeerLink(page);
  await expect(page.locator('.upeers-head-link:focus')).toHaveAccessibleName('日本武士');
  await page.keyboard.press('Shift+Tab');
  await page.waitForTimeout(120);
  await expect(page.locator('.upeers-head-link:focus')).toHaveAccessibleName('长枪兵');
  const reverseGeometry = await page.evaluate(() => {
    const active = document.activeElement;
    const head = active?.closest('th');
    const wrap = document.querySelector('[data-t="peers-table-wrap"]');
    const metric = wrap?.querySelector('.upeers-metric-head');
    if (!head || !wrap || !metric) return null;
    const h = head.getBoundingClientRect();
    const w = wrap.getBoundingClientRect();
    const m = metric.getBoundingClientRect();
    return { left: h.left, right: h.right, boundary: m.right, wrapRight: w.right, scrollLeft: (wrap as HTMLElement).scrollLeft };
  });
  expect(reverseGeometry).not.toBeNull();
  expect(reverseGeometry!.left).toBeGreaterThanOrEqual(reverseGeometry!.boundary - 0.5);
  expect(reverseGeometry!.right).toBeLessThanOrEqual(reverseGeometry!.wrapRight + 0.5);
});
