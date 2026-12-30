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
  await expect(page.locator('[data-testid="pk-case-studies"] a[href]')).toHaveCount(1);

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
  await expect(page.locator('[data-testid="pk-case-studies"] a[href]')).toHaveCount(0);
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

test('P1-P5 case study viewer: focus-one, P3 dual wins, P4/P5 deterministic, details reset, byte-exact hrefs, 4 viewports x 2 themes (issue 2689)', async ({ page }) => {
  test.setTimeout(60_000);
  const EXPECTED_BYTES = [365, 556, 576, 357, 366] as const;
  await openRoute(page, '/strategy?map=arabia&topic=pocket-cavalry', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  const section = page.locator('[data-testid="pk-case-studies"]');
  await expect(section).toBeVisible();
  await expect(section).not.toContainText('收起 P1–P5 编组');
  await expect(section).not.toContainText('展开 P1–P5 编组');
  await expect(section.locator('.st-cs-q-btn')).toHaveCount(5);
  await expect(section.locator('#pk-cs-btn-P1')).toHaveAttribute('aria-expanded', 'true');
  await expect(section.locator('#pk-cs-btn-P1')).toHaveAttribute('aria-disabled', 'true');
  await expect(section.locator('#pk-cs-detail-panel-P1')).toBeHidden();
  await expect(section.locator('a[href]')).toHaveCount(1);

  // Re-click active P1 (via force click + Enter since aria-disabled="true") does not collapse
  await section.locator('#pk-cs-btn-P1').click({ force: true });
  await section.locator('#pk-cs-btn-P1').focus();
  await page.keyboard.press('Enter');
  await expect(section.locator('#pk-cs-btn-P1')).toHaveAttribute('aria-expanded', 'true');

  // P2 details keep single-unit check note; switching to P3 auto-collapses details
  await section.locator('#pk-cs-btn-P2').click();
  await section.locator('#pk-cs-detail-btn-P2').click();
  await expect(section.locator('#pk-cs-detail-panel-P2')).toContainText('回查科技体检');
  await section.locator('#pk-cs-btn-P3').click();
  await expect(section.locator('#pk-cs-detail-panel-P3')).toBeHidden();
  await expect(section.locator('#pk-cs-panel-P3')).toContainText('弓骑混编');
  await expect(section.locator('#pk-cs-panel-P3')).toContainText('8 胜');
  await expect(section.locator('#pk-cs-panel-P3')).toContainText('长矛掷矛');
  await expect(section.locator('#pk-cs-panel-P3')).toContainText('2 胜');
  await expect(section.locator('#pk-cs-panel-P3')).toContainText('1,480 对 1,500 资');
  await expect(section.locator('#pk-cs-panel-P3')).toContainText('斥候清空后步弓拉扯');
  await section.locator('#pk-cs-detail-btn-P3').click();
  await expect(section.locator('#pk-cs-detail-panel-P3')).toContainText('回查科技体检');

  // P4 & P5 deterministic single game without 10-game or seed fields
  await section.locator('#pk-cs-btn-P4').click();
  await expect(section.locator('#pk-cs-panel-P4')).toContainText('确定性单局（纯近战无随机）');
  await section.locator('#pk-cs-detail-btn-P4').click();
  await expect(section.locator('#pk-cs-detail-panel-P4')).not.toContainText('10 局');
  await expect(section.locator('#pk-cs-detail-panel-P4')).not.toContainText('种子');

  await section.locator('#pk-cs-btn-P5').click();
  await expect(section.locator('#pk-cs-panel-P5')).toContainText('确定性单局（纯近战无随机）');
  await expect(section.locator('#pk-cs-panel-P5')).toContainText('952 对 960 资');
  await expect(section.locator('#pk-cs-panel-P5')).toContainText('少花 8 资多 2 骑');
  await section.locator('#pk-cs-detail-btn-P5').click();
  await expect(section.locator('#pk-cs-detail-panel-P5')).not.toContainText('10 局');
  await expect(section.locator('#pk-cs-detail-panel-P5')).not.toContainText('种子');

  // Verify all 5 href byte lengths
  const hrefBytes: number[] = [];
  for (const id of ['P1', 'P2', 'P3', 'P4', 'P5'] as const) {
    await section.locator(`#pk-cs-btn-${id}`).click();
    const rawHref = await section.locator('a[href]').getAttribute('href');
    expect(rawHref, id).toBeTruthy();
    hrefBytes.push(Buffer.byteLength(rawHref!, 'utf8'));
  }
  expect(hrefBytes).toEqual([...EXPECTED_BYTES]);
  expect(page.url()).not.toMatch(/cs=|case=/);

  // Invalid state keeps questions selectable & details openable with 0 links
  await openRoute(page, '/strategy?map=arabia&topic=pocket-cavalry&opp=Britons', '#strategy-page', {
    viewport: { width: 390, height: 844 },
    waitFonts: true,
  });
  await section.locator('#pk-cs-btn-P3').click();
  await section.locator('#pk-cs-detail-btn-P3').scrollIntoViewIfNeeded();
  await section.locator('#pk-cs-detail-btn-P3').click();
  await expect(section.locator('#pk-cs-detail-panel-P3')).toBeVisible();
  await expect(section.locator('a[href]')).toHaveCount(0);
  await page.locator('#st-banner-reset').click();
  await expect(section.locator('a[href]')).toHaveCount(1);

  // Four viewports x light/dark fresh-entry default P1 metrics and Axe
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
      await openRoute(page, '/strategy?map=arabia&topic=pocket-cavalry', '#strategy-results', {
        viewport: { width, height },
        theme,
        waitFonts: true,
      });
      await page.evaluate(() => Promise.all(document.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {}))));
      await nextFrames(page, 4);
      const metrics = await page.evaluate(() => {
        const el = document.querySelector('[data-testid="pk-case-studies"]') as HTMLElement;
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
      expect(metrics.overflow, `pk ${theme} ${width}x${height} overflow`).toBeLessThanOrEqual(1);
      expect(metrics.minW, `pk ${theme} ${width}x${height} minW`).toBeGreaterThanOrEqual(100);
      expect(metrics.minH, `pk ${theme} ${width}x${height} minH`).toBeGreaterThanOrEqual(44);
      expect(metrics.minFont, `pk ${theme} ${width}x${height} minFont`).toBeGreaterThanOrEqual(13);
      if (theme === 'light') {
        console.log(`PK_CASE_METRICS ${width}x${height}: h=${metrics.h}px chars=${metrics.chars} minW=${metrics.minW} minH=${metrics.minH} minFont=${metrics.minFont}`);
      }
      const axe = await new AxeBuilder({ page })
        .include('[data-testid="pk-case-studies"]')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(axe.violations, `pk ${theme} ${width}x${height} axe`).toEqual([]);
    }
  }
});

