import AxeBuilder from '@axe-core/playwright';
import { toolMatrix } from './helpers/toolMatrix1686';
import { pickUnitOption } from './helpers/unitOptionPicker';
import { expect, test, type Locator, type Page } from '@playwright/test';

const failures = new WeakMap<Page, { page: string[]; console: { text: string; url: string }[]; expectedUrls: Set<string> }>();

for (const editing of [false, true])
  toolMatrix(editing ? '阵容编辑' : '阵容结果', {
    route: '/production?mode=army-cost',
    ready: '#army-result-title',
    target: editing ? null : 'army-result-title',
    copy: 'enabled',
    prepare: async (page) => {
      await page.getByTestId('army-cost-example').click();
      if (editing) await page.getByRole('button', { name: '编辑研究', exact: true }).click();
    },
  });

test.beforeEach(({ page }) => {
  const bucket = { page: [] as string[], console: [] as { text: string; url: string }[], expectedUrls: new Set<string>() };
  failures.set(page, bucket);
  page.on('pageerror', (error) => bucket.page.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') bucket.console.push({ text: message.text(), url: message.location().url });
  });
});

test.afterEach(({ page }) => {
  const bucket = failures.get(page)!;
  expect(bucket.page).toEqual([]);
  expect(bucket.console.filter((entry) => !bucket.expectedUrls.has(entry.url))).toEqual([]);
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

async function resolveTokenColors(page: Page, tokens: readonly string[]): Promise<Record<string, string>> {
  return page.evaluate((names) => {
    const out: Record<string, string> = {};
    const probe = document.createElement('span');
    probe.style.position = 'fixed';
    probe.style.visibility = 'hidden';
    document.body.appendChild(probe);
    for (const name of names) {
      probe.style.backgroundColor = `var(${name})`;
      out[name] = getComputedStyle(probe).backgroundColor;
    }
    probe.remove();
    return out;
  }, tokens);
}

async function assertNowrap(locator: Locator) {
  expect(await locator.count()).toBeGreaterThan(0);
  const wrapped = await locator.evaluateAll((nodes) =>
    nodes.flatMap((node) => {
      const rect = node.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return [];
      const range = document.createRange();
      range.selectNodeContents(node);
      const tops = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0).map((r) => Math.round(r.top));
      return new Set(tops).size > 1 ? [node.textContent?.trim() ?? ''] : [];
    }),
  );
  expect(wrapped).toEqual([]);
}

test('Issue 1637 AC-1: 子导航五态双主题特异度、延迟加载禁用态与非子导航零波及', async ({ page, context }) => {
  const desktop = { width: 1280, height: 800 };
  const tokenNames = ['--color-surface', '--color-accent', '--color-accent-border', '--color-surface-2', '--color-muted', '--color-link-soft'] as const;

  for (const theme of ['light', 'dark'] as const) {
    for (const route of ['/production'] as const) {
      await openAt(page, route, desktop, theme);
      const tokens = await resolveTokenColors(page, tokenNames);
      const nav = page.locator('nav.team-sections').first();
      const active = nav.locator('a[aria-current="page"]');
      const inactive = nav.locator('a:not([aria-current="page"])').first();
      await expect(active).toHaveCount(1);
      await expect(inactive).toBeVisible();

      const activeBase = await active.evaluate((el) => {
        const s = getComputedStyle(el);
        return { bg: s.backgroundColor, color: s.color, border: s.borderTopColor, weight: s.fontWeight };
      });
      expect(activeBase.bg, `${route} ${theme} active bg`).toBe(tokens['--color-surface']);
      expect(activeBase.color, `${route} ${theme} active color`).toBe(tokens['--color-accent']);
      expect(activeBase.border, `${route} ${theme} active border`).toBe(tokens['--color-accent-border']);
      expect(activeBase.weight, `${route} ${theme} active weight`).toBe('700');

      await active.hover();
      const activeHover = await active.evaluate((el) => {
        const s = getComputedStyle(el);
        return { bg: s.backgroundColor, color: s.color, border: s.borderTopColor, weight: s.fontWeight };
      });
      expect(activeHover.bg, `${route} ${theme} active hover bg`).toBe(tokens['--color-surface']);
      expect(activeHover.color, `${route} ${theme} active hover color`).toBe(tokens['--color-accent']);
      expect(activeHover.border, `${route} ${theme} active hover border`).toBe(tokens['--color-accent-border']);
      expect(activeHover.weight, `${route} ${theme} active hover weight`).toBe('700');

      await inactive.hover();
      const inactiveHoverBg = await inactive.evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(inactiveHoverBg, `${route} ${theme} inactive hover bg`).toBe(tokens['--color-surface-2']);
      expect(inactiveHoverBg).not.toBe(tokens['--color-link-soft']);
    }
  }

  // 延迟加载态 [aria-disabled="true"] 呈中性禁用底色且悬停不变蓝（新建独立页面确保 trees-*.js 未命中模块缓存）
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let intercepted = false;
  let routeDone!: () => void;
  const routeSettled = new Promise<void>((resolve) => {
    routeDone = resolve;
  });
  const slowPage = await context.newPage();
  await slowPage.route('**/assets/trees-*.js', async (route) => {
    intercepted = true;
    await gate;
    await route.continue().catch(() => {});
    routeDone();
  });
  try {
    await slowPage.setViewportSize(desktop);
    await slowPage.goto('./#/production');
    const disabledItem = slowPage.locator('nav.team-sections .community-tool-entry[aria-disabled="true"]').first();
    await expect(disabledItem).toBeVisible();
    const tokens = await resolveTokenColors(slowPage, tokenNames);
    const disStyle = await disabledItem.evaluate((el) => {
      const s = getComputedStyle(el);
      return { bg: s.backgroundColor, color: s.color, cursor: s.cursor };
    });
    expect(disStyle.bg).toBe(tokens['--color-surface-2']);
    expect(disStyle.color).toBe(tokens['--color-muted']);
    expect(disStyle.cursor).toBe('not-allowed');
    await disabledItem.hover();
    expect(await disabledItem.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(tokens['--color-surface-2']);
  } finally {
    release();
    if (intercepted) await routeSettled;
    await slowPage.unroute('**/assets/trees-*.js').catch(() => {});
    await slowPage.close();
  }

  // 非子导航 .community-tool-entry 悬停保留 --color-link-soft
  await openAt(page, '/building/104', desktop, 'light');
  const chip = page.locator('main a.community-tool-entry:not(.team-sections *)').first();
  await expect(chip).toBeVisible();
  const lightTokens = await resolveTokenColors(page, tokenNames);
  await chip.hover();
  expect(await chip.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(lightTokens['--color-link-soft']);
});

test('Issue 1637 AC-2: 资料页与生产页面包屑、统一 subnav、顶栏与抽屉高亮及 7 路由桌面高度收口', async ({ page }) => {
  const desktop = { width: 1280, height: 800 };
  const routes = [
    { path: '/construction', crumbs: '首页 多人施工', teamSelfLink: false, topbarToolsOn: true },
    { path: '/production', crumbs: '首页 生产与费用', teamSelfLink: false, topbarToolsOn: true },
    { path: '/production?mode=train-total', crumbs: '首页 训练总价', teamSelfLink: false, topbarToolsOn: true },
    { path: '/production?mode=train-compare&v=1&unit=38&age=3&n=10', crumbs: '首页 生产与费用 跨文明训练对照', teamSelfLink: false, topbarToolsOn: true },
    { path: '/production?mode=army-cost', crumbs: '首页 生产与费用 阵容新增费用', teamSelfLink: false, topbarToolsOn: true },
  ] as const;

  for (const item of routes) {
    await openAt(page, item.path, desktop, 'light');
    const navCrumbs = page.locator('header.tool-head nav.crumbs');
    await expect(navCrumbs, item.path).toBeVisible();
    const crumbText = (await navCrumbs.innerText()).replace(/\s+/g, ' ').trim();
    expect(crumbText, item.path).toBe(item.crumbs);

    const metrics = await page.locator('header.tool-head').evaluate((header) => {
      const crumbs = header.querySelector('nav.crumbs')!.getBoundingClientRect();
      const h1 = header.querySelector('h1')!.getBoundingClientRect();
      const subnav = header.querySelector('nav.team-sections')?.getBoundingClientRect();
      return { crumbsHeight: crumbs.height, h1Bottom: h1.bottom, subnavTop: subnav?.top };
    });
    expect(metrics.crumbsHeight, `${item.path} desktop crumbs height`).toBeLessThan(36);
    if (item.path.startsWith('/production')) expect(metrics.h1Bottom, `${item.path} h1 above subnav`).toBeLessThanOrEqual(metrics.subnavTop! + 1);
    else expect(metrics.subnavTop, `${item.path} no team sections`).toBeUndefined();

    if (item.topbarToolsOn) {
      await expect(page.locator('header.topbar button[aria-controls="tools-menu"]')).toHaveClass(/\bon\b/);
    }
  }

  // 手机 360×760：资料页无团队页签且抽屉自动展开资料与对比；army-cost 子导航自然流 flex
  await openAt(page, '/bonuses', { width: 360, height: 760 }, 'light');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.locator('nav.team-sections')).toHaveCount(0);

  await page.locator('header.topbar button[aria-controls="main-navigation"]').click();
  const compareDetails = page.locator('#main-navigation details.tools-group', { has: page.locator('#tools-reference') });
  await expect(compareDetails).toHaveAttribute('open', '');

  await openAt(page, '/production?mode=army-cost', { width: 360, height: 760 }, 'light');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await page.locator('nav.team-sections').evaluate((el) => getComputedStyle(el).display)).toBe('flex');
});

test('Issue 1637 AC-3: 训练总价与阵容新增费用空态去重、一键填入示例实算与删空不复活', async ({ page }) => {
  const desktop = { width: 1280, height: 800 };

  // 1. 训练总价
  await openAt(page, '/production?mode=train-total', desktop, 'light');
  await expect(page.locator('.train-total-scope')).toHaveCount(0);
  await expect(page.locator('.train-total-empty')).toHaveCount(1);
  await expect(page.getByTestId('train-total-empty')).toHaveText('添加兵种并填写训练数量后查看合计。');
  await expect(page.locator('.train-total-empty-scope')).toHaveText('合计只含训练费用，不含研究与升级费用。');

  const ttExample = page.getByTestId('train-total-example');
  await expect(ttExample).toBeVisible();
  await assertNowrap(ttExample.locator('.num.nw'));
  await ttExample.click();

  await expect(ttExample).toHaveCount(0);
  await expect(page.getByTestId('train-total-row')).toHaveCount(2);
  await expect(page.getByTestId('train-total-resource-Food')).toContainText('950');
  await expect(page.getByTestId('train-total-resource-Wood')).toContainText('250');
  await expect(page.getByTestId('train-total-resource-Gold')).toContainText('750');
  await expect(page.getByTestId('train-total-resource-Stone')).toContainText('0');

  // 删空 2 行后回到空态且不自动复活，示例按钮重现
  await page.getByRole('button', { name: '删除兵种 2', exact: true }).click();
  await page.getByRole('button', { name: '删除兵种 1', exact: true }).click();
  await expect(page.getByTestId('train-total-row')).toHaveCount(0);
  await expect(page.getByTestId('train-total-empty')).toBeVisible();
  await expect(ttExample).toBeVisible();
  expect(new URLSearchParams(new URL(page.url()).hash.split('?')[1]).has('units')).toBe(false);

  // 2. 阵容新增费用
  await openAt(page, '/production?mode=army-cost', desktop, 'light');
  const acExample = page.getByTestId('army-cost-example');
  await expect(acExample).toBeVisible();
  await assertNowrap(acExample.locator('.num.nw'));
  await acExample.click();

  await expect(acExample).toHaveCount(0);
  const results = page.locator('.army-results');
  const primary = results.locator('.army-primary');
  await expect(primary).toContainText('2,200');
  await expect(primary).toContainText('1,800');
  await expect(results).toContainText('600');
  await expect(results).toContainText('750');
  await expect(results).toContainText('1,600');
  await expect(results).toContainText('1,050');
  await expect(results).toContainText('重装骑士');
  await expect(results).toContainText('游侠');

  // 删空后回到空态且不复活，示例按钮重现
  await page.getByRole('button', { name: '删除兵种 1', exact: true }).click();
  await expect(page.locator('.army-unit-row')).toHaveCount(0);
  await expect(acExample).toBeVisible();
});

test('Issue 1637 AC-4/AC-5: 跨文明训练对照 250ms 防抖、IME、Flush 竞态、同 URL 重置与非法防呆', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const desktop = { width: 1280, height: 800 };
  const route = '/production?mode=train-compare&v=1&unit=38&age=3&n=10&civs=Franks,Huns';

  await openAt(page, route, desktop, 'light');
  await expect(page.getByRole('button', { name: '应用数量', exact: true })).toHaveCount(0);

  const input = page.getByRole('textbox', { name: '目标数量', exact: true });
  const unitSelect = page.locator('#train-compare-unit');
  const copyBtn = page.getByRole('button', { name: '复制对照链接', exact: true });

  // 1. 键入合法整数：等待期不清空旧表、不禁用控件，约 250ms 自动更新且不增长历史栈
  const historyBefore = await page.evaluate(() => window.history.length);
  await input.fill('25');
  await expect(page.getByTestId('train-compare-row')).toHaveCount(2);
  await expect(unitSelect).toBeEnabled();
  await expect(copyBtn).toBeEnabled();
  await expect(page).toHaveURL(/n=25/);
  await expect(page.locator('.train-compare-table caption')).toContainText('25 个');
  expect(await page.evaluate(() => window.history.length)).toBe(historyBefore);

  // 2. 防抖窗内立刻点复制：先 flush 合法草稿且无 useShareLink stale 吞提示竞态
  await input.fill('30');
  await copyBtn.click();
  await expect(page).toHaveURL(/n=30/);
  await expect(page.locator('.calc-dock-note')).toContainText('对照链接已复制');
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain('n=30');

  // 3. 防抖窗内立刻切换单位：合并刚输入的 n=40 与新 unit=283
  await input.fill('40');
  await pickUnitOption(page, unitSelect, '283');
  await expect(page).toHaveURL(/unit=283/);
  await expect(page).toHaveURL(/n=40/);

  // 4. IME 合成期不提前提交，compositionend 后正常防抖提交
  await openAt(page, route, desktop, 'light');
  await input.focus();
  await input.evaluate((el) => {
    el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }));
  });
  await input.fill('50');
  await page.waitForTimeout(350);
  expect(new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('n')).toBe('10');
  await input.evaluate((el) => {
    el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '50' }));
  });
  await expect(page).toHaveURL(/n=50/);

  // 5. 全量非法草稿遍历：清表、禁控件、条件 ARIA、唯一 alert、Enter/blur 留页内不跳错误页
  for (const bad of ['', '0', '-3', '05', '1.5', '1001']) {
    await input.fill(bad);
    await expect(input, bad).toHaveAttribute('aria-invalid', 'true');
    await expect(input, bad).toHaveAttribute('aria-describedby', 'train-compare-target-error');
    await expect(page.getByTestId('train-compare-row'), bad).toHaveCount(0);
    await expect(unitSelect, bad).toBeDisabled();
    await expect(copyBtn, bad).toBeDisabled();
    await expect(page.getByRole('alert'), bad).toHaveCount(1);
    await input.press('Enter');
    await input.blur();
    await expect(page.getByRole('textbox', { name: '原始对照参数', exact: true }), bad).toHaveCount(0);
    expect(new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('n'), bad).toBe('50');
  }

  // 6. 默认入口同 URL 态非法草稿点击重置，立即恢复 n=10 与有效对照表
  await openAt(page, '/production?mode=train-compare&v=1&unit=38&age=3&n=10', desktop, 'light');
  await input.fill('0');
  await expect(page.getByRole('alert')).toHaveCount(1);
  await page.getByRole('button', { name: '重置', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(input).toHaveValue('10');
  expect(await page.getByTestId('train-compare-row').count()).toBeGreaterThan(0);
});

