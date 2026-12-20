/**
 * Production sibling modes journey: Train Total (Issue 978 / 2172), Cross-Civ Train Compare (Issue 459),
 * Army Cost ledger & continuous-supply roundtrip (Issue 1195 / 1402 / 2317), and cross-mode navigation.
 */
import AxeBuilder from '@axe-core/playwright';
import {
  applyTheme,
  expect,
  expectAxeClean,
  expectHashParam,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  expectResponsiveClean,
  expectUnitOptionValue,
  nextFrames,
  openRoute,
  pickUnitOption,
  test,
  type Page,
} from './helpers/journey';
import {
  armyCostHash,
  expectProdHeadDescSingleLine,
  expectQtyStepperGeometry,
  PROD_AXE_TAGS,
  verifyProdModeNavInteractions,
} from './helpers/production';

test('train-total CRUD, stepper geometry, partial subtotal, bad link & share roundtrip', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openRoute(page, '/production?mode=train-total', '[data-testid="train-total-empty"]', {
    viewport: { width: 1280, height: 844 },
  });
  await expect(page.getByRole('heading', { level: 1, name: '训练总价' })).toBeVisible();
  await expect(page.locator('#train-total-age')).toHaveAttribute('data-value', '4');

  await page.getByRole('button', { name: '添加兵种', exact: true }).click();
  await expect(page.getByTestId('train-total-row')).toHaveCount(1);
  const qtyInput = page.getByLabel('兵种 1 训练数量');
  const qtyId = await qtyInput.getAttribute('id');
  if (qtyId) await expectQtyStepperGeometry(page, `#${qtyId}`, 'train-total-qty@1280');

  const food = page.getByTestId('train-total-resource-Food');
  const once = (await food.innerText()).replace(/\s/g, '');
  await qtyInput.fill('2');
  await expect.poll(async () => (await food.innerText()).replace(/\s/g, '')).not.toBe(once);

  await page.getByRole('button', { name: '复制方案链接', exact: true }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(decodeURIComponent(copied)).toContain(':2');

  // Partial subtotal on mixed invalid rows & bad-link recovery
  await openRoute(page, '/production?mode=train-total&civ=Franks&age=4&units=83:2,83:abc', '[data-testid="train-total-result"]');
  await expect(page.getByTestId('train-total-result')).toContainText('已计入 1 / 2 行');

  await openRoute(page, '/production?mode=train-total&mode=train-total', '[data-testid="train-total-error"]');
  await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeDisabled();
  await page.getByRole('link', { name: '回到训练总价入口', exact: true }).click();
  await expect(page.getByTestId('train-total-empty')).toBeVisible();
});

