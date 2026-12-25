/**
 * Production quantity stepper journey (consolidated from Issue 2180 suite):
 * 44x44 touch target geometry, non-overlapping minus/input/plus hit zones,
 * direct input & keyboard state persistence, URL sharing, multi-supply stepper,
 * and responsive light/dark verification.
 */
import {
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectResponsiveClean,
  openRoute,
  test,
  withIsolatedPage,
  withWatchedTab,
} from './helpers/journey';
import { expectQtyStepperGeometry, PROD_AXE_TAGS } from './helpers/production';
import { expectCompoundShellStates, expectEditableFormFields, expectStepBadges } from './helpers/toolForms';

const BASE_ROUTE = '/production?civ=Burgundians&age=3&walk=3&farm=1&techs=&rows=38:101:2,83:109:1';
const SUPPLY_ROUTE = `${BASE_ROUTE}&sup=1&relics=4&ships=8`;

test('stepper 44x44 geometry, inner-edge misclick guard & touch edge isolation', async ({ page, browser }) => {
  for (const width of [360, 390, 901, 1280] as const) {
    await openRoute(page, BASE_ROUTE, '[data-testid="production-total"]', {
      viewport: { width, height: 844 },
      theme: width === 390 ? 'dark' : 'light',
    });
    await expectQtyStepperGeometry(page, '#production-count-0', `prod-row-0@${width}`);
    await expectQtyStepperGeometry(page, '#production-count-1', `prod-row-1@${width}`);
    await expectNoHorizontalOverflow(page, `stepper@${width}`);
  }

  // At 901px split layout, test inner edges (minus right edge, input left/right inner edges, plus left edge)
  await openRoute(page, BASE_ROUTE, '[data-testid="production-total"]', { viewport: { width: 901, height: 844 }, theme: 'light' });
  const input0 = page.locator('#production-count-0');
  const group0 = input0.locator('xpath=..');
  const minusBox = (await group0.locator('button').nth(0).boundingBox())!;
  const inputBox = (await input0.boundingBox())!;
  const plusBox = (await group0.locator('button').nth(1).boundingBox())!;
  const midY = inputBox.y + inputBox.height / 2;

  // Input right & left inner edges must focus input only (no step, no URL or total change)
  const urlBefore = page.url();
  for (const x of [inputBox.x + 1, inputBox.x + inputBox.width - 1]) {
    await page.mouse.click(x, midY);
    await expect(input0).toBeFocused();
    await expect(input0).toHaveValue('2');
    await expect(page.getByTestId('production-total')).toHaveText('合计 30 人');
    expect(page.url()).toBe(urlBefore);
  }

  // Minus right inner edge decrements cleanly (must not misfocus input) & rewrites URL
  await page.mouse.click(minusBox.x + minusBox.width - 1, midY);
  await expect(input0).toHaveValue('1');
  await expect(page.getByTestId('production-total')).toHaveText('合计 18 人');
  expect(page.url()).not.toBe(urlBefore);

  // Plus left inner edge increments back to 2 & restores total
  await page.mouse.click(plusBox.x + 1, midY);
  await expect(input0).toHaveValue('2');
  await expect(page.getByTestId('production-total')).toHaveText('合计 30 人');

  // Touch tap on input right & left inner edges at 390px must focus input without accidental step
  await withIsolatedPage(
    browser,
    async (touchPage) => {
      await openRoute(touchPage, BASE_ROUTE, '[data-testid="production-total"]', { viewport: { width: 390, height: 844 }, theme: 'light' });
      const tInput = touchPage.locator('#production-count-0');
      await tInput.scrollIntoViewIfNeeded();
      const box = (await tInput.boundingBox())!;
      const tUrl = touchPage.url();
      for (const x of [box.x + 1, box.x + box.width - 1]) {
        await touchPage.touchscreen.tap(x, box.y + box.height / 2);
        await expect(tInput).toBeFocused();
        await expect(tInput).toHaveValue('2');
        await expect(touchPage.getByTestId('production-total')).toHaveText('合计 30 人');
        expect(touchPage.url()).toBe(tUrl);
      }
    },
    { width: 390, height: 844 },
    { isMobile: true, hasTouch: true },
  );
});

