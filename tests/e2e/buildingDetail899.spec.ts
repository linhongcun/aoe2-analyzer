// #899 建筑详情。只覆盖规格点名的行为和 82/84/87 有限代表页，不是 38 座建筑验收，也不证明静态结构图。
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const patchBuild = (JSON.parse(readFileSync(new URL('../../data/sources/data_sources.json', import.meta.url), 'utf8')) as { patch: { build: number } }).patch
  .build;

async function open(page: Page, hash: string) {
  await page.goto('./#' + hash);
  await expect(page.locator('#building h1')).toBeVisible();
}

async function setTheme(page: Page, value: 'light' | 'dark') {
  await page.evaluate((next) => localStorage.setItem('aoe2-theme', next), value);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', value);
}

test('默认未指定文明停在概览，无效文明不回退，仅文明不进模拟', async ({ page }) => {
  await open(page, '/building/82');
  await expect(page.locator('#building')).toHaveAttribute('data-view', 'overview');
  await expect(page.locator('#building-civ')).toHaveAttribute('data-value', '');
  await expect(page.locator('[data-t="civ-scope"]')).toContainText('全文明目录并集');
  await expect(page.locator('#sim')).toHaveCount(0);
  await expect(page.locator('[data-stat="hp"] [data-t="stat-value"]')).toHaveText('4800');
  await expect(page.locator('[data-t="catalog-cost"]')).toContainText('650');
  await expect(page.locator('[data-t="catalog-cost"] img[title="木材"]')).toHaveCount(0);
  await expect(page.locator('[data-t="panel-time"]')).toContainText('面板工期');
  await expect(page.locator('[data-t="panel-time"]')).toContainText('200秒');
  await expect(page.locator('[data-t="panel-time"]')).toContainText('不是多人施工里的村民工时');
  await expect(page.locator('[data-t="building-dlc"]')).toContainText('国王时代');
  await expect(page.locator('[data-t="building-dlc"]')).toContainText('1999');
  await expect(page.locator('[data-t="building-mark"]')).toHaveCount(0);
  await expect(page.locator('#building')).not.toContainText('文明独特');
  await expect(page.locator('#building')).not.toContainText('暂未计算');
  await expect(page.locator('#building')).not.toContainText('在现网打开');

  await open(page, '/building/82?civ=Britons');
  await expect(page.locator('#building')).toHaveAttribute('data-view', 'overview');
  await expect(page.locator('#sim')).toHaveCount(0);
  await expect(page.locator('[data-t="civ-scope"]')).toContainText('生产与研究默认只列不列颠的目录条目');

  await open(page, '/building/1251?civ=Franks');
  await expect(page.locator('#building-civ')).toHaveAttribute('data-value', '');
  await expect(page.locator('[data-t="civ-scope"]')).toContainText('法兰克没有这座建筑');
  await expect(page.locator('#building h1')).toContainText('营垒');
  await expect(page.locator('[data-t="building-mark"]')).toHaveText('独特建筑');
  await expect(page.locator('#sim')).toHaveCount(0);

  await open(page, '/building/1251?civ=Franks&tab=sim');
  await expect(page.locator('[data-t="sim-needs-civ"]')).toBeVisible();
  await expect(page.locator('#sim .simtab')).toHaveCount(0);
  await expect(page).toHaveURL(/civ=Franks/);
  await expect(page.locator('#building')).not.toContainText('暂未计算');
});

