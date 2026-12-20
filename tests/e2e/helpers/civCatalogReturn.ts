import { expect, nextFrames, openRoute, type Page } from './journey';

export const CATALOG_CASES = {
  Franks: { en: 'Franks', zh: '法兰克', results: 5, firstEvidence: '作用与依据：采果工的工作速度 +15%' },
  Britons: { en: 'Britons', zh: '不列颠', results: 4, firstEvidence: '作用与依据：羊倌工作速度 +25%' },
} as const;
type CatalogCase = (typeof CATALOG_CASES)[keyof typeof CATALOG_CASES];
type CatalogInput = 'keyboard' | 'mouse' | 'touch';

export const readActiveFocus = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return {
      testId: el?.getAttribute('data-testid') ?? null,
      id: el?.id ?? '',
      text: el?.tagName === 'BODY' ? '' : (el?.textContent ?? '').replace(/\s+/g, ' ').trim(),
      focusVisible: el?.matches(':focus-visible') ?? false,
      inChapterNav: Boolean(el?.closest('nav.civ-chapters')),
    };
  });

export const readCatalogEntryGeometry = (page: Page) =>
  page.evaluate(() => {
    const rect = document.querySelector<HTMLElement>('[data-testid="civ-bonuses-catalog-link"]')?.getBoundingClientRect();
    return { scrollY: window.scrollY, left: rect?.left ?? 0, top: rect?.top ?? 0, width: rect?.width ?? 0, height: rect?.height ?? 0 };
  });

export async function readStableCatalogEntryGeometry(page: Page, maxRounds = 12) {
  let current = await readCatalogEntryGeometry(page);
  for (let round = 0; round < maxRounds; round++) {
    await nextFrames(page, 5);
    const transitioning = await page.evaluate(() =>
      [document.querySelector('main'), document.querySelector('header.topbar'), document.querySelector('nav.civ-chapters'), document.querySelector('[data-testid="civ-bonuses-catalog-link"]')].some((el) =>
        el?.getAnimations().some((a) => typeof CSSTransition !== 'undefined' && a instanceof CSSTransition && a.playState === 'running'),
      ),
    );
    const next = await readCatalogEntryGeometry(page);
    if (
      !transitioning &&
      next.scrollY === current.scrollY &&
      next.left === current.left &&
      next.top === current.top &&
      next.width === current.width &&
      next.height === current.height
    )
      return next;
    current = next;
  }
  throw new Error('加成目录入口几何在限定绘制内未稳定');
}

export async function expectCatalogDestination(page: Page, civ: CatalogCase) {
  await expect.poll(() => decodeURIComponent(new URL(page.url()).hash)).toBe(`#/bonuses?q=${civ.zh}`);
  await expect(page.locator('#bq')).toHaveValue(civ.zh);
  await expect(page.locator('#blist li')).toHaveCount(civ.results);
}

async function activateCatalogEntry(page: Page, input: CatalogInput) {
  const link = page.getByTestId('civ-bonuses-catalog-link');
  if (input === 'keyboard') {
    await page.locator('#bonuses .brow-action').first().focus();
    await page.keyboard.press('Shift+Tab');
    await expect(link).toBeFocused();
    await page.keyboard.press('Enter');
  } else if (input === 'touch') await link.tap();
  else await link.click();
}

export async function scrollCatalog(page: Page, position: 'top' | 'bottom') {
  await page.evaluate((place) => {
    const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    window.scrollTo(0, place === 'bottom' ? max : 0);
  }, position);
  await nextFrames(page, 1);
}

async function readFocusRevealMetrics(page: Page, selector: string) {
  return page
    .locator(selector)
    .first()
    .evaluate((el) => {
      const rect = el.getBoundingClientRect(),
        style = getComputedStyle(el);
      const ringPad = Math.max(4, Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset));
      const bars = [...document.querySelectorAll<HTMLElement>('header.topbar, nav.civ-chapters')].map((bar) => bar.getBoundingClientRect());
      const safeTop = Math.max(0, ...bars.map((r) => (r.height > 0 && r.bottom > 0 ? r.bottom : 0)));
      return {
        centerHit: el.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)),
        left: rect.left - ringPad,
        rightGap: window.innerWidth - rect.right - ringPad,
        top: rect.top - ringPad,
        bottom: rect.bottom + ringPad,
        outerTopGap: rect.top - ringPad - safeTop,
        safeTop,
        viewportBottom: window.innerHeight,
      };
    });
}

