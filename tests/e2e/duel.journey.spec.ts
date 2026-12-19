/**
 * Duel core journey: 4-mode switching, A/B swap, cost discounts, upgrade comparison,
 * result breakdown & hit timeline, invalid drafts, stepper geometry, cap compare & mobile layout.
 */
import { AXE_WCAG21, buildMixedDuelHash, clickReplayMarker, measureStepperTrio, openDetails } from './helpers/duel';
import {
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectResponsiveClean,
  expectUnobscured44Targets,
  hashParams,
  openRoute,
  test,
} from './helpers/journey';

const AB = 'a=359.Byzantines.4.f.&b=569.Franks.4.f.';

test('core modes, A/B swap, unavailable unit & broken deep-link recovery', async ({ page }) => {
  await openRoute(page, '/duel?a=569.Franks.4.f.&b=359.Japanese.4.f.&m=1', '#duel-res', {
    viewport: { width: 1280, height: 900 },
  });
  const mode = page.getByRole('radiogroup', { name: '模式', exact: true });
  await expect(mode.getByRole('radio')).toHaveCount(4);

  const beforeUrl = page.url();
  const swap = page.getByRole('button', { name: '互换 A、B 双方', exact: true });
  await swap.click();
  expect(hashParams(page).get('a')).toBe('359.Japanese.4.f');
  expect(hashParams(page).get('b')).toBe('569.Franks.4.f');
  await swap.click();
  expect(page.url()).toBe(beforeUrl);

  await openRoute(page, '/duel?a=38.Franks.3.f&b=329.Berbers.3.f&m=r&bud=3000', '#duel-res');
  await swap.click();
  expect(hashParams(page).get('bud')).toBe('3000');
  expect(hashParams(page).get('a')).toBe('329.Berbers.3.f');

  await openRoute(page, '/duel?a=569.Aztecs.4.f.&b=359.Japanese.4.f.&m=1', '#duel-a');
  const mixRadio = mode.getByRole('radio', { name: '混编', exact: true });
  await expect(mixRadio).toBeDisabled();
  await expect(page.locator('#duel-mix-unavail-hint')).toHaveText('请先修正不可用单位，再进入混编。');
  await expect(page.locator('#duel-res')).toHaveCount(0);

  await openRoute(page, '/duel?a=999999.NoSuchCiv.9.x.&b=38.Franks.3.f.&m=1', '#duel-res');
  await expect(page.locator('[role="status"]').first()).toBeVisible();
});

test('equal resource & gather time: civ discounts, half-price, popover, trade ratio & upgrade diff', async ({ page }) => {
  await openRoute(page, `/duel?m=r&bud=3000&${AB}`, '[data-t="pk-cost-a"]', { viewport: { width: 1280, height: 900 } });
  const costA = page.locator('[data-t="pk-cost-a"]');
  const costB = page.locator('[data-t="pk-cost-b"]');
  await expect(costA.locator('[data-t="pk-count"] b')).toHaveText('66');
  await expect(costA.locator('[data-t="pk-applied"]')).toContainText('已计入：拜占庭');
  await expect(costB.locator('[data-t="pk-count"] b')).toHaveText('22');

  await openRoute(page, '/duel?m=r&bud=3000&a=24.Koreans.3.c.&b=569.Franks.4.f.', '[data-t="pk-cost-a"]');
  await expect(page.locator('[data-t="duel-compare-a"] [data-t="pk-price"]')).toContainText('12.5');

  await openRoute(page, '/duel?m=r&bud=3000&a=441.Magyars.4.f.&b=359.Japanese.4.f.', '[data-t="pk-cost-a"]');
  await costA.locator('[data-t="pk-src-btn"]').click();
  await expect(costA.locator('[data-t="pk-pop"]')).toBeVisible();
  await expect(costA.locator('[data-t="pk-nocost"]')).toContainText('近战攻击升级免费');
  await page.keyboard.press('Escape');
  await expect(costA.locator('[data-t="pk-pop"]')).toHaveCount(0);

  await openRoute(page, '/duel?a=569.Franks.4.c.&b=359.Bulgarians.4.c.&m=n&na=17&nb=27', '[data-t="pk-trade"]');
  const replay = page.locator('[data-t="battle-replay"]');
  await replay.locator('[data-t="replay-marker-end"]').click();
  const lostA = Number((await replay.locator('[data-t="replay-live-lost-a"]').textContent())?.trim());
  const lostB = Number((await replay.locator('[data-t="replay-live-lost-b"]').textContent())?.trim());
  expect(lostA).toBeGreaterThan(0);
  expect(lostB).toBeGreaterThan(0);
  await expect(page.locator('[data-t="pk-trade-value"]')).toHaveText(`1 : ${(lostB / lostA).toFixed(2)}`);

  await openRoute(page, '/duel?a=38.Franks.3.f.&b=329.Berbers.3.f.&m=t&vil=10&min=10', '#duel-res');
  await expect(page.locator('#duel')).toContainText('不含播种');

  await openRoute(page, '/duel?a=38.Byzantines.3.&b=38.Byzantines.3.&m=1', '[data-t="upgrade-comparison"]');
  const comp = await openDetails(page, '[data-t="upgrade-comparison"]');
  await comp.getByRole('button', { name: '保存为升级前', exact: true }).click();
  const techDetails = await openDetails(page, '#duel-a details.duel-tech');
  await techDetails
    .locator('label.simt')
    .filter({ has: page.getByRole('link', { name: '锻造', exact: true }) })
    .locator('input[type="checkbox"]')
    .check();
  await expect(comp.locator('[data-t="upgrade-added"]')).toContainText('锻造');
  await expect(comp.locator('[data-metric="ab-hits"] td').nth(1).locator('[data-t="upgrade-value"]')).toHaveText(/^12($|[^\d.])/);
  await comp.getByRole('button', { name: '清除比较' }).click();
  await expect(comp.locator('[data-metric]')).toHaveCount(0);
});

