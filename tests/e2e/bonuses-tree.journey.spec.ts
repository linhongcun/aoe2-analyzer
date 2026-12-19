/**
 * Bonuses & Tech Tree journey: tech tree keyboard building jump & unavailable summary copy,
 * 56-civ 281-bonus encyclopedia filtering/search, bonus detail & modal focus loop,
 * coverage tool links & responsive WCAG AA hygiene.
 */
import civs from '../../data/game/civs.json' with { type: 'json' };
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

test('tech tree keyboard jump, Esc cancel without scrolling & Japanese unavailable summary copy', async ({ page }) => {
  await openRoute(page, '/civ/Franks#techtree', '.tree-pane[data-tree-civ="Franks"] .tree .tcell', {
    viewport: { width: 1280, height: 900 },
  });
  const root = page.locator('.tree-pane[data-tree-civ="Franks"]');
  const scroller = root.locator('.tscroll');
  await scroller.evaluate((el) => {
    el.scrollLeft = 240;
  });

  const jumpBtn = root.getByRole('button', { name: /跳到建筑/ });
  await jumpBtn.focus();
  await page.keyboard.press('ArrowDown');
  await expect(jumpBtn).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(jumpBtn).toBeFocused();
  expect(await scroller.evaluate((el) => el.scrollLeft)).toBe(240);

  const urlBefore = page.url();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect.poll(() => scroller.evaluate((el) => el.scrollLeft)).toBeLessThanOrEqual(4);
  expect(page.url()).toBe(urlBefore);

  // Japanese unavailable summary lists 9 groups / 16 items & copies checklist
  await page.evaluate(() => {
    const calls: string[] = [];
    (window as unknown as { __treeCopy: string[] }).__treeCopy = calls;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: (text: string) => (calls.push(text), Promise.resolve()) },
    });
  });
  await openRoute(page, '/civ/Japanese#techtree', '.tree .tcell');
  await page.getByRole('button', { name: '不可用项汇总', exact: true }).click();
  const summary = page.getByTestId('tree-unavailable-summary');
  await expect(summary).toHaveAttribute('aria-busy', 'false');
  await expect(summary.locator('.tsum-group')).toHaveCount(9);
  await expect(summary.locator('.tsum-item')).toHaveCount(16);
  await summary.getByRole('button', { name: /^复制(清单|已列出清单)$/ }).click();
  await expect(summary.getByRole('status')).toContainText('已复制日本的全部清单');
  const copied = await page.evaluate(() => (window as unknown as { __treeCopy: string[] }).__treeCopy[0]!);
  expect(copied.match(/^- /gm)).toHaveLength(16);
  expect(copied).toContain('轮作');
});

test('bonuses encyclopedia: 56 civs / 281 entries, English search, team filter, modal & detail coverage', async ({ page }) => {
  await openRoute(page, '/bonuses', '#blist li', { viewport: { width: 1280, height: 844 } });
  await expect(page.locator('#bonuses h1')).toHaveText('文明加成');
  await expect(page.locator('#blist > section')).toHaveCount(civs.length);
  await expect(page.locator('#blist li')).toHaveCount(281);

  // English search finds Stone Miners without leaking English text in list rows
  await page.locator('#bq').fill('Stone Miners');
  await expect(page.locator('#blist li')).toHaveCount(2);
  await expect(page.locator('#blist')).not.toContainText('Stone Miners');
  await page.locator('#blist li a').first().click();
  await expect(page.locator('#bonus h1 small')).toContainText(/Stone Miners/i);

  // Team + text-only filter & empty reset
  await openRoute(page, '/bonuses', '#bonuses h1');
  await page.locator('#bq').fill('');
  await page.getByRole('radio', { name: '团队', exact: true }).click();
  await page.getByRole('radio', { name: /仅文本/ }).click();
  await expect(page.locator('#blist li').first().locator('.tag.team')).toHaveText('团队加成 · 1v1 本方常驻');
  await page.locator('#bq').fill('没有这个加成zz');
  await expect(page.locator('#blist[role="status"]')).toContainText('没有符合条件的加成。');
  await page.getByRole('button', { name: '清除筛选' }).click();
  await expect(page.locator('#blist li')).toHaveCount(281);

  // Jump to civ preserves search query
  await page.locator('#bq').fill('a');
  await pickCiv(page, '#bon-jump', 'Franks', { assertValue: false });
  await expect(page.locator('#bq')).toHaveValue('a');

  // Civ detail bonus modal focus & Esc return
  await openRoute(page, '/civ/Britons', '[data-bonus-id="Britons-0"]');
  const trigger = page.locator('[data-bonus-id="Britons-0"]').getByRole('button', { name: /作用与依据/ });
  await trigger.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();

  // Bonus coverage details (Romans eco, Franks team, Spanish builder) + responsive Axe
  await openRoute(page, '/civ/Romans/bonus/0', '#bonus h1');
  await expect(page.locator('#bonus')).toContainText(/采集|真实成本|等采集时间/);
  await openRoute(page, '/civ/Franks/bonus/team', '#bonus h1');
  await expect(page.locator('#bonus')).toContainText('团队加成 · 1v1 本方常驻');

  await expectResponsiveClean(page, { scope: '#bonus', widths: [360, 1280], themes: ['light', 'dark'], label: 'bonus-detail' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectAxeClean(page, { include: '#bonus', tags: AXE_TAGS, label: 'bonus-detail axe' });
  await expectNoHorizontalOverflow(page);
});
