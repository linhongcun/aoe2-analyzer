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

test('Issue 1857 西西里双路线页签、城楼支点与旧新锚点（1280 & 360）', async ({ page }) => {
  const errors = watch(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/civ/Sicilians#formations');
  const section = page.locator('#formations');
  await expect(section.getByRole('tab')).toHaveCount(2);
  await expect(section.getByRole('tab', { selected: true })).toContainText('精锐萨金特卫兵＋前线城楼＋轻骑兵＋巨投');
  await expect(section).toContainText('轻型骑兵');
  await expect(section).toContainText('关键支点');
  await expect(section).toContainText('城楼');
  await expect(section).toContainText('前推衍生高度依赖石源');
  await expect(section).not.toContainText('共用城堡生产队列');

  const mainDonjon = section.locator('#formation-sicilians-serjeant-light-cavalry-building-1665');
  await expect(mainDonjon).toBeVisible();
  expect(await mainDonjon.getAttribute('href')).toContain('/building/1665?civ=Sicilians');

  const mainUnit = section.locator('#formation-sicilians-serjeant-light-cavalry-unit-1661');
  await expect(mainUnit).toBeVisible();
  expect(await mainUnit.getAttribute('href')).toContain('/unit/1661?civ=Sicilians');
  await mainUnit.click();
  await expect(page).toHaveURL(/#\/unit\/1661\?civ=Sicilians/);
  await page.goBack();
  await expect(page.locator('#formation-sicilians-serjeant-light-cavalry-unit-1661')).toBeFocused();

  await section.getByRole('link', { name: /持续生产测算/ }).click();
  await expect(page).toHaveURL(/#\/production\?/);
  await expect(page.getByTestId('production-page')).toBeVisible();
  await expect(page.locator('body')).not.toContainText('参数无效');
  const prodRows = page.getByTestId('production-row');
  await expect(prodRows).toHaveCount(3);
  await expect(prodRows.nth(0).getByLabel('需求 1 建筑', { exact: true })).toHaveValue('1665');
  await expect(prodRows.nth(1).getByLabel('需求 2 建筑', { exact: true })).toHaveValue('101');
  await expect(prodRows.nth(2).getByLabel('需求 3 建筑', { exact: true })).toHaveValue('82');
  await expect(page.getByRole('checkbox', { name: '征招' })).not.toBeChecked();
  await page.goBack();
  await expect(section.locator('.formation-card')).toHaveCount(1);

  await section.getByRole('link', { name: /单位 PK 实算/ }).click();
  await expect(page).toHaveURL(/#\/duel\?.*m=mix/);
  await expect(page.locator('#duel')).toBeVisible();
  await expect(page.locator('body')).not.toContainText('参数无效');
  await expect(page.locator('#duel')).toContainText('精锐萨金特卫兵（城楼）');
  await page.goBack();
  await expect(section.locator('.formation-card')).toHaveCount(1);

  await section.getByRole('tab').nth(1).click();
  await expect(section.getByRole('tab', { selected: true })).toContainText('前线城楼＋劲弩手＋轻型骑兵');
  await expect(section).toContainText('主力兵种');
  await expect(section).toContainText('劲弩手');
  await expect(section).toContainText('轻型骑兵');
  await expect(section).toContainText('关键支点');
  await expect(section).toContainText('城楼');
  await expect(section).toContainText('核心短板');
  await expect(section.locator('.formation-action')).toHaveCount(2);
  const donjon = section.locator('#formation-sicilians-donjon-arbalester-light-cavalry-building-1665');
  await expect(donjon).toBeVisible();
  expect(await donjon.getAttribute('href')).toContain('/building/1665?civ=Sicilians');

  await page.goto('./#/civ/Sicilians#formation-sicilians-donjon-arbalester-light-cavalry');
  await expect(section.getByRole('tab', { selected: true })).toContainText('前线城楼＋劲弩手＋轻型骑兵');
  await expect(page.locator('#formation-sicilians-donjon-arbalester-light-cavalry')).toBeVisible();

  await page.goto('./#/civ/Sicilians#formation-sicilians-serjeant-light-cavalry');
  await expect(section.getByRole('tab', { selected: true })).toContainText('精锐萨金特卫兵＋前线城楼＋轻骑兵＋巨投');
  await expect(page.locator('#formation-sicilians-serjeant-light-cavalry')).toBeVisible();

  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('./#/civ/Sicilians#formations');
  await expect(section.getByRole('tab')).toHaveCount(2);
  await expect(section).toContainText('城楼');
  await section.getByRole('tab').nth(1).click();
  await expect(section.getByRole('tab', { selected: true })).toContainText('前线城楼＋劲弩手＋轻型骑兵');
  await expect(section).toContainText('城楼');
  await expectNoErrors(page, errors);
});

test('Issue 1857 西西里驻军与含征招双线深链可复开', async ({ page }) => {
  const errors = watch(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  const garrisonBase = './#/building/1665?tab=garrison&gv=2&civ=Sicilians&age=4&gtechs=199,200,201,47,608&army=';
  const cases = [
    { army: '', total: '3', extra: '0', used: '0' },
    { army: '492:10:e', total: '11', extra: '8', used: '10' },
    { army: '492:6:e,83:4:e', total: '11', extra: '8', used: '10' },
    { army: '492:5:e,83:5:e', total: '10', extra: '7', used: '10' },
  ];
  for (const item of cases) {
    await page.goto(`${garrisonBase}${item.army}`);
    await expect(page.getByTestId('garrison-preview')).toBeVisible();
    await expect(page.locator('body')).not.toContainText('参数无效');
    await expect(page.getByTestId('garrison-base')).toHaveText('3');
    await expect(page.getByTestId('garrison-extra')).toHaveText(item.extra);
    await expect(page.getByTestId('garrison-total')).toHaveText(item.total);
    await expect(page.getByTestId('garrison-used')).toHaveText(item.used);
    await expect(page.getByTestId('garrison-preview')).toContainText('12 箭');
  }

  await page.goto('./#/production?civ=Sicilians&age=4&walk=3&farm=1&techs=13,14,47,55,182,202,203,213,249,278,279,315,373&rows=546:101:1,492:87:1');
  await expect(page.getByTestId('production-page')).toBeVisible();
  await expect(page.locator('body')).not.toContainText('参数无效');
  await expect(page.locator('.production-errors')).toHaveCount(0);
  const rows = page.getByTestId('production-row');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('轻型骑兵');
  await expect(rows.nth(0)).toContainText('食物 212.8/分钟');
  await expect(rows.nth(1)).toContainText('劲弩手');
  await expect(rows.nth(1)).toContainText('木材 73.89/分钟；黄金 133/分钟');
  await expectNoErrors(page, errors);
});

test('Issue 1860 条顿四路线页签、新旧锚点与 360px 无溢出', async ({ page }) => {
  const errors = watch(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/civ/Teutons#formations');
  const section = page.locator('#formations');
  await expect(section.getByRole('tab')).toHaveCount(4);

  await section.getByRole('tab').nth(3).click();
  await expect(section.getByRole('tab', { selected: true })).toContainText('火枪驻塔');
  await expect(section).toContainText('必配主力');
  await expect(section).toContainText('火枪手');
  await expect(section).toContainText('择一搭档');
  await expect(section).toContainText('方案 1');
  await expect(section).toContainText('重装骑士');
  await expect(section).toContainText('方案 2');
  await expect(section).toContainText('游侠');
  await expect(section).toContainText('关键支点');
  await expect(section).toContainText('大型箭塔');
  await expect(section).toContainText('核心短板');
  await expect(section).toContainText('无轻骑且缺畜牧');
  await expect(section.locator('.formation-action')).toHaveCount(2);
  const keep = section.locator('#formation-teutons-handcannon-tower-heavy-cavalry-building-235');
  await expect(keep).toBeVisible();
  expect(await keep.getAttribute('href')).toContain('/building/235?civ=Teutons');

  const anchors = [
    ['teutons-paladin-skirmisher', '游侠＋精锐掷矛手'],
    ['teutons-halberdier-handcannon', '长戟兵＋火枪手'],
    ['teutons-elite-knight-skirmisher', '精锐条顿骑士＋精锐掷矛手'],
    ['teutons-handcannon-tower-heavy-cavalry', '火枪驻塔＋已有重骑'],
  ] as const;
  for (const [id, title] of anchors) {
    await page.goto(`./#/civ/Teutons#formation-${id}`);
    await expect(section.getByRole('tab', { selected: true })).toContainText(title);
    await expect(page.locator(`#formation-${id}`)).toBeVisible();
  }

  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('./#/civ/Teutons#formation-teutons-handcannon-tower-heavy-cavalry');
  await expect(section.getByRole('tab')).toHaveCount(4);
  await expect(section.getByRole('tab', { selected: true })).toContainText('火枪驻塔');
  await expect(section).toContainText('大型箭塔');
  await expect(section.locator('.formation-action')).toHaveCount(2);
  await expectNoErrors(page, errors);
});
