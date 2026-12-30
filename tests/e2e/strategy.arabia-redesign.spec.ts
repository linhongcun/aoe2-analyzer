/**
 * 阿拉伯半岛 4 专题 UX Pilot 重排专属端到端验收（issue 2682）。
 * 覆盖 4 视口 × 浅深双主题、高地三档等宽同排、坏参屏蔽、同/异规模重试、图 55 集火与 56 国比较交互。
 */
import AxeBuilder from '@axe-core/playwright';
import { applyTheme, expect, expectNoHorizontalOverflow, nextFrames, openRoute, test } from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

const ARABIA_TOPICS = [
  { slug: 'hill-control', path: '/strategy?map=arabia&topic=hill-control', physTitle: '主金常在低处吗' },
  { slug: 'feudal-pressure', path: '/strategy?map=arabia&topic=feudal-pressure', physTitle: '路程与基地开口' },
  { slug: 'flank-archer', path: '/strategy?map=arabia&topic=flank-archer', physTitle: '边路距离与主金位置' },
  { slug: 'pocket-cavalry', path: '/strategy?map=arabia&topic=pocket-cavalry', physTitle: '中路距离与基地开口' },
] as const;

test('all 4 Arabia topics pass 4 viewports x light/dark, single-line .num.nw, 44px touch targets, custom physical titles, and Axe', async ({ page, browser }) => {
  const viewports = [
    { width: 1440, height: 1024 },
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
    { width: 360, height: 800 },
  ] as const;

  for (const t of ARABIA_TOPICS) {
    await openRoute(page, t.path, '#strategy-results', { viewport: viewports[1], waitFonts: true });
    await expect(page.locator('#strategy-civ-opp')).toHaveCount(0);
    await expect(page.locator('.st-physical-title')).toHaveText(t.physTitle);
    await expect(page.getByRole('button', { name: '查看样本与限制' })).toHaveCount(1);

    for (const vp of viewports) {
      await page.setViewportSize(vp);
      for (const theme of ['light', 'dark'] as const) {
        await applyTheme(page, theme);
        await page.evaluate(() => Promise.all(document.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {}))));
        await nextFrames(page, 2);
        await expectNoHorizontalOverflow(page, `${t.slug} ${theme}@${vp.width}`);

        // .num.nw stays single-line
        const wrapped = await page.evaluate(() => {
          const bad: string[] = [];
          for (const el of Array.from(document.querySelectorAll('#strategy-page .num.nw'))) {
            const rect = el.getBoundingClientRect();
            if (rect.width === 0 || rect.height === 0) continue;
            const range = document.createRange();
            range.selectNodeContents(el);
            const rects = Array.from(range.getClientRects()).filter((cr) => cr.width > 1 && cr.height > 1);
            if (rects.length > 1) {
              const tops = new Set(rects.map((cr) => Math.round(cr.top / 4)));
              if (tops.size > 1) bad.push((el.textContent ?? '').trim().slice(0, 24));
            }
          }
          return bad;
        });
        expect(wrapped, `${t.slug} ${theme}@${vp.width} wrapped .num.nw`).toEqual([]);

        if (vp.width === 360) {
          // Verify hill-control 3-tier cards stay equal-width in a single row at 360px
          if (t.slug === 'hill-control') {
            const tierGeom = await page.evaluate(() => {
              const cards = Array.from(document.querySelectorAll('.st-hill-tier-card')).map((el) => el.getBoundingClientRect());
              return cards.map((r) => ({ top: Math.round(r.top), width: Math.round(r.width) }));
            });
            expect(tierGeom).toHaveLength(3);
            expect(Math.abs(tierGeom[0]!.top - tierGeom[1]!.top)).toBeLessThanOrEqual(2);
            expect(Math.abs(tierGeom[1]!.top - tierGeom[2]!.top)).toBeLessThanOrEqual(2);
            expect(Math.abs(tierGeom[0]!.width - tierGeom[2]!.width)).toBeLessThanOrEqual(2);
          }

          // Visible interactive controls inside strategy-page meet >= 44x44 touch target
          const tinyBtns = await page.evaluate(() => {
            const out: string[] = [];
            const sels = '#strategy-civ-self, #st-cond-toggle, #strategy-civ-matrix .st-chip, #strategy-civ-matrix .st-cmp-civ-btn, #strategy-civ-matrix .st-cmp-ev-btn';
            for (const el of Array.from(document.querySelectorAll<HTMLElement>(sels))) {
              const r = el.getBoundingClientRect();
              if (r.width === 0 || r.height === 0) continue;
              if (r.width < 43.5 || r.height < 43.5) out.push(`${el.tagName}:${el.textContent?.trim()}:${Math.round(r.width)}x${Math.round(r.height)}`);
            }
            return out;
          });
          expect(tinyBtns, `${t.slug}@360 touch`).toEqual([]);
        }

        if (vp.width <= 390 || vp.width === 1280) {
          const axe = await new AxeBuilder({ page }).include('#strategy-page').withTags(AXE_TAGS).analyze();
          expect(axe.violations, `${t.slug} ${theme}@${vp.width} axe`).toEqual([]);
        }
      }
    }

    // Fresh mobile browser context cold open at 360x800: hero card starts inside first screen above bottom dock
    const mobCtx = await browser.newContext({ viewport: { width: 360, height: 800 } });
    const mobPage = await mobCtx.newPage();
    try {
      await openRoute(mobPage, t.path, '#strategy-results', { viewport: { width: 360, height: 800 }, waitFonts: true });
      const coldHero = await mobPage.evaluate(() => {
        const hero = document.querySelector('#strategy-results .st-answer-hero')?.getBoundingClientRect();
        const dock = document.querySelector('.tool-head-actions')?.getBoundingClientRect();
        const expanded = document.getElementById('st-cond-toggle')?.getAttribute('aria-expanded');
        return hero ? { heroTop: hero.top, heroBottom: hero.bottom, dockTop: dock?.top ?? window.innerHeight, expanded } : null;
      });
      expect(coldHero, `${t.slug}@360 cold hero`).not.toBeNull();
      expect(coldHero!.expanded, `${t.slug}@360 cold collapsed`).toBe('false');
      expect(coldHero!.heroTop, `${t.slug}@360 cold heroTop`).toBeLessThan(coldHero!.dockTop);
    } finally {
      await mobCtx.close();
    }
  }
});

