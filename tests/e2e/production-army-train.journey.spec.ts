/**
 * Production sibling modes journey: Train Total (Issue 978 / 2172), Cross-Civ Train Compare (Issue 459),
 * Army Cost ledger & continuous-supply roundtrip (Issue 1195 / 1402 / 2317), and cross-mode navigation.
 */
import {
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectResponsiveClean,
  expectUnitOptionValue,
  openRoute,
  pickUnitOption,
  test,
} from './helpers/journey';
import { armyCostHash, expectQtyStepperGeometry, PROD_AXE_TAGS } from './helpers/production';

test('train-total CRUD, stepper geometry, partial subtotal, bad link & share roundtrip', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openRoute(page, '/production?mode=train-total', '[data-testid="train-total-empty"]', {
    viewport: { width: 1280, height: 844 },
  });
  await expect(page.getByRole('heading', { level: 1, name: '训练总价' })).toBeVisible();
  await expect(page.locator('#train-total-age')).toHaveAttribute('data-value', '4');

  await page.getByRole('button', { name: '添加兵种', exact: true }).click();
  await expect(page.getByTestId('train-total-row')).toHaveCount(1);
  const qtyInput = page.getByLabel('兵种 1 训练数量');
  const qtyId = await qtyInput.getAttribute('id');
  if (qtyId) await expectQtyStepperGeometry(page, `#${qtyId}`, 'train-total-qty@1280');

  const food = page.getByTestId('train-total-resource-Food');
  const once = (await food.innerText()).replace(/\s/g, '');
  await qtyInput.fill('2');
  await expect.poll(async () => (await food.innerText()).replace(/\s/g, '')).not.toBe(once);

  await page.getByRole('button', { name: '复制方案链接', exact: true }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(decodeURIComponent(copied)).toContain(':2');

  // Partial subtotal on mixed invalid rows & bad-link recovery
  await openRoute(page, '/production?mode=train-total&civ=Franks&age=4&units=83:2,83:abc', '[data-testid="train-total-result"]');
  await expect(page.getByTestId('train-total-result')).toContainText('已计入 1 / 2 行');

  await openRoute(page, '/production?mode=train-total&mode=train-total', '[data-testid="train-total-error"]');
  await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeDisabled();
  await page.getByRole('link', { name: '回到训练总价入口', exact: true }).click();
  await expect(page.getByTestId('train-total-empty')).toBeVisible();
});

test('cross-civ train-compare deep-link, unit switch unavailable markers & unknown mode guard', async ({ page }) => {
  await openRoute(page, '/production?mode=train-compare&v=1&unit=38&age=3&n=10&civs=Franks,Huns', '[data-testid="train-compare-row"]', {
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.getByRole('heading', { level: 1, name: '跨文明训练对照', exact: true })).toBeVisible();
  await expectUnitOptionValue(page.locator('#train-compare-unit'), '38');
  await expect(page.getByTestId('train-compare-row')).toHaveCount(2);

  await openRoute(page, '/production?mode=train-compare&v=1&unit=38&age=3&n=10', '[data-testid="train-compare-row"]');
  await pickUnitOption(page, '#train-compare-unit', '283');
  await expect(page.locator('[data-testid="train-compare-row"][data-civ="Burgundians"]')).toBeVisible();
  await expect(page.locator('[data-testid="train-compare-unavailable"][data-civ="Franks"]')).toBeVisible();

  await openRoute(page, '/production?mode=train-compare&v=1&unit=38&age=3&n=10&civs=', 'main');
  await expect(page.locator('main')).toContainText('选择文明后对照');
  await expect(page.getByTestId('train-compare-row')).toHaveCount(0);

  await openRoute(page, '/production?mode=unknown&v=1&unit=38&age=3&n=10&civs=Franks', '[role="alert"]');
  await expect(page.getByTestId('production-total')).toHaveCount(0);
});

test('army-cost decimal discounts, Goths supply projection & 4-mode navigation hygiene', async ({ page }) => {
  // Decimal discount note & Italian Ballistics ledger at 360px
  await openRoute(page, armyCostHash({ civ: 'Bulgarians', rows: [{ unit: 1227, qty: '10' }], targets: ['t:75'] }), '[data-t="army-decimal-note"]', {
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.locator('[data-t="army-decimal-note"]')).toContainText('有 1 项研究的折后价含小数');

  await openRoute(
    page,
    armyCostHash({
      civ: 'Italians',
      rows: [
        { unit: 868, qty: '10' },
        { unit: 691, qty: '3' },
      ],
      targets: ['t:93'],
    }),
    '.army-primary',
    { viewport: { width: 360, height: 800 } },
  );
  await expect(page.locator('.army-primary')).toContainText('1,548.75');
  await expectNoHorizontalOverflow(page);

  // Goths army-cost -> continuous supply handoff & back-to-ledger link
  const gothsLedger = armyCostHash({
    civ: 'Goths',
    rows: [
      { unit: 761, qty: '1' },
      { unit: 359, qty: '1' },
      { unit: 36, qty: '1' },
    ],
  });
  await openRoute(page, gothsLedger, '[data-testid="army-cost-page"]', { viewport: { width: 1280, height: 900 } });
  await page.getByRole('link', { name: '用这些兵种规划持续生产' }).click();
  await expect(page.getByTestId('army-supply-page')).toBeVisible();

  // Switch across all 4 production modes cleanly
  await openRoute(page, '/production?mode=army-cost', '[data-testid="army-cost-page"]');
  await expectResponsiveClean(page, { scope: 'main .pane', widths: [360, 390, 1280], themes: ['light', 'dark'], label: 'army-cost' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectAxeClean(page, { include: 'main .pane', tags: PROD_AXE_TAGS, label: 'army-cost axe' });
});

test('army-cost lazy trees chunk failure preserves inputs and recovers on retry', async ({ page }) => {
  let attempts = 0;
  await page.route(/\/assets\/trees-[^/]+\.js$/, async (route) => {
    attempts += 1;
    if (attempts === 1) {
      await route.fulfill({ status: 200, contentType: 'text/javascript', body: 'throw new Error("simulated trees chunk failure")' });
    } else {
      await route.continue();
    }
  });
  await openRoute(page, armyCostHash({ civ: 'Franks', rows: [{ unit: 569, qty: '10' }] }), '[data-testid="army-cost-page"]', {
    viewport: { width: 390, height: 844 },
  });
  await expect(page.getByRole('heading', { level: 2, name: '研究与训练资料加载失败', exact: true })).toBeVisible();
  await expect(page.locator('#army-civ')).toHaveAttribute('data-value', 'Franks');
  await expect(page.locator('#army-qty-0')).toHaveValue('10');
  await page.getByRole('button', { name: '重试加载', exact: true }).click();
  await expect(page.locator('#army-result-title')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.army-primary')).toContainText('2,200');
  expect(attempts).toBeGreaterThanOrEqual(2);
});
