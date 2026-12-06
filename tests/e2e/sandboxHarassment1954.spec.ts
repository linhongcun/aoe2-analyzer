import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { pickCiv } from './helpers/civPicker';

async function setTheme(page: Page, theme: 'light' | 'dark') {
  await page.evaluate((value) => {
    localStorage.setItem('aoe2-theme', value);
    document.documentElement.dataset.theme = value;
  }, theme);
}

async function assertLayoutAndControls(page: Page, label: string) {
  const report = await page.evaluate(() => {
    const overflow = document.documentElement.scrollWidth > window.innerWidth;
    const root = document.querySelector('#builds');
    const wrappedNw: string[] = [];
    const tinyControls: string[] = [];
    if (root) {
      for (const el of root.querySelectorAll('.num.nw, .nw')) {
        const style = getComputedStyle(el);
        const rects = Array.from(el.getClientRects()).filter((r) => r.width > 0 && r.height > 0);
        if (rects.length === 0) continue;
        const rows = new Set(rects.map((r) => Math.round(r.top / 4)));
        if (style.whiteSpace !== 'nowrap' || rows.size > 1) {
          wrappedNw.push(`${(el.textContent ?? '').trim()}(rows=${rows.size})`);
        }
      }
      for (const el of root.querySelectorAll(
        '[data-testid="sandbox-harassment-panel"] button, [data-testid="sandbox-harassment-panel"] input, [data-testid="harass-receipt-strip"] a, [data-testid="harass-receipt-strip"] button',
      )) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (r.height < 43.5 || r.width < 43.5) {
          const text = (el.textContent ?? el.getAttribute('aria-label') ?? '').trim().slice(0, 24);
          tinyControls.push(`${el.tagName}:${text}:${r.width.toFixed(1)}x${r.height.toFixed(1)}`);
        }
      }
    }
    return { overflow, hasRoot: Boolean(root), wrappedNw, tinyControls };
  });
  expect(report.hasRoot, `${label} #builds`).toBe(true);
  expect(report.overflow, `${label} overflowX`).toBe(false);
  expect(report.wrappedNw, `${label} wrapped .nw`).toEqual([]);
  expect(report.tinyControls, `${label} tiny controls`).toEqual([]);
}

test('issue 1954 E2E-1 事件轨预设、4 条 / 1 条转次金硬上限与唯一 role="alert" / 条件 aria-describedby', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/sandbox?bo=fast-castle-boom');
  await expect(page.getByTestId('harass-toggle')).toHaveAttribute('aria-expanded', 'false');
  await page.getByTestId('harass-toggle').click();
  await expect(page.getByTestId('harass-toggle')).toHaveAttribute('aria-expanded', 'true');

  // 1. 套用高频预设并验证 gold_relocate 单条上限禁用
  await page.locator('[data-harass-preset="scout-wood-1030"]').click();
  await page.locator('[data-harass-preset="gold-relocate-camp-1200"]').click();
  await expect(page.getByTestId('harass-count-pill')).toContainText('2 / 4 条');
  await expect(page.getByTestId('harass-add-relocate')).toBeDisabled();
  await expect(page.locator('[data-harass-preset="gold-relocate-tc-1200"]')).toBeDisabled();
  await expect(page.getByTestId('harass-add-raid')).toBeEnabled();

  // 2. 叠满 4 条后全部添加钮禁用，删除 1 条后恢复
  await page.getByTestId('harass-add-raid').click();
  await page.getByTestId('harass-add-raid').click();
  await expect(page.getByTestId('harass-count-pill')).toContainText('4 / 4 条');
  await expect(page.getByTestId('harass-add-raid')).toBeDisabled();
  await expect(page.getByTestId('harass-add-relocate')).toBeDisabled();
  await page.getByTestId('harass-del-3').click();
  await expect(page.getByTestId('harass-count-pill')).toContainText('3 / 4 条');
  await expect(page.getByTestId('harass-add-raid')).toBeEnabled();

  // 3. 输入非法时刻 99:99：草稿保留、全页唯一 role="alert"、条件 aria-describedby、禁用复制与分享
  const atInput = page.getByTestId('harass-at-0');
  await atInput.fill('99:99');
  await expect(atInput).toHaveValue('99:99');
  await expect(page.locator('[role="alert"]')).toHaveCount(1);
  await expect(atInput).toHaveAttribute('aria-invalid', 'true');
  const descId = await atInput.getAttribute('aria-describedby');
  expect(descId).toBeTruthy();
  await expect(page.getByRole('button', { name: '复制链接' }).first()).toBeDisabled();
  await expect(page.locator('[data-t="share-card-btn"]').first()).toHaveAttribute('aria-disabled', 'true');

  // 4. 修正回合法 10:30：alert 归 0、aria-describedby 彻底移出 DOM、复制恢复可用
  await atInput.fill('10:30');
  await expect(page.locator('[role="alert"]')).toHaveCount(0);
  expect(await atInput.getAttribute('aria-invalid')).toBeNull();
  expect(await atInput.getAttribute('aria-describedby')).toBeNull();
  await expect(page.getByRole('button', { name: '复制链接' }).first()).toBeEnabled();
});

