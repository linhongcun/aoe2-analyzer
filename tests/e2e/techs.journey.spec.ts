/**
 * Techs journey: catalog filters/pinyin/homonym disambiguation, tech detail hero & effects,
 * civ affects filter & unavailable guard, static route entry, structured cost/population
 * army-cost handoff, Thumb Ring exact rof, Roman Comitatenses & responsive WCAG AA.
 */
import civs from '../../data/game/civs.json' with { type: 'json' };
import techs from '../../data/game/techs.json' with { type: 'json' };
import { checkTechsRouteScroll } from './helpers/routeScroll';
import {
  applyTheme,
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  expectResponsiveClean,
  openRoute,
  pickCiv,
  test,
  type Page,
} from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const total = techs.length;
const uniqueCount = techs.filter((t) => t.type === 'UniqueTech').length;

async function nextFrames(page: Page, count = 2): Promise<void> {
  await page.evaluate(
    (n) =>
      new Promise<void>((resolve) => {
        let left = n;
        const step = () => (--left <= 0 ? resolve() : requestAnimationFrame(step));
        requestAnimationFrame(step);
      }),
    count,
  );
}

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

test('fletching multi-rule alignment, responsive order, conditions, data attrs & bilingual jump', async ({ page }) => {
  await openRoute(page, '/tech/199', '#tech-research [data-t="effect-rule-list"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="effect-scope-note"]')).toHaveText('全目录按规则计组，同一对象可重复出现。下方名单随文明和筛选变化。');
  await expect(page.locator('[data-t="effect-coverage-note"]')).toContainText('8 条效果规则');

  const expectedRules = [
    { rule: 'unit-0', kind: 'base', req: '', obj: '弓兵、船只', count: '27 组', gain: '攻击 +1、视野 +1、射程 +1', cond: null },
    { rule: 'unit-1', kind: 'base', req: '', obj: '步兵', count: '1 组', gain: '视野 +1', cond: null },
    { rule: 'building-0', kind: 'base', req: '', obj: '建筑', count: '7 组', gain: '攻击 +1、视野 +1、射程 +1', cond: null },
    { rule: 'building-1', kind: 'base', req: '', obj: '建筑 · 船坞、巨港', count: '2 组', gain: '攻击 +1', cond: null },
    { rule: 'building-2', kind: 'base', req: '', obj: '建筑 · 城镇中心', count: '1 组', gain: '攻击 +1、视野 +1', cond: null },
    { rule: 'combo-23', kind: 'combo', req: 'Fletching|Thalassocracy', obj: '建筑 · 船坞', count: '1 组', gain: '视野 +1、射程 +1', cond: '需组合 箭羽、海上霸主' },
    { rule: 'combo-24', kind: 'combo', req: 'Fletching|Thalassocracy', obj: '建筑 · 巨港', count: '1 组', gain: '攻击 +1、视野 +1、射程 +1', cond: '需组合 箭羽、海上霸主' },
    { rule: 'combo-31', kind: 'combo', req: 'Fletching', obj: '建筑 · 强化教堂', count: '1 组', gain: '攻击 +1、射程 +2', cond: null },
  ];

  const items = page.locator('#tech-research .td-rule-item');
  await expect(items).toHaveCount(8);
  await expect(page.locator('#tech-research [data-t="effect-req"]')).toHaveCount(2);

  for (let i = 0; i < expectedRules.length; i++) {
    const exp = expectedRules[i]!;
    const item = items.nth(i);
    const summary = item.locator('[data-t="effect-summary"]');
    await expect(summary).toHaveAttribute('data-rule', exp.rule);
    await expect(summary).toHaveAttribute('data-kind', exp.kind);
    await expect(summary).toHaveAttribute('data-req', exp.req);
    await expect(item.locator('.td-rule-obj')).toContainText(exp.obj);
    await expect(item.locator('.td-rule-count')).toContainText(exp.count);
    await expect(summary).toHaveText(exp.gain);
    if (exp.cond) {
      await expect(item.locator('[data-t="effect-req"]')).toHaveText(exp.cond);
    } else {
      await expect(item.locator('[data-t="effect-req"]')).toHaveCount(0);
    }
  }

  // Wide alignment check across 1280, 960, 961 in both light and dark themes
  for (const theme of ['light', 'dark'] as const) {
    await applyTheme(page, theme);
    for (const width of [1280, 960, 961]) {
      await page.setViewportSize({ width, height: 900 });
      await nextFrames(page, 2);
      await expectNoHorizontalOverflow(page, `fletch ${theme}@${width}`);
      await expectNoWrappedNums(page, '#tech-research', `fletch nums ${theme}@${width}`);
      const colHead = page.locator('#tech-research .td-rule-col-head');
      await expect(colHead).toBeVisible();
      const metrics = await page.evaluate(() => {
        const heads = [...document.querySelectorAll('#tech-research .td-rule-col-head > span')].map((el) => el.getBoundingClientRect().left);
        const rows = [...document.querySelectorAll('#tech-research .td-rule-item')].map((row) => ({
          obj: row.querySelector('.td-rule-obj')!.getBoundingClientRect().left,
          cnt: row.querySelector('.td-rule-count')!.getBoundingClientRect().left,
          eff: row.querySelector('[data-t="effect-summary"]')!.getBoundingClientRect().left,
        }));
        return { heads, rows };
      });
      for (const row of metrics.rows) {
        expect(Math.abs(row.obj - metrics.heads[0]!), `${theme}@${width} obj`).toBeLessThanOrEqual(1);
        expect(Math.abs(row.cnt - metrics.heads[1]!), `${theme}@${width} cnt`).toBeLessThanOrEqual(1);
        expect(Math.abs(row.eff - metrics.heads[2]!), `${theme}@${width} eff`).toBeLessThanOrEqual(1);
      }
    }

    // Narrow layout checks at 390×844 and 360×844
    for (const width of [390, 360]) {
      await page.setViewportSize({ width, height: 844 });
      await nextFrames(page, 2);
      await expectNoHorizontalOverflow(page, `fletch ${theme}@${width}`);
      await expectNoWrappedNums(page, '#tech-research', `fletch nums ${theme}@${width}`);
      await expect(page.locator('#tech-research .td-rule-col-head')).toBeHidden();
      await expect(page.locator('[data-t="effect-scope-note"]')).toBeVisible();

      const narrowCheck = await page.evaluate(() => {
        const sectionRect = document.querySelector('#tech-research')!.getBoundingClientRect();
        const rows = [...document.querySelectorAll('#tech-research .td-rule-item')].map((row) => {
          const obj = row.querySelector('.td-rule-obj')!.getBoundingClientRect();
          const cnt = row.querySelector('.td-rule-count')!.getBoundingClientRect();
          const eff = row.querySelector('[data-t="effect-summary"]')!.getBoundingClientRect();
          const reqEl = row.querySelector('[data-t="effect-req"]');
          const req = reqEl ? reqEl.getBoundingClientRect() : null;
          const badge = reqEl?.querySelector('.td-rule-req-badge')?.getBoundingClientRect() ?? null;
          const firstName = reqEl?.querySelector('.td-rule-req-name')?.getBoundingClientRect() ?? null;
          const phrases = [...row.querySelectorAll('.td-effect-phrase')].map((p) => {
            const range = document.createRange();
            range.selectNodeContents(p);
            const tops = [...range.getClientRects()]
              .filter((rect) => rect.width > 0 && rect.height > 0)
              .map((rect) => Math.round(rect.top));
            return new Set(tops).size;
          });
          return {
            objTop: obj.top,
            cntTop: cnt.top,
            effTop: eff.top,
            reqTop: req?.top ?? null,
            badgeMid: badge ? badge.top + badge.height / 2 : null,
            firstNameMid: firstName ? firstName.top + firstName.height / 2 : null,
            overflowsRight: eff.right > sectionRect.right + 1 || (req ? req.right > sectionRect.right + 1 : false),
            phrases,
          };
        });
        return rows;
      });
      for (const r of narrowCheck) {
        expect(r.effTop, `${theme}@${width} eff below obj`).toBeGreaterThan(r.objTop);
        expect(r.effTop, `${theme}@${width} eff below cnt`).toBeGreaterThan(r.cntTop);
        if (r.reqTop !== null) {
          expect(r.reqTop, `${theme}@${width} req below eff`).toBeGreaterThan(r.effTop);
          expect(Math.abs((r.badgeMid ?? 0) - (r.firstNameMid ?? 0)), `${theme}@${width} badge aligned with first tech`).toBeLessThanOrEqual(4);
        }
        expect(r.overflowsRight, `${theme}@${width} no right overflow`).toBe(false);
        expect(r.phrases.every((lines) => lines === 1), `${theme}@${width} effect phrases unbroken`).toBe(true);
      }
    }
  }

  // Bilingual notes jump & focus + aria order check
  await page.setViewportSize({ width: 1280, height: 900 });
  await applyTheme(page, 'light');
  const firstItemText = await page.locator('#tech-research .td-rule-item').nth(5).innerText();
  expect(firstItemText.indexOf('建筑 · 船坞')).toBeLessThan(firstItemText.indexOf('1 组'));
  expect(firstItemText.indexOf('1 组')).toBeLessThan(firstItemText.indexOf('视野 +1'));
  expect(firstItemText.indexOf('视野 +1')).toBeLessThan(firstItemText.indexOf('需组合'));
  await expectAxeClean(page, { include: '#tech-research', tags: AXE_TAGS, label: 'fletching light axe' });
  await applyTheme(page, 'dark');
  await expectAxeClean(page, { include: '#tech-research', tags: AXE_TAGS, label: 'fletching dark axe' });
  await applyTheme(page, 'light');
  await page.getByRole('button', { name: '查看游戏说明', exact: true }).click();
  await expect(page.locator('#tech-notes h2')).toBeFocused();
  await expect(page.locator('#tech-notes [lang="en"]')).toBeVisible();
});