test('cross-civ train-compare deep-link, unit switch unavailable markers & unknown mode guard', async ({ page }) => {
  await openRoute(page, '/production?mode=train-compare&v=1&unit=38&age=3&n=10&civs=Franks,Huns', '[data-testid="train-compare-row"]', {
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.getByRole('heading', { level: 1, name: '跨文明训练对照', exact: true })).toBeVisible();
  await expectUnitOptionValue(page.locator('#train-compare-unit'), '38');
  await expect(page.getByTestId('train-compare-row')).toHaveCount(2);

  await openRoute(page, '/production?mode=train-compare&v=1&unit=38&age=3&n=10', '[data-testid="train-compare-row"]');
  await pickUnitOption(page, '#train-compare-unit', '283');
  await expect(page.locator('[data-testid="train-compare-row"][data-civ="Burgundians"]')).toBeVisible();
  await expect(page.locator('[data-testid="train-compare-unavailable"][data-civ="Franks"]')).toBeVisible();

  await openRoute(page, '/production?mode=train-compare&v=1&unit=38&age=3&n=10&civs=', 'main');
  await expect(page.locator('main')).toContainText('选择文明后对照');
  await expect(page.getByTestId('train-compare-row')).toHaveCount(0);

  await openRoute(page, '/production?mode=unknown&v=1&unit=38&age=3&n=10&civs=Franks', '[role="alert"]');
  await expect(page.getByTestId('production-total')).toHaveCount(0);
});

test('army-cost decimal discounts, Goths supply projection & 4-mode navigation hygiene', async ({ page }) => {
  // Decimal discount note & Italian Ballistics ledger at 360px
  await openRoute(page, armyCostHash({ civ: 'Bulgarians', rows: [{ unit: 1227, qty: '10' }], targets: ['t:75'] }), '[data-t="army-decimal-note"]', {
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.locator('[data-t="army-decimal-note"]')).toContainText('有 1 项研究的折后价含小数');

  await openRoute(
    page,
    armyCostHash({
      civ: 'Italians',
      rows: [
        { unit: 868, qty: '10' },
        { unit: 691, qty: '3' },
      ],
      targets: ['t:93'],
    }),
    '.army-primary',
    { viewport: { width: 360, height: 800 } },
  );
  await expect(page.locator('.army-primary')).toContainText('1,548.75');
  await expectNoHorizontalOverflow(page);

  // Goths army-cost -> continuous supply handoff & back-to-ledger link
  const gothsLedger = armyCostHash({
    civ: 'Goths',
    rows: [
      { unit: 761, qty: '1' },
      { unit: 359, qty: '1' },
      { unit: 36, qty: '1' },
    ],
  });
  await openRoute(page, gothsLedger, '[data-testid="army-cost-page"]', { viewport: { width: 1280, height: 900 } });
  await page.getByRole('link', { name: '用这些兵种规划持续生产' }).click();
  await expect(page.getByTestId('army-supply-page')).toBeVisible();

  // Switch across all 4 production modes cleanly
  await openRoute(page, '/production?mode=army-cost', '[data-testid="army-cost-page"]');
  await expectResponsiveClean(page, { scope: 'main .pane', widths: [360, 390, 1280], themes: ['light', 'dark'], label: 'army-cost' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectAxeClean(page, { include: 'main .pane', tags: PROD_AXE_TAGS, label: 'army-cost axe' });
});

test('army-cost lazy trees chunk failure preserves inputs and recovers on retry', async ({ page }) => {
  let attempts = 0;
  await page.route(/\/assets\/trees-[^/]+\.js$/, async (route) => {
    attempts += 1;
    if (attempts === 1) {
      await route.fulfill({ status: 200, contentType: 'text/javascript', body: 'throw new Error("simulated trees chunk failure")' });
    } else {
      await route.continue();
    }
  });
  await openRoute(page, armyCostHash({ civ: 'Franks', rows: [{ unit: 569, qty: '10' }] }), '[data-testid="army-cost-page"]', {
    viewport: { width: 390, height: 844 },
  });
  await expect(page.getByRole('heading', { level: 2, name: '研究与训练资料加载失败', exact: true })).toBeVisible();
  await expect(page.locator('#army-civ')).toHaveAttribute('data-value', 'Franks');
  await expect(page.locator('#army-qty-0')).toHaveValue('10');
  await page.getByRole('button', { name: '重试加载', exact: true }).click();
  await expect(page.locator('#army-result-title')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.army-primary')).toContainText('2,200');
  expect(attempts).toBeGreaterThanOrEqual(2);
});

const trainCompareDefault = '/production?mode=train-compare&v=1&unit=38&age=3&n=10';
const trainCompareHead = '.train-compare-table thead > tr > th';

async function scrollToY(page: Page, y: number): Promise<void> {
  await page.evaluate((target) => window.scrollTo(0, target), y);
  await nextFrames(page, 2);
}

async function trainTableGeometry(page: Page) {
  return page.evaluate(() => {
    const tableRect = document.querySelector('.train-compare-table')?.getBoundingClientRect();
    return {
      tableWidth: tableRect?.width ?? 0,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      heads: [...document.querySelectorAll<HTMLElement>('.train-compare-table thead > tr > th')].map((th) => {
        const rect = th.getBoundingClientRect();
        const cs = getComputedStyle(th);
        return { top: rect.top, bottom: rect.bottom, width: rect.width, position: cs.position, zIndex: cs.zIndex, background: cs.backgroundColor, whiteSpace: cs.whiteSpace, boxShadow: cs.boxShadow };
      }),
    };
  });
}

async function trainCellProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const lineCount = (el: Element) => {
      const bands: { top: number; bottom: number }[] = [];
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent?.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const rect of range.getClientRects()) {
          if (rect.width > 0 && rect.height > 0 && !bands.some((band) => rect.top < band.bottom - 2 && rect.bottom > band.top + 2)) bands.push({ top: rect.top, bottom: rect.bottom });
        }
        range.detach();
      }
      return bands.length;
    };
    const problems: string[] = [];
    for (const th of document.querySelectorAll<HTMLElement>('.train-compare-table thead > tr > th')) {
      if (lineCount(th) !== 1) problems.push(`表头折行：${th.textContent?.trim()}`);
    }
    for (const cell of document.querySelectorAll<HTMLTableCellElement>('.train-compare-table tbody[data-testid="train-compare-row"] > tr:first-child > :is(th,td)')) {
      const cs = getComputedStyle(cell);
      const contentWidth = cell.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      if (cell.cellIndex === 0 && lineCount(cell) !== 1) problems.push(`文明名折行：${cell.textContent?.trim()}`);
      for (const part of cell.querySelectorAll<HTMLElement>('.num, .nw, .res')) {
        const text = part.textContent?.trim() || part.getAttribute('alt') || part.tagName;
        if (lineCount(part) !== 1) problems.push(`数值或费用折行：${text}`);
        if (part.getBoundingClientRect().width > contentWidth + 1) problems.push(`单元格内容超宽：${text}`);
      }
    }
    return problems.slice(0, 12);
  });
}

