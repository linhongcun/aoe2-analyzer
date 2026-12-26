/**
 * Sandbox timeline & player journey: 4D chart keyboard/legend/anti-whiteboard controls,
 * readout locking & harassment markers, animation/steps/chart tab sync, bottleneck jump,
 * wood reconciliation, same-tick sub-steps, no practice residue & responsive Axe hygiene.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { expect, expectAxeClean, expectNoHorizontalOverflow, expectResponsiveClean, hashParams, nextFrames, openRoute, test, type Page } from './helpers/journey';
import { activateSandboxAnimation, activateSandboxChart, activateSandboxSteps, expectWoodReconZeroResidual, SANDBOX_AXE_TAGS, seekSandboxClock } from './helpers/sandbox';

const STONE = '/sandbox?v=1&prod=83:109:1,440:82:1';
const FISH = '/sandbox?v=1&prod=83:109:1,13:45:1&ev=rs:630:w:4:30';
const BENGAL = '/sandbox?v=1&civ=Bengalis&map=arena&bld=82:1&prod=83:109:1,1759:82:1&hz=25';
const FRANKS_25 = '/sandbox?v=1&civ=Franks&age=3&bld=101:1,104:1&tech=14,202&prod=83:109:1,38:101:1,125:104:1&hz=25';
const FRANKS_HARASS = '/sandbox?v=1&civ=Franks&bld=101:2&prod=83:109:1,38:101:2&ev=gr:720:c,rs:630:w:4:30';

test('4D timeline chart keyboard navigation, area/step toggle, anti-whiteboard & harassment readout lock', async ({ page }) => {
  await openRoute(page, FRANKS_HARASS, '[data-testid="sbx-reading-tabs"]', { viewport: { width: 1280, height: 900 } });
  await activateSandboxChart(page);
  await expect(page.locator('.tl-row, .tl-bar')).toHaveCount(0);

  // Keyboard traverse 4 dimensions
  const dimGroup = page.getByRole('radiogroup', { name: '时间线曲线维度' });
  await dimGroup.getByRole('radio', { name: '村民分配' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(dimGroup.getByRole('radio', { name: '实时库存' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('[data-series="stone"]')).toHaveCount(1);
  await page.keyboard.press('ArrowRight');
  await expect(dimGroup.getByRole('radio', { name: '人口与军力' })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(dimGroup.getByRole('radio', { name: '累计采集' })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(dimGroup.getByRole('radio', { name: '村民分配' })).toHaveAttribute('aria-checked', 'true');

  // Stacked area + anti-whiteboard protection + step-line restore
  await page.locator('[data-shape="area"]').click();
  await expect(page.locator('[data-series="nonGather"]')).toHaveCount(1);
  for (const id of ['food', 'wood', 'gold']) {
    await page.locator(`[data-legend-series="${id}"]`).click();
    await expect(page.locator(`[data-series="${id}"]`)).toHaveCount(0);
  }
  await page.locator('[data-legend-series="nonGather"]').click();
  await expect(page.getByTestId('tlc-wb-hint')).toBeVisible();
  await expect(page.locator('[data-series="nonGather"]')).toHaveCount(1);

  await page.locator('[data-shape="step"]').click();
  await expect(page.getByTestId('tlc-wb-hint')).toHaveCount(0);
  await expect(page.locator('[data-series="food"]')).toHaveCount(1);

  // Click harassment band locks readout without polluting ?step=
  const readout = page.getByTestId('tl-readout');
  await expect(page.getByTestId('tl-legend-harass')).toBeVisible();
  const svg = page.locator('.tlc-svg');
  await svg.scrollIntoViewIfNeeded();
  const svgRect = (await svg.boundingBox())!;
  const sBox = (await page.locator('[data-harass-win="raid_shelter"]').first().boundingBox())!;
  await svg.click({ position: { x: sBox.x - svgRect.x + sBox.width / 2, y: sBox.y - svgRect.y + sBox.height / 2 } });
  await expect(readout).toContainText('已锁定');
  await expect(readout).toContainText('外部骚扰：');
  expect(hashParams(page).get('step')).toBeNull();

  // Keyboard stepping on chart canvas & Esc unlock
  const wrap = page.locator('.tlc-svg-wrap');
  await wrap.focus();
  await page.keyboard.press('Home');
  await expect(readout).toContainText('0:00');
  await page.keyboard.press('ArrowRight');
  await expect(readout).toContainText('0:10');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('tlc-unlock')).toHaveCount(0);

  // Top bottleneck jump navigates to steps tab & retains selected line when returning to chart
  await page.getByTestId('sbx-top-bottleneck-btn').click();
  await expect.poll(() => hashParams(page).get('step')).not.toBeNull();
  await expect(page.getByTestId('sbx-tab-steps')).toHaveAttribute('aria-selected', 'true');
  await activateSandboxChart(page);
  await expect(page.locator('[data-selected-step-line]')).toHaveCount(1);
});

test('animation/steps sync, bottleneck jump to paid sub-event, zero-residual ledger & same-tick siblings', async ({ page }) => {
  test.setTimeout(90_000);
  await openRoute(page, FRANKS_25, '[data-testid="sbx-reading-tabs"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('sbx-tab-chart')).toHaveAttribute('aria-selected', 'true');
  await page.getByTestId('sbx-tab-animation').click();
  await expect(page.getByTestId('sbx-tab-animation')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('sbx-rate-12')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('[data-testid^="sbx-practice"], [data-testid="sbx-autofollow-switch"], .sbx-player-col')).toHaveCount(0);

  // Top bottleneck jump selects step 22 and syncs clock
  await seekSandboxClock(page, '19:37');
  await page.getByTestId('sbx-top-bottleneck-btn').click();
  await expect(page.locator('#sbx-panel-steps')).toHaveAttribute('data-current-clock', '9:35.4');
  await expect(page.locator('[data-step="22"]')).toHaveAttribute('data-selected', 'true');
  await expect(page.locator('[data-testid="sbx-time-player"]')).toHaveCount(0);

  // Jump to paid sub-event keeps scroll stable & syncs animation wood ledger
  const beforeY = await page.evaluate(() => window.scrollY);
  await page.locator('[data-step="22"] [data-testid="sbx-jump-paid-btn"]').first().click();
  await page.waitForTimeout(80);
  await expect(page.locator('[data-step="22"] [data-testid="sbx-fin-current"]')).toContainText('9:45.3');
  expect(await page.evaluate(() => window.scrollY)).toBe(beforeY);

  await activateSandboxAnimation(page);
  await expect(page.getByTestId('sbx-clock-input')).toHaveValue('9:45.3');
  await page.getByTestId('sbx-res-tile-wood').click();
  const closing = await expectWoodReconZeroResidual(page);
  expect(closing).toBeGreaterThanOrEqual(0);

  // Same-tick sibling step switching in steps tab
  await activateSandboxSteps(page);
  await page.locator('[data-step="37"] .tl-step').click();
  const siblingBtns = page.locator('[data-step="37"] .sbx-detail-sametick button');
  await expect(siblingBtns).toHaveCount(3);
  await siblingBtns.nth(1).click();
  await expect(page.locator('[data-step="38"]')).toHaveAttribute('data-selected', 'true');

  // Key-only filter hides non-key step & offers restore all
  await page.getByTestId('sbx-filter-key').click();
  await page.getByTestId('sbx-filter-all').click();
  await expect(page.locator('[data-step="38"]')).toBeVisible();
});

test('horizon divider alignment, responsive layout hygiene & Axe WCAG AA', async ({ page }) => {
  test.setTimeout(90_000);
  await openChart(page, BENGAL, 1280, 'light', 900);
  await expect(page.locator('[data-horizon-divider]')).toHaveCount(1);
  await expect(page.locator('[data-series="stone"]')).toHaveCount(1);

  await activateSandboxAnimation(page);
  await expect(page.locator('[data-testid^="sbx-growth-"], .is-growth-pill, .is-grow-hit')).toHaveCount(0, { timeout: 3000 });
  await expectAxeClean(page, { include: '.cbo-result', tags: SANDBOX_AXE_TAGS, label: 'sandbox-timeline light axe' });
  await expectResponsiveClean(page, { scope: '.cbo-result', widths: [360, 390, 1280], themes: ['light', 'dark'], label: 'sandbox-timeline' });
  await expectNoHorizontalOverflow(page);
});

test('main & mini player playback sync and positive growth feedback vs backward silence', async ({ page }) => {
  test.setTimeout(90_000);
  await openRoute(page, FRANKS_25, '[data-testid="sbx-reading-tabs"]', { viewport: { width: 1280, height: 900 } });
  await page.getByTestId('sbx-tab-animation').click();
  const clockInput = page.getByTestId('sbx-clock-input');
  await seekSandboxClock(page, '24:59');
  await page.getByTestId('sbx-btn-play').click();
  await expect(page.getByTestId('sbx-play-status')).toContainText('已到终点', { timeout: 4_000 });
  await expect(clockInput).toHaveValue('25:00');
  await expect(page.getByTestId('sbx-btn-play')).toContainText('重播');
  await page.getByTestId('sbx-btn-play').click();
  await expect(page.getByTestId('sbx-play-status')).toContainText('播放中');
  await expect(page.getByTestId('sbx-btn-play')).toContainText('暂停');
  await page.getByTestId('sbx-btn-play').click();
  await expect(page.getByTestId('sbx-play-status')).not.toContainText('播放中');

  await openRoute(page, FRANKS_25, '[data-testid="sbx-reading-tabs"]', { viewport: { width: 390, height: 844 } });
  await page.getByTestId('sbx-tab-animation').click();
  await seekSandboxClock(page, '18:50');
  await page.getByTestId('sbx-clock-input').blur();
  await nextFrames(page, 2);
  const scrollTarget = await page.evaluate(() => {
    const player = document.querySelector('[data-testid="sbx-time-player"]')!;
    const mid = document.querySelector('.sbx-base-mid-grid')!;
    const topbar = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
    const playerLimit = player.getBoundingClientRect().bottom + window.scrollY - topbar;
    const midLimit = mid.getBoundingClientRect().top + window.scrollY - (window.innerHeight - 60);
    return Math.ceil(Math.max(playerLimit, midLimit) + 12);
  });
  await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'auto' }), scrollTarget);
  await nextFrames(page, 2);
  await expect(page.getByTestId('sbx-mini-player')).toBeVisible();
  const beforeScrollY = await page.evaluate(() => window.scrollY);
  const beforeClock = await page.getByTestId('sbx-clock-input').inputValue();
  await page.getByTestId('sbx-mini-play').click();
  await expect(page.getByTestId('sbx-play-status')).toContainText('播放中');
  await expect.poll(() => page.getByTestId('sbx-clock-input').inputValue()).not.toBe(beforeClock);
  expect(await page.evaluate(() => window.scrollY)).toBe(beforeScrollY);
  await page.getByTestId('sbx-mini-play').click();
  await expect(page.getByTestId('sbx-play-status')).not.toContainText('播放中');

  await openRoute(page, '/sandbox?v=1&civ=Franks', '[data-testid="sbx-reading-tabs"]', { viewport: { width: 1280, height: 900 } });
  await page.getByTestId('sbx-tab-animation').click();
  await expect(page.locator('[data-testid^="sbx-growth-"]')).toHaveCount(0);
  await seekSandboxClock(page, '0:00');
  await seekSandboxClock(page, '1:15.1');
  await expect(page.getByTestId('sbx-growth-villager-food')).toHaveText('+4');
  await expect(page.getByTestId('sbx-growth-building-70')).toHaveText('建成 +2');
  expect(await page.locator('.is-grow-hit').count()).toBeGreaterThan(0);
  await seekSandboxClock(page, '0:00');
  await expect(page.locator('[data-testid^="sbx-growth-"]')).toHaveCount(0);
});

async function openChart(page: Page, route: string, width: number, theme: 'dark' | 'light', height = 850) {
  await openRoute(page, route, '[data-testid="sbx-reading-tabs"]', { viewport: { width, height }, theme, waitFonts: true });
  await activateSandboxChart(page);
  await nextFrames(page);
}

async function frameChart(page: Page) {
  await page.locator('.tlc-svg').evaluate((svg) => window.scrollBy(0, svg.getBoundingClientRect().top - 120));
  await nextFrames(page);
}

async function checkLegend(page: Page, labels: string[], singleRow: boolean) {
  await frameChart(page);
  const chart = page.getByTestId('timeline-chart');
  const group = chart.getByRole('group', { name: '曲线系列显隐' });
  await expect(chart.locator('.tlc-svg-wrap + .tlc-legend-group + [data-testid="tl-readout"] + .tlc-foot')).toHaveCount(1);
  await expect(group.locator('button')).toHaveText(labels);
  const layout = await group.evaluate((el) => {
    const svg = document.querySelector('.tlc-svg')!.getBoundingClientRect();
    const buttons = Array.from(el.querySelectorAll('button'));
    const boxes = buttons.map((b) => b.getBoundingClientRect());
    const bottom = Math.max(...boxes.map((b) => b.bottom));
    const header = document.querySelector('header.topbar')!.getBoundingClientRect().bottom;
    const footer = document.querySelector('[data-testid="cbo-mobile-stale-bar"]')?.getBoundingClientRect().top ?? innerHeight;
    return {
      rows: new Set(boxes.map((b) => b.top)).size, span: bottom - svg.top,
      visible: svg.top >= header && bottom <= Math.min(footer, innerHeight) && boxes[0]!.top >= svg.bottom,
      fits: el.scrollWidth <= el.clientWidth && buttons.every((b) => b.scrollWidth <= b.clientWidth),
      overlap: boxes.some((a, i) => boxes.slice(i + 1).some((b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top)),
      targets: boxes.map(({ left, top, width, height }, i) => ({
        left, top, width, height,
        hit: [[1, 1], [width - 1, 1], [1, height - 1], [width - 1, height - 1], [width / 2, height / 2]]
          .every(([x, y]) => document.elementFromPoint(left + x!, top + y!)?.closest('button') === buttons[i]),
      })),
    };
  });
  expect(layout).toMatchObject({ visible: true, fits: true, overlap: false });
  expect(layout.rows).toBeLessThanOrEqual(singleRow ? 1 : 2);
  expect(layout.span).toBeLessThanOrEqual(400);
  await expectNoHorizontalOverflow(page);

  // Use viewport coordinates so Playwright cannot scroll the button into view or substitute a centre hit.
  const states = () => group.locator('button').evaluateAll((buttons) => buttons.map((b) => {
    const id = b.getAttribute('data-legend-series');
    const drawn = document.querySelector(id ? '[data-series="' + id + '"]' : '[data-series-ref="totalVils"]');
    return [b.getAttribute(id ? 'aria-pressed' : 'aria-checked'), Boolean(drawn)];
  }));
  const y = await page.evaluate(() => scrollY);
  for (const [index, box] of layout.targets.entries()) {
    expect(box.hit && box.width >= 44 && box.height >= 44).toBe(true);
    await page.mouse.click(box.left + 1, box.top + 1);
    expect(await states()).toEqual(labels.map((_, i) => i === index ? ['false', false] : ['true', true]));
    await expect(group.locator('button').nth(index).locator('.tlc-legend-pill')).toHaveCSS('text-decoration-line', 'line-through');
    await page.mouse.click(box.left + box.width - 1, box.top + box.height - 1);
    expect(await states()).toEqual(labels.map(() => ['true', true]));
  }
  expect(await page.evaluate(() => scrollY)).toBe(y);
}

for (const width of [360, 390, 1280]) {
  for (const theme of ['light', 'dark'] as const) {
    for (const route of ['/sandbox?v=1', STONE, FISH]) {
      test(`chart legend hit areas and plotted series ${width} ${theme} ${route}`, async ({ page }) => {
        await openChart(page, route, width, theme);
        const resources = ['食物', '木材', '黄金', '石料'];
        const gathered = route === STONE ? resources : resources.slice(0, 3);
        await checkLegend(page, [...gathered, '总村民线'], route !== STONE);
        if (route === '/sandbox?v=1') {
          await expect(page.locator('.tlc-static-item')).toHaveText(['估算范围', '卡点']);
          await expectAxeClean(page, { include: '[data-testid="timeline-chart"]', tags: SANDBOX_AXE_TAGS, label: 'curve legend' });
        }
        await page.locator('[data-shape="area"]').click();
        await checkLegend(page, [...gathered, '施工/停采/闲置', '总村民线'], false);
        await page.locator('[data-dim="stock"]').click();
        await checkLegend(page, resources, true);
        const y = await page.evaluate(() => scrollY);
        for (const id of ['food', 'gold', 'stone', 'food', 'gold', 'stone']) {
          await page.locator(`[data-legend-series="${id}"]`).click();
          await expect(page.locator('[data-series="wood"]')).toBeVisible();
          expect(await page.evaluate(() => scrollY)).toBe(y);
        }
        await page.locator('[data-dim="pop"]').click();
        await checkLegend(page, ['人口上限', '总人口', '总村民', '已成军兵力', ...(route === FISH ? ['渔船'] : [])], false);
        await page.locator('[data-dim="gathered"]').click();
        await checkLegend(page, gathered, true);
      });
    }
  }
}

async function checkLinkedClock(page: Page, clock: string) {
  await activateSandboxAnimation(page);
  await expect(page.getByTestId('sbx-clock-input')).toHaveValue(clock);
  await activateSandboxSteps(page);
  await expect(page.locator('#sbx-panel-steps')).toHaveAttribute('data-current-clock', clock);
  const [min, sec] = clock.split(':').map(Number);
  const steps = await page.locator('[data-step][data-start-at]').evaluateAll((items) => items.map((el) => ({
    at: Number(el.getAttribute('data-start-at')), current: el.classList.contains('is-cur'),
  })));
  const current = steps.filter((s) => Math.round(s.at * 10) <= Math.round((min! * 60 + sec!) * 10)).at(-1);
  expect(current?.current).toBe(true);
  await activateSandboxChart(page);
  await expect(page.locator('.tlc-clock')).toHaveText(clock);
  await expect(page.getByTestId('tlc-unlock')).toBeVisible();
}

test('locked chart keeps readings, per-dimension floor and independent reference through tab changes', async ({ page }) => {
  await openChart(page, STONE, 360, 'light');
  await frameChart(page);
  const canvas = page.locator('.tlc-svg-wrap');
  const clock = page.locator('.tlc-clock');
  const anchor = await clock.innerText();
  await page.locator('.tlc-svg').click();
  const clicked = await clock.innerText();
  await checkLinkedClock(page, clicked);
  const reference = page.locator('[data-total-vils-switch]');
  const wood = page.locator('[data-legend-series="wood"]');
  const hint = page.getByTestId('tlc-wb-hint');
  const cards = page.locator('.tlc-mcard');
  await expect(cards).toHaveCount(4);
  await expect(cards.locator('button, a, [tabindex], [role="switch"]')).toHaveCount(0);
  const values = await cards.allInnerTexts();
  const keep = { villagers: 'wood', stock: 'wood', pop: 'totalVils', gathered: 'gold' };
  for (const [dim, id] of Object.entries(keep)) {
    await page.locator(`[data-dim="${dim}"]`).click();
    await expect(page.locator('[data-legend-series][aria-pressed="false"]')).toHaveCount(0);
    for (const btn of await page.locator(`[data-legend-series]:not([data-legend-series="${id}"])`).all()) await btn.click();
    const last = page.locator(`[data-legend-series="${id}"]`);
    await last.focus();
    const top = (await canvas.boundingBox())!.y;
    await page.keyboard.press('Enter');
    await expect(last).toBeFocused();
    await expect(last).toHaveAttribute('aria-pressed', 'true');
    await expect(last.locator('.tlc-legend-pill')).toHaveCSS('outline-width', '2px');
    await expect(hint).toHaveAttribute('role', 'status');
    await expect(hint).toHaveText('至少保留一条曲线显示，请先开启其他系列后再隐藏当前项。');
    expect((await canvas.boundingBox())!.y).toBe(top);
    expect(await cards.allInnerTexts()).toEqual(values);
    if (dim === 'villagers') {
      await reference.press('Space');
      await expect(reference).toHaveAttribute('aria-checked', 'false');
      await expect(page.locator('[data-series-ref]')).toHaveCount(0);
      await wood.press('Enter');
      await expect(wood).toHaveAttribute('aria-pressed', 'true');
      await page.locator('[data-shape="area"]').click();
      await page.locator('[data-legend-series="nonGather"]').click();
      await reference.press('Enter');
      await expect(page.locator('[data-series-ref]')).toHaveCount(1);
      await wood.press('Space');
      await expect(hint).toBeVisible();
      await reference.click();
      await page.locator('[data-shape="step"]').click();
    }
  }
  await cards.nth(1).locator('.tlc-kv-bar[aria-hidden="true"]').first().click();
  for (const [dim, id] of Object.entries(keep).reverse()) {
    await page.locator(`[data-dim="${dim}"]`).click();
    await expect(page.locator('[data-series]')).toHaveCount(1);
    await expect(page.locator('[data-series]')).toHaveAttribute('data-series', id);
  }
  await expect(reference).toHaveAttribute('aria-checked', 'false');
  await expect(clock).toHaveText(clicked);
  await canvas.press('Home');
  for (const [key, value] of [['ArrowRight', '0:10'], ['Shift+ArrowRight', '0:40'], ['ArrowLeft', '0:30'], ['Shift+ArrowLeft', '0:00']] as const) {
    await page.keyboard.press(key);
    await expect(clock).toHaveText(value);
  }
  await canvas.press('End');
  const end = await clock.innerText();
  expect(end).not.toBe('0:00');
  await canvas.press('Shift+ArrowLeft');
  const selected = await clock.innerText();
  expect(selected).not.toBe(end);
  await page.keyboard.press('Tab');
  const food = page.locator('[data-legend-series="food"]');
  await expect(food).toBeFocused();
  await page.keyboard.press('Space');
  await expect(food).toHaveAttribute('aria-pressed', 'true');
  await wood.click();
  await expect(wood).toHaveAttribute('aria-pressed', 'false');
  await checkLinkedClock(page, selected);
  await expect(reference).toHaveAttribute('aria-checked', 'false');
  await expect(wood).toHaveAttribute('aria-pressed', 'false');
  await page.getByTestId('tlc-unlock').click();
  await expect(canvas).toBeFocused();
  await expect(clock).toHaveText(anchor);
  await canvas.press('Home');
  await canvas.press('Escape');
  await expect(clock).toHaveText(anchor);
});

test('stacked path follows the reference in event order and subtracts hidden food at every sample', async ({ page }) => {
  await openChart(page, STONE, 1280, 'dark');
  await page.locator('[data-shape="area"]').click();
  // Keep repeated x coordinates. Different events at the same instant can change adjacent bands.
  const path = async (selector: string) => (await page.locator(selector).getAttribute('d'))!;
  const points = (d: string) => [...d.matchAll(/[MH]([\d.]+)[ V]([\d.]+)/g)].map(([, x, y]) => [Number(x), Number(y)] as const);
  const ref = await path('[data-series-ref] path');
  const top = '[data-series="nonGather"] path[fill="none"]';
  const full = points(await path(top));
  const food = points(await path('[data-series="food"] path[fill="none"]'));
  const zero = Number(await page.locator('[data-errband] + line').first().getAttribute('y2'));
  expect(full.length).toBeGreaterThan(1);
  expect(full.filter(([, y], i) => y !== full[i - 1]?.[1])).toEqual(points(ref));
  await page.locator('[data-legend-series="food"]').click();
  expect(await path('[data-series-ref] path')).toBe(ref);
  const partial = points(await path(top));
  expect(partial.map(([x]) => x)).toEqual(full.map(([x]) => x));
  // SVG coordinates are rounded to 0.1 px for each line.
  expect(Math.max(...partial.map(([, y], i) => Math.abs(y - full[i]![1] - (zero - food[i]![1]))))).toBeLessThanOrEqual(0.15);
});

test.describe('mobile chart', () => {
  test.use({ hasTouch: true, isMobile: true });
  for (const width of [360, 390]) {
    test(`touch drag, native scroll and stale bar clearance at ${width}`, async ({ page }, testInfo) => {
      await openChart(page, STONE, width, 'dark');
      await frameChart(page);
      const clock = page.locator('.tlc-clock');
      const modePill = page.locator('.tlc-mode-pill');
      const unlock = page.getByTestId('tlc-unlock');
      const svgWrap = page.locator('.tlc-svg-wrap');
      const defaultClock = (await clock.innerText()).trim();
      const defaultMode = (await modePill.innerText()).trim();
      expect(await svgWrap.evaluate((el) => [getComputedStyle(el).touchAction, getComputedStyle(el.querySelector('.tlc-svg')!).touchAction])).toEqual(['manipulation', 'manipulation']);

      await page.evaluate(() => {
        const events: Record<string, unknown>[] = [];
        const names = ['touchstart', 'touchmove', 'touchend', 'touchcancel', 'pointerdown', 'pointerup', 'pointercancel', 'lostpointercapture', 'mousedown', 'mouseup', 'click', 'focusin', 'focusout', 'scroll'] as const;
        for (const name of names) {
          window.addEventListener(name, (ev) => {
            const prev = events[events.length - 1];
            if (name === 'scroll' && prev?.type === 'scroll') return;
            if (name === 'touchmove' && prev?.type === 'touchmove' && prev.dp === ev.defaultPrevented) return;
            const target = ev.target instanceof Element ? ev.target : null;
            const pe = ev as PointerEvent;
            const pt = (ev as TouchEvent).changedTouches?.[0];
            events.push({
              t: Math.round(performance.now() * 10) / 10, type: name, trusted: ev.isTrusted, dp: ev.defaultPrevented,
              id: typeof pe.pointerId === 'number' ? pe.pointerId : (pt?.identifier ?? null),
              pt: typeof pe.pointerType === 'string' ? pe.pointerType : null,
              tag: target?.tagName ?? null, tid: target?.closest('[data-testid]')?.getAttribute('data-testid') ?? null,
              x: Math.round(typeof pe.clientX === 'number' ? pe.clientX : (pt?.clientX ?? -1)),
              y: Math.round(typeof pe.clientY === 'number' ? pe.clientY : (pt?.clientY ?? -1)),
              scrollY: Math.round(window.scrollY),
              mode: document.querySelector('.tlc-mode-pill')?.textContent ?? null,
              clock: document.querySelector('.tlc-clock')?.textContent ?? null,
              unlockCount: document.querySelectorAll('[data-testid="tlc-unlock"]').length,
              live: document.querySelector('[data-testid="sbx-reading-live"]')?.textContent ?? null,
              chartLive: document.querySelector('[data-testid="tlc-sr-live"]')?.textContent ?? null,
            });
          }, { capture: name !== 'touchmove', passive: true });
        }
        (window as unknown as { __touchTrace?: Record<string, unknown>[] }).__touchTrace = events;
      });

      const cdp = await page.context().newCDPSession(page);
      let nextTouchId = 1;
      let lastTs = Date.now() / 1000;
      const nextTs = () => (lastTs = Math.max(Date.now() / 1000, lastTs + 0.016));
      const drag = async (dx: number, dy: number) => {
        const startIdx = await page.evaluate(() => (window as unknown as { __touchTrace?: unknown[] }).__touchTrace?.length ?? 0);
        const id = nextTouchId++;
        const box = (await page.locator('.tlc-svg').boundingBox())!;
        for (let i = 0; i <= 8; i++) {
          await cdp.send('Input.dispatchTouchEvent', { type: i === 0 ? 'touchStart' : 'touchMove', touchPoints: [{ x: box.x + 80 + i * dx, y: box.y + 155 + i * dy, id }], timestamp: nextTs() });
        }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [], timestamp: nextTs() });
        await nextFrames(page);
        return page.evaluate((idx) => ((window as unknown as { __touchTrace?: { type: string; dp: boolean }[] }).__touchTrace ?? []).slice(idx).filter((e) => e.type === 'touchmove').map((e) => e.dp), startIdx);
      };
      const tapTouch = async (target: ReturnType<Page['locator']>) => {
        await expect(target).toBeVisible();
        await expect(target).toBeEnabled();
        const box = (await target.boundingBox())!;
        expect(box.width >= 44 && box.height >= 44).toBe(true);
        const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
        expect(await target.evaluate((el, [x, y]) => { const h = document.elementFromPoint(x!, y!); return Boolean(h && (h === el || el.contains(h))); }, [cx, cy] as const)).toBe(true);
        const id = nextTouchId++;
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx, y: cy, id }], timestamp: nextTs() });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [], timestamp: nextTs() });
        await nextFrames(page);
      };

      const unlockAt = async (expectedClicks: number) => {
        await tapTouch(unlock);
        await expect(unlock).toHaveCount(0);
        await expect(modePill).toHaveText(defaultMode); await expect(clock).toHaveText(defaultClock);
        await expect(page.getByTestId('tlc-sr-live')).toContainText('已解除时刻锁定');
        await expect(svgWrap).toBeFocused();
        const clicks = await page.evaluate(() => ((window as unknown as { __touchTrace?: { type: string; trusted: boolean; tid: string | null }[] }).__touchTrace ?? []).filter((e) => e.tid === 'tlc-unlock' && e.type === 'click'));
        expect(clicks).toHaveLength(expectedClicks);
        expect(clicks.every((e) => e.trusted)).toBe(true);
      };
      const scrollVerticalAndSettle = async () => {
        const y0 = await page.evaluate(() => {
          (window as unknown as { __scrollEnded?: boolean }).__scrollEnded = false;
          addEventListener('scrollend', () => { (window as unknown as { __scrollEnded?: boolean }).__scrollEnded = true; }, { once: true });
          return scrollY;
        });
        const vMoves = await drag(0, -14);
        expect(vMoves.length > 0 && vMoves.every((dp) => !dp)).toBe(true);
        await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(y0);
        await page.waitForFunction(() => Boolean((window as unknown as { __scrollEnded?: boolean }).__scrollEnded));
      };
      let failed = true;
      try {
        const before = await page.evaluate(() => scrollY);
        expect((await drag(15, 0)).some(Boolean)).toBe(true);
        await expect(modePill).toHaveText('已锁定'); await expect(unlock).toHaveCount(1);
        const lockedClock = (await clock.innerText()).trim();
        expect(lockedClock).not.toBe(defaultClock);
        expect(await page.evaluate(() => scrollY)).toBe(before);
        // Unlock immediately after horizontal drag (adjacent gesture), then verify native scroll while unlocked.
        await unlockAt(1);
        await frameChart(page); await scrollVerticalAndSettle();
        await expect(unlock).toHaveCount(0);
        await expect(modePill).toHaveText(defaultMode); await expect(clock).toHaveText(defaultClock);
        // Re-lock separately to confirm vertical drag while locked scrolls natively without clearing or changing the lock.
        await frameChart(page);
        expect((await drag(15, 0)).some(Boolean)).toBe(true);
        await expect(modePill).toHaveText('已锁定');
        const lockedClock2 = (await clock.innerText()).trim();
        await scrollVerticalAndSettle();
        await expect(modePill).toHaveText('已锁定'); await expect(unlock).toHaveCount(1);
        await expect(clock).toHaveText(lockedClock2);
        await frameChart(page); await unlockAt(2);

        await page.locator('[data-shape="area"]').tap();
        await page.getByTestId('sbx-edit-config-btn').tap();
        await page.getByText('中等资源', { exact: true }).tap();
        await page.getByTestId('sbx-return-plan-btn').tap();
        await expect(page.getByTestId('cbo-mobile-stale-bar')).toBeVisible();
        await checkLegend(page, ['食物', '木材', '黄金', '石料', '施工/停采/闲置', '总村民线'], false);
        for (const btn of await page.locator('.tlc-legend-btn').all()) {
          const attr = await btn.getAttribute('role') === 'switch' ? 'aria-checked' : 'aria-pressed';
          await btn.tap(); await expect(btn).toHaveAttribute(attr, 'false');
          await btn.tap(); await expect(btn).toHaveAttribute(attr, 'true');
        }
        failed = false;
      } finally {
        if (failed) {
          const trace = await page.evaluate(() => (window as unknown as { __touchTrace?: Record<string, unknown>[] }).__touchTrace ?? []).catch(() => []);
          const tracePath = testInfo.outputPath(`touch-trace-${width}.json`);
          await mkdir(dirname(tracePath), { recursive: true });
          await writeFile(tracePath, JSON.stringify(trace, null, 2), 'utf8');
          await testInfo.attach(`touch-trace-${width}.json`, { path: tracePath, contentType: 'application/json' });
        }
        await cdp.detach().catch(() => {});
      }
    });
  }
});

for (const [route, label] of [[BENGAL, '时代赠村'], ['/sandbox?v=1&civ=Wei&tech=202,14&hz=25', '研究赠村']] as const) {
  test(`static event markers, ${label} details and inline estimate`, async ({ page }) => {
    await openChart(page, route, 1280, 'dark');
    await expect(page.locator('.tlc-static-item')).toHaveText(['估算范围', '卡点', '纵深延展', label]);
    await expect(page.locator('.tlc-static-legend :is(button, a, [tabindex])')).toHaveCount(0);
    const events = page.locator('[data-t="bonus-villager-event"]');
    await expect(events.first()).toContainText(label === '研究赠村' ? '经济研究完成' : '到达封建时代');
    await expect(page.locator('[data-bonus-marker]')).toHaveCount(await events.count());
    const estimate = page.getByRole('button', { name: '估算', exact: true });
    const dialog = page.getByRole('dialog', { name: '估算说明' });
    await estimate.click();
    await expect(estimate).toHaveAttribute('aria-expanded', 'true');
    await expect(estimate).toBeFocused();
    await expect(dialog).toContainText('模型版本');
    await expect(dialog.locator('li').first()).toBeVisible();
    expect((await dialog.boundingBox())!.y).toBeGreaterThan((await estimate.boundingBox())!.y);
    await estimate.press('Space');
    await expect(estimate).toHaveAttribute('aria-expanded', 'false');
    await expect(estimate).toBeFocused();
    await expect(dialog).toHaveCount(0);
  });
}

for (const theme of ['light', 'dark'] as const) {
  for (const route of [FISH, BENGAL, FRANKS_25]) {
    test(`hover across ages and incidents without moving chart or legend ${theme} ${route}`, async ({ page }) => {
      await openChart(page, route, 1280, theme);
      await frameChart(page);
      const box = (await page.locator('.tlc-svg').boundingBox())!;
      const measure = () => page.getByTestId('timeline-chart').evaluate((chart) => {
        const rect = (s: string) => chart.querySelector(s)!.getBoundingClientRect();
        return {
          sizes: [rect('.tlc-svg').top, rect('.tlc-legend-group').top, rect('.tlc-readout').height,
            chart.getBoundingClientRect().height, document.documentElement.scrollHeight],
          age: chart.querySelector('.tlc-age-badge')!.textContent,
          context: chart.querySelector('.tlc-context-current')!.textContent!,
        };
      });
      const baseline = (await measure()).sizes;
      const ages = new Set();
      const contexts = [];
      for (let x = 1; x < box.width; x += 4) {
        await page.mouse.move(box.x + x, box.y + 90);
        const point = await measure();
        expect(point.sizes).toEqual(baseline);
        ages.add(point.age);
        contexts.push(point.context);
      }
      expect([...ages]).toEqual(['黑暗时代', '封建时代', '城堡时代']);
      expect(contexts.some((c) => c.includes('此刻等待'))).toBe(true);
      expect(contexts.some((c) => c.includes('此刻无卡点'))).toBe(true);
      expect(contexts.some((c) => c.includes('外部骚扰：'))).toBe(route === FISH);
    });
  }
}
