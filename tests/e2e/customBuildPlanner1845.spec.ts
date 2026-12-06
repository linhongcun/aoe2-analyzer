import { expect, test, type Page } from '@playwright/test';
import { pickUnitOption, readUnitOptionValues } from './helpers/unitOptionPicker';

const hashQuery = (page: Page) => new URLSearchParams(new URL(page.url()).hash.split('?')[1] ?? '');
const customTab = (page: Page) => page.getByRole('tab', { name: /自由推演/ });
const templateTab = (page: Page) => page.getByRole('tab', { name: /经典场景/ });

async function pickCiv(page: Page, en: string, zh: string) {
  await page.locator('#bociv').click();
  const dialog = page.getByRole('dialog', { name: '文明' });
  await dialog.getByRole('combobox').fill(zh);
  await dialog.locator(`[data-civ="${en}"]`).click();
}

test('issue 1845 冷载隔离、双模式切换、跨模式沿用 civ 与合法/非法 bo 优先级', async ({ browser }) => {
  // 1. 模板目录与合法 ?bo= 均不下载 CustomBuildPlanner 分包
  const ctx1 = await browser.newContext();
  const page1 = await ctx1.newPage();
  const templateReqs: string[] = [];
  page1.on('request', (req) => templateReqs.push(req.url()));
  await page1.goto('./#/builds');
  await expect(page1.locator('[data-t="build-order"]')).toHaveCount(8);
  await expect(page1.locator('.cbo')).toHaveCount(0);
  await page1.waitForTimeout(300);
  expect(templateReqs.filter((u) => /CustomBuildPlanner|customBuild/i.test(u))).toEqual([]);

  templateReqs.length = 0;
  await page1.goto('./#/builds?bo=fast-castle-knights&mode=custom');
  await expect(page1.getByRole('list', { name: '时间线' })).toBeVisible();
  expect(templateReqs.filter((u) => /CustomBuildPlanner|customBuild/i.test(u))).toEqual([]);

  // 2. 非法 ?bo= + mode=custom 清理 bo 并保留自由推演模式
  await page1.goto('./#/sandbox?bo=not-a-build&mode=custom&civ=Bengalis');
  await expect(page1.getByText('链接中的预置场景无效，已为您保留自由推演模式。')).toBeVisible();
  await expect(page1.getByRole('heading', { name: '实战快捷示例' })).toBeVisible();
  await expect.poll(() => hashQuery(page1).get('bo')).toBeNull();
  await expect.poll(() => hashQuery(page1).get('mode')).toBe('custom');
  await expect.poll(() => hashQuery(page1).get('civ')).toBe('Bengalis');

  // 3. 自定义切回模板保留 civ 并清理自定义参数，浏览器后退可恢复
  await templateTab(page1).click();
  await expect.poll(() => hashQuery(page1).get('mode')).toBeNull();
  await expect.poll(() => hashQuery(page1).get('civ')).toBe('Bengalis');
  await expect(page1.locator('[data-t="build-order"]').first()).toBeVisible();
  await page1.goBack();
  await expect.poll(() => hashQuery(page1).get('mode')).toBe('custom');
  await ctx1.close();

  // 4. 直接进入自定义模式不白下载 listMeta
  const ctx2 = await browser.newContext();
  const page2 = await ctx2.newPage();
  const customReqs: string[] = [];
  page2.on('request', (req) => customReqs.push(req.url()));
  await page2.goto('./#/builds?mode=custom');
  await expect(page2.getByRole('heading', { name: '实战快捷示例' })).toBeVisible();
  await page2.waitForTimeout(300);
  expect(customReqs.filter((u) => /listMeta/i.test(u))).toEqual([]);
  await ctx2.close();
});

