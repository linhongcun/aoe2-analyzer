import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { pickCiv } from './helpers/civPicker';

const hashOf = (page: Page) => new URL(page.url()).hash;
const hashQuery = (page: Page) => new URLSearchParams(hashOf(page).split('?')[1] ?? '');

async function setTheme(page: Page, theme: 'light' | 'dark') {
  await page.evaluate((value) => {
    localStorage.setItem('aoe2-theme', value);
    document.documentElement.dataset.theme = value;
  }, theme);
}

async function assertResponsiveHealth(page: Page, selector: string, label: string) {
  const report = await page.evaluate((sel) => {
    const overflow = document.documentElement.scrollWidth > window.innerWidth;
    const root = document.querySelector(sel);
    const wrappedNw: string[] = [];
    const tinyControls: string[] = [];
    let nativeCivAgeUnitSelects = 0;
    if (root) {
      for (const el of root.querySelectorAll('.num.nw, .nw')) {
        const style = getComputedStyle(el);
        const rects = Array.from(el.getClientRects()).filter((r) => r.width > 0 && r.height > 0);
        const rows = new Set(rects.map((r) => Math.round(r.top / 4)));
        if (style.whiteSpace !== 'nowrap' || rows.size > 1) {
          wrappedNw.push(`${(el.textContent ?? '').trim()}(rows=${rows.size})`);
        }
      }
      for (const el of root.querySelectorAll(
        '.bo-mode-bar button, [data-testid="sbx-env-fold"], [data-testid="sandbox-ab-workbench"] button, [data-testid="sandbox-ab-workbench"] a',
      )) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (r.height < 43.5 || r.width < 43.5) {
          const text = (el.textContent ?? el.getAttribute('aria-label') ?? '').trim().slice(0, 24);
          tinyControls.push(`${el.tagName}:${text}:${r.width.toFixed(1)}x${r.height.toFixed(1)}`);
        }
      }
      for (const selEl of root.querySelectorAll('select')) {
        if (selEl.querySelector('option[value="Franks"], option[value="38:101"]')) nativeCivAgeUnitSelects += 1;
      }
    }
    return { overflow, hasRoot: Boolean(root), wrappedNw, tinyControls, nativeCivAgeUnitSelects };
  }, selector);

  expect(report.hasRoot, `${label} missing ${selector}`).toBe(true);
  expect(report.overflow, `${label} overflow`).toBe(false);
  expect(report.wrappedNw, `${label} wrapped .nw`).toEqual([]);
  expect(report.tinyControls, `${label} tiny controls`).toEqual([]);
  expect(report.nativeCivAgeUnitSelects, `${label} native civ/age/unit select`).toBe(0);
}

