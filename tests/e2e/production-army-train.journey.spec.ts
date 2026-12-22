/**
 * Production sibling modes journey: Train Total (Issue 978 / 2172), Cross-Civ Train Compare (Issue 459),
 * Army Cost ledger & continuous-supply roundtrip (Issue 1195 / 1402 / 2317), and cross-mode navigation.
 */
import AxeBuilder from '@axe-core/playwright';
import { applyTheme, expect, expectAxeClean, expectHashParam, expectNoHorizontalOverflow, expectNoWrappedNums, expectResponsiveClean, expectUnitOptionValue, nextFrames, openRoute, pickUnitOption, test, type Page } from './helpers/journey';
import { armyCostHash, expectProdHeadChromeMobile, expectProdHeadDescSingleLine, expectQtyStepperGeometry, PROD_AXE_TAGS, verifyProdModeNavInteractions } from './helpers/production';

const trainCompareDefault = '/production?mode=train-compare&v=1&unit=38&age=3&n=10';
const trainCompareHead = '.train-compare-table thead > tr > th';

test('train-total CRUD, stepper geometry, partial subtotal, bad link & share roundtrip', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openRoute(page, '/production?mode=train-total', '[data-testid="train-total-empty"]', { viewport: { width: 1280, height: 844 } });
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
  expect(decodeURIComponent(await page.evaluate(() => navigator.clipboard.readText()))).toContain(':2');
  await openRoute(page, '/production?mode=train-total&civ=Franks&age=4&units=83:2,83:abc', '[data-testid="train-total-result"]');
  await expect(page.getByTestId('train-total-result')).toContainText('已计入 1 / 2 行');
  await openRoute(page, '/production?mode=train-total&mode=train-total', '[data-testid="train-total-error"]');
  await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeDisabled();
  await page.getByRole('link', { name: '回到训练总价入口', exact: true }).click();
  await expect(page.getByTestId('train-total-empty')).toBeVisible();
});

