import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectAgeValue, pickAge } from './helpers/agePicker';
import { openCounterDetails } from './reverseCounterDetails';
import { reverseCounterSessionKey } from '../../src/features/units/reverseCounterSession';

async function selectCiv(page: Page, civ: string) {
  await page.locator('#reverse-counter-civ').click();
  await page.locator('.cp-panel .cp-q').fill(civ);
  await page.getByRole('option', { name: new RegExp(civ) }).click();
}

async function expectKnightCategoryValues(card: Locator) {
  const values = [
    { key: 'attack', label: '骑兵类攻击', value: '15' },
    { key: 'armor', label: '骑兵类护甲', value: '0' },
    { key: 'contribution', label: '类别贡献', value: '+15' },
  ] as const;
  await expect(card.locator('.ud-reverse-case-value')).toHaveCount(3);
  for (const { key, label, value } of values) {
    const tile = card.locator(`[data-case-value="${key}"]`);
    await expect(tile.locator('.ud-reverse-case-value-label')).toHaveText(label);
    await expect(tile.locator('.num.nw')).toHaveText(value);
  }
}

test('#1719 普通骑士案例区分类别加伤与招降并保持响应式布局', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/unit/38');
  await openCounterDetails(page);

  const panel = page.locator('#unit-reverse-counters');
  const example = panel.getByRole('region', { name: '普通骑士的两种应对', exact: true });
  const cards = example.locator('.ud-reverse-case-card');
  const categoryCard = example.locator('[data-case-kind="category-bonus"]');
  const conversionCard = example.locator('[data-case-kind="conversion"]');
  const spearLink = example.getByRole('link', { name: '查看长矛兵详情中的攻击加成', exact: true });
  const monkLink = example.getByRole('link', { name: '查看僧侣招降机制', exact: true });

  await expect(example).toBeVisible();
  await expect(example).toContainText('固定教学案例，不计入下方结果数');
  await expectKnightCategoryValues(categoryCard);
  for (const unit of ['knight', 'spearman', 'monk']) {
    await expect(example.locator(`[data-case-unit="${unit}"] img.uico`)).toHaveAttribute('src', /units\/[^/]+\.webp/);
  }
  for (const modifier of ['chance', 'min-time', 'max-time']) {
    await expect(conversionCard.locator(`[data-t="knight-case-conversion-${modifier}"]`)).toHaveText('0');
  }
  await expect(example).toContainText('不等于免疫、零概率或必成');
  await expect(panel.locator('[data-t="reverse-counter-summary"]')).toContainText('基础目录：27 项类别贡献');
  await expect(panel.locator('[data-reverse-group] [data-reverse-row]').filter({ hasText: '僧侣' })).toHaveCount(0);

  const desktopBoxes = await cards.evaluateAll((items) =>
    items.map((item) => {
      const rect = item.getBoundingClientRect();
      return { x: rect.x, y: rect.y };
    }),
  );
  expect(desktopBoxes).toHaveLength(2);
  expect(desktopBoxes[1]!.x).toBeGreaterThan(desktopBoxes[0]!.x);

  for (const link of [spearLink, monkLink]) {
    const box = await link.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
  await expect(spearLink).toHaveAttribute('href', '#/unit/93#unit-reverse-counters');
  await expect(monkLink).toHaveAttribute('href', '#/unit/125#conversion');

  await page.locator('#reverse-counter-civ').focus();
  await page.keyboard.press('Shift+Tab');
  await expect(monkLink).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(spearLink).toBeFocused();

  await page.setViewportSize({ width: 360, height: 844 });
  const mobileBoxes = await cards.evaluateAll((items) =>
    items.map((item) => {
      const rect = item.getBoundingClientRect();
      return { x: rect.x, y: rect.y };
    }),
  );
  expect(mobileBoxes).toHaveLength(2);
  expect(Math.abs(mobileBoxes[1]!.x - mobileBoxes[0]!.x)).toBeLessThan(1);
  expect(mobileBoxes[1]!.y).toBeGreaterThan(mobileBoxes[0]!.y);
  const numberLines = await example.locator('.num.nw').evaluateAll((items) =>
    items.map((item) => {
      const range = document.createRange();
      range.selectNodeContents(item);
      const lines = new Set(Array.from(range.getClientRects(), (rect) => Math.round(rect.top))).size;
      return { whiteSpace: getComputedStyle(item).whiteSpace, lines };
    }),
  );
  expect(numberLines.length).toBeGreaterThan(0);
  expect(numberLines.every(({ whiteSpace, lines }) => whiteSpace === 'nowrap' && lines === 1)).toBe(true);
  for (const link of [spearLink, monkLink]) {
    const box = await link.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await spearLink.click();
  await expect(page).toHaveURL(/#\/unit\/93#unit-reverse-counters$/);
  const notes = page.locator('#unit-reverse-counters');
  await expect(notes).toBeVisible();
  await expect.poll(() => notes.evaluate((element) => element.getBoundingClientRect().top)).toBeGreaterThanOrEqual(0);
  await expect.poll(() => notes.evaluate((element) => element.getBoundingClientRect().top)).toBeLessThan(180);
  await page.goBack();
  await expect(page).toHaveURL(/#\/unit\/38$/);
  await expect(panel).toBeVisible();
  await expect(panel.locator('[data-t="reverse-counter-summary"]')).toContainText('27 项类别贡献');
  await expect(categoryCard).toBeInViewport();

  await monkLink.click();
  await expect(page).toHaveURL(/#\/unit\/125#conversion$/);
  const conversion = page.locator('#conversion');
  await expect(conversion).toBeVisible();
  await expect.poll(() => conversion.evaluate((element) => element.getBoundingClientRect().top)).toBeGreaterThanOrEqual(0);
  await expect.poll(() => conversion.evaluate((element) => element.getBoundingClientRect().top)).toBeLessThan(180);
  await page.goBack();
  await expect(page).toHaveURL(/#\/unit\/38$/);
  await expect(panel).toBeVisible();
  await expect(categoryCard).toBeInViewport();
});

test('#1719 显式克制锚点优先于已保存反查位置并返回案例卡片', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const savedLocation = { pathname: '/unit/93', search: '', hash: '#unit-reverse-counters' };
  const sessionKey = reverseCounterSessionKey(93, '', savedLocation)!;
  await page.addInitScript(
    ({ key, location }) => {
      sessionStorage.setItem(
        key,
        JSON.stringify({
          version: 1,
          location,
          filters: { civ: '', age: null },
          collapsed: [],
          expandedRows: [],
          openPk: null,
          anchor: 'reverse-counter-group-%E9%AA%91%E5%85%B5',
          fallbackAnchor: 'reverse-counter-group-%E9%AA%91%E5%85%B5',
          offset: 0,
          focus: null,
          detailsExpanded: true,
        }),
      );
    },
    { key: sessionKey, location: savedLocation },
  );
  await page.goto('./#/unit/38');
  await openCounterDetails(page);

  const example = page.locator('[data-t="knight-response-case"]');
  const categoryCard = example.locator('[data-case-kind="category-bonus"]');
  await example.getByRole('link', { name: '查看长矛兵详情中的攻击加成', exact: true }).click();
  await expect(page).toHaveURL(/#\/unit\/93#unit-reverse-counters$/);
  const notes = page.locator('#unit-reverse-counters');
  await expect.poll(() => notes.evaluate((element) => element.getBoundingClientRect().top)).toBeGreaterThanOrEqual(0);
  await expect.poll(() => notes.evaluate((element) => element.getBoundingClientRect().top)).toBeLessThan(180);

  await page.goBack();
  await expect(page).toHaveURL(/#\/unit\/38$/);
  await expect(categoryCard).toBeInViewport();

  await page.goForward();
  await expect(page).toHaveURL(/#\/unit\/93#unit-reverse-counters$/);
  const reverseCounters = page.locator('#unit-reverse-counters');
  await expect.poll(() => reverseCounters.evaluate((element) => element.getBoundingClientRect().top)).toBeGreaterThan(-5);
  await expect.poll(() => reverseCounters.evaluate((element) => element.getBoundingClientRect().top)).toBeLessThan(180);
});

test('#1719 敌方筛选仅改变类别贡献列表，不改变固定案例', async ({ page }) => {
  await page.goto('./#/unit/38');
  await openCounterDetails(page);
  const panel = page.locator('#unit-reverse-counters');
  const example = panel.getByRole('region', { name: '普通骑士的两种应对', exact: true });
  const categoryCard = example.locator('[data-case-kind="category-bonus"]');
  const resultRows = panel.locator('[data-reverse-group] [data-reverse-row]');

  await pickAge(page, '#reverse-counter-age', '3');
  await selectCiv(page, 'Franks');
  await expect(resultRows.filter({ hasText: '长矛兵' })).toBeVisible();
  await expectKnightCategoryValues(categoryCard);

  await example.getByRole('link', { name: '查看僧侣招降机制', exact: true }).click();
  await expect(page).toHaveURL(/#\/unit\/125#conversion$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/unit\/38$/);
  await expectAgeValue(page.locator('#reverse-counter-age'), '3');
  await expect(page.locator('#reverse-counter-civ')).toHaveAttribute('data-value', 'Franks');

  await pickAge(page, '#reverse-counter-age', '1');
  await expect(panel.locator('[data-t="reverse-counter-summary"]')).toContainText('0 项类别贡献');
  await expect(resultRows).toHaveCount(0);
  await expect(example).toBeVisible();
  await expectKnightCategoryValues(categoryCard);

  await panel.locator('.ud-reverse-controls').getByRole('button', { name: '清除筛选', exact: true }).click();
  await expect(panel.locator('[data-t="reverse-counter-summary"]')).toContainText('基础目录：27 项类别贡献');
  await expect(resultRows.filter({ hasText: '长矛兵' })).toBeVisible();
  await expect(example).toBeVisible();
});

test('#1719 不在其他单位详情显示固定骑士案例', async ({ page }) => {
  await page.goto('./#/unit/283');
  await openCounterDetails(page);
  await expect(page.locator('#unit-reverse-counters')).toBeVisible();
  await expect(page.locator('[data-t="knight-response-case"]')).toHaveCount(0);
});
