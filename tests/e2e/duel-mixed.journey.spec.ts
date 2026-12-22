/**
 * Mixed duel journey: row CRUD & reorder, validation, legacy rule upgrades,
 * defensive buildings & garrison collapse, tech hints, pending-B from formations & production transfer.
 */
import { MIXED_RULE } from '../../src/domain/mixedFight';
import { AXE_WCAG21, buildMixedDuelHash, CURRENT_MIXED_DATA } from './helpers/duel';
import {
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectResponsiveClean,
  hashParams,
  openRoute,
  pickCiv,
  test,
  withWatchedTab,
} from './helpers/journey';

test('mixed army row CRUD, reorder, stale invalidation, share tab, swap & exit confirmation', async ({ page, context }) => {
  await openRoute(page, '/duel?m=n&a=359.Japanese.4..&b=567.Japanese.4..&na=20&nb=10', '#duel-res', {
    viewport: { width: 1280, height: 900 },
  });
  await page.getByRole('radio', { name: '混编', exact: true }).click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible();

  await page.locator('#mix-a-add').click();
  await page.locator('#mix-a-unit-1').click();
  const picker = page.getByRole('dialog', { name: 'A 方第 2 行单位', exact: true });
  await picker.getByRole('combobox').fill('Champion');
  await picker.locator('[data-unit="567"]').click();
  await page.locator('#mix-a-qty-1').fill('15');
  await expect(page.getByTestId('mix-a-row-0')).toContainText('57.1%');

  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible();

  // Edit invalidates result; sharing URL reproduces & calculates in fresh tab
  await page.locator('#mix-a-qty-1').fill('14');
  await expect(page.getByTestId('mixed-result')).toHaveCount(0);
  await expect(page.getByText('配置已变化，请重新计算。', { exact: true })).toBeVisible();
  await withWatchedTab(context, async (tab) => {
    await tab.goto(page.url());
    await expect(tab.locator('#mix-a-qty-1')).toHaveValue('14');
    await expect(tab.getByTestId('mixed-result')).toBeVisible();
  });

  // Reorder row 2 up + swap A/B twice
  await page.getByRole('button', { name: 'A 方第 2 行上移', exact: true }).click();
  expect(JSON.parse(hashParams(page).get('ma')!).rows[0].uid).toBe('567');
  const beforeSwap = page.url();
  await page.getByRole('button', { name: '互换 A、B 双方', exact: true }).click();
  expect(JSON.parse(hashParams(page).get('mb')!).rows).toHaveLength(2);
  await page.getByRole('button', { name: '互换 A、B 双方', exact: true }).click();
  expect(page.url()).toBe(beforeSwap);

  // Exit confirmation dialog
  await page.getByRole('radio', { name: 'N vs M', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: '切回单兵种？' });
  await confirm.getByRole('button', { name: '取消，继续混编' }).click();
  await expect(confirm).toHaveCount(0);
  await page.getByRole('radio', { name: 'N vs M', exact: true }).click();
  await confirm.getByRole('button', { name: '确认，仅保留各第一行' }).click();
  await expect(page.getByTestId('mixed-duel')).toHaveCount(0);
  expect(hashParams(page).get('a')?.split('.')[0]).toBe('567');
});

test('mixed validation, 3-row cap, legacy rule upgrades & fail-closed bad URLs', async ({ page }) => {
  await openRoute(page, '/duel?m=mix', '[data-testid="mixed-duel"]', { viewport: { width: 1280, height: 900 } });
  for (const bad of ['', '1.5', '-2', '201']) {
    await page.locator('#mix-a-qty-0').fill(bad);
    await expect(page.getByRole('button', { name: '计算混编结果', exact: true })).toBeDisabled();
    await expect(page.locator('#mix-a-qty-0')).toHaveAttribute('aria-invalid', 'true');
  }

  // Legacy frontline-v2 upgrade flow
  const ma = JSON.stringify({
    civ: 'Franks',
    age: '3',
    techs: [],
    rows: [
      { uid: '38', qty: '6' },
      { uid: '448', qty: '4' },
    ],
  });
  const mb = JSON.stringify({ civ: 'Franks', age: '3', techs: ['39', '67', '68', '81', '82'], rows: [{ uid: '38', qty: '6' }] });
  const qV2 = new URLSearchParams({ m: 'mix', rule: 'frontline-v2', data: 'DE-OLD', ma, mb });
  await openRoute(page, `/duel?${qV2}`, '#mix-upgrade-title');
  await expect(page.locator('#mix-upgrade-title')).toHaveText('旧混编链接可升级至新平地规则');
  await page.getByRole('button', { name: '按新规则载入并计算', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible();
  expect(hashParams(page).get('rule')).toBe(MIXED_RULE);

  // Unknown rule fails closed without falling back to default duel
  const qBad = new URLSearchParams({ m: 'mix', rule: 'unknown-v9', data: CURRENT_MIXED_DATA, ma, mb });
  await openRoute(page, `/duel?${qBad}`, 'h1');
  await expect(page.getByRole('heading', { name: '混编链接失效，未回退为默认对决' })).toBeVisible();
  await expect(page.locator('.mix-error')).toContainText('规则版本不受支持：unknown-v9');
});

test('defensive buildings, garrison collapse event, range toggle, ledger & production transfer', async ({ page }) => {
  // Pure building defense: Sicilian Donjon + Murder Holes deadzone jump
  const pureWaveUrl = buildMixedDuelHash(
    {
      civ: 'Sicilians',
      age: '4',
      techs: [],
      rows: [],
      buildings: [{ bid: '1665', pos: 'front', garrison: [{ uid: '1659', qty: '10', entry: 'enter' }] }],
    },
    { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '20' }] },
  );
  await openRoute(page, pureWaveUrl, '[data-testid="mixed-result"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="mix-training-pure-bldg"]')).toContainText('纯建筑守波不适用野战训练总价');
  await expect(page.locator('[data-t="mix-a-bldg-deadzone-0"]')).toContainText('死角 1 格');
  await page.locator('.mix-side.side-a').getByRole('button', { name: '满科技' }).click();
  await expect(page.locator('[data-t="mix-a-bldg-deadzone-0"]')).toHaveCount(0);

  // Watch Tower collapse & garrison ejection + zero-double-count ledger + range ring toggle
  const fightUrl = buildMixedDuelHash(
    { civ: 'Franks', age: '4', techs: ['67', '68', '75'], rows: [{ uid: '569', qty: '15' }] },
    {
      civ: 'Britons',
      age: '4',
      techs: ['199', '200'],
      rows: [{ uid: '359', qty: '4' }],
      buildings: [{ bid: '79', pos: 'front', garrison: [{ uid: '24', qty: '5', entry: 'enter' }] }],
    },
  );
  await openRoute(page, fightUrl, '[data-testid="mixed-result"]');
  const rangeToggle = page.locator('[data-t="replay-range-toggle"]');
  await expect(rangeToggle).toHaveAttribute('aria-pressed', 'true');
  await rangeToggle.click();
  await expect(rangeToggle).toHaveAttribute('aria-pressed', 'false');

  const collapseMarker = page.locator('.br-markers button', { hasText: '瞭望箭塔倒塌 · 驻军弹出（5 人）' });
  await expect(collapseMarker).toHaveCount(1);
  await collapseMarker.click();
  await expect(page.locator('[data-t="replay-live-bldg-b"]')).toContainText('建筑 0/1');
  await expect(page.locator('[data-t="mix-ledger-zero-double-b"]')).toContainText('建筑 + 野战 + 驻军零双算');

  // Transfer side A to production train-total
  await page.getByRole('link', { name: '计算 A 方训练费用', exact: true }).click();
  await expect(page).toHaveURL(/#\/production\?.*mode=train-total/);
  await expect(page.getByTestId('production-transfer')).toContainText('已带入混编 PK 的 A 方');
});

test('mixed tech hints, over-120 fallback & pending-B entry from formations', async ({ page }) => {
  // Over-120 fallback consistency
  const overUrl = buildMixedDuelHash(
    {
      civ: 'Goths',
      age: '4',
      techs: [],
      rows: [
        { uid: '359', qty: '80' },
        { uid: '5', qty: '50' },
      ],
    },
    { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '40' }] },
  );
  await openRoute(page, overUrl, '[data-testid="mixed-result"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="duel-engine-pill"]').first()).toHaveText('快速解析');
  await expect(page.locator('[data-t="replay-fallback"]')).toHaveAttribute('data-fallback-kind', 'over-unit-cap');

  // Formations direct link -> mixed duel with bPending -> pick B civ -> write mb -> add B unit -> calculate
  await openRoute(page, '/formations?civ=Bengalis&age=4&route=bengalis-elephant-elephant-archer', '#fm-duel');
  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible();
  await expect(page.getByTestId('mix-b-pending-banner')).toBeVisible();
  await expect(page.getByTestId('mixed-result')).toHaveCount(0);
  expect(hashParams(page).has('mb')).toBe(false);

  await pickCiv(page, '#mix-b-civ', 'Franks');
  await expect.poll(() => hashParams(page).has('mb')).toBe(true);
  await expect(page.getByTestId('mix-b-pending-banner')).toHaveCount(0);
  await page.locator('#mix-b-add').click();
  await page.locator('#mix-b-unit-0').click();
  const bPicker = page.getByRole('dialog', { name: 'B 方第 1 行单位', exact: true });
  await bPicker.locator('.cp-q').fill('游侠');
  await bPicker.locator('[role="option"][data-unit="569"]').click();
  await page.locator('#mix-b-qty-0').fill('15');
  await page.locator('#mix-b-qty-0').press('Enter');
  await expect(page.locator('.mix-calculate button.pri')).toBeEnabled({ timeout: 10_000 });
  await page.locator('.mix-calculate button.pri').click();
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 30_000 });

  await expectResponsiveClean(page, { scope: '#duel', widths: [360, 1280], themes: ['light', 'dark'], label: 'duel-mixed' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectAxeClean(page, { include: '#duel', tags: AXE_WCAG21, label: 'duel-mixed axe' });
  await expectNoHorizontalOverflow(page);
});

test('G9 mixed duel checkbox renders 20px native box with 44px hit target', async ({ page }) => {
  await openRoute(page, '/duel?m=n&a=359.Japanese.4..&b=567.Japanese.4..&na=20&nb=10', '#duel-res', {
    viewport: { width: 1280, height: 900 },
  });
  await page.getByRole('radio', { name: '混编', exact: true }).click();
  await page.locator('#mix-a-tech-summary').click();
  const lbl = page.locator('#mix-a-techs label.mix-check', { hasText: '锻造' }).first();
  const box = await lbl.evaluate((el) => {
    const inp = el.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    const lr = el.getBoundingClientRect(), ir = inp.getBoundingClientRect();
    return { lw: lr.width, lh: lr.height, iw: ir.width, ih: ir.height };
  });
  expect(box.lw).toBeGreaterThanOrEqual(44);
  expect(box.lh).toBeGreaterThanOrEqual(44);
  expect(box.iw).toBeCloseTo(20, 0);
  expect(box.ih).toBeCloseTo(20, 0);
  const inp = lbl.locator('input[type="checkbox"]');
  const was = await inp.isChecked();
  await lbl.click();
  expect(await inp.isChecked()).toBe(!was);
  await lbl.click();
  expect(await inp.isChecked()).toBe(was);
});