test('未指定文明按全文明共计数，选文明后默认只列可用且支持查看全部', async ({ page }) => {
  await open(page, '/building/82');
  const count = page.locator('#building-prod [data-t="catalog-count"]');
  await expect(count).toContainText('全文明共');
  await expect(count).not.toContainText('并集');
  await expect(count).not.toContainText('当前显示');
  const total = Number(await count.getAttribute('data-total'));
  expect(total).toBeGreaterThan(0);
  expect(total).not.toBe(118);
  await expect(page.locator('#building-prod input[type="checkbox"]')).toHaveCount(0);
  await expect(page.locator('#building-prod [data-t="catalog-unknown"]')).toHaveCount(0);

  await open(page, '/building/87?civ=Franks');
  const rangeCount = page.locator('#building-prod [data-t="catalog-count"]');
  const rangeTotal = Number(await rangeCount.getAttribute('data-total'));
  const rangeAvailable = Number(await rangeCount.getAttribute('data-available'));
  expect(rangeTotal).not.toBe(20);
  expect(rangeAvailable).toBeLessThan(rangeTotal);
  const genitour = page.locator('#building-prod a.ulink', { hasText: '标枪骑兵' });
  await expect(page.locator('#building-prod').getByRole('link', { name: '步弓手', exact: true })).toBeVisible();
  await expect(genitour).toHaveCount(0);
  await expect(page.locator('#building-prod [data-t="catalog-row"][data-membership="out"]')).toHaveCount(0);
  await expect(page.locator('#building-prod [data-t="catalog-row"][data-membership="unknown"]')).toHaveCount(0);

  const toggle = page.locator('#building-prod [data-t="catalog-scope-toggle"]');
  await toggle.click();
  await expect(genitour).toBeVisible();
  await expect(page.locator('#building-prod [data-t="catalog-row"]', { hasText: '标枪骑兵' })).toContainText('目录不含');
  await expect(toggle).toHaveText('仅看法兰克可用');
  await toggle.click();
  await expect(genitour).toHaveCount(0);

  await page.locator('#building-prod input[type="search"]').fill('qishe');
  await page.locator('#building-prod [data-t="catalog-all-matches"]').click();
  await expect(page.locator('#building-prod').getByRole('link', { name: '骑射手', exact: true })).toBeVisible();
  await expect(page.locator('#building-prod').getByRole('link', { name: '步弓手', exact: true })).toHaveCount(0);

  await page.locator('#building-civ').click();
  await expect.poll(async () => page.locator('.cp-panel [role="option"]').count()).toBeGreaterThan(40);
  await page.keyboard.press('Escape');
});

