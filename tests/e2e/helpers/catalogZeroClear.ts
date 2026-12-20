import {
  applyTheme,
  expect,
  expectNoHorizontalOverflow,
  nextFrames,
  openRoute,
  withIsolatedPage,
  type Browser,
  type Page,
} from './journey';

export const EMPTY_BODY = '可在上方逐项移除条件，或清空筛选查看全部。';

export interface CatalogZeroSpec {
  readonly key: 'civs' | 'units' | 'buildings' | 'techs';
  readonly path: string;
  readonly search: string;
  readonly count: string;
  readonly grid: string;
  readonly item: string;
  readonly previewBtn: string;
  readonly previewPanel: string;
  readonly emptyTestId: string;
  readonly invalidTestId: string;
  readonly errorTestId: string;
  readonly emptyTitle: string;
  readonly zeroCountText: string;
  readonly fullCountText: string;
  readonly comboRoute: string;
  readonly comboCountAfterDropQ: string;
  readonly comboDropNonQLabel: string;
  readonly comboDropQLabel: string;
  readonly noQRoute: string;
  readonly noQDropFirstLabel: string;
  readonly noQMidCount: string;
  readonly noQDropLastLabel: string;
  readonly sortParam: string;
  readonly nonDefaultView: 'grid' | 'compact';
  readonly nonDefaultViewLabel: string;
  readonly invalidRoute: string;
}

export const FOUR_CATALOG_SPECS: readonly CatalogZeroSpec[] = [
  {
    key: 'civs',
    path: '/civs',
    search: '#q',
    count: '#cnt',
    grid: '#grid',
    item: '#grid .card',
    previewBtn: '.civ-preview-btn',
    previewPanel: '#civ-preview',
    emptyTestId: 'civ-empty',
    invalidTestId: 'requirements-blocked',
    errorTestId: 'requirements-error',
    emptyTitle: '没有符合条件的文明',
    zeroCountText: '0 / 56 个文明',
    fullCountText: '共 56 个文明',
    comboRoute: '/civs?ty=cav&req=u:38&q=zzzxxx',
    comboCountAfterDropQ: '21 / 56 个文明',
    comboDropNonQLabel: '移除类型 骑兵',
    comboDropQLabel: '移除名称 zzzxxx',
    noQRoute: '/civs?ty=cav&req=u%3A759',
    noQDropFirstLabel: '移除单位 近卫军',
    noQMidCount: '28 / 56 个文明',
    noQDropLastLabel: '移除类型 骑兵',
    sortParam: 'type',
    nonDefaultView: 'compact',
    nonDefaultViewLabel: '紧凑',
    invalidRoute: '/civs?req=u:999999',
  },
  {
    key: 'units',
    path: '/units',
    search: '#uq',
    count: '#ucnt',
    grid: '#ugrid',
    item: '#ugrid .ec-item',
    previewBtn: '.unit-preview-btn',
    previewPanel: '#unit-preview',
    emptyTestId: 'units-empty',
    invalidTestId: 'units-invalid',
    errorTestId: 'units-error',
    emptyTitle: '没有符合条件的单位',
    zeroCountText: '0 / 163 个系列',
    fullCountText: '共 163 个系列',
    comboRoute: '/units?role=cavalry&age=3&q=zzzxxx',
    comboCountAfterDropQ: '40 / 163 个系列',
    comboDropNonQLabel: '移除兵种骑兵',
    comboDropQLabel: '移除搜索zzzxxx',
    noQRoute: '/units?type=UniqueUnit&age=1',
    noQDropFirstLabel: '移除归属独特',
    noQMidCount: '5 / 163 个系列',
    noQDropLastLabel: '移除时代黑暗时代',
    sortParam: 'hp',
    nonDefaultView: 'grid',
    nonDefaultViewLabel: '网格',
    invalidRoute: '/units?type=xxx',
  },
  {
    key: 'buildings',
    path: '/buildings',
    search: '#bq',
    count: '#bcnt',
    grid: '#bgrid',
    item: '#bgrid .ec-item',
    previewBtn: '.b-preview-btn',
    previewPanel: '#building-preview',
    emptyTestId: 'buildings-empty',
    invalidTestId: 'buildings-invalid',
    errorTestId: 'buildings-error',
    emptyTitle: '没有符合条件的建筑',
    zeroCountText: '0 / 38 座建筑',
    fullCountText: '共 38 座建筑',
    comboRoute: '/buildings?type=military&age=1&q=zzzxxx',
    comboCountAfterDropQ: '3 / 38 座建筑',
    comboDropNonQLabel: '移除类别军事',
    comboDropQLabel: '移除搜索zzzxxx',
    noQRoute: '/buildings?type=other&age=1',
    noQDropFirstLabel: '移除时代黑暗时代',
    noQMidCount: '5 / 38 座建筑',
    noQDropLastLabel: '移除类别其他',
    sortParam: 'hp',
    nonDefaultView: 'compact',
    nonDefaultViewLabel: '紧凑',
    invalidRoute: '/buildings?type=xxx',
  },
  {
    key: 'techs',
    path: '/techs',
    search: '#tq',
    count: '#tcnt',
    grid: '#tgrid',
    item: '#tgrid .ec-item',
    previewBtn: '.tech-preview-btn',
    previewPanel: '#tech-preview',
    emptyTestId: 'techs-empty',
    invalidTestId: 'techs-invalid',
    errorTestId: 'techs-error',
    emptyTitle: '没有符合条件的科技',
    zeroCountText: '0 / 199 项科技',
    fullCountText: '共 199 项科技',
    comboRoute: '/techs?type=Research&building=12&q=zzzxxx',
    comboCountAfterDropQ: '3 / 199 项科技',
    comboDropNonQLabel: '移除类别通用科技',
    comboDropQLabel: '移除搜索zzzxxx',
    noQRoute: '/techs?type=UniqueTech&building=12',
    noQDropFirstLabel: '移除主研究建筑兵营',
    noQMidCount: '112 / 199 项科技',
    noQDropLastLabel: '移除类别独特科技',
    sortParam: 'time',
    nonDefaultView: 'grid',
    nonDefaultViewLabel: '网格',
    invalidRoute: '/techs?type=xxx',
  },
];

