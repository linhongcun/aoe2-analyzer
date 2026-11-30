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

for (const action of ['bar', 'POP'] as const) {
  test(`#1709 联验 Arabia 指定版本和战术条件：工具 ${action} 与天梯回程各自恢复`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const pin = '67dc06c088e5b541a0b8e01732e16bfd6c59ba118c28420595b68d048e627fcb';
    const search = `map=arabia&civ=Franks&tier=framework&age=feudal&statsMode=1v1&statsElo=all&statsPeriod=90d&statsV=${pin}`;
    const href = `#/maps?${search}`;
    const card = page.locator('[data-tactic-id="arabia-feudal-scouts"]');
    const toggle = card.locator('.mt-toggle-btn');
    const tool = card.locator('a[href="#/duel"]');
    const bar = page.getByTestId('map-tactic-return-bar').getByRole('link');
    const ladder = page.getByTestId('map-stats-ladder-link');
    const storedVisits = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('aoe2.mapTacticReturn.v1') ?? '[]'));
    const token = () => page.evaluate(() => history.state?.aoe2ReturnEntry);
    await page.goto(`./${href}`);
    await toggle.press('Enter');
    await expect(tool).toBeVisible();
    const source = await entry(page);

    if (action === 'bar') {
      const popupPromise = page.context().waitForEvent('page');
      await tool.click({ modifiers: ['ControlOrMeta'] });
      const popup = await popupPromise;
      try {
        await expect(popup).toHaveURL(/#\/duel\?/);
        await expect(popup.getByTestId('map-tactic-return-bar')).toHaveCount(0);
        expect(await entry(page)).toEqual(source);
        expect(await token()).toBeUndefined();
        expect(await storedVisits()).toEqual([]);
      } finally {
        await popup.close();
      }
    }

    await tool.press('Enter');
    await expect(bar).toHaveAttribute('href', href);
    const toolEntry = await entry(page);
    expect(toolEntry.idx).toBe(source.idx + 1);
    expect(toolEntry.key).not.toBe(source.key);
    const [visit] = await storedVisits();
    expect(visit).toMatchObject({ mapId: 'arabia', originSearch: search, originIdx: source.idx, originTacticId: 'arabia-feudal-scouts' });
    expect(visit.consumed).toBeUndefined();
    if (action === 'bar') await bar.press('Enter');
    else await page.goBack();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(toggle).toBeFocused();
    const returned = await entry(page);
    expect(returned.hash).toBe(href);
    if (action === 'POP') {
      expect(returned.key).toBe(source.key);
      expect(returned.idx).toBe(source.idx);
      expect(await token()).toBe(visit.id);
    } else {
      expect(returned.key).not.toBe(source.key);
      expect(returned.idx).toBe(toolEntry.idx + 1);
    }
    await expect
      .poll(() =>
        card.evaluate((el) => {
          const y = el.getBoundingClientRect().top;
          const topbar = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
          return y >= topbar - 1 && y < topbar + 180;
        }),
      )
      .toBe(true);
    expect(await storedVisits()).toEqual([expect.objectContaining({ id: visit.id, consumed: true })]);
    if (action === 'bar') await page.goBack();
    else await page.goForward();
    await expect(page).toHaveURL(/#\/duel\?/);
    await expect(bar).toHaveCount(0);
    if (action === 'bar') await page.goForward();
    else await page.goBack();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');

    await ladder.press('Enter');
    await expect(page.getByTestId('stats-feedback')).toHaveAttribute('data-status', 'version-unavailable');
    expect((await entry(page)).hash).toContain(`v=${pin}`);
    await page.getByRole('link', { name: '返回阿拉伯地图' }).press('Enter');
    await expect(ladder).toBeFocused();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect((await entry(page)).hash).toBe(href);
    expect((await entry(page)).idx).toBe(returned.idx);
    expect(await storedVisits()).toEqual([expect.objectContaining({ id: visit.id, consumed: true })]);
  });
}

test('#1709 联验战术写移除旧工具后不捕获访次或封住新输入', async ({ page }) => {
  await page.goto('./#/maps?map=arabia');
  const card = page.locator('[data-tactic-id="arabia-feudal-scouts"]');
  await card.locator('.mt-toggle-btn').press('Enter');
  const tool = card.locator('a[href="#/duel"]');
  const origin = await entry(page);
  await tool.evaluate((link: HTMLAnchorElement) => {
    const tricks = [...document.querySelectorAll<HTMLButtonElement>('#map-tactics button')].find((button) => button.textContent?.trim() === '奇招技巧');
    tricks!.click();
    link.click();
  });
  await expect(page).toHaveURL(/#\/maps\?map=arabia&tier=trick$/);
  await expect(tool).toHaveCount(0);
  expect(await page.evaluate(() => ({ visit: sessionStorage.getItem('aoe2.mapTacticReturn.v1'), token: history.state.aoe2ReturnEntry }))).toEqual({
    visit: null,
    token: undefined,
  });
  expect((await entry(page)).idx).toBe(origin.idx);
  await mode(page).selectOption('1v1');
  await expect(page).toHaveURL(/tier=trick&statsMode=1v1/);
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
