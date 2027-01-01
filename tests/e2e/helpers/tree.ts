import type { Browser } from '@playwright/test';
import { expect, openRoute, type Locator, type Page } from './journey';

export type TreeInput = 'mouse' | 'touch';

export interface TreeGeometry {
  t: number;
  treeVisibleHeight: number;
  castleExposed: number;
  imperialExposed: number;
  completeKeys: string[];
  completeLabels: string[];
  completeByRow: Record<string, number>;
  fullBands: string[];
  scrollWidth: number;
  scrollLeft: number;
  scrollY: number;
  hint: string;
  legendDirectCount: number;
}

export interface TreeNodeGeometry {
  scrollLeft: number;
  scrollY: number;
  top: number;
  focused: boolean;
  visible: boolean;
  previewOpen: boolean;
}

async function activate(locator: Locator, input: TreeInput): Promise<void> {
  if (input === 'touch') await locator.tap();
  else await locator.click();
}

export async function settleTreeGeometry(page: Page, timeout = 9000): Promise<void> {
  const start = Date.now();
  let last = '';
  while (Date.now() - start < timeout) {
    const current = JSON.stringify(
      await page.evaluate(() => {
        const scroller = document.querySelector('.civ-techtree .tscroll');
        const rect = scroller?.getBoundingClientRect();
        return {
          scrollY: window.scrollY,
          scrollLeft: scroller?.scrollLeft ?? null,
          top: rect?.top ?? null,
          height: document.documentElement.scrollHeight,
          treeCells: document.querySelectorAll('.civ-techtree .tscroll a.tcell').length,
        };
      }),
    );
    if (current === last) return;
    last = current;
    await page.waitForTimeout(150);
  }
  throw new Error('科技树几何在限定时间内未稳定');
}

export async function openTechTreeScenario(
  page: Page,
  opts: { width: number; input: TreeInput; theme: 'light' | 'dark'; entry: 'card' | 'cold'; civ?: string },
): Promise<void> {
  const civ = opts.civ ?? 'Franks';
  const viewport = { width: opts.width, height: opts.width >= 1000 ? 900 : 844 };
  const ready = '.civ-techtree .tscroll a.tcell';
  if (opts.entry === 'cold') {
    await openRoute(page, `/civ/${civ}#techtree`, ready, { viewport, theme: opts.theme, waitFonts: true });
  } else {
    await openRoute(page, `/civ/${civ}`, '[data-testid="civ-head-techtree"]', { viewport, theme: opts.theme, waitFonts: true });
    await activate(page.locator('[data-testid="civ-head-techtree"]'), opts.input);
    await expect(page.locator(ready).first()).toBeVisible({ timeout: 20_000 });
    await page.evaluate(() => document.fonts.ready);
  }
  await settleTreeGeometry(page);
}

export async function readTreeGeometry(page: Page): Promise<TreeGeometry> {
  return page.evaluate(() => {
    const scroller = document.querySelector<HTMLElement>('.civ-techtree .tscroll');
    const tree = scroller?.getBoundingClientRect();
    if (!scroller || !tree) throw new Error('缺少科技树滚动区');
    const unobscuredTop = Math.max(0, ...['header.topbar', 'nav.civ-chapters'].map((sel) => document.querySelector(sel)?.getBoundingClientRect().bottom ?? 0));
    const xOverlap = (r: DOMRect) => Math.max(0, Math.min(r.right, innerWidth, tree.right) - Math.max(r.left, 0, tree.left));
    const yOverlap = (r: DOMRect) => Math.max(0, Math.min(r.bottom, innerHeight, tree.bottom) - Math.max(r.top, unobscuredTop, tree.top));
    const bands = [...document.querySelectorAll<HTMLElement>('.civ-techtree .tband')].map((el, index) => {
      const r = el.getBoundingClientRect();
      return { index, top: r.top, bottom: r.bottom, height: r.height, exposed: yOverlap(r) };
    });
    const castle = bands.find((band) => band.index === 2);
    const imperial = bands.find((band) => band.index === 3);
    const nodes = [...document.querySelectorAll<HTMLAnchorElement>('.civ-techtree .tree a.tcell')]
      .map((el) => {
        const key = el.dataset.previewKey ?? '';
        const parts = key.split(':');
        const r = el.getBoundingClientRect();
        return {
          key,
          label: el.getAttribute('aria-label') ?? '',
          row: Number(parts[2]),
          col: Number(parts[3]),
          complete: key.startsWith('cell:12:') && xOverlap(r) >= r.width - 0.01 && yOverlap(r) >= r.height - 0.01,
        };
      })
      .filter((node) => node.key.startsWith('cell:12:'))
      .sort((a, b) => a.row - b.row || a.col - b.col);
    const complete = nodes.filter((node) => node.complete);
    const completeByRow: Record<string, number> = {};
    for (const node of complete) completeByRow[String(node.row)] = (completeByRow[String(node.row)] ?? 0) + 1;
    return {
      t: tree.top,
      treeVisibleHeight: Math.max(0, Math.min(tree.bottom, innerHeight) - Math.max(tree.top, unobscuredTop)),
      castleExposed: castle?.exposed ?? 0,
      imperialExposed: imperial?.exposed ?? 0,
      completeKeys: complete.map((node) => node.key),
      completeLabels: complete.map((node) => node.label),
      completeByRow,
      fullBands: bands.filter((band) => band.exposed >= band.height - 0.01).map((band) => String(band.index)),
      scrollWidth: document.documentElement.scrollWidth,
      scrollLeft: scroller.scrollLeft,
      scrollY: window.scrollY,
      hint: document.querySelector('.civ-tt-scroll-hint')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      legendDirectCount: document.querySelectorAll('.civ-tt-meta .tleg > span').length,
    };
  });
}

