import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

async function setTheme(page: Page, theme: 'light' | 'dark') {
  await page.evaluate((value) => {
    localStorage.setItem('aoe2-theme', value);
    document.documentElement.dataset.theme = value;
  }, theme);
}

async function assertResponsiveAndControls(page: Page, label: string) {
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
        '[data-testid="sbx-macro-section"] button, [data-testid="sbx-macro-presets"] button, [data-testid$="-horizon-ctrl"] button, [data-testid$="-horizon-ctrl"] input',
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
  expect(report.hasRoot, `${label} missing #builds`).toBe(true);
  expect(report.overflow, `${label} overflowX`).toBe(false);
  expect(report.wrappedNw, `${label} wrapped .nw`).toEqual([]);
  expect(report.tinyControls, `${label} tiny controls`).toEqual([]);
}

const invertSigned = (s: string) => {
  const t = s.trim();
  if (t === '0' || t === '当刻实时' || t === '持平' || t === '—') return t;
  return t.replace(/^([+-])(?=\d)/, (_, m) => (m === '+' ? '-' : '+'));
};

test('issue 1955 E2E-1 宏观双预设、双交叉卡片、3 视角趋势图、交换 A/B 严格变号、零占位槽位与冷载回放', async ({ browser, page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/sandbox?mode=ab');
  await expect(page.getByTestId('sbx-macro-presets')).toBeVisible();

  // 1. 一键载入「城堡 1TC 骑士 vs 3TC 爆经济（至 25:00）」
  await page.locator('[data-macro-preset="castle-1tc-knights-vs-3tc-boom"]').click();
  await expect(page.getByTestId('sbx-macro-section')).toBeVisible({ timeout: 25_000 });
  const grossStatus = await page.getByTestId('sbx-cross-gross').getAttribute('data-status');
  const netStatus = await page.getByTestId('sbx-cross-net').getAttribute('data-status');
  expect(['crossed', 'always_ahead']).toContain(grossStatus);
  expect(['crossed', 'not_crossed', 'always_ahead']).toContain(netStatus);
  expect(grossStatus === 'crossed' || netStatus === 'crossed').toBe(true);

  // 2. 验证 Rule 4 冻结 DOM 槽位 data-slot="macro-timebar-actions" 已由 issue 1959 挂载送入单位 PK 触发钮（热区 >= 44px）
  const macroSlot = page.locator('[data-slot="macro-timebar-actions"]');
  await expect(macroSlot.getByTestId('sbx-macro-duel-btn')).toBeVisible();
  const slotHeight = await macroSlot.evaluate((el) => (el as HTMLElement).offsetHeight);
  expect(slotHeight).toBeGreaterThanOrEqual(44);

  // 3. 切换 3 视角趋势图并校验右端 X 轴标签未溢出 viewBox="0 0 520 215"
  for (const view of ['vils', 'netEco', 'gathered'] as const) {
    await page.locator(`[data-trend-view="${view}"]`).click();
    await expect(page.locator(`[data-trend-view="${view}"]`)).toHaveAttribute('aria-checked', 'true');
  }
  const svgCheck = await page.locator('.sbx-macro-svg').evaluate((svg) => {
    const vb = svg.getAttribute('viewBox') ?? '';
    const lastAxisText = [...svg.querySelectorAll('text.sbx-axis-x')].at(-1);
    const xAttr = Number(lastAxisText?.getAttribute('x') ?? '0');
    return { vb, xAttr, hasPaths: svg.querySelectorAll('polyline').length === 2 };
  });
  expect(svgCheck.vb).toBe('0 0 520 215');
  expect(svgCheck.hasPaths).toBe(true);
  expect(svgCheck.xAttr).toBeLessThanOrEqual(520 - 20);

  // 4. 观察时刻栏：预设胶囊 16:00 / 20:00 / 25:00 与 MM:SS 输入跳转
  await page.locator('[data-window-sec="960"]').click();
  await expect(page.getByTestId('sbx-macro-ledger-table')).toContainText('16:00');
  const timeInput = page.getByLabel('自定义观察时刻');
  await timeInput.fill('20:00');
  await timeInput.press('Enter');
  await expect(page.getByTestId('sbx-macro-ledger-table')).toContainText('20:00');
  await page.locator('[data-window-sec="1500"]').click();
  await expect(page.getByTestId('sbx-macro-ledger-table')).toContainText('25:00');

  // 5. 交换 A/B：全部数值差值行严格反对称变号，且毛采集交叉时刻保持不变
  const grossBadgeBefore = (await page.getByTestId('sbx-cross-gross').locator('.sbx-cross-badge').textContent())?.trim();
  const diffsBefore = await page.locator('[data-testid="sbx-macro-ledger-table"] tbody tr td:last-child').allTextContents();
  expect(diffsBefore.length).toBeGreaterThanOrEqual(7);

  await page.getByTestId('sbx-swap').click();
  await expect(page.getByTestId('sbx-macro-section')).toBeVisible({ timeout: 25_000 });
  const grossBadgeAfter = (await page.getByTestId('sbx-cross-gross').locator('.sbx-cross-badge').textContent())?.trim();
  expect(grossBadgeAfter).toBe(grossBadgeBefore);
  const diffsAfter = await page.locator('[data-testid="sbx-macro-ledger-table"] tbody tr td:last-child').allTextContents();
  expect(diffsAfter).toHaveLength(diffsBefore.length);
  for (let i = 0; i < diffsBefore.length; i++) {
    expect(diffsAfter[i]!.trim(), `macro row ${i}`).toBe(invertSigned(diffsBefore[i]!));
  }

  // 6. 冷载回放当前含 hz / b_hz 的分享 URL
  const shareUrl = page.url();
  expect(shareUrl).toContain('hz=25');
  const freshCtx = await browser.newContext();
  const freshPage = await freshCtx.newPage();
  await freshPage.setViewportSize({ width: 1280, height: 900 });
  await freshPage.goto(shareUrl);
  await expect(freshPage.getByTestId('sbx-macro-section')).toBeVisible({ timeout: 25_000 });
  const diffsCold = await freshPage.locator('[data-testid="sbx-macro-ledger-table"] tbody tr td:last-child').allTextContents();
  expect(diffsCold.map((s) => s.trim())).toEqual(diffsAfter.map((s) => s.trim()));
  await freshCtx.close();

  // 7. 截断至 16:00（把 B 切至 16:00）：验证双侧截齐披露且绝不伪造窗口外净回本
  await page.locator('[data-testid="sbx-b-horizon-group"] [data-horizon-opt="16"]').click();
  await expect(page.getByTestId('sbx-macro-mismatch')).toBeVisible();
  await expect(page.getByTestId('sbx-cross-net')).toHaveAttribute('data-status', 'not_crossed');
  await expect(page.getByTestId('sbx-cross-net')).toContainText('尚未反超');

  // 8. 切换至第 2 套预设「库曼封建双 TC vs 通用单 TC 斥候（至 20:00）」
  await page.locator('[data-macro-preset="cumans-feudal-2tc-vs-1tc-scouts"]').click();
  await expect(page.getByTestId('sbx-macro-section')).toBeVisible({ timeout: 25_000 });
  await expect(page.getByTestId('sbx-macro-section')).toContainText('20:00');
  await expect(page.getByTestId('sbx-macro-ledger-table')).toContainText('2 TC');
  expect(errors).toEqual([]);
});

test('issue 1955 E2E-2 库曼封建双 TC 旧链恢复、3TC 展开时间线零重复 key 与 result-snapshot-actions 槽位挂载', async ({ page }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  await page.setViewportSize({ width: 1280, height: 900 });

  // 1. 库曼封建 2TC 历史 #/builds 旧链恢复（replace -> #/sandbox，保留 bld=109:1 与 prod=83:109:2）
  await page.goto('./#/builds?mode=custom&v=1&civ=Cumans&age=2&bld=109%3A1&prod=83%3A109%3A2&hz=20');
  await expect(page).toHaveURL(/#\/sandbox\?mode=custom/);
  await expect(page.getByRole('heading', { name: /库曼 · 封建自定义开局/ })).toBeVisible({ timeout: 25_000 });
  await expect(page.getByTestId('cbo-horizon-snap')).toBeVisible();
  await expect(page.getByTestId('cbo-horizon-snap')).toContainText('20:00');
  await expect(page.getByTestId('cbo-horizon-snap')).toContainText('2 TC');

  // 验证 Rule 4 冻结 DOM 槽位 data-slot="result-snapshot-actions" 已由 issue 1959 挂载送入单位 PK 触发钮（热区 >= 44px）
  const resSlot = page.locator('[data-slot="result-snapshot-actions"]');
  await expect(resSlot.getByTestId('cbo-horizon-duel-btn')).toBeVisible();
  const resSlotHeight = await resSlot.evaluate((el) => (el as HTMLElement).offsetHeight);
  expect(resSlotHeight).toBeGreaterThanOrEqual(44);

  // 2. 3TC 自由推演至 25:00 并展开步骤时间线与村民生产分段（含多 TC 同刻完工），零 React duplicate key 报错
  await page.goto('./#/sandbox?mode=custom&v=1&civ=Generic&age=3&bld=109%3A2&tech=14%2C202&prod=83%3A109%3A3&hz=25');
  await expect(page.getByTestId('cbo-horizon-snap')).toBeVisible({ timeout: 25_000 });
  await expect(page.getByTestId('cbo-horizon-snap')).toContainText('3 TC');
  await page.locator('.tl-extra-controls > summary').click();
  await expect(page.locator('.tl-villagers details').first()).toBeVisible();
  await page.locator('.tl-villagers details > summary').first().click();
  await expect(page.locator('.tl-villagers ol li').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('issue 1955 E2E-3 非法观察终点草稿保留、唯一 role="alert"、条件 aria-describedby 与禁用分享恢复', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/sandbox?mode=custom&v=1&civ=Generic&age=3&bld=109%3A2&prod=83%3A109%3A3&hz=25');
  await expect(page.getByTestId('cbo-horizon-snap')).toBeVisible({ timeout: 25_000 });

  // 切到自定义并输入超限 45：草稿保留、单页唯一 role="alert"、条件 aria-describedby、禁用复制分享
  await page.locator('[data-testid="cbo-horizon-ctrl"] [data-horizon-opt="custom"]').click();
  const input = page.locator('#cbo-horizon-input');
  await input.fill('45');
  await expect(input).toHaveValue('45');
  await expect(page.locator('[role="alert"]')).toHaveCount(1);
  await expect(page.locator('[role="alert"]')).toContainText('推演观察终点参数有误');
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await expect(input).toHaveAttribute('aria-describedby', 'cbo-horizon-err');
  await expect(page.locator('.cbo-copy').first()).toBeDisabled();

  // 修正为合法 25：alert 归 0、aria-describedby 移出、复制恢复可用
  await input.fill('25');
  await expect(page.locator('[role="alert"]')).toHaveCount(0);
  expect(await input.getAttribute('aria-invalid')).toBeNull();
  expect(await input.getAttribute('aria-describedby')).toBeNull();
  await expect(page.locator('.cbo-copy').first()).toBeEnabled();
});

test('issue 1955 E2E-4 1280/390/360px 浅深双主题零溢出、首屏 KPI <= 844px、44px 热区、.num.nw 与 Axe WCAG 2A/2AA 0 违规', async ({ page }) => {
  test.setTimeout(150_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  // 1. 科学口径底卡更新核验
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('./#/sandbox');
  const footer = page.getByTestId('sandbox-science-footer');
  await expect(footer).toContainText('两段式纵深');
  await expect(footer).toContainText('三层宏观账本');

  // 2. A/B 25:00 宏观对照页在 1280/390/360px × 浅/深双主题巡检 + Axe WCAG 2A/2AA
  const abCases: readonly (readonly [number, number, 'light' | 'dark'])[] = [
    [1280, 860, 'light'],
    [390, 844, 'light'],
    [390, 844, 'dark'],
    [360, 844, 'light'],
    [360, 844, 'dark'],
  ];
  for (const [width, height, theme] of abCases) {
    await page.setViewportSize({ width, height });
    await page.goto('./#/sandbox?mode=ab&v=1&civ=Franks&age=3&bld=101:2&tech=14,202&prod=83:109:1,38:101:2&hz=25&b_bld=109:2&b_prod=83:109:3&b_hz=25');
    await setTheme(page, theme);
    await expect(page.getByTestId('sbx-macro-section')).toBeVisible({ timeout: 25_000 });
    await assertResponsiveAndControls(page, `ab-macro ${width} ${theme}`);

    if (width <= 390) {
      const kpiBottom = await page.getByTestId('sbx-kpi-grid').evaluate((el) => Math.ceil(el.getBoundingClientRect().bottom));
      expect(kpiBottom, `ab-macro ${width}/${theme} kpiBottom <= 844`).toBeLessThanOrEqual(844);
      await expect(page.getByTestId('sbx-macro-ledger-cards')).toBeVisible();
    }

    const axe = await new AxeBuilder({ page }).include('#builds').withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(axe.violations, `axe ab-macro ${width}/${theme}`).toEqual([]);
  }

  // 3. 自由推演纵深终点快照区（含 <dl> 副注）在 360px 深色下零溢出 + Axe WCAG 2A/2AA（definition-list 零违规）
  await page.setViewportSize({ width: 360, height: 844 });
  await page.goto('./#/sandbox?mode=custom&v=1&civ=Generic&age=3&bld=109%3A2&tech=14%2C202&prod=83%3A109%3A3&hz=25');
  await setTheme(page, 'dark');
  await expect(page.getByTestId('cbo-horizon-snap')).toBeVisible({ timeout: 25_000 });
  await assertResponsiveAndControls(page, 'custom-horizon 360 dark');
  const axeCustom = await new AxeBuilder({ page }).include('#builds').withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(axeCustom.violations, 'axe custom-horizon 360 dark').toEqual([]);
  expect(errors).toEqual([]);
});
