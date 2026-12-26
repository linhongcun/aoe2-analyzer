/**
 * issue 2628：混编冲车驻军、统一 L1 机制账本分账、二期常显风险、单兵引导与 Axe 0 违规 E2E。
 */
import {
  applyTheme,
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  openRoute,
  test,
} from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

const mixHash = (a: object, b: object) =>
  '/duel?' +
  new URLSearchParams({
    m: 'mix',
    rule: 'frontline-v3',
    data: 'DE-188329-33a36f83',
    ma: JSON.stringify(a),
    mb: JSON.stringify(b),
  }).toString();

test.describe('duel ram garrison & land mechanics ledger', () => {
  test('supports building-free ram garrison replay, final losses & L1 ledger breakdown', async ({ page }) => {
    const url = mixHash(
      { civ: 'Celts', age: '4', techs: [], rows: [{ uid: '548', qty: '4', garrison: { uid: '359', qty: '6' } }] },
      { civ: 'Japanese', age: '4', techs: [], rows: [{ uid: '359', qty: '15' }] },
    );
    await page.setViewportSize({ width: 1280, height: 960 });
    await openRoute(page, url);
    await applyTheme(page, 'light');

    await expect(page.locator('[data-t="duel-final-losses"]')).toBeVisible();
    await expect(page.locator('[data-t="duel-loss-table"]')).toContainText('冲车驻军 长戟兵');
    await expect(page.locator('[data-t="duel-loss-table"]')).toContainText('车内存活');

    await page.locator('[data-t="duel-ledger-disclosure"] summary').click();
    await expect(page.locator('[data-t="duel-ledger-table"]')).toContainText('近战溅射');
    await expect(page.locator('[data-t="duel-ledger-table"]')).toContainText('冲车驻军');
    await expectNoHorizontalOverflow(page);
    await expectAxeClean(page, { tags: AXE_TAGS });

    // 390 / 360 dark & light checks
    for (const [vp, theme] of [
      [{ width: 1280, height: 960 }, 'dark'],
      [{ width: 390, height: 844 }, 'light'],
      [{ width: 390, height: 844 }, 'dark'],
      [{ width: 360, height: 780 }, 'light'],
      [{ width: 360, height: 780 }, 'dark'],
    ] as const) {
      await page.setViewportSize(vp);
      await applyTheme(page, theme);
      await page.evaluate(() => {
        for (const a of document.getAnimations({ subtree: true })) a.finish();
      });
      await expectNoHorizontalOverflow(page);
      await expectAxeClean(page, { tags: AXE_TAGS });
    }
  });

  test('blocks over-120 ram garrison, keeps phase-2 warnings, and guides single-unit rams', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 960 });

    // 20x(1+6) = 140 > 120 blocks submit
    const overUrl = mixHash(
      { civ: 'Celts', age: '4', techs: [], rows: [{ uid: '548', qty: '20', garrison: { uid: '359', qty: '6' } }] },
      { civ: 'Celts', age: '4', techs: [], rows: [{ uid: '4', qty: '1' }] },
    );
    await openRoute(page, overUrl);
    await expect(page.locator('#mix-a-rows-error')).toContainText('超出上限 20 个');
    await expect(page.locator('[data-t="duel-final-losses"]')).toHaveCount(0);

    // Phase-2 war chariot (1962) with T1069 keeps honest unmodeled risk
    await openRoute(page, '/duel?a=1962.Shu.4.1069&b=359.Japanese.4.n&m=n&na=5&nb=10');
    await expect(page.locator('[data-t="duel-mech-risk"]')).toBeVisible();
    await expect(page.locator('[data-t="duel-mech-risk"]')).toContainText('结果可能偏离实战');

    // Single-unit ram shows guidance link inside DuelMechanicsBox
    await openRoute(page, '/duel?a=548.Celts.4.n&b=359.Japanese.4.n&m=n&na=2&nb=10');
    await expect(page.locator('[data-t="duel-ram-guide"]')).toContainText('当前按空车计算。要让步兵进车，请切换到混编。');
  });
});