export async function expectSoleEmptyClear(page: Page, spec: CatalogZeroSpec, label: string): Promise<void> {
  const box = page.getByTestId(spec.emptyTestId);
  await expect(box, `${label} 空卡可见`).toBeVisible();
  await expect(box.locator('strong'), `${label} 空卡标题`).toHaveText(spec.emptyTitle);
  await expect(box.locator('p'), `${label} 空卡说明`).toHaveText(EMPTY_BODY);
  await expect(page.locator(spec.count), `${label} 零命中计数`).toHaveText(spec.zeroCountText);
  await expect(page.getByRole('button', { name: '清空筛选', exact: true }), `${label} 全页仅一处全清`).toHaveCount(1);
  await expect(page.locator('[data-cat-toolbar="active-bar"] .cat-reset-btn'), `${label} 栏内全清已卸载`).toHaveCount(0);
  await expect(box.locator('button.ec-empty-reset'), `${label} 唯一全清在空卡内`).toHaveCount(1);
  await expect(box.locator('button.ec-empty-reset'), `${label} 按钮文案`).toHaveText('清空筛选');
}

export async function expectHitTargetsAndNoOverflow(page: Page, spec: CatalogZeroSpec, label: string): Promise<void> {
  await expectNoHorizontalOverflow(page, label);
  const targets = await page.evaluate((emptyId) => {
    const els = [
      ...document.querySelectorAll<HTMLElement>('[data-cat-toolbar="active-bar"] button'),
      ...document.querySelectorAll<HTMLElement>(`[data-testid="${emptyId}"] button.ec-empty-reset`),
    ];
    return els.map((el) => {
      const r = el.getBoundingClientRect();
      return { text: (el.getAttribute('aria-label') || el.textContent || '').trim(), w: r.width, h: r.height };
    });
  }, spec.emptyTestId);
  expect(targets.length, `${label} 应含单删与空卡全清按钮`).toBeGreaterThanOrEqual(2);
  for (const t of targets) {
    expect(t.w, `${label} 热区宽 ${t.text}`).toBeGreaterThanOrEqual(43.5);
    expect(t.h, `${label} 热区高 ${t.text}`).toBeGreaterThanOrEqual(43.5);
  }
}

