import { expect, test, type Page } from '@playwright/test';

const RETIRED_HASHES = [
  '#/matchup',
  '#matchup',
  '#/matchup?me=Franks&opp=Britons&pair=explicit',
  '#/matchup/scouting',
  '#/matchup/mixed-army',
  '#/matchup/castle-defense',
  '#/scouting?ops1754=1',
  '#/mixed-army?ops1754=1',
  '#/castle-defense?ops1754=1',
] as const;

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return errors;
}

function hashParams(url: string): URLSearchParams {
  const hash = new URL(url).hash;
  const idx = hash.indexOf('?');
  return new URLSearchParams(idx >= 0 ? hash.slice(idx + 1) : '');
}

test('#1754 7 条退役 hash 入口与旧参数统一 replace 落干净首页，零报错', async ({ page }) => {
  const errors = watchErrors(page);
  for (const hash of RETIRED_HASHES) {
    await page.goto('./#/civs');
    await expect(page.locator('#list')).toBeVisible();
    const lenBefore = await page.evaluate(() => history.length);
    await page.goto(`./${hash}`);
    await expect(page.locator('#home')).toBeVisible();
    await expect(page).toHaveURL(/#\/$/);
    // replace 跳转后后退应直接回到上一个有效页 /civs，不卡在退役重定向
    await page.goBack();
    await expect(page).toHaveURL(/#\/civs$/);
    expect(await page.evaluate(() => history.length)).toBeLessThanOrEqual(lenBefore + 1);
  }
  expect(errors).toEqual([]);
});

test('#1754 未登记子路径与拼写错误落 404，面包屑收口首页、工具不高亮且建议不含已删 4 页', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  for (const badPath of ['/matchup/ops1754-unknown', '/mathcup']) {
    await page.goto(`./#${badPath}`);
    await expect(page.getByRole('heading', { level: 1, name: '找不到该页', exact: true })).toBeVisible();
    const crumbs = page.locator('nav.crumbs');
    await expect(crumbs.getByRole('link', { name: '首页', exact: true })).toHaveCount(1);
    await expect(crumbs).not.toContainText('对局助手');
    const toolsBtn = page.getByRole('button', { name: '工具', exact: true });
    await expect(toolsBtn).not.toHaveClass(/\bon\b/);
    await expect(toolsBtn).not.toHaveAttribute('aria-current', 'page');
    const suggestions = page.locator('.not-found-suggestions a');
    const hrefs = await suggestions.evaluateAll((nodes) => nodes.map((n) => n.getAttribute('href') ?? ''));
    for (const href of hrefs) {
      expect(href).not.toMatch(/\/(matchup|scouting|mixed-army|castle-defense)(\/|$|\?)/);
    }
  }
  expect(errors).toEqual([]);
});

test('#1754 首页核心入口 1280 四列单行、390 为 2x2、360 单列且零横向溢出', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/');
  const items = page.locator('.home-core-card');
  await expect(items).toHaveCount(4);
  await expect(items.locator('.home-core-title')).toHaveText(['文明', '单位', '生产与费用', '文明对比']);
  const desktopBoxes = await items.evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect()));
  expect(new Set(desktopBoxes.map((b) => Math.round(b.top))).size).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./#/');
  await expect(items).toHaveCount(4);
  const tabletBoxes = await items.evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect()));
  expect(Math.abs(tabletBoxes[0]!.top - tabletBoxes[1]!.top)).toBeLessThanOrEqual(2);
  expect(Math.abs(tabletBoxes[2]!.top - tabletBoxes[3]!.top)).toBeLessThanOrEqual(2);
  expect(tabletBoxes[2]!.top).toBeGreaterThan(tabletBoxes[0]!.bottom - 1);
  expect(Math.abs(tabletBoxes[0]!.width - tabletBoxes[1]!.width)).toBeLessThanOrEqual(2);
  expect(Math.abs(tabletBoxes[2]!.width - tabletBoxes[3]!.width)).toBeLessThanOrEqual(2);

  await page.setViewportSize({ width: 360, height: 844 });
  await page.goto('./#/');
  await expect(items).toHaveCount(4);
  const mobileBoxes = await items.evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect()));
  expect(new Set(mobileBoxes.map((b) => Math.round(b.left))).size).toBe(1);
  for (let index = 1; index < mobileBoxes.length; index++) expect(mobileBoxes[index]!.top).toBeGreaterThan(mobileBoxes[index - 1]!.bottom - 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('#1754 全局搜索空态 5 项、已删 4 页零命中、保留混编对战与匈奴 Scouting 加成', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/');
  await page.getByRole('button', { name: '全局搜索', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '全局搜索' });
  const input = dialog.getByRole('combobox');

  await expect(dialog.locator('[role="option"]')).toHaveCount(6);
  await expect(dialog.locator('[role="option"] .cmdk-t b')).toHaveText(['沙盘', '单位 PK', '生产与费用', '科技模拟器', '文明对比', '文明']);

  const retiredTitles = new Set(['对局助手', '侦察情报辨析卡', '混兵情境卡', '城堡前置应对']);
  for (const query of ['对局助手', '侦察辨析', '混兵情境', '城堡前置应对', 'hunbingqingjing', 'cbqzyd']) {
    await input.fill(query);
    const titles = await dialog.locator('[role="option"] .cmdk-t b').allTextContents();
    for (const title of titles) expect(retiredTitles.has(title.trim()), `${query} -> ${title}`).toBe(false);
  }

  await input.fill('混编');
  const mixOption = dialog.locator('[role="option"]').filter({ hasText: '混编对战' }).first();
  await expect(mixOption).toBeVisible();
  await mixOption.click();
  await expect(page).toHaveURL(/#\/duel\?m=mix/);

  await page.getByRole('button', { name: '全局搜索', exact: true }).click();
  const dialog2 = page.getByRole('dialog', { name: '全局搜索' });
  const input2 = dialog2.getByRole('combobox');
  await input2.fill('Scouting');
  const scoutingOptions = dialog2.locator('[role="option"]');
  await expect(scoutingOptions.first()).toBeVisible();
  const scoutingTitles = await dialog2.locator('[role="option"] .cmdk-t b').allTextContents();
  for (const title of scoutingTitles) expect(retiredTitles.has(title.trim()), `Scouting -> ${title}`).toBe(false);
  const hunsOption = scoutingOptions.filter({ hasText: /匈奴|Scouting/ }).first();
  await expect(hunsOption).toBeVisible();
  await hunsOption.click();
  await expect(page).toHaveURL(/#\/civ\/Huns\/bonus\//);
  expect(errors).toEqual([]);
});

test('#1754 保留页携带退役参数时保持核心复算/上下文，不显示回对局助手或空 nav', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 900 });

  // 1. /duel 保留 a/b/m 复算并由 canon 清洗 me/opp/practice
  await page.goto('./#/duel?a=4.Mongols.2..&b=74.Chinese.2..&m=1&me=Mongols&opp=Chinese');
  await expect(page.locator('#duel-res')).toBeVisible();
  await expect(page.getByRole('navigation', { name: '对阵相关入口' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /回对局助手/ })).toHaveCount(0);
  await expect
    .poll(() => {
      const q = hashParams(page.url());
      return { a: q.get('a'), b: q.get('b'), m: q.get('m'), me: q.has('me'), opp: q.has('opp') };
    })
    .toEqual({ a: '4.Mongols.2.', b: '74.Chinese.2.', m: '1', me: false, opp: false });

  await page.goto('./#/duel?a=93.Teutons.2..&b=448.Japanese.2..&m=n&na=2&nb=3&practice=Teutons.Japanese.scouts');
  await expect(page.locator('#duel-res')).toBeVisible();
  await expect(page.getByRole('navigation', { name: '对阵相关入口' })).toHaveCount(0);
  await expect
    .poll(() => {
      const q = hashParams(page.url());
      return { a: q.get('a'), b: q.get('b'), m: q.get('m'), practice: q.has('practice') };
    })
    .toEqual({ a: '93.Teutons.2.', b: '448.Japanese.2.', m: 'n', practice: false });

  // 2. /builds 纯退役参数无空 nav；带 civ 或 bo 保留文明芯片与「查看全部开局」（承接原 siteLinking520）
  await page.goto('./#/builds?from=matchup');
  await expect(page.locator('#builds')).toBeVisible();
  await expect(page.locator('main nav[aria-label="对阵相关入口"]')).toHaveCount(0);

  await page.goto('./#/builds?civ=Mongols&from=matchup&opp=Chinese');
  const buildNav = page.locator('main nav[aria-label="对阵相关入口"]');
  await expect(buildNav).toHaveCount(0);
  await expect(page.locator('nav.ctx-bar')).toHaveCount(0);
  await expect(page.getByRole('link', { name: '查看蒙古详情' })).toHaveAttribute('href', '#/civ/Mongols');
  await expect(page.getByRole('link', { name: /回对局助手/ })).toHaveCount(0);

  await page.goto('./#/builds?bo=scouts-18&civ=Mongols');
  await expect(buildNav).toHaveCount(1);
  await expect(buildNav.getByRole('link', { name: '蒙古', exact: true })).toHaveAttribute('href', '#/civ/Mongols');
  await expect(buildNav.getByRole('link', { name: '查看全部开局', exact: true })).toHaveAttribute('href', '#/sandbox?civ=Mongols');
  await expect(buildNav.getByRole('link', { name: /回对局助手/ })).toHaveCount(0);

  // 3. /unit 与 /tech 忽略退役参数且无空 nav；拆建筑单位保留「算拆建筑」入口
  await page.goto('./#/unit/1258?civ=Mongols&me=Mongols&opp=Chinese');
  await expect(page.locator('#unit h1')).toBeVisible();
  await expect(page.getByRole('link', { name: /回对局助手/ })).toHaveCount(0);
  await expect(page.getByTestId('unit-siege-entry')).toBeVisible();

  await page.goto('./#/unit/4?civ=Mongols&me=Mongols&opp=Chinese');
  await expect(page.locator('#unit h1')).toBeVisible();
  await expect(page.getByRole('link', { name: /回对局助手/ })).toHaveCount(0);
  await expect(page.locator('#unit nav[aria-label="本页相关工具"]')).toHaveCount(0);

  await page.goto('./#/unit/125?me=Mongols&opp=Chinese');
  await expect(page.locator('#unit h1')).toBeVisible();
  await expect(page.locator('#unit nav[aria-label="本页相关工具"]')).toHaveCount(0);

  await page.goto('./#/tech/22?civ=Mongols&me=Mongols&opp=Chinese');
  await expect(page.locator('#tech h1')).toBeVisible();
  await expect(page.locator('#tech nav[aria-label="文明相关入口"] a[href="#/civ/Mongols"]')).toHaveCount(1);
  await expect(page.getByRole('link', { name: /回对局助手/ })).toHaveCount(0);

  await page.goto('./#/tech/22?me=Mongols&opp=Chinese');
  await expect(page.locator('#tech h1')).toBeVisible();
  await expect(page.locator('#tech nav[aria-label="文明相关入口"]')).toHaveCount(0);
  await expect(page.locator('#tech nav[aria-label="对阵相关入口"]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('#1754 蔷琵对照卡核心链路保留，且地图页不含战术卡与 /matchup/castle-defense 链接', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 900 });

  // 蔷琵参考卡在单位页与 PK 页均正常渲染
  await page.goto('./#/unit/2552?civ=Muisca');
  await expect(page.locator('[data-champi-preset]').first()).toBeVisible();

  await page.goto('./#/duel?a=2552.Muisca.3.f.&b=38.Franks.3.f.&m=1');
  await expect(page.locator('#duel-res')).toBeVisible();
  await expect(page.locator('[data-champi-preset]').first()).toBeVisible();

  // #1757 已下线手写地图战术库，竞技场与游牧均无战术卡与 /matchup/castle-defense 链接
  for (const mapId of ['arena', 'nomad']) {
    await page.goto(`./#/maps?map=${mapId}`);
    await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', mapId);
    await expect(page.locator('[data-tactic-id]')).toHaveCount(0);
    await expect(page.locator('a[href*="castle-defense"]')).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});