test('施工入口、攻击组和官方区域标记', async ({ page }) => {
  await open(page, '/building/82');
  await expect(page.locator('[data-t="construction-note"]')).toHaveCount(0);
  await expect(page.locator('[data-t="construction-needs-civ"]')).toHaveText('先选择文明。');
  await expect(page.locator('[data-t="panel-time"]')).not.toContainText('预填目录时代');
  await expect(page.locator('[data-t="construction-entry"]')).toHaveCount(0);
  await expect(page.locator('[data-stat="atk"]')).toContainText('11');
  await expect(page.locator('[data-stat="rng"]')).toContainText('最小射程');
  await expect(page.locator('[data-stat="rng"]')).toContainText('1');
  await expect(page.getByTestId('building-siege-entry')).toBeVisible();

  await page.locator('#building-civ').click();
  await page.locator('.cp-panel .cp-q').fill('Franks');
  await page.locator('.cp-panel [data-civ="Franks"]').click();
  await expect(page.locator('[data-t="construction-entry-block"] [data-t="construction-note"]')).toHaveText(
    '施工预填目录时代，非解锁条件；回血以当前文明直达有效计算态。',
  );
  await expect(page.getByTestId('building-healing-entry')).toHaveAttribute('href', '#/garrison-healing?from=building&b=82&civ=Franks');
  const href = await page.locator('[data-t="construction-entry"]').getAttribute('href');
  expect(href).toContain('cv=1');
  expect(href).toContain('civ=Franks');
  expect(href).toContain('building=82');
  expect(href).toContain('age=3');
  expect(href).toContain('builders=4');
  expect(href).not.toContain('civ=Armenians');

  // 点击城堡就地「算驻军回血」直达有效未锁定计算态并规范化为 hv=1，单步后退直回建筑详情
  await page.getByTestId('building-healing-entry').click();
  await expect(page.getByTestId('garrison-healing-page')).toBeVisible();
  await expect(page.getByTestId('healing-link-error')).toHaveCount(0);
  await expect(page.getByTestId('healing-result')).toHaveAttribute('data-status', 'valid');
  await expect.poll(() => new URL(page.url()).hash).toMatch(/^#\/garrison-healing\?hv=1&b=82&civ=Franks&/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/building\/82\?civ=Franks$/);

  await open(page, '/building/84');
  await expect(page.locator('[data-stat="atk"]')).toHaveCount(0);
  await expect(page.locator('[data-stat="ma"]')).toContainText('1');
  await expect(page.locator('[data-stat="pa"]')).toContainText('8');
  await expect(page.locator('[data-t="market-fees"]')).toBeVisible();
  await expect(page.getByTestId('building-siege-entry')).toHaveCount(0);
  await expect(page.getByTestId('building-healing-entry')).toHaveCount(0);
  await expect(page.locator('[data-t="building-mark"]')).toHaveCount(0);

  // 零治疗速率驻军宿主（市场 84、船坞 45、攻城武器厂 49）选中文明后亦不显示「算驻军回血」
  for (const zeroId of [84, 45, 49]) {
    await open(page, `/building/${zeroId}?civ=Britons`);
    await expect(page.getByTestId('building-healing-entry')).toHaveCount(0);
    await expect(page.locator('[data-t="construction-note"]')).toHaveText('施工预填目录时代，非解锁条件。');
  }

  await open(page, '/building/12');
  await expect(page.locator('[data-stat="atk"]')).toHaveCount(0);
  await expect(page.locator('[data-stat="ma"]')).toContainText('0');
  await expect(page.locator('[data-stat="hp"] [data-t="stat-value"]')).toHaveText('1200');

  await open(page, '/building/109');
  await expect(page.locator('[data-stat="atk"]')).toBeVisible();
  await expect(page.locator('[data-stat="rng"]')).toContainText('最小射程');
  await expect(page.locator('[data-stat="rng"]')).toContainText('0');

  await open(page, '/building/1665');
  await expect(page.locator('[data-stat="atk"]')).toContainText('0');
  await expect(page.locator('[data-stat="rng"]')).toBeVisible();
  await expect(page.locator('[data-stat="rof"]')).toBeVisible();

  await open(page, '/building/1754');
  await expect(page.locator('[data-t="building-mark"]')).toHaveText('区域建筑');
});

test('旧查询定位到概览，工作区保留参数，非宿主驻军回到概览', async ({ page }) => {
  await open(page, '/building/87?tab=prod&age=2&techs=437&cmp=Britons');
  const header = await page.locator('header.topbar').boundingBox();
  const title = await page.locator('#building-prod h2').boundingBox();
  expect(title!.y).toBeGreaterThanOrEqual(header!.y + header!.height - 1);
  await expect(page.locator('#building')).toHaveAttribute('data-view', 'overview');

  await page.getByRole('button', { name: '打开科技模拟器', exact: true }).click();
  await expect(page).toHaveURL(/tab=sim/);
  await expect(page).toHaveURL(/age=2/);
  await expect(page).toHaveURL(/techs=437/);
  await expect(page).toHaveURL(/cmp=Britons/);
  await expect(page.locator('[data-t="sim-needs-civ"]')).toBeVisible();
  await page.getByRole('button', { name: '返回概览', exact: true }).click();
  await expect(page).toHaveURL(/tab=ov/);
  await expect(page).toHaveURL(/techs=437/);
  await expect(page).toHaveURL(/cmp=Britons/);

  await open(page, '/building/87?tab=tech&civ=Britons&age=2&techs=437&cmp=Franks');
  await expect(page.locator('#building-tech h2')).toBeInViewport();
  await page.getByRole('button', { name: '打开科技模拟器', exact: true }).click();
  await expect(page.locator('#simciv')).toHaveAttribute('data-value', 'Britons');
  await expect(page.locator('#simage')).toHaveAttribute('data-value', '2');
  await expect(page.locator('[data-t="sim-headings"]')).toContainText('当前设置下的近似模拟值');
  await expect(page.locator('.simtab th').nth(1)).toHaveText('目录基础');
  await expect(page.locator('.simtab th').nth(2)).toHaveText('当前设置下的近似模拟值');

  await open(page, '/building/82?tab=history');
  await expect(page.locator('#building')).toHaveAttribute('data-view', 'overview');
  await expect(page.locator('#building-history')).toBeVisible();
  await expect(page.locator('#building-history [data-testid="entity-history"]')).toBeVisible();
  await expect(page.getByRole('tab', { name: '更新历史' })).toHaveCount(0);
  const history = await page.locator('#building-history').boundingBox();
  const bar = await page.locator('header.topbar').boundingBox();
  expect(history!.y).toBeGreaterThanOrEqual(bar!.y + bar!.height - 1);

  await open(page, '/building/103?tab=garrison&age=2&techs=1&cmp=Britons');
  await expect(page).toHaveURL(/tab=ov/);
  await expect(page).toHaveURL(/age=2/);
  await expect(page).toHaveURL(/techs=1/);
  await expect(page).toHaveURL(/cmp=Britons/);
  await expect(page.locator('#building-garrison')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '配置驻军预览', exact: true })).toHaveCount(0);
});

