/**
 * Units journey: 163-series catalog filters/pinyin/aliases/dup-names/confusables,
 * unit detail 3-state combat profile & radar, multi-form anchor & simulator handoff,
 * counter summaries & reverse counter -> duel roundtrip, civ rank sorting & WCAG AA.
 */
import eco from '../../data/game/eco.json' with { type: 'json' };
import units from '../../data/game/units.json' with { type: 'json' };
import {
  applyTheme, expect, expectAgeValue, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums,
  expectResponsiveClean, expectTouchTargets, hashParams, nextFrames, openCounterDetails, openRoute,
  pickAge, pickCiv, test, withIsolatedPage, type Locator, type Page,
} from './helpers/journey';
import { checkReverseCounterEntryIsolation } from './helpers/routeScroll';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const mangudai = units.find((u) => u.id === 11)!;
const paladin = units.find((u) => u.id === 569)!;

const modeBtn = (page: Page, name: '基础属性' | '文明加成' | '帝王满科技') =>
  page.locator('#unit-core [role="radiogroup"][aria-label="属性视图模式"]').getByRole('radio', { name, exact: true });

interface UnitFilterRect { x: number; y: number; width: number; height: number }
interface UnitFilterGeometry {
  primary: UnitFilterRect & { display: string };
  civPick: UnitFilterRect & { minWidth: string };
  civ: UnitFilterRect; role: UnitFilterRect; toggle: UnitFilterRect;
  nameText: string; nameLines: number; nameClientWidth: number; nameScrollWidth: number;
  smallVisible: boolean; iconWidth: number; iconHeight: number; hasNoIco: boolean;
}
async function readUnitFilterGeometry(page: Page): Promise<UnitFilterGeometry> {
  return page.evaluate(() => {
    const must = (s: string) => { const el = document.querySelector<HTMLElement>(s); if (!el) throw new Error(`missing ${s}`); return el; };
    const rect = (el: HTMLElement) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; };
    const lineCount = (el: HTMLElement) => {
      const range = document.createRange(); range.selectNodeContents(el);
      const lines: { top: number; bottom: number }[] = [];
      for (const r of [...range.getClientRects()].filter((i) => i.width > 0 && i.height > 0)) {
        if (!lines.some((l) => r.top < l.bottom - 2 && r.bottom > l.top + 2)) lines.push({ top: r.top, bottom: r.bottom });
      }
      return lines.length;
    };
    const primary = must('#units .unit-filters-primary'), civPick = must('#units .unit-filters-primary > .civpick');
    const civ = must('#uciv'), role = must('#urole'), toggle = must('#units .cat-filter-toggle'), name = must('#uciv .cp-name');
    const iconRect = document.querySelector<HTMLElement>('#uciv .ico')?.getBoundingClientRect(), small = name.querySelector('small');
    return {
      primary: { ...rect(primary), display: getComputedStyle(primary).display },
      civPick: { ...rect(civPick), minWidth: getComputedStyle(civPick).minWidth },
      civ: rect(civ), role: rect(role), toggle: rect(toggle),
      nameText: name.innerText.trim(), nameLines: lineCount(name), nameClientWidth: name.clientWidth, nameScrollWidth: name.scrollWidth,
      smallVisible: Boolean(small && getComputedStyle(small).display !== 'none' && small.getBoundingClientRect().width > 0),
      iconWidth: iconRect?.width ?? 0, iconHeight: iconRect?.height ?? 0, hasNoIco: Boolean(document.querySelector('#uciv .cp-noico')),
    };
  });
}

function expectClose(actual: number, expected: number, label: string, tolerance = 0.75): void {
  expect(Math.abs(actual - expected), `${label}: ${actual} ≠ ${expected}`).toBeLessThanOrEqual(tolerance);
}

