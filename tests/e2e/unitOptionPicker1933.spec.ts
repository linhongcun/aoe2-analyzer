import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { expectUnitOptionValue, pickUnitOption, readUnitOptionValues } from './helpers/unitOptionPicker';

const SAXON_BASE = './#/building/235?tab=garrison&gv=2&civ=Saxons&age=4&gtechs=47%2C199%2C200%2C201%2C437%2C608';
const FRANKS_BUILD = './#/builds?mode=custom&v=1&civ=Franks&bld=101%3A2&tech=14%2C202&prod=83%3A109%3A1%2C38%3A101%3A2&ft=448%3A101%3A1%3A4';
const MUISCA_BUILD = './#/builds?mode=custom&v=1&civ=Muisca&age=3&bld=12%3A1%2C104%3A1&prod=83%3A109%3A1%2C2586%3A12%3A1';

function hashQuery(page: Page) {
  const hash = new URL(page.url()).hash;
  return new URLSearchParams(hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : '');
}

async function assertNoOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
}

test('入口 1：普通/精锐互切、头像与档位、键盘不提交、Esc 回焦与 Tab 连续性、刷新回读', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${SAXON_BASE}&army=2705%3A5%3Ae`);

  const trigger = page.locator('#garrison-unit-0');
  await expect(trigger).toBeVisible();
  await expectUnitOptionValue(trigger, '2705');
  await expect(trigger.locator('img.uico')).toHaveAttribute('src', /\/units\/904\.webp$/);
  await expect(trigger).toContainText('扈从部队');
  await expect(trigger.locator('.uop-tier.is-normal')).toHaveText('普通');
  await expect(trigger).toContainText('步行单位');
  await expect(page.getByTestId('garrison-total')).toHaveText('4');

  // 键盘 Enter 展开：仅 2705 为已选，ArrowDown 移焦至 2706 不提交、不改 URL，Esc 回焦触发器，Tab 到达驻扎方式 1
  await trigger.focus();
  await page.keyboard.press('Enter');
  const panel = page.locator('.uop-panel');
  await expect(panel).toBeVisible();
  await expect(panel.locator('.cp-q')).toBeFocused();
  await expect(panel.locator('[role="option"][aria-selected="true"]')).toHaveCount(1);
  await expect(panel.locator('[role="option"][aria-selected="true"]')).toHaveAttribute('data-option-value', '2705');

  await page.keyboard.press('ArrowDown');
  await expect(panel.locator('[role="option"].act')).toHaveAttribute('data-option-value', '2706');
  await expectUnitOptionValue(trigger, '2705');
  expect(hashQuery(page).get('army')).toBe('2705:5:e');

  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('combobox', { name: '驻扎方式 1', exact: true })).toBeFocused();

  // 改选 2706 精锐扈从部队并刷新回读
  await pickUnitOption(page, trigger, '2706');
  expect(hashQuery(page).get('army')).toBe('2706:5:e');
  await expect(trigger.locator('img.uico')).toHaveAttribute('src', /\/units\/905\.webp$/);
  await expect(trigger.locator('.uop-tier.is-elite')).toHaveText('精锐');
  await expect(page.getByTestId('garrison-total')).toHaveText('4');

  await page.reload();
  await expectUnitOptionValue(trigger, '2706');
  await expect(trigger.locator('img.uico')).toHaveAttribute('src', /\/units\/905\.webp$/);
  await expect(trigger.locator('.uop-tier.is-elite')).toHaveText('精锐');
  await expect(page.getByRole('combobox', { name: '驻扎方式 1', exact: true })).toHaveValue('enter');
  await expect(page.getByRole('spinbutton', { name: '驻军数量 1', exact: true })).toHaveValue('5');
  await expect(page.getByTestId('garrison-total')).toHaveText('4');
  expect(errors).toEqual([]);
});

test('入口 1：多行逐行当前项、失效旧项、未知编号、圣物/女村民与断图 onError 降级', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });

  // 1. 多行普通 4 + 精锐 1：每行唯一勾选且互斥去重
  await page.goto(`${SAXON_BASE}&army=2705%3A4%3Ae%2C2706%3A1%3Ae`);
  const row0 = page.locator('#garrison-unit-0');
  const row1 = page.locator('#garrison-unit-1');
  await row0.click();
  const panel = page.locator('.uop-panel');
  await expect(panel.locator('[role="option"][aria-selected="true"]')).toHaveCount(1);
  await expect(panel.locator('[role="option"][aria-selected="true"]')).toHaveAttribute('data-option-value', '2705');
  await expect(panel.locator('[role="option"][data-option-value="2706"]')).toHaveCount(0);
  await page.keyboard.press('Escape');

  await row1.click();
  await expect(panel.locator('[role="option"][aria-selected="true"]')).toHaveCount(1);
  await expect(panel.locator('[role="option"][aria-selected="true"]')).toHaveAttribute('data-option-value', '2706');
  await expect(panel.locator('[role="option"][data-option-value="2705"]')).toHaveCount(0);
  await page.keyboard.press('Escape');

  // 2. 失效旧项 8:5:e（撒克逊无长弓兵）：告警态、灰显头像、普通标、当前不可用、禁复制与可改选恢复
  await page.goto(`${SAXON_BASE}&army=8%3A5%3Ae`);
  await expect(row0).toHaveAttribute('aria-invalid', 'true');
  await expect(row0).toContainText('长弓兵');
  await expect(row0.locator('.uop-tier.is-normal')).toHaveText('普通');
  await expect(row0).toContainText('当前不可用');
  await expect(row0.locator('img.uico')).toHaveAttribute('src', /\/units\/41\.webp$/);
  await expect(page.getByRole('button', { name: '复制驻军方案', exact: true })).toBeDisabled();
  await expect(page.getByRole('alert')).toContainText('暂不能计算');
  await pickUnitOption(page, row0, '2705');
  await expect(page.getByRole('button', { name: '复制驻军方案', exact: true })).toBeEnabled();

  // 3. 未知编号 99999:5:e：问号占位 + 单位 99999 + 当前不可用，可改选恢复
  await page.goto(`${SAXON_BASE}&army=99999%3A5%3Ae`);
  await expect(row0).toHaveAttribute('aria-invalid', 'true');
  await expect(row0.locator('.uop-noico.is-invalid svg')).toHaveClass(/lucide-circle-help/);
  await expect(row0).toContainText('单位 99999');
  await expect(row0).toContainText('当前不可用');
  await pickUnitOption(page, row0, '83');
  await expect(row0).not.toHaveAttribute('aria-invalid');

  // 4. 修道院圣物 285：首字占位「圣」、无档位标、不重复显示副信息；撒克逊女村民 293 带 15.webp
  await page.goto('./#/building/104?tab=garrison&gv=2&civ=Franks&age=3&army=285%3A1%3Ad');
  await expect(row0.locator('.uop-noico')).toHaveText('圣');
  await expect(row0.locator('.uop-tier')).toHaveCount(0);
  await expect(row0.locator('.uop-trigger-meta')).toHaveCount(0);

  await page.goto(`${SAXON_BASE}&army=2705%3A5%3Ae`);
  await pickUnitOption(page, row0, '293');
  await expect(row0.locator('img.uico')).toHaveAttribute('src', /\/units\/15\.webp$/);
  await expect(row0).toContainText('女村民');

  // 5. 断图 onError 降级：拦截 904.webp 降级为首字占位「扈」，仍可点开切至 2706
  await page.route('**/img/units/904.webp', (route) => route.abort('failed'));
  await page.goto(`${SAXON_BASE}&army=2705%3A5%3Ae`);
  await expect(row0.locator('.uop-noico')).toHaveText('扈');
  await pickUnitOption(page, row0, '2706');
  await expect(row0.locator('img.uico')).toHaveAttribute('src', /\/units\/905\.webp$/);
  await page.unroute('**/img/units/904.webp');
});

test('入口 2·3·4：驻军回血、攻城拆建筑 12 项原序与跨文明训练对照 3 项及禁用态', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.setViewportSize({ width: 1280, height: 900 });

  // 入口 2：驻军回血
  await page.goto('./#/garrison-healing?hv=1&b=235&civ=Saxons&age=4&u=83&entry=enter&techs=&current=1&target=25');
  const healUnit = page.locator('#healing-unit');
  await expectUnitOptionValue(healUnit, '83');
  await expect(healUnit.locator('.uop-tier')).toHaveCount(0);
  await expect(healUnit.locator('.uop-trigger-meta')).toHaveCount(0);
  await healUnit.click();
  const healPanel = page.locator('.uop-panel');
  await expect(healPanel.locator('[role="option"]')).toHaveCount(21);
  await expect(healPanel.locator('[role="option"][aria-selected="true"]')).toHaveCount(1);
  await expect(healPanel.locator('[role="option"][aria-selected="true"]')).toHaveAttribute('data-option-value', '83');
  await page.keyboard.press('Escape');
  await pickUnitOption(page, healUnit, '2706');
  await expect(healUnit.locator('.uop-tier.is-elite')).toHaveText('精锐');
  await expect(page.getByTestId('healing-result')).toHaveAttribute('data-status', 'valid');

  // 入口 3：攻城拆建筑 12 项精确原序且无搜索框
  await page.goto('./#/siege?unit=1258&n=4&bldg=82');
  const siegeUnit = page.locator('#siege-unit');
  await siegeUnit.click();
  const siegePanel = page.locator('.uop-panel');
  await expect(siegePanel.locator('.cp-q')).toHaveCount(0);
  await expect(siegePanel.locator('[role="listbox"]')).toBeFocused();
  const siegeOrder = await siegePanel.locator('[role="option"]').evaluateAll((els) => els.map((el) => el.getAttribute('data-option-value')));
  expect(siegeOrder).toEqual(['1258', '422', '548', '1744', '1746', '331', '1942', '280', '550', '588', '36', '1709']);
  await page.keyboard.press('Escape');
  await pickUnitOption(page, siegeUnit, '36');
  expect(hashQuery(page).get('n')).toBe('4');
  expect(hashQuery(page).get('bldg')).toBe('82');

  // 入口 4：跨文明训练对照精确 3 项、无搜索框、刷新回读与无效草稿禁用
  await page.goto('./#/production?mode=train-compare&v=1&unit=38&age=3&n=10');
  const cmpUnit = page.locator('#train-compare-unit');
  expect(await readUnitOptionValues(page, cmpUnit)).toEqual(['38', '283', '569']);
  await pickUnitOption(page, cmpUnit, '283');
  await page.reload();
  await expectUnitOptionValue(cmpUnit, '283');
  await pickUnitOption(page, cmpUnit, '569');
  await page.reload();
  await expectUnitOptionValue(cmpUnit, '569');
  await page.getByRole('textbox', { name: '目标数量', exact: true }).fill('0');
  await expect(cmpUnit).toBeDisabled();

  // 390×844 首屏保护：#train-compare-results-title 顶部 < 844px
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./#/production?mode=train-compare&v=1&unit=38&age=3&n=10');
  await expect(page.locator('#train-compare-results-title')).toBeVisible();
  const titleBox = (await page.locator('#train-compare-results-title').boundingBox())!;
  expect(titleBox.y).toBeLessThan(844);
  expect(errors).toEqual([]);
});

test('入口 5·6：自定义开局单头像、训练建筑短标与同兵异建筑唯一标记', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.setViewportSize({ width: 1280, height: 900 });

  // 法兰克：产兵目标与封建过渡各仅 1 个 img.uico，收起态显示单位名与马厩
  await page.goto(FRANKS_BUILD);
  const prodRow = page.locator('.cbo-prod-row:not(.is-tc)').first();
  await expect(prodRow).toBeVisible();
  await expect(prodRow.locator('img.uico')).toHaveCount(1);
  await expect(page.locator('#cbo-prod-unit-0')).toContainText('骑士');
  await expect(page.locator('#cbo-prod-unit-0')).toContainText('马厩');

  const ftRow = page.locator('.cbo-ft-unit-row');
  await expect(ftRow.locator('img.uico')).toHaveCount(1);
  await expect(page.locator('#cbo-ft-unit')).toContainText('斥候骑兵');
  await expect(page.locator('#cbo-ft-unit')).toContainText('马厩');

  // 穆伊斯卡城堡时代：神庙护卫双建筑 2586:12（兵营）与 2586:104（修道院）并列唯一标记并回读
  await page.goto(MUISCA_BUILD);
  const muiscaTrigger = page.locator('#cbo-prod-unit-0');
  await expectUnitOptionValue(muiscaTrigger, '2586:12');
  await muiscaTrigger.click();
  const panel = page.locator('.uop-panel');
  await expect(panel.locator('[role="option"][data-option-value="2586:12"]')).toContainText('兵营');
  await expect(panel.locator('[role="option"][data-option-value="2586:104"]')).toContainText('修道院');
  await expect(panel.locator('[role="option"][aria-selected="true"]')).toHaveCount(1);
  await expect(panel.locator('[role="option"][aria-selected="true"]')).toHaveAttribute('data-option-value', '2586:12');
  await panel.locator('[role="option"][data-option-value="2586:104"]').click();
  await expectUnitOptionValue(muiscaTrigger, '2586:104');
  await expect(muiscaTrigger).toContainText('修道院');
  await page.reload();
  await expectUnitOptionValue(muiscaTrigger, '2586:104');
  await expect(muiscaTrigger).toContainText('修道院');
  expect(errors).toEqual([]);
});

test('入口 7：阵容新增费用编辑当前行唯一勾选、多行跟随、搜索保留与新增零勾选', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.setViewportSize({ width: 1280, height: 900 });

  // 1. 法兰克 10 游侠编辑第 1 行
  await page.goto(
    './#/production?mode=army-cost&acv=1&acdata=188329&civ=Franks&age=4&acunits=%5B%7B%22unit%22%3A569%2C%22qty%22%3A%2210%22%7D%5D&acdone=%5B%5D&actargets=%5B%5D',
  );
  const row0Btn = page.locator('#army-unit-0');
  await row0Btn.click();
  await expect(row0Btn).toHaveAttribute('aria-expanded', 'true');
  const editPicker = page.locator('.army-picker[data-mode="edit"]');
  await expect(editPicker).toBeVisible();
  await expect(editPicker).toContainText('正在更换第 1 行兵种');
  await expect(editPicker.locator('[role="option"][aria-selected="true"]')).toHaveCount(1);
  await expect(editPicker.locator('[role="option"][aria-selected="true"]')).toHaveAttribute('data-unit', '569');
  await expect(editPicker.locator('[role="option"][aria-selected="true"]')).toContainText('当前');

  // 搜索过滤再清空，仍仅勾 569；Esc 取消保留原行与数量 10 并回焦 #army-unit-0
  const search = page.locator('#army-unit-search');
  await search.fill('掷斧兵');
  await expect(editPicker.locator('[role="option"][aria-selected="true"]')).toHaveCount(0);
  await search.fill('');
  await expect(editPicker.locator('[role="option"][aria-selected="true"]')).toHaveCount(1);
  await expect(editPicker.locator('[role="option"][aria-selected="true"]')).toHaveAttribute('data-unit', '569');

  await page.keyboard.press('Escape');
  await expect(editPicker).toHaveCount(0);
  await expect(row0Btn).toBeFocused();
  await expect(page.locator('#army-qty-0')).toHaveValue('10');

  // 2. 多行（游侠 + 掷斧兵 + 精锐掷斧兵）：编辑第 3 行仅勾 531（精锐）
  const multiUnits = encodeURIComponent(
    JSON.stringify([
      { unit: 569, qty: '10' },
      { unit: 281, qty: '5' },
      { unit: 531, qty: '5' },
    ]),
  );
  await page.goto(`./#/production?mode=army-cost&acv=1&acdata=188329&civ=Franks&age=4&acunits=${multiUnits}&acdone=%5B%5D&actargets=%5B%5D`);
  await expect(page.locator('#army-unit-1 .uop-tier.is-normal')).toHaveText('普通');
  await expect(page.locator('#army-unit-2 .uop-tier.is-elite')).toHaveText('精锐');
  await page.locator('#army-unit-2').click();
  await expect(editPicker).toContainText('正在更换第 3 行兵种');
  await expect(editPicker.locator('[role="option"][aria-selected="true"]')).toHaveCount(1);
  await expect(editPicker.locator('[role="option"][aria-selected="true"]')).toHaveAttribute('data-unit', '531');
  await page.keyboard.press('Escape');

  // 3. 添加兵种新增态：初始零勾选，方向键移焦后仍零勾选
  await page.getByRole('button', { name: '添加兵种', exact: true }).click();
  const addPicker = page.locator('.army-picker[data-mode="add"]');
  await expect(addPicker).toBeVisible();
  await expect(addPicker).toContainText('添加新兵种');
  await expect(addPicker.locator('[role="option"][aria-selected="true"]')).toHaveCount(0);
  await page.keyboard.press('ArrowDown');
  await expect(addPicker.locator('[role="option"][aria-selected="true"]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});

for (const theme of ['light', 'dark'] as const) {
  test(`窄屏 390×844 / 360×800 长名换行、零溢出、触控 >= 44 与 axe WCAG 2A/2AA (${theme})`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);

    // 360×800 图皮城堡 2584（9 字长名「精锐伊比拉贝玛战士」）收起/展开零溢出、档位与对勾可见 + axe
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('./#/building/82?tab=garrison&gv=2&civ=Tupi&age=4&army=2584%3A3%3Ae');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const tupiBtn = page.locator('#garrison-unit-0');
    await expect(tupiBtn).toContainText('精锐伊比拉贝玛战士');
    await expect(tupiBtn.locator('.uop-tier.is-elite')).toBeVisible();
    expect((await tupiBtn.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await assertNoOverflow(page);

    await tupiBtn.click();
    const panel = page.locator('.uop-panel');
    await expect(panel).toBeVisible();
    const selectedOpt = panel.locator('[role="option"][aria-selected="true"]');
    await expect(selectedOpt).toContainText('精锐伊比拉贝玛战士');
    await expect(selectedOpt.locator('.uop-tier.is-elite')).toBeVisible();
    await expect(selectedOpt.locator('.uop-check')).toBeVisible();
    expect((await selectedOpt.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await assertNoOverflow(page);
    const panelAxe = await new AxeBuilder({ page }).include('.uop-panel').withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(panelAxe.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) }))).toEqual([]);
    await page.keyboard.press('Escape');

    // 390×844 检查其余入口收起与展开零溢出、触控 >= 44 与 axe
    await page.setViewportSize({ width: 390, height: 844 });
    const routes: [string, string][] = [
      ['./#/garrison-healing?hv=1&b=235&civ=Saxons&age=4&u=2706&entry=enter&techs=&current=1&target=25', '#healing-unit'],
      ['./#/siege?unit=1258&n=4&bldg=82', '#siege-unit'],
      ['./#/production?mode=train-compare&v=1&unit=38&age=3&n=10', '#train-compare-unit'],
      [FRANKS_BUILD, '#cbo-prod-unit-0'],
      [FRANKS_BUILD, '#cbo-ft-unit'],
    ];
    for (const [url, sel] of routes) {
      await page.goto(url);
      const trigger = page.locator(sel);
      await expect(trigger).toBeVisible();
      expect((await trigger.boundingBox())!.height, sel).toBeGreaterThanOrEqual(44);
      await assertNoOverflow(page);
      await trigger.click();
      await expect(panel).toBeVisible();
      expect((await panel.locator('[role="option"]').first().boundingBox())!.height, `${sel} opt`).toBeGreaterThanOrEqual(44);
      await assertNoOverflow(page);
      const openAxe = await new AxeBuilder({ page }).include('.uop-panel').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(
        openAxe.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) })),
        sel,
      ).toEqual([]);
      await page.keyboard.press('Escape');
    }

    // 入口 7 390×844 编辑态 axe + 零溢出
    await page.goto(
      './#/production?mode=army-cost&acv=1&acdata=188329&civ=Franks&age=4&acunits=%5B%7B%22unit%22%3A569%2C%22qty%22%3A%2210%22%7D%5D&acdone=%5B%5D&actargets=%5B%5D',
    );
    await page.locator('#army-unit-0').click();
    await expect(page.locator('.army-picker[data-mode="edit"]')).toBeVisible();
    await assertNoOverflow(page);
    const armyAxe = await new AxeBuilder({ page }).include('.army-picker').withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(armyAxe.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) }))).toEqual([]);
    expect(errors).toEqual([]);
  });
}
