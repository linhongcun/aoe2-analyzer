import { expect, type Page } from './helpers/journey';

export async function assertChapterJump(page: Page, buttonName: string, headId: string, keyboard: boolean, label: string): Promise<void> {
  const beforeUrl = page.url();
  const button = page.getByRole('button', { name: buttonName, exact: true });
  await expect(button).toBeVisible();
  if (keyboard) {
    await button.focus();
    await page.keyboard.press('Enter');
  } else {
    await button.click();
  }
  await expect.poll(() => page.evaluate((id) => document.activeElement?.id === id, headId), `${label} focused`).toBe(true);
  await page.waitForTimeout(520);
  const geom = await page.evaluate((id) => {
    const el = document.getElementById(id);
    const nav = document.querySelector('.map-chapter-nav');
    if (!el || !nav) return null;
    return {
      ...el.getBoundingClientRect().toJSON(),
      navBottom: nav.getBoundingClientRect().bottom,
      innerHeight: window.innerHeight,
      focusVisible: el.matches(':focus-visible'),
    };
  }, headId);
  expect(geom, `${label} geometry`).not.toBeNull();
  expect(geom!.top, `${label} below sticky nav`).toBeGreaterThanOrEqual(geom!.navBottom - 1);
  expect(geom!.bottom, `${label} inside viewport`).toBeLessThanOrEqual(geom!.innerHeight);
  if (keyboard) expect(geom!.focusVisible, `${label} visible focus ring`).toBe(true);
  expect(page.url(), `${label} URL unchanged`).toBe(beforeUrl);
}

export async function assertOpeningReadingLayout(page: Page, expectedCols: number, label: string): Promise<void> {
  const info = await page.evaluate(() => {
    const section = document.querySelector('[data-testid="map-opening-section"]');
    const grid = section?.querySelector('.map-opening-grid');
    const scope = section?.querySelector('.map-opening-scope');
    if (!section || !grid || !scope) return null;
    const cells = Array.from(grid.querySelectorAll('.map-opening-cell'));
    const firstTop = cells.length ? Math.min(...cells.map((c) => c.getBoundingClientRect().top)) : 0;
    const rowHeights = cells.filter((c) => Math.abs(c.getBoundingClientRect().top - firstTop) < 2).map((c) => c.getBoundingClientRect().height);
    const absTop = (sel: string) => (document.querySelector(sel)?.getBoundingClientRect().top ?? 0) + window.scrollY;
    const scopeStyle = getComputedStyle(scope);
    return {
      cols: getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length,
      rowHeights,
      interactive: section.querySelectorAll('a,button').length,
      order: [absTop('#sec-resources'), absTop('#sec-opening'), absTop('#sec-provenance')],
      scopeFont: scopeStyle.fontSize,
      scopeLineHeight: scopeStyle.lineHeight,
      scopeMarginTop: scopeStyle.marginTop,
    };
  });
  expect(info, `${label} opening layout`).not.toBeNull();
  expect(info!.cols, `${label} opening columns`).toBe(expectedCols);
  expect(info!.interactive, `${label} opening hint noninteractive`).toBe(0);
  expect(info!.order[0], `${label} resources before opening`).toBeLessThan(info!.order[1]);
  expect(info!.order[1], `${label} opening before provenance`).toBeLessThan(info!.order[2]);
  expect(Math.max(...info!.rowHeights) - Math.min(...info!.rowHeights), `${label} same-row equal heights`).toBeLessThanOrEqual(1);
  expect([info!.scopeFont, info!.scopeLineHeight, info!.scopeMarginTop], `${label} scope typography`).toEqual(['13px', '20.8px', '8px']);
}
