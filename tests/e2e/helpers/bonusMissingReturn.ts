import { expect, nextFrames, openRoute, type Page, type Theme } from './journey';

export interface BonusMissingGeometry {
  scrollY: number;
  viewportWidth: number;
  viewportHeight: number;
  activeId: string;
  activeClass: string;
  activeText: string;
  activeOutlineWidth: string;
  activeOutlineStyle: string;
  count: { top: number; bottom: number; left: number; right: number } | null;
  countClass: string;
  notice: { top: number; bottom: number; left: number; right: number } | null;
  firstAction: { top: number; bottom: number; left: number; right: number } | null;
  lvAll: { top: number; bottom: number; left: number; right: number } | null;
  filter: { top: number; bottom: number } | null;
  filterMain: { top: number; bottom: number } | null;
  topbar: { top: number; bottom: number } | null;
  q: string;
  countText: string;
  noticeText: string;
  noticeAfterFilter: boolean;
  noticeBeforeList: boolean;
  firstIsClear: boolean;
  jumpDisabled: boolean;
  selection: [number | null, number | null, string | null];
  rowCount: number;
  groupCount: number;
}

type RectLike = { top: number; bottom: number; left: number; right: number };

export async function openMissingReturnDetail(page: Page, term: string, opts: { theme?: Theme } = {}): Promise<void> {
  await openRoute(page, '/bonuses', '#blist li', { theme: opts.theme });
  const row = page.locator('[data-bonus-key="Gurjaras:team"]');
  await row.scrollIntoViewIfNeeded();
  await nextFrames(page, 1);
  const box = await row.boundingBox();
  expect(box, 'Gurjaras team row box').not.toBeNull();
  await page.locator('#bq').fill(term);
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await expect(page).toHaveURL(/#\/civ\/Gurjaras\/bonus\/team$/, { timeout: 5_000 });
  await expect(page.locator('#bonus h1')).toBeVisible();
}

export async function openMissingReturnJourney(page: Page, term: string, opts: { theme?: Theme } = {}): Promise<void> {
  await openMissingReturnDetail(page, term, opts);
  await page.goBack();
  await expect(page.locator('#bcnt')).toBeFocused({ timeout: 5_000 });
  await nextFrames(page, 5);
}

export async function readBonusMissingGeometry(page: Page): Promise<BonusMissingGeometry> {
  return page.evaluate(() => {
    const rect = (el: Element | null) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
    };
    const count = document.getElementById('bcnt');
    const notice = document.querySelector('[data-bon-return="true"]');
    const filter = document.querySelector('.bon-filter');
    const list = document.getElementById('blist');
    const firstAction = document.querySelector('#blist .bg-head a') ?? document.querySelector('#blist.bon-empty button');
    const lvAll = document.querySelector('[role="radiogroup"][aria-label="计入"] button');
    const active = document.activeElement as HTMLElement | null;
    const activeStyle = active ? getComputedStyle(active) : null;
    const input = document.getElementById('bq') as HTMLInputElement | null;
    return {
      scrollY: window.scrollY,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      activeId: active?.id ?? '',
      activeClass: active?.className ?? '',
      activeText: active?.textContent?.trim() ?? '',
      activeOutlineWidth: activeStyle?.outlineWidth ?? '',
      activeOutlineStyle: activeStyle?.outlineStyle ?? '',
      count: rect(count),
      countClass: count?.className ?? '',
      notice: rect(notice),
      firstAction: rect(firstAction),
      lvAll: rect(lvAll),
      filter: rect(filter),
      filterMain: rect(document.querySelector('.bon-filter-main')),
      topbar: rect(document.querySelector('header.topbar')),
      q: input?.value ?? '',
      countText: count?.textContent?.trim() ?? '',
      noticeText: notice?.textContent?.trim() ?? '',
      noticeAfterFilter: Boolean(filter && notice && filter.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING),
      noticeBeforeList: Boolean(notice && list && notice.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING),
      firstIsClear: firstAction?.textContent?.includes('清除筛选') ?? false,
      jumpDisabled: Boolean(document.getElementById('bon-jump')?.hasAttribute('disabled')),
      selection: [input?.selectionStart ?? null, input?.selectionEnd ?? null, input?.selectionDirection ?? null],
      rowCount: document.querySelectorAll('#blist .bg-row').length,
      groupCount: document.querySelectorAll('#blist > section').length,
    };
  });
}

