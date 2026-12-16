import { readFileSync } from 'node:fs';
import { mixedDataVersion } from '../../src/domain/mixedDuelParams';
import { MIXED_RULE } from '../../src/domain/mixedFight';
import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, expectUnobscured44Targets, test, type Page } from './fixtures';

const DATA_SOURCES = JSON.parse(readFileSync(new URL('../../data/sources/data_sources.json', import.meta.url), 'utf8'));
const CURRENT_DATA = mixedDataVersion(DATA_SOURCES);
const FRANK12 = ['39', '47', '67', '68', '75', '80', '81', '82', '199', '200', '211', '212'];

function mixedLink(a: unknown, b: unknown): string {
  const q = new URLSearchParams({ m: 'mix', rule: MIXED_RULE, data: CURRENT_DATA, ma: JSON.stringify(a), mb: JSON.stringify(b) });
  return `/duel?${q}`;
}

let coldSeq = 0;

const simpleMixedA = { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }] };
const simpleMixedB = { civ: 'Japanese', age: '4', techs: [], rows: [{ uid: '359', qty: '10' }] };
const asymmetricMixedA = {
  civ: 'Japanese',
  age: '4',
  techs: [],
  rows: [
    { uid: '359', qty: '10' },
    { uid: '492', qty: '12' },
  ],
  buildings: [{ bid: '82', pos: 'rear', garrison: [{ uid: '492', qty: '5', entry: 'enter' }] }],
};
const pureBuildingB = { civ: 'Franks', age: '4', techs: [], rows: [], buildings: [{ bid: '82', pos: 'rear', garrison: [] }] };

const defaultEntries = [
  { label: '1v1', route: '/duel?m=1', prefix: 'duel' },
  { label: 'N vs M', route: '/duel?m=n', prefix: 'duel' },
  { label: '纯总资源', route: '/duel?m=r', prefix: 'duel' },
  { label: '加权性价比', route: '/duel?m=w', prefix: 'duel' },
  { label: '等采集时间', route: '/duel?m=t', prefix: 'duel' },
  { label: '混编', route: '/duel?m=mix', prefix: 'mix' },
] as const;

type DuelPrefix = 'duel' | 'mix';

async function openCold(
  openHash: (hash: string, opts?: object) => Promise<void>,
  page: Page,
  route: string,
  viewport: { width: number; height: number },
  theme: 'light' | 'dark' = 'light',
) {
  coldSeq += 1;
  if (!page.url().startsWith('http')) {
    await openHash(route, { ready: '[data-t="duel-compare-a"], [data-t="mix-compare-a"]', viewport, theme, waitFonts: true });
    return;
  }
  await page.setViewportSize(viewport);
  await page.evaluate((value) => localStorage.setItem('aoe2-theme', value), theme);
  const url = new URL(page.url());
  url.searchParams.set('cold-open', String(coldSeq));
  url.hash = `#${route}`;
  await page.goto(url.toString());
  await applyTheme(page, theme);
  await expect(page.locator('[data-t="duel-compare-a"], [data-t="mix-compare-a"]').first()).toBeVisible({ timeout: 15_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => [...document.querySelectorAll('#duel .duel-compare-card img')].every((img) => img.complete));
}

async function waitSticky(page: Page) {
  await expect(page.getByTestId('duel-sticky-result')).toBeVisible({ timeout: 20_000 });
}

async function summarySnapshot(page: Page, prefix: DuelPrefix) {
  return page.evaluate((kind) => {
    const rect = (el: Element | null) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, width: r.width, height: r.height };
    };
    const side = (key: 'a' | 'b') => {
      const root = document.querySelector(`[data-t="${kind}-compare-${key}"]`);
      return {
        title: rect(root?.querySelector('.duel-compare-identity h2') ?? null),
        civ: rect(root?.querySelector('.duel-compare-identity p') ?? null),
        price: rect(root?.querySelector('.duel-compare-price') ?? null),
        edit: rect(root?.querySelector('.duel-compare-edit') ?? null),
        count: rect(root?.querySelector('.metric-count') ?? null),
        investment: rect(root?.querySelector('.metric-investment') ?? null),
        techs: rect(root?.querySelector('.metric-techs') ?? null),
      };
    };
    return {
      scrollY: window.scrollY,
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      sticky: rect(document.querySelector('.duel-sticky')),
      swap: rect(document.querySelector(kind === 'mix' ? '.mix-swap' : '.duel-swap')),
      a: side('a'),
      b: side('b'),
    };
  }, prefix);
}

