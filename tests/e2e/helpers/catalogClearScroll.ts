import { expect, hashParams, nextFrames, openRoute, type Locator, type Page, type Theme } from './journey';

export type ClearCatalogKey = 'civs' | 'units' | 'buildings' | 'techs' | 'maps';
export type ClearEntry = 'empty' | 'inline';
export type ClearWidth = 360 | 390 | 1280;
export type ClearActivation = 'click' | 'tap' | 'enter' | 'space';

export interface CatalogClearSpec {
  readonly key: ClearCatalogKey;
  readonly path: string;
  readonly search: string;
  readonly count: string;
  readonly grid: string;
  readonly emptyRoute: string;
  readonly inlineRoute: string;
  readonly emptyReady: string;
  readonly inlineReady: string;
  readonly fullCountText: string;
  readonly sortParam: string;
  readonly nonDefaultViewLabel: string;
  readonly starts: Record<ClearEntry, Record<ClearWidth, number>>;
}

export const CLEAR_SCROLL_SPECS: readonly CatalogClearSpec[] = [
  {
    key: 'civs',
    path: '/civs',
    search: '#q',
    count: '#cnt',
    grid: '#grid',
    emptyRoute: '/civs?ty=cav&req=u%3A38&q=zzzxxx',
    inlineRoute: '/civs?ty=cav&req=u%3A38',
    emptyReady: '[data-testid="civ-empty"]',
    inlineReady: '#grid .card',
    fullCountText: '共 56 个文明',
    sortParam: 'type',
    nonDefaultViewLabel: '紧凑',
    starts: {
      empty: { 360: 270, 390: 239, 1280: 90 },
      inline: { 360: 306, 390: 306, 1280: 218 },
    },
  },
  {
    key: 'units',
    path: '/units',
    search: '#uq',
    count: '#ucnt',
    grid: '#ugrid',
    emptyRoute: '/units?role=cavalry&age=3&q=zzzxxx',
    inlineRoute: '/units?role=cavalry&age=3',
    emptyReady: '[data-testid="units-empty"]',
    inlineReady: '#ugrid .ec-item',
    fullCountText: '共 163 个系列',
    sortParam: 'hp',
    nonDefaultViewLabel: '网格',
    starts: {
      empty: { 360: 196, 390: 196, 1280: 99 },
      inline: { 360: 160, 390: 196, 1280: 275 },
    },
  },
  {
    key: 'buildings',
    path: '/buildings',
    search: '#bq',
    count: '#bcnt',
    grid: '#bgrid',
    emptyRoute: '/buildings?type=military&age=1&q=zzzxxx',
    inlineRoute: '/buildings?type=military&age=1',
    emptyReady: '[data-testid="buildings-empty"]',
    inlineReady: '#bgrid .ec-item',
    fullCountText: '共 38 座建筑',
    sortParam: 'hp',
    nonDefaultViewLabel: '紧凑',
    starts: {
      empty: { 360: 196, 390: 196, 1280: 99 },
      inline: { 360: 196, 390: 196, 1280: 275 },
    },
  },
  {
    key: 'techs',
    path: '/techs',
    search: '#tq',
    count: '#tcnt',
    grid: '#tgrid',
    emptyRoute: '/techs?type=Research&building=12&q=zzzxxx',
    inlineRoute: '/techs?type=Research&building=12',
    emptyReady: '[data-testid="techs-empty"]',
    inlineReady: '#tgrid .ec-item',
    fullCountText: '共 199 项科技',
    sortParam: 'time',
    nonDefaultViewLabel: '网格',
    starts: {
      empty: { 360: 196, 390: 196, 1280: 99 },
      inline: { 360: 196, 390: 196, 1280: 275 },
    },
  },
  {
    key: 'maps',
    path: '/maps',
    search: '#map-search-input',
    count: '.map-result-count',
    grid: '#map-list',
    emptyRoute: '/maps?coverage=basic&forSize=4v4',
    inlineRoute: '/maps?group=open&forSize=1v1',
    emptyReady: '[data-testid="map-empty-state"]',
    inlineReady: '.map-card',
    fullCountText: '共 83 张地图',
    sortParam: 'name',
    nonDefaultViewLabel: '紧凑',
    starts: {
      empty: { 360: 234, 390: 234, 1280: 32 },
      inline: { 360: 234, 390: 234, 1280: 270 },
    },
  },
];

