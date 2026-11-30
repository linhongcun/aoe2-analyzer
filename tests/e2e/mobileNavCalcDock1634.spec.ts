import AxeBuilder from '@axe-core/playwright';
import { resultHeadingExposed, resultStartExposed, toolMatrix } from './helpers/toolMatrix1686';
import { expect, test, type Page } from '@playwright/test';

const failures = new WeakMap<Page, string[]>();

const fit = '/team-fit?v=1&mates=Britons&candidate=Franks';
for (const [state, route, ready, heading] of [
  ['有效', fit, '#tf-forward-heading', null],
  ['空态', '/team-fit', '.tf-empty', '先选一个想玩的文明'],
  ['加载', fit, '.tf-loading', null],
  ['锁定', '/team-fit?v=bad', '.tf-error', '无法恢复这份搭配'],
  ['分包失败', fit, '.tf-error', '搭配资料加载失败'],
] as const) {
  const valid = state === '有效';
  toolMatrix(`TeamFit ${state}`, {
    route,
    ready,
    chunk: state === '加载' ? 'loading' : state === '分包失败' ? 'failure' : undefined,
    target: valid ? 'tf-forward-heading' : null,
    copy: valid ? 'enabled' : 'disabled',
    regions: valid ? ['.tf-source-grid > section:first-child'] : [],
    check: async (page) => {
      await expect(page.getByTestId('calc-dock').getByRole('button', { name: '重置' })).toBeEnabled();
      if (heading) await expect(page.getByRole('heading', { name: heading })).toBeVisible();
      if (!valid) await expect(page.locator('#tf-forward-heading')).toHaveCount(0);
    },
  });
}
for (const [name, route, target] of [
  ['攻城有效', '/siege?unit=1258&n=4&bldg=82', 'siege-result-title'],
  ['攻城未核实', '/siege?unit=280&n=1&bldg=82', 'siege-unverified-why'],
  ['跨文明对照', '/production?mode=train-compare&v=1&unit=38&age=3&n=10&civs=Franks,Huns', 'train-compare-results-title'],
  ['市场', '/market', 'market-compare-title'],
  ['混兵情境', '/matchup/mixed-army', 'mixed-example-title'],
] as const)
  toolMatrix(name, { route, target, ready: `#${target}`, copy: 'enabled' });
toolMatrix('攻城非法数量', {
  route: '/siege?unit=1258&n=4&bldg=82',
  ready: '#siege-result-title',
  target: 'siege-invalid-title',
  prepare: async (page) => {
    await page.getByLabel('数量', { exact: true }).fill('0');
    await expect(page.locator('#siege-invalid-title')).toBeVisible();
  },
});

test.beforeEach(({ page }, testInfo) => {
  const errors: string[] = [];
  failures.set(page, errors);
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    const expectedChunkFailure =
      testInfo.title.includes('[expected chunk failure]') &&
      /\/assets\/TeamFitResults-[^/]+\.js$/.test(message.location().url) &&
      /^Failed to load resource: net::ERR_FAILED$/.test(message.text());
    if (message.type() === 'error' && !expectedChunkFailure) errors.push(message.text());
  });
});

test.afterEach(({ page }) => {
  expect(failures.get(page)).toEqual([]);
});

async function openAt(page: Page, route: string, viewport: { width: number; height: number }, theme: 'light' | 'dark' = 'light') {
  await page.setViewportSize(viewport);
  await page.goto(`./#${route}`);
  await page.evaluate((value) => {
    localStorage.setItem('aoe2-theme', value);
    document.documentElement.dataset.theme = value;
  }, theme);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await expect(page.locator('main')).not.toBeEmpty();
}

async function mockClipboard(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: () => Promise.resolve() },
    });
  });
}