test('result header, damage analysis, hit timeline keyboard jump & monk static fallback', async ({ page }) => {
  await openRoute(page, '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=1', '[data-t="battle-replay"]', {
    viewport: { width: 1280, height: 900 },
  });
  const head = page.locator('[data-t="duel-outcome-head"]');
  await expect(head).toContainText('A · 游侠 获胜');
  await expect(head).toContainText('2D 逐单位仿真');
  await expect(page.locator('[data-t="replay-live-hp-a"]')).toHaveText('192');
  await expect(page.locator('[data-t="replay-live-hp-b"]')).toHaveText('60');

  const slider = page.getByRole('slider', { name: '回放时间进度' });
  await slider.focus();
  await slider.press('End');
  await expect(page.locator('[data-t="replay-live-hp-a"]')).toHaveText('81');
  await expect(page.locator('[data-t="replay-live-hp-b"]')).toHaveText('0');

  const damage = page.locator('[data-t="duel-damage-analysis"]');
  await damage.getByText('查看逐击伤害与加成来源', { exact: true }).click();
  await expect(damage).toContainText('+32');
  await expect(page.locator('[data-t="duel-hit-timeline"] button')).toHaveCount(7);
  await page.locator('[data-t="duel-hit-point-ab-a-0"]').click();
  await expect(page.locator('[data-t="replay-live-hp-a"]')).toHaveText('155');
  await expect(page.locator('[data-t="replay-live-hp-b"]')).toHaveText('45');

  // Tech details & upgrade chevron keyboard toggle
  const techA = page.locator('#duel-a .duel-tech');
  await techA.locator('> summary').focus();
  await page.keyboard.press('Enter');
  expect(await techA.evaluate((el) => (el as HTMLDetailsElement).open)).toBe(true);

  // Monk static fallback (no regular attack)
  await openRoute(page, '/duel?a=125.Franks.4.f&b=359.Japanese.4.f&m=1', '#duel-res');
  await expect(page.locator('[data-t="duel-engine-pill"]').first()).toContainText('静态对照');
  await expect(page.locator('[data-t="pk-no-attack"]')).toContainText('A 方僧侣没有普通攻击');
  await expect(page.locator('[data-t="replay-stage-canvas"]')).toHaveCount(0);
});

test('N vs M manual validation, kiting retreat cap & min-range blind zone', async ({ page }) => {
  await openRoute(page, '/duel?a=569.Franks.4.f.&b=359.Japanese.4.f.&m=n&na=10&nb=10', '#duel-res', {
    viewport: { width: 1280, height: 900 },
  });
  const na = page.locator('#duel-na');
  const nb = page.locator('#duel-nb');
  for (const bad of ['0', '201', '1.5', 'abc']) {
    await na.fill(bad);
    await na.blur();
    await expect(na).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#duel-na-error')).toHaveText('A 数量须为 1–200 的整数。');
    await expect(page.locator('#duel-res')).toHaveCount(0);
  }
  await na.fill('0');
  await nb.fill('15');
  await page.getByRole('button', { name: '互换 A、B 双方', exact: true }).click();
  await expect(na).toHaveValue('15');
  await expect(nb).toHaveValue('0');
  await nb.fill('10');
  await expect(page.locator('#duel-res')).toBeVisible();

  // Min-range blind zone (Chinese Light Cav vs Teutons Bombard Cannon)
  await openRoute(page, '/duel?a=546.Chinese.4.f.&b=36.Teutons.4.f.&m=1', '[data-t="battle-replay"]');
  const replay = page.locator('[data-t="battle-replay"]');
  await clickReplayMarker(replay, 'min-range-enter');
  await expect(replay.locator('[data-t="replay-phase"]')).toContainText('盲区停火');
  await expect(replay.locator('.br-stage-wrap')).toHaveAttribute('data-blind-zone', 'b');

  // Ranged kiting toggle, 40-tile cap & disengagement
  await openRoute(page, '/duel?a=474.Magyars.4.f.&b=359.Franks.4.f.&m=r&bud=1000', '[data-t="duel-kite-block-a"]');
  await page.locator('[data-t="duel-kite-toggle-a"] [role="radio"]').nth(1).click();
  await expect(page).toHaveURL(/ka=1/);
  await expect(page.locator('[data-t="duel-kite-card"]')).toContainText('A · 边走边射（未触底）');

  await openRoute(page, '/duel?a=474.Magyars.4.f.&b=554.Teutons.4.f.&m=n&na=15&nb=30&ka=1', '[data-t="kite-status-pill"]');
  await expect(page.locator('[data-t="kite-status-pill"]')).toContainText('已触及 40 格退距上限');

  await openRoute(page, '/duel?a=474.Magyars.4.f.&b=492.Britons.4.f.&m=n&na=30&nb=42&ka=1&kb=1', '[data-t="duel-disengaged-notice"]');
  await expect(page.locator('#duel-res .duel-win')).toContainText('未分 · 脱离接战');
});

