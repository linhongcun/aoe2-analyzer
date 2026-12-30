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

    // Fresh mobile browser contexts at 360x800 and 390x844 (light & dark, scroll=0)
    const mobileViewports = t.slug === 'hill-control'
      ? [{ width: 360, height: 800 }, { width: 390, height: 844 }] as const
      : [{ width: 360, height: 800 }] as const;
    for (const mvp of mobileViewports) {
      const mobCtx = await browser.newContext({ viewport: mvp });
      const mobPage = await mobCtx.newPage();
      try {
        await openRoute(mobPage, t.path, '#strategy-results .st-answer-hero', { viewport: mvp, waitFonts: true });
        if (t.slug === 'hill-control') {
          await expect(mobPage.locator('.st-hill-tier-card')).toHaveCount(3);
          await expect(mobPage.locator('[data-hill-field="hp"]')).toHaveCount(3);
          await expect(mobPage.locator('[data-hill-field="hp"]').first()).toBeVisible();
        }
        for (const theme of (t.slug === 'hill-control' ? (['light', 'dark'] as const) : (['light'] as const))) {
          await applyTheme(mobPage, theme);
          await mobPage.evaluate(() => window.scrollTo(0, 0));
          await nextFrames(mobPage, 2);
          const coldHero = await mobPage.evaluate(() => {
            const hero = document.querySelector('#strategy-results .st-answer-hero')?.getBoundingClientRect();
            const dock = document.querySelector('.tool-head-actions')?.getBoundingClientRect();
            const expanded = document.getElementById('st-cond-toggle')?.getAttribute('aria-expanded');
            const fields = Array.from(document.querySelectorAll('.st-hill-tier-card')).map((card, i) => {
              const read = (k: string) => card.querySelector(`[data-hill-field="${k}"]`)?.getBoundingClientRect().bottom ?? -1;
              return { idx: i, dmgBottom: read('dmg'), htkBottom: read('htk'), outcomeBottom: read('outcome'), hpBottom: read('hp') };
            });
            const scrollY = window.scrollY;
            return hero ? { heroTop: hero.top, heroBottom: hero.bottom, dockTop: dock?.top ?? window.innerHeight, expanded, fields, scrollY } : null;
          });
          expect(coldHero, `${t.slug}@${mvp.width} ${theme} cold hero`).not.toBeNull();
          expect(coldHero!.scrollY, `${t.slug}@${mvp.width} ${theme} scrollY`).toBe(0);
          expect(coldHero!.expanded, `${t.slug}@${mvp.width} ${theme} cold collapsed`).toBe('false');
          expect(coldHero!.heroTop, `${t.slug}@${mvp.width} ${theme} cold heroTop`).toBeLessThan(coldHero!.dockTop);
          if (t.slug === 'hill-control') {
            expect(coldHero!.fields).toHaveLength(3);
            for (const f of coldHero!.fields) {
              expect(f.dmgBottom, `${mvp.width} ${theme} card ${f.idx} dmg`).toBeLessThanOrEqual(coldHero!.dockTop);
              expect(f.htkBottom, `${mvp.width} ${theme} card ${f.idx} htk`).toBeLessThanOrEqual(coldHero!.dockTop);
              expect(f.outcomeBottom, `${mvp.width} ${theme} card ${f.idx} outcome`).toBeLessThanOrEqual(coldHero!.dockTop);
              expect(f.hpBottom, `${mvp.width} ${theme} card ${f.idx} hp`).toBeLessThanOrEqual(coldHero!.dockTop);
            }
          }
        }
      } finally {
        await mobCtx.close();
      }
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

  // R1 P2-1: non-attackable (125) and unverified (73) show 0/56 comparable rather than trainable count
  await openRoute(page, '/strategy?map=arabia&topic=hill-control&civ=Chinese&age=3&u=125', '#strategy-civ-matrix', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('#strategy-civ-matrix')).toContainText('可比 0/56 国');
  await expect(page.locator('#strategy-civ-matrix')).toContainText('可训练 56/56 国');
  await openRoute(page, '/strategy?map=arabia&topic=hill-control&civ=Chinese&age=3&u=73', '#strategy-civ-matrix', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('#strategy-civ-matrix')).toContainText('可比 0/56 国');
  await expect(page.locator('#strategy-civ-matrix')).toContainText('可训练 1/56 国');
});

