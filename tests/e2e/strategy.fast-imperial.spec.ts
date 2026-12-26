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
  await expect(page.locator('#strategy-56-table .st-56-evidence')).toContainText('50 HP');
  await expect(page.locator('#strategy-56-table .st-56-evidence')).toContainText('100 HP');
  await expect(page.locator('#strategy-civ-matrix')).not.toContainText('抵帝零秒出火枪与手推炮');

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
  await page.locator('#fi-conflict-gart').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#fi-conflict-gart')).toHaveCount(0);
  // P1-2: fixing gart MUST keep aimp=30 in URL, alert, copy disabled, and NOT misreport 火枪不可训
  await expect(page).toHaveURL(/aimp=30/);
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);
  await expect(page.locator('[data-dock-action^="action-0:"]')).toBeDisabled();
  await expect(page.locator('#strategy-results')).not.toContainText('火枪不可训');
});

test('R1 regressions: civ switch input rebind & hidden error clear, fail-closed invalid params, rollover, counters, zero labels', async ({ page }) => {
  // P1-1a: cold open Britons -> switch to Turks -> edit ar/sw/gsn
  await openRoute(page, '/strategy?map=arena&topic=fast-imperial&civ=Britons', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  // P2-3: Britons dual-none army cost shows 不适用
  await expect(page.locator('#strategy-results')).toContainText('不适用');
  await page.getByRole('button', { name: '逐国核对 · 56 国' }).click();
  await page.locator('#strategy-56-table .st-56-card', { hasText: '土耳其' }).getByRole('button', { name: '将土耳其设为攻方' }).click();
  await expect(page.locator('#fi-sw')).toBeVisible();
  await page.locator('#fi-sw').fill('2');
  await page.locator('#fi-ar').fill('4');
  await page.locator('#fi-gsn').fill('3');
  await expect(page).toHaveURL(/sw=2/);
  await expect(page).toHaveURL(/ar=4/);
  await expect(page).toHaveURL(/gsn=3/);

  // P1-1b & c: clear fi-sw -> switch to Britons -> hidden error cleared & copy enabled -> switch back to Turks -> editable
  await page.locator('#fi-sw').fill('');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);
  await expect(page.locator('[data-dock-action^="action-0:"]')).toBeDisabled();
  await page.locator('#strategy-56-table .st-56-card', { hasText: '不列颠' }).getByRole('button', { name: '将不列颠设为攻方' }).click();
  await expect(page.locator('#fi-sw')).toHaveCount(0);
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
  await expect(page.locator('[data-dock-action^="action-0:"]')).toBeEnabled();
  await page.locator('#strategy-56-table .st-56-card', { hasText: '土耳其' }).getByRole('button', { name: '将土耳其设为攻方' }).click();
  await page.locator('#fi-sw').fill('2');
  await expect(page).toHaveURL(/sw=2/);

  // P1-2: invalid dtier / drole / pre / sw fail-closed + focus target
  await openRoute(page, '/strategy?map=arena&topic=fast-imperial&dtier=bad', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).not.toContainText('22:21.1');
  await expect(page.locator('#strategy-results')).not.toContainText('6.65 分');
  await page.locator('[data-dock-action^="action-3:"]').click();
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('fi-dtier');

  await openRoute(page, '/strategy?map=arena&topic=fast-imperial&size=4v4&drole=bad', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).not.toContainText('7.17 分');
  await page.locator('[data-dock-action^="action-3:"]').click();
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('fi-drole');

  await openRoute(page, '/strategy?map=arena&topic=fast-imperial&civ=Bohemians&pre=2', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('预攒无效');
  await expect(page.locator('#strategy-results')).not.toContainText('28 火枪');

  await openRoute(page, '/strategy?map=arena&topic=fast-imperial&sw=3', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('请修正靶场、攻城厂、观察时长或预攒参数');

  // P2-1 & P2-3: rollover 22:00 and post=0 -> 0 资源, 0 秒 in .num.nw
  await openRoute(page, '/strategy?map=arena&topic=fast-imperial&civ=Italians&aimp=20.33', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('22:00');
  await expect(page.locator('#strategy-results')).not.toContainText('21:60');

  await openRoute(page, '/strategy?map=arena&topic=fast-imperial&civ=Turks&post=0', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('0 资源');
  const node2Wait = page.locator('.st-fi-node').nth(1).locator('.num.nw', { hasText: '0 秒' });
  await expect(node2Wait).toBeVisible();
  // P2-2: defender-specific scenario matching (#3 for Italians, #4 for Byzantines)
  await expect(page.locator('.st-fi-duel-card.is-match')).toHaveCount(1);
  await expect(page.locator('.st-fi-duel-card.is-match')).toContainText('3. 意大利零科佣兵');
  await openRoute(page, '/strategy?map=arena&topic=fast-imperial&civ=Turks&opp=Byzantines', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('.st-fi-duel-card.is-match')).toHaveCount(1);
  await expect(page.locator('.st-fi-duel-card.is-match')).toContainText('4. 拜占庭折扣精锐掷矛');
});

test('R2 regressions: ordinary edits preserve untouched raw invalid URL params, default fixes clear errors, and 75 HP stays single-line', async ({ page }) => {
  // R2 P1 repro 1: Italians gart=1 & aimp=30 -> Enter remove gart -> click 远 · P90 -> aimp=30 stays, raw 30 displayed -> fix to default 20.5 unlocks copy
  await openRoute(page, '/strategy?map=arena&topic=fast-imperial&civ=Italians&gart=1&aimp=30', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('#fi-aimp')).toHaveValue('30');
  await page.locator('#fi-conflict-gart').press('Enter');
  await expect(page).toHaveURL(/aimp=30/);
  await expect(page).not.toHaveURL(/gart=/);
  await page.getByRole('group', { name: '推进距离' }).getByRole('button', { name: '远 · P90' }).click();
  await expect(page).toHaveURL(/dtier=p90/);
  await expect(page).toHaveURL(/aimp=30/);
  await expect(page.locator('#fi-aimp')).toHaveValue('30');
  await expect(page.locator('#strategy-results')).not.toContainText('24:17.5');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);
  await expect(page.locator('[data-dock-action^="action-0:"]')).toBeDisabled();
  await page.locator('#fi-aimp').fill('20.5');
  await expect(page).not.toHaveURL(/aimp=/);
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
  await expect(page.locator('[data-dock-action^="action-0:"]')).toBeEnabled();

  // R2 P1 repro 2: sw=3 & aimp=30 & dtcs=4 -> edit sw=2 preserves aimp=30 & dtcs=4 -> fix sw=1 & aimp=20.5 unlocks copy
  await openRoute(page, '/strategy?map=arena&topic=fast-imperial&sw=3&aimp=30&dtcs=4', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('#fi-sw')).toHaveValue('3');
  await expect(page.locator('#fi-aimp')).toHaveValue('30');
  await page.locator('#fi-sw').fill('2');
  await expect(page).toHaveURL(/sw=2/);
  await expect(page).toHaveURL(/aimp=30/);
  await expect(page).toHaveURL(/dtcs=4/);
  await expect(page.locator('#strategy-results')).not.toContainText('22:21.1');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);
  await expect(page.locator('[data-dock-action^="action-0:"]')).toBeDisabled();
  await page.locator('#fi-sw').fill('1');
  await expect(page).not.toHaveURL(/sw=/);
  await expect(page).toHaveURL(/aimp=30/);
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);
  await page.locator('#fi-aimp').fill('20.5');
  await expect(page).not.toHaveURL(/aimp=/);
  await expect(page).toHaveURL(/dtcs=4/);
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
  await expect(page.locator('[data-dock-action^="action-0:"]')).toBeEnabled();

  // R2 P1 repro 3: Bohemians pre=2 & dtier=bad -> click 远 · P90 keeps pre=2 -> clicking #fi-pre sets default ON and clears error
  await openRoute(page, '/strategy?map=arena&topic=fast-imperial&civ=Bohemians&pre=2&dtier=bad', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await page.getByRole('group', { name: '推进距离' }).getByRole('button', { name: '远 · P90' }).click();
  await expect(page).toHaveURL(/dtier=p90/);
  await expect(page).toHaveURL(/pre=2/);
  await expect(page.locator('#strategy-results')).toContainText('预攒无效');
  await expect(page.locator('#strategy-results')).not.toContainText('28 火枪');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);
  await expect(page.locator('[data-dock-action^="action-0:"]')).toBeDisabled();
  await page.locator('#fi-pre').click();
  await expect(page).not.toHaveURL(/pre=/);
  await expect(page.locator('#fi-pre')).toBeChecked();
  await expect(page.locator('#strategy-results')).toContainText('28 火枪');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
  await expect(page.locator('[data-dock-action^="action-0:"]')).toBeEnabled();

  // R2 P2: 1280 light 56-civ Turks evidence renders 75 HP / 50 HP / 100 HP each on a single line (.num.nw)
  await openRoute(page, '/strategy?map=arena&topic=fast-imperial&civ=Turks', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    theme: 'light',
    waitFonts: true,
  });
  await page.getByRole('button', { name: '逐国核对 · 56 国' }).click();
  await page.locator('#strategy-56-table .st-56-card', { hasText: '土耳其' }).getByRole('button', { name: '查看土耳其依据' }).click();
  const evBox = page.locator('#strategy-56-table .st-56-card', { hasText: '土耳其' }).locator('.st-56-evidence');
  await expect(evBox).toBeVisible();
  for (const token of ['75 HP', '50 HP', '100 HP']) {
    const rectsCount = await evBox.locator('.num.nw', { hasText: token }).first().evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return range.getClientRects().length;
    });
    expect(rectsCount, `Turks evidence ${token} single-line`).toBe(1);
  }
});

