/** 竞技场直帝第 3 专题（issue 2659）入口、窄屏 2+1、同题重入草稿、单告警、双主题 Axe 与六类出站深链 E2E。 */
import AxeBuilder from '@axe-core/playwright';
import { applyTheme, expect, expectNoHorizontalOverflow, nextFrames, openRoute, test } from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

test('home 1100px 3-column preview, #/maps 3-topic card focus return, and Ctrl+K search jump', async ({ page }) => {
  await openRoute(page, '/', '.home-quick-grid', { viewport: { width: 1100, height: 900 }, waitFonts: true });
  const metrics = await page.evaluate(() => {
    const card = document.querySelector('[data-k="strategy"]') as HTMLElement | null;
    const copy = card?.querySelector('.home-task-copy') as HTMLElement | null;
    const pv = card?.querySelector('.home-preview') as HTMLElement | null;
    return {
      cardOverflow: card ? card.scrollWidth - card.clientWidth : -1,
      copyWidth: copy ? copy.getBoundingClientRect().width : 0,
      pvOverflow: pv ? pv.scrollWidth - pv.clientWidth : -1,
    };
  });
  expect(metrics.copyWidth).toBeGreaterThanOrEqual(230);
  expect(metrics.cardOverflow).toBeLessThanOrEqual(0);
  expect(metrics.pvOverflow).toBeLessThanOrEqual(0);
  await expect(page.locator('[data-k="strategy"]')).toContainText('直帝');

  await openRoute(page, '/maps?map=arena', '[data-testid="map-strategy-card"]', { viewport: { width: 390, height: 844 }, waitFonts: true });
  await expect(page.locator('[data-testid="map-strategy-card"]')).toContainText('3 个专题');
  const link = page.locator('[data-testid="map-strategy-link"]');
  await link.scrollIntoViewIfNeeded();
  await link.click();
  await expect(page.locator('#strategy-page')).toBeVisible();
  await page.goBack();
  await nextFrames(page, 4);
  expect(await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe('map-strategy-link');

  await page.keyboard.press('Control+k');
  const searchInput = page.getByRole('combobox', { name: '全局搜索', exact: true });
  await searchInput.fill('直帝');
  await expect(page.locator('.cmdk-list li').filter({ hasText: '战略 · 竞技场直帝火药推进与时间窗博弈' })).toBeVisible();
  await page.locator('.cmdk-list li').filter({ hasText: '战略 · 竞技场直帝火药推进与时间窗博弈' }).click();
  await expect(page).toHaveURL(/#\/strategy\?map=arena&topic=fast-imperial/);
  await expect(page.locator('#fi-window-heading')).toBeVisible();
});

test('desktop 1280 3-tab row, cold-open old topics 360/390 2+1 full-width last tab, and Axe', async ({ page }) => {
  await openRoute(page, '/strategy?map=arena&topic=fast-imperial', '#fi-window-heading', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  const tabRectsDesktop = await page.locator('.st-topic-tab').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
  expect(tabRectsDesktop).toHaveLength(3);
  expect(new Set(tabRectsDesktop).size).toBe(1);
  await expect(page.locator('#strategy-results')).toContainText('6.65 分');
  await expect(page.locator('#strategy-results')).toContainText('22:21.1');
  await expect(page.locator('#strategy-results')).toContainText('37.30 秒');
  await expect(page.locator('#strategy-results')).toContainText('8A–2B');

  // Verify outbound links have zero /siege tech 10 leakage
  const siegeHref = await page.locator('.st-tool-link', { hasText: '攻城复算' }).getAttribute('href');
  expect(siegeHref).toContain('#/siege?');
  expect(siegeHref).not.toContain('techs=10');
  const sandboxHref = await page.locator('.st-tool-link', { hasText: '沙盘' }).getAttribute('href');
  expect(sandboxHref).toContain('age=4');
  expect(sandboxHref).toContain('prod=5%3A87%3A2%2C36%3A49%3A1');
  const prodHref = await page.locator('.st-tool-link', { hasText: '持续生产（火药供给）' }).getAttribute('href');
  expect(prodHref).toContain('techs=47');
  expect(prodHref).toContain('rows=5%3A87%3A2%2C36%3A49%3A1');

  // 56-civ matrix role labels and inline evidence
  await page.getByRole('button', { name: '逐国核对 · 56 国' }).click();
  await expect(page.locator('#strategy-56-table .st-56-card')).toHaveCount(56);
  await page.locator('#strategy-56-table .st-56-card', { hasText: '土耳其' }).getByRole('button', { name: '查看土耳其依据' }).click();
  await expect(page.locator('#strategy-56-table .st-56-evidence')).toBeVisible();

  await applyTheme(page, 'light');
  await nextFrames(page, 4);
  await expectNoHorizontalOverflow(page);
  expect((await new AxeBuilder({ page }).include('#strategy-page').withTags(AXE_TAGS).analyze()).violations).toEqual([]);
  await applyTheme(page, 'dark');
  await nextFrames(page, 4);
  await page.waitForTimeout(300);
  await expectNoHorizontalOverflow(page);
  expect((await new AxeBuilder({ page }).include('#strategy-page').withTags(AXE_TAGS).analyze()).violations).toEqual([]);

  // Cold-open old topics at 360px & 390px verify 2+1 wrapping with full-width 3rd button
  for (const [path, w] of [
    ['/strategy?map=arena&topic=relics', 360],
    ['/strategy?map=arena&topic=castle-drop', 390],
  ] as const) {
    await openRoute(page, path, '.st-topic-tab', { viewport: { width: w, height: 844 }, waitFonts: true });
    await expectNoHorizontalOverflow(page);
    const tabs = await page.locator('.st-topic-tab').evaluateAll((els) =>
      els.map((e) => {
        const r = e.getBoundingClientRect();
        return { top: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
      }),
    );
    expect(tabs).toHaveLength(3);
    expect(tabs[0]!.top).toBe(tabs[1]!.top);
    expect(tabs[2]!.top).toBeGreaterThan(tabs[0]!.top);
    expect(tabs[2]!.w).toBeGreaterThan(tabs[0]!.w + 40);
    for (const t of tabs) expect(t.h).toBeGreaterThanOrEqual(44);
  }
});

test('PUSH/POP re-entry clears draft vs same-URL cancel keeps draft, single merged alert, and conflict button', async ({ page }) => {
  // Start from aimp=21, enter incomplete "20.", Ctrl+K search "直帝" (PUSH to default URL) -> clears draft & displays 20.5
  await openRoute(page, '/strategy?map=arena&topic=fast-imperial&aimp=21', '#fi-aimp', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  const aimpInput = page.locator('#fi-aimp');
  await aimpInput.fill('20.');
  await expect(aimpInput).toHaveValue('20.');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);

  await page.keyboard.press('Control+k');
  const searchInput = page.getByRole('combobox', { name: '全局搜索', exact: true });
  await searchInput.fill('直帝');
  await page.locator('.cmdk-list li').filter({ hasText: '战略 · 竞技场直帝火药推进与时间窗博弈' }).click();
  await expect(aimpInput).toHaveValue('20.5');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);

  // R2 P2-1 control: on default URL, enter "20." then select identical URL via Ctrl+K -> cancel keeps draft & alert
  await aimpInput.fill('20.');
  await expect(aimpInput).toHaveValue('20.');
  await page.keyboard.press('Control+k');
  const searchInput2 = page.getByRole('combobox', { name: '全局搜索', exact: true });
  await searchInput2.fill('直帝');
  await page.locator('.cmdk-list li').filter({ hasText: '战略 · 竞技场直帝火药推进与时间窗博弈' }).click();
  await expect(aimpInput).toHaveValue('20.');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);

  // Single merged .st-banner-bad[role="alert"] when both invalid param AND conflict exist
  await openRoute(page, '/strategy?map=arena&topic=fast-imperial&civ=Italians&gart=1&aimp=30', '#fi-conflict-gart', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);
  await page.locator('#fi-conflict-gart').click();
  await expect(page.locator('#fi-conflict-gart')).toHaveCount(0);
});
