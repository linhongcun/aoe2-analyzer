import type { MarketConfig, MarketPlan } from '../../../src/domain/market';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, type Page } from './journey';

export const PROD_AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
export const RELIC_CHUNK_RE = /\/(?:assets\/relicIncome-[^/]+\.js|src\/data\/relicIncome\.ts)(?:\?|$)/;

export async function pickProdCiv(page: Page, civ: string): Promise<void> {
  await page.locator('#production-civ').click();
  await page.getByRole('dialog', { name: '生产文明', exact: true }).locator(`[role="option"][data-civ="${civ}"]`).click();
}

export async function pickProdUnit(page: Page, index: number, query: string, unitId: string): Promise<void> {
  await page.locator(`#production-unit-${index}`).click();
  const dialog = page.getByRole('dialog', { name: `需求 ${index + 1} 单位`, exact: true });
  await dialog.locator('.cp-q').fill(query);
  await dialog.locator(`[role="option"][data-unit="${unitId}"]`).click();
}

export function armyCostHash({
  civ,
  age = '4',
  rows,
  done = [],
  targets = [],
}: {
  civ: string;
  age?: string;
  rows: { unit: number; qty: string }[];
  done?: string[];
  targets?: string[];
}): string {
  return (
    '/production?' +
    new URLSearchParams({
      mode: 'army-cost',
      acv: '1',
      acdata: '188329',
      civ,
      age,
      acunits: JSON.stringify(rows),
      acdone: JSON.stringify(done),
      actargets: JSON.stringify(targets),
    }).toString()
  );
}

export function relicIncomeHash(civ: string, count: string, minutes = '10', target = '0', atheism = 'none', gtr = '0'): string {
  return `/relic-income?v=1&civ=${civ}&count=${count}&minutes=${minutes}&target=${target}&gtr=${gtr}&atheism=${atheism}`;
}

export function marketHash(editA: Partial<MarketPlan> = {}, editB: Partial<MarketPlan> = {}): string {
  const basePlan = (): MarketPlan => ({
    civ: 'Britons',
    guilds: false,
    unique: false,
    stock: { Food: '0', Wood: '0', Gold: '0', Stone: '200' },
    base: { Food: '115', Wood: '100', Stone: '130' },
    orders: [
      { resource: 'Stone', direction: 'sell', lots: '2' },
      { resource: 'Food', direction: 'buy', lots: '1' },
    ],
  });
  const config: MarketConfig = {
    plans: [
      { ...basePlan(), ...editA, stock: { ...basePlan().stock, ...editA.stock }, base: { ...basePlan().base, ...editA.base } },
      { ...basePlan(), ...editB, stock: { ...basePlan().stock, ...editB.stock }, base: { ...basePlan().base, ...editB.base } },
    ],
  };
  return '/market?' + new URLSearchParams({ v: '1', state: JSON.stringify(config) }).toString();
}

export async function routeRelicOutcomes(page: Page, outcomes: readonly ('fail' | 'success' | 'invalid')[]) {
  let idx = 0;
  const urls: string[] = [];
  await page.route(RELIC_CHUNK_RE, async (route) => {
    const outcome = outcomes[Math.min(idx++, outcomes.length - 1)]!;
    urls.push(route.request().url());
    if (outcome === 'fail') {
      await route.abort();
    } else if (outcome === 'success') {
      await route.continue();
    } else {
      await route.fulfill({
        status: 200,
        body: 'export const RELIC_INCOME_RAW={};export const RELIC_INCOME_MODULE_URL=import.meta.url;',
        contentType: 'text/javascript',
      });
    }
  });
  return { count: () => urls.length, urls };
}