test('over-120 cap compare, step-down into 2D & budget cap boundary', async ({ page }) => {
  await openRoute(page, '/duel?a=569.Franks.4.c&b=359.Japanese.4.c&m=n&na=85&nb=121&el=b&tf=c', '[data-t="cap-compare"]', {
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.locator('[data-t="replay-fallback"]')).toContainText('B 方 121 人，超过每侧 120 个实体的上限');
  await expect(page.locator('[data-t="replay-fallback-env"]')).toContainText('B 占高地 · 窄口隘口');
  await expect(page.locator('[data-t="cap-data"]')).toContainText('85 vs 120');
  await expect(page.locator('[data-t="cap-data"]')).toContainText('85 vs 121');
  await expectUnobscured44Targets(page.locator('[data-t="cap-run"],[data-t="replay-fallback-edit"]'), 'cap fallback actions');

  await page.locator('[data-t="cap-run"]').click();
  await expect(page.locator('[data-t="replay-stage-canvas"]')).toBeVisible({ timeout: 20_000 });
  expect(hashParams(page).get('nb')).toBe('120');
  expect(hashParams(page).get('el')).toBe('b');
  await expect(page.locator('[data-t="cap-compare"]')).toHaveCount(0);

  await openRoute(page, '/duel?a=569.Franks.4.c&b=359.Japanese.4.c&m=r&bud=7300', '[data-t="cap-compare"]');
  await expect(page.locator('[data-t="cap-data"]')).toContainText('53 vs 120');
});

test('stepper geometry, mobile layout hygiene & Axe WCAG AA', async ({ page }) => {
  await openRoute(page, '/duel?m=n&na=7&nb=10', '#duel-na', { viewport: { width: 390, height: 844 } });
  for (const id of ['duel-na', 'duel-nb'] as const) {
    const trio = await measureStepperTrio(page, id);
    expect(trio.input.x + trio.input.width).toBeLessThanOrEqual(trio.plus.x + 0.5);
    expect(trio.minus.width).toBeGreaterThanOrEqual(44);
    expect(trio.plus.width).toBeGreaterThanOrEqual(44);
  }
  const before = await page.locator('#duel-na').inputValue();
  const trioNa = await measureStepperTrio(page, 'duel-na');
  await page.mouse.click(trioNa.plus.x + trioNa.plus.width - 4, trioNa.plus.y + trioNa.plus.height / 2);
  expect(await page.locator('#duel-na').inputValue()).toBe(String(Number(before) + 1));

  // Mixed stepper no right clipping at 375px
  const mixUrl = buildMixedDuelHash(
    { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }, { uid: '531', qty: '10' }] },
    { civ: 'Japanese', age: '4', techs: [], rows: [{ uid: '359', qty: '10' }] },
  );
  await openRoute(page, mixUrl, '#mix-a-qty-0', { viewport: { width: 375, height: 844 } });
  const mixTrio = await measureStepperTrio(page, 'mix-a-qty-0');
  expect(mixTrio.stepper.scrollWidth).toBeLessThanOrEqual(mixTrio.stepper.clientWidth + 0.5);

  // Responsive & Axe across desktop + mobile, light + dark
  await openRoute(page, '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=n&na=10&nb=10', '#duel-res', {
    viewport: { width: 1280, height: 900 },
  });
  await expectResponsiveClean(page, { scope: '#duel', widths: [360, 390, 1280], themes: ['light', 'dark'], label: 'duel-core' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectAxeClean(page, { include: '#duel', tags: AXE_WCAG21, label: 'duel-core axe' });
  await expectNoHorizontalOverflow(page);
});
