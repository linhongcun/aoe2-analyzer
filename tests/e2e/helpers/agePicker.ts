import { expect, type Locator, type Page } from '@playwright/test';

export interface ReadAgeOption {
  value: string;
  text: string;
  disabled: boolean;
  selected: boolean;
}

/**
 * 共享 AgePicker (popover) E2E 选择助手：打开弹层/底部抽屉，按精确 value 点选对应时代并校验关闭与 data-value。
 */
export async function pickAge(
  page: Page,
  trigger: string | Locator,
  value: string | number,
  options?: { assertValue?: boolean },
): Promise<void> {
  const val = String(value);
  const button = typeof trigger === 'string' ? page.locator(trigger) : trigger;
  await button.click();
  const panel = page.locator('.agep-panel');
  await expect(panel).toBeVisible();
  const opt = panel.locator(`[role="option"][data-option-value="${val}"]`);
  await opt.scrollIntoViewIfNeeded();
  await opt.click();
  await expect(panel).toHaveCount(0);
  if (options?.assertValue !== false) {
    await expect(button).toHaveAttribute('data-value', val);
  }
}

export async function expectAgeValue(trigger: Locator, value: string | number): Promise<void> {
  await expect(trigger).toHaveAttribute('data-value', String(value));
}

export async function readAgeOptions(page: Page, trigger: string | Locator): Promise<ReadAgeOption[]> {
  const button = typeof trigger === 'string' ? page.locator(trigger) : trigger;
  await button.click();
  const panel = page.locator('.agep-panel');
  await expect(panel).toBeVisible();
  const rows = await panel.locator('[role="option"]').evaluateAll((els) =>
    els.map((el) => ({
      value: el.getAttribute('data-option-value') ?? '',
      text: (el.textContent ?? '').trim(),
      disabled: el.getAttribute('aria-disabled') === 'true',
      selected: el.getAttribute('aria-selected') === 'true',
    })),
  );
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  return rows;
}

export async function pickInlineAge(group: Locator, name: string | RegExp): Promise<void> {
  const radio = group.getByRole('radio', typeof name === 'string' ? { name, exact: true } : { name });
  await radio.click();
  await expect(radio).toHaveAttribute('aria-checked', 'true');
}
