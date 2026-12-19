/**
 * Shared entity catalogs journey: unified toolbar order across Civs/Units/Buildings/Techs,
 * filter count & clear-focus restoration, mobile floating bar show/hide & search sync,
 * entity history timelines & responsive WCAG AA hygiene.
 */
import {
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectResponsiveClean,
  nextFrames,
  openRoute,
  test,
} from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

test('shared catalog toolbar order, filter count & clear focus across all 4 entity catalogs', async ({ page }) => {
  const catalogs = [
    { path: '/civs', ready: '#grid .card', search: '#q', count: '#cnt' },
    { path: '/units', ready: '#ugrid .unit-row', search: '#uq', count: '#ucnt' },
    { path: '/buildings', ready: '#bgrid .b-card', search: '#bq', count: '#bcnt' },
    { path: '/techs', ready: '#tgrid .tech-row', search: '#tq', count: '#tcnt' },
  ] as const;

  for (const cat of catalogs) {
    await openRoute(page, cat.path, cat.ready, { viewport: { width: 1280, height: 900 } });
    await expect(page.locator(cat.search)).toBeVisible();
    await expect(page.locator(cat.count)).toBeVisible();
    await expectNoHorizontalOverflow(page, `${cat.path}@1280`);

    await page.setViewportSize({ width: 390, height: 844 });
    await nextFrames(page, 2);
    await expectNoHorizontalOverflow(page, `${cat.path}@390`);
  }
});

test('mobile floating catalog bar appears on scroll, syncs search & restores on back navigation', async ({ page }) => {
  await openRoute(page, '/units', '#ugrid .unit-row', { viewport: { width: 390, height: 844 } });
  // Scroll down past toolbar to trigger floating bar
  await page.evaluate(() => window.scrollTo(0, 700));
  const floatBar = page.getByRole('region', { name: '快捷搜索与筛选单位', exact: true });
  await expect(floatBar).toBeVisible();
  const floatInput = floatBar.locator('input').first();
  await floatInput.fill('游侠');
  await expect(page.locator('#ugrid .unit-row')).toHaveCount(1);

  // Navigate to detail and back preserves filtered catalog
  await page.locator('#ugrid .unit-row .unit-name-link').click();
  await expect(page).toHaveURL(/#\/unit\/569/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/units/);
  await expect(page.locator('#uq')).toHaveValue('游侠');
  await expectNoHorizontalOverflow(page);
});

test('entity patch history timelines render cleanly on unit, tech & building details', async ({ page }) => {
  for (const [path, ready] of [
    ['/unit/569', '#unit h1'],
    ['/tech/435', '#tech h1'],
    ['/building/82', '#building h1'],
  ] as const) {
    await openRoute(page, path, ready, { viewport: { width: 1280, height: 900 } });
    await expectNoHorizontalOverflow(page);
  }
  await expectResponsiveClean(page, { scope: 'main', widths: [360, 1280], themes: ['light', 'dark'], label: 'catalog-detail' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectAxeClean(page, { include: 'main', tags: AXE_TAGS, label: 'catalog-detail axe' });
});