async function expectTrainHeadStuck(page: Page, width: number, label: string): Promise<void> {
  const geometry = await trainTableGeometry(page);
  const ratios = width > 720 ? [25, 22, 25, 28] : [25, 20, 23, 32];
  const navH = width > 900 ? 64 : 60;
  expect(geometry.heads, `${label} four native headers`).toHaveLength(4);
  geometry.heads.forEach((head, index) => {
    expect([head.position, head.zIndex, head.whiteSpace, head.background !== 'rgba(0, 0, 0, 0)', head.boxShadow !== 'none'], `${label} style ${index}`).toEqual(['sticky', '8', 'nowrap', true, true]);
    expect(head.top, `${label} header ${index} below nav`).toBeGreaterThanOrEqual(navH - 0.6);
    expect(head.top, `${label} header ${index} at nav`).toBeLessThanOrEqual(navH + 0.6);
    expect(Math.abs((head.width / geometry.tableWidth) * 100 - ratios[index]!), `${label} column ${index} width`).toBeLessThanOrEqual(0.45);
  });
  expect(Math.max(...geometry.heads.map((head) => head.top)) - Math.min(...geometry.heads.map((head) => head.top)), `${label} one row`).toBeLessThanOrEqual(0.6);
  expect(geometry.scrollWidth, `${label} no page overflow`).toBeLessThanOrEqual(geometry.innerWidth);
  await expectNoHorizontalOverflow(page, `${label} horizontal overflow`);
  await expectNoWrappedNums(page, '.train-compare-table', `${label} wrapped numbers`);
  expect(await trainCellProblems(page), `${label} cell lines`).toEqual([]);
}

async function scrollNearTrainTableTail(page: Page): Promise<void> {
  const target = await page.evaluate(() => {
    const rect = document.querySelector('.train-compare-table')!.getBoundingClientRect();
    const absoluteBottom = rect.bottom + window.scrollY;
    return Math.max(0, Math.min(document.documentElement.scrollHeight - window.innerHeight, absoluteBottom - window.innerHeight + 120));
  });
  await scrollToY(page, target);
}

