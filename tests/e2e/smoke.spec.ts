import { readFileSync } from 'node:fs';
import { expect, test, type Page, type Request } from '@playwright/test';

const PINS = JSON.parse(
  readFileSync(new URL('../../data/sources/data_sources.json', import.meta.url), 'utf8'),
) as typeof import('../../data/sources/data_sources.json');

const DATA_VERSION = `DE ${PINS.patch.build}（${PINS.patch.date}）`;
const PKG_VERSION = (JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version;

/** CivPicker 选择助手：打开选择器、搜索英文名并点击对应选项 */
async function pickCiv(page: Page, id: string, en: string) {
  await page.locator('#' + id).click();
  await page.locator('.cp-panel .cp-q').fill(en);
  await page.locator(`.cp-panel [role="option"][data-civ="${en}"]`).click();
  await expect(page.locator('#' + id)).toHaveAttribute('data-value', en);
}

// 旧版 hash（无前导 /）与新版 hash 都必须可用
const ROUTES: [string, string][] = [
  ['', '#home [data-testid="home-catalog"]'],
  ['#civs', '#grid .card'],
  ['#simulator', '#simhub .sim-row'],
  ['#buildings', '#bgrid .card'],
  ['#/building/82', '#building h1'],
  ['#building/1251', '#building h1'],
  ['#builds', '#builds [data-t="build-order"]'],
  ['#list', '#grid .card'],
  ['#civ/Armenians', '#detail h1'],
  ['#/civ/Franks', '#detail h1'],
  ['#units', '#ugrid .unit-row'],
  ['#unit/569', '#unit h1'],
  ['#unit/569?tab=sim', '#sim .simt'],
  ['#unit/569/Franks/4', '#sim .simtab'],
  ['#techs', '#tgrid .tech-row'],
  ['#tech/12', '#tech h1'],
  ['#tree', '#grid .card'],
  ['#tree/Britons', '.tree .tcell'],
  ['#dlc', '.dlct tr'],
  ['#compare', '#ctab tr'],
  ['#matchup', '#matchup:has(#mres) h1'],
  ['#/duel', '#duel-res .duel-win'],
  ['#/bonuses', '#blist li'],
  ['#/civ/Franks/bonus/2', '#bonus h1'],
];

for (const [hash, sel] of ROUTES) {
  test(`route ${hash || '(home)'} renders without console errors`, async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(hash ? './' + hash : './');
    await expect(page.locator(sel).first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(errors).toEqual([]);
  });
}

test('Franks Paladin full tech = 192 HP', async ({ page }) => {
  await page.goto('./#unit/569/Franks/4');
  await page.getByRole('button', { name: '满科技' }).click();
  const hp = page.locator('.simtab tr').nth(1).locator('td');
  await expect(hp.nth(1)).toHaveText(/^160\s*\+32$/); // 基础列：基础值 + 绿色增量
  await expect(hp.nth(1).locator('.up')).toHaveText('+32');
  await expect(hp.nth(2)).toHaveText('192'); // 当前设置下的近似模拟值
  await expect(page).toHaveURL(/unit\/569\/Franks\/4\/[\d,]+/);
});

test('civ card click opens detail, unique unit link opens unit page', async ({ page }) => {
  await page.goto('./#list');
  await page.locator('#grid .card', { hasText: 'Armenians' }).click();
  await expect(page.getByRole('complementary', { name: '文明速览' })).toBeVisible();
  await page.getByRole('link', { name: '打开完整文明资料' }).click();
  await expect(page.locator('#detail h1')).toContainText('Armenians');
  await page.locator('#detail .uchips a').first().click();
  await expect(page.locator('#unit h1')).toBeVisible();
});

test('unit overview opens the simulator without writing a default age', async ({ page }) => {
  await page.goto('./#unit/569');
  await page.getByRole('button', { name: '打开科技模拟器' }).click();
  await expect(page.locator('#sim .simt').first()).toBeVisible();
  await expect(page).toHaveURL(/tab=sim/);
  await expect(page).not.toHaveURL(/\/4\//);
});

test('Ctrl+K command palette searches across civs/units/techs', async ({ page }) => {
  await page.goto('./');
  await page.locator('#home').waitFor();
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: '全局搜索', exact: true }).fill('paladin');
  await expect(page.locator('.cmdk-list li').first()).toContainText('Paladin');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/unit\/569/);
});

