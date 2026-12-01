import { expect, type Page } from '@playwright/test';

export async function waitForStableElement(page: Page, selector: string, settleDelayMs = 0): Promise<void> {
  await expect(page.locator(selector)).toBeVisible();
  if (settleDelayMs > 0) await page.waitForTimeout(settleDelayMs);
  await page.waitForFunction(
    (query) => {
      const element = document.querySelector<HTMLElement>(query);
      if (!element) return false;
      const rect = element.getBoundingClientRect();
      const state = window as unknown as {
        __e2eStablePositions?: Record<string, { x: number; y: number; width: number; height: number; frames: number }>;
      };
      const positions = state.__e2eStablePositions ??= {};
      const previous = positions[query];
      const frames = previous
        && Math.abs(rect.x - previous.x) <= 0.1
        && Math.abs(rect.y - previous.y) <= 0.1
        && Math.abs(rect.width - previous.width) <= 0.1
        && Math.abs(rect.height - previous.height) <= 0.1
        ? previous.frames + 1
        : 0;
      positions[query] = { x: rect.x, y: rect.y, width: rect.width, height: rect.height, frames };
      return frames >= 3;
    },
    selector,
    { polling: 'raf', timeout: 5000 },
  );
}