async function expectAboveSticky(page: Page, prefix: DuelPrefix, label: string, fields: readonly (keyof Awaited<ReturnType<typeof summarySnapshot>>['a'])[]) {
  const snap = await summarySnapshot(page, prefix);
  expect(snap.scrollY, `${label} 冷开滚动位置`).toBe(0);
  expect(snap.scrollWidth, `${label} 横向溢出`).toBeLessThanOrEqual(snap.clientWidth);
  expect(snap.sticky, `${label} 悬浮结果栏`).not.toBeNull();
  for (const side of ['a', 'b'] as const) {
    for (const field of fields) {
      const box = snap[side][field];
      expect(box, `${label} ${side}.${field} 应存在`).not.toBeNull();
      expect(box!.bottom, `${label} ${side}.${field} 下沿`).toBeLessThan(snap.sticky!.top);
      expect(box!.bottom, `${label} ${side}.${field} 不应进入顶栏`).toBeGreaterThan(60);
    }
  }
  expect(snap.swap, `${label} 互换键`).not.toBeNull();
  expect(snap.swap!.bottom, `${label} 互换键下沿`).toBeLessThan(snap.sticky!.top);
}

async function alignmentDiffs(page: Page, prefix: DuelPrefix) {
  return page.evaluate((kind) => {
    const roots = [document.querySelector(`[data-t="${kind}-compare-a"]`), document.querySelector(`[data-t="${kind}-compare-b"]`)];
    const top = (el: Element | null | undefined) => el?.getBoundingClientRect().top ?? Number.NaN;
    const rows: { name: string; diff: number }[] = [];
    const add = (name: string, a: Element | null | undefined, b: Element | null | undefined) => rows.push({ name, diff: Math.abs(top(a) - top(b)) });
    add('edit', roots[0]?.querySelector('.duel-compare-edit'), roots[1]?.querySelector('.duel-compare-edit'));
    for (const metric of ['count', 'investment', 'techs'] as const) {
      const a = roots[0]?.querySelector(`.metric-${metric}`);
      const b = roots[1]?.querySelector(`.metric-${metric}`);
      add(metric, a, b);
      add(`${metric}-dt`, a?.querySelector('dt'), b?.querySelector('dt'));
      add(`${metric}-dd`, a?.querySelector('dd'), b?.querySelector('dd'));
    }
    return rows;
  }, prefix);
}

async function expectAligned(page: Page, prefix: DuelPrefix, label: string) {
  const rows = await alignmentDiffs(page, prefix);
  for (const row of rows) expect(row.diff, `${label} ${row.name} 顶边差`).toBeLessThanOrEqual(2);
  await expectNoHorizontalOverflow(page, `${label} 横向溢出`);
  await expectNoWrappedNums(page, '#duel', `${label} 数字折行`);
}

test('390×844 浅色六种默认入口首屏完整露出到已选科技', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  const fields = ['title', 'civ', 'price', 'edit', 'count', 'investment', 'techs'] as const;
  for (const item of defaultEntries) {
    await openCold(openHash, page, item.route, { width: 390, height: 844 }, 'light');
    await waitSticky(page);
    await expectAboveSticky(page, item.prefix, `390 ${item.label}`, fields);
    await expectUnobscured44Targets(
      page.locator(
        '#duel-compare-edit-a, #duel-compare-edit-b, #mix-compare-edit-a, #mix-compare-edit-b, .duel-swap, .mix-swap, .duel-mode-group button, .duel-config .seg button, .duel-config .duel-step-btn, .duel-config .wbb-toggle, .duel-sticky-jump',
      ),
      `390 ${item.label} 编辑与互换命中区`,
    );
    await expectAxeClean(page, { include: '#duel', tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], label: `390 ${item.label} Axe` });
  }
});

test('360×800 深色六种默认入口编辑互换与数量零遮死且无横溢', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  const fields = ['edit', 'count'] as const;
  for (const item of defaultEntries) {
    await openCold(openHash, page, item.route, { width: 360, height: 800 }, 'dark');
    await waitSticky(page);
    await expectAboveSticky(page, item.prefix, `360 ${item.label}`, fields);
    await expectNoWrappedNums(page, '#duel', `360 ${item.label} 数字折行`);
  }
});

test('默认、互换、长名折价、成对、不可训练与混编不对称行三宽度对齐', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  const cases = [
    { label: '默认', route: '/duel?m=1', prefix: 'duel' },
    { label: '长名折价长文明', route: '/duel?a=1753.Gurjaras.4.f&b=588.Ethiopians.4.f&m=1', prefix: 'duel' },
    { label: '互换后长名折价', route: '/duel?a=588.Ethiopians.4.f&b=1753.Gurjaras.4.f&m=1', prefix: 'duel' },
    { label: '成对训练', route: '/duel?a=2581.Tupi.4.f&b=492.Mayans.4.f&m=n&na=5&nb=5', prefix: 'duel' },
    { label: '单侧不可训练', route: '/duel?a=569.Aztecs.4.f&b=359.Japanese.4.f&m=1', prefix: 'duel' },
    { label: '混编多行驻军对纯建筑', route: mixedLink(asymmetricMixedA, pureBuildingB), prefix: 'mix' },
    { label: '混编单侧失效科技', route: mixedLink({ ...simpleMixedA, techs: FRANK12 }, simpleMixedB), prefix: 'mix' },
  ] as const;
  for (const width of [390, 360, 1280] as const) {
    const viewport = { width, height: width === 1280 ? 900 : width === 390 ? 844 : 800 };
    for (const item of cases) {
      await openCold(openHash, page, item.route, viewport);
      await expectAligned(page, item.prefix, `${width} ${item.label}`);
    }
  }
});

