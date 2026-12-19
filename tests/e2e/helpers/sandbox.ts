import { activateSandboxAnimation, activateSandboxChart, activateSandboxSteps, ensureSandboxSummaryOpen, expect, type Page } from '../fixtures';

export { activateSandboxAnimation, activateSandboxChart, activateSandboxSteps, ensureSandboxSummaryOpen };

export const SANDBOX_AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

export async function seekSandboxClock(page: Page, clock: string): Promise<void> {
  const input = page.getByTestId('sbx-clock-input');
  await input.click();
  await input.fill(clock);
  await input.press('Enter');
  await expect(input).toHaveValue(clock);
}

export async function readReconNumber(page: Page, testId: string): Promise<number> {
  return Number((await page.getByTestId(testId).innerText()).replace(/[^0-9-]/gu, ''));
}

export async function expectWoodReconZeroResidual(page: Page, label = '木材核账零残差'): Promise<number> {
  const opening = await readReconNumber(page, 'sbx-recon-opening');
  const gathered = await readReconNumber(page, 'sbx-recon-in');
  const paid = Math.abs(await readReconNumber(page, 'sbx-recon-paid'));
  const closing = await readReconNumber(page, 'sbx-recon-closing');
  expect(opening + gathered - paid, label).toBe(closing);
  return closing;
}

export async function openHorizonSnap(page: Page, expectedHeading?: string): Promise<void> {
  if (expectedHeading) {
    await expect(page.locator('#cbo-result-heading')).toContainText(expectedHeading, { timeout: 15_000 });
  }
  await ensureSandboxSummaryOpen(page);
  const toggle = page.getByTestId('sbx-horizon-snap-toggle');
  await expect(toggle).toBeVisible();
  if (!(await page.getByTestId('cbo-horizon-auto-camps').isVisible())) {
    await toggle.click();
  }
  await expect(page.getByTestId('cbo-horizon-auto-camps')).toBeVisible();
}
