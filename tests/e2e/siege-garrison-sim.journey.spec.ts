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
  test,
  withIsolatedPage,
  type Page,
} from './helpers/journey';
import { assertAllStatIconConsumersAndCostBaseline, assertSimConfigCardAlignment } from './helpers/simLayoutAndIcons';
import { expectCompoundShellStates, expectEditableFormFields, expectInvalidFieldStyle, expectStepBadges } from './helpers/toolForms';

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

  // Imperial-only unit -> Castle unit keeps explicit/current attacker & defender age (issue 2613)
  await openRoute(page, '/siege?unit=36&n=1&bldg=82', '[data-testid="siege-attacker-age-lock"]');
  await page.locator('#siege-unit').click();
  const unitDialog = page.getByRole('dialog', { name: '攻城单位', exact: true });
  await unitDialog.getByRole('combobox').fill('装甲战象'); await unitDialog.locator('[role="option"][data-unit="1744"]').click();
  expect(hashParams(page).get('aage')).toBe('4');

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
  await expect(page.locator('#sim .simt', { has: page.getByRole('link', { name: '弹道学', exact: true }) }).locator('[data-t="sim-scope-note"]')).toContainText('仅蓄力远程攻击适用');
  await openRoute(page, '/unit/5?tab=sim&civ=Italians', '#sim');
  await expect(page.locator('#sim .simt', { has: page.getByRole('link', { name: '弹道学', exact: true }) })).toHaveCount(0);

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
  await page.locator('#sim .simt', { has: page.getByRole('link', { name: '畜牧', exact: true }) }).locator('label input').uncheck();
  await expect(unitGroup.getByRole('button', { name: '帝王满科技', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await expect(unitStatus).toContainText('自选 6 项');
  await unitGroup.getByRole('button', { name: '城堡预设', exact: true }).click();
  await expect(unitGroup.getByRole('button', { name: '城堡预设', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await unitGroup.getByRole('button', { name: '清空', exact: true }).click();
  await expect(unitStatus).toContainText('未选科技');
  await assertPresetGeometry(page, '#sim .simp-presets', 'unit-sim@390');
  await expectAxeClean(page, { include: '#sim .simp-presets', tags: AXE_TAGS, label: 'unit-sim presets axe' });
});

async function measureControlBorder(page: Page, selector: string, pseudo?: '::before') {
  return page.evaluate(
    ({ sel, ps }) => {
      const parse = (s: string): [number, number, number, number] => {
        const m = s.match(/rgba?\(([^)]+)\)/);
        if (!m) return [255, 255, 255, 0];
        const parts = m[1]!.replace(/\//g, ' ').split(/[\s,]+/).filter(Boolean).map(Number);
        return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0, parts[3] ?? 1];
      };
      const blend = (fg: number[], bg: number[]) => {
        const a = fg[3] ?? 1;
        return [0, 1, 2].map((i) => fg[i]! * a + bg[i]! * (1 - a)).concat(1);
      };
      const lum = (c: number[]) => {
        const ch = c.slice(0, 3).map((v) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
      };
      const ratio = (a: number[], b: number[]) => {
        const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
        return (hi! + 0.05) / (lo! + 0.05);
      };
      const el = document.querySelector<HTMLElement>(sel);
      if (!el) throw new Error(`Missing ${sel}`);
      const st = getComputedStyle(el, ps);
      const chain: number[][] = [];
      let cur: HTMLElement | null = el;
      while (cur) {
        const bg = parse(getComputedStyle(cur).backgroundColor);
        if (bg[3] > 0) chain.unshift(bg);
        if (bg[3] >= 1) break;
        cur = cur.parentElement;
      }
      const rootBg = chain.reduce((acc, c) => blend(c, acc), [255, 255, 255, 1]);
      const border = parse(st.borderTopColor);
      const ownBg = parse(st.backgroundColor);
      const fill = ownBg[3] > 0 ? blend(ownBg, rootBg) : rootBg;
      const rect = el.getBoundingClientRect();
      return {
        ratioOuter: ratio(border, rootBg),
        ratioInner: ratio(border, fill),
        borderStyle: st.borderTopStyle,
        borderWidth: st.borderTopWidth,
        borderRadius: st.borderTopLeftRadius,
        width: rect.width,
        height: rect.height,
        cursor: getComputedStyle(el).cursor,
        opacity: getComputedStyle(el).opacity,
      };
    },
    { sel: selector, ps: pseudo },
  );
}

test('checkbox contrast, shapes, disabled feedback & anti-misclick separation across themes', async ({ page }) => {
  for (const theme of ['light', 'dark'] as const) {
    // A1: Market guilds unchecked vs disabled
    await openRoute(page, '/market', '#market-guilds-a', { viewport: { width: 1280, height: 900 }, theme });
    const mkt = await measureControlBorder(page, '#market-guilds-a', '::before');
    expect(mkt.ratioOuter, `market ${theme} outer`).toBeGreaterThanOrEqual(3);
    expect(mkt.ratioInner, `market ${theme} inner`).toBeGreaterThanOrEqual(3);
    expect(mkt.borderRadius).toBe('4px');
    expect(mkt.borderStyle).toBe('solid');
    await pickCiv(page, '#market-civ-a', 'Saracens');
    await expect(page.locator('#market-guilds-a')).toBeDisabled();
    const mktDis = await measureControlBorder(page, '#market-guilds-a', '::before');
    expect(mktDis.borderStyle).toBe('dashed');
    expect(mktDis.cursor).toBe('not-allowed');

    // A2: Relic Grand Trunk Road
    await openRoute(page, '/relic-income?v=1&civ=Hindustanis&count=1&minutes=10&target=0&gtr=0&atheism=none', '#relic-grand-trunk-road', { viewport: { width: 1280, height: 900 }, theme });
    const rel = await measureControlBorder(page, '#relic-grand-trunk-road', '::before');
    expect(rel.ratioOuter, `relic ${theme} outer`).toBeGreaterThanOrEqual(3);
    expect(rel.borderRadius).toBe('4px');
    expect(rel.opacity).toBe('1');

    // A3: Standalone simulator check box + 8px/24px gap
    await openRoute(page, '/simulator', '#simwork .simw-check-box', { viewport: { width: 1280, height: 900 }, theme });
    const sim = await measureControlBorder(page, '#simwork .simw-check-box');
    expect(sim.ratioOuter, `sim ${theme} outer`).toBeGreaterThanOrEqual(3);
    expect(sim.borderRadius).toBe('4px');
    expect(sim.borderStyle).toBe('solid');
    const simDesktopGap = await page.locator('#simwork .simw-tech-main').first().evaluate((el) => {
      const w = el.querySelector('.simw-check-wrap')!.getBoundingClientRect();
      const l = el.querySelector('.simw-tech-link')!.getBoundingClientRect();
      return l.left - w.right;
    });
    expect(simDesktopGap, `sim desktop gap ${theme}`).toBeGreaterThanOrEqual(7.5);
    await page.setViewportSize({ width: 360, height: 844 });
    const simMobileGap = await page.locator('#simwork .simw-tech-main').first().evaluate((el) => {
      const w = el.querySelector('.simw-check-wrap')!.getBoundingClientRect();
      const l = el.querySelector('.simw-tech-link')!.getBoundingClientRect();
      return l.left - w.right;
    });
    expect(simMobileGap, `sim mobile gap ${theme}`).toBeGreaterThanOrEqual(23.5);
    await expectNoHorizontalOverflow(page, `sim-check@360-${theme}`);

    // A4: Formations steady production tech box
    await openRoute(page, '/formations?civ=Franks&age=4&route=franks-paladin-skirmisher', '[data-testid="fm-steady-techs"]', { viewport: { width: 1280, height: 900 }, theme });
    await page.locator('[data-testid="fm-steady-techs"] > summary').click();
    const firstChecked = page.locator('[data-testid="fm-steady-techs"] button[aria-checked="true"]').first();
    const checkedTestId = await firstChecked.getAttribute('data-testid');
    const checkedTech = page.getByTestId(checkedTestId!);
    await expect(checkedTech).toBeEnabled();
    await checkedTech.click();
    await expect(checkedTech).toHaveAttribute('aria-checked', 'false');
    await expect(checkedTech).toBeEnabled();
    const fms = await page.locator('[data-testid="fm-steady-techs"] button[aria-checked="false"] .fm-steady-tech-box').first().evaluate((el) => {
      const st = getComputedStyle(el);
      return { bw: st.borderTopWidth, bs: st.borderTopStyle, br: st.borderTopLeftRadius, bc: st.borderTopColor };
    });
    expect(fms.bs).toBe('solid');
    expect(fms.bw).toBe('2px');
    expect(fms.br).toBe('4px');
    const uncheckedSel = '[data-testid="fm-steady-techs"] button[aria-checked="false"] .fm-steady-tech-box';
    expect((await measureControlBorder(page, uncheckedSel)).ratioOuter, `fm-steady ${theme}`).toBeGreaterThanOrEqual(3);

    // A5 & A6: Unit 569 square tech filter AND vs round A/B PK slots
    await openRoute(page, '/unit/569', '[data-t="ucr-tech-filter"]', { viewport: { width: 1280, height: 900 }, theme });
    const ucrBox = await measureControlBorder(page, '.ucr-tf-check');
    expect(ucrBox.ratioOuter, `ucr-tf ${theme}`).toBeGreaterThanOrEqual(3);
    expect(ucrBox.borderRadius).toBe('4px');
    const ucrCircle = await measureControlBorder(page, '.ucr-sel-btn:not(.is-a):not(.is-b) .ucr-circle');
    expect(ucrCircle.ratioOuter, `ucr-circle ${theme}`).toBeGreaterThanOrEqual(3);
    expect(parseFloat(ucrCircle.borderRadius)).toBeGreaterThanOrEqual(12);
    const selBtns = page.locator('.ucr-table--desktop .ucr-sel-btn');
    await selBtns.nth(0).click();
    await selBtns.nth(1).click();
    const fullInfo = await measureControlBorder(page, '.ucr-table--desktop .ucr-sel-btn.is-full .ucr-circle');
    expect(fullInfo.borderStyle).toBe('dashed');
    expect(await page.locator('.ucr-table--desktop .ucr-sel-btn.is-full').first().evaluate((el) => getComputedStyle(el).cursor)).toBe('not-allowed');
  }

  // Embedded SimPanel: 20x20 native checkbox, 44x44 targets, midpoint does not toggle or navigate
  await openRoute(page, '/unit/569?tab=sim&civ=Franks&age=4', '#sim .simt.sim-embed', { viewport: { width: 390, height: 844 }, theme: 'light' });
  const row = page.locator('#sim .simt.sim-embed', { has: page.getByRole('link', { name: '锻造', exact: true }) }).first();
  await row.scrollIntoViewIfNeeded();
  const geom = await row.evaluate((el) => {
    const lbl = el.querySelector<HTMLElement>('.sim-check')!;
    const inp = el.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    const lnk = el.querySelector<HTMLAnchorElement>('.sim-embed-link')!;
    const lr = lbl.getBoundingClientRect(), ir = inp.getBoundingClientRect(), kr = lnk.getBoundingClientRect();
    const midX = (lr.right + kr.left) / 2, midY = (lr.top + lr.bottom) / 2;
    const midHit = document.elementFromPoint(midX, midY);
    return {
      lw: lr.width, lh: lr.height, iw: ir.width, ih: ihOf(ir), kw: kr.width, kh: kr.height,
      gap: kr.left - lr.right, midInsideLabel: lbl.contains(midHit), midInsideLink: lnk.contains(midHit),
      midX, midY,
    };
    function ihOf(r: DOMRect) { return r.height; }
  });
  expect(geom.lw).toBeGreaterThanOrEqual(44);
  expect(geom.lh).toBeGreaterThanOrEqual(44);
  expect(geom.iw).toBeCloseTo(20, 0);
  expect(geom.ih).toBeCloseTo(20, 0);
  expect(geom.kw).toBeGreaterThanOrEqual(44);
  expect(geom.kh).toBeGreaterThanOrEqual(44);
  expect(geom.gap).toBeGreaterThanOrEqual(23.5);
  expect(geom.midInsideLabel).toBe(false);
  expect(geom.midInsideLink).toBe(false);
  const urlBefore = page.url();
  const checkedBefore = await row.locator('input[type="checkbox"]').isChecked();
  await page.mouse.click(geom.midX, geom.midY);
  expect(page.url()).toBe(urlBefore);
  expect(await row.locator('input[type="checkbox"]').isChecked()).toBe(checkedBefore);
  await row.locator('.sim-embed-link').click();
  await expect(page).toHaveURL(/#\/tech\//);

  // Market functional regression: Britons 30%->15%, gap 121->47 gold, B unaffected
  await openRoute(page, '/market', '#market-guilds-a', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expect(page.getByTestId('market-summary-0')).toContainText('有效费率 30%');
  await expect(page.locator('.market-compare')).toContainText('121');
  await page.locator('#market-guilds-a').focus();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('market-summary-0')).toContainText('有效费率 15%');
  await expect(page.locator('.market-next-compare')).toContainText('47');
  await expect(page.locator('.market-next-compare')).toContainText('121');
});

test('/siege dark theme AgePicker pills add text-2 border on budget subcard', async ({ page }) => {
  await openRoute(page, '/siege?unit=1744&n=1&bldg=82&civ=Gurjaras&bage=4', '[data-testid="sbg-era-view"]', { viewport: { width: 1280, height: 900 }, theme: 'dark', waitFonts: true });
  const info = await page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--color-selected)';
    document.body.appendChild(probe);
    const selectedBg = getComputedStyle(probe).color;
    probe.style.color = 'var(--color-on-selected)';
    const onSelected = getComputedStyle(probe).color;
    probe.style.color = 'var(--color-text-2)';
    const text2 = getComputedStyle(probe).color;
    probe.remove();
    const eraOn = document.querySelector<HTMLButtonElement>('[data-testid="sbg-era-view"] .agep-radio.is-on')!;
    const atkOn = document.querySelector<HTMLButtonElement>('[data-testid="siege-attacker-age"] .agep-radio.is-on')!;
    return {
      selectedBg, onSelected, text2,
      era: { bg: getComputedStyle(eraOn).backgroundColor, color: getComputedStyle(eraOn).color, border: getComputedStyle(eraOn).borderTopColor, radius: parseFloat(getComputedStyle(eraOn).borderTopLeftRadius) },
      atk: { bg: getComputedStyle(atkOn).backgroundColor, color: getComputedStyle(atkOn).color, shadow: getComputedStyle(atkOn).boxShadow },
    };
  });
  expect(info.era).toMatchObject({ bg: info.selectedBg, color: info.onSelected, border: info.text2 });
  expect(info.era.radius).toBeGreaterThanOrEqual(99);
  expect(info.atk).toEqual({ bg: info.selectedBg, color: info.onSelected, shadow: 'none' });
});

test('/simulator config card alignment, 901px popover bounds, conditional row & keyboard table scroll', async ({ page }) => {
  await assertSimConfigCardAlignment(page);
});

test('all five StatIcon consumers, Jurchens Castle real regen & OrderedCost inline baseline', async ({ page }) => {
  await assertAllStatIconConsumersAndCostBaseline(page);
});

test('tool form surfaces, step badges & healing 26->25 conditional alert across themes', async ({ page }) => {
  const franksLink = '/garrison-healing?hv=1&b=82&civ=Franks&age=3&u=83&entry=enter&techs=&current=10&target=25';
  for (const theme of ['light', 'dark'] as const) {
    for (const width of [1280, 390, 360] as const) {
      await openRoute(page, franksLink, '#healing-result-title', { viewport: { width, height: 844 }, theme });
      if (width < 1024) {
        const toggle = page.getByTestId('healing-conditions-toggle');
        if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
      }
      await expectStepBadges(page, ['1', '2', '3'], `healing@${width}-${theme}`);
      await expectEditableFormFields(page, '.healing-fields :is(select, input:not([type="checkbox"]), .cp-trigger)', `healing@${width}-${theme}`);
      await expect(page.locator('#healing-current-hp')).toHaveValue('10');
      await expect(page.locator('#healing-target-hp')).toHaveValue('25');
      await expectNoHorizontalOverflow(page, `healing@${width}-${theme}`);
    }
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  const targetHp = page.locator('#healing-target-hp');
  await targetHp.fill('26');
  await expect(targetHp).toHaveAttribute('aria-invalid', 'true');
  await expect(targetHp).toHaveAttribute('aria-describedby', /healing-error-target-hp/);
  await expect(page.locator('#healing-error-target-hp .ic')).toBeVisible();
  await expectInvalidFieldStyle(page, '#healing-target-hp', 'healing target hp invalid');
  await expect(page.getByRole('alert')).toHaveCount(1);
  await targetHp.fill('25');
  await expect(targetHp).not.toHaveAttribute('aria-invalid');
  await expect(targetHp).not.toHaveAttribute('aria-describedby');
  await expect(page.getByRole('alert')).toHaveCount(0);

  await openRoute(page, '/siege', '#siege-unit', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expectStepBadges(page, ['1', '2'], 'siege steps');
  await expectEditableFormFields(page, '.siege-page :is(#siege-unit, #siege-civ, #siege-building, #siege-defender-civ, .siege-step-input, .sbg-input-wrap)', 'siege fields');
  await expectCompoundShellStates(page, '#sbg-budget', '.sbg-input-wrap:has(#sbg-budget)', '500', 'siege budget shell');

  await openRoute(page, '/simulator', '#simunit', { viewport: { width: 1280, height: 900 }, theme: 'dark' });
  await expectStepBadges(page, ['1', '2'], 'simulator steps');
  await expectEditableFormFields(page, '#simwork .simw-config .cp-trigger', 'simulator triggers');

  await openRoute(page, '/relic-income', '#relic-civ', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expectStepBadges(page, ['1', '2', '3'], 'relic steps');
  await expectEditableFormFields(page, '.relic-settings :is(#relic-civ, #relic-count, #relic-minutes, #relic-target, #relic-atheism)', 'relic fields');
  expect(await page.locator('#relic-atheism').evaluate((el) => getComputedStyle(el).paddingRight)).toBe('36px');
  await openRoute(page, '/duel', '#duel-compare-edit-a', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  await page.locator('#duel-compare-edit-a').click();
  expect(await page.locator('#duel .duel-pickers .cp-trigger').evaluateAll((els) => els.slice(0, 4).map((el) => getComputedStyle(el).fontSize))).toEqual(['15px', '15px', '15px', '15px']);

  await openRoute(page, '/market', '#market-civ-a', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expectStepBadges(page, [], 'market has no step badges');
  await expectEditableFormFields(page, '.market-editor :is(select, input:not([type="checkbox"]), .cp-trigger)', 'market fields');
});
