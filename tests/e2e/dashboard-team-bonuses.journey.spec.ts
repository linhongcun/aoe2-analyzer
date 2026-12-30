/**
 * Team bonuses board layout, separated feedback/coverage, empty-state focus,
 * async bonusUsage 3-state handling, and responsive dual-theme Axe checks (issue 2692).
 */
import {
  applyTheme,
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  expectUnobscured44Targets,
  hashParams,
  nextFrames,
  test,
  type Page,
} from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const VIEWPORTS = [
  { width: 1440, height: 980, maxSummaryTop: 810 },
  { width: 1280, height: 900, maxSummaryTop: 810 },
  { width: 390, height: 844, maxSummaryTop: 1133 },
  { width: 360, height: 800, maxSummaryTop: 1196 },
] as const;

async function readSummaryText(page: Page): Promise<string> {
  return ((await page.locator('.combat-team-summary').textContent()) ?? '').replace(/\s+/g, ' ').trim();
}

async function expectFocusClearOfTopbar(page: Page, expectedBtnName: RegExp): Promise<void> {
  const btn = page.getByRole('group', { name: '适用场景' }).getByRole('button', { name: expectedBtnName });
  await expect(btn).toBeFocused();
  await nextFrames(page, 2);
  const check = await btn.evaluate((el) => {
    const topbar = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
    const scopeRect = el.closest('.team-scope-slot')?.getBoundingClientRect() ?? el.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const hit = document.elementFromPoint(cx, cy);
    return {
      topbar,
      scopeTop: Math.round(scopeRect.top * 100) / 100,
      btnTop: Math.round(r.top * 100) / 100,
      hitInside: Boolean(hit && (hit === el || el.contains(hit))),
    };
  });
  expect(check.scopeTop, `scope top >= topbar (${check.topbar}) + 18`).toBeGreaterThanOrEqual(check.topbar + 18);
  expect(check.hitInside, 'elementFromPoint at focused button center must hit button').toBe(true);
}