test('cross-civ train-compare deep-link, unit switch unavailable markers & unknown mode guard', async ({ page }) => {
  await openRoute(page, '/production?mode=train-compare&v=1&unit=38&age=3&n=10&civs=Franks,Huns', '[data-testid="train-compare-row"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.getByRole('heading', { level: 1, name: '跨文明训练对照', exact: true })).toBeVisible();
  await expectUnitOptionValue(page.locator('#train-compare-unit'), '38');
  await expect(page.getByTestId('train-compare-row')).toHaveCount(2);

  await openRoute(page, trainCompareDefault, '[data-testid="train-compare-row"]');
  await pickUnitOption(page, '#train-compare-unit', '283');
  await expect(page.locator('[data-testid="train-compare-row"][data-civ="Burgundians"]')).toBeVisible();
  await expect(page.getByTestId('train-compare-unavailable')).toHaveCount(40);
  const unavail = page.locator('.train-compare-unavailable-list');
  const commonReason = '该文明在城堡时代无法在马厩生产所选形态。';
  await expect(unavail.getByText(commonReason)).toHaveCount(1);
  await expect(unavail.getByRole('button', { name: '展开' })).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('[data-testid="train-compare-unavailable"][data-civ="Franks"]')).toBeHidden();
  await unavail.getByRole('button', { name: '展开' }).click();
  await expect(unavail.getByRole('button', { name: '收起' })).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('[data-testid="train-compare-unavailable"][data-civ="Franks"]')).toBeVisible();

  await pickUnitOption(page, '#train-compare-unit', '569');
  await expect(page.locator('.train-compare-table')).toHaveCount(0);
  await expect(page.locator('.train-compare-summary')).toContainText('所选 41 个文明均不可用');
  await expect(page.getByTestId('train-compare-unavailable')).toHaveCount(41);
  await expect(unavail.getByRole('button', { name: '收起' })).toHaveAttribute('aria-expanded', 'true');
  await expect(unavail.getByText(commonReason)).toHaveCount(1);

  await openRoute(page, '/production?mode=train-compare&v=1&unit=283&age=3&n=10&civs=Burgundians,Aztecs,Franks,Britons,Chinese,Japanese,Huns', '[data-testid="train-compare-row"]');
  await expect(unavail.getByRole('button', { name: '收起' })).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('[data-testid="train-compare-unavailable"][data-civ="Franks"]')).toBeVisible();
  await openRoute(page, '/production?mode=train-compare&v=1&unit=283&age=3&n=10&civs=Burgundians,Aztecs,Franks,Britons,Chinese,Japanese,Huns,Poles', '[data-testid="train-compare-row"]');
  await expect(unavail.getByRole('button', { name: '展开' })).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('[data-testid="train-compare-unavailable"][data-civ="Franks"]')).toBeHidden();

  await openRoute(page, '/production?mode=train-compare&v=1&unit=283&age=3&n=10', '[data-testid="train-compare-row"]');
  await expect(page.getByTestId('train-compare-row')).toHaveCount(1);
  await expect(page.locator('.train-compare-summary')).toContainText('仅勃艮第可用');
  await expect(unavail).toHaveCount(0);
  await openRoute(page, '/production?mode=train-compare&v=1&unit=569&age=3&n=10', '[data-testid="train-compare-empty"]');
  await expect(page.getByTestId('train-compare-empty')).toContainText('选择文明后对照');
  await expect(page.getByTestId('train-compare-empty')).toContainText('城堡时代暂无文明可在马厩训练游侠。请更换对照单位。');

  await openRoute(page, trainCompareDefault, '[data-testid="train-compare-row"]');
  await page.locator('.train-compare-selection summary').click();
  await page.getByRole('checkbox', { name: /波兰/ }).uncheck();
  await expect(page.getByTestId('train-compare-row')).toHaveCount(3);
  await page.getByRole('button', { name: '选择当前可用文明', exact: true }).click();
  await expect(page.getByTestId('train-compare-row')).toHaveCount(4);

  await openRoute(page, '/production?mode=train-compare&v=1&unit=38&age=3&n=10&civs=', '[data-testid="train-compare-empty"]');
  await expect(page.getByTestId('train-compare-row')).toHaveCount(0);
  await openRoute(page, '/production?mode=unknown&v=1&unit=38&age=3&n=10&civs=Franks', '[role="alert"]');
  await expect(page.getByTestId('production-total')).toHaveCount(0);
});