export async function expectQtyStepperGeometry(page: Page, inputSelector: string, label: string): Promise<void> {
  const input = page.locator(inputSelector);
  await expect(input, `${label} visible`).toBeVisible();
  await input.scrollIntoViewIfNeeded();
  const group = input.locator('xpath=..');
  const buttons = group.locator('button');
  await expect(buttons).toHaveCount(2);
  const [decBox, inBox, incBox] = await Promise.all([buttons.nth(0).boundingBox(), input.boundingBox(), buttons.nth(1).boundingBox()]);
  expect(decBox && inBox && incBox, `${label} measurable`).toBeTruthy();
  expect(decBox!.width, `${label} minus width >= 44`).toBeGreaterThanOrEqual(43.5);
  expect(decBox!.height, `${label} minus height >= 44`).toBeGreaterThanOrEqual(43.5);
  expect(inBox!.width, `${label} input width >= 44`).toBeGreaterThanOrEqual(43.5);
  expect(inBox!.height, `${label} input height >= 44`).toBeGreaterThanOrEqual(43.5);
  expect(incBox!.width, `${label} plus width >= 44`).toBeGreaterThanOrEqual(43.5);
  expect(incBox!.height, `${label} plus height >= 44`).toBeGreaterThanOrEqual(43.5);
  expect(decBox!.x + decBox!.width, `${label} minus does not overlap input`).toBeLessThanOrEqual(inBox!.x + 0.5);
  expect(inBox!.x + inBox!.width, `${label} input does not overlap plus`).toBeLessThanOrEqual(incBox!.x + 0.5);
}

export interface ProdHeadDescMetrics {
  text: string;
  lines: number;
  textWidth: number;
  contentWidth: number;
  margin: number;
}

export async function measureProdHeadDesc(page: Page): Promise<ProdHeadDescMetrics> {
  await page.evaluate(() => document.fonts.ready);
  return page.evaluate(() => {
    const el = document.querySelector<HTMLElement>('.prod-head .tool-head-desc');
    if (!el) throw new Error('missing .prod-head .tool-head-desc');
    const cs = getComputedStyle(el);
    const contentWidth = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const bands: { top: number; bottom: number }[] = [];
    let minLeft = Infinity;
    let maxRight = -Infinity;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent?.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) {
        if (rect.width <= 0 || rect.height <= 0) continue;
        minLeft = Math.min(minLeft, rect.left);
        maxRight = Math.max(maxRight, rect.right);
        if (!bands.some((b) => rect.top < b.bottom - 2 && rect.bottom > b.top + 2)) {
          bands.push({ top: rect.top, bottom: rect.bottom });
        }
      }
      range.detach();
    }
    const textWidth = Number.isFinite(minLeft) && Number.isFinite(maxRight) ? maxRight - minLeft : 0;
    return {
      text: (el.textContent ?? '').replace(/\s+/g, ' ').trim(),
      lines: bands.length,
      textWidth,
      contentWidth,
      margin: contentWidth - textWidth,
    };
  });
}

export async function expectProdHeadDescSingleLine(
  page: Page,
  expectedText: string,
  label: string,
  minMarginPx = 20,
): Promise<ProdHeadDescMetrics> {
  const m = await measureProdHeadDesc(page);
  expect(m.text, `${label} exact description`).toBe(expectedText);
  expect(m.lines, `${label} single line (textWidth=${m.textWidth.toFixed(2)}, contentWidth=${m.contentWidth.toFixed(2)})`).toBe(1);
  expect(m.margin, `${label} margin >= ${minMarginPx}px (textWidth=${m.textWidth.toFixed(2)}, contentWidth=${m.contentWidth.toFixed(2)})`).toBeGreaterThanOrEqual(minMarginPx);
  await expectNoWrappedNums(page, '.prod-head', `${label} no wrapped nums`);
  await expectNoHorizontalOverflow(page, `${label} no overflow`);
  return m;
}