test('5-state replay separates filter feedback from global 56-civ coverage and lowers feedback offset', async ({ page }) => {
  const metrics: Record<string, { summaryTop: number; firstCardTop: number; gapPx: number }> = {};

  for (const vp of VIEWPORTS) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto('./#/dashboards/team-bonuses');
    await expect(page.getByTestId('combat-team-bonuses')).toBeVisible();
    await expect(page.locator('.team-coverage-stats')).toBeVisible();
    await nextFrames(page, 2);

    const geom = await page.evaluate(() => {
      const summary = document.querySelector('.combat-team-summary')!.getBoundingClientRect();
      const firstCard = document.querySelector('.combat-team-card')!.getBoundingClientRect();
      const effect = document.querySelector('.combat-team-card .combat-team-text')!.getBoundingClientRect();
      const coverage = document.querySelector('.team-coverage')!;
      const scope = document.querySelector('[data-dash-rank-scope]')!;
      const footer = document.querySelector('.tool-foot')!;
      return {
        summaryTop: Math.round((summary.top + window.scrollY) * 100) / 100,
        firstCardTop: Math.round((firstCard.top + window.scrollY) * 100) / 100,
        gapPx: Math.round((firstCard.top - summary.bottom) * 100) / 100,
        summaryToEffectEnd: Math.round((effect.bottom - summary.top) * 100) / 100,
        coverageOutsideScope: !scope.contains(coverage),
        coverageBeforeFooter: Boolean(coverage.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING),
        hasTable: Boolean(document.querySelector('#dash-combat-team-bonuses table')),
      };
    });

    metrics[`${vp.width}x${vp.height}`] = {
      summaryTop: geom.summaryTop,
      firstCardTop: geom.firstCardTop,
      gapPx: geom.gapPx,
    };
    expect(geom.summaryTop, `${vp.width} summaryTop <= ${vp.maxSummaryTop}`).toBeLessThanOrEqual(vp.maxSummaryTop);
    expect(geom.gapPx, `${vp.width} summary-to-card gap`).toBe(8);
    expect(geom.coverageOutsideScope).toBe(true);
    expect(geom.coverageBeforeFooter).toBe(true);
    expect(geom.hasTable).toBe(false);
    if (vp.width <= 390) {
      expect(geom.summaryToEffectEnd, `${vp.width} single-scan height`).toBeLessThanOrEqual(vp.height * 0.5);
    }
  }
  console.log('TEAM_BONUSES_GEOMETRY=' + JSON.stringify(metrics));

  // Verify copy, heading hierarchy, and trade anchor link at 1280x900
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/dashboards/team-bonuses');
  const section = page.locator('#dash-combat-team-bonuses');
  await expect(section).not.toContainText('TEAM BONUS');
  await expect(section).not.toContainText('全 56 国团队加成');
  await expect(section.locator('h2#combat-team-title')).toHaveAttribute('tabindex', '-1');
  await expect(section.locator('h2#combat-team-title')).toHaveText('团队加成筛选与商路规则');
  await expect(section.locator('.team-trade-facts')).toContainText('西班牙与孟加拉仅在团战商路生效。');
  await expect(section.locator('.team-trade-facts')).toContainText('波希米亚市场效率在单挑和团战均生效。');
  await expect(section.locator('.team-trade-link')).toHaveAttribute('href', /#\/dashboards\/gold-and-cost#dash-econ-trade$/);

  const summary = page.locator('.combat-team-summary');
  await expect(summary).toHaveAttribute('role', 'status');
  await expect(summary).toHaveAttribute('aria-atomic', 'true');
  expect(await readSummaryText(page)).toBe('命中 56 条 已显示 12 条');
  await expect(page.locator('.combat-team-card')).toHaveCount(12);

  const coverage = page.locator('.team-coverage');
  await expect(coverage.locator('h3')).toContainText('全部 56 个文明（不随筛选变化）');
  await expect(coverage.locator('.team-coverage-item.is-all')).toContainText('工具已计入');
  await expect(coverage.locator('.team-coverage-item.is-all dd')).toHaveText('27');
  await expect(coverage.locator('.team-coverage-item.is-part dd')).toHaveText('10');
  await expect(coverage.locator('.team-coverage-item.is-none dd')).toHaveText('19');
  await expect(coverage).toContainText('计入状态仅说明站内工具建模覆盖度，不代表实战强弱。');

  // State 2: team-trade (3 / 3)
  await page.getByRole('button', { name: /团战商路 3/ }).click();
  expect(await readSummaryText(page)).toBe('命中 3 条 已显示 3 条');
  await expect(page.locator('.combat-team-card')).toHaveCount(3);
  await expect(page.locator('[data-team-civ="Bohemians"]')).toContainText('部分计入');
  await expect(page.locator('[data-team-civ="Bohemians"]')).toContainText('含单挑市场');
  await expect(page.locator('[data-team-civ="Bengalis"]')).toContainText('仅文本');
  await expect(page.locator('[data-team-civ="Bengalis"]')).toContainText('纯团战商路');
  await expect(page.locator('[data-team-civ="Spanish"]')).toContainText('仅文本');
  await expect(page.locator('[data-team-civ="Spanish"]')).toContainText('纯团战商路');
  await expect(coverage.locator('.team-coverage-item.is-all dd')).toHaveText('27');

  // State 3: Spanish (1 / 1)
  const searchInput = page.locator('.combat-searchbox input');
  await searchInput.fill('西班牙');
  await searchInput.press('Enter');
  expect(await readSummaryText(page)).toBe('命中 1 条 已显示 1 条');
  await expect(page.locator('.combat-team-card')).toHaveCount(1);
  await expect(coverage.locator('.team-coverage-item.is-part dd')).toHaveText('10');

  // State 4: + water (0 / 0)
  await page.locator('.combat-check-chip').filter({ hasText: '只看水图' }).locator('input').check();
  expect(await readSummaryText(page)).toBe('命中 0 条 已显示 0 条');
  await expect(page.locator('.combat-team-card')).toHaveCount(0);
  await expect(page.locator('.dash-expand-btn')).toHaveCount(0);
  const conds = await page.locator('.team-empty-conditions li').allTextContents();
  expect(conds).toEqual(['适用场景：团战商路', '关键词：西班牙', '只看水图']);
  await expect(coverage.locator('.team-coverage-item.is-none dd')).toHaveText('19');

  // State 5: Clear -> 56 / 12 & focus restored cleanly above topbar
  await page.locator('.team-clear-btn').click();
  expect(await readSummaryText(page)).toBe('命中 56 条 已显示 12 条');
  await expect(page.locator('.combat-team-card')).toHaveCount(12);
  await expectFocusClearOfTopbar(page, /全部场景 56/);
});

