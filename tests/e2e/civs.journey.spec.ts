/**
 * Civs journey: 56-civ catalog, DLC/unit/tech requirement filters, quick filter chips,
 * preview drawer, compact view, pinyin search, CivPicker keyboard navigation,
 * civ detail overview/kit (regional & unique units/buildings), Wei/Shu/FinalCivs & WCAG AA.
 */
import civs from '../../data/game/civs.json' with { type: 'json' };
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

test('civ catalog filters, DLC & requirement chips, preview drawer, compact view & pinyin search', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openRoute(page, '/civs', '#grid .card', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#grid .card')).toHaveCount(civs.length);
  await expect(page.locator('[data-testid="civ-quick-filters"] .civ-qchip')).toHaveCount(14);

  // Filter by DLC + Knight unit -> Burgundians & Sicilians -> remove & clear
  await page.getByRole('button', { name: '筛选', exact: true }).click();
  await page.locator('#dlc').selectOption({ label: '西方霸主' });
  await page.locator('#option-search').fill('骑士');
  await page.getByRole('checkbox', { name: '添加单位 骑士', exact: true }).check();
  await expect
    .poll(() => page.locator('#grid .card').evaluateAll((els) => els.map((e) => e.getAttribute('data-civ')).sort()))
    .toEqual(['Burgundians', 'Sicilians']);
  await page.getByRole('button', { name: '清空筛选', exact: true }).click();
  await expect(page.locator('#grid .card')).toHaveCount(civs.length);

  // Quick type chip syncs URL & copy filter link works
  const cavChip = page.locator('.civ-qchip[data-ty="cav"]');
  await cavChip.click();
  await expect(page).toHaveURL(/[?&]ty=cav/);
  await page.locator('.civ-copy-filter .detail-copy-button').click();
  await expect(page.locator('.civ-copy-filter [role="status"]')).toHaveText('链接已复制');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('ty=cav');
  await cavChip.click();

  // Preview drawer uses real civ bonus & links to full detail
  const franks = civs.find((c) => c.en === 'Franks')!;
  await page.locator('#grid .card[data-civ="Franks"] .civ-preview-btn').click();
  const preview = page.getByRole('complementary', { name: '文明速览' });
  await expect(preview).toContainText(franks.bon[0]!);
  await preview.getByRole('link', { name: '查看详情 法兰克', exact: true }).click();
  await expect(page.locator('#detail h1')).toContainText('法兰克');

  // 360px compact view & Chinese/English/pinyin search
  await openRoute(page, '/civs', '#grid .card', { viewport: { width: 360, height: 800 } });
  await page.getByRole('button', { name: '紧凑', exact: true }).click();
  const search = page.getByRole('searchbox', { name: '搜索文明', exact: true });
  for (const q of ['亚美尼亚', 'Armenians', 'yameiniya', 'ymny']) {
    await search.fill(q);
    await expect(page.locator('#grid .card')).toHaveCount(1);
    await expect(page.locator('#grid .card').first()).toHaveAttribute('data-civ', 'Armenians');
  }
  await expectNoHorizontalOverflow(page);
});

test('civ detail kit (regional/unique units & buildings), crumbs, Wei/Shu/FinalCivs & CivPicker', async ({ page }) => {
  await openRoute(page, '/civ/Franks', '#detail h1', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#detail h1')).toContainText('法兰克');
  await expect(page.getByTestId('civ-tool-builds')).toBeVisible();
  await expect(page.locator('nav.crumbs a').first()).toHaveAttribute('href', '#/');

  // Regional & unique buildings verification across representative civs
  await openRoute(page, '/civ/Armenians', '[data-testid="civ-regional-buildings"]');
  await expect(page.getByTestId('civ-regional-buildings')).toContainText('骡车');
  await expect(page.getByTestId('civ-regional-buildings')).toContainText('强化教堂');

  await openRoute(page, '/civ/Sicilians', '[data-testid="civ-unique-buildings"]');
  await expect(page.getByTestId('civ-unique-buildings')).toContainText('城楼');

  // Newer DLC civs (Wei / Shu / Muisca) load cleanly without missing modules
  for (const [en, zh] of [
    ['Wei', '魏'],
    ['Shu', '蜀'],
    ['Muisca', '穆伊斯卡'],
  ] as const) {
    await openRoute(page, `/civ/${en}`, '#detail h1');
    await expect(page.locator('#detail h1')).toContainText(zh);
  }

  // CivPicker search & select works from tech tree / detail navigation
  await openRoute(page, '/civ/Franks', '#detail h1');
  await expectResponsiveClean(page, { scope: '#detail', widths: [360, 1280], themes: ['light', 'dark'], label: 'civ-detail' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectAxeClean(page, { include: '#detail', tags: AXE_TAGS, label: 'civ-detail axe' });

  // Verify CivPicker helper on /bonuses jump
  await openRoute(page, '/bonuses', '#blist li');
  await pickCiv(page, '#bon-jump', 'Franks', { assertValue: false });
  await expect(page.locator('#bg-Franks .bg-head a')).toBeFocused();
});