test('breadcrumbs on detail pages', async ({ page }) => {
  await page.goto('./#tech/12');
  await expect(page.locator('nav.crumbs')).toContainText('科技');
  await page.locator('nav.crumbs a', { hasText: '科技' }).click();
  await expect(page.locator('#tgrid .tech-row').first()).toBeVisible();
});

test('mobile nav opens and navigates', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./');
  await expect(page.locator('nav.mainnav')).toBeHidden();
  await page.getByRole('button', { name: '菜单' }).click();
  await page.getByRole('button', { name: '工具' }).click();
  // #774 起手机抽屉的工具组默认折叠：先展开「对局计划」组再点页面入口。
  await page.getByRole('dialog', { name: '主导航' }).locator('#tools-menu details', { hasText: '对局计划' }).locator('summary').click();
  await page.locator('nav.mainnav a', { hasText: '对局助手' }).click();
  await expect(page.locator('#matchup:has(#mres) h1')).toBeVisible();
  await expect(page.locator('nav.mainnav')).toBeHidden();
});

test('nav: every entry opens its real page, none opens a planned placeholder', async ({ page }) => {
  const PAGES: [string, string][] = [
    ['#/', '#home [data-testid="home-catalog"]'],
    ['#/civs', '#grid .card'],
    ['#/units', '#ugrid .unit-row'],
    ['#/buildings', '#bgrid .card'],
    ['#/techs', '#tgrid .tech-row'],
    ['#/compare', '#ctab tr'],
    ['#/matchup', '#matchup:has(#mres) h1'],
    ['#/simulator', '#simhub .sim-row'],
    ['#/duel', '#duel-res .duel-win'],
    ['#/builds', '#builds [data-t="build-order"]'],
    ['#/production', '[data-testid="production-page"]'],
  ];
  await page.goto('./');
  await page.getByRole('button', { name: '工具' }).click();
  // #272 起「工具」菜单按分组收录全部已上线页面，与顶部快捷入口会有重复链接。
  const hrefs = [...new Set(await page.locator('nav.mainnav a').evaluateAll((as) => as.map((a) => a.getAttribute('href')!)))];
  for (const [href] of PAGES) expect(hrefs).toContain(href);
  for (const [href, sel] of PAGES) {
    await page.goto('./' + href);
    await expect(page.locator(sel).first()).toBeVisible();
    await expect(page.locator('.planned-page')).toHaveCount(0);
  }
  for (const href of hrefs.filter((h) => !PAGES.some(([p]) => p === h))) {
    await page.goto('./' + href);
    await expect(page.locator('main :is(h1, h2)').first(), href).toBeVisible(); // 部分页面缺 h1 见 #296
    await expect(page.locator('.planned-page'), href).toHaveCount(0);
  }
});

