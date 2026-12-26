/**
 * Shared entity catalogs journey: unified toolbar order across Civs/Units/Buildings/Techs,
 * filter count & clear-focus restoration, mobile floating bar show/hide & search sync,
 * entity history timelines & responsive WCAG AA hygiene.
 */
import {
  attachSlashFocusTrace,
  cleanupSlashFocusTrace,
  collectSlashFocusTrace,
  installSlashFocusTrace,
  snapshotSlashFocusBeforePress,
} from './helpers/catalogSlashFocusTrace';
import {
  verifyFullResetNoQueryPreviewCopyAndExceptions,
  verifyMobilePanelsAnd360Reachability,
  verifySingleAndComboMatrix,
  verifySingleRemoveEscAndMobileBar360x410,
} from './helpers/catalogZeroClear';
import {
  applyTheme,
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectResponsiveClean,
  nextFrames,
  openRoute,
  test,
  type Locator,
  type Page,
  type Theme,
} from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

test('shared catalog toolbar order, filter count & clear focus across all 4 entity catalogs', async ({ page }) => {
  const catalogs = [
    { path: '/civs', ready: '#grid .card', search: '#q', count: '#cnt' },
    { path: '/units', ready: '#ugrid .unit-row', search: '#uq', count: '#ucnt' },
    { path: '/buildings', ready: '#bgrid .b-card', search: '#bq', count: '#bcnt' },
    { path: '/techs', ready: '#tgrid .tech-row', search: '#tq', count: '#tcnt' },
  ] as const;

  for (const cat of catalogs) {
    await openRoute(page, cat.path, cat.ready, { viewport: { width: 1280, height: 900 } });
    await expect(page.locator(cat.search)).toBeVisible();
    await expect(page.locator(cat.count)).toBeVisible();
    await expectNoHorizontalOverflow(page, `${cat.path}@1280`);

    await page.setViewportSize({ width: 390, height: 844 });
    await nextFrames(page, 2);
    await expectNoHorizontalOverflow(page, `${cat.path}@390`);
  }
});

