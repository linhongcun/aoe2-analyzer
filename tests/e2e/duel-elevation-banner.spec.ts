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
