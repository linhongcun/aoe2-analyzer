import { type Page } from '@playwright/test';

export async function openAllDetails(page: Page) {
  const route = new URL(page.url()).hash.slice(1).split('?')[0];
  if (route === '/dashboards/gold-and-cost' || route === '/dashboards/gold-and-cost/') {
    await page.locator('[data-testid="arena-relic-income"], #dash-econ-relic .econ-relic-grid').waitFor({ state: 'attached' });
  }
  await page.evaluate(() => document.querySelectorAll('main details').forEach((d) => ((d as HTMLDetailsElement).open = true)));
}