export async function verifySingleAndComboMatrix(page: Page): Promise<void> {
  for (const spec of FOUR_CATALOG_SPECS) {
    for (const [mode, route] of [['word', `${spec.path}?q=zzzxxx`], ['combo', spec.comboRoute]] as const) {
      await openRoute(page, route, `[data-testid="${spec.emptyTestId}"]`, { viewport: { width: 1280, height: 900 }, theme: 'light' });
      for (const [width, height] of [[1280, 900], [390, 844], [360, 800]] as const) {
        await page.setViewportSize({ width, height });
        for (const theme of ['light', 'dark'] as const) {
          await applyTheme(page, theme);
          await nextFrames(page, 2);
          const tag = `${spec.key}:${mode}@${width}:${theme}`;
          await expectSoleEmptyClear(page, spec, tag);
          await expectHitTargetsAndNoOverflow(page, spec, tag);
        }
      }
      await applyTheme(page, 'light');
      await page.setViewportSize({ width: 1280, height: 900 });
      await nextFrames(page, 1);
      // 正反 Tab 直接衔接末项单删与空卡全清，中间无隐藏停靠点
      const lastChipBtn = page.locator('[data-cat-toolbar="active-bar"] button').last();
      const emptyReset = page.locator(`[data-testid="${spec.emptyTestId}"] button.ec-empty-reset`);
      await lastChipBtn.focus();
      await page.keyboard.press('Tab');
      await expect(emptyReset, `${spec.key}:${mode} Tab 直达空卡全清`).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(lastChipBtn, `${spec.key}:${mode} Shift+Tab 回到末项单删`).toBeFocused();
    }
  }
}

