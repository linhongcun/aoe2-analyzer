/**
 * Combat tools journey: /siege (Ram/Elephant/Houfnice/Citadels/Stone Wall/narrow budget fold),
 * /garrison-healing (Herbal Medicine 6x, Teutons free lock, Turks unavailable, Flemish Militia),
 * and /simulator (unit/civ/age/preset/share/reset, untrainable recovery & Ballistics scope).
 */
import {
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectResponsiveClean,
  hashParams,
  openRoute,
  pickAge,
  pickCiv,
  pickUnitOption,
  test,
  withIsolatedPage,
  type Page,
} from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

const healHash = (patch: Record<string, string> = {}) =>
  '/garrison-healing?' +
  new URLSearchParams({
    hv: '1',
    b: '109',
    civ: 'Britons',
    age: '3',
    u: '83',
    entry: 'enter',
    techs: '',
    current: '10',
    target: '25',
    ...patch,
  }).toString();

async function pickSimUnit(page: Page, query: string, unitId: number) {
  await page.locator('#simunit').click();
  const dialog = page.getByRole('dialog', { name: '单位', exact: true });
  await dialog.getByRole('combobox').fill(query);
  await dialog.locator(`[role="option"][data-unit="${unitId}"]`).click();
  await expect(dialog).toHaveCount(0);
}