test('hill-control covers bad-param column masking, recovery, non-attackable safety, and random-accuracy distinction', async ({ page }) => {
  for (const badQs of ['&u=bad', '&u=24&u=39', '&t=bad']) {
    await openRoute(page, `/strategy?map=arabia&topic=hill-control${badQs}`, '#strategy-civ-matrix', {
      viewport: { width: 1280, height: 900 },
      waitFonts: true,
    });
    const table = page.locator('#strategy-civ-matrix');
    await expect(table, badQs).toContainText('条件待修正');
    await expect(table, badQs).toContainText('请先修正无效的单位、时代或科技条件');
    await expect(table.locator('.st-cmp-baselines'), badQs).not.toContainText('弩手');
  }

  // Repair back to valid default restores 54 comparable rows
  await openRoute(page, '/strategy?map=arabia&topic=hill-control', '#strategy-civ-matrix', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('#strategy-civ-matrix')).toContainText('可比 54/56 国');
  await expect(page.locator('#strategy-results')).toContainText('居高 5 发击杀，比平地少 2 发');
  await page.getByRole('button', { name: '缺扳指' }).click();
  await expect(page.locator('#strategy-civ-matrix .st-matrix-status')).toContainText('22 / 56 国');

  // Non-attackable (125) and fallback (440) never show Infinity/NaN/null
  for (const uid of [125, 440]) {
    await openRoute(page, `/strategy?map=arabia&topic=hill-control&civ=Chinese&age=3&u=${uid}`, '#strategy-results', {
      viewport: { width: 1280, height: 900 },
      waitFonts: true,
    });
    const txt = (await page.locator('#strategy-results').textContent()) ?? '';
    expect(txt).not.toMatch(/Infinity|NaN|null|当前带入 PK/u);
  }

  // Tatars t=none shows generic random notice (NOT missing Thumb Ring); Georgians shows missing Thumb Ring
  await openRoute(page, '/strategy?map=arabia&topic=hill-control&civ=Tatars&t=none', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('#strategy-results')).toContainText('当前命中率低于 100%，单次余血受随机命中影响。');
  await expect(page.locator('#strategy-results')).not.toContainText('缺扳指，单次余血');

  await openRoute(page, '/strategy?map=arabia&topic=hill-control&civ=Georgians', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('#strategy-results')).toContainText('缺扳指，单次余血受随机命中影响。');
  await expect(page.locator('#strategy-results')).toContainText('11.00 HP');
});

