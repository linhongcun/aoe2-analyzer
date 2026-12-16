import { expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, test, type Page } from './fixtures';

const navBottom = (page: Page) => page.locator('header.topbar').evaluate((node) => node.getBoundingClientRect().bottom);

async function rowGeometry(page: Page, selector: string, count = 4) {
  return page.locator(selector).evaluateAll(
    (rows, limit) =>
      rows.slice(0, limit).map((row) => {
        const rect = row.getBoundingClientRect();
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
      }),
    count,
  );
}

async function scrollInsideScope(page: Page, scopeSelector: string, offset = 900) {
  await page.evaluate(
    ([selector, pixels]) =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            const scope = document.querySelector(selector);
            if (!scope) throw new Error(`missing scope ${selector}`);
            const rect = scope.getBoundingClientRect();
            window.scrollTo(0, window.scrollY + rect.top + Math.min(pixels, Math.max(300, rect.height / 2)));
            requestAnimationFrame(() => resolve());
          });
        });
      }),
    [scopeSelector, offset] as const,
  );
}

async function expectStickyTableAligned(page: Page, scopeSelector: string) {
  const geometry = await page.locator(scopeSelector).evaluate((root) => {
    const bar = root.querySelector('[data-dash-rank-bar]');
    const header = root.querySelector('thead th');
    if (!bar || !header) return null;
    const barRect = bar.getBoundingClientRect();
    const headerRect = header.getBoundingClientRect();
    return {
      barTop: barRect.top,
      barBottom: barRect.bottom,
      headerTop: headerRect.top,
      headerPosition: getComputedStyle(header).position,
    };
  });
  expect(geometry, `${scopeSelector} sticky geometry`).not.toBeNull();
  expect(Math.abs(geometry!.barTop - (await navBottom(page))), `${scopeSelector} rank bar top`).toBeLessThanOrEqual(1.5);
  expect(geometry!.headerPosition, `${scopeSelector} table header sticky`).toBe('sticky');
  expect(Math.abs(geometry!.headerTop - geometry!.barBottom), `${scopeSelector} table header directly below rank bar`).toBeLessThanOrEqual(1.5);
}

