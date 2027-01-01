/**
 * 阿拉伯第 3 专题「边路步弓体系与封建压制」端到端验收（issue 2673）。
 */
import AxeBuilder from '@axe-core/playwright';
import { pickEntityOption } from './helpers/entityPicker';
import { expect, nextFrames, openRoute, test } from './helpers/journey';

test('entry flow from maps preserves 3v3, search resolves flank-archer, and core interactions work', async ({ page }) => {
  await openRoute(page, '/maps?map=arabia&size=3v3', '[data-testid="map-strategy-card"]', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('[data-testid="map-strategy-card"]')).toContainText('4 个专题');
  await page.locator('[data-testid="map-strategy-link"]').click();
  await expect(page).toHaveURL(/size=3v3/);
  await pickEntityOption(page, '#st-topic', 'flank-archer');
  await expect(page).toHaveURL(/topic=flank-archer/);
  await expect(page).toHaveURL(/size=3v3/);
  // From hill-control (default age 3), flank-archer preserves supported age 3 (24 villagers), then switching to feudal gives 20.
  await expect(page.locator('#strategy-results')).toContainText('24 人');
  await expect(page.locator('.st-card', { hasText: '边家主金至次金' })).toContainText('29.87 格');
  await page.getByRole('radio', { name: '封建时代' }).click();
  await expect(page.locator('#strategy-results')).toContainText('20 人');

  // Global search direct jump without v=1
  await page.keyboard.press('Control+k');
  const searchInput = page.locator('[role="dialog"] input[type="search"], [role="dialog"] input').first();
  await searchInput.fill('边路步弓');
  await expect(page.locator('[role="dialog"]')).toContainText('阿拉伯半岛边路步弓压制');
  await searchInput.press('Enter');
  await expect(page).toHaveURL(/topic=flank-archer/);
  expect(page.url()).not.toContain('v=1');

  // Quick civ switch expand/collapse (12 civs incl. Bulgarians/Spanish/Burmese) + Castle upgrade cost
  await page.getByRole('button', { name: '展开更多代表文明（12 国）' }).click();
  await expect(page.locator('.st-af-quick-grid button')).toHaveCount(12);
  await expect(page.locator('.st-af-quick-grid button', { hasText: '保加利亚' })).toBeVisible();
  await expect(page.locator('.st-af-quick-grid button', { hasText: '西班牙' })).toBeVisible();
  await expect(page.locator('.st-af-quick-grid button', { hasText: '缅甸' })).toBeVisible();
  await page.getByRole('radio', { name: '城堡时代' }).click();
  await expect(page.locator('#strategy-results')).toContainText('8 格');
  // P1-3: per-resource rounded villager breakdown on default Britons feudal & single-range castle
  await page.locator('#af-ranges button', { hasText: '1 座' }).click();
  await expect(page.locator('.st-sub-card').first()).toContainText('3 伐木');
  await expect(page.locator('.st-sub-card').first()).toContainText('7 采金');
  await expect(page.locator('.st-sub-card').nth(1)).toContainText('5 农夫');
  await page.locator('#af-ranges button', { hasText: '2 座' }).click();
  await page.getByRole('button', { name: /第 3 层/ }).click();
  await expect(page.locator('#strategy-results')).toContainText('175 食 100 金');
  // P1-2: Layer 4 generic mixed rows reseed uses 175F generic farm (109.90 / 93.65)
  await page.getByRole('button', { name: /第 4 层/ }).click();
  await expect(page.locator('#strategy-results')).toContainText('109.90 木/分');
  await expect(page.locator('#strategy-results')).toContainText('93.65 木/分');

  // P1-1: Thumb Ring accuracy reflects sim.acc (85% off / 100% on) & separates fixed 80% scenario
  await openRoute(page, '/strategy?map=arabia&topic=flank-archer&civ=Chinese&age=3', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('#strategy-results')).toContainText('100%');
  await page.getByRole('button', { name: /集火秒织布机村民明细/ }).click();
  await expect(page.locator('#strategy-results')).toContainText('固定 80% 命中情景');
  await page.locator('#af-ctech button', { hasText: '扳指' }).click();
  await expect(page.locator('#strategy-results')).toContainText('85%');

  // P1-4: Chinese feudal -> hill-control castle -> return flank-archer matches direct castle switch (no Bow Saw 203)
  await openRoute(page, '/strategy?map=arabia&topic=flank-archer&civ=Chinese&age=2', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await page.getByRole('radio', { name: '城堡时代' }).click();
  await expect(page.locator('#strategy-results')).toContainText('23 人');
  const directUrl = page.url();
  expect(directUrl).not.toContain('etech=');
  await openRoute(page, '/strategy?map=arabia&topic=flank-archer&civ=Chinese&age=2', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await pickEntityOption(page, '#st-topic', 'hill-control');
  await page.getByRole('radio', { name: '城堡时代' }).click();
  await pickEntityOption(page, '#st-topic', 'flank-archer');
  await expect(page.locator('#strategy-results')).toContainText('23 人');
  expect(page.url()).toBe(directUrl);
  expect(page.url()).not.toContain('etech=');
  expect(page.url()).not.toContain('203');

  // P2-1: Shu upgrade precision 131.25 食 & Saxons exact 66.5 / 59.5
  await openRoute(page, '/strategy?map=arabia&topic=flank-archer&civ=Shu&age=3', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await page.getByRole('button', { name: /第 3 层/ }).click();
  await expect(page.locator('#strategy-results')).toContainText('131.25 食 75 金');

  // Bulgarians/Spanish castle fallback + Burmese missing padded armor & missing tech chip
  await openRoute(page, '/strategy?map=arabia&topic=flank-archer&civ=Spanish&age=3', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('.st-af-alert.is-danger')).toContainText('无弩手升级');
  await expect(page.locator('#strategy-page a', { hasText: '持续生产' })).toHaveAttribute('href', /4%3A87%3A2|4:87:2/);

  await openRoute(page, '/strategy?map=arabia&topic=flank-archer&civ=Burmese&age=3', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('.st-af-alert.is-danger')).toContainText('缺失射手皮甲');
  await expect(page.locator('.st-af-alert.is-danger')).toContainText('0/0');
  await expect(page.locator('#af-ctech button', { hasText: '射手皮甲（缺失）' })).toBeDisabled();

  // Saxons stc 0..4 (exact 66.5 on default stc=1, 59.5 on stc=3) & clean on leaving
  await openRoute(page, '/strategy?map=arabia&topic=flank-archer&civ=Saxons', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('#strategy-results')).toContainText('精确 66.5 资');
  await page.locator('#af-stc button', { hasText: '3 座' }).click();
  await expect(page.locator('#strategy-results')).toContainText('精确 59.5 资');
  await page.locator('#af-stc button', { hasText: '2 座' }).click();
  await expect(page.locator('#af-stc button')).toHaveCount(5);
  await expect(page.locator('#strategy-results')).toContainText('17 人');
  await page.locator('.st-af-quick-civs button', { hasText: '不列颠' }).click();
  await expect(page).not.toHaveURL(/stc=/);

  // Teutons 36W farm reseed, Shu byproduct, Khitans pasture separation
  await openRoute(page, '/strategy?map=arabia&topic=flank-archer&civ=Teutons', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('#strategy-results')).toContainText('36 木');
  await expect(page.locator('#strategy-results')).toContainText('24.69 木/分');
  await expect(page.locator('#strategy-results')).toContainText('17.28 木/分');

  await openRoute(page, '/strategy?map=arabia&topic=flank-archer&civ=Shu', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('#strategy-results')).toContainText('7%');

  await openRoute(page, '/strategy?map=arabia&topic=flank-archer&civ=Khitans&age=3', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('#strategy-results')).toContainText('19.13 木/分');
  await expect(page.locator('#strategy-results')).toContainText('时代满牧场科技参考');
  await expect(page.locator('#strategy-results')).toContainText('1,035 食');
});

test('comparison table search hits all 8 restored civs and F1-F5 duel links fail-close on ?opp=', async ({ page }) => {
  await openRoute(page, '/strategy?map=arabia&topic=flank-archer', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('#strategy-civ-matrix tbody tr[data-civ-en]')).toHaveCount(7);
  const matrixSearch = page.locator('#strategy-civ-matrix input[type="search"]').first();
  for (const civZh of ['中国', '日本', '马里', '高棉', '吴', '魏', '图皮', '穆伊斯卡']) {
    await matrixSearch.fill(civZh);
    await expect(page.locator('#strategy-civ-matrix tbody tr[data-civ-en]'), civZh).toHaveCount(1);
  }
  await expect(page.locator('[data-testid="af-case-studies"] a[href]')).toHaveCount(1);

  // P2-2: highlight evidence premises match Muisca B (5/2) and Burmese C (no monastery quote, 0/0 vs 1/1)
  await matrixSearch.fill('穆伊斯卡');
  const muEvBtn = page.locator('[data-civ-ev="Muisca"]');
  await muEvBtn.click();
  await expect(page.locator('#strategy-civ-matrix .st-cmp-ev-row')).toContainText('基础面板');
  await expect(page.locator('#strategy-civ-matrix .st-cmp-ev-row')).toContainText('近甲 5 / 远甲 2');
  await muEvBtn.click();
  await nextFrames(page, 2);
  expect(await page.evaluate(() => document.activeElement?.getAttribute('data-civ-ev'))).toBe('Muisca');

  await matrixSearch.fill('缅甸');
  await page.locator('[data-civ-ev="Burmese"]').click();
  const burEv = page.locator('#strategy-civ-matrix .st-cmp-ev-row');
  await expect(burEv).not.toContainText('修道院');
  await expect(burEv).not.toContainText('（原 ');
  await expect(burEv).toContainText('基础面板');
  await expect(burEv).toContainText('0/0');
  await expect(burEv).toContainText('1/1');

  // ?opp=Chinese single alert blocks copy, tool links, and F1-F5 footerExtra links
  await openRoute(page, '/strategy?map=arabia&topic=flank-archer&opp=Chinese', '#strategy-page', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);
  await expect(page.getByRole('button', { name: '复制方案' })).toBeDisabled();
  await expect(page.locator('.st-tool-links a[href]')).toHaveCount(0);
  await expect(page.locator('[data-testid="af-case-studies"] a[href]')).toHaveCount(0);

  // Local edit preserves ?opp=Chinese, reset restores and focuses #strategy-civ-self
  await page.locator('#af-ranges button', { hasText: '1 座' }).click();
  expect(page.url()).toContain('opp=Chinese');
  expect(page.url()).toContain('ranges=1');
  await page.locator('#st-banner-reset').click();
  await expect(page).not.toHaveURL(/opp=/);
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
  await nextFrames(page, 4);
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('strategy-civ-self');

  // POP (back/forward onto bad URL pushed in history) keeps fail-closed
  await page.goto('./#/strategy?map=arabia&topic=flank-archer&opp=Chinese');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);
  await page.goto('./#/strategy?map=arabia&topic=flank-archer');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
  await page.goBack();
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);
  await expect(page.locator('[data-testid="af-case-studies"] a[href]')).toHaveCount(0);
});

test('mobile 360px keeps 3 tabs single row and preserves focus on keyboard Enter fix inside techs disclosure', async ({ page }) => {
  await openRoute(page, '/strategy?map=arabia&topic=flank-archer&ctech=999', '#strategy-page', {
    viewport: { width: 360, height: 830 },
    waitFonts: true,
  });
  // Verify 3 top dropdowns form compact 2-row grid (<= 160px) at 360px
  const topGeom = await page.evaluate(() => {
    const strip = document.querySelector('.st-card.st-top-strip')!.getBoundingClientRect();
    const mapR = document.getElementById('st-map')!.getBoundingClientRect();
    const sizeR = document.getElementById('st-size')!.getBoundingClientRect();
    const topicR = document.getElementById('st-topic')!.getBoundingClientRect();
    return { stripH: Math.round(strip.height), mapTop: Math.round(mapR.top), sizeTop: Math.round(sizeR.top), topicTop: Math.round(topicR.top), topicW: topicR.width, row1Sum: mapR.width + sizeR.width };
  });
  expect(topGeom.stripH).toBeLessThanOrEqual(160);
  expect(Math.abs(topGeom.mapTop - topGeom.sizeTop)).toBeLessThanOrEqual(1);
  expect(topGeom.topicTop).toBeGreaterThan(topGeom.mapTop);
  expect(topGeom.topicW).toBeGreaterThan(topGeom.row1Sum);

  // P2-4: disclosure auto-expanded on ctech=999; arrow displays unchecked, Enter selects it (aria-pressed="true") and retains focus
  const cBtn = page.locator('#af-ctech button').first();
  await expect(cBtn).toBeVisible();
  await expect(cBtn).toHaveAttribute('aria-pressed', 'false');
  await cBtn.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
  await expect(cBtn).toHaveAttribute('aria-pressed', 'true');
  await nextFrames(page, 3);
  expect(await page.evaluate(() => document.activeElement?.closest('#af-ctech') !== null)).toBe(true);
  await page.getByRole('button', { name: '战斗与经济科技' }).click();
  await expect(page.locator('#af-techs-panel')).toHaveCount(0);
  await expect(page.locator('.st-disclosure-btn', { hasText: '已选：' })).toBeVisible();

  // Single etech=999 error: auto-expands & Enter selects it while retaining focus
  await openRoute(page, '/strategy?map=arabia&topic=flank-archer&etech=999', '#strategy-page', {
    viewport: { width: 360, height: 830 },
    waitFonts: true,
  });
  const eSingle = page.locator('#af-etech button').first();
  await expect(eSingle).toBeVisible();
  await expect(eSingle).toHaveAttribute('aria-pressed', 'false');
  await eSingle.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
  await expect(eSingle).toHaveAttribute('aria-pressed', 'true');
  await nextFrames(page, 3);
  expect(await page.evaluate(() => document.activeElement?.closest('#af-etech') !== null)).toBe(true);

  // Both errors: fixing ctech keeps etech error & duel disabled; fixing etech retains focus
  await openRoute(page, '/strategy?map=arabia&topic=flank-archer&ctech=999&etech=999', '#strategy-page', {
    viewport: { width: 360, height: 830 },
    waitFonts: true,
  });
  const cBtn2 = page.locator('#af-ctech button').first();
  await cBtn2.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);
  await expect(page.locator('[data-testid="af-case-studies"] a[href]')).toHaveCount(0);
  const eBtn = page.locator('#af-etech button').first();
  await eBtn.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
  await nextFrames(page, 3);
  expect(await page.evaluate(() => document.activeElement?.closest('#af-etech') !== null)).toBe(true);
});

