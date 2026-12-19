/**
 * Units journey: 163-series catalog filters/pinyin/aliases/dup-names/confusables,
 * unit detail 3-state combat profile & radar, multi-form anchor & simulator handoff,
 * counter summaries & reverse counter -> duel roundtrip, civ rank sorting & WCAG AA.
 */
import eco from '../../data/game/eco.json' with { type: 'json' };
import units from '../../data/game/units.json' with { type: 'json' };
import {
  applyTheme,
  expect,
  expectAgeValue,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectResponsiveClean,
  expectTouchTargets,
  hashParams,
  nextFrames,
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

interface UnitFilterRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface UnitFilterGeometry {
  primary: UnitFilterRect & { display: string };
  civPick: UnitFilterRect & { minWidth: string };
  civ: UnitFilterRect;
  role: UnitFilterRect;
  toggle: UnitFilterRect;
  nameText: string;
  nameLines: number;
  nameClientWidth: number;
  nameScrollWidth: number;
  smallVisible: boolean;
  iconWidth: number;
  iconHeight: number;
}

async function readUnitFilterGeometry(page: Page): Promise<UnitFilterGeometry> {
  return page.evaluate(() => {
    const must = (selector: string): HTMLElement => {
      const el = document.querySelector<HTMLElement>(selector);
      if (!el) throw new Error(`missing ${selector}`);
      return el;
    };
    const rect = (el: HTMLElement) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    };
    const lineCount = (el: HTMLElement) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const lines: { top: number; bottom: number }[] = [];
      for (const r of [...range.getClientRects()].filter((item) => item.width > 0 && item.height > 0)) {
        if (!lines.some((line) => r.top < line.bottom - 2 && r.bottom > line.top + 2)) lines.push({ top: r.top, bottom: r.bottom });
      }
      return lines.length;
    };
    const primary = must('#units .unit-filters-primary');
    const civPick = must('#units .unit-filters-primary > .civpick');
    const civ = must('#uciv');
    const role = must('#urole');
    const toggle = must('#units .cat-filter-toggle');
    const name = must('#uciv .cp-name');
    const icon = document.querySelector<HTMLElement>('#uciv :is(.ico, .cp-noico)');
    const iconRect = icon?.getBoundingClientRect();
    const small = name.querySelector('small');
    return {
      primary: { ...rect(primary), display: getComputedStyle(primary).display },
      civPick: { ...rect(civPick), minWidth: getComputedStyle(civPick).minWidth },
      civ: rect(civ),
      role: rect(role),
      toggle: rect(toggle),
      nameText: name.innerText.trim(),
      nameLines: lineCount(name),
      nameClientWidth: name.clientWidth,
      nameScrollWidth: name.scrollWidth,
      smallVisible: Boolean(small && getComputedStyle(small).display !== 'none' && small.getBoundingClientRect().width > 0),
      iconWidth: iconRect?.width ?? 0,
      iconHeight: iconRect?.height ?? 0,
    };
  });
}

function expectClose(actual: number, expected: number, label: string, tolerance = 0.75): void {
  expect(Math.abs(actual - expected), `${label}: ${actual} ≠ ${expected}`).toBeLessThanOrEqual(tolerance);
}

function expectMobileUnitFilterGeometry(geometry: UnitFilterGeometry, width: 360 | 390): void {
  const expectedPrimaryWidth = width === 360 ? 302 : 332;
  expectClose(geometry.primary.width, expectedPrimaryWidth, `${width}px 主筛选区宽`);
  expectClose(geometry.civPick.width, geometry.primary.width, `${width}px 文明选择器占满首行`);
  expect(geometry.civPick.minWidth, `${width}px 文明选择器最小宽`).toBe('0px');
  expectClose(geometry.civ.width, geometry.primary.width, `${width}px 文明按钮占满首行`);
  expectClose(geometry.civ.height, 44, `${width}px 文明按钮高`);
  expectClose(geometry.role.height, 44, `${width}px 兵种控件高`);
  expectClose(geometry.toggle.height, 44, `${width}px 筛选按钮高`);
  expectClose(geometry.primary.height, 96, `${width}px 主筛选区总高`);
  expectClose(geometry.civPick.x, geometry.primary.x, `${width}px 文明行左边`);
  expectClose(geometry.civPick.y, geometry.primary.y, `${width}px 文明行顶边`);
  expectClose(geometry.role.x, geometry.primary.x, `${width}px 兵种左边`);
  expectClose(geometry.role.y, geometry.toggle.y, `${width}px 第二行对齐`);
  expectClose(geometry.role.y - (geometry.civPick.y + geometry.civPick.height), 8, `${width}px 两行间距`);
  expectClose(geometry.toggle.x - (geometry.role.x + geometry.role.width), 8, `${width}px 兵种与筛选间距`);
  expectClose(geometry.toggle.x + geometry.toggle.width, geometry.primary.x + geometry.primary.width, `${width}px 筛选右边`);
  expectClose(geometry.iconWidth, 24, `${width}px 文明图标宽`, 0.5);
  expectClose(geometry.iconHeight, 24, `${width}px 文明图标高`, 0.5);
  expect(geometry.nameClientWidth, `${width}px 文明名可测量`).toBeGreaterThan(40);
  expect(geometry.nameLines, `${width}px 文明名行数`).toBe(1);
  expect(geometry.nameScrollWidth, `${width}px 文明名不得截断`).toBeLessThanOrEqual(geometry.nameClientWidth + 1);
}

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

