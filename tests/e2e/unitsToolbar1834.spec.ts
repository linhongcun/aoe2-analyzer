import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

const THEME_KEY = 'aoe2-theme';
const CIV_NOTE = '文明可用性按当前版本科技树，不计队友解锁。';
const BASIS = '生命、攻击、近战护甲、穿刺护甲、射程和造价是目录基础值，不是满科技或折后结果。';
const TOP5 = ['83', '74', '93', '75', '77'];

type View = 'grid' | 'compact';

function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

function resultSelector(view: View) {
  return view === 'grid' ? '#ugrid .unit-card' : '#ugrid .unit-row';
}

async function openUnits(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.goto('./#/units');
  await expect(page.locator('#ucnt')).toHaveText('163 / 163');
  await expect(page.locator('#ugrid .unit-row').first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

async function setView(page: Page, view: View) {
  await page.locator('.cat-view-toggle button', { hasText: view === 'grid' ? '网格' : '紧凑' }).click();
  await expect(page.locator('#ugrid')).toHaveAttribute('data-view', view);
  await expect(page.locator(resultSelector(view)).first()).toBeVisible();
}

async function chooseCiv(page: Page, en: string, checkDrawer = false) {
  await page.locator('#uciv').click();
  const dialog = page.getByRole('dialog', { name: '可用文明', exact: true });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('combobox').fill(en);
  const option = dialog.locator(`[role="option"][data-civ="${en}"]`);
  await expect(option).toBeVisible();
  if (checkDrawer) {
    const whiteSpace = await option.locator('.cp-name').evaluate((element) => getComputedStyle(element).whiteSpace);
    const smallDisplay = await option
      .locator('.cp-name small')
      .first()
      .evaluate((element) => getComputedStyle(element).display);
    expect(whiteSpace).toBe('normal');
    expect(smallDisplay).not.toBe('none');
  }
  await option.click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('#uciv')).toHaveAttribute('data-value', en);
}

async function docBox(locator: Locator) {
  return locator.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return {
      left: rect.left + window.scrollX,
      top: rect.top + window.scrollY,
      right: rect.right + window.scrollX,
      bottom: rect.bottom + window.scrollY,
      width: rect.width,
      height: rect.height,
    };
  });
}

async function firstScreenMetric(page: Page, view: View) {
  return page.evaluate((selector) => {
    const search = document.querySelector('#uq')!;
    const first = document.querySelector(selector)!;
    const searchRect = search.getBoundingClientRect();
    const firstRect = first.getBoundingClientRect();
    return {
      distance: firstRect.top - searchRect.top,
      bottom: firstRect.bottom,
      top: firstRect.top,
    };
  }, resultSelector(view));
}

async function expectHelpContent(page: Page) {
  const list = page.locator('#units .unit-help-list');
  await expect(list).toBeVisible();
  for (const term of ['属性口径', '排序规则', '兵种分类', '文明范围']) await expect(list.getByText(term, { exact: true })).toBeVisible();
  await expect(list).toContainText(BASIS);
  await expect(list).toContainText('默认顺序：通用单位优先（按建筑与时代）');
  await expect(list).toContainText('区域单位');
  await expect(list).toContainText('独特单位；选中文明时该文明独特单位排在最前。');
  await expect(list).toContainText('兵种按护甲类别划分，可以交叉。例如骑射同时属于骑兵和弓兵；战车、骆驼投石机等出现在骑兵中是同一规则。');
  await expect(list).toContainText(CIV_NOTE);
  await expect(list.locator('div').nth(1).locator('svg.lucide-arrow-right')).toHaveCount(2);
  await expect(list).not.toContainText('远程护甲');
}

async function topIds(page: Page) {
  return page
    .locator(`${resultSelector('compact')}, #ugrid .unit-card`)
    .evaluateAll((elements) => elements.slice(0, 5).map((element) => element.getAttribute('data-unit-id')));
}