test('已选文明时模拟器给出引擎结果，驻军不是空页', async ({ page }) => {
  await open(page, '/building/82?tab=sim&civ=Britons');
  await expect(page.locator('#sim .simtab')).toBeVisible();
  await expect(page.locator('#building')).not.toContainText('暂未计算');
  await page.getByRole('button', { name: '满科技' }).click();
  await expect(page.locator('.simtab tr').nth(1).locator('td').nth(2)).toHaveText('7027.68');
  await expect(page).toHaveURL(/civ=Britons/);
  await expect(page).toHaveURL(/techs=\d/);

  await open(page, '/building/109?tab=garrison&civ=Britons&age=4');
  await expect(page.getByTestId('garrison-result')).toBeVisible();
  await expect(page.locator('#building')).not.toContainText('暂未计算');
});

test('#1453 建筑科技模拟器继承目录基础类别加成并精确计算加热射击', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  // 大型箭塔 235（中国 + 加热射击 380）：船只 8 +10 → 18，保留长矛兵 2、骆驼 1，过滤显式 0 所有建筑
  await open(page, '/building/235?civ=Chinese&age=4&tab=sim&techs=380');
  const keepRows = page.locator('#sim .bonustab tbody tr');
  await expect(keepRows).toHaveCount(4);
  await expect(keepRows.nth(1)).toContainText('对 长矛兵');
  await expect(keepRows.nth(1).locator('td').nth(2)).toHaveText('2');
  await expect(keepRows.nth(2)).toContainText('对 船只');
  await expect(keepRows.nth(2).locator('td').nth(1)).toContainText('8');
  await expect(keepRows.nth(2).locator('td').nth(1)).toContainText('+10');
  await expect(keepRows.nth(2).locator('td').nth(2)).toHaveText('18');
  await expect(keepRows.nth(3)).toContainText('对 骆驼');
  await expect(keepRows.nth(3).locator('td').nth(2)).toHaveText('1');
  await expect(page.locator('#sim .bonustab')).not.toContainText('所有建筑');

  // 炮塔 236（中国 + 加热射击 380）：船只 40 +50 → 90，保留骆驼 1
  await open(page, '/building/236?civ=Chinese&age=4&tab=sim&techs=380');
  const bbtRows = page.locator('#sim .bonustab tbody tr');
  await expect(bbtRows).toHaveCount(3);
  await expect(bbtRows.nth(1)).toContainText('对 船只');
  await expect(bbtRows.nth(1).locator('td').nth(1)).toContainText('40');
  await expect(bbtRows.nth(1).locator('td').nth(1)).toContainText('+50');
  await expect(bbtRows.nth(1).locator('td').nth(2)).toHaveText('90');
  await expect(bbtRows.nth(2)).toContainText('对 骆驼');
  await expect(bbtRows.nth(2).locator('td').nth(2)).toHaveText('1');

  // 马来巨港 1189（加热射击 380 + 帝王 Tech 103 对船 +1，Issue 1518）：船只 3 +5 → 8，保留骆驼 1
  await open(page, '/building/1189?civ=Malay&age=4&tab=sim&techs=380');
  const harborRows = page.locator('#sim .bonustab tbody tr');
  await expect(harborRows).toHaveCount(3);
  await expect(harborRows.nth(1)).toContainText('对 船只');
  await expect(harborRows.nth(1).locator('td').nth(1)).toContainText('3');
  await expect(harborRows.nth(1).locator('td').nth(1)).toContainText('+5');
  await expect(harborRows.nth(1).locator('td').nth(2)).toHaveText('8');
  await expect(harborRows.nth(2)).toContainText('对 骆驼');
  await expect(harborRows.nth(2).locator('td').nth(2)).toHaveText('1');

  // 城堡 82（中国）：勾 380 保留长矛兵 2 且船只 0 +4 → 4；未勾 380 过滤显式 0 船只
  await open(page, '/building/82?civ=Chinese&age=4&tab=sim&techs=380');
  const castleRows = page.locator('#sim .bonustab tbody tr');
  await expect(castleRows).toHaveCount(3);
  await expect(castleRows.nth(1)).toContainText('对 长矛兵');
  await expect(castleRows.nth(1).locator('td').nth(2)).toHaveText('2');
  await expect(castleRows.nth(2)).toContainText('对 船只');
  await expect(castleRows.nth(2).locator('td').nth(1)).toContainText('0');
  await expect(castleRows.nth(2).locator('td').nth(1)).toContainText('+4');
  await expect(castleRows.nth(2).locator('td').nth(2)).toHaveText('4');
  await expect(page.locator('#sim .bonustab')).not.toContainText('冲车');

  await open(page, '/building/82?civ=Chinese&age=4&tab=sim');
  await expect(page.locator('#sim .bonustab tbody tr')).toHaveCount(2);
  await expect(page.locator('#sim .bonustab')).toContainText('对 长矛兵');
  await expect(page.locator('#sim .bonustab')).not.toContainText('对 船只');

  // Issue 1518：1665 城楼帝王勾选 380 叠 Tech 101 生效（长矛兵 2、船只 6 × 2.25 = 13.5、骆驼 1，过滤显式 0 所有建筑）
  await open(page, '/building/1665?civ=Sicilians&age=4&tab=sim&techs=380');
  const donjonRows = page.locator('#sim .bonustab tbody tr');
  await expect(donjonRows).toHaveCount(4);
  await expect(donjonRows.nth(1)).toContainText('对 长矛兵');
  await expect(donjonRows.nth(1).locator('td').nth(2)).toHaveText('2');
  await expect(donjonRows.nth(2)).toContainText('对 船只');
  await expect(donjonRows.nth(2).locator('td').nth(1)).toContainText('0');
  await expect(donjonRows.nth(2).locator('td').nth(1)).toContainText('+13.5');
  await expect(donjonRows.nth(2).locator('td').nth(2)).toHaveText('13.5');
  await expect(donjonRows.nth(3)).toContainText('对 骆驼');
  await expect(donjonRows.nth(3).locator('td').nth(2)).toHaveText('1');
  await expect(page.locator('#sim .bonustab')).not.toContainText('所有建筑');

  // 黑暗时代反例：age=1（minAge=1 未被钳制）经 UI 过滤超时代 380 且未触发 Tech 101，城楼无时代加成显示「无」（纯函数 0 × 2.25 = 0 无 NaN 由 buildingSim.test.ts 覆盖）
  await open(page, '/building/1665?civ=Sicilians&age=1&tab=sim&techs=380');
  await expect(page.locator('#sim .bonustab')).toHaveCount(0);
  await expect(page.locator('#sim .bonusbox')).toContainText('无');

  // 大型箭塔 235 各文明满科技对照：日本缺加热射击，中国不缺
  await open(page, '/building/235');
  const rank = page.locator('#building-civ-rank');
  await rank.scrollIntoViewIfNeeded();
  await expect(rank.locator('tr[data-civ="Chinese"]')).not.toContainText('加热射击');
  await rank.locator('#bcr-search').fill('日本');
  await expect(rank.locator('tr[data-civ="Japanese"]')).toContainText('加热射击');
  expect(errors).toEqual([]);
});

