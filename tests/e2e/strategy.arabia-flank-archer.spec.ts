/**
 * 阿拉伯第 3 专题「边路步弓体系与封建压制」端到端验收（issue 2673）。
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, nextFrames, openRoute, test } from './helpers/journey';

test('entry flow from maps preserves 3v3, search resolves flank-archer, and core interactions work', async ({ page }) => {
  await openRoute(page, '/maps?map=arabia&size=3v3', '[data-testid="map-strategy-card"]', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('[data-testid="map-strategy-card"]')).toContainText('3 个专题');
  await page.locator('[data-testid="map-strategy-link"]').click();
  await expect(page).toHaveURL(/size=3v3/);
  await page.locator('.st-topic-tab', { hasText: '边路步弓' }).click();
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

  // Quick civ switch expand/collapse + Castle upgrade cost
  await page.getByRole('button', { name: '展开更多代表文明（9 国）' }).click();
  await expect(page.locator('.st-af-quick-grid button')).toHaveCount(9);
  await page.getByRole('radio', { name: '城堡时代' }).click();
  await expect(page.locator('#strategy-results')).toContainText('8 格');
  await page.getByRole('button', { name: /第 3 层/ }).click();
  await expect(page.locator('#strategy-results')).toContainText('175 食 100 金');

  // Bulgarians/Spanish castle fallback + Burmese missing padded armor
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
  await expect(page.locator('#strategy-results')).toContainText('1/1');

  // Saxons stc 0..4 & clean on leaving
  await openRoute(page, '/strategy?map=arabia&topic=flank-archer&civ=Saxons&stc=2', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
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
  await expect(page.locator('#strategy-results')).toContainText('345 食');
  await expect(page.locator('#strategy-results')).toContainText('时代满牧场科技参考');
  await expect(page.locator('#strategy-results')).toContainText('1,035 食');
});

test('C-column search hits all 8 restored civs and F1-F5 duel links fail-close on ?opp=', async ({ page }) => {
  await openRoute(page, '/strategy?map=arabia&topic=flank-archer', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await page.getByRole('button', { name: /C\s*木金与风险/ }).click();
  const matrixSearch = page.locator('#strategy-page input[type="search"]').first();
  for (const civZh of ['中国', '日本', '马里', '高棉', '吴', '魏', '图皮', '穆伊斯卡']) {
    await matrixSearch.fill(civZh);
    await expect(page.locator('.st-col-cards .st-civ-card'), civZh).toHaveCount(1);
  }
  await expect(page.locator('.st-af-duel-grid a[href]')).toHaveCount(5);

  // ?opp=Chinese single alert blocks copy, tool links, and F1-F5 footerExtra links
  await openRoute(page, '/strategy?map=arabia&topic=flank-archer&opp=Chinese', '#strategy-page', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);
  await expect(page.getByRole('button', { name: '复制方案' })).toBeDisabled();
  await expect(page.locator('.st-tool-links a[href]')).toHaveCount(0);
  await expect(page.locator('.st-af-duel-grid a[href]')).toHaveCount(0);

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
  await page.goto('/#/strategy?map=arabia&topic=flank-archer&opp=Chinese');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);
  await page.goto('/#/strategy?map=arabia&topic=flank-archer');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
  await page.goBack();
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);
  await expect(page.locator('.st-af-duel-grid a[href]')).toHaveCount(0);
});

test('mobile 360px keeps 3 tabs single row and preserves focus on keyboard Enter fix inside techs disclosure', async ({ page }) => {
  await openRoute(page, '/strategy?map=arabia&topic=flank-archer&ctech=999', '#strategy-page', {
    viewport: { width: 360, height: 830 },
    waitFonts: true,
  });
  // Verify 3 topic tabs share single horizontal row
  const tops = await page.locator('.st-topic-tab').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
  expect(tops).toHaveLength(3);
  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(2);

  // Disclosure auto-expanded on ctech=999; Enter fixes error and focus stays on button
  const cBtn = page.locator('#af-ctech button').first();
  await expect(cBtn).toBeVisible();
  await cBtn.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
  await nextFrames(page, 3);
  expect(await page.evaluate(() => document.activeElement?.closest('#af-ctech') !== null)).toBe(true);
  await page.getByRole('button', { name: '战斗与经济科技' }).click();
  await expect(page.locator('#af-techs-panel')).toHaveCount(0);

  // Single etech=999 error: auto-expands & Enter retains focus
  await openRoute(page, '/strategy?map=arabia&topic=flank-archer&etech=999', '#strategy-page', {
    viewport: { width: 360, height: 830 },
    waitFonts: true,
  });
  const eSingle = page.locator('#af-etech button').first();
  await expect(eSingle).toBeVisible();
  await eSingle.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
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
  await expect(page.locator('.st-af-duel-grid a[href]')).toHaveCount(0);
  const eBtn = page.locator('#af-etech button').first();
  await eBtn.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
  await nextFrames(page, 3);
  expect(await page.evaluate(() => document.activeElement?.closest('#af-etech') !== null)).toBe(true);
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