const PROD_MODES = [
  { label: '持续生产', ready: '[data-testid="production-page"]', hashRe: /^#\/production(?:\?(?!.*(?:^|&)mode=).*)?$/, desc: '按专用建筑座数，估算每分钟资源用量和所需村民。' },
  { label: '训练总价', ready: '[data-testid="train-total-page"]', hashRe: /mode=train-total/, desc: '按单位个数计算一次训练的总价，不含研究费用。' },
  { label: '跨文明训练对照', ready: '[data-testid="train-compare-row"]', hashRe: /mode=train-compare/, desc: '按城堡时代 1 座马厩，比较各文明训练间隔与单价。' },
  { label: '阵容新增费用', ready: '[data-testid="army-cost-page"]', hashRe: /mode=army-cost/, desc: '从已完成科技起算，补齐阵容要多少训练与研究费？' },
] as const;

export async function verifyProdModeNavInteractions(page: Page): Promise<void> {
  await page.evaluate(() => window.scrollTo(0, 0));
  const nav = page.locator('.prod-head nav.team-sections');
  const assertNavTargetsHittable = async (step: string) => {
    const links = nav.locator('a.community-tool-entry');
    await expect(links, `${step} 4 mode links`).toHaveCount(4);
    for (let i = 0; i < 4; i++) {
      const hit = await links.nth(i).evaluate((el) => {
        const r = el.getBoundingClientRect();
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return { w: r.width, h: r.height, hitsSelf: Boolean(top && (top === el || el.contains(top))), topTag: top?.tagName, topClass: top?.className };
      });
      expect(hit.hitsSelf, `${step} link[${i}] center hittable (top=${hit.topTag}.${hit.topClass})`).toBe(true);
      expect(hit.h, `${step} link[${i}] height >= 44`).toBeGreaterThanOrEqual(43.5);
    }
  };
  const assertActiveMode = async (mode: (typeof PROD_MODES)[number], step: string) => {
    await expect(page.locator(mode.ready).first(), `${step} ready`).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: mode.label, exact: true }), `${step} h1`).toBeVisible();
    await expect(nav.getByRole('link', { name: mode.label, exact: true }), `${step} aria-current`).toHaveAttribute('aria-current', 'page');
    expect(await page.evaluate(() => location.hash), `${step} hash`).toMatch(mode.hashRe);
    await expectProdHeadDescSingleLine(page, mode.desc, step);
  };

  await assertNavTargetsHittable('360 click start');
  // Click across all 4 entries and explicitly return from 训练总价 -> 跨文明训练对照
  const clickSeq = [0, 1, 2, 3, 1, 2] as const;
  for (const idx of clickSeq) {
    const mode = PROD_MODES[idx]!;
    await nav.getByRole('link', { name: mode.label, exact: true }).click();
    await assertActiveMode(mode, `360 click -> ${mode.label}`);
  }
  await expect(page.locator('.prod-head .tool-head-desc .num.nw')).toHaveText('1 座马厩');

  // Keyboard Tab / Shift+Tab + Enter roundtrip including 训练总价 -> 跨文明训练对照
  const moveAndActivate = async (targetIdx: number, step: string) => {
    const links = nav.locator('a.community-tool-entry');
    const target = links.nth(targetIdx);
    let currentFocused = await nav.evaluate((el) => [...el.querySelectorAll('a.community-tool-entry')].indexOf(document.activeElement as HTMLAnchorElement));
    if (currentFocused === -1) {
      await page.locator('.prod-head .crumbs a').last().focus();
      for (let t = 0; t < 12 && currentFocused === -1; t++) {
        await page.keyboard.press('Tab');
        currentFocused = await nav.evaluate((el) => [...el.querySelectorAll('a.community-tool-entry')].indexOf(document.activeElement as HTMLAnchorElement));
      }
    }
    const delta = targetIdx - currentFocused;
    if (delta === 0) {
      await page.keyboard.press(targetIdx > 0 ? 'Shift+Tab' : 'Tab');
      await page.keyboard.press(targetIdx > 0 ? 'Tab' : 'Shift+Tab');
    } else {
      for (let s = 0; s < Math.abs(delta); s++) {
        await page.keyboard.press(delta > 0 ? 'Tab' : 'Shift+Tab');
      }
    }
    await expect(target, `${step} focused`).toBeFocused();
    const focusVisible = await target.evaluate((el) => {
      const cs = getComputedStyle(el);
      return el.matches(':focus-visible') && (cs.outlineStyle !== 'none' || cs.boxShadow !== 'none');
    });
    expect(focusVisible, `${step} focus indicator visible`).toBe(true);
    await page.keyboard.press('Enter');
    await assertActiveMode(PROD_MODES[targetIdx]!, step);
  };

  await moveAndActivate(0, '360 kbd -> 持续生产');
  await moveAndActivate(1, '360 kbd -> 训练总价');
  await moveAndActivate(2, '360 kbd -> 跨文明训练对照');
  await moveAndActivate(3, '360 kbd -> 阵容新增费用');
  await moveAndActivate(1, '360 kbd -> 训练总价(return)');
  await moveAndActivate(2, '360 kbd -> 跨文明训练对照(return)');
  await expect(page.locator('.prod-head .tool-head-desc .num.nw')).toHaveText('1 座马厩');
}