async function setTrainTargetCount(page: Page, value: number): Promise<void> {
  await page.locator('input[aria-label="目标数量"]').fill(String(value));
  await expectHashParam(page, 'n', String(value));
  await expect(page.locator(trainCompareHead).nth(3)).toContainText(`${value} 个总耗时`);
  await expect(page.locator('.train-compare-table caption')).toContainText(`目标 ${value} 个`);
}

async function expectOverlayCoversTrainHead(page: Page, selector: string, label: string): Promise<void> {
  const result = await page.evaluate((overlaySelector) => {
    const overlay = document.querySelector(overlaySelector);
    if (!overlay) return { missing: true, intersections: 0, uncovered: 0 };
    const overlayRect = overlay.getBoundingClientRect();
    const items = [...document.querySelectorAll('.train-compare-table thead > tr > th')].map((th) => {
      const rect = th.getBoundingClientRect();
      const x1 = Math.max(rect.left, overlayRect.left), x2 = Math.min(rect.right, overlayRect.right);
      const y1 = Math.max(rect.top, overlayRect.top), y2 = Math.min(rect.bottom, overlayRect.bottom);
      if (x2 <= x1 || y2 <= y1) return { overlap: false, covered: true, inside: true };
      const hit = document.elementFromPoint((x1 + x2) / 2, (y1 + y2) / 2);
      return { overlap: true, covered: Boolean(hit && hit !== th && !th.contains(hit)), inside: Boolean(hit && overlay.contains(hit)) };
    });
    const intersections = items.filter((item) => item.overlap);
    return { missing: false, intersections: intersections.length, uncovered: intersections.filter((item) => !item.covered || !item.inside).length };
  }, selector);
  expect(result.missing, `${label} overlay exists`).toBe(false);
  expect(result.intersections, `${label} physically overlaps`).toBeGreaterThan(0);
  expect(result.uncovered, `${label} covers sticky header`).toBe(0);
}

async function exerciseTrainSummaryKeyboard(page: Page, civ: string, width: number, label: string): Promise<void> {
  const row = page.locator(`[data-testid="train-compare-row"][data-civ="${civ}"]`);
  const summary = row.locator('summary');
  const original = (await summary.innerText()).trim();
  await summary.evaluate((el) => el.focus({ preventScroll: true }));
  await expect(summary).toBeFocused();
  await page.keyboard.press('Enter');
  expect(await row.locator('details').evaluate((el) => el.open), `${label} Enter opens`).toBe(true);
  await page.keyboard.press('Space');
  expect(await row.locator('details').evaluate((el) => el.open), `${label} Space closes`).toBe(false);
  await page.keyboard.press('Tab');
  const state = await page.evaluate(() => {
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const rect = active?.getBoundingClientRect();
    const cs = active ? getComputedStyle(active) : null;
    const headBottom = Math.max(...[...document.querySelectorAll('.train-compare-table thead th')].map((el) => el.getBoundingClientRect().bottom));
    const dockRect = document.querySelector('.tool-head-actions')?.getBoundingClientRect();
    return {
      text: active?.textContent?.trim() ?? '', top: rect?.top ?? -1, bottom: rect?.bottom ?? -1, headBottom,
      dockTop: dockRect && dockRect.height > 0 ? dockRect.top : window.innerHeight,
      outlineWidth: cs?.outlineWidth ?? '', outlineStyle: cs?.outlineStyle ?? '', boxShadow: cs?.boxShadow ?? '',
      scrollTopMargin: parseFloat(cs?.scrollMarginTop ?? '0'), scrollBottomMargin: parseFloat(cs?.scrollMarginBottom ?? '0'),
    };
  });
  expect(state.text, `${label} Tab moves forward`).not.toBe(original);
  expect(state.text, `${label} Tab stays in summaries`).toContain('来源与限制：');
  expect(state.top, `${label} focus below sticky header`).toBeGreaterThanOrEqual(state.headBottom - 0.5);
  expect([state.outlineWidth, state.outlineStyle, state.boxShadow !== 'none'], `${label} focus ring`).toEqual(['2px', 'solid', true]);
  expect(Math.abs(state.scrollTopMargin - (width > 900 ? 112 : 108)), `${label} top scroll margin`).toBeLessThanOrEqual(0.5);
  expect(Math.abs(state.scrollBottomMargin - (width > 720 ? 12 : 84)), `${label} bottom scroll margin`).toBeLessThanOrEqual(0.5);
  if (width <= 720) expect(state.bottom, `${label} focus above bottom dock`).toBeLessThanOrEqual(state.dockTop + 0.5);
  await page.keyboard.press('Shift+Tab');
  await expect(summary, `${label} Shift+Tab returns`).toBeFocused();
}

