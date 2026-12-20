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
