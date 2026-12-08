import { readFileSync } from 'node:fs';
import {
  expect,
  expectNoHorizontalOverflow,
  hashParams,
  pickCiv,
  pickUnitOption,
  readUnitOptionTexts,
  readUnitOptionValues,
  test,
  watchPageErrors,
  type Page,
} from './fixtures';

const ARABIA_1V1_SEC_GOLD = (() => {
  const raw = JSON.parse(readFileSync(new URL('../../data/game/mapModels.json', import.meta.url), 'utf8')) as {
    readonly maps: readonly {
      readonly mapId: string;
      readonly matchSize: string;
      readonly distances: { readonly secondaryGoldFromTcTiles: { readonly range: { readonly typical: number } } };
    }[];
  };
  const typical = raw.maps.find((m) => m.mapId === 'arabia' && m.matchSize === '1v1')!.distances.secondaryGoldFromTcTiles.range.typical;
  return Math.round(typical * 100) / 100;
})();

const customTab = (page: Page) => page.getByRole('tab', { name: /自由推演/ });
const templateTab = (page: Page) => page.getByRole('tab', { name: /经典场景/ });

test('自由推演冷载分包隔离、双模式切换保 civ、非法 ?bo= 回落与后退恢复', async ({ browser }) => {
  const ctx1 = await browser.newContext();
  const page1 = await ctx1.newPage();
  const assertClean1 = watchPageErrors(page1);
  const reqs1: string[] = [];
  page1.on('request', (req) => reqs1.push(req.url()));
  await page1.goto('./#/sandbox');
  await expect(page1.locator('[data-t="build-order"]')).toHaveCount(8);
  expect(reqs1.filter((u) => /CustomBuildPlanner|customBuild/i.test(u))).toEqual([]);

  // 非法 bo + mode=custom 清理 bo 并停在自由推演，切回经典场景保留 civ，后退恢复 custom
  await page1.goto('./#/sandbox?bo=not-a-build&mode=custom&civ=Bengalis');
  await expect(page1.getByText('链接中的预置场景无效，已为您保留自由推演模式。')).toBeVisible();
  await expect
    .poll(() => [hashParams(page1.url()).get('bo'), hashParams(page1.url()).get('mode'), hashParams(page1.url()).get('civ')])
    .toEqual([null, 'custom', 'Bengalis']);
  await templateTab(page1).click();
  await expect.poll(() => [hashParams(page1.url()).get('mode'), hashParams(page1.url()).get('civ')]).toEqual([null, 'Bengalis']);
  await page1.goBack();
  await expect.poll(() => hashParams(page1.url()).get('mode')).toBe('custom');
  assertClean1();
  await ctx1.close();

  // 直接进自由推演不下载 listMeta
  const ctx2 = await browser.newContext();
  const page2 = await ctx2.newPage();
  const assertClean2 = watchPageErrors(page2);
  const reqs2: string[] = [];
  page2.on('request', (req) => reqs2.push(req.url()));
  await page2.goto('./#/sandbox?mode=custom');
  await expect(page2.getByRole('heading', { name: '实战快捷示例' })).toBeVisible();
  expect(reqs2.filter((u) => /listMeta/i.test(u))).toEqual([]);
  assertClean2();
  await ctx2.close();
});