test('整方互换两次后摘要同行仍对齐且配置恢复', async ({ page, openHash }) => {
  await openCold(openHash, page, '/duel?m=1', { width: 390, height: 844 });
  const titleA = page.locator('[data-t="duel-compare-a"] h2');
  const before = await titleA.textContent();
  await expectAligned(page, 'duel', '390 互换前');
  await page.locator('.duel-swap').click();
  await expect.poll(async () => titleA.textContent()).not.toBe(before);
  await expectAligned(page, 'duel', '390 第一次互换后');
  await page.locator('.duel-swap').click();
  await expect.poll(async () => titleA.textContent()).toBe(before);
  await expectAligned(page, 'duel', '390 再次互换恢复后');
});

test('单价基价划线、每批语义、无孤立每名与不可训练摘要显示', async ({ page, openHash }) => {
  await openCold(openHash, page, '/duel?a=1753.Gurjaras.4.f&b=588.Ethiopians.4.f&m=1', { width: 390, height: 844 });
  await expect(page.locator('[data-t="duel-compare-a"] .duel-compare-price-label')).toHaveText('每名单价');
  await expect(page.locator('[data-t="duel-compare-a"] .duel-compare-price')).toContainText('基价');
  const decoration = await page.locator('[data-t="duel-compare-a"] .pk-base s').evaluate((el) => getComputedStyle(el).textDecorationLine);
  expect(decoration).toContain('line-through');
  const isolated = await page
    .locator('.duel-compare-price')
    .evaluateAll((els) =>
      els.flatMap((el) =>
        [...el.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim() === '每名').map((node) => node.textContent),
      ),
    );
  expect(isolated).toEqual([]);
  const priceStarts = await page.locator('[data-t="duel-compare-b"] .duel-compare-price').evaluate((el) => {
    const label = el.querySelector('.duel-compare-price-label')?.getBoundingClientRect();
    const cost = el.querySelector('.pk-price')?.getBoundingClientRect();
    return label && cost ? Math.abs(label.top - cost.top) : Number.NaN;
  });
  expect(priceStarts, '390 默认单价标签与资源组应同行').toBeLessThanOrEqual(1);

  await openCold(openHash, page, '/duel?a=2581.Tupi.4.f&b=492.Mayans.4.f&m=n&na=5&nb=5', { width: 390, height: 844 });
  await expect(page.locator('[data-t="duel-compare-a"] .duel-compare-price-label')).toHaveText('每批 2 名');
  await expect(page.locator('[data-t="duel-compare-a"] .metric-investment dd')).toHaveText('255');

  await openCold(openHash, page, '/duel?a=569.Aztecs.4.f&b=359.Japanese.4.f&m=1', { width: 390, height: 844 });
  await expect(page.locator('[data-t="duel-compare-a"] .duel-compare-price')).toHaveCount(0);
  await expect(page.locator('[data-t="duel-compare-a"] .metric-count dd')).toHaveText('待修正');
  await expect(page.locator('[data-t="duel-compare-a"] .metric-investment dd')).toHaveText('暂无法核算');
  await expect(page.locator('[data-t="duel-compare-a"] .duel-compare-warning')).toContainText('待修正：当前文明无法训练该单位');

  await openCold(openHash, page, mixedLink({ ...simpleMixedA, techs: FRANK12 }, simpleMixedB), { width: 390, height: 844 });
  await expect(page.locator('[data-t="mix-compare-a"] .metric-count dd')).toHaveText('待修正');
  await expect(page.locator('[data-t="mix-compare-a"] .metric-investment dd')).toHaveText('1350');
  await expect(page.locator('[data-t="mix-compare-a"] .duel-compare-warning')).toContainText('待修正：修正本方配置后可核对训练费用。');
  await expect(page.locator('[data-t="mix-compare-b"] .metric-count dd')).toHaveText('10 个');
});

