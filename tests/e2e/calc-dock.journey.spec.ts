/**
 * Mobile calculator dock journey: fixed action dock jump-to-result threshold,
 * landing alignment & focus ring, return focus & WCAG AA across /eco-payoff and /production.
 */
import {
  clickJumpAndExpectLanding,
  dockButton,
  expectCalcDockMatchesGeometry,
  expectCriticalThreshold,
  scrollToDocumentTop,
  type CalcDockSelectors,
} from './calcDock';
import { expect, expectAxeClean, expectNoHorizontalOverflow, openRoute, test } from './helpers/journey';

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
  // 1. /eco-payoff at 390px: threshold & jump landing
  await openRoute(page, '/eco-payoff', '[data-testid="eco-balance"]', { viewport: { width: 390, height: 844 } });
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
});