test.describe('P2-5 model loading guard', () => {
  test.use({ allowConsoleErrors: true });

  test('switching 1v1 to stalled/failed 4v4 disables copy, tool links, and F1-F5 duel links', async ({ page }) => {
    let release4v4!: () => void;
    let shouldAbort = true;
    await page.route(/mapModel-arabia-4v4-.*\.js$/, async (route) => {
      await new Promise<void>((res) => { release4v4 = res; });
      if (shouldAbort) await route.abort();
      else await route.continue();
    });
    await openRoute(page, '/strategy?map=arabia&topic=flank-archer', '#strategy-results', {
      viewport: { width: 1280, height: 900 },
      waitFonts: true,
    });
    await expect(page.locator('.st-tool-links a[href]')).toHaveCount(4);
    await expect(page.locator('[data-testid="af-case-studies"] a[href]')).toHaveCount(1);

    await pickEntityOption(page, '#st-size', '4v4');
    await expect.poll(() => Boolean(release4v4)).toBe(true);
    await expect(page.getByRole('button', { name: '复制方案' })).toBeDisabled();
    await expect(page.locator('.st-tool-links a[href]')).toHaveCount(0);
    await expect(page.locator('[data-testid="af-case-studies"] a[href]')).toHaveCount(0);

    shouldAbort = true;
    release4v4();
    await expect(page.locator('.st-banner-bad[role="alert"]')).toBeVisible();
    await expect(page.getByRole('button', { name: '复制方案' })).toBeDisabled();
    await expect(page.locator('.st-tool-links a[href]')).toHaveCount(0);
    await expect(page.locator('[data-testid="af-case-studies"] a[href]')).toHaveCount(0);

    shouldAbort = false;
    await page.getByRole('button', { name: '重试' }).click();
    await expect.poll(() => Boolean(release4v4)).toBe(true);
    release4v4();
    await expect(page.getByRole('button', { name: '复制方案' })).toBeEnabled();
    await expect(page.locator('.st-tool-links a[href]')).toHaveCount(4);
    await expect(page.locator('[data-testid="af-case-studies"] a[href]')).toHaveCount(1);
  });
});

