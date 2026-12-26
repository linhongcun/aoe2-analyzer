/**
 * 市场双向覆盖与撤销、同案分享重开、坏链重置恢复、键盘与触屏代表操作回归（issue 2626 / P2-3）。
 */
import { expect, test } from '@playwright/test';
import { guardPage } from './fixtures';
import { openRoute, withIsolatedPage } from './helpers/journey';
import { marketHash, RELIC_CHUNK_RE } from './helpers/production';

guardPage();

test('/market: bidirectional A<->B overwrite & undo, same-plan share reload, bad link reset & no relic chunk', async ({ page }) => {
  const relicReqs: string[] = [];
  page.on('request', (req) => {
    if (RELIC_CHUNK_RE.test(req.url())) relicReqs.push(req.url());
  });

  // 1. A 覆盖 B -> 反馈 + 焦点落撤销 -> 撤销恢复双案
  await openRoute(page, '/market', '[data-testid="market-saving-summary"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('market-gold-balance-0')).toContainText('31 金');
  await expect(page.getByTestId('market-gold-balance-1')).toContainText('88 金');
  await page.getByRole('button', { name: '用 A 覆盖 B', exact: true }).click();
  await expect(page.locator('#market-feedback-text')).toContainText('A 已保留，B 已被覆盖。');
  await expect(page.locator('#market-undo')).toBeFocused();
  await expect(page.locator('.market-summary.is-merged')).toHaveCount(1);
  await page.locator('#market-undo').click();
  await expect(page.locator('#market-feedback-text')).toContainText('已恢复方案 B。');
  await expect(page.locator('.market-summary')).toHaveCount(2);

  // 2. B 覆盖 A -> 撤销恢复；再覆盖并刷新同案 URL（重开后余 88 金且无撤销栏）
  await page.getByRole('button', { name: '用 B 覆盖 A', exact: true }).click();
  await expect(page.locator('#market-feedback-text')).toContainText('B 已保留，A 已被覆盖。');
  await expect(page.locator('#market-undo')).toBeFocused();
  await page.locator('#market-undo').click();
  await expect(page.locator('#market-feedback-text')).toContainText('已恢复方案 A。');
  await expect(page.locator('.market-summary')).toHaveCount(2);

  await page.getByRole('button', { name: '用 B 覆盖 A', exact: true }).click();
  await expect(page.locator('.market-summary.is-merged')).toHaveCount(1);
  const samePlanUrl = page.url();
  await page.reload();
  await expect(page.locator('.market-summary.is-merged')).toHaveCount(1);
  await expect(page.getByTestId('market-gold-balance-0')).toContainText('88 金');
  await expect(page.locator('#market-undo')).toHaveCount(0);
  expect(page.url()).toBe(samePlanUrl);

  // 3. 差异报价（萨拉森 5% vs 不列颠行会 15%）
  await openRoute(page, marketHash({ civ: 'Saracens' }, { civ: 'Britons', guilds: true }), '[data-testid="market-summary-0"]');
  await expect(page.getByTestId('market-summary-0')).toContainText('5%');
  await expect(page.getByTestId('market-summary-1')).toContainText('15%');

  // 4. 坏链告警并重置两案（不出现虚假撤销）
  await openRoute(page, '/market?v=2&state=bad', '[role="alert"]');
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByRole('button', { name: '重置两案', exact: true }).click();
  await expect(page.getByTestId('market-saving-summary')).toBeVisible();
  await expect(page.locator('#market-undo')).toHaveCount(0);

  // 5. 市场页不提前下载圣物分块
  expect(relicReqs).toEqual([]);
});

test('/market: keyboard Enter & real touch tap for edit-B and upward jump', async ({ page, browser }) => {
  // 键盘操作：滚至编辑区后聚焦「看结果」并按 Enter 回到标题
  await openRoute(page, '/market', '[data-testid="market-saving-summary"]', { viewport: { width: 390, height: 844 }, theme: 'light' });
  await page.locator('.market-edit-panel').scrollIntoViewIfNeeded();
  const jumpBtn = page.getByRole('button', { name: '看结果' });
  await expect(jumpBtn).toBeVisible();
  await jumpBtn.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#market-compare-title')).toBeFocused();
  await expect(page.getByRole('button', { name: '看结果' })).toHaveCount(0);

  // 真实触屏操作：390×844 深色主题轻点「编辑方案 B」与「看结果」
  await withIsolatedPage(
    browser,
    async (touchPage) => {
      await openRoute(touchPage, '/market', '[data-testid="market-saving-summary"]', { viewport: { width: 390, height: 844 }, theme: 'dark' });
      const editB = touchPage.getByRole('button', { name: '编辑方案 B', exact: true });
      await editB.scrollIntoViewIfNeeded();
      const editBox = await editB.boundingBox();
      if (!editBox) throw new Error('edit-B button has no touch box');
      await touchPage.touchscreen.tap(editBox.x + editBox.width / 2, editBox.y + editBox.height / 2);
      await expect(touchPage.locator('#market-edit-b')).toHaveAttribute('aria-pressed', 'true');
      await expect(touchPage.locator('[data-market-critical="1"]')).toHaveCount(1);

      const jump = touchPage.getByRole('button', { name: '看结果' });
      await expect(jump).toBeVisible();
      const jumpBox = await jump.boundingBox();
      if (!jumpBox) throw new Error('jump button has no touch box');
      await touchPage.touchscreen.tap(jumpBox.x + jumpBox.width / 2, jumpBox.y + jumpBox.height / 2);
      await expect(touchPage.locator('#market-compare-title')).toBeFocused();
    },
    { width: 390, height: 844 },
    { isMobile: true, hasTouch: true },
  );
});
