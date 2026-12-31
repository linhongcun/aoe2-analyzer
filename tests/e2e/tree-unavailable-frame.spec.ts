/**
 * 文明详情科技树不可用节点细边、双主题灰图、差异环焦点与静态短名回退回归（issue 2713）。
 */
import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, nextFrames, openRoute, test, withIsolatedPage, type Locator, type Page, type Theme } from './helpers/journey';
import { settleTreeGeometry } from './helpers/tree';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const AZTECS_UNAVAILABLE = [
  'cell:87:4:2:u39',
  'cell:87:4:3:t437',
  'cell:87:6:1:u5',
  'cell:87:6:2:u474',
  'cell:87:6:3:t436',
] as const;
const AZTECS_AVAILABLE = 'cell:87:6:0:u492';
const BOHEMIAN_REGIONAL = [
  { key: 'cell:87:6:3:u2701', identity: 'unit' },
  { key: 'cell:87:7:4:t1452', identity: 'tech' },
] as const;

function treeCell(page: Page, key: string): Locator {
  return page.locator(`.civ-techtree a.tcell[data-preview-key="${key}"]`);
}

function viewportFor(width: number): { width: number; height: number } {
  return { width, height: width >= 1000 ? 900 : 844 };
}

async function jumpToArcheryRange(page: Page): Promise<void> {
  const jump = page.locator('.civ-tt-tools .tjump-btn');
  await expect(jump).toBeVisible();
  await jump.click();
  const archery = page.locator('.tjump-list [data-bid="87"]');
  await expect(archery).toBeVisible();
  await archery.click();
  await expect(page.locator('.tjump-status')).toContainText('已定位：靶场');
  await expect.poll(() => page.locator('.civ-techtree .tscroll').evaluate((el) => el.scrollLeft), { timeout: 10_000 }).toBeGreaterThan(100);
  await settleTreeGeometry(page);
}

async function openAztecsArchery(page: Page, width: number, theme: Theme): Promise<void> {
  await openRoute(page, '/civ/Aztecs#techtree', '.tree-pane[data-tree-civ="Aztecs"] .tree .tcell', {
    viewport: viewportFor(width),
    theme,
    waitFonts: true,
  });
  await jumpToArcheryRange(page);
}

async function selectFranksCompare(page: Page): Promise<void> {
  await page.locator('#civ-tt-cmp').click();
  const panel = page.locator('.cp-panel');
  await expect(panel).toBeVisible();
  await panel.locator('.cp-opt[data-civ="Franks"]').click();
  await expect(panel).toHaveCount(0);
  await expect(page.locator('#civ-tt-cmp')).toHaveAttribute('aria-label', '差异对照：法兰克 Franks');
  await settleTreeGeometry(page);
}

async function focusVisibleWithKeyboard(page: Page, target: Locator): Promise<void> {
  await target.evaluate((el) => el.focus());
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(target).toBeFocused();
  await expect.poll(() => target.evaluate((el) => el.matches(':focus-visible'))).toBe(true);
}

