/**
 * Maps journey: 83-map catalog & filters, Black Forest & unmodeled size notice,
 * invalid map fail-closed recovery, Arena 1v1 physical workbench & 4v4 topology,
 * Nomad scope notice, Arabia elevation card & static sweep / WCAG AA hygiene.
 */
import {
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectResponsiveClean,
  hashParams,
  openRoute,
  test,
} from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

test('83-map catalog, model tags, type filter, Black Forest workbench & invalid map recovery', async ({ page }) => {
  await openRoute(page, '/maps', '#map-details', { viewport: { width: 1280, height: 900 } });
  await expect(page.getByRole('heading', { level: 1, name: '地图', exact: true })).toBeVisible();
  await expect(page.locator('.map-result-count')).toHaveText('共 83 张地图');
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'arabia');
  await expect(page.getByTestId('map-catalog-model-tag-arabia')).toHaveText('有物理模型');
  await expect(page.getByTestId('map-catalog-model-tag-arena')).toHaveText('有物理模型');
  await expect(page.getByTestId('map-catalog-model-tag-black-forest')).toHaveText('有物理模型');

  // Black Forest detail & 1v1 sandbox handoff
  await page.locator('[data-map-link="black-forest"]').click();
  await expect(page).toHaveURL(/#\/maps\?map=black-forest$/);
  await expect(page.getByTestId('map-physical-workbench')).toBeVisible();
  await expect(page.getByTestId('map-sandbox-link')).toHaveAttribute('href', /#\/sandbox\?map=black-forest&size=1v1/);

  // Unmodeled size notice on Islands 4v4
  await openRoute(page, '/maps?map=islands&size=4v4', '[data-testid="map-unmodeled-size-notice"]');
  await expect(page.getByTestId('map-unmodeled-size-notice')).toContainText('尚未建立 4v4 物理模型');

  // Invalid map fail-closed & return to catalog
  await openRoute(page, '/maps?map=not-a-map&civ=Franks&age=3', '[role="alert"]');
  await expect(page.getByRole('alert')).toContainText('未找到这张地图');
  await page.getByRole('button', { name: '返回目录' }).click();
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'arabia');

  // Closed type filter
  await page.getByRole('combobox', { name: '地图类型', exact: true }).selectOption('closed');
  await expect(page.locator('.map-result-count')).toContainText('11 / 83');
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'arena');
  await page.getByRole('button', { name: '清空筛选', exact: true }).click();
});

test('Arena 1v1 physical workbench, 4v4 multi-size topology, Nomad scope & responsive WCAG AA', async ({ page }) => {
  // Arena 1v1 workbench & legacy param cleanup
  await openRoute(page, '/maps?map=arena&civ=Franks&opp=Goths&age=3&goldpos=forward&seed=max&herd=cow', '[data-testid="map-physical-workbench"]', {
    viewport: { width: 1280, height: 900 },
  });
  const wb = page.getByTestId('map-physical-workbench');
  await expect(page).toHaveURL(/#\/maps\?map=arena&seed=max&herd=cow$/);
  const badge = wb.getByTestId('map-wb-calibration-badge');
  await expect(badge).toHaveAttribute('data-cal-state', 'calibrated');
  await expect(wb.getByTestId('map-arena-1v1-spatial-panel').locator('[data-spatial-item]')).toHaveCount(12);
  await expect(wb.getByTestId('map-arena-relic-split-card')).toContainText('3:2');
  await badge.click();
  await expect(page.locator('#map-wb-provenance-details')).toHaveAttribute('open', '');
  await expect(page.getByTestId('map-sandbox-link')).toHaveAttribute('href', '#/sandbox?map=arena&tier=max&herd=cow');

  // Arena 4v4 multi-size topology & pocket route selection
  await openRoute(page, '/maps?map=arena', '[data-testid="map-physical-workbench"]');
  await wb.getByRole('group', { name: '对局规模' }).getByRole('button', { name: /4v4/ }).click();
  await expect.poll(() => hashParams(page).get('size')).toBe('4v4');
  await expect(wb.getByTestId('map-topology-svg')).toHaveAttribute('data-topo-mode', 'multi');
  await expect(wb.locator('[data-topo-slot]')).toHaveCount(8);
  await wb.getByRole('group', { name: '己方站位' }).getByRole('button', { name: '内家' }).click();
  await expect.poll(() => hashParams(page).get('role')).toBe('pocket');
  await wb.locator('[data-topo-slot="2"]').click();
  await expect.poll(() => hashParams(page).get('route')).toBe('pocket_to_ally_pocket_wall');

  // Nomad 1v1 renders without standard TC sandbox assumption
  await openRoute(page, '/maps?map=nomad', '#map-details');
  await expect(page.locator('#map-details')).toContainText('游牧');

  // Arabia responsive & WCAG AA check
  await openRoute(page, '/maps?map=arabia', '[data-testid="map-physical-workbench"]');
  await expectResponsiveClean(page, { scope: '#map-details', widths: [360, 390, 1280], themes: ['light', 'dark'], label: 'maps' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectAxeClean(page, { include: '#map-details', tags: AXE_TAGS, label: 'maps axe' });
  await expectNoHorizontalOverflow(page);
});