async function expectSingleRowDock(page: Page, expectedLabels: readonly string[]) {
  const actions = page.locator('header.tool-head .tool-head-actions');
  await expect(actions).toBeVisible();
  const metrics = await actions.evaluate((container) => {
    const buttons = [...container.querySelectorAll<HTMLButtonElement>('button')].filter((el) => {
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
    });
    const containerRect = container.getBoundingClientRect();
    return {
      barHeight: containerRect.height,
      buttons: buttons.map((el) => {
        const rect = el.getBoundingClientRect();
        return {
          label: (el.textContent ?? '').replace(/\s+/g, ' ').trim(),
          top: rect.top,
          height: rect.height,
          width: rect.width,
        };
      }),
    };
  });
  expect(metrics.barHeight).toBeLessThanOrEqual(65);
  expect(metrics.buttons.map((b) => b.label)).toEqual(expectedLabels);
  const tops = metrics.buttons.map((b) => b.top);
  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(1);
  for (const btn of metrics.buttons) {
    expect(btn.height, btn.label).toBeGreaterThanOrEqual(44);
    expect(btn.width, btn.label).toBeGreaterThanOrEqual(44);
  }
}

async function expectJumpFocusesInSafeArea(page: Page, targetId: string) {
  await page.evaluate(() => window.scrollTo(0, 0));
  const target = page.locator(`#${targetId}`);
  await expect(target).toBeAttached();
  const jump = page.getByRole('button', { name: '看结果', exact: true });
  if (await resultStartExposed(target)) {
    await expect(jump).toHaveCount(0);
    return;
  }
  await expect(jump).toBeVisible();
  await jump.click();
  await expect(target).toBeFocused();
  // A short result can hit the end of the document before its heading reaches scroll-margin.
  await expect
    .poll(() =>
      target.evaluate((el) => {
        const top = el.getBoundingClientRect().top;
        return top <= 120 || window.scrollY + innerHeight >= document.documentElement.scrollHeight - 1;
      }),
    )
    .toBe(true);
  const top = await target.evaluate((el) => el.getBoundingClientRect().top);
  expect(top, `#${targetId} top`).toBeGreaterThanOrEqual(61);
  expect(top).toBeLessThan(await page.evaluate(() => innerHeight));
  await expect.poll(() => resultHeadingExposed(target)).toBe(true);
  await expect(jump).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, 0));
  if (await resultStartExposed(target)) await expect(jump).toHaveCount(0);
  else await expect(jump).toBeVisible();
}

test('Issue 1634 移动顶栏隐藏 GitHub 保留右侧搜索，桌面顶栏保持不变', async ({ page }) => {
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 360, height: 760 },
  ]) {
    for (const route of ['/', '/civs']) {
      await openAt(page, route, viewport, 'light');
      await expect(page.locator('header.topbar .topbar-repo')).toBeHidden();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const barMetrics = await page.locator('header.topbar').evaluate((bar) => {
        const visible = [...bar.querySelectorAll<HTMLElement>(':scope > a, :scope > button')].filter((el) => {
          const r = el.getBoundingClientRect();
          return getComputedStyle(el).display !== 'none' && r.width > 0 && r.height > 0;
        });
        const rightmost = visible.sort((a, b) => a.getBoundingClientRect().right - b.getBoundingClientRect().right).at(-1);
        const rect = rightmost?.getBoundingClientRect();
        return {
          barHeight: bar.getBoundingClientRect().height,
          rightmostClass: rightmost?.className ?? '',
          rightmostW: rect?.width ?? 0,
          rightmostH: rect?.height ?? 0,
        };
      });
      expect(barMetrics.barHeight).toBeLessThanOrEqual(72);
      if (route === '/civs') {
        expect(barMetrics.rightmostClass).toContain('searchbtn');
        expect(barMetrics.rightmostW).toBeGreaterThanOrEqual(44);
        expect(barMetrics.rightmostH).toBeGreaterThanOrEqual(44);
      } else {
        await expect(page.locator('header.topbar .searchbtn')).toHaveCount(0);
      }
    }
  }

  for (const route of ['/', '/civs']) {
    await openAt(page, route, { width: 1280, height: 800 }, 'light');
    const repo = page.locator('header.topbar .topbar-repo');
    await expect(repo).toBeVisible();
    await expect(repo).toHaveAttribute('target', '_blank');
    await expect(repo).toHaveAttribute('rel', 'noopener noreferrer');
  }
});