test('自由推演孟加拉标杆全路径、稳态配比、维护开关、生成可行方案与匈奴/高棉示例', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  await openHash('/sandbox', { ready: '[data-t="build-order"]', viewport: { width: 1280, height: 900 } });
  await pickCiv(page, '#bociv', 'Bengalis');
  await customTab(page).click();
  await expect(page.locator('.cbo-result')).toHaveCount(0);

  await page.getByRole('button', { name: '城堡数量增加' }).click();
  await page.getByRole('button', { name: /添加产兵目标/ }).click();
  const trigger = page.locator('#cbo-prod-unit-0');
  expect((await readUnitOptionValues(page, trigger)).some((v) => v.startsWith('38:'))).toBe(false);
  await pickUnitOption(page, trigger, '1759:82');

  await page.getByRole('button', { name: /双刃斧/ }).click();
  await page.getByRole('switch', { name: /计入扩人口房屋与农田续种木耗/ }).click();
  await expect(page.locator('.cbo-steady-lines')).toContainText('6食 9木 10金 0石');

  await page.getByRole('button', { name: /双刃斧/ }).click();
  await page.getByRole('switch', { name: /计入扩人口房屋与农田续种木耗/ }).click();
  await page.getByRole('button', { name: '生成开局方案' }).click();
  await expect(page.getByRole('heading', { name: /孟加拉 · 城堡自定义开局/ })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.cbo-result .cbo-status.is-good').first()).toHaveText('实算可行');
  await expect(page.locator('[data-series="stone"]')).toHaveCount(1);
  await expect(page.locator('.cbo-summary-grid')).toContainText('时代赠村');

  // 切目标时代至封建：自动移除城堡与战车并提示脏状态
  await page.getByRole('radio', { name: /封建时代/ }).click();
  await expect(page.locator('.cbo-status-line')).toContainText('已从落地建筑移除');
  await expect(page.locator('.cbo-dirty')).toBeVisible();

  // 匈奴免房与高棉免前置示例
  await page.getByRole('button', { name: /匈奴 · 封建免房斥候/ }).click();
  await expect(page.getByRole('heading', { name: /匈奴 · 封建自定义开局/ })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.cbo-result-head')).toContainText('匈奴不需要');
  await expect(page.locator('[data-series="stone"]')).toHaveCount(0);

  await page.getByRole('button', { name: /高棉 · 免前置出重弩战象/ }).click();
  await expect(page.getByRole('heading', { name: /高棉 · 城堡自定义开局/ })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.cbo-form')).toContainText('高棉升时代免前置建筑');
});

test('自由推演手动微调、阶段分民守恒拦截与恢复', async ({ page, openHash }) => {
  await openHash('/sandbox?mode=custom&v=1&civ=Bengalis&bld=82:1&prod=83:109:1,1759:82:1', {
    ready: '.cbo-result',
    viewport: { width: 1280, height: 900 },
  });
  await page.getByRole('radio', { name: '3 鹿' }).click();
  await page.getByRole('button', { name: '重新生成方案' }).click();
  await expect.poll(() => hashParams(page.url()).get('deer')).toBe('3');

  await page.locator('.cbo-advanced summary').click();
  const darkFood = page.locator('.cbo-split').first().locator('input').first();
  const oldVal = await darkFood.inputValue();
  await darkFood.fill(String(Number(oldVal) + 2));
  await expect(darkFood).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#cbo-split-err-dark')).toBeVisible();
  await expect(page.getByRole('button', { name: '复制链接' }).first()).toBeDisabled();

  await page.getByRole('radio', { name: '2 鹿' }).click();
  await page.getByRole('button', { name: '重新生成方案' }).click();
  await expect(page.getByRole('button', { name: '复制链接' }).first()).toBeEnabled();
});

test('市场策略（卖石抢城/买石拍堡/超 10 手拦截）、封建 4 斥候转城与土耳其/波希米亚直帝', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  await openHash('/sandbox?mode=custom', { ready: '.cbo-mkt-card', viewport: { width: 1280, height: 900 } });
  await pickCiv(page, '#bociv', 'Saracens');
  await expect(page.locator('.cbo-mkt-card')).toContainText('萨拉森手续费 5%');
  await page.locator('[data-preset="saracens-sell-stone-fc"]').click();
  await expect(page.getByRole('heading', { name: /萨拉森 · 城堡自定义开局/ })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.cbo-mkt-ledger')).toContainText('费率 5%');
  await expect.poll(() => hashParams(page.url()).get('mkt')).toBe('sell-stone:2:1');
  await expect(page.getByRole('button', { name: '补买食物手数增加' })).toBeDisabled();

  // 孟加拉买石拍堡 + 超 10 手唯一 alert 拦截
  await openHash('/sandbox?mode=custom&v=1&civ=Bengalis&bld=82:1&prod=83:109:1,1759:82:1&mkt=buy-stone:2', { ready: '.cbo-mkt-ledger' });
  await expect(page.locator('.cbo-mkt-ledger')).toContainText('市场交易：买入');
  await page.getByRole('radio', { name: /自定义买卖批次/ }).click();
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: '交易批次 1 手数增加' }).click();
  await page.getByRole('button', { name: '添加交易批次' }).click();
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: '交易批次 2 手数增加' }).click();
  await page.getByRole('button', { name: '添加交易批次' }).click();
  await page.getByRole('button', { name: '交易批次 3 手数增加' }).click();
  await expect(page.locator('#cbo-mkt-limit-err')).toContainText('当前累计 11 手');
  await expect(page.getByRole('alert')).toHaveCount(1);

  // 法兰克 4 斥候转城四节点、阿兹特克无斥候、土耳其免费化学直帝与波希米亚城堡火枪手
  await openHash('/sandbox?mode=custom', { ready: '[data-preset="franks-scouts-castle"]' });
  await page.locator('[data-preset="franks-scouts-castle"]').click();
  await expect(page.getByRole('heading', { name: '封建军事过渡四节点' })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.cbo-adv-nodes')).toContainText('4 新 + 1 开局斥候');

  await pickCiv(page, '#bociv', 'Aztecs');
  await page.getByRole('switch', { name: /先出封建兵压制，再转城堡/ }).click();
  const ftOpts = await readUnitOptionTexts(page, '#cbo-ft-unit');
  expect(ftOpts.some((x) => x.includes('斥候骑兵'))).toBe(false);
  expect(ftOpts.some((x) => x.includes('鹰斥候'))).toBe(true);

  await page.locator('[data-preset="turks-fast-imp"]').click();
  await expect(page.getByRole('heading', { name: /土耳其 · 帝王自定义开局/ })).toBeVisible({ timeout: 25_000 });
  await expect(page.locator('.cbo-adv-nodes')).toContainText('化学（土耳其到帝免费）');

  await pickCiv(page, '#bociv', 'Bohemians');
  await page.getByRole('radiogroup', { name: '目标时代' }).getByRole('radio', { name: /城堡/ }).click();
  await page.getByRole('button', { name: /添加产兵目标/ }).click();
  const castleUnits = await readUnitOptionTexts(page, '#cbo-prod-unit-0');
  expect(castleUnits.some((x) => x.includes('火枪手'))).toBe(true);
  expect(castleUnits.some((x) => x.includes('手推炮'))).toBe(false);
});

