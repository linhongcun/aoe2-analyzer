import { expect, test, type Locator } from '@playwright/test';
import { guardPage } from './v0290-helpers';

guardPage();
const compare = './#/production?mode=train-compare&v=1&unit=38&age=3&n=10&civs=Franks,Huns';

function geometry(target: Locator) {
  return target.evaluate((el) => {
    const bar = document.querySelector<HTMLElement>('header.tool-head .tool-head-actions')!;
    const { top, bottom, left, width, height } = el.getBoundingClientRect();
    const hit = document.elementFromPoint(left + width / 2, top + height / 2);
    return {
      top,
      bottom,
      topbarBottom: document.querySelector('header.topbar')!.getBoundingClientRect().bottom,
      barTop: bar.getBoundingClientRect().top,
      barPosition: getComputedStyle(bar).position,
      hitTarget: el.contains(hit),
      hitBar: bar.contains(hit),
      scroll: window.scrollY,
    };
  });
}

for (const theme of ['light', 'dark'] as const) {
  test(`R1 自然首屏标题被操作栏盖住，跳到真正可读的标题 ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
    await page.emulateMedia({ reducedMotion: theme === 'dark' ? 'reduce' : 'no-preference' });
    await page.goto(compare);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(page.getByTestId('train-compare-row')).toHaveCount(2);
    const title = page.getByRole('heading', { name: '训练对照结果' });
    const url = page.url();
    const before = await geometry(title);
    expect(before).toMatchObject({ scroll: 0, barPosition: 'fixed', hitBar: true, hitTarget: false });
    expect(before.top).toBeGreaterThanOrEqual(before.barTop);
    expect(before.bottom).toBeLessThan(844);
    const dock = page.getByTestId('calc-dock');
    const jump = dock.getByRole('button', { name: '看结果', exact: true });
    await expect(dock.getByRole('button')).toHaveText(['看结果', '复制对照链接', '重置']);
    if (theme === 'light') await jump.click();
    else await jump.press('Enter');
    await expect(title).toBeFocused();
    await expect
      .poll(async () => {
        const box = await geometry(title);
        return box.hitTarget && box.top >= box.topbarBottom && box.bottom <= box.barTop;
      })
      .toBe(true);
    expect(page.url()).toBe(url);
    await expect(dock.getByRole('button')).toHaveText(['复制对照链接', '重置']);
    await expect(dock.getByRole('button', { name: '复制对照链接' })).toBeEnabled();
    await expect(dock.getByRole('button', { name: '重置' })).toBeEnabled();
  });
}

test('R1 部分露出、状态行换高、滚过与回滚按实际遮挡判定', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-write']);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(compare);
  const title = page.locator('#train-compare-results-title');
  const jump = page.getByRole('button', { name: '看结果', exact: true });
  await expect(title).toBeAttached();
  // Expose most of the heading, but not its bottom. Its center must actually receive hits.
  const initial = await geometry(title);
  await page.evaluate((dy) => window.scrollBy({ top: dy, behavior: 'instant' }), initial.bottom - initial.barTop - 4);
  const partial = await geometry(title);
  expect(partial.hitTarget).toBe(true);
  expect(partial.bottom).toBeGreaterThan(partial.barTop);
  await expect(jump).toHaveCount(0);
  await page.getByRole('button', { name: '复制对照链接' }).click();
  const status = page.getByTestId('calc-dock').getByRole('status', { includeHidden: true });
  await expect(status).toContainText('已复制');
  const covered = await geometry(title);
  expect(covered.scroll).toBe(partial.scroll);
  expect(covered.barTop).toBeLessThanOrEqual(covered.top);
  expect(covered.hitBar).toBe(true);
  await expect(jump).toBeVisible();
  // Change the measured row alone (no React commit, scroll or window resize).
  await status.evaluate((el) => {
    el.hidden = true;
  });
  await expect.poll(() => geometry(title)).toMatchObject({ hitTarget: true });
  await expect(jump).toHaveCount(0);
  const wrap = await page.addStyleTag({ content: 'header.tool-head .tool-head-actions .btn { flex-basis: 60%; }' });
  const buttons = page.getByTestId('calc-dock').locator('.btn');
  expect(await buttons.evaluateAll((els) => new Set(els.map((el) => el.getBoundingClientRect().top)).size)).toBe(2);
  expect((await geometry(title)).hitBar).toBe(true);
  await expect(jump).toBeVisible();
  await wrap.evaluate((el) => el.remove());
  await expect(jump).toHaveCount(0);
  await status.evaluate((el) => {
    el.hidden = false;
  });
  await expect(jump).toBeVisible();
  await page.evaluate(() => window.scrollBy({ top: innerHeight, behavior: 'instant' }));
  expect((await geometry(title)).bottom).toBeLessThan(0);
  await expect(jump).toHaveCount(0);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await expect(jump).toBeVisible();
  await page.setViewportSize({ width: 390, height: 1000 });
  await expect.poll(() => geometry(title)).toMatchObject({ hitTarget: true });
  await expect(jump).toHaveCount(0);
});

test('R1 攻城标题替换后落在新节点，搭配清空后撤掉结果动作', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./#/siege?unit=1258&n=4&bldg=82');
  const title = page.locator('#siege-result-title');
  const original = await title.elementHandle();
  const initial = await geometry(title);
  await page.evaluate((dy) => window.scrollBy({ top: dy, behavior: 'instant' }), initial.top - initial.barTop - 2);
  const covered = await geometry(title);
  expect(covered.top).toBeGreaterThanOrEqual(covered.barTop);
  expect(covered.bottom).toBeLessThan(760);
  expect(covered.hitBar).toBe(true);
  const jump = page.getByRole('button', { name: '看结果', exact: true });
  await expect(jump).toBeVisible();
  await jump.click();
  await expect(title).toBeFocused();
  const qty = page.getByLabel('数量', { exact: true });
  await qty.fill('0');
  await expect(page.locator('#siege-invalid-title')).toBeAttached();
  expect(await original!.evaluate((el) => el.isConnected)).toBe(false);
  await qty.fill('4');
  await expect(title).toBeAttached();
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await jump.press('Enter');
  await expect(title).toBeFocused();
  expect((await geometry(title)).hitTarget).toBe(true);
  const teamFit = './#/team-fit?v=1&mates=Britons&candidate=Franks';
  await page.goto(teamFit);
  await expect(jump).toBeVisible();
  await page.getByRole('button', { name: '重置', exact: true }).click();
  await expect(page.locator('#tf-forward-heading')).toHaveCount(0);
  await expect(jump).toHaveCount(0);
  await page.goto(teamFit);
  await jump.click();
  await expect(page.locator('#tf-forward-heading')).toBeFocused();
});
