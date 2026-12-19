/**
 * Dashboard journey: age windows rankings, lazy naval slice loading, 390px Top-5 fold/expand,
 * ceilings & dominance filters, economy 6 sections & calculator handoffs, combat breakpoints &
 * Saxons/team bonuses, nogold/early tabs, plain-language jargon check & WCAG AA hygiene.
 */
import {
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectResponsiveClean,
  openRoute,
  test,
} from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const BANNED_JARGON = ['剪刀差', '权力窗口', '极化度', '破阈值', '天花板', 'combatAbility', '属性 24', '裸 DPS', '。；'] as const;

test('age windows, lazy naval slice loading, 390px Top-5 expand & zero retired compare links', async ({ page }) => {
  const evalUrls: string[] = [];
  page.on('request', (req) => {
    if (/civ_evaluation[^/]*\.json/.test(req.url())) evalUrls.push(req.url());
  });

  await openRoute(page, '/dashboard', '#dash-age-windows', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[role="tab"]')).toHaveCount(6);
  await expect(page.getByRole('tab', { name: '各时代强势' })).toHaveAttribute('aria-selected', 'true');
  expect(evalUrls.some((u) => u.includes('naval') || u.includes('_none'))).toBe(false);
  await expect(page.locator('a[href*="/compare"]')).toHaveCount(0);

  // Feudal ranking expand/collapse & polarization toggle
  const feudal = page.locator('#dash-age-windows .dash-subcard').first();
  await expect(feudal.locator('.dash-mini-ranking > li').first().getByRole('link', { name: '库曼，文明详情' })).toHaveAttribute('href', '#/civ/Cumans');
  await feudal.getByRole('button', { name: /展开全部/ }).click();
  await expect(feudal.getByRole('button', { name: /收起至前 \d+ 国/ })).toBeVisible();

  await page.locator('#dash-polarization').getByRole('button', { name: /含无骑兵全/ }).click();
  await expect(page.locator('#dash-polarization')).toContainText('无骑兵线');

  // Naval slice lazy-loads on demand and returns to clean URL
  await page.getByRole('button', { name: '海战 6 项' }).click();
  await expect(page.locator('#dash-naval')).toBeVisible();
  await expect.poll(() => evalUrls.some((u) => u.includes('naval_a4'))).toBe(true);
  await page.getByRole('button', { name: '陆战 7 项' }).click();
  await expect(page).toHaveURL(/#\/dashboard$/);

  // 390px Top-5 collapsed by default, expands to all 56 civs
  await openRoute(page, '/dashboard', '#dash-age-windows', { viewport: { width: 390, height: 844 } });
  await page.reload();
  await expect(page.locator('#dash-age-windows')).toBeVisible({ timeout: 15_000 });
  const visibleRows = () =>
    feudal.locator('.dash-mini-ranking > li').evaluateAll((nodes) => nodes.filter((n) => n.getBoundingClientRect().height > 0).length);
  expect(await visibleRows()).toBe(5);
  await feudal.locator('.dash-expand-btn').click();
  expect(await visibleRows()).toBe(56);
  await expectNoHorizontalOverflow(page);
});

test('ceilings, economy handoffs, combat breakpoints, plain-language audit & WCAG AA', async ({ page }) => {
  // Ceilings & dominance
  await openRoute(page, '/dashboard?tab=ceilings', '#thresholds-range', { viewport: { width: 1280, height: 900 } });
  const range = page.locator('#thresholds-range');
  await expect(range).toContainText('巨型投石机');
  await range.getByRole('radio', { name: '城堡', exact: true }).click();
  await range.getByRole('button', { name: /^海军/ }).click();
  await expect(range).toContainText('战船');

  const dom = page.locator('#thresholds-dominance');
  await dom.getByRole('button', { name: '建筑', exact: true }).click();
  await expect(dom).toContainText('城堡');

  // Economy 6 sections & calculator links
  await openRoute(page, '/dashboard?tab=economy', '#dash-econ-resources');
  await expect(page.locator('.econ-anchor-nav button')).toHaveCount(6);
  await page.locator('#dash-econ-resources').getByRole('radio', { name: '封建', exact: true }).click();
  await expect(page.locator('#dash-econ-resources')).toContainText('高丽掷矛手');
  await expect(page.locator('#dash-econ-payoff').getByRole('link', { name: '回本验算' }).first()).toHaveAttribute('href', /eco-payoff\?/);
  await expect(page.locator('#dash-econ-construction').getByRole('link', { name: '施工验算' }).first()).toHaveAttribute('href', /construction\?/);

  // Combat breakpoints, Saxons insight & team bonuses
  await openRoute(page, '/dashboard?tab=combat', '#dash-combat-breakpoints');
  const bp = page.locator('#dash-combat-breakpoints');
  await bp.getByRole('radio', { name: '帝王', exact: true }).click();
  await bp.getByRole('button', { name: '少打至少 1 下', exact: true }).click();
  await expect(bp).toContainText('契丹队加 +2 对弓 · 精锐火矛打重骑射');
  await expect(page.locator('#dash-combat-special')).toContainText('撒克逊人');

  // Nogold, early & combat tabs at 360px have zero banned jargon & zero overflow
  for (const route of ['/dashboard?tab=nogold', '/dashboard?tab=early', '/dashboard?tab=combat'] as const) {
    await openRoute(page, route, 'main section[id]', { viewport: { width: 360, height: 800 } });
    const text = await page.locator('main').innerText();
    for (const term of BANNED_JARGON) expect(text, `${route} banned jargon ${term}`).not.toContain(term);
    await expectNoHorizontalOverflow(page);
  }

  await openRoute(page, '/dashboard', '#dash-age-windows', { viewport: { width: 1280, height: 900 } });
  await expectResponsiveClean(page, { scope: '#dashboard', widths: [360, 1280], themes: ['light', 'dark'], label: 'dashboard' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectAxeClean(page, { include: '#dashboard', tags: AXE_TAGS, label: 'dashboard axe' });
});