test('army-cost decimal discounts, Goths supply projection & 4-mode navigation hygiene', async ({ page }) => {
  await openRoute(page, armyCostHash({ civ: 'Bulgarians', rows: [{ unit: 1227, qty: '10' }], targets: ['t:75'] }), '[data-t="army-decimal-note"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="army-decimal-note"]')).toContainText('有 1 项研究的折后价含小数');
  await openRoute(page, armyCostHash({ civ: 'Italians', rows: [{ unit: 868, qty: '10' }, { unit: 691, qty: '3' }], targets: ['t:93'] }), '.army-primary', { viewport: { width: 360, height: 800 } });
  await expect(page.locator('.army-primary')).toContainText('1,548.75');
  await expectNoHorizontalOverflow(page);
  const gothsLedger = armyCostHash({ civ: 'Goths', rows: [{ unit: 761, qty: '1' }, { unit: 359, qty: '1' }, { unit: 36, qty: '1' }] });
  await openRoute(page, gothsLedger, '[data-testid="army-cost-page"]', { viewport: { width: 1280, height: 900 } });
  await page.getByRole('link', { name: '用这些兵种规划持续生产' }).click();
  await expect(page.getByTestId('army-supply-page')).toBeVisible();
  await openRoute(page, '/production?mode=army-cost', '[data-testid="army-cost-page"]');
  await expectResponsiveClean(page, { scope: 'main .pane', widths: [360, 390, 1280], themes: ['light', 'dark'], label: 'army-cost' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectAxeClean(page, { include: 'main .pane', tags: PROD_AXE_TAGS, label: 'army-cost axe' });
});

test('army-cost lazy trees chunk failure preserves inputs and recovers on retry', async ({ page }) => {
  let attempts = 0;
  await page.route(/\/assets\/trees-[^/]+\.js$/, async (route) => {
    attempts += 1;
    if (attempts === 1) await route.fulfill({ status: 200, contentType: 'text/javascript', body: 'throw new Error("simulated trees chunk failure")' });
    else await route.continue();
  });
  await openRoute(page, armyCostHash({ civ: 'Franks', rows: [{ unit: 569, qty: '10' }] }), '[data-testid="army-cost-page"]', { viewport: { width: 390, height: 844 } });
  await expect(page.getByRole('heading', { level: 2, name: '研究与训练资料加载失败', exact: true })).toBeVisible();
  await expect(page.locator('#army-civ')).toHaveAttribute('data-value', 'Franks');
  await expect(page.locator('#army-qty-0')).toHaveValue('10');
  await page.getByRole('button', { name: '重试加载', exact: true }).click();
  await expect(page.locator('#army-result-title')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.army-primary')).toContainText('2,200');
  expect(attempts).toBeGreaterThanOrEqual(2);
});

async function scrollToY(page: Page, y: number): Promise<void> {
  await page.evaluate((target) => window.scrollTo(0, target), y);
  await nextFrames(page, 2);
}

async function expandBaseGroup(page: Page): Promise<void> {
  const baseBtn = page.locator('[data-testid="train-compare-base"] button');
  if ((await baseBtn.getAttribute('aria-expanded')) !== 'true') await baseBtn.click();
  await expect(baseBtn).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByTestId('train-compare-row')).toHaveCount(41);
  await expect(page.getByTestId('train-compare-base')).toContainText('收起 37 国');
}

async function trainTableGeometry(page: Page) {
  return page.evaluate(() => {
    const tableRect = document.querySelector('.train-compare-table')?.getBoundingClientRect();
    const res = document.querySelector('.train-compare-results');
    const rcs = res ? getComputedStyle(res) : null;
    const containerWidth = res ? res.clientWidth - parseFloat(rcs?.paddingLeft ?? '0') - parseFloat(rcs?.paddingRight ?? '0') : 0;
    return {
      tableWidth: tableRect?.width ?? 0, containerWidth,
      scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth,
      heads: [...document.querySelectorAll<HTMLElement>('.train-compare-table thead > tr > th')].map((th) => {
        const rect = th.getBoundingClientRect(), cs = getComputedStyle(th);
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
        const range = document.createRange(); range.selectNodeContents(node);
        for (const rect of range.getClientRects()) {
          if (rect.width > 0 && rect.height > 0 && !bands.some((b) => rect.top < b.bottom - 2 && rect.bottom > b.top + 2)) bands.push({ top: rect.top, bottom: rect.bottom });
        }
        range.detach();
      }
      return bands.length;
    };
    const problems: string[] = [];
    for (const th of document.querySelectorAll<HTMLElement>('.train-compare-table thead > tr > th')) {
      if (lineCount(th) !== 1) problems.push(`表头折行：${th.textContent?.trim()}`);
    }
    for (const cell of document.querySelectorAll<HTMLTableCellElement>('.train-compare-table tr.train-compare-data-row > :is(th,td), .train-compare-table tr.train-compare-base-row > :is(th,td)')) {
      const cs = getComputedStyle(cell), contentWidth = cell.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      if (cell.cellIndex === 0) {
        for (const sel of ['.train-compare-civ-name', '.train-compare-civ-sub']) {
          const el = cell.querySelector(sel);
          if (el && lineCount(el) !== 1) problems.push(`首格折行：${el.textContent?.trim()}`);
        }
      }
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
  const ratios = geometry.containerWidth > 620 ? [25, 22, 25, 28] : [25, 19, 26, 30];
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
  const trigger = row.locator('button.train-compare-civ-btn');
  await expect(trigger).toHaveAccessibleName(/来源与限制/);
  const detailId = (await trigger.getAttribute('aria-controls'))!;
  const detailRow = page.locator(`[id="${detailId}"]`);
  const original = (await trigger.innerText()).trim();
  await trigger.evaluate((el) => el.focus({ preventScroll: true }));
  await expect(trigger).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(trigger, `${label} Enter opens`).toHaveAttribute('aria-expanded', 'true');
  await expect(detailRow, `${label} detail visible`).toBeVisible();
  await page.keyboard.press('Space');
  await expect(trigger, `${label} Space closes`).toHaveAttribute('aria-expanded', 'false');
  await expect(detailRow, `${label} detail hidden`).toBeHidden();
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
  expect(state.text, `${label} Tab stays in detail buttons`).toContain('来源与限制');
  expect(state.top, `${label} focus below sticky header`).toBeGreaterThanOrEqual(state.headBottom - 0.5);
  expect([state.outlineWidth, state.outlineStyle, state.boxShadow !== 'none'], `${label} focus ring`).toEqual(['2px', 'solid', true]);
  expect(Math.abs(state.scrollTopMargin - (width > 900 ? 112 : 108)), `${label} top scroll margin`).toBeLessThanOrEqual(0.5);
  expect(Math.abs(state.scrollBottomMargin - (width > 720 ? 12 : 84)), `${label} bottom scroll margin`).toBeLessThanOrEqual(0.5);
  if (width <= 720) expect(state.bottom, `${label} focus above bottom dock`).toBeLessThanOrEqual(state.dockTop + 0.5);
  await page.keyboard.press('Shift+Tab');
  await expect(trigger, `${label} Shift+Tab returns`).toBeFocused();
}

async function expectFullAxeOnlyShellBaseline(page: Page, label: string): Promise<void> {
  const result = await new AxeBuilder({ page }).analyze();
  const unexpected = result.violations.filter((violation) => violation.id !== 'region' || violation.nodes.some((node) => !node.target.join(' ').includes('.skip-link')));
  expect(unexpected.map((violation) => ({ id: violation.id, nodes: violation.nodes.map((node) => node.target.join(' ')) })), label).toEqual([]);
}

test('train-compare grouping, first-screen visibility, sticky header & dynamic target counts', async ({ page }) => {
  await openRoute(page, trainCompareDefault, '[data-testid="train-compare-row"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('train-compare-row')).toHaveCount(4);
  await expect(page.getByTestId('train-compare-base')).toHaveCount(1);
  expect(await page.getByTestId('train-compare-row').evaluateAll((els) => els.map((el) => el.getAttribute('data-civ')))).toEqual(['Huns', 'Poles', 'Berbers', 'Portuguese']);
  await expect(page.locator('.train-compare-summary')).toContainText('41 个文明可用，4 个有差异');
  const baseRow = page.getByTestId('train-compare-base');
  for (const t of ['常规基准', '展开 37 国', '30 秒', '300 秒']) await expect(baseRow).toContainText(t);
  const hunsCells = page.locator('[data-testid="train-compare-row"][data-civ="Huns"] tr.train-compare-data-row td');
  await expect(hunsCells.nth(0)).toContainText('−5 秒');
  await expect(hunsCells.nth(2)).toContainText('−50 秒');
  await expect(page.locator('[data-testid="train-compare-row"][data-civ="Poles"] .train-compare-cost-diff')).toContainText('−45 金');
  await expect(page.locator('[data-testid="train-compare-row"][data-civ="Berbers"] .train-compare-cost-diff')).toContainText('−9 食');
  await expect(page.locator('[data-testid="train-compare-row"][data-civ="Berbers"] .train-compare-cost-diff')).toContainText('−11 金');
  await expect(page.locator('[data-testid="train-compare-row"][data-civ="Portuguese"] .train-compare-cost-diff')).toContainText('−15 金');

  for (const width of [1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await scrollToY(page, 0);
    expect(await baseRow.evaluate((el) => el.getBoundingClientRect().bottom), `desktop@${width} first-screen`).toBeLessThanOrEqual(900);
    expect(await trainCellProblems(page), `desktop@${width} cell lines`).toEqual([]);
  }
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 844 });
    await scrollToY(page, 0);
    await page.getByRole('button', { name: '看结果' }).click();
    await expect(page.locator('#train-compare-results-title')).toBeFocused();
    await expect.poll(async () => page.evaluate(() => {
      const baseBottom = document.querySelector('[data-testid="train-compare-base"]')!.getBoundingClientRect().bottom;
      const dockTop = document.querySelector('.tool-head-actions')!.getBoundingClientRect().top;
      return baseBottom <= dockTop + 1;
    }), { message: `mobile@${width} base above dock`, timeout: 3000 }).toBe(true);
    const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
    expect(m.sw, `mobile@${width} no overflow`).toBeLessThanOrEqual(m.iw);
    expect(await trainCellProblems(page), `mobile@${width} cell lines`).toEqual([]);
  }

  await expandBaseGroup(page);
  const allOrder = await page.getByTestId('train-compare-row').evaluateAll((els) => els.map((el) => el.getAttribute('data-civ')));
  const expectedBase = await page.locator('.train-compare-civ-options input:checked').evaluateAll((els) => els.map((el) => (el as HTMLInputElement).value).filter((en) => !['Huns', 'Poles', 'Berbers', 'Portuguese'].includes(en)));
  expect(allOrder).toEqual(['Huns', 'Poles', 'Berbers', 'Portuguese', ...expectedBase]);
  for (const theme of ['light', 'dark'] as const) {
    await applyTheme(page, theme);
    for (const width of [1280, 390, 360]) {
      await page.setViewportSize({ width, height: 844 });
      const midY = await page.evaluate(() => Math.max(0, Math.round(document.querySelector('.train-compare-table')!.getBoundingClientRect().top + window.scrollY + document.querySelector('.train-compare-table')!.getBoundingClientRect().height / 2 - window.innerHeight / 2)));
      await scrollToY(page, midY);
      await expectTrainHeadStuck(page, width, `${theme}@${width} mid`);
      await scrollNearTrainTableTail(page);
      await expectTrainHeadStuck(page, width, `${theme}@${width} near-tail`);
    }
  }
  await applyTheme(page, 'dark'); await page.setViewportSize({ width: 360, height: 844 });
  await setTrainTargetCount(page, 1);
  await expect(hunsCells.nth(0)).toContainText('25 秒'); await expect(hunsCells.nth(2)).toContainText('25 秒');
  await setTrainTargetCount(page, 3);
  await expect(hunsCells.nth(2)).toContainText('75 秒'); await expect(baseRow).toContainText('90 秒');
  await setTrainTargetCount(page, 1000);
  await expect(hunsCells.nth(2)).toContainText('25,000 秒');
  await expect(page.locator('[data-testid="train-compare-row"][data-civ="Ethiopians"]')).toContainText('埃塞俄比亚');
  await expect(page.locator('[data-testid="train-compare-row"][data-civ="Ethiopians"] tr.train-compare-data-row td').nth(2)).toContainText('30,000 秒');
  await setTrainTargetCount(page, 10);
  await expect(hunsCells.nth(2)).toContainText('250 秒');
});

test('train-compare local search, detail isolation, boundary groups & same-URL reset', async ({ page }) => {
  await openRoute(page, trainCompareDefault, '[data-testid="train-compare-row"]', { viewport: { width: 390, height: 844 } });
  const qInput = page.getByLabel('查找已选文明'), startUrl = page.url();
  for (const q of ['高棉', 'Khmer', 'gaomian']) {
    await qInput.fill(q);
    await expect(page.getByTestId('train-compare-row')).toHaveCount(1);
    await expect(page.locator('[data-testid="train-compare-row"][data-civ="Khmer"]')).toBeVisible();
    await expect(page.getByTestId('train-compare-base')).toHaveCount(0);
    await expect(page.getByRole('status')).toContainText('已选 41 个文明，找到 1 个');
    expect(page.url()).toBe(startUrl);
  }
  await page.locator('[data-testid="train-compare-row"][data-civ="Khmer"] button.train-compare-civ-btn').click();
  await expect(page.locator('.train-compare-detail-box')).toContainText('农民');
  await page.getByRole('button', { name: '清空查找' }).click();
  await expect(qInput).toBeFocused();
  await expect(page.getByTestId('train-compare-row')).toHaveCount(4);
  await expect(page.getByTestId('train-compare-base')).toContainText('展开 37 国');

  await expandBaseGroup(page);
  await qInput.fill('波兰');
  await page.locator('[data-testid="train-compare-row"][data-civ="Poles"] button.train-compare-civ-btn').click();
  await expect(page.locator('.train-compare-detail-box')).toContainText('贵族特权');
  await qInput.fill('玛雅');
  await expect(page.getByTestId('train-compare-no-match')).toContainText('已选文明中没有匹配项');
  await qInput.press('Escape');
  await expect(qInput).toBeFocused();
  await expect(page.getByTestId('train-compare-row')).toHaveCount(41);

  await qInput.fill('日本');
  await page.getByRole('button', { name: '重置', exact: true }).click();
  await expect(qInput).toHaveValue('');
  await expect(page.getByTestId('train-compare-row')).toHaveCount(4);
  await expect(page.getByTestId('train-compare-base')).toContainText('展开 37 国');

  await openRoute(page, '/production?mode=train-compare&v=1&unit=38&age=3&n=10&civs=Chinese,Japanese', '[data-testid="train-compare-base"]');
  await expect(page.locator('.train-compare-summary')).toContainText('2 个文明的训练结果相同');
  await expect(page.getByTestId('train-compare-row')).toHaveCount(0);
  await page.locator('[data-testid="train-compare-base"] button').click();
  await expect(page.getByTestId('train-compare-row')).toHaveCount(2);

  await openRoute(page, '/production?mode=train-compare&v=1&unit=38&age=3&n=3&civs=Berbers,Huns,Japanese,Poles,Portuguese', '[data-testid="train-compare-row"]');
  await expect(page.getByTestId('train-compare-row')).toHaveCount(5);
  await expect(page.getByTestId('train-compare-base')).toHaveCount(0);
  await expect(page.locator('[data-testid="train-compare-row"][data-civ="Japanese"]')).toContainText('常规基准');

  await openRoute(page, '/production?mode=train-compare&v=1&unit=38&age=3&n=1000&civs=Berbers,Huns,Poles,Portuguese', '[data-testid="train-compare-row"]');
  await expect(page.locator('.train-compare-summary')).toContainText('4 个文明均与常规基准不同');
  await expect(page.getByTestId('train-compare-base')).toHaveCount(0);
  await expect(page.locator('.train-compare-ref')).toContainText('30,000 秒');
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
  await expect(page.getByTestId('train-compare-row')).toHaveCount(4);
  await expect(page.getByTestId('train-compare-base')).toHaveCount(1);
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
  await expect(page.getByTestId('train-compare-row')).toHaveCount(4);
  await expect(page.getByTestId('train-compare-base')).toHaveCount(1);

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
  await page.locator('.train-compare-unavailable-list').getByRole('button', { name: '展开' }).click();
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
  await expect(page.getByTestId('train-compare-row')).toHaveCount(4, { timeout: 15_000 });
  await expect(page.getByTestId('train-compare-base')).toHaveCount(1);
  expect(attempts).toBeGreaterThanOrEqual(2);
});

test('train-compare keyboard focus, overlay layering, close focus return and axe baseline', async ({ page }) => {
  await openRoute(page, trainCompareDefault, '[data-testid="train-compare-row"]', { viewport: { width: 1280, height: 844 } });
  await expandBaseGroup(page);
  await scrollToY(page, 1800);
  await exerciseTrainSummaryKeyboard(page, 'Japanese', 1280, 'desktop keyboard');

  for (const [name, selector] of [['百科', '#wiki-menu'], ['工具', '#tools-menu']] as const) {
    const trigger = page.getByRole('button', { name, exact: true });
    await trigger.click();
    await expect(page.locator(selector)).toBeVisible();
    await expectOverlayCoversTrainHead(page, selector, `${name} desktop dropdown`);
    await page.keyboard.press('Escape');
    await expect(page.locator(selector)).toBeHidden();
    await expect(trigger).toBeFocused();
  }
  const search = page.getByRole('button', { name: '全局搜索', exact: true });
  await search.click(); await expect(page.locator('.cmdk')).toBeVisible();
  await expectOverlayCoversTrainHead(page, '.cmdk-mask', 'global search');
  await page.keyboard.press('Escape'); await expect(page.locator('.cmdk')).toHaveCount(0); await expect(search).toBeFocused();
  await scrollToY(page, 340);
  const unitTrigger = page.locator('#train-compare-unit');
  await unitTrigger.click(); await expect(page.locator('.uop-panel')).toBeVisible();
  await expectOverlayCoversTrainHead(page, '.uop-panel', 'unit picker overlapping sticky head');
  await page.keyboard.press('Escape'); await expect(page.locator('.uop-panel')).toHaveCount(0); await expect(unitTrigger).toBeFocused();
  await page.setViewportSize({ width: 390, height: 844 });
  await scrollToY(page, 1800);
  await exerciseTrainSummaryKeyboard(page, 'Chinese', 390, 'mobile keyboard');
  const burger = page.locator('button.burger');
  await burger.click(); await expect(page.locator('.mainnav.open')).toBeVisible();
  await expectOverlayCoversTrainHead(page, '.mainnav.open', 'mobile navigation drawer');
  await page.keyboard.press('Escape'); await expect(page.locator('.mainnav.open')).toHaveCount(0); await expect(burger).toBeFocused();
  const dock = await page.evaluate(() => {
    const bar = document.querySelector('.tool-head-actions'), hit = document.elementFromPoint(window.innerWidth / 2, window.innerHeight - 12);
    return { zIndex: bar ? getComputedStyle(bar).zIndex : '', hitInside: Boolean(hit?.closest('.tool-head-actions')) };
  });
  expect(dock.zIndex).toBe('19'); expect(dock.hitInside, 'mobile bottom bar paints above table content').toBe(true);
  await applyTheme(page, 'dark'); await scrollToY(page, 1800);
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
  expect(decodeURIComponent(await page.evaluate(() => navigator.clipboard.readText()))).toMatch(/mode=train-compare.*n=10.*civs=Aztecs,Berbers,Huns/);
  await openRoute(page, trainCompareDefault, '[data-testid="train-compare-row"]', { viewport: { width: 1280, height: 844 } });
  await expandBaseGroup(page); await page.getByLabel('查找已选文明').fill('波兰');
  await page.getByRole('button', { name: '复制对照链接', exact: true }).click();
  const sharedUrl = await page.evaluate(() => navigator.clipboard.readText());
  expect(sharedUrl).not.toContain('波兰');
  const freshPage = await context.newPage();
  await freshPage.goto(sharedUrl);
  await expect(freshPage.getByTestId('train-compare-row')).toHaveCount(4);
  await expect(freshPage.getByTestId('train-compare-base')).toContainText('展开 37 国');
  await expect(freshPage.getByLabel('查找已选文明')).toHaveValue('');
  await freshPage.close();
  const modes = [['/production', '[data-testid="production-page"]'], ['/production?mode=train-total', '[data-testid="train-total-empty"]'], [trainCompareDefault, '[data-testid="train-compare-row"]'], ['/production?mode=army-cost', '[data-testid="army-cost-page"]']] as const;
  const gothsLedger = armyCostHash({ civ: 'Goths', rows: [{ unit: 761, qty: '1' }, { unit: 359, qty: '1' }, { unit: 36, qty: '1' }] });
  for (const theme of ['light', 'dark'] as const) for (const width of [390, 360]) {
    for (const [route, ready] of modes) {
      await openRoute(page, route, ready, { viewport: { width, height: 844 }, theme });
      await expectProdHeadChromeMobile(page, `${theme}@${width} ${route}`);
    }
    await openRoute(page, gothsLedger, '[data-testid="army-cost-page"]', { viewport: { width, height: 844 }, theme });
    await page.getByRole('link', { name: '用这些兵种规划持续生产' }).click();
    await expect(page.getByTestId('army-supply-page')).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await expectProdHeadChromeMobile(page, `${theme}@${width} army-supply`);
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