test('#1219 炮塔攻击与船只和骆驼加成分别显示，空表和零各自保留', async ({ page }) => {
  const attacks = page.getByRole('region', { name: '攻击明细' });
  await open(page, '/building/236');
  await expect(page.locator('#building-civ')).toHaveAttribute('data-value', '');
  await expect(attacks.locator('.bd-attack-base')).toHaveText('基础穿刺攻击120');
  await expect(attacks.locator('.bd-attack-targets > div')).toHaveText(['船只+40', '骆驼+1']);
  await expect(attacks).not.toContainText('+120');
  await expect(attacks).not.toContainText('雇佣兵');
  await expect(attacks).toContainText('类别加成不是实际伤害');
  await expect(page.locator('.bd-stat-grid [data-stat="atk"]')).toHaveCount(0);
  const base = await attacks.locator('.bd-attack-base').boundingBox();
  const extra = await attacks.locator('.bd-attack-targets').boundingBox();
  expect(base!.x + base!.width).toBeLessThan(extra!.x);

  await open(page, '/building/12');
  await expect(attacks).toContainText('目录未列出攻击项');
  await expect(attacks.locator('dd')).toHaveCount(0);
  await open(page, '/building/109');
  await expect(attacks.locator('.bd-attack-base')).toHaveText('基础穿刺攻击5');
  await expect(attacks).toContainText('仅有基础攻击');
  await expect(attacks.locator('.bd-attack-targets')).toHaveCount(0);
  await open(page, '/building/1665');
  await expect(attacks.locator('.bd-attack-base')).toHaveText('基础穿刺攻击0');
  await expect(attacks).toContainText('额外类别值均为 0');
  await expect(attacks.locator('.bd-attack-targets')).toHaveCount(0);
});

