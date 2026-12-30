/**
 * 阿拉伯第 4 专题「中路斥候与骑兵支援」端到端验收（issue 2674）。
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, nextFrames, openRoute, test } from './helpers/journey';

test('default 4v4 Magyars, maps pocket entry with Back focus, and bidirectional flank<->pocket hops with conditional reset', async ({ page }) => {
  await openRoute(page, '/strategy?map=arabia&topic=pocket-cavalry', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('#strategy-results')).toContainText('马扎尔');
  await expect(page.locator('#strategy-results')).toContainText('4v4');
  await expect(page.locator('#strategy-results')).toContainText('59.51 格');
  await expect(page.locator('#strategy-results')).toContainText('117.49 格');
  await expect(page.locator('#strategy-results')).toContainText('38.39 秒');
  await expect(page.locator('#strategy-results')).toContainText('75.80 秒');
  await expect(page.locator('#strategy-results')).toContainText('10 人');
  await expect(page.locator('#strategy-results')).toContainText('4.2 名');
  await expect(page.locator('.st-pk-duel-grid a[href]')).toHaveCount(5);

  // Maps pocket entry (4v4 & 3v3) -> pocket-cavalry, Back restores focus; flank stays hill-control
  for (const [sz, expUrl] of [['4v4', /topic=pocket-cavalry(?!.*size=)/], ['3v3', /topic=pocket-cavalry&size=3v3/]] as const) {
    await openRoute(page, `/maps?map=arabia&size=${sz}&role=pocket`, '[data-testid="map-strategy-card"]', {
      viewport: { width: 1280, height: 900 },
      waitFonts: true,
    });
    await expect(page.locator('[data-testid="map-strategy-card"]')).toContainText('4 个专题');
    await page.locator('[data-testid="map-strategy-link"]').click();
    await expect(page).toHaveURL(expUrl);
    await expect(page.locator('#strategy-results')).toBeVisible();
    await page.goBack();
    await expect(page.locator('[data-testid="map-strategy-link"]')).toBeVisible();
    await nextFrames(page, 4);
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe('map-strategy-link');
  }
  await openRoute(page, '/maps?map=arabia&size=4v4&role=flank', '[data-testid="map-strategy-card"]', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('[data-testid="map-strategy-link"]')).toHaveAttribute('href', /topic=hill-control/);

  // Bidirectional hop pocket(4v4, P90) -> flank-archer -> reset keeps 4v4; back returns P90
  await openRoute(page, '/strategy?map=arabia&topic=pocket-cavalry&pt=p90', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await page.locator('.st-tool-links a', { hasText: '边路步弓' }).click();
  await expect(page).toHaveURL(/topic=flank-archer/);
  await expect(page).toHaveURL(/size=4v4/);
  await expect(page).toHaveURL(/civ=Magyars/);
  await expect(page).not.toHaveURL(/pt=/);
  // Reverse link from flank-archer -> pocket-cavalry exists
  await expect(page.locator('.st-tool-links a', { hasText: '中路骑兵' })).toHaveAttribute('href', /topic=pocket-cavalry/);
  await page.getByRole('button', { name: '重置' }).click();
  await expect(page).toHaveURL(/topic=flank-archer/);
  await expect(page).toHaveURL(/size=4v4/);
  await page.goBack();
  await expect(page).toHaveURL(/pt=p90/);

  // Group 2 conditional reset: hill-control&size=3v3 preserves 3v3
  await openRoute(page, '/strategy?map=arabia&topic=hill-control&size=3v3&civ=Magyars', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await page.getByRole('button', { name: '重置' }).click();
  await expect(page).toHaveURL(/topic=hill-control/);
  await expect(page).toHaveURL(/size=3v3/);

  // Group 3 conditional reset: pocket-cavalry&size=2v2&opp=Britons recovers to 4v4 / Magyars / focus #strategy-civ-self
  await openRoute(page, '/strategy?map=arabia&topic=pocket-cavalry&size=2v2&opp=Britons&age=3&civ=Franks', '#strategy-page', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);
  await expect(page.locator('.st-tool-links a[href]')).toHaveCount(0);
  await expect(page.locator('.st-pk-duel-grid a[href]')).toHaveCount(0);
  await page.locator('#st-banner-reset').click();
  await expect(page).not.toHaveURL(/opp=/);
  await expect(page).not.toHaveURL(/size=2v2/);
  await expect(page).toHaveURL(/topic=pocket-cavalry/);
  await expect(page.locator('#strategy-results')).toContainText('4v4');
  await expect(page.locator('#strategy-results')).toContainText('马扎尔');
  await nextFrames(page, 4);
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('strategy-civ-self');
});

test('representative civs, calibrations, South American dynamic warnings, Mayans pending & keyboard focus retention', async ({ page }) => {
  await openRoute(page, '/strategy?map=arabia&topic=pocket-cavalry&civ=Incas', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('.st-af-alert.is-danger')).toHaveCount(2);
  await expect(page.locator('#strategy-results')).toContainText('90 食、60 金');

  await openRoute(page, '/strategy?map=arabia&topic=pocket-cavalry&civ=Tupi', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('#strategy-results')).toContainText('45 食、60 金');

  await openRoute(page, '/strategy?map=arabia&topic=pocket-cavalry&civ=Mayans', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('#strategy-results')).toContainText('资源持续更久，耗尽前实收待核');

  await openRoute(page, '/strategy?map=arabia&topic=pocket-cavalry&civ=Dravidians&age=3', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('#strategy-results')).toContainText('0.99 格/秒');
  await expect(page.locator('#st-pocket-unit button', { hasText: '轻型骑兵' })).toBeVisible();
  await expect(page.locator('#strategy-results')).toContainText('可切换轻型骑兵');
  await page.locator('#st-pocket-unit button', { hasText: '轻型骑兵' }).click();
  await expect(page).toHaveURL(/u=546/);
  await expect(page.locator('#strategy-results')).not.toContainText('可切换轻型骑兵');
  await page.locator('#st-pocket-unit button', { hasText: '象兵' }).click();
  await expect(page.locator('#strategy-results')).toContainText('可切换轻型骑兵');

  // Bengalis direct light cavalry link stops switch-to-light-cav prompt
  await openRoute(page, '/strategy?map=arabia&topic=pocket-cavalry&civ=Bengalis&age=3&u=546', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('#strategy-results')).not.toContainText('可切换轻型骑兵');
  await page.locator('#st-pocket-unit button', { hasText: '象兵' }).click();
  await expect(page.locator('#strategy-results')).toContainText('可切换轻型骑兵');

  // Gurjaras Shrivamsha <-> Camel bidirectional toggle & direct u=329 hides shield alert
  await openRoute(page, '/strategy?map=arabia&topic=pocket-cavalry&civ=Gurjaras&age=3', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('#strategy-results')).toContainText('护盾可挡 5 枚投射物');
  await page.locator('#st-pocket-unit button', { hasText: '骆驼兵' }).click();
  await expect(page).toHaveURL(/u=329/);
  await expect(page.locator('#strategy-results')).not.toContainText('护盾可挡 5 枚投射物');
  await page.locator('#st-pocket-unit button', { hasText: '施里瓦姆沙骑手' }).click();
  await expect(page.locator('#strategy-results')).toContainText('护盾可挡 5 枚投射物');
  await openRoute(page, '/strategy?map=arabia&topic=pocket-cavalry&civ=Gurjaras&age=3&u=329', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('#strategy-results')).not.toContainText('护盾可挡 5 枚投射物');

  // P1-1: default Feudal perspective evidence shows exact Castle/cross-age prices (Berbers 51/64, Incas 40 & 37.5)
  await openRoute(page, '/strategy?map=arabia&topic=pocket-cavalry', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  const evSearch = page.locator('#strategy-civ-matrix input[type="search"]').first();
  await evSearch.fill('柏柏尔');
  await page.locator('[data-civ-ev="Berbers"]').click();
  const berEv = page.locator('#strategy-civ-matrix .st-cmp-ev-row');
  await expect(berEv).toContainText('51 食 / 64 金');
  await expect(berEv).not.toContainText('60 食 / 75 金');
  await evSearch.fill('印加');
  await page.locator('[data-civ-ev="Incas"]').click();
  const incEv = page.locator('#strategy-civ-matrix .st-cmp-ev-row');
  await expect(incEv).toContainText('蔷琵步兵（封建时代）');
  await expect(incEv).toContainText('40 食 / 25 金');
  await expect(incEv).toContainText('蔷琵战士（城堡时代）');
  await expect(incEv).toContainText('37.5 食 / 25 金');

  await openRoute(page, '/strategy?map=arabia&topic=pocket-cavalry&civ=Cumans&age=3', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('#strategy-results')).toContainText('1.488375 格/秒');

  await openRoute(page, '/strategy?map=arabia&topic=pocket-cavalry&civ=Khitans&age=3', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('#strategy-results')).toContainText('理论牧场补种木耗');
  await expect(page.locator('#strategy-results')).toContainText('690 食');
  await expect(page.locator('#strategy-results')).toContainText('24.00 秒');

  await openRoute(page, '/strategy?map=arabia&topic=pocket-cavalry&civ=Burgundians&age=3', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await page.locator('#st-pocket-unit button', { hasText: '重装骑士' }).click();
  await expect(page.locator('#strategy-results')).toContainText('150 食 150 金');

  // 360px 3 dropdowns form compact 2-row grid (<= 160px) & keyboard Enter fix inside mt=999 preserves focus and checks clicked chip
  await openRoute(page, '/strategy?map=arabia&topic=pocket-cavalry&mt=999', '#strategy-page', {
    viewport: { width: 360, height: 820 },
    waitFonts: true,
  });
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

  const chip = page.locator('#st-pocket-techs button:not(:disabled)').first();
  await expect(chip).toBeVisible();
  await expect(chip).toHaveAttribute('aria-pressed', 'false');
  await chip.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  await nextFrames(page, 3);
  expect(await page.evaluate(() => document.activeElement?.closest('#st-pocket-techs') !== null)).toBe(true);
});

test.describe('independent 4v4 baseline loading & retry', () => {
  test.use({ allowConsoleErrors: true });

  test('cold open 3v3 keeps 4v4 baseline separate, degrades to pending on failure, and retries cleanly', async ({ page }) => {
    let fail4v4 = true;
    await page.route(/mapModel-arabia-4v4-.*\.js$/, async (route) => {
      if (fail4v4) await route.abort();
      else await route.continue();
    });
    await openRoute(page, '/strategy?map=arabia&topic=pocket-cavalry&size=3v3', '#strategy-results', {
      viewport: { width: 1280, height: 900 },
      waitFonts: true,
    });
    await expect(page.locator('#strategy-results')).toContainText('70.80 格');
    const banner = page.locator('#strategy-civ-matrix .st-cmp-scope-banner');
    await expect(banner).toContainText('4v4 驰援样本暂时无法读取');
    await expect(page.locator('#strategy-civ-matrix thead')).toContainText('封建训练');
    await expect(page.locator('#strategy-civ-matrix thead')).toContainText('城堡生命值');

    fail4v4 = false;
    await banner.getByRole('button', { name: '重新加载' }).click();
    await expect(banner).not.toContainText('暂时无法读取');
    await expect(page.locator('#strategy-results')).toContainText('70.80 格');
    await expect(page.locator('#strategy-civ-matrix thead')).toContainText('封建驰援');
    await expect(page.locator('#strategy-civ-matrix thead')).toContainText('城堡驰援');
  });

  test('same-size 4v4 failure omits dead table retry button and recovers via top failure banner', async ({ page }) => {
    let fail4v4 = true;
    await page.route(/mapModel-arabia-4v4-.*\.js$/, async (route) => {
      if (fail4v4) await route.abort();
      else await route.continue();
    });
    await openRoute(page, '/strategy?map=arabia&topic=pocket-cavalry', '#strategy-results', {
      viewport: { width: 1280, height: 900 },
      waitFonts: true,
    });
    const tableBanner = page.locator('#strategy-civ-matrix .st-cmp-scope-banner');
    await expect(tableBanner).toContainText('4v4 驰援样本暂时无法读取');
    await expect(tableBanner.getByRole('button', { name: '重新加载' })).toHaveCount(0);
    fail4v4 = false;
    await page.locator('.st-banner-bad[role="alert"]').getByRole('button', { name: '重试' }).click();
    await expect(tableBanner).not.toContainText('暂时无法读取');
    await expect(page.locator('#strategy-civ-matrix thead')).toContainText('封建驰援');
  });
});

test('responsive 4 widths x light/dark pass overflow & Axe WCAG A/AA with 0 violations', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const widths = [360, 768, 1024, 1440] as const;
  for (const theme of ['light', 'dark'] as const) {
    for (const width of widths) {
      await openRoute(page, '/strategy?map=arabia&topic=pocket-cavalry', '#strategy-results', {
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