test('fletching scope counts, dock disambiguation, malay harbor sim, civ switch cleanup & error recovery', async ({ page }) => {
  await openRoute(page, '/tech/199', '#affects [data-t="affects-count"]', { viewport: { width: 1280, height: 900 } });
  const count = page.locator('[data-t="affects-count"]');
  const searchInput = page.locator('.td-aff-search-input');
  const ruleItems = page.locator('#tech-research .td-rule-item');

  // Unspecified civ: 41/41 (folded to 8, expandable to 41) -> building 13/41 -> Dock 2/41
  await expect(count).toContainText('全部文明 · 命中 41 / 41 组');
  await expect(page.locator('#affects .td-aff-row-block')).toHaveCount(8);
  await page.getByRole('button', { name: '展开全部', exact: true }).click();
  await expect(page.locator('#affects .td-aff-row-block')).toHaveCount(41);

  await page.locator('#affects button[data-group="building"]').click();
  await expect(count).toContainText('全部文明 · 命中 13 / 41 组');
  await expect(ruleItems).toHaveCount(8);

  await searchInput.fill('船坞');
  await searchInput.press('Enter');
  await expect(count).toContainText('全部文明 · 命中 2 / 41 组');

  const dockBaseRow = page.locator('[data-row-key="building-1:b:45"]');
  const dockComboRow = page.locator('[data-row-key="combo-23:b:45"]');
  await dockBaseRow.locator('[data-t="row-sim-btn"]').click();
  await expect(dockBaseRow).toHaveClass(/is-selected/);
  await expect(dockComboRow).not.toHaveClass(/is-selected/);
  await expect(dockBaseRow.locator('[data-t="inline-sim-panel"]')).toContainText('文明');

  await dockComboRow.locator('[data-t="row-sim-btn"]').click();
  await expect(dockComboRow).toHaveClass(/is-selected/);
  await expect(dockBaseRow).not.toHaveClass(/is-selected/);

  // Malay: 14/14 -> building 10/14 -> Dock 2/14
  await page.locator('.td-aff-clear-input').click();
  await expect(searchInput).toBeFocused();
  await page.locator('#affects button[data-group="building"]').click(); // back to all
  await pickCiv(page, '#affciv', 'Malay');
  await expect(count).toContainText('马来 · 命中 14 / 14 组');
  await expect(ruleItems).toHaveCount(8);

  await page.locator('#affects button[data-group="building"]').click();
  await expect(count).toContainText('马来 · 命中 10 / 14 组');

  await searchInput.fill('船坞');
  await searchInput.press('Enter');
  await expect(count).toContainText('马来 · 命中 2 / 14 组');
  await dockBaseRow.locator('[data-t="row-sim-btn"]').click();
  await expect(dockBaseRow.locator('[data-t="inline-sim-panel"]')).toContainText('3');
  await expect(dockBaseRow.locator('[data-t="inline-sim-panel"]')).toContainText('4');
  await dockComboRow.locator('[data-t="row-sim-btn"]').click();
  await expect(dockComboRow.locator('[data-t="inline-sim-panel"]')).toContainText('海上霸主');

  // Clear search only -> building 10/14, inspect Malay Harbor base (3 -> 5) & combo
  await page.locator('.td-aff-clear-input').click();
  await expect(searchInput).toBeFocused();
  await expect(count).toContainText('马来 · 命中 10 / 14 组');
  await expect(ruleItems.nth(3).locator('[data-t="effect-summary"]')).toHaveText('攻击 +1');
  const harborBaseRow = page.locator('[data-row-key="building-1:b:1189"]');
  const harborComboRow = page.locator('[data-row-key="combo-24:b:1189"]');
  await harborBaseRow.locator('[data-t="row-sim-btn"]').click();
  await expect(harborBaseRow.locator('[data-t="inline-sim-panel"]')).toContainText('3');
  await expect(harborBaseRow.locator('[data-t="inline-sim-panel"]')).toContainText('5');
  await harborComboRow.locator('[data-t="row-sim-btn"]').click();
  await expect(harborComboRow.locator('[data-t="inline-sim-panel"]')).toContainText('海上霸主');

  // Reselect base Harbor, switch to Britons -> notice + cleared + 7/12
  await harborBaseRow.locator('[data-t="row-sim-btn"]').click();
  await expect(harborBaseRow).toHaveClass(/is-selected/);
  await pickCiv(page, '#affciv', 'Britons');
  await expect(page.locator('[data-t="target-excluded-notice"]')).toContainText('巨港已不在当前名单，已清除选择。');
  await expect(page.locator('[data-t="inline-sim-panel"]')).toHaveCount(0);
  await expect(count).toContainText('不列颠 · 命中 7 / 12 组');
  await expect(ruleItems).toHaveCount(8);

  await searchInput.fill('船坞');
  await searchInput.press('Enter');
  await expect(count).toContainText('不列颠 · 命中 2 / 12 组');
  await page.locator('.td-aff-clear-input').click();
  await page.locator('#affects button[data-group="building"]').click();
  await expect(count).toContainText('不列颠 · 命中 12 / 12 组');

  // Re-apply building & clear civ -> 13/41, focus returns to civ picker
  await page.locator('#affects button[data-group="building"]').click();
  await expect(count).toContainText('不列颠 · 命中 7 / 12 组');
  await page.locator('#tech-conditions .td-clear-mini').click();
  await expect(count).toContainText('全部文明 · 命中 13 / 41 组');
  await expect(page.locator('#tech-conditions #affciv')).toBeFocused();
  await expect(page.locator('[data-t="inline-sim-panel"]')).toHaveCount(0);

  // Filter empty -> clear object filters -> 41/41 & focus search input
  await searchInput.fill('不存在的测试对象');
  await searchInput.press('Enter');
  await expect(page.locator('[data-t="affects-filter-empty"]')).toBeVisible();
  await page.getByRole('button', { name: '清空对象筛选', exact: true }).click();
  await expect(count).toContainText('全部文明 · 命中 41 / 41 组');
  await expect(searchInput).toBeFocused();

  // Bad civ query param recovery
  await openRoute(page, '/tech/199?civ=UnknownCiv', '[data-t="tech-query-errors"]');
  await page.locator('[data-t="remove-param-btn"]').first().click();
  await expect(page.locator('[data-t="tech-query-errors"]')).toHaveCount(0);
  await expect(count).toContainText('全部文明 · 命中 41 / 41 组');
});

