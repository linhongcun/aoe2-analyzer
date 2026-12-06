import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { expectAgeValue, pickAge, pickInlineAge, readAgeOptions } from './helpers/agePicker';
import { readUnitOptionValues } from './helpers/unitOptionPicker';
import { noOverflow } from './v0290-helpers';

function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return errors;
}

async function assertAxeClean(page: Page, label: string) {
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(result.violations, `${label} Axe violations`).toEqual([]);
}

test('AC1：驻军回血 1280/390 双主题核心交互、焦点闭环、断图降级、坏链锁定与 #1933 单位候选联动', async ({ page, browser }) => {
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/garrison-healing?hv=1&b=109&civ=Britons&age=3&u=83&entry=enter&techs=&current=10&target=25');

  const civBtn = page.locator('#healing-civ');
  const ageBtn = page.locator('#healing-age');
  const unitBtn = page.locator('#healing-unit');
  await expect(ageBtn).toBeVisible();
  await expectAgeValue(ageBtn, '3');

  // 与文明选择器 0-1px 顶底齐平且高度 >= 44px
  const align = await page.evaluate(() => {
    const c = document.querySelector('#healing-civ')!.getBoundingClientRect();
    const a = document.querySelector('#healing-age')!.getBoundingClientRect();
    return { cTop: Math.round(c.top), aTop: Math.round(a.top), cH: Math.round(c.height), aH: Math.round(a.height) };
  });
  expect(align.aH).toBeGreaterThanOrEqual(44);
  expect(Math.abs(align.cTop - align.aTop)).toBeLessThanOrEqual(1);
  expect(Math.abs(align.cH - align.aH)).toBeLessThanOrEqual(1);

  // 城堡态单位候选为 14 项
  const castleUnits = await readUnitOptionValues(page, unitBtn);
  expect(castleUnits).toHaveLength(14);

  // 桌面键盘 ArrowDown 展开：无搜索框、无资料片分组、无全屏遮罩、初始高亮在城堡时代
  await ageBtn.focus();
  await page.keyboard.press('ArrowDown');
  const panel = page.locator('.agep-panel');
  await expect(panel).toBeVisible();
  await expect(panel.locator('input')).toHaveCount(0);
  await expect(page.locator('.agep-mask')).toHaveCount(0);
  await expect(panel.locator('[role="option"]')).toHaveCount(4);
  await expect(panel.locator('[role="option"][data-option-value="3"]')).toHaveAttribute('aria-selected', 'true');
  await expect(panel.locator('[role="option"][data-option-value="3"]')).toHaveClass(/\bact\b/);
  await assertAxeClean(page, 'healing-desktop-light-open');

  // ArrowUp 移动高亮到封建但不提交；Tab 焦点闭环；Esc 取消保留城堡并回焦触发器
  await page.keyboard.press('ArrowUp');
  await expect(panel.locator('[role="option"][data-option-value="2"]')).toHaveClass(/\bact\b/);
  await expect(panel.locator('[role="option"][data-option-value="3"]')).toHaveAttribute('aria-selected', 'true');
  await expectAgeValue(ageBtn, '3');

  await page.keyboard.press('Tab');
  await expect(panel.locator('.agep-desktop-close')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(panel.locator('[role="listbox"]')).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(ageBtn).toBeFocused();
  await expectAgeValue(ageBtn, '3');

  // 桌面点外部控件一步直达不抢焦
  await ageBtn.click();
  await expect(panel).toBeVisible();
  await civBtn.click();
  await expect(panel).toHaveCount(0);
  await expect(page.locator('.cp-panel:not(.agep-panel)')).toBeVisible();
  await page.keyboard.press('Escape');

  // 键盘重新打开并确认封建时代：候选 14 -> 8，草药退出，链接重开还原 age=2
  await ageBtn.focus();
  await page.keyboard.press('Enter');
  await expect(panel).toBeVisible();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect(panel).toHaveCount(0);
  await expect(ageBtn).toBeFocused();
  await expectAgeValue(ageBtn, '2');
  await expect(page.getByRole('checkbox', { name: /^草药/ })).toHaveCount(0);
  const feudalUnits = await readUnitOptionValues(page, unitBtn);
  expect(feudalUnits).toHaveLength(8);
  expect(page.url()).toContain('age=2');
  await page.reload();
  await expectAgeValue(page.locator('#healing-age'), '2');

  // 390px 深色移动端底部抽屉：带遮罩、行高 >= 52px、关闭钮 >= 44x44、零溢出
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await noOverflow(page);
  await page.locator('#healing-age').click();
  await expect(page.locator('.agep-mask')).toBeVisible();
  await expect(page.locator('.agep-panel')).toBeVisible();
  const mobileMetrics = await page.evaluate(() => {
    const close = document.querySelector('.agep-sheet-close')!.getBoundingClientRect();
    const opts = [...document.querySelectorAll('.agep-opt')].map((el) => Math.round(el.getBoundingClientRect().height));
    return { closeW: Math.round(close.width), closeH: Math.round(close.height), minOptH: Math.min(...opts) };
  });
  expect(mobileMetrics.closeW).toBeGreaterThanOrEqual(44);
  expect(mobileMetrics.closeH).toBeGreaterThanOrEqual(44);
  expect(mobileMetrics.minOptH).toBeGreaterThanOrEqual(52);
  await assertAxeClean(page, 'healing-mobile-dark-sheet');
  await page.locator('.agep-mask').click({ position: { x: 20, y: 20 } });
  await expect(page.locator('.agep-panel')).toHaveCount(0);
  await expect(page.locator('#healing-age')).toBeFocused();

  // 坏链 age=x 保持锁定整控件禁用
  await page.goto('./#/garrison-healing?hv=1&b=109&civ=Britons&age=x&u=83&entry=enter&techs=&current=10&target=25');
  await expect(page.locator('#healing-age')).toBeDisabled();
  expect(errors).toEqual([]);

  // 时代图标加载失败时卸载破图降级纯文字且交互不阻断（独立新上下文避开内存图缓存）
  const brokenCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const brokenPage = await brokenCtx.newPage();
  await brokenPage.route('**/img/ages/*.webp', (route) => route.abort());
  await brokenPage.goto(new URL('./#/garrison-healing?hv=1&b=109&civ=Britons&age=3&u=83&entry=enter&techs=&current=10&target=25', page.url()).href);
  await expect(brokenPage.locator('#healing-age')).toContainText('城堡时代');
  await expect(brokenPage.locator('#healing-age img')).toHaveCount(0);
  await pickAge(brokenPage, '#healing-age', '4');
  await expectAgeValue(brokenPage.locator('#healing-age'), '4');
  await brokenCtx.close();
});

test('AC2：单位 PK 单选项禁用与 A/B 隔离、混编与训练总价无效恢复、模拟器整控件禁用、空选项复位与混合驻军子集', async ({ page }) => {
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1280, height: 900 });

  // 1. 单位 PK：法兰克骑士黑暗/封建禁用且键盘跳过，A/B 严格隔离
  await page.goto('./#/duel?a=38.Franks.3.&b=93.Franks.3.&m=1');
  const duelA = page.locator('#duel-a-age');
  const duelB = page.locator('#duel-b-age');
  await expectAgeValue(duelA, '3');
  await expectAgeValue(duelB, '3');
  const knightOpts = await readAgeOptions(page, duelA);
  expect(knightOpts.map((o) => [o.value, o.disabled])).toEqual([
    ['1', true],
    ['2', true],
    ['3', false],
    ['4', false],
  ]);

  // 点击禁用项不关闭不提交；Home 停在 3；ArrowDown + Enter 选 4；B 保持 3
  await duelA.click();
  const panel = page.locator('.agep-panel');
  await panel.locator('[role="option"][data-option-value="1"]').click({ force: true });
  await expect(panel).toBeVisible();
  await page.keyboard.press('Home');
  await expect(panel.locator('[role="option"][data-option-value="3"]')).toHaveClass(/\bact\b/);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expectAgeValue(duelA, '4');
  await expectAgeValue(duelB, '3');

  // 改 B 为封建，A 保持帝王
  await pickAge(page, duelB, '2');
  await expectAgeValue(duelA, '4');
  await expectAgeValue(duelB, '2');

  // 2. 混编对战无效旧值 ma.age=9：告警图标、无时代图、aria-invalid/aria-describedby、直接恢复
  await page.goto('./#/duel?m=mix');
  await expect(page.locator('#mix-a-age')).toBeVisible();
  const mixUrl = new URL(page.url());
  const hashQ = mixUrl.hash.split('?')[1] ?? '';
  const mixParams = new URLSearchParams(hashQ);
  const maObj = JSON.parse(mixParams.get('ma') ?? '{"civ":"Franks","age":"4","techs":[],"rows":[]}');
  maObj.age = '9';
  mixParams.set('ma', JSON.stringify(maObj));
  await page.goto(`./#/duel?${mixParams.toString()}`);
  const mixA = page.locator('#mix-a-age');
  const mixB = page.locator('#mix-b-age');
  await expect(mixA).toHaveAttribute('aria-invalid', 'true');
  await expect(mixA).toHaveAttribute('aria-describedby', 'mix-a-age-error');
  await expect(mixA).toContainText('无效时代：9');
  await expect(mixA.locator('img')).toHaveCount(0);
  await expect(mixA.locator('.agep-warn-ico')).toHaveCount(1);
  await expectAgeValue(mixB, '4');
  await pickAge(page, mixA, '3');
  await expect(mixA).not.toHaveAttribute('aria-invalid', 'true');
  await expectAgeValue(mixB, '4');

  // 3. 训练总价无效旧值 age=bad 直接恢复
  await page.goto('./#/production?mode=train-total&civ=Franks&age=bad&units=83:5');
  const ttAge = page.locator('#train-total-age');
  await expect(ttAge).toHaveAttribute('aria-invalid', 'true');
  await expect(ttAge).toContainText('无效时代：bad');
  await expect(ttAge.locator('img')).toHaveCount(0);
  await pickAge(page, ttAge, '3');
  await expectAgeValue(ttAge, '3');
  await expect(ttAge).not.toHaveAttribute('aria-invalid', 'true');

  // 4. 独立模拟器不可训练（阿兹特克骑士）整控件禁用
  await page.goto('./#/simulator?u=38&civ=Aztecs&age=3');
  await expect(page.locator('#simage')).toBeDisabled();

  // 5. 科技目录空选项「全部时代」往返与中性占位
  await page.goto('./#/techs');
  const techAge = page.locator('#ta');
  await expectAgeValue(techAge, '');
  await expect(techAge.locator('img')).toHaveCount(0);
  await expect(techAge.locator('.agep-noico')).toHaveCount(1);
  await pickAge(page, techAge, '3');
  await pickAge(page, techAge, '');
  await expectAgeValue(techAge, '');

  // 6. 建筑详情混合驻军：法兰克城堡 2 代子集（城堡/帝王）
  await page.goto('./#/building/82?tab=garrison&gv=2&civ=Franks&age=3&gtechs=&army=83:5:e');
  const garOpts = await readAgeOptions(page, '#garrison-age');
  expect(garOpts.map((o) => o.value)).toEqual(['3', '4']);

  expect(errors).toEqual([]);
});