test('加权折叠箭头、720/721 明细、780/781 浮栏与 900/901 表单边界', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  await openCold(openHash, page, '/duel?m=w', { width: 390, height: 844 });
  const toggle = page.locator('.wbb-toggle');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('.wbb-formula')).toHaveCount(0);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('.wbb-formula')).toBeVisible();
  const rotated = await page.locator('.wbb-chevron').evaluate((el) => getComputedStyle(el).transform);
  expect(rotated).not.toBe('none');
  await expect(page.locator('.wbb-cap-pill')).toHaveCSS('padding-top', '2px');
  await expectAboveSticky(page, 'duel', '390 展开加权', ['edit', 'count']);
  await expectAligned(page, 'duel', '390 展开加权');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toBeFocused();

  await page.setViewportSize({ width: 720, height: 844 });
  await expect(toggle).toBeVisible();
  await expect(page.locator('[data-t="duel-compare-a"] .duel-compare-breakdown')).toBeHidden();
  await page.setViewportSize({ width: 721, height: 844 });
  await expect(page.locator('.wbb-toggle')).toHaveCount(0);
  await expect(page.locator('.wbb-formula')).toBeVisible();
  await expect(page.locator('[data-t="duel-compare-a"] .duel-compare-breakdown')).toBeVisible();

  await openCold(openHash, page, '/duel?m=1', { width: 390, height: 844 });
  await waitSticky(page);
  await page.setViewportSize({ width: 720, height: 844 });
  await expect(page.locator('.duel-sticky')).toHaveCSS('padding-top', '4px');
  await expect(page.locator('.duel-sticky')).toHaveCSS('position', 'fixed');
  await page.setViewportSize({ width: 721, height: 844 });
  await expect(page.locator('.duel-sticky')).toHaveCSS('padding-top', '8px');
  await page.setViewportSize({ width: 781, height: 900 });
  await expect(page.locator('.duel-sticky')).toHaveCount(0);

  await page.setViewportSize({ width: 900, height: 900 });
  const narrowForms = await page.evaluate(() => {
    const a = document.querySelector('.duel-form-a')!.getBoundingClientRect();
    const b = document.querySelector('.duel-form-b')!.getBoundingClientRect();
    return { sameLeft: Math.abs(a.left - b.left), stacked: b.top >= a.bottom - 1 };
  });
  expect(narrowForms.sameLeft).toBeLessThanOrEqual(1);
  expect(narrowForms.stacked).toBe(true);
  await page.setViewportSize({ width: 901, height: 900 });
  const wideForms = await page.evaluate(() => {
    const a = document.querySelector('.duel-form-a')!.getBoundingClientRect();
    const b = document.querySelector('.duel-form-b')!.getBoundingClientRect();
    return { separated: b.left > a.left + 100, topDiff: Math.abs(a.top - b.top) };
  });
  expect(wideForms.separated).toBe(true);
  expect(wideForms.topDiff).toBeLessThanOrEqual(2);
});

test('编辑落焦、看结果聚焦、快速解析徽标字号与双主题 Axe', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  await openCold(openHash, page, '/duel?m=1', { width: 390, height: 844 });
  await waitSticky(page);
  await expect(page.locator('#duel-compare-edit-a')).toHaveAttribute('aria-label', '编辑 A 方');
  await page.locator('#duel-compare-edit-a').click();
  await expect(page.locator('#duel-a-unit')).toBeFocused();

  await openCold(openHash, page, '/duel?m=1', { width: 390, height: 844 });
  await waitSticky(page);
  await page.locator('.duel-sticky-jump').click();
  await page.waitForFunction(
    () => {
      const h2 = document.querySelector('#duel-res h2.duel-win');
      if (!h2) return false;
      const top = h2.getBoundingClientRect().top;
      return document.activeElement === h2 && top >= 60 && top < 140;
    },
    undefined,
    { timeout: 5_000 },
  );

  await openCold(openHash, page, '/duel?m=t&vil=25&min=10', { width: 390, height: 844 });
  await waitSticky(page);
  await expectAboveSticky(page, 'duel', '390 超上限降档', ['edit', 'count']);
  await expectAligned(page, 'duel', '390 超上限降档');
  await expect(page.locator('[data-t="cap-model"]')).toHaveText('快速解析');
  const badgeFont = await page.locator('[data-t="cap-model"]').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(badgeFont).toBeGreaterThanOrEqual(12);

  for (const theme of ['light', 'dark'] as const) {
    await applyTheme(page, theme);
    await expectAxeClean(page, { include: '#duel', tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], label: `390 降档 ${theme} Axe` });
    const smallFonts = await page.evaluate(() =>
      [...document.querySelectorAll('#duel .duel-compare-card *, #duel .duel-config *, #duel .duel-sticky *')]
        .filter((el) => (el as HTMLElement).offsetParent !== null && parseFloat(getComputedStyle(el).fontSize) < 12)
        .map((el) => `${el.tagName}.${(el as HTMLElement).className}:${getComputedStyle(el).fontSize}`),
    );
    expect(smallFonts, `390 降档 ${theme} 小于 12px 字号`).toEqual([]);
  }
});
