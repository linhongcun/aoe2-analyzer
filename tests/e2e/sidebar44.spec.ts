import { expect, test } from '@playwright/test';

test('#44 1280：辨名提示承接至同类对照，原因完整且不溢出', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#unit/441');
  const notice = page.locator('#unit-peers [data-t="peers-confusable"]');
  await expect(notice).toBeVisible();
  const reason = notice.locator('.upeers-confusable-copy p');
  await expect(reason).toHaveText('通用单位 Hussar 的官方名就叫「翼骑兵」，和波兰翼骑兵只差两个字');
  expect(await reason.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

for (const [hash, sel] of [
  ['#unit/569', '#unit h1'],
  ['#unit/1948', '#unit h1'],
  ['#tech/12', '#tech h1'],
  ['#civ/Armenians', '#detail h1'],
  ['#/building/82', '#building h1'],
] as const)
  test(`#44 1280：${hash} 无横向溢出`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('./' + hash);
    await expect(page.locator(sel).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });
