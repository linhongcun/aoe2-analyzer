/**
 * Continuous production journey: row CRUD, step diff & undo, age unlock & free techs,
 * Flemish Militia, multi-supply (relics/atheism/fishing ships), civ-specific supply,
 * bad-link reset & responsive WCAG AA hygiene.
 */
import {
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectResponsiveClean,
  openRoute,
  pickAge,
  test,
} from './helpers/journey';
import { pickProdCiv, pickProdUnit, PROD_AXE_TAGS, RELIC_CHUNK_RE } from './helpers/production';

test('core production CRUD, share roundtrip, validation, empty state & bad-link reset', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openRoute(page, '/production', '[data-testid="production-page"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.getByRole('heading', { name: '村民配置摘要' })).toBeVisible();

  await page.getByRole('button', { name: '添加需求' }).click();
  await expect(page.getByTestId('production-row')).toHaveCount(2);
  await pickProdUnit(page, 1, '骑士', '38');
  await page.getByRole('textbox', { name: '需求 2 建筑数量', exact: true }).fill('2');
  await page.getByRole('checkbox', { name: '双刃斧', exact: true }).check();
  await expect(page.getByTestId('production-resource-Gold')).not.toContainText('开销 0 / 分钟');
  const before = await page.getByTestId('production-total').textContent();

  await page.getByRole('button', { name: '复制方案链接' }).click();
  await expect(page.getByRole('status')).toContainText('链接已复制');
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toContain('/production?');
  await page.goto(link);
  await expect(page.getByRole('textbox', { name: '需求 2 建筑数量', exact: true })).toHaveValue('2');
  await expect(page.getByTestId('production-total')).toHaveText(before!);

  // Negative error, 0 paused, delete all to empty state & bad-link reset
  await page.getByRole('textbox', { name: '需求 2 建筑数量', exact: true }).fill('-1');
  await expect(page.getByRole('alert')).toContainText('建筑数量须为');
  await expect(page.getByTestId('production-total')).toHaveCount(0);
  await page.getByRole('textbox', { name: '需求 2 建筑数量', exact: true }).fill('0');
  await expect(page.getByTestId('production-row').nth(1)).toContainText('已暂停');
  await page.getByRole('button', { name: '删除需求 2', exact: true }).click();
  await page.getByRole('button', { name: '删除需求 1', exact: true }).click();
  await expect(page.getByTestId('production-empty')).toBeVisible();

  await openRoute(page, '/production?civ=not-real&age=NaN&rows=83:109:1', '[role="alert"]');
  await expect(page.getByRole('button', { name: '复制方案链接' })).toBeDisabled();
  await page.getByRole('button', { name: '重置方案' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('step diff, one-step undo, zero pause & multi-supply diff reconciliation', async ({ page }) => {
  await openRoute(page, '/production?civ=Burgundians&age=3&walk=3&farm=1&techs=&rows=38:101:2,83:109:1', '[data-testid="production-total"]', {
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.getByTestId('production-total')).toHaveText('合计 30 人');
  await expect(page.getByTestId('production-step-diff')).toHaveCount(0);

  const inc1 = page.getByRole('button', { name: '需求 1 建筑数加 1', exact: true });
  await inc1.click();
  await expect(page.getByTestId('production-total')).toHaveText('合计 44 人');
  await expect(page.getByTestId('production-step-diff')).toContainText('（+14）');

  await page.getByTestId('production-undo-btn').click();
  await expect(page.getByTestId('production-total')).toHaveText('合计 30 人');
  await expect(page.locator('#production-count-0')).toHaveValue('2');
  await expect(page.getByTestId('production-step-diff')).toHaveCount(0);

  // Direct fill 0 pauses row and can undo back to 30
  const count0 = page.locator('#production-count-0');
  await count0.fill('0');
  await count0.press('Enter');
  await expect(page.getByTestId('production-total')).toHaveText('合计 5 人');
  await expect(page.getByTestId('production-row').first()).toContainText('已暂停');
  await page.getByTestId('production-undo-btn').click();
  await expect(page.getByTestId('production-total')).toHaveText('合计 30 人');

  // With 4 relics active: 21 -> 34 (+13) including net food/gold gap diff
  await openRoute(
    page,
    '/production?civ=Burgundians&age=3&walk=3&farm=1&techs=&rows=38:101:2,83:109:1&sup=1&relics=4',
    '[data-testid="production-total"]',
  );
  await expect(page.getByTestId('production-total')).toHaveText('合计 21 人');
  await page.getByRole('button', { name: '需求 1 建筑数加 1', exact: true }).click();
  await expect(page.getByTestId('production-total')).toHaveText('合计 34 人');
  await expect(page.getByTestId('production-diff-net-Gold')).toContainText('330');
});

test('age unlocks, free eco techs, Flemish Militia & multi-supply lazy relic loading', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openRoute(page, '/production', '[data-testid="production-page"]', { viewport: { width: 1280, height: 900 } });

  // Bohemians Castle Hand Cannoneer needs Chemistry; Vikings auto-locks free Wheelbarrow
  await pickProdCiv(page, 'Bohemians');
  await page.getByRole('checkbox', { name: '化学', exact: true }).check();
  await pickProdUnit(page, 0, '火枪手', '5');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await pickAge(page, '#production-age', '2');
  await expect(page.getByRole('alert')).toContainText('不可用');
  await page.getByRole('button', { name: '重置方案' }).click();
  await pickProdCiv(page, 'Vikings');
  await expect(page.getByRole('checkbox', { name: '独轮推车', exact: true })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: '独轮推车', exact: true })).toBeDisabled();

  // Flemish Militia Feudal 16s / Castle 14s
  await openRoute(page, '/production?civ=Burgundians&age=2&walk=3&farm=1&rows=1699%3A12%3A2', '[data-testid="production-row"]');
  await expect(page.getByTestId('production-row').first()).toContainText('16 秒 / 个');
  await openRoute(page, '/production?civ=Burgundians&age=3&walk=3&farm=1&rows=1699%3A12%3A2', '[data-testid="production-row"]');
  await expect(page.getByTestId('production-row').first()).toContainText('14 秒 / 个');

  // Multi-supply: lazy loads relicIncome only on toggle, atheism & fishing ships + gillnets
  const relicChunks: string[] = [];
  page.on('request', (req) => {
    if (RELIC_CHUNK_RE.test(req.url())) relicChunks.push(req.url());
  });
  await openRoute(page, '/production?civ=Burgundians&age=3&walk=3&farm=1&techs=&rows=38%3A101%3A2%2C83%3A109%3A1', '[data-testid="production-total"]');
  await expect(page.getByTestId('production-total')).toHaveText('合计 30 人');
  expect(relicChunks).toEqual([]);

  await page.locator('#production-supply-toggle').click();
  await expect.poll(() => relicChunks.length).toBe(1);
  await page.getByRole('textbox', { name: '圣物数量', exact: true }).fill('4');
  await expect(page.getByTestId('production-total')).toHaveText('合计 21 人');
  await expect(page.getByTestId('supply-saved')).toContainText('净省 9 人口');

  await page.getByRole('combobox', { name: '敌方匈奴无神论', exact: true }).selectOption('one');
  await expect(page.getByTestId('production-total')).toHaveText('合计 26 人');
  await page.getByRole('combobox', { name: '敌方匈奴无神论', exact: true }).selectOption('none');

  await page.getByRole('textbox', { name: '捕鱼船数量', exact: true }).fill('8');
  await page.getByRole('checkbox', { name: /刺网/ }).check();
  await expect(page.getByRole('checkbox', { name: /钓线/ })).toBeChecked();
  await expect(page.getByTestId('production-total')).toHaveText('合计 14 人');

  await page.getByRole('button', { name: '恢复基础基线', exact: true }).click();
  await expect(page.getByTestId('production-total')).toHaveText('合计 30 人');

  // Responsive & WCAG AA check
  await expectResponsiveClean(page, { scope: 'main .pane', widths: [360, 390, 1280], themes: ['light', 'dark'], label: 'production' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectAxeClean(page, { include: 'main .pane', tags: PROD_AXE_TAGS, label: 'production axe' });
  await expectNoHorizontalOverflow(page);
});

test('G9 native checkbox sizes and disabled cursor feedback in production modes', async ({ page }) => {
  await openRoute(page, '/production?civ=Franks&age=3', '[data-testid="production-page"]', { viewport: { width: 1280, height: 900 } });
  const freeLabel = page.locator('.production-checkbox', { hasText: '马轭' }).first();
  await expect(freeLabel.locator('input')).toBeDisabled();
  await expect(freeLabel.locator('input')).toBeChecked();
  expect(await freeLabel.evaluate((el) => getComputedStyle(el).cursor)).toBe('not-allowed');

  await openRoute(page, '/production?mode=train-total&civ=Franks&age=3', '.train-total-tech', { viewport: { width: 1280, height: 900 } });
  const chemLabel = page.locator('label.train-total-tech', { hasText: '化学' });
  await expect(chemLabel.locator('input')).toBeDisabled();
  const chemInfo = await chemLabel.evaluate((el) => {
    const inp = el.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    const lr = el.getBoundingClientRect(), ir = inp.getBoundingClientRect();
    return { lh: lr.height, iw: ir.width, ih: ir.height, cursor: getComputedStyle(el).cursor };
  });
  expect(chemInfo.lh).toBeGreaterThanOrEqual(44);
  expect(chemInfo.iw).toBeCloseTo(20, 0);
  expect(chemInfo.ih).toBeCloseTo(20, 0);
  expect(chemInfo.cursor).toBe('not-allowed');
  await pickAge(page, '#train-total-age', '4');
  await expect(chemLabel.locator('input')).toBeEnabled();
  await chemLabel.locator('input').check();
  await expect(chemLabel.locator('input')).toBeChecked();
});
