import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const failures = new WeakMap<Page, string[]>();

const EXPECTED_TOOLS = [
  { label: '单位 PK', href: '#/duel', urlRe: /#\/duel(?:\?|$)/, ready: '#duel-res' },
  { label: '生产与费用', href: '#/production', urlRe: /#\/production(?:\?|$)/, ready: '[data-testid="production-page"]' },
  { label: '科技模拟器', href: '#/simulator', urlRe: /#\/simulator(?:\?|$)/, ready: '#simhub' },
  { label: '文明对比', href: '#/compare', urlRe: /#\/compare(?:\?|$)/, ready: '#ctab' },
] as const;

const VIEWPORTS = [
  { width: 1440, height: 900, mode: 'desktop' as const },
  { width: 1280, height: 800, mode: 'desktop' as const },
  { width: 901, height: 800, mode: 'desktop-narrow' as const },
  { width: 900, height: 720, mode: 'tablet' as const },
  { width: 700, height: 800, mode: 'tablet' as const },
  { width: 390, height: 844, mode: 'mobile' as const },
  { width: 360, height: 760, mode: 'mobile' as const },
] as const;

test.beforeEach(({ page }) => {
  const errors: string[] = [];
  failures.set(page, errors);
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
});

test.afterEach(({ page }) => {
  expect(failures.get(page)).toEqual([]);
});

async function openHome(page: Page, viewport: { width: number; height: number }, theme: 'light' | 'dark' = 'light') {
  await page.setViewportSize(viewport);
  await page.goto('./#/');
  const needsReload = await page.evaluate((value) => {
    localStorage.setItem('aoe2-theme', value);
    return document.documentElement.dataset.theme !== value;
  }, theme);
  if (needsReload) {
    await page.reload();
  }
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await expect(page.locator('[data-testid="home-quick"]')).toBeVisible();
  const expected = await page.evaluate(() => {
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;visibility:hidden;transition:none;background:var(--color-surface);color:var(--color-bg)';
    document.body.append(probe);
    const style = getComputedStyle(probe);
    const result = { surface: style.backgroundColor, bg: style.color };
    probe.remove();
    return result;
  });
  await expect(page.locator('body')).toHaveCSS('background-color', expected.bg);
  await expect(page.locator('[data-testid="home-quick"] a.home-quick-item').first()).toHaveCSS('background-color', expected.surface);
  await page.evaluate(() => document.fonts.ready);
}

test('Issue 1638 快捷直达条单源准确、4 项逐一可达与全局搜索零回归', async ({ page }) => {
  await openHome(page, { width: 1280, height: 800 }, 'light');

  const quick = page.locator('[data-testid="home-quick"]');
  await expect(quick.locator('#home-quick-title')).toHaveText('常用工具');

  const items = quick.locator('a.home-quick-item');
  await expect(items).toHaveCount(EXPECTED_TOOLS.length);
  await expect(items).toHaveText(EXPECTED_TOOLS.map((tool) => tool.label));
  const hrefs = await items.evaluateAll((els) => els.map((el) => el.getAttribute('href')));
  expect(hrefs).toEqual(EXPECTED_TOOLS.map((tool) => tool.href));

  await expect(quick.locator('a[href="#/civs"]')).toHaveCount(0);
  await expect(quick.locator('[data-k]')).toHaveCount(0);
  await expect(quick.locator('[title]')).toHaveCount(0);
  await expect(quick.locator('nav')).toHaveCount(0);
  await expect(quick.locator('.home-group')).toHaveCount(0);
  await expect(page.locator('#home .home-group')).toHaveCount(4);
  await expect(page.locator('#home a[data-k="civs"]')).toHaveCount(1);

  for (let i = 0; i < EXPECTED_TOOLS.length; i += 1) {
    const tool = EXPECTED_TOOLS[i]!;
    await quick.locator('a.home-quick-item').nth(i).click();
    await expect(page).toHaveURL(tool.urlRe);
    await expect(page.locator(tool.ready)).toBeVisible();
    await page.goto('./#/');
    await expect(quick).toBeVisible();
  }

  await page.getByTestId('home-search').click();
  const dialog = page.getByRole('dialog', { name: '全局搜索', exact: true });
  await expect(dialog).toBeVisible();
  const options = dialog.getByRole('option');
  await expect(options).toHaveCount(5);
  await expect(options.first()).toContainText('单位 PK');
  await expect(options.last()).toContainText('文明');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('Issue 1638 6+1 视口与双主题几何、首屏预算、热区、防折行与 Axe AA', async ({ page }) => {
  for (const theme of ['light', 'dark'] as const) {
    for (const viewport of VIEWPORTS) {
      const label = `${viewport.width}x${viewport.height}-${theme}`;
      await openHome(page, viewport, theme);

      const metrics = await page.evaluate(() => {
        const ref = document.querySelector('.home-ref') as HTMLElement;
        const quick = document.querySelector('[data-testid="home-quick"]') as HTMLElement;
        const list = quick.querySelector('.home-quick-list') as HTMLElement;
        const catalog = document.querySelector('[data-testid="home-catalog"]') as HTMLElement;
        const catalogTitle = document.getElementById('home-catalog-title') as HTMLElement;
        const firstCatalogLink = catalog.querySelector('.home-group a') as HTMLElement;
        const items = [...quick.querySelectorAll<HTMLAnchorElement>('a.home-quick-item')].map((item) => {
          const rect = item.getBoundingClientRect();
          const style = getComputedStyle(item);
          const labelEl = item.querySelector('.home-quick-label') as HTMLElement;
          const range = document.createRange();
          range.selectNodeContents(labelEl);
          const lineTops = new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top)));
          const glyphRect = range.getBoundingClientRect();
          const arrow = item.querySelector('.home-quick-arrow') as SVGElement;
          const arrowStyle = getComputedStyle(arrow);
          const arrowRect = arrow.getBoundingClientRect();
          return {
            text: (labelEl.textContent ?? '').trim(),
            top: rect.top,
            right: rect.right,
            width: rect.width,
            height: rect.height,
            borderRight: Number.parseFloat(style.borderRightWidth) || 0,
            textDecorationLine: style.textDecorationLine,
            labelLines: lineTops.size,
            labelRight: glyphRect.right,
            arrowDisplay: arrowStyle.display,
            arrowWidth: arrowRect.width,
            arrowLeft: arrowRect.left,
          };
        });
        return {
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
          refBottom: ref.getBoundingClientRect().bottom,
          quickTop: quick.getBoundingClientRect().top,
          quickBottom: quick.getBoundingClientRect().bottom,
          catalogTop: catalog.getBoundingClientRect().top,
          catalogTitleBottom: catalogTitle.getBoundingClientRect().bottom,
          firstCatalogLinkBottom: firstCatalogLink.getBoundingClientRect().bottom,
          quickOverflow: getComputedStyle(quick).overflow,
          listOverflow: getComputedStyle(list).overflow,
          items,
        };
      });

      expect(metrics.scrollWidth, label).toBeLessThanOrEqual(metrics.innerWidth);
      expect(metrics.refBottom, label).toBeLessThan(metrics.quickTop);
      expect(metrics.quickBottom, label).toBeLessThan(metrics.catalogTop);
      expect(metrics.quickOverflow, label).toBe('visible');
      expect(metrics.listOverflow, label).toBe('visible');
      expect(metrics.items, label).toHaveLength(EXPECTED_TOOLS.length);

      const rows: number[][] = [];
      for (const item of metrics.items) {
        expect(item.width, `${label} ${item.text} width`).toBeGreaterThanOrEqual(44);
        expect(item.height, `${label} ${item.text} height`).toBeGreaterThanOrEqual(44);
        expect(item.textDecorationLine, `${label} ${item.text} underline`).toBe('none');
        expect(item.labelLines, `${label} ${item.text} lines`).toBe(1);
        expect(item.labelRight, `${label} ${item.text} overflow`).toBeLessThanOrEqual(item.right - item.borderRight + 0.5);

        const existing = rows.find((row) => Math.abs(row[0]! - item.top) <= 4);
        if (existing) existing.push(item.top);
        else rows.push([item.top]);
      }
      const rowCounts = rows.map((row) => row.length);

      if (viewport.mode === 'desktop') {
        expect(rowCounts, label).toEqual([4]);
        expect(metrics.quickBottom - metrics.refBottom, `${label} added height`).toBeLessThanOrEqual(96);
        for (const item of metrics.items) {
          expect(item.arrowDisplay, `${label} ${item.text} arrow`).not.toBe('none');
          expect(item.arrowWidth, `${label} ${item.text} arrow width`).toBeGreaterThan(0);
        }
        if (viewport.width === 1280) {
          expect(metrics.catalogTitleBottom, `${label} catalog title`).toBeLessThanOrEqual(800);
          expect(metrics.firstCatalogLinkBottom, `${label} first catalog link`).toBeLessThanOrEqual(800);
        }
      } else if (viewport.mode === 'desktop-narrow') {
        expect(rowCounts, label).toEqual([4]);
        for (const item of metrics.items) {
          expect(item.arrowDisplay, `${label} ${item.text} arrow`).not.toBe('none');
          expect(item.arrowWidth, `${label} ${item.text} arrow width`).toBeGreaterThan(0);
          expect(item.labelRight, `${label} ${item.text} arrow collision`).toBeLessThanOrEqual(item.arrowLeft + 0.5);
        }
      } else if (viewport.mode === 'tablet') {
        expect(rowCounts, label).toEqual([4]);
        for (const item of metrics.items) {
          expect(item.arrowDisplay, `${label} ${item.text} arrow hidden`).toBe('none');
        }
        expect(metrics.quickBottom, `${label} quick above fold`).toBeLessThanOrEqual(viewport.height);
        expect(metrics.catalogTitleBottom, `${label} catalog title above fold`).toBeLessThanOrEqual(viewport.height);
      } else {
        expect(rowCounts, label).toEqual([2, 2]);
        expect(Math.abs(metrics.items[0]!.width - metrics.items[1]!.width), `${label} row1 equal width`).toBeLessThanOrEqual(2);
        expect(Math.abs(metrics.items[2]!.width - metrics.items[3]!.width), `${label} row2 equal width`).toBeLessThanOrEqual(2);
        expect(Math.abs(metrics.items[0]!.width - metrics.items[2]!.width), `${label} rows equal width`).toBeLessThanOrEqual(2);
        for (const item of metrics.items) {
          expect(item.arrowDisplay, `${label} ${item.text} arrow hidden`).toBe('none');
        }
        expect(metrics.quickBottom, `${label} quick above fold`).toBeLessThanOrEqual(viewport.height);
      }

      if (viewport.width === 1280 || viewport.width === 360) {
        const axe = await new AxeBuilder({ page }).include('[data-testid="home-quick"]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
        expect(axe.violations, `${label} axe`).toEqual([]);
      }
    }
  }
});

test('Issue 1638 键盘 Tab 流转、focus-visible 焦点环、hover 态与 prefers-reduced-motion', async ({ page }) => {
  for (const theme of ['light', 'dark'] as const) {
    await openHome(page, { width: 1280, height: 800 }, theme);

    const quickItems = page.locator('[data-testid="home-quick"] a.home-quick-item');
    await page.locator('.home-ref-card[data-k="techs"]').focus();

    await page.keyboard.press('Tab');
    await expect(quickItems.nth(0)).toBeFocused();
    const focusStyle = await quickItems.nth(0).evaluate((el) => {
      const style = getComputedStyle(el);
      return {
        matchesFocusVisible: el.matches(':focus-visible'),
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth,
        outlineOffset: style.outlineOffset,
      };
    });
    expect(focusStyle, `${theme} focus-visible`).toEqual({
      matchesFocusVisible: true,
      outlineStyle: 'solid',
      outlineWidth: '2px',
      outlineOffset: '3px',
    });

    for (let i = 1; i < EXPECTED_TOOLS.length; i += 1) {
      await page.keyboard.press('Tab');
      await expect(quickItems.nth(i)).toBeFocused();
    }
    await page.keyboard.press('Tab');
    await expect(page.locator('[data-testid="home-catalog"] a').first()).toBeFocused();

    for (let i = 0; i < EXPECTED_TOOLS.length; i += 1) {
      await page.keyboard.press('Shift+Tab');
    }
    await expect(quickItems.nth(0)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#\/duel(?:\?|$)/);
    await expect(page.locator('#duel-res')).toBeVisible();

    await openHome(page, { width: 1280, height: 800 }, theme);
    const firstItem = quickItems.nth(0);
    const expectedAccentRgb = await firstItem.locator('.home-quick-icon').evaluate((el) => getComputedStyle(el).color);
    await firstItem.hover();
    await expect(firstItem).toHaveCSS('border-top-color', expectedAccentRgb);

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.mouse.move(0, 0);
    await firstItem.hover();
    await expect(firstItem).toHaveCSS('transition-property', 'none');
    await expect(firstItem).toHaveCSS('transform', 'none');
    const firstArrow = firstItem.locator('.home-quick-arrow');
    await expect(firstArrow).toHaveCSS('transition-property', 'none');
    await expect(firstArrow).toHaveCSS('transform', 'none');

    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.mouse.move(0, 0);
  }
});
