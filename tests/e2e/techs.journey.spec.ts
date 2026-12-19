/**
 * Techs journey: catalog filters/pinyin/homonym disambiguation, tech detail hero & effects,
 * civ affects filter & unavailable guard, static route entry, structured cost/population
 * army-cost handoff, Thumb Ring exact rof, Roman Comitatenses & responsive WCAG AA.
 */
import civs from '../../data/game/civs.json' with { type: 'json' };
import techs from '../../data/game/techs.json' with { type: 'json' };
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
const total = techs.length;
const uniqueCount = techs.filter((t) => t.type === 'UniqueTech').length;

test('techs catalog: total, unique filter, pinyin search, preview & homonym disambiguation', async ({ page }) => {
  await openRoute(page, '/techs', '#tgrid .tech-row', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#techs h1')).toHaveText('科技');
  await expect(page.locator('#tcnt')).toHaveText(`共 ${total} 项科技`);

  await page.locator('#tt button[data-v="UniqueTech"]').click();
  await expect(page.locator('#tcnt')).toHaveText(`${uniqueCount} / ${total} 项科技`);
  await page.getByRole('button', { name: '清空筛选', exact: true }).click();

  await page.locator('#tq').fill('yhsw');
  await expect(page.locator('#tgrid .tech-row')).toHaveCount(1);
  await expect(page.locator('#tgrid .tech-row')).toHaveAttribute('data-tech-id', '3');
  await page.locator('#tgrid .tech-row .tech-preview-btn').click();
  await expect(page.locator('#tech-preview')).toBeVisible();
  await page.locator('#tgrid .tech-row .tech-name-link').click();
  await expect(page).toHaveURL(/#\/tech\/3$/);
  await page.locator('nav.crumbs a', { hasText: '科技' }).click();
  await expect(page.locator('#tq')).toHaveValue('yhsw');

  await page.locator('#tq').fill('堡垒');
  await expect(page.locator('#tgrid .tech-row')).toHaveCount(4);
  await expect(page.locator('#tgrid .tech-row').first().locator('.tech-en')).toHaveText('Stronghold');
});

test('tech detail hero, effects, civ affects filter, static route, cost/pop changes & special rules', async ({ page }) => {
  // Yeomen (3), War Galley (34), Regional tech (1452)
  await openRoute(page, '/tech/3', '#tech h1', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="effect-summary"]')).toHaveCount(2);
  await openRoute(page, '/tech/34', '#tech h1');
  await expect(page.locator('[data-t="effect-summary"]')).toHaveCount(0);
  await openRoute(page, '/tech/1452', '#tech h1');
  await expect(page.locator('[data-t="catalog-type"]')).toHaveText('区域科技');

  // Bloodlines (435): structured highlights, civ filter, unavailable civ & static /tech/435/ entry
  await openRoute(page, '/tech/435', '#tech h1');
  await expect(page.locator('[data-t="affects-count"]')).toContainText('45 / 45 组');
  await pickCiv(page, '#affciv', 'Mongols');
  await expect(page.locator('[data-t="affects-count"]')).toContainText('6 / 6 组');
  const blocked = civs.find((c) => !techs.find((t) => t.id === 435)!.civs.includes(c.en))!;
  await pickCiv(page, '#affciv', blocked.en);
  await expect(page.locator('[data-t="cond-unavailable"]')).toBeVisible();

  await page.goto('./tech/435/?tab=affects&civ=Chinese&age=3');
  await expect(page.locator('#tech h1')).toContainText('血统');
  await expect(page.locator('[data-t="affects-count"]')).toContainText('3 / 3 组');

  // Structured cost change (Corvinian Army 514) & pop space change (Mahayana 834) -> army-cost
  await openRoute(page, '/tech/514?civ=Magyars', '#tech-cost-changes');
  await expect(page.locator('#tech-cost-changes')).toContainText('-45金');
  await page.locator('#tech-cost-changes [data-action="army-cost"]').click();
  await expect(page.getByTestId('army-cost-page')).toBeVisible();

  await openRoute(page, '/tech/834', '#tech-population-changes', { viewport: { width: 390, height: 844 } });
  await expect(page.locator('#tech-population-changes [data-t="pop-delta"]')).toHaveText('相对 1 人口 -10%');
  await expectNoHorizontalOverflow(page);

  // Thumb Ring (437) exact rof + Comitatenses (884) charge params
  await openRoute(page, '/tech/437', '#tech h1', { viewport: { width: 1280, height: 900 } });
  await page.getByRole('region', { name: '游戏内说明（近似）', exact: true }).getByRole('link', { name: '查看精确间隔与DE来源', exact: true }).click();
  const source = page.locator('[data-t="effect-source"]');
  if ((await source.getAttribute('open')) === null) await source.locator('summary').click();
  await expect(source).toContainText('s:rof');

  await openRoute(page, '/tech/884', '#tech h1');
  await expect(page.getByRole('region', { name: '攻击类蓄力参数', exact: true }).locator('[data-charge-unit]')).toHaveCount(3);

  await expectResponsiveClean(page, { scope: '#tech', widths: [360, 1280], themes: ['light', 'dark'], label: 'tech-detail' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectAxeClean(page, { include: '#tech', tags: AXE_TAGS, label: 'tech-detail axe' });
});