async function expectFocusTargetUnobscured(page: Page, selector: string) {
  const metrics = await readFocusRevealMetrics(page, selector);
  expect(Math.min(metrics.left, metrics.rightGap, metrics.outerTopGap)).toBeGreaterThanOrEqual(0);
  expect(metrics.bottom).toBeLessThanOrEqual(metrics.viewportBottom);
}

export async function expectCatalogEntryRestored(page: Page, before: Awaited<ReturnType<typeof readCatalogEntryGeometry>>, expectRing: boolean) {
  const link = page.getByTestId('civ-bonuses-catalog-link');
  await expect(link).toBeFocused({ timeout: 3000 });
  await nextFrames(page, 2);
  const first = await readCatalogEntryGeometry(page);
  await nextFrames(page, 3);
  const second = await readCatalogEntryGeometry(page);
  expect(first).toEqual(before);
  expect(second).toEqual(first);
  const active = await readActiveFocus(page);
  expect(active.testId).toBe('civ-bonuses-catalog-link');
  if (expectRing) {
    expect(active.focusVisible).toBe(true);
    const outline = await link.evaluate((el) => {
      const style = getComputedStyle(el);
      return { width: Number.parseFloat(style.outlineWidth) || 0, style: style.outlineStyle };
    });
    expect([outline.style, outline.width >= 2]).toEqual(['solid', true]);
  }
  await expectFocusTargetUnobscured(page, '[data-testid="civ-bonuses-catalog-link"]');
}

export async function expectFirstEvidenceAfterTab(page: Page, label: string) {
  await page.keyboard.press('Tab');
  await expect(page.getByLabel(label, { exact: true }).first()).toBeFocused();
}

export async function expectFormationsAfterShiftTab(page: Page) {
  await page.keyboard.press('Shift+Tab');
  await expect
    .poll(async () => {
      const active = await readActiveFocus(page);
      return `${active.inChapterNav}:${active.text}`;
    })
    .toBe('true:工具 · 阵容推荐');
}

export async function enterCatalog(page: Page, civ: CatalogCase, input: CatalogInput) {
  await activateCatalogEntry(page, input);
  await expectCatalogDestination(page, civ);
}

export async function completeCatalogRoundTrip(page: Page, civ: CatalogCase, input: CatalogInput, catalogScroll: 'top' | 'bottom') {
  const before = await readCatalogEntryGeometry(page);
  await enterCatalog(page, civ, input);
  await scrollCatalog(page, catalogScroll);
  await page.goBack();
  return before;
}