test('Issue 2310 desktop age rankings use row-major full width columns, switch exclusively and restore focus', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  await openHash('/dashboard', { ready: '#dash-age-windows .dash-subcard', viewport: { width: 1280, height: 900 } });
  const cards = page.locator('#dash-age-windows .dash-subcard');
  const feudal = cards.nth(0);
  const castle = cards.nth(1);
  const collapsedSiblingHeight = await castle.evaluate((node) => node.getBoundingClientRect().height);

  await feudal.locator('.dash-expand-btn').click();
  await expect(feudal).toHaveAttribute('data-rank-expanded', 'true');
  await expect(feudal.locator('[data-dash-rank-bar]')).toContainText('封建早发力');
  await expect(feudal.locator('[data-dash-rank-bar]')).toContainText('56 国');
  await expect(feudal.locator('[data-dash-rank-bar]')).toContainText('陆战有金');
  await expect(feudal.locator('[data-dash-rank-bar]')).toContainText('封建 7 项均分');

  const positions = await rowGeometry(page, '[data-dash-board="feudal"] .dash-mini-ranking > li', 4);
  expect(positions[0]!.y).toBeCloseTo(positions[1]!.y, 0);
  expect(positions[0]!.x).toBeLessThan(positions[1]!.x);
  expect(positions[2]!.x).toBeCloseTo(positions[0]!.x, 0);
  expect(positions[2]!.y).toBeGreaterThan(positions[0]!.y);
  const columnGap = positions[1]!.x - (positions[0]!.x + positions[0]!.width);
  expect(columnGap).toBeGreaterThanOrEqual(22);
  expect(columnGap).toBeLessThanOrEqual(26);

  const siblingGeometry = await page.locator('#dash-age-windows .dash-subcard').evaluateAll((nodes) =>
    nodes.slice(1).map((node) => {
      const rect = node.getBoundingClientRect();
      return { y: rect.y, width: rect.width, height: rect.height };
    }),
  );
  expect(Math.abs(siblingGeometry[0]!.y - siblingGeometry[1]!.y)).toBeLessThan(2);
  expect(siblingGeometry[0]!.width).toBeLessThan(700);
  expect(siblingGeometry[0]!.height).toBeLessThan(collapsedSiblingHeight + 30);
  expect(siblingGeometry[1]!.height).toBeLessThan(collapsedSiblingHeight + 30);

  const evidenceRow = feudal.locator('.dash-mini-ranking > li').nth(24);
  const neighborRow = feudal.locator('.dash-mini-ranking > li').nth(25);
  const beforeHeights = await Promise.all([
    evidenceRow.evaluate((node) => node.getBoundingClientRect().height),
    neighborRow.evaluate((node) => node.getBoundingClientRect().height),
  ]);
  await evidenceRow.locator('.dash-evidence-toggle').click();
  await expect(evidenceRow.locator('.dash-row-evidence')).toBeVisible();
  const afterHeights = await Promise.all([
    evidenceRow.evaluate((node) => node.getBoundingClientRect().height),
    neighborRow.evaluate((node) => node.getBoundingClientRect().height),
  ]);
  expect(afterHeights[0]).toBeGreaterThan(beforeHeights[0] + 80);
  expect(Math.abs(afterHeights[1] - beforeHeights[1]), 'neighbor row keeps its natural height').toBeLessThan(1);

  await scrollInsideScope(page, '[data-dash-board="feudal"]', 1000);
  const barTop = await feudal.locator('[data-dash-rank-bar]').evaluate((node) => node.getBoundingClientRect().top);
  expect(Math.abs(barTop - (await navBottom(page)))).toBeLessThanOrEqual(1.5);
  await expect(feudal.locator('.dash-rank-peer')).toHaveCount(2);
  await expect(feudal.locator('.dash-rank-peer', { hasText: '封建早发力' })).toHaveCount(0);

  await feudal.getByRole('button', { name: '切换到城堡达峰后回落' }).click();
  await expect(castle).toHaveAttribute('data-rank-expanded', 'true');
  await expect(feudal).not.toHaveAttribute('data-rank-expanded', 'true');
  await expect(castle.locator('[data-dash-rank-title]')).toBeFocused({ timeout: 10_000 });
  const switchedTop = await castle.evaluate((node) => node.getBoundingClientRect().top);
  expect(Math.abs(switchedTop - ((await navBottom(page)) + 12))).toBeLessThanOrEqual(3);

  await scrollInsideScope(page, '[data-dash-board="castlePeak"]', 800);
  await castle.locator('.dash-rank-close').click();
  await expect(castle).not.toHaveAttribute('data-rank-expanded', 'true');
  await expect(castle.locator('[data-dash-collapsed-title]')).toBeFocused({ timeout: 10_000 });
  const collapsedTop = await castle.evaluate((node) => node.getBoundingClientRect().top);
  expect(collapsedTop).toBeGreaterThanOrEqual((await navBottom(page)) - 2);
  expect(collapsedTop).toBeLessThan(180);

  const expandButton = castle.locator('.dash-expand-btn');
  await expandButton.focus();
  await page.keyboard.press('Enter');
  await expect(castle).toHaveAttribute('data-rank-expanded', 'true');
  const collapseButton = castle.locator('.dash-expand-btn');
  await collapseButton.scrollIntoViewIfNeeded();
  await collapseButton.focus();
  await page.keyboard.press('Enter');
  await expect(castle).not.toHaveAttribute('data-rank-expanded', 'true');
  await expect(collapseButton).toBeFocused({ timeout: 10_000 });

  await feudal.locator('.dash-expand-btn').click();
  await castle.locator('.dash-expand-btn').click();
  await expect(feudal).not.toHaveAttribute('data-rank-expanded', 'true');
  await expect(castle).toHaveAttribute('data-rank-expanded', 'true');
  await expect(castle.locator('[data-dash-rank-title]')).toBeFocused({ timeout: 10_000 });

  const visibleTopBefore = await castle.evaluate((node) => node.getBoundingClientRect().top);
  await castle.locator('.dash-expand-btn').click();
  await expect(castle).not.toHaveAttribute('data-rank-expanded', 'true');
  await expect
    .poll(async () => Math.abs((await castle.evaluate((node) => node.getBoundingClientRect().top)) - visibleTopBefore), {
      message: 'collapsing while the card top is visible preserves its position',
    })
    .toBeLessThan(3);

  await castle.locator('.dash-expand-btn').click();
  await expect(castle).toHaveAttribute('data-rank-expanded', 'true');
  await page.evaluate(() => {
    const scope = document.querySelector('[data-dash-board="castlePeak"]');
    if (!scope) return;
    window.scrollTo(0, window.scrollY + scope.getBoundingClientRect().bottom + 80);
  });
  const exitedBar = await castle.locator('[data-dash-rank-bar]').evaluate((node) => {
    const rect = node.getBoundingClientRect();
    return { top: rect.top, bottom: rect.bottom };
  });
  expect(exitedBar.bottom, 'rank context leaves with its own card after the ranking end').toBeLessThan(await navBottom(page));

  await feudal.locator('.dash-expand-btn').click();
  await page.locator('#dash-windows-eco-cliff .dash-expand-btn').click();
  await expect(feudal).toHaveAttribute('data-rank-expanded', 'true');
  await expect(page.locator('#dash-windows-eco-cliff')).toHaveAttribute('data-rank-expanded', 'true');
  await expectNoHorizontalOverflow(page);
});