function expectMobileUnitFilterGeometry(geometry: UnitFilterGeometry, width: 360 | 390, expectIcon: boolean): void {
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
  expect(geometry.hasNoIco, `${width}px 文明框禁止渲染空占位圆`).toBe(false);
  expectClose(geometry.iconWidth, expectIcon ? 24 : 0, `${width}px 文明图标宽`, 0.5);
  expectClose(geometry.iconHeight, expectIcon ? 24 : 0, `${width}px 文明图标高`, 0.5);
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
  expectMobileUnitFilterGeometry(geometry, 360, false);
  expect(geometry.nameText).toBe('全部文明');
  await expectTouchTargets(page, '#units .unit-filters-primary', '单位目录窄屏主筛选热区');
  await expectNoHorizontalOverflow(page, '单位目录 360 默认无横向溢出');

  await pickCiv(page, '#uciv', 'Franks');
  await expect(page.locator('.unit-civ-note')).toContainText('文明可用性按当前版本科技树');
  await expect(page.locator('#ucnt')).toHaveText('49 / 163 个系列');
  geometry = await readUnitFilterGeometry(page);
  expectMobileUnitFilterGeometry(geometry, 360, true);
  expect(geometry.nameText).toBe('法兰克');

  await pickCiv(page, '#uciv', 'Ethiopians');
  await page.locator('#urole').selectOption('siege');
  await expect(page.locator('#ucnt')).toHaveText('11 / 163 个系列');
  geometry = await readUnitFilterGeometry(page);
  expectMobileUnitFilterGeometry(geometry, 360, true);
  expect(geometry.nameText).toBe('埃塞俄比亚');

  const filterToggle = page.locator('#units .cat-filter-toggle');
  const panel = page.locator('#units .unit-filters-secondary');
  await filterToggle.click();
  await expect(panel).toHaveAttribute('data-open', 'true');
  await panel.getByRole('radio', { name: '城堡', exact: true }).click();
  await expect(filterToggle).toHaveText('筛选（1）');
  await expect(page.locator('#ucnt')).toHaveText('4 / 163 个系列');
  expectMobileUnitFilterGeometry(await readUnitFilterGeometry(page), 360, true);

  await panel.locator('#udlc').selectOption('0');
  await expect(filterToggle).toHaveText('筛选（2）');
  expectMobileUnitFilterGeometry(await readUnitFilterGeometry(page), 360, true);

  await panel.locator('.unit-chips button[data-v="Unit"]').click();
  await expect(filterToggle).toHaveText('筛选（3）');
  geometry = await readUnitFilterGeometry(page);
  expectMobileUnitFilterGeometry(geometry, 360, true);
  expect(geometry.nameText).toBe('埃塞俄比亚');
  await expectNoHorizontalOverflow(page, '单位目录 360 三项二级筛选无横向溢出');

  await pickCiv(page, '#uciv', '');
  await expect(page.locator('.unit-civ-note')).toHaveCount(0);
  expect(hashParams(page).get('civ')).toBeNull();
  geometry = await readUnitFilterGeometry(page);
  expectMobileUnitFilterGeometry(geometry, 360, false);
  expect(geometry.nameText).toBe('全部文明');

  await openRoute(page, '/units?civ=Franks&role=siege&age=3', '#ugrid .unit-row');
  await expect(page).toHaveURL(/#\/units\?civ=Franks&role=siege&age=3$/);
  await expect(page.locator('#ucnt')).toHaveText('4 / 163 个系列');
  geometry = await readUnitFilterGeometry(page);
  expectMobileUnitFilterGeometry(geometry, 360, true);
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
      expectMobileUnitFilterGeometry(geometry, width, true);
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

  // Legacy ?tab=sim subform redirects losslessly to /simulator
  await openRoute(page, '/unit/1740?tab=sim', '#simwork .simtab');
  await expect(page).toHaveURL(/#\/simulator\?u=1740/);
  await expect(page).toHaveURL(/techs=/);
  await openRoute(page, '/unit/569', '[data-t="unit-aside-duel"]');
  await expect(page.locator('[data-t="unit-aside-sim"]')).toHaveAttribute('href', /#\/simulator\?u=569/);
  await expect(page.locator('[data-t="unit-aside-duel"]')).toHaveAttribute('href', /#\/duel\?a=569\.Franks\.4\.f&m=1/);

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


interface PeerCellGeom { key: string; visualRow: string; col: string; valueBottom?: number; barTop?: number; barBottom?: number; refTop?: number; diffTop?: number; baseTop?: number }
async function readPeerCells(page: Page): Promise<PeerCellGeom[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('#unit-core .ud-peer-cell')].map((cell) => {
      const cs = getComputedStyle(cell), top = (s: string) => cell.querySelector(s)?.getBoundingClientRect().top;
      const num = cell.querySelector('.ud-stat-val .num')?.getBoundingClientRect(), bar = cell.querySelector('.ud-peer-bar-slot')?.getBoundingClientRect();
      return { key: cell.dataset.stat ?? '', visualRow: cs.gridRowStart, col: cs.gridColumnStart, valueBottom: num?.bottom, barTop: bar?.top, barBottom: bar?.bottom, refTop: top('.ud-peer-ref-line'), diffTop: top('.ud-peer-diff-block'), baseTop: top('.ud-peer-self-line') };
    }),
  );
}

function expectPeerAligned(cells: PeerCellGeom[], label: string): void {
  const rows = new Map<string, PeerCellGeom[]>();
  for (const cell of cells) rows.set(cell.visualRow, [...(rows.get(cell.visualRow) ?? []), cell]);
  for (const [row, items] of rows) {
    expect(items.length, `${label} 第 ${row} 轨组应有同排格`).toBeGreaterThan(1);
    for (const key of ['valueBottom', 'barTop', 'barBottom', 'refTop', 'diffTop', 'baseTop'] as const) {
      const vals = items.map((item) => item[key]).filter((v): v is number => typeof v === 'number');
      if (vals.length < 2) continue;
      const spread = Math.max(...vals) - Math.min(...vals);
      expect(spread, `${label} 第 ${row} 排 ${key} 偏差 ${spread}px：${vals.join(',')}`).toBeLessThanOrEqual(1);
    }
  }
}

async function expectPeerReady(page: Page): Promise<void> {
  await expect(page.locator('button.ud-peer-cell')).toHaveCount(8);
  await expect(page.locator('#unit-core .ud-peer-cell')).toHaveCount(8);
  await nextFrames(page, 2);
}

async function expectFocused(target: Locator, label: string): Promise<void> {
  await expect.poll(() => target.evaluate((el) => document.activeElement === el), { message: label }).toBe(true);
}

async function expectBarSlots(page: Page, count = 8): Promise<void> {
  const slots = page.locator('#unit-core .ud-peer-cell .ud-peer-bar-slot');
  await expect(slots).toHaveCount(count);
  const bad = await slots.evaluateAll((els) =>
    els.flatMap((el) => {
      const h = el.getBoundingClientRect().height;
      return h >= 9.5 && h <= 10.5 ? [] : [`${(el as HTMLElement).textContent}:${h}`];
    }),
  );
  expect(bad, '10px 刻度槽').toEqual([]);
}

test('unit peer grid six-track rhythm aligns across widths, themes and preview deltas', async ({ page }) => {
  await openRoute(page, '/unit/4', 'button.ud-peer-cell[data-stat="rng"]', { viewport: { width: 1280, height: 900 }, theme: 'light', waitFonts: true });
  await expectPeerReady(page);
  await expectTouchTargets(page, '#unit-core .ud-peer-grid', '同类格触区');
  await expectAxeClean(page, { include: '#unit-core', tags: AXE_TAGS, label: '同类战力格 axe' });
  for (const theme of ['light', 'dark'] as const) {
    await applyTheme(page, theme);
    for (const width of [1280, 390, 360] as const) {
      await page.setViewportSize({ width, height: width === 1280 ? 900 : 844 });
      await nextFrames(page, 2);
      const cells = await readPeerCells(page);
      expect(new Set(cells.map((c) => c.col)).size, `${theme}@${width} 列数`).toBe(width === 1280 ? 4 : 2);
      expect(new Set(cells.map((c) => c.visualRow)).size, `${theme}@${width} 视觉排数`).toBe(width === 1280 ? 2 : 4);
      expectPeerAligned(cells, `${theme}@${width}`);
      await expectBarSlots(page);
      await expectNoHorizontalOverflow(page, `${theme}@${width} 同类格横向溢出`);
      await expectNoWrappedNums(page, '#unit-core .ud-peer-grid', `${theme}@${width} 同类格数值折行`);
      const fontSize = await page.locator('#unit-core [data-stat="dps"] .ud-stat-val').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      expect(fontSize, `${theme}@${width} 主值字号`).toBe(width === 1280 ? 22 : 19);
      const subgrid = await page.locator('#unit-core .ud-peer-cell').first().evaluate((el) => getComputedStyle(el).gridTemplateRows);
      expect(subgrid).toContain('subgrid');
    }
  }
  await applyTheme(page, 'light');
  await openRoute(page, '/unit/4/Britons/4/', 'button.ud-peer-cell[data-stat="rng"]', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expectPeerReady(page);
  await expect(page.locator('.ud-peer-self-line')).toHaveCount(8);
  await expect(page.locator('[data-stat="rng"] .ud-peer-self-line')).toHaveText('较基础 +2');
  expectPeerAligned(await readPeerCells(page), '不列颠步弓手较基础');
  await modeBtn(page, '帝王满科技').click(); await expectPeerReady(page); expectPeerAligned(await readPeerCells(page), '不列颠步弓手帝王满科技');
  const atkBadge = page.locator('[data-stat="atk"] .ud-peer-tag.is-dmg');
  await expect(atkBadge).toHaveText('穿刺');
  expect((await atkBadge.boundingBox())!.height, '攻击类型徽章高度').toBeLessThanOrEqual(20);
  expect(await page.locator('.ud-rhythm-strip :is(a,button,input)').count(), '节奏条只读').toBe(0);
  const rhythmStyle = await page.locator('.ud-rhythm-item').first().evaluate((el) => {
    const cs = getComputedStyle(el);
    return { bg: cs.backgroundColor, radius: cs.borderRadius, left: cs.borderLeftWidth, top: cs.borderTopWidth };
  });
  expect(rhythmStyle).toEqual({ bg: 'rgba(0, 0, 0, 0)', radius: '0px', left: '0px', top: '1px' });
});

test('unit peer sample modal restores trigger focus for mouse, keyboard and touch', async ({ page, browser }) => {
  await openRoute(page, '/unit/4', 'button.ud-peer-cell[data-stat="rng"]', { viewport: { width: 1280, height: 900 } });
  await expectPeerReady(page);
  const cell = page.locator('button.ud-peer-cell[data-stat="dps"]');
  const modal = page.locator('[data-t="unit-peer-sample-modal"]');
  const close = page.locator('.ud-modal-close');
  await cell.click();
  await expect(modal).toBeVisible();
  await expect(close).toBeFocused();
  await close.click();
  await expect(modal).toHaveCount(0);
  await expectFocused(cell, '鼠标关闭回焦');
  await cell.focus();
  await page.keyboard.press('Enter');
  await expect(modal).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(modal).toHaveCount(0);
  await expectFocused(cell, '键盘关闭回焦');
  await withIsolatedPage(
    browser,
    async (touchPage) => {
      await openRoute(touchPage, '/unit/4', 'button.ud-peer-cell[data-stat="rng"]');
      const touchCell = touchPage.locator('button.ud-peer-cell[data-stat="dps"]');
      await touchCell.tap();
      await expect(touchPage.locator('[data-t="unit-peer-sample-modal"]')).toBeVisible();
      await touchPage.locator('.ud-modal-close').tap();
      await expect(touchPage.locator('[data-t="unit-peer-sample-modal"]')).toHaveCount(0);
      await expectFocused(touchCell, '触摸关闭回焦');
    },
    { width: 390, height: 844 },
    { isMobile: true, hasTouch: true },
  );
});

test('unit peer grid representative states reserve scale slots without changing data text', async ({ page }) => {
  const openAligned = async (hash: string) => {
    await openRoute(page, hash, 'button.ud-peer-cell[data-stat="rng"]', { viewport: { width: 1280, height: 900 }, waitFonts: true });
    await expectPeerReady(page);
    await expectBarSlots(page);
    expectPeerAligned(await readPeerCells(page), hash);
  };
  for (const [id, text] of [
    [1948, '对建筑 13'],
    [1968, '对建筑 9'],
    [1970, '对建筑 10'],
  ] as const) {
    await openAligned(`/unit/${id}`);
    const rng = page.locator('[data-stat="rng"]');
    await expect(rng.locator('[data-t="range-building"]')).toHaveText(text);
    const pos = await rng.evaluate((el) => ({
      valueBottom: el.querySelector('.ud-stat-val')!.getBoundingClientRect().bottom,
      extraTop: el.querySelector('[data-t="range-building"]')!.getBoundingClientRect().top,
    }));
    expect(pos.extraTop, `/unit/${id} 建筑射程属于主值副行`).toBeGreaterThanOrEqual(pos.valueBottom - 1);
  }
  await openAligned('/unit/331');
  const suffixes = page.locator('.ud-peer-cell .ud-peer-label-suffix');
  await expect(suffixes.filter({ hasText: '（打包态）' })).toHaveCount(3);
  await expect(suffixes.filter({ hasText: '（展开态）' })).toHaveCount(2);
  const badSuffix = await suffixes.evaluateAll((els) =>
    els.filter((el) => getComputedStyle(el).whiteSpace !== 'nowrap' || el.getClientRects().length !== 1).map((el) => el.textContent),
  );
  expect(badSuffix, '巨投后缀不缩字、不截断').toEqual([]);
  expect((await page.locator('[data-stat="atk"] .ud-peer-tag.is-dmg').boundingBox())!.height).toBeLessThanOrEqual(20);
  await openAligned('/unit/422');
  const ma422 = page.locator('[data-stat="ma"]');
  await expect(ma422).toContainText(/−2[\s\S]*含负值，不算比例/);
  await expect(ma422).not.toContainText(/%|点差/);
  await expect(page.locator('[data-stat="rng"] .ud-peer-state-note')).toContainText('全零 · 不算比例');
  for (const key of ['ma', 'rng'] as const) { await expect(page.locator(`[data-stat="${key}"] .ud-peer-bar-track`)).toHaveCount(0); await expect(page.locator(`[data-stat="${key}"] .ud-peer-bar-slot`)).toHaveCount(1); }
  await openAligned('/unit/422/Armenians/4/?preset=full');
  await expect(ma422).toContainText(/点差 −1\.28[\s\S]*含负值，仅看原值与点差/);
  await expect(ma422).not.toContainText('%');
  await openAligned('/unit/125');
  for (const key of ['dps', 'atk'] as const) {
    await expect(page.locator(`[data-stat="${key}"] .ud-peer-state-note`)).toContainText(/有效单位[\s\S]*不足 3 个，不作比较/);
    await expect(page.locator(`[data-stat="${key}"] .ud-peer-bar-track`)).toHaveCount(0);
  }
  await openAligned('/unit/527');
  await expectNoHorizontalOverflow(page, '爆破兵长值横向溢出');
  await expectNoWrappedNums(page, '#unit-core .ud-peer-grid', '爆破兵长值折行');
});

test('unit peer grid no-table state collapses empty tracks and keeps compact base deltas', async ({ page }) => {
  await openRoute(page, '/unit/13', '#unit-core .ud-peer-cell', { viewport: { width: 390, height: 844 }, waitFonts: true });
  await expect(page.locator('[data-t="unit-radar-no-table"]')).toHaveText('暂无同类对照表，仅列本单位读数与变化。');
  await expect(page.locator('#unit-core .ud-peer-cell')).toHaveCount(8);
  await expect(page.locator('button.ud-peer-cell')).toHaveCount(0);
  await expect(page.locator('#unit-core .ud-peer-bar-slot, #unit-core .ud-peer-ref-line, #unit-core .ud-peer-diff-block')).toHaveCount(0);
  const compact = await page.locator('#unit-core .ud-peer-cell').evaluateAll((els) =>
    els.every((el) => el.getBoundingClientRect().height < 80 && getComputedStyle(el).borderRadius === '0px' && getComputedStyle(el).backgroundColor === 'rgba(0, 0, 0, 0)'),
  );
  expect(compact, '无池格透明、直角并压掉空轨').toBe(true);
  await openRoute(page, '/unit/13/Britons/2/', '#unit-core .ud-peer-cell', { viewport: { width: 390, height: 844 }, waitFonts: true });
  await expect(page.locator('.ud-peer-self-line')).toHaveCount(6);
  await expect(page.locator('[data-stat="dps"]')).toHaveClass(/is-rows-2/);
  await expect(page.locator('[data-stat="hp"]')).toHaveClass(/is-rows-3/);
  expectPeerAligned(await readPeerCells(page), '无池较基础');
  await openRoute(page, '/unit/83', '#unit-core .ud-peer-cell', { viewport: { width: 390, height: 844 }, waitFonts: true });
  await expect(page.locator('[data-stat="atk"] .ud-peer-tag.is-dmg')).toHaveText('近战'); expectPeerAligned(await readPeerCells(page), '村民无池');
});

test('unit peer grid pending and failed reference states recover into eight sample buttons', async ({ page, pageErrors }) => {
  let phase: 'hold' | 'fail' | 'pass' = 'hold';
  let releaseHold!: () => void;
  const hold = new Promise<void>((resolve) => (releaseHold = resolve));
  await page.route(/\/assets\/trees-[^/]+\.js(?:\?.*)?$/, async (route) => {
    if (phase === 'hold') await hold;
    if (phase === 'fail') return route.abort();
    return route.continue();
  });
  await openRoute(page, '/unit/4', '#unit-core .ud-peer-cell', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('.ud-peer-cell.is-reference-pending')).toHaveCount(8);
  await expect(page.locator('.ud-peer-state-note', { hasText: '参照待恢复' })).toHaveCount(8);
  await expect(page.locator('button.ud-peer-cell')).toHaveCount(0);
  await expectBarSlots(page);
  phase = 'fail';
  releaseHold();
  await expect(page.locator('[data-t="unit-core-trees-retry"]')).toBeVisible();
  await expect(page.locator('button.ud-peer-cell')).toHaveCount(0);
  await expect(page.locator('.ud-peer-cell.is-reference-pending')).toHaveCount(8);
  await expect(page.locator('.ud-peer-bar-track')).toHaveCount(0);
  phase = 'pass';
  await page.locator('[data-t="unit-core-trees-retry"]').click();
  await expectPeerReady(page);
  await expect(page.locator('.ud-peer-state-note', { hasText: '参照待恢复' })).toHaveCount(0);
  await expect(page.locator('.ud-peer-bar-track')).toHaveCount(8);
  expectPeerAligned(await readPeerCells(page), '参照恢复');
  const expectedNetworkNoise = /Failed to load resource|net::ERR_FAILED|dynamically imported module/;
  const unexpected = pageErrors.filter((error) => !expectedNetworkNoise.test(error));
  expect(unexpected, '受控断网外不应有运行时错误').toEqual([]);
  pageErrors.length = 0;
});

test('unit peer grid keeps form switching scroll anchor and adjacent read-only rhythm intact', async ({ page }) => {
  await openRoute(page, '/unit/1759', 'button.ud-peer-cell[data-stat="rng"]', { viewport: { width: 1280, height: 900 } });
  await expectPeerReady(page);
  expectPeerAligned(await readPeerCells(page), '战车远程初始');
  await expect(page.locator('[data-stat="atk"] .ud-peer-tag.is-dmg')).toHaveText('穿刺');
  await page.evaluate(() => window.scrollTo(0, 100));
  await nextFrames(page, 1);
  expect(await page.evaluate(() => window.scrollY), '切档前预置滚动').toBe(100);
  await page.locator('[data-weapon="melee"]').click();
  await expect(page).toHaveURL(/#\/unit\/1738/);
  await expectPeerReady(page);
  await nextFrames(page, 2);
  expect(await page.evaluate(() => window.scrollY), '战车切档不得回顶').toBe(100);
  expect(await page.locator('[data-weapon="melee"]').evaluate((el) => document.activeElement === el), '当前档位保留焦点').toBe(true);
  await expect(page.locator('[data-t="unit-form-archetype-switch"]')).toBeInViewport();
  expectPeerAligned(await readPeerCells(page), '战车近战切档');
  await page.locator('[data-weapon="ranged"]').click();
  await expect(page).toHaveURL(/#\/unit\/1759/);
  await expectPeerReady(page);
  expect(await page.evaluate(() => window.scrollY), '战车切回不回升').toBe(100);
  await openRoute(page, '/unit/1761', 'button.ud-peer-cell[data-stat="rng"]', { viewport: { width: 1280, height: 900 } }); await expectPeerReady(page); expectPeerAligned(await readPeerCells(page), '精锐战车远程');
  await page.locator('[data-weapon="melee"]').click(); await expect(page).toHaveURL(/#\/unit\/1740/); await expectPeerReady(page); expectPeerAligned(await readPeerCells(page), '精锐战车近战');
  for (const mode of ['文明加成', '帝王满科技'] as const) { await modeBtn(page, mode).click(); await expectPeerReady(page); expectPeerAligned(await readPeerCells(page), `精锐战车${mode}`); }
});

test('age counter table stays compact across five units, keeps Franks full-tech base fixed, and separates related-tech copy', async ({ page }) => {
  const counterSel = 'section[aria-label="按时代类别加成对照"]';
  const cases = [
    { id: 38, limits: { 1280: 360, 390: 420, 360: 450 } }, { id: 283, limits: { 1280: 360, 390: 420, 360: 450 } },
    { id: 569, limits: { 1280: 360, 390: 420, 360: 450 } }, { id: 8, limits: { 390: 380 } }, { id: 530, limits: { 390: 380 } },
  ] as const;
  for (const { id, limits } of cases) {
    await openRoute(page, `/unit/${id}`, counterSel, { viewport: { width: 1280, height: 900 }, theme: 'light', waitFonts: true });
    for (const theme of ['light', 'dark'] as const) {
      await applyTheme(page, theme);
      for (const width of [1280, 390, 360] as const) {
        await page.setViewportSize({ width, height: width === 1280 ? 900 : width === 390 ? 844 : 800 }); await nextFrames(page, 2);
        const m = await page.locator(counterSel).evaluate((el) => {
          const r = el.getBoundingClientRect(), lr = el.querySelector<HTMLAnchorElement>('.ud-ac-data-link')?.getBoundingClientRect();
          return { h: r.height, sw: el.scrollWidth, cw: el.clientWidth, lw: lr?.width ?? 0, lh: lr?.height ?? 0, text: el.textContent ?? '' };
        });
        await expectNoHorizontalOverflow(page, `/unit/${id} ${theme}@${width} 页面横向溢出`);
        expect(m.sw, `/unit/${id} ${theme}@${width} 小表横向溢出`).toBeLessThanOrEqual(m.cw + 1);
        await expectNoWrappedNums(page, counterSel, `/unit/${id} ${theme}@${width} 数值折行`);
        expect(m.lw, `/unit/${id} ${theme}@${width} 数据说明宽`).toBeGreaterThanOrEqual(44);
        expect(m.lh, `/unit/${id} ${theme}@${width} 数据说明高`).toBeGreaterThanOrEqual(44);
        expect(m.text).toContain('DE 188329');
        const cap = limits[width as keyof typeof limits];
        if (cap !== undefined) expect(m.h, `/unit/${id} ${theme}@${width} 高度 ${m.h.toFixed(2)}px`).toBeLessThanOrEqual(cap);
      }
      if (id === 569 || id === 8) {
        await page.setViewportSize({ width: 1280, height: 900 }); await nextFrames(page, 2);
        await expectAxeClean(page, { include: '#unit', tags: AXE_TAGS, label: `/unit/${id} ${theme}@1280 axe` });
        await page.setViewportSize({ width: 390, height: 844 }); await nextFrames(page, 2);
        await expectAxeClean(page, { include: counterSel, tags: AXE_TAGS, label: `/unit/${id} ${theme}@390 axe` });
      }
    }
  }
  for (const id of [40, 1813, 4, 358] as const) {
    await openRoute(page, `/unit/${id}`, '#unit h1', { viewport: { width: 390, height: 844 }, theme: 'light' });
    await expect(page.locator(counterSel)).toHaveCount(0);
  }
  await openRoute(page, '/unit/569', counterSel, { viewport: { width: 390, height: 844 }, theme: 'light', waitFonts: true });
  await page.locator(`${counterSel} .ud-ac-data-link`).click(); await expect(page).toHaveURL(/#\/about-data$/);
  await openRoute(page, '/unit/569', counterSel, { viewport: { width: 390, height: 844 }, theme: 'light', waitFonts: true });
  const baseTableText = (await page.locator(`${counterSel} table`).textContent()) ?? '';
  await pickCiv(page, '#unitciv', 'Franks'); await modeBtn(page, '帝王满科技').click();
  await expect(page.locator(`${counterSel} table`)).toHaveText(baseTableText);
  await expect(page.locator('#unit-reverse-counters')).toContainText('需要警惕');
  await openCounterDetails(page);
  await expect(page.locator('#reverse-counter-age')).toBeVisible();
  await expect(page.locator('#unit-reverse-counters [data-t="reverse-counter-pk"]').first()).toBeVisible();
  for (const id of [569, 4] as const) {
    await openRoute(page, `/unit/${id}`, '[data-t="unit-related-techs"]', { viewport: { width: 1280, height: 900 }, theme: 'light', waitFonts: true });
    for (const width of [1280, 390, 360] as const) {
      await page.setViewportSize({ width, height: width === 1280 ? 900 : 844 }); await nextFrames(page, 2);
      const gap = await page.locator('[data-t="unit-related-techs"]').evaluate((root) => {
        const kicker = root.querySelector<HTMLElement>('.ud-kicker'), link = root.querySelector<HTMLElement>('.uchips .ulink');
        if (!kicker || !link) throw new Error('missing related-tech kicker or link');
        const range = document.createRange(); range.selectNodeContents(kicker);
        const lastBottom = Math.max(...[...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0).map((r) => r.bottom));
        const lr = link.getBoundingClientRect();
        return { gap: lr.top - lastBottom, lw: lr.width, lh: lr.height };
      });
      expect(gap.gap, `/unit/${id}@${width} 相关科技净距 ${gap.gap.toFixed(2)}px`).toBeGreaterThan(0);
      expect(gap.lw, `/unit/${id}@${width} 首项科技宽`).toBeGreaterThanOrEqual(44);
      expect(gap.lh, `/unit/${id}@${width} 首项科技高`).toBeGreaterThanOrEqual(44);
    }
    const firstTech = page.locator('[data-t="unit-related-techs"] .uchips .ulink').first();
    const href = await firstTech.getAttribute('href');
    await firstTech.click(); await expect(page).toHaveURL(new RegExp(href!.replace(/^#/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
});

test('route scroll: reverse counter entry-scoped scroll does not leak to fresh PUSH of same /unit/:id URL', ({ page }) =>
  checkReverseCounterEntryIsolation(page, openCounterDetails));