test('empty states (0-kw, 5-param, 80-char), keyboard clear after expand, IME/debounce, and invalid URL', async ({ page }) => {
  // 0-keyword empty intersections
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./#/dashboards/team-bonuses?scope=team-trade&water=1');
  expect(await readSummaryText(page)).toBe('命中 0 条 已显示 0 条');
  expect(await page.locator('.team-empty-conditions li').allTextContents()).toEqual(['适用场景：团战商路', '只看水图']);

  await page.goto('./#/dashboards/team-bonuses?use=trade&limited=1');
  expect(await page.locator('.team-empty-conditions li').allTextContents()).toEqual(['用途：商路与市场', '只看有时代限制']);

  // All 5 params + 80-char boundary at 360px
  await page.setViewportSize({ width: 360, height: 800 });
  const longQuery = '西'.repeat(80);
  await page.goto(`./#/dashboards/team-bonuses?scope=team-trade&use=trade&q=${encodeURIComponent(longQuery)}&water=1&limited=1`);
  expect(await page.locator('.team-empty-conditions li').allTextContents()).toEqual([
    '适用场景：团战商路',
    '用途：商路与市场',
    `关键词：${longQuery}`,
    '只看水图',
    '只看有时代限制',
  ]);
  await expectNoHorizontalOverflow(page, '80-char empty @360');

  // Expand 56 -> filter to empty -> keyboard Enter Clear restores collapsed 56/12 & focus clear of topbar
  await page.goto('./#/dashboards/team-bonuses');
  await page.locator('.dash-expand-btn').click();
  await expect(page.locator('.combat-team-card')).toHaveCount(56);
  await page.locator('.combat-check-chip').filter({ hasText: '只看水图' }).locator('input').check();
  await page.locator('.combat-check-chip').filter({ hasText: '只看有时代限制' }).locator('input').check();
  await expect(page.locator('.team-clear-btn')).toBeVisible();
  await page.locator('.team-clear-btn').focus();
  await page.keyboard.press('Enter');
  expect(await readSummaryText(page)).toBe('命中 56 条 已显示 12 条');
  await expect(page.locator('.combat-team-card')).toHaveCount(12);
  await expectFocusClearOfTopbar(page, /全部场景 56/);

  // IME composition cancels debounce and ignores Enter; compositionend commits after 350ms; blur trims immediately
  await page.setViewportSize({ width: 1280, height: 900 });
  const input = page.locator('.combat-searchbox input');
  await input.click();
  await input.dispatchEvent('compositionstart');
  await input.fill('西班牙');
  await input.press('Enter');
  await page.waitForTimeout(450);
  expect(hashParams(page).get('q')).toBeNull();
  await input.dispatchEvent('compositionend');
  await expect.poll(() => hashParams(page).get('q')).toBe('西班牙');
  await input.fill('  波斯  ');
  await input.blur();
  await expect.poll(() => hashParams(page).get('q')).toBe('波斯');

  // Invalid URL shows shell banner and does not leak ignored condition into empty state
  await page.goto('./#/dashboards/team-bonuses?scope=invalid&use=bogus&water=1&limited=1');
  await expect(page.locator('#dashboard > .dash-fallback-banner')).toBeVisible();
  expect(await page.locator('.team-empty-conditions li').allTextContents()).toEqual(['只看水图', '只看有时代限制']);
});