test('feudal-pressure dual cards, neutral gold losses, flank 6/7/14 volley + 5-tile flight, pocket cold age=3 & search/focus loop', async ({ page }) => {
  // Feudal: Franks default & Turks 60s
  await openRoute(page, '/strategy?map=arabia&topic=feudal-pressure', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('#strategy-results .st-answer-headline')).toContainText('行军约 47.52 秒，躲城省 9.15 金');
  const lossSec = page.locator('#strategy-civ-matrix .st-cmp-sec-item', { hasText: '躲 30 秒少采' }).first();
  await expect(lossSec).toBeVisible();
  await expect(lossSec.locator('.st-cmp-delta')).toHaveCount(0);
  await expect(lossSec.locator('.st-cmp-reason')).toContainText('采金越快');
  await openRoute(page, '/strategy?map=arabia&topic=feudal-pressure&civ=Turks&hide=60', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('#strategy-results .st-answer-headline')).toContainText('行军约 47.52 秒，转矿省 31.19 金');

  // Zero-hit search & clear filter
  const search = page.locator('#strategy-civ-matrix input[type="search"]').first();
  await search.fill('zzznomatch');
  await expect(page.locator('#strategy-civ-matrix')).toContainText('没有匹配的文明。');
  await page.getByRole('button', { name: '清空筛选' }).click();
  await expect(search).toHaveValue('');
  await expect(page.locator('#strategy-civ-matrix .st-matrix-status')).toContainText('56 / 56 国');

  // Pinyin search + row click assigns self civ only + back to workbench focuses #strategy-civ-self
  await search.fill('buliedian');
  await expect(page.locator('#strategy-civ-matrix tbody tr[data-civ-en="Britons"]')).toHaveCount(1);
  await page.locator('[data-civ-assign="Britons"]').click();
  await expect(page).toHaveURL(/civ=Britons/);
  await page.getByRole('button', { name: '返回推演台' }).click();
  await nextFrames(page, 3);
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('strategy-civ-self');

  // Flank: Britons hero, fig 55 6/7/14 + 5-tile 0.71s (never 3-tile range), Saxons 0-seat disclosure
  await openRoute(page, '/strategy?map=arabia&topic=flank-archer', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('#strategy-results .st-answer-headline')).toContainText('5 人伐木、10 人采金，升城可接弩手');
  await expect(page.locator('#strategy-results')).toContainText('31.82 秒');
  await page.getByRole('button', { name: /集火秒织布机村民明细/ }).click();
  const volleyText = (await page.locator('#strategy-results').textContent()) ?? '';
  expect(volleyText).toContain('6 弓');
  expect(volleyText).toContain('7 弓');
  expect(volleyText).toContain('14 弓');
  expect(volleyText).toContain('5 格');
  expect(volleyText).toContain('0.71 秒');
  expect(volleyText).not.toContain('3 格射程');
  const fSearch = page.locator('#strategy-civ-matrix input[type="search"]').first();
  await fSearch.fill('撒克逊');
  await expect(page.locator('#strategy-civ-matrix')).toContainText('0 座基准');
  await fSearch.fill('西班牙');
  await expect(page.locator('#strategy-civ-matrix')).toContainText('A5 断线（城堡无弩手）');
  await expect(page.locator('#strategy-civ-matrix')).not.toContainText('不适用');

  // Pocket: cold open age=3 keeps age=2-anchored evidence (Incas 40 & 37.5, Berbers 51/64, Franks 120 HP 持平)
  await openRoute(page, '/strategy?map=arabia&topic=pocket-cavalry&age=3', '#strategy-civ-matrix', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  const pSearch = page.locator('#strategy-civ-matrix input[type="search"]').first();
  await pSearch.fill('印加');
  await page.locator('[data-civ-ev="Incas"]').click();
  await expect(page.locator('#strategy-civ-matrix .st-cmp-ev-row')).toContainText('40 食 / 25 金');
  await expect(page.locator('#strategy-civ-matrix .st-cmp-ev-row')).toContainText('37.5 食 / 25 金');
  await pSearch.fill('法兰克');
  await expect(page.locator('#strategy-civ-matrix tbody tr[data-civ-en="Franks"]')).toContainText('120 HP');
  await expect(page.locator('#strategy-civ-matrix tbody tr[data-civ-en="Franks"]')).toContainText('持平');

  // FixedPopover civ picker stays unclipped inside viewport on desktop
  await page.locator('#strategy-civ-self').click();
  const popGeom = await page.evaluate(() => {
    const p = document.querySelector('.cp-panel')?.getBoundingClientRect();
    return p ? { left: p.left, right: p.right, top: p.top, bottom: p.bottom, vw: window.innerWidth, vh: window.innerHeight } : null;
  });
  expect(popGeom).not.toBeNull();
  expect(popGeom!.left).toBeGreaterThanOrEqual(0);
  expect(popGeom!.right).toBeLessThanOrEqual(popGeom!.vw);
  await page.keyboard.press('Escape');
});
