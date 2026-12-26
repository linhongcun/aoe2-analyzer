/**
 * issue 2616：单位 PK 首屏胜负露出、编辑折展与 4 断点边界、390/360 长名、
 * 三合一「机制核算与边界」（风险锚标/零机制 0 渲染/4 列差额）、混编 7 预设同源计数、
 * 失效科技纠错、改配置作废重算、4 模式无蔷琵残留与 4 单位详情页保留。
 */
import { AXE_WCAG21, buildMixedDuelHash, ensureDuelSideExpanded, openDetails } from './helpers/duel';
import { expect, expectAxeClean, expectNoHorizontalOverflow, openRoute, test } from './helpers/journey';

test('AC1: 桌面 1280/1440 四模式默认折叠且首屏露出胜负与回放画布', async ({ page }) => {
  const mixUrl = buildMixedDuelHash(
    { civ: 'Franks', age: '4', techs: ['39', '67', '81', '68', '82', '75', '80'], rows: [{ uid: '569', qty: '10' }] },
    { civ: 'Japanese', age: '4', techs: ['602', '215', '67', '74', '68', '76', '75', '77'], rows: [{ uid: '359', qty: '10' }] },
  );
  const cases = [
    { name: '1v1', url: '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=1', maxHeadTop: 560, kind: 'duel' },
    { name: 'n', url: '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=n&na=10&nb=10', maxHeadTop: 680, kind: 'duel' },
    { name: 'r', url: '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=r&bud=3000', maxHeadTop: 680, kind: 'duel' },
    { name: 'mix', url: mixUrl, maxHeadTop: 680, kind: 'mix' },
  ] as const;

  for (const vp of [{ width: 1280, height: 900 }, { width: 1440, height: 900 }]) {
    for (const c of cases) {
      await openRoute(page, c.url, '[data-t="battle-replay"]', { viewport: vp });
      await expect(page.locator(`#${c.kind}-compare-edit-a`)).toHaveAttribute('aria-expanded', 'false');
      await expect(page.locator(`#${c.kind}-compare-edit-b`)).toHaveAttribute('aria-expanded', 'false');
      if (c.kind === 'duel') await expect(page.locator('[data-t="duel-config-share"]')).toHaveCount(0);
      const metrics = await page.evaluate(() => {
        const head = document.querySelector('[data-t="duel-outcome-head"]')!.getBoundingClientRect();
        const canvas = document.querySelector('[data-t="replay-stage-canvas"]')!.getBoundingClientRect();
        return { headTop: head.top, headBottom: head.bottom, canvasTop: canvas.top };
      });
      expect(metrics.headTop, `${c.name}@${vp.width} headTop`).toBeLessThanOrEqual(c.maxHeadTop);
      expect(metrics.headBottom, `${c.name}@${vp.width} headBottom`).toBeLessThanOrEqual(vp.height);
      expect(metrics.canvasTop, `${c.name}@${vp.width} canvasTop visible`).toBeLessThan(vp.height);
      await expectNoHorizontalOverflow(page, `${c.name}@${vp.width}`);
    }
  }
});

