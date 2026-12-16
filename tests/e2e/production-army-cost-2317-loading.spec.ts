import { expect, test } from './fixtures';

const EXAMPLE_HASH =
  '/production?' +
  new URLSearchParams({
    mode: 'army-cost',
    acv: '1',
    acdata: '188329',
    civ: 'Franks',
    age: '4',
    acunits: JSON.stringify([{ unit: 569, qty: '10' }]),
    acdone: '[]',
    actargets: '[]',
  }).toString();

test('2317-5：阵容新增费用资料加载失败提示保留输入且重试恢复', async ({ page, openHash }) => {
  let failedTrees = 0;
  await page.route(/\/assets\/trees-[^/]+\.js$/, async (route) => {
    failedTrees += 1;
    if (failedTrees === 1) await route.fulfill({ status: 200, contentType: 'text/javascript', body: 'throw new Error("simulated trees chunk failure")' });
    else await route.continue();
  });
  await openHash(EXAMPLE_HASH, { ready: '[data-testid="army-cost-page"]', viewport: { width: 390, height: 844 }, waitFonts: true });
  await expect(page.getByRole('heading', { level: 2, name: '研究与训练资料加载失败', exact: true })).toBeVisible();
  await expect(page.locator('#army-civ')).toHaveAttribute('data-value', 'Franks');
  await expect(page.locator('#army-qty-0')).toHaveValue('10');
  await page.getByRole('button', { name: '重试加载', exact: true }).click();
  await expect(page.locator('#army-result-title')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.army-primary')).toContainText('2,200');
  expect(failedTrees, '树木资料分包先失败后放行').toBeGreaterThanOrEqual(2);
});