async function expectVisualBaseline(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const font = await page.evaluate(() => {
    const root = document.querySelector('#units');
    if (!root) return { min: 0, small: ['missing #units'] };
    let min = Infinity;
    const small: string[] = [];
    for (const element of Array.from(root.querySelectorAll<HTMLElement>('*'))) {
      const style = getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const rect = element.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) continue;
      const hasText = Array.from(element.childNodes).some((node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim().length > 0);
      if (!hasText) continue;
      const size = parseFloat(style.fontSize);
      min = Math.min(min, size);
      if (size < 12) small.push(`${element.tagName}.${String(element.className)} ${size}px ${element.textContent?.trim().slice(0, 24)}`);
    }
    return { min, small };
  });
  expect(font.small).toEqual([]);
  expect(font.min).toBeGreaterThanOrEqual(12);

  const undersized = await page.evaluate(() => {
    const controls = new Set<HTMLElement>();
    for (const scope of ['.unit-filter-card', '.unit-result-bar', '#ugrid', '.unit-filter-empty']) {
      for (const element of Array.from(
        document.querySelectorAll<HTMLElement>(`${scope} button, ${scope} select, ${scope} input, ${scope} summary, ${scope} a`),
      ))
        controls.add(element);
    }
    const bad: string[] = [];
    for (const element of controls) {
      const style = getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const rect = element.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) continue;
      let width = rect.width;
      let height = rect.height;
      if (element.closest('.cat-view-toggle')) {
        width += 8;
        height += 8;
      }
      if (width + 0.5 < 44 || height + 0.5 < 44)
        bad.push(`${element.tagName}.${String(element.className)} ${width.toFixed(1)}x${height.toFixed(1)} ${element.textContent?.trim().slice(0, 20)}`);
    }
    return bad;
  });
  expect(undersized).toEqual([]);
}

async function expectAxeClean(page: Page, state: string) {
  const result = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(
    result.violations.map((violation) => ({ id: violation.id, nodes: violation.nodes.map((node) => ({ target: node.target, reason: node.failureSummary })) })),
    state,
  ).toEqual([]);
}

test('issue 1834 默认收起结构与四项首屏像素阈值', async ({ page }) => {
  test.setTimeout(60_000);
  const errors = collectErrors(page);
  await openUnits(page, 1280, 800);

  for (const selector of ['.unit-filter-meta', '.unit-filter-note', '.unit-order-note', '.unit-basis', '.unit-civ-note']) {
    await expect(page.locator(`#units ${selector}`)).toHaveCount(0);
  }
  const help = page.locator('#units .unit-help');
  await expect(help).toHaveCount(1);
  await expect(help).not.toHaveAttribute('open');
  await expect(page.locator('#ucnt')).toHaveClass('num nw');
  expect(await page.locator('#ucnt').evaluate((element) => element.getClientRects().length)).toBe(1);

  for (const item of [
    { width: 1280, height: 800, view: 'grid' as const, limit: 220 },
    { width: 1280, height: 800, view: 'compact' as const, limit: 265 },
    { width: 390, height: 844, view: 'grid' as const, limit: 240 },
    { width: 390, height: 844, view: 'compact' as const, limit: 240 },
  ]) {
    await page.setViewportSize({ width: item.width, height: item.height });
    await setView(page, item.view);
    const metric = await firstScreenMetric(page, item.view);
    expect(metric.distance, `${item.width} ${item.view}`).toBeLessThanOrEqual(item.limit);
    if (item.width === 390) expect(metric.bottom, `${item.view} first result bottom`).toBeLessThanOrEqual(844);
  }
  await expect(page.locator('#udlc')).toBeHidden();
  await expect(page.locator('#units .unit-help > summary')).toBeVisible();
  expect(errors).toEqual([]);
});

