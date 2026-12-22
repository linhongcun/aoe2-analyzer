import { expect, type Page } from './fixtures';

export type CalcDockSelectors = {
  title: string;
  critical: string;
  scope: string;
};

export type RectMetrics = {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  height: number;
};

export type DockButtonMetrics = {
  label: string;
  x: number;
  width: number;
  height: number;
  visible: boolean;
  disabled: boolean;
};

export type CalcDockMetrics = {
  scrollY: number;
  innerHeight: number;
  barTop: number | null;
  barHeight: number | null;
  fixedBar: boolean;
  safeBottom: number;
  topbarBottom: number;
  topGap: number;
  title: RectMetrics | null;
  critical: RectMetrics | null;
  scope: RectMetrics | null;
  buttons: DockButtonMetrics[];
  activeId: string | null;
  focusOutline: { width: string; offset: string; style: string } | null;
};

export async function settleCalcDock(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}

export async function scrollToDocumentTop(page: Page): Promise<void> {
  await page.evaluate(() => window.scrollTo({ left: window.scrollX, top: 0, behavior: 'auto' }));
  await settleCalcDock(page);
}

export async function measureCalcDock(page: Page, selectors: CalcDockSelectors): Promise<CalcDockMetrics> {
  return page.evaluate(({ title, critical, scope }) => {
    const readRect = (el: Element | null): RectMetrics | null => {
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, width: rect.width, height: rect.height };
    };
    const bar = document.querySelector<HTMLElement>('.tool-head-actions');
    const barRect = bar?.getBoundingClientRect() ?? null;
    const fixedBar = Boolean(bar && barRect && barRect.height > 0 && getComputedStyle(bar).position === 'fixed');
    const barTop = fixedBar && barRect ? barRect.top : null;
    const safeBottom = Math.min(window.innerHeight, barTop ?? window.innerHeight) - 8;
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const activeStyle = active ? getComputedStyle(active) : null;
    return {
      scrollY: window.scrollY,
      innerHeight: window.innerHeight,
      barTop,
      barHeight: barRect?.height ?? null,
      fixedBar,
      safeBottom,
      topbarBottom: document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0,
      topGap: Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--space-6')) || 24,
      title: readRect(document.querySelector(title)),
      critical: readRect(document.querySelector(critical)),
      scope: readRect(document.querySelector(scope)),
      buttons: [...document.querySelectorAll<HTMLButtonElement>('.tool-head-actions button')].map((button) => {
        const rect = button.getBoundingClientRect();
        const style = getComputedStyle(button);
        return {
          label: (button.textContent ?? '').replace(/\s+/g, ' ').trim(),
          x: rect.x,
          width: rect.width,
          height: rect.height,
          visible: style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0,
          disabled: button.disabled,
        };
      }),
      activeId: active?.id ?? null,
      focusOutline: activeStyle ? { width: activeStyle.outlineWidth, offset: activeStyle.outlineOffset, style: activeStyle.outlineStyle } : null,
    };
  }, selectors);
}

export function dockButton(page: Page, name: string) {
  return page.locator('.tool-head-actions').getByRole('button', { name, exact: true });
}

export function dockButtonMetrics(metrics: CalcDockMetrics, label: string): DockButtonMetrics | undefined {
  return metrics.buttons.find((button) => button.label === label && button.visible);
}

export function expectedCalcDockJump(metrics: CalcDockMetrics): boolean {
  if (!metrics.title || metrics.title.top <= -8) return false;
  if (!metrics.critical) return true;
  return metrics.title.bottom > metrics.safeBottom || metrics.critical.bottom > metrics.safeBottom;
}

export async function expectCalcDockMatchesGeometry(page: Page, selectors: CalcDockSelectors, label: string): Promise<CalcDockMetrics> {
  const metrics = await measureCalcDock(page, selectors);
  expect(Boolean(dockButtonMetrics(metrics, '看结果')), `${label} 看结果显隐须与标题/关键读数同一份几何口径一致`).toBe(expectedCalcDockJump(metrics));
  return metrics;
}

export async function scrollCriticalToSafety(page: Page, selectors: CalcDockSelectors, offset: number): Promise<CalcDockMetrics> {
  const top = await page.evaluate(
    ({ selectors: sel, offset: lineOffset }) => {
      const critical = document.querySelector(sel.critical);
      if (!critical) throw new Error(`missing critical target: ${sel.critical}`);
      const bar = document.querySelector<HTMLElement>('.tool-head-actions');
      const barRect = bar?.getBoundingClientRect();
      const fixed = Boolean(bar && barRect && barRect.height > 0 && getComputedStyle(bar).position === 'fixed');
      const safeBottom = Math.min(window.innerHeight, fixed && barRect ? barRect.top : window.innerHeight) - 8;
      return window.scrollY + critical.getBoundingClientRect().bottom - (safeBottom + lineOffset);
    },
    { selectors, offset },
  );
  await page.evaluate((y) => window.scrollTo({ left: window.scrollX, top: Math.max(0, y), behavior: 'auto' }), top);
  await settleCalcDock(page);
  return measureCalcDock(page, selectors);
}