test('Issue 2310 economy groups switch exclusively and move side summaries below expanded rankings', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  await openHash('/dashboard?tab=economy', { ready: '#dash-econ-production [data-econ-board]', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#dash-econ-construction [data-econ-board]')).toHaveCount(3, { timeout: 15_000 });

  const knight = page.locator('[data-econ-board="production-knight"]');
  const xbow = page.locator('[data-econ-board="production-xbow"]');
  await knight.locator('.econ-expand').click();
  await expect(knight).toHaveAttribute('data-rank-expanded', 'true');
  await expect(knight.locator('[data-dash-rank-bar]')).toContainText('城堡 · 2 马厩 · 骑士');
  await expect(knight.locator('[data-dash-rank-bar]')).toContainText('41 文明');
  await expect(knight.locator('[data-dash-rank-bar]')).toContainText('出兵速度');
  const productionRows = await rowGeometry(page, '[data-econ-board="production-knight"] .econ-ranking-list > li', 4);
  expect(productionRows[0]!.y).toBeCloseTo(productionRows[1]!.y, 0);
  expect(productionRows[2]!.x).toBeCloseTo(productionRows[0]!.x, 0);
  const productionGap = productionRows[1]!.x - (productionRows[0]!.x + productionRows[0]!.width);
  expect(productionGap).toBeGreaterThanOrEqual(22);
  expect(productionGap).toBeLessThanOrEqual(26);
  expect(productionRows[0]!.width).toBeGreaterThan(560);
  expect(productionRows[0]!.width).toBeLessThan(580);

  const siblingStates = await page.locator('#dash-econ-production [data-econ-board]').evaluateAll((nodes) =>
    nodes.slice(1).map((node) => {
      const rect = node.getBoundingClientRect();
      return { id: node.getAttribute('data-econ-board'), x: rect.x, y: rect.y, width: rect.width };
    }),
  );
  expect(siblingStates[0]!.y).toBeCloseTo(siblingStates[1]!.y, 0);
  expect(siblingStates[2]!.width).toBeGreaterThan(1100);

  await knight.getByRole('button', { name: '切换到弩手' }).click();
  await expect(xbow).toHaveAttribute('data-rank-expanded', 'true');
  await expect(knight).not.toHaveAttribute('data-rank-expanded', 'true');
  await expect(xbow.locator('[data-dash-rank-title]')).toBeFocused({ timeout: 10_000 });

  const townCenter = page.locator('[data-econ-board="construction-tc"]');
  await townCenter.locator('.econ-expand').click();
  await expect(townCenter).toHaveAttribute('data-rank-expanded', 'true');
  await expect(xbow).toHaveAttribute('data-rank-expanded', 'true');
  await expect(townCenter.locator('.dash-rank-peer')).toHaveCount(2);
  await expect(townCenter.locator('[data-dash-rank-bar]')).not.toContainText('西西里城楼对照');

  const payoff = page.locator('[data-econ-board="economy-payoff"]');
  await payoff.locator('.econ-expand').click();
  await expect(payoff).toHaveAttribute('data-rank-expanded', 'true');
  await expect(payoff.locator('[data-dash-rank-bar]')).toContainText('10 名村民');
  await expect(payoff.locator('[data-dash-rank-bar]')).toContainText('单程 3 格');
  const payoffGeometry = await page.locator('#dash-econ-payoff').evaluate((root) => {
    const card = root.querySelector('[data-econ-board="economy-payoff"]')!.getBoundingClientRect();
    const bucket = root.querySelector('.econ-bucket-column')!.getBoundingClientRect();
    const bucketCards = [...root.querySelectorAll('.econ-bucket-column > article')].map((node) => node.getBoundingClientRect());
    return { cardBottom: card.bottom, bucketTop: bucket.top, bucketY: bucketCards.map((rect) => rect.y), bucketWidths: bucketCards.map((rect) => rect.width) };
  });
  expect(payoffGeometry.bucketTop).toBeGreaterThanOrEqual(payoffGeometry.cardBottom - 1);
  expect(Math.max(...payoffGeometry.bucketY) - Math.min(...payoffGeometry.bucketY)).toBeLessThan(2);
  expect(new Set(payoffGeometry.bucketWidths.map((width) => Math.round(width))).size).toBe(1);

  const pop = page.locator('[data-econ-board="economy-pop-gather"]');
  await pop.locator('.econ-expand').click();
  await expect(pop).toHaveAttribute('data-rank-expanded', 'true');
  await expect(pop.locator('[data-dash-rank-bar]')).toContainText('村民每经济人口采集榜');
  await expect(pop.locator('[data-dash-rank-bar]')).toContainText('帝王');
  const popGeometry = await page.locator('#dash-econ-pop-hybrid').evaluate((root) => {
    const card = root.querySelector('[data-econ-board="economy-pop-gather"]')!.getBoundingClientRect();
    const noteCards = [...root.querySelectorAll('.econ-pop-grid > article:not([data-econ-board])')].map((node) => node.getBoundingClientRect());
    return { cardBottom: card.bottom, firstNoteTop: noteCards[0]?.top ?? 0, firstNoteWidth: noteCards[0]?.width ?? 0 };
  });
  expect(popGeometry.firstNoteTop).toBeGreaterThanOrEqual(popGeometry.cardBottom - 1);
  expect(popGeometry.firstNoteWidth).toBeGreaterThan(1100);
  await expectNoWrappedNums(page, '#dash-econ-pop-hybrid', 'economy pop numbers stay on one line');

  const discounts = page.locator('#dash-econ-resources .dash-rank-scope');
  await discounts.locator('.econ-expand').click();
  await expect(discounts).toHaveAttribute('data-rank-expanded', 'true');
  await expect(discounts.locator('[data-dash-rank-bar]')).toContainText('造价省最多的单位');
  await expect(discounts.locator('[data-dash-rank-bar]')).toContainText('全时代最高');
  await expect(discounts.locator('.dash-rank-peer')).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
});

test('Issue 2310 five expanded desktop tables pin their headers directly below the ranking context', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  const cases = [
    { route: '/dashboard', ready: '#dash-windows-eco-cliff tbody tr[data-en]', scope: '#dash-windows-eco-cliff' },
    { route: '/dashboard?theater=naval&age=3', ready: '#dash-naval tbody tr[data-en]', scope: '#dash-naval' },
    { route: '/dashboard?tab=nogold', ready: '#dash-scissors tbody tr[data-en]', scope: '#dash-scissors' },
    { route: '/dashboard?tab=nogold', ready: '#dash-nogold-eco tbody tr[data-en]', scope: '#dash-nogold-eco' },
    { route: '/dashboard?tab=combat', ready: '#dash-combat-counters tbody tr[data-dash-row]', scope: '#dash-combat-counters' },
  ] as const;

  for (const item of cases) {
    await openHash(item.route, { ready: item.ready, viewport: { width: 1280, height: 900 } });
    const scope = page.locator(item.scope);
    await scope.locator('.dash-expand-btn').first().click();
    await expect(scope).toHaveAttribute('data-rank-expanded', 'true');
    await expect(scope.locator('[data-dash-rank-bar]')).toBeVisible();
    await scrollInsideScope(page, item.scope, 1100);
    await expectStickyTableAligned(page, item.scope);
    await expectNoHorizontalOverflow(page, `${item.scope} zero horizontal overflow`);
  }

  await openHash('/dashboard?tab=nogold&age=3', { ready: '#dash-scissors tbody tr[data-en]', viewport: { width: 1280, height: 900 } });
  const scissors = page.locator('#dash-scissors');
  await scissors.locator('.dash-expand-btn').first().click();
  await scissors.locator('tbody .dash-evidence-toggle').first().click();
  await expect(scissors.locator('.dash-evidence-row').first()).toBeVisible();
  const evidenceHeaderPosition = await scissors
    .locator('.dash-evidence-row thead th')
    .first()
    .evaluate((node) => getComputedStyle(node).position);
  expect(evidenceHeaderPosition, 'row evidence table headers keep natural scrolling').not.toBe('sticky');
  await scrollInsideScope(page, '#dash-scissors', 1100);
  await scissors.locator('thead').getByRole('button', { name: '缺金均分', exact: true }).click();
  await expect(page).toHaveURL(/#\/dashboard\?tab=nogold&age=3&sort=noneAvg/);
  await expect(scissors.locator('thead th[aria-sort="descending"]')).toBeFocused({ timeout: 10_000 });
  expect(await visibleRowCount(page, '#dash-scissors tbody tr[data-en]')).toBeLessThan(20);
  await scissors.locator('.dash-expand-btn').first().click();
  await expect(scissors.locator('[data-dash-rank-bar]')).toContainText('缺金均分降序');
});

async function visibleRowCount(page: Page, selector: string) {
  return page.locator(selector).evaluateAll((nodes) => nodes.filter((node) => node.getBoundingClientRect().height > 0).length);
}

test('Issue 2310 keyboard expansion of high counters lands on a genuinely new stable row', async ({ page, openHash }) => {
  test.setTimeout(60_000);
  await openHash('/dashboard?tab=combat', { ready: '#dash-combat-counters tbody tr[data-dash-row]', viewport: { width: 1280, height: 900 } });
  const beforeKeys = await page
    .locator('#dash-combat-counters tbody tr[data-dash-row]')
    .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-dash-return-scope')));
  const button = page.locator('#dash-combat-counters .dash-expand-btn');
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#dash-combat-counters')).toHaveAttribute('data-rank-expanded', 'true');
  await page.waitForTimeout(120);
  const focusedKey = await page.evaluate(() => {
    const row = document.activeElement instanceof HTMLElement ? document.activeElement.closest('[data-dash-return-scope]') : null;
    return row?.getAttribute('data-dash-return-scope') ?? null;
  });
  expect(focusedKey, 'keyboard focus lands inside an expanded counter row').not.toBeNull();
  expect(beforeKeys, 'focused counter row was not one of the collapsed representatives').not.toContain(focusedKey);
});

test('Issue 2310 critical widths keep economy rows and table breakpoints usable', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  await openHash('/dashboard?tab=economy', { ready: '#dash-econ-production [data-econ-board]', viewport: { width: 1101, height: 900 } });
  const knight = page.locator('[data-econ-board="production-knight"]');
  await knight.locator('.econ-expand').click();
  await expect(knight).toHaveAttribute('data-rank-expanded', 'true');
  await expectNoHorizontalOverflow(page, '1101px production zero horizontal overflow');
  const productionOverflow = await knight
    .locator('.econ-ranking-list > li')
    .evaluateAll((rows) => rows.filter((row) => row.scrollWidth > row.clientWidth + 1).map((row) => row.textContent?.trim().slice(0, 50)));
  expect(productionOverflow, '1101px production row content stays inside its grid tracks').toEqual([]);

  await openHash('/dashboard?tab=economy', { ready: '[data-econ-board="economy-payoff"]', viewport: { width: 1100, height: 900 } });
  const payoff = page.locator('[data-econ-board="economy-payoff"]');
  await payoff.locator('.econ-expand').click();
  await expect(payoff).toHaveAttribute('data-rank-expanded', 'true');
  const payoffColumns = await page.locator('#dash-econ-payoff .econ-payoff-layout').evaluate((node) => getComputedStyle(node).gridTemplateColumns);
  expect(payoffColumns.trim().split(/\s+/).length, 'payoff side summaries return to one column at 1100px and below').toBe(1);

  await openHash('/dashboard?tab=nogold', { ready: '#dash-scissors tbody tr[data-en]', viewport: { width: 721, height: 900 } });
  const scissors = page.locator('#dash-scissors');
  await scissors.locator('.dash-expand-btn').first().click();
  await scrollInsideScope(page, '#dash-scissors', 1000);
  await expectStickyTableAligned(page, '#dash-scissors');

  await openHash('/dashboard?tab=combat', { ready: '#dash-combat-counters .combat-mini-card', viewport: { width: 900, height: 900 } });
  await page.locator('#dash-combat-counters .dash-expand-btn').click();
  await expect(page.locator('#dash-combat-counters')).toHaveAttribute('data-rank-expanded', 'true');
  await expect(page.locator('#dash-combat-counters .combat-table-wrap')).toBeHidden();
  await expect(page.locator('#dash-combat-counters .combat-mini-card').first()).toBeVisible();
  await page.setViewportSize({ width: 960, height: 900 });
  await expect(page.locator('#dash-combat-counters .combat-table-wrap')).toBeHidden();
  await expect(page.locator('#dash-combat-counters .combat-mini-card').first()).toBeVisible();

  await page.setViewportSize({ width: 961, height: 900 });
  await expect(page.locator('#dash-combat-counters tbody tr[data-dash-row]').first()).toBeVisible();
  await scrollInsideScope(page, '#dash-combat-counters', 700);
  await expectStickyTableAligned(page, '#dash-combat-counters');
});

