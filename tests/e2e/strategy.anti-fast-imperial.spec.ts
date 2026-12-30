/** 竞技场第 4 专题「反直帝：塔爆与破墙奇袭」全链路 E2E（issue 2662）。 */
import AxeBuilder from '@axe-core/playwright';
import { pickEntityOption } from './helpers/entityPicker';
import { applyTheme, expect, expectNoHorizontalOverflow, nextFrames, openRoute, test } from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

test('entries, 4-topic #/maps card, Ctrl+K aliases, and dual/single topic isolation', async ({ page }) => {
  await openRoute(page, '/', '.home-quick-grid', { viewport: { width: 1100, height: 900 }, waitFonts: true });
  await expect(page.locator('[data-k="strategy"]')).toContainText('反直帝');

  await openRoute(page, '/maps?map=arena', '[data-testid="map-strategy-card"]', { viewport: { width: 390, height: 844 }, waitFonts: true });
  await expect(page.locator('[data-testid="map-strategy-card"]')).toContainText('4 个专题');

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
  await expect(page.locator('.st-afi-duel-grid article')).toHaveCount(5);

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
    await expect(page.locator('.st-afi-duel-grid a')).toHaveCount(0);
    await expect(page.locator('.st-afi-duel-grid')).toContainText('修正条件后可用。');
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
          const checkContainers = [...document.querySelectorAll('.st-afi-deltas, .st-afi-siege-grid, .st-afi-bench-grid, .st-afi-rain-grid, .st-afi-duel-split')];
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