test('Issue 1637 AC-6/AC-7: ArmyCost CalcDock 断点/编辑态/分享去重及双主题 Axe 零违规', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);

  await openAt(page, '/production?mode=army-cost', { width: 1280, height: 800 }, 'light');
  await page.getByTestId('army-cost-example').click();
  await expect(page.locator('.army-primary')).toContainText('2,200');

  const jumpBtn = page.getByRole('button', { name: '看结果', exact: true });
  const copyBtn = page.getByRole('button', { name: '复制方案链接', exact: true });

  // >=1024px 隐藏看结果且复制按钮高 36px
  for (const width of [1280, 1024]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(jumpBtn, `w=${width}`).toBeHidden();
    const box = (await copyBtn.boundingBox())!;
    expect(box.height, `w=${width}`).toBeGreaterThanOrEqual(36);
    expect(box.height, `w=${width}`).toBeLessThan(40);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `w=${width}`).toBe(true);
  }

  const isBelowVisible = (loc: ReturnType<Page['locator']>) =>
    loc.evaluate((el) => {
      const bar = document.querySelector<HTMLElement>('header.tool-head .tool-head-actions');
      const bottom = bar && getComputedStyle(bar).position === 'fixed' ? Math.min(innerHeight, bar.getBoundingClientRect().top) : innerHeight;
      return el.getBoundingClientRect().top >= bottom;
    });

  // <=1023px 只在结果仍低于可用视口底边（含吸底栏顶边）时显示看结果。
  for (const [width, height] of [
    [1023, 800],
    [900, 800],
    [700, 800],
    [390, 844],
    [360, 760],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    if (await isBelowVisible(page.locator('#army-result-title'))) await expect(jumpBtn, `w=${width}`).toBeVisible();
    else await expect(jumpBtn, `w=${width}`).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `w=${width}`).toBe(true);
  }

  // 360×760 吸底双钮单行不折行，点击看结果聚焦安全区
  const dockBoxes = await Promise.all([jumpBtn.boundingBox(), copyBtn.boundingBox()]);
  expect(Math.abs(dockBoxes[0]!.y - dockBoxes[1]!.y)).toBeLessThanOrEqual(2);
  expect(dockBoxes[0]!.height).toBeGreaterThanOrEqual(44);
  expect(dockBoxes[1]!.height).toBeGreaterThanOrEqual(44);
  await jumpBtn.click();
  const title = page.locator('#army-result-title');
  await expect(title).toBeFocused();
  expect((await title.boundingBox())!.y).toBeGreaterThanOrEqual(61);

  // 编辑研究态隐藏看结果，完成编辑后恢复
  await page.getByRole('button', { name: '编辑研究', exact: true }).click();
  await expect(jumpBtn).toHaveCount(0);
  await page.getByRole('button', { name: '完成编辑', exact: true }).click();
  await expect(title).toBeVisible();
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  if (await isBelowVisible(title)) await expect(jumpBtn).toBeVisible();
  else await expect(jumpBtn).toHaveCount(0);

  // 分享状态仅在 .calc-dock-note 出现一次
  await copyBtn.click();
  await expect(page.locator('.calc-dock-note')).toBeVisible();
  await expect(page.locator('main [role="status"]')).toHaveCount(1);

  // 360/1280 浅/暗双主题 Axe wcag2a/wcag2aa 零违规
  const axeRoutes = [
    '/production?mode=train-total',
    '/production?mode=army-cost',
    '/production?mode=train-compare&v=1&unit=38&age=3&n=10&civs=Franks,Huns',
    '/bonuses',
  ] as const;
  for (const theme of ['light', 'dark'] as const) {
    for (const viewport of [
      { width: 360, height: 760 },
      { width: 1280, height: 800 },
    ]) {
      for (const route of axeRoutes) {
        await openAt(page, route, viewport, theme);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${route} ${viewport.width} ${theme}`).toBe(true);
        const axe = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze();
        expect(axe.violations, `${route} ${viewport.width} ${theme}`).toEqual([]);
      }
    }
  }
});
