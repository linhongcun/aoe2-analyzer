import { expect, type Page } from '@playwright/test';

export async function openCounterDetails(page: Page) {
  const toggle = page.locator('[data-t="counter-details-toggle"]');
  await expect(toggle).toBeVisible();
  for (let attempt = 0; attempt < 3 && (await toggle.getAttribute('aria-expanded')) !== 'true'; attempt += 1) {
    await toggle.click();
    await page.waitForTimeout(50);
  }
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#unit-counter-details')).toBeVisible();
}

export async function gotoCounterUnit(page: Page, path: string) {
  await page.goto(path);
  await openCounterDetails(page);
}

export async function settleAndOpenCounterDetails(page: Page) {
  const panel = page.locator('#unit-reverse-counters');
  await expect(panel).toHaveAttribute('aria-busy', 'true');
  await expect(panel).toHaveAttribute('aria-busy', 'false');
  await openCounterDetails(page);
}
