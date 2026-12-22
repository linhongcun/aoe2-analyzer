/**
 * Combat tools journey: /siege (Ram/Elephant/Houfnice/Citadels/Stone Wall/narrow budget fold),
 * /garrison-healing (Herbal Medicine 6x, Teutons free lock, Turks unavailable, Flemish Militia),
 * and /simulator (unit/civ/age/preset/share/reset, untrainable recovery & Ballistics scope).
 */
import {
  applyTheme,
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

async function assertPresetGeometry(page: Page, groupSelector: string, label: string) {
  const report = await page.evaluate((sel) => {
    const group = document.querySelector<HTMLElement>(sel);
    if (!group) return { missing: true, overflow: false, small: [] as string[] };
    const gr = group.getBoundingClientRect();
    const small: string[] = [];
    for (const btn of group.querySelectorAll<HTMLButtonElement>('button')) {
      const r = btn.getBoundingClientRect();
      if (r.width < 43.5 || r.height < 43.5) small.push(`${btn.textContent?.trim()}:${r.width.toFixed(1)}x${r.height.toFixed(1)}`);
    }
    return {
      missing: false,
      overflow: group.scrollWidth > group.clientWidth + 1 || gr.right > window.innerWidth + 1,
      small,
    };
  }, groupSelector);
  expect(report.missing, `${label} preset group exists`).toBe(false);
  expect(report.overflow, `${label} no overflow`).toBe(false);
  expect(report.small, `${label} hit targets >= 44x44`).toEqual([]);
}

test('/simulator & unit tab=sim: dynamic preset active state, aria-pressed, deep links, boundaries & keyboard', async ({ page }) => {
  await openRoute(page, '/simulator', '#simwork .simtab', { viewport: { width: 1280, height: 900 } });
  const group = page.locator('#simwork .simw-presets');
  const castleBtn = group.getByRole('button', { name: '城堡预设', exact: true });
  const impBtn = group.getByRole('button', { name: '帝王满科技', exact: true });
  const clearBtn = group.getByRole('button', { name: '清空', exact: true });
  const status = page.locator('[data-t="simw-preset-status"]');
  const sub = page.locator('[data-t="sim-compare-context"]');
  const live = page.locator('[data-t="simw-diff-status"]');

  // Cold open: no preset active, clear has no aria-pressed, no initial live announce
  await expect(group).toHaveAttribute('aria-describedby', 'simw-preset-status');
  await expect(castleBtn).toHaveAttribute('aria-pressed', 'false');
  await expect(impBtn).toHaveAttribute('aria-pressed', 'false');
  await expect(clearBtn).not.toHaveAttribute('aria-pressed');
  await expect(status).toContainText('未选科技');
  await expect(sub).toContainText('法兰克 · 帝王时代 · 未选科技。较基础包含已计入的文明和团队效果。');
  await expect(live).toHaveText('');

  // Imperial -> Castle -> Clear -> Clear (idempotent) -> Forging -> Imp minus Blast Furnace & Husbandry -> re-check
  await impBtn.click();
  await expect(impBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(castleBtn).toHaveAttribute('aria-pressed', 'false');
  await expect(status).toContainText('帝王满科技');
  await expect(sub).toContainText('法兰克 · 帝王满科技。较基础包含已计入的文明和团队效果。');
  await expect(live).toContainText('当前配置，帝王满科技。本次差额：帝王满科技');

  // Idempotent repeat does not re-announce config prefix
  await impBtn.click();
  await expect(live).not.toContainText('当前配置，帝王满科技。');

  // Keyboard Enter keeps focus on trigger button
  await castleBtn.focus();
  await page.keyboard.press('Enter');
  await expect(castleBtn).toBeFocused();
  await expect(castleBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(impBtn).toHaveAttribute('aria-pressed', 'false');
  await expect(status).toContainText('城堡预设');
  await expect(sub).toContainText('法兰克 · 城堡预设。');

  await clearBtn.focus();
  await page.keyboard.press('Space');
  await expect(clearBtn).toBeFocused();
  await expect(castleBtn).toHaveAttribute('aria-pressed', 'false');
  await expect(impBtn).toHaveAttribute('aria-pressed', 'false');
  await expect(status).toContainText('未选科技');
  await expect(page).toHaveURL(/age=3&techs=$/);

  const techInput = (name: string) =>
    page.locator('#simwork .simt', { has: page.getByRole('link', { name, exact: true }) }).locator('input');
  await techInput('锻造').check();
  await expect(status).toContainText('自选 1 项');
  await expect(sub).toContainText('法兰克 · 城堡时代 · 自选 1 项。');

  await impBtn.click();
  await techInput('鼓风炉').uncheck();
  await expect(status).toContainText('自选 6 项');
  await techInput('畜牧').uncheck();
  await expect(status).toContainText('自选 5 项');
  await expect(impBtn).toHaveAttribute('aria-pressed', 'false');
  await techInput('鼓风炉').check();
  await techInput('畜牧').check();
  await expect(impBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(status).toContainText('帝王满科技');

  // AC2: Dual 5-item deep links, reload & browser back
  await openRoute(page, '/simulator?u=38&civ=Franks&age=3&techs=39,67,68,81,82', '[data-t="simw-preset-status"]');
  await expect(castleBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(impBtn).toHaveAttribute('aria-pressed', 'false');
  await expect(status).toContainText('城堡预设');
  await page.reload();
  await expect(castleBtn).toHaveAttribute('aria-pressed', 'true');

  await openRoute(page, '/simulator?u=38&civ=Franks&age=4&techs=67,68,80,81,82', '[data-t="simw-preset-status"]');
  await expect(castleBtn).toHaveAttribute('aria-pressed', 'false');
  await expect(impBtn).toHaveAttribute('aria-pressed', 'false');
  await expect(status).toContainText('自选 5 项');
  await page.goBack();
  await expect(castleBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(status).toContainText('城堡预设');

  // AC3: Zero-tech guards, same-set cross-age & untrainable
  await openRoute(page, '/simulator?u=422&civ=Cumans&age=4&techs=', '[data-t="simw-preset-status"]');
  await expect(status).toContainText('无可选科技');
  await expect(impBtn).toHaveAttribute('aria-pressed', 'false');

  await openRoute(page, '/simulator?u=13&civ=Franks&age=2&techs=', '[data-t="simw-preset-status"]');
  await expect(group.getByRole('button', { name: '封建预设', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await expect(status).toContainText('未选科技');

  await openRoute(page, '/simulator?u=279&civ=Franks&age=3&techs=', '[data-t="simw-preset-status"]');
  await expect(castleBtn).toHaveAttribute('aria-pressed', 'false');
  await expect(status).toContainText('未选科技');

  await openRoute(page, '/simulator?u=83&civ=Hindustanis&age=3&techs=22,213,249', '[data-t="simw-preset-status"]');
  await expect(castleBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(impBtn).toHaveAttribute('aria-pressed', 'false');
  await pickAge(page, '#simage', '4');
  await expect(castleBtn).toHaveAttribute('aria-pressed', 'false');
  await expect(impBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(status).toContainText('帝王满科技');

  await openRoute(page, '/simulator?u=38&civ=Aztecs', '[data-t="simw-untrainable"]');
  await expect(status).toContainText('该文明无法训练');
  await expect(impBtn).toBeDisabled();
  await expect(castleBtn).toBeDisabled();
  await expect(clearBtn).toBeDisabled();
  await expect(impBtn).toHaveAttribute('aria-pressed', 'false');

  // Responsive & Axe on preset group (light/dark, 360/390/1280)
  await openRoute(page, '/simulator?u=38&civ=Franks&age=3&techs=39,67,68,81,82', '[data-t="simw-preset-status"]');
  for (const theme of ['light', 'dark'] as const) {
    await applyTheme(page, theme);
    for (const width of [360, 390, 1280] as const) {
      await page.setViewportSize({ width, height: width === 1280 ? 900 : 844 });
      await expectNoHorizontalOverflow(page, `sim-presets@${width}-${theme}`);
      await assertPresetGeometry(page, '#simwork .simw-presets', `sim-presets@${width}-${theme}`);
      await expectAxeClean(page, { include: '#simwork .simw-presets', tags: AXE_TAGS, label: `sim-presets axe ${width}-${theme}` });
    }
  }

  // AC4: Unit detail tab=sim uses shared SimPanel with same dynamic state rules
  await openRoute(page, '/unit/38?civ=Franks&tab=sim', '#sim .simp-presets', { viewport: { width: 390, height: 844 } });
  const unitGroup = page.locator('#sim .simp-presets');
  const unitStatus = unitGroup.locator('[data-t="simp-preset-status"]');
  await expect(unitGroup).toHaveAttribute('aria-describedby', 'simp-preset-status');
  await expect(unitStatus).toHaveAttribute('role', 'status');
  await expect(unitGroup.getByRole('button', { name: '清空', exact: true })).not.toHaveAttribute('aria-pressed');
  await expect(unitGroup.getByRole('button', { name: '帝王满科技', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await expect(unitStatus).toContainText('未选科技');
  await unitGroup.getByRole('button', { name: '帝王满科技', exact: true }).click();
  await expect(unitGroup.getByRole('button', { name: '帝王满科技', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(unitStatus).toContainText('帝王满科技');
  await page.locator('#sim label.simt', { has: page.getByRole('link', { name: '畜牧', exact: true }) }).locator('input').uncheck();
  await expect(unitGroup.getByRole('button', { name: '帝王满科技', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await expect(unitStatus).toContainText('自选 6 项');
  await unitGroup.getByRole('button', { name: '城堡预设', exact: true }).click();
  await expect(unitGroup.getByRole('button', { name: '城堡预设', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await unitGroup.getByRole('button', { name: '清空', exact: true }).click();
  await expect(unitStatus).toContainText('未选科技');
  await assertPresetGeometry(page, '#sim .simp-presets', 'unit-sim@390');
  await expectAxeClean(page, { include: '#sim .simp-presets', tags: AXE_TAGS, label: 'unit-sim presets axe' });
});
