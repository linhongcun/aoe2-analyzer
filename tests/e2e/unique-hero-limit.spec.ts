/**
 * Issue #2812：三国唯一英雄（曹操 1954 / 刘备 1966 / 孙坚 1978）跨工具数量策略统一 E2E。
 */
import { buildMixedDuelHash } from './helpers/duel';
import { expect, hashParams, openRoute, test } from './helpers/journey';

const buildSupplyHash = (units: { unit: number; qty: string }[], rows: { building: number; count: string; confirmed: boolean }[], walk = 0, farm = 0) => {
  const src = new URLSearchParams({
    mode: 'army-cost', acv: '1', acdata: '188329', civ: 'Wei', age: '4',
    acunits: JSON.stringify(units), acdone: '[]', actargets: '[]',
  }).toString();
  const plan = JSON.stringify({ stance: 'current', planned: [], walk, farm, rows });
  return `/production?${new URLSearchParams({ mode: 'army-supply', asv: '1', asSource: src, asPlan: plan }).toString()}`;
};

test('Area A：英雄详情右栏与单位列表速览均切换为单次训练', async ({ page }) => {
  await openRoute(page, '/unit/1954', '[data-t="unit-sustained-single"]');
  const card = page.locator('[data-t="unit-sustained-single"]');
  await expect(card).toContainText('单次训练');
  await expect(card).toContainText('同场限 1 名，阵亡后可再训练。');
  await expect(page.locator('#unit-aside-train-total')).toContainText('训练总价（1 名）');
  await expect(page.locator('a', { hasText: '持续生产计算' })).toHaveCount(0);

  await openRoute(page, '/units', '#ugrid .unit-row');
  const heroRow = page.locator('#ugrid .unit-row', { hasText: '曹操' }).first();
  if (await heroRow.count()) {
    await heroRow.locator('button').first().click();
    const preview = page.locator('#unit-preview, [data-t="unit-preview-panel"], .uprev-tools').first();
    if (await preview.count()) await expect(preview).toContainText('单次训练');
  }
});

test('Area B：持续生产旧链/B12、训练总价超限/重复、全英雄免补给与 P1-1 索引解耦', async ({ page }) => {
  await openRoute(page, '/production?civ=Wei&age=4&rows=1954:82:1', '[data-testid="production-hero-row-notice"]');
  await expect(page.locator('[data-testid="production-hero-row-notice"]')).toContainText('同场限 1 名，无法持续生产。');
  await expect(page.locator('[data-testid="production-hero-row-notice"] a').first()).toContainText('查看训练总价');
  await expect(page.locator('[role="alert"]')).toHaveCount(1);

  await openRoute(page, '/production?rows=1954:82:3', '[data-testid="production-hero-row-notice"]');
  await expect(page.locator('[data-testid="production-hero-row-notice"] a').first()).toContainText('按魏·帝王查看训练总价');

  await openRoute(page, '/production?mode=train-total&civ=Wei&age=4&units=1954:5', '[data-testid="train-total-hero-alert"]');
  await expect(page.locator('[data-testid="train-total-hero-alert"]')).toContainText('请修正第 1 行数量。');
  await expect(page.locator('[data-testid="train-total-duel-handoff"]')).toHaveCount(0);

  await openRoute(page, '/production?mode=train-total&civ=Wei&age=4&units=1954:1,1954:1', '[data-testid="train-total-hero-alert"]');
  await expect(page.locator('[data-testid="train-total-hero-alert"]')).toContainText('请移除重复的英雄行。');

  await openRoute(page, '/production?mode=train-total&civ=Wei&age=4&units=1954:1', '[data-testid="train-total-result"]');
  const prodTab = page.locator('nav[aria-label="生产模式"] .prod-mode-item.is-disabled').filter({ hasText: '持续生产' }).first();
  await expect(prodTab).toContainText('英雄不持续生产');

  await openRoute(page, buildSupplyHash([{ unit: 1954, qty: '1' }], [{ building: 82, count: '1', confirmed: true }]), '[data-testid="army-supply-hero-only"]');
  await expect(page.locator('[data-testid="army-supply-hero-only"]')).toContainText('当前阵容无需持续补给。');

  await openRoute(
    page,
    buildSupplyHash(
      [{ unit: 1954, qty: '1' }, { unit: 1949, qty: '5' }, { unit: 83, qty: '5' }],
      [{ building: 82, count: '1', confirmed: true }, { building: 82, count: '1', confirmed: true }, { building: 109, count: '1', confirmed: true }],
    ),
    '[data-testid="army-supply-hero-row"]',
  );
  await expect(page.locator('[data-testid="army-supply-hero-row"]')).toContainText('唯一英雄');
  await expect(page.locator('[data-testid="production-total"]')).toContainText('23');
  const count1 = page.locator('#army-supply-count-1');
  await count1.fill('2');
  await count1.blur();
  await expect(page.locator('[data-testid="production-total"]')).toContainText('41');
  await expect(page.locator('[data-testid="production-step-diff"]')).toContainText('第 2 行');
  await expect(page.locator('[data-testid="production-step-diff"]')).toContainText('虎豹骑');
  await page.getByRole('button', { name: '撤销上一步' }).click();
  await expect(page.locator('[data-testid="production-total"]')).toContainText('23');
  await expect(count1).toBeFocused();
});

