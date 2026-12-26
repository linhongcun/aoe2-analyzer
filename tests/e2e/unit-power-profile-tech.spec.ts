import {
  applyTheme,
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  expectTouchTargets,
  nextFrames,
  openCounterDetails,
  openRoute,
  pickCiv,
  test,
  withIsolatedPage,
  type Page,
} from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

const modeBtn = (page: Page, name: '基础属性' | '文明加成' | '帝王满科技') =>
  page.locator('#unit-core [role="radiogroup"][aria-label="属性视图模式"]').getByRole('radio', { name, exact: true });

async function pickOpenCiv(page: Page, civEn: string): Promise<void> {
  const panel = page.locator('.cp-panel');
  await expect(panel).toBeVisible();
  await panel.locator('.cp-q').fill(civEn);
  await panel.locator(`[role="option"][data-civ="${civEn}"]`).click();
  await expect(panel).toHaveCount(0);
}

test('four civ entry paths trigger one-shot full-tech with zero intermediate history', async ({ page }) => {
  const triggerEntries: Array<{ name: string; trigger: (p: Page) => Promise<void> }> = [
    { name: 'chapter-bar', trigger: (p) => pickCiv(p, '#unitciv', 'Franks') },
    {
      name: 'config-guide',
      trigger: async (p) => {
        await p.locator('[data-t="unit-core-config-civ-guide"]').click();
        await pickOpenCiv(p, 'Franks');
      },
    },
    {
      name: 'garrison-guide',
      trigger: async (p) => {
        await p.locator('#unit-garrison').getByRole('button', { name: '选择文明' }).click();
        await pickOpenCiv(p, 'Franks');
      },
    },
    {
      name: 'reverse-counter-guide',
      trigger: async (p) => {
        await openCounterDetails(p);
        await p.locator('#unit-reverse-counters [data-reverse-row] [data-t="reverse-counter-pk"]').first().click();
        await p.locator('#unit-reverse-counters').getByRole('button', { name: '选择本单位文明' }).click();
        await pickOpenCiv(p, 'Franks');
      },
    },
  ];

  for (const entry of triggerEntries) {
    await openRoute(page, '/units', '#units', { viewport: { width: 1280, height: 900 } });
    await page.evaluate(() => {
      window.location.hash = '#/unit/569';
    });
    await expect(page.locator('[data-t="unit-core-config-guide"]')).toContainText(
      '首次选定可训练文明后，直接显示帝王满科技。也可切回基础属性或自选科技。',
    );
    await expect(page.locator('[data-t="unit-radar-cond-hint"]')).toHaveText(
      '科技条件不同。选择可训练文明后，将按帝王满科技比较。',
    );
    const lenBefore = await page.evaluate(() => window.history.length);
    await entry.trigger(page);
    await expect(page, `${entry.name} 应一次性落至满科技地址`).toHaveURL(/#\/unit\/569\/Franks\/4\/39,67,68,75,80,81,82/);
    const lenAfter = await page.evaluate(() => window.history.length);
    expect(lenAfter, `${entry.name} 不应产生多余中间历史`).toBe(lenBefore);
    await expect(page.locator('[data-t="unit-peer-condition"]')).toContainText('法兰克 · 帝王满科技');
    await expect(page.locator('[data-t="unit-peer-condition"]')).toContainText('同类帝王满科技');
    await expect(page.locator('[data-t="radar-high-list"]')).toContainText('视野 +45.44%');
    await expect(page.locator('[data-t="radar-low-list"]')).toContainText('近甲 −25.49%');
    await expect(page.locator('[data-t="unit-share-card"]')).toBeVisible();
    await page.goBack();
    await expect(page, `${entry.name} 一步回退应回到目录`).toHaveURL(/#\/units/);
  }
});

test('comparable vs non-comparable visibility, legacy links, clear-repick and screen-reader text', async ({ page }) => {
  await openRoute(page, '/unit/569', '#unit-core .ud-radar', { viewport: { width: 1280, height: 900 }, theme: 'dark', waitFonts: true });
  await expect(page.locator('[data-t="unit-radar-flags"]')).toHaveCount(0);
  await expect(page.locator('#unit-core .ud-peer-diff-block')).toHaveCount(0);
  const bareAria = await page.locator('[data-t="unit-radar-svg"]').getAttribute('aria-label');
  expect(bareAria).toContain('未指定文明 · 基础属性 · 未计文明加成');
  expect(bareAria).not.toMatch(/低于同类|高于同类|−70\.20%|−25\.49%|较同类均值/);

  // Cold open legacy ?civ= stays base and hides peer diffs
  await openRoute(page, '/unit/569?civ=Franks', '#unit-core .ud-radar', { viewport: { width: 390, height: 844 }, theme: 'light', waitFonts: true });
  await expect(modeBtn(page, '基础属性')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('[data-t="unit-radar-cond-hint"]')).toHaveText('科技条件不同。切换至「帝王满科技」可查看同类差值。');
  await expect(page.locator('[data-t="unit-peer-condition-diff-note"]')).toContainText('科技条件不同');
  await expect(page.locator('#unit-core .ud-peer-diff-block')).toHaveCount(0);
  await expect(page.locator('[data-stat="ma"] .ud-peer-bar-fill')).not.toHaveClass(/is-low/);

  // Civ bonus HP 192 still NOT comparable
  await openRoute(page, '/unit/569/Franks/4/', '#unit-core .ud-radar', { viewport: { width: 1280, height: 900 }, theme: 'light', waitFonts: true });
  await expect(page.locator('[data-stat="hp"] .ud-stat-val .num').first()).toHaveText('192');
  await expect(page.locator('[data-t="unit-peer-condition"]')).toContainText('法兰克 · 帝王时代 · 文明加成 · 已选 0 项');
  await expect(page.locator('[data-t="unit-radar-flags"]')).toHaveCount(0);
  await expect(page.locator('#unit-core .ud-peer-diff-block')).toHaveCount(0);

  // Custom 2 techs preserves self deltas while hiding peer diffs
  await openRoute(page, '/unit/569/Franks/4/67,81', '#unit-core .ud-radar', { viewport: { width: 360, height: 800 }, theme: 'dark', waitFonts: true });
  await expect(page.locator('[data-t="unit-peer-condition"]')).toContainText('法兰克 · 帝王时代 · 自选科技 · 已选 2 项');
  await expect(page.locator('[data-stat="ma"] .ud-peer-self-line')).toHaveText('较基础 +1');
  await expect(page.locator('[data-stat="ma"] .ud-peer-diff-block')).toHaveCount(0);

  // Fresh visit to /unit/569: auto-full on first pick, then manual back to base and re-pick stays base
  await openRoute(page, '/units', '#units', { viewport: { width: 1280, height: 900 } });
  await page.evaluate(() => {
    window.location.hash = '#/unit/569';
  });
  await expect(page.locator('[data-t="unit-core-config-guide"]')).toContainText('首次选定可训练文明后');
  await pickCiv(page, '#unitciv', 'Franks');
  await expect(page).toHaveURL(/#\/unit\/569\/Franks\/4\/39,67,68,75,80,81,82/);
  await modeBtn(page, '基础属性').click();
  await expect(page).toHaveURL(/#\/unit\/569\?civ=Franks/);
  await expect(page.locator('#unit-core .ud-peer-diff-block')).toHaveCount(0);
  await pickCiv(page, '#unitciv', 'Byzantines');
  await expect(page).toHaveURL(/#\/unit\/569\?civ=Byzantines/);
  await expect(modeBtn(page, '基础属性')).toHaveAttribute('aria-checked', 'true');

  // Empty full-set Armenians ram comparable vs civ-bonus
  await openRoute(page, '/unit/422/Armenians/4/?preset=full', '#unit-core .ud-radar', { viewport: { width: 1280, height: 900 }, theme: 'dark' });
  await expect(page.locator('[data-t="unit-peer-condition"]')).toContainText('亚美尼亚 · 帝王满科技');
  await expect(page.locator('[data-stat="ma"]')).toContainText('点差 −1.28');
  await expect(page.locator('[data-stat="ma"]')).toContainText('含负值，仅看原值与点差');

  await openRoute(page, '/unit/422/Armenians/4/', '#unit-core .ud-radar', { viewport: { width: 1280, height: 900 }, theme: 'dark' });
  await expect(page.locator('[data-t="unit-radar-flags"]')).toHaveCount(0);
  await expect(page.locator('[data-stat="ma"]')).toContainText('含负值，不算比例');
  await expect(page.locator('[data-stat="ma"]')).not.toContainText('点差');

  // True zero center without low flag on 531 base
  await openRoute(page, '/unit/531', '#unit-core .ud-radar', { viewport: { width: 360, height: 800 }, theme: 'dark' });
  await expect(page.locator('[data-radar-vertex="pa"][data-radar-zero="true"]')).toHaveCount(1);
  await expect(page.locator('[data-t="unit-radar-flags"]')).toHaveCount(0);
  await expect(page.locator('[data-stat="pa"] .ud-peer-diff-block')).toHaveCount(0);
});

test('restricted civ, no-table units, insufficient samples and delayed trees recovery/race', async ({ page, browser }) => {
  await openRoute(page, '/unit/569?civ=Aztecs', '#unit-core .ud-radar', { viewport: { width: 360, height: 800 }, theme: 'light' });
  await expect(page.locator('[data-t="unit-core-cannot-train"]')).toContainText('阿兹特克无法训练游侠，当前显示基础属性。');
  await expect(page.locator('[data-t="unit-radar-cond-hint"]')).toHaveText('科技条件不同。请先切换可用文明。');
  await expect(page.locator('[data-t="unit-peer-condition"]')).toContainText('当前基础属性 · 未计文明加成');

  for (const id of [83, 13, 545]) {
    await openRoute(page, `/unit/${id}`, '#unit-core .ud-peer-cell', { viewport: { width: 360, height: 800 } });
    await expect(page.locator('[data-t="unit-radar-no-table"]')).toHaveText('暂无同类对照表，仅列本单位读数与变化。');
    await expect(page.locator('button.ud-peer-cell')).toHaveCount(0);
  }

  await openRoute(page, '/unit/125/Franks/4/230,231,252', '#unit-core .ud-radar', { viewport: { width: 390, height: 844 } });
  await expect(page.locator('[data-t="unit-peer-condition"]')).toContainText('法兰克 · 帝王满科技');
  await expect(page.locator('[data-t="radar-high-list"]')).toContainText('视野 +27.07%');
  for (const key of ['dps', 'atk'] as const) {
    await expect(page.locator(`[data-stat="${key}"] .ud-peer-state-note`)).toContainText('1 个有效单位');
    await expect(page.locator(`[data-stat="${key}"] .ud-peer-state-note`)).toContainText('不足 3 个，不作比较');
  }

  // Delayed trees in isolated context: first pick Franks -> fail -> retry -> commits full-tech
  const failCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const failErrors: string[] = [];
  try {
    const p = await failCtx.newPage();
    p.on('pageerror', (e) => failErrors.push(String(e)));
    p.on('console', (msg) => {
      if (msg.type() === 'error') failErrors.push(msg.text());
    });
    let phase: 'hold' | 'fail' | 'pass' = 'hold';
    let releaseHold!: () => void;
    const hold = new Promise<void>((resolve) => (releaseHold = resolve));
    await p.route(/\/assets\/trees-[^/]+\.js(?:\?.*)?$/, async (route) => {
      if (phase === 'hold') await hold;
      if (phase === 'fail') return route.abort();
      return route.continue();
    });
    await openRoute(p, '/unit/569', '#unit-core .ud-peer-cell', { viewport: { width: 1280, height: 900 } });
    await pickCiv(p, '#unitciv', 'Franks');
    await expect(p.locator('[data-t="unit-core-mode-pill"]')).toHaveText('待恢复');
    await expect(p.locator('[data-t="unit-core-trees-loading"]')).toContainText('正在读取科技树，先显示基础属性。');
    phase = 'fail';
    releaseHold();
    await expect(p.locator('[data-t="unit-core-trees-retry"]')).toBeVisible();
    phase = 'pass';
    await p.locator('[data-t="unit-core-trees-retry"]').click();
    await expect(p).toHaveURL(/#\/unit\/569\/Franks\/4\/39,67,68,75,80,81,82/);
    await expect(p.locator('[data-t="unit-peer-condition"]')).toContainText('法兰克 · 帝王满科技');
    const expectedNoise = /Failed to load resource|net::ERR_FAILED|dynamically imported module/;
    expect(failErrors.filter((e) => !expectedNoise.test(e))).toEqual([]);
  } finally {
    await failCtx.close();
  }

  // Race in isolated context: switch chariot forms while trees are held
  await withIsolatedPage(
    browser,
    async (p) => {
      let phase: 'hold' | 'pass' = 'hold';
      let releaseHold!: () => void;
      const hold = new Promise<void>((resolve) => (releaseHold = resolve));
      await p.route(/\/assets\/trees-[^/]+\.js(?:\?.*)?$/, async (route) => {
        if (phase === 'hold') await hold;
        return route.continue();
      });
      await openRoute(p, '/unit/1759', '#unit-core', { viewport: { width: 1280, height: 900 } });
      await p.evaluate(() => {
        window.location.hash = '#/unit/1738';
        window.location.hash = '#/unit/1740';
        window.location.hash = '#/unit/1761';
      });
      phase = 'pass';
      releaseHold();
      await expect(p).toHaveURL(/#\/unit\/1761/);
      await expect(p.locator('[data-t="unit-peer-condition"]')).toContainText('基础属性 · 未计文明加成');
      await expect(p.locator('[data-weapon="ranged"]')).toHaveAttribute('aria-current', 'page');
    },
    { width: 1280, height: 900 },
  );
});

test('sample modal traps Tab only across visible controls, updates KPIs and restores focus', async ({ page, browser }) => {
  await openRoute(page, '/unit/569/Franks/4/39,67,68,75,80,81,82', 'button.ud-peer-cell[data-stat="ma"]', {
    viewport: { width: 1280, height: 900 },
    theme: 'dark',
  });
  const maCell = page.locator('button.ud-peer-cell[data-stat="ma"]');
  await maCell.click();
  const modal = page.locator('[data-t="unit-peer-sample-modal"]');
  await expect(modal).toBeVisible();
  await expect(modal.locator('.ud-modal-kpi')).toHaveCount(4);
  await expect(modal.locator('[data-t="unit-modal-condition"]')).toContainText('法兰克 · 帝王满科技');

  // Press Tab repeatedly with all <details> collapsed: focus must NEVER enter collapsed links
  for (let i = 0; i < 12; i += 1) {
    await page.keyboard.press('Tab');
    const inClosedDetails = await page.evaluate(() => {
      const active = document.activeElement;
      if (!active) return false;
      const closed = active.closest('details:not([open])');
      return Boolean(closed && !(active.tagName === 'SUMMARY' && active.parentElement === closed));
    });
    expect(inClosedDetails, `第 ${i + 1} 次 Tab 不得落入折叠项内部隐藏链接`).toBe(false);
  }

  // Shift+Tab from close button wraps to last visible focusable (last summary), not hidden link
  await modal.locator('.ud-modal-close').focus();
  await page.keyboard.press('Shift+Tab');
  const wrappedTag = await page.evaluate(() => document.activeElement?.tagName);
  expect(wrappedTag).toBe('SUMMARY');

  // Expand a <details> and verify its link becomes focusable via Tab
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  const expandedTag = await page.evaluate(() => document.activeElement?.tagName);
  expect(['A', 'SUMMARY', 'BUTTON']).toContain(expandedTag);

  await page.keyboard.press('Escape');
  await expect(modal).toHaveCount(0);
  await expect(maCell).toBeFocused();

  // Custom 2-tech modal: 3 KPIs, no "较均值", touch close restores focus
  await withIsolatedPage(
    browser,
    async (touchPage) => {
      await openRoute(touchPage, '/unit/569/Franks/4/67,81', 'button.ud-peer-cell[data-stat="ma"]');
      const touchCell = touchPage.locator('button.ud-peer-cell[data-stat="ma"]');
      await touchCell.tap();
      const touchModal = touchPage.locator('[data-t="unit-peer-sample-modal"]');
      await expect(touchModal).toBeVisible();
      await expect(touchModal.locator('.ud-modal-kpi')).toHaveCount(3);
      await expect(touchModal).not.toContainText('较均值');
      await expect(touchModal.locator('[data-t="unit-modal-condition"]')).toContainText('科技条件不同，不显示同类差值。');
      await touchModal.locator('.ud-modal-close').tap();
      await expect(touchModal).toHaveCount(0);
      await expect(touchCell).toBeFocused();
    },
    { width: 360, height: 800 },
    { isMobile: true, hasTouch: true },
  );
});

test('responsive themes, axe cleanliness and downstream tool handoff stay intact', async ({ page }) => {
  await openRoute(page, '/unit/569/Franks/4/39,67,68,75,80,81,82', '#unit-core .ud-radar', {
    viewport: { width: 1280, height: 900 },
    theme: 'light',
    waitFonts: true,
  });
  await expectAxeClean(page, { include: '#unit-core', tags: AXE_TAGS, label: '满科技可比画像 axe' });
  await expectTouchTargets(page, '#unit-core', '满科技可比画像触区');
  for (const theme of ['light', 'dark'] as const) {
    await applyTheme(page, theme);
    for (const [w, h] of [[1280, 900], [390, 844], [360, 800]] as const) {
      await page.setViewportSize({ width: w, height: h });
      await nextFrames(page, 2);
      await expectNoHorizontalOverflow(page, `${theme}@${w} 满科技溢出`);
      await expectNoWrappedNums(page, '#unit-core', `${theme}@${w} 满科技数字折行`);
    }
  }

  // Downstream handoff from custom 2 techs
  await openRoute(page, '/unit/569/Franks/4/67,81', '#unit-core .ud-radar', { viewport: { width: 1280, height: 900 } });
  const prodHref = await page.locator('a[href*="/production?civ=Franks"]').first().getAttribute('href');
  expect(prodHref).toContain('civ=Franks');
  expect(prodHref).toContain('age=4');
  expect(prodHref).toMatch(/techs=(?:&|$)/);
  const duelHref = await page.locator('a[href*="/duel"]').first().getAttribute('href');
  expect(duelHref).toBeTruthy();

  await page.locator('[data-t="unit-core-open-sim"]').click();
  await expect(page).toHaveURL(/#\/simulator\?u=569&civ=Franks&age=4&techs=67,81$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/unit\/569\/Franks\/4\/67,81$/);

  // P1-2 + R2 P2: unchecking the last custom tech exports explicit empty techs & keeps reset enabled
  await openRoute(page, '/unit/569/Franks/4/67', '[data-core-tech="67"]', { viewport: { width: 1280, height: 900 } });
  await page.locator('[data-core-tech="67"]').click();
  await expect(page).toHaveURL(/#\/unit\/569\/Franks\/4\/$/);
  await expect(page.locator('[data-t="unit-aside-duel"]')).toHaveAttribute('href', /a=569\.Franks\.4\.&m=1/);
  await expect(page.locator('[data-t="unit-aside-sim"]')).toHaveAttribute('href', /techs=(?:&|$)/);
  await expect(page.locator('[data-t="unit-core-reset"]')).toBeEnabled();
  // Same-history return keeps explicit empty custom techs
  await page.locator('[data-t="unit-aside-sim"]').click();
  await expect(page).toHaveURL(/#\/simulator\?u=569&civ=Franks&age=4&techs=$/);
  await page.goBack();
  await expect(page.locator('[data-t="unit-aside-duel"]')).toHaveAttribute('href', /a=569\.Franks\.4\.&m=1/);
  // Reset restores .f
  await page.locator('[data-t="unit-core-reset"]').click();
  await expect(page.locator('[data-t="unit-aside-duel"]')).toHaveAttribute('href', /a=569\.Franks\.4\.f&m=1/);
  // Civ roundtrip Franks -> Huns -> Franks after unchecking last tech must NOT revive stale empty custom (issue 2619 R1 P1)
  await openRoute(page, '/unit/569/Franks/4/67', '[data-core-tech="67"]', { viewport: { width: 1280, height: 900 } });
  await page.locator('[data-core-tech="67"]').click();
  await expect(page.locator('[data-t="unit-aside-duel"]')).toHaveAttribute('href', /a=569\.Franks\.4\.&m=1/);
  await pickCiv(page, '#unitciv', 'Huns');
  await expect(page.locator('[data-t="unit-aside-duel"]')).toHaveAttribute('href', /a=569\.Huns\.4\.f&m=1/);
  await pickCiv(page, '#unitciv', 'Franks');
  await expect(page.locator('[data-t="unit-aside-duel"]')).toHaveAttribute('href', /a=569\.Franks\.4\.f&m=1/);
  // Explicit civ-bonus click after unchecking also restores .f
  await page.locator('[data-core-tech="67"]').click();
  await expect(page.locator('[data-t="unit-aside-duel"]')).toHaveAttribute('href', /a=569\.Franks\.4\.67&m=1/);
  await page.locator('[data-core-tech="67"]').click();
  await expect(page.locator('[data-t="unit-aside-duel"]')).toHaveAttribute('href', /a=569\.Franks\.4\.&m=1/);
  await modeBtn(page, '文明加成').click();
  await expect(page.locator('[data-t="unit-aside-duel"]')).toHaveAttribute('href', /a=569\.Franks\.4\.f&m=1/);

  // Legacy %2C encoded tech segment redirects cleanly without unknown-tech error (issue 2619 P2-2)
  await openRoute(page, '/unit/569/Franks/4/67%2C68?tab=sim', '#simwork .simtab', { viewport: { width: 1280, height: 900 } });
  await expect(page).toHaveURL(/#\/simulator\?u=569&civ=Franks&age=4&techs=67,68$/);
  await expect(page.locator('#simwork')).not.toContainText('未知科技');

  await openRoute(page, '/simulator', '#simwork .simtab', { viewport: { width: 1280, height: 900 } });
  await expect(page).toHaveURL(/#\/simulator$/);
});

test('manual mode switch while trees pending or failed preserves civ and full-tech intent', async ({ browser }) => {
  const runCase = async (mode: 'hold' | 'fail', clickTarget: '帝王满科技' | '基础属性') => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const errors: string[] = [];
    try {
      const p = await ctx.newPage();
      p.on('pageerror', (e) => errors.push(String(e)));
      p.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(msg.text());
      });
      let phase: 'hold' | 'fail' | 'pass' = mode;
      let releaseHold!: () => void;
      const hold = new Promise<void>((resolve) => (releaseHold = resolve));
      await p.route(/\/assets\/trees-[^/]+\.js(?:\?.*)?$/, async (route) => {
        if (phase === 'hold') await hold;
        if (phase === 'fail') return route.abort();
        return route.continue();
      });
      await openRoute(p, '/unit/569', '#unit-core .ud-peer-cell', { viewport: { width: 1280, height: 900 } });
      await pickCiv(p, '#unitciv', 'Franks');
      await expect(p.locator('[data-t="unit-core-mode-pill"]')).toHaveText('待恢复');
      if (mode === 'fail') await expect(p.locator('[data-t="unit-core-trees-retry"]')).toBeVisible();
      await modeBtn(p, clickTarget).click();
      if (clickTarget === '帝王满科技') {
        await expect(p, `${mode} 切满档不应提前写空数组`).toHaveURL(/#\/unit\/569$/);
      } else {
        await expect(p, `${mode} 切基础应保留法兰克`).toHaveURL(/#\/unit\/569\?civ=Franks$/);
      }
      phase = 'pass';
      if (mode === 'hold') releaseHold();
      else await p.locator('[data-t="unit-core-trees-retry"]').click();
      if (clickTarget === '帝王满科技') {
        await expect(p).toHaveURL(/#\/unit\/569\/Franks\/4\/39,67,68,75,80,81,82/);
        await expect(p.locator('[data-stat="ma"] .ud-stat-val .num').first()).toHaveText('5');
        await expect(p.locator('[data-stat="pa"] .ud-stat-val .num').first()).toHaveText('7');
        await expect(p.locator('[data-stat="dps"] .ud-stat-val .num').first()).toHaveText('9.47');
        await expect(p.locator('[data-t="unit-peer-condition"]')).toContainText('法兰克 · 帝王满科技');
      } else {
        await expect(p).toHaveURL(/#\/unit\/569\?civ=Franks$/);
        await expect(p.locator('#unitciv')).toHaveAttribute('data-value', 'Franks');
        await expect(modeBtn(p, '基础属性')).toHaveAttribute('aria-checked', 'true');
        await expect(p.locator('[data-t="unit-peer-condition"]')).toContainText('法兰克 · 基础属性 · 未计文明加成');
        await expect(p.locator('#unit-core .ud-peer-diff-block')).toHaveCount(0);
      }
      const expectedNoise = /Failed to load resource|net::ERR_FAILED|dynamically imported module/;
      expect(errors.filter((e) => !expectedNoise.test(e))).toEqual([]);
    } finally {
      await ctx.close();
    }
  };
  await runCase('hold', '帝王满科技');
  await runCase('hold', '基础属性');
  await runCase('fail', '帝王满科技');
  await runCase('fail', '基础属性');
});

test('sample modal clears open state across unit history back and forward', async ({ page }) => {
  await openRoute(page, '/unit/83', '#unit-core .ud-peer-cell', { viewport: { width: 1280, height: 900 } });
  await page.evaluate(() => {
    window.location.hash = '#/unit/569/Franks/4/39,67,68,75,80,81,82';
  });
  const maCell = page.locator('button.ud-peer-cell[data-stat="ma"]');
  await expect(maCell).toBeVisible();
  await maCell.click();
  const modal = page.locator('[data-t="unit-peer-sample-modal"]');
  await expect(modal).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/#\/unit\/83/);
  await expect(modal).toHaveCount(0);
  await page.goForward();
  await expect(page).toHaveURL(/#\/unit\/569\/Franks\/4\/39,67,68,75,80,81,82/);
  await expect(modal).toHaveCount(0);
  expect(await page.evaluate(() => document.activeElement?.textContent ?? '')).not.toContain('关闭说明');
});

test('unit share card follows history, keeps unit note & restores focus after preview collapse', async ({ page }) => {
  await openRoute(page, '/unit/569', '[data-t="unit-share-card"]', { viewport: { width: 360, height: 800 }, theme: 'light' });
  const card = page.locator('[data-t="unit-share-card"]');
  await expect(page.locator('.ds-full > #unit-history + [data-t="unit-share-card"]')).toHaveCount(1);
  await expect(card.locator('#unit-share-title')).toHaveText('分享游侠资料');
  await expect(card.locator('#unit-share-desc')).toHaveText('详情链接不保存 PK 对手。分享对局请前往单位 PK。');
  const genBtn = card.getByRole('button', { name: '生成分享图' });
  const copyBtn = card.getByRole('button', { name: '复制页面链接' });
  await expect(genBtn).toHaveAttribute('aria-describedby', 'unit-share-desc');
  await expect(copyBtn).toHaveAttribute('aria-describedby', 'unit-share-desc');
  await expect(genBtn).toHaveCSS('border-radius', '999px');
  await expect(copyBtn).toHaveCSS('border-radius', '999px');
  await genBtn.scrollIntoViewIfNeeded();
  await genBtn.focus();
  await page.keyboard.press('Enter');
  await expect(card.locator('.share-preview img')).toBeVisible({ timeout: 10_000 });
  await expect(genBtn).toBeFocused();
  await card.getByRole('button', { name: '收起图片' }).click();
  await expect(card.locator('.share-preview')).toHaveCount(0);
  await expect(genBtn).toBeFocused();
  await expectNoHorizontalOverflow(page, 'unit share 360 light');
});
