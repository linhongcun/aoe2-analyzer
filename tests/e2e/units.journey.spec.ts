/**
 * Units journey: 163-series catalog filters/pinyin/aliases/dup-names/confusables,
 * unit detail 3-state combat profile & radar, multi-form anchor & simulator handoff,
 * counter summaries & reverse counter -> duel roundtrip, civ rank sorting & WCAG AA.
 */
import eco from '../../data/game/eco.json' with { type: 'json' };
import units from '../../data/game/units.json' with { type: 'json' };
import {
  expect,
  expectAgeValue,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectResponsiveClean,
  openCounterDetails,
  openRoute,
  pickAge,
  pickCiv,
  test,
  type Page,
} from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const mangudai = units.find((u) => u.id === 11)!;
const paladin = units.find((u) => u.id === 569)!;

const modeBtn = (page: Page, name: '基础属性' | '文明加成' | '帝王满科技') =>
  page.locator('#unit-core [role="radiogroup"][aria-label="属性视图模式"]').getByRole('radio', { name, exact: true });

test('units catalog: count, help disclosure, role/civ/pinyin/alias search, preview & dup/confusable links', async ({ page }) => {
  await openRoute(page, '/units', '#ugrid .unit-row', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#ucnt')).toHaveText('共 163 个系列');

  await page.locator('#urole').selectOption('cavalry');
  await expect(page.locator('#ucnt')).toHaveText('57 / 163 个系列');
  await page.getByRole('button', { name: '清空筛选', exact: true }).click();

  for (const query of ['蒙古突骑', 'menggutuqi', 'mgtq']) {
    await page.locator('#uq').fill(query);
    const row = page.locator('#ugrid .unit-row');
    await expect(row).toHaveCount(1);
    await expect(row).toHaveAttribute('data-unit-id', '11');
  }
  await page.locator('#uq').fill('圣骑士');
  await expect(page.locator('#ugrid .unit-row')).toHaveAttribute('data-unit-id', '569');
  await expect(page.locator('.unit-zh')).toHaveText(paladin.zh);
  await page.locator('#uq').fill('');

  // Civ filter carries ?civ= into detail and retains session state on return
  await pickCiv(page, '#uciv', 'Mongols');
  await page.locator('#uq').fill('蒙古突骑');
  const row = page.locator('#ugrid .unit-row');
  await row.locator('.unit-preview-btn').click();
  await expect(page.locator('#unit-preview')).toBeVisible();
  await row.locator('.unit-name-link').click();
  await expect(page).toHaveURL(/#\/unit\/11\?civ=Mongols$/);
  await expect(page.locator('#unit h1')).toContainText(mangudai.zh);

  // Duplicate names (Lou Chuan / Ratha) & confusables (Hussar / Winged Hussar)
  await openRoute(page, '/unit/1750', '#unit h1');
  await page.locator('#unit [data-t="rel-first"] [data-t="dup-link"]').click();
  await expect(page).toHaveURL(/unit\/1948/);

  await openRoute(page, '/unit/441', '#unit-peers [data-t="peers-confusable"]');
  await page.locator('#unit-peers [data-t="peers-confusable-link"]').click();
  await expect(page).toHaveURL(/unit\/1707/);
});

test('unit detail 3-state combat profile, radar, multi-form simulator, peers & villager eco facts', async ({ page }) => {
  // Longbowman 3-state mode toggle + Archer 6-axis radar
  await openRoute(page, '/unit/8', '#unit-core', { viewport: { width: 1280, height: 800 } });
  await modeBtn(page, '基础属性').focus();
  await page.keyboard.press('ArrowRight');
  await expect(modeBtn(page, '文明加成')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('#unit-core [data-stat="rng"] .ud-stat-val .num').first()).toHaveText('6');
  await modeBtn(page, '帝王满科技').click();
  await expect(page.locator('#unit-core [data-stat="atk"] .ud-stat-val .num').first()).toHaveText('10');

  // Long Swordsman tech URL sync + Japanese DPS + Blast Furnace civ pruning & reset
  await openRoute(page, '/unit/77?civ=Byzantines', '#unit-core');
  await modeBtn(page, '文明加成').click();
  await page.locator('[data-core-tech="67"]').click();
  await expect(page).toHaveURL(/#\/unit\/77\/Byzantines\/3\/67$/);
  await pickCiv(page, '#unitciv', 'Japanese');
  await expect(page.locator('[data-t="unit-core-dps"] .ud-dps-val .num')).toHaveText('6.67');
  await page.locator('[data-core-tech="75"]').click();
  await pickCiv(page, '#unitciv', 'Byzantines');
  await expect(page.locator('[data-t="unit-core-status"]')).toContainText(/已移除不适用的科技：鼓风炉/);
  await page.locator('[data-t="unit-core-reset"]').click();
  await expect(page).toHaveURL(/#\/unit\/77\/Byzantines\/3\/$/);

  // Multi-form child simulator (Bengalis Elite Ratha Melee 1740) & form back-link
  await openRoute(page, '/unit/1740?tab=sim', '#sim .simtab');
  await expect(page.locator('[data-t="sim-form-banner"]')).toContainText('主动切换 · 近战模式');
  await page.getByRole('radio', { name: '普通', exact: true }).click();
  await expect(page).toHaveURL(/#\/unit\/1738/);
  await page.locator('[data-t="sim-form-back"]').click();
  await expect(page).toHaveURL(/#\/unit\/1759\?tab=sim/);

  // Peers comparison & Villager gather baseline
  await openRoute(page, '/unit/8', '#unit-peers');
  const radios = page.locator('#unit-peers .upeers-opponent');
  await radios.nth(1).click();
  await expect(page.locator('[data-t="peers-duel-cta"]')).toHaveAttribute('href', /#\/duel\?/);

  await openRoute(page, '/unit/83', '#unit h1');
  const gatherRegion = page.getByRole('region', { name: '基准采集', exact: true });
  await expect(gatherRegion).toContainText(String(eco.villager.tasks.wood.workRate));
});

test('counters, reverse counter -> duel roundtrip, civ full-tech rank & responsive WCAG AA', async ({ page }) => {
  await openRoute(page, '/unit/93/Franks/3', '#unit h1', { viewport: { width: 1280, height: 900 } });
  await openCounterDetails(page);
  const panel = page.locator('#unit-reverse-counters');
  await pickAge(page, '#reverse-counter-age', '3');
  await pickCiv(page, '#reverse-counter-civ', 'Bohemians');
  const row = panel.locator('[data-reverse-row]').filter({ hasText: '火枪手' }).first();
  await row.locator('[data-t="reverse-counter-pk"]').click();
  await row.locator('[data-t="reverse-counter-open-duel"]').click();
  await expect(page).toHaveURL(/#\/duel\?a=93\.Franks\.3\.&b=5\.Bohemians\.3\.&m=1$/);
  await expect(page.locator('#duel-res .duel-win')).toContainText('B · 火枪手 获胜');
  await page.goBack();
  await expectAgeValue(page.locator('#reverse-counter-age'), '3');

  // Civ full-tech rank sorting, tech reverse-filter & PK handoff
  await openRoute(page, '/unit/2701', '#unit-civ-rank');
  const sec = page.locator('#unit-civ-rank');
  await sec.locator('.ucr-champ', { hasText: '总价最低' }).click();
  await expect(sec.locator('tbody tr.ucr-row').first()).toHaveAttribute('data-civ', 'Franks');
  await sec.locator('tr[data-civ="Saxons"] .ucr-sel-btn').click();
  await sec.locator('tr[data-civ="Franks"] .ucr-sel-btn').click();
  await sec.locator('[data-t="ucr-pk-go"]').click();
  await expect(page.locator('#duel')).toBeVisible();

  // Responsive & WCAG AA on Unit Detail
  await openRoute(page, '/unit/569', '#unit h1');
  await expectResponsiveClean(page, { scope: '#unit', widths: [390, 1280], themes: ['light', 'dark'], label: 'unit-detail' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectAxeClean(page, { include: '#unit', tags: AXE_TAGS, label: 'unit-detail axe' });
  await expectNoHorizontalOverflow(page);
});
