/**
 * Duel mechanics journey: armor ignore, bonus damage reduction, melee trample,
 * ranged splash/pass-through, naval multi-proj, weighted budget, friendly fire,
 * dismount summary, aura/shield/reflect, status/charge & battle environment.
 */
import { AXE_WCAG21, buildMixedDuelHash, clickReplayMarker, ensureDuelSideExpanded, openDetails } from './helpers/duel';
import {
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectResponsiveClean,
  hashParams,
  openRoute,
  test,
} from './helpers/journey';

test('armor ignore, target resistance & bonus damage reduction', async ({ page }) => {
  await openRoute(page, '/duel?a=1236.Lithuanians.4.f.&b=554.Teutons.4.f.&m=1', '#duel-res', {
    viewport: { width: 1280, height: 900 },
  });
  await openDetails(page, '[data-t="duel-mech-rules"]');
  await expect(page.locator('[data-t="ignore-armor-note-a"]')).toContainText('无视护甲');
  await expect(page.locator('#duel-res table.duel-tab tbody tr').first().locator('td').first()).toHaveText('18');
  const bd = await openDetails(page, '[data-t="damage-breakdown"]');
  await expect(bd.locator('section[aria-label="A 伤害拆解"] [data-t="damage-total-A"]')).toHaveText('18');

  // Lithuanian relic count flips outcome
  await openRoute(page, '/duel?a=1236.Lithuanians.4.f.&b=554.Teutons.4.f.&m=n&na=18&nb=26', '#duel-res');
  await expect(page.locator('#duel-res h2')).toContainText('B · 精锐条顿骑士 获胜');
  await openRoute(page, '/duel?a=1236.Lithuanians.4.f.&b=554.Teutons.4.f.&m=n&na=18&nb=26&ra=4', '#duel-res');
  await expect(page.locator('#duel-res h2')).toContainText('A · 精锐烈堤司 获胜');

  // Wootz Steel toggle & Ram resistance
  await openRoute(page, '/duel?a=567.Dravidians.4.f.&b=554.Teutons.4.f.&m=1', '#duel-res');
  await expect(page.locator('#duel-res table.duel-tab tbody tr').first().locator('td').first()).toHaveText('18');
  await ensureDuelSideExpanded(page, 'a');
  await openDetails(page, '#duel-a details.duel-tech');
  await page.locator('#duel-a details.duel-tech .simt', { has: page.getByRole('link', { name: '乌兹钢', exact: true }) }).locator('label input[type="checkbox"]').uncheck();
  await expect(page.locator('#duel-res table.duel-tab tbody tr').first().locator('td').first()).toHaveText('5');

  await openRoute(page, '/duel?a=1236.Lithuanians.4.f.&b=422.Teutons.4.f.&m=1', '#duel-res');
  await openDetails(page, '[data-t="duel-mech-rules"]');
  await expect(page.locator('[data-t="ignore-armor-note-a"]')).toContainText('中型冲车抵抗无视护甲');

  // Bonus damage reduction (Bengalis -25%, Sicilians -40%) & coexistence
  await openRoute(page, '/duel?a=1134.Bengalis.4.f.&b=207.Hindustanis.4.f.&m=r&bud=3000', '#duel-res');
  await openDetails(page, '[data-t="duel-mech-rules"]');
  await expect(page.locator('[data-t="bdr-note-a"]')).toContainText('-25%');
  await openRoute(page, '/duel?a=359.Dravidians.4.f.&b=283.Sicilians.4.f.&m=1', '#duel-res');
  await openDetails(page, '[data-t="duel-mech-rules"]');
  await expect(page.locator('#duel-res .duel-mech-notes [data-t="ignore-armor-note-a"]')).toBeVisible();
  await expect(page.locator('#duel-res .duel-mech-notes [data-t="bdr-note-b"]')).toBeVisible();
});