test('外部骚扰引擎（#1954）：4 条/1 条转次金上限、99:99 校验、夹紧 403.2 村民秒与竞技场/阿拉伯/多文明投放建筑', async ({ page, openHash }) => {
  await openHash('/sandbox?bo=fast-castle-boom', { ready: '[data-testid="harass-toggle"]', viewport: { width: 1280, height: 900 } });
  await page.getByTestId('harass-toggle').click();
  await page.locator('[data-harass-preset="scout-wood-1030"]').click();
  await page.locator('[data-harass-preset="gold-relocate-camp-1200"]').click();
  await expect(page.getByTestId('harass-count-pill')).toContainText('2 / 4 条');
  await expect(page.getByTestId('harass-add-relocate')).toBeDisabled();

  await page.getByTestId('harass-add-raid').click();
  await page.getByTestId('harass-add-raid').click();
  await expect(page.getByTestId('harass-count-pill')).toContainText('4 / 4 条');
  await expect(page.getByTestId('harass-add-raid')).toBeDisabled();
  await page.getByTestId('harass-del-3').click();
  await expect(page.getByTestId('harass-add-raid')).toBeEnabled();

  const atInput = page.getByTestId('harass-at-0');
  await atInput.fill('99:99');
  await expect(page.locator('[role="alert"]')).toHaveCount(1);
  await expect(atInput).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('button', { name: '复制链接' }).first()).toBeDisabled();
  await atInput.fill('10:30');
  await expect(page.locator('[role="alert"]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '复制链接' }).first()).toBeEnabled();

  // 夹紧工时（230.4 -> 403.2 村民秒）
  await openHash('/sandbox?bo=fast-castle-boom&ev=rs:630:w:4:30', { ready: '[data-testid="harass-receipt-strip"]' });
  await expect(page.getByTestId('harass-total-vil-sec')).toContainText('230.4 村民秒');
  await page.getByTestId('harass-count-0').fill('9');
  await expect(page.getByTestId('harass-total-vil-sec')).toContainText('403.2 村民秒');
  await expect(page.locator('[data-harass-win][data-harass-target="wood"]')).toHaveAttribute('data-clamped', 'true');

  // 竞技场三金 + 多文明投放建筑 + 阿拉伯实测下界
  await openHash('/sandbox?bo=fast-castle-boom&map=arena&ev=gr:720:c', { ready: '[data-testid="harass-site-secondary-0"]' });
  await expect(page.getByTestId('harass-card-0')).toContainText('录像实测直线下界');
  await page.getByTestId('harass-site-third-0').click();
  await expect(page.getByTestId('harass-card-0')).toContainText('Arena.rms');
  await page.getByTestId('harass-site-secondary-0').click();
  await pickCiv(page, '#tlciv', 'Japanese');
  await expect(page.getByTestId('harass-camp-summary-0')).toContainText('50 木');
  await pickCiv(page, '#tlciv', 'Armenians');
  await expect(page.getByTestId('harass-camp-summary-0')).toContainText('骡车');
  await pickCiv(page, '#tlciv', 'Mapuche');
  await expect(page.getByTestId('harass-camp-summary-0')).toContainText('聚落');

  await openHash('/sandbox?bo=fast-castle-boom&map=arabia&ev=gr:720:c', { ready: '[data-testid="harass-site-secondary-0"]' });
  await expect(page.getByTestId('harass-site-secondary-0')).toContainText(`${ARABIA_1V1_SEC_GOLD} 格`);
  await expect(page.getByTestId('harass-site-third-0')).not.toContainText('墙外');
  await expectNoHorizontalOverflow(page);
});
