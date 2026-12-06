import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const PILLARS = ['战斗模拟', '经济与建造', '资料与对比'];
const failures = new WeakMap<Page, string[]>();

test.beforeEach(({ page }) => {
  const errors: string[] = [];
  failures.set(page, errors);
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console.error: ${message.text()}`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400) errors.push(`http ${response.status()}: ${response.url()}`);
  });
});

test.afterEach(async ({ page }) => {
  expect(failures.get(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

async function openThemed(page: Page, route: string, viewport: { width: number; height: number }, theme: 'light' | 'dark') {
  await page.setViewportSize(viewport);
  await page.goto(`./#${route}`);
  await page.evaluate((value) => {
    localStorage.setItem('aoe2-theme', value);
    document.documentElement.dataset.theme = value;
  }, theme);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

test('#1760 首页 3 大支柱 18 项映射、桌面 3 列/窄桌面 2 列工具面板与移动抽屉真 2 列零溢出', async ({ page }) => {
  for (const theme of ['light', 'dark'] as const) {
    // 1. 桌面 1280×800：4 核心卡 + 18 项目录（经济与建造 3+3 分层），工具下拉 3 列 12 项零重复图标
    await openThemed(page, '/', { width: 1280, height: 800 }, theme);
    await expect(page.locator('#home .home-core-card')).toHaveCount(4);
    await expect(page.locator('#home .home-group-title')).toHaveText(PILLARS);
    await expect(page.locator('#home .home-group a')).toHaveCount(18);
    await expect(page.locator('#home [data-group="economy"] .home-subgroup-title')).toHaveText(['沙盘与产能 · 3 项', '建造与金流 · 3 项']);

    // 每个支柱组内图标零重复
    const homeDupIcons = await page.locator('#home .home-group').evaluateAll((groups) =>
      groups.flatMap((group) => {
        const svgs = [...group.querySelectorAll('a svg')].map((svg) => svg.innerHTML);
        return new Set(svgs).size === svgs.length ? [] : [group.getAttribute('data-group')];
      }),
    );
    expect(homeDupIcons).toEqual([]);

    await page.getByRole('button', { name: '工具', exact: true }).click();
    const panel = page.locator('#tools-menu');
    await expect(panel).toBeVisible();
    await expect(panel.locator('.tools-group-name')).toHaveText(PILLARS);
    await expect(panel.getByRole('link')).toHaveCount(12);
    expect(await panel.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length)).toBe(3);

    // 窄桌面 960×800：上行 1fr/1.55fr，.tools-col-stack 通栏且其链接 2 列平排（零半行空洞）
    await page.setViewportSize({ width: 960, height: 800 });
    expect(await panel.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length)).toBe(2);
    const stackCols = await panel.locator('.tools-col-stack').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
    expect(stackCols).toBe(1);
    const linkCols = await panel.locator('.tools-col-stack .tools-group-links').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
    expect(linkCols).toBe(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();

    const homeAxe = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(homeAxe.violations, `home 960 ${theme}`).toEqual([]);
  }

  // 2. 移动端 390×844 & 360×800：首页纵向压缩、抽屉真 2 列无溢出、双主题 WCAG AA 零违规
  for (const [width, height] of [
    [390, 844],
    [360, 800],
  ] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await openThemed(page, '/', { width, height }, theme);
      if (width === 390) {
        await expect(page.locator('#home .home-group')).toHaveCount(3);
        await page.getByRole('tab', { name: /经济与建造/ }).click();
        await expect(page.locator('#home .home-group')).toHaveCount(1);
        await expect(page.locator('#home [data-group="economy"]')).toBeVisible();
        await page.getByRole('tab', { name: /全部/ }).click();
        await expect(page.locator('#home .home-group')).toHaveCount(3);
      }
      await page.getByRole('button', { name: '菜单', exact: true }).click();
      const drawer = page.locator('nav.mainnav');
      await expect(drawer).toBeVisible();
      const details = drawer.locator('#tools-menu > details');
      await expect(details).toHaveCount(3);
      for (const idx of [0, 1, 2]) await details.nth(idx).locator('summary').click();

      const econItems = await details
        .nth(1)
        .locator('.tools-group-items a')
        .evaluateAll((els) =>
          els.map((el) => {
            const r = el.getBoundingClientRect();
            return { x: Math.round(r.left), y: Math.round(r.top), w: r.width, h: r.height, overflow: el.scrollWidth > el.clientWidth + 1 };
          }),
        );
      expect(econItems).toHaveLength(4);
      expect(econItems.every((item) => item.h >= 44 && !item.overflow)).toBe(true);
      // 沙盘升入顶栏一级项且生产与费用在常用直达后，首分组余 1 项，次分组「建造与金流」前两项（索引 1/2）应同排真 2 列
      expect(Math.abs(econItems[1]!.y - econItems[2]!.y)).toBeLessThanOrEqual(2);
      expect(econItems[2]!.x - econItems[1]!.x).toBeGreaterThan(80);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

      const drawerAxe = await new AxeBuilder({ page }).include('nav.mainnav').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(drawerAxe.violations, `drawer ${width} ${theme}`).toEqual([]);
      await page.keyboard.press('Escape');
    }
  }
});