test('issue 1954 E2E-2 算例 ① 夹紧/斜纹受扰窗、TimelineSegmentList、竞技场三金与多文明投放建筑', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/sandbox?bo=fast-castle-boom&ev=rs:630:w:4:30');

  await expect(page.getByTestId('harass-receipt-strip')).toBeVisible();
  await expect(page.getByTestId('harass-total-vil-sec')).toContainText('230.4 村民秒');
  await expect(page.locator('.tl-row[data-row="wood"] .tl-harass-win')).toBeVisible();
  await expect(page.getByTestId('tl-legend-harass')).toBeVisible();

  await page.locator('.tl-extra-controls > summary').click();
  await expect(page.locator('.tl-segment-list [data-harass-seg="raid_shelter"]')).toBeVisible();

  // 请求 9 人夹紧至 7 人（403.2 村民秒）
  await page.getByTestId('harass-count-0').fill('9');
  await expect(page.getByTestId('harass-total-vil-sec')).toContainText('403.2 村民秒');
  await expect(page.getByTestId('harass-receipt-item-0')).toContainText('人数夹紧');
  await expect(page.locator('.tl-row[data-row="wood"] .tl-harass-win')).toHaveAttribute('data-clamped', 'true');

  // 竞技场 1v1 墙内次金 / 墙外三金 + 日本/亚美尼亚/马普切同源投放建筑报价
  await page.goto('./#/sandbox?bo=fast-castle-boom&map=arena&ev=gr:720:c');
  await expect(page.getByTestId('harass-site-secondary-0')).toBeVisible();
  await expect(page.getByTestId('harass-site-third-0')).toBeVisible();
  await expect(page.getByTestId('harass-card-0')).toContainText('Arena.rms');
  await page.getByTestId('harass-site-third-0').click();
  await expect(page).toHaveURL(/gr%3A720%3Ac%3A3|gr:720:c:3/);

  await pickCiv(page, '#tlciv', 'Japanese');
  await expect(page.getByTestId('harass-camp-summary-0')).toContainText('采矿场');
  await expect(page.getByTestId('harass-camp-summary-0')).toContainText('50 木');

  await pickCiv(page, '#tlciv', 'Armenians');
  await expect(page.getByTestId('harass-camp-summary-0')).toContainText('骡车');
  await expect(page.getByTestId('harass-camp-summary-0')).toContainText('15 食 60 木');

  await pickCiv(page, '#tlciv', 'Mapuche');
  await expect(page.getByTestId('harass-camp-summary-0')).toContainText('聚落');
  await expect(page.getByTestId('harass-camp-summary-0')).toContainText('125 木');
  await expect(page.getByTestId('harass-camp-summary-0')).toContainText('+5 人口');
});

