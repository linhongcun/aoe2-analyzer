/** 竞技场第 4 专题「反直帝：塔爆与破墙奇袭」全链路 E2E（issue 2662）。 */
import AxeBuilder from '@axe-core/playwright';
import { pickEntityOption } from './helpers/entityPicker';
import { applyTheme, expect, expectNoHorizontalOverflow, nextFrames, openRoute, test } from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

test('entries, 4-topic #/maps card, Ctrl+K aliases, and dual/single topic isolation', async ({ page }) => {
  await openRoute(page, '/', '.home-quick-grid', { viewport: { width: 1100, height: 900 }, waitFonts: true });
  await expect(page.locator('[data-k="strategy"]')).toContainText('反直帝');

  await openRoute(page, '/maps?map=arena', '[data-testid="map-strategy-card"]', { viewport: { width: 390, height: 844 }, waitFonts: true });
  await expect(page.locator('[data-testid="map-strategy-card"]')).toContainText('5 个专题');

  await page.keyboard.press('Control+k');
  const searchInput = page.getByRole('combobox', { name: '全局搜索', exact: true });
  for (const term of ['反直帝', '塔爆', '答刺罕']) {
    await searchInput.fill(term);
    await expect(page.locator('.cmdk-list li').filter({ hasText: '战略 · 竞技场反直帝：塔爆与破墙奇袭' })).toBeVisible();
  }
  await page.locator('.cmdk-list li').filter({ hasText: '战略 · 竞技场反直帝：塔爆与破墙奇袭' }).click();
  await expect(page).toHaveURL(/#\/strategy\?map=arena&topic=anti-fast-imperial/);
  await expect(page.locator('#afi-window-heading')).toBeVisible();
  await expect(page.locator('#strategy-page')).toContainText('反直帝奇袭');

  // Verify single-civ matrix isolation (no pair compare, no opp)
  await expect(page.locator('.st-pair-compare')).toHaveCount(0);
  await expect(page.locator('.is-opp')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /设为对手/ })).toHaveCount(0);

  // Single (relics) -> Single (anti-fast-imperial) -> Single (relics) keeps zero opp leakage
  await openRoute(page, '/strategy?map=arena&topic=relics&civ=Teutons', '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await pickEntityOption(page, '#st-topic', 'anti-fast-imperial');
  await expect(page).toHaveURL(/topic=anti-fast-imperial/);
  expect(page.url()).not.toContain('opp=');
  await pickEntityOption(page, '#st-topic', 'relics');
  await expect(page).toHaveURL(/topic=relics/);
  expect(page.url()).not.toContain('opp=');
});