export async function pickTreeCiv(page: Page, input: TreeInput, triggerId: string, civEn: string): Promise<void> {
  await activate(page.locator(`#${triggerId}`), input);
  const panel = page.locator('.cp-panel');
  await expect(panel).toBeVisible({ timeout: 10_000 });
  await activate(panel.locator(`.cp-opt[data-civ="${civEn}"]`), input);
  await expect(panel).toHaveCount(0);
  await settleTreeGeometry(page);
}

export async function readTreeNodeGeometry(page: Page, key: string): Promise<TreeNodeGeometry> {
  return page.evaluate((nodeKey) => {
    const scroller = document.querySelector<HTMLElement>('.civ-techtree .tscroll');
    const node = document.querySelector<HTMLAnchorElement>(`a.tcell[data-preview-key="${CSS.escape(nodeKey)}"]`);
    const r = node?.getBoundingClientRect();
    if (!scroller || !node || !r) throw new Error(`缺少科技树节点 ${nodeKey}`);
    return {
      scrollLeft: scroller.scrollLeft,
      scrollY: window.scrollY,
      top: r.top,
      focused: document.activeElement === node,
      visible: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth,
      previewOpen: !!document.querySelector('[data-testid="tree-node-preview"]'),
    };
  }, key);
}

export function expectTreeNodeDeviation(after: TreeNodeGeometry, before: TreeNodeGeometry, label: string): void {
  expect(Math.abs(after.scrollLeft - before.scrollLeft), `${label} scrollLeft`).toBeLessThanOrEqual(1);
  expect(Math.abs(after.scrollY - before.scrollY), `${label} scrollY`).toBeLessThanOrEqual(1);
  expect(Math.abs(after.top - before.top), `${label} node top`).toBeLessThanOrEqual(1);
  expect(after.focused, `${label} focus`).toBe(true);
  expect(after.visible, `${label} visible`).toBe(true);
  expect(after.previewOpen, `${label} preview closed`).toBe(false);
}

export async function expectTreeNodeTouchRoundTrip(page: Page, key: string, detail: RegExp, label: string): Promise<void> {
  const node = page.locator(`a.tcell[data-preview-key="${key}"]`);
  const before = await readTreeNodeGeometry(page, key);
  await node.tap();
  await expect(page.getByTestId('tree-node-preview')).toBeVisible();
  await page.getByRole('button', { name: '关闭预览' }).tap();
  await expect(page.getByTestId('tree-node-preview')).toHaveCount(0);
  await settleTreeGeometry(page);
  expectTreeNodeDeviation(await readTreeNodeGeometry(page, key), before, `${label} close`);
  await node.tap();
  await expect(page.getByTestId('tree-node-preview')).toBeVisible();
  await page.getByRole('link', { name: '查看详情' }).tap();
  await expect(page).toHaveURL(detail);
  await expect(page.locator('main h1').first()).toBeVisible();
  await page.goBack();
  await expect(page.locator('.civ-techtree .tscroll a.tcell').first()).toBeVisible();
  await expect(node).toBeFocused({ timeout: 10_000 });
  await settleTreeGeometry(page);
  expectTreeNodeDeviation(await readTreeNodeGeometry(page, key), before, `${label} detail back`);
}

