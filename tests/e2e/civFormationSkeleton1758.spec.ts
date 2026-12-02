import { expect, test, type Page } from '@playwright/test';

async function expectNoErrors(page: Page, errors: string[]) {
  expect(errors).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}
function watch(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('response', (response) => {
    if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`);
  });
  return errors;
}

test('Issue 1758 魏四路线、弱点多形态与双实算入口（1280 浅色/暗色）', async ({ page }) => {
  const errors = watch(page);
  for (const theme of ['light', 'dark']) {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
    await page.goto('./#/civ/Wei#formations');
    const section = page.locator('#formations');
    await expect(section.locator('h2')).toHaveText('推荐阵容');
    await expect(section.getByRole('tab')).toHaveCount(4);
    await expect(section).toContainText('核心短板');
    await expect(section).toContainText('单位 PK 实算');
    await expect(section).toContainText('持续生产测算');
    await expect(section).toContainText('按本文明与当前时代带入主力混编 PK 与持续生产。');
    await expect(section.locator('.formation-action')).toHaveCount(2);
    for (const action of await section.locator('.formation-action').all()) {
      const box = await action.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }
    await section.getByRole('tab').nth(1).click();
    await expect(section).toContainText(/主力兵种|必配主力/);
  }
  await expectNoErrors(page, errors);
});

test('Issue 1758 纯择一、候选徽标、支点与单路隐藏页签', async ({ page }) => {
  const errors = watch(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/civ/Hindustanis#formations');
  let section = page.locator('#formations');
  await section.getByRole('tab').nth(1).click();
  await expect(section).toContainText('主力兵种（按局势择一，不同时必出）');
  await expect(section).toContainText('方案 1');
  await expect(section).toContainText('默认带入实算');
  await expect(section).toContainText('默认带入「方案 1」主力，进页后可自由换兵与调量。');

  await page.goto('./#/civ/Aztecs#formations');
  section = page.locator('#formations');
  await expect(section.getByText('候选路线').first()).toBeVisible();

  await page.goto('./#/civ/Georgians#formations');
  section = page.locator('#formations');
  await expect(section).toContainText('关键支点');
  await expect(section).toContainText('大型箭塔');

  await page.goto('./#/civ/Britons#formations');
  section = page.locator('#formations');
  await expect(section.getByRole('tab')).toHaveCount(0);
  await expect(section.locator('.formation-card')).toHaveCount(1);
  await expectNoErrors(page, errors);
});

test('Issue 1758 路线锚点、未知锚点回退与单位详情返回恢复', async ({ page }) => {
  const errors = watch(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/civ/Franks#formation-franks-heavy-mounted-crossbow-light-cav');
  const section = page.locator('#formations');
  await expect(section.getByRole('tab', { selected: true })).toContainText(/骑马弩|重装/);
  await expect(page.locator('#formation-franks-heavy-mounted-crossbow-light-cav')).toBeVisible();

  await section.getByRole('tab').nth(1).click();
  await expect(section.getByRole('tab', { selected: true })).toContainText(/骑马弩|重装/);
  await page.evaluate(() => { location.hash = '#/civ/Franks#formation-legacy-missing'; });
  await expect(section.getByRole('tab', { selected: true })).toContainText(/游侠|骑兵/);

  await page.goto('./#/civ/Franks#formation-legacy-missing');
  await expect(section.getByRole('tab', { selected: true })).toHaveCount(1);
  await expect(section.getByRole('tab', { selected: true })).toContainText(/重装|游侠|骑兵/);

  await page.goto('./#/civ/Wei#formations');
  const firstUnit = section.locator('.formation-entity').first();
  const href = await firstUnit.getAttribute('href');
  expect(href).toContain('/unit/');
  await firstUnit.click();
  await expect(page).toHaveURL(/#\/unit\/\d+\?civ=Wei/);
  await page.goBack();
  await expect(page.locator('#formations')).toBeVisible();
  await expect(page.locator('#formations .formation-card')).toHaveCount(1);
  await expectNoErrors(page, errors);
});

test('Issue 1758 双实算链接进入有效 PK 与生产页面', async ({ page }) => {
  const errors = watch(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  for (const civ of ['Wei', 'Franks', 'Vietnamese', 'Saxons']) {
    await page.goto(`./#/civ/${civ}#formations`);
    const section = page.locator('#formations');
    await expect(section.locator('.formation-action')).toHaveCount(2);
    await section.getByRole('link', { name: /单位 PK 实算/ }).click();
    await expect(page).toHaveURL(/#\/duel\?/);
    await expect(page.locator('#duel')).toBeVisible();
    await expect(page.locator('body')).not.toContainText('参数无效');
    await page.goBack();
    await expect(section.locator('.formation-card')).toHaveCount(1);
    await section.getByRole('link', { name: /持续生产测算/ }).click();
    await expect(page).toHaveURL(/#\/production\?/);
    await expect(page.locator('#production, main')).toBeVisible();
    await expect(page.locator('body')).not.toContainText('参数无效');
  }
  await expectNoErrors(page, errors);
});

test('Issue 1758 390px 单列紧凑布局与单行双按钮', async ({ page }) => {
  const errors = watch(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./#/civ/Vietnamese#formations');
  const section = page.locator('#formations');
  await expect(section.getByRole('tab')).toHaveCount(3);
  await expect(section).toContainText('机动主路 · 轻骑＋藤弓');
  const actions = section.locator('.formation-action');
  await expect(actions).toHaveCount(2);
  const first = await actions.nth(0).boundingBox();
  const second = await actions.nth(1).boundingBox();
  expect(first!.width).toBeGreaterThanOrEqual(44);
  expect(first!.height).toBeGreaterThanOrEqual(44);
  expect(Math.round(first!.y)).toBe(Math.round(second!.y));
  await expectNoErrors(page, errors);
});