export async function verifyMobilePanelsAnd360Reachability(page: Page, browser: Browser): Promise<void> {
  // 1. 文明桌面展开侧栏全清后仍保持展开
  const civ = FOUR_CATALOG_SPECS[0]!;
  await openRoute(page, civ.comboRoute, `[data-testid="${civ.emptyTestId}"]`, { viewport: { width: 1280, height: 900 }, theme: 'light' });
  await page.locator('.cat-filter-toggle').click();
  await expect(page.locator('#filter-panel')).toBeVisible();
  await expect(page.getByRole('button', { name: '清空筛选', exact: true })).toHaveCount(1);
  await page.getByTestId(civ.emptyTestId).locator('button.ec-empty-reset').click();
  await expect(page.locator(civ.count)).toHaveText(civ.fullCountText);
  await expect(page.locator('#filter-panel')).toBeVisible();
  await expect(page.locator(civ.search)).toBeFocused();

  // 2. 文明 360 模态抽屉隔离、背景 inert、双向 Tab 陷阱、候选搜词清空保留必备项、Esc 关闭后全清
  await openRoute(page, civ.comboRoute, `[data-testid="${civ.emptyTestId}"]`, { viewport: { width: 360, height: 800 }, theme: 'light' });
  await page.locator('.cat-filter-toggle').click();
  const drawer = page.locator('#filter-panel[role="dialog"]');
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole('button', { name: '清空筛选', exact: true })).toHaveCount(0);
  const bgInert = await page.evaluate(() => Boolean(document.querySelector('#list')?.closest('[inert]') || document.querySelector('#list')?.hasAttribute('inert')));
  expect(bgInert, '文明手机抽屉打开时背景应 inert').toBe(true);
  await page.locator('#option-search').fill('骑士');
  await page.locator('#option-search').fill('');
  await expect(page.getByRole('checkbox', { name: '移除单位 骑士', exact: true })).toBeChecked();
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    expect(await drawer.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  }
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Shift+Tab');
    expect(await drawer.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await expect(page.getByRole('button', { name: '清空筛选', exact: true })).toHaveCount(1);
  await page.getByTestId(civ.emptyTestId).locator('button.ec-empty-reset').click();
  await expect(page.locator(civ.count)).toHaveText(civ.fullCountText);
  await expect(page.locator(civ.search)).toBeFocused();

  // 3. 单位/建筑/科技 360 内联面板展开、滚动露出无遮挡触摸全清并收合回焦
  await withIsolatedPage(
    browser,
    async (touchPage) => {
      for (const spec of FOUR_CATALOG_SPECS.slice(1)) {
        await openRoute(touchPage, spec.comboRoute, `[data-testid="${spec.emptyTestId}"]`, { viewport: { width: 360, height: 800 }, theme: 'dark' });
        const toggle = touchPage.locator('.cat-filter-toggle');
        const panel = touchPage.locator('.cat-filter-panel');
        await toggle.tap();
        await expect(panel).toHaveAttribute('data-open', 'true');
        await expect(touchPage.getByRole('button', { name: '清空筛选', exact: true })).toHaveCount(1);
        // 仅收起面板不丢条件
        await toggle.tap();
        await expect(panel).toHaveAttribute('data-open', 'false');
        await expect(touchPage.locator(spec.count)).toHaveText(spec.zeroCountText);
        // 再次展开并滚至空卡唯一全清，确认完整露出且不被固定栏遮挡
        await toggle.tap();
        await expect(panel).toHaveAttribute('data-open', 'true');
        const resetBtn = touchPage.getByTestId(spec.emptyTestId).locator('button.ec-empty-reset');
        await resetBtn.scrollIntoViewIfNeeded();
        await nextFrames(touchPage, 2);
        const hitOk = await resetBtn.evaluate((btn) => {
          const r = btn.getBoundingClientRect();
          const cx = r.left + r.width / 2;
          const cy = r.top + r.height / 2;
          const topEl = document.elementFromPoint(cx, cy);
          return r.top >= 0 && r.bottom <= window.innerHeight && Boolean(topEl && btn.contains(topEl));
        });
        expect(hitOk, `${spec.key} 360 展开后空卡全清完整露出可点`).toBe(true);
        await resetBtn.tap();
        await expect(panel).toHaveAttribute('data-open', 'false');
        await expect(touchPage.locator(spec.count)).toHaveText(spec.fullCountText);
        await expect(touchPage.locator(spec.search)).toBeFocused();
      }
    },
    { width: 360, height: 800 },
    { isMobile: true, hasTouch: true },
  );
}

export async function verifySingleRemoveEscAndMobileBar360x410(page: Page, browser: Browser): Promise<void> {
  for (const spec of FOUR_CATALOG_SPECS) {
    // 组合态 Enter 移除非搜索条件：仍为零、唯一全清保留、焦点回剩余首项按钮
    await openRoute(page, spec.comboRoute, `[data-testid="${spec.emptyTestId}"]`, { viewport: { width: 1280, height: 900 } });
    const targetChip = page.locator(`[data-cat-toolbar="active-bar"] button[aria-label="${spec.comboDropNonQLabel}"]`);
    await targetChip.focus();
    await page.keyboard.press('Enter');
    await nextFrames(page, 2);
    await expectSoleEmptyClear(page, spec, `${spec.key} 删非词后仍零`);
    const firstRemaining = page.locator('[data-cat-toolbar="active-bar"] button').first();
    await expect(firstRemaining, `${spec.key} 单删后回焦剩余条件按钮`).toBeFocused();

    // 仅撤搜索词标签：恢复命中与栏内全清、撤空卡
    await openRoute(page, spec.comboRoute, `[data-testid="${spec.emptyTestId}"]`, { viewport: { width: 1280, height: 900 } });
    const dropQ = page.locator(`[data-cat-toolbar="active-bar"] button[aria-label="${spec.comboDropQLabel}"]`);
    await dropQ.click();
    await expect(page.locator(spec.count)).toHaveText(spec.comboCountAfterDropQ);
    await expect(page.getByTestId(spec.emptyTestId)).toHaveCount(0);
    await expect(page.locator('[data-cat-toolbar="active-bar"] .cat-reset-btn')).toHaveCount(1);
    await expect(page.getByRole('button', { name: '清空筛选', exact: true })).toHaveCount(1);

    // 主搜索聚焦按 Esc 仅清词并恢复命中
    await openRoute(page, spec.comboRoute, `[data-testid="${spec.emptyTestId}"]`, { viewport: { width: 1280, height: 900 } });
    const input = page.locator(spec.search);
    await input.focus();
    await page.keyboard.press('Escape');
    await expect(input).toHaveValue('');
    await expect(page.locator(spec.count)).toHaveText(spec.comboCountAfterDropQ);
  }

  // 360x410 实测轻条仅清词回焦可见主搜索框 + 滚动后空卡全清（按项目经理核定共享行为口径）
  await withIsolatedPage(
    browser,
    async (shortPage) => {
      for (const spec of FOUR_CATALOG_SPECS) {
        await openRoute(shortPage, spec.comboRoute, `[data-testid="${spec.emptyTestId}"]`, { viewport: { width: 360, height: 410 } });
        await shortPage.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        const mobileBar = shortPage.locator('[data-cat-mobile-bar="true"]');
        await expect(mobileBar, `${spec.key}@360x410 轻条出现`).toBeVisible();
        await expect(mobileBar.getByRole('button', { name: '清空筛选', exact: true })).toHaveCount(0);
        await expect(shortPage.getByRole('button', { name: '清空筛选', exact: true })).toHaveCount(1);

        const mobileClear = mobileBar.locator('button[aria-label="清空搜索词"]');
        await expect(mobileClear).toBeVisible();
        await mobileClear.click();
        await nextFrames(shortPage, 3);
        await expect(shortPage.locator(spec.count)).toHaveText(spec.comboCountAfterDropQ);
        await expect(shortPage.locator(spec.search)).toHaveValue('');
        await expect(shortPage.locator(spec.search), `${spec.key}@360x410 轻条清词后回焦可见主搜索`).toBeFocused();
        const searchVisible = await shortPage.locator(spec.search).evaluate((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= window.innerHeight;
        });
        expect(searchVisible, `${spec.key}@360x410 主搜索框应在视口内`).toBe(true);

        // 重新筛空并滚到空卡触发唯一全清
        await openRoute(shortPage, spec.comboRoute, `[data-testid="${spec.emptyTestId}"]`, { viewport: { width: 360, height: 410 } });
        const emptyReset = shortPage.getByTestId(spec.emptyTestId).locator('button.ec-empty-reset');
        await emptyReset.scrollIntoViewIfNeeded();
        await emptyReset.click();
        await nextFrames(shortPage, 2);
        await expect(shortPage.locator(spec.count)).toHaveText(spec.fullCountText);
        await expect(shortPage.locator(spec.search)).toBeFocused();
      }
    },
    { width: 360, height: 410 },
  );
}

