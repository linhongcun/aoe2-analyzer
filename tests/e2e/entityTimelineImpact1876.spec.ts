import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

const VIEWPORTS = [
  [1280, 800],
  [390, 844],
  [360, 760],
] as const;

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

async function assertNoWrapAndTouch(page: Page, section: Locator) {
  const metrics = await section.evaluate((root) => {
    let wrapped = 0;
    for (const el of root.querySelectorAll('.num.nw, .et-res.nw, .et-impact.nw, .et-filter-btn.nw, .et-filter-status .nw')) {
      const range = document.createRange();
      range.selectNodeContents(el);
      const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
      if (rects.length > 1 && Math.max(...rects.map((r) => r.top)) >= Math.min(...rects.map((r) => r.bottom)) - 1) wrapped += 1;
    }
    const smallControls: string[] = [];
    for (const el of root.querySelectorAll<HTMLElement>('.et-filter-btn, .et-toggle, .et-source a')) {
      const r = el.getBoundingClientRect();
      if (r.width < 44 - 0.5 || r.height < 44 - 0.5) {
        smallControls.push(`${el.className}:${Math.round(r.width)}x${Math.round(r.height)}`);
      }
    }
    return { overflow: document.documentElement.scrollWidth > innerWidth, wrapped, smallControls };
  });
  expect(metrics.overflow, 'horizontal overflow').toBe(false);
  expect(metrics.wrapped, 'nw wrapped').toBe(0);
  expect(metrics.smallControls, 'controls < 44x44').toEqual([]);
}

async function assertGroupCountsMatchEntries(section: Locator) {
  const pairs = await section.evaluate((root) =>
    [...root.querySelectorAll<HTMLElement>('.et-group')].map((group) => ({
      label: group.querySelector('.et-group-title')?.textContent?.trim() ?? '',
      badge: group.querySelector('.et-group-count')?.textContent?.trim() ?? '',
      actual: group.querySelectorAll('.et-entry').length,
    })),
  );
  for (const row of pairs) {
    expect(row.badge, row.label).toBe(`${row.actual} 条`);
  }
  return pairs;
}

