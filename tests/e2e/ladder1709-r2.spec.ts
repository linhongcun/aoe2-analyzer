import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const ASSET = /\/ladder-4v4-rm-e1200-1400-90d-[\w-]+\.json$/;
const snapshot = readFileSync('data/game/ladder-4v4-rm-e1200-1400-90d.json');
const entry = (page: Page) =>
  page.evaluate(() => ({ hash: location.hash, key: history.state.key, idx: history.state.idx, hold: history.state.usr?.mapsListHold }));
const directory = (page: Page) => page.getByRole('button', { name: '返回目录', exact: true });
const tactics = (page: Page) => page.getByRole('button', { name: '奇招技巧', exact: true });
const mode = (page: Page) => page.getByRole('combobox', { name: '模式', exact: true });

test('#1709 R2 主干对照：目录同页放宽后可切换战术，保留 hold', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./#/maps?map=arabia');
  await expect(tactics(page)).toBeVisible();
  await directory(page).click();
  await expect(tactics(page)).toBeHidden();
  const held = await entry(page);
  expect(held.hold).toBe('map:arabia');
  await page.setViewportSize({ width: 1280, height: 800 });
  expect(await entry(page)).toEqual(held);
  await tactics(page).click();
  await expect(page).toHaveURL(/tier=trick/);
  expect(await entry(page)).toMatchObject({ idx: held.idx, hold: held.hold });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(tactics(page)).toBeHidden();
});

test('#1709 R2 跨断点不重放封存意图，可接受新条件和天梯跳转', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./#/maps?map=arabia');
  await expect(tactics(page)).toBeVisible();
  const index = (await entry(page)).idx;
  await page.evaluate(() => {
    const select = document.querySelector<HTMLSelectElement>('.stats-conditions select')!;
    select.value = '1v1';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    document.querySelector<HTMLButtonElement>('.map-back')!.click();
    [...document.querySelectorAll<HTMLButtonElement>('#map-tactics button')].find((button) => button.textContent?.trim() === '奇招技巧')!.click();
  });
  await expect(mode(page)).toBeHidden();
  const held = await entry(page);
  // The already submitted stats write survives; the late tactics intent does not.
  expect(held).toMatchObject({ idx: index, hold: 'map:arabia' });
  expect(held.hash).toContain('statsMode=1v1');
  expect(held.hash).not.toContain('tier=');
  await page.setViewportSize({ width: 900, height: 800 });
  await expect(mode(page)).toHaveValue('1v1');
  expect(await entry(page)).toEqual(held);
  await mode(page).selectOption('4v4');
  await expect(page).toHaveURL(/statsMode=4v4/);
  expect((await entry(page)).hash).not.toContain('tier=');
  await tactics(page).click();
  await expect(page).toHaveURL(/tier=trick/);
  expect(await entry(page)).toMatchObject({ idx: index, hold: held.hold });
  await page.getByTestId('map-stats-ladder-link').click();
  await expect(page).toHaveURL(/#\/ladder\?mode=4v4&map=arabia/);
  expect((await entry(page)).idx).toBe(index + 1);
  await page.goBack();
  await expect(page.getByTestId('map-stats-ladder-link')).toBeFocused();
  expect(await entry(page)).toMatchObject({ idx: index, hold: held.hold });
  expect((await entry(page)).hash).toContain('tier=trick');
  await page.setViewportSize({ width: 899, height: 844 });
  await expect(mode(page)).toBeHidden();
});

for (const success of [true, false]) {
  for (const moved of [true, false]) {
    test(`#1709 R2 慢重试${success ? '成功' : '失败'}，${moved ? 'Tab 移开后不抢焦' : '未移开则回焦'}`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      const reads: string[] = [];
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route(ASSET, async (route) => {
        reads.push(route.request().url());
        if (reads.length === 1) return route.fulfill({ status: 404 });
        await gate;
        return route.fulfill(success ? { contentType: 'application/json', body: snapshot } : { status: 404 });
      });
      await page.goto('./#/ladder');
      const feedback = page.getByTestId('stats-feedback');
      const retry = feedback.getByRole('button', { name: '重试' });
      const map = page.getByRole('combobox', { name: '地图', exact: true });
      await retry.press('Enter');
      await expect(feedback).toHaveAttribute('data-status', 'loading');
      await expect.poll(() => reads.length).toBe(2);
      if (moved) {
        for (let i = 0; i < 20 && !(await map.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab');
        await expect(map).toBeFocused();
      }
      release();
      await expect(feedback).toHaveAttribute('data-status', success ? 'ready' : 'static-read-error');
      await expect(moved ? map : success ? feedback.getByRole('heading') : retry).toBeFocused();
      await expect(page).toHaveURL(/#\/ladder$/);
      expect(reads).toEqual([reads[0], reads[0]]);
    });
  }
}