export async function verifyFullResetNoQueryPreviewCopyAndExceptions(page: Page, browser: Browser): Promise<void> {
  // 1. Space / Enter 触发空卡全清，保留排序与会话视图、不写 view、不增 history.length；默认排序回裸目录
  for (const [idx, spec] of FOUR_CATALOG_SPECS.entries()) {
    await openRoute(page, `${spec.comboRoute}&sort=${spec.sortParam}`, `[data-testid="${spec.emptyTestId}"]`, { viewport: { width: 1280, height: 900 } });
    await page.getByRole('button', { name: spec.nonDefaultViewLabel, exact: true }).click();
    const historyBefore = await page.evaluate(() => window.history.length);
    const resetBtn = page.getByTestId(spec.emptyTestId).locator('button.ec-empty-reset');
    await resetBtn.focus();
    await page.keyboard.press(idx % 2 === 0 ? 'Enter' : 'Space');
    await nextFrames(page, 2);
    await expect(page.locator(spec.count)).toHaveText(spec.fullCountText);
    await expect(page.locator(spec.search)).toBeFocused();
    await expect(page.locator(spec.grid)).toHaveAttribute('data-view', spec.nonDefaultView);
    expect(new URL(page.url()).hash).toBe(`#${spec.path}?sort=${spec.sortParam}`);
    expect(await page.evaluate(() => window.history.length)).toBe(historyBefore);

    // 默认排序全清回裸目录
    await openRoute(page, spec.comboRoute, `[data-testid="${spec.emptyTestId}"]`, { viewport: { width: 1280, height: 900 } });
    await page.getByTestId(spec.emptyTestId).locator('button.ec-empty-reset').click();
    await nextFrames(page, 2);
    expect(new URL(page.url()).hash).toBe(`#${spec.path}`);
    await expect(page.getByRole('button', { name: '清空筛选', exact: true })).toHaveCount(0);
  }

  // 2. 四页无搜索词合法筛空组合与双向转换（真零 -> 恢复栏内全清 -> 全量零全清）
  for (const spec of FOUR_CATALOG_SPECS) {
    await openRoute(page, spec.noQRoute, `[data-testid="${spec.emptyTestId}"]`, { viewport: { width: 1280, height: 900 } });
    await expectSoleEmptyClear(page, spec, `${spec.key} 无词筛空`);
    await page.locator(`[data-cat-toolbar="active-bar"] button[aria-label="${spec.noQDropFirstLabel}"]`).click();
    await expect(page.locator(spec.count)).toHaveText(spec.noQMidCount);
    await expect(page.getByTestId(spec.emptyTestId)).toHaveCount(0);
    await expect(page.locator('[data-cat-toolbar="active-bar"] .cat-reset-btn')).toHaveCount(1);
    await expect(page.getByRole('button', { name: '清空筛选', exact: true })).toHaveCount(1);
    await page.locator(`[data-cat-toolbar="active-bar"] button[aria-label="${spec.noQDropLastLabel}"]`).click();
    await expect(page.locator(spec.count)).toHaveText(spec.fullCountText);
    await expect(page.getByRole('button', { name: '清空筛选', exact: true })).toHaveCount(0);
  }

  // 3. 速览过零撤下、复制零结果链接还原 & 异常优先 + 对照页
  const unitSpec = FOUR_CATALOG_SPECS[1]!;
  await openRoute(page, unitSpec.path, unitSpec.item, { viewport: { width: 1280, height: 900 } });
  await page.locator(`${unitSpec.item} ${unitSpec.previewBtn}`).first().click();
  await expect(page.locator(unitSpec.previewPanel)).toBeVisible();
  await page.locator(unitSpec.search).fill('zzzxxx');
  await expect(page.getByTestId(unitSpec.emptyTestId)).toBeVisible();
  await expect(page.locator(unitSpec.previewPanel)).toHaveCount(0);
  // 复制合法零结果链接并在新页还原（包含排序参数）
  await openRoute(page, `${unitSpec.comboRoute}&sort=${unitSpec.sortParam}`, `[data-testid="${unitSpec.emptyTestId}"]`, { viewport: { width: 1280, height: 900 } });
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.locator('.ec-copy-filter .detail-copy-button').click();
  await expect(page.locator('.ec-copy-filter [role="status"]')).toHaveText('已复制筛选链接');
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain('q=zzzxxx');
  expect(copied).toContain(`sort=${unitSpec.sortParam}`);
  await withIsolatedPage(browser, async (fresh) => {
    await fresh.goto(copied);
    await expectSoleEmptyClear(fresh, unitSpec, '复制链接新页还原');
    await expect(fresh).toHaveURL(new RegExp(`sort=${unitSpec.sortParam}`));
    await fresh.getByTestId(unitSpec.emptyTestId).locator('button.ec-empty-reset').click();
    await expect(fresh.locator(unitSpec.count)).toHaveText(unitSpec.fullCountText);
    // 手机恢复后不自动弹出速览
    await expect(fresh.locator(unitSpec.previewPanel)).toHaveCount(0);
  }, { width: 390, height: 844 });

  // 异常优先：四页坏条件保留栏内全清，不显示普通零结果空卡；空白词无全清
  for (const spec of FOUR_CATALOG_SPECS) {
    await openRoute(page, spec.invalidRoute, `[data-testid="${spec.invalidTestId}"]`, { viewport: { width: 1280, height: 900 } });
    await expect(page.getByTestId(spec.emptyTestId)).toHaveCount(0);
    await expect(page.locator('[data-cat-toolbar="active-bar"] .cat-reset-btn')).toHaveCount(1);

    await openRoute(page, `${spec.path}?q=%20%20%20`, spec.item, { viewport: { width: 1280, height: 900 } });
    await expect(page.getByRole('button', { name: '清空筛选', exact: true })).toHaveCount(0);
  }

  // 科技树慢加载/失败重试与核心资料失败重试：异常阶段保持栏内全清，重试后切入唯一空卡
  await withIsolatedPage(
    browser,
    async (p) => {
      let phase: 'hold' | 'fail' | 'pass' = 'hold';
      let release!: () => void;
      const gate = new Promise<void>((resolve) => { release = resolve; });
      await p.route(/\/assets\/trees-[^/]+\.js/, async (route) => {
        if (phase === 'hold') await gate;
        if (phase === 'fail') return route.abort();
        return route.continue();
      });
      await openRoute(p, FOUR_CATALOG_SPECS[0]!.comboRoute, '[data-testid="requirements-loading"]', { viewport: { width: 390, height: 844 } });
      await expect(p.locator('[data-cat-toolbar="active-bar"] .cat-reset-btn')).toHaveCount(1);
      phase = 'fail';
      release();
      await expect(p.getByTestId('requirements-error')).toBeVisible();
      await expect(p.locator('[data-cat-toolbar="active-bar"] .cat-reset-btn')).toHaveCount(1);
      phase = 'pass';
      await p.getByTestId('requirements-error').getByRole('button', { name: '重试' }).click();
      await expectSoleEmptyClear(p, FOUR_CATALOG_SPECS[0]!, '文明科技树重试后真零');
    },
    { width: 390, height: 844 },
    { ignoreConsole: /dynamically imported module|Failed to fetch|Failed to load resource|ChunkLoadError|preload/i },
  );

  await withIsolatedPage(
    browser,
    async (p) => {
      await p.route(/\/assets\/core-[^/]+\.js/, (route) => route.abort());
      await openRoute(p, FOUR_CATALOG_SPECS[3]!.comboRoute, '[data-testid="techs-error"]', { viewport: { width: 390, height: 844 } });
      await expect(p.locator('[data-cat-toolbar="active-bar"] .cat-reset-btn')).toHaveCount(1);
      await p.unroute(/\/assets\/core-[^/]+\.js/);
      await p.getByTestId('techs-error').getByRole('button', { name: '重试' }).click();
      await expectSoleEmptyClear(p, FOUR_CATALOG_SPECS[3]!, '科技资料重试后真零');
    },
    { width: 390, height: 844 },
    { ignoreConsole: /dynamically imported module|Failed to fetch|Failed to load resource|ChunkLoadError|preload/i },
  );

  // 对照页回归：地图仅撤词 1 / 83，文明加成经济+有计入删词 78 条 47 文明，原全清各一处
  await openRoute(page, '/maps?q=zzzxxx&group=open&forSize=1v1', '[data-testid="map-active-chips"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.getByRole('button', { name: '清空筛选', exact: true })).toHaveCount(1);
  await page.locator('[data-testid="map-active-chips"] button[aria-label="移除搜索词"]').click();
  await expect(page.locator('.map-result-count')).toContainText('1 / 83 张地图');

  await openRoute(page, '/bonuses', '#blist li', { viewport: { width: 1280, height: 900 } });
  await page.getByRole('radio', { name: /^经济/ }).click();
  await page.getByRole('radio', { name: /^有计入/ }).click();
  await page.locator('#bq').fill('zzzxxx');
  await expect(page.getByRole('button', { name: '清除筛选', exact: true })).toHaveCount(1);
  await page.locator('#bq').fill('');
  await expect(page.locator('#bcnt')).toContainText('78 / 281 条');
  await expect(page.locator('#bcnt')).toContainText('47 个文明');
  expect(new URL(page.url()).hash).toBe('#/bonuses');
}
