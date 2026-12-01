import { expect, test, type Page } from '@playwright/test';

async function selectCiv(page: Page, civ: string) {
  await page.locator('#reverse-counter-civ').click();
  await page.locator('.cp-panel .cp-q').fill(civ);
  await page.getByRole('option', { name: new RegExp(civ) }).click();
}

test('#1719 普通骑士案例区分类别加伤与招降并保持响应式布局', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/unit/38');

  const panel = page.locator('#unit-reverse-counters');
  const example = panel.getByRole('region', { name: '普通骑士的两种应对', exact: true });
  const cards = example.locator('.ud-reverse-case-card');
  const spearLink = example.getByRole('link', { name: '查看长矛兵详情中的攻击加成', exact: true });
  const monkLink = example.getByRole('link', { name: '查看僧侣招降机制', exact: true });

  await expect(example).toBeVisible();
  await expect(example).toContainText('固定教学案例，不计入下方结果数');
  await expect(example.locator('[data-case-kind="category-bonus"]')).toContainText('15 骑兵类攻击 − 0 骑兵类护甲 = +15 类别贡献');
  await expect(example.locator('[data-case-kind="conversion"] [data-t="knight-case-conversion"]')).toHaveText('0 / 0 / 0');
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
  await expect(spearLink).toHaveAttribute('href', '#/unit/93#unit-notes');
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
  await expect(page).toHaveURL(/#\/unit\/93#unit-notes$/);
  const notes = page.locator('#unit-notes');
  await expect(notes).toBeVisible();
  await expect.poll(() => notes.evaluate((element) => element.getBoundingClientRect().top)).toBeGreaterThanOrEqual(0);
  await expect.poll(() => notes.evaluate((element) => element.getBoundingClientRect().top)).toBeLessThan(180);
  await page.goBack();
  await expect(page).toHaveURL(/#\/unit\/38$/);
  await expect(panel).toBeVisible();
  await expect(panel.locator('[data-t="reverse-counter-summary"]')).toContainText('27 项类别贡献');
  await expect
    .poll(() =>
      panel.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return rect.top < window.innerHeight && rect.bottom > 0;
      }),
    )
    .toBe(true);

  await monkLink.click();
  await expect(page).toHaveURL(/#\/unit\/125#conversion$/);
  const conversion = page.locator('#conversion');
  await expect(conversion).toBeVisible();
  await expect.poll(() => conversion.evaluate((element) => element.getBoundingClientRect().top)).toBeGreaterThanOrEqual(0);
  await expect.poll(() => conversion.evaluate((element) => element.getBoundingClientRect().top)).toBeLessThan(180);
  await page.goBack();
  await expect(page).toHaveURL(/#\/unit\/38$/);
  await expect(panel).toBeVisible();
});

test('#1719 敌方筛选仅改变类别贡献列表，不改变固定案例', async ({ page }) => {
  await page.goto('./#/unit/38');
  const panel = page.locator('#unit-reverse-counters');
  const example = panel.getByRole('region', { name: '普通骑士的两种应对', exact: true });
  const resultRows = panel.locator('[data-reverse-group] [data-reverse-row]');

  await page.locator('#reverse-counter-age').selectOption('3');
  await selectCiv(page, 'Franks');
  await expect(resultRows.filter({ hasText: '长矛兵' })).toBeVisible();
  await expect(example.locator('[data-t="knight-case-equation"]')).toContainText('15 骑兵类攻击 − 0 骑兵类护甲 = +15 类别贡献');

  await example.getByRole('link', { name: '查看僧侣招降机制', exact: true }).click();
  await expect(page).toHaveURL(/#\/unit\/125#conversion$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/unit\/38$/);
  await expect(page.locator('#reverse-counter-age')).toHaveValue('3');
  await expect(page.locator('#reverse-counter-civ')).toHaveAttribute('data-value', 'Franks');

  await page.locator('#reverse-counter-age').selectOption('1');
  await expect(panel.locator('[data-t="reverse-counter-summary"]')).toContainText('0 项类别贡献');
  await expect(resultRows).toHaveCount(0);
  await expect(example).toBeVisible();
  await expect(example.locator('[data-t="knight-case-equation"]')).toContainText('15 骑兵类攻击 − 0 骑兵类护甲 = +15 类别贡献');

  await panel.locator('.ud-reverse-controls').getByRole('button', { name: '清除筛选', exact: true }).click();
  await expect(panel.locator('[data-t="reverse-counter-summary"]')).toContainText('基础目录：27 项类别贡献');
  await expect(resultRows.filter({ hasText: '长矛兵' })).toBeVisible();
  await expect(example).toBeVisible();
});

test('#1719 不在其他单位详情显示固定骑士案例', async ({ page }) => {
  await page.goto('./#/unit/283');
  await expect(page.locator('#unit-reverse-counters')).toBeVisible();
  await expect(page.locator('[data-t="knight-response-case"]')).toHaveCount(0);
});