test('old #/list and #list redirect to #/civs and show the civ grid', async ({ page }) => {
  for (const old of ['./#/list', './#list']) {
    await page.goto(old);
    await expect(page).toHaveURL(/#\/civs$/);
    await expect(page.locator('#grid .card')).toHaveCount(56);
  }
});

test('old #/tree redirects to #/civs and #/tree/Franks opens the civ tech tree', async ({ page }) => {
  await page.goto('./#/civs');
  await page.evaluate(() => {
    location.hash = '/tree';
  });
  await expect(page).toHaveURL(/#\/civs$/);
  await expect(page.locator('#grid .card').first()).toBeVisible();
  await page.evaluate(() => {
    location.hash = '/tree/franks';
  });
  await expect(page).toHaveURL(/#\/civ\/Franks#techtree$/);
  await expect(page.locator('.tree .tcell').first()).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/#\/civs$/);
});

test('nav: 工具 dropdown toggles on click, closes on outside click and Esc', async ({ page }) => {
  await page.goto('./');
  const tools = page.getByRole('button', { name: '工具' });
  const panel = page.locator('#tools-menu');
  await expect(panel).toBeHidden();
  await tools.click();
  await expect(tools).toHaveAttribute('aria-expanded', 'true');
  await expect(panel.getByRole('link', { name: '文明对比' })).toBeVisible();
  // 分组面板较大，会盖住首页正文；点面板以外的页面空白处。
  await page.mouse.click(4, 890);
  await expect(panel).toBeHidden();
  await tools.click();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await tools.click();
  await panel.getByRole('link', { name: '单位 PK' }).click();
  await expect(page).toHaveURL(/#\/duel(\?|$)/); // #102 后带完整 a/b/m，见 v060-102
  await expect(panel).toBeHidden();
  await expect(tools).toHaveClass(/\bon\b/);
});

test('home: 无占位块，版本补丁已提供正式入口', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('#home [data-testid="home-catalog"]')).toBeVisible();
  await expect(page.locator('#home .soon-card')).toHaveCount(0);
  await expect(page.locator('#home')).not.toContainText('即将推出');
  await expect(page.locator('#home')).not.toContainText('正在制作');
  await expect(page.locator('#home a[href="#/patches"]')).toBeVisible();
  await expect(page.locator('#home .hcard.planned')).toHaveCount(0);
});

test('leaving a tech detail page does not crash (regression)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('./#tech/12');
  await expect(page.locator('#tech h1')).toBeVisible();
  await page.locator('nav.mainnav a[data-t="units"]').first().click();
  await expect(page.locator('#ugrid .unit-row').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('building detail tabs + links from tree and unit page', async ({ page }) => {
  await page.goto('./#/building/82');
  await expect(page.locator('#building h1')).toContainText('城堡');
  await expect(page.locator('#building-prod')).toBeVisible();
  await expect(page.locator('#building-prod [data-t="catalog-row"]').first()).toBeVisible();
  await page.goto('./#tree/Franks');
  await page.locator('a.tbld').first().click();
  await expect(page.locator('#building h1')).toBeVisible();
  await page.goto('./#unit/569');
  await page.locator('#unit a[href$="/building/101"]').first().click();
  await expect(page.locator('#building h1')).toContainText('马厩');
});

test('buildings list filters by type', async ({ page }) => {
  await page.goto('./#buildings');
  await page.getByRole('group', { name: '类型' }).getByRole('button', { name: '防御', exact: true }).click();
  await expect(page.locator('#bgrid .card', { hasText: 'Keep' })).toBeVisible();
  await expect(page.locator('#bgrid .card', { hasText: 'Barracks' })).toHaveCount(0);
});

test('building simulator: Britons Castle full tech, URL state', async ({ page }) => {
  await page.goto('./#/building/82?tab=sim&civ=Britons');
  await page.getByRole('button', { name: '满科技' }).click();
  const hp = page.locator('.simtab tr').nth(1).locator('td');
  await expect(hp.nth(1)).toHaveText(/^4800\s*\+2227\.68$/);
  await expect(hp.nth(2)).toHaveText('7027.68');
  await expect(page).toHaveURL(/civ=Britons.*techs=\d/);
  await page.reload();
  await expect(page.locator('.simtab tr').nth(1).locator('td').nth(2)).toHaveText('7027.68');
  await pickCiv(page, 'simcmp', 'Byzantines');
  await expect(page.locator('.simtab th').nth(3)).toContainText('拜占庭');
});

test('building simulator: prerequisite chain (Bracer selects Fletching + Bodkin)', async ({ page }) => {
  await page.goto('./#/building/82?tab=sim&civ=Britons');
  await page.locator('label.simt', { hasText: '护腕' }).locator('input').check();
  await expect(page.locator('label.simt.on')).toHaveCount(3);
});

test('bonus damage is a separate section from self stats (unit + building sim)', async ({ page }) => {
  await page.goto('./#/building/82?tab=sim&civ=Britons');
  await page.getByRole('button', { name: '满科技' }).click();
  await expect(page.locator('.simtab')).not.toContainText('加成');
  const bt = page.locator('#sim .bonustab');
  await expect(bt.locator('tr', { hasText: '船只' }).locator('td').nth(1)).toHaveText(/^0\s*\+4$/);
  await expect(bt.locator('tr', { hasText: '船只' }).locator('td').nth(2)).toHaveText('4');
  await page.goto('./#/unit/569/Franks/4');
  await expect(page.locator('#sim')).toContainText('克制加成');
  await expect(page.locator('#sim')).toContainText('护甲类别（防御）');
  await expect(page.locator('.simtab')).not.toContainText('加成');
});

test('tech affects tab: Bracer lists archers + Keep; civ filter narrows', async ({ page }) => {
  await page.goto('./#/tech/201');
  await expect(page.locator('#affects')).toContainText('弓兵');
  await expect(page.locator('#affects a[href*="building/"]').first()).toBeVisible();
  const all = await page.locator('#affects [data-t="affect-objects"] a').count();
  await pickCiv(page, 'affciv', 'Britons');
  await expect.poll(() => page.locator('#affects [data-t="affect-objects"] a').count()).toBeLessThan(all);
  await expect(page).toHaveURL(/#\/tech\/201$/);
  await page.goto('./#/tech/435');
  await page.locator('#affciv').click();
  await page.locator('.cp-panel [data-civ="__none"]').click();
  await expect(page.locator('#affects')).toContainText('骑兵');
  await expect(page.locator('#affects h3', { hasText: '步兵' })).toHaveCount(0);
});

test('elite dedup: civ chips, unit list, toggle keeps URL working', async ({ page }) => {
  await page.goto('./#/civ/Vikings');
  const chips = page
    .locator('.dside .sideblk')
    .filter({ has: page.getByRole('heading', { name: '独特单位', exact: true }) })
    .locator('.uchips a');
  await expect(chips).toHaveCount(1);
  await expect(chips.first()).toContainText('精锐');
  await page.goto('./#/units');
  await page.locator('#uq').fill('掷斧');
  await expect(page.locator('#ugrid .unit-row')).toHaveCount(1);
  // 旧的精锐链接仍可打开，并选中“精锐”
  await page.goto('./#/unit/531');
  await expect(page.locator('#unit h1')).toContainText('精锐掷斧兵');
  await expect(page.locator('.eseg a.on')).toHaveText('精锐');
  await expect(page.locator('#ediff')).toContainText('850');
  await page.locator('.eseg a', { hasText: '普通' }).click();
  await expect(page).toHaveURL(/#\/unit\/281$/);
  await expect(page.locator('#unit h1')).not.toContainText('精锐');
});

test('elite toggle preserves simulator state', async ({ page }) => {
  await page.goto('./#/unit/281/Franks/4');
  await page.locator('.eseg a', { hasText: '精锐' }).click();
  await expect(page).toHaveURL(/#\/unit\/531\/Franks\/4/);
  await expect(page.locator('#sim .simtab')).toBeVisible();
});

test('tech affects groups upgrade lines into one chip', async ({ page }) => {
  await page.goto('./#/tech/435');
  await expect(page.locator('#affects .lchip', { hasText: '重装骑士' })).toHaveCount(1);
  await expect(page.locator('#affects a', { hasText: /^精锐/ })).toHaveCount(0);
});

test('CivPicker: keyboard navigation, Esc, none option, allowed civs', async ({ page }) => {
  await page.goto('./#/compare');
  await page.locator('#ca').click();
  await expect(page.locator('.cp-panel [role="option"]')).toHaveCount(56);
  await expect(page.locator('.cp-panel .cp-q')).toBeFocused();
  await page.keyboard.type('法兰');
  // 等列表过滤出 Franks 再选，避免 Enter 抢在过滤前选中第一项
  const franks = page.locator('.cp-panel [data-civ="Franks"]');
  await expect(franks).toBeVisible();
  await franks.click();
  await expect(page.locator('#ca')).toHaveAttribute('data-value', 'Franks');
  await expect(page.locator('#ca')).toBeFocused();
  await page.locator('#cb').click();
  await expect(page.locator('.cp-panel .cp-q')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.cp-panel')).toHaveCount(0);
  // 农田：先选定文明，模拟器里的对比才出现
  await page.goto('./#/building/50?tab=sim');
  await expect(page.locator('[data-t="sim-needs-civ"]')).toBeVisible();
  await pickCiv(page, 'building-civ', 'Britons');
  await page.locator('#simcmp').click();
  await expect(page.locator('.cp-panel [data-civ="__none"]')).toContainText('不对比');
  await expect(page.locator('.cp-panel .cp-q')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.locator('#simcmp')).not.toHaveAttribute('data-value', '');
  await pickCiv(page, 'simciv', 'Britons');
});

test('CivPicker opens as bottom sheet on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./#/matchup');
  await page.locator('#me').click();
  const box = await page.locator('.cp-panel').boundingBox();
  expect(box!.width).toBeGreaterThan(380);
  expect(Math.round(box!.y + box!.height)).toBeGreaterThanOrEqual(843);
  await page.locator('.cp-panel').getByRole('button', { name: '关闭' }).click();
  await expect(page.locator('.cp-panel')).toHaveCount(0);
});

test('unit duel: default Paladin vs Halberdier, URL state, modes', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./#/duel');
  await expect(page.locator('#duel-res')).toContainText('获胜');
  await expect(page.locator('#duel-res .duel-tab')).toContainText('37');
  // 换 B 方单位：冠军剑士；无科技
  await page.locator('#duel-b-unit').click();
  await page.locator('.cp-panel .cp-q').fill('Champion');
  await page.keyboard.press('Enter');
  await expect(page.locator('#duel-b .duel-side-title')).toContainText('冠军剑士');
  await page.locator('#duel-b').getByRole('radio', { name: '无科技', exact: true }).click();
  await expect(page).toHaveURL(/b=\d+\.[A-Za-z]+\.\d\.\./);
  const url = page.url();
  await page.reload();
  expect(page.url()).toBe(url);
  await expect(page.locator('#duel-b .duel-side-title')).toContainText('冠军剑士');
  // 等资源
  await page.getByRole('radio', { name: '等资源' }).click();
  await expect(page.locator('#duel-res')).toContainText('预算 3000');
  await page.getByRole('radio', { name: 'N vs M' }).click();
  await page.locator('#duel-na').fill('3');
  await expect(page.locator('#duel-res')).toContainText('A 3');
  expect(errors).toEqual([]);
});

test('unit duel: elite toggle, civ picker, tech panel', async ({ page }) => {
  await page.goto('./#/duel?a=281.Franks.4.f.');
  await page.locator('#duel-a').getByRole('radio', { name: '精锐' }).click();
  await expect(page).toHaveURL(/a=531\./);
  await pickCiv(page, 'duel-b-civ', 'Britons');
  await page.locator('#duel-a summary').click();
  await expect(page.locator('#duel-a-sim .simtab')).toBeVisible();
  await page.locator('#duel-a-sim label.simt input').first().uncheck();
  await expect(page).toHaveURL(/a=531\.Franks\.4\.[\d-]+\./);
});

test('unit duel: mobile layout stacks sides', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./#/duel');
  const a = await page.locator('#duel-a').boundingBox(),
    b = await page.locator('#duel-b').boundingBox();
  expect(b!.y).toBeGreaterThan(a!.y + a!.height - 1);
  expect(a!.width).toBeLessThanOrEqual(390);
});

test('civ bonus rows expand inline and link to bonus detail', async ({ page }) => {
  await page.goto('./#/civ/Franks');
  const row = page.locator('.brow[data-bonus="2"]');
  await row.locator('.brow-h').click();
  await expect(row.locator('.brow-h')).toHaveAttribute('aria-expanded', 'true');
  await expect(row.locator('.bextab')).toContainText('192');
  await expect(row.locator('.brow-h .tag')).toHaveText('已计入');
  await page.locator('.brow[data-bonus="1"] .brow-h').click();
  // #358：法兰克磨坊科技免费计入开局模拟（研究马轭不扣费）。列表只显示档位，工具名在计入情况里。
  await expect(page.locator('.brow[data-bonus="1"] .brow-h .tag')).toHaveText('已计入');
  await expect(page.locator('.brow[data-bonus="1"] [data-usage="sim"]')).toContainText('开局模拟');
  await page
    .locator('.brow[data-bonus="1"]')
    .getByRole('link', { name: /查看详情页/ })
    .click();
  await expect(page).toHaveURL(/#\/civ\/Franks\/bonus\/1$/);
  await expect(page.locator('#bonus h1')).toContainText('磨坊科技免费');
});

test('team bonus detail notes allies; bonus list filters; Ctrl+K finds bonuses', async ({ page }) => {
  await page.goto('./#/civ/Franks/bonus/team');
  await expect(page.locator('#bonus')).toContainText('作用于盟友');
  await page.goto('./#/bonuses');
  await page.locator('#blist li').first().waitFor();
  const all = await page.locator('#blist li').count();
  expect(all).toBeGreaterThan(250);
  await page.getByRole('radio', { name: '海军' }).click();
  await expect.poll(() => page.locator('#blist li').count()).toBeLessThan(all);
  await page.getByRole('radio', { name: /有计入/ }).click();
  await expect(page.locator('#blist li').first().locator('.bg-lv')).toHaveText(/已计入|部分计入/);
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: '全局搜索', exact: true }).fill('磨坊科技免费');
  await expect(page.locator('.cmdk-list li').first()).toContainText('加成');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/civ\/Franks\/bonus\/1$/);
});

test('bonus detail on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./#/civ/Franks/bonus/2');
  await expect(page.locator('#bonus .bextab')).toContainText('160');
  const w = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(w).toBeLessThanOrEqual(392);
});