test('3 routes, 5 presets, special civs, petard no-siege, Saracens construction 0-alert, and 56/56 evidence', async ({ page }) => {
  await openRoute(page, '/strategy?map=arena&topic=anti-fast-imperial', '#afi-window-heading', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });

  // Default Huns raid highlight & TC arrow rain 5/5/10 DPS
  await expect(page.locator('.st-afi-huns-box')).toContainText('5.39×');
  await expect(page.locator('.st-afi-rain-grid')).toContainText('10.0 DPS');
  await expect(page.locator('[data-testid="afi-case-studies"] .st-cs-q-btn')).toHaveCount(5);

  // Overwrite rn draft with bad value, then click preset -> clears overwritten draft
  const rnInput = page.locator('#afi-rn');
  await rnInput.fill('99');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);
  await page.getByRole('button', { name: '匈奴 · 答刺罕破墙' }).click();
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
  await expect(rnInput).toHaveValue('6');

  // Switch to std ref timeline and force late delta displayed as "晚 {时间差}"
  await page.locator('#afi-ct').fill('17');
  await page.getByRole('button', { name: '常规稳健直帝' }).click();
  await expect(page.locator('.st-afi-delta.is-late').first()).toContainText('晚 ');

  // Presets: Koreans trush, Sicilians Donjon, Cumans feudal ram, Spanish petard
  await page.getByRole('button', { name: '高丽 · 封建塔爆' }).click();
  await expect(page.locator('#afi-sustain-heading')).toContainText('前金够得着吗');
  await expect(page.locator('#afi-sustain-heading').locator('..')).toContainText('78.31 石/分');

  await page.getByRole('button', { name: '西西里 · 城楼推进' }).click();
  await expect(page.locator('#afi-window-heading').locator('../..')).toContainText('城楼 10:39.7 完工');
  await expect(page.locator('#afi-sustain-heading').locator('..')).toContainText('300 石');

  await page.getByRole('button', { name: '库曼 · 封建冲车' }).click();
  await expect(page.locator('#afi-siege-heading')).toContainText('从首击到拆除');

  // Spanish petard: no #/siege href anywhere on page
  await page.getByRole('button', { name: '西班牙 · 爆破兵前堡' }).click();
  await expect(page.locator('#afi-siege-heading')).toContainText('爆破兵要带几名');
  await expect(page.locator('#strategy-page a[href*="/siege"]')).toHaveCount(0);
  await expect(page.locator('.st-tools-card')).toContainText('爆破兵会在攻击后消耗');

  // Saracens feudal archer: construction deep link lands with 0 role="alert" (P1-3)
  await openRoute(page, '/strategy?map=arena&topic=anti-fast-imperial&civ=Saracens&plan=breach&btool=archer&bt=9.5&bn=6', '#afi-siege-heading', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('#afi-siege-heading').locator('../..')).toContainText('358.0 秒');
  const constructionLink = page.locator('.st-tools-card a[href*="/construction"]');
  await expect(constructionLink).toHaveAttribute('href', /building=49/);
  await expect(constructionLink).toHaveAttribute('href', /age=3/);
  await constructionLink.click();
  await expect(page).toHaveURL(/#\/construction\?/);
  await nextFrames(page, 4);
  await expect(page.locator('[role="alert"]')).toHaveCount(0);

  // 56/56 comparison table rows each have an evidence button that expands real DE 188329 data
  await openRoute(page, '/strategy?map=arena&topic=anti-fast-imperial', '.st-cmp-section', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('.st-cmp-table tbody tr.st-cmp-row')).toHaveCount(7);
  await page.getByRole('button', { name: /查看全部 56 国/ }).click();
  await expect(page.locator('.st-cmp-table tbody tr.st-cmp-row')).toHaveCount(56);
  const evBtns = page.locator('.st-cmp-table tbody button[data-civ-ev]');
  await expect(evBtns).toHaveCount(56);
  await evBtns.first().click();
  await expect(page.locator('.st-cmp-ev-panel').first()).toContainText('DE Update 188329');
});