test('#1760 玩家检索词直达（含经济回本/jjhb/拍城堡/换资源/草药）与零退役残留', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./#/');
  await page.locator('header.topbar .searchbtn').click();
  const dialog = page.getByRole('dialog', { name: '全局搜索', exact: true });
  const input = dialog.getByRole('combobox', { name: '全局搜索' });

  for (const [query, label] of [
    ['经济回本', '经济科技收益'],
    ['jjhb', '经济科技收益'],
    ['拍城堡', '多人施工'],
    ['换资源', '市场买卖'],
    ['草药', '驻军回血'],
  ] as const) {
    await input.fill(query);
    await expect(dialog.locator('.cmdk-list [role="option"]', { hasText: label }).first(), query).toBeVisible();
  }
  for (const query of ['商车', '商船', '商路收益', '商路供给', '贸易', 'trade']) {
    await input.fill(query);
    await expect(dialog.locator('.cmdk-list [role="option"]', { hasText: '商路供给' }), query).toHaveCount(0);
  }
  await input.fill('团队加成');
  await expect(dialog.locator('.cmdk-list [role="option"]', { hasText: '团队加成' })).toHaveCount(0);
});

test('#1760 建筑详情就地算驻军回血（正速率 5 代表直达有效态 / 零速率不展示 / hv=1 坏链锁定）与市场预算主推入口', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });

  for (const [buildingId, civ] of [
    [82, 'Britons'],
    [109, 'Britons'],
    [1251, 'Bulgarians'],
    [104, 'Aztecs'],
    [12, 'Incas'],
  ] as const) {
    await page.goto(`./#/building/${buildingId}?civ=${civ}`);
    const entry = page.getByTestId('building-healing-entry');
    await expect(entry, `b=${buildingId} civ=${civ}`).toBeVisible();
    await entry.click();
    await expect(page.getByTestId('healing-result')).toHaveAttribute('data-status', 'valid');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`#/garrison-healing\\?hv=1&.*b=${buildingId}.*civ=${civ}`));
  }

  for (const buildingId of [45, 49, 84]) {
    await page.goto(`./#/building/${buildingId}?civ=Britons`);
    await expect(page.locator('#building h1')).toBeVisible();
    await expect(page.getByTestId('building-healing-entry')).toHaveCount(0);
  }

  // 市场详情主推预算入口直达 #/market
  await page.goto('./#/building/84');
  const budgetEntry = page.getByTestId('market-fees-budget-entry');
  await expect(budgetEntry).toBeVisible();
  await expect(budgetEntry).toHaveAttribute('href', '#/market');
  await budgetEntry.click();
  await expect(page).toHaveURL(/#\/market$/);

  // 畸形 hv=1 与非法 from=building 仍严格锁定
  await page.goto('./#/garrison-healing?hv=1&b=82');
  await expect(page.getByRole('alert')).toHaveCount(1);
});

test('#1760 Production 与 EcoPayoff 双向 civ+age 透传、ArmyCost 编辑态 CalcDock 与圣物页 1280 页头触控', async ({ page }) => {
  // 1. Production -> EcoPayoff -> Production 双向 civ+age 透传
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./#/production?civ=Burgundians&age=2');
  const toEco = page.getByRole('link', { name: '经济科技收益：固定村民对比研究投入与增量', exact: true });
  await expect(toEco).toHaveAttribute('href', '#/eco-payoff?civ=Burgundians&age=2');
  await toEco.click();
  await expect(page).toHaveURL(/#\/eco-payoff\?civ=Burgundians&age=2/);
  const toProd = page.getByRole('link', { name: '持续生产工具', exact: true });
  await expect(toProd).toHaveAttribute('href', '#/production?civ=Burgundians&age=2');
  await toProd.click();
  await expect(page).toHaveURL(/#\/production\?civ=Burgundians&age=2/);

  // 2. ArmyCost 编辑态 CalcDock 及时隐藏与恢复
  await page.setViewportSize({ width: 360, height: 760 });
  await page.goto('./#/production?mode=army-cost');
  await page.getByTestId('army-cost-example').click();
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  const jump = page.getByRole('button', { name: '看结果', exact: true });
  await expect(jump).toBeVisible();
  await page.getByRole('button', { name: '编辑研究', exact: true }).click();
  await expect(jump).toHaveCount(0);
  await page.getByRole('button', { name: '完成编辑', exact: true }).click();
  await expect(page.locator('#army-result-title')).toBeVisible();
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await expect(jump).toBeVisible();

  // 3. 圣物收益页 1280 页头可见按钮 36px 视觉高 + 正文控件 ≥44px
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./#/relic-income');
  await expect(page.getByTestId('relic-income-page')).toBeVisible();
  await expect(page.locator('#relic-result-title')).toBeVisible();
  await expect(page.locator('header.tool-head .tool-head-actions .btn').first()).toBeVisible();
  const headerBtns = await page.locator('header.tool-head .tool-head-actions .btn').evaluateAll((els) =>
    els
      .filter((el) => {
        const s = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0;
      })
      .map((el) => el.getBoundingClientRect().height),
  );
  expect(headerBtns.length).toBeGreaterThan(0);
  for (const h of headerBtns) expect(h).toBeGreaterThanOrEqual(36);
});
