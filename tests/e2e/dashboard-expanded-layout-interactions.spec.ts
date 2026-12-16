import { expect, test } from './fixtures';
import type { Page } from '@playwright/test';

async function scrollInsideScope(page: Page, scopeSelector: string, distance: number) {
  await page.evaluate(
    ([selector, amount]) => {
      const scope = document.querySelector(selector);
      if (!scope) throw new Error(`missing ${selector}`);
      const rect = scope.getBoundingClientRect();
      window.scrollTo(0, window.scrollY + rect.top + amount);
    },
    [scopeSelector, distance] as const,
  );
  await page.waitForTimeout(80);
}

test('Issue 2310 polarization rankings switch exclusively inside their trio', async ({ page, openHash }) => {
  test.setTimeout(60_000);
  await openHash('/dashboard', { ready: '[data-dash-board="polar-no-shortage"] .dash-expand-btn', viewport: { width: 1280, height: 900 } });
  const noShortage = page.locator('[data-dash-board="polar-no-shortage"]');
  const balanced = page.locator('[data-dash-board="polar-balanced"]');
  const polarized = page.locator('[data-dash-board="polar-polarized"]');

  await noShortage.locator('.dash-expand-btn').click();
  await expect(noShortage).toHaveAttribute('data-rank-expanded', 'true');
  await expect(noShortage.locator('.dash-rank-peer')).toHaveCount(2);

  await noShortage.getByRole('button', { name: '切换到最均衡' }).click();
  await expect(balanced).toHaveAttribute('data-rank-expanded', 'true');
  await expect(noShortage).not.toHaveAttribute('data-rank-expanded', 'true');
  await expect(polarized).not.toHaveAttribute('data-rank-expanded', 'true');

  await balanced.getByRole('button', { name: '切换到最偏科' }).click();
  await expect(polarized).toHaveAttribute('data-rank-expanded', 'true');
  await expect(noShortage).not.toHaveAttribute('data-rank-expanded', 'true');
  await expect(balanced).not.toHaveAttribute('data-rank-expanded', 'true');
});

test('Issue 2310 production and construction rankings are independent across groups', async ({ page, openHash }) => {
  test.setTimeout(60_000);
  await openHash('/dashboard?tab=economy', {
    ready: '[data-econ-board="production-knight"] .econ-expand, [data-econ-board="construction-castle"] .econ-expand',
    viewport: { width: 1280, height: 900 },
  });
  const production = page.locator('[data-econ-board="production-knight"]');
  const construction = page.locator('[data-econ-board="construction-castle"]');
  await production.locator('.econ-expand').click();
  await construction.locator('.econ-expand').click();
  await expect(production).toHaveAttribute('data-rank-expanded', 'true');
  await expect(construction).toHaveAttribute('data-rank-expanded', 'true');
});

test('Issue 2310 sticky bar collapse restores the ranking top and moves focus to its retained title', async ({ page, openHash }) => {
  test.setTimeout(60_000);
  await openHash('/dashboard', { ready: '[data-dash-board="feudal"] .dash-expand-btn', viewport: { width: 1280, height: 900 } });
  const feudal = page.locator('[data-dash-board="feudal"]');
  await feudal.locator('.dash-expand-btn').click();
  await expect(feudal).toHaveAttribute('data-rank-expanded', 'true');
  await scrollInsideScope(page, '[data-dash-board="feudal"]', 500);
  await feudal.locator('.dash-rank-close').click();
  await expect(feudal).not.toHaveAttribute('data-rank-expanded', 'true');
  await expect(feudal.locator('[data-dash-collapsed-title]')).toBeFocused();
  const geometry = await page.evaluate(() => {
    const navBottom = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
    const top = document.querySelector('[data-dash-board="feudal"]')?.getBoundingClientRect().top ?? Number.NaN;
    return { navBottom, top };
  });
  expect(Math.abs(geometry.top - (geometry.navBottom + 12))).toBeLessThanOrEqual(2);
});

test('Issue 2310 economic shift table crosses 720/721 and remains sticky through 960', async ({ page, openHash }) => {
  test.setTimeout(60_000);
  await openHash('/dashboard', { ready: '#dash-windows-eco-cliff .dash-expand-btn', viewport: { width: 720, height: 900 } });
  const scope = page.locator('#dash-windows-eco-cliff');
  await scope.locator('.dash-expand-btn').click();
  await expect(scope).toHaveAttribute('data-rank-expanded', 'true');
  await expect(scope.locator('.dash-table-wrap table')).toBeHidden();
  await expect(scope.locator('.dash-mobile-list li').first()).toBeVisible();

  await page.setViewportSize({ width: 721, height: 900 });
  await expect(scope.locator('.dash-table-wrap tbody tr[data-en]').first()).toBeVisible();
  await scrollInsideScope(page, '#dash-windows-eco-cliff', 700);
  const at721 = await page.evaluate(() => {
    const bar = document.querySelector('#dash-windows-eco-cliff [data-dash-rank-bar]')?.getBoundingClientRect();
    const th = document.querySelector('#dash-windows-eco-cliff [data-dash-sticky-table] > table > thead th')?.getBoundingClientRect();
    return bar && th ? { gap: th.top - bar.bottom, position: getComputedStyle(document.querySelector('#dash-windows-eco-cliff thead th')!).position } : null;
  });
  expect(at721?.position).toBe('sticky');
  expect(Math.abs(at721?.gap ?? 999)).toBeLessThanOrEqual(2);

  await page.setViewportSize({ width: 960, height: 900 });
  await scrollInsideScope(page, '#dash-windows-eco-cliff', 100);
  const at960 = await page.evaluate(() => {
    const bar = document.querySelector('#dash-windows-eco-cliff [data-dash-rank-bar]')?.getBoundingClientRect();
    const th = document.querySelector('#dash-windows-eco-cliff [data-dash-sticky-table] > table > thead th')?.getBoundingClientRect();
    return bar && th ? { gap: th.top - bar.bottom, overflow: document.documentElement.scrollWidth - window.innerWidth } : null;
  });
  expect(Math.abs(at960?.gap ?? 999)).toBeLessThanOrEqual(2);
  expect(at960?.overflow).toBe(0);
});