test('units catalog mobile filters keep civilization names single-line in two rows', async ({ page }) => {
  await openRoute(page, '/units', '#ugrid .unit-row', { viewport: { width: 360, height: 800 }, theme: 'light', waitFonts: true });
  await expect(page.locator('#ucnt')).toHaveText('共 163 个系列');

  let geometry = await readUnitFilterGeometry(page);
  expectMobileUnitFilterGeometry(geometry, 360);
  expect(geometry.nameText).toBe('全部文明');
  await expectTouchTargets(page, '#units .unit-filters-primary', '单位目录窄屏主筛选热区');
  await expectNoHorizontalOverflow(page, '单位目录 360 默认无横向溢出');

  await pickCiv(page, '#uciv', 'Franks');
  await expect(page.locator('.unit-civ-note')).toContainText('文明可用性按当前版本科技树');
  await expect(page.locator('#ucnt')).toHaveText('49 / 163 个系列');
  geometry = await readUnitFilterGeometry(page);
  expectMobileUnitFilterGeometry(geometry, 360);
  expect(geometry.nameText).toBe('法兰克');

  await pickCiv(page, '#uciv', 'Ethiopians');
  await page.locator('#urole').selectOption('siege');
  await expect(page.locator('#ucnt')).toHaveText('11 / 163 个系列');
  geometry = await readUnitFilterGeometry(page);
  expectMobileUnitFilterGeometry(geometry, 360);
  expect(geometry.nameText).toBe('埃塞俄比亚');

  const filterToggle = page.locator('#units .cat-filter-toggle');
  const panel = page.locator('#units .unit-filters-secondary');
  await filterToggle.click();
  await expect(panel).toHaveAttribute('data-open', 'true');
  await panel.getByRole('radio', { name: '城堡', exact: true }).click();
  await expect(filterToggle).toHaveText('筛选（1）');
  await expect(page.locator('#ucnt')).toHaveText('4 / 163 个系列');
  expectMobileUnitFilterGeometry(await readUnitFilterGeometry(page), 360);

  await panel.locator('#udlc').selectOption('0');
  await expect(filterToggle).toHaveText('筛选（2）');
  expectMobileUnitFilterGeometry(await readUnitFilterGeometry(page), 360);

  await panel.locator('.unit-chips button[data-v="Unit"]').click();
  await expect(filterToggle).toHaveText('筛选（3）');
  geometry = await readUnitFilterGeometry(page);
  expectMobileUnitFilterGeometry(geometry, 360);
  expect(geometry.nameText).toBe('埃塞俄比亚');
  await expectNoHorizontalOverflow(page, '单位目录 360 三项二级筛选无横向溢出');

  await pickCiv(page, '#uciv', '');
  await expect(page.locator('.unit-civ-note')).toHaveCount(0);
  expect(hashParams(page).get('civ')).toBeNull();
  geometry = await readUnitFilterGeometry(page);
  expectMobileUnitFilterGeometry(geometry, 360);
  expect(geometry.nameText).toBe('全部文明');

  await openRoute(page, '/units?civ=Franks&role=siege&age=3', '#ugrid .unit-row');
  await expect(page).toHaveURL(/#\/units\?civ=Franks&role=siege&age=3$/);
  await expect(page.locator('#ucnt')).toHaveText('4 / 163 个系列');
  geometry = await readUnitFilterGeometry(page);
  expectMobileUnitFilterGeometry(geometry, 360);
  expect(geometry.nameText).toBe('法兰克');

  await openRoute(page, '/units?civ=Ethiopians&role=siege&age=3&type=Unit&dlc=0', '#ugrid .unit-row');
  await expect(page.locator('#uciv')).toHaveAttribute('data-value', 'Ethiopians');
  await expect(filterToggle).toHaveText('筛选（3）');
  for (const width of [360, 390] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await applyTheme(page, theme);
      await page.setViewportSize({ width, height: width === 360 ? 800 : 844 });
      await nextFrames(page, 2);
      geometry = await readUnitFilterGeometry(page);
      expectMobileUnitFilterGeometry(geometry, width);
      expect(geometry.nameText).toBe('埃塞俄比亚');
      await expectNoHorizontalOverflow(page, `单位目录 ${theme}@${width} 无横向溢出`);
    }
  }

  await applyTheme(page, 'light');
  await page.setViewportSize({ width: 1280, height: 900 });
  await nextFrames(page, 2);
  const desktop = await readUnitFilterGeometry(page);
  expect(desktop.primary.display).toBe('flex');
  expect(desktop.smallVisible).toBe(true);
  expect(desktop.civ.height).toBeGreaterThan(44);
  expect(desktop.civ.height).toBeLessThan(60);
  await expectNoHorizontalOverflow(page, '单位目录 1280 桌面无横向溢出');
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
