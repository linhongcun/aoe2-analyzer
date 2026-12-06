import { expect, test, type Page } from '@playwright/test';
import { guardPage } from './v0290-helpers';

guardPage();

async function pickUnit(page: Page, query: string, unitId: number) {
  await page.locator('#simunit').click();
  const dialog = page.getByRole('dialog', { name: '单位', exact: true });
  await dialog.getByRole('combobox').fill(query);
  await dialog.locator(`[role="option"][data-unit="${unitId}"]`).click();
  await expect(dialog).toHaveCount(0);
}

async function pickCiv(page: Page, id: string, en: string) {
  await page.locator(`#${id}`).click();
  const dialog = page.getByRole('dialog').last();
  await dialog.getByRole('combobox').fill(en);
  await dialog.locator(`[role="option"][data-civ="${en}"]`).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(`#${id}`)).toHaveAttribute('data-value', en);
}

test('Issue 1912 断言 9：显式不可训练链接不伪造结果，恢复按钮与直接换单位均可用', async ({ page }) => {
  await page.goto('./#/simulator?u=38&civ=Aztecs');
  await expect(page.locator('[data-t="simw-untrainable"]')).toBeVisible();
  await expect(page.locator('#simciv')).toContainText('阿兹特克');
  await expect(page.locator('#simciv')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#simwork')).toContainText('阿兹特克无法训练骑士');
  await expect(page.locator('#simwork .simtab')).toHaveCount(0);
  await expect(page.locator('[data-t="simw-sticky-summary"]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '复制链接', exact: true })).toBeDisabled();
  await expect(page.locator('#simage')).toBeDisabled();

  // 点「切换至可训练文明（法兰克）」立即可算，生命值 120
  await page.getByRole('button', { name: '切换至可训练文明（法兰克）', exact: true }).click();
  await expect(page.locator('#simwork .simtab')).toBeVisible();
  await expect(page.locator('#simwork .simtab tr', { hasText: '生命值' })).toContainText('120');

  // 再次进入不可训练态，经 UnitPicker 直接选阿兹特克可训练单位（步弓手 4）立刻恢复
  await page.goto('./#/simulator?u=38&civ=Aztecs');
  await expect(page.locator('[data-t="simw-untrainable"]')).toBeVisible();
  await pickUnit(page, '步弓手', 4);
  await expect(page.locator('#simwork .simtab')).toBeVisible();
  await expect(page.locator('#simciv')).toContainText('阿兹特克');
  await expect(page.locator('[data-t="simw-notice"]')).toHaveCount(0);
});

test('Issue 1912 断言 10–11：未知单位告警态、常规重置与回访无参态直接点重置（P2-2）', async ({ page }) => {
  // 写入历史记忆，确认未知单位点「回到默认示例」会清记忆并真正回默认骑士 + 法兰克
  await page.goto('./#/simulator');
  await expect(page.locator('#simwork .simtab')).toBeVisible();
  await page.evaluate(() => localStorage.setItem('aoe2-sim-last-v1', JSON.stringify({ v: 1, unitId: 4, civ: 'Britons' })));

  await page.goto('./#/simulator?u=999999');
  const alert = page.getByRole('alert');
  await expect(alert).toBeVisible();
  await expect(alert).toContainText('找不到这个单位');
  await expect(page.locator('#simunit')).toContainText('未知单位');
  await expect(page.locator('#simunit')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('button', { name: '复制链接', exact: true })).toBeDisabled();

  await page.getByRole('button', { name: '回到默认示例（骑士 · 法兰克）', exact: true }).click();
  await expect(page).toHaveURL(/#\/simulator$/);
  await expect(page.locator('#simunit')).toContainText('骑士');
  await expect(page.locator('#simciv')).toContainText('法兰克');
  await expect(page.locator('#simwork .simtab tr', { hasText: '生命值' })).toContainText('120');
  await expect(page.locator('[data-t="simw-notice"]')).toHaveCount(0);

  // 断言 11：有改动状态点重置
  await pickUnit(page, '步弓手', 4);
  await pickCiv(page, 'simciv', 'Britons');
  await page.getByRole('button', { name: '重置', exact: true }).click();
  await expect(page).toHaveURL(/#\/simulator$/);
  await expect(page.locator('#simunit')).toContainText('骑士');
  await expect(page.locator('#simciv')).toContainText('法兰克');
  await expect(page.locator('[data-t="simw-notice"]')).toHaveText('已重置为默认示例：骑士 · 法兰克 · 帝王时代。');

  // P2-2：回访无参干净 #/simulator（来自 localStorage 记忆：步弓手 + 不列颠）后直接点「重置」，立刻切回骑士 + 法兰克
  await page.evaluate(() => localStorage.setItem('aoe2-sim-last-v1', JSON.stringify({ v: 1, unitId: 4, civ: 'Britons' })));
  await page.reload();
  await expect(page).toHaveURL(/#\/simulator$/);
  await expect(page.locator('#simunit')).toContainText('步弓手');
  await expect(page.locator('#simciv')).toContainText('不列颠');
  await expect(page.locator('[data-t="simw-notice"]')).toHaveCount(0);

  await page.getByRole('button', { name: '重置', exact: true }).click();
  await expect(page).toHaveURL(/#\/simulator$/);
  await expect(page.locator('#simunit')).toContainText('骑士');
  await expect(page.locator('#simciv')).toContainText('法兰克');
  await expect(page.locator('[data-t="simw-notice"]')).toHaveText('已重置为默认示例：骑士 · 法兰克 · 帝王时代。');
  await page.reload();
  await expect(page.locator('#simunit')).toContainText('骑士');
  await expect(page.locator('#simciv')).toContainText('法兰克');
});

test('Issue 1912 断言 12：本地记忆与坏值兜底、站外分享复开、剪贴板失败降级与次级入口', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);

  // 坏记忆 JSON / 坏版本 / 坏 civ 零报错回退
  await page.goto('./#/simulator');
  await expect(page.locator('#simwork .simtab')).toBeVisible();
  await page.evaluate(() => localStorage.setItem('aoe2-sim-last-v1', '{broken-json'));
  await page.reload();
  await expect(page.locator('#simunit')).toContainText('骑士');
  await expect(page.locator('#simciv')).toContainText('法兰克');

  await page.evaluate(() => localStorage.setItem('aoe2-sim-last-v1', JSON.stringify({ v: 1, unitId: 38, civ: 'Aztecs' })));
  await page.reload();
  await expect(page.locator('#simunit')).toContainText('骑士');
  await expect(page.locator('#simciv')).toContainText('法兰克');
  await expect(page.locator('[data-t="simw-notice"]')).toHaveCount(0);

  // 配置法兰克骑士 + 锻造 -> 复制链接 -> 站外静态页 /simulator/?... HTTP 200 复开
  await page.locator('#simwork label.simt', { hasText: '锻造' }).locator('input').check();
  await page.getByRole('button', { name: '复制链接', exact: true }).click();
  await expect(page.getByRole('button', { name: '已复制', exact: true })).toBeVisible();
  await expect(page.locator('.calc-dock-note')).toHaveText('链接已复制。');
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain('/simulator/?u=38&civ=Franks&age=4&techs=67');

  const fresh = await context.newPage();
  const resp = await fresh.goto(copied);
  expect(resp?.status()).toBe(200);
  await expect(fresh.locator('#simwork .simtab tr', { hasText: '攻击力' })).toContainText('11');
  await expect(fresh.locator('#simwork .sim-summary-title')).toContainText('1 项');
  await fresh.close();

  // 多科技 %2C 编码透传复开并规范化回逗号
  const multi = await context.newPage();
  const multiResp = await multi.goto('./simulator/?u=38&civ=Franks&age=4&techs=67%2C68');
  expect(multiResp?.status()).toBe(200);
  await expect(multi.locator('#simwork .sim-summary-title')).toContainText('2 项');
  await expect(multi).toHaveURL(/techs=67,68/);
  await multi.close();

  // 剪贴板失败降级为手动复制框
  const fallbackPage = await context.newPage();
  await fallbackPage.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: () => Promise.reject(new Error('denied')) },
    });
  });
  await fallbackPage.goto('./#/simulator?u=38&civ=Franks&age=4&techs=67');
  await expect(fallbackPage.locator('#simwork .simtab')).toBeVisible();
  await fallbackPage.getByRole('button', { name: '复制链接', exact: true }).click();
  await expect(fallbackPage.locator('.calc-dock-note')).toHaveText('自动复制失败，请手动复制下方完整链接。');
  const manualInput = fallbackPage.locator('[data-t="simw-manual-share"] input[readonly]');
  await expect(manualInput).toBeVisible();
  await expect(manualInput).toHaveValue(/\/simulator\/\?u=38&civ=Franks&age=4&techs=67/);
  await fallbackPage.close();

  // 次级入口：「详情」与「浏览全部单位」
  await page.locator('.simw-detail-btn').click();
  await expect(page).toHaveURL(/#\/unit\/38\?civ=Franks$/);
  await expect(page.locator('#unit h1')).toContainText('骑士');

  await page.goto('./#/simulator');
  await expect(page.locator('#simwork .simtab')).toBeVisible();
  await page.locator('.simw-all-units').click();
  await expect(page).toHaveURL(/#\/units$/);
  await expect(page.locator('#ugrid .unit-row').first()).toBeVisible();
});

test('Issue 1912 断言 12（下）：既有 #/unit/:id... 全部路由与站外分享协议零回归', async ({ page }) => {
  await page.goto('./#/unit/38?tab=sim');
  await expect(page.locator('#sim .simtab')).toBeVisible();

  await page.goto('./#/unit/38?tab=sim&civ=Franks');
  await expect(page.locator('#simciv')).toContainText('法兰克');

  await page.goto('./#/unit/38/Franks/4/67?tab=sim&civ=Franks');
  await expect(page.locator('#sim .simtab tr', { hasText: '攻击力' })).toContainText('11');
  await expect(page.locator('#sim .sim-summary')).toContainText('1 项');

  const extResp = await page.goto('./unit/38/?tab=sim&civ=Franks#/unit/38/Franks/4/67?tab=sim&civ=Franks');
  expect(extResp?.status()).toBe(200);
  await expect(page.locator('#sim .simtab tr', { hasText: '攻击力' })).toContainText('11');

  await page.goto('./#unit/38/Franks/4/67');
  await expect(page.locator('#unit-core [data-stat="atk"] .ud-stat-val')).toHaveText('11');
  await expect(page.locator('#sim')).toHaveCount(0);

  await page.goto('./#/unit/38/Franks/4/67/8?tab=sim');
  await expect(page.locator('#sim .simtab tr', { hasText: '攻击力' })).toContainText('11');
  await expect(page).not.toHaveURL(/\/67\/8/);

  await page.goto('./#/unit/38/Franks?tab=ov');
  await expect(page.locator('#unit h1')).toContainText('骑士');
  await expect(page.getByRole('button', { name: '打开科技模拟器' })).toBeVisible();

  await page.goto('./#/unit/38?tab=sim&civ=Aztecs');
  await expect(page.locator('#unit')).toContainText('阿兹特克');
  await expect(page.locator('#sim .simtab')).toHaveCount(0);

  await page.goto('./#/unit/999999?tab=sim');
  await expect(page.locator('.not-found-page h1')).toHaveText('找不到该页');
});