export async function scrollTitleUnderBar(page: Page, selectors: CalcDockSelectors, offset = 5): Promise<CalcDockMetrics> {
  const top = await page.evaluate(
    ({ selectors: sel, offset: titleOffset }) => {
      const title = document.querySelector(sel.title);
      if (!title) throw new Error(`missing title target: ${sel.title}`);
      const bar = document.querySelector<HTMLElement>('.tool-head-actions');
      const barRect = bar?.getBoundingClientRect();
      const fixed = Boolean(bar && barRect && barRect.height > 0 && getComputedStyle(bar).position === 'fixed');
      const line = fixed && barRect ? barRect.top : window.innerHeight;
      return window.scrollY + title.getBoundingClientRect().top - (line + titleOffset);
    },
    { selectors, offset },
  );
  await page.evaluate((y) => window.scrollTo({ left: window.scrollX, top: Math.max(0, y), behavior: 'auto' }), top);
  await settleCalcDock(page);
  return measureCalcDock(page, selectors);
}

export async function expectCriticalThreshold(page: Page, selectors: CalcDockSelectors, label: string): Promise<void> {
  const above = await scrollCriticalToSafety(page, selectors, 1);
  expect(Boolean(dockButtonMetrics(above, '看结果')), `${label} 关键读数底边越线 1px 仍须保留`).toBe(true);
  expect(Boolean(dockButtonMetrics(above, '看结果')), `${label} 越线 1px 几何一致`).toBe(expectedCalcDockJump(above));

  const exact = await scrollCriticalToSafety(page, selectors, 0);
  const exactDiff = exact.critical ? exact.critical.bottom - exact.safeBottom : 1;
  if (exactDiff <= 0 && Math.abs(exactDiff) < 0.05) expect(Boolean(dockButtonMetrics(exact, '看结果')), `${label} 恰好压安全线须收起`).toBe(false);
  expect(Boolean(dockButtonMetrics(exact, '看结果')), `${label} 压线几何一致`).toBe(expectedCalcDockJump(exact));

  const below = await scrollCriticalToSafety(page, selectors, -1);
  expect(Boolean(dockButtonMetrics(below, '看结果')), `${label} 关键读数完整露出 1px 后须收起`).toBe(false);
  const restore = await scrollCriticalToSafety(page, selectors, 1);
  expect(Boolean(dockButtonMetrics(restore, '看结果')), `${label} 回滚越线须立即恢复`).toBe(true);
}

export async function expectJumpVisibleAcrossRange(
  page: Page,
  selectors: CalcDockSelectors,
  start: number,
  end: number,
  step: number,
  label: string,
): Promise<void> {
  for (let y = start; y <= end; y += step) {
    await page.evaluate((top) => window.scrollTo({ left: window.scrollX, top, behavior: 'auto' }), y);
    await settleCalcDock(page);
    const metrics = await measureCalcDock(page, selectors);
    expect(expectedCalcDockJump(metrics), `${label} scrollY=${y} 内容仍在安全线下方`).toBe(true);
    expect(Boolean(dockButtonMetrics(metrics, '看结果')), `${label} scrollY=${y} 看结果须保留`).toBe(true);
  }
}

export async function waitForScrollSettled(page: Page): Promise<void> {
  let last = await page.evaluate(() => window.scrollY);
  let stable = 0;
  for (let i = 0; i < 80; i++) {
    await page.waitForTimeout(50);
    const next = await page.evaluate(() => window.scrollY);
    stable = Math.abs(next - last) < 0.5 ? stable + 1 : 0;
    last = next;
    if (stable >= 2) return;
  }
  throw new Error('scroll did not settle');
}

export async function clickJumpAndExpectLanding(
  page: Page,
  selectors: CalcDockSelectors,
  focusId: string,
  label: string,
  options: { keyboard?: boolean } = {},
): Promise<CalcDockMetrics> {
  if (options.keyboard) {
    await dockButton(page, '看结果').focus();
    await page.keyboard.press('Enter');
  } else {
    await dockButton(page, '看结果').click({ force: true });
  }
  await waitForScrollSettled(page);
  await settleCalcDock(page);
  const metrics = await measureCalcDock(page, selectors);
  const alignedTop = metrics.scope?.top ?? metrics.title?.top ?? 9999;
  expect(Math.abs(alignedTop - (metrics.topbarBottom + metrics.topGap)), `${label} 结果卡顶须在吸顶栏下 24px`).toBeLessThanOrEqual(1.5);
  expect(metrics.activeId, `${label} 真实结果标题须聚焦`).toBe(focusId);
  expect(metrics.focusOutline, `${label} 焦点环 2px/2px`).toEqual({ width: '2px', offset: '2px', style: 'solid' });
  expect(metrics.title?.top ?? -999, `${label} 标题不得被吸顶栏遮挡`).toBeGreaterThanOrEqual(metrics.topbarBottom);
  expect(Boolean(dockButtonMetrics(metrics, '看结果')), `${label} 落稳后看结果须已收起`).toBe(false);
  return metrics;
}

export async function touchTapAcrossScroll(page: Page, point: { x: number; y: number }, scrollY: number): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: point.x, y: point.y, id: 1 }] });
  await page.evaluate((top) => window.scrollTo({ left: window.scrollX, top, behavior: 'auto' }), scrollY);
  await settleCalcDock(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await settleCalcDock(page);
  await cdp.detach();
}

export async function touchCancelPress(page: Page, point: { x: number; y: number }): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: point.x, y: point.y, id: 1 }] });
  await settleCalcDock(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  await settleCalcDock(page);
  await cdp.detach();
}

export async function waitMs(page: Page, ms = 80): Promise<void> {
  await page.waitForTimeout(ms);
  await settleCalcDock(page);
}