test('Issue 2310 mobile context stays compact and keyboard navigation remains unobscured', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  await openHash('/dashboard', { ready: '#dash-age-windows .dash-subcard', viewport: { width: 390, height: 844 } });
  const feudal = page.locator('[data-dash-board="feudal"]');
  const rows = feudal.locator('.dash-mini-ranking > li');
  const expand = feudal.locator('.dash-expand-btn');
  await expand.focus();
  await page.keyboard.press('Enter');
  await expect(feudal).toHaveAttribute('data-rank-expanded', 'true');
  const firstNewLink = rows.nth(5).locator('a.dash-civ-link');
  await expect(firstNewLink).toBeFocused({ timeout: 10_000 });

  const mobilePositions = await rowGeometry(page, '[data-dash-board="feudal"] .dash-mini-ranking > li', 4);
  expect(Math.abs(mobilePositions[0]!.x - mobilePositions[1]!.x)).toBeLessThan(1);
  expect(mobilePositions[1]!.y).toBeGreaterThan(mobilePositions[0]!.y);
  await expect(feudal.locator('.dash-rank-switch')).toBeHidden();
  const closeGeometry = await feudal.locator('.dash-rank-close').evaluate((node) => {
    const rect = node.getBoundingClientRect();
    return { width: rect.width, height: rect.height };
  });
  expect(closeGeometry.width).toBeGreaterThanOrEqual(44);
  expect(closeGeometry.height).toBeGreaterThanOrEqual(44);

  await scrollInsideScope(page, '[data-dash-board="feudal"]', 900);
  const mobileBar = await feudal.locator('[data-dash-rank-bar]').evaluate((node) => {
    const rect = node.getBoundingClientRect();
    return { top: rect.top, height: rect.height };
  });
  expect(Math.abs(mobileBar.top - (await navBottom(page)))).toBeLessThanOrEqual(1.5);
  expect(mobileBar.height).toBeLessThanOrEqual(68);

  const focusLink = rows.nth(28).locator('a.dash-civ-link');
  await focusLink.focus();
  for (let step = 0; step < 5; step += 1) {
    await page.keyboard.press('Shift+Tab');
    await page.waitForTimeout(80);
    const activeTop = await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.getBoundingClientRect().top : -999));
    const safeTop = await page.evaluate(() => {
      const nav = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
      const bar = document.querySelector('[data-dash-board="feudal"] [data-dash-rank-bar]')?.getBoundingClientRect().height ?? 0;
      return nav + bar + 12;
    });
    expect(activeTop, `reverse Tab step ${step + 1} remains below sticky context`).toBeGreaterThanOrEqual(safeTop - 3);
  }

  await expectNoHorizontalOverflow(page);
  await expectNoWrappedNums(page, '#dash-age-windows', 'mobile age ranking numbers stay on one line');
});