async function expectFullAxeOnlyShellBaseline(page: Page, label: string): Promise<void> {
  const result = await new AxeBuilder({ page }).analyze();
  const unexpected = result.violations.filter((violation) => violation.id !== 'region' || violation.nodes.some((node) => !node.target.join(' ').includes('.skip-link')));
  expect(unexpected.map((violation) => ({ id: violation.id, nodes: violation.nodes.map((node) => node.target.join(' ')) })), label).toEqual([]);
}

test('train-compare sticky header geometry and dynamic target counts across widths and themes', async ({ page }) => {
  await openRoute(page, trainCompareDefault, '[data-testid="train-compare-row"]', { viewport: { width: 1280, height: 844 } });
  await expect(page.getByTestId('train-compare-row')).toHaveCount(41);
  for (const theme of ['light', 'dark'] as const) {
    await applyTheme(page, theme);
    for (const width of [1280, 390, 360]) {
      await page.setViewportSize({ width, height: 844 });
      await scrollToY(page, 1800);
      await expectTrainHeadStuck(page, width, `${theme}@${width} mid`);
      await scrollNearTrainTableTail(page);
      await expectTrainHeadStuck(page, width, `${theme}@${width} near-tail`);
    }
  }

  await applyTheme(page, 'dark');
  await page.setViewportSize({ width: 360, height: 844 });
  await scrollToY(page, 1800);
  await setTrainTargetCount(page, 1);
  await scrollToY(page, 1800);
  await expectTrainHeadStuck(page, 360, 'n=1 360');
  const huns = page.locator('[data-testid="train-compare-row"][data-civ="Huns"] tr:first-child td');
  await expect(huns.nth(0)).toContainText('25 秒');
  await expect(huns.nth(2)).toContainText('25 秒');

  await setTrainTargetCount(page, 1000);
  await scrollToY(page, 1800);
  await expectTrainHeadStuck(page, 360, 'n=1000 360');
  await expect(huns.nth(2)).toContainText('25,000 秒');
  await expect(page.locator('[data-testid="train-compare-row"][data-civ="Ethiopians"]')).toContainText('埃塞俄比亚');
  await expect(page.locator('[data-testid="train-compare-row"][data-civ="Ethiopians"] tr:first-child td').nth(2)).toContainText('30,000 秒');

  await setTrainTargetCount(page, 10);
  await scrollToY(page, 1800);
  await expectTrainHeadStuck(page, 360, 'n=10 restored 360');
  await expect(huns.nth(2)).toContainText('250 秒');
});