test('issue 1845 孟加拉标杆全路径、稳态口径对齐、条件石料轨与 4 条快捷示例', async ({ page }) => {
  await page.goto('./#/builds');
  await pickCiv(page, 'Bengalis', '孟加拉');
  await customTab(page).click();
  await expect.poll(() => hashQuery(page).get('mode')).toBe('custom');
  await expect.poll(() => hashQuery(page).get('v')).toBeNull();
  await expect(page.locator('.cbo-result')).toHaveCount(0);

  // 配 1 城堡 + 1 堡战车 + 1 TC 村民，确认关双刃斧且关维护与本页农田校准口径一致（6食 9木 10金 0石）
  await page.getByRole('button', { name: '城堡数量增加' }).click();
  await page.getByRole('button', { name: /添加产兵目标/ }).click();
  const trigger = page.locator('#cbo-prod-unit-0');
  const optionValues = await readUnitOptionValues(page, trigger);
  expect(optionValues.some((v) => v.startsWith('38:'))).toBe(false);
  await pickUnitOption(page, trigger, '1759:82');

  await page.getByRole('button', { name: /双刃斧/ }).click();
  await page.getByRole('switch', { name: /计入扩人口房屋与农田续种木耗/ }).click();
  await expect(page.locator('.cbo-steady-lines')).toContainText('6食 9木 10金 0石');
  await expect(page.locator('.cbo-steady-lines')).toContainText('已关闭维护估算（木/金/石同持续生产页，农田按本页校准计）');

  // 重新开启双刃斧与维护并生成；同时校验维护开关滑块在开关两态下的背景色与位移变化（P1-3）
  await page.getByRole('button', { name: /双刃斧/ }).click();
  const maintSwitch = page.getByRole('switch', { name: /计入扩人口房屋与农田续种木耗/ });
  const readKnob = () =>
    maintSwitch.locator('.tl-knob').evaluate((el) => ({
      bg: getComputedStyle(el).backgroundColor,
      afterLeft: getComputedStyle(el, '::after').left,
    }));
  await expect.poll(async () => (await readKnob()).afterLeft).toBe('2px');
  const offKnob = await readKnob();
  await maintSwitch.click();
  await expect(maintSwitch).toHaveAttribute('aria-checked', 'true');
  await expect.poll(async () => (await readKnob()).afterLeft).toBe('14px');
  const onKnob = await readKnob();
  expect(onKnob.bg).not.toBe(offKnob.bg);
  await expect(page.locator('.cbo-steady-lines')).toContainText('木材 +');

  // 1280×800 滚动配置区时，桌面吸顶稳态卡顶边不被顶栏 .topbar 遮挡（P1-2）
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.evaluate(() => window.scrollTo(0, 700));
  await page.waitForTimeout(80);
  const stickyMetrics = await page.evaluate(() => {
    const topbar = document.querySelector('header.topbar')?.getBoundingClientRect();
    const steady = document.querySelector('.cbo-steady')?.getBoundingClientRect();
    return { topbarBottom: topbar?.bottom ?? 0, steadyTop: steady?.top ?? 0 };
  });
  expect(stickyMetrics.steadyTop).toBeGreaterThanOrEqual(stickyMetrics.topbarBottom);

  await page.getByRole('button', { name: '生成开局方案' }).click();
  await expect(page.getByRole('heading', { name: /孟加拉 · 城堡自定义开局/ })).toBeVisible({ timeout: 20000 });
  await expect(page.locator('.cbo-result .cbo-status.is-good').first()).toHaveText('实算可行');
  await expect(page.getByRole('region', { name: '时间线' })).toBeVisible();
  await expect(page.locator('[data-row="stone"]')).toHaveCount(1);
  await expect(page.locator('.cbo-summary-grid')).toContainText('时代赠村');
  await expect.poll(() => hashQuery(page).get('v')).toBe('1');

  // 切目标时代到封建时代：自动移除城堡与战车并触发 status 提示
  await page.getByRole('radio', { name: /封建时代/ }).click();
  await expect(page.locator('.cbo-status-line')).toContainText('已从落地建筑移除');
  await expect(page.locator('.cbo-dirty')).toBeVisible();

  // 依次验证匈奴与高棉快捷示例
  await page.getByRole('button', { name: /匈奴 · 封建免房斥候/ }).click();
  await expect(page.getByRole('heading', { name: /匈奴 · 封建自定义开局/ })).toBeVisible({ timeout: 20000 });
  await expect(page.locator('.cbo-result-head')).toContainText('匈奴不需要');
  await expect(page.locator('[data-row="stone"]')).toHaveCount(0);

  await page.getByRole('button', { name: /高棉 · 免前置出重弩战象/ }).click();
  await expect(page.getByRole('heading', { name: /高棉 · 城堡自定义开局/ })).toBeVisible({ timeout: 20000 });
  await expect(page.locator('.cbo-form')).toContainText('高棉升时代免前置建筑');
});