test('fletching delayed trees loading recovers Malay scope count', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  let releaseTrees: (() => void) | null = null;
  let resolveIntercepted!: () => void;
  const treesIntercepted = new Promise<void>((resolve) => {
    resolveIntercepted = resolve;
  });
  await page.route(/\/assets\/trees-[^/]+\.js$/, async (route) => {
    resolveIntercepted();
    await new Promise<void>((done) => {
      releaseTrees = done;
    });
    await route.continue();
  });
  await page.goto(`${baseURL ?? 'http://127.0.0.1:4173/'}#/tech/199?civ=Malay`, { waitUntil: 'domcontentloaded' });
  await treesIntercepted;
  await expect(page.locator('[data-t="effect-rule-list"] .td-rule-item')).toHaveCount(8);
  await expect(page.locator('[data-t="affects-loading"]')).toBeVisible();
  releaseTrees?.();
  await expect(page.locator('[data-t="affects-count"]')).toContainText('马来 · 命中 14 / 14 组');
  await context.close();
});

test('tech detail special forms: wheelbarrow, bloodlines, guard tower, double-bit axe, partial previews & thumb ring', async ({ page }) => {
  // Wheelbarrow (213) + Mongols
  await openRoute(page, '/tech/213?civ=Mongols', '#tech-research [data-t="effect-rule-list"]', { viewport: { width: 1280, height: 900 } });
  const wbItems = page.locator('#tech-research .td-rule-item');
  await expect(wbItems).toHaveCount(2);
  await expect(wbItems.nth(0).locator('.td-rule-obj')).toContainText('其他');
  await expect(wbItems.nth(1).locator('.td-rule-obj')).toContainText('建筑 · 骡车');
  await expect(wbItems.nth(0).locator('[data-t="effect-summary"]')).toHaveText('移动速度 +10%');
  await expect(wbItems.nth(1).locator('[data-t="effect-summary"]')).toHaveText('移动速度 +10%');
  await expect(page.locator('[data-t="carry-capacity-note"]')).toContainText('均不用于骡车');
  await expect(page.locator('[data-t="affects-count"]')).toContainText('蒙古 · 命中 1 / 1 组');

  // Bloodlines (435) Franks + Castle age: single rule, single clear button keeps age=3 & refocuses civ picker
  await openRoute(page, '/tech/435?civ=Franks&age=3', '#tech-research [data-t="effect-rule-list"]');
  await expect(page.locator('#tech-research .td-rule-list.is-single')).toBeVisible();
  await expect(page.locator('#tech-research .td-rule-col-head')).toHaveCount(0);
  await expect(page.locator('[data-t="effect-scope-note"]')).toHaveCount(0);
  await expect(page.locator('#tech-research .td-rule-count')).toContainText('全目录 45 组');
  await expect(page.locator('#tech-research [data-t="effect-summary"]')).toHaveText('生命值 +20');
  const clearCivBtns = page.locator('#tech-conditions').getByRole('button', { name: /清除/ });
  await expect(clearCivBtns).toHaveCount(1);
  await clearCivBtns.click();
  await expect(page).toHaveURL(/age=3/);
  await expect(page).not.toHaveURL(/civ=Franks/);
  await expect(page.locator('#tech-conditions #affciv')).toBeFocused();

  // Guard Tower (140): single combo rule with full requirements
  await openRoute(page, '/tech/140', '#tech-research [data-t="effect-rule-list"]');
  await expect(page.locator('#tech-research .td-rule-list.is-single')).toBeVisible();
  await expect(page.locator('#tech-research .td-rule-col-head')).toHaveCount(0);
  await expect(page.locator('#tech-research .td-rule-obj')).toContainText('建筑');
  await expect(page.locator('#tech-research .td-rule-count')).toContainText('全目录 4 组');
  await expect(page.locator('#tech-research [data-t="effect-summary"]')).toHaveText('攻击 +1');
  await expect(page.locator('#tech-research [data-t="effect-req"]')).toHaveText('需组合 射箭槽、警戒箭塔');

  // Double-Bit Axe (202): text-only bilingual, no rule table
  await openRoute(page, '/tech/202', '#tech-research');
  await expect(page.locator('#tech-research [data-t="effect-rule-list"]')).toHaveCount(0);
  await expect(page.locator('#tech-research [lang="en"]')).toBeVisible();
  await expect(page.locator('[data-t="effect-coverage-note"]')).toContainText('暂无结构化作用名单');

  // Conscription (625) & Mahayana (834): partial preview, no rule table
  for (const id of [625, 834]) {
    await openRoute(page, `/tech/${id}`, '#tech-research');
    await expect(page.locator('#tech-research [data-t="effect-rule-list"]')).toHaveCount(0);
    await expect(page.locator('[data-t="effect-coverage-note"]')).toContainText('仅展示部分样本');
  }

  // Thumb Ring (437): 6 rules, exact source coefficients preserved, copy/reopen & back
  await openRoute(page, '/tech/437', '#tech-research [data-t="effect-rule-list"]');
  await expect(page.locator('#tech-research .td-rule-item')).toHaveCount(6);
  const src = page.locator('[data-t="effect-source"]');
  await src.locator('summary').click();
  await expect(src).toContainText('v:0.111111');
  await expect(src).toContainText('v:0.111116');
  await expect(src).toContainText('v:0.25');
  await expect(src).toContainText('v:0.250002');
  const shareUrl = page.url();
  await openRoute(page, '/tech/199?tab=affects&civ=Malay&group=building', '#affects [data-t="affects-count"]');
  await expect(page.locator('[data-t="affects-count"]')).toContainText('马来 · 命中 10 / 14 组');
  await page.goto(shareUrl);
  await expect(page.locator('#tech h1')).toContainText('扳指');
  await page.goBack();
  await expect(page.locator('[data-t="affects-count"]')).toContainText('马来 · 命中 10 / 14 组');
});