test('bonus detail shows game-data source, text-vs-data note and structured eco effects', async ({ page }) => {
  await page.goto('./#/civ/Bengalis/bonus/3');
  await expect(page.getByText('数值来自游戏数据').first()).toBeVisible();
  await page
    .getByText(/游戏数据原始效果/)
    .first()
    .click();
  await expect(page.getByText('#870').first()).toBeVisible();
  await page.goto('./#/civ/Gurjaras/bonus/2');
  await expect(page.getByText('游戏说明文字与游戏数据数值不一致（以游戏数据为准）').first()).toBeVisible();
  await page.goto('./#/civ/Saracens/bonus/team');
  await expect(page.locator('#bonus h1')).toContainText('步弓手和掷矛手对建筑的攻击力 +3');
  await expect(page.getByText('游戏说明文字与游戏数据数值不一致（以游戏数据为准）')).toHaveCount(0);
});

test('feedback link: footer + detail page button prefill GitHub issue', async ({ page }) => {
  await page.goto('./#/unit/4');
  await expect(page.locator('.fbbar')).toHaveCount(0);
  const btn = page.locator('main .crumbs-row a[data-t="feedback"]');
  await expect(btn).toBeVisible();
  const href = new URL((await btn.getAttribute('href'))!);
  expect(href.origin + href.pathname).toBe('https://github.com/linhongcun/aoe2-analyzer/issues/new');
  expect(href.searchParams.get('title')).toContain('单位 4');
  expect(href.searchParams.get('body')).toContain('/unit/4');
  expect(href.searchParams.get('body')).toContain(String(PINS.patch.build));
  expect(await btn.getAttribute('target')).toBe('_blank');
  await expect(page.locator('footer a[data-t="feedback"]')).toHaveAttribute('href', /issues\/new\?title=/);
  await page.goto('./#/duel');
  await expect(page.locator('main .crumbs-row a[data-t="feedback"]')).toHaveAttribute('href', /title=.*duel/);
});