test('pocket-cavalry masks fallback values for invalid/duplicate/out-of-range pt, u, mt, bldg and recovers cleanly (R1 P1-1)', async ({ page }) => {
  const cases = [
    { qs: 'pt=bad', forbid: ['38.39 秒', '75.80 秒', '59.51 格', '117.49 格', 'P50'] },
    { qs: 'pt=p10&pt=p90', forbid: ['38.39 秒', '75.80 秒', '59.51 格', 'P50'] },
    { qs: 'u=bad', forbid: ['38.39 秒', '75.80 秒', '斥候骑兵', '10 人'] },
    { qs: 'age=3&mt=bad', forbid: ['40.07 秒', '79.12 秒', '骑士'] },
    { qs: 'bldg=bad', forbid: ['1 座马厩', '仅军事产线', '10 人'] },
    { qs: 'bldg=0', forbid: ['1 座马厩', '仅军事产线', '10 人'] },
    { qs: 'bldg=1&bldg=2', forbid: ['1 座马厩', '2 座马厩', '仅军事产线'] },
  ] as const;

  for (const c of cases) {
    await openRoute(page, `/strategy?map=arabia&topic=pocket-cavalry&${c.qs}`, '#strategy-results', {
      viewport: { width: 1280, height: 900 },
      waitFonts: true,
    });
    await expect(page.locator('.st-banner-bad[role="alert"]'), c.qs).toHaveCount(1);
    const heroText = (await page.locator('[aria-labelledby="pk-travel-heading"]').textContent()) ?? '';
    const supplyText = (await page.locator('[aria-labelledby="pk-supply-heading"]').textContent()) ?? '';
    const scopedText = `${heroText}\n${supplyText}`;
    for (const tok of c.forbid) {
      expect(scopedText, `${c.qs} leaked ${tok}`).not.toContain(tok);
    }
    // Independent fixed 4v4 comparison table stays intact
    await expect(page.locator('#strategy-civ-matrix tbody tr[data-civ-en]'), c.qs).toHaveCount(7);
  }

  // Repair pt=bad back to valid P50 restores headline & route cards immediately
  await openRoute(page, '/strategy?map=arabia&topic=pocket-cavalry&pt=bad', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await page.locator('#st-pocket-pt button', { hasText: 'P50' }).click();
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
  await expect(page.locator('#strategy-results .st-answer-headline')).toContainText('驰援己边 38.39 秒，合击敌边 75.80 秒');
  await expect(page.locator('#strategy-results')).toContainText('59.51 格');
});

test('pocket-cavalry American civs mask route-dependent alert seconds on bad/duplicate pt and restore on P10/P50/P90 (R2 P1)', async ({ page }) => {
  for (const [civ, forbid] of [
    ['Incas', ['15.71', '59.51', '21.12', 'P50']],
    ['Aztecs', ['15.71', '59.51', 'P50']],
  ] as const) {
    for (const qs of ['pt=bad', 'pt=p10&pt=p90']) {
      await openRoute(page, `/strategy?map=arabia&topic=pocket-cavalry&civ=${civ}&age=2&${qs}`, '#strategy-results', {
        viewport: { width: 1280, height: 900 },
        waitFonts: true,
      });
      await expect(page.locator('.st-banner-bad[role="alert"]'), `${civ}:${qs}`).toHaveCount(1);
      const heroText = (await page.locator('[aria-labelledby="pk-travel-heading"]').textContent()) ?? '';
      expect(heroText, `${civ}:${qs} keeps barracks notice`).toContain('无马厩，改由兵营训练');
      expect(heroText, `${civ}:${qs} no route sec`).not.toMatch(/慢\s*\d+\.\d+\s*秒|同路需\s*\d+\.\d+\s*秒/u);
      for (const tok of forbid) {
        expect(heroText, `${civ}:${qs} leaked ${tok}`).not.toContain(tok);
      }
      if (civ === 'Incas') {
        expect(heroText).toContain('90 食、60 金');
      }
    }
  }

  // Incas recovery across P10 / P50 / P90
  await openRoute(page, '/strategy?map=arabia&topic=pocket-cavalry&civ=Incas&age=2&pt=bad', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  for (const [btnLabel, expected] of [
    ['P10', ['14.33 秒', '54.31 秒', '19.27 秒']],
    ['P50', ['15.71 秒', '59.51 秒', '21.12 秒']],
    ['P90', ['17.47 秒', '66.20 秒', '23.49 秒']],
  ] as const) {
    await page.locator('#st-pocket-pt button', { hasText: btnLabel }).click();
    await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
    const heroText = (await page.locator('[aria-labelledby="pk-travel-heading"]').textContent()) ?? '';
    for (const tok of expected) {
      expect(heroText, `Incas ${btnLabel}`).toContain(tok);
    }
  }

  // Aztecs recovery across P10 / P50 / P90 restores real alert seconds
  await openRoute(page, '/strategy?map=arabia&topic=pocket-cavalry&civ=Aztecs&age=2&pt=bad', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await page.locator('#st-pocket-pt button', { hasText: 'P10' }).click();
  const azP10 = (await page.locator('[aria-labelledby="pk-travel-heading"]').textContent()) ?? '';
  expect(azP10).toContain('14.33 秒');
  await page.locator('#st-pocket-pt button', { hasText: 'P50' }).click();
  const azP50 = (await page.locator('[aria-labelledby="pk-travel-heading"]').textContent()) ?? '';
  expect(azP50).toContain('15.71 秒');
  await page.locator('#st-pocket-pt button', { hasText: 'P90' }).click();
  const azP90 = (await page.locator('[aria-labelledby="pk-travel-heading"]').textContent()) ?? '';
  expect(azP90).toContain('17.47 秒');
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