test('train-compare empty, invalid, recovery and true table-end release states', async ({ page }) => {
  await openRoute(page, trainCompareDefault, '[data-testid="train-compare-row"]', { viewport: { width: 390, height: 844 } });
  const input = page.locator('input[aria-label="目标数量"]');
  const copy = page.getByRole('button', { name: '复制对照链接', exact: true });
  for (const raw of ['0', '-5', '1001', 'abc', '']) {
    await input.fill(raw);
    await expect(page.locator('.train-compare-table')).toHaveCount(0);
    await expect(page.getByRole('alert')).toContainText('目标数量无效');
    await expect(copy).toBeDisabled();
  }
  await input.fill('10');
  await expectHashParam(page, 'n', '10');
  await expect(page.getByTestId('train-compare-row')).toHaveCount(41);
  await expect(copy).toBeEnabled();

  for (const bad of [
    '/production?mode=train-compare&v=1&unit=38&age=3&n=0',
    '/production?mode=train-compare&v=1&unit=999999&age=3&n=10',
  ]) {
    await openRoute(page, bad, '[role="alert"]');
    await expect(page.locator('.train-compare-table')).toHaveCount(0);
    await expect(page.getByRole('alert')).toContainText('对照链接无法完整恢复');
  }
  await page.getByRole('button', { name: '重置对照', exact: true }).click();
  await expect(page.getByTestId('train-compare-row')).toHaveCount(41);

  await page.locator('.train-compare-selection summary').click();
  await page.getByRole('button', { name: '清空文明', exact: true }).click();
  await expect(page.locator('.train-compare-table')).toHaveCount(0);
  await expect(page.getByTestId('train-compare-empty')).toContainText('选择文明后对照');
  await page.getByRole('checkbox', { name: /匈奴/ }).check();
  await expect(page.locator('[data-testid="train-compare-row"][data-civ="Huns"]')).toBeVisible();

  await openRoute(page, '/production?mode=train-compare&v=1&unit=38&age=3&n=10&civs=Aztecs', 'main');
  await expect(page.locator('.train-compare-table')).toHaveCount(0);
  await expect(page.getByTestId('train-compare-unavailable')).toHaveCount(1);
  await openRoute(page, '/production?mode=train-compare&v=1&unit=569&age=3&n=10&civs=Aztecs,Huns,Berbers', 'main');
  await expect(page.locator('.train-compare-table')).toHaveCount(0);
  await expect(page.getByTestId('train-compare-unavailable')).toHaveCount(3);
  await openRoute(page, '/production?mode=train-compare&v=1&unit=38&age=3&n=10&civs=Aztecs,Huns,Berbers', '[data-testid="train-compare-row"]');
  await expect(page.getByTestId('train-compare-row')).toHaveCount(2);
  await expect(page.getByTestId('train-compare-unavailable')).toHaveCount(1);

  await openRoute(page, trainCompareDefault, '[data-testid="train-compare-row"]');
  await pickUnitOption(page, '#train-compare-unit', '283');
  await expect(page.getByTestId('train-compare-row')).toHaveCount(1);
  await expect(page.getByTestId('train-compare-unavailable')).toHaveCount(40);
  await scrollToY(page, await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight));
  const released = await page.evaluate(() => {
    const firstHead = document.querySelector('.train-compare-table thead th')!.getBoundingClientRect();
    const hit = document.elementFromPoint(100, 120);
    return {
      headBottom: firstHead.bottom,
      coveredAfterTable: Boolean(hit?.closest('.train-compare-unavailable-list, .train-compare-sources, footer')),
      hit: hit?.textContent?.trim().slice(0, 30) ?? '',
    };
  });
  expect(released.headBottom, 'single-row table head fully exits at document bottom').toBeLessThan(0);
  expect(released.coveredAfterTable, `released head does not cover following content; hit ${released.hit}`).toBe(true);
});

test('train-compare lazy data failure has no orphan header and recovers after reload', async ({ page }) => {
  let attempts = 0;
  await page.route(/\/assets\/trees-[^/]+\.js$/, async (route) => {
    attempts += 1;
    if (attempts === 1) await route.fulfill({ status: 200, contentType: 'text/javascript', body: 'throw new Error("simulated trees chunk failure")' });
    else await route.continue();
  });
  await openRoute(page, trainCompareDefault, 'main', { viewport: { width: 390, height: 844 } });
  await expect(page.getByRole('alert')).toContainText('生产资料加载失败');
  await expect(page.locator('.train-compare-table')).toHaveCount(0);
  await page.getByRole('button', { name: '刷新重试', exact: true }).click();
  await expect(page.getByTestId('train-compare-row')).toHaveCount(41, { timeout: 15_000 });
  expect(attempts).toBeGreaterThanOrEqual(2);
});