test('data version badge links to about-data page with pins and patch notes', async ({ page }) => {
  await page.goto('./#/units');
  const badge = page.locator('[data-t="version-badge"]');
  await expect(badge).toContainText(`数据版本：${DATA_VERSION}`);
  await expect(page.locator('[data-t="footer-version"]')).toContainText(`DE ${PINS.patch.build}`);
  await expect(page.locator('footer a[data-t="feature"]')).toHaveAttribute('href', /[?&]labels=feature(&|$)/);
  await badge.click();
  await expect(page).toHaveURL(/#\/about-data$/);
  await expect(page.locator('[data-t="data-version"]')).toHaveText(DATA_VERSION);
  await expect(page.locator('[data-t="src-dat"]')).toContainText(`${PINS.sources.dat.repo}@${PINS.sources.dat.commit.slice(0, 7)}`);
  await expect(page.locator('[data-t="src-dat"]')).toContainText('sha256');
  await expect(page.locator('[data-t="src-aoe2techtree"]')).toContainText(`@${PINS.sources.aoe2techtree.commit.slice(0, 7)}`);
  await expect(page.locator('a[data-t="patch-note"]').first()).toHaveAttribute('href', new RegExp(`docs/patch-notes/${PINS.patch.build}\\.md$`));
});

test('build orders read-only list renders all entries with sources', async ({ page }) => {
  await page.goto('./#/builds');
  const items = page.locator('[data-t="build-order"]');
  await expect(items).toHaveCount(8);
  await expect(page.locator('.bo-steps, .tl-empty')).toHaveCount(0);
  await expect(items.first()).not.toContainText('来源');
  await page.goto('./#/builds?bo=scouts-18&view=print');
  await expect(page.getByRole('region', { name: '开局来源与估算限制' }).locator('a[href*="aoe2guide.com"]')).toHaveCount(1);
});

test('rating help: beside 能力评分, opens/closes by click, outside click and Esc, focus moves in and back', async ({ page }) => {
  await page.goto('./#/compare');
  const basis = page.getByTestId('compare-rating-basis');
  await expect(basis).toContainText('DE 188329');
  await expect(basis).toContainText('不是胜率或精确战力');
  await expect(basis).not.toContainText('规则待核');
  const head = page.locator('#compare .ratehead');
  await expect(head).toContainText('客观能力评估（陆战 7 维）');
  await expect(head).toContainText('DE 188329 数据派生');
  const btn = head.getByRole('button', { name: '评估口径说明' });
  const box = await btn.boundingBox();
  expect(box!.width).toBeGreaterThanOrEqual(44);
  expect(box!.height).toBeGreaterThanOrEqual(44);
  const pop = page.getByRole('dialog', { name: '客观评估口径说明' });
  await expect(pop).toBeHidden();
  await btn.click();
  await expect(pop).toBeVisible();
  await expect(pop).toBeFocused();
  await expect(pop).toContainText('不是胜率或精确战力');
  await expect(pop).toContainText('DE 188329');
  await expect(pop).toContainText('陆战 7 维与海战 6 维');
  await expect(pop.getByRole('link', { name: /数据来源与反馈/ })).toHaveAttribute('href', /issues\/new/);
  await expect(btn).toHaveAttribute('aria-expanded', 'true');
  await page.locator('#compare .lhead h1').click();
  await expect(pop).toBeHidden();
  await btn.click();
  await expect(pop).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(pop).toBeHidden();
  await expect(btn).toBeFocused();
  await btn.click();
  await btn.click();
  await expect(pop).toBeHidden();
});

test('rating help on mobile: 44px target, popover spans the card width', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./#/compare');
  const head = page.locator('#compare .ratehead');
  const btn = head.getByRole('button', { name: '评估口径说明' });
  const b = await btn.boundingBox();
  expect(b!.width).toBeGreaterThanOrEqual(44);
  expect(b!.height).toBeGreaterThanOrEqual(44);
  await btn.click();
  const pop = page.getByRole('dialog', { name: '客观评估口径说明' });
  const h = await head.boundingBox();
  const p = await pop.boundingBox();
  expect(Math.abs(p!.x - h!.x)).toBeLessThan(1);
  expect(Math.abs(p!.width - h!.width)).toBeLessThan(1);
});

