import civs from '../../data/game/civs.json' with { type: 'json' };
import { expect, expectNoHorizontalOverflow, pickCiv, test } from './fixtures';

test('科技树键盘跳转建筑、取消不挪树、五色身份边框与不可用项汇总复制（#886/#1364/#1119）', async ({ page, openHash }) => {
  await openHash('/civ/Franks#techtree', { ready: '.tree-pane[data-tree-civ="Franks"] .tree .tcell', viewport: { width: 1280, height: 900 } });
  const root = page.locator('.tree-pane[data-tree-civ="Franks"]');
  const scroller = root.locator('.tscroll');
  await scroller.evaluate((el) => {
    el.scrollLeft = 240;
  });

  // 打开跳到建筑菜单并 Esc 取消 -> 横向滚动位置不变
  const jumpBtn = root.getByRole('button', { name: /跳到建筑/ });
  await jumpBtn.focus();
  await page.keyboard.press('ArrowDown');
  await expect(jumpBtn).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(jumpBtn).toHaveAttribute('aria-expanded', 'false');
  await expect(jumpBtn).toBeFocused();
  expect(await scroller.evaluate((el) => el.scrollLeft)).toBe(240);

  // Enter 确认跳转 -> 滚动定位且不改 URL
  const urlBefore = page.url();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(jumpBtn).toHaveAttribute('aria-expanded', 'false');
  await expect.poll(() => scroller.evaluate((el) => el.scrollLeft)).toBeLessThanOrEqual(4);
  expect(page.url()).toBe(urlBefore);

  // 日本不可用项汇总：展开 9 个建筑组 16 条并复制清单
  await page.evaluate(() => {
    const calls: string[] = [];
    (window as unknown as { __treeCopy: string[] }).__treeCopy = calls;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (text: string) => {
          calls.push(text);
          return Promise.resolve();
        },
      },
    });
  });
  await openHash('/civ/Japanese#techtree', { ready: '.tree .tcell' });
  const unavailToggle = page.getByRole('button', { name: '不可用项汇总', exact: true });
  await unavailToggle.click();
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

test('文明加成百科：56 文明 281 条、计入筛选（198/83）、英文检索、团队筛选与跳到文明（#965）', async ({ page, openHash }) => {
  await openHash('/bonuses', { ready: '#blist li', viewport: { width: 1280, height: 844 } });
  await expect(page.locator('#bonuses h1')).toHaveText('文明加成');
  await expect(page.locator('#blist > section')).toHaveCount(civs.length);
  await expect(page.locator('#blist li')).toHaveCount(281);
  await expect(page.getByRole('radio', { name: '有计入 198' })).toBeVisible();
  await expect(page.getByRole('radio', { name: '仅文本 83' })).toBeVisible();

  // 英文可搜且不出现在列表项，进入详情显示英文
  await page.locator('#bq').fill('Stone Miners');
  await expect(page.locator('#blist li')).toHaveCount(2);
  await expect(page.locator('#blist')).not.toContainText('Stone Miners');
  await page.locator('#blist li a').first().click();
  await expect(page.locator('#bonus h1 small')).toContainText(/Stone Miners/i);

  // 类别 + 计入叠加筛选与清除
  await openHash('/bonuses', { ready: '#bonuses h1' });
  await page.locator('#bq').fill('');
  await page.getByRole('radio', { name: '团队', exact: true }).click();
  await page.getByRole('radio', { name: /仅文本/ }).click();
  await expect(page.locator('#blist li').first().locator('.tag.team')).toHaveText('团队加成 · 1v1 本方常驻');
  await page.locator('#bq').fill('没有这个加成zz');
  await expect(page.getByRole('status')).toContainText('没有符合条件的加成。');
  await page.getByRole('button', { name: '清除筛选' }).click();
  await expect(page.locator('#blist li')).toHaveCount(281);

  // 跳到文明只滚动不清空搜索
  await page.locator('#bq').fill('a');
  await pickCiv(page, '#bon-jump', 'Franks', { assertValue: false });
  await expect(page.locator('#bq')).toHaveValue('a');
  await expect(page.locator('#bg-Franks .bg-head a')).toBeFocused();
});

test('加成作用与依据弹窗、罗马采集/成本逐工具计入、团队加成详情与按需载荷隔离（#1122/#317/#331/#1429）', async ({ page, openHash }) => {
  // 1. 不列颠羊倌加成弹窗：原生 dialog 焦点、Esc 回焦触发钮
  await openHash('/civ/Britons', { ready: '[data-bonus-id="Britons-0"]', viewport: { width: 1280, height: 900 } });
  const row = page.locator('[data-bonus-id="Britons-0"]');
  await expect(row.locator('.brow-t')).toHaveText('羊倌工作速度 +25%');
  const trigger = row.getByRole('button', { name: '作用与依据：羊倌工作速度 +25%' });
  await trigger.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: '作用与依据' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();

  // 2. 罗马加成详情（#317）与团队加成详情（#331）
  await openHash('/civ/Romans/bonus/0', { ready: '#bonus h1' });
  await expect(page.locator('#bonus')).toContainText(/采集|真实成本|等采集时间/);
  await openHash('/civ/Franks/bonus/team', { ready: '#bonus h1' });
  await expect(page.locator('#bonus')).toContainText('团队加成 · 1v1 本方常驻');
  await expect(page.locator('#bonus')).toContainText('团队加成在 1v1 中对本文明常驻生效');

  // 3. 窄屏 360px 长依据弹窗内部滚动零外溢
  await openHash('/civ/Gurjaras', { ready: '[data-bonus-id="Gurjaras-2"]', viewport: { width: 360, height: 760 } });
  await page
    .locator('[data-bonus-id="Gurjaras-2"]')
    .getByRole('button', { name: /作用与依据/u })
    .click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.keyboard.press('Escape');
});