test('techs catalog 360/390 primary wrap prevents label clipping and age popover returns focus on Escape', async ({ page }) => {
  for (const vp of [{ width: 360, height: 800 }, { width: 390, height: 844 }] as const) {
    await openRoute(page, '/techs', '#tgrid .tech-row', { viewport: vp, theme: 'dark', waitFonts: true });
    await page.locator('#tt button[data-v="UniqueTech"]').click();
    const layout = await page.locator('#techs .tech-filters-primary').evaluate((row) => {
      const chips = [...row.querySelectorAll<HTMLButtonElement>('#tt button')];
      const toggle = row.querySelector<HTMLButtonElement>('.cat-filter-toggle')!;
      return {
        toggleBelow: toggle.getBoundingClientRect().top > chips[0]!.getBoundingClientRect().top + 40,
        minH: Math.min(...chips.map((c) => c.getBoundingClientRect().height)),
        maxOverflowX: Math.max(...chips.map((c) => c.scrollWidth - c.clientWidth)),
      };
    });
    expect(layout.toggleBelow).toBe(true);
    expect(layout.minH).toBeGreaterThanOrEqual(44);
    expect(layout.maxOverflowX).toBeLessThanOrEqual(0);
    await expectNoHorizontalOverflow(page, `techs wrap@${vp.width}`);
  }

  await page.locator('#techs .cat-filter-toggle').click();
  await page.locator('#ta').click();
  await expect(page.locator('.agep-panel')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#ta')).toBeFocused();
});

test('tech detail removes hero text copy, unifies footer share card & cleans invalid query params', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openRoute(page, '/tech/22', '[data-t="tech-share-card"]', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expect(page.locator('#tech .dh-hero').getByRole('button', { name: /复制/ })).toHaveCount(0);
  const card = page.locator('[data-t="tech-share-card"]');
  await expect(card).toHaveCount(1);
  await expect(card.locator('#tech-share-title')).toHaveText('分享织布机资料');
  await expect(card.locator('#tech-share-desc')).toHaveCount(0);
  const beforeSource = await page.evaluate(() => {
    const share = document.querySelector('[data-t="tech-share-card"]');
    const src = document.querySelector('.detail-source');
    return Boolean(share && src && (share.compareDocumentPosition(src) & Node.DOCUMENT_POSITION_FOLLOWING));
  });
  expect(beforeSource).toBe(true);

  await openRoute(page, '/tech/22?age=9&civ=Franks', '[data-t="tech-share-card"]', { viewport: { width: 390, height: 844 }, theme: 'dark' });
  await expect(card.locator('#tech-share-desc')).toHaveText('链接已排除无效条件。');
  const copyBtn = card.getByRole('button', { name: '复制页面链接' });
  await expect(copyBtn).toHaveAttribute('aria-describedby', 'tech-share-desc');
  await expect(copyBtn).toHaveCSS('border-radius', '999px');
  await copyBtn.click();
  await expect(card.getByRole('button', { name: '链接已复制' })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain('civ=Franks');
  expect(copied).not.toContain('age=9');
  await expectNoHorizontalOverflow(page, 'tech invalid query 390 dark');
});

test('route scroll: loom round-trips, ?tab=affects priority over POP/REPLACE, resize tolerance & cold back_forward cancel control', async ({ page, context }) => {
  test.setTimeout(120_000);
  await checkTechsRouteScroll(page, context);
});

test('loom & catalog pickers remove empty circles, align left edges, keep icons & keyboard restore', async ({ page }) => {
  for (const vp of [{ width: 1280, height: 900 }, { width: 390, height: 844 }, { width: 360, height: 800 }] as const) {
    await openRoute(page, '/tech/22', '#affciv', { viewport: vp, theme: 'light', waitFonts: true });
    for (const theme of ['light', 'dark'] as const) {
      await applyTheme(page, theme);
      await nextFrames(page, 2);
      const metrics = await page.evaluate(() => {
        const textLeft = (sel: string) => {
          const el = document.querySelector<HTMLElement>(sel);
          if (!el) throw new Error(`missing ${sel}`);
          const r = document.createRange();
          r.selectNodeContents(el);
          return r.getClientRects()[0]?.left ?? 0;
        };
        return {
          noIco: document.querySelectorAll('#affciv .cp-noico, #tech-age-picker .cp-noico').length,
          civLeft: textLeft('#affciv .cp-name'),
          ageLeft: textLeft('#tech-age-picker .agep-trigger-text'),
          civWidth: document.querySelector('#affciv')!.getBoundingClientRect().width,
          ageWidth: document.querySelector('#tech-age-picker')!.getBoundingClientRect().width,
        };
      });
      expect(metrics.noIco, `loom ${theme}@${vp.width} no .cp-noico`).toBe(0);
      expect(Math.abs(metrics.civLeft - metrics.ageLeft), `loom ${theme}@${vp.width} first-char align`).toBeLessThanOrEqual(2);
      expect(Math.abs(metrics.civWidth - metrics.ageWidth), `loom ${theme}@${vp.width} equal width`).toBeLessThanOrEqual(1);
      await expectNoHorizontalOverflow(page, `loom ${theme}@${vp.width}`);
    }
  }

  await openRoute(page, '/tech/22', '#affciv', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  await page.locator('#affciv').click();
  await expect(page.locator('.cp-panel .cp-opt.none .cp-noico')).toHaveCount(0);
  const noneBox = await page.locator('.cp-panel .cp-opt.none').boundingBox();
  expect(noneBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  await page.locator('.cp-panel .cp-q').fill('zzzzzz');
  await expect(page.locator('[data-t="cp-empty"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#affciv')).toBeFocused();
  await expect(page.locator('#affciv')).toHaveAttribute('data-value', '');

  await page.locator('#tech-age-picker').focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.agep-panel [data-option-value=""] .cp-noico')).toHaveCount(0);
  const optIcon = await page.locator('.agep-panel [data-option-value="3"] .agep-ico').boundingBox();
  expect(Math.round(optIcon?.width ?? 0)).toBe(22);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.locator('#tech-age-picker')).toHaveAttribute('data-value', '3');
  const trigIcon = await page.locator('#tech-age-picker .agep-ico').boundingBox();
  expect(Math.round(trigIcon?.width ?? 0)).toBe(20);
});

test('tech detail sidebar exposes wheel/farm payoff links with default worker counts and free check (issue 2614)', async ({ page }) => {
  await openRoute(page, '/tech/213?civ=Britons&age=2', '[data-t="tech-payoff-block"]', { viewport: { width: 1280, height: 900 } });
  const wbBlock = page.locator('[data-t="tech-payoff-block"]');
  await expect(wbBlock).toContainText('10 名农夫');
  await expect(wbBlock.locator('[data-t="tech-payoff-link"]')).toHaveAttribute('href', /food=10.*wood=10/);

  await openRoute(page, '/tech/13?civ=Britons&age=3', '[data-t="tech-payoff-block"]');
  const hpBlock = page.locator('[data-t="tech-payoff-block"]');
  await expect(hpBlock).toContainText('请先确认已研究前置科技');
  await hpBlock.getByRole('checkbox', { name: '确认已研究马轭' }).check();
  await expect(hpBlock.locator('[data-t="tech-payoff-link"]')).toHaveAttribute('href', /known=14.*food=10/);

  await openRoute(page, '/tech/12?civ=Franks&age=4', '[data-t="tech-payoff-block"]');
  await expect(page.locator('[data-t="tech-payoff-block"]')).toContainText('免费获得');
});