test('rating label stays on compare; matchup no longer shows score advice', async ({ page }) => {
  const pageErrors: string[] = [];
  const failedRequests: { url: string; error: string }[] = [];
  const recordError = (error: Error) => {
    if (pageErrors.length < 20) pageErrors.push(error.message.slice(0, 500));
  };
  const recordRequest = (request: Request) => {
    if (failedRequests.length < 20) failedRequests.push({ url: request.url().slice(0, 500), error: (request.failure()?.errorText ?? '').slice(0, 500) });
  };
  page.on('pageerror', recordError);
  page.on('requestfailed', recordRequest);
  try {
    await page.goto('./#/compare');
    await expect(page.locator('#compare .ratehead')).toContainText('DE 188329 数据派生');
    await page.goto('./#/matchup');
    await expect(page.locator('#mres')).toContainText('通用类型反制');
    await expect(page.locator('#mres .rating-foot')).toHaveCount(0);
    await expect(page.locator('#mres')).not.toContainText('你的相对优势');
    await expect(page.locator('#mres')).not.toContainText('自动生成的建议');
  } catch (error) {
    // Keep the original failure; a stalled renderer must not prevent a bounded log snapshot.
    try {
      let timer: ReturnType<typeof setTimeout> | undefined;
      let state: unknown;
      try {
        state = await Promise.race([
          page.evaluate(() => ({
            url: location.href.slice(0, 500),
            readyState: document.readyState,
            compare: !!document.querySelector('#compare'),
            matchup: !!document.querySelector('#matchup'),
            mres: !!document.querySelector('#mres'),
            mainText: (document.querySelector('main')?.innerText ?? '').slice(0, 1600),
          })),
          new Promise((resolve) => {
            timer = setTimeout(() => resolve({ snapshot: 'unavailable after 500ms' }), 500);
          }),
        ]);
      } catch (snapshotError) {
        state = { snapshotError: snapshotError instanceof Error ? snapshotError.message.slice(0, 500) : 'snapshot rejected' };
      } finally {
        if (timer !== undefined) clearTimeout(timer);
      }
      console.info('rating-label-failure-diagnostic ' + JSON.stringify({ currentURL: page.url().slice(0, 500), state, pageErrors, failedRequests }));
    } catch {
      // Diagnostic errors must not replace the assertion or navigation error.
    }
    throw error;
  } finally {
    page.off('pageerror', recordError);
    page.off('requestfailed', recordRequest);
  }
});