/** 科技树视口窗图片预算、概览门控、首帧短名、404 兜底、跳市场增量与切文明重置审计（issue 2617）。 */
export async function runTechTreeViewportPerfAudit(browser: Browser): Promise<void> {
  const isTreeImg = (url: string) => /\/img\/(?:ages|units|techs|buildings)\//.test(url);

  // 概览顶屏零树图请求（以 .civ-tt-frame 为界，排除工具栏 CivPicker 徽章与 #kit 图标）
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    await page.goto('./#/civ/Franks', { waitUntil: 'networkidle' });
    await page.waitForTimeout(300);
    const treeSrcCount = await page.locator('.civ-tt-frame img[src]').count();
    expect(treeSrcCount, 'overview techtree img[src]').toBe(0);
    expect(await page.locator('.civ-techtree .tcell .tcell-fallback').first().innerText()).toBeTruthy();
    await ctx.close();
  }

  // 390/360 与 1280/1440 冷开图片硬预算（含页尾 #patches 0 抢发）
  for (const spec of [
    { width: 390, height: 844, touch: true, path: './#/civ/Franks?tab=techtree', maxTree: 42, maxAll: 48 },
    { width: 360, height: 844, touch: true, path: './#/civ/Franks#techtree', maxTree: 42, maxAll: 48 },
    { width: 1280, height: 900, touch: false, path: './#/civ/Franks?tab=techtree', maxTree: 85, maxAll: 92 },
    { width: 1440, height: 900, touch: false, path: './#/civ/Franks?tab=techtree', maxTree: 85, maxAll: 92 },
  ]) {
    const ctx = await browser.newContext({ viewport: { width: spec.width, height: spec.height }, hasTouch: spec.touch, isMobile: spec.touch });
    const page = await ctx.newPage();
    const imgUrls: string[] = [];
    page.on('request', (req) => {
      if (req.resourceType() === 'image') imgUrls.push(req.url());
    });
    await page.goto(spec.path, { waitUntil: 'networkidle' });
    await expect(page.locator('.civ-techtree .tscroll a.tcell').first()).toBeVisible();
    await page.waitForTimeout(250);
    const treeSrcCount = await page.locator('.civ-tt-frame img[src]').count();
    const patchSrcCount = await page.locator('#patches img[src]').count();
    expect(treeSrcCount, `${spec.width} ${spec.path} treeImgs`).toBeLessThanOrEqual(spec.maxTree);
    expect(imgUrls.length, `${spec.width} ${spec.path} totalImgs`).toBeLessThanOrEqual(spec.maxAll);
    expect(patchSrcCount, `${spec.width} ${spec.path} patchImgs`).toBe(0);
    await ctx.close();
  }

  // 404 兜底（民兵 pic=8、步弓手 pic=17、骑射手 pic=19）、不可用区分、跳市场增量与切文明重置
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    const imgUrls: string[] = [];
    await page.route(/\/img\/units\/(?:8|17|19)\.webp$/, (route) => route.fulfill({ status: 404, body: '' }));
    page.on('request', (req) => {
      if (req.resourceType() === 'image') imgUrls.push(req.url());
    });
    await page.goto('./#/civ/Franks#techtree', { waitUntil: 'networkidle' });
    await expect(page.locator('.civ-techtree .tscroll a.tcell').first()).toBeVisible();
    await page.waitForTimeout(300);

    const militia = page.locator('.civ-techtree a.tcell[aria-label^="民兵"]');
    await expect(militia).toHaveClass(/is-media-error/);
    await expect(militia).not.toHaveClass(/\bna\b/);
    await expect(militia.locator('.tcell-short')).toContainText('民兵');
    await militia.tap();
    await expect(page.getByTestId('tree-node-preview')).toBeVisible();
    await page.keyboard.press('Escape');

    const cavArcher = page.locator('.civ-techtree a.tcell[aria-label^="骑射手"]');
    await expect(cavArcher).toHaveClass(/\bna\b/);
    await expect(cavArcher.locator('.tcell-na-band')).toHaveText('不可用');
    expect(await cavArcher.getAttribute('aria-describedby')).toBeTruthy();

    const beforeJump = imgUrls.length;
    await page.locator('.tjump-btn').tap();
    await page.locator('.tjump-list [role="option"][data-bid="84"]').tap();
    await page.waitForTimeout(1000);
    await page.waitForLoadState('networkidle');
    expect(imgUrls.length - beforeJump).toBeLessThanOrEqual(25);
    const marketImgs = await page.locator('.civ-techtree a.tcell[data-preview-key^="cell:84:"]').evaluateAll((els) =>
      els.every((el) => {
        const im = el.querySelector('img');
        return Boolean(im && im.complete && im.naturalWidth > 0);
      }),
    );
    expect(marketImgs).toBe(true);

    const beforeBack = imgUrls.length;
    await page.locator('.tjump-btn').tap();
    await page.locator('.tjump-list [role="option"][data-bid="12"]').tap();
    await page.waitForTimeout(800);
    expect(imgUrls.length - beforeBack).toBe(0);

    const beforeSwitch = imgUrls.length;
    await pickTreeCiv(page, 'touch', 'civ-tt-civ', 'Ethiopians');
    await expect(page.locator('#techtree[data-tree-civ="Ethiopians"]')).toBeVisible();
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 150)))));
    expect(await page.locator('.civ-techtree .tscroll').evaluate((el) => el.scrollLeft)).toBe(0);
    expect(imgUrls.slice(beforeSwitch).filter(isTreeImg).length).toBeLessThanOrEqual(42);
    await ctx.close();
  }

  // P1 回归：契丹、阿兹特克（390/1280）与 390 宽 Mapuche 等待初次 ResizeObserver 后仍守预算（含从市场切主文明）
  for (const spec of [
    { civ: 'Khitans', width: 390, height: 844, touch: true, maxTree: 42, maxAll: 48 },
    { civ: 'Aztecs', width: 390, height: 844, touch: true, maxTree: 42, maxAll: 48 },
    { civ: 'Mapuche', width: 390, height: 844, touch: true, maxTree: 42, maxAll: 48 },
    { civ: 'Khitans', width: 1280, height: 900, touch: false, maxTree: 85, maxAll: 92 },
    { civ: 'Aztecs', width: 1280, height: 900, touch: false, maxTree: 85, maxAll: 92 },
  ]) {
    const ctx = await browser.newContext({ viewport: { width: spec.width, height: spec.height }, hasTouch: spec.touch, isMobile: spec.touch });
    const page = await ctx.newPage();
    const imgUrls: string[] = [];
    page.on('request', (req) => {
      if (req.resourceType() === 'image') imgUrls.push(req.url());
    });
    await page.goto(`./#/civ/${spec.civ}#techtree`, { waitUntil: 'networkidle' });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 150)))));
    const treeCount = await page.locator('.civ-tt-frame img[src]').count();
    expect(treeCount, `${spec.civ} ${spec.width} cold tree`).toBeLessThanOrEqual(spec.maxTree);
    expect(new Set(imgUrls).size, `${spec.civ} ${spec.width} cold total`).toBeLessThanOrEqual(spec.maxAll);
    await ctx.close();
  }

  // 从法兰克市场切至契丹/阿兹特克（等待初次 ResizeObserver 后核预算与归零）
  for (const [targetCiv, width, maxTree, maxAll] of [['Khitans', 1280, 85, 92], ['Aztecs', 1280, 85, 92], ['Mapuche', 390, 42, 48]] as const) {
    const touch = width < 720;
    const ctx = await browser.newContext({ viewport: { width, height: touch ? 844 : 900 }, hasTouch: touch, isMobile: touch });
    const page = await ctx.newPage();
    await page.goto('./#/civ/Franks#techtree', { waitUntil: 'networkidle' });
    await activate(page.locator('.tjump-btn'), touch ? 'touch' : 'mouse');
    await activate(page.locator('.tjump-list [role="option"][data-bid="84"]'), touch ? 'touch' : 'mouse');
    await page.waitForTimeout(400);
    await page.waitForLoadState('networkidle');
    await activate(page.locator('#civ-tt-civ'), touch ? 'touch' : 'mouse');
    await expect(page.locator('.cp-panel')).toBeVisible({ timeout: 10_000 });
    const switchImgs: string[] = [];
    page.on('request', (req) => {
      if (req.resourceType() === 'image') switchImgs.push(req.url());
    });
    await activate(page.locator(`.cp-panel .cp-opt[data-civ="${targetCiv}"]`), touch ? 'touch' : 'mouse');
    await expect(page.locator('.cp-panel')).toHaveCount(0);
    await expect(page.locator(`#techtree[data-tree-civ="${targetCiv}"]`)).toBeVisible();
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 150)))));
    expect(await page.locator('.civ-techtree .tscroll').evaluate((el) => el.scrollLeft)).toBe(0);
    expect(await page.locator('.civ-tt-frame img[src]').count(), `switch Franks->${targetCiv} ${width} tree`).toBeLessThanOrEqual(maxTree);
    expect(new Set(switchImgs.filter((u) => !/\/img\/civs\//.test(u))).size, `switch Franks->${targetCiv} ${width} non-picker imgs`).toBeLessThanOrEqual(maxAll);
    await ctx.close();
  }

  // P2-1 回归：模拟 img.decode() 拒绝（即使 naturalWidth > 0）时保持短名兜底，不误标 ready
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    await page.addInitScript(() => {
      const orig = HTMLImageElement.prototype.decode;
      HTMLImageElement.prototype.decode = function decodeGuard() {
        if ((this.getAttribute('src') || '').includes('/img/units/8.webp')) {
          return Promise.reject(new DOMException('simulated decode failure', 'EncodingError'));
        }
        return orig.call(this);
      };
    });
    await page.goto('./#/civ/Franks#techtree', { waitUntil: 'networkidle' });
    await page.waitForTimeout(300);
    const militia = page.locator('.civ-techtree a.tcell[aria-label^="民兵"]');
    expect(await militia.locator('img').evaluate((im: HTMLImageElement) => im.naturalWidth)).toBeGreaterThan(0);
    await expect(militia).toHaveClass(/is-media-error/);
    await expect(militia.locator('.tcell-fallback')).toBeVisible();
    await ctx.close();
  }
}