test('R3 regressions: matrix/size/picker single-side incremental patches, unified cleanup notices, and copy status reset', async ({ page }) => {
  const pickCiv = async (id: string, en: string) => {
    await page.locator(`#${id}`).click();
    await page.locator('.cp-panel .cp-q').fill(en);
    await page.locator(`.cp-panel [role="option"][data-civ="${en}"]`).click();
  };
  const open56 = async () => {
    const toggle = page.getByRole('button', { name: '逐国核对 · 56 国' });
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
    await expect(page.locator('#strategy-56-table')).toBeVisible();
  };

  // R3 P1 #1: Italians gart=1 & aimp=30 -> Enter remove gart -> 远 · P90 -> 56-civ set Byzantines opp keeps aimp=30
  await openRoute(page, '/strategy?map=arena&topic=fast-imperial&civ=Italians&gart=1&aimp=30', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await page.locator('#fi-conflict-gart').press('Enter');
  await page.getByRole('group', { name: '推进距离' }).getByRole('button', { name: '远 · P90' }).click();
  await open56();
  await page.locator('#strategy-56-table .st-56-card', { hasText: '拜占庭' }).getByRole('button', { name: '将拜占庭设为守方' }).click();
  await expect(page).toHaveURL(/aimp=30/);
  await expect(page).toHaveURL(/opp=Byzantines/);
  await expect(page.locator('#fi-aimp')).toHaveValue('30');
  await expect(page.locator('#strategy-results')).not.toContainText('24:17.5');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);
  await expect(page.locator('[data-dock-action^="action-0:"]')).toBeDisabled();

  // R3 P1 #2: 5-way matrix on &aimp=30&dtcs=4 (left picker opp, curated highlight card opp, 56-civ opp, 56-civ self, size 2v2)
  await openRoute(page, '/strategy?map=arena&topic=fast-imperial&aimp=30&dtcs=4', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await pickCiv('strategy-civ-opp', 'Byzantines');
  await expect(page).toHaveURL(/aimp=30/);
  await expect(page).toHaveURL(/opp=Byzantines/);
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);
  await expect(page.locator('[data-dock-action^="action-0:"]')).toBeDisabled();

  await page.locator('#strategy-civ-matrix .st-civ-card').first().getByRole('button', { name: /设为守方/ }).click();
  await expect(page).toHaveURL(/aimp=30/);
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);
  await expect(page.locator('[data-dock-action^="action-0:"]')).toBeDisabled();

  await open56();
  await page.locator('#strategy-56-table .st-56-card', { hasText: '拜占庭' }).getByRole('button', { name: '将拜占庭设为守方' }).click();
  await expect(page).toHaveURL(/aimp=30/);
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);
  await page.locator('#strategy-56-table .st-56-card', { hasText: '西班牙' }).getByRole('button', { name: '将西班牙设为攻方' }).click();
  await expect(page).toHaveURL(/aimp=30/);
  await expect(page).toHaveURL(/civ=Spanish/);
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);

  await page.getByRole('group', { name: '选择对局规模' }).getByRole('button', { name: '2v2' }).click();
  await expect(page).toHaveURL(/size=2v2/);
  await expect(page).toHaveURL(/aimp=30/);
  await expect(page).toHaveURL(/dtcs=4/);
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);
  await expect(page.locator('[data-dock-action^="action-0:"]')).toBeDisabled();

  await page.locator('#fi-aimp').fill('20.5');
  await expect(page).not.toHaveURL(/aimp=/);
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
  await expect(page.locator('[data-dock-action^="action-0:"]')).toBeEnabled();

  // R3 P1 #3: Bohemians pre=2 & dtier=bad -> P90 -> 56-civ set opp keeps pre=2
  await openRoute(page, '/strategy?map=arena&topic=fast-imperial&civ=Bohemians&pre=2&dtier=bad', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await page.getByRole('group', { name: '推进距离' }).getByRole('button', { name: '远 · P90' }).click();
  await open56();
  await page.locator('#strategy-56-table .st-56-card', { hasText: '拜占庭' }).getByRole('button', { name: '将拜占庭设为守方' }).click();
  await expect(page).toHaveURL(/pre=2/);
  await expect(page.locator('#strategy-results')).toContainText('预攒无效');
  await expect(page.locator('#strategy-results')).not.toContainText('28 火枪');
  await expect(page.locator('[data-dock-action^="action-0:"]')).toBeDisabled();

  // R3 P1 #4: single-side invalid civ/opp isolation
  await openRoute(page, '/strategy?map=arena&topic=fast-imperial&opp=bad', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await pickCiv('strategy-civ-self', 'Spanish');
  await expect(page).toHaveURL(/civ=Spanish/);
  await expect(page).toHaveURL(/opp=bad/);
  await openRoute(page, '/strategy?map=arena&topic=fast-imperial&civ=bad', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await pickCiv('strategy-civ-opp', 'Byzantines');
  await expect(page).toHaveURL(/civ=bad/);
  await expect(page).toHaveURL(/opp=Byzantines/);
});

test('R3 P2 regressions: unified cleanup notices from left CivPicker and edit clears stale copy success/failure state', async ({ page }) => {
  const pickCiv = async (id: string, en: string) => {
    await page.locator(`#${id}`).click();
    await page.locator('.cp-panel .cp-q').fill(en);
    await page.locator(`.cp-panel [role="option"][data-civ="${en}"]`).click();
  };

  // R3 P2 #1: unified cleanup notice from left CivPicker (single merged message)
  await openRoute(page, '/strategy?map=arena&topic=fast-imperial&civ=Turks&gart=1', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await pickCiv('strategy-civ-self', 'Italians');
  await expect(page).not.toHaveURL(/gart=/);
  await expect(page.locator('.st-live-status')).toContainText('已同步清理不适用条件：火炮术。');

  await openRoute(page, '/strategy?map=arena&topic=fast-imperial&civ=Bohemians&pre=0&gsu=1709', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await pickCiv('strategy-civ-self', 'Turks');
  await expect(page).not.toHaveURL(/pre=/);
  await expect(page).not.toHaveURL(/gsu=/);
  await expect(page.locator('.st-live-status')).toContainText('榴弹炮（切回手推炮）、升帝途中预攒');

  // R3 P2 #2: edit clears stale copy success & copy failure/manual box status
  await openRoute(page, '/strategy?map=arena&topic=fast-imperial', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await page.evaluate(() => {
    let shouldFail = false;
    (window as unknown as { __setCopyFail?: (v: boolean) => void }).__setCopyFail = (v) => { shouldFail = v; };
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async () => {
          if (shouldFail) throw new Error('denied');
        },
      },
    });
  });
  await page.evaluate(() => (window as unknown as { __setCopyFail?: (v: boolean) => void }).__setCopyFail?.(false));
  await page.locator('[data-dock-action^="action-0:"]').click();
  await expect(page.locator('#strategy-page')).toContainText('方案链接已复制');
  await page.getByRole('group', { name: '推进距离' }).getByRole('button', { name: '远 · P90' }).click();
  await expect(page.locator('#strategy-page')).not.toContainText('方案链接已复制');

  await page.evaluate(() => (window as unknown as { __setCopyFail?: (v: boolean) => void }).__setCopyFail?.(true));
  await page.locator('[data-dock-action^="action-0:"]').click();
  await expect(page.locator('#strategy-page')).toContainText('未能复制，请手动复制链接');
  await expect(page.locator('.st-manual-copy')).toBeVisible();
  await page.getByRole('group', { name: '推进距离' }).getByRole('button', { name: '典型 · P50' }).click();
  await expect(page.locator('#strategy-page')).not.toContainText('未能复制，请手动复制链接');
  await expect(page.locator('.st-manual-copy')).toHaveCount(0);
});
