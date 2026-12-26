/**
 * 阵容补给空账本温和引导与损坏链接兜底恢复（issue 2622）。
 */
import { expect, expectAxeClean, expectNoHorizontalOverflow, nextFrames, openRoute, test, type Page } from './helpers/journey';
import { armyCostHash } from './helpers/production';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function settleThemeTransitions(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const wait = () => Promise.all(document.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {})));
    await wait();
  });
  await nextFrames(page, 2);
}

test('army-supply empty state guidance, invalid fallback without source, and valid ledger round-trip', async ({ page }) => {
  // 1. Empty state: calm card (no role="alert"), three navigation actions
  await openRoute(page, '/production?mode=army-supply', '[data-testid="army-supply-empty"]', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  const emptyCard = page.getByTestId('army-supply-empty');
  await expect(emptyCard.locator('[role="alert"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="army-supply-page"] [role="alert"]')).toHaveCount(0);
  await expect(emptyCard).toContainText('先从阵容账本带入兵种');
  await expect(emptyCard.getByRole('link', { name: '去阵容新增费用建账' })).toHaveAttribute('href', '#/production?mode=army-cost');
  await expect(emptyCard.getByRole('link', { name: '去持续生产直接配建筑' })).toHaveAttribute('href', '#/production');
  await expect(emptyCard.getByRole('link', { name: '去阵容推荐选文明方案' })).toHaveAttribute('href', '#/formations');
  await settleThemeTransitions(page);
  await expectAxeClean(page, { include: '[data-testid="army-supply-page"]', tags: AXE_TAGS, label: 'army-supply empty axe@1280' });

  // Click primary action navigates to army-cost
  await emptyCard.getByRole('link', { name: '去阵容新增费用建账' }).click();
  await expect(page.getByTestId('army-cost-page')).toBeVisible();

  // 2. Responsive empty card at 390 & 360 light/dark; wait for theme transitions before Axe (issue 2622)
  for (const vp of [{ width: 390, height: 844 }, { width: 360, height: 800 }] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await openRoute(page, '/production?mode=army-supply', '[data-testid="army-supply-empty"]', { viewport: vp, theme });
      await settleThemeTransitions(page);
      await expectNoHorizontalOverflow(page, `army-supply empty ${theme}@${vp.width}`);
    }
  }
  await expectAxeClean(page, { include: '[data-testid="army-supply-page"]', tags: AXE_TAGS, label: 'army-supply empty dark axe@360' });
  await openRoute(page, '/production?mode=army-supply', '[data-testid="army-supply-empty"]', { viewport: { width: 360, height: 800 }, theme: 'light' });
  await settleThemeTransitions(page);
  await expectAxeClean(page, { include: '[data-testid="army-supply-page"]', tags: AXE_TAGS, label: 'army-supply empty light axe@360' });

  // 3. Invalid link without verified source keeps role="alert" and provides create fallback link
  await openRoute(page, '/production?mode=army-supply&asv=1', '[role="alert"]', { viewport: { width: 360, height: 800 }, theme: 'light' });
  await expect(page.locator('[data-testid="army-supply-page"] [role="alert"]')).toContainText('无法打开这个供给方案');
  await expect(page.getByRole('link', { name: '去阵容新增费用新建账本' })).toHaveAttribute('href', '#/production?mode=army-cost');
  await expectNoHorizontalOverflow(page, 'army-supply invalid@360');

  // 4. Valid ledger handoff still works seamlessly
  const ledger = armyCostHash({ civ: 'Franks', rows: [{ unit: 569, qty: '10' }] });
  await openRoute(page, ledger, '[data-testid="army-cost-page"]', { viewport: { width: 1280, height: 900 } });
  await page.getByRole('link', { name: '用这些兵种规划持续生产' }).click();
  await expect(page.getByTestId('army-supply-page')).toBeVisible();
  await expect(page.getByTestId('army-supply-empty')).toHaveCount(0);
});
