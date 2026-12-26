/**
 * 市场默认对比态（不列颠无/有行会 31 vs 88 省 57 金）、窄屏结果优先、
 * 向上回跳「看结果」、单观察对象、追加置后、合并手改撤销与 360/390 双主题 Axe（issue 2626）。
 */
import { expect, test } from '@playwright/test';
import { expectAxeClean, expectNoHorizontalOverflow, guardPage } from './fixtures';
import { openRoute } from './helpers/journey';

guardPage();

test('market default comparison, narrow result-first, upward jump, critical uniqueness & error focus', async ({ page }) => {
  await openRoute(page, '/market', '[data-testid="market-saving-summary"]', { viewport: { width: 390, height: 844 } });
  await expect(page.getByTestId('market-gold-balance-0')).toContainText('31 金');
  await expect(page.getByTestId('market-gold-balance-1')).toContainText('88 金');
  await expect(page.getByTestId('market-saving-summary')).toContainText('方案 B 净省 57 金');

  // 窄屏 <= 900px 结果区排在编辑区之前
  const order = await page.evaluate(() => {
    const side = document.querySelector('.market-side')!.getBoundingClientRect();
    const edit = document.querySelector('.market-edit-panel')!.getBoundingClientRect();
    return { sideTop: side.top, editTop: edit.top };
  });
  expect(order.sideTop).toBeLessThan(order.editTop);

  // P1-4: 390×844 浅深双主题首屏同时清晰对比 A/B 两案（费率、成交与余金均严格位于底栏上方）
  for (const theme of ['light', 'dark'] as const) {
    await openRoute(page, '/market', '[data-testid="market-saving-summary"]', { viewport: { width: 390, height: 844 }, theme, waitFonts: true });
    await page.waitForTimeout(200);
    const bounds = await page.evaluate(() => {
      const dock = document.querySelector('.tool-head-dock-fixed')?.getBoundingClientRect();
      const dockTop = dock && dock.height > 0 ? dock.top : 844;
      const rectBottom = (sel: string) => document.querySelector(sel)?.getBoundingClientRect().bottom ?? Infinity;
      return {
        dockTop,
        savingBottom: rectBottom('[data-testid="market-saving-summary"]'),
        aFeeBottom: rectBottom('[data-testid="market-summary-0"] .market-civ-line'),
        aProgBottom: rectBottom('[data-testid="market-progress-0"]'),
        aGoldBottom: rectBottom('[data-testid="market-gold-balance-0"]'),
        bFeeBottom: rectBottom('[data-testid="market-summary-1"] .market-civ-line'),
        bProgBottom: rectBottom('[data-testid="market-progress-1"]'),
        bGoldBottom: rectBottom('[data-testid="market-gold-balance-1"]'),
        bCardBottom: rectBottom('[data-testid="market-summary-1"]'),
      };
    });
    expect(bounds.dockTop, `${theme} dock visible`).toBeGreaterThan(700);
    expect(bounds.savingBottom, `${theme} saving`).toBeLessThan(bounds.dockTop);
    expect(bounds.aFeeBottom, `${theme} A fee`).toBeLessThan(bounds.dockTop);
    expect(bounds.aProgBottom, `${theme} A prog`).toBeLessThan(bounds.dockTop);
    expect(bounds.aGoldBottom, `${theme} A gold`).toBeLessThan(bounds.dockTop);
    expect(bounds.bFeeBottom, `${theme} B fee`).toBeLessThan(bounds.dockTop);
    expect(bounds.bProgBottom, `${theme} B prog`).toBeLessThan(bounds.dockTop);
    expect(bounds.bGoldBottom, `${theme} B gold`).toBeLessThan(bounds.dockTop);
    expect(bounds.bCardBottom, `${theme} B card`).toBeLessThan(bounds.dockTop);
    await expectNoHorizontalOverflow(page, `market-first-screen-390-${theme}`);
  }
  await openRoute(page, '/market', '[data-testid="market-saving-summary"]', { viewport: { width: 390, height: 844 }, theme: 'light' });

  // 追加区位于全部主卡明细入口之后，且不含 data-market-critical
  const nextAfterSummaries = await page.evaluate(() => {
    const details = [...document.querySelectorAll('.market-detail-link')];
    const nextWrap = document.querySelector('.market-next-compare-wrap');
    if (!nextWrap || details.length !== 2) return false;
    const lastDetail = details[details.length - 1]!;
    return (lastDetail.compareDocumentPosition(nextWrap) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0 &&
      nextWrap.querySelectorAll('[data-market-critical]').length === 0;
  });
  expect(nextAfterSummaries).toBe(true);

  // 首屏当前案恰好 1 个 critical；首屏结果可见时无「看结果」向上回跳按钮
  await expect(page.locator('[data-market-critical="0"]')).toHaveCount(1);
  await expect(page.getByRole('button', { name: '看结果' })).toHaveCount(0);

  // 滚至编辑区后显示「看结果」，点击向上回跳聚焦 market-compare-title 并隐藏按钮
  await page.locator('.market-edit-panel').scrollIntoViewIfNeeded();
  const jumpBtn = page.getByRole('button', { name: '看结果' });
  await expect(jumpBtn).toBeVisible();
  await jumpBtn.click();
  await expect(page.locator('#market-compare-title')).toBeFocused();
  await expect(page.getByRole('button', { name: '看结果' })).toHaveCount(0);

  // 切换编辑方案 B 后观察对象切至 1 且不抢焦点
  await page.locator('#market-edit-b').click();
  await expect(page.locator('#market-edit-b')).toBeFocused();
  await expect(page.locator('[data-market-critical="1"]')).toHaveCount(1);

  // 输入错误态：滚至编辑区后回跳聚焦当前案标题 market-summary-1
  const goldInput = page.locator('#market-stock-b-gold');
  await goldInput.fill('-1');
  await page.locator('.market-edit-panel').scrollIntoViewIfNeeded();
  await expect(page.getByRole('button', { name: '看结果' })).toBeVisible();
  await page.getByRole('button', { name: '看结果' }).click();
  await expect(page.locator('#market-summary-1')).toBeFocused();
});

test('market partial failure stop box, merge-edit single-step undo & 360/390 dual-theme Axe', async ({ page }) => {
  await openRoute(page, '/market', '[data-testid="market-saving-summary"]', { viewport: { width: 1280, height: 900 } });
  // 默认宽屏：编辑在左、结果在右
  const desktopOrder = await page.evaluate(() => {
    const edit = document.querySelector('.market-edit-panel')!.getBoundingClientRect();
    const side = document.querySelector('.market-side')!.getBoundingClientRect();
    return { editLeft: edit.left, sideLeft: side.left };
  });
  expect(desktopOrder.editLeft).toBeLessThan(desktopOrder.sideLeft);

  // A 案买 2 组食物触发部分成交中断（第 2 单第 2 组缺 121 金），并可「回第 2 单」
  await page.locator('#market-order-a-2-lots').fill('2');
  const stopBox = page.getByTestId('market-summary-0').locator('.market-stop');
  await expect(stopBox).toContainText('本单第 2 单第 2 组中断 · 缺 121 金');
  await stopBox.getByRole('button', { name: '回第 2 单' }).click();
  await expect(page.locator('#market-order-a-2-lots')).toBeFocused();
  // 单案（B 案）完成时仅保留 1 份追加试算，位于主卡之后
  await expect(page.locator('.market-next-compare-wrap')).toHaveCount(1);
  await expect(page.locator('.market-next-compare-wrap h3')).toContainText('方案 B 已全部成交');

  // P2-1: 1280 宽下 A 第 2 单改买 2 组后用 A 覆盖 B，合并卡进度与中断框分占不同网格行、零重叠
  await page.getByRole('button', { name: '用 A 覆盖 B', exact: true }).click();
  await expect(page.locator('.market-summary.is-merged')).toHaveCount(1);
  const overlap = await page.evaluate(() => {
    const prog = document.querySelector('.market-summary.is-merged .market-progress')?.getBoundingClientRect();
    const stop = document.querySelector('.market-summary.is-merged .market-stop')?.getBoundingClientRect();
    if (!prog || !stop) return null;
    return { progBottom: prog.bottom, stopTop: stop.top };
  });
  expect(overlap).not.toBeNull();
  expect(overlap!.progBottom).toBeLessThanOrEqual(overlap!.stopTop + 0.5);

  // 恢复默认后手动把 A 案勾选行会 -> 合并单卡 + 唯一追加区 + 「撤销本次修改」
  await page.getByRole('button', { name: '重置两案' }).click();
  await expect(page.locator('#market-undo')).toContainText('撤销重置');
  await page.locator('#market-guilds-a').check();
  await expect(page.locator('.market-summary.is-merged')).toHaveCount(1);
  await expect(page.locator('.market-next-compare-wrap')).toHaveCount(1);
  await expect(page.locator('#market-undo')).toContainText('撤销本次修改');
  await page.locator('#market-undo').click();
  await expect(page.locator('.market-summary')).toHaveCount(2);

  // 360/390 双主题 Axe 0 violations
  for (const theme of ['light', 'dark'] as const) {
    for (const width of [360, 390] as const) {
      await openRoute(page, '/market', '[data-testid="market-saving-summary"]', {
        viewport: { width, height: 844 },
        theme,
        waitFonts: true,
      });
      await page.waitForTimeout(250);
      await expectNoHorizontalOverflow(page, `market-${width}-${theme}`);
      await expectAxeClean(page, { include: 'main', label: `market-axe-${width}-${theme}` });
    }
  }
});