test('#31 Ctrl+K 搜到开局流程与开局名；工具菜单首项为开局流程', async ({ page }) => {
  await page.goto('./#/');
  await expect(page.locator('#home a[href="#/builds"]')).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.keyboard.type('开局流程');
  await expect(page.getByRole('dialog').getByText('开局流程').first()).toBeVisible();
});

test('#22 对建筑射程：主数字下方小字「对建筑 N」，无括号；手机 PK 缩写「建筑 N」', async ({ page }) => {
  await page.goto('./#/unit/1968');
  const small = page.locator('#unit [data-t="range-building"]');
  await expect(small).toHaveText('对建筑 9');
  await expect(page.locator('#unit')).not.toContainText('（对建筑');
  await page.goto('./#/unit/4');
  await expect(page.locator('#unit [data-t="range-building"]')).toHaveCount(0);
  await page.goto('./#/duel?a=1968.Wu.4.f.');
  await expect(page.locator('#duel-a [data-t="range-building"] .rngb-full')).toHaveText('对建筑 12'); // 默认满科技（#38）
  await page.setViewportSize({ width: 390, height: 844 });
  const pk = page.locator('#duel-a [data-t="range-building"]');
  await expect(pk.locator('.rngb-short')).toHaveText('建筑 12');
  await expect(pk.locator('.rngb-full')).toBeHidden();
  await expect(pk).toHaveAttribute('title', '对建筑射程 12');
});

