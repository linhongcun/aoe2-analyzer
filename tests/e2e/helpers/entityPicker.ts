/** E2E 共享实体选择器交互辅助（issue 2625）。 */
import { expect, type Locator, type Page } from '@playwright/test';

export interface PickEntityOptionArg {
  readonly label?: string;
  readonly value?: string;
  readonly query?: string;
}

export async function pickEntityOption(
  page: Page,
  trigger: string | Locator,
  valueOrOpt: string | PickEntityOptionArg,
): Promise<void> {
  const btn = typeof trigger === 'string' ? page.locator(trigger) : trigger;
  await btn.click();
  const panel = page.locator('.cp-panel.eop-panel');
  await expect(panel).toBeVisible();

  const spec: PickEntityOptionArg = typeof valueOrOpt === 'string' ? { value: valueOrOpt } : valueOrOpt;
  if (spec.query !== undefined) {
    const box = panel.getByRole('combobox');
    await expect(box).toBeVisible();
    await box.fill(spec.query);
  }

  const target =
    spec.value !== undefined
      ? panel.locator(`[role="option"][data-option-value="${spec.value}"]`).first()
      : panel.locator('[role="option"]').filter({ hasText: spec.label! }).first();

  await expect(target).toBeVisible();
  await expect(target).not.toHaveAttribute('aria-disabled', 'true');
  await target.click();
  await expect(panel).toHaveCount(0);
  if (await btn.count()) {
    const tag = await btn.evaluate((el) => el.tagName);
    if (tag === 'BUTTON' && (await btn.isEnabled())) {
      await expect(btn).toBeFocused();
    }
  }
}