test('#1219 窄屏选中国后三阶箭塔保留目录数值与单列布局', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem('aoe2-theme', 'dark'));
  const attacks = page.getByRole('region', { name: '攻击明细' });
  for (const [id, range] of [
    [79, 5],
    [234, 7],
    [235, 8],
  ]) {
    await open(page, `/building/${id}?civ=Chinese`);
    await expect(page.locator('#building-civ')).toHaveAttribute('data-value', 'Chinese');
    await expect(page.locator('#building-core')).toContainText('目录基础值，不随所选文明变化，未计文明加成与科技');
    await expect(attacks.locator('.bd-attack-base')).toHaveText(`基础穿刺攻击${range}`);
    await expect(attacks.locator('.bd-attack-targets > div')).toHaveText(['长矛兵+2', `船只+${range}`, '骆驼+1']);
    const base = await attacks.locator('.bd-attack-base').boundingBox();
    const extra = await attacks.locator('.bd-attack-targets').boundingBox();
    expect(base!.x).toBe(extra!.x);
    expect(base!.y + base!.height).toBeLessThan(extra!.y);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  }
});

test('1280 浅色深色和 390 只看城堡市场靶场的代表页', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  for (const mode of ['light', 'dark'] as const) {
    for (const id of [82, 84, 87]) {
      await open(page, `/building/${id}`);
      await setTheme(page, mode);
      const hp = await page.locator('[data-stat="hp"]').boundingBox();
      const cost = await page.locator('[data-t="catalog-cost"]').boundingBox();
      expect(hp!.y).toBeLessThan(900);
      expect(cost!.y).toBeLessThan(900);
      await page.screenshot({ path: testInfo.outputPath(`${id}-1280-${mode}.png`), fullPage: false });
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  for (const id of [82, 84, 87]) {
    await open(page, `/building/${id}`);
    await setTheme(page, 'light');
    const hp = await page.locator('[data-stat="hp"]').boundingBox();
    expect(hp!.y).toBeLessThan(844);
    await expect(page.locator('.bd-jump')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`${id}-390-light.png`), fullPage: false });
  }
});

const armourFixtures = [
  {
    id: 82,
    name: '城堡',
    ma: '8',
    pa: '11',
    rows: [
      ['3', '穿刺', '11'],
      ['4', '近战', '8'],
      ['11', '所有建筑', '8'],
      ['21', '标准建筑', '0'],
      ['26', '城堡', '0'],
      ['31', '特殊近战', '8'],
    ],
  },
  {
    id: 117,
    name: '石墙',
    ma: '8',
    pa: '10',
    rows: [
      ['3', '穿刺', '10'],
      ['4', '近战', '8'],
      ['11', '所有建筑', '16'],
      ['13', '石质防御', '0'],
      ['21', '标准建筑', '0'],
      ['22', '城墙/城门', '0'],
      ['31', '特殊近战', '8'],
    ],
  },
];
const armourViewports = [
  { name: '1280x900', width: 1280, height: 900 },
  { name: '390x844', width: 390, height: 844 },
];