export interface ClearInputGeometry {
  readonly scrollY: number;
  readonly headerBottom: number;
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
  readonly measuredOutset: number;
  readonly reservedOutset: number;
  readonly ringGap: number;
  readonly active: boolean;
  readonly hitInput: boolean;
  readonly innerWidth: number;
  readonly innerHeight: number;
}

export async function readClearInputGeometry(page: Page, selector: string, reservedOutset = 5): Promise<ClearInputGeometry> {
  return page.evaluate(
    ({ inputSelector, reserve }) => {
      const input = document.querySelector<HTMLInputElement>(inputSelector);
      if (!input) throw new Error(`缺少主搜索框：${inputSelector}`);
      const rect = input.getBoundingClientRect();
      const headerBottom = document.querySelector<HTMLElement>('header.topbar')?.getBoundingClientRect().bottom ?? 0;
      const style = getComputedStyle(input);
      const measuredOutset = (Number.parseFloat(style.outlineWidth) || 0) + (Number.parseFloat(style.outlineOffset) || 0);
      const outset = Math.max(measuredOutset, reserve);
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const hit = document.elementFromPoint(cx, cy);
      return {
        scrollY: window.scrollY,
        headerBottom,
        top: rect.top,
        bottom: rect.bottom,
        left: rect.left,
        right: rect.right,
        measuredOutset,
        reservedOutset: outset,
        ringGap: rect.top - outset - headerBottom,
        active: document.activeElement === input,
        hitInput: Boolean(hit && input.contains(hit)),
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
      };
    },
    { inputSelector: selector, reserve: reservedOutset },
  );
}

const isObscured = (geometry: ClearInputGeometry): boolean => geometry.ringGap < -0.05;

async function expectUsableSoleClearButton(page: Page, label: string): Promise<Locator> {
  const buttons = page.getByRole('button', { name: '清空筛选', exact: true });
  await expect(buttons, `${label} 全页仅一处全清`).toHaveCount(1);
  const button = buttons.first();
  const state = await button.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return {
      visible: rect.width > 0 && rect.height > 0 && rect.top >= 0 && rect.bottom <= window.innerHeight,
      hit: Boolean(hit && el.contains(hit)),
    };
  });
  expect(state.visible, `${label} 触发前全清按钮完整位于视口内，测试端不补滚`).toBe(true);
  expect(state.hit, `${label} 触发前全清按钮中心命中自身`).toBe(true);
  return button;
}

async function activateClearButton(page: Page, button: Locator, activation: ClearActivation): Promise<void> {
  if (activation === 'click') {
    await button.click();
    return;
  }
  if (activation === 'tap') {
    await button.tap();
    return;
  }
  const scrollBeforeFocus = await page.evaluate(() => window.scrollY);
  await button.focus();
  await expect(button).toBeFocused();
  expect(await page.evaluate(() => window.scrollY), '聚焦可见按钮不得改变滚动位置').toBe(scrollBeforeFocus);
  await page.keyboard.press(activation === 'enter' ? 'Enter' : 'Space');
}

function expectRingInsideViewport(geometry: ClearInputGeometry, label: string): void {
  expect(geometry.hitInput, `${label} 输入框中心点应命中输入框本身`).toBe(true);
  expect(geometry.left - geometry.reservedOutset, `${label} 焦点环左缘应在视口内`).toBeGreaterThanOrEqual(-0.05);
  expect(geometry.right + geometry.reservedOutset, `${label} 焦点环右缘应在视口内`).toBeLessThanOrEqual(geometry.innerWidth + 0.05);
  expect(geometry.bottom + geometry.reservedOutset, `${label} 焦点环底缘应在视口内`).toBeLessThanOrEqual(geometry.innerHeight + 0.05);
}