test('Issue 2310 dashboard card spacing stays fixed after detail styles load', async ({ page, openHash }) => {
  test.setTimeout(60_000);
  await openHash('/dashboard', { ready: '[data-dash-board="feudal"] .dash-civ-link', viewport: { width: 1280, height: 900 } });
  const subcard = page.locator('[data-dash-board="feudal"]');
  const paddingBefore = await subcard.evaluate((node) => getComputedStyle(node).paddingLeft);
  expect(paddingBefore).toBe('16px');
  await page.locator('[data-dash-board="feudal"] .dash-civ-link').first().click();
  await page.waitForURL(/#\/civ\//, { timeout: 15_000 });
  await page.goBack();
  await expect(page.locator('[data-dash-board="feudal"] .dash-civ-link').first()).toBeVisible({ timeout: 15_000 });
  expect(await subcard.evaluate((node) => getComputedStyle(node).paddingLeft)).toBe('16px');

  await openHash('/dashboard?tab=nogold', { ready: '.nogold-eco-col', viewport: { width: 1280, height: 900 } });
  const ecoSpacing = await page
    .locator('.nogold-eco-col')
    .first()
    .evaluate((node) => {
      const style = getComputedStyle(node);
      return { gap: style.rowGap, padding: style.paddingLeft };
    });
  expect(ecoSpacing).toEqual({ gap: '12px', padding: '16px' });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.nogold-eco-col').first()).toBeVisible();
  expect(
    await page
      .locator('.nogold-eco-col')
      .first()
      .evaluate((node) => getComputedStyle(node).paddingLeft),
  ).toBe('12px');
});

test('Issue 2310 expanded representatives remain axe clean in both themes', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  const cases = [
    { name: 'windows', route: '/dashboard', ready: '#dash-age-windows .dash-subcard', expand: '#dash-age-windows .dash-subcard .dash-expand-btn' },
    {
      name: 'nogold',
      route: '/dashboard?tab=nogold',
      ready: '#dash-scissors tbody tr[data-en]',
      mobileReady: '#dash-scissors .dash-mobile-list li[data-en]',
      expand: '#dash-scissors .dash-expand-btn',
    },
    { name: 'ceilings', route: '/dashboard?tab=ceilings', ready: '#thresholds-dominance .ceil-civ-card', expand: '#thresholds-dominance .dash-expand-btn' },
    { name: 'early', route: '/dashboard?tab=early', ready: '#thresholds-early .ceil-early-card', expand: null },
    {
      name: 'economy',
      route: '/dashboard?tab=economy',
      ready: '#dash-econ-production [data-econ-board]',
      expand: '[data-econ-board="production-knight"] .econ-expand',
    },
    {
      name: 'combat',
      route: '/dashboard?tab=combat',
      ready: '#dash-combat-counters tbody tr[data-dash-row]',
      mobileReady: '#dash-combat-counters .combat-mini-card',
      expand: '#dash-combat-counters .dash-expand-btn',
    },
  ] as const;

  for (const item of cases) {
    for (const width of [1280, 390] as const) {
      for (const theme of ['light', 'dark'] as const) {
        await openHash(item.route, {
          ready: width === 390 && 'mobileReady' in item ? item.mobileReady : item.ready,
          viewport: { width, height: width === 390 ? 844 : 900 },
          theme,
          waitFonts: true,
        });
        if (item.expand) {
          const expandedScope = page.locator(item.expand).first();
          await expandedScope.click();
          await expect(page.locator('[data-rank-expanded="true"]').first()).toBeVisible({ timeout: 10_000 });
        }
        await expectAxeClean(page, {
          include: '#dashboard',
          tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
          label: `${item.name} expanded ${width} ${theme}`,
        });
        expect(await page.locator('#dashboard ul[role="status"], #dashboard ol[role="status"]').count()).toBe(0);
      }
    }
  }
});
