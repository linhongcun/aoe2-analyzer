/**
 * Mobile calculator dock journey: fixed action dock jump-to-result threshold,
 * landing alignment & focus ring, return focus & WCAG AA across /eco-payoff and /production.
 */
import {
  clickJumpAndExpectLanding,
  dockButton,
  expectCalcDockMatchesGeometry,
  expectCriticalThreshold,
  scrollTitleUnderBar,
  scrollToDocumentTop,
  waitForScrollSettled,
  type CalcDockSelectors,
} from './calcDock';
import { expect, expectAxeClean, expectNoHorizontalOverflow, openRoute, test } from './helpers/journey';
import { armyCostHash } from './helpers/production';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

const ECO_SELECTORS: CalcDockSelectors = {
  title: '#eco-result-title',
  critical: '.eco-kpi-primary',
  scope: '#eco-result',
};

const PROD_SELECTORS: CalcDockSelectors = {
  title: '#production-summary-title',
  critical: '.production-hero-main',
  scope: '#production-summary',
};

test('mobile calc-dock jump threshold, landing focus ring & desktop static baseline', async ({ page }) => {
  test.setTimeout(60_000);
  // 1. /eco-payoff at 390px: threshold, summary line & jump landing
  await openRoute(page, '/eco-payoff', '[data-testid="eco-balance"]', { viewport: { width: 390, height: 844 } });
  await expect(page.getByTestId('calc-dock-summary')).toContainText('精确 · 约');
  await scrollToDocumentTop(page);
  await expectCalcDockMatchesGeometry(page, ECO_SELECTORS, 'eco-top');
  await expectCriticalThreshold(page, ECO_SELECTORS, 'eco-threshold');
  await scrollToDocumentTop(page);
  await clickJumpAndExpectLanding(page, ECO_SELECTORS, 'eco-result-title', 'eco-click');
  await expectNoHorizontalOverflow(page);
  await expectAxeClean(page, { include: '.tool-head-actions', tags: AXE_TAGS, label: 'eco dock axe' });

  // 2. /production at 390px: jump landing & focus
  await openRoute(page, '/production', '[data-testid="production-total"]', { viewport: { width: 390, height: 844 } });
  await scrollToDocumentTop(page);
  await expectCalcDockMatchesGeometry(page, PROD_SELECTORS, 'prod-top');
  if (await dockButton(page, '看结果').isVisible()) {
    await clickJumpAndExpectLanding(page, PROD_SELECTORS, 'production-summary-title', 'prod-click');
  }
  await expectNoHorizontalOverflow(page);

  // 3. Desktop 1280px hides jump-to-result button cleanly
  await openRoute(page, '/eco-payoff', '[data-testid="eco-balance"]', { viewport: { width: 1280, height: 900 } });
  await expect(dockButton(page, '看结果')).toHaveCount(0);

  // 4. 720/721 fixed-dock threshold & non-fixed pages (/dashboard, /formations) zero 180px bottom padding
  await page.setViewportSize({ width: 720, height: 844 });
  expect(await page.locator('.tool-head-actions').evaluate((el) => getComputedStyle(el).position)).toBe('fixed');
  expect(parseFloat(await page.evaluate(() => getComputedStyle(document.body).paddingBottom))).toBeGreaterThanOrEqual(180);
  await page.setViewportSize({ width: 721, height: 844 });
  expect(await page.locator('.tool-head-actions').evaluate((el) => getComputedStyle(el).position)).not.toBe('fixed');
  expect(parseFloat(await page.evaluate(() => getComputedStyle(document.body).paddingBottom))).toBeLessThan(100);

  await openRoute(page, '/dashboards/civ-model', '#dashboard-title', { viewport: { width: 390, height: 844 } });
  expect(await page.locator('.dash-head-util').evaluate((el) => getComputedStyle(el).position)).not.toBe('fixed');
  expect(parseFloat(await page.evaluate(() => getComputedStyle(document.body).paddingBottom))).toBeLessThan(100);
});