test('issue 1953 AC1 顶栏一级沙盘、抽屉 01 百科与沙盘、首页 Hero CTA 与全局搜索', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  // 1. 桌面 901/1199/1200/1280px 双主题单行 8 项顶栏、唯一 aria-current="page"、工具 12 项去重
  for (const [width, theme] of [
    [901, 'light'],
    [1199, 'dark'],
    [1200, 'light'],
    [1280, 'dark'],
  ] as const) {
    await page.setViewportSize({ width, height: 860 });
    await page.goto('./#/sandbox');
    await setTheme(page, theme);
    await expect(page.locator('#builds h1')).toHaveText('沙盘');
    const navItems = page.locator('nav.mainnav .ngroup > a.nitem, nav.mainnav .tools > button');
    await expect(navItems).toHaveCount(8);
    const tops = await navItems.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    expect(new Set(tops).size, `${width}/${theme} topbar single line`).toBe(1);
    const current = page.locator('nav.mainnav [aria-current="page"]');
    await expect(current).toHaveCount(1);
    await expect(current).toHaveAttribute('href', '#/sandbox');
    const toolsBtn = page.getByRole('button', { name: '工具', exact: true });
    await expect(toolsBtn).not.toHaveClass(/active/);
    await toolsBtn.click();
    await expect(page.locator('#tools-menu a[href]')).toHaveCount(12);
    await expect(page.locator('#tools-menu a[href="#/sandbox"]')).toHaveCount(0);
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${width}/${theme}`).toBe(true);
  }

  // 2. 移动端 390/360px 抽屉：01 百科与沙盘末格整行、0 重复 href、03 全部工具 8 项、0 自动展开
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('./#/sandbox');
    await page.getByRole('button', { name: '菜单', exact: true }).click();
    const nav = page.locator('nav.mainnav');
    await expect(nav).toBeVisible();
    await expect(nav.locator('.nav-group-label').first()).toContainText('01 百科与沙盘');
    await expect(nav.locator('#tools-menu > details[open]')).toHaveCount(0);
    await expect(nav.locator('#tools-menu a[href]')).toHaveCount(8);
    const hrefs = await nav
      .locator('a:not(.drawer-data-link):not(.drawer-repo-link)')
      .evaluateAll((els) => els.map((e) => e.getAttribute('href')));
    expect(hrefs.length, `${width} dedup hrefs`).toBe(new Set(hrefs).size);
    const spanFull = await nav.locator('.ngroup a[data-t="sandbox"]').evaluate((el) => {
      const parent = el.parentElement!.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      return box.width >= parent.width - 8;
    });
    expect(spanFull, `${width} sandbox full-span`).toBe(true);
    await page.keyboard.press('Escape');
  }

  // 3. 首页 Hero CTA + ⌘K 6 项空态置顶沙盘 + 多词检索命中
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('./#/');
  const cta = page.getByRole('link', { name: /进入沙盘推演/ });
  await expect(cta).toHaveAttribute('href', '#/sandbox');
  await page.keyboard.press('Control+k');
  const dialog = page.getByRole('dialog', { name: '全局搜索', exact: true });
  await expect(dialog.getByRole('option')).toHaveCount(6);
  await expect(dialog.getByRole('option').first()).toContainText('沙盘');
  const combo = dialog.getByRole('combobox', { name: '全局搜索' });
  for (const q of ['沙盘', '开局流程', 'A/B 对照', '自由推演', 'shapan', 'sp']) {
    await combo.fill(q);
    await expect(dialog.getByRole('option').filter({ hasText: '沙盘' }).first(), `query=${q}`).toBeVisible();
  }
  await page.keyboard.press('Escape');
  await cta.click();
  await expect(page).toHaveURL(/#\/sandbox$/);
  expect(errors).toEqual([]);
});

test('issue 1953 AC2 复合历史 #/builds replace 重定向无后退死循环 + 历史静态页 /builds/fast-castle-boom/ 还原', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/civs');
  await expect(page.locator('#grid .card').first()).toBeVisible();

  const compound =
    '#/builds?mode=custom&v=1&civ=Saracens&map=arena&tier=max&herd=cow&bld=101%3A2&tech=14%2C202&loom=0&prod=83%3A109%3A1%2C38%3A101%3A2&ft=448%3A101%3A1%3A4&mkt=sell-stone%3A2%3A1&ov=fv%3A23&step=2&x=a%2Bb&x=second';
  await page.goto(`./${compound}`);
  await expect(page).toHaveURL(/#\/sandbox\?mode=custom/);
  await expect(page.getByRole('heading', { name: /萨拉森 · 城堡自定义开局/ })).toBeVisible({ timeout: 20000 });
  const q = hashQuery(page);
  expect(q.get('civ')).toBe('Saracens');
  expect(q.get('map')).toBe('arena');
  expect(q.get('tier')).toBe('max');
  expect(q.get('herd')).toBe('cow');
  expect(q.get('mkt')).toBe('sell-stone:2:1');
  expect(q.getAll('x')).toEqual(['a+b', 'second']);

  // 单次浏览器后退必须直达 /civs，绝不掉进 /builds 回环
  await page.goBack();
  await expect(page).toHaveURL(/#\/civs$/);

  // 历史静态兼容页 /builds/fast-castle-boom/ 还原法兰克第 5 步与模拟参数
  await page.goto('builds/fast-castle-boom/?civ=Franks&step=5&dist=7&house=0&var=cons');
  await expect(page).toHaveURL(/#\/sandbox\?/);
  await expect(page.getByRole('list', { name: '时间线', exact: true })).toBeVisible();
  const q2 = hashQuery(page);
  expect(q2.get('bo')).toBe('fast-castle-boom');
  expect(q2.get('civ')).toBe('Franks');
  expect(q2.get('step')).toBe('5');
  expect(q2.get('dist')).toBe('7');
  expect(q2.get('house')).toBe('0');
  expect(q2.get('var')).toBe('cons');
  await expect(page.locator('[data-t="sum-civ"]')).toHaveText('按法兰克计');

  // 底部模型透明卡可见且全页零“敬请期待”占位
  await page.goto('./#/sandbox');
  await expect(page.getByTestId('sandbox-science-footer')).toBeVisible();
  await expect(page.locator('#builds')).not.toContainText('敬请期待');
});

test('issue 1953 AC3 经典 23+2 对比、自由推演锁定 A/B、经济科技、竞技场羊牛、市场与点时代民数', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1280, height: 900 });

  // 1. 经典 23+2 法兰克 -> 切 B 文明为孟加拉（B 早 0:16）-> 调走距 -> 转为自由推演基线
  await page.goto('./#/sandbox?mode=ab&bo=fast-castle-boom&civ=Franks');
  await expect(page.getByTestId('sbx-exp-badge')).toHaveAttribute('data-status', 'identical');
  await pickCiv(page, '#sbx-b-civ', 'Bengalis');
  await expect(page.getByTestId('sbx-exp-badge')).toHaveAttribute('data-status', 'single');
  await expect(page.getByTestId('sbx-kpi-target-delta')).toContainText('B 早 0:16');

  await page.getByRole('group', { name: '对照组 B 走路距离' }).getByRole('button', { name: '远 7 格' }).click();
  await expect(page.getByTestId('sbx-exp-badge')).toHaveAttribute('data-status', 'multi');
  await page.getByTestId('sbx-convert-custom').click();
  await expect(page.getByTestId('sbx-basis-a')).toContainText('自由推演 · 引擎求解');
  await expect(page.getByTestId('sbx-conversion-caveats')).toBeVisible();

  // 2. 自由推演孟加拉拍堡战车 -> 0 收藏一键锁定为基线 A 做 A/B 对照 -> 关织布机（B 晚 1:06）
  await page.goto('./#/sandbox?mode=custom&v=1&civ=Bengalis&bld=82:1&prod=83:109:1,1759:82:1');
  await expect(page.getByRole('heading', { name: /孟加拉 · 城堡自定义开局/ })).toBeVisible({ timeout: 20000 });
  await page.getByTestId('cbo-lock-ab').click();
  await expect(page).toHaveURL(/mode=ab/);
  await expect(page.getByTestId('sbx-exp-badge')).toHaveAttribute('data-status', 'identical');

  // 关织布机 -> 单变量实验，实算 B 晚 1:06（注：不同织布机或到达差以实算非持平为准，同时核对具体文案）
  await page.getByRole('group', { name: '对照组 B 织布机时机' }).getByRole('button', { name: '不开', exact: true }).click();
  await expect(page.getByTestId('sbx-exp-badge')).toHaveAttribute('data-status', 'single');
  await expect(page.getByTestId('sbx-kpi-target-delta')).toContainText('B 晚 1:06');

  // 3. 经济科技（双刃斧 / 马轭）
  await page.getByTestId('sbx-reset-b').click();
  await expect(page.getByTestId('sbx-exp-badge')).toHaveAttribute('data-status', 'identical');
  await page.getByRole('group', { name: '对照组 B 过程经济科技' }).getByRole('button', { name: /双刃斧/ }).click();
  await expect(page.getByTestId('sbx-diff-box')).toContainText('经济科技');
  await page.getByRole('group', { name: '对照组 B 过程经济科技' }).getByRole('button', { name: /马轭/ }).click();
  await expect(page.getByTestId('sbx-exp-badge')).toHaveAttribute('data-status', 'single');

  // 4. 竞技场 8 羊 -> 7 牛（B 早 0:59 + 墙内安全矿上限核对组）
  await page.goto('./#/sandbox?mode=ab&v=1&civ=Bengalis&map=arena&bld=82:1&prod=83:109:1,1759:82:1');
  await expect(page.getByTestId('sbx-exp-badge')).toHaveAttribute('data-status', 'identical');
  await page.getByRole('group', { name: '对照组 B 起始牲畜' }).getByRole('button', { name: '7 牛', exact: true }).click();
  await expect(page.getByTestId('sbx-exp-badge')).toHaveAttribute('data-status', 'single');
  await expect(page.getByTestId('sbx-kpi-target-delta')).toContainText('B 早 0:59');
  await expect(page.locator('.cbo-cmp-table')).toContainText('墙内安全矿上限核对');

  // 5. 市场策略与点封建村民数步进器
  await page.getByTestId('sbx-reset-b').click();
  await page.getByRole('group', { name: '对照组 B 市场策略' }).getByRole('button', { name: '买石拍堡', exact: true }).click();
  await expect(page.getByTestId('sbx-diff-box')).toContainText('市场策略');
  await page.getByRole('button', { name: '增加点封建村民数' }).click();
  await expect(page.getByTestId('sbx-exp-badge')).toHaveAttribute('data-status', 'multi');
  await expect(page.getByTestId('sbx-diff-box')).toContainText('点封建村民');
});

test('issue 1953 AC4 多变量纠偏、文明连带目标变化披露、空白上下文链接回放与三项边界防护', async ({ browser, page, context }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);

  // 1. 孟加拉战车 -> 切 B 文明为法兰克（连带移除战车，提示非严格同目标）+ 多变量「仅保留本次改动 / 提升为 A / 重置 B」
  await page.goto('./#/sandbox?mode=ab&v=1&civ=Bengalis&bld=82:1&prod=83:109:1,1759:82:1');
  await pickCiv(page, '#sbx-b-civ', 'Franks');
  await expect(page.getByTestId('sbx-cascade')).toBeVisible();
  await expect(page.getByTestId('sbx-target-changed-pill')).toContainText('含文明连带目标变化');

  // 再改推鹿为 3 鹿触发多变量 -> 点「仅保留本次改动」应重置文明回孟加拉、仅留推鹿 3 鹿
  await page.getByRole('group', { name: '对照组 B 推鹿数量' }).getByRole('button', { name: '3 鹿', exact: true }).click();
  await expect(page.getByTestId('sbx-exp-badge')).toHaveAttribute('data-status', 'multi');
  await page.getByTestId('sbx-keep-only-last').click();
  await expect(page.getByTestId('sbx-exp-badge')).toHaveAttribute('data-status', 'single');
  await expect(page.getByTestId('sbx-diff-box')).toContainText('推鹿');
  await expect(page.getByTestId('sbx-diff-box')).not.toContainText('法兰克');

  // 复制 A/B 实验链接并在全新空白 browser.newContext() 精确还原
  await page.getByTestId('sbx-copy-ab').click();
  await expect(page.getByTestId('sbx-share-status')).toContainText('已复制整组 A/B 实验链接');
  const copiedAbUrl = await page.evaluate(() => navigator.clipboard.readText());
  expect(copiedAbUrl).toContain('#/sandbox?mode=ab');

  const freshCtx = await browser.newContext();
  const freshPage = await freshCtx.newPage();
  await freshPage.setViewportSize({ width: 1280, height: 900 });
  await freshPage.goto(copiedAbUrl);
  await expect(freshPage.getByTestId('sbx-exp-badge')).toHaveAttribute('data-status', 'single');
  await expect(freshPage.getByTestId('sbx-diff-box')).toContainText('3 鹿');
  await freshCtx.close();

  // 将 B 提升为新基线 A -> 状态回到 identical 且 A 摘要含 3 鹿
  await page.getByTestId('sbx-promote-b').click();
  await expect(page.getByTestId('sbx-exp-badge')).toHaveAttribute('data-status', 'identical');
  await expect(page.getByTestId('sbx-side-a')).toContainText('3 鹿');

  // 2. 边界 1：hybrid-fish-18 禁用转自由推演基线
  await page.goto('./#/sandbox?mode=ab&bo=hybrid-fish-18&civ=Generic');
  await expect(page.getByTestId('sbx-convert-custom-disabled')).toBeDisabled();
  await expect(page.getByTestId('sbx-water-convert-note')).toContainText('仅支持陆图经济');

  // 3. 边界 2：竞技场 + hybrid-fish-18 水体冲突阻断卡与双纠偏
  await page.goto('./#/sandbox?mode=ab&bo=hybrid-fish-18&map=arena');
  const conflict = page.getByTestId('build-map-conflict-card');
  await expect(conflict).toBeVisible();
  await conflict.getByRole('button', { name: '切回通用标准陆图并载入' }).click();
  await expect(page.getByTestId('sbx-hero')).toBeVisible();

  await page.goto('./#/sandbox?mode=ab&bo=hybrid-fish-18&map=arena');
  await page.getByTestId('build-map-conflict-card').getByRole('button', { name: '改用竞技场速城暴经济场景' }).click();
  await expect(page.getByTestId('sbx-hero')).toBeVisible();
  await expect(page.getByTestId('sbx-side-a')).toContainText('速升城堡');

  // 4. 边界 3：玛雅 + 速城骑士缺失核心兵种警示
  await page.goto('./#/sandbox?mode=ab&bo=fast-castle-knights&civ=Mayans');
  await expect(page.getByTestId('sbx-missing-unit-warn')).toContainText('玛雅缺少核心兵种');
  await expect(page.getByTestId('sbx-missing-unit-warn')).toContainText('骑士');
});

test('issue 1953 AC5 五宽双主题零溢出、390/360 首屏四要素、44px 热区、.num.nw 与 WCAG AA', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  const matrix: readonly (readonly [number, number, 'light' | 'dark'])[] = [
    [1280, 860, 'light'],
    [960, 860, 'dark'],
    [768, 860, 'light'],
    [390, 844, 'dark'],
    [360, 844, 'light'],
  ];

  for (const [width, height, theme] of matrix) {
    await page.setViewportSize({ width, height });
    await page.goto('./#/sandbox?mode=ab&bo=fast-castle-boom&civ=Franks&b_civ=Bengalis');
    await setTheme(page, theme);
    await expect(page.getByTestId('sbx-kpi-grid')).toBeVisible();
    await expect(page.getByTestId('sbx-env-fold')).toBeVisible();

    const label = `${width}x${height} ${theme}`;
    await assertResponsiveHealth(page, '#builds', label);

    // 390/360px 移动端冷载首屏（844px 高）零滚动同屏看清四要素：模式栏 + 折叠条 + 差分 + KPI 结论卡
    if (width <= 390) {
      const kpiBottom = await page.getByTestId('sbx-kpi-target-age').evaluate((el) => el.getBoundingClientRect().bottom);
      expect(kpiBottom, `${label} primary KPI bottom <= 844`).toBeLessThanOrEqual(844);
      // 验证步骤 01 折叠条修改本地默认环境，绝不篡改当前锁定的 A/B URL
      const urlBefore = page.url();
      await page.getByTestId('sbx-env-fold-btn').click();
      await expect(page.locator('#sbx-env-fold-panel')).toBeVisible();
      await page.getByTestId('sbx-env-fold-btn').click();
      await expect(page.locator('#sbx-env-fold-panel')).toHaveCount(0);
      expect(page.url()).toBe(urlBefore);
    }

    if (width === 1280 || width === 360) {
      const axe = await new AxeBuilder({ page }).include('#builds').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(axe.violations, `${label} axe`).toEqual([]);
    }
  }
  expect(errors).toEqual([]);
});