test('R1 regressions: P1-1..P1-4 & P2-1..P2-2', async ({ page }) => {
  // P1-1: Aztecs Eagle Warrior bs=2 gets Chain Mail Armor (76) -> 2/5 armor, 5/5/10 DPS, 11.0s at TC 6
  await openRoute(page, '/strategy?map=arena&topic=anti-fast-imperial&civ=Aztecs&plan=raid&bs=2', '#afi-siege-heading', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('#afi-siege-heading').locator('../..')).toContainText('2/5');
  await expect(page.locator('.st-afi-rain-grid')).toContainText('11.0 秒');

  // P1-2: Huns ram bg=4 closed gate 64 & castle TC 141 show 80.0 / 60.0s
  await openRoute(page, '/strategy?map=arena&topic=anti-fast-imperial&plan=breach&btool=ram&bg=4', '#afi-siege-heading', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('#afi-siege-heading').locator('../..')).toContainText('80.0 秒');
  await expect(page.locator('#afi-siege-heading').locator('../..')).toContainText('60.0 秒');

  // P1-3a: default &plan=breach&bg=4 (omitted btool='ram') -> assign Bengalis clears hidden bg and avoids error
  await openRoute(page, '/strategy?map=arena&topic=anti-fast-imperial&plan=breach&bg=4', '.st-cmp-section', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await page.getByRole('button', { name: /查看全部 56 国/ }).click();
  await page.locator('tr.st-cmp-row[data-civ-en="Bengalis"] [data-civ-assign="Bengalis"]').click();
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
  expect(page.url()).not.toContain('bg=');
  expect(page.url()).toContain('btool=elephant');

  // issue 2681: explicit bn=11 Spanish -> Gurjaras preserves bn=11 and clears bg=0
  await openRoute(page, '/strategy?map=arena&topic=anti-fast-imperial&civ=Spanish&plan=breach&btool=ram&bn=11&bg=4', '.st-cmp-section', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('tr.st-cmp-row[data-civ-en="Gurjaras"]')).toContainText('3.0 秒');
  await page.locator('tr.st-cmp-row[data-civ-en="Gurjaras"] [data-civ-assign="Gurjaras"]').click();
  expect(page.url()).toContain('bn=11');
  expect(page.url()).not.toContain('bg=');
  expect(page.url()).toContain('btool=elephant');

  // P1-3b: Saracens archer custom bt=10 -> assign Franks resets bt to default 14.5 (14:30)
  await openRoute(page, '/strategy?map=arena&topic=anti-fast-imperial&civ=Saracens&plan=breach&btool=archer&bt=10&bn=6', '.st-cmp-section', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  const expandFranks = page.getByRole('button', { name: /查看全部 56 国/ });
  if (await expandFranks.isVisible()) await expandFranks.click();
  await page.locator('tr.st-cmp-row[data-civ-en="Franks"] [data-civ-assign="Franks"]').click();
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
  await expect(page.locator('#afi-bt')).toHaveValue('14.5');
  await expect(page.locator('#afi-window-heading').locator('../..')).toContainText('14:30');

  // P1-4a: inbound &rn=99 pauses total cost, 24.7s wall time & 5.39x compare
  await openRoute(page, '/strategy?map=arena&topic=anti-fast-imperial&rn=99', '#afi-siege-heading', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  const siegeCard = page.locator('#afi-siege-heading').locator('../..');
  await expect(siegeCard).toContainText('主力数量待修正');
  await expect(siegeCard).not.toContainText('720');
  await expect(siegeCard).not.toContainText('24.7 秒');
  await expect(siegeCard).not.toContainText('5.39×');

  // P1-4b: clearing valid rn=10 pauses old 15.2s / 17.1s values, restoring valid value resumes
  await openRoute(page, '/strategy?map=arena&topic=anti-fast-imperial&rn=10', '#afi-siege-heading', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(siegeCard).toContainText('15.2 秒');
  await page.locator('#afi-rn').fill('');
  await expect(siegeCard).toContainText('主力数量待修正');
  await expect(siegeCard).not.toContainText('15.2 秒');
  await expect(siegeCard).not.toContainText('17.1 秒');
  await page.locator('#afi-rn').fill('6');
  await expect(siegeCard).toContainText('24.7 秒');

  // P2-1: preset quick-switch preserves invalid size=bad error & blocks copy
  await openRoute(page, '/strategy?map=arena&topic=anti-fast-imperial&size=bad&plan=trush', '.st-banner-bad[role="alert"]', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await page.getByRole('button', { name: '匈奴 · 答刺罕破墙' }).click();
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);
  expect(page.url()).toContain('size=bad');

  // P2-2: explicit inner clearance median distance (7.50 格) shown for 1v1 trush
  await openRoute(page, '/strategy?map=arena&topic=anti-fast-imperial&civ=Koreans&plan=trush', '#afi-sustain-heading', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('#afi-sustain-heading').locator('..')).toContainText('内缘净距中位 7.50 格');
});

test('4 opp states fail-closed with stripped duel hrefs, reset focus, and responsive 2+2 zero-overlap + Axe', async ({ page }) => {
  for (const qs of ['opp=Italians', 'opp=NotACiv', 'opp=', 'opp=Italians&opp=Turks']) {
    await openRoute(page, `/strategy?map=arena&topic=anti-fast-imperial&${qs}`, '.st-banner-bad[role="alert"]', {
      viewport: { width: 1280, height: 900 },
      waitFonts: true,
    });
    await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);
    await expect(page.locator('.st-tools-card a')).toHaveCount(0);
    await expect(page.locator('[data-testid="afi-case-studies"] a[href]')).toHaveCount(0);
    await expect(page.locator('[data-testid="afi-case-studies"]')).toContainText('修正条件后可用。');
  }

  // Reset returns to default Huns and focuses #strategy-civ-self
  await page.getByRole('button', { name: '恢复默认条件' }).first().click();
  await nextFrames(page, 4);
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('strategy-civ-self');

  // Responsive widths + themes + 2+2 topic layout & zero DOM Range overlap
  for (const width of [1440, 1280, 390, 360]) {
    for (const theme of ['light', 'dark'] as const) {
      await openRoute(page, '/strategy?map=arena&topic=anti-fast-imperial', '#afi-window-heading', {
        viewport: { width, height: 900 },
        waitFonts: true,
      });
      await applyTheme(page, theme);
      await page.evaluate(() => Promise.all(document.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => undefined))));
      await nextFrames(page, 3);
      await expectNoHorizontalOverflow(page);

      if (width <= 390) {
        const topGeom = await page.evaluate(() => {
          const strip = document.querySelector('.st-card.st-top-strip')!.getBoundingClientRect();
          const btns = ['st-map', 'st-size', 'st-topic'].map((id) => {
            const r = document.getElementById(id)!.getBoundingClientRect();
            return { id, top: Math.round(r.top), left: Math.round(r.left), width: Math.round(r.width), height: Math.round(r.height) };
          });
          return { stripH: Math.round(strip.height), btns };
        });
        expect(topGeom.stripH).toBeLessThanOrEqual(160);
        expect(Math.abs(topGeom.btns[0]!.top - topGeom.btns[1]!.top)).toBeLessThanOrEqual(1);
        expect(topGeom.btns[2]!.top).toBeGreaterThan(topGeom.btns[0]!.top);
        for (const t of topGeom.btns) expect(t.height).toBeGreaterThanOrEqual(44);

        // Zero text overlap across sibling duel/ledger grid cells
        const overlaps = await page.evaluate(() => {
          const checkContainers = [...document.querySelectorAll('.st-afi-deltas, .st-afi-siege-grid, .st-afi-bench-grid, .st-afi-rain-grid, .st-cs-sg-grid')];
          let hits = 0;
          for (const box of checkContainers) {
            const children = [...box.children] as HTMLElement[];
            for (let i = 0; i < children.length; i++) {
              for (let j = i + 1; j < children.length; j++) {
                const a = children[i]!.getBoundingClientRect();
                const b = children[j]!.getBoundingClientRect();
                if (a.width === 0 || b.width === 0) continue;
                const ix = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
                const iy = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
                if (ix > 1 && iy > 1) hits++;
              }
            }
          }
          return hits;
        });
        expect(overlaps, `width=${width} theme=${theme}`).toBe(0);
      }

      if ((width === 1280 || width === 360) && theme === 'dark') {
        const res = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
        expect(res.violations, `Axe ${width} ${theme}`).toEqual([]);
      }
      if ((width === 1280 || width === 360) && theme === 'light') {
        const res = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
        expect(res.violations, `Axe ${width} ${theme}`).toEqual([]);
      }
    }
  }
});

test('R2 P1-3: invalid btool, bage, and ru pause hero, details, and comparison without fallback leaks', async ({ page }) => {
  await openRoute(page, '/strategy?map=arena&topic=anti-fast-imperial&plan=breach&civ=Spanish&btool=elephant', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).not.toContainText('16:52.3');
  await expect(page.locator('#strategy-results')).not.toContainText('160 木 75 金');
  await expect(page.locator('#strategy-results')).not.toContainText('65.0 秒');
  await expect(page.locator('#strategy-civ-matrix')).toContainText('破墙参数待修正');
  await page.locator('#afi-btool').getByRole('button', { name: '攻城锤' }).click();
  await expect(page.locator('#strategy-results')).toContainText('16:52.3');

  await openRoute(page, '/strategy?map=arena&topic=anti-fast-imperial&plan=breach&civ=Cumans&bage=1', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).not.toContainText('16:52.3');
  await expect(page.locator('#strategy-results')).not.toContainText('160 木 75 金');
  await expect(page.locator('#strategy-results')).not.toContainText('65.0 秒');
  await page.locator('#afi-bage').getByRole('button', { name: '城堡' }).click();
  await expect(page.locator('#strategy-results')).toContainText('16:52.3');

  await openRoute(page, '/strategy?map=arena&topic=anti-fast-imperial&plan=raid&civ=Britons&ru=755', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).not.toContainText('15:01.2');
  await expect(page.locator('#strategy-results')).not.toContainText('133.2 秒');
  await expect(page.locator('#strategy-results .st-fi-tag')).toHaveCount(0);
  await page.locator('#afi-ru').selectOption('77');
  await page.locator('#afi-ru').selectOption('38');
  await expect(page.locator('#strategy-results')).toContainText('15:01.2');
  await expect(page.locator('#strategy-results')).toContainText('133.2 秒');
});

test('AFI 5-group viewer: siege split, group 3 stochastic, byte-exact hrefs, q=999 reset, metrics & dock/reflow (issue 2695)', async ({ page, browser }) => {
  test.setTimeout(90_000);
  const EXPECTED_BYTES = [570, 569, 464, 494, 530] as const;
  await openRoute(page, '/strategy?map=arena&topic=anti-fast-imperial', '#afi-window-heading', {
    viewport: { width: 1440, height: 980 },
    waitFonts: true,
  });
  const section = page.locator('[data-testid="afi-case-studies"]');
  await expect(section.locator('.st-cs-q-btn')).toHaveCount(5);
  await expect(section.locator('#afi-cs-btn-1')).toHaveAttribute('aria-expanded', 'true');
  await expect(section.locator('a[href]')).toHaveCount(1);
  await expect(section).toContainText('建筑状态');
  await expect(section).toContainText('终局与幸存');
  await expect(section).not.toContainText(/中性标靶|封建编组|这\s*5\s*组|A\s*胜|B\s*胜/);

  // Walk all 5 groups, verify key verbatim assertions and 5/5 byte-exact hrefs
  const hrefBytes: number[] = [];
  for (const id of ['1', '2', '3', '4', '5'] as const) {
    if (id !== '1') await section.locator(`#afi-cs-btn-${id}`).click();
    await expect(section.locator(`#afi-cs-detail-panel-${id}`)).toBeHidden();
    const href = await section.locator(`#afi-cs-replay-${id}`).getAttribute('href');
    hrefBytes.push(Buffer.byteLength(href!, 'utf8'));
    if (id === '2') {
      await expect(section.locator('#afi-cs-panel-2')).toContainText('余 1,149/2,400 HP');
      await expect(section.locator('#afi-cs-panel-2')).toContainText('多花 120 资');
    } else if (id === '3') {
      await expect(section.locator('#afi-cs-panel-3')).toContainText('随机交战 · 无建筑目标');
      await expect(section.locator('#afi-cs-panel-3')).toContainText('匈奴答刺罕');
      await expect(section.locator('#afi-cs-panel-3')).toContainText('10 胜');
      await expect(section.locator('#afi-cs-panel-3')).not.toContainText('188329');
      await section.locator('#afi-cs-detail-btn-3').click();
      await expect(section.locator('#afi-cs-detail-panel-3')).toContainText('188329');
      await expect(section.locator('#afi-cs-detail-panel-3')).toContainText('38 次掷骰');
      await expect(section.locator('#afi-cs-detail-panel-3')).toContainText('已移除无效化学科技');
    } else if (id === '4') {
      await expect(section.locator('#afi-cs-panel-4')).toContainText('74.5 伤');
      await expect(section.locator('#afi-cs-panel-4')).toContainText('1 格盲区');
      await expect(section.locator('#afi-cs-panel-4')).toContainText('0/6');
    } else if (id === '5') {
      await expect(section.locator('#afi-cs-panel-5')).toContainText('39.00 秒');
      await expect(section.locator('#afi-cs-panel-5')).toContainText('181 箭伤');
      await expect(section.locator('#afi-cs-panel-5')).toContainText('66.55 秒');
      await expect(section.locator('#afi-cs-panel-5')).toContainText('0/3');
      await expect(section.locator('#afi-cs-panel-5')).toContainText('必须配近战护航');
    }
  }
  expect(hrefBytes).toEqual([...EXPECTED_BYTES]);
  expect(page.url()).not.toMatch(/cs=|case=/);

  // q=999 bad param keeps single alert & 0 links, allows switching to group 5 + details, reset restores only group 5
  await page.goto('./#/about-data');
  await expect(page.locator('#strategy-page')).toHaveCount(0);
  await openRoute(page, '/strategy?map=arena&topic=anti-fast-imperial&q=999', '#afi-window-heading', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);
  await expect(section.locator('a[href]')).toHaveCount(0);
  await section.locator('#afi-cs-btn-5').click();
  await section.locator('#afi-cs-detail-btn-5').click();
  await expect(section.locator('#afi-cs-detail-panel-5')).toBeVisible();
  await page.locator('#st-banner-reset').click();
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
  await expect(section.locator('#afi-cs-btn-5')).toHaveAttribute('aria-expanded', 'true');
  await expect(section.locator('a[href]')).toHaveCount(1);
  await expect(section.locator('#afi-cs-replay-5')).toBeVisible();

  // Metrics & Axe across 4 viewports x light/dark
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const theme of ['light', 'dark'] as const) {
    for (const [width, height] of [[1440, 980], [1280, 900], [390, 844], [360, 800]] as const) {
      await page.goto('./#/about-data');
      await expect(page.locator('#strategy-page')).toHaveCount(0);
      await openRoute(page, '/strategy?map=arena&topic=anti-fast-imperial', '#afi-window-heading', {
        viewport: { width, height },
        theme,
        waitFonts: true,
      });
      await page.evaluate(() => Promise.all(document.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {}))));
      await nextFrames(page, 4);
      const m = await page.evaluate(() => {
        const el = document.querySelector('[data-testid="afi-case-studies"]') as HTMLElement;
        const rect = el.getBoundingClientRect();
        const q5 = document.getElementById('afi-cs-btn-5')!.getBoundingClientRect();
        const btns = Array.from(el.querySelectorAll<HTMLElement>('button, a[href]')).filter((n) => n.offsetParent !== null);
        const minW = Math.min(...btns.map((n) => n.getBoundingClientRect().width));
        const minH = Math.min(...btns.map((n) => n.getBoundingClientRect().height));
        const minFont = Math.min(
          ...Array.from(el.querySelectorAll<HTMLElement>('h2, h3, p, button, a, span, strong'))
            .filter((n) => n.offsetParent !== null && n.textContent?.trim())
            .map((n) => Number.parseFloat(getComputedStyle(n).fontSize)),
        );
        return {
          h: Math.round(rect.height),
          chars: el.innerText.replace(/\s+/g, '').length,
          q5Top: Math.round(q5.top - rect.top),
          minW: Math.round(minW),
          minH: Math.round(minH),
          minFont,
          overflow: document.documentElement.scrollWidth - window.innerWidth,
        };
      });
      expect(m.overflow, `afi ${theme} ${width} overflow`).toBeLessThanOrEqual(1);
      expect(m.minW, `afi ${theme} ${width} minW`).toBeGreaterThanOrEqual(100);
      expect(m.minH, `afi ${theme} ${width} minH`).toBeGreaterThanOrEqual(44);
      expect(m.minFont, `afi ${theme} ${width} minFont`).toBeGreaterThanOrEqual(12);
      if (width === 390) expect(m.q5Top, `afi 390 q5Top`).toBeLessThanOrEqual(560);
      if (width === 360) expect(m.q5Top, `afi 360 q5Top`).toBeLessThanOrEqual(580);
      if (theme === 'light') {
        console.log(`AFI_CASE_METRICS ${width}x${height}: h=${m.h}px chars=${m.chars} q5Top=${m.q5Top}px minW=${m.minW} minH=${m.minH} minFont=${m.minFont}`);
      }
      const axe = await new AxeBuilder({ page }).include('[data-testid="afi-case-studies"]').withTags(AXE_TAGS).analyze();
      expect(axe.violations, `afi ${theme} ${width} axe`).toEqual([]);
    }
  }

  // Mobile fixed-dock clearance & elementFromPoint 5-point check on 360/390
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
      const pts: [number, number][] = [
        [r.left + r.width / 2, r.top + r.height / 2],
        [r.left + 2, r.top + r.height / 2],
        [r.right - 2, r.top + r.height / 2],
        [r.left + r.width / 2, r.top + 2],
        [r.left + r.width / 2, r.bottom - 2],
      ];
      const misses = pts.filter(([x, y]) => {
        const h = document.elementFromPoint(x, y);
        return !h || (h !== el && !el.contains(h));
      }).length;
      return { sel, top: Math.round(r.top), bottom: Math.round(r.bottom), tb: Math.round(tb), dkTop: Math.round(dkTop), misses };
    });
  }, sels);
  for (const [w, h, targetY] of [[360, 800, 520], [390, 844, 564]] as const) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true });
    const p = await ctx.newPage();
    await openRoute(p, '/strategy?map=arena&topic=anti-fast-imperial', '#afi-window-heading', { viewport: { width: w, height: h }, waitFonts: true });
    await p.locator('#afi-cs-btn-5').tap();
    await waitScroll(p);
    await p.evaluate((y) => { const r = document.getElementById('afi-cs-btn-5')!.getBoundingClientRect(); window.scrollBy({ top: r.top - y, behavior: 'auto' }); }, targetY);
    await nextFrames(p, 2);
    await p.locator('#afi-cs-btn-2').tap();
    await waitScroll(p);
    await p.locator('#afi-cs-btn-5').tap();
    await waitScroll(p);
    for (const r of await hitCheck(p, ['#afi-cs-detail-btn-5', '#afi-cs-replay-5'])) {
      expect(r.misses, `afi ${w} ${r.sel} misses`).toBe(0);
      expect(r.bottom, `afi ${w} ${r.sel} above dock`).toBeLessThanOrEqual(r.dkTop - 10);
      expect(r.top, `afi ${w} ${r.sel} below topbar`).toBeGreaterThanOrEqual(r.tb);
    }
    await p.locator('#afi-cs-detail-btn-5').tap();
    await waitScroll(p);
    const firstRow = await p.evaluate(() => {
      const dk = Array.from(document.querySelectorAll('.tool-head-actions.tool-head-dock-fixed, .calc-dock'))
        .find((e) => getComputedStyle(e).position === 'fixed' && e.getBoundingClientRect().height > 0);
      const dkTop = dk ? dk.getBoundingClientRect().top : window.innerHeight;
      const first = document.querySelector('#afi-cs-detail-panel-5 .st-cs-detail-row')!.getBoundingClientRect();
      return { bottom: Math.round(first.bottom), dkTop: Math.round(dkTop) };
    });
    expect(firstRow.bottom, `afi ${w} first detail above dock`).toBeLessThanOrEqual(firstRow.dkTop - 10);
    await ctx.close();
  }

  // Cross-breakpoint & same-tier reflow focus visibility (1280 -> 901 -> 900 -> 360 -> 1280 -> 390 -> 1440)
  await page.goto('./#/about-data');
  await expect(page.locator('#strategy-page')).toHaveCount(0);
  await openRoute(page, '/strategy?map=arena&topic=anti-fast-imperial', '#afi-window-heading', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.getByRole('button', { name: /查看全部 56 国/ }).click();
  await page.locator('#afi-cs-btn-5').click();
  await page.locator('#afi-cs-detail-btn-5').click();
  await expect(page.locator('#afi-cs-detail-btn-5')).toBeFocused();
  for (const [vw, vh] of [[901, 900], [900, 900], [360, 800], [1280, 900], [390, 844], [1440, 980]] as const) {
    await page.setViewportSize({ width: vw, height: vh });
    await nextFrames(page, 4);
    await waitScroll(page);
    expect(await page.evaluate(() => document.activeElement?.id), `afi focus@${vw}`).toBe('afi-cs-detail-btn-5');
    const [rf] = await hitCheck(page, ['#afi-cs-detail-btn-5']);
    expect(rf!.top, `afi reflow top@${vw}`).toBeGreaterThanOrEqual(rf!.tb);
    expect(rf!.bottom, `afi reflow bottom@${vw}`).toBeLessThanOrEqual(rf!.dkTop);
  }
});

