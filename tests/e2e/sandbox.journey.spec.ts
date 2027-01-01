/**
 * Sandbox core journey: direct free-planner entry, civ/map environment & legacy link degradation,
 * 5 opening start presets & fail-closed validation, representative civ mechanics, stale edit tracking,
 * and lazy-loaded Arabia map strategy panel / Arena strategy redirect link.
 */
import {
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  hashParams,
  openRoute,
  pickCiv,
  test,
  withIsolatedPage,
} from './helpers/journey';
import { activateSandboxChart, ensureSandboxSummaryOpen, SANDBOX_AXE_TAGS } from './helpers/sandbox';

const START_EDITOR = '[data-testid="cbo-start-editor"]';

test('direct entry, civ/map env bar, civ detail handoff & legacy URL degradation', async ({ page }) => {
  await openRoute(page, '/sandbox', '[data-testid="sbx-reading-tabs"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.getByRole('heading', { name: '沙盘', exact: true })).toBeVisible();
  await expect(page.getByTestId('sbx-default-preview-badge')).toContainText('默认基准方案');
  await expect(page.getByTestId('sbx-tab-chart')).toHaveAttribute('aria-selected', 'true');
  await expect(page).toHaveURL(/#\/sandbox$/);
  await page.getByTestId('sbx-edit-config-btn').click();
  await expect(page.locator('.cbo-layout')).toBeVisible();
  await expect(page.getByRole('tablist', { name: '沙盘推演模式' })).toHaveCount(0);
  await expect(page.getByTestId('build-map-env-bar')).toBeVisible();

  const footer = page.getByTestId('sandbox-science-footer');
  await expect(footer).not.toHaveAttribute('open', '');
  await footer.locator('summary').click();
  await expect(footer).toContainText('固定游戏数据：');
  await expect(footer).toContainText('模拟边界：');

  await pickCiv(page, '#bociv', 'Franks');
  await expect.poll(() => hashParams(page).get('civ')).toBe('Franks');
  await page.getByRole('button', { name: '清除当前文明，恢复通用预览' }).click();
  await expect.poll(() => hashParams(page).get('civ')).toBeNull();

  // Civ detail handoff carries civ param
  await openRoute(page, '/civ/Franks', '#detail h1');
  await page.getByTestId('civ-profile-tool-builds').click();
  await expect.poll(() => hashParams(page).get('civ')).toBe('Franks');
  await expect(page.locator('#bociv')).toHaveAttribute('data-value', 'Franks');

  // Legacy ?bo= & ?mode=ab degrade cleanly without error alerts
  await openRoute(page, '/sandbox?bo=scouts-18&civ=Franks&map=arabia', '[data-testid="bo-legacy-notice"]');
  await expect(page).toHaveURL(/#\/sandbox\?civ=Franks&map=arabia$/);
  await expect(page.getByRole('alert')).toHaveCount(0);

  await openRoute(page, '/sandbox?mode=ab&v=1&civ=Franks&age=3&bld=101:2&prod=83:109:1,38:101:2&b_civ=Mayans', '.cbo-result');
  await expect.poll(() => hashParams(page).get('mode')).toBeNull();
  await expect.poll(() => hashParams(page).get('b_civ')).toBeNull();
  await expect(page.getByTestId('bo-legacy-notice')).toContainText('方案对比功能已下线');

  // Unknown map fails closed and recovers to generic
  await openRoute(page, '/sandbox?map=unknown&v=1&civ=Franks&bld=101:2&prod=83:109:1,38:101:2', '[data-testid="build-map-env-status"]');
  await expect(page.getByTestId('build-map-env-status')).toContainText('未找到这张地图');
  await expect(page.locator('.cbo-result')).toHaveCount(0);
  await page.getByTestId('build-map-env-status').getByRole('button', { name: '改用通用' }).click();
  await expect.poll(() => hashParams(page).get('map')).toBeNull();

  // Dirty herd cleaned and manual herd=cow sticks
  await openRoute(page, '/sandbox?map=arena&herd=bad', '.cbo-layout');
  await expect.poll(() => hashParams(page).get('herd')).toBeNull();
  await page.getByTestId('sbx-map-herd-cow').click();
  await expect.poll(() => hashParams(page).get('herd')).toBe('cow');
});

test('5 opening presets, start validation, overpop, 0-TC recovery, nomad trial & bad-link fail-closed', async ({ page }) => {
  test.setTimeout(90_000);
  await openRoute(page, '/sandbox?v=1&civ=Franks&age=3&hz=25', '.cbo-result', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('.cbo-result-head h3')).toContainText('标准开局');
  await page.getByTestId('sbx-tab-steps').click();
  await page.locator('button.tl-step').first().click();
  await expect(page.getByTestId('cbo-opening-ledger')).toBeVisible();
  await expect(page.getByTestId('cbo-ledger-prespend')).toContainText('200');
  await expect(page.getByTestId('cbo-ledger-after')).toContainText('150');

  // Medium / High presets & source panel
  await page.getByTestId('sbx-edit-config-btn').click();
  await page.getByTestId('cbo-preset-medium').click();
  await expect(page.getByTestId('cbo-start-input-food')).toHaveValue('500');
  await page.getByTestId('cbo-source-toggle').click();
  await expect(page.getByTestId('cbo-source-panel')).toContainText('随机地图设置资料');

  // Zero-stock validation, overpop & civ switch override persistence
  await openRoute(page, '/sandbox?civ=Franks', START_EDITOR);
  await page.getByTestId('cbo-preset-zero').click();
  await expect(page.getByTestId('cbo-zero-stock-hint')).toBeVisible();
  const foodInput = page.getByTestId('cbo-start-input-food');
  await foodInput.fill('3001');
  await expect(page.getByTestId('cbo-start-err-food')).toBeVisible();
  await foodInput.fill('0');
  await expect(page.getByTestId('cbo-start-err-food')).toHaveCount(0);

  await page.getByTestId('cbo-preset-standard').click();
  await page.getByTestId('cbo-start-input-villagers').fill('10');
  await page.getByTestId('cbo-start-input-scouts').fill('3');
  await expect(page.getByTestId('cbo-start-pop-pill')).toContainText('13 / 5');
  await expect(page.getByTestId('cbo-overpop-hint')).toBeVisible();

  await page.getByTestId('cbo-start-reset-preset').click();
  await page.getByTestId('cbo-start-input-wood').fill('350');
  await pickCiv(page, '#bociv', 'Chinese');
  await expect(page.getByTestId('cbo-start-input-wood')).toHaveValue('350');

  // 0-TC with zero stock triggers no-legal-action recovery
  await openRoute(page, '/sandbox?civ=Generic', START_EDITOR);
  await page.getByTestId('cbo-preset-zero').click();
  await page.getByTestId('cbo-start-tc-0').click();
  await page.getByTestId('cbo-generate').click();
  await expect(page.getByTestId('cbo-no-legal-action')).toBeVisible({ timeout: 15_000 });

  // Nomad trial cold open & solve
  await openRoute(page, '/sandbox?map=nomad', START_EDITOR);
  await expect(page.getByTestId('cbo-opening-title-pill')).toHaveText('游牧开局');
  await page.getByTestId('cbo-generate').click();
  await expect(page.getByTestId('nomad-trial-result')).toBeVisible({ timeout: 15_000 });

  // Bad start param fails closed and recovers
  await openRoute(page, '/sandbox?v=1&civ=Franks&sv=1&sp=std&so_w=00', START_EDITOR);
  await expect(page.getByTestId('cbo-start-decode-error')).toBeVisible();
  await page.getByTestId('cbo-decode-recover-standard').click();
  await expect(page.getByTestId('cbo-start-decode-error')).toHaveCount(0);
});

test('representative civ mechanics & stale edit detection with clean restoration', async ({ page }) => {
  test.setTimeout(90_000);
  const cases = [
    { query: 'v=1&civ=Bengalis&age=3&bld=82:1&prod=83:109:1,1759:82:1', assertText: '时代赠村', civText: '孟加拉' },
    { query: 'v=1&civ=Saracens&age=3&bld=101:2&prod=83:109:1,38:101:2&mkt=sell-stone:2:1', assertText: '费率 5%', civText: '萨拉森' },
    { query: 'v=1&civ=Turks&age=4&bld=87:1,49:1&tech=202,203&prod=83:109:1,5:87:1,36:49:1', assertText: '化学（土耳其到帝免费）', civText: '土耳其' },
  ] as const;

  await page.setViewportSize({ width: 1280, height: 900 });
  for (const c of cases) {
    await openRoute(page, `/sandbox?${c.query}`, '.cbo-result');
    await expect(page.locator('#cbo-result-heading')).toContainText(c.civText);
    await ensureSandboxSummaryOpen(page);
    await expect(page.locator('.cbo-result')).toContainText(c.assertText);
    await activateSandboxChart(page);
    await expect(page.getByRole('alert')).toHaveCount(0);
  }

  // Stale edit bar appears on mutation and clears when reverted
  await openRoute(page, '/sandbox?v=1&civ=Franks&age=3', '.cbo-result');
  await page.getByTestId('sbx-edit-config-btn').click();
  const ageGroup = page.getByRole('radiogroup', { name: '目标时代' });
  await ageGroup.getByRole('radio', { name: '帝王时代' }).click();
  await expect(page.getByTestId('sbx-edit-return-bar')).toHaveClass(/is-stale/);
  await expect(page.getByTestId('sbx-edit-regenerate-btn')).toBeVisible();
  await ageGroup.getByRole('radio', { name: '城堡时代' }).click();
  await expect(page.getByTestId('sbx-edit-regenerate-btn')).toHaveCount(0);

  // Demoting Knight-only target to Feudal removes Castle-only unit & restores villager production
  await openRoute(page, '/sandbox?v=1&civ=Franks&age=3&bld=101:2&prod=83:109:0,38:101:2', '.cbo-result');
  await page.getByTestId('sbx-edit-config-btn').click();
  await page.getByRole('radiogroup', { name: '目标时代' }).getByRole('radio', { name: '封建时代' }).click();
  await expect(page.getByTestId('cbo-goal-summary')).toContainText('村民');
});

test('map strategy lazy chunk isolation (Arabia & Arena + relicIncome chunk)', async ({ browser }) => {
  // 1. Generic map loads zero map-strategy or relicIncome chunks
  await withIsolatedPage(browser, async (p) => {
    const reqs: string[] = [];
    p.on('request', (req) => reqs.push(req.url()));
    await p.goto('./#/sandbox?v=1&civ=Franks&age=2&bld=101:1&prod=83:109:1,448:101:1');
    await expect(p.locator('.cbo-result')).toBeVisible({ timeout: 20_000 });
    await expect(p.getByTestId('sandbox-map-strategy')).toHaveCount(0);
    expect(reqs.filter((u) => /SandboxArabiaStrategyPanel|SandboxArenaStrategyPanel|\/assets\/relicIncome-/.test(u))).toEqual([]);
  });

  // 2. Arabia expands on demand without loading Arena or relicIncome
  await withIsolatedPage(browser, async (p) => {
    const reqs: string[] = [];
    p.on('request', (req) => reqs.push(req.url()));
    await p.goto('./#/sandbox?v=1&map=arabia&civ=Franks&age=2&bld=101:1&prod=83:109:1,448:101:1');
    await expect(p.getByTestId('sandbox-map-strategy')).toBeVisible({ timeout: 20_000 });
    expect(reqs.filter((u) => /SandboxArabiaStrategyPanel|\/assets\/relicIncome-/.test(u))).toEqual([]);
    await p.getByTestId('sbx-ms-toggle').click();
    await expect(p.getByTestId('arabia-strategy-panel')).toBeVisible();
    expect(reqs.some((u) => /SandboxArabiaStrategyPanel/.test(u))).toBe(true);
    expect(reqs.filter((u) => /SandboxArenaStrategyPanel|\/assets\/relicIncome-/.test(u))).toEqual([]);
  });

  // 3. Arena shows lightweight strategy link without lazy panel chunks, strips opp & routes cleanly
  await withIsolatedPage(browser, async (p) => {
    const reqs: string[] = [];
    p.on('request', (req) => reqs.push(req.url()));
    await p.goto('./#/sandbox?v=1&map=arena&civ=Spanish&opp=Byzantines&opp=Franks&bld=101:2&prod=83:109:1,38:101:2');
    const link = p.getByTestId('sandbox-arena-strategy-link');
    await expect(link).toBeVisible({ timeout: 20_000 });
    await expect(p.getByTestId('sandbox-map-strategy').or(p.getByTestId('bo-legacy-notice'))).toHaveCount(0);
    await expect.poll(() => hashParams(p).get('opp')).toBeNull();
    expect(reqs.filter((u) => /SandboxMapStrategySlot|SandboxArenaStrategyPanel|\/assets\/relicIncome-/.test(u))).toEqual([]);
    await expect(link).toHaveAttribute('href', '#/strategy?map=arena&topic=relics&civ=Spanish');
    await expectNoHorizontalOverflow(p);
    await expectAxeClean(p, { include: '.sbx-origin-bar', tags: SANDBOX_AXE_TAGS });
    await link.click();
    await expect(p).toHaveURL(/#\/strategy\?map=arena&topic=relics&civ=Spanish$/);
  });
});

test('更多建筑折叠入口：360/390 0-3 座开合、步进不折叠、箭头与标题同行、边缘命中及键盘、1280 对照', async ({ page }) => {
  const assertSummaryLayout = async (label: string, expectPill: string | null) => {
    const info = await page.evaluate(() => {
      const details = document.querySelector<HTMLDetailsElement>('.cbo-more-buildings')!;
      const sum = details.querySelector<HTMLElement>('summary')!;
      const sr = sum.getBoundingClientRect();
      const title = sum.firstElementChild!.getBoundingClientRect();
      const pill = sum.querySelector<HTMLElement>('.sbx-pill');
      const note = sum.querySelector<HTMLElement>('.cbo-more-buildings-note')!.getBoundingClientRect();
      const chev = sum.querySelector<HTMLElement>('.sbx-fold-chevron')!.getBoundingClientRect();
      return {
        open: details.open,
        sumHeight: sr.height,
        titleMidY: title.top + title.height / 2,
        chevMidY: chev.top + chev.height / 2,
        chevRightGap: sr.right - chev.right,
        pillText: pill?.textContent?.trim() ?? null,
        pillMidY: pill ? pill.getBoundingClientRect().top + pill.getBoundingClientRect().height / 2 : null,
        noteTop: note.top,
        titleBottom: title.bottom,
      };
    });
    expect(info.sumHeight, `${label} height>=44`).toBeGreaterThanOrEqual(44);
    expect(Math.abs(info.titleMidY - info.chevMidY), `${label} chevron same row`).toBeLessThanOrEqual(4);
    expect(info.chevRightGap, `${label} chevron flush right`).toBeLessThanOrEqual(16);
    expect(info.pillText, `${label} pill text`).toBe(expectPill);
    if (info.pillMidY !== null) expect(Math.abs(info.titleMidY - info.pillMidY), `${label} pill same row`).toBeLessThanOrEqual(4);
    expect(info.noteTop, `${label} note below title`).toBeGreaterThanOrEqual(info.titleBottom - 1);
  };

  for (const vp of [{ width: 360, height: 800 }, { width: 390, height: 844 }] as const) {
    await openRoute(page, '/sandbox?civ=Franks', '.cbo-more-buildings', { viewport: vp, theme: vp.width === 360 ? 'light' : 'dark' });
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.locator('.cbo-more-buildings').waitFor({ state: 'visible' });
    const details = page.locator('.cbo-more-buildings');
    const summary = details.locator('> summary');
    await summary.scrollIntoViewIfNeeded();

    // 0 座收起与键盘 Enter / Space 开合
    await expect(details).not.toHaveAttribute('open', '');
    await assertSummaryLayout(`0-closed@${vp.width}`, null);
    await summary.focus();
    await page.keyboard.press('Enter');
    await expect(details).toHaveAttribute('open', '');
    await assertSummaryLayout(`0-open@${vp.width}`, null);
    await page.keyboard.press('Space');
    await expect(details).not.toHaveAttribute('open', '');

    // 边缘命中打开
    const box = (await summary.boundingBox())!;
    await page.mouse.click(box.x + box.width - 6, box.y + box.height / 2);
    await expect(details).toHaveAttribute('open', '');

    // 依次增加 3 座建筑，步进不折叠，检查 1-3 座展开与收起
    const incButtons = details.locator('.cbo-building-grid .cbo-stepper button:last-of-type');
    await expect(incButtons).toHaveCount(3);
    for (let count = 1; count <= 3; count++) {
      await incButtons.nth(count - 1).click();
      await expect(details).toHaveAttribute('open', '');
      await assertSummaryLayout(`${count}-open@${vp.width}`, `已选 ${count} 座`);
    }
    await summary.click();
    await expect(details).not.toHaveAttribute('open', '');
    await assertSummaryLayout(`3-closed@${vp.width}`, '已选 3 座');
    await expectNoHorizontalOverflow(page);
  }

  // 1280 桌面对照：单行 44px
  await openRoute(page, '/sandbox?civ=Franks', '.cbo-more-buildings', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  const desk = await page.locator('.cbo-more-buildings > summary').evaluate((sum) => {
    const r = sum.getBoundingClientRect();
    const note = sum.querySelector<HTMLElement>('.cbo-more-buildings-note')!.getBoundingClientRect();
    const chev = sum.querySelector<HTMLElement>('.sbx-fold-chevron')!.getBoundingClientRect();
    return { height: r.height, noteSameRow: Math.abs((note.top + note.height / 2) - (chev.top + chev.height / 2)) <= 4 };
  });
  expect(desk.height).toBeGreaterThanOrEqual(44);
  expect(desk.height).toBeLessThanOrEqual(48);
  expect(desk.noteSameRow).toBe(true);
});

test('sandbox target age cards keep card radius, soft fill & inset bottom accent line', async ({ page }) => {
  await openRoute(page, '/sandbox?civ=Franks', '.cbo-age-seg', { viewport: { width: 1280, height: 900 }, theme: 'dark', waitFonts: true });
  const card = await page.locator('.cbo-age-seg .agep-radio.is-on').evaluate((el) => {
    const s = getComputedStyle(el);
    return { radius: parseFloat(s.borderTopLeftRadius), shadow: s.boxShadow, minH: parseFloat(s.minHeight), dotContent: getComputedStyle(el, '::after').content };
  });
  expect(card.radius).toBe(18);
  expect(card.minH).toBeGreaterThanOrEqual(52);
  expect(card.shadow).not.toBe('none');
  expect(card.dotContent).not.toBe('none');
});

test('sandbox civ picker removes placeholder circle and keeps stable width across civ toggle', async ({ browser }) => {
  // 360/390 map layout: generic full row + 2x2 named maps, 36x36 imgs & nomad sublabel
  for (const vp of [{ width: 1280, height: 900 }, { width: 390, height: 844 }, { width: 360, height: 800 }] as const) {
    await withIsolatedPage(browser, async (page) => {
      await openRoute(page, '/sandbox', '[data-testid="sbx-reading-tabs"]', { viewport: vp, theme: 'light', waitFonts: true });
      await page.getByTestId('sbx-edit-config-btn').click();
      await expect(page.locator('#bociv')).toBeVisible();
      await expect(page.locator('#bociv .cp-noico')).toHaveCount(0);
      if (vp.width <= 390) {
        await expect(page.getByTestId('sbx-map-opt-nomad')).toContainText('1v1 算至首民');
        const imgSizes = await page.locator('[data-testid="sandbox-map-group"] .sbx-map-thumb img').evaluateAll((els) =>
          els.map((el) => {
            const r = el.getBoundingClientRect();
            return { w: Math.round(r.width), h: Math.round(r.height) };
          }),
        );
        expect(imgSizes.length).toBeGreaterThanOrEqual(4);
        for (const s of imgSizes) {
          expect(s.w).toBe(36);
          expect(s.h).toBe(36);
        }
      }
      const wEmpty = (await page.locator('#bociv').boundingBox())!.width;
      await pickCiv(page, '#bociv', 'Franks');
      const wFranks = (await page.locator('#bociv').boundingBox())!.width;
      expect(Math.abs(wFranks - wEmpty), `bociv width jump @${vp.width}: ${wEmpty} -> ${wFranks}`).toBeLessThanOrEqual(0.5);
      await expectNoHorizontalOverflow(page, `sandbox bociv Franks @${vp.width}`);
      await page.getByRole('button', { name: '清除当前文明，恢复通用预览' }).click();
      const wBack = (await page.locator('#bociv').boundingBox())!.width;
      expect(Math.abs(wBack - wEmpty), `bociv width restore @${vp.width}: ${wEmpty} -> ${wBack}`).toBeLessThanOrEqual(0.5);
    });
  }
});

test('default preview clean URL, zero mapModel cold load, result tweak 25->26 & error/mode isolation (issue 2620)', async ({ browser }) => {
  await withIsolatedPage(browser, async (p) => {
    const modelReqs: string[] = [];
    p.on('request', (req) => {
      if (/\/mapModel-.*\.js(\?|$)/.test(req.url())) modelReqs.push(req.url());
    });
    await p.goto('./#/sandbox');
    await expect(p.getByTestId('sbx-default-preview-badge')).toContainText('默认基准方案', { timeout: 20_000 });
    await expect(p).toHaveURL(/#\/sandbox$/);
    await expect(p.getByTestId('sbx-cf-tab-badge')).toHaveText('0/3');
    expect(modelReqs).toEqual([]);

    // Active reading (select step) keeps clean URL
    await p.getByTestId('sbx-tab-steps').click();
    await p.locator('button.tl-step').nth(4).click();
    await expect(p).toHaveURL(/#\/sandbox$/);

    // Active result tweak 25 -> 26 writes v=1&ov=fv%3A26, clears old step, updates castle arrival
    await p.getByTestId('cbo-overrides-toggle').click();
    await p.getByRole('button', { name: '点封建村民增加' }).click();
    await expect(p).toHaveURL(/v=1&ov=fv%3A26/, { timeout: 15_000 });
    await expect(p).not.toHaveURL(/step=/);
    await expect(p.getByTestId('sbx-default-preview-badge')).toHaveCount(0);
    await expect(p.locator('.sbx-kpi-grid')).toContainText('18:20.7');
  });

  // ?v=2&bo=scouts-18 keeps version error; ?mode=custom stays on form
  await withIsolatedPage(browser, async (p) => {
    await p.goto('./#/sandbox?v=2&bo=scouts-18');
    await expect(p.locator('.cbo-layout')).toBeVisible({ timeout: 20_000 });
    await expect(p.getByTestId('sbx-reading-tabs')).toHaveCount(0);
    await p.goto('./#/sandbox?mode=custom');
    await expect(p.locator('.cbo-layout')).toBeVisible();
    await expect(p.getByTestId('sbx-reading-tabs')).toHaveCount(0);
  });

  // External deep link explicit step=5 preserved
  await withIsolatedPage(browser, async (p) => {
    await p.goto('./#/sandbox?v=1&civ=Franks&step=5');
    await expect(p.getByTestId('sbx-tab-steps')).toHaveAttribute('aria-selected', 'true', { timeout: 20_000 });
    await expect(p).toHaveURL(/step=5/);
  });
});

test('sandbox pending map switch preserves Franks across same-frame rAF ordering (issue 2624)', async ({ browser }) => {
  test.setTimeout(60_000);
  const runCase = async (order: 'model-before-raf' | 'raf-before-model') => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    try {
      await page.clock.install();
      let releaseArabia: (() => void) | null = null;
      await page.route(/\/mapModel-arabia-1v1-.*\.js(\?|$)/, async (route) => {
        const fetched = await route.fetch();
        await new Promise<void>((res) => { releaseArabia = res; });
        await route.fulfill({ response: fetched });
      });
      await page.goto('./#/sandbox?mode=custom', { waitUntil: 'domcontentloaded' });
      await page.locator('#bociv').waitFor();

      // 触发阿拉伯慢请求
      await page.getByRole('button', { name: /阿拉伯/ }).first().click();
      await expect.poll(() => Boolean(releaseArabia)).toBe(true);

      // 打开文明选择器，时钟暂停下一帧后选法兰克
      await page.locator('#bociv').click();
      const panel = page.locator('.cp-panel');
      await expect(panel).toBeVisible();
      await panel.locator('.cp-q').fill('Franks');
      const option = panel.locator('[role="option"][data-civ="Franks"]');
      await expect(option).toBeVisible();
      await page.clock.pauseAt(Date.now() + 1000);

      await option.click();
      await expect(page).toHaveURL(/#\/sandbox\?mode=custom&civ=Franks$/);
      await expect(page.locator('#bociv')).toHaveAttribute('data-value', 'Franks');

      if (order === 'model-before-raf') {
        releaseArabia!();
        await new Promise((res) => setTimeout(res, 100));
        await page.clock.runFor(200);
      } else {
        await page.clock.runFor(100);
        releaseArabia!();
        await new Promise((res) => setTimeout(res, 100));
        await page.clock.runFor(200);
      }

      await expect(page).toHaveURL(/civ=Franks/);
      await expect(page).toHaveURL(/map=arabia/);
      await expect(page.locator('#bociv')).toHaveAttribute('data-value', 'Franks');
    } finally {
      await context.close();
    }
  };

  for (let i = 0; i < 3; i += 1) {
    await runCase('model-before-raf');
  }
  await runCase('raf-before-model');
});

test('header sandbox link isolates bare entry, back restores dirty edit & Tab 4, retryable lazy chunks & cold cancel focus (issue 2620)', async ({ browser }) => {
  test.setTimeout(90_000);
  const headerSandbox = (p: import('@playwright/test').Page) => p.locator('header a[href="#/sandbox"]').first();

  // P1-1: 未预热会话从多类带参/错链点击页眉「沙盘」切到裸地址均隔离旧条件与错误，且后退恢复原条目
  for (const src of ['#/sandbox?civ=Franks', '#/sandbox?map=arena', '#/sandbox?v=1&civ=Franks&step=5', '#/sandbox?v=2&bo=scouts-18']) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const p = await ctx.newPage();
    try {
      await p.goto(`./${src}`, { waitUntil: 'domcontentloaded' });
      if (src.includes('v=1')) await expect(p.locator('#cbo-result-heading')).toBeVisible({ timeout: 15_000 });
      else if (src.includes('v=2')) await expect(p.locator('[data-testid="cbo-opening-decode-error"], .cbo-map-err, .cbo-notice, [role="alert"]').first()).toBeVisible({ timeout: 15_000 });
      else await expect(p.locator('#bociv')).toBeVisible({ timeout: 15_000 });

      await headerSandbox(p).click();
      await expect(p).toHaveURL(/#\/sandbox$/);
      await expect(p.getByTestId('sbx-default-preview-badge')).toBeVisible({ timeout: 15_000 });
      await expect(p.locator('.cbo')).toHaveAttribute('data-civ', 'Generic');
      await expect(p.locator('#cbo-result-heading')).toContainText('通用文明');
      await expect(p.locator('.cbo-result')).not.toHaveClass(/is-stale/);
      await expect(p.locator('.cbo-result-head button', { hasText: '复制链接' })).toBeEnabled();
      await expect(p.locator('[data-testid="cbo-opening-decode-error"]')).toHaveCount(0);

      await p.goBack();
      if (src.includes('Franks')) await expect(p.locator('.cbo')).toHaveAttribute('data-civ', 'Franks', { timeout: 15_000 });
      else if (src.includes('arena')) await expect(p).toHaveURL(/map=arena/);
      else if (src.includes('v=2')) await expect(p).toHaveURL(/v=2/);
    } finally {
      await ctx.close();
    }
  }

  // P1-1: 裸进 -> 错链 -> 后退回裸地址清除版本错误
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const p = await ctx.newPage();
    try {
      await p.goto('./#/sandbox', { waitUntil: 'domcontentloaded' });
      await expect(p.getByTestId('sbx-default-preview-badge')).toBeVisible({ timeout: 15_000 });
      await p.goto('./#/sandbox?v=2&bo=scouts-18', { waitUntil: 'domcontentloaded' });
      await expect(p.locator('[role="alert"]').first()).toBeVisible({ timeout: 15_000 });
      await p.goBack();
      await expect(p).toHaveURL(/#\/sandbox$/);
      await expect(p.getByTestId('sbx-default-preview-badge')).toBeVisible({ timeout: 15_000 });
      await expect(p.locator('[data-testid="cbo-opening-decode-error"]')).toHaveCount(0);
      await expect(p.locator('.cbo-result-head button', { hasText: '复制链接' })).toBeEnabled();
    } finally {
      await ctx.close();
    }
  }

  // P1-2: 仅中断第一次目标分包请求，重试真实发出第 2 次请求并恢复可用面板/弹窗，主结果全程保留
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const p = await ctx.newPage();
    try {
      let cfReqs = 0;
      let duelReqs = 0;
      await p.route(/\/SandboxCounterfactualTab-.*\.js(\?|$)/, async (route) => {
        cfReqs += 1;
        if (cfReqs === 1) await route.abort('failed');
        else await route.continue();
      });
      await p.route(/\/SandboxDuelExportModal-.*\.js(\?|$)/, async (route) => {
        duelReqs += 1;
        if (duelReqs === 1) await route.abort('failed');
        else await route.continue();
      });
      await p.goto('./#/sandbox', { waitUntil: 'domcontentloaded' });
      await expect(p.locator('#cbo-result-heading')).toBeVisible({ timeout: 15_000 });

      await p.getByTestId('sbx-tab-counterfactual').click();
      await expect(p.getByTestId('sbx-cf-load-error')).toBeVisible({ timeout: 10_000 });
      await expect(p.locator('#cbo-result-heading')).toBeVisible();
      await p.getByTestId('sbx-cf-retry-btn').click();
      await expect(p.getByTestId('sbx-cf-panel')).toBeVisible({ timeout: 15_000 });
      expect(cfReqs).toBeGreaterThanOrEqual(2);

      await p.locator('.cbo-result-head button', { hasText: '送入单位 PK' }).click();
      await expect(p.getByTestId('sbx-duel-load-error')).toBeVisible({ timeout: 10_000 });
      await expect(p.locator('#cbo-result-heading')).toBeVisible();
      await expect(p.locator('.cbo-load-error')).toHaveCount(0);
      await p.getByTestId('sbx-duel-retry-btn').click();
      await expect(p.getByTestId('sde-modal')).toBeVisible({ timeout: 15_000 });
      expect(duelReqs).toBeGreaterThanOrEqual(2);
      await p.keyboard.press('Escape');
      await expect(p.getByTestId('sde-modal')).toHaveCount(0);
    } finally {
      await ctx.close();
    }
  }

  // P2-1: 后退恢复编辑态（食物 300）与第 4 主 Tab
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const p = await ctx.newPage();
    try {
      await p.goto('./#/sandbox?v=1&civ=Franks', { waitUntil: 'domcontentloaded' });
      await expect(p.locator('#cbo-result-heading')).toBeVisible({ timeout: 15_000 });
      await p.getByTestId('sbx-edit-config-btn').click();
      const foodInput = p.getByTestId('cbo-start-input-food');
      await foodInput.fill('300');
      await expect(foodInput).toHaveValue('300');
      await headerSandbox(p).click();
      await expect(p.getByTestId('sbx-default-preview-badge')).toBeVisible({ timeout: 15_000 });
      await p.goBack();
      await expect(p.getByTestId('cbo-start-input-food')).toHaveValue('300', { timeout: 15_000 });
    } finally {
      await ctx.close();
    }
  }
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const p = await ctx.newPage();
    try {
      await p.goto('./#/sandbox?v=1&civ=Franks', { waitUntil: 'domcontentloaded' });
      await expect(p.locator('#cbo-result-heading')).toBeVisible({ timeout: 15_000 });
      await p.getByTestId('sbx-tab-counterfactual').click();
      await expect(p.getByTestId('sbx-tab-counterfactual')).toHaveAttribute('aria-selected', 'true');
      await headerSandbox(p).click();
      await expect(p.getByTestId('sbx-default-preview-badge')).toBeVisible({ timeout: 15_000 });
      await p.goBack();
      await expect(p.getByTestId('sbx-tab-counterfactual')).toHaveAttribute('aria-selected', 'true', { timeout: 15_000 });
    } finally {
      await ctx.close();
    }
  }

  // P2-2: 暂停规划器分包期间用 Enter 点「改为手动配置」，放行后焦点落在 #bociv
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const p = await ctx.newPage();
    try {
      let releasePlanner: (() => void) | null = null;
      await p.route(/\/CustomBuildPlanner-.*\.js(\?|$)/, async (route) => {
        const fetched = await route.fetch();
        await new Promise<void>((res) => { releasePlanner = res; });
        await route.fulfill({ response: fetched });
      });
      await p.goto('./#/sandbox', { waitUntil: 'domcontentloaded' });
      const cancelBtn = p.locator('[data-testid="sbx-auto-preview-manual-btn"]');
      await expect(cancelBtn).toBeVisible({ timeout: 10_000 });
      await cancelBtn.focus();
      await p.keyboard.press('Enter');
      await expect.poll(() => Boolean(releasePlanner)).toBe(true);
      releasePlanner!();
      await expect(p.locator('#bociv')).toBeFocused({ timeout: 15_000 });
      await expect(p).toHaveURL(/#\/sandbox$/);
      await expect(p.locator('#cbo-result-heading')).toHaveCount(0);
    } finally {
      await ctx.close();
    }
  }
});