for (const building of armourFixtures) {
  for (const viewport of armourViewports) {
    test(`#1718 ${building.name} 基础护甲 ${viewport.name}`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await open(page, `/building/${building.id}`);
      const details = page.locator('#building-core .bd-armour-details');
      const summary = details.locator('summary');
      await expect(details).not.toHaveAttribute('open');
      await expect(summary).toHaveAccessibleName('基础护甲类别');
      const summaryBox = await summary.boundingBox();
      expect(summaryBox?.height ?? 0).toBeGreaterThanOrEqual(48);
      await expect(details.locator('.bd-armour-action-expand')).toBeVisible();

      if (building.id === 82) {
        await summary.focus();
        await page.keyboard.press('Enter');
        await expect(details).toHaveAttribute('open', '');
        await expect(summary).toBeFocused();
        await expect(details.locator('.bd-armour-action-collapse')).toBeVisible();
        await summary.focus();
        await page.keyboard.press('Space');
        await expect(details).not.toHaveAttribute('open');
        await expect(summary).toBeFocused();
        await summary.focus();
        await page.keyboard.press('Enter');
      } else {
        await summary.click();
      }

      const table = page.getByRole('table', { name: '基础护甲类别' });
      await expect(table.locator('thead th')).toHaveText(['编号', '类别', '基础护甲']);
      const rows = await table
        .locator('tbody tr')
        .evaluateAll((tableRows) => tableRows.map((row) => Array.from(row.querySelectorAll('td'), (cell) => cell.textContent?.trim() ?? '')));
      expect(rows).toEqual(building.rows);
      await expect(details).toContainText('数值为 0 表示有该类别；未列出的类别，原表没有记录。');
      await expect(details).toContainText(`DE ${patchBuild} · 未计文明与科技，不代表实际承伤。`);
      await expect(page.locator('[data-stat="ma"] [data-t="stat-value"]')).toHaveText(building.ma);
      await expect(page.locator('[data-stat="pa"] [data-t="stat-value"]')).toHaveText(building.pa);
      if (building.id === 82) await expect(page.getByRole('region', { name: '攻击明细' })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
    });
  }
}

test('#1718 同建筑 query 保留展开态，换建筑后回到收合', async ({ page }) => {
  await open(page, '/building/82');
  const details = page.locator('#building-core .bd-armour-details');
  await details.locator('summary').click();
  const rows = await details
    .locator('tbody tr')
    .evaluateAll((tableRows) => tableRows.map((row) => Array.from(row.querySelectorAll('td'), (cell) => cell.textContent?.trim() ?? '')));
  const expectRowsUnchanged = async () => {
    const currentRows = await details
      .locator('tbody tr')
      .evaluateAll((tableRows) => tableRows.map((row) => Array.from(row.querySelectorAll('td'), (cell) => cell.textContent?.trim() ?? '')));
    expect(currentRows).toEqual(rows);
  };
  await page.getByRole('button', { name: '打开科技模拟器', exact: true }).click();
  await expect(page).toHaveURL(/tab=sim/);
  await expect(details).toHaveAttribute('open', '');
  await expectRowsUnchanged();
  await page.getByRole('button', { name: '返回概览', exact: true }).click();
  await expect(page).toHaveURL(/tab=ov/);
  await expect(details).toHaveAttribute('open', '');

  await page.locator('#building-civ').click();
  await page.locator('.cp-panel .cp-q').fill('Britons');
  await page.locator('.cp-panel [data-civ="Britons"]').click();
  await expect(page.locator('#building-civ')).toHaveAttribute('data-value', 'Britons');
  await expect(details).toHaveAttribute('open', '');
  await expectRowsUnchanged();

  await page.evaluate(() => {
    window.history.pushState({}, '', '#/building/82?civ=Britons&age=4&techs=380&tab=ov');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page).toHaveURL(/building\/82\?civ=Britons&age=4&techs=380&tab=ov/);
  await expect(details).toHaveAttribute('open', '');
  await expectRowsUnchanged();

  await page.evaluate(() => {
    window.history.pushState({}, '', '#/building/117?civ=Britons&age=4&techs=380&tab=ov');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.locator('#building h1')).toContainText('石墙');
  await expect(page.locator('#building-core .bd-armour-details')).not.toHaveAttribute('open');
});

test('#1751 #pop 锚点定位到人口卡且无住房指南互链', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  for (const id of [70, 82]) {
    await page.goto(`./#/building/${id}#pop`);
    await expect(page.locator('#building h1')).toBeVisible();
    const popStat = page.locator('#pop');
    await expect(popStat).toBeVisible();
    await expect(popStat).toBeInViewport();
    // Issue 1751：住房指南互链已随 game-guide 退役，详情页不再出现回链。
    await expect(page.getByRole('link', { name: /住房|提供人口/ })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});