test('AC3 & AC4：平铺一键单选、#765 图标栏、地图 960/1280 断点、对比页 44px 热区、攻城 360px 4 列、驻军造价隔离、看板 7 处与全站零原生时代 select', async ({
  page,
}) => {
  const errors = collectErrors(page);

  // 1. 单位目录 #765 图标栏一键 + 方向键 + 非时代首项「全部」零图标
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/units');
  const unitAgeGroup = page.locator('#units').getByRole('radiogroup', { name: '时代快捷筛选', exact: true });
  await expect(unitAgeGroup.getByRole('radio', { name: '全部', exact: true }).locator('img')).toHaveCount(0);
  await pickInlineAge(unitAgeGroup, '城堡');
  await page.keyboard.press('ArrowRight');
  await expect(unitAgeGroup.getByRole('radio', { name: '帝王', exact: true })).toHaveAttribute('aria-checked', 'true');

  // 2. 地图工作台 1280px 52px 等高 & 960px 零 29px 裁切
  await page.goto('./#/maps?map=arena&civ=Franks&opp=Huns&age=3');
  const mapGroup = page.locator('.map-wb-age-picker');
  await expect(mapGroup).toBeVisible();
  const h1280 = await page.evaluate(() => ({
    civH: Math.round(document.querySelector('#map-wb-civ')!.getBoundingClientRect().height),
    ageH: Math.round(document.querySelector('.map-wb-age-picker')!.getBoundingClientRect().height),
  }));
  expect(Math.abs(h1280.civH - h1280.ageH)).toBeLessThanOrEqual(1);

  await page.setViewportSize({ width: 960, height: 900 });
  const map960Widths = await mapGroup.locator('[role="radio"]').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().width)));
  expect(Math.min(...map960Widths)).toBeGreaterThanOrEqual(44);
  await noOverflow(page);

  // 3. 文明对比 .eval-age-picker [role="radio"] >= 44x44（吸收 R1 P2-4）
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/compare?a=Franks&b=Britons&age=3');
  await expect(page.locator('.eval-age-picker')).toBeVisible();
  const compareAgeBoxes = await page.locator('.eval-age-picker [role="radio"]').evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height) };
    }),
  );
  expect(compareAgeBoxes).toHaveLength(3);
  for (const box of compareAgeBoxes) {
    expect(box.w).toBeGreaterThanOrEqual(44);
    expect(box.h).toBeGreaterThanOrEqual(44);
  }

  // 4. 建筑详情驻军页签：切折后造价时代绝不覆写驻军 age/gtechs
  await page.goto('./#/building/82?tab=garrison&gv=2&civ=Franks&age=3&gtechs=&army=83:5:e');
  const costAge = page.getByRole('radiogroup', { name: '折后造价时代', exact: true });
  await pickInlineAge(costAge, '帝王时代');
  await expectAgeValue(page.locator('#garrison-age'), '3');
  expect(page.url()).toContain('age=3');

  // 5. 1v1 数据看板：帝王优先顺序、提前解锁计数与聚合首项无图、快捷按钮同步
  await page.goto('./#/dashboard?tab=early');
  const earlyGroup = page.getByRole('radiogroup', { name: '解锁时代', exact: true });
  await expect(earlyGroup.locator('[role="radio"]').first().locator('img')).toHaveCount(0);
  await expect(earlyGroup.locator('[role="radio"]')).toHaveCount(4);

  await page.goto('./#/dashboard?tab=economy');
  const econGroup = page.locator('#dash-econ-resources').getByRole('radiogroup', { name: '时代', exact: true });
  await expect(econGroup.locator('[role="radio"]').first()).toContainText('全时代最高');
  await expect(econGroup.locator('[role="radio"]').first().locator('img')).toHaveCount(0);

  await page.goto('./#/dashboard?tab=nogold');
  const nogoldGroup = page.locator('#dash-scissors').getByRole('radiogroup', { name: '时代', exact: true });
  await expect(nogoldGroup).toBeVisible();
  const nogoldOrder = await nogoldGroup.locator('[role="radio"]').allInnerTexts();
  expect(nogoldOrder.map((t) => t.trim())).toEqual(['帝王', '城堡', '封建']);

  // 6. 360px 攻城目标建筑 4 列单行 >= 44x44 & 零溢出
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('./#/siege?unit=1258&n=4&bldg=82');
  await expect(page.locator('[data-testid="siege-target-age"] [role="radio"]').first()).toBeVisible();
  const siegeTargetBtns = await page.locator('[data-testid="siege-target-age"] [role="radio"]').evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { top: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
    }),
  );
  expect(siegeTargetBtns).toHaveLength(4);
  expect(new Set(siegeTargetBtns.map((b) => b.top)).size).toBe(1);
  for (const b of siegeTargetBtns) {
    expect(b.w).toBeGreaterThanOrEqual(44);
    expect(b.h).toBeGreaterThanOrEqual(44);
  }
  await noOverflow(page);
  await assertAxeClean(page, 'siege-360-light');

  // 7. 运行时全站核心路由零残留游戏时代原生 <select>
  await page.setViewportSize({ width: 1280, height: 900 });
  const routes = [
    './#/garrison-healing',
    './#/construction',
    './#/eco-payoff',
    './#/production',
    './#/production?mode=train-total',
    './#/production?mode=army-cost',
    './#/duel',
    './#/duel?m=mix',
    './#/simulator',
    './#/techs',
    './#/units',
    './#/buildings',
    './#/building/82?tab=garrison&civ=Franks&age=3',
    './#/unit/38?tab=sim&civ=Franks',
  ];
  for (const route of routes) {
    await page.goto(route);
    await expect(page.locator('select:has(option:text-is("城堡时代"))'), route).toHaveCount(0);
    await expect(page.locator('select:has(option:text-is("帝王时代"))'), route).toHaveCount(0);
  }

  expect(errors).toEqual([]);
});