export async function expectProdHeadChromeMobile(page: Page, label: string): Promise<void> {
  const g = await page.evaluate(() => {
    const head = document.querySelector('header.prod-head')!;
    const h1 = head.querySelector('h1')!, desc = head.querySelector('.tool-head-desc')!, nav = head.querySelector('nav.team-sections')!;
    const next = head.nextElementSibling as HTMLElement | null;
    const h1r = h1.getBoundingClientRect(), dr = desc.getBoundingClientRect(), nr = nav.getBoundingClientRect(), hr = head.getBoundingClientRect();
    return {
      tuple: [h1r.x, h1r.y, nr.x, nr.y, nr.height] as const,
      h1Height: h1r.height, h1ToDesc: dr.top - h1r.bottom, descToNav: nr.top - dr.bottom,
      headToFirst: next ? next.getBoundingClientRect().top - hr.bottom : NaN,
    };
  });
  expect(Math.max(...g.tuple.map((v, i) => Math.abs(v - [16, 104, 16, 168.69, 118][i]!))), `${label} production chrome`).toBeLessThanOrEqual(0.6);
  expect(Math.abs(g.h1Height - 34.5), `${label} h1 line box`).toBeLessThanOrEqual(0.6);
  expect(Math.abs(g.h1ToDesc - 4), `${label} h1-to-desc`).toBeLessThanOrEqual(0.6);
  expect(Math.abs(g.descToNav - 8), `${label} desc-to-nav`).toBeLessThanOrEqual(0.6);
  expect(Math.abs(g.headToFirst - 8), `${label} head-to-first-block`).toBeLessThanOrEqual(0.6);
}

export async function verifyMarketLedgerMobileLayout(page: Page, openRouteFn: (p: Page, r: string, s: string, o: { viewport: { width: number; height: number }; theme: 'light' | 'dark' }) => Promise<void>, noOverflow: (p: Page) => Promise<void>) {
  const expected = [
    { order: '1 / 1', trade: '卖出 100 石料', gold: '+91 金', stock: '黄金 91' },
    { order: '1 / 2', trade: '卖出 100 石料', gold: '+90 金', stock: '黄金 181' },
    { order: '2 / 1', trade: '买入 100 食物', gold: '-150 金', stock: '黄金 31' },
  ] as const;

  for (const vp of [{ width: 360, height: 800 }, { width: 390, height: 844 }] as const) {
    await openRouteFn(page, '/market', '[data-testid="market-result"]', { viewport: vp, theme: vp.width === 360 ? 'light' : 'dark' });
    const rows = page.locator('[data-testid="market-trade"]');
    await expect(rows).toHaveCount(3);
    for (const [i, item] of expected.entries()) {
      const row = rows.nth(i);
      await expect(row.locator('td').nth(0)).toHaveText(item.order);
      await expect(row.locator('td').nth(1)).toHaveText(item.trade);
      await expect(row.locator('td').nth(2)).toHaveText(item.gold);
      await expect(row.locator('td').nth(3)).toContainText(item.stock);
      const geometry = await row.locator('td').nth(1).evaluate((td) => {
        const wrap = td.querySelector('span')!;
        const dirRange = document.createRange();
        dirRange.selectNodeContents(wrap.firstChild!);
        const qtyRange = document.createRange();
        qtyRange.selectNodeContents(wrap.querySelector('span')!);
        const dRect = dirRange.getBoundingClientRect();
        const qRect = qtyRange.getBoundingClientRect();
        return { dirTop: dRect.top, qtyTop: qRect.top, dirRight: dRect.right, qtyLeft: qRect.left, wrapLeftOffset: wrap.getBoundingClientRect().left - td.getBoundingClientRect().left };
      });
      expect(Math.abs(geometry.dirTop - geometry.qtyTop), `${item.trade}@${vp.width} same line`).toBeLessThanOrEqual(2);
      expect(geometry.qtyLeft, `${item.trade}@${vp.width} qty right of dir`).toBeGreaterThanOrEqual(geometry.dirRight - 1);
      expect(geometry.wrapLeftOffset, `${item.trade}@${vp.width} inside value col`).toBeGreaterThanOrEqual(80);
    }
    await noOverflow(page);
  }
  await openRouteFn(page, '/market', '.market-ledger', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  expect(await page.locator('.market-ledger').evaluate((el) => getComputedStyle(el).display)).toBe('table');
}