test('issue 1834 说明展开收起零位移、桌面零重叠且状态不变', async ({ page }) => {
  test.setTimeout(90_000);
  const errors = collectErrors(page);
  await openUnits(page, 1280, 800);
  await setView(page, 'compact');

  for (const width of [1280, 960, 721, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 800 });
    await expect(page.locator('#ugrid .unit-row').first()).toBeVisible();
    const help = page.locator('#units .unit-help');
    const summary = page.locator('#units .unit-help > summary');
    await expect(help).not.toHaveAttribute('open');
    const beforeSummary = await docBox(summary);
    const beforeActions = await docBox(page.locator('#units .unit-result-actions'));
    const beforeGridTop = (await docBox(page.locator('#ugrid'))).top;
    const beforeState = {
      url: page.url(),
      query: await page.locator('#uq').inputValue(),
      view: await page.locator('#ugrid').getAttribute('data-view'),
      ids: await topIds(page),
    };
    if (width > 720) {
      const countBox = await docBox(page.locator('#units .unit-count'));
      const center = (box: { top: number; height: number }) => box.top + box.height / 2;
      expect(Math.abs(center(countBox) - center(beforeSummary))).toBeLessThanOrEqual(1.5);
      expect(Math.abs(center(beforeActions) - center(beforeSummary))).toBeLessThanOrEqual(1.5);
    }

    await summary.click();
    await expect(help).toHaveAttribute('open', '');
    const afterSummary = await docBox(summary);
    const afterActions = await docBox(page.locator('#units .unit-result-actions'));
    expect(Math.abs(afterSummary.left - beforeSummary.left), `${width} summary x`).toBeLessThanOrEqual(1);
    expect(Math.abs(afterSummary.top - beforeSummary.top), `${width} summary y`).toBeLessThanOrEqual(1);
    if (width > 720) expect(Math.abs(afterActions.top - beforeActions.top), `${width} actions y`).toBeLessThanOrEqual(1);
    await expectHelpContent(page);

    if (width > 720) {
      const listBox = await docBox(page.locator('#units .unit-help-list'));
      const countBox = await docBox(page.locator('#units .unit-count'));
      expect(listBox.left).toBeGreaterThanOrEqual(countBox.right - 1);
      expect(listBox.right).toBeLessThanOrEqual(afterActions.left + 1);
    }

    await summary.click();
    await expect(help).not.toHaveAttribute('open');
    expect(Math.abs((await docBox(page.locator('#ugrid'))).top - beforeGridTop), `${width} grid top`).toBeLessThanOrEqual(1);
    expect(page.url()).toBe(beforeState.url);
    await expect(page.locator('#uq')).toHaveValue(beforeState.query);
    await expect(page.locator('#ugrid')).toHaveAttribute('data-view', beforeState.view!);
    expect(await topIds(page)).toEqual(beforeState.ids);
    expect(beforeState.ids).toEqual(TOP5);
  }
  expect(errors).toEqual([]);
});