test('AC2: 4 断点折展联动/独立切换、强制展开禁收起与 390/360 长名零截断', async ({ page }) => {
  await openRoute(page, '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=1', '[data-t="battle-replay"]', { viewport: { width: 901, height: 900 } });
  await page.locator('#duel-compare-edit-b').click();
  await expect(page.locator('#duel-form-a')).toBeVisible();
  await expect(page.locator('#duel-form-b')).toBeVisible();
  await expect(page.locator('#duel-b-unit')).toBeFocused();
  await page.locator('#duel-compare-edit-b').click();
  await expect(page.locator('#duel-form-a')).toBeHidden();
  await expect(page.locator('#duel-form-b')).toBeHidden();
  await expect(page.locator('#duel-compare-edit-b')).toBeFocused();

  for (const w of [900, 781, 780] as const) {
    await page.setViewportSize({ width: w, height: 900 });
    await page.locator('#duel-compare-edit-b').click();
    await expect(page.locator('#duel-form-b')).toBeVisible();
    await expect(page.locator('#duel-form-a')).toBeHidden();
    await page.locator('#duel-compare-edit-b').click();
    await expect(page.locator('#duel-form-b')).toBeHidden();
  }

  // 不可用单位强制展开且禁收起
  await openRoute(page, '/duel?a=569.Aztecs.4.f&b=359.Japanese.4.f&m=1', '#duel-compare-edit-a', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#duel-compare-edit-a')).toHaveAttribute('aria-disabled', 'true');
  await expect(page.locator('#duel-form-a')).toBeVisible();

  // 390 & 360 长名无省略无横溢
  for (const vp of [{ width: 390, height: 844 }, { width: 360, height: 800 }]) {
    await openRoute(page, '/duel?a=2550.Muisca.4.f&b=554.Teutons.4.f&m=1', '[data-t="duel-compare-a"]', { viewport: vp });
    await expectNoHorizontalOverflow(page, `longname@${vp.width}`);
    await expectAxeClean(page, { include: '#duel', tags: AXE_WCAG21, label: `longname-axe@${vp.width}` });
  }
});

test('AC3: 风险锚标直达唯一机制区、零机制 0 渲染与雷达后置', async ({ page }) => {
  // 零风险零机制场景：0 渲染
  await openRoute(page, '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=1', '[data-t="battle-replay"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="duel-risk-anchor"]')).toHaveCount(0);
  await expect(page.locator('[data-t="duel-mech-box"]')).toHaveCount(0);

  // 混编含冲车未建模 + 流血反伤：页头锚标 + 唯一机制区 + 雷达位于机制区之后
  const riskUrl = buildMixedDuelHash(
    { civ: 'Khitans', age: '4', techs: ['67', '74', '602', '68', '76', '215', '1006', '77'], rows: [{ uid: '1922', qty: '30' }] },
    { civ: 'Lithuanians', age: '4', techs: ['67', '81', '435', '39', '68', '82', '80'], rows: [{ uid: '1236', qty: '22' }, { uid: '422', qty: '1' }] },
  );
  await openRoute(page, riskUrl, '[data-t="duel-mech-box"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="duel-risk-anchor"]')).toHaveText(/含未建模项/);
  await page.locator('[data-t="duel-risk-anchor"]').click();
  await expect(page.locator('#duel-mech-box-title')).toBeFocused();
  await expect(page.locator('[data-t="duel-mech-risk"]')).toContainText('结果可能偏离实战');
  const orderOk = await page.evaluate(() => {
    const replay = document.querySelector('[data-t="battle-replay"]')!;
    const losses = document.querySelector('[data-t="duel-final-losses"]')!;
    const mech = document.querySelector('[data-t="duel-mech-box"]')!;
    const radar = document.querySelector('[data-t="duel-radar"]')!;
    const ctx = document.querySelector('.duel-result-context')!;
    const before = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    return before(replay, losses) && before(losses, mech) && before(mech, radar) && before(radar, ctx);
  });
  expect(orderOk).toBe(true);
  await openDetails(page, '[data-t="duel-ledger-disclosure"]');
  await expect(page.locator('[data-t="duel-ledger-table"]')).toBeVisible();
  await openDetails(page, '[data-t="duel-mech-rules"]');
  await expect(page.locator('[data-t="duel-mech-rules"]')).toContainText('无视护甲');
  await expect(page.locator('#duel')).not.toContainText('结果对应当前配置。');
});

test('AC4 & AC5: 混编预设同源计数、失效纠错、改配置重算与 4 模式无蔷琵残留（4 详情保留）', async ({ page }) => {
  await openRoute(page, '/duel?m=mix', '[data-t="mix-presets-toggle"]', { viewport: { width: 1280, height: 900 } });
  await page.locator('[data-t="mix-presets-toggle"]').click();
  await page.locator('[data-t="mix-preset-load-bleed-reflect"]').click();
  await expect(page.locator('[data-t="battle-replay"]')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-t="mix-compare-a"]')).toContainText('已选 8 项');
  await ensureDuelSideExpanded(page, 'a', 'mix');
  await expect(page.locator('[data-t="mix-a-tech-count"]')).toHaveText('已选 8 项：数值 7 · 机制 1');

  // 改数量 -> 立刻作废旧结果并显示重算条 -> 折起仍可见 -> 重算后自动收起
  await page.locator('#mix-a-qty-0').fill('29');
  await expect(page.getByTestId('mixed-result')).toHaveCount(0);
  await page.locator('#mix-compare-edit-a').click();
  await expect(page.locator('.mix-calculate.is-stale')).toContainText('配置已变更，原战果已失效。');
  await page.getByRole('button', { name: '重新计算并查看结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('#mix-compare-edit-a')).toHaveAttribute('aria-expanded', 'false');

  // 失效 7 项科技：两处读数一致且自动展开
  const invalidUrl = buildMixedDuelHash(
    { civ: 'Franks', age: '4', techs: ['39', '67', '81', '68', '82', '75', '80'], rows: [{ uid: '422', qty: '5' }] },
    { civ: 'Japanese', age: '4', techs: [], rows: [{ uid: '359', qty: '10' }] },
  );
  await openRoute(page, invalidUrl, '[data-t="mix-a-tech-correction"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="mix-compare-a"]')).toContainText('已选 7 项（7 项待清理）');
  await expect(page.locator('[data-t="mix-a-tech-count"]')).toHaveText('已选 7 项 · 0 项生效 · 7 项待清理');
  await expect(page.locator('[data-t="mix-compare-b"]')).toContainText('已选 0 项（无科技）');

  // AC5: 4 模式无蔷琵残留，4 个单位详情页保留
  for (const url of [
    '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=1',
    '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=n&na=10&nb=10',
    '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=r&bud=3000',
    '/duel?m=mix',
  ]) {
    await openRoute(page, url, '#duel', { viewport: { width: 1280, height: 900 } });
    await expect(page.locator('body')).not.toContainText('蔷琵线参考对照');
  }
  for (const id of [2550, 2588, 2552, 2554]) {
    await openRoute(page, `/unit/${id}`, '#unit', { viewport: { width: 1280, height: 900 } });
    await expect(page.locator('#unit')).toContainText('蔷琵线参考对照');
  }
});