test('四路径折叠恢复状态机、幂等点击、同源切实体双复位与 URL 零污染', async ({ page }) => {
  const errors = watchErrors(page);

  // 战车 #/unit/1759（真实分布：5 时代 7 条 = buff 3 / nerf 4，零命中 rework/other 隐藏）
  await page.goto('./#/unit/1759?tab=history');
  const unitSec = page.locator('#unit-history');
  const filters = unitSec.getByTestId('et-filters');
  await expect(filters).toBeVisible();
  await expect(filters).toHaveAttribute('role', 'group');
  await expect(filters).toHaveAttribute('aria-label', '按变更类型筛选更新日志');
  await expect(filters.locator('button[data-filter]')).toHaveCount(3);
  await expect(filters.locator('button[data-filter="all"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(filters.locator('button[data-filter="all"] .et-filter-count')).toHaveText('7');
  await expect(filters.locator('button[data-filter="buff"] .et-filter-count')).toHaveText('3');
  await expect(filters.locator('button[data-filter="nerf"] .et-filter-count')).toHaveText('4');
  await expect(filters.locator('button[data-filter="rework"]')).toHaveCount(0);
  await expect(filters.locator('button[data-filter="other"]')).toHaveCount(0);

  const initialUrl = page.url();
  const toggle = unitSec.locator('.et-toggle');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(unitSec.locator('.et-group')).toHaveCount(3);
  await expect(unitSec.locator('.et-entry')).toHaveCount(3);

  // 路径 1：已收起 -> 选「增强」（跨折叠区展开成王败寇 2 条 + 皇家山脉 1 条）-> 幂等点击 -> 切回「全部」恢复已收起
  await filters.locator('button[data-filter="buff"]').click();
  expect(page.url()).toBe(initialUrl);
  await expect(filters.locator('button[data-filter="buff"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(filters.locator('button[data-filter="all"]')).toHaveAttribute('aria-pressed', 'false');
  await expect(toggle).toHaveCount(0);
  await expect(unitSec.locator('.et-count')).toContainText('5 个时代');
  await expect(unitSec.locator('.et-count')).toContainText('7 条');
  const status = unitSec.getByTestId('et-filter-status');
  await expect(status).toBeVisible();
  await expect(status).toHaveAttribute('role', 'status');
  await expect(status).toHaveText('筛选「增强」（已展开全部时代）：2 个时代 · 3 条');
  await expect(unitSec.locator('.et-group')).toHaveCount(2);
  await expect(unitSec.locator('.et-entry')).toHaveCount(3);
  await expect(unitSec.locator('.et-entry[data-impact="buff"]')).toHaveCount(3);
  await expect(unitSec.locator('.et-group.is-latest .et-group-title')).toHaveText('成王败寇');
  await expect(unitSec.locator('.et-group.is-latest .et-node svg.et-node-ic')).toHaveCount(1);
  await assertGroupCountsMatchEntries(unitSec);

  // 幂等再点已激活胶囊
  await filters.locator('button[data-filter="buff"]').click();
  await expect(filters.locator('button[data-filter="buff"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(unitSec.locator('.et-entry')).toHaveCount(3);

  // 切回全部 -> 状态提示消失、恢复已收起态
  await filters.locator('button[data-filter="all"]').click();
  expect(page.url()).toBe(initialUrl);
  await expect(status).toHaveCount(0);
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(unitSec.locator('.et-group')).toHaveCount(3);
  await expect(unitSec.locator('.et-entry')).toHaveCount(3);

  // 路径 2：先展开 -> 选「增强」-> 横向切「削弱」-> 切回「全部」恢复已展开态
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(unitSec.locator('.et-group')).toHaveCount(5);
  await expect(unitSec.locator('.et-entry')).toHaveCount(7);
  await filters.locator('button[data-filter="buff"]').click();
  await expect(toggle).toHaveCount(0);
  await expect(unitSec.locator('.et-entry')).toHaveCount(3);
  await filters.locator('button[data-filter="nerf"]').click();
  expect(page.url()).toBe(initialUrl);
  await expect(status).toHaveText('筛选「削弱」（已展开全部时代）：4 个时代 · 4 条');
  await expect(unitSec.locator('.et-group')).toHaveCount(4);
  await expect(unitSec.locator('.et-entry[data-impact="nerf"]')).toHaveCount(4);
  await assertGroupCountsMatchEntries(unitSec);
  await filters.locator('button[data-filter="all"]').click();
  await expect(status).toHaveCount(0);
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(unitSec.locator('.et-group')).toHaveCount(5);
  await expect(unitSec.locator('.et-entry')).toHaveCount(7);

  // 路径 3：同源切实体双复位（保加利亚骑兵 #/unit/1225 -> 下马 #/unit/1252）
  await page.goto('./#/unit/1225');
  await expect(unitSec.getByTestId('et-shared-note')).toBeVisible();
  await expect(filters.locator('button[data-filter]')).toHaveCount(5);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await filters.locator('button[data-filter="nerf"]').click();
  await expect(filters.locator('button[data-filter="nerf"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(unitSec.locator('.et-entry[data-impact="nerf"]')).toHaveCount(2);

  await page.evaluate(() => {
    window.location.hash = '/unit/1252';
  });
  await expect(unitSec.getByTestId('et-shared-note')).toBeVisible();
  await expect(filters.locator('button[data-filter="all"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(status).toHaveCount(0);
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(unitSec.locator('.et-group')).toHaveCount(3);
  expect(errors).toEqual([]);
});

test('无折叠多分类、单分类、零记录边界与三类入口代表实数据核验', async ({ page }) => {
  const errors = watchErrors(page);

  // 无折叠多分类（古拉姆 #/unit/1747 <-> #/unit/1749：2 时代 2 条 = buff 1 / nerf 1）
  await page.goto('./#/unit/1747?tab=history');
  const unitSec = page.locator('#unit-history');
  const filters = unitSec.getByTestId('et-filters');
  await expect(filters.locator('button[data-filter]')).toHaveCount(3);
  await expect(unitSec.locator('.et-toggle')).toHaveCount(0);
  await filters.locator('button[data-filter="buff"]').click();
  const status = unitSec.getByTestId('et-filter-status');
  await expect(status).toHaveText('筛选「增强」：1 个时代 · 1 条');
  await expect(status).not.toContainText('已展开全部时代');
  await expect(unitSec.locator('.et-entry[data-impact="buff"]')).toHaveCount(1);

  await page.evaluate(() => {
    window.location.hash = '/unit/1749';
  });
  await expect(filters.locator('button[data-filter="all"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(status).toHaveCount(0);
  await expect(unitSec.locator('.et-entry')).toHaveCount(2);

  // 单分类（骡车 #/building/1808：1 时代 1 条 buff，隐藏筛选栏但保留总计数与条内徽章）
  await page.goto('./#/building/1808?tab=history');
  const bldSec = page.locator('#building-history');
  await expect(bldSec.locator('.et-count')).toContainText('1 个时代');
  await expect(bldSec.locator('.et-count')).toContainText('1 条');
  await expect(bldSec.locator('.et-impact.is-buff')).toHaveText('增强');
  await expect(bldSec.getByTestId('et-filters')).toHaveCount(0);
  await expect(bldSec.getByTestId('et-filter-status')).toHaveCount(0);

  // 零记录（丹麦人 #/civ/Danes、辽刀兵 #/unit/1920）
  await page.goto('./#/civ/Danes');
  const danes = page.getByTestId('civ-patches');
  await expect(danes.getByTestId('et-empty')).toBeVisible();
  await expect(danes.locator('.et-count')).toHaveCount(0);
  await expect(danes.getByTestId('et-filters')).toHaveCount(0);
  await expect(danes.locator('.et-impact')).toHaveCount(0);

  await page.goto('./#/unit/1920?tab=history');
  await expect(unitSec.getByTestId('et-empty')).toBeVisible();
  await expect(unitSec.locator('.et-count')).toHaveCount(0);
  await expect(unitSec.getByTestId('et-shared-note')).toHaveCount(0);
  await expect(unitSec.getByTestId('et-filters')).toHaveCount(0);
  await expect(unitSec.locator('.et-impact')).toHaveCount(0);

  // 文明阿兹特克 #/civ/Aztecs（9 时代 25 条 = 9/3/2/11）与建筑兵营 #/building/12（9 时代 34 条 = 12/4/4/14）
  await page.goto('./#/civ/Aztecs#patches');
  const aztecs = page.getByTestId('civ-patches');
  await expect(aztecs.locator('button[data-filter]')).toHaveCount(5);
  await expect(aztecs.locator('button[data-filter="all"] .et-filter-count')).toHaveText('25');
  await expect(aztecs.locator('button[data-filter="buff"] .et-filter-count')).toHaveText('9');
  await expect(aztecs.locator('button[data-filter="nerf"] .et-filter-count')).toHaveText('3');
  await expect(aztecs.locator('button[data-filter="rework"] .et-filter-count')).toHaveText('2');
  await expect(aztecs.locator('button[data-filter="other"] .et-filter-count')).toHaveText('11');
  await aztecs.locator('button[data-filter="rework"]').click();
  await expect(aztecs.getByTestId('et-filter-status')).toHaveText('筛选「调整」（已展开全部时代）：2 个时代 · 2 条');
  await expect(aztecs.locator('.et-entry[data-impact="rework"]')).toHaveCount(2);
  await assertGroupCountsMatchEntries(aztecs);

  await page.goto('./#/building/12?tab=history');
  await expect(bldSec.locator('button[data-filter]')).toHaveCount(5);
  await expect(bldSec.locator('button[data-filter="all"] .et-filter-count')).toHaveText('34');
  await expect(bldSec.locator('button[data-filter="buff"] .et-filter-count')).toHaveText('12');
  await expect(bldSec.locator('button[data-filter="nerf"] .et-filter-count')).toHaveText('4');
  await expect(bldSec.locator('button[data-filter="rework"] .et-filter-count')).toHaveText('4');
  await expect(bldSec.locator('button[data-filter="other"] .et-filter-count')).toHaveText('14');
  await expect(bldSec.locator('.et-impact.is-buff').first()).toHaveText('增强');
  await expect(bldSec.locator('.et-impact.is-nerf').first()).toHaveText('削弱');
  await expect(bldSec.locator('.et-impact.is-rework').first()).toHaveText('调整');
  await expect(bldSec.locator('.et-impact.is-other').first()).toHaveText('其他');
  expect(errors).toEqual([]);
});

test('键盘操作、焦点保留与文明页 CSS 防穿透守卫（hover 锁定 / 计数色 / 焦点环）', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('./#/civ/Aztecs#patches');
  const sec = page.getByTestId('civ-patches');
  const allBtn = sec.locator('button[data-filter="all"]');
  const buffBtn = sec.locator('button[data-filter="buff"]');
  const nerfBtn = sec.locator('button[data-filter="nerf"]');
  await expect(allBtn).toBeVisible();

  // 键盘 Tab + Enter / Space 切换，焦点停留在当前按钮上且单焦点环无 box-shadow
  await allBtn.focus();
  await page.keyboard.press('Tab');
  await expect(buffBtn).toBeFocused();
  const focusStyle = await buffBtn.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { outlineStyle: cs.outlineStyle, outlineWidth: cs.outlineWidth, boxShadow: cs.boxShadow };
  });
  expect(focusStyle).toEqual({ outlineStyle: 'solid', outlineWidth: '2px', boxShadow: 'none' });

  await page.keyboard.press('Enter');
  await expect(buffBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(buffBtn).toBeFocused();
  await expect(sec.getByTestId('et-filter-status')).toContainText('筛选「增强」');

  await page.keyboard.press('Tab');
  await expect(nerfBtn).toBeFocused();
  await page.keyboard.press('Space');
  await expect(nerfBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(nerfBtn).toBeFocused();
  await expect(sec.getByTestId('et-filter-status')).toContainText('筛选「削弱」');

  // 防穿透守卫：active 态悬停不被 base.css button:hover 洗掉，且计数数字无 opacity < 1 且不被 .civ-read 琥珀色污染
  const activeBeforeHover = await nerfBtn.evaluate((el) => {
    const cs = getComputedStyle(el);
    const countCs = getComputedStyle(el.querySelector('.et-filter-count')!);
    return { bg: cs.backgroundColor, color: cs.color, border: cs.borderTopColor, countOpacity: countCs.opacity, countColor: countCs.color };
  });
  await nerfBtn.hover();
  const activeOnHover = await nerfBtn.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { bg: cs.backgroundColor, color: cs.color, border: cs.borderTopColor };
  });
  expect(activeOnHover).toEqual({ bg: activeBeforeHover.bg, color: activeBeforeHover.color, border: activeBeforeHover.border });
  expect(activeBeforeHover.countOpacity).toBe('1');
  expect(activeBeforeHover.countColor).toBe(activeBeforeHover.color);

  const civNumLeak = await sec.evaluate((root) => {
    const readRoot = document.querySelector('.civ-read')!;
    const probe = document.createElement('span');
    probe.style.color = getComputedStyle(readRoot).getPropertyValue('--civ-gold').trim();
    readRoot.appendChild(probe);
    const gold = getComputedStyle(probe).color;
    probe.remove();
    const counts = [...root.querySelectorAll<HTMLElement>('.et-filter-count.num, .et-filter-status .num')];
    return counts.some((el) => getComputedStyle(el).color === gold || getComputedStyle(el).opacity !== '1');
  });
  expect(civNumLeak).toBe(false);
  expect(errors).toEqual([]);
});

for (const theme of ['light', 'dark'] as const) {
  test(`1280/390/360 响应式、360 兵营 3+2 自然换行、既有回归与 axe 零违规（${theme}）`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);

    const cases = [
      { url: './#/building/12?tab=history', sel: '#building-history', filter: 'other', expectedCount: 14 },
      { url: './#/civ/Aztecs#patches', sel: '[data-testid="civ-patches"]', filter: 'rework', expectedCount: 2 },
      { url: './#/unit/1759?tab=history', sel: '#unit-history', filter: 'buff', expectedCount: 3 },
    ] as const;

    for (const item of cases) {
      await page.setViewportSize({ width: VIEWPORTS[0][0], height: VIEWPORTS[0][1] });
      await page.goto(item.url);
      const sec = page.locator(item.sel);
      await expect(sec.getByTestId('et-filters')).toBeVisible();

      for (const [width, height] of VIEWPORTS) {
        await page.setViewportSize({ width, height });
        await sec.locator('button[data-filter="all"]').click();
        await assertNoWrapAndTouch(page, sec);
        if (item.sel === '#building-history' && width === 360) {
          const rows = await sec.evaluate((root) => {
            const tops: number[] = [];
            for (const btn of root.querySelectorAll<HTMLElement>('.et-filter-btn')) {
              const top = Math.round(btn.getBoundingClientRect().top);
              if (!tops.some((t) => Math.abs(t - top) < 4)) tops.push(top);
            }
            return tops.length;
          });
          expect(rows, '360px 兵营 5 胶囊自然 3+2 换行而非通栏 5 行').toBe(2);
        }
        const axeAll = await new AxeBuilder({ page }).include(item.sel).withTags(['wcag2a', 'wcag2aa']).analyze();
        expect(axeAll.violations, `${theme} ${width} ${item.sel} all`).toEqual([]);

        await sec.locator(`button[data-filter="${item.filter}"]`).click();
        await expect(sec.locator(`.et-entry[data-impact="${item.filter}"]`)).toHaveCount(item.expectedCount);
        await assertNoWrapAndTouch(page, sec);
        const axeFiltered = await new AxeBuilder({ page }).include(item.sel).withTags(['wcag2a', 'wcag2aa']).analyze();
        expect(axeFiltered.violations, `${theme} ${width} ${item.sel} ${item.filter}`).toEqual([]);
      }
    }
    expect(errors).toEqual([]);
  });
}