export async function verifyCatalogClearScenario(
  page: Page,
  spec: CatalogClearSpec,
  entry: ClearEntry,
  width: ClearWidth,
  opts: { theme?: Theme; activation?: ClearActivation; reducedMotion?: 'reduce' | 'no-preference' } = {},
): Promise<{ before: ClearInputGeometry; after: ClearInputGeometry }> {
  const theme = opts.theme ?? 'light';
  const activation = opts.activation ?? 'click';
  const label = `${spec.key}:${entry}@${width}:${theme}:${activation}:${opts.reducedMotion ?? 'no-preference'}`;
  const height = width === 360 ? 800 : width === 390 ? 844 : 900;
  await page.emulateMedia({ reducedMotion: opts.reducedMotion ?? 'no-preference' });
  await openRoute(page, entry === 'empty' ? spec.emptyRoute : spec.inlineRoute, entry === 'empty' ? spec.emptyReady : spec.inlineReady, {
    viewport: { width, height },
    theme,
    waitFonts: true,
  });
  await nextFrames(page, 2);
  await page.evaluate((y) => window.scrollTo(0, y), spec.starts[entry][width]);
  await nextFrames(page, 2);

  const before = await readClearInputGeometry(page, spec.search);
  const expectedObscured = width !== 1280 || (entry === 'inline' && spec.key !== 'civs');
  expect(isObscured(before), `${label} 触发前遮挡前提（初始 top=${before.top.toFixed(2)}，gap=${before.ringGap.toFixed(2)}）`).toBe(expectedObscured);
  if (spec.key === 'civs' && entry === 'empty' && width === 390) {
    expect(before.top < before.headerBottom && before.bottom > before.headerBottom, `${label} 文明 390 空卡应为输入框本体部分遮挡`).toBe(true);
  }
  const button = await expectUsableSoleClearButton(page, label);
  const historyBefore = await page.evaluate(() => window.history.length);

  await activateClearButton(page, button, activation);
  await nextFrames(page, 2);
  const after = await readClearInputGeometry(page, spec.search);

  expect(after.active, `${label} 全清后焦点应在主搜索框`).toBe(true);
  expectRingInsideViewport(after, label);
  if (expectedObscured) {
    expect(after.scrollY, `${label} 被挡时只能向上校正`).toBeLessThan(before.scrollY);
    expect(after.ringGap, `${label} 被挡后完整环外缘至少距页眉 8px`).toBeGreaterThanOrEqual(7.95);
    expect(after.ringGap, `${label} 被挡后不得过度补滚`).toBeLessThan(9.05);
  } else {
    expect(after.scrollY, `${label} 原本可见时应保持 Y0`).toBe(before.scrollY);
    expect(after.ringGap, `${label} 原本可见时完整环仍应露在页眉下`).toBeGreaterThanOrEqual(-0.05);
  }

  await nextFrames(page, 3);
  expect(await page.evaluate(() => window.scrollY), `${label} 校正后不得二次跳动`).toBe(after.scrollY);
  await expect(page.locator(spec.count), `${label} 全清后恢复全量计数`).toHaveText(spec.fullCountText);
  expect(new URL(page.url()).hash, `${label} 默认排序全清回裸目录`).toBe(`#${spec.path}`);
  expect(await page.evaluate(() => window.history.length), `${label} 全清应替换 URL 而不新增历史`).toBe(historyBefore);
  return { before, after };
}