/** 控制本轮章节就绪与入口失效，不干预应用的回焦。 */
async function installCatalogEntryControl(page: Page, mode: 'late' | 'hidden' | 'missing-both' | 'disabled' | 'unfocusable') {
  await page.evaluate((kind) => {
    const observer = new MutationObserver(() => {
      const entry = document.querySelector<HTMLElement>('[data-testid="civ-bonuses-catalog-link"]');
      if (!entry) return;
      observer.disconnect();
      if (kind === 'late') {
        entry.closest('section')!.ariaBusy = 'true';
        entry.hidden = true;
      } else if (kind === 'disabled') entry.setAttribute('aria-disabled', 'true');
      else if (kind === 'unfocusable') entry.focus = () => {};
      else {
        entry.style.display = 'none';
        if (kind === 'missing-both') document.getElementById('civ-bonus-title')?.remove();
      }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }, mode);
}

export async function checkPendingCatalogReturn(page: Page, action: 'wait' | 'Tab' | 'focus' | 'scroll') {
  await installCatalogEntryControl(page, 'late');
  await page.goBack();
  const chapter = page.locator('#bonuses');
  await expect(chapter).toHaveAttribute('aria-busy', 'true');
  await nextFrames(page, 3);
  await expect(page.locator('#civ-bonus-title')).not.toBeFocused();
  if (action === 'Tab') await page.keyboard.press('Tab');
  if (action === 'focus') await page.locator('#civ-head-switch').focus();
  if (action === 'scroll') await page.evaluate(() => window.scrollTo(0, 25));
  const landing = await readActiveFocus(page);
  const y = await page.evaluate(() => window.scrollY);
  await chapter.evaluate((section) => {
    section.querySelector<HTMLElement>('.civ-bonus-catalog-link')!.hidden = false;
    section.ariaBusy = 'false';
  });
  await nextFrames(page, 4);
  if (action === 'wait') {
    await expect(page.getByTestId('civ-bonuses-catalog-link')).toBeFocused();
    expect((await readActiveFocus(page)).focusVisible).toBe(true);
  } else {
    expect(await readActiveFocus(page)).toEqual(landing);
    expect(await page.evaluate(() => window.scrollY)).toBe(y);
  }
}

export async function checkInvalidCatalogEntry(page: Page, state: 'hidden' | 'disabled' | 'unfocusable' | 'missing-both') {
  await installCatalogEntryControl(page, state);
  await page.goBack();
  const title = page.locator('#civ-bonus-title');
  await expect(page.locator('#bonuses .brow').first()).toBeVisible();
  if (state === 'missing-both') {
    await nextFrames(page, 5);
    await expect(title).toHaveCount(0);
    await expect(page.getByTestId('civ-bonuses-catalog-link')).not.toBeFocused();
    return;
  }
  await expect(title).toBeFocused();
  expect((await readActiveFocus(page)).focusVisible).toBe(true);
  await expectFocusTargetUnobscured(page, '#civ-bonus-title');
  if (state === 'hidden') await expectFirstEvidenceAfterTab(page, CATALOG_CASES.Franks.firstEvidence);
}

export async function checkCatalogWidthChange(page: Page, civ: CatalogCase, anchored: boolean) {
  await page.emulateMedia({ reducedMotion: anchored ? 'no-preference' : 'reduce' });
  await openRoute(page, `/civ/${civ.en}${anchored ? '#bonuses' : ''}`, '#bonuses .brow-action', { theme: 'light' });
  if (!anchored) {
    await page.mouse.move(200, 500);
    await page.mouse.wheel(0, 347);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(347);
  }
  const before = await readCatalogEntryGeometry(page);
  await enterCatalog(page, civ, anchored ? 'mouse' : 'keyboard');
  await page.setViewportSize({ width: 1280, height: 900 });
  await nextFrames(page, 20);
  const focusCount = await page.evaluateHandle(() => {
    const count = { value: 0 };
    document.addEventListener('focusin', (event) => {
      if (event.target instanceof HTMLElement && event.target.matches('.civ-bonus-catalog-link')) count.value++;
    });
    return count;
  });
  await page.goBack();
  const link = page.getByTestId('civ-bonuses-catalog-link');
  await expect(link).toBeFocused({ timeout: 3000 });
  const first = await readStableCatalogEntryGeometry(page);
  await nextFrames(page, 12);
  const second = await readCatalogEntryGeometry(page);
  expect(second).toEqual(first);
  const geometry = await readFocusRevealMetrics(page, '[data-testid="civ-bonuses-catalog-link"]');
  expect(geometry.outerTopGap).toBeGreaterThanOrEqual(0);
  expect(geometry.outerTopGap).toBeLessThan(1);
  expect(geometry.bottom).toBeLessThanOrEqual(geometry.viewportBottom);
  expect(geometry.centerHit).toBe(true);
  expect(second.scrollY).toBeLessThan(before.scrollY);
  expect(second.width).toBeGreaterThan(before.width);
  await expect(link).toBeFocused();
  expect(await focusCount.jsonValue()).toEqual({ value: 1 });
  if (!anchored) expect((await readActiveFocus(page)).focusVisible).toBe(true);
  await expectFirstEvidenceAfterTab(page, civ.firstEvidence);
}
