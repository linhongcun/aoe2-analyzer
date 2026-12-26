/**
 * Mixed duel journey: row CRUD & reorder, validation, legacy rule upgrades,
 * defensive buildings & garrison collapse, tech hints, pending-B from formations & production transfer.
 */
import { MIXED_RULE } from '../../src/domain/mixedFight';
import { AXE_WCAG21, buildMixedDuelHash, CURRENT_MIXED_DATA, ensureDuelSideExpanded } from './helpers/duel';
import { pickEntityOption } from './helpers/entityPicker';
import { expect, expectAxeClean, expectNoHorizontalOverflow, expectResponsiveClean, hashParams, openRoute, pickCiv, test, withWatchedTab } from './helpers/journey';

test('mixed army row CRUD, reorder, stale invalidation, share tab, swap & exit confirmation', async ({ page, context }) => {
  await openRoute(page, '/duel?m=n&a=359.Japanese.4..&b=567.Japanese.4..&na=20&nb=10', '#duel-res', {
    viewport: { width: 1280, height: 900 },
  });
  await page.getByRole('radio', { name: '混编', exact: true }).click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible();
  await ensureDuelSideExpanded(page, 'a', 'mix');
  await page.locator('#mix-a-add').click();
  await page.locator('#mix-a-unit-1').click();
  const picker = page.getByRole('dialog', { name: 'A 方第 2 行单位', exact: true });
  await picker.getByRole('combobox').fill('Champion');
  await picker.locator('[data-unit="567"]').click();
  await page.locator('#mix-a-qty-1').fill('15');
  await expect(page.getByTestId('mix-a-row-0')).toContainText('57.1%');

  await page.locator('.mix-calculate button.pri').click();
  await expect(page.getByTestId('mixed-result')).toBeVisible();

  // Edit invalidates result; sharing URL reproduces & calculates in fresh tab
  await ensureDuelSideExpanded(page, 'a', 'mix');
  await page.locator('#mix-a-qty-1').fill('14');
  await expect(page.getByTestId('mixed-result')).toHaveCount(0);
  await expect(page.getByText('配置已变更，原战果已失效。', { exact: true })).toBeVisible();
  await withWatchedTab(context, async (tab) => {
    await tab.goto(page.url());
    await ensureDuelSideExpanded(tab, 'a', 'mix');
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
  await ensureDuelSideExpanded(page, 'a', 'mix');
  for (const bad of ['', '1.5', '-2', '201']) {
    await page.locator('#mix-a-qty-0').fill(bad);
    await expect(page.locator('.mix-calculate button.pri')).toBeDisabled();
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
  await ensureDuelSideExpanded(page, 'a', 'mix');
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
  await ensureDuelSideExpanded(page, 'a', 'mix');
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
  await ensureDuelSideExpanded(page, 'a', 'mix');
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

test('混编唯一三段规则、Tab 顺序与有无建筑条件文案及零耗时', async ({ page }) => {
  const noBldgUrl = buildMixedDuelHash(
    { civ: 'Franks', age: '4', techs: ['67', '68', '75'], rows: [{ uid: '569', qty: '15' }] },
    { civ: 'Britons', age: '4', techs: ['199', '200'], rows: [{ uid: '359', qty: '4' }, { uid: '24', qty: '5' }] },
  );
  await openRoute(page, noBldgUrl, '[data-testid="mixed-result"]', { viewport: { width: 1280, height: 900 } });
  const rules = page.locator('.mix-rules > details');
  await expect(rules).toHaveCount(1);
  await expect(rules).not.toHaveAttribute('open', /.*/);
  await expect(rules.locator('> summary .ds-disclosure-chevron')).toHaveCount(1);
  expect(await rules.locator('> summary').getAttribute('aria-expanded')).toBeNull();
  await expect(page.locator('[data-t="contact-disclosure"], [data-t="duel-compute-ms"], [data-t="replay-multi-compute-ms"]')).toHaveCount(0);
  await expect(page.locator('#duel')).not.toContainText('本机计算耗时');

  // Tab from #duel-mode-mix reaches MixedRules summary naturally
  await page.locator('#duel-mode-mix').focus();
  await page.keyboard.press('Tab');
  await expect(rules.locator('> summary')).toBeFocused();

  // 0 buildings: footer note and expanded rules omit building clauses
  const noteNoBldg = (await page.locator('.br-note').textContent())?.trim() ?? '';
  expect(noteNoBldg.match(/。/g)?.length).toBe(1);
  expect(noteNoBldg).not.toMatch(/建筑|维修|驻军/);
  await page.keyboard.press('Enter');
  await expect(rules).toHaveAttribute('open', '');
  await expect(rules.locator('.mix-rules-sec h2')).toHaveText(['编队与站位', '伤害与已计入', '未计入与适用上限']);
  await expect(rules).not.toContainText('9 种');
  await expect(rules).not.toContainText('不含战中维修');

  // With building: footer note and expanded rules include building clauses
  const withBldgUrl = buildMixedDuelHash(
    { civ: 'Franks', age: '4', techs: ['67', '68', '75'], rows: [{ uid: '569', qty: '15' }] },
    {
      civ: 'Britons',
      age: '4',
      techs: ['199', '200'],
      rows: [{ uid: '359', qty: '4' }],
      buildings: [{ bid: '79', pos: 'front', garrison: [{ uid: '24', qty: '5', entry: 'enter' }] }],
    },
  );
  await openRoute(page, withBldgUrl, '[data-testid="mixed-result"]', { viewport: { width: 1280, height: 900 } });
  const noteWithBldg = (await page.locator('.br-note').textContent())?.trim() ?? '';
  expect(noteWithBldg.match(/。/g)?.length).toBe(1);
  expect(noteWithBldg).toContain('计入防御建筑与驻军协同，不含战中维修、手动进出驻军或持续产兵');
  await rules.locator('> summary').click();
  await expect(rules).toContainText('9 种');
  await expect(rules).toContainText('不含战中维修');
  await expect(page.locator('[data-t="contact-disclosure"], [data-t="duel-compute-ms"]')).toHaveCount(0);

  // 390px: 「1 个实体」不拆行
  await page.setViewportSize({ width: 390, height: 844 });
  await expectNoHorizontalOverflow(page);
  const oneEntityLines = await rules.locator('.mix-rules-sec .num.nw', { hasText: '1 个实体' }).evaluate((el) => {
    const r = document.createRange();
    r.selectNodeContents(el);
    return new Set([...r.getClientRects()].filter((x) => x.width > 0 && x.height > 0).map((x) => Math.round(x.top))).size;
  });
  expect(oneEntityLines).toBe(1);
});

test('单兵种页尾模型说明默认收起四分段、去重零耗时、锚点直达自动展开与单句回放末句', async ({ page }) => {
  test.setTimeout(90_000);
  const checkCleanZeroMs = async () => {
    await expect(page.locator('[data-t="duel-compute-ms"], [data-t="replay-multi-compute-ms"], [data-t="contact-disclosure"]')).toHaveCount(0);
    await expect(page.locator('#duel')).not.toContainText('本机计算耗时');
    await expect(page.locator('#duel')).not.toContainText('此项只用于诊断');
  };

  // 1v1, r, w, t, n, over-120, static & kite
  for (const [url, expectedBranch, forbid2dClaim] of [
    ['/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=1', '2D 单挑计入', false],
    ['/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=r&bud=3000', '2D 仿真逐单位计算', false],
    ['/duel?a=2584.Tupi.4.f&b=1753.Gurjaras.4.f&m=w&bud=6000', '2D 仿真逐单位计算', false],
    ['/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=t&vil=10&min=10', '2D 仿真逐单位计算', false],
    ['/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=n&na=10&nb=10', '2D 仿真逐单位计算', false],
    ['/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=n&na=121&nb=10', '本局使用快速解析', true],
    ['/duel?a=125.Franks.4.f&b=359.Japanese.4.f&m=1', '本局为静态对照', true],
  ] as const) {
    const ready = url.includes('na=121') ? '[data-t="replay-fallback"]' : url.includes('a=125') ? '[data-t="pk-no-attack"]' : '[data-t="battle-replay"]';
    await openRoute(page, url, ready, { viewport: { width: 1280, height: 900 } });
    const details = page.locator('#duel-model');
    await expect(details).toHaveCount(1);
    await expect(details).not.toHaveAttribute('open', /.*/);
    const summary = details.locator('> summary');
    await expect(summary).toHaveText('计算方法与未计入的机制');
    expect(await summary.getAttribute('aria-expanded')).toBeNull();
    await expect(summary.locator('.ds-disclosure-chevron')).toHaveCount(1);
    const box = await summary.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(48);
    await checkCleanZeroMs();

    // Expand via keyboard Enter, verify 4 sections and cost model verbatim
    await summary.focus();
    await page.keyboard.press('Enter');
    await expect(details).toHaveAttribute('open', '');
    await expect(details.locator('.duel-model-sec h2')).toHaveText(['伤害公式', '已计入的模拟项', '未计入的机制与适用边界', '费用口径']);
    await expect(details).toContainText(expectedBranch);
    await expect(details).toContainText('一次研究费用不摊进每名训练价，也不从派出预算里扣除');
    if (url.includes('a=569.Franks.4.f&b=359.Japanese.4.f')) {
      const text = (await details.textContent()) ?? '';
      for (const unrelated of ['胡斯派战车', '火绳枪', '风琴炮']) expect(text).not.toContain(unrelated);
    }
    if (forbid2dClaim) {
      await expect(details.locator('.duel-model-sec').nth(1)).not.toContainText('2D 仿真逐单位计算');
    } else {
      const note = (await page.locator('.br-note').textContent())?.trim() ?? '';
      expect(note.endsWith('。')).toBe(true);
      expect(note.match(/。/g)?.length).toBe(1);
      expect(note).toContain('回放与战报采用同一战果');
      expect(note).not.toMatch(/建筑|维修|驻军/);
    }
    await page.keyboard.press('Space');
    await expect(details).not.toHaveAttribute('open', /.*/);
  }

  // Kite enabled: KiteContactBoundary appears only inside #duel-model, not duplicated in kite summary
  await openRoute(page, '/duel?a=24.Britons.4.f&b=359.Japanese.4.f&m=1&ka=1', '[data-t="duel-kite-summary"]');
  await expect(page.locator('[data-t="duel-kite-summary"]')).not.toContainText('边走边射假设');
  await expect(page.locator('.br-note')).toContainText('已开启边走边射');
  await page.locator('#duel-model > summary').click();
  await expect(page.locator('#duel-model')).toContainText('边走边射假设');
  await checkCleanZeroMs();

  // 360px zero overflow & title/chevron on one row
  await page.setViewportSize({ width: 360, height: 800 });
  await openRoute(page, '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=r&bud=3000', '[data-t="battle-replay"]', { viewport: { width: 360, height: 800 } });
  await expectNoHorizontalOverflow(page);
  const rowCheck = await page.locator('#duel-model > summary').evaluate((el) => {
    const t = el.querySelector('.ds-disclosure-title')!.getBoundingClientRect();
    const c = el.querySelector('.ds-disclosure-chevron')!.getBoundingClientRect();
    return Math.abs((t.top + t.bottom) / 2 - (c.top + c.bottom) / 2) < 8;
  });
  expect(rowCheck).toBe(true);
  await page.locator('#duel-model > summary').click();
  const singleColCheck = await page.locator('#duel-model .duel-model-grid').evaluate((el) => {
    const secs = [...el.querySelectorAll('.duel-model-sec')].map((s) => s.getBoundingClientRect());
    return secs.length === 4 && secs.slice(1).every((r, i) => r.top >= secs[i]!.bottom - 1 && Math.abs(r.left - secs[0]!.left) <= 1);
  });
  expect(singleColCheck).toBe(true);

  // Ballistics -> /duel#duel-model auto-opens, focuses summary, visible below topbar, manual close stays closed
  await openRoute(page, '/tech/93', 'a[href*="duel-model"]', { viewport: { width: 1280, height: 900 } });
  await page.locator('a[href*="duel-model"]').click();
  await expect(page.locator('#duel-model')).toHaveAttribute('open', '');
  await expect(page.locator('#duel-model > summary')).toBeFocused();
  await page.waitForTimeout(700);
  const visibleCheck = await page.locator('#duel-model > summary').evaluate((el) => {
    const header = document.querySelector('header.topbar');
    const safeTop = header ? header.getBoundingClientRect().bottom : 0;
    const rect = el.getBoundingClientRect();
    return rect.top >= safeTop - 2 && rect.bottom <= window.innerHeight;
  });
  expect(visibleCheck).toBe(true);
  await page.keyboard.press('Space');
  await expect(page.locator('#duel-model')).not.toHaveAttribute('open', /.*/);
  await page.waitForTimeout(300);
  await expect(page.locator('#duel-model')).not.toHaveAttribute('open', /.*/);

  // Direct anchor arrival with URL canonicalization still auto-opens once and stays closed after manual toggle
  await openRoute(page, '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=r&bud=3000#duel-model', '#duel-model[open]', { viewport: { width: 390, height: 844 } });
  await expect(page.locator('#duel-model > summary')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#duel-model')).not.toHaveAttribute('open', /.*/);
  await page.waitForTimeout(300);
  await expect(page.locator('#duel-model')).not.toHaveAttribute('open', /.*/);
});

test('冷启动双向加载顺序下模型锚点自动展开、聚焦、顶栏留白且关闭不复开', async ({ browser }) => {
  test.setTimeout(90_000);
  const cases = [
    { label: 'direct-trees-late', start: '/duel#duel-model', clickTech: false, pattern: '**/assets/trees-*.js', delayMs: 300 },
    { label: 'tech93-trees-late', start: '/tech/93', clickTech: true, pattern: '**/assets/trees-*.js', delayMs: 300 },
    { label: 'direct-core-late', start: '/duel#duel-model', clickTech: false, pattern: '**/assets/core-*.js', delayMs: 300 },
  ] as const;

  for (const c of cases) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    try {
      const page = await ctx.newPage();
      await page.route(c.pattern, async (route) => {
        await new Promise((r) => setTimeout(r, c.delayMs));
        await route.continue();
      });
      await openRoute(page, c.start, c.clickTech ? 'a[href*="duel-model"]' : '.br-note', { viewport: { width: 390, height: 844 } });
      if (c.clickTech) {
        await page.locator('a[href*="duel-model"]').click();
        await expect(page.locator('.br-note')).toBeVisible({ timeout: 20_000 });
      }
      const details = page.locator('#duel-model');
      const summary = details.locator('> summary');
      await expect(details, c.label).toHaveAttribute('open', '');
      await expect(summary, c.label).toBeFocused();
      await page.waitForTimeout(900);
      const pos = await summary.evaluate((el) => {
        const header = document.querySelector('header.topbar');
        const safeBottom = header ? header.getBoundingClientRect().bottom : 0;
        const rect = el.getBoundingClientRect();
        return { gap: rect.top - safeBottom, bottom: rect.bottom, vh: window.innerHeight };
      });
      expect(pos.gap, `${c.label} clearance`).toBeGreaterThanOrEqual(14);
      expect(pos.bottom, `${c.label} visible`).toBeLessThanOrEqual(pos.vh);
      await page.keyboard.press('Space');
      await expect(details, c.label).not.toHaveAttribute('open', /.*/);
      await page.waitForTimeout(300);
      await expect(details, c.label).not.toHaveAttribute('open', /.*/);
    } finally {
      await ctx.close();
    }
  }
});

test('issue 2584: 混编稳态双侧载入、Tab 顺序红线、懒加载隔离、共缩编切换与破坏性清除', async ({ page }) => {
  test.setTimeout(120_000);
  const civFormHits: string[] = [];
  const relicHits: string[] = [];
  page.on('request', (req) => {
    if (req.url().includes('/assets/civFormations-')) civFormHits.push(req.url());
    if (req.url().includes('/assets/relicIncome-')) relicHits.push(req.url());
  });

  const url = buildMixedDuelHash(
    { civ: 'Franks', age: '4', techs: ['67'], rows: [{ uid: '569', qty: '10' }] },
    { civ: 'Britons', age: '4', techs: ['199'], rows: [{ uid: '359', qty: '10' }] },
  );
  await openRoute(page, url, '[data-testid="mix-steady-load-trigger"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('mix-steady-load-trigger')).toBeEnabled();
  expect(civFormHits).toHaveLength(0);
  expect(relicHits).toHaveLength(0);

  // issue 2586 协同位置红线：#duel-mode-mix 首次 Tab 到 .mix-rules > details > summary，二次 Tab 到稳态载入按钮
  const rulesSummary = page.locator('.mix-rules > details > summary');
  await page.locator('#duel-mode-mix').focus();
  await page.keyboard.press('Tab');
  await expect(rulesSummary).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('mix-steady-load-trigger')).toBeFocused();

  // 打开弹窗：仅加载 civFormations，零加载 relicIncome；验证 2621 标题与页签文案
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('mix-steady-modal')).toBeVisible();
  await expect(page.locator('#mix-steady-modal-title')).toHaveText('帝王稳态对决');
  await expect(page.getByTestId('mix-steady-tab-pair')).toHaveText('双侧帝王稳态（替换双方）');
  await expect(page.getByTestId('mix-steady-route-a')).toBeEnabled();
  expect(relicHits).toHaveLength(0);

  // 选图皮 vs 不列颠（3.0 分）：156 vs 113 -> 120 vs 87
  await page.locator('#mix-steady-civ-a').click();
  await page.locator('.cp-panel .cp-q').fill('图皮');
  await page.keyboard.press('Escape'); // 双层 Esc：先关 CivPicker，不关外层弹窗
  await expect(page.locator('.cp-panel')).toHaveCount(0);
  await expect(page.getByTestId('mix-steady-modal')).toBeVisible();
  await page.locator('#mix-steady-civ-a').click();
  await page.locator('.cp-panel .cp-opt[data-civ="Tupi"]').click();
  await pickEntityOption(page, '[data-testid="mix-steady-route-a"]', 'tupi-blackwood-halberdier');
  await pickEntityOption(page, '[data-testid="mix-steady-route-b"]', 'britons-imperial-arbalester-halberdier');
  await expect(page.getByTestId('mix-steady-preview')).toContainText('156');
  await expect(page.getByTestId('mix-steady-preview')).toContainText('120');
  await expect(page.getByTestId('mix-steady-preview')).toContainText('87');
  await expectNoHorizontalOverflow(page, 'steady modal 1280');
  await expectAxeClean(page, { label: 'steady modal 1280', include: '[data-testid="mix-steady-modal"]', tags: AXE_WCAG21 });

  // 弹窗取消/Esc 均回焦触发按钮（避免卸载拦截 rAF）
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('mix-steady-modal')).toHaveCount(0);
  await expect(page.getByTestId('mix-steady-load-trigger')).toBeFocused();
  await page.getByTestId('mix-steady-load-trigger').click();
  await expect(page.getByTestId('mix-steady-modal')).toBeVisible();
  await page.getByTestId('mix-steady-cancel').click();
  await expect(page.getByTestId('mix-steady-modal')).toHaveCount(0);
  await expect(page.getByTestId('mix-steady-load-trigger')).toBeFocused();

  // 确认载入 -> 横幅出现并支持双向切换
  await page.getByTestId('mix-steady-load-trigger').click();
  await page.locator('#mix-steady-civ-a').click();
  await page.locator('.cp-panel .cp-opt[data-civ="Tupi"]').click();
  await pickEntityOption(page, '[data-testid="mix-steady-route-a"]', 'tupi-blackwood-halberdier');
  await pickEntityOption(page, '[data-testid="mix-steady-route-b"]', 'britons-imperial-arbalester-halberdier');
  await page.getByTestId('mix-steady-confirm').click();
  await expect(page.getByTestId('mix-steady-origin-banner')).toBeVisible();
  await expect(page.getByTestId('mix-steady-origin-banner')).toContainText('156');
  await expect(page.getByTestId('mix-steady-origin-banner')).toContainText('120');
  await expect(page.getByTestId('mix-steady-origin-banner')).toContainText('113');
  await expect(page.getByTestId('mix-steady-origin-banner')).toContainText('87');

  // 横幅可见时校验窄屏零横向溢出（390 浅色 & 360 深色）
  await page.setViewportSize({ width: 390, height: 844 });
  await expectNoHorizontalOverflow(page, 'mixed steady banner 390 light');
  const right390 = await page.evaluate(() => {
    const b = document.querySelector('[data-testid="mix-steady-origin-banner"]');
    if (!b) return -1;
    let maxR = b.getBoundingClientRect().right;
    for (const el of b.querySelectorAll('*')) maxR = Math.max(maxR, el.getBoundingClientRect().right);
    return maxR;
  });
  expect(right390, 'banner 390 right edge').toBeLessThanOrEqual(390);
  const prevTheme = await page.evaluate(() => document.documentElement.dataset.theme ?? '');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await page.setViewportSize({ width: 360, height: 800 });
  await expectNoHorizontalOverflow(page, 'mixed steady banner 360 dark');
  const right360 = await page.evaluate(() => {
    const b = document.querySelector('[data-testid="mix-steady-origin-banner"]');
    if (!b) return -1;
    let maxR = b.getBoundingClientRect().right;
    for (const el of b.querySelectorAll('*')) maxR = Math.max(maxR, el.getBoundingClientRect().right);
    return maxR;
  });
  expect(right360, 'banner 360 right edge').toBeLessThanOrEqual(360);
  await page.evaluate((t) => { if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme; }, prevTheme);
  await page.setViewportSize({ width: 1280, height: 900 });

  await page.getByTestId('mix-steady-toggle-scale').click();
  await expect(page.getByTestId('mix-steady-origin-banner')).toContainText('已切至原规模快速解析');
  await expect(page.getByTestId('mix-steady-toggle-scale')).toBeFocused();
  await page.getByTestId('mix-steady-toggle-scale').click();
  await expect(page.getByTestId('mix-steady-origin-banner')).toContainText('等比共缩编');

  // 破坏性清除：80 -> 79 -> 80 不复活旧横幅
  await ensureDuelSideExpanded(page, 'a', 'mix');
  const qty0 = page.locator('#mix-a-qty-0');
  await qty0.fill('79');
  await expect(page.getByTestId('mix-steady-origin-banner')).toHaveCount(0);
  await qty0.fill('80');
  await expect(page.getByTestId('mix-steady-origin-banner')).toHaveCount(0);

  // 移动端 360 溢出与无障碍
  await page.setViewportSize({ width: 360, height: 800 });
  await expectNoHorizontalOverflow(page, 'mixed steady 360');
});

test('issue 2615: 版本失配锁定保种子、单侧 B 原子提交、模式切换与 R1 WCAG 2.1 AA', async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  const customMa = '{"kite":false,"techs":[],"rows":[{"qty":"15","uid":"6"},{"qty":"15","uid":"569"}],"age":"4","civ":"Franks"}';
  const baseQuery = (data: string, extra: Record<string, string> = {}) => `/duel?${new URLSearchParams({ m: 'mix', rule: MIXED_RULE, data, ma: customMa, seed: '777', el: 'b', tf: 'c', sf: 'ab', ff: '0', ...extra }).toString()}`;
  const spyRep = () => page.evaluate(() => { const w = window as unknown as { __rep: string[] }; w.__rep = []; const o = history.replaceState.bind(history); history.replaceState = (s, t, u) => { if (u) w.__rep.push(String(u)); return o(s, t, u); }; });
  await page.setViewportSize({ width: 1280, height: 900 });
  for (const staleData of ['DE-188329|aoe2techtree:old|dat:old', 'DE-OLD']) {
    let releaseTrees!: () => void; const held = new Promise<void>((r) => { releaseTrees = r; });
    await page.route(/\/assets\/trees-[^/]+\.js(?:\?.*)?$/, async (route) => { await held; await route.continue(); });
    await page.goto('about:blank'); await page.goto(`${baseURL}#${baseQuery(staleData)}`);
    const confirmBtn = page.getByRole('button', { name: '确认使用当前数据重新校验' });
    await expect(confirmBtn).toBeDisabled(); await expect(page.locator('[data-t="mix-presets-toggle"]')).toBeDisabled();
    await expect(page.getByTestId('mix-steady-load-trigger')).toBeDisabled(); await expect(page.locator('#mix-presets-panel')).toHaveCount(0);
    releaseTrees(); await expect(confirmBtn).toBeEnabled({ timeout: 15_000 }); await page.unroute(/\/assets\/trees-[^/]+\.js(?:\?.*)?$/);
    await confirmBtn.click(); await expect.poll(() => hashParams(page).get('data')).toBe(CURRENT_MIXED_DATA);
    const p = hashParams(page);
    expect([p.get('ma'), p.has('mb'), p.get('seed'), p.get('el'), p.get('tf'), p.get('sf'), p.get('ff')]).toEqual([customMa, false, '777', 'b', 'c', 'ab', '0']);
  }
  const civFormHits: string[] = []; const relicHits: string[] = [];
  page.on('request', (req) => { if (req.url().includes('/assets/civFormations-')) civFormHits.push(req.url()); if (req.url().includes('/assets/relicIncome-')) relicHits.push(req.url()); });
  await openRoute(page, baseQuery(CURRENT_MIXED_DATA), '[data-testid="mix-b-pending-load-trigger"]', { viewport: { width: 1280, height: 900 } });
  expect([civFormHits.length, relicHits.length]).toEqual([0, 0]);
  await page.getByTestId('mix-b-pending-card-trigger').click();
  await expect(page.locator('#mix-steady-modal-title')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('mix-steady-modal')).toHaveCount(0);
  await expect(page.getByTestId('mix-b-pending-card-trigger')).toBeFocused();
  for (const vp of [{ width: 1280, height: 900 }, { width: 900, height: 800 }, { width: 720, height: 800 }, { width: 390, height: 844 }, { width: 360, height: 800 }]) {
    await page.setViewportSize(vp); await expectNoHorizontalOverflow(page, `b-pending ${vp.width}`); await expect(page.getByTestId('mix-b-pending-card-trigger')).toBeVisible();
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  for (const theme of ['light', 'dark'] as const) { await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme); await expectAxeClean(page, { label: `b-pending-${theme}`, include: '#duel', tags: AXE_WCAG21 }); }
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
  await page.getByTestId('mix-b-pending-load-trigger').click(); await expect(page.getByTestId('mix-steady-single-panel')).toBeVisible();
  await page.goto(`./#${baseQuery('DE-OLD', { seed: '888' })}`); await expect(page.getByTestId('mix-steady-modal')).toHaveCount(0);
  await page.getByRole('button', { name: '确认使用当前数据重新校验' }).click();
  await expect.poll(() => hashParams(page).get('data')).toBe(CURRENT_MIXED_DATA); await expect(page.getByTestId('mix-steady-modal')).toHaveCount(0);
  const mb = JSON.stringify({ civ: 'Celts', age: '4', techs: [], rows: [{ uid: '550', qty: '10' }] });
  await openRoute(page, baseQuery(CURRENT_MIXED_DATA, { mb }), '[data-testid="mix-steady-load-trigger"]', { viewport: { width: 1280, height: 900 } });
  await spyRep(); await page.getByTestId('mix-steady-load-trigger').click(); await page.getByTestId('mix-steady-tab-single').click();
  await page.locator('#mix-single-b-civ').click(); await page.locator('.cp-panel .cp-opt[data-civ="Byzantines"]').click();
  await page.locator('[data-testid="mix-single-b-age"] button', { hasText: '封建' }).click();
  await expect(page.getByTestId('mix-single-b-units')).toContainText('掷矛手');
  await expect(page.getByTestId('mix-single-b-units')).toContainText('长矛兵');
  await expect(page.getByTestId('mix-single-b-units')).not.toContainText('封建掷矛长矛防守');
  await page.getByTestId('mix-steady-confirm').click(); await expect(page.locator('#mix-result-title')).toBeFocused();
  const fp = hashParams(page);
  expect([fp.get('ma'), fp.get('seed'), fp.get('el'), fp.get('tf'), fp.get('sf'), fp.get('ff'), JSON.parse(fp.get('mb') ?? '{}').civ]).toEqual([customMa, '777', 'b', 'c', 'ab', null, 'Byzantines']);
  expect(relicHits).toHaveLength(0); expect(await page.evaluate(() => ((window as unknown as { __rep: string[] }).__rep ?? []).length)).toBe(1);
  await openRoute(page, baseQuery(CURRENT_MIXED_DATA, { ma: '{"civ":"Franks","age":"4","techs":[],"rows":[{"uid":"569","qty":"0"}]}', mb }), '[data-testid="mix-steady-load-trigger"]', { viewport: { width: 1280, height: 900 } });
  await page.getByTestId('mix-steady-load-trigger').click(); await page.getByTestId('mix-steady-tab-single').click();
  await expect(page.getByTestId('mix-single-a-invalid')).toBeVisible(); await expect(page.getByTestId('mix-single-b-preview')).toHaveCount(0); await expect(page.getByTestId('mix-steady-confirm')).toBeDisabled();
});