test('/siege: Ram/Castle baseline, age separation, Houfnice/Citadels, Stone Wall & narrow budget fold', async ({ page }) => {
  await openRoute(page, '/siege?unit=1258&n=1&bldg=82', '[data-testid="siege-hits"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('siege-hits')).toHaveText(/^34(?:\s*下)?$/);
  await expect(page.getByTestId('siege-game-seconds')).toHaveText(/^165(?:\.0+)?(?:\s*游戏秒)?$/);

  await openRoute(page, '/siege?unit=1744&n=1&bldg=82&civ=Gurjaras&techs=67%2C68&bage=4', '[data-testid="siege-shot-damage"]');
  await expect(page.getByTestId('siege-shot-damage')).toHaveText('111.9');
  await page.getByTestId('siege-attacker-age').getByRole('radio', { name: '帝王', exact: true }).click();
  await expect(page.getByTestId('siege-shot-damage')).toHaveText('117.9');
  expect(hashParams(page).get('aage')).toBe('4');

  // Imperial-only unit -> Castle unit resets aage; Danes tech trimming
  await openRoute(page, '/siege?unit=36&n=1&bldg=82', '[data-testid="siege-attacker-age-lock"]');
  await pickUnitOption(page, '#siege-unit', '1744');
  expect(hashParams(page).get('aage')).toBeNull();

  // Houfnice + Persians Citadels & Stone Wall tech pruning
  await openRoute(page, '/siege?unit=1709&n=1&bldg=82&civ=Bohemians&armor=50%2C51&techs=377', '[data-testid="siege-hits"]');
  await pickCiv(page, '#siege-defender-civ', 'Persians');
  const defTechs = page.getByTestId('siege-defender-techs');
  await defTechs.getByRole('checkbox', { name: /围墙/ }).check();
  await defTechs.getByRole('checkbox', { name: /堡垒/ }).check();
  await expect(page.getByTestId('siege-shot-damage')).toHaveText('254.5');
  await page.getByLabel('目标建筑', { exact: true }).selectOption('117');
  await expect(defTechs.getByRole('checkbox', { name: /围墙/ })).toHaveCount(0);

  // 390px narrow budget fold shows top 5 then expands to 27
  await openRoute(page, '/siege', '[data-testid="sbg-cards"]', { viewport: { width: 390, height: 844 } });
  const cards = page.getByTestId('sbg-cards');
  await expect(cards.locator('[data-testid="sbg-card"]')).toHaveCount(5);
  await page.getByTestId('sbg-fold-toggle').click();
  await expect(cards.locator('[data-testid="sbg-card"]')).toHaveCount(27);
  await expectNoHorizontalOverflow(page);
  await expectAxeClean(page, { include: 'main .pane', tags: AXE_TAGS, label: 'siege axe' });
});

test('/garrison-healing: Herbal Medicine 6x, Teutons/Turks rules, draft isolation & Flemish Militia', async ({ page }) => {
  await openRoute(page, '/garrison-healing', '[data-testid="healing-result"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('healing-seconds')).toHaveText('150 游戏秒');

  await openRoute(page, healHash(), '[data-testid="healing-before"]');
  const herbal = page.getByRole('checkbox', { name: /^草药/ });
  await herbal.check();
  await expect(page.getByTestId('healing-seconds')).toHaveText('25 游戏秒');

  await openRoute(page, healHash({ civ: 'Teutons' }), '[data-testid="healing-seconds"]');
  await expect(herbal).toBeChecked();
  await expect(herbal).toBeDisabled();

  await openRoute(page, healHash({ civ: 'Turks' }), '[data-testid="healing-after"]');
  await expect(herbal).toHaveCount(0);

  await openRoute(page, healHash({ current: '25', target: '25' }), '[data-testid="healing-result"]');
  await expect(page.getByTestId('healing-result')).toHaveAttribute('data-status', 'complete');

  await openRoute(page, healHash({ b: '12', civ: 'Burgundians', age: '3', u: '1699', entry: 'created', current: '10', target: '55' }), '[data-testid="healing-seconds"]');
  await expect(page.getByTestId('healing-seconds')).toHaveText('90 游戏秒');

  for (const width of [360, 390, 1280] as const) {
    await page.setViewportSize({ width, height: 900 });
    await expectNoHorizontalOverflow(page, `garrison-healing@${width}`);
  }
  await expectAxeClean(page, { include: 'main .pane', tags: AXE_TAGS, label: 'garrison-healing axe' });
});

test('/simulator: tech toggle, share roundtrip, unit/civ pruning, Konnik form, error recovery & Ballistics scope', async ({
  page,
  context,
  browser,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openRoute(page, '/simulator', '#simwork .simtab', { viewport: { width: 1280, height: 900 } });
  await page.locator('#simwork .simt', { has: page.getByRole('link', { name: '锻造', exact: true }) }).locator('input').check();
  await expect(page.locator('#simwork .simtab tr', { hasText: '攻击力' })).toContainText('11');

  await page.getByRole('button', { name: '复制链接', exact: true }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain('/simulator/?u=38&civ=Franks&age=4&techs=67');
  await withIsolatedPage(browser, async (fresh) => {
    const resp = await fresh.goto(copied);
    expect(resp?.status()).toBe(200);
    await expect(fresh.locator('#simwork .simtab tr', { hasText: '攻击力' })).toContainText('11');
  });

  // Switch Knight -> Archer prunes Forging; Britons Castle/Imperial preset & clear
  await pickSimUnit(page, '步弓手', 4);
  await expect(page.locator('[data-t="simw-notice"]')).toHaveText('已取消 1 项不适用的科技：锻造。');
  await pickCiv(page, '#simciv', 'Britons');
  await pickAge(page, '#simage', '3');
  await page.locator('#simwork .simw-presets').getByRole('button', { name: '帝王满科技', exact: true }).click();
  await expect(page.locator('#simwork .simtab tr', { hasText: '射程' }).locator('b')).toHaveText('10');
  await page.locator('#simwork .simw-presets').getByRole('button', { name: '清空', exact: true }).click();
  await expect(page.locator('#simwork .sim-summary-title')).toContainText('0 项');

  // Konnik dismount form & reset
  await pickSimUnit(page, '保加利亚骑兵', 1225);
  await page.getByRole('radiogroup', { name: '单位形态', exact: true }).getByRole('radio', { name: '下马步兵' }).click();
  await expect(page.locator('[data-t="sim-form-cost-note"]')).toContainText('无独立训练造价');
  await page.getByRole('button', { name: '重置', exact: true }).click();
  await expect(page).toHaveURL(/#\/simulator$/);

  // Unknown unit & untrainable civ recovery
  await openRoute(page, '/simulator?u=999999', '[role="alert"]');
  await page.getByRole('button', { name: '回到默认示例（骑士 · 法兰克）', exact: true }).click();
  await expect(page.locator('#simwork .simtab')).toBeVisible();

  await openRoute(page, '/simulator?u=38&civ=Aztecs', '[data-t="simw-untrainable"]');
  await page.getByRole('button', { name: '切换至可训练文明（法兰克）', exact: true }).click();
  await expect(page.locator('#simwork .simtab')).toBeVisible();

  // Ballistics scope: Saxons Huskarl charge-only, Italians HC excluded
  await openRoute(page, '/unit/2705?tab=sim&civ=Saxons', '#sim');
  await expect(page.locator('#sim label.simt', { hasText: '弹道学' }).locator('[data-t="sim-scope-note"]')).toContainText('仅蓄力远程攻击适用');
  await openRoute(page, '/unit/5?tab=sim&civ=Italians', '#sim');
  await expect(page.locator('#sim label.simt', { hasText: '弹道学' })).toHaveCount(0);

  await openRoute(page, '/simulator', '#simwork .simtab');
  await expectResponsiveClean(page, { scope: '#simwork', widths: [360, 1280], themes: ['light', 'dark'], label: 'simulator' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectAxeClean(page, { include: '#simwork', tags: AXE_TAGS, label: 'simulator axe' });
});
