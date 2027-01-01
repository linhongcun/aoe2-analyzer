/**
 * issue 2611：格鲁吉亚高地 -40% 减伤被动仅归高地一方（单兵与混编预设切边核验）。
 */
import { expect, hashParams, openRoute, test } from './helpers/journey';

test('issue 2611: 格鲁吉亚高地 -40% 被动仅归高地一方（单兵与混编预设切边核验）', async ({ page }) => {
  const expectGeorgiansHighA = async () => {
    await expect(page.locator('[data-t="duel-env-status"]')).toContainText('格鲁吉亚高地 -40% 承伤');
    await expect(page.locator('[data-t="duel-env-summary"]')).toContainText('×0.60（格鲁吉亚 -40%）');
    await expect(page.locator('[data-t="duel-env-result-banner"]')).toContainText('格鲁吉亚高地被动 · 承伤 ×0.60（-40%）');
  };
  const expectHindustanisHighB = async () => {
    await expect(page.locator('[data-t="duel-env-status"]')).toContainText('已生效 · 链接保留');
    await expect(page.locator('[data-t="duel-env-summary"]')).toContainText('B 打 A ×1.25 · A 打 B ×0.75');
    const banner = page.locator('[data-t="duel-env-result-banner"]');
    await expect(banner).not.toContainText('印度斯坦高地被动');
    await expect(banner).not.toContainText('-40%');
  };

  await openRoute(page, '/duel?m=w&a=1805.Georgians.4.f&b=207.Hindustanis.4.f&bud=4000&el=a', '[data-t="duel-env-result-banner"]', {
    viewport: { width: 1280, height: 900 },
  });
  await expectGeorgiansHighA();
  await page.locator('[data-t="duel-env-el-b"]').click();
  await expect.poll(() => hashParams(page).get('el')).toBe('b');
  await expectHindustanisHighB();

  await openRoute(page, '/duel?m=mix', '[data-t="mix-presets-toggle"]', { viewport: { width: 1280, height: 900 } });
  await page.locator('[data-t="mix-presets-toggle"]').click();
  await page.locator('[data-t="mix-preset-item-high-ground-monaspa"]').click();
  await page.locator('[data-t="mix-preset-load-high-ground-monaspa"]').click();
  await expect(page.locator('[data-t="duel-env-result-banner"]')).toBeVisible({ timeout: 20_000 });
  await expectGeorgiansHighA();
  await page.locator('[data-t="duel-env-el-b"]').click();
  await expect.poll(() => hashParams(page).get('el')).toBe('b');
  await expectHindustanisHighB();
});

test('issue 2780: default flat hides result banner across 1v1/group/mixed while non-default & fallback remain interactive', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  for (const [route, readySel] of [
    ['/duel?m=1&a=569.Franks.4.f&b=359.Japanese.4.f', '#duel-res'],
    ['/duel?m=1&a=474.Tatars.4.f&b=1805.Georgians.4.f', '#duel-res'],
    ['/duel?m=n&a=474.Tatars.4.f&b=1805.Georgians.4.f&na=5&nb=5', '#duel-res'],
    ['/duel?m=mix', '[data-testid="mixed-result"]'],
  ] as const) {
    await openRoute(page, route, readySel);
    await expect(page.locator('[data-t="duel-env-bar"]')).toBeVisible();
    await expect(page.locator('[data-t="duel-env-result-banner"]'), route).toHaveCount(0);
  }

  // Non-default 2D combo renders banner, jumps focus to checked elevation radio, and removes banner when reset to flat/open/standard
  await openRoute(page, '/duel?m=n&a=474.Tatars.4.f&b=1805.Georgians.4.f&na=5&nb=5&el=a&tf=c&sf=a', '[data-t="duel-env-result-banner"]');
  await expect(page.locator('[data-t="duel-env-result-banner"]')).toContainText('鞑靼高地被动');
  await expect(page.locator('[data-t="duel-env-result-banner"]')).toContainText('窄口 4.0 格');
  await expect(page.locator('[data-t="duel-env-result-banner"]')).toContainText('A 散阵');
  await page.locator('[data-t="duel-env-edit"]').click();
  await expect(page.locator('[data-t="duel-env-el-a"]')).toBeFocused();
  await page.locator('[data-t="duel-env-el-flat"]').click();
  await page.locator('[data-t="duel-env-tf-open"]').click();
  await page.locator('[data-t="duel-env-sf-a"]').click();
  await expect(page.locator('[data-t="duel-env-result-banner"]')).toHaveCount(0);

  // Legacy ?tf=s maps to staggered and renders banner
  await openRoute(page, '/duel?m=n&a=492.Britons.4.f&b=588.Celts.4.f&na=10&nb=5&tf=s', '[data-t="duel-env-result-banner"]');
  await expect(page.locator('[data-t="duel-env-result-banner"]')).toContainText('双方散阵');

  // Over-unit-cap fallback keeps non-default banner with deferred notice
  await openRoute(page, '/duel?m=n&a=569.Franks.4.f&b=359.Japanese.4.f&na=121&nb=5&el=a', '[data-t="duel-env-result-banner"]');
  await expect(page.locator('[data-t="duel-env-result-banner"]')).toContainText('已选战场环境（本局暂未计入）');
  await expect(page.locator('[data-t="duel-env-result-banner"]')).toContainText('120');
});