test('Issue 1634 移动抽屉两步直达、左对齐、安全高、唯一当前页标记与单次 Esc 关闭', async ({ page }) => {
  for (const theme of ['light', 'dark'] as const) {
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 360, height: 760 },
    ]) {
      for (const route of ['/', '/civs']) {
        await openAt(page, route, viewport, theme);
        await page.getByRole('button', { name: '菜单', exact: true }).click();
        const nav = page.locator('nav.mainnav');
        await expect(nav).toBeVisible();
        await expect(page.getByRole('button', { name: '工具', exact: true })).toHaveCount(0);
        const quickLinks = nav.locator('.drawer-quick a');
        await expect(quickLinks).toHaveCount(5);
        await expect(quickLinks).toHaveText(['单位 PK', '对局助手', '生产与费用', '科技模拟器', '文明对比']);
        await expect(nav.locator('.drawer-quick a[href="#/civs"]')).toHaveCount(0);
        await expect(nav.locator('a[href="#/civs"]')).toHaveCount(1);
        const quickTops = await quickLinks.evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
        expect(quickTops[0]).toBe(quickTops[1]);
        expect(quickTops[2]).toBe(quickTops[3]);
        expect(quickTops[4]).toBeGreaterThan(quickTops[2]!);
        await page.keyboard.press('Escape');
        await expect(nav).toBeHidden();
      }
    }
  }

  // 两步直达：菜单 -> 单位 PK
  await openAt(page, '/', { width: 360, height: 760 }, 'light');
  await page.getByRole('button', { name: '菜单', exact: true }).click();
  await page.locator('.drawer-quick a', { hasText: '单位 PK' }).click();
  await expect(page).toHaveURL(/#\/duel(?:\?|$)/);
  await expect(page.locator('nav.mainnav')).toBeHidden();

  // 最坏展开态（/duel 深色 360x760）：安全高、左对齐、热区、唯一 aria-current、Axe 与单次 Esc
  await openAt(page, '/duel', { width: 360, height: 760 }, 'dark');
  const menuBtn = page.getByRole('button', { name: '菜单', exact: true });
  await menuBtn.click();
  const nav = page.locator('nav.mainnav');
  await expect(nav).toBeVisible();
  expect(await nav.evaluate((el) => el.scrollHeight)).toBeLessThan(1500);
  await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
  await expect(nav.locator('#tools-menu [aria-current="page"]')).toHaveCount(0);
  const quickCurrent = nav.locator('.drawer-quick-item.is-current');
  await expect(quickCurrent).toHaveCount(1);
  expect(await quickCurrent.getAttribute('aria-current')).toBe('page');

  const layout = await nav.evaluate((el) => {
    const readAlign = (node: Element) => {
      const icon = node.querySelector('svg.ic');
      const span = node.querySelector(':scope > span');
      let textLeft = Number.NaN;
      if (span) {
        textLeft = span.getBoundingClientRect().left;
      } else {
        const textNode = [...node.childNodes].find((child) => child.nodeType === Node.TEXT_NODE && child.textContent?.trim());
        if (textNode) {
          const range = document.createRange();
          range.selectNodeContents(textNode);
          textLeft = range.getBoundingClientRect().left;
        }
      }
      return {
        label: (node.textContent ?? '').replace(/\s+/g, ' ').trim(),
        iconX: icon ? icon.getBoundingClientRect().left : Number.NaN,
        textX: textLeft,
      };
    };
    const homeItem = el.querySelector('a[data-t="home"]')!;
    const wikiItems = [...el.querySelectorAll('.ngroup > a.nitem:not([data-t="home"])')];
    const quickLeftCol = [...el.querySelectorAll('.drawer-quick-item')].filter((_, index) => index % 2 === 0);
    const expandedToolItems = [...el.querySelectorAll('#tools-menu details[open] a.nitem')];
    const dataLink = el.querySelector('.drawer-data-link')!;
    const repoLink = el.querySelector('.drawer-repo-link')!;
    const aligned = [homeItem, ...wikiItems, ...quickLeftCol, ...expandedToolItems, dataLink, repoLink].map(readAlign);
    const clickables = [...el.querySelectorAll<HTMLElement>('a[href], summary, button')].filter((node) => {
      const r = node.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && !node.closest('details:not([open]) > :not(summary)');
    });
    const repoIcons = [...repoLink.querySelectorAll('svg.ic')].map((svg) => {
      const r = svg.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height) };
    });
    return {
      aligned,
      minHeight: Math.min(...clickables.map((node) => node.getBoundingClientRect().height)),
      dataWidth: dataLink.getBoundingClientRect().width,
      repoHref: repoLink.getAttribute('href') ?? '',
      repoTarget: repoLink.getAttribute('target') ?? '',
      repoRel: repoLink.getAttribute('rel') ?? '',
      repoIcons,
    };
  });

  const iconXs = layout.aligned.map((item) => item.iconX);
  const textXs = layout.aligned.map((item) => item.textX);
  expect(iconXs.every(Number.isFinite)).toBe(true);
  expect(textXs.every(Number.isFinite)).toBe(true);
  expect(Math.max(...iconXs) - Math.min(...iconXs), JSON.stringify(layout.aligned)).toBeLessThanOrEqual(1);
  expect(Math.max(...textXs) - Math.min(...textXs), JSON.stringify(layout.aligned)).toBeLessThanOrEqual(1);
  expect(layout.minHeight).toBeGreaterThanOrEqual(44);
  expect(layout.dataWidth).toBeGreaterThanOrEqual(200);
  expect(layout.repoHref).toContain('github.com/linhongcun/aoe2-analyzer');
  expect(layout.repoTarget).toBe('_blank');
  expect(layout.repoRel).toBe('noopener noreferrer');
  expect(layout.repoIcons).toEqual([
    { w: 18, h: 18 },
    { w: 14, h: 14 },
  ]);

  const drawerAxe = await new AxeBuilder({ page }).include('nav.mainnav').withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(drawerAxe.violations).toEqual([]);

  // 展开状态下按一次 Esc 即关闭并回焦菜单按钮
  await page.keyboard.press('Escape');
  await expect(nav).toBeHidden();
  await expect(menuBtn).toBeFocused();
});