test('Bohemians evidence POP return, keyboard expand to 13th card, and sticky/bottom collapse focus', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/dashboards/team-bonuses?scope=team-trade');
  const evidenceLink = page.locator('[data-dash-return-key="team:Bohemians:bonus"]');
  await evidenceLink.click();
  await expect(page).toHaveURL(/#\/civ\/Bohemians\/bonus\/team$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/dashboards\/team-bonuses\?scope=team-trade$/);
  expect(await readSummaryText(page)).toBe('命中 3 条 已显示 3 条');
  await expect(page.locator('[data-dash-return-key="team:Bohemians:bonus"]')).toBeFocused();
  await page.waitForTimeout(250);
  await expect(page.locator('[data-dash-return-key="team:Bohemians:bonus"]')).toBeFocused();

  const civLink = page.locator('[data-dash-return-key="team:Bohemians:civ"]');
  await civLink.click();
  await expect(page).toHaveURL(/#\/civ\/Bohemians$/);
  await page.goBack();
  await expect(page.locator('[data-dash-return-key="team:Bohemians:civ"]')).toBeFocused();

  // Keyboard expand focuses 13th article; sticky & bottom collapse both return focus to #combat-team-title
  await page.goto('./#/dashboards/team-bonuses');
  const expandBtn = page.locator('.dash-expand-btn');
  await expandBtn.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.combat-team-card')).toHaveCount(56);
  expect(await readSummaryText(page)).toBe('命中 56 条 已显示 56 条');
  const uniqueCivs = await page.locator('.combat-team-card').evaluateAll((els) => new Set(els.map((el) => el.getAttribute('data-team-civ'))).size);
  expect(uniqueCivs).toBe(56);
  await expect(page.locator('.combat-team-card').nth(12)).toBeFocused();

  // Sticky rank bar sits before summary and collapses focus to #combat-team-title
  const orderOk = await page.evaluate(() => {
    const bar = document.querySelector('[data-dash-rank-bar]')!;
    const sum = document.querySelector('.combat-team-summary')!;
    return Boolean(bar.compareDocumentPosition(sum) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  expect(orderOk).toBe(true);
  await page.locator('.dash-rank-close').click();
  await expect(page.locator('.combat-team-card')).toHaveCount(12);
  await expect(page.locator('#combat-team-title')).toBeFocused();

  // Bottom collapse also returns focus to #combat-team-title
  await page.locator('.dash-expand-btn').click();
  await expect(page.locator('.combat-team-card')).toHaveCount(56);
  await page.locator('.dash-expand-btn').click();
  await expect(page.locator('.combat-team-card')).toHaveCount(12);
  await expect(page.locator('#combat-team-title')).toBeFocused();
});

test.describe('bonusUsage chunk loading/unavailable/retry/ready isolation', () => {
  test.use({ allowConsoleErrors: true });

  test('strictly separates loading, unavailable, and ready states and restores retry focus without stealing', async ({ page }) => {
    for (const scenario of [
      { route: '/dashboards/team-bonuses', expectedFocus: /全部场景 56/ },
      { route: '/dashboards/team-bonuses?scope=team-trade&q=%E8%A5%BF%E7%8F%AD%E7%89%99', expectedFocus: /团战商路 3/ },
    ] as const) {
      let release: (() => void) | null = null;
      let shouldAbort = true;
      const ctx = await page.context().browser()!.newContext({ viewport: { width: 390, height: 844 } });
      const p = await ctx.newPage();
      const pageErrors: string[] = [];
      p.on('pageerror', (e) => pageErrors.push(e.message));
      await p.route(/\/assets\/bonusUsage-[^/]+\.js$/, async (route) => {
        await new Promise<void>((res) => {
          release = res;
        });
        if (shouldAbort) await route.abort();
        else await route.continue();
      });

      await p.goto(`./#${scenario.route}`);
      await expect.poll(() => Boolean(release)).toBe(true);
      await expect(p.locator('.combat-level-pill.level-pending').first()).toContainText('计入状态加载中');
      const loadCov = (await p.locator('.team-coverage').textContent()) ?? '';
      expect(loadCov).toContain('正在加载全部 56 个文明的计入状态…');
      expect(loadCov).not.toMatch(/27|10|19|仅文本/);

      // Abort -> unavailable
      shouldAbort = true;
      release!();
      release = null;
      await expect(p.locator('.team-fallback-banner[role="status"]')).toContainText('计入状态暂不可用，仍可筛选团队加成。');
      await expect(p.locator('.combat-level-pill.level-pending').first()).toContainText('计入状态暂不可用');
      const errCov = (await p.locator('.team-coverage').textContent()) ?? '';
      expect(errCov).toContain('全部 56 个文明的计入状态暂不可用');
      expect(errCov).not.toMatch(/27|10|19|仅文本/);

      // Retry -> loading keeps focus on current selected scope button
      shouldAbort = false;
      await p.getByRole('button', { name: '重试计入状态' }).click();
      await expect.poll(() => Boolean(release)).toBe(true);
      await expectFocusClearOfTopbar(p, scenario.expectedFocus);

      // Release -> ready restores 27/10/19 and does not steal focus
      release!();
      release = null;
      await expect(p.locator('.team-coverage-item.is-all dd')).toHaveText('27');
      await expect(p.locator('.team-coverage-item.is-part dd')).toHaveText('10');
      await expect(p.locator('.team-coverage-item.is-none dd')).toHaveText('19');
      await expect(p.locator('.team-fallback-banner')).toHaveCount(0);
      await expect(p.getByRole('group', { name: '适用场景' }).getByRole('button', { name: scenario.expectedFocus })).toBeFocused();
      expect(pageErrors).toEqual([]);
      await ctx.close();
    }
  });
});

test('cold-open style isolation across breakpoints/mechanisms and 4-width dual-theme Axe & 44px touch targets', async ({ page }) => {
  // Cold-open must not load combat-view CSS rules
  const cssReqs: string[] = [];
  page.on('request', (req) => {
    if (req.resourceType() === 'stylesheet' || req.url().endsWith('.css')) cssReqs.push(req.url());
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/dashboards/team-bonuses');
  await expect(page.getByTestId('combat-team-bonuses')).toBeVisible();
  expect(cssReqs.filter((u) => /combat-view/i.test(u))).toEqual([]);
  const hasCombatViewRule = await page.evaluate(() => {
    for (const sheet of Array.from(document.styleSheets)) {
      try {
        for (const rule of Array.from(sheet.cssRules)) {
          if (rule.cssText.includes('.combat-breakpoint-card')) return true;
        }
      } catch {
        // cross-origin stylesheets ignored
      }
    }
    return false;
  });
  expect(hasCombatViewRule).toBe(false);

  const snapStyles = async () =>
    page.evaluate(() => {
      const pick = (sel: string) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const cs = getComputedStyle(el);
        return { bg: cs.backgroundColor, color: cs.color, fs: cs.fontSize, pad: cs.padding, rad: cs.borderRadius };
      };
      return {
        callout: pick('.team-trade-callout'),
        link: pick('.team-trade-link'),
        panel: pick('.combat-filter-panel.team'),
        summary: pick('.combat-team-summary'),
        grid: (() => {
          const el = document.querySelector('.combat-team-grid');
          if (!el) return null;
          const cs = getComputedStyle(el);
          return { marginTop: cs.marginTop, gap: cs.gap, cols: cs.gridTemplateColumns };
        })(),
        card: pick('.combat-team-card'),
        text: (() => {
          const el = document.querySelector('.combat-team-text');
          if (!el) return null;
          const cs = getComputedStyle(el);
          return { minHeight: cs.minHeight, fs: cs.fontSize, color: cs.color };
        })(),
        coverage: pick('.team-coverage'),
      };
    });
  const before = await snapStyles();
  for (const other of ['/dashboards/breakpoints', '/dashboards/mechanisms'] as const) {
    await page.goto(`./#${other}`);
    await expect(page.locator('#dashboard')).toBeVisible();
    await page.goto('./#/dashboards/team-bonuses');
    await expect(page.getByTestId('combat-team-bonuses')).toBeVisible();
    expect(await snapStyles(), `styles unchanged after ${other}`).toEqual(before);
  }

  // 4 widths x 2 themes: overflow, wrapped nums, 44px checkbox & controls, Axe WCAG 2.1 AA
  for (const vp of VIEWPORTS) {
    for (const theme of ['light', 'dark'] as const) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('./#/dashboards/team-bonuses');
      await applyTheme(page, theme);
      await expect(page.locator('.team-coverage-stats')).toBeVisible();
      await page.evaluate(() => Promise.all(document.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {}))));
      await nextFrames(page, 2);
      await expectNoHorizontalOverflow(page, `${theme}@${vp.width}`);
      await expectNoWrappedNums(page, '#dash-combat-team-bonuses', `${theme}@${vp.width}`);

      // Checkbox label AND native input must both be >= 44x44
      const boxSizes = await page.locator('.combat-check-chip').evaluateAll((labels) =>
        labels.map((label) => {
          const lr = label.getBoundingClientRect();
          const ir = label.querySelector('input')!.getBoundingClientRect();
          return { lw: lr.width, lh: lr.height, iw: ir.width, ih: ir.height };
        }),
      );
      for (const s of boxSizes) {
        expect(Math.min(s.lw, s.lh, s.iw, s.ih), `checkbox 44px ${theme}@${vp.width}`).toBeGreaterThanOrEqual(44);
      }
      if (vp.width === 360 || vp.width === 1280) {
        await expectUnobscured44Targets(
          page.locator('#dash-combat-team-bonuses .dash-segmented button, #dash-combat-team-bonuses .team-trade-link, #dash-combat-team-bonuses .combat-action, #dash-combat-team-bonuses .dash-expand-btn'),
          `all-targets ${theme}@${vp.width}`,
        );
      }
      await expectAxeClean(page, { include: '#dash-combat-team-bonuses', tags: AXE_TAGS, label: `default ${theme}@${vp.width}` });
    }
  }

  // Empty state Axe check on 360 dark & 1440 light
  for (const [vp, theme] of [
    [{ width: 360, height: 800 }, 'dark'],
    [{ width: 1440, height: 980 }, 'light'],
  ] as const) {
    await page.setViewportSize(vp);
    await page.goto('./#/dashboards/team-bonuses?scope=team-trade&q=%E8%A5%BF%E7%8F%AD%E7%89%99&water=1');
    await applyTheme(page, theme);
    await expect(page.locator('.team-clear-btn')).toBeVisible();
    await page.evaluate(() => Promise.all(document.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {}))));
    await expectNoHorizontalOverflow(page, `empty ${theme}@${vp.width}`);
    await expectNoWrappedNums(page, '#dash-combat-team-bonuses', `empty ${theme}@${vp.width}`);
    await expectAxeClean(page, { include: '#dash-combat-team-bonuses', tags: AXE_TAGS, label: `empty ${theme}@${vp.width}` });
  }
});
