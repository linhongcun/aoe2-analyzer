import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

type Theme = 'light' | 'dark';

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

async function openRoute(page: Page, hash: string, theme: Theme, ready?: string) {
  if (!page.url().startsWith('http')) await page.goto(`./#${hash}`);
  await page.evaluate((mode) => {
    window.localStorage.setItem('aoe2-theme', mode);
    document.documentElement.setAttribute('data-theme', mode);
  }, theme);
  await page.goto('about:blank');
  await page.goto(`./#${hash}`);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  if (ready) await expect(page.locator(ready).first()).toBeVisible({ timeout: 15000 });
}

async function openCiv(page: Page, civ: string, theme: Theme = 'light', suffix = '') {
  await openRoute(page, `/civ/${civ}${suffix}`, theme, 'header.civ-identity h1');
  await expect(page.locator('#bonuses .brow').first()).toBeVisible();
  await expect(page.locator('#kit .kit-row').first()).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#techtree .civ-tt-skel')).toHaveCount(0, { timeout: 15000 });
  await expect(page.locator('#patches .et-skeleton')).toHaveCount(0, { timeout: 15000 });
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

function hierarchySpec(width: number) {
  return {
    h1: width <= 600 ? 36 : width <= 900 ? 40 : 44,
    h2: width <= 600 ? 20 : 24,
    gap: width <= 600 ? 28 : width <= 959 ? 32 : 36,
    gutter: width <= 374 ? 16 : width <= 600 ? 20 : width <= 1023 ? 24 : width <= 1199 ? 32 : 56,
    h2Mb: width <= 600 ? 14 : 16,
    teamTop: width <= 600 ? 20 : 24,
    mainGap: width <= 600 ? 24 : 28,
    treePad: width <= 600 ? ['16px', '16px', '16px', '16px'] : ['20px', '24px', '24px', '24px'],
  };
}

async function readHierarchyMetrics(page: Page) {
  return page.evaluate(() => {
    const q = (selector: string) => document.querySelector<HTMLElement>(selector)!;
    const rect = (selector: string) => q(selector).getBoundingClientRect();
    const css = (selector: string) => getComputedStyle(q(selector));
    const nav = rect('nav.civ-chapters');
    const hero = rect('header.civ-identity');
    const lefts = ['.dh-hero-top', '.dh-hero-body', 'nav.civ-chapters a:first-child', '.ds-grid', '.ds-full', '.detail-source'].map(
      (selector) => rect(selector).left,
    );
    const tree = css('.civ-techtree');
    return {
      h1Size: Number.parseFloat(css('.civ-identity h1').fontSize),
      h2Size: Number.parseFloat(css('#civ-bonus-title').fontSize),
      chapterGap: rect('#bonuses').top - nav.bottom,
      gutter: rect('.ds-grid').left,
      spread: Math.max(...lefts) - Math.min(...lefts),
      heroX: hero.left,
      heroWidth: hero.width,
      innerWidth,
      heroRadius: css('header.civ-identity').borderRadius,
      seam: nav.top - hero.bottom,
      h2Mb: Number.parseFloat(css('#civ-bonus-title').marginBottom),
      teamTop: Number.parseFloat(css('.civ-team').marginTop),
      mainGap: Number.parseFloat(css('.ds-main').rowGap),
      treePad: [tree.paddingTop, tree.paddingRight, tree.paddingBottom, tree.paddingLeft],
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
}

async function expectNumsUnwrapped(page: Page, label: string) {
  const wrapped = await page.locator('#bonuses .num.nw').evaluateAll((els) =>
    els
      .filter((el) => {
        const style = getComputedStyle(el);
        const box = el.getBoundingClientRect();
        if (style.display === 'none' || style.visibility === 'hidden' || box.width === 0 || box.height === 0) return false;
        const tops = [...el.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0).map((rect) => rect.top);
        return tops.length > 1 && Math.max(...tops) - Math.min(...tops) > 6;
      })
      .map((el) => el.textContent?.trim()),
  );
  expect(wrapped, `${label} numeric wrapping`).toEqual([]);
}

test.describe('issue 1833 civilization detail hierarchy acceptance', () => {
  test('visual hierarchy, six-edge alignment, full-width seam, and three-level reading rhythm', async ({ page }) => {
    test.setTimeout(180000);
    const errors = watchErrors(page);
    const specs = [
      { width: 1280, height: 800, h1: 44, h2: 24, gap: 36, gutter: 56, h2Mb: 16, teamTop: 24, mainGap: 28, treePad: ['20px', '24px', '24px', '24px'] },
      { width: 390, height: 844, h1: 36, h2: 20, gap: 28, gutter: 20, h2Mb: 14, teamTop: 20, mainGap: 24, treePad: ['16px', '16px', '16px', '16px'] },
    ] as const;
    for (const spec of specs)
      for (const theme of ['light', 'dark'] as const)
        for (const civ of ['Aztecs', 'Ethiopians'] as const) {
          const label = `${civ} ${theme} ${spec.width}`;
          await page.setViewportSize({ width: spec.width, height: spec.height });
          await openCiv(page, civ, theme);
          const metrics = await readHierarchyMetrics(page);
          expect(metrics.h1Size, label).toBeCloseTo(spec.h1, 1);
          expect(metrics.h2Size, label).toBeCloseTo(spec.h2, 1);
          expect(metrics.h1Size, label).toBeGreaterThan(metrics.h2Size);
          expect(metrics.chapterGap, label).toBeCloseTo(spec.gap, 1);
          expect(metrics.gutter, label).toBeCloseTo(spec.gutter, 1);
          expect(metrics.spread, label).toBeLessThanOrEqual(1);
          expect(Math.abs(metrics.heroX), label).toBeLessThanOrEqual(0.5);
          expect(Math.abs(metrics.heroWidth - metrics.innerWidth), label).toBeLessThanOrEqual(1);
          expect(metrics.heroRadius, label).toBe('0px');
          expect(Math.abs(metrics.seam), label).toBeLessThanOrEqual(1);
          expect(metrics.h2Mb, label).toBeCloseTo(spec.h2Mb, 1);
          expect(metrics.teamTop, label).toBeCloseTo(spec.teamTop, 1);
          expect(metrics.mainGap, label).toBeCloseTo(spec.mainGap, 1);
          expect(metrics.treePad, label).toEqual([...spec.treePad]);
          expect(metrics.overflow, label).toBeLessThanOrEqual(0);
          await expectNumsUnwrapped(page, label);
        }
    for (const width of [1024, 960, 768, 360, 320] as const) {
      const spec = hierarchySpec(width);
      await page.setViewportSize({ width, height: 800 });
      await openCiv(page, 'Ethiopians', 'light');
      const metrics = await readHierarchyMetrics(page);
      const label = `responsive ${width}`;
      expect(metrics.h1Size, label).toBeCloseTo(spec.h1, 1);
      expect(metrics.h2Size, label).toBeCloseTo(spec.h2, 1);
      expect(metrics.chapterGap, label).toBeCloseTo(spec.gap, 1);
      expect(metrics.gutter, label).toBeCloseTo(spec.gutter, 1);
      expect(metrics.spread, label).toBeLessThanOrEqual(1);
      expect(Math.abs(metrics.seam), label).toBeLessThanOrEqual(1);
      expect(metrics.overflow, label).toBeLessThanOrEqual(0);
    }
    expect(errors).toEqual([]);
  });

  test('long names wrap without indentation, medium widths stay clean, issue 1829 actions remain, and extreme numbers stay intact', async ({ page }) => {
    test.setTimeout(120000);
    const errors = watchErrors(page);
    for (const width of [1280, 1031, 960, 390, 360, 320] as const)
      for (const civ of ['Ethiopians', 'Hindustanis', 'Persians'] as const) {
        const label = `${civ} ${width}`;
        await page.setViewportSize({ width, height: width <= 600 ? 844 : 800 });
        await openCiv(page, civ);
        const metrics = await page.evaluate(() => {
          const h1 = document.querySelector<HTMLElement>('.civ-identity h1')!;
          const span = h1.querySelector<HTMLElement>('span')!;
          const cta = document.querySelector<HTMLElement>('[data-testid="civ-head-techtree"]')!;
          const copy = document.querySelector<HTMLElement>('.civ-identity-secondary .detail-copy-button.is-icon-only')!;
          const profile = document.querySelector<HTMLElement>('[data-testid="civ-profile-card"]')!;
          const h1Rect = h1.getBoundingClientRect();
          const spanRect = span.getBoundingClientRect();
          const ctaRect = cta.getBoundingClientRect();
          const copyRect = copy.getBoundingClientRect();
          const profileText = profile.textContent ?? '';
          return {
            overflow: document.documentElement.scrollWidth - window.innerWidth,
            h1Left: h1Rect.left,
            h1Font: Number.parseFloat(getComputedStyle(h1).fontSize),
            h1Top: h1Rect.top,
            spanLeft: spanRect.left,
            spanTop: spanRect.top,
            spanRight: spanRect.right,
            innerWidth,
            innerHeight,
            ctaTop: ctaRect.top,
            ctaBottom: ctaRect.bottom,
            secondaryControls: document.querySelectorAll('.civ-identity-secondary a, .civ-identity-secondary button').length,
            copyIcon: document.querySelectorAll('.civ-identity-secondary .detail-copy-button.is-icon-only').length,
            copyWidth: copyRect.width,
            copyHeight: copyRect.height,
            profileTools: document.querySelectorAll('[data-testid="civ-profile-card"] .civ-profile-tools a').length,
            profileHasPrep:
              profileText.includes('准备一局') && profileText.includes('推荐阵容') && !profileText.includes('单位 ·') && !profileText.includes('独特单位'),
            profileDuplicates: ['官方定位', '首发版本', '文明标签'].filter((text) => profileText.includes(text)),
          };
        });
        expect(metrics.overflow, label).toBeLessThanOrEqual(0);
        expect(metrics.spanRight, label).toBeLessThanOrEqual(metrics.innerWidth + 1);
        const shouldWrap = (civ === 'Ethiopians' && width <= 390) || (civ === 'Hindustanis' && width <= 320);
        expect(metrics.spanTop >= metrics.h1Top + metrics.h1Font * 0.8, `${label} wrap state`).toBe(shouldWrap);
        if (shouldWrap) expect(Math.abs(metrics.spanLeft - metrics.h1Left), label).toBeLessThanOrEqual(1);
        expect(metrics.ctaTop, label).toBeGreaterThanOrEqual(0);
        expect(metrics.ctaBottom, label).toBeLessThanOrEqual(metrics.innerHeight);
        if (width <= 390) expect(metrics.ctaBottom, label).toBeLessThanOrEqual(metrics.innerHeight * 0.6);
        expect(metrics.secondaryControls, label).toBe(3);
        expect(metrics.copyIcon, label).toBe(1);
        expect(metrics.copyWidth, label).toBeGreaterThanOrEqual(44);
        expect(metrics.copyHeight, label).toBeGreaterThanOrEqual(44);
        expect(metrics.profileTools, label).toBe(4);
        expect(metrics.profileHasPrep, label).toBe(true);
        expect(metrics.profileDuplicates, label).toEqual([]);
        await expectNumsUnwrapped(page, label);
      }
    expect(errors).toEqual([]);
  });

  test('chapter clicks, cold direct links, sticky clearance, and mobile horizontal last item stay synchronized', async ({ page }) => {
    test.setTimeout(180000);
    const errors = watchErrors(page);
    async function expectLanding(civ: string, id: string, label: string, focusSelector: string, titleSelector = focusSelector) {
      await expect(page).toHaveURL(new RegExp(`#\\/civ\\/${civ}#${id}$`));
      await expect(page.locator('nav.civ-chapters [aria-current="location"]')).toHaveText(label);
      await expect(page.locator(focusSelector)).toBeFocused();
      await expect
        .poll(
          () =>
            page.evaluate(
              ([navSelector, targetSelector]) => {
                const nav = document.querySelector<HTMLElement>(navSelector);
                const target = document.querySelector<HTMLElement>(targetSelector);
                return nav && target ? target.getBoundingClientRect().top - nav.getBoundingClientRect().bottom : -999;
              },
              ['nav.civ-chapters', titleSelector],
            ),
          { timeout: 15000 },
        )
        .toBeGreaterThanOrEqual(-1);
    }
    for (const [width, height] of [
      [1280, 800],
      [390, 844],
    ] as const)
      for (const theme of ['light', 'dark'] as const)
        for (const civ of ['Aztecs', 'Ethiopians'] as const) {
          await page.setViewportSize({ width, height });
          await openCiv(page, civ, theme);
          await expect(page.locator('nav.civ-chapters [aria-current="location"]')).toHaveText('身份');
          for (const [id, label, focus, title] of [
            ['bonuses', '加成', '#civ-bonus-title', '#civ-bonus-title'],
            ['kit', '套件', '#civ-kit-title', '#civ-kit-title'],
            ['bonuses', '加成', '#civ-bonus-title', '#civ-bonus-title'],
            ['techtree', '科技树', '#techtree', '#civ-tt-title'],
          ] as const) {
            await page.locator('nav.civ-chapters').getByRole('link', { name: label, exact: true }).click();
            await expectLanding(civ, id, label, focus, title);
          }
          if (width === 390) {
            const sizes = await page.locator('nav.civ-chapters a').evaluateAll((els) =>
              els.map((el) => {
                const rect = el.getBoundingClientRect();
                return { width: rect.width, height: rect.height };
              }),
            );
            expect(sizes).toHaveLength(7);
            for (const size of sizes) {
              expect(size.width).toBeGreaterThanOrEqual(44);
              expect(size.height).toBeGreaterThanOrEqual(44);
            }
            await page.locator('nav.civ-chapters').evaluate((el) => {
              el.scrollLeft = el.scrollWidth - el.clientWidth;
              el.dispatchEvent(new Event('scroll'));
            });
            await page.locator('nav.civ-chapters').getByRole('link', { name: '工具', exact: true }).click();
            await expectLanding(civ, 'more', '工具', '#civ-more-title');
          }
        }
    for (const [id, label, title] of [
      ['bonuses', '加成', '#civ-bonus-title'],
      ['techtree', '科技树', '#civ-tt-title'],
    ] as const) {
      await page.setViewportSize({ width: 390, height: 844 });
      await openCiv(page, 'Ethiopians', 'dark', `#${id}`);
      await expect(page.locator('nav.civ-chapters [aria-current="location"]')).toHaveText(label);
      await expect
        .poll(
          () =>
            page.evaluate(
              ([navSelector, targetSelector]) => {
                const nav = document.querySelector<HTMLElement>(navSelector);
                const target = document.querySelector<HTMLElement>(targetSelector);
                return nav && target ? target.getBoundingClientRect().top - nav.getBoundingClientRect().bottom : -999;
              },
              ['nav.civ-chapters', title],
            ),
          { timeout: 15000 },
        )
        .toBeGreaterThanOrEqual(-1);
    }
    expect(errors).toEqual([]);
  });

  test('issue 1779 numeric color isolation and issue 1694 evidence button hit areas survive', async ({ page }) => {
    test.setTimeout(90000);
    const errors = watchErrors(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await openCiv(page, 'Aztecs');
    await expect(page.locator('#patches .et-group').first()).toBeVisible();
    const firstAction = page.locator('[data-bonus-id="Aztecs-0"] .brow-action');
    await firstAction.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    const colors = await page.evaluate(() => {
      const gold = document.querySelector<HTMLElement>('.civ-read .brow-t .num');
      const dialogNum = document.querySelector<HTMLElement>('dialog[open] .num');
      const patchNum = document.querySelector<HTMLElement>('#patches .num');
      return {
        gold: gold ? getComputedStyle(gold).color : '',
        dialog: dialogNum ? getComputedStyle(dialogNum).color : null,
        patches: patchNum ? getComputedStyle(patchNum).color : null,
      };
    });
    expect(colors.gold).toBeTruthy();
    expect(colors.dialog).not.toBe(colors.gold);
    expect(colors.patches).not.toBe(colors.gold);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(firstAction).toBeFocused();

    for (const width of [360, 390, 600, 601, 768, 1280] as const) {
      await page.setViewportSize({ width, height: 900 });
      await expect
        .poll(() =>
          page
            .locator('.brow-action')
            .first()
            .boundingBox()
            .then((box) => box?.width ?? 0),
        )
        .toBeGreaterThan(0);
      const audit = await page.locator('.brow-action').evaluateAll((els) =>
        els.map((el) => {
          const box = el.getBoundingClientRect();
          const icon = el.querySelector('svg')?.getBoundingClientRect();
          return { width: box.width, height: box.height, iconWidth: icon?.width ?? 0, iconHeight: icon?.height ?? 0 };
        }),
      );
      expect(audit.length).toBeGreaterThanOrEqual(5);
      for (const item of audit) {
        expect(item.width, `${width} action width`).toBeGreaterThanOrEqual(44);
        expect(item.height, `${width} action height`).toBeGreaterThanOrEqual(44);
        expect(item.iconWidth, `${width} icon width`).toBeCloseTo(18, 1);
        expect(item.iconHeight, `${width} icon height`).toBeCloseTo(18, 1);
      }
      await expect(page.locator('.civ-bonus-hint-wide')).toHaveCount(0);
      await expect(page.locator('.civ-bonus-hint-narrow')).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
    expect(errors).toEqual([]);
  });

  test('unit, building, technology, and bonus detail pages keep pixel-identical baseline spacing', async ({ page }) => {
    test.setTimeout(90000);
    const errors = watchErrors(page);
    const routes = [
      { route: '/unit/38', ready: '#unit h1', h1: '#unit h1', nav: 'nav.ud-jump', desktop: [36, 12, 40], mobile: [22, 12, 14] },
      { route: '/building/82', ready: '#building h1', h1: '#building h1', nav: 'nav.bd-jump', desktop: [36, 12, 40], mobile: [22, 12, 14] },
      { route: '/tech/34', ready: '#tech h1', h1: '#tech h1', nav: 'nav.td-jump', desktop: [36, 20, 40], mobile: [22, 12, 14] },
      { route: '/civ/Britons/bonus/team', ready: '#bonus .dhead h1', h1: '#bonus .dhead h1', nav: '', desktop: [36, 0, 40], mobile: [28, 0, 14] },
    ] as const;
    for (const item of routes)
      for (const width of [1280, 390] as const) {
        await page.setViewportSize({ width, height: width === 390 ? 844 : 800 });
        await openRoute(page, item.route, 'light', item.ready);
        const metrics = await page.evaluate(
          ({ h1Selector, navSelector }) => {
            const h1 = document.querySelector<HTMLElement>(h1Selector)!;
            const nav = navSelector ? document.querySelector<HTMLElement>(navSelector) : null;
            const after = document.querySelector<HTMLElement>('.ds-context-bar') ?? document.querySelector<HTMLElement>('.ds-grid');
            const grid = document.querySelector<HTMLElement>('.ds-grid')!;
            return {
              h1Size: Number.parseFloat(getComputedStyle(h1).fontSize),
              chapterGap: nav && after ? after.getBoundingClientRect().top - nav.getBoundingClientRect().bottom : null,
              gutter: grid.getBoundingClientRect().left,
              overflow: document.documentElement.scrollWidth - window.innerWidth,
            };
          },
          { h1Selector: item.h1, navSelector: item.nav },
        );
        const [h1Size, gap, gutter] = width === 390 ? item.mobile : item.desktop;
        expect(metrics.h1Size, `${item.route} h1 ${width}`).toBeCloseTo(h1Size, 1);
        if (item.nav) expect(metrics.chapterGap, `${item.route} gap ${width}`).toBeCloseTo(gap, 1);
        else expect(metrics.chapterGap, `${item.route} no nav ${width}`).toBeNull();
        expect(metrics.gutter, `${item.route} gutter ${width}`).toBeCloseTo(gutter, 1);
        expect(metrics.overflow, `${item.route} overflow ${width}`).toBeLessThanOrEqual(0);
      }
    expect(errors).toEqual([]);
  });

  test('dual-theme cold-load axe scans have zero WCAG violations and minimum text size stays at least 12px', async ({ page }) => {
    test.setTimeout(180000);
    const errors = watchErrors(page);
    for (const [width, height] of [
      [1280, 800],
      [390, 844],
    ] as const)
      for (const theme of ['light', 'dark'] as const)
        for (const civ of ['Aztecs', 'Ethiopians'] as const) {
          const label = `${civ} ${theme} ${width}`;
          await page.setViewportSize({ width, height });
          await openCiv(page, civ, theme);
          const regions = ['header.civ-identity', 'nav.civ-chapters', '#bonuses', '#kit', '[data-testid="civ-profile-card"]'];
          const wcag = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']);
          const contrast = new AxeBuilder({ page }).withRules(['color-contrast']);
          for (const region of regions) {
            await expect(page.locator(region).first()).toBeVisible();
            wcag.include(region);
            contrast.include(region);
          }
          expect((await wcag.analyze()).violations, `${label} wcag`).toEqual([]);
          expect((await contrast.analyze()).violations, `${label} contrast`).toEqual([]);
          const minFont = await page.evaluate(() => {
            let min = Infinity;
            for (const el of [...document.querySelectorAll<HTMLElement>('main *')]) {
              const style = getComputedStyle(el);
              const rect = el.getBoundingClientRect();
              if (style.display === 'none' || style.visibility === 'hidden' || rect.width === 0 || rect.height === 0) continue;
              const ownText = [...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim().length > 0);
              if (ownText) min = Math.min(min, Number.parseFloat(style.fontSize));
            }
            return min;
          });
          expect(minFont, `${label} minimum font`).toBeGreaterThanOrEqual(12);
          expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), label).toBe(true);
        }
    expect(errors).toEqual([]);
  });
});
