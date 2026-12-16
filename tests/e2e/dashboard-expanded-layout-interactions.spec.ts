import { expect, expectNoHorizontalOverflow, test } from './fixtures';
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

async function assertPolarizationNoOverlap(page: Page, boardSelector: string) {
  const overlaps = await page.locator(`${boardSelector} .dash-mini-ranking > li`).evaluateAll((rows) => {
    const intersects = (a: DOMRect, b: DOMRect) => a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5;
    const issues: string[] = [];
    for (const row of rows) {
      const link = row.querySelector('a.dash-civ-link');
      const badge = row.querySelector('.dash-rank-badge');
      const metrics = [...row.querySelectorAll('.dash-mini-metrics > *')];
      if (!link || !badge) continue;
      const linkRect = link.getBoundingClientRect();
      const badgeRect = badge.getBoundingClientRect();
      for (const metric of metrics) {
        const metricRect = metric.getBoundingClientRect();
        if (intersects(metricRect, linkRect) || intersects(metricRect, badgeRect)) {
          issues.push(`${row.getAttribute('data-en') ?? 'row'}:${metric.textContent?.trim() ?? ''}`);
        }
      }
    }
    return issues;
  });
  expect(overlaps, `${boardSelector} metrics must not overlap civ link or rank badge`).toEqual([]);
}

test('Issue 2310 mobile polarization rankings keep metrics separated and civ links clickable', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  for (const viewport of [
    { width: 390, height: 844, theme: 'dark' as const },
    { width: 360, height: 800, theme: 'light' as const },
  ]) {
    await openHash('/dashboard', { ready: '[data-dash-board="polar-no-shortage"] .dash-expand-btn', viewport: { width: viewport.width, height: viewport.height }, theme: viewport.theme });
    for (const boardId of ['polar-no-shortage', 'polar-balanced', 'polar-polarized'] as const) {
      const board = page.locator(`[data-dash-board="${boardId}"]`);
      await board.locator('.dash-expand-btn').click();
      await expect(board).toHaveAttribute('data-rank-expanded', 'true');
      await assertPolarizationNoOverlap(page, `[data-dash-board="${boardId}"]`);
      await expectNoHorizontalOverflow(page, `${boardId} ${viewport.width} zero overflow`);
    }
    await page.locator('#dash-polarization [aria-label="范围"] button').filter({ hasText: '含无骑兵全' }).click();
    const polarized = page.locator('[data-dash-board="polar-polarized"]');
    await polarized.locator('.dash-expand-btn').click();
    await expect(polarized).toHaveAttribute('data-rank-expanded', 'true');
    await assertPolarizationNoOverlap(page, '[data-dash-board="polar-polarized"]');
    await expectNoHorizontalOverflow(page, `polar-polarized all ${viewport.width} zero overflow`);
  }

  await openHash('/dashboard', { ready: '[data-dash-board="polar-polarized"] .dash-expand-btn', viewport: { width: 390, height: 844 }, theme: 'dark' });
  const polarized = page.locator('[data-dash-board="polar-polarized"]');
  await polarized.locator('.dash-expand-btn').click();
  await expect(polarized).toHaveAttribute('data-rank-expanded', 'true');
  const gurjarasLink = polarized.locator('li[data-en="Gurjaras"] a.dash-civ-link');
  await gurjarasLink.evaluate((node) => node.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(120);
  const center = await gurjarasLink.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  });
  await page.mouse.click(center.x, center.y);
  await page.waitForURL(/#\/civ\/Gurjaras/, { timeout: 15_000 });
});