export async function verifyUnitClearBoundary(
  page: Page,
  offset: -4 | 0 | 1,
  opts: { theme: Theme; reducedMotion: 'reduce' | 'no-preference'; activation: ClearActivation },
): Promise<void> {
  const spec = CLEAR_SCROLL_SPECS[1]!;
  await page.emulateMedia({ reducedMotion: opts.reducedMotion });
  await openRoute(page, spec.inlineRoute, spec.inlineReady, { viewport: { width: 360, height: 800 }, theme: opts.theme, waitFonts: true });
  await page.evaluate(() => window.scrollTo(0, 0));
  await nextFrames(page, 1);
  const initial = await readClearInputGeometry(page, spec.search);
  const flushY = Math.floor(initial.ringGap);
  const y = flushY + offset;
  const label = `单位栏内临界 y=${y}(offset=${offset}):${opts.theme}:${opts.reducedMotion}:${opts.activation}`;
  await page.evaluate((scrollY) => window.scrollTo(0, scrollY), y);
  await nextFrames(page, 2);
  const before = await readClearInputGeometry(page, spec.search);
  expect(before.scrollY, `${label} 初始滚位`).toBe(y);
  expect(before.ringGap, `${label} 临界前提`).toBeCloseTo(initial.ringGap - y, 1);
  const button = await expectUsableSoleClearButton(page, label);
  await activateClearButton(page, button, opts.activation);
  await nextFrames(page, 1);
  const first = await readClearInputGeometry(page, spec.search);
  expect(first.active, `${label} 首帧已回焦`).toBe(true);
  if (offset === 1) {
    const expected = Math.max(0, y - Math.ceil(8 - before.ringGap));
    expect(first.scrollY, `${label} 仅环被挡时首帧即时校正到 ${expected}`).toBe(expected);
    expect(first.ringGap, `${label} 校正后预留 8px`).toBeGreaterThanOrEqual(7.95);
    expect(first.ringGap, `${label} 校正不得过量`).toBeLessThan(9.05);
  } else {
    expect(first.scrollY, `${label} 余 4px 或贴边时保持原滚位`).toBe(y);
    expect(first.ringGap, `${label} 未遮挡前提仍成立`).toBeGreaterThanOrEqual(-0.05);
  }
  await nextFrames(page, 3);
  expect(await page.evaluate(() => window.scrollY), `${label} 不得先跳再二次补滚`).toBe(first.scrollY);
  await expect(page.locator(spec.count)).toHaveText(spec.fullCountText);
}

export async function verifyContinuousTypingAfterClear(
  page: Page,
  spec: CatalogClearSpec,
  entry: ClearEntry,
  width: ClearWidth,
  text: string,
  expectedCount: string,
  opts: { theme: Theme; activation: ClearActivation; reducedMotion?: 'reduce' | 'no-preference' },
): Promise<void> {
  const result = await verifyCatalogClearScenario(page, spec, entry, width, opts);
  for (const char of [...text]) {
    await page.keyboard.type(char);
    await nextFrames(page, 1);
    expect(await page.evaluate(() => window.scrollY), `${spec.key} 输入 ${char} 时滚位不变`).toBe(result.after.scrollY);
    const now = await readClearInputGeometry(page, spec.search);
    expect(now.active, `${spec.key} 输入 ${char} 时焦点仍在搜索框`).toBe(true);
    expect(now.hitInput, `${spec.key} 输入 ${char} 时输入框仍可见`).toBe(true);
  }
  await expect(page.locator(spec.search)).toHaveValue(text);
  await expect(page.locator(spec.count)).toHaveText(expectedCount);
  expect(hashParams(page).get('q'), `${spec.key} 连续输入应写入 URL 搜索词`).toBe(text);
  const caret = await page.locator(spec.search).evaluate((el) => {
    const input = el as HTMLInputElement;
    return { start: input.selectionStart, end: input.selectionEnd, length: input.value.length };
  });
  expect(caret, `${spec.key} 光标应在连续输入末尾`).toEqual({ start: text.length, end: text.length, length: text.length });
  expect(await page.evaluate(() => window.scrollY), `${spec.key} 连续输入结束后滚位不变`).toBe(result.after.scrollY);
}

export async function verifyMapClearSortViewAndLiveNotice(page: Page): Promise<void> {
  const spec = CLEAR_SCROLL_SPECS[4]!;
  await openRoute(page, `${spec.emptyRoute}&sort=${spec.sortParam}`, spec.emptyReady, {
    viewport: { width: 1280, height: 900 },
    theme: 'dark',
    waitFonts: true,
  });
  await page.getByRole('button', { name: spec.nonDefaultViewLabel, exact: true }).click();
  await page.getByTestId('map-empty-state').getByRole('button', { name: '清空筛选', exact: true }).click();
  await nextFrames(page, 2);
  await expect(page.locator(spec.search)).toBeFocused();
  await expect(page.locator(spec.count)).toHaveText(spec.fullCountText);
  expect(new URL(page.url()).hash).toBe(`#${spec.path}?sort=${spec.sortParam}`);
  await expect(page.locator(spec.grid)).toHaveClass(/is-compact/);
  await expect(page.locator('span.ec-sr[role="status"]').first()).toHaveText('已清空筛选，显示 83 张地图。');
}