test('trample, ranged splash, pass-through, naval multi-proj & 0% accuracy', async ({ page }) => {
  await openRoute(page, '/duel?a=567.Slavs.4.f.&b=567.Italians.4.f.&m=n&na=30&nb=32', '#duel-res', {
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.locator('#duel-res h2.duel-win')).toContainText('A · 冠军剑士 获胜');
  await openDetails(page, '[data-t="duel-mech-rules"]');
  await expect(page.locator('[data-t="trample-note-a"]')).toContainText('来自皇家卫队');

  await openRoute(page, '/duel?a=36.Ethiopians.4.f&b=492.Britons.4.f&m=n&na=7&nb=30', '#duel-res');
  await openDetails(page, '[data-t="duel-mech-rules"]');
  await expect(page.locator('[data-t="splash-note-a"]')).toContainText('半径 0.95 格');
  await expect(page.locator('#duel-res h2.duel-win')).toContainText('A · 手推炮 获胜');

  await openRoute(page, '/duel?a=542.Romans.4.f&b=492.Britons.4.f&m=n&na=15&nb=30', '#duel-res');
  await openDetails(page, '[data-t="duel-mech-rules"]');
  await expect(page.locator('[data-t="pass-note-a"]')).toContainText('副伤按 50% 结算');

  await openRoute(page, '/duel?a=2628.Spanish.4.f.&b=532.Spanish.4.f.&m=n&na=10&nb=10', '#duel-res');
  await expect(page.locator('[data-t="pk-proj-stat-a"]')).toHaveText('每轮 ×3');
  await expect(page.locator('#duel-res h2.duel-win')).toContainText('A · 大帆船 获胜');

  await openRoute(page, '/duel?a=1103.Britons.2..&b=539.Britons.2..&m=n&na=5&nb=5', '#duel-res');
  await expect(page.locator('#duel-res [data-t="pk-assume-hit"]')).toContainText('按每击命中估算');

  // Unmodeled yellow card isolation (Rocket Cart vs Grenadier)
  await openRoute(page, '/duel?a=1907.Koreans.4.f&b=1911.Jurchens.4.f&m=n&na=10&nb=20', '#duel-res');
  await expect(page.locator('[data-t="pk-unmodeled-item"][data-side="a"] .pk-unm-pill')).toHaveCount(3);
});

test('weighted budget, friendly fire toggle & Konnik dismount summary', async ({ page }) => {
  // Weighted resource mode & fit-to-2D button
  await openRoute(page, '/duel?a=569.Franks.4.f.&b=359.Byzantines.4.f.&m=w&bud=6000', '[data-t="weighted-budget-bar"]', {
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.locator('[data-t="pk-trade-raw-ratio"]')).toBeVisible();

  // Friendly fire toggle (ff=0) & dirty param cleanup
  await openRoute(page, '/duel?a=588.Slavs.4.f&b=569.Franks.4.f&m=n&na=16&nb=16', '[data-t="duel-ff-toggle"]');
  await expect(page.locator('[data-t="duel-ff-summary"]')).toBeVisible();
  await page.locator('[data-t="duel-ff-opt-off"]').click();
  await expect(page).toHaveURL(/ff=0/);
  await expect(page.locator('[data-t="duel-ff-off-banner"]')).toBeVisible();
  await page.locator('[data-t="duel-ff-restore"]').click();
  await expect(page).not.toHaveURL(/ff=0/);

  await openRoute(page, '/duel?a=588.Slavs.4.f&b=569.Franks.4.f&m=n&na=16&nb=16&ff=abc', '#duel-res');
  expect(hashParams(page).get('ff')).toBeNull();

  // Konnik dismount summary & 1v1 dismount reversal
  await openRoute(page, '/duel?a=1227.Bulgarians.4.f&b=359.Franks.4.f&m=n&na=23&nb=35', '[data-t="battle-replay"]');
  const replay = page.locator('[data-t="battle-replay"]');
  await replay.locator('[data-t="replay-marker-end"]').click();
  await expect(replay.locator('[data-t="replay-live-dismount-a"]')).toBeVisible();
  await expect(page.locator('[data-t="duel-final-losses"] [data-t="contact-dismount-a"]')).toBeVisible();
  await expect(page.locator('[data-t="duel-damage-analysis"] table.duel-tab')).toHaveCount(0);
});

test('special mechanics: formation aura, melee shield, reflection, status dot & charge', async ({ page }) => {
  // Monaspa formation aura
  await openRoute(page, '/duel?a=1805.Georgians.4.f.&b=569.Franks.4.f.&m=r&bud=3000', '[data-t="pk-modeled-card"]', {
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.locator('[data-t="replay-legend-formation-aura"]')).toBeVisible();

  // Iron Pagoda melee shield
  await openRoute(page, '/duel?a=1910.Jurchens.4.f.&b=569.Franks.4.f.&m=r&bud=3000', '[data-t="pk-modeled-card"]');
  await expect(page.locator('[data-t="replay-legend-melee-shield"]')).toBeVisible();

  // Khitans melee reflection & bleed dot
  await openRoute(page, '/duel?a=1922.Khitans.4.f.&b=567.Japanese.4.f.&m=r&bud=3000', '[data-t="pk-modeled-card"]');
  await expect(page.locator('[data-t="replay-legend-on-hit-dot"]')).toBeVisible();

  // Mixed aura + shield coexistence
  const mixSpecial = buildMixedDuelHash(
    { civ: 'Georgians', age: '4', techs: [], rows: [{ uid: '1805', qty: '15' }] },
    { civ: 'Jurchens', age: '4', techs: [], rows: [{ uid: '1910', qty: '15' }] },
  );
  await openRoute(page, mixSpecial, '[data-testid="mixed-result"]');
  await expect(page.locator('[data-t="pk-modeled-card"]')).toBeVisible();
});

test('battle environment (elevation/formation), opening volley & responsive Axe check', async ({ page }) => {
  // Elevation & swap flips el=a -> el=b
  await openRoute(page, '/duel?a=474.Tatars.4.f&b=492.Britons.4.f&m=n&na=20&nb=20&el=a', '[data-t="duel-env-result-banner"]', {
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.locator('[data-t="replay-legend-elevation"]')).toBeVisible();
  await page.getByRole('button', { name: '互换 A、B 双方', exact: true }).click();
  expect(hashParams(page).get('el')).toBe('b');

  // Dirty env params silently cleaned
  await openRoute(page, '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=n&na=10&nb=10&el=foo&tf=open', '#duel-res');
  expect(hashParams(page).get('el')).toBeNull();
  expect(hashParams(page).get('tf')).toBeNull();

  // Staggered formation in 2D
  await openRoute(page, '/duel?a=492.Britons.4.f&b=588.Celts.4.f&m=n&na=20&nb=5&tf=s', '[data-t="replay-legend-staggered"]');

  // Opening volley marker & return fire (Britons vs Italians archers)
  await openRoute(page, '/duel?a=492.Britons.4.f.&b=492.Italians.4.f.&m=n&na=20&nb=20', '[data-t="battle-replay"]');
  const replay = page.locator('[data-t="battle-replay"]');
  await clickReplayMarker(replay, 'opening-start');
  await expect(replay.locator('[data-t="replay-phase"]')).toContainText(/远程先手齐射/);

  await expectResponsiveClean(page, { scope: '#duel', widths: [360, 1280], themes: ['light', 'dark'], label: 'duel-mechanics' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectAxeClean(page, { include: '#duel', tags: AXE_WCAG21, label: 'duel-mechanics axe' });
});

test('duel drawer SimPanel: dynamic preset state, isolated A/B status IDs, compact container & outer radiogroup intact', async ({ page }) => {
  await openRoute(page, '/duel?a=38.Franks.3.39-67-68-81-82&b=4.Britons.3.&m=1', '#duel-compare-edit-a', {
    viewport: { width: 1280, height: 900 },
  });
  await ensureDuelSideExpanded(page, 'a');
  await ensureDuelSideExpanded(page, 'b');
  const outerPresetsA = page.locator('#duel-a .duel-presets');
  await expect(outerPresetsA).toHaveAttribute('role', 'radiogroup');
  // Explicit techs list leaves outer radiogroup unchecked (existing DuelSelection behavior untouched)
  await expect(outerPresetsA.getByRole('radio', { name: '无科技', exact: true })).toHaveAttribute('aria-checked', 'false');
  await expect(outerPresetsA.getByRole('radio', { name: '当前时代满', exact: true })).toHaveAttribute('aria-checked', 'false');
  await expect(outerPresetsA.getByRole('radio', { name: '帝王满科技', exact: true })).toHaveAttribute('aria-checked', 'false');

  await openDetails(page, '#duel-a details.duel-tech');
  await openDetails(page, '#duel-b details.duel-tech');
  const groupA = page.locator('#duel-a .simp-presets');
  const groupB = page.locator('#duel-b .simp-presets');
  const statusA = groupA.locator('[data-t="simp-preset-status"]');
  const statusB = groupB.locator('[data-t="simp-preset-status"]');

  await expect(groupA).toHaveAttribute('aria-describedby', 'duel-a-preset-status');
  await expect(groupB).toHaveAttribute('aria-describedby', 'duel-b-preset-status');
  await expect(statusA).toHaveAttribute('role', 'status');
  await expect(statusB).toHaveAttribute('role', 'status');
  await expect(statusA).toContainText('A 方');
  await expect(statusB).toContainText('B 方');
  await expect(groupA.getByRole('button', { name: '帝王满科技', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await expect(groupA.getByRole('button', { name: '城堡预设', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(groupA.getByRole('button', { name: '清空', exact: true })).not.toHaveAttribute('aria-pressed');
  await expect(statusA).toContainText('城堡预设');

  // Uncheck Forging -> drawer custom label omits item count ('自选科技')
  await page.locator('#duel-a details.duel-tech .simt', { has: page.getByRole('link', { name: '锻造', exact: true }) }).locator('label input').uncheck();
  await expect(groupA.getByRole('button', { name: '城堡预设', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await expect(statusA).toContainText('自选科技');
  await expect(statusA).not.toContainText('项');

  // Check B side 4-button compact container at 901px, 390px, 360px
  for (const width of [901, 390, 360] as const) {
    await page.setViewportSize({ width, height: width === 901 ? 900 : 844 });
    const sizes = await page.evaluate(() =>
      ['#duel-a .simp-presets', '#duel-b .simp-presets'].flatMap((sel) =>
        [...document.querySelectorAll<HTMLButtonElement>(`${sel} button`)].map((b) => {
          const r = b.getBoundingClientRect();
          return { sel, text: b.textContent?.trim(), w: r.width, h: r.height };
        }),
      ),
    );
    for (const s of sizes) {
      expect(s.w, `${s.sel} ${s.text} @${width} width`).toBeGreaterThanOrEqual(43.5);
      expect(s.h, `${s.sel} ${s.text} @${width} height`).toBeGreaterThanOrEqual(43.5);
    }
    await expectNoHorizontalOverflow(page, `duel-drawer@${width}`);
    await expectAxeClean(page, { include: '#duel-a .simp-presets', tags: AXE_WCAG21, label: `duel-a presets axe @${width}` });
    await expectAxeClean(page, { include: '#duel-b .simp-presets', tags: AXE_WCAG21, label: `duel-b presets axe @${width}` });
  }
});

test('issue 2576: flattened card depth, single-column footer, 2D dedup vs fallback & button icon gaps', async ({ page }) => {
  const measureLayout = async () =>
    page.evaluate(() => {
      const root = document.querySelector<HTMLElement>('#duel-res, section.mix-result');
      if (!root) throw new Error('missing duel result root');
      const parseRgba = (s: string) => {
        const m = s.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
        return m ? [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])] : [0, 0, 0, 0];
      };
      const isTransparent = (s: string) => parseRgba(s)[3]! < 0.05;
      const sameColor = (a: string, b: string) => {
        const ca = parseRgba(a), cb = parseRgba(b);
        return Math.abs(ca[0]! - cb[0]!) <= 1 && Math.abs(ca[1]! - cb[1]!) <= 1 && Math.abs(ca[2]! - cb[2]!) <= 1 && Math.abs(ca[3]! - cb[3]!) <= 0.05;
      };
      const hasFourSideBorder = (cs: CSSStyleDeclaration) =>
        [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth].every((w) => parseFloat(w) >= 0.75) &&
        [cs.borderTopColor, cs.borderRightColor, cs.borderBottomColor, cs.borderLeftColor].every((c) => !isTransparent(c)) &&
        [cs.borderTopStyle, cs.borderRightStyle, cs.borderBottomStyle, cs.borderLeftStyle].every((st) => st !== 'none' && st !== 'hidden');
      const isBox = (el: HTMLElement, parentBg: string) => {
        const tag = el.tagName.toLowerCase();
        if (['svg', 'path', 'canvas', 'img', 'input', 'i'].includes(tag)) return false;
        if (el.classList.contains('br-bar-fill') || el.classList.contains('duel-final-track') || el.classList.contains('br-bar') || el.classList.contains('duel-winner')) return false;
        const r = el.getBoundingClientRect();
        if (r.width < 12 || r.height < 12) return false;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') return false;
        const hasBg = !isTransparent(cs.backgroundColor) && !sameColor(cs.backgroundColor, parentBg);
        const hasShadow = cs.boxShadow !== 'none' && !cs.boxShadow.includes('inset');
        return hasBg || hasFourSideBorder(cs) || hasShadow;
      };
      const effectiveBg = (el: HTMLElement, fallback: string) => {
        const bg = getComputedStyle(el).backgroundColor;
        return isTransparent(bg) ? fallback : bg;
      };
      let maxAll = 0, maxAnalysis = 0, maxContext = 0;
      let deepestAll = '', deepestStatic = '';
      const walk = (el: HTMLElement, depth: number, parentBg: string, zone: 'all' | 'analysis' | 'context') => {
        if (el.hidden) return;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') return;
        const nextZone = el.classList.contains('duel-result-analysis') ? 'analysis' : el.classList.contains('duel-result-context') ? 'context' : zone;
        const counted = el === root ? true : isBox(el, parentBg);
        const d = el === root ? 1 : depth + (counted ? 1 : 0);
        const nextBg = counted ? effectiveBg(el, parentBg) : parentBg;
        if (d > maxAll) { maxAll = d; deepestAll = `${el.tagName}.${el.className}`; }
        if (nextZone === 'analysis' && d > maxAnalysis) { maxAnalysis = d; deepestStatic = `analysis:${el.tagName}.${el.className}`; }
        if (nextZone === 'context' && d > maxContext) { maxContext = d; deepestStatic = `context:${el.tagName}.${el.className}`; }
        for (const ch of el.children) if (ch instanceof HTMLElement) walk(ch, d, nextBg, nextZone);
      };
      walk(root, 0, getComputedStyle(document.body).backgroundColor, 'all');
      const analysisEl = root.querySelector<HTMLElement>('.duel-result-analysis');
      const contextEl = root.querySelector<HTMLElement>('.duel-result-context');
      const lowerGap = analysisEl && contextEl ? contextEl.getBoundingClientRect().top - analysisEl.getBoundingClientRect().bottom : 0;
      const rootW = root.getBoundingClientRect().width;
      const analysisW = analysisEl?.getBoundingClientRect().width ?? rootW;
      const contextW = contextEl?.getBoundingClientRect().width ?? rootW;
      return { maxAll, maxAnalysis, maxContext, deepestAll, deepestStatic, lowerGap, rootW, analysisW, contextW };
    });

  const mixedUrl = buildMixedDuelHash(
    { civ: 'Franks', age: '4', techs: ['39', '67', '81', '68', '82', '75', '80'], rows: [{ uid: '569', qty: '10' }, { uid: '531', qty: '1' }] },
    { civ: 'Japanese', age: '4', techs: ['602', '215', '67', '74', '68', '76', '75', '77'], rows: [{ uid: '359', qty: '10' }] },
  );
  const routes = [
    { name: '1v1', url: '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=1', wait: '[data-t="duel-damage-analysis"]' },
    { name: 'bud3000', url: '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=r&bud=3000', wait: '[data-t="duel-final-losses"]' },
    { name: '10v10', url: '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=n&na=10&nb=10', wait: '[data-t="duel-final-losses"]' },
    { name: 'mixed', url: mixedUrl, wait: '[data-testid="mixed-result"]' },
    { name: 'cap121', url: '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=n&na=121&nb=10', wait: '[data-t="cap-compare"]' },
  ];

  for (const r of routes) {
    for (const [width, height, theme] of [
      [1440, 900, 'light'],
      [1280, 900, 'dark'],
      [390, 844, 'light'],
      [360, 800, 'dark'],
    ] as const) {
      await openRoute(page, r.url, r.wait, { viewport: { width, height }, theme });
      const m = await measureLayout();
      expect(m.maxAll, `${r.name}@${width} ${theme} maxAll=${m.deepestAll}`).toBeLessThanOrEqual(3);
      expect(m.maxAnalysis, `${r.name}@${width} ${theme} analysis=${m.deepestStatic}`).toBeLessThanOrEqual(2);
      expect(m.maxContext, `${r.name}@${width} ${theme} context=${m.deepestStatic}`).toBeLessThanOrEqual(2);
      if (width >= 1280) {
        expect(m.lowerGap, `${r.name}@${width} context below analysis`).toBeGreaterThanOrEqual(-1);
        expect(m.analysisW, `${r.name}@${width} full width analysis`).toBeGreaterThan(m.rootW * 0.85);
        expect(m.contextW, `${r.name}@${width} full width context`).toBeGreaterThan(m.rootW * 0.85);
      }
      await expectNoHorizontalOverflow(page, `${r.name}@${width} ${theme}`);
    }
  }

  // Opposite dedup assertions: 2D group removes duplicate table/KPIs and moves BudgetSummary to DuelFinalLosses
  await openRoute(page, '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=r&bud=3000', '[data-t="duel-final-losses"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="duel-damage-analysis"] table.duel-tab')).toHaveCount(0);
  await expect(page.locator('[data-t="duel-contact-boundary"] .contact-kpi')).toHaveCount(0);
  await expect(page.locator('[data-t="duel-final-losses"] [data-t="pk-budget-summary"]')).toHaveCount(1);
  // 3 analysis links have >= 6px icon-text gap and >= 44px height
  const singleBtns = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLButtonElement>('[data-t="duel-analysis-links"] .br-link-btn')].map((b) => ({
      gap: parseFloat(getComputedStyle(b).columnGap) || parseFloat(getComputedStyle(b).gap) || 0,
      h: b.getBoundingClientRect().height,
    })),
  );
  expect(singleBtns).toHaveLength(3);
  for (const b of singleBtns) {
    expect(b.gap).toBeGreaterThanOrEqual(6);
    expect(b.h).toBeGreaterThanOrEqual(44);
  }

  // Analytic fallback keeps both-side counts table and has no DuelFinalLosses
  await openRoute(page, '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=n&na=121&nb=10', '[data-t="cap-compare"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="duel-damage-analysis"] table.duel-tab')).toHaveCount(1);
  await expect(page.locator('[data-t="duel-damage-analysis"] table.duel-tab')).toContainText('A 121');
  await expect(page.locator('[data-t="duel-final-losses"]')).toHaveCount(0);

  // Mixed duel preserves 2D deploy blocks and action buttons have >= 6px icon-text gap and >= 44px height
  await openRoute(page, mixedUrl, '[data-testid="mixed-result"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="mix-deploy-a"]')).toBeVisible();
  await expect(page.locator('[data-t="mix-deploy-b"]')).toBeVisible();
  const mixBtns = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLButtonElement>('#duel.pane .mix-result-actions button')].map((b) => ({
      gap: parseFloat(getComputedStyle(b).columnGap) || parseFloat(getComputedStyle(b).gap) || 0,
      h: b.getBoundingClientRect().height,
    })),
  );
  expect(mixBtns).toHaveLength(2);
  for (const b of mixBtns) {
    expect(b.gap).toBeGreaterThanOrEqual(6);
    expect(b.h).toBeGreaterThanOrEqual(44);
  }

  // issue 2619: footer audit handoff links in mixed duel (native buttons, zero select, fixed B label & A icon/qty)
  const handoff = page.locator('[data-t="duel-audit-handoff"]');
  await expect(handoff).toBeVisible();
  await expect(handoff.locator('select')).toHaveCount(0);
  await expect(handoff.locator('[data-t="duel-audit-pick-a-0"] img')).toHaveCount(1);
  await expect(handoff.locator('[data-t="duel-audit-pick-a-0"]')).toContainText('× 10');
  await expect(handoff.locator('[data-t="duel-audit-fixed-b"]')).toContainText('日本长戟兵');
  await expect(handoff.locator('[data-t="duel-audit-fixed-b"]')).toContainText('× 10');
  await expect(handoff.locator('[data-t="duel-audit-fixed-b"] img')).toHaveCount(1);
  await expect(handoff.locator('[data-t="duel-audit-a"]')).toHaveAttribute('href', /tab=audit/);
  await handoff.locator('[data-t="duel-audit-a"]').click();
  await expect(page.locator('#sim-tech-audit')).toBeVisible();
  await expect(page.locator('[data-t="sta-opp-error"]')).toHaveCount(0);
});
