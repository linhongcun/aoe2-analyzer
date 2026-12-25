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
  const geom = await page.evaluate(({ id, name }) => {
    const el = document.getElementById(id);
    const nav = document.querySelector('nav.detail-chapters.map-chapter-nav');
    if (!el || !nav) return null;
    const active = [...nav.querySelectorAll('[aria-current="location"]')];
    return {
      ...el.getBoundingClientRect().toJSON(),
      navBottom: nav.getBoundingClientRect().bottom,
      navHeight: nav.getBoundingClientRect().height,
      activeCount: active.length,
      activeText: (active[0] as HTMLElement | undefined)?.innerText.trim() ?? '',
      expectedName: name,
      innerHeight: window.innerHeight,
      focusVisible: el.matches(':focus-visible'),
    };
  }, { id: headId, name: buttonName });
  expect(geom, `${label} geometry`).not.toBeNull();
  expect(geom!.navHeight, `${label} 57px chapter bar height`).toBeCloseTo(57, 0);
  expect(geom!.activeCount, `${label} single aria-current`).toBe(1);
  expect(geom!.activeText, `${label} aria-current matches clicked chapter`).toContain(buttonName);
  expect(geom!.top, `${label} below sticky nav`).toBeGreaterThanOrEqual(geom!.navBottom - 1);
  expect(geom!.bottom, `${label} inside viewport`).toBeLessThanOrEqual(geom!.innerHeight);
  if (keyboard) expect(geom!.focusVisible, `${label} visible focus ring`).toBe(true);
  expect(page.url(), `${label} URL unchanged`).toBe(beforeUrl);
}

export async function assertMapChapterSpyAndProvenance(page: Page, labels: { opening: string; provenance: string }, label: string): Promise<void> {
  const getCurrent = () =>
    page.evaluate(() => {
      const nav = document.querySelector('nav.detail-chapters.map-chapter-nav');
      const cur = nav ? [...nav.querySelectorAll<HTMLElement>('[aria-current="location"]')] : [];
      return { count: cur.length, text: cur.map((el) => el.innerText.trim()).join('|') };
    });

  // 折叠态滚至页底：高亮须停在开局，不得误抢为数据口径
  await page.evaluate(() => {
    const det = document.getElementById('map-wb-provenance-details') as HTMLDetailsElement | null;
    if (det?.open) det.open = false;
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'auto' });
  });
  await page.waitForTimeout(120);
  await expect.poll(async () => (await getCurrent()).text, `${label} collapsed bottom stays on opening`).toBe(labels.opening);
  expect((await getCurrent()).count, `${label} unique aria-current`).toBe(1);

  // 点击数据口径：展开并锁定高亮
  await page.getByRole('button', { name: labels.provenance, exact: true }).click();
  await expect.poll(
    () => page.evaluate(() => (document.getElementById('map-wb-provenance-details') as HTMLDetailsElement | null)?.open ?? false),
    `${label} clicking provenance opens details`,
  ).toBe(true);
  await expect.poll(async () => (await getCurrent()).text, `${label} open provenance highlighted`).toBe(labels.provenance);
  await expect.poll(() => page.evaluate(() => {
    const det = document.getElementById('map-wb-provenance-details');
    const nav = document.querySelector('nav.detail-chapters.map-chapter-nav');
    if (!det || !nav) return false;
    const top = det.getBoundingClientRect().top;
    const navBottom = nav.getBoundingClientRect().bottom;
    return top >= navBottom - 1 && top <= navBottom + 40;
  }), `${label} provenance scrolled to anchor`).toBe(true);

  // 手动收起后立刻回退至开局
  await page.locator('#map-wb-provenance-details > summary').click();
  await expect.poll(
    () => page.evaluate(() => (document.getElementById('map-wb-provenance-details') as HTMLDetailsElement | null)?.open ?? true),
    `${label} summary closes provenance`,
  ).toBe(false);
  await expect.poll(async () => (await getCurrent()).text, `${label} collapsing reverts to opening`).toBe(labels.opening);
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