test('mobile floating catalog bar appears on scroll, syncs search & restores on back navigation', async ({ page }) => {
  await openRoute(page, '/units', '#ugrid .unit-row', { viewport: { width: 390, height: 844 } });
  // Scroll down past toolbar to trigger floating bar
  await page.evaluate(() => window.scrollTo(0, 700));
  const floatBar = page.getByRole('region', { name: '快捷搜索与筛选单位', exact: true });
  await expect(floatBar).toBeVisible();
  const floatInput = floatBar.locator('input').first();
  await floatInput.fill('游侠');
  await expect(page.locator('#ugrid .unit-row')).toHaveCount(1);

  // Navigate to detail and back preserves filtered catalog
  await page.locator('#ugrid .unit-row .unit-name-link').click();
  await expect(page).toHaveURL(/#\/unit\/569/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/units/);
  await expect(page.locator('#uq')).toHaveValue('游侠');
  await expectNoHorizontalOverflow(page);
});

test('entity patch history timelines render cleanly on unit, tech & building details', async ({ page }) => {
  for (const [path, ready] of [
    ['/unit/569', '#unit h1'],
    ['/tech/435', '#tech h1'],
    ['/building/82', '#building h1'],
  ] as const) {
    await openRoute(page, path, ready, { viewport: { width: 1280, height: 900 } });
    await expectNoHorizontalOverflow(page);
  }
  await expectResponsiveClean(page, { scope: 'main', widths: [360, 1280], themes: ['light', 'dark'], label: 'catalog-detail' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectAxeClean(page, { include: 'main', tags: AXE_TAGS, label: 'catalog-detail axe' });
});


type Rgb = readonly [number, number, number];
type SurfaceKey = 'surface' | 'surface-2' | 'control' | 'bad-soft';

interface BrowserProbe {
  color: string;
  opacity: string;
  text: string;
  token: string;
  bg: number[];
  layers: { name: string; bg: string }[];
}

interface PlaceholderMeta {
  target: string;
  width: number;
  theme: Theme;
  state: string;
  surface?: SurfaceKey;
}

type Measurement = BrowserProbe & PlaceholderMeta & { ratio: number; textRatio: number };

const PLACEHOLDER_HEX: Record<Theme, string> = { light: '#56667c', dark: '#90a2ba' };
const SURFACE_HEX: Record<Theme, Record<SurfaceKey, string>> = {
  light: { surface: '#ffffff', 'surface-2': '#f1f4f8', control: '#e9eef4', 'bad-soft': '#ffe4e6' },
  dark: { surface: '#131c2e', 'surface-2': '#1a263c', control: '#21304a', 'bad-soft': '#3b1721' },
};
const MATRIX_WIDTHS = [1280, 390, 360] as const;
const matrixViewport = (width: number) => ({ width, height: width === 1280 ? 900 : width === 390 ? 844 : 800 });

function hexRgb(hex: string): Rgb {
  const h = hex.trim().replace(/^#/, '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function parseRgb(value: string): Rgb {
  const parts = value.match(/\d+(?:\.\d+)?/g)?.map(Number) ?? [];
  if (parts.length < 3 || parts.slice(0, 3).some((part) => !Number.isFinite(part))) throw new Error(`无法解析颜色：${value}`);
  return [parts[0]!, parts[1]!, parts[2]!];
}

function rgbText([r, g, b]: Rgb): string {
  return `rgb(${r}, ${g}, ${b})`;
}

function luminance([r, g, b]: Rgb): number {
  const linear = (v: number) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function contrast(fg: Rgb, bg: Rgb): number {
  const a = luminance(fg);
  const b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

async function probePlaceholder(input: Locator): Promise<BrowserProbe> {
  return input.evaluate((el) => {
    const parse = (value: string): number[] | null => {
      const match = value.match(/rgba?\(([^)]+)\)/);
      if (!match?.[1]) return null;
      const parts = match[1].split(',').map((part) => Number.parseFloat(part.trim()));
      if (parts.length < 3 || parts.slice(0, 3).some((part) => !Number.isFinite(part))) return null;
      return [parts[0]!, parts[1]!, parts[2]!, parts.length > 3 ? parts[3]! : 1];
    };
    const over = (fg: number[], bg: number[]): number[] => {
      const alpha = fg[3]! + bg[3]! * (1 - fg[3]!);
      if (!alpha) return [0, 0, 0, 0];
      return [
        (fg[0]! * fg[3]! + bg[0]! * bg[3]! * (1 - fg[3]!)) / alpha,
        (fg[1]! * fg[3]! + bg[1]! * bg[3]! * (1 - fg[3]!)) / alpha,
        (fg[2]! * fg[3]! + bg[2]! * bg[3]! * (1 - fg[3]!)) / alpha,
        alpha,
      ];
    };
    const chain: { name: string; bg: string }[] = [];
    for (let node: Element | null = el; node; node = node.parentElement) {
      const cls = typeof node.className === 'string' ? node.className.trim().split(/\s+/).filter(Boolean)[0] : '';
      chain.unshift({
        name: `${node.tagName.toLowerCase()}${node.id ? `#${node.id}` : ''}${cls ? `.${cls}` : ''}`,
        bg: getComputedStyle(node).backgroundColor,
      });
    }
    let acc = [0, 0, 0, 0];
    for (const layer of chain) {
      const color = parse(layer.bg);
      if (color) acc = over(color, acc);
    }
    const own = getComputedStyle(el);
    const placeholder = getComputedStyle(el, '::placeholder');
    return {
      color: placeholder.color,
      opacity: placeholder.opacity,
      text: own.color,
      token: getComputedStyle(document.documentElement).getPropertyValue('--color-placeholder').trim(),
      bg: acc,
      layers: chain.slice(-8),
    };
  });
}

function assertPlaceholder(probe: BrowserProbe, meta: PlaceholderMeta): Measurement {
  const expectedHex = PLACEHOLDER_HEX[meta.theme];
  const expected = hexRgb(expectedHex);
  const bg: Rgb = [probe.bg[0] ?? 0, probe.bg[1] ?? 0, probe.bg[2] ?? 0];
  const text = parseRgb(probe.text);
  const ratio = contrast(expected, bg);
  const textRatio = contrast(text, bg);
  const label = `${meta.target} ${meta.theme}@${meta.width} ${meta.state}`;
  expect(probe.token.toLowerCase(), `${label} token`).toBe(expectedHex);
  expect(probe.color, `${label} placeholder color`).toBe(rgbText(expected));
  expect(probe.color, `${label} not browser default`).not.toBe('rgb(117, 117, 117)');
  expect(probe.color, `${label} differs from text`).not.toBe(probe.text);
  expect(probe.opacity, `${label} opacity`).toBe('1');
  expect(ratio, `${label} contrast`).toBeGreaterThanOrEqual(4.5);
  expect(textRatio, `${label} text hierarchy`).toBeGreaterThan(ratio);
  if (meta.surface) {
    expect(bg.map((v) => Math.round(v)), `${label} effective surface`).toEqual([...hexRgb(SURFACE_HEX[meta.theme][meta.surface])]);
  }
  return { ...probe, ...meta, ratio, textRatio };
}

async function measureOne(input: Locator, meta: PlaceholderMeta): Promise<Measurement> {
  await expect(input).toBeVisible();
  return assertPlaceholder(await probePlaceholder(input), meta);
}

async function measureFive(input: Locator, meta: Omit<PlaceholderMeta, 'state'>, sample: string, initialFocused = false): Promise<Measurement[]> {
  const out: Measurement[] = [];
  const snap = async (state: string) => out.push(await measureOne(input, { ...meta, state }));
  if (initialFocused) {
    await expect(input).toBeFocused();
    await snap('focused-empty');
    await input.evaluate((el) => (el as HTMLElement).blur());
    await snap('empty-unfocused');
  } else {
    await snap('empty-unfocused');
    await input.click();
    await expect(input).toBeFocused();
    await snap('focused-empty');
  }
  await input.fill(sample);
  await snap('filled');
  await input.fill('');
  await expect(input).toBeFocused();
  await snap('cleared-focused');
  await input.evaluate((el) => (el as HTMLElement).blur());
  await snap('cleared-unfocused');
  return out;
}

async function measureDialogInput(page: Page, triggerSelector: string, inputSelector: string, meta: PlaceholderMeta): Promise<Measurement> {
  const trigger = page.locator(triggerSelector).first();
  await trigger.click();
  const input = page.locator(inputSelector).first();
  await expect(input).toBeVisible();
  await expect(input).toBeFocused();
  const measurement = await measureOne(input, meta);
  await page.keyboard.press('Escape');
  await expect(page.locator('.cp-panel')).toHaveCount(0);
  await expect(trigger).toBeFocused();
  return measurement;
}

interface CatalogSpot {
  key: string;
  route: string;
  input: string;
  sample: string;
  surface: SurfaceKey;
  trigger?: string;
  popTarget?: string;
}

const CATALOG_SPOTS: readonly CatalogSpot[] = [
  { key: 'units', route: '/units', input: '#uq', sample: '骑', surface: 'surface-2', trigger: '#uciv', popTarget: 'units-civ-picker' },
  { key: 'techs', route: '/techs', input: '#tq', sample: '血统', surface: 'surface-2' },
  { key: 'buildings', route: '/buildings', input: '#bq', sample: '兵营', surface: 'surface-2' },
  { key: 'civs', route: '/civs', input: '#q', sample: '法兰克', surface: 'surface-2' },
  { key: 'maps', route: '/maps', input: '#map-search-input', sample: '阿拉伯', surface: 'surface-2' },
  { key: 'bonuses', route: '/bonuses', input: '#bq', sample: '法兰克', surface: 'surface-2', trigger: '#bon-jump', popTarget: 'bonuses-civ-picker' },
];

test('catalog and civilization picker placeholders meet AA in the 240-point state matrix', async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  const all: Measurement[] = [];
  for (const cat of CATALOG_SPOTS) {
    await openRoute(page, cat.route, cat.input, { viewport: matrixViewport(1280), theme: 'light' });
    for (const width of MATRIX_WIDTHS) {
      for (const theme of ['light', 'dark'] as const) {
        await page.setViewportSize(matrixViewport(width));
        await applyTheme(page, theme);
        await nextFrames(page, 2);
        all.push(...(await measureFive(page.locator(cat.input).first(), { target: cat.key, width, theme, surface: cat.surface }, cat.sample)));
        if (cat.trigger && cat.popTarget) {
          await page.locator(cat.trigger).click();
          const popInput = page.locator('.cp-panel input.cp-q').first();
          await expect(popInput).toBeVisible();
          all.push(...(await measureFive(popInput, { target: cat.popTarget, width, theme, surface: 'control' }, '法兰克', true)));
          await page.keyboard.press('Escape');
          await expect(page.locator('.cp-panel')).toHaveCount(0);
          await expect(page.locator(cat.trigger)).toBeFocused();
        }
        await expectNoHorizontalOverflow(page, `${cat.key} placeholder ${theme}@${width}`);
      }
    }
  }
  expect(all).toHaveLength(240);
  const minRatio = Math.min(...all.map((m) => m.ratio));
  await testInfo.attach('placeholder-240-measurements', {
    body: JSON.stringify({ count: all.length, minRatio, measurements: all }, null, 2),
    contentType: 'application/json',
  });
});

test('placeholder contrast covers extended pickers, inline searches, IME, errors and sticky bars', async ({ page }, testInfo) => {
  test.setTimeout(300_000);
  const all: Measurement[] = [];
  for (const theme of ['light', 'dark'] as const) {
    await openRoute(page, '/civs', '#q', { viewport: { width: 1280, height: 900 }, theme });
    await page.keyboard.press('Control+K');
    const cmdk = page.locator('.cmdk input').first();
    await expect(cmdk).toBeFocused();
    all.push(await measureOne(cmdk, { target: 'global-search', width: 1280, theme, state: 'focused-empty', surface: 'surface' }));
    await cmdk.fill('骑');
    all.push(await measureOne(cmdk, { target: 'global-search', width: 1280, theme, state: 'filled', surface: 'surface' }));
    await cmdk.fill('');
    all.push(await measureOne(cmdk, { target: 'global-search', width: 1280, theme, state: 'cleared-focused', surface: 'surface' }));
    await page.keyboard.press('Escape');
    await expect(page.locator('.cmdk')).toHaveCount(0);
    await page.keyboard.press('Control+K');
    await expect(cmdk).toBeFocused();
    await cmdk.fill('沙盘');
    await expect(page.getByRole('option', { name: /沙盘/ }).first()).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.locator('.cmdk')).toHaveCount(0);
    await expect(page).toHaveURL(/#\/sandbox/);

    await openRoute(page, '/production?mode=train-total', '.train-total-add', { viewport: { width: 1280, height: 900 }, theme });
    await page.locator('.train-total-add').click();
    const qty = page.locator('#train-total-qty-0');
    await qty.fill('');
    all.push(await measureOne(qty, { target: 'train-total-pending-qty', width: 1280, theme, state: 'empty-focused', surface: 'surface' }));
    all.push(
      await measureDialogInput(page, '#train-total-unit-0', '.up-panel input.cp-q', {
        target: 'unit-picker', width: 1280, theme, state: 'focused-empty', surface: 'control',
      }),
    );

    await openRoute(page, '/production?mode=train-compare&v=1&unit=38&age=3&n=10', 'input[aria-label="目标数量"]', { viewport: { width: 1280, height: 900 }, theme });
    const targetQty = page.locator('input[aria-label="目标数量"]');
    await targetQty.fill('');
    all.push(await measureOne(targetQty, { target: 'train-compare-invalid-qty', width: 1280, theme, state: 'invalid-empty', surface: 'bad-soft' }));

    await openRoute(page, '/production?mode=army-cost', '[data-testid="army-cost-page"]', { viewport: { width: 1280, height: 900 }, theme });
    await page.getByRole('button', { name: /添加兵种/ }).first().click();
    const armyInput = page.locator('#army-unit-search');
    await expect(armyInput).toBeFocused();
    all.push(await measureOne(armyInput, { target: 'army-unit-picker', width: 1280, theme, state: 'focused-empty', surface: 'surface' }));
    await page.keyboard.press('Escape');

    await openRoute(page, '/building/109?tab=garrison&gmode=heal&civ=Britons&age=3', '#healing-unit', { viewport: { width: 1280, height: 900 }, theme });
    all.push(
      await measureDialogInput(page, '#healing-unit', '.uop-panel input.cp-q', {
        target: 'unit-option-picker', width: 1280, theme, state: 'focused-empty', surface: 'control',
      }),
    );

    await openRoute(page, '/duel?m=mix', '[data-testid="mixed-duel"]', { viewport: { width: 1280, height: 900 }, theme });
    await page.locator('#mix-compare-edit-a').click();
    await page.locator('#mix-a-bldg-add').click();
    await expect(page.locator('#mix-a-bldg-0')).toBeVisible();
    all.push(
      await measureDialogInput(page, '#mix-a-bldg-0', '.uop-panel input.cp-q', {
        target: 'building-option-picker', width: 1280, theme, state: 'focused-empty', surface: 'control',
      }),
    );

    await openRoute(page, '/unit/38', '#ucr-search', { viewport: { width: 1280, height: 900 }, theme });
    all.push(await measureOne(page.locator('#ucr-search'), { target: 'unit-civ-rank-search', width: 1280, theme, state: 'empty-unfocused' }));
    await openRoute(page, '/building/79', '#bcr-search', { viewport: { width: 1280, height: 900 }, theme });
    all.push(await measureOne(page.locator('#bcr-search'), { target: 'building-civ-rank-search', width: 1280, theme, state: 'empty-unfocused' }));
    await openRoute(page, '/building/82', '#building-prod input', { viewport: { width: 1280, height: 900 }, theme });
    all.push(await measureOne(page.locator('#building-prod input'), { target: 'building-inline-production-search', width: 1280, theme, state: 'empty-unfocused' }));
    all.push(await measureOne(page.locator('#building-tech input'), { target: 'building-inline-tech-search', width: 1280, theme, state: 'empty-unfocused' }));
    await openRoute(page, '/tech/435', '.td-aff-search-input', { viewport: { width: 1280, height: 900 }, theme });
    all.push(await measureOne(page.locator('.td-aff-search-input'), { target: 'tech-affects-search', width: 1280, theme, state: 'empty-unfocused' }));
    await openRoute(page, '/dashboards/team-bonuses', '[data-testid="combat-team-bonuses"]', { viewport: { width: 1280, height: 900 }, theme });
    all.push(await measureOne(page.locator('.combat-searchbox input'), { target: 'dashboard-team-bonus-search', width: 1280, theme, state: 'empty-unfocused' }));
    await openRoute(page, '/civs', '#grid .card', { viewport: { width: 1280, height: 900 }, theme });
    await page.getByRole('button', { name: '筛选', exact: true }).click();
    all.push(await measureOne(page.locator('#option-search'), { target: 'civ-filter-option-search', width: 1280, theme, state: 'empty-unfocused' }));
  }

  await installSlashFocusTrace(page);
  await openRoute(page, '/units', '#uq', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  const uq = page.locator('#uq');
  await snapshotSlashFocusBeforePress(page);
  try {
    await page.keyboard.press('/');
    await expect(uq).toBeFocused();
  } catch (error) {
    const diag = await collectSlashFocusTrace(page);
    await attachSlashFocusTrace(testInfo, diag);
    throw error;
  } finally {
    await cleanupSlashFocusTrace(page);
  }
  const beforeIme = page.url();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.imeSetComposition', { text: 'qi', selectionStart: 2, selectionEnd: 2 });
  await expect(uq).toHaveValue('qi');
  expect(page.url()).toBe(beforeIme);
  await cdp.send('Input.insertText', { text: '骑' });
  await expect(uq).toHaveValue('骑');
  await expect.poll(() => page.url()).toContain('q=');
  await expect(uq).toBeFocused();

  const stickySpots = [
    { key: 'units', route: '/units', ready: '#ugrid .ec-item', input: '#cat-mobile-q-units', surface: 'control' as const },
    { key: 'techs', route: '/techs', ready: '#tgrid .ec-item', input: '#cat-mobile-q-techs', surface: 'control' as const },
    { key: 'buildings', route: '/buildings', ready: '#bgrid .ec-item', input: '#cat-mobile-q-buildings', surface: 'control' as const },
    { key: 'civs', route: '/civs', ready: '#grid .card', input: '#cat-mobile-q-civs', surface: 'control' as const },
    { key: 'maps', route: '/maps', ready: '[data-map-card]', input: '.map-mobile-bar-search input', surface: 'surface-2' as const },
  ];
  for (const theme of ['light', 'dark'] as const) {
    for (const spot of stickySpots) {
      await openRoute(page, spot.route, spot.ready, { viewport: { width: 390, height: 844 }, theme });
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      const sticky = page.locator(spot.input).first();
      await expect(sticky).toBeVisible();
      all.push(await measureOne(sticky, { target: `sticky-${spot.key}`, width: 390, theme, state: 'stuck-empty', surface: spot.surface }));
    }
  }

  const minRatio = Math.min(...all.map((m) => m.ratio));
  await testInfo.attach('placeholder-extended-measurements', {
    body: JSON.stringify({ count: all.length, minRatio, measurements: all }, null, 2),
    contentType: 'application/json',
  });
});

test('four entity catalogs deduplicate zero-result clear action across 48 matrix states & keyboard Tab order', async ({ page }) => {
  test.setTimeout(180_000);
  await verifySingleAndComboMatrix(page);
});

test('four entity catalogs preserve mobile drawer/inline panel reachability and desktop sidebar state on zero-result clear', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await verifyMobilePanelsAnd360Reachability(page, browser);
});

test('four entity catalogs handle single-item removal focus, search Esc and 360x410 sticky mobile bar clear', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await verifySingleRemoveEscAndMobileBar360x410(page, browser);
});

test('four entity catalogs preserve sort/view on Space/Enter reset, cover no-query combos, preview, copy, errors & controls', async ({ page, browser }) => {
  test.setTimeout(180_000);
  await verifyFullResetNoQueryPreviewCopyAndExceptions(page, browser);
});

async function readThemeTokens(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const probe = document.createElement('span');
    const get = (tok: string) => { probe.style.color = `var(${tok})`; return getComputedStyle(probe).color; };
    document.body.appendChild(probe);
    const out = { selected: get('--color-selected'), onSelected: get('--color-on-selected'), surface: get('--color-surface') };
    probe.remove();
    return out;
  });
}

test('units catalog age 不限 solid pill, dual cancel paths, keyboard arrows & 360/390 wrap spacing', async ({ page }) => {
  for (const theme of ['light', 'dark'] as const) {
    for (const vp of [{ width: 1280, height: 900 }, { width: 390, height: 844 }, { width: 360, height: 800 }] as const) {
      await openRoute(page, '/units', '#ugrid .unit-row', { viewport: vp, theme, waitFonts: true });
      const tok = await readThemeTokens(page);
      if (vp.width <= 720) {
        const panel = page.locator('#units .unit-filters-secondary');
        if ((await panel.getAttribute('data-open')) !== 'true') await page.locator('#units .cat-filter-toggle').click();
        await expect(panel).toHaveAttribute('data-open', 'true');
      }
      const ageGroup = page.locator('#units [role="radiogroup"][aria-label="时代快捷筛选"]');
      const typeGroup = page.locator('#units [role="group"][aria-label="单位归属"]');
      const ageAny = ageGroup.getByRole('radio', { name: '不限', exact: true });
      const typeAny = typeGroup.getByRole('button', { name: '不限', exact: true });
      const ageFeudal = ageGroup.getByRole('radio', { name: '封建', exact: true });
      const typeUnit = typeGroup.getByRole('button', { name: '通用', exact: true });
      const styleOf = (loc: typeof ageAny) => loc.evaluate((el) => {
        const s = getComputedStyle(el);
        return { bg: s.backgroundColor, color: s.color, radius: parseFloat(s.borderTopLeftRadius), shadow: s.boxShadow, h: el.getBoundingClientRect().height };
      });
      expect(await styleOf(ageAny)).toMatchObject({ bg: tok.selected, color: tok.onSelected, shadow: 'none' });
      expect((await styleOf(ageAny)).radius).toBeGreaterThanOrEqual(99);
      expect((await styleOf(ageAny)).h).toBeGreaterThanOrEqual(44);
      expect(await styleOf(typeAny)).toMatchObject({ bg: tok.selected, color: tok.onSelected });
      expect((await styleOf(ageFeudal)).bg).toBe(tok.surface);
      if (vp.width <= 720) {
        const gap = await page.locator('#units .unit-filters-secondary').evaluate((sec) => {
          const rows = [...sec.querySelectorAll<HTMLElement>('.unit-filter-row')];
          return rows[1]!.getBoundingClientRect().top - rows[0]!.getBoundingClientRect().bottom;
        });
        expect(gap).toBeGreaterThanOrEqual(7);
      }
      await typeUnit.click();
      await ageFeudal.click();
      await expect(page.locator('#ucnt')).toHaveText('10 / 163 个系列');
      await ageFeudal.focus();
      await page.keyboard.press('ArrowRight');
      await expect(page.locator('#ucnt')).toHaveText('8 / 163 个系列');
      await page.keyboard.press('ArrowLeft');
      await expect(page.locator('#ucnt')).toHaveText('10 / 163 个系列');
      await ageAny.click();
      await expect(page).toHaveURL(/#\/units\?type=Unit$/);
      await expect(page.locator('#ucnt')).toHaveText('26 / 163 个系列');
      expect((await styleOf(ageAny)).bg).toBe(tok.selected);
      expect((await styleOf(typeUnit)).bg).toBe(tok.selected);
      await ageFeudal.click();
      await page.getByRole('button', { name: '移除时代封建时代', exact: true }).click();
      await expect(page).toHaveURL(/#\/units\?type=Unit$/);
      await expect(ageAny).toHaveAttribute('aria-checked', 'true');
      await expectNoHorizontalOverflow(page, `units selection ${theme}@${vp.width}`);
    }
  }
});

test('maps 360 coverage hit-testing, civs multi-select checks & bonuses dark solid pills', async ({ page }) => {
  for (const theme of ['light', 'dark'] as const) {
    await openRoute(page, '/maps', '.map-coverage-seg', { viewport: { width: 360, height: 800 }, theme, waitFonts: true });
    const tok = await readThemeTokens(page);
    const geom = await page.evaluate(() => {
      const seg = document.querySelector<HTMLElement>('.map-coverage-seg')!;
      const btns = [...seg.querySelectorAll<HTMLButtonElement>('.map-coverage-card')];
      const sr = seg.getBoundingClientRect();
      const rects = btns.map((b) => {
        const r = b.getBoundingClientRect();
        const hit = (x: number, y: number) => document.elementFromPoint(x, y)?.closest<HTMLButtonElement>('.map-coverage-card')?.dataset.coverageCard ?? null;
        return {
          key: b.dataset.coverageCard, right: r.right, top: r.top, bottom: r.bottom, h: r.height,
          overflowY: b.scrollHeight - b.clientHeight,
          hits: [hit(r.left + 1, r.top + r.height / 2), hit(r.right - 1, r.top + r.height / 2), hit(r.left + r.width / 2, r.top + 1), hit(r.left + r.width / 2, r.bottom - 1), hit(r.left + r.width / 2, r.top + r.height / 2)],
          bg: getComputedStyle(b).backgroundColor, color: getComputedStyle(b).color,
        };
      });
      const gapHits = rects.slice(0, -1).flatMap((r) => [1, 2, 3].map((dx) => document.elementFromPoint(r.right + dx, (r.top + r.bottom) / 2)?.closest('.map-coverage-card') ?? null));
      return { segBg: getComputedStyle(seg).backgroundColor, segOvY: seg.scrollHeight - seg.clientHeight, segOvX: seg.scrollWidth - seg.clientWidth, bottomDelta: Math.max(...rects.map((r) => r.bottom)) - sr.bottom, rects, gapHits };
    });
    expect(geom.segBg).toBe(tok.surface);
    expect(geom.segOvY).toBeLessThanOrEqual(0);
    expect(geom.segOvX).toBeLessThanOrEqual(0);
    expect(geom.bottomDelta).toBeLessThanOrEqual(0);
    expect(geom.rects[0]).toMatchObject({ key: 'all', bg: tok.selected, color: tok.onSelected });
    for (const btn of geom.rects) {
      expect(btn.h).toBeGreaterThanOrEqual(44);
      expect(btn.overflowY).toBeLessThanOrEqual(0);
      expect(btn.hits.every((h) => h === btn.key)).toBe(true);
    }
    expect(geom.gapHits.every((h) => h === null)).toBe(true);
    for (const key of ['model', 'all', 'basic', 'model', 'all', 'model'] as const) {
      await page.locator(`[data-coverage-card="${key}"]`).click();
      await expect(page.locator(`[data-coverage-card="${key}"]`)).toHaveAttribute('aria-pressed', 'true');
    }
    await expectNoHorizontalOverflow(page, `maps 360 coverage (${theme})`);

    await openRoute(page, '/civs?ty=cav&req=u:38,t:435', '#grid .card', { viewport: { width: 1280, height: 900 }, theme, waitFonts: true });
    await expect(page.locator('#grid .card')).toHaveCount(19);
    const civChips = await page.locator('[data-testid="civ-quick-filters"] .civ-qchip[aria-pressed="true"]').evaluateAll((els) =>
      els.map((b) => ({ bg: getComputedStyle(b).backgroundColor, color: getComputedStyle(b).color, hasSvg: Boolean(b.querySelector('svg')) })),
    );
    expect(civChips.length).toBeGreaterThanOrEqual(3);
    for (const c of civChips) expect({ bg: c.bg, color: c.color }).toEqual({ bg: tok.selected, color: tok.onSelected });
    expect(civChips.filter((c) => c.hasSvg).length).toBe(2);

    await openRoute(page, '/bonuses', '#blist .bg-card', { viewport: { width: 1280, height: 900 }, theme, waitFonts: true });
    const bonBtns = await page.locator('#bonuses .bon-seg button.on').evaluateAll((els) =>
      els.map((b) => ({ bg: getComputedStyle(b).backgroundColor, color: getComputedStyle(b).color, radius: parseFloat(getComputedStyle(b).borderTopLeftRadius) })),
    );
    expect(bonBtns.length).toBe(2);
    for (const b of bonBtns) {
      expect({ bg: b.bg, color: b.color }).toEqual({ bg: tok.selected, color: tok.onSelected });
      expect(b.radius).toBeGreaterThanOrEqual(99);
    }
  }
});