test('Issue 1634 攻城页 CalcDock 三态落点、免疫胶囊样式与 959/960 断点', async ({ page }) => {
  await mockClipboard(page);

  for (const theme of ['light', 'dark'] as const) {
    await openAt(page, '/siege?unit=1258&n=4&bldg=82', { width: 360, height: 760 }, theme);
    await expect(page.getByTestId('siege-result')).toBeVisible();
    await expectSingleRowDock(page, ['看结果', '复制分享链接']);

    const jumpStyle = await page.locator('.calc-dock-jump').evaluate((el) => {
      const s = getComputedStyle(el);
      return { borderRadius: s.borderRadius, gap: s.gap };
    });
    expect(jumpStyle).toEqual({ borderRadius: '8px', gap: '4px' });

    const ageBtns = await page.locator('.siege-age-btn').evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        return { top: Math.round(r.top), w: r.width, h: r.height };
      }),
    );
    expect(ageBtns).toHaveLength(4);
    expect(new Set(ageBtns.map((b) => b.top)).size).toBe(1);
    for (const b of ageBtns) {
      expect(b.w).toBeGreaterThanOrEqual(44);
      expect(b.h).toBeGreaterThanOrEqual(44);
    }

    await expectJumpFocusesInSafeArea(page, 'siege-result-title');
  }

  // 复制仅播报于 .calc-dock-note，零 .siege-share-status
  await page.getByRole('button', { name: '复制分享链接', exact: true }).click();
  await expect(page.locator('.calc-dock-note')).toContainText('链接已复制');
  await expect(page.locator('.siege-share-status')).toHaveCount(0);
  await expect(page.locator('[role="status"]')).toHaveCount(1);

  // 未核实态落点
  await openAt(page, '/siege?unit=280&n=1&bldg=82', { width: 360, height: 760 }, 'light');
  await expect(page.getByTestId('siege-unverified')).toBeVisible();
  await expectJumpFocusesInSafeArea(page, 'siege-unverified-why');

  // 非法数量态落点
  await page.getByLabel('数量', { exact: true }).fill('0');
  await expect(page.getByTestId('siege-invalid')).toBeVisible();
  await expectJumpFocusesInSafeArea(page, 'siege-invalid-title');

  // 断点 959 可见，960 / 1280 隐藏
  await openAt(page, '/siege?unit=1258&n=4&bldg=82', { width: 959, height: 800 }, 'light');
  await expect(page.locator('.calc-dock-jump')).toBeVisible();
  await page.setViewportSize({ width: 960, height: 800 });
  await expect(page.locator('.calc-dock-jump')).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.locator('.calc-dock-jump')).toBeHidden();
});