test('Issue 2310 keyboard collapse from bottom button keeps section top aligned below topbar', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  const cases = [
    { route: '/dashboard?tab=nogold', scope: '#dash-scissors', button: '#dash-scissors .dash-expand-btn', viewport: { width: 390, height: 844 }, key: 'Enter' as const },
    { route: '/dashboard?tab=nogold', scope: '#dash-scissors', button: '#dash-scissors .dash-expand-btn', viewport: { width: 390, height: 844 }, key: 'Space' as const },
    { route: '/dashboard?tab=nogold', scope: '#dash-scissors', button: '#dash-scissors .dash-expand-btn', viewport: { width: 1280, height: 900 }, key: 'Enter' as const },
    { route: '/dashboard?tab=combat', scope: '#dash-combat-team-bonuses', button: '#dash-combat-team-bonuses .combat-expand-row .dash-expand-btn', viewport: { width: 390, height: 844 }, key: 'Enter' as const },
  ] as const;

  for (const item of cases) {
    await openHash(item.route, { ready: item.button, viewport: item.viewport });
    const scope = page.locator(item.scope);
    const button = page.locator(item.button).first();
    await button.click();
    await expect(scope).toHaveAttribute('data-rank-expanded', 'true');
    await button.scrollIntoViewIfNeeded();
    await button.focus();
    await page.keyboard.press(item.key);
    await expect(scope).not.toHaveAttribute('data-rank-expanded', 'true');
    await expect(button).toBeFocused({ timeout: 10_000 });
    await page.waitForTimeout(300);
    const metrics = await page.evaluate((selector) => {
      const navBottom = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
      const top = document.querySelector(selector)?.getBoundingClientRect().top ?? Number.NaN;
      return { navBottom, top };
    }, item.scope);
    expect(Math.abs(metrics.top - (metrics.navBottom + 12)), `${item.scope} ${item.viewport.width} ${item.key} keeps top below topbar`).toBeLessThanOrEqual(4);
  }
});

test('Issue 2310 direct desktop pointer expansion of second and third cards keeps expanded card top visible', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  for (const boardId of ['castlePeak', 'lateBloom'] as const) {
    await openHash('/dashboard', { ready: `[data-dash-board="${boardId}"] .dash-expand-btn`, viewport: { width: 1280, height: 900 } });
    await page.evaluate(() => {
      const card = document.querySelector('[data-dash-board="feudal"]');
      if (!card) return;
      window.scrollTo(0, window.scrollY + card.getBoundingClientRect().top - 235);
    });
    const board = page.locator(`[data-dash-board="${boardId}"]`);
    const buttonBox = await board.locator('.dash-expand-btn').boundingBox();
    expect(buttonBox, `${boardId} expand button visible before click`).not.toBeNull();
    await page.mouse.click(buttonBox!.x + buttonBox!.width / 2, buttonBox!.y + buttonBox!.height / 2);
    await expect(board).toHaveAttribute('data-rank-expanded', 'true');
    await expect
      .poll(async () =>
        page.evaluate((id) => {
          const navBottom = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
          const top = document.querySelector(`[data-dash-board="${id}"]`)?.getBoundingClientRect().top ?? Number.NaN;
          return Math.abs(top - (navBottom + 12));
        }, boardId),
      )
      .toBeLessThanOrEqual(4);
  }

  await openHash('/dashboard?tab=economy', { ready: '[data-econ-board="construction-tower"] .econ-expand', viewport: { width: 1280, height: 900 } });
  const tower = page.locator('[data-econ-board="construction-tower"]');
  await page.evaluate(() => {
    const card = document.querySelector('[data-econ-board="construction-tower"]');
    if (!card) return;
    window.scrollTo(0, window.scrollY + card.getBoundingClientRect().top - 420);
  });
  const towerBtn = await tower.locator('.econ-expand').boundingBox();
  expect(towerBtn, 'construction-tower expand button visible before click').not.toBeNull();
  await page.mouse.click(towerBtn!.x + towerBtn!.width / 2, towerBtn!.y + towerBtn!.height / 2);
  await expect(tower).toHaveAttribute('data-rank-expanded', 'true');
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const navBottom = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
        const top = document.querySelector('[data-econ-board="construction-tower"]')?.getBoundingClientRect().top ?? Number.NaN;
        return Math.abs(top - (navBottom + 12));
      }),
    )
    .toBeLessThanOrEqual(4);
});