test('responsive 4 widths x light/dark pass overflow & Axe WCAG A/AA with 0 violations', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const widths = [360, 768, 1024, 1440] as const;
  for (const theme of ['light', 'dark'] as const) {
    for (const width of widths) {
      await openRoute(page, '/strategy?map=arabia&topic=flank-archer&size=4v4', '#strategy-results', {
        viewport: { width, height: 900 },
        theme,
        waitFonts: true,
      });
      await page.evaluate(() => Promise.all(document.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {}))));
      await nextFrames(page, 4);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `${theme}:${width}`).toBeLessThanOrEqual(1);
      const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      expect(axe.violations, `${theme}:${width} axe`).toEqual([]);
    }
  }
});

test('F1-F5 case study viewer: focus-one, keyboard nav, F2 comparison, details reset, byte-exact hrefs, 4 viewports x 2 themes (issue 2689)', async ({ page }) => {
  test.setTimeout(60_000);
  const EXPECTED_BYTES = [415, 384, 395, 399, 395] as const;
  await openRoute(page, '/strategy?map=arabia&topic=flank-archer', '#strategy-results', {
    viewport: { width: 1440, height: 900 },
    waitFonts: true,
  });
  const section = page.locator('[data-testid="af-case-studies"]');
  await expect(section).toBeVisible();
  await expect(section).not.toContainText('收起 F1–F5 编组');
  await expect(section).not.toContainText('展开 F1–F5 编组');
  await expect(section.locator('.st-cs-q-btn')).toHaveCount(5);
  await expect(section.locator('#af-cs-btn-F1')).toHaveAttribute('aria-expanded', 'true');
  await expect(section.locator('#af-cs-btn-F1')).toHaveAttribute('aria-disabled', 'true');
  await expect(section.locator('#af-cs-btn-F1')).toContainText('武士');
  await expect(section.locator('#af-cs-detail-panel-F1')).toBeHidden();
  await expect(section.locator('a[href]')).toHaveCount(1);
  await expect(section.locator('#af-cs-panel-F1')).not.toContainText(/A\s*胜|B\s*胜/);

  // Re-click active F1 (via force click + Enter since aria-disabled="true") must not collapse
  await section.locator('#af-cs-btn-F1').click({ force: true });
  await section.locator('#af-cs-btn-F1').focus();
  await page.keyboard.press('Enter');
  await expect(section.locator('#af-cs-btn-F1')).toHaveAttribute('aria-expanded', 'true');
  await expect(section.locator('a[href]')).toHaveCount(1);

  // Keyboard arrows move focus without selecting; End/Home jump; Enter activates F2
  await section.locator('#af-cs-btn-F1').focus();
  await page.keyboard.press('ArrowDown');
  await expect(section.locator('#af-cs-btn-F2')).toBeFocused();
  await expect(section.locator('#af-cs-btn-F1')).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('End');
  await expect(section.locator('#af-cs-btn-F5')).toBeFocused();
  await page.keyboard.press('Home');
  await expect(section.locator('#af-cs-btn-F1')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(section.locator('#af-cs-btn-F2')).toHaveAttribute('aria-expanded', 'true');
  await expect(section.locator('#af-cs-btn-F2')).toBeFocused();

  // F2 shows both tactics immediately without opening details; replay link is kite link
  const f2Panel = section.locator('#af-cs-panel-F2');
  await expect(f2Panel).toContainText('拉扯');
  await expect(f2Panel).toContainText('步弓');
  await expect(f2Panel).toContainText('站桩');
  await expect(f2Panel).toContainText('武士');
  await expect(f2Panel).toContainText('两种打法各模拟 10 局');
  await expect(f2Panel).toContainText('复跑拉扯局');
  await expect(f2Panel.locator('.st-cs-details')).toBeHidden();

  // Toggle details on F2 keeps focus on toggle button and shows one-time fees + stand-ground record
  await section.locator('#af-cs-detail-btn-F2').click();
  await expect(section.locator('#af-cs-detail-btn-F2')).toHaveAttribute('aria-expanded', 'true');
  await expect(section.locator('#af-cs-detail-btn-F2')).toBeFocused();
  await expect(section.locator('#af-cs-detail-panel-F2')).toContainText('箭羽 150 资对升武士 140 资');
  await expect(section.locator('#af-cs-detail-panel-F2')).toContainText('850 对 840 资');
  await expect(section.locator('#af-cs-detail-panel-F2')).toContainText('21.15 秒');
  await expect(section.locator('#af-cs-detail-panel-F2')).toContainText('20.77 秒');

  // Switch to F5 auto-collapses details and keeps 21-res diff; verify all 5 href byte lengths
  const hrefBytes: number[] = [];
  for (const id of ['F1', 'F2', 'F3', 'F4', 'F5'] as const) {
    if (id !== 'F2') await section.locator(`#af-cs-btn-${id}`).click();
    const rawHref = await section.locator('a[href]').getAttribute('href');
    expect(rawHref, id).toBeTruthy();
    hrefBytes.push(Buffer.byteLength(rawHref!, 'utf8'));
    if (id === 'F5') {
      await expect(section.locator('#af-cs-detail-panel-F5')).toBeHidden();
      await expect(section.locator('#af-cs-panel-F5')).toContainText('1,071 对 1,050 资');
      await expect(section.locator('#af-cs-panel-F5')).toContainText('差 21 资');
    }
  }
  await section.locator('#af-cs-btn-F2').click();
  hrefBytes[1] = Buffer.byteLength((await section.locator('a[href]').getAttribute('href'))!, 'utf8');
  expect(hrefBytes).toEqual([...EXPECTED_BYTES]);
  expect(page.url()).not.toMatch(/cs=|case=/);

  // Invalid state keeps questions switchable & details openable with 0 links
  await openRoute(page, '/strategy?map=arabia&topic=flank-archer&opp=Chinese', '#strategy-page', {
    viewport: { width: 390, height: 844 },
    waitFonts: true,
  });
  await section.locator('#af-cs-btn-F3').click();
  await section.locator('#af-cs-detail-btn-F3').scrollIntoViewIfNeeded();
  await section.locator('#af-cs-detail-btn-F3').click();
  await expect(section.locator('#af-cs-detail-panel-F3')).toBeVisible();
  await expect(section.locator('a[href]')).toHaveCount(0);
  await page.locator('#st-banner-reset').click();
  await expect(section.locator('a[href]')).toHaveCount(1);

  // Measure desktop + mobile fresh-entry default F1 heights and run Axe on 1440x900, 1280x900, 390x844, 360x800 light/dark
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const viewports = [
    [1440, 900],
    [1280, 900],
    [390, 844],
    [360, 800],
  ] as const;
  for (const theme of ['light', 'dark'] as const) {
    for (const [width, height] of viewports) {
      await page.goto('./#/about-data');
      await openRoute(page, '/strategy?map=arabia&topic=flank-archer', '#strategy-results', {
        viewport: { width, height },
        theme,
        waitFonts: true,
      });
      await page.evaluate(() => Promise.all(document.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {}))));
      await nextFrames(page, 4);
      const metrics = await page.evaluate(() => {
        const el = document.querySelector('[data-testid="af-case-studies"]') as HTMLElement;
        const rect = el.getBoundingClientRect();
        const btns = Array.from(el.querySelectorAll<HTMLElement>('button, a[href]')).filter((n) => n.offsetParent !== null);
        const minW = Math.min(...btns.map((n) => n.getBoundingClientRect().width));
        const minH = Math.min(...btns.map((n) => n.getBoundingClientRect().height));
        const overflow = document.documentElement.scrollWidth - window.innerWidth;
        const chars = el.innerText.replace(/\s+/g, '').length;
        const minFont = Math.min(
          ...Array.from(el.querySelectorAll<HTMLElement>('h2, h3, p, button, a, span'))
            .filter((n) => n.offsetParent !== null && n.textContent?.trim())
            .map((n) => Number.parseFloat(getComputedStyle(n).fontSize)),
        );
        return { h: Math.round(rect.height), minW: Math.round(minW), minH: Math.round(minH), overflow, chars, minFont };
      });
      expect(metrics.overflow, `af ${theme} ${width}x${height} overflow`).toBeLessThanOrEqual(1);
      expect(metrics.minW, `af ${theme} ${width}x${height} minW`).toBeGreaterThanOrEqual(100);
      expect(metrics.minH, `af ${theme} ${width}x${height} minH`).toBeGreaterThanOrEqual(44);
      expect(metrics.minFont, `af ${theme} ${width}x${height} minFont`).toBeGreaterThanOrEqual(13);
      if (theme === 'light') {
        console.log(`AF_CASE_METRICS ${width}x${height}: h=${metrics.h}px chars=${metrics.chars} minW=${metrics.minW} minH=${metrics.minH} minFont=${metrics.minFont}`);
      }
      const axe = await new AxeBuilder({ page })
        .include('[data-testid="af-case-studies"]')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(axe.violations, `af ${theme} ${width}x${height} axe`).toEqual([]);
    }
  }
});