test('Area C (P2-2 / P1-2)：双堡展开聚焦、合法单堡空草稿/0 重绘后禁算禁复制与 Esc 恢复', async ({ page }) => {
  await openRoute(page, buildMixedDuelHash({ civ: 'Wei', age: '4', techs: [], rows: [], buildings: [{ bid: '82', pos: 'front', garrison: [{ uid: '1954', qty: '1' }] }, { bid: '82', pos: 'rear', garrison: [{ uid: '1954', qty: '1' }] }] }, { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }] }), '[data-testid="mixed-duel"]');
  await page.locator('[role="alert"] button', { hasText: '修正 A 方曹操数量' }).click();
  const qtyInput = page.locator('#mix-a-bldg-0-gar-0-qty');
  await expect(qtyInput).toBeFocused();
  const beforeHash = page.url();
  await qtyInput.fill('');
  expect(page.url()).toBe(beforeHash);
  await expect(page.locator('#mix-compute, button:has-text("计算")').first()).toBeDisabled();
  await qtyInput.press('Escape');
  await expect(qtyInput).toHaveValue('1');

  await openRoute(page, buildMixedDuelHash({ civ: 'Wei', age: '4', techs: [], rows: [], buildings: [{ bid: '82', pos: 'front', garrison: [{ uid: '1954', qty: '1' }] }] }, { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '20' }] }), '[data-t="battle-replay"]');
  const savedHash = page.url();
  if ((await page.locator('#mix-compare-edit-a').getAttribute('aria-expanded')) === 'false') await page.locator('#mix-compare-edit-a').click();
  const sBtn = page.locator('[data-t="mix-a-bldg-slot-0"] .mix-bldg-summary-btn');
  if ((await sBtn.getAttribute('aria-expanded')) === 'false') await sBtn.click();
  const sQty = page.locator('#mix-a-bldg-0-gar-0-qty');
  for (const val of ['', '0']) {
    await sQty.fill(val);
    await page.waitForTimeout(120);
    expect(page.url()).toBe(savedHash);
    await expect(page.locator('[data-t="battle-replay"]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /计算/ }).first()).toBeDisabled();
    await expect(page.getByRole('button', { name: /复制当前配置链接/ }).first()).toBeDisabled();
  }
  await sQty.press('Escape');
  await expect(sQty).toHaveValue('1');
  await expect(page.getByRole('button', { name: /计算/ }).first()).toBeEnabled();

  await openRoute(page, buildMixedDuelHash({ civ: 'Shu', age: '4', techs: [], rows: [{ uid: '548', qty: '2', garrison: { uid: '1966', qty: '1' } }] }, { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }] }), '[data-testid="mixed-duel"]');
  await expect(page.locator('[role="alert"]')).toContainText('修正 A 方刘备数量');
});