test('P1-P5 mobile fixed-dock clearance, card widths, P3 tech wrapping, and 1024->768 reflow focus visibility (issue 2689)', async ({ page, browser }) => {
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
    await openRoute(p, '/strategy?map=arabia&topic=pocket-cavalry', '#strategy-results', { viewport: { width: w, height: h }, waitFonts: true });
    await p.locator('[data-testid="pk-case-studies"]').waitFor();
    const cardW = await p.evaluate(() => Math.round(document.querySelector('[data-testid="pk-case-studies"]')!.getBoundingClientRect().width));
    expect(Math.abs(cardW - expCardW), `pk ${w} cardW=${cardW}`).toBeLessThanOrEqual(1);
    await p.locator('#pk-cs-btn-P5').tap();
    await waitScroll(p);
    await p.evaluate((y) => { const r = document.getElementById('pk-cs-btn-P2')!.getBoundingClientRect(); window.scrollBy({ top: r.top - y, behavior: 'auto' }); }, targetY);
    await nextFrames(p, 2);
    await p.locator('#pk-cs-btn-P2').tap();
    await waitScroll(p);
    expect(await p.evaluate(() => document.activeElement?.id)).toBe('pk-cs-btn-P2');
    for (const r of await hitCheck(p, ['#pk-cs-detail-btn-P2', '#pk-cs-replay-P2'])) {
      expect(r.misses, `pk ${w} ${r.sel} hit misses`).toBe(0);
      expect(r.bottom, `pk ${w} ${r.sel} above dock`).toBeLessThanOrEqual(r.dkTop - 10);
      expect(r.top, `pk ${w} ${r.sel} below topbar`).toBeGreaterThanOrEqual(r.tb);
    }
    const hTop = await p.evaluate(() => ({ top: document.getElementById('pk-cs-btn-P2')!.getBoundingClientRect().top, tb: document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0 }));
    expect(hTop.top, `pk ${w} heading below topbar`).toBeGreaterThanOrEqual(hTop.tb);
    if (w === 360) {
      await p.locator('#pk-cs-btn-P1').tap();
      await waitScroll(p);
      await p.evaluate(() => { const r = document.getElementById('pk-cs-detail-btn-P1')!.getBoundingClientRect(); window.scrollBy({ top: r.top - 670, behavior: 'auto' }); });
      await nextFrames(p, 2);
      await p.locator('#pk-cs-detail-btn-P1').tap();
      await waitScroll(p);
      const rowCheck = await p.evaluate(() => {
        const dk = Array.from(document.querySelectorAll('.tool-head-actions.tool-head-dock-fixed, .calc-dock')).find((e) => getComputedStyle(e).position === 'fixed' && e.getBoundingClientRect().height > 0);
        const dkTop = dk ? dk.getBoundingClientRect().top : window.innerHeight;
        const first = document.querySelector('#pk-cs-detail-panel-P1 .st-cs-detail-row')!.getBoundingClientRect();
        return { bottom: Math.round(first.bottom), dkTop: Math.round(dkTop) };
      });
      expect(rowCheck.bottom, 'pk 360 P1 first detail above dock').toBeLessThanOrEqual(rowCheck.dkTop - 10);
      await p.locator('#pk-cs-btn-P3').tap();
      await waitScroll(p);
      await p.locator('#pk-cs-detail-btn-P3').tap();
      await waitScroll(p);
      const wrapCheck = await p.evaluate(() => {
        const dd = document.querySelector('#pk-cs-detail-panel-P3 .st-cs-detail-row:nth-child(2) dd')!;
        const linesFor = (word: string) => {
          const tw = document.createTreeWalker(dd, NodeFilter.SHOW_TEXT);
          let n: Node | null;
          while ((n = tw.nextNode())) {
            const idx = (n.textContent ?? '').indexOf(word);
            if (idx >= 0) { const rg = document.createRange(); rg.setStart(n, idx); rg.setEnd(n, idx + word.length); return rg.getClientRects().length; }
          }
          return -1;
        };
        return { forge: linesFor('锻造'), infArmor: linesFor('步兵鳞甲'), overflow: document.documentElement.scrollWidth - window.innerWidth };
      });
      expect(wrapCheck, 'pk 360 P3 tech wrapping').toEqual({ forge: 1, infArmor: 1, overflow: 0 });
    }
    await ctx.close();
  }
  await openRoute(page, '/strategy?map=arabia&topic=pocket-cavalry', '#strategy-results', { viewport: { width: 1024, height: 768 }, waitFonts: true });
  await page.locator('#pk-cs-btn-P2').click();
  await page.locator('#pk-cs-detail-btn-P2').click();
  await expect(page.locator('#pk-cs-detail-btn-P2')).toBeFocused();
  await page.setViewportSize({ width: 768, height: 1024 });
  await nextFrames(page, 4);
  await waitScroll(page);
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('pk-cs-detail-btn-P2');
  await expect(page.locator('#pk-cs-detail-btn-P2')).toHaveAttribute('aria-expanded', 'true');
  const [rf] = await hitCheck(page, ['#pk-cs-detail-btn-P2']);
  expect(rf!.top).toBeGreaterThanOrEqual(rf!.tb);
  expect(rf!.bottom).toBeLessThanOrEqual(rf!.dkTop);
});