test('F1-F5 mobile fixed-dock clearance, card widths, and 1024->768 reflow focus visibility (issue 2689)', async ({ page, browser }) => {
  test.setTimeout(60_000);
  const waitScroll = async (p: typeof page) => {
    let last = -1;
    await expect.poll(async () => {
      const y = await p.evaluate(() => Math.round(window.scrollY));
      const same = y === last;
      last = y;
      return same;
    }, { intervals: [100, 120, 150], timeout: 4000 }).toBe(true);
  };
  const hitCheck = (p: typeof page, sels: readonly string[]) => p.evaluate((ids) => {
    const tb = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
    const dk = Array.from(document.querySelectorAll('.tool-head-actions.tool-head-dock-fixed, .calc-dock'))
      .find((e) => getComputedStyle(e).position === 'fixed' && e.getBoundingClientRect().height > 0);
    const dkTop = dk ? dk.getBoundingClientRect().top : window.innerHeight;
    return ids.map((sel) => {
      const el = document.querySelector(sel)!;
      const r = el.getBoundingClientRect();
      const pts: [number, number][] = [[r.left + r.width / 2, r.top + r.height / 2], [r.left + 2, r.top + r.height / 2], [r.right - 2, r.top + r.height / 2], [r.left + r.width / 2, r.top + 2], [r.left + r.width / 2, r.bottom - 2]];
      const misses = pts.filter(([x, y]) => { const h = document.elementFromPoint(x, y); return !h || (h !== el && !el.contains(h)); }).length;
      return { sel, top: Math.round(r.top), bottom: Math.round(r.bottom), tb: Math.round(tb), dkTop: Math.round(dkTop), misses };
    });
  }, sels);
  for (const [w, h, targetY, expCardW] of [[360, 800, 520, 336], [390, 844, 564, 358]] as const) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true });
    const p = await ctx.newPage();
    await openRoute(p, '/strategy?map=arabia&topic=flank-archer', '#strategy-results', { viewport: { width: w, height: h }, waitFonts: true });
    await p.locator('[data-testid="af-case-studies"]').waitFor();
    const cardW = await p.evaluate(() => Math.round(document.querySelector('[data-testid="af-case-studies"]')!.getBoundingClientRect().width));
    expect(Math.abs(cardW - expCardW), `af ${w} cardW=${cardW}`).toBeLessThanOrEqual(1);
    await p.locator('#af-cs-btn-F5').tap();
    await waitScroll(p);
    await p.evaluate((y) => { const r = document.getElementById('af-cs-btn-F2')!.getBoundingClientRect(); window.scrollBy({ top: r.top - y, behavior: 'auto' }); }, targetY);
    await nextFrames(p, 2);
    await p.locator('#af-cs-btn-F2').tap();
    await waitScroll(p);
    expect(await p.evaluate(() => document.activeElement?.id)).toBe('af-cs-btn-F2');
    for (const r of await hitCheck(p, ['#af-cs-detail-btn-F2', '#af-cs-replay-F2'])) {
      expect(r.misses, `af ${w} ${r.sel} hit misses`).toBe(0);
      expect(r.bottom, `af ${w} ${r.sel} above dock`).toBeLessThanOrEqual(r.dkTop - 10);
      expect(r.top, `af ${w} ${r.sel} below topbar`).toBeGreaterThanOrEqual(r.tb);
    }
    const hTop = await p.evaluate(() => ({ top: document.getElementById('af-cs-btn-F2')!.getBoundingClientRect().top, tb: document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0 }));
    expect(hTop.top, `af ${w} heading below topbar`).toBeGreaterThanOrEqual(hTop.tb);
    if (w === 360) {
      await p.locator('#af-cs-btn-F1').tap();
      await waitScroll(p);
      await p.evaluate(() => { const r = document.getElementById('af-cs-detail-btn-F1')!.getBoundingClientRect(); window.scrollBy({ top: r.top - 670, behavior: 'auto' }); });
      await nextFrames(p, 2);
      await p.locator('#af-cs-detail-btn-F1').tap();
      await waitScroll(p);
      const rowCheck = await p.evaluate(() => {
        const dk = Array.from(document.querySelectorAll('.tool-head-actions.tool-head-dock-fixed, .calc-dock')).find((e) => getComputedStyle(e).position === 'fixed' && e.getBoundingClientRect().height > 0);
        const dkTop = dk ? dk.getBoundingClientRect().top : window.innerHeight;
        const first = document.querySelector('#af-cs-detail-panel-F1 .st-cs-detail-row')!.getBoundingClientRect();
        return { bottom: Math.round(first.bottom), dkTop: Math.round(dkTop) };
      });
      expect(rowCheck.bottom, 'af 360 F1 first detail above dock').toBeLessThanOrEqual(rowCheck.dkTop - 10);
    }
    await ctx.close();
  }
  await openRoute(page, '/strategy?map=arabia&topic=flank-archer', '#strategy-results', { viewport: { width: 1024, height: 768 }, waitFonts: true });
  await page.locator('#af-cs-btn-F2').click();
  await page.locator('#af-cs-detail-btn-F2').click();
  await expect(page.locator('#af-cs-detail-btn-F2')).toBeFocused();
  await page.setViewportSize({ width: 768, height: 1024 });
  await nextFrames(page, 4);
  await waitScroll(page);
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('af-cs-detail-btn-F2');
  await expect(page.locator('#af-cs-detail-btn-F2')).toHaveAttribute('aria-expanded', 'true');
  const [rf] = await hitCheck(page, ['#af-cs-detail-btn-F2']);
  expect(rf!.top).toBeGreaterThanOrEqual(rf!.tb);
  expect(rf!.bottom).toBeLessThanOrEqual(rf!.dkTop);
});