test('#27 火焰骆驼：攻击间隔「—」+ 原因小字；击杀用时「—」不为 0s', async ({ page }) => {
  await page.goto('./#/unit/1263');
  await expect(page.locator('#unit [data-stat="rof"] [data-t="stat-value"]')).toHaveText('—');
  await expect(page.locator('#unit [data-t="rof-reason"]')).toHaveText('爆炸单位，无攻击间隔');
  await expect(page.locator('#unit [data-t="rof-reason"]')).toHaveCSS('font-size', '12px');
  await page.goto('./#/duel?a=1263.Tatars.4.f.');
  await expect(page.locator('#duel-a [data-t="rof-reason"]')).toHaveText('爆炸单位，无攻击间隔');
  await expect(page.locator('#duel-a .duel-stats')).not.toContainText('-爆炸');
  const killRow = page.locator('#duel tr', { hasText: '击杀用时' }).first();
  await expect(killRow.locator('td').nth(1)).toHaveText('—');
});

test('#38 PK 火焰弓箭手满科技：对建筑射程随射程科技变为 12', async ({ page }) => {
  await page.goto('./#/duel?a=1968.Wu.4.f.');
  const a = page.locator('#duel-a');
  await a.getByRole('radio', { name: '帝王满科技', exact: true }).click();
  await expect(a.locator('[data-t="range-building"] .rngb-full')).toHaveText('对建筑 12');
  await a.getByRole('radio', { name: '无科技', exact: true }).click();
  await expect(a.locator('[data-t="range-building"] .rngb-full')).toHaveText('对建筑 9');
});

test('页脚在数据版本后显示构建短 SHA（7 位十六进制）', async ({ page }) => {
  await page.goto('#/builds');
  const foot = page.locator('footer .fbfoot');
  await expect(foot.locator('[data-t="footer-build"]')).toHaveText(/^构建 [0-9a-f]{7}$/);
  expect(await foot.innerText()).toMatch(/数据版本：[^\n]*构建 [0-9a-f]{7}/);
});

test('页脚在数据版本前显示站点版本（package.json）', async ({ page }) => {
  await page.goto('#/builds');
  const foot = page.locator('footer .fbfoot');
  await expect(foot.locator('[data-t="footer-app-version"]')).toHaveText('v' + PKG_VERSION);
  expect(await foot.locator('[data-t="footer-meta"]').innerText()).toMatch(
    new RegExp('^v' + PKG_VERSION.replace(/\./g, '\\.') + ' · 数据版本：[^\\n]* · 构建 [0-9a-f]{7}$'),
  );
});

for (const w of [360, 375, 390]) {
  test(`${w}：页脚版本 · 数据版本 · 构建号不横向滚动，每项内部不折行`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: 844 });
    await page.goto('#/builds');
    const meta = page.locator('footer [data-t="footer-meta"]');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(await meta.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    for (const k of ['footer-app-version', 'footer-version', 'footer-build']) {
      const tops = await meta.locator(`[data-t="${k}"]`).evaluate((e) => [...e.getClientRects()].map((r) => Math.round(r.top)));
      expect(new Set(tops).size, k).toBe(1);
    }
    if (w >= 380) {
      const t = await Promise.all(
        ['footer-app-version', 'footer-version', 'footer-build'].map((k) =>
          meta.locator(`[data-t="${k}"]`).evaluate((e) => Math.round(e.getBoundingClientRect().top)),
        ),
      );
      expect(new Set(t).size).toBe(1);
    }
  });
}