function expectRectInside(rect: RectLike | null, width: number, height: number, label: string): void {
  expect(rect, label).not.toBeNull();
  expect(rect!.left, `${label} left`).toBeGreaterThanOrEqual(-0.5);
  expect(rect!.right, `${label} right`).toBeLessThanOrEqual(width + 0.5);
  expect(rect!.top, `${label} top`).toBeGreaterThanOrEqual(-0.5);
  expect(rect!.bottom, `${label} bottom`).toBeLessThanOrEqual(height + 0.5);
}

export async function expectActiveFocusFrameClear(page: Page): Promise<void> {
  const result = await page.evaluate(() => {
    const active = document.activeElement as HTMLElement | null;
    if (!active) return { ok: false, reason: 'no active element' };
    const r = active.getBoundingClientRect();
    const frame = { top: r.top - 4, bottom: r.bottom + 4, left: r.left - 4, right: r.right + 4 };
    if (frame.left < -0.5 || frame.right > innerWidth + 0.5 || frame.top < -0.5 || frame.bottom > innerHeight + 0.5) {
      return { ok: false, reason: `viewport ${JSON.stringify(frame)}` };
    }
    const root = document.getElementById('bonuses');
    const layers = [document.querySelector('header.topbar'), ...(root ? [...root.querySelectorAll('.bon-filter, .bon-filter-main')] : [])];
    for (const layer of layers) {
      if (!(layer instanceof HTMLElement) || layer === active || layer.contains(active)) continue;
      const style = getComputedStyle(layer);
      if (style.position !== 'fixed' && style.position !== 'sticky') continue;
      const lr = layer.getBoundingClientRect();
      const overlap = frame.left < lr.right && frame.right > lr.left && frame.top < lr.bottom && frame.bottom > lr.top;
      if (overlap) return { ok: false, reason: `${layer.className} covers ${active.id || active.textContent}` };
    }
    return { ok: true, reason: '' };
  });
  expect(result.ok, result.reason).toBe(true);
}

export async function expectMissingReturnGeometry(page: Page, expectedCount: string): Promise<BonusMissingGeometry> {
  const g = await readBonusMissingGeometry(page);
  expect(g.activeId, 'missing return focus').toBe('bcnt');
  expect(g.activeClass, 'local focus marker').toContain('bon-return-focus');
  expect(g.activeOutlineWidth, 'focus outline width').toBe('2px');
  expect(g.activeOutlineStyle, 'focus outline style').toBe('solid');
  expect(g.countText, 'result count').toContain(expectedCount);
  expect(g.noticeText, 'unique missing-row notice').toBe('原条目已不在结果中，已返回当前结果。');
  expect(g.noticeAfterFilter, 'notice follows filter').toBe(true);
  expect(g.noticeBeforeList, 'notice precedes list').toBe(true);
  expectRectInside(g.count, g.viewportWidth, g.viewportHeight, 'count');
  expectRectInside(g.notice, g.viewportWidth, g.viewportHeight, 'notice');
  expectRectInside(g.firstAction, g.viewportWidth, g.viewportHeight, 'first action');
  await expectActiveFocusFrameClear(page);
  return g;
}

interface ControlledRafWindow {
  __bonusRafStep?: () => number;
  __bonusRafPending?: () => number;
}

export async function installControlledBonusRafs(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as ControlledRafWindow & {
      requestAnimationFrame: (callback: FrameRequestCallback) => number;
      cancelAnimationFrame: (handle: number) => void;
    };
    const callbacks = new Map<number, FrameRequestCallback>();
    let nextId = 1;
    w.__bonusRafStep = () => {
      const batch = [...callbacks.entries()];
      callbacks.clear();
      for (const [, callback] of batch) callback(performance.now());
      return batch.length;
    };
    w.__bonusRafPending = () => callbacks.size;
    w.requestAnimationFrame = (callback: FrameRequestCallback) => {
      const id = nextId;
      nextId += 1;
      callbacks.set(id, callback);
      return id;
    };
    w.cancelAnimationFrame = (id: number) => {
      callbacks.delete(id);
    };
  });
}

export async function stepControlledBonusRafs(page: Page, count = 1): Promise<void> {
  for (let i = 0; i < count; i += 1) {
    await page.evaluate(() => (window as unknown as ControlledRafWindow).__bonusRafStep?.());
    await page.evaluate(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
  }
}