test('stepper state boundaries, direct keyboard edit, zero clamp & URL share roundtrip', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openRoute(page, BASE_ROUTE, '[data-testid="production-total"]', { viewport: { width: 1280, height: 900 } });

  const input0 = page.locator('#production-count-0');
  const dec0 = page.getByRole('button', { name: '需求 1 建筑数减 1', exact: true });
  const inc0 = page.getByRole('button', { name: '需求 1 建筑数加 1', exact: true });

  // Step down to 0 disables minus button cleanly and pauses row
  await dec0.click();
  await expect(input0).toHaveValue('1');
  await dec0.click();
  await expect(input0).toHaveValue('0');
  await expect(dec0).toBeDisabled();
  await expect(page.getByTestId('production-row').first()).toContainText('已暂停');

  // Step back up re-enables minus and updates URL for sharing
  await inc0.click();
  await inc0.click();
  await inc0.click();
  await expect(input0).toHaveValue('3');
  await expect(dec0).toBeEnabled();
  await expect(page.getByTestId('production-total')).toHaveText('合计 44 人');

  await page.getByRole('button', { name: '复制方案链接', exact: true }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  await withWatchedTab(context, async (tab) => {
    await tab.goto(copied);
    await expect(tab.locator('#production-count-0')).toHaveValue('3');
    await expect(tab.getByTestId('production-total')).toHaveText('合计 44 人');
  });

  // Invalid draft preserves user text, disables share, and recovers upon valid entry
  await input0.fill('abc');
  await expect(input0).toHaveValue('abc');
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeDisabled();
  await input0.fill('2');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByTestId('production-total')).toHaveText('合计 30 人');
});

test('multi-supply steppers (relics & fishing ships) geometry, sharing & WCAG AA', async ({ page }) => {
  await openRoute(page, SUPPLY_ROUTE, '[data-testid="production-total"]', { viewport: { width: 1280, height: 900 } });
  const relicsInput = page.getByRole('textbox', { name: '圣物数量', exact: true });
  const shipsInput = page.getByRole('textbox', { name: '捕鱼船数量', exact: true });
  await expect(relicsInput).toHaveValue('4');
  await expect(shipsInput).toHaveValue('8');

  const relicsId = await relicsInput.getAttribute('id');
  const shipsId = await shipsInput.getAttribute('id');
  if (relicsId) await expectQtyStepperGeometry(page, `#${relicsId}`, 'supply-relics');
  if (shipsId) await expectQtyStepperGeometry(page, `#${shipsId}`, 'supply-ships');

  await expectStepBadges(page, [], 'production has no step badges');
  await expectEditableFormFields(page, '.production-page :is(select, input[type="text"]:not(.qty-stepper-input), .cp-trigger, .qty-stepper)', 'production fields');
  await expectCompoundShellStates(page, '#production-count-0', '.qty-stepper:has(#production-count-0)', '2', 'production count shell');
  await openRoute(page, '/production?mode=train-total', '.train-total-add', { viewport: { width: 360, height: 800 }, theme: 'dark' });
  await page.locator('.train-total-add').click();
  await expectCompoundShellStates(page, '#train-total-qty-0', '.qty-stepper:has(#train-total-qty-0)', '2', 'train-total qty shell dark');
  await openRoute(page, SUPPLY_ROUTE, '[data-testid="production-total"]', { viewport: { width: 1280, height: 900 } });
  await expectResponsiveClean(page, { scope: 'main .pane', widths: [360, 1280], themes: ['light', 'dark'], label: 'prod-stepper' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectAxeClean(page, { include: 'main .pane', tags: PROD_AXE_TAGS, label: 'prod-stepper axe' });
});