test.describe('AFI map loading/error/retry guard (issue 2695)', () => {
  test.use({ allowConsoleErrors: true });

  test('stalled/failed mapModel-arena keeps 0 links while switchable, retry restores active group', async ({ page }) => {
    let release!: () => void;
    let shouldAbort = true;
    await page.route(/mapModel-arena-1v1-.*\.js(\?|$)/, async (route) => {
      await new Promise<void>((res) => { release = res; });
      if (shouldAbort) await route.abort('failed');
      else await route.continue();
    });
    await openRoute(page, '/strategy?map=arena&topic=anti-fast-imperial', '#afi-window-heading', { viewport: { width: 390, height: 844 }, waitFonts: true });
    await expect.poll(() => Boolean(release)).toBe(true);
    const section = page.locator('[data-testid="afi-case-studies"]');
    await expect(section.locator('a[href]')).toHaveCount(0);
    await expect(section).toContainText('正在读取地图资料…');
    await section.locator('#afi-cs-btn-5').click();
    await expect(section.locator('a[href]')).toHaveCount(0);

    shouldAbort = true;
    release();
    await expect(section).toContainText('地图资料加载失败，请在上方重试。');
    await expect(section.locator('a[href]')).toHaveCount(0);

    shouldAbort = false;
    await page.getByRole('button', { name: '重试' }).click();
    await expect.poll(() => Boolean(release)).toBe(true);
    release();
    await expect(section.locator('#afi-cs-btn-5')).toHaveAttribute('aria-expanded', 'true');
    await expect(section.locator('a[href]')).toHaveCount(1);
    await expect(section.locator('#afi-cs-replay-5')).toBeVisible();
  });
});