test('Issue 1634 跨文明训练对照 CalcDock 360px 单行三按钮与 900/901 断点', async ({ page }) => {
  await mockClipboard(page);
  const route = '/production?mode=train-compare&v=1&unit=38&age=3&n=10&civs=Franks,Huns';

  for (const theme of ['light', 'dark'] as const) {
    await openAt(page, route, { width: 360, height: 760 }, theme);
    await expect(page.getByTestId('train-compare-row')).toHaveCount(2);
    await expectSingleRowDock(page, ['看结果', '复制对照链接', '重置']);
    await expectJumpFocusesInSafeArea(page, 'train-compare-results-title');
  }

  await page.getByRole('button', { name: '复制对照链接', exact: true }).click();
  await expect(page.locator('.calc-dock-note')).toContainText('已复制');
  await expect(page.locator('[role="status"]')).toHaveCount(1);

  await page.getByRole('combobox', { name: '对照单位', exact: true }).selectOption('283');
  await expect(page.getByRole('combobox', { name: '对照单位', exact: true })).toHaveValue('283');
  await page.getByRole('button', { name: '重置', exact: true }).click();
  await expect(page.getByRole('combobox', { name: '对照单位', exact: true })).toHaveValue('38');

  await openAt(page, route, { width: 390, height: 844 });
  await page.getByText(/选择文明（已选/).click();
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await expectSingleRowDock(page, ['看结果', '复制对照链接', '重置']);
  await page.getByRole('button', { name: '看结果' }).click();
  await expect(page.locator('#train-compare-results-title')).toBeFocused();
  await expect(page.locator('.calc-dock-jump')).toHaveCount(0);
  await expectSingleRowDock(page, ['复制对照链接', '重置']);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await expect(page.locator('.calc-dock-jump')).toBeVisible();

  // 断点 900 在目标低于视口时可见，901 / 1280 隐藏（900 用 700px 高度构造 below 几何）
  await openAt(page, route, { width: 900, height: 700 }, 'light');
  await expect(page.locator('.calc-dock-jump')).toBeVisible();
  await page.setViewportSize({ width: 901, height: 800 });
  await expect(page.locator('.calc-dock-jump')).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.locator('.calc-dock-jump')).toBeHidden();
});