test('issue 1954 E2E-3 A/B 对照无骚扰基线、交换变号、自由推演策略重算披露、空白会话 URL 复现与坏参容错', async ({ browser, page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1280, height: 900 });

  // 1. 一键对照无骚扰基线
  await page.goto('./#/sandbox?bo=fast-castle-boom&ev=rs:630:w:4:30');
  await page.getByTestId('harass-compare-baseline').click();
  await expect(page).toHaveURL(/mode=ab/);
  await expect(page.getByTestId('sbx-exp-badge')).toHaveAttribute('data-status', 'single');
  await expect(page.getByTestId('sbx-exp-badge')).toContainText('外部骚扰情景');
  await expect(page.getByTestId('sbx-kpi-third')).toContainText('骚扰停工总工时');

  const firstGroup = page.locator('.cbo-cmp-table tbody').first();
  await expect(firstGroup).toContainText('外部骚扰影响（同刻口径）');
  await expect(firstGroup).toContainText('模板无此节点');
  const diffsBefore = await firstGroup.locator('tr:not(.cbo-cmp-grp-row) .cbo-cmp-diff').allTextContents();
  expect(diffsBefore).toHaveLength(12);

  // 2. 点击交换 A/B 后 12 行差值全部严格反号
  await page.getByTestId('sbx-swap').click();
  const diffsAfter = await firstGroup.locator('tr:not(.cbo-cmp-grp-row) .cbo-cmp-diff').allTextContents();
  expect(diffsAfter).toHaveLength(12);
  const invertDiff = (s: string) => {
    const trimmed = s.trim();
    if (trimmed === '—' || trimmed === '持平') return trimmed;
    return trimmed
      .replace(/B 早 /g, '__E__')
      .replace(/B 晚 /g, 'B 早 ')
      .replace(/__E__/g, 'B 晚 ')
      .replace(/B 多 /g, '__M__')
      .replace(/B 少 /g, 'B 多 ')
      .replace(/__M__/g, 'B 少 ')
      .replace(/[+-](?=\d)/g, (m) => (m === '+' ? '-' : '+'));
  };
  for (let i = 0; i < 12; i++) {
    expect(diffsAfter[i]!.trim(), `row ${i}`).toBe(invertDiff(diffsBefore[i]!));
  }

  // 3. 空白 browser.newContext() 打开当前 A/B 链接 100% 复现
  const abUrl = page.url();
  const freshCtx = await browser.newContext();
  const freshPage = await freshCtx.newPage();
  await freshPage.setViewportSize({ width: 1280, height: 900 });
  await freshPage.goto(abUrl);
  await expect(freshPage.getByTestId('sbx-exp-badge')).toHaveAttribute('data-status', 'single');
  await expect(freshPage.locator('.cbo-cmp-table tbody').first()).toContainText('外部骚扰影响（同刻口径）');
  await freshCtx.close();

  // 4. 自由推演同受扰 + B 切换市场卖石 -> 显示 .sbx-strategy-recalc 策略重算披露条
  await page.goto('./#/sandbox?mode=ab&v=1&civ=Generic&ev=gr:720:t&b_mkt=sell-stone:2:0');
  await expect(page.getByTestId('sbx-strategy-recalc')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('sbx-strategy-recalc')).toContainText('应对策略变更并重算流程');
  await expect(page.locator('.cbo-cmp-table')).toContainText('同刻市场净收入');

  // 5. 坏参 ev 单项剔除 + role="status" notice，并验证既有 #/builds 旧链零失效
  await page.goto('./#/sandbox?bo=fast-castle-boom&ev=badtok,rs:630:w:4:30');
  await expect(page.getByTestId('timeline-harass-notice')).toBeVisible();
  await expect(page.getByTestId('harass-total-vil-sec')).toContainText('230.4 村民秒');

  await page.goto('./#/builds?bo=fast-castle-boom');
  await expect(page).toHaveURL(/#\/sandbox\?bo=fast-castle-boom/);
  await expect(page.getByRole('list', { name: '时间线', exact: true })).toBeVisible();
});

test('issue 1954 E2E-4 1280/390/360px 浅深双主题零溢出、首屏 KPI 红线、44px 热区、.num.nw 与 Axe WCAG AA', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  // 科学口径底卡更新核验
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('./#/sandbox');
  const footer = page.getByTestId('sandbox-science-footer');
  await expect(footer).toBeVisible();
  await expect(footer).toContainText('停采躲 TC');
  await expect(footer).toContainText('Arena.rms');
  await expect(footer).toContainText('未建模边界');

  const cases: readonly (readonly [number, number, 'light' | 'dark'])[] = [
    [1280, 860, 'light'],
    [390, 844, 'light'],
    [360, 844, 'dark'],
  ];

  for (const [width, height, theme] of cases) {
    await page.setViewportSize({ width, height });

    // A/B 骚扰对照页：首屏红线 kpiBottom <= 844px + 0 溢出 + Axe
    await page.goto('./#/sandbox?mode=ab&v=1&bo=fast-castle-boom&b_ev=rs:630:w:4:30');
    await setTheme(page, theme);
    await expect(page.getByTestId('sbx-kpi-grid')).toBeVisible();
    await assertLayoutAndControls(page, `ab ${width} ${theme}`);
    if (width <= 390) {
      const kpiBottom = await page.getByTestId('sbx-kpi-target-age').evaluate((el) => el.getBoundingClientRect().bottom);
      expect(kpiBottom, `ab ${width} ${theme} kpiBottom <= 844`).toBeLessThanOrEqual(844);
    }
    if (width === 1280 || width === 360) {
      const axe = await new AxeBuilder({ page }).include('#builds').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(axe.violations, `ab ${width} ${theme} axe`).toEqual([]);
    }

    // 经典时间线展开双事件页：防坑 3 (.tl-legend.has-harass) & 防坑 7 (.sbx-ev-field.is-span2) + Axe
    await page.goto('./#/sandbox?bo=fast-castle-boom&ev=rs:630:w:4:30,gr:720:c');
    await setTheme(page, theme);
    await expect(page.getByTestId('harass-receipt-strip')).toBeVisible();
    await expect(page.locator('.tl-legend.has-harass')).toBeVisible();
    await assertLayoutAndControls(page, `tl ${width} ${theme}`);
    if (width === 1280 || width === 360) {
      const axe = await new AxeBuilder({ page }).include('#builds').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(axe.violations, `tl ${width} ${theme} axe`).toEqual([]);
    }
  }

  expect(errors).toEqual([]);
});
