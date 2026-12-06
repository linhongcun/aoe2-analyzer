import { expect, type Locator, type Page } from '@playwright/test';

/**
 * 共享 CivPicker E2E 选择助手：点击触发按钮，在共享弹层/底部抽屉中选择指定文明（传 '' 时选置顶空值项）。
 */
export async function pickCiv(page: Page, trigger: string | Locator, civEn: string, options?: { assertValue?: boolean }): Promise<void> {
  const button = typeof trigger === 'string' ? page.locator(trigger) : trigger;
  await button.click();
  const panel = page.locator('.cp-panel');
  await expect(panel).toBeVisible();
  if (civEn === '') {
    await panel.locator('[role="option"][data-civ="__none"]').click();
  } else {
    await panel.locator('.cp-q').fill(civEn);
    await panel.locator(`[role="option"][data-civ="${civEn}"]`).click();
  }
  await expect(panel).toHaveCount(0);
  if (options?.assertValue !== false) {
    await expect(button).toHaveAttribute('data-value', civEn);
  }
}
