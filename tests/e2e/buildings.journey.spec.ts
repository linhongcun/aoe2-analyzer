/**
 * Buildings journey: 38-building catalog filters & pinyin search, building detail D2/7-axis peak stats,
 * civ scope toggle, unavailable civ guard, Mule Cart, civ rank sorting, garrison firepower preview,
 * workspace entry & responsive WCAG AA hygiene.
 */
import {
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectResponsiveClean,
  openRoute,
  pickCiv,
  test,
} from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

test('buildings catalog: 38 cards, type/DLC/pinyin filters, preview & session persistence', async ({ page }) => {
  await openRoute(page, '/buildings', '#bgrid .b-card', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#buildings h1')).toHaveText('建筑');
  await expect(page.locator('#bcnt')).toHaveText('共 38 座建筑');

  await page.getByRole('group', { name: '类别' }).getByRole('button', { name: '军事', exact: true }).click();
  await expect(page.locator('#bcnt')).toHaveText('9 / 38 座建筑');
  await page.getByRole('button', { name: '清空筛选', exact: true }).click();
  await expect(page.locator('#bcnt')).toHaveText('共 38 座建筑');

  for (const query of ['兵营', 'bingying', 'by']) {
    await page.locator('#bq').fill(query);
    await expect(page.locator('#bgrid .b-card')).toHaveCount(1);
    await expect(page.locator('#bgrid .b-card')).toHaveAttribute('data-building-id', '12');
  }
  await page.locator('#bgrid .b-card .b-preview-btn').click();
  await expect(page.locator('#building-preview')).toBeVisible();
  await page.locator('#bgrid .b-card .b-name-link').click();
  await expect(page).toHaveURL(/#\/building\/12$/);
  await page.locator('nav.crumbs a', { hasText: '建筑' }).click();
  await expect(page.locator('#bq')).toHaveValue('by');
});

test('building detail overview, civ scope toggle, unique/Mule Cart & tool entries', async ({ page }) => {
  await openRoute(page, '/building/82', '#building h1', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#building')).toHaveAttribute('data-view', 'overview');
  await expect(page.locator('[data-stat="hp"] [data-t="stat-value"]')).toHaveText('4800');
  await expect(page.getByTestId('building-siege-entry')).toBeVisible();
  await expect(page.getByTestId('building-construction-guide')).toBeVisible();
  await expect(page.getByTestId('building-healing-guide')).toBeVisible();

  // Civ filter scopes producible rows & supports toggling back to full catalog
  await openRoute(page, '/building/82?civ=Franks', '#building-prod [data-t="catalog-row"]');
  const prod = page.locator('#building-prod');
  await expect(prod).toHaveAttribute('data-scope', 'civ');
  await expect(prod.locator('[data-t="catalog-row"]')).toHaveCount(3);
  await prod.locator('[data-t="catalog-scope-toggle"]').click();
  await expect(prod).toHaveAttribute('data-scope', 'all');
  await pickCiv(page, '#building-civ', 'Britons');
  await expect(prod).toHaveAttribute('data-scope', 'civ');
  await expect(prod).toContainText('长弓兵');
  await expect(page.getByTestId('building-healing-entry')).toHaveAttribute('href', /^#\/garrison-healing\?hv=1&b=82&civ=Britons&age=3/);

  // Unavailable civ notice on Krepost (1251) & Mule Cart (1808)
  await openRoute(page, '/building/1251?civ=Franks', '#building h1');
  await expect(page.locator('[data-t="civ-scope"]')).toContainText('法兰克没有这座建筑');

  await openRoute(page, '/building/1808', '#building h1');
  await expect(page.locator('[data-stat="hp"] [data-t="stat-value"]')).toHaveText('300');
  await pickCiv(page, '#building-civ', 'Armenians');
  await expect(page.locator('#building')).toHaveAttribute('data-view', 'overview');
});

test('building civ rank, garrison firepower cap, workspace entry & responsive WCAG AA', async ({ page }) => {
  // Civ rank: Keep (Chinese Great Wall HP), Castle (Slavs stone), TC (Sicilians build time)
  await openRoute(page, '/building/235', '#building-civ-rank tbody tr[data-civ]', { viewport: { width: 1280, height: 900 } });
  const section = page.locator('#building-civ-rank');
  await expect(section.locator('tbody tr[data-civ]').first()).toHaveAttribute('data-civ', 'Chinese');
  await section.locator('#bcr-search').fill('日本');
  await expect(section.locator('tbody tr[data-civ]')).toHaveCount(1);

  await openRoute(page, '/building/82', '#building-civ-rank .ucr-champs');
  await section.locator('.ucr-champs').getByRole('button', { name: /石料最省/ }).click();
  await expect(section.locator('tbody tr[data-civ]').first()).toHaveAttribute('data-civ', 'Slavs');

  await openRoute(page, '/building/109', '#building-civ-rank .ucr-champs');
  await section.locator('.ucr-champs').getByRole('button', { name: /工期最短/ }).click();
  await expect(section.locator('tbody tr[data-civ]').first()).toHaveAttribute('data-civ', 'Sicilians');

  // Garrison firepower preview: TC 0 -> 1 -> 15 capped at 10 arrows
  await openRoute(page, '/building/109?tab=garrison&civ=Franks&age=4', '[data-testid="garrison-preview"]');
  const total = page.getByTestId('garrison-total');
  await expect(total).toHaveText('0');
  await page.getByRole('spinbutton', { name: '驻军人数' }).fill('1');
  await expect(total).toHaveText('1');
  await page.getByRole('spinbutton', { name: '驻军人数' }).fill('15');
  await expect(total).toHaveText('10');

  // Responsive & WCAG AA check on Castle detail
  await openRoute(page, '/building/82?civ=Franks', '#building h1');
  await expectResponsiveClean(page, { scope: '#building', widths: [360, 390, 1280], themes: ['light', 'dark'], label: 'building-detail' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectAxeClean(page, { include: '#building', tags: AXE_TAGS, label: 'building-detail axe' });
  await expectNoHorizontalOverflow(page);
});