test('Area D (AC3 / P1-2 / P1-3)：冷开缺省保护、超限恢复与 390px 触屏吸底栏避让', async ({ page }) => {
  await openRoute(page, '/duel?a=1954.Wei.4.f&b=569.Franks.4.f&m=n&nb=12', '#duel-res');
  await expect.poll(() => [hashParams(page).get('na'), hashParams(page).get('nb')]).toEqual(['1', '12']);

  await openRoute(page, '/duel?a=1954.Wei.4.f&b=569.Franks.4.f&m=n&na=5&nb=12', '#duel-hero-n-alert');
  await expect(page.locator('#duel-hero-n-alert')).toContainText('A 方曹操同场限 1 名。');
  await page.locator('[data-t="duel-hero-fix-n-inline"]').click();
  await expect.poll(() => [hashParams(page).get('na'), hashParams(page).get('nb')]).toEqual(['1', '12']);
  await expect(page.locator('#duel-na')).toBeFocused();

  await openRoute(page, '/duel?a=1954.Wei.4.f&b=569.Franks.4.f&m=r&bud=3000', '[data-t="duel-hero-budget-block"]');
  await expect(page.locator('aside.duel-sticky')).toHaveCount(0);
  await expect(page.locator('[data-t="duel-hero-fix-n"]')).toContainText('切 N vs M（1 vs 22）');
  await page.locator('[data-t="duel-hero-fix-budget"]').click();
  await expect.poll(() => hashParams(page).get('bud')).toBe('1000');

  await openRoute(page, '/duel?a=569.Franks.4.f&b=1954.Wei.4.f&m=w&bud=3000', '[data-t="duel-hero-budget-block"]');
  await page.locator('[data-t="duel-hero-fix-budget"]').click();
  await expect.poll(() => hashParams(page).get('bud')).toBe('1050');

  await openRoute(page, '/duel?a=569.Franks.4.f&b=1954.Wei.4.f&m=w&bud=1000', '#duel-res');
  await expect(page.locator('[data-t="duel-hero-budget-block"]')).toHaveCount(0);

  await openRoute(page, '/duel?a=1954.Wei.4.f&b=569.Franks.4.f&m=t&vil=10&min=10', '[data-t="duel-hero-budget-block"]');
  await page.locator('[data-t="duel-hero-fix-budget"]').click();
  await expect.poll(() => [hashParams(page).get('vil'), hashParams(page).get('min')]).toEqual(['9', '4']);
});

test('P1-3：390px 触屏无焦点滚位吸底栏不遮挡可操作控件', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await openRoute(page, '/duel?a=1954.Wei.4.f&b=569.Franks.4.f&m=r&bud=1000', '#duel-res');
  const h0 = await page.evaluate(() => document.documentElement.scrollHeight);
  await expect(page.locator('.duel-sticky-slot')).toHaveAttribute('data-placement', 'docked');
  for (const y of [48, 124, 300, 500]) {
    await page.evaluate((yy) => window.scrollTo(0, yy), y);
    await page.waitForTimeout(60);
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(h0);
  }
  const chokeBtn = page.getByRole('radio', { name: /窄口/ }).first();
  if (await chokeBtn.count()) {
    const box = await chokeBtn.boundingBox();
    if (box) {
      await page.evaluate((y) => window.scrollTo(0, y), Math.max(0, box.y + box.height / 2 - 805));
      await page.waitForTimeout(100);
      await chokeBtn.tap();
      await expect(chokeBtn).toHaveAttribute('aria-checked', 'true');
    }
  }
  await ctx.close();
});