test('train-compare keyboard focus, overlay layering, close focus return and axe baseline', async ({ page }) => {
  await openRoute(page, trainCompareDefault, '[data-testid="train-compare-row"]', { viewport: { width: 1280, height: 844 } });
  await scrollToY(page, 1800);
  await exerciseTrainSummaryKeyboard(page, 'Japanese', 1280, 'desktop keyboard');

  for (const [name, selector] of [
    ['百科', '#wiki-menu'],
    ['工具', '#tools-menu'],
  ] as const) {
    const trigger = page.getByRole('button', { name, exact: true });
    await trigger.click();
    await expect(page.locator(selector)).toBeVisible();
    await expectOverlayCoversTrainHead(page, selector, `${name} desktop dropdown`);
    await page.keyboard.press('Escape');
    await expect(page.locator(selector)).toBeHidden();
    await expect(trigger).toBeFocused();
  }

  const search = page.getByRole('button', { name: '全局搜索', exact: true });
  await search.click();
  await expect(page.locator('.cmdk')).toBeVisible();
  await expectOverlayCoversTrainHead(page, '.cmdk-mask', 'global search');
  await page.keyboard.press('Escape');
  await expect(page.locator('.cmdk')).toHaveCount(0);
  await expect(search).toBeFocused();

  await scrollToY(page, 340);
  const unitTrigger = page.locator('#train-compare-unit');
  await unitTrigger.click();
  await expect(page.locator('.uop-panel')).toBeVisible();
  await expectOverlayCoversTrainHead(page, '.uop-panel', 'unit picker overlapping sticky head');
  await page.keyboard.press('Escape');
  await expect(page.locator('.uop-panel')).toHaveCount(0);
  await expect(unitTrigger).toBeFocused();

  await page.setViewportSize({ width: 390, height: 844 });
  await scrollToY(page, 1800);
  await exerciseTrainSummaryKeyboard(page, 'Chinese', 390, 'mobile keyboard');
  const burger = page.locator('button.burger');
  await burger.click();
  await expect(page.locator('.mainnav.open')).toBeVisible();
  await expectOverlayCoversTrainHead(page, '.mainnav.open', 'mobile navigation drawer');
  await page.keyboard.press('Escape');
  await expect(page.locator('.mainnav.open')).toHaveCount(0);
  await expect(burger).toBeFocused();
  const dock = await page.evaluate(() => {
    const bar = document.querySelector('.tool-head-actions');
    const hit = document.elementFromPoint(window.innerWidth / 2, window.innerHeight - 12);
    return { zIndex: bar ? getComputedStyle(bar).zIndex : '', hitInside: Boolean(hit?.closest('.tool-head-actions')) };
  });
  expect(dock.zIndex).toBe('19');
  expect(dock.hitInside, 'mobile bottom bar paints above table content').toBe(true);

  await applyTheme(page, 'dark');
  await scrollToY(page, 1800);
  await expectAxeClean(page, { include: 'main', tags: PROD_AXE_TAGS, label: 'train-compare sticky scoped axe' });
  await expectFullAxeOnlyShellBaseline(page, 'train-compare full-page axe新增违规');
});