async function readNodeFrame(node: Locator) {
  return node.evaluate((el) => {
    const colorFor = (value: string) => {
      const probe = document.createElement('span');
      probe.style.color = value;
      document.body.append(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    };
    const img = el.querySelector('.tcell-img');
    const band = el.querySelector('.tcell-na-band');
    if (!img) throw new Error('缺少节点图像');
    const cs = getComputedStyle(el);
    const ics = getComputedStyle(img);
    const rect = el.getBoundingClientRect();
    const imageRect = img.getBoundingClientRect();
    const hitAt = (x: number, y: number) => {
      const hit = document.elementFromPoint(x, y);
      return Boolean(hit && (hit === el || el.contains(hit)));
    };
    return {
      width: rect.width,
      height: rect.height,
      imageWidth: imageRect.width,
      imageHeight: imageRect.height,
      imageDx: imageRect.left - rect.left,
      imageDy: imageRect.top - rect.top,
      borderWidth: cs.borderWidth,
      borderStyle: cs.borderStyle,
      borderColor: cs.borderColor,
      padding: cs.padding,
      background: cs.backgroundColor,
      opacity: cs.opacity,
      cellFilter: cs.filter,
      imageFilter: ics.filter,
      imageOpacity: ics.opacity,
      bandFilter: band ? getComputedStyle(band).filter : 'none',
      outlineWidth: cs.outlineWidth,
      outlineStyle: cs.outlineStyle,
      outlineColor: cs.outlineColor,
      outlineOffset: cs.outlineOffset,
      boxShadow: cs.boxShadow,
      zIndex: cs.zIndex,
      beforeContent: getComputedStyle(el, '::before').content,
      afterContent: getComputedStyle(el, '::after').content,
      hits: [
        hitAt(rect.left + rect.width / 2, rect.top + rect.height / 2),
        hitAt(rect.left + 1, rect.top + rect.height / 2),
        hitAt(rect.right - 1, rect.top + rect.height / 2),
        hitAt(rect.left + rect.width / 2, rect.top + 1),
        hitAt(rect.left + rect.width / 2, rect.bottom - 1),
      ],
      expectedBorder: colorFor('var(--color-border)'),
      expectedSurface2: colorFor('var(--color-surface-2)'),
      expectedSurface: colorFor('var(--color-surface)'),
      expectedFocus: colorFor('var(--color-focus)'),
      expectedOnlyA: colorFor('var(--c-up)'),
      expectedOnlyB: colorFor('var(--color-bad)'),
      expectedUnitRg: colorFor('var(--color-tree-unit-rg)'),
      expectedTechRg: colorFor('var(--color-tree-tech-rg)'),
    };
  });
}

function expectNormalUnavailable(metrics: Awaited<ReturnType<typeof readNodeFrame>>, theme: Theme, label: string): void {
  expect([metrics.width, metrics.height], `${label} outer`).toEqual([44, 44]);
  expect([metrics.imageWidth, metrics.imageHeight], `${label} image`).toEqual([40, 40]);
  expect([metrics.imageDx, metrics.imageDy], `${label} image origin`).toEqual([2, 2]);
  expect(metrics.borderWidth, `${label} border width`).toBe('1px');
  expect(metrics.borderStyle, `${label} border style`).toBe('solid');
  expect(metrics.borderColor, `${label} border color`).toBe(metrics.expectedBorder);
  expect(metrics.padding, `${label} padding`).toBe('1px');
  expect(metrics.background, `${label} background`).toBe(metrics.expectedSurface2);
  expect(metrics.opacity, `${label} cell opacity`).toBe('1');
  expect(metrics.cellFilter, `${label} cell filter`).toBe('none');
  expect(metrics.bandFilter, `${label} band filter`).toBe('none');
  expect(metrics.imageFilter, `${label} image filter`).toBe(theme === 'dark' ? 'grayscale(1) brightness(1.24)' : 'grayscale(1) brightness(1)');
  expect(metrics.imageOpacity, `${label} image opacity`).toBe(theme === 'dark' ? '0.58' : '0.5');
  expect(metrics.beforeContent, `${label} before marker`).toBe('none');
  expect(metrics.afterContent, `${label} after marker`).toBe('none');
  expect(metrics.hits, `${label} five-point hit`).toEqual([true, true, true, true, true]);
}

function expectAvailableNodeIntact(metrics: Awaited<ReturnType<typeof readNodeFrame>>, label: string): void {
  expect([metrics.width, metrics.height], `${label} outer`).toEqual([44, 44]);
  expect([metrics.imageWidth, metrics.imageHeight], `${label} image`).toEqual([40, 40]);
  expect([metrics.imageDx, metrics.imageDy], `${label} image origin`).toEqual([2, 2]);
  expect(metrics.borderWidth, `${label} border width`).toBe('2px');
  expect(metrics.padding, `${label} padding`).toBe('0px');
  expect(metrics.imageFilter, `${label} image filter`).toBe('none');
  expect(metrics.imageOpacity, `${label} image opacity`).toBe('1');
}

async function readLegendFrame(page: Page) {
  return page.locator('.civ-techtree .tl1.na').evaluate((el) => {
    const backgroundFor = (value: string) => {
      const probe = document.createElement('span');
      probe.style.background = value;
      document.body.append(probe);
      const color = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return color;
    };
    const colorFor = (value: string) => {
      const probe = document.createElement('span');
      probe.style.color = value;
      document.body.append(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    };
    const rect = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const ps = getComputedStyle(el, '::before');
    return {
      width: rect.width,
      height: rect.height,
      borderWidth: cs.borderWidth,
      borderStyle: cs.borderStyle,
      borderColor: cs.borderColor,
      borderRadius: cs.borderRadius,
      background: cs.backgroundColor,
      opacity: cs.opacity,
      position: cs.position,
      beforeContent: ps.content,
      beforeWidth: ps.width,
      beforeHeight: ps.height,
      beforeInset: ps.inset,
      beforeRadius: ps.borderRadius,
      beforeBackground: ps.backgroundColor,
      expectedBorder: colorFor('var(--color-border)'),
      expectedSurface2: colorFor('var(--color-surface-2)'),
      expectedCore: backgroundFor('color-mix(in srgb, var(--color-muted) 68%, transparent)'),
    };
  });
}

function expectLegendFrame(metrics: Awaited<ReturnType<typeof readLegendFrame>>, label: string): void {
  expect([metrics.width, metrics.height], `${label} legend size`).toEqual([16, 16]);
  expect(metrics.borderWidth, `${label} legend border width`).toBe('1px');
  expect(metrics.borderStyle, `${label} legend border style`).toBe('solid');
  expect(metrics.borderColor, `${label} legend border color`).toBe(metrics.expectedBorder);
  expect(metrics.borderRadius, `${label} legend radius`).toBe('4px');
  expect(metrics.background, `${label} legend background`).toBe(metrics.expectedSurface2);
  expect(metrics.opacity, `${label} legend opacity`).toBe('1');
  expect(metrics.position, `${label} legend position`).toBe('relative');
  expect(metrics.beforeWidth, `${label} legend core width`).toBe('10px');
  expect(metrics.beforeHeight, `${label} legend core height`).toBe('10px');
  expect(metrics.beforeInset, `${label} legend core inset`).toBe('2px');
  expect(metrics.beforeRadius, `${label} legend core radius`).toBe('2px');
  expect(metrics.beforeBackground, `${label} legend core color`).toBe(metrics.expectedCore);
}

function expectDiffFocusRing(metrics: Awaited<ReturnType<typeof readNodeFrame>>, diff: 'onlyA' | 'onlyB', label: string): void {
  const diffColor = diff === 'onlyA' ? metrics.expectedOnlyA : metrics.expectedOnlyB;
  expect(metrics.outlineWidth, `${label} focus width`).toBe('2px');
  expect(metrics.outlineStyle, `${label} focus style`).toBe('solid');
  expect(metrics.outlineColor, `${label} focus color`).toBe(metrics.expectedFocus);
  expect(metrics.outlineOffset, `${label} focus offset`).toBe('3px');
  expect(metrics.boxShadow, `${label} layered ring`).toBe(
    `${diffColor} 0px 0px 0px 2px, ${metrics.expectedSurface} 0px 0px 0px 3px, ${metrics.expectedSurface} 0px 0px 0px 6px`,
  );
  expect(metrics.zIndex, `${label} focus z`).toBe('6');
}

async function readFallbackFrame(node: Locator) {
  return node.evaluate((el) => {
    const fallback = el.querySelector<HTMLElement>('.tcell-fallback');
    const short = el.querySelector<HTMLElement>('.tcell-short');
    const band = el.querySelector<HTMLElement>('.tcell-na-band');
    if (!fallback || !short || !band) throw new Error('缺少短名回退层');
    const rect = el.getBoundingClientRect();
    const fr = fallback.getBoundingClientRect();
    const sr = short.getBoundingClientRect();
    const br = band.getBoundingClientRect();
    const fcs = getComputedStyle(fallback);
    const scs = getComputedStyle(short);
    const bcs = getComputedStyle(band);
    return {
      width: rect.width,
      height: rect.height,
      fallbackWidth: fr.width,
      fallbackHeight: fr.height,
      fallbackDx: fr.left - rect.left,
      fallbackDy: fr.top - rect.top,
      fallbackRadius: fcs.borderRadius,
      fallbackFontSize: fcs.fontSize,
      fallbackClientHeight: fallback.clientHeight,
      shortHeight: sr.height,
      shortLineHeight: scs.lineHeight,
      bandHeight: br.height,
      bandLineHeight: bcs.lineHeight,
      bandDy: br.top - fr.top,
      bandText: band.textContent?.trim() ?? '',
      beforeContent: getComputedStyle(el, '::before').content,
      afterContent: getComputedStyle(el, '::after').content,
      progressBars: document.querySelectorAll('[role="progressbar"]').length,
    };
  });
}

function expectFallbackFrame(metrics: Awaited<ReturnType<typeof readFallbackFrame>>, label: string): void {
  expect([metrics.width, metrics.height], `${label} outer`).toEqual([44, 44]);
  expect([metrics.fallbackWidth, metrics.fallbackHeight], `${label} fallback`).toEqual([40, 40]);
  expect([metrics.fallbackDx, metrics.fallbackDy], `${label} fallback origin`).toEqual([2, 2]);
  expect(metrics.fallbackRadius, `${label} fallback radius`).toBe('10px');
  expect(metrics.fallbackFontSize, `${label} fallback font`).toBe('12px');
  expect(metrics.fallbackClientHeight, `${label} fallback client box`).toBe(40);
  expect(metrics.shortHeight, `${label} short height`).toBe(26);
  expect(metrics.shortLineHeight, `${label} short line height`).toBe('13px');
  expect(metrics.bandDy, `${label} band y`).toBe(26);
  expect(metrics.bandHeight, `${label} band height`).toBe(14);
  expect(metrics.bandLineHeight, `${label} band line height`).toBe('12px');
  expect(metrics.bandText, `${label} band text`).toBe('不可用');
  expect(metrics.beforeContent, `${label} before progress`).toBe('none');
  expect(metrics.afterContent, `${label} after progress`).toBe('none');
  expect(metrics.progressBars, `${label} progress role`).toBe(0);
}

test('unavailable frames, legend swatches, geometry and five-point hits stay exact across four widths and both themes', async ({ browser }) => {
  test.setTimeout(240_000);
  const cases = [1440, 1280, 390, 360].flatMap((width) => [
    { width, theme: 'light' as const },
    { width, theme: 'dark' as const },
  ]);
  for (const item of cases) {
    const mobile = item.width < 1000;
    await withIsolatedPage(
      browser,
      async (page) => {
        await openAztecsArchery(page, item.width, item.theme);
        const label = `${item.width} ${item.theme}`;
        await expectNoHorizontalOverflow(page, `${label} horizontal overflow`);
        expectLegendFrame(await readLegendFrame(page), label);
        for (const key of AZTECS_UNAVAILABLE) {
          const node = treeCell(page, key);
          await expect(node).toHaveClass(/is-media-ready/, { timeout: 20_000 });
          expectNormalUnavailable(await readNodeFrame(node), item.theme, `${label} ${key}`);
        }
        const available = treeCell(page, AZTECS_AVAILABLE);
        await expect(available).toHaveClass(/is-media-ready/, { timeout: 20_000 });
        expectAvailableNodeIntact(await readNodeFrame(available), `${label} available`);
        await expectAxeClean(page, { include: '#techtree', tags: AXE_TAGS, label: `${label} tree axe` });
      },
      viewportFor(item.width),
      { isMobile: mobile, hasTouch: mobile },
    );
  }
});

test('compare rings and keyboard focus layer clearly for ordinary unavailable nodes in both themes', async ({ browser }) => {
  test.setTimeout(150_000);
  await withIsolatedPage(
    browser,
    async (page) => {
      await openAztecsArchery(page, 1440, 'light');
      await selectFranksCompare(page);
      const fire = treeCell(page, 'cell:87:6:1:u5');
      const arbalester = treeCell(page, AZTECS_AVAILABLE);
      const cavalryArcher = treeCell(page, 'cell:87:4:2:u39');
      await expect(fire).toHaveClass(/onlyB/);
      await expect(fire).toHaveClass(/is-media-ready/, { timeout: 20_000 });
      await expect(arbalester).toHaveClass(/onlyA/);
      await expect(arbalester).toHaveClass(/is-media-ready/, { timeout: 20_000 });

      let metrics = await readNodeFrame(fire);
      expect(metrics.opacity, 'ordinary onlyB opacity').toBe('1');
      expect(metrics.outlineWidth, 'unfocused diff width').toBe('3px');
      expect(metrics.outlineColor, 'unfocused diff color').toBe(metrics.expectedOnlyB);
      expect(metrics.outlineOffset, 'unfocused diff offset').toBe('1px');
      expect(metrics.boxShadow, 'unfocused diff shadow').toBe('none');

      await focusVisibleWithKeyboard(page, fire);
      expectDiffFocusRing(await readNodeFrame(fire), 'onlyB', 'light fire focus');
      await focusVisibleWithKeyboard(page, arbalester);
      expectDiffFocusRing(await readNodeFrame(arbalester), 'onlyA', 'light arbalester focus');

      await applyTheme(page, 'dark');
      await nextFrames(page, 2);
      await focusVisibleWithKeyboard(page, fire);
      metrics = await readNodeFrame(fire);
      expect(metrics.opacity, 'dark ordinary onlyB opacity').toBe('1');
      expectDiffFocusRing(metrics, 'onlyB', 'dark fire focus');
      await focusVisibleWithKeyboard(page, arbalester);
      expectDiffFocusRing(await readNodeFrame(arbalester), 'onlyA', 'dark arbalester focus');

      await cavalryArcher.hover();
      const preview = page.getByTestId('tree-node-preview');
      await expect(preview).toBeVisible();
      await expect(preview).toContainText('阿兹特克 · 树中不可用');
      await page.keyboard.press('Escape');
      await expect(preview).toHaveCount(0);

      await focusVisibleWithKeyboard(page, cavalryArcher);
      metrics = await readNodeFrame(cavalryArcher);
      expect(metrics.outlineWidth, 'ordinary unavailable focus width').toBe('2px');
      expect(metrics.outlineColor, 'ordinary unavailable focus color').toBe(metrics.expectedFocus);
      expect(metrics.outlineOffset, 'ordinary unavailable focus offset').toBe('3px');
      expect(metrics.boxShadow, 'ordinary unavailable focus shadow').toBe('none');
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(/#\/unit\/39\?civ=Aztecs$/);
      await expect(page.locator('#unit h1')).toContainText('骑射手');
      await page.goBack();
      await expect(page.locator('.tree-pane[data-tree-civ="Aztecs"] .tree .tcell').first()).toBeVisible();
      await expect(cavalryArcher).toBeFocused({ timeout: 10_000 });
      await expect(preview).toHaveCount(0);
      await expectAxeClean(page, { include: '#techtree', tags: AXE_TAGS, label: 'Aztecs compare focus axe' });
    },
    { width: 1440, height: 900 },
  );
});

test('Bohemian regional unavailable nodes keep identity borders, zero padding and focused compare rings', async ({ browser }) => {
  test.setTimeout(150_000);
  await withIsolatedPage(
    browser,
    async (page) => {
      await openRoute(page, '/civ/Bohemians#techtree', '.tree-pane[data-tree-civ="Bohemians"] .tree .tcell', {
        viewport: { width: 1440, height: 900 },
        theme: 'light',
        waitFonts: true,
      });
      await jumpToArcheryRange(page);
      await selectFranksCompare(page);

      for (const theme of ['light', 'dark'] as const) {
        if (theme === 'dark') {
          await applyTheme(page, 'dark');
          await nextFrames(page, 2);
        }
        for (const item of BOHEMIAN_REGIONAL) {
          const node = treeCell(page, item.key);
          await expect(node).toHaveClass(/\bna\b/);
          await expect(node).toHaveClass(/\brg\b/);
          await expect(node).toHaveClass(/onlyB/);
          await expect(node).toHaveClass(/is-media-ready/, { timeout: 20_000 });
          const metrics = await readNodeFrame(node);
          const label = `${theme} ${item.key}`;
          expect([metrics.width, metrics.height], `${label} outer`).toEqual([44, 44]);
          expect([metrics.imageWidth, metrics.imageHeight], `${label} image`).toEqual([40, 40]);
          expect([metrics.imageDx, metrics.imageDy], `${label} image origin`).toEqual([2, 2]);
          expect(metrics.borderWidth, `${label} border width`).toBe('2px');
          expect(metrics.borderStyle, `${label} border style`).toBe('solid');
          expect(metrics.borderColor, `${label} identity border`).toBe(item.identity === 'unit' ? metrics.expectedUnitRg : metrics.expectedTechRg);
          expect(metrics.padding, `${label} padding`).toBe('0px');
          expect(metrics.opacity, `${label} onlyB opacity`).toBe('1');
          expect(metrics.imageFilter, `${label} image filter`).toBe(theme === 'dark' ? 'grayscale(1) brightness(1.24)' : 'grayscale(1) brightness(1)');
          expect(metrics.imageOpacity, `${label} image opacity`).toBe(theme === 'dark' ? '0.58' : '0.5');
        }
      }

      for (const item of BOHEMIAN_REGIONAL) {
        const node = treeCell(page, item.key);
        await focusVisibleWithKeyboard(page, node);
        expectDiffFocusRing(await readNodeFrame(node), 'onlyB', `dark ${item.key} focus`);
      }
      await expectAxeClean(page, {
        include: ['.civ-tt-meta', ...BOHEMIAN_REGIONAL.map((item) => `.civ-techtree a.tcell[data-preview-key="${item.key}"]`)],
        tags: AXE_TAGS,
        label: 'Bohemian regional affected nodes axe',
      });
    },
    { width: 1440, height: 900 },
  );
});

test('delayed and missing images keep static fallback geometry without progress UI', async ({ browser }) => {
  test.setTimeout(150_000);
  await withIsolatedPage(
    browser,
    async (page) => {
      let sawRequest = false;
      let releaseImage: () => void = () => undefined;
      const holdImage = new Promise<void>((resolve) => {
        releaseImage = resolve;
      });
      await page.route(/\/img\/units\/19\.webp$/, async (route) => {
        sawRequest = true;
        await holdImage;
        await route.continue();
      });
      await openAztecsArchery(page, 390, 'light');
      await expect.poll(() => sawRequest, { timeout: 10_000 }).toBe(true);
      const cavalryArcher = treeCell(page, 'cell:87:4:2:u39');
      await expect(cavalryArcher).toHaveClass(/is-media-pending/);
      await expect(cavalryArcher.locator('.tcell-fallback')).toBeVisible();
      expectFallbackFrame(await readFallbackFrame(cavalryArcher), '390 delayed fallback');

      await cavalryArcher.tap();
      const preview = page.getByTestId('tree-node-preview');
      await expect(preview).toBeVisible();
      await expect(preview).toContainText('阿兹特克 · 树中不可用');
      await page.getByRole('button', { name: '关闭预览' }).tap();
      await expect(preview).toHaveCount(0);
      await expect(cavalryArcher).toBeFocused();
      await expectAxeClean(page, { include: '#techtree', tags: AXE_TAGS, label: 'delayed fallback axe' });

      releaseImage();
      await expect(cavalryArcher).toHaveClass(/is-media-ready/, { timeout: 20_000 });
      await expect(cavalryArcher.locator('.tcell-fallback')).toBeHidden();
      expectNormalUnavailable(await readNodeFrame(cavalryArcher), 'light', '390 delayed recovery');
    },
    { width: 390, height: 844 },
    { isMobile: true, hasTouch: true },
  );

  await withIsolatedPage(
    browser,
    async (page) => {
      let sawRequest = false;
      await page.route(/\/img\/units\/19\.webp$/, async (route) => {
        sawRequest = true;
        await route.fulfill({ status: 404, body: '' });
      });
      await openAztecsArchery(page, 360, 'dark');
      await expect.poll(() => sawRequest, { timeout: 10_000 }).toBe(true);
      const cavalryArcher = treeCell(page, 'cell:87:4:2:u39');
      await expect(cavalryArcher).toHaveClass(/is-media-error/, { timeout: 20_000 });
      await expect(cavalryArcher.locator('.tcell-fallback')).toBeVisible();
      expectFallbackFrame(await readFallbackFrame(cavalryArcher), '360 dark missing fallback');
      await expectAxeClean(page, { include: '#techtree', tags: AXE_TAGS, label: 'missing fallback axe' });
    },
    { width: 360, height: 844 },
    { isMobile: true, hasTouch: true, ignoreConsole: /Failed to load resource/i },
  );
});