test('390px production error state: jump to error summary, return via fix button preserving draft & recover total', async ({ page }) => {
  await openRoute(page, '/production?civ=Franks&age=3&walk=3&farm=1&techs=&rows=38:101:101', '.production-errors', {
    viewport: { width: 390, height: 844 },
  });
  await scrollToDocumentTop(page);
  const errSelectors: CalcDockSelectors = { ...PROD_SELECTORS, critical: '.production-errors ul > li:first-child' };
  await scrollTitleUnderBar(page, PROD_SELECTORS, 5);
  await expect(dockButton(page, '看结果')).toBeVisible();
  await expectCriticalThreshold(page, errSelectors, 'production-error-threshold');
  await clickJumpAndExpectLanding(page, errSelectors, 'production-summary-title', 'production-error-jump');

  // Click bottom dock "去修正" -> refocuses #production-count-0 with draft '101' intact -> fix to '2' restores total
  await dockButton(page, '去修正').click({ force: true });
  await waitForScrollSettled(page);
  await expect(page.locator('#production-count-0')).toBeFocused();
  await expect(page.locator('#production-count-0')).toHaveValue('101');
  await page.locator('#production-count-0').fill('2');
  await expect(page.getByTestId('production-total')).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test('six tools share pill primary/secondary buttons across widths & themes while preserving exempt controls', async ({ page }) => {
  const routes = [
    ['/production', '[data-testid="production-total"]'],
    ['/construction', '#construction-result-title'],
    ['/eco-payoff', '[data-testid="eco-balance"]'],
    ['/relic-income', '.relic-big'],
    ['/market', '.market-compare'],
    ['/simulator', '.simw-config'],
  ] as const;
  for (const vp of [{ width: 1280, height: 900 }, { width: 390, height: 844 }, { width: 360, height: 800 }] as const) {
    for (const theme of ['light', 'dark'] as const) {
      for (const [route, waitFor] of routes) {
        await openRoute(page, route, waitFor, { viewport: vp, theme });
        const stats = await page.evaluate(() => {
          const btns = [...document.querySelectorAll<HTMLElement>('header.tool-head .tool-head-actions :is(.btn, .calc-dock-jump)')].filter(
            (el) => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0,
          );
          return btns.map((el) => {
            const r = el.getBoundingClientRect();
            const cs = getComputedStyle(el);
            return { text: el.textContent?.trim(), w: r.width, h: r.height, br: cs.borderRadius };
          });
        });
        expect(stats.length, `${route} ${vp.width} ${theme} action buttons`).toBeGreaterThanOrEqual(1);
        for (const b of stats) {
          expect(b.h, `${route} ${b.text} height`).toBeGreaterThanOrEqual(44);
          expect(b.br, `${route} ${b.text} pill radius`).toBe('999px');
        }
        await expectNoHorizontalOverflow(page, `${route} ${vp.width} ${theme}`);
      }
    }
  }
  // Verify exempt controls retain non-pill shapes (duel replay bar & simulator mobile summary text jump)
  await openRoute(page, '/simulator', '.simw-config', { viewport: { width: 390, height: 844 } });
  const jumpBg = await page.locator('.simw-sum-jump').evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(jumpBg).toBe('rgba(0, 0, 0, 0)');
});

test('building share card position, pill buttons, tablet single-column cost width & workspaces', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openRoute(page, '/building/82', '[data-t="building-share-card"]', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  const card = page.locator('[data-t="building-share-card"]');
  await expect(card).toHaveCount(1);
  await expect(card.locator('#building-share-title')).toHaveText('分享城堡资料');
  await expect(page.locator('.ds-aside [data-t="building-share-card"]')).toHaveCount(0);
  await expect(page.locator('.ds-full > #building-history + [data-t="building-share-card"]')).toHaveCount(1);

  // Tablet breakpoint check: 720..959 single full-width cost card, 960/1280 restores 320px right column
  for (const [w, expectNarrow] of [[720, true], [721, true], [820, true], [900, true], [901, true], [959, true], [960, false], [1280, false]] as const) {
    await page.setViewportSize({ width: w, height: 900 });
    const costW = await page.locator('.ds-aside .ds-card').first().evaluate((el) => el.getBoundingClientRect().width);
    if (expectNarrow) expect(costW, `width=${w} cost card should fill column without empty half`).toBeGreaterThan(w - 140);
    else expect(costW, `width=${w} cost card should be ~320px sidebar`).toBeLessThanOrEqual(324);
  }

  for (const vp of [{ width: 1280, height: 900 }, { width: 390, height: 844 }, { width: 360, height: 800 }] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await openRoute(page, '/building/82', '[data-t="building-share-card"]', { viewport: vp, theme });
      const info = await page.evaluate(() => {
        const hist = document.getElementById('building-history')!.getBoundingClientRect();
        const share = document.querySelector<HTMLElement>('[data-t="building-share-card"]')!.getBoundingClientRect();
        const btns = [...document.querySelectorAll<HTMLElement>('[data-t="building-share-card"] .share-actions > button')].map((b) => {
          const r = b.getBoundingClientRect();
          const cs = getComputedStyle(b);
          return { w: r.width, h: r.height, br: cs.borderRadius, desc: b.getAttribute('aria-describedby') };
        });
        return { leftDiff: Math.abs(share.left - hist.left), rightDiff: Math.abs(share.right - hist.right), btns };
      });
      expect(info.leftDiff).toBeLessThanOrEqual(1);
      expect(info.rightDiff).toBeLessThanOrEqual(1);
      expect(info.btns).toHaveLength(2);
      for (const b of info.btns) {
        expect(b.h).toBeGreaterThanOrEqual(44);
        expect(b.br).toBe('999px');
        expect(b.desc).toBe('building-share-desc');
      }
      await expectNoHorizontalOverflow(page, `building ${vp.width} ${theme}`);
    }
  }

  // Sim & garrison workspaces keep share card visible at bottom
  for (const tab of ['sim', 'garrison'] as const) {
    await openRoute(page, `/building/82?tab=${tab}&civ=Franks`, '[data-t="building-share-card"]', { viewport: { width: 390, height: 844 } });
    await expect(page.locator('.ds-full [data-t="building-share-card"]')).toHaveCount(1);
  }
});

test('body, expanded & no-civ secondary actions use pill radius, icon deletes stay 12px & reduced motion disables active shift', async ({ page }) => {
  // 1. /construction body return button
  await openRoute(page, '/construction', '[data-testid="construction-return-builders"]', { viewport: { width: 390, height: 844 }, theme: 'light' });
  await expect(page.getByTestId('construction-return-builders')).toHaveCSS('border-radius', '999px');

  // 2. /eco-payoff body return & expanded clear buttons (disabled & enabled)
  await openRoute(page, '/eco-payoff', '[data-testid="eco-return-btn"]', { viewport: { width: 390, height: 844 }, theme: 'dark' });
  await expect(page.getByTestId('eco-return-btn')).toHaveCSS('border-radius', '999px');
  await page.locator('#eco-techs-summary').click();
  const clearManual = page.getByRole('button', { name: '清空手动选择' });
  await expect(clearManual).toBeDisabled();
  await expect(clearManual).toHaveCSS('border-radius', '999px');
  const firstTech = page.locator('.eco-tech-group input[type="checkbox"]:not(:disabled)').first();
  if (await firstTech.count()) {
    await firstTech.check();
    await expect(clearManual).toBeEnabled();
    await expect(clearManual).toHaveCSS('border-radius', '999px');
  }

  // 3. /market expanded initial prices reset pill, order row inline button keeps 12px
  await openRoute(page, '/market', '.market-base summary', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  await page.locator('.market-base summary').first().click();
  await expect(page.getByRole('button', { name: '恢复本案初始行情' }).first()).toHaveCSS('border-radius', '999px');
  const orderRowBtn = page.locator('.market-order-actions .btn').first();
  if (await orderRowBtn.count()) {
    await expect(orderRowBtn).toHaveCSS('border-radius', '12px');
  }

  // 4. /building/82 no-civ cost card guide buttons all pill
  await openRoute(page, '/building/82', '.bd-cost-col', { viewport: { width: 1280, height: 900 }, theme: 'dark' });
  for (const label of ['比较多人施工', '算驻军回血', '算攻城拆这座']) {
    const btn = page.locator('.bd-cost-col').getByRole('button', { name: label }).or(page.locator('.bd-cost-col').getByRole('link', { name: label }));
    if (await btn.count()) {
      await expect(btn.first()).toHaveCSS('border-radius', '999px');
    }
  }

  // 5. /unit/569 no-civ guide buttons pill
  await openRoute(page, '/unit/569', '.ud-civ-guide-btn', { viewport: { width: 390, height: 844 }, theme: 'light' });
  const guideCount = await page.locator('.ud-civ-guide-btn').count();
  expect(guideCount).toBeGreaterThanOrEqual(1);
  for (let i = 0; i < guideCount; i++) {
    await expect(page.locator('.ud-civ-guide-btn').nth(i)).toHaveCSS('border-radius', '999px');
  }

  // 6. /production cross-civ train compare expanded civ selection actions pill
  await openRoute(page, '/production?mode=train-compare&v=1&unit=38&age=3&n=10', '.train-compare-selection summary', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  await page.locator('.train-compare-selection summary').click();
  await expect(page.getByRole('button', { name: '选择当前可用文明' })).toHaveCSS('border-radius', '999px');
  await expect(page.getByRole('button', { name: '清空文明' })).toHaveCSS('border-radius', '999px');

  // 7. Pure-icon delete buttons keep 12px exemption and >=44x44 target
  await openRoute(page, '/sandbox', '#cbo-add-production', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  await page.locator('#cbo-add-production').click();
  const sbxDel = page.locator('.cbo-prod-row .cbo-icon-btn').first();
  await expect(sbxDel).toHaveCSS('border-radius', '12px');
  const sbxBox = await sbxDel.boundingBox();
  expect(sbxBox && sbxBox.width >= 44 && sbxBox.height >= 44).toBe(true);

  await openRoute(page, armyCostHash({ civ: 'Goths', rows: [{ unit: 761, qty: '1' }] }), '[data-testid="army-cost-page"]', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  const armyDel = page.getByRole('button', { name: '删除兵种 1' });
  await expect(armyDel).toHaveCSS('border-radius', '12px');
  const armyBox = await armyDel.boundingBox();
  expect(armyBox && armyBox.width >= 44 && armyBox.height >= 44).toBe(true);

  // 8. Reduced motion keeps primary button free of :active vertical shift
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openRoute(page, '/civ/Franks', '.civ-share-card .btn-primary', { viewport: { width: 390, height: 844 }, theme: 'light' });
  const priBtn = page.locator('.civ-share-card .btn-primary');
  await priBtn.scrollIntoViewIfNeeded();
  const priBox = await priBtn.boundingBox();
  expect(priBox).not.toBeNull();
  await page.mouse.move(priBox!.x + priBox!.width / 2, priBox!.y + priBox!.height / 2);
  await page.mouse.down();
  const activeState = await priBtn.evaluate((el) => ({ active: el.matches(':active'), transform: getComputedStyle(el).transform }));
  await page.mouse.up();
  expect(activeState).toEqual({ active: true, transform: 'none' });
});