test('issue 1834 BRD 六条玩家路径在双宽双视图闭环', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await openUnits(page, 1280, 800);

  for (const width of [1280, 390]) {
    for (const view of ['grid', 'compact'] as const) {
      const height = width === 390 ? 844 : 800;
      await page.setViewportSize({ width, height });
      await page.reload();
      await expect(page.locator('#ucnt')).toHaveText('163 / 163');
      await setView(page, view);
      const first = page.locator(resultSelector(view)).first();

      await expect(first).toHaveAttribute('data-unit-id', '83');
      await expect(first).toHaveAttribute('href', '#/unit/83');
      await expect(page.locator('#units .unit-civ-note')).toHaveCount(0);

      await page.locator('#uq').fill('蒙古突骑');
      await expect(page.locator('#ucnt')).toHaveText('1 / 163');
      await expect(first).toHaveAttribute('data-unit-id', '11');
      await expect(first).toContainText('含精锐');
      await page.locator('.unit-result-bar .unit-reset').click();
      await expect(page.locator('#uq')).toBeFocused();
      await expect(page.locator('#ucnt')).toHaveText('163 / 163');

      await chooseCiv(page, 'Mongols', width <= 720);
      await expect(page.locator('#ucnt')).toHaveText('51 / 163');
      await expect(first).toHaveAttribute('data-unit-id', '11');
      await expect(first).toHaveAttribute('href', '#/unit/11?civ=Mongols');
      const civNote = page.locator('#units .unit-civ-note');
      await expect(civNote).toBeVisible();
      await expect(civNote).toContainText(CIV_NOTE);
      await expect(civNote.locator('svg.lucide-info')).toHaveCount(1);
      if (width <= 720) {
        await expect(page.locator('#udlc')).toBeHidden();
        expect(await page.locator('#uciv small').evaluate((element) => getComputedStyle(element).display)).toBe('none');
        const positions = await page.evaluate(() => {
          const civRect = document.querySelector('#uciv')!.getBoundingClientRect();
          const roleRect = document.querySelector('#urole')!.getBoundingClientRect();
          return { civRight: civRect.right, roleLeft: roleRect.left };
        });
        expect(positions.civRight).toBeLessThanOrEqual(positions.roleLeft + 1);
      }

      await page.locator('#uq').fill('蒙古突骑');
      await expect(page.locator('#ucnt')).toHaveText('1 / 163');
      await expect(page.locator('#units .unit-active-bar')).toContainText('蒙古');
      await expect(civNote).toBeVisible();
      await expect(first).toHaveAttribute('href', '#/unit/11?civ=Mongols');
      const otherView: View = view === 'grid' ? 'compact' : 'grid';
      await setView(page, otherView);
      await expect(civNote).toBeVisible();
      await expect(page.locator(resultSelector(otherView)).first()).toHaveAttribute('href', '#/unit/11?civ=Mongols');
      await setView(page, view);
      await page.locator(resultSelector(view)).first().click();
      await expect(page).toHaveURL(/#\/unit\/11\?civ=Mongols$/);
      await expect(page.locator('#unit h1')).toContainText('蒙古突骑');
      await page.goBack();
      await expect(page.locator('#ucnt')).toHaveText('1 / 163');
      await expect(page.locator('#uciv')).toHaveAttribute('data-value', 'Mongols');
      await expect(page.locator('#uq')).toHaveValue('蒙古突骑');
      await expect(civNote).toBeVisible();

      await page.locator('#uq').fill('不存在1834');
      await expect(page.locator('#ucnt')).toHaveText('0 / 163');
      await expect(page.locator('.unit-filter-empty')).toBeVisible();
      await expect(civNote).toBeVisible();
      await expect(page.locator('#units .unit-help > summary')).toBeVisible();
      await page.locator('#units .unit-help > summary').click();
      await expectHelpContent(page);
      await expect(page.locator(resultSelector(view))).toHaveCount(0);

      await page.locator('.unit-filter-empty button').click();
      await expect(page.locator('#ucnt')).toHaveText('163 / 163');
      await expect(page.locator(resultSelector(view)).first()).toHaveAttribute('data-unit-id', '83');
      await expect(civNote).toHaveCount(0);
      await expect(page.locator('#ugrid')).toHaveAttribute('data-view', view);
    }
  }

  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 800 });
    await page.reload();
    await expect(page.locator('#ucnt')).toHaveText('163 / 163');
    await chooseCiv(page, 'Mongols', true);
    await page.locator('#urole').selectOption('cavalry');
    await page.locator('#uq').fill('蒙古突骑');
    await expect(page.locator('#ucnt')).toHaveText('1 / 163');
    await expect(page.locator('#ugrid [data-unit-id="11"]')).toHaveCount(1);
    await expect(page.locator('#units .unit-active-bar')).toContainText('骑兵');
    await expect(page.locator('#uciv')).toHaveAttribute('aria-label', '可用文明：蒙古');
    await page.locator('.unit-result-bar .unit-reset').click();
    await expect(page.locator('#ucnt')).toHaveText('163 / 163');
    await expect(page.locator('#units .unit-civ-note')).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});

