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
} from './helpers/journey';
import { expectQtyStepperGeometry, PROD_AXE_TAGS } from './helpers/production';

const BASE_ROUTE = '/production?civ=Burgundians&age=3&walk=3&farm=1&techs=&rows=38:101:2,83:109:1';
const SUPPLY_ROUTE = `${BASE_ROUTE}&sup=1&relics=4&ships=8`;

test('stepper 44x44 geometry, edge-click isolation & live total updates across widths', async ({ page }) => {
  for (const width of [360, 390, 1280] as const) {
    await openRoute(page, BASE_ROUTE, '[data-testid="production-total"]', {
      viewport: { width, height: 844 },
      theme: width === 390 ? 'dark' : 'light',
    });
    await expectQtyStepperGeometry(page, '#production-count-0', `prod-row-0@${width}`);
    await expectQtyStepperGeometry(page, '#production-count-1', `prod-row-1@${width}`);
    await expectNoHorizontalOverflow(page, `stepper@${width}`);
  }

  // Click minus/plus edges and verify input center does not trigger step
  await openRoute(page, BASE_ROUTE, '[data-testid="production-total"]', { viewport: { width: 390, height: 844 }, theme: 'light' });
  const input0 = page.locator('#production-count-0');
  const group0 = input0.locator('xpath=..');
  const plusBox = (await group0.locator('button').nth(1).boundingBox())!;
  const minusBox = (await group0.locator('button').nth(0).boundingBox())!;
  const inputBox = (await input0.boundingBox())!;

  await page.mouse.click(inputBox.x + inputBox.width / 2, inputBox.y + inputBox.height / 2);
  await expect(input0).toHaveValue('2');
  await expect(page.getByTestId('production-total')).toHaveText('合计 30 人');

  await page.mouse.click(plusBox.x + plusBox.width - 4, plusBox.y + plusBox.height / 2);
  await expect(input0).toHaveValue('3');
  await expect(page.getByTestId('production-total')).toHaveText('合计 44 人');

  await page.mouse.click(minusBox.x + 4, minusBox.y + minusBox.height / 2);
  await expect(input0).toHaveValue('2');
  await expect(page.getByTestId('production-total')).toHaveText('合计 30 人');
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
  const tab = await context.newPage();
  await tab.goto(copied);
  await expect(tab.locator('#production-count-0')).toHaveValue('3');
  await expect(tab.getByTestId('production-total')).toHaveText('合计 44 人');
  await tab.close();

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

  await expectResponsiveClean(page, { scope: 'main .pane', widths: [360, 1280], themes: ['light', 'dark'], label: 'prod-stepper' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectAxeClean(page, { include: 'main .pane', tags: PROD_AXE_TAGS, label: 'prod-stepper axe' });
});