test('train-compare costs, share link and four production mode geometry remain stable', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openRoute(page, trainCompareDefault, '[data-testid="train-compare-row"]', { viewport: { width: 360, height: 844 } });
  const costText = async (civ: string) => (await page.locator(`[data-testid="train-compare-row"][data-civ="${civ}"] .train-compare-cost`).innerText()).replace(/\s+/g, '');
  expect([await costText('Berbers'), await costText('Poles'), await costText('Portuguese')]).toEqual(['5164', '6030', '6060']);
  await expect(page.locator('[data-testid="train-compare-row"][data-civ="Berbers"] img[alt="食物"], [data-testid="train-compare-row"][data-civ="Berbers"] img[alt="黄金"]')).toHaveCount(2);
  await expect(page.locator('[data-testid="train-compare-row"]').first()).toHaveAttribute('data-civ', 'Huns');

  await openRoute(page, '/production?mode=train-compare&v=1&unit=38&age=3&n=10&civs=Aztecs,Berbers,Huns', '[data-testid="train-compare-row"]', { viewport: { width: 1280, height: 844 } });
  await page.getByRole('button', { name: '复制对照链接', exact: true }).click();
  const copied = decodeURIComponent(await page.evaluate(() => navigator.clipboard.readText()));
  expect(copied).toMatch(/mode=train-compare.*n=10.*civs=Aztecs,Berbers,Huns/);

  const modes = [
    ['/production', '[data-testid="production-page"]'], ['/production?mode=train-total', '[data-testid="train-total-empty"]'],
    [trainCompareDefault, '[data-testid="train-compare-row"]'], ['/production?mode=army-cost', '[data-testid="army-cost-page"]'],
  ] as const;
  for (const theme of ['light', 'dark'] as const) {
    for (const width of [390, 360]) {
      for (const [route, ready] of modes) {
        await openRoute(page, route, ready, { viewport: { width, height: 844 }, theme });
        const geometry = await page.evaluate(() => {
          const h1 = document.querySelector('.prod-head h1')!.getBoundingClientRect();
          const nav = document.querySelector('.prod-head nav.team-sections')!.getBoundingClientRect();
          return { h1x: h1.x, h1y: h1.y, navX: nav.x, navY: nav.y, navH: nav.height };
        });
        const expected = [16, 108, 16, 186.64, 118];
        const actual = [geometry.h1x, geometry.h1y, geometry.navX, geometry.navY, geometry.navH];
        expect(Math.max(...actual.map((value, index) => Math.abs(value - expected[index]!))), `${theme}@${width} ${route} production chrome`).toBeLessThanOrEqual(0.6);
      }
    }
  }
});

test('all five production header descriptions stay single-line at 360px and 4-mode nav works by click and keyboard', async ({ page }) => {
  const gothsLedger = armyCostHash({ civ: 'Goths', rows: [{ unit: 761, qty: '1' }, { unit: 359, qty: '1' }, { unit: 36, qty: '1' }] });
  const directModes = [
    ['/production', '[data-testid="production-page"]', '按专用建筑座数，估算每分钟资源用量和所需村民。'],
    ['/production?mode=train-total', '[data-testid="train-total-empty"]', '按单位个数计算一次训练的总价，不含研究费用。'],
    [trainCompareDefault, '[data-testid="train-compare-row"]', '按城堡时代 1 座马厩，比较各文明训练间隔与单价。'],
    ['/production?mode=army-cost', '[data-testid="army-cost-page"]', '从已完成科技起算，补齐阵容要多少训练与研究费？'],
  ] as const;

  for (const theme of ['light', 'dark'] as const) {
    for (const [route, ready, desc] of directModes) {
      await openRoute(page, route, ready, { viewport: { width: 360, height: 844 }, theme });
      await expectProdHeadDescSingleLine(page, desc, `${theme}@360 ${route}`);
    }
    await openRoute(page, gothsLedger, '[data-testid="army-cost-page"]', { viewport: { width: 360, height: 844 }, theme });
    await page.getByRole('link', { name: '用这些兵种规划持续生产' }).click();
    await expect(page.getByTestId('army-supply-page')).toBeVisible();
    await expectProdHeadDescSingleLine(page, '按原阵容确认科技口径、形态和专用生产建筑。', `${theme}@360 army-supply`);
    await expect(page.getByRole('link', { name: '返回原阵容账本' })).toBeVisible();
  }

  for (const width of [390, 1280]) {
    await openRoute(page, trainCompareDefault, '[data-testid="train-compare-row"]', { viewport: { width, height: 844 }, theme: 'light' });
    await expectProdHeadDescSingleLine(page, '按城堡时代 1 座马厩，比较各文明训练间隔与单价。', `light@${width} train-compare`);
  }

  await openRoute(page, trainCompareDefault, '[data-testid="train-compare-row"]', { viewport: { width: 360, height: 844 }, theme: 'light' });
  await verifyProdModeNavInteractions(page);
});