test('issue 1834 键盘开合、清空焦点与窄屏 Escape 闭环', async ({ page }) => {
  test.setTimeout(60_000);
  const errors = collectErrors(page);
  await openUnits(page, 1280, 800);
  const summary = page.locator('#units .unit-help > summary');
  const help = page.locator('#units .unit-help');

  await page.locator('#uq').focus();
  let reached = false;
  for (let index = 0; index < 32; index += 1) {
    if (await summary.evaluate((element) => document.activeElement === element)) {
      reached = true;
      break;
    }
    await page.keyboard.press('Tab');
  }
  expect(reached).toBe(true);
  expect(await summary.evaluate((element) => getComputedStyle(element).outlineStyle)).not.toBe('none');
  await page.keyboard.press('Enter');
  await expect(help).toHaveAttribute('open', '');
  await expect(summary).toBeFocused();
  await page.keyboard.press('Space');
  await expect(help).not.toHaveAttribute('open');
  await expect(summary).toBeFocused();

  await page.locator('#uq').fill('游侠');
  await page.locator('.unit-result-bar .unit-reset').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#uq')).toBeFocused();
  await expect(page.locator('#ucnt')).toHaveText('163 / 163');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.catalog-filter-toggle').click();
  await expect(page.locator('#udlc')).toBeVisible();
  await page.locator('#udlc').focus();
  await page.keyboard.press('Escape');
  await expect(page.locator('.catalog-filter-panel')).toHaveAttribute('data-open', 'false');
  await expect(page.locator('.catalog-filter-toggle')).toBeFocused();
  expect(errors).toEqual([]);
});

for (const width of [1280, 960, 390, 360])
  for (const theme of ['light', 'dark'] as const)
    test(`issue 1834 ${theme} ${width} 视觉底线与 Axe AA`, async ({ page }) => {
      test.setTimeout(90_000);
      const errors = collectErrors(page);
      await page.setViewportSize({ width, height: width === 1280 || width === 960 ? 800 : width === 390 ? 844 : 800 });
      await page.addInitScript(({ key, value }) => localStorage.setItem(key, value), { key: THEME_KEY, value: theme });
      await page.goto('./#/units');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(page.locator('#ucnt')).toHaveText('163 / 163');
      await page.evaluate(() => document.fonts.ready);

      await expectVisualBaseline(page);
      await expectAxeClean(page, `${theme} ${width} default`);

      await page.locator('#units .unit-help > summary').click();
      await expectHelpContent(page);
      await expectVisualBaseline(page);
      await expectAxeClean(page, `${theme} ${width} expanded`);
      await page.locator('#units .unit-help > summary').click();
      await expect(page.locator('#units .unit-help')).not.toHaveAttribute('open');

      await chooseCiv(page, 'Mongols', width <= 720);
      await expect(page.locator('#units .unit-civ-note')).toBeVisible();
      if (width <= 720) {
        expect(await page.locator('#uciv small').evaluate((element) => getComputedStyle(element).display)).toBe('none');
        await expect(page.locator('#uciv')).toHaveAttribute('aria-label', '可用文明：蒙古');
        const positions = await page.evaluate(() => {
          const civRect = document.querySelector('#uciv')!.getBoundingClientRect();
          const roleRect = document.querySelector('#urole')!.getBoundingClientRect();
          return { civRight: civRect.right, roleLeft: roleRect.left };
        });
        expect(positions.civRight).toBeLessThanOrEqual(positions.roleLeft + 1);
      }
      await expectVisualBaseline(page);
      await expectAxeClean(page, `${theme} ${width} civ`);

      await page.locator('#uq').fill('不存在1834');
      await expect(page.locator('#ucnt')).toHaveText('0 / 163');
      await expect(page.locator('.unit-filter-empty')).toBeVisible();
      await expect(page.locator('#units .unit-civ-note')).toBeVisible();
      await expectVisualBaseline(page);
      await expectAxeClean(page, `${theme} ${width} empty`);
      expect(errors).toEqual([]);
    });