test('Issue 1634 文明搭配空态、锁定态与加载态隐藏看结果；有结果态单行落点与 1023/1024 断点', async ({ page }) => {
  await mockClipboard(page);

  // 加载态拦截 TeamFitResults 分包（在冷页面首次访问前注册，避免模块缓存跳过请求）：加载期间不渲染看结果
  await page.setViewportSize({ width: 360, height: 760 });
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let markIntercepted!: () => void;
  const intercepted = new Promise<void>((resolve) => {
    markIntercepted = resolve;
  });
  await page.route('**/assets/TeamFitResults-*.js', async (route) => {
    markIntercepted();
    await gate;
    await route.continue();
  });
  await page.goto('./#/team-fit?v=1&mates=Britons&candidate=Franks');
  await intercepted;
  await expect(page.locator('.tf-loading')).toBeVisible();
  await expect(page.locator('.calc-dock-jump')).toHaveCount(0);
  release();
  await expect(page.locator('#tf-forward-heading')).toBeVisible();
  await page.unroute('**/assets/TeamFitResults-*.js');

  await openAt(page, '/team-fit', { width: 360, height: 760 }, 'light');
  await expect(page.getByRole('heading', { name: '先选一个想玩的文明' })).toBeVisible();
  await expect(page.locator('.calc-dock-jump')).toHaveCount(0);

  await openAt(page, '/team-fit?v=bad', { width: 360, height: 760 }, 'light');
  await expect(page.getByRole('heading', { name: '无法恢复这份搭配' })).toBeVisible();
  await expect(page.locator('.calc-dock-jump')).toHaveCount(0);

  for (const theme of ['light', 'dark'] as const) {
    await openAt(page, '/team-fit?v=1&mates=Britons&candidate=Franks', { width: 360, height: 760 }, theme);
    await expect(page.locator('#tf-forward-heading')).toBeVisible();
    await expectSingleRowDock(page, ['看结果', '复制搭配链接', '重置']);
    await expectJumpFocusesInSafeArea(page, 'tf-forward-heading');
    const order = await page.evaluate(() => {
      const next = document.querySelector('.tf-next')!.getBoundingClientRect();
      const heading = document.getElementById('tf-forward-heading')!.getBoundingClientRect();
      return { nextBottom: next.bottom, headingTop: heading.top };
    });
    expect(order.nextBottom).toBeLessThanOrEqual(order.headingTop);
  }

  await page.getByRole('button', { name: '复制搭配链接', exact: true }).click();
  await expect(page.locator('.calc-dock-note')).toContainText('已复制');
  await expect(page.locator('[role="status"]')).toHaveCount(1);

  await openAt(page, '/team-fit?v=1&mates=Britons&candidate=Franks', { width: 1023, height: 500 }, 'light');
  await expect(page.locator('#tf-forward-heading')).toBeVisible();
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await expect(page.locator('.calc-dock-jump')).toBeVisible();
  await page.setViewportSize({ width: 1024, height: 800 });
  await expect(page.locator('.calc-dock-jump')).toBeHidden();
});

test('Issue 1634 文明搭配分包加载失败时隐藏看结果 [expected chunk failure]', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  await page.route('**/assets/TeamFitResults-*.js', async (route) => {
    await route.abort('failed');
  });
  await page.goto('./#/team-fit?v=1&mates=Britons&candidate=Franks');
  await expect(page.getByRole('heading', { name: '搭配资料加载失败' })).toBeVisible();
  await expect(page.locator('.calc-dock-jump')).toHaveCount(0);
});

test('Issue 1634 市场买卖 360px 吸底单行自然受益与三目标页双主题无障碍和零溢出', async ({ page }) => {
  await openAt(page, '/market', { width: 360, height: 760 }, 'light');
  await expectSingleRowDock(page, ['看结果', '复制两份方案链接', '重置']);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  const routes = [
    '/siege?unit=1258&n=4&bldg=82',
    '/production?mode=train-compare&v=1&unit=38&age=3&n=10&civs=Franks,Huns',
    '/team-fit?v=1&mates=Britons&candidate=Franks',
  ];
  for (const theme of ['light', 'dark'] as const) {
    for (const route of routes) {
      await openAt(page, route, { width: 360, height: 760 }, theme);
      if (route.startsWith('/team-fit')) await expect(page.locator('#tf-forward-heading')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${route} ${theme}`).toBe(true);
      const axe = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(axe.violations, `${route} ${theme}`).toEqual([]);
    }
  }
});