test('issue 1845 手动微调、阶段分民守恒校验、阻断禁复制与亚美尼亚降级', async ({ page }) => {
  await page.goto('./#/builds?mode=custom&v=1&civ=Bengalis&bld=82:1&prod=83:109:1,1759:82:1');
  await expect(page.getByRole('heading', { name: /孟加拉 · 城堡自定义开局/ })).toBeVisible({ timeout: 20000 });

  // 推鹿切换 & 手动微调
  await page.getByRole('radio', { name: '3 鹿' }).click();
  await page.getByRole('button', { name: '重新生成方案' }).click();
  await expect.poll(() => hashQuery(page).get('deer')).toBe('3');

  await page.getByRole('button', { name: '采金切入减少' }).click();
  await expect.poll(() => hashQuery(page).get('ov')).toContain('gd:');

  // 展开高级微调并输入不守恒阶段分民：条件 aria-describedby + aria-invalid，不增 role="alert"，禁用复制链接
  await page.locator('.cbo-advanced summary').click();
  const darkFood = page.locator('.cbo-split').first().locator('input').first();
  const oldVal = await darkFood.inputValue();
  await darkFood.fill(String(Number(oldVal) + 2));
  await expect(darkFood).toHaveAttribute('aria-invalid', 'true');
  await expect(darkFood).toHaveAttribute('aria-describedby', 'cbo-split-err-dark');
  await expect(page.locator('#cbo-split-err-dark')).toBeVisible();
  expect(await page.getByRole('alert').count()).toBeLessThanOrEqual(1);
  await expect(page.getByRole('button', { name: '复制链接' }).first()).toBeDisabled();
  await expect(page.locator('#cbo-share-disabled-note')).toHaveCount(1);

  // P1-1 防回归：不守恒状态下改为切换推鹿并重新生成可行方案 -> 复制链接立即可用、无阻断红提示
  await page.getByRole('radio', { name: '2 鹿' }).click();
  await page.getByRole('button', { name: '重新生成方案' }).click();
  await expect.poll(() => hashQuery(page).get('deer')).toBe('2');
  await expect(page.getByRole('button', { name: '复制链接' }).first()).toBeEnabled();
  await expect(page.locator('#cbo-share-disabled-note')).toHaveCount(0);
  await expect(page.locator('.cbo-split.is-bad')).toHaveCount(0);

  // 一键恢复引擎推荐值
  await page.getByRole('button', { name: '恢复引擎推荐值' }).click();
  await expect.poll(() => hashQuery(page).get('ov')).toBeNull();
  await expect(page.getByRole('button', { name: '复制链接' }).first()).toBeEnabled();

  // 极端不可行阻断态：15 农落地 2 城堡触发唯一 role="alert" 且禁用复制链接
  await page.goto('./#/builds?mode=custom&v=1&civ=Generic&bld=82:2&prod=83:109:1&ov=fv:15');
  await expect(page.locator('.cbo-banner.is-alert')).toBeVisible({ timeout: 20000 });
  expect(await page.getByRole('alert').count()).toBe(1);
  await expect(page.getByRole('button', { name: '复制链接' }).first()).toBeDisabled();
  await expect(page.locator('#cbo-share-disabled-note')).toHaveCount(1);

  // 亚美尼亚修道院 104 -> 1806 规范化与琥珀降级条
  await page.goto('./#/builds?mode=custom&v=1&civ=Armenians&bld=104:1&prod=83:109:1');
  await expect(page.locator('.cbo-banner.is-warn')).toBeVisible({ timeout: 20000 });
  await expect.poll(() => hashQuery(page).get('bld')).toBe('1806:1');
});

test('issue 1845 URL 分享、剪贴板失败回退与损坏参数容错', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: () => Promise.reject(new Error('blocked')) },
    });
  });
  await page.goto('./#/builds?mode=custom&v=1&civ=Bengalis&bld=82:1&prod=83:109:1,1759:82:1&step=3');
  await expect(page.getByRole('heading', { name: /孟加拉 · 城堡自定义开局/ })).toBeVisible({ timeout: 20000 });
  await expect(page.locator('[data-step="2"]')).toHaveAttribute('data-selected', 'true');

  // 剪贴板失败自动展开只读手动复制文本框
  await page.getByRole('button', { name: '复制链接' }).first().click();
  const manualBox = page.getByRole('textbox', { name: '手动复制开局链接' });
  await expect(manualBox).toBeVisible();
  const sharedUrl = await manualBox.inputValue();
  expect(sharedUrl).toContain('#/sandbox?mode=custom&v=1&civ=Bengalis');

  // 损坏/未来版本/越界参数容错并保留未知第三方参数
  await page.goto('./#/builds?mode=custom&v=2&civ=NoSuch&age=5&bld=999:9&prod=38:101:2,999:999:9&ov=fv:99&x-unrelated=keep');
  await expect(page.getByText(/分享链接已自动容错修正/)).toBeVisible({ timeout: 20000 });
  await expect.poll(() => hashQuery(page).get('x-unrelated')).toBe('keep');
});
