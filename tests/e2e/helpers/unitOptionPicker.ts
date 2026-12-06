import { expect, type Locator, type Page } from '@playwright/test';

/**
 * 共享 UnitOptionPicker E2E 辅助：点击触发器打开弹层/底部抽屉，按精确选项值选择对应项，并校验关闭与 data-value。
 */
export async function pickUnitOption(
  page: Page,
  trigger: string | Locator,
  value: string,
  options?: { assertValue?: boolean; search?: string },
): Promise<void> {
  const button = typeof trigger === 'string' ? page.locator(trigger) : trigger;
  await button.click();
  const panel = page.locator('.uop-panel');
  await expect(panel).toBeVisible();
  if (options?.search) {
    await panel.locator('.cp-q').fill(options.search);
  }
  const opt = panel.locator(`[role="option"][data-option-value="${value}"]`);
  await opt.scrollIntoViewIfNeeded();
  await opt.click();
  await expect(panel).toHaveCount(0);
  if (options?.assertValue !== false) {
    await expect(button).toHaveAttribute('data-value', value);
  }
}

export async function expectUnitOptionValue(trigger: Locator, value: string): Promise<void> {
  await expect(trigger).toHaveAttribute('data-value', value);
}

export async function readUnitOptionTexts(page: Page, trigger: string | Locator): Promise<string[]> {
  const button = typeof trigger === 'string' ? page.locator(trigger) : trigger;
  await button.click();
  const panel = page.locator('.uop-panel');
  await expect(panel).toBeVisible();
  const texts = await panel.locator('[role="option"]').allInnerTexts();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  return texts;
}

export async function readUnitOptionValues(page: Page, trigger: string | Locator): Promise<string[]> {
  const button = typeof trigger === 'string' ? page.locator(trigger) : trigger;
  await button.click();
  const panel = page.locator('.uop-panel');
  await expect(panel).toBeVisible();
  const values = await panel.locator('[role="option"]').evaluateAll((els) => els.map((el) => el.getAttribute('data-option-value') ?? ''));
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  return values;
}