/** 文明详情五章节窄屏全显、零渐隐、481px/其他详情页零回归与页尾图标懒加载审计（issue 2617）。 */
export async function runCivChaptersAndPatchesLazyAudit(browser: Browser): Promise<void> {
  for (const width of [360, 390]) {
    for (const theme of ['light', 'dark'] as const) {
      const ctx = await browser.newContext({ viewport: { width, height: 844 }, hasTouch: true, isMobile: true });
      const page = await ctx.newPage();
      await page.addInitScript((t) => localStorage.setItem('aoe2-theme', t), theme);
      await page.goto('./#/civ/Franks#techtree', { waitUntil: 'networkidle' });
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const nav = page.locator('nav.detail-chapters.civ-chapters');
      await expect(nav).toBeVisible();
      const metrics = await nav.evaluate((el) => {
        const track = el.querySelector<HTMLElement>('.dc-track')!;
        const items = [...track.querySelectorAll<HTMLElement>('a, button')].map((item) => {
          const r = item.getBoundingClientRect();
          return { text: item.textContent?.trim() ?? '', width: r.width, height: r.height };
        });
        return {
          barHeight: el.getBoundingClientRect().height,
          scrollWidth: track.scrollWidth,
          clientWidth: track.clientWidth,
          hasRightFade: track.classList.contains('has-right-fade'),
          docOverflow: document.documentElement.scrollWidth > window.innerWidth,
          items,
        };
      });
      expect(metrics.barHeight, `${width} ${theme} barHeight`).toBe(57);
      expect(metrics.scrollWidth, `${width} ${theme} scrollWidth`).toBeLessThanOrEqual(metrics.clientWidth);
      expect(metrics.hasRightFade, `${width} ${theme} rightFade`).toBe(false);
      expect(metrics.docOverflow, `${width} ${theme} docOverflow`).toBe(false);
      expect(metrics.items.map((i) => i.text)).toEqual(['概览', '加成', '兵种与科技', '科技树', '更新日志']);
      for (const item of metrics.items) {
        expect(item.width).toBeGreaterThanOrEqual(44);
        expect(item.height).toBeGreaterThanOrEqual(44);
      }
      expect(await page.locator('#patches img[src]').count(), `${width} ${theme} #patches initial imgs`).toBe(0);

      await nav.locator('a').filter({ hasText: '更新日志' }).tap();
      await page.waitForTimeout(400);
      await page.waitForLoadState('networkidle');
      expect(await page.locator('#patches .et-timeline img').count()).toBeGreaterThan(0);
      await ctx.close();
    }
  }

  const ctx = await browser.newContext({ viewport: { width: 481, height: 844 } });
  const page = await ctx.newPage();
  await page.goto('./#/civ/Franks#techtree', { waitUntil: 'networkidle' });
  const style481 = await page.locator('nav.detail-chapters.civ-chapters .dc-track').evaluate((el) => {
    const a = el.querySelector('a')!;
    return { gap: getComputedStyle(el).columnGap, padL: getComputedStyle(a).paddingLeft };
  });
  expect(style481).toEqual({ gap: '8px', padL: '12px' });
  await page.goto('./#/unit/74', { waitUntil: 'networkidle' });
  await expect(page.locator('nav.detail-chapters.civ-chapters')).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 844 });
  await page.waitForTimeout(100);
  const unitStyle = await page.locator('nav.detail-chapters .dc-track').evaluate((el) => {
    const a = el.querySelector('a, button')!;
    return { gap: getComputedStyle(el).columnGap, padL: getComputedStyle(a).paddingLeft };
  });
  expect(unitStyle).toEqual({ gap: '8px', padL: '12px' });
  await ctx.close();
}
