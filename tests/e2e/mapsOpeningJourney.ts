import { applyTheme, expect, expectNoHorizontalOverflow, openRoute, type Page } from './helpers/journey';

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

async function readTokens(page: Page) {
  return page.evaluate(() => {
    const probe = (prop: string, tok: string) => {
      const el = document.createElement('span');
      el.style.setProperty(prop, `var(${tok})`);
      document.body.appendChild(el);
      const val = getComputedStyle(el).getPropertyValue(prop).trim();
      el.remove();
      return val;
    };
    return {
      surface: probe('background-color', '--color-surface'),
      surface2: probe('background-color', '--color-surface-2'),
      border: probe('border-top-color', '--color-border'),
      line: probe('border-top-color', '--color-line'),
      warn: probe('border-top-color', '--color-warn'),
      warnSoft: probe('background-color', '--color-warn-soft'),
      focus: probe('outline-color', '--color-focus'),
    };
  });
}

export async function assertArabiaCardsAndCallout(page: Page): Promise<void> {
  const assertCallout = async (label: string) => {
    const tok = await readTokens(page);
    const res = await page.evaluate(() => {
      const box = document.querySelector<HTMLElement>('[data-testid="map-open-deer-chicken-note"]');
      const next = box?.nextElementSibling as HTMLElement | null;
      if (!box || !next) return null;
      const cs = getComputedStyle(box);
      return {
        bg: cs.backgroundColor,
        radius: cs.borderRadius,
        pad: `${cs.paddingTop} ${cs.paddingRight} ${cs.paddingBottom} ${cs.paddingLeft}`,
        widths: [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth],
        colors: [cs.borderTopColor, cs.borderRightColor, cs.borderBottomColor, cs.borderLeftColor],
        gapToNext: Math.round((next.getBoundingClientRect().top - box.getBoundingClientRect().bottom) * 10) / 10,
      };
    });
    expect(res, `${label} callout exists`).not.toBeNull();
    expect(res!.bg, `${label} callout bg`).toBe(tok.warnSoft);
    expect(res!.radius, `${label} callout radius`).toBe('12px');
    expect(res!.pad, `${label} callout pad`).toBe('8px 10px 8px 10px');
    expect(res!.widths, `${label} callout border widths`).toEqual(['1px', '1px', '1px', '1px']);
    expect(res!.colors, `${label} callout border colors`).toEqual([tok.warn, tok.warn, tok.warn, tok.warn]);
    expect(Math.abs(res!.gapToNext - 8), `${label} callout gap to next`).toBeLessThanOrEqual(1);
  };

  for (const theme of ['light', 'dark'] as const) {
    await openRoute(page, '/maps?map=arabia', '[data-testid="map-arabia-detail-stone"]', { viewport: { width: 1280, height: 900 }, theme });
    const tok = await readTokens(page);
    const desk = await page.evaluate(() => {
      const kpis = [...document.querySelectorAll<HTMLElement>('.map-arabia-kpi-grid > article')];
      const details = [...document.querySelectorAll<HTMLElement>('.map-arabia-detail-grid > article')];
      const all = [...kpis, ...details];
      const stone = document.querySelector<HTMLElement>('[data-testid="map-arabia-detail-stone"]')!;
      const site = document.querySelector<HTMLElement>('[data-testid="map-base-site-distances-card"]')!;
      const kvs = [...document.querySelectorAll<HTMLElement>('[data-testid="map-arabia-detail-elev"] .map-stat-kv-box, [data-testid="map-arabia-detail-wood"] .map-stat-kv-box')];
      const legendItems = [...document.querySelectorAll<HTMLElement>('[data-testid="map-arabia-detail-stone"] .map-ratio-legend-item')];
      const rowDiffs: number[] = [];
      for (const grid of [kpis, details]) {
        for (let i = 0; i < grid.length; i += 2) {
          if (grid[i] && grid[i + 1]) rowDiffs.push(Math.abs(grid[i]!.getBoundingClientRect().bottom - grid[i + 1]!.getBoundingClientRect().bottom));
        }
      }
      const gridGap = details[0]!.getBoundingClientRect().top - kpis[kpis.length - 1]!.getBoundingClientRect().bottom;
      return {
        count: all.length,
        cards: all.map((el) => {
          const cs = getComputedStyle(el);
          return { bg: cs.backgroundColor, r: cs.borderRadius, p: cs.padding, bc: cs.borderTopColor };
        }),
        rowDiffs,
        gridGap,
        stoneToSite: site.getBoundingClientRect().top - stone.getBoundingClientRect().bottom,
        kvs: kvs.map((el) => ({ bg: getComputedStyle(el).backgroundColor, r: getComputedStyle(el).borderRadius })),
        legend: legendItems.map((el) => ({ bg: getComputedStyle(el).backgroundColor, r: getComputedStyle(el).borderRadius, p: getComputedStyle(el).padding })),
      };
    });
    expect(desk.count, `1280 ${theme} 8 cards`).toBe(8);
    for (const c of desk.cards) expect(c, `1280 ${theme} card`).toEqual({ bg: tok.surface, r: '18px', p: '16px', bc: tok.border });
    for (const d of desk.rowDiffs) expect(d, `1280 ${theme} row align`).toBeLessThanOrEqual(1);
    expect(Math.abs(desk.gridGap - 12), `1280 ${theme} inter-grid gap`).toBeLessThanOrEqual(1);
    expect(Math.abs(desk.stoneToSite - 16), `1280 ${theme} stone-to-site gap`).toBeLessThanOrEqual(1);
    for (const kv of desk.kvs) expect(kv, `1280 ${theme} kv box`).toEqual({ bg: tok.surface2, r: '12px' });
    expect(desk.legend.length, `1280 ${theme} stone legend count`).toBe(3);
    for (const lg of desk.legend) expect(lg, `1280 ${theme} stone legend`).toEqual({ bg: tok.surface2, r: '12px', p: '8px 4px' });
    await assertCallout(`1280 ${theme}`);
    await expectNoHorizontalOverflow(page, `1280 ${theme} arabia`);

    for (const vp of [{ width: 390, height: 844 }, { width: 360, height: 800 }] as const) {
      await page.setViewportSize(vp);
      const det = page.getByTestId('map-arabia-openness-details');
      await expect(det).toBeVisible();
      const closed = await page.evaluate(() => {
        const d = document.querySelector<HTMLDetailsElement>('[data-testid="map-arabia-openness-details"]')!;
        const s = d.querySelector<HTMLElement>(':scope > summary')!;
        const lastKpi = document.querySelector<HTMLElement>('[data-testid="map-arabia-kpi-slope"]')!;
        const site = document.querySelector<HTMLElement>('[data-testid="map-base-site-distances-card"]')!;
        const dcs = getComputedStyle(d);
        return {
          bg: dcs.backgroundColor,
          r: dcs.borderRadius,
          summaryH: s.getBoundingClientRect().height,
          kpiToDet: d.getBoundingClientRect().top - lastKpi.getBoundingClientRect().bottom,
          detToSite: site.getBoundingClientRect().top - d.getBoundingClientRect().bottom,
        };
      });
      expect(closed.bg, `${vp.width} ${theme} closed bg`).toBe(tok.surface);
      expect(closed.r, `${vp.width} ${theme} closed radius`).toBe('18px');
      expect(closed.summaryH, `${vp.width} ${theme} summary height`).toBeGreaterThanOrEqual(44);
      await expect.poll(async () => page.evaluate(() => {
        const s = document.querySelector<HTMLElement>('[data-testid="map-arabia-openness-details"] > summary')!;
        const c = s.querySelector<HTMLElement>('.ds-disclosure-chevron')!;
        return Math.round(c.getBoundingClientRect().width) === 20 && Math.abs(c.getBoundingClientRect().right - s.getBoundingClientRect().right) <= 1;
      }), { message: `${vp.width} ${theme} chevron 20px right aligned` }).toBe(true);
      expect(Math.abs(closed.kpiToDet - 12), `${vp.width} ${theme} kpi-to-det gap`).toBeLessThanOrEqual(1);
      expect(Math.abs(closed.detToSite - 16), `${vp.width} ${theme} closed det-to-site gap`).toBeLessThanOrEqual(1);

      await det.locator(':scope > summary').click();
      await expect(det).toHaveAttribute('open', '');
      const opened = await page.evaluate(() => {
        const d = document.querySelector<HTMLDetailsElement>('[data-testid="map-arabia-openness-details"]')!;
        const s = d.querySelector<HTMLElement>(':scope > summary')!;
        const items = [...d.querySelectorAll<HTMLElement>('.map-arabia-detail-card')];
        const site = document.querySelector<HTMLElement>('[data-testid="map-base-site-distances-card"]')!;
        return {
          cols: getComputedStyle(d.querySelector('.map-arabia-detail-grid')!).gridTemplateColumns.split(' ').filter(Boolean).length,
          detToSite: site.getBoundingClientRect().top - d.getBoundingClientRect().bottom,
          firstOffset: items[0]!.getBoundingClientRect().top - s.getBoundingClientRect().bottom,
          lastOffset: d.getBoundingClientRect().bottom - 1 - items[items.length - 1]!.getBoundingClientRect().bottom,
          dividers: items.slice(1).map((el) => ({ bt: getComputedStyle(el).borderTopWidth, bc: getComputedStyle(el).borderTopColor, mt: getComputedStyle(el).marginTop, pt: getComputedStyle(el).paddingTop })),
          transparent: items.every((el) => {
            const cs = getComputedStyle(el);
            return cs.backgroundColor === 'rgba(0, 0, 0, 0)' && cs.borderRadius === '0px' && cs.boxShadow === 'none';
          }),
        };
      });
      expect(opened.cols, `${vp.width} ${theme} single column`).toBe(1);
      expect(opened.transparent, `${vp.width} ${theme} transparent inner items`).toBe(true);
      expect(Math.abs(opened.detToSite - 16), `${vp.width} ${theme} open det-to-site gap`).toBeLessThanOrEqual(1);
      expect(Math.abs(opened.firstOffset - 4), `${vp.width} ${theme} first item offset`).toBeLessThanOrEqual(1);
      expect(Math.abs(opened.lastOffset - 16), `${vp.width} ${theme} last item offset`).toBeLessThanOrEqual(1);
      expect(opened.dividers.length, `${vp.width} ${theme} 3 dividers`).toBe(3);
      for (const dv of opened.dividers) expect(dv, `${vp.width} ${theme} divider`).toEqual({ bt: '1px', bc: tok.line, mt: '16px', pt: '16px' });
      await assertCallout(`${vp.width} ${theme}`);
      await expectNoHorizontalOverflow(page, `${vp.width} ${theme} arabia open`);
      await det.locator(':scope > summary').click();
    }
  }

  for (const [w, expectDetails] of [[899, true], [900, false], [901, false]] as const) {
    await page.setViewportSize({ width: w, height: 900 });
    await expect(page.getByTestId('map-arabia-openness-details'), `width ${w}`).toHaveCount(expectDetails ? 1 : 0);
    await expect(page.getByTestId('map-arabia-openness-details-inline'), `width ${w} inline`).toHaveCount(expectDetails ? 0 : 1);
  }
}

export async function assertMapFocusStrategy(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const win = window as unknown as { __h1FocusCalls?: number };
    win.__h1FocusCalls = 0;
    const orig = HTMLElement.prototype.focus;
    HTMLElement.prototype.focus = function (this: HTMLElement, options?: FocusOptions) {
      if (this.tagName === 'H1' && this.classList.contains('map-detail-h1')) win.__h1FocusCalls = (win.__h1FocusCalls ?? 0) + 1;
      return orig.call(this, options);
    };
  });

  let coldSeq = 0;
  const openCold = async (route: string, ready: string) => {
    const base = new URL('./', page.url()).href;
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${base}?_c=${++coldSeq}#${route}`);
    await applyTheme(page, 'light');
    await expect(page.locator(ready).first()).toBeVisible({ timeout: 15_000 });
  };

  for (const [route, ready] of [
    ['/maps?map=arabia', '[data-testid="map-physical-workbench"]'],
    ['/maps?map=arabia&civ=Franks', '[data-testid="map-physical-workbench"]'],
    ['/maps?map=islands', '[data-testid="map-basic-detail"]'],
    ['/maps?map=not-a-map', '[data-testid="map-detail-error"]'],
  ] as const) {
    await openCold(route, ready);
    const cold = await page.evaluate(() => ({
      calls: (window as unknown as { __h1FocusCalls?: number }).__h1FocusCalls ?? -1,
      activeTag: document.activeElement?.tagName ?? '',
      h1Outline: getComputedStyle(document.querySelector('h1.map-detail-h1')!).outlineStyle,
    }));
    expect(cold, `cold ${route}`).toEqual({ calls: 0, activeTag: 'BODY', h1Outline: 'none' });
  }

  await openCold('/maps?map=arabia', '[data-testid="map-physical-workbench"]');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('[data-testid="map-physical-workbench"]').waitFor();
  expect(await page.evaluate(() => (window as unknown as { __h1FocusCalls?: number }).__h1FocusCalls ?? -1), 'reload no h1 focus').toBe(0);

  // Cold basic team-size -> directory -> Back preserves focus & ring
  await openCold('/maps?map=islands&size=4v4', '[data-testid="map-unmodeled-size-notice"]');
  expect(await page.evaluate(() => (window as unknown as { __h1FocusCalls?: number }).__h1FocusCalls ?? -1), 'cold islands 4v4 no focus').toBe(0);
  await page.getByTestId('map-unmodeled-size-notice').getByRole('link', { name: '查看有 4v4 资料的地图' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/maps\?forSize=4v4$/);
  await page.goBack();
  await expect(page.locator('h1.map-detail-h1')).toBeFocused();
  const backTok = await readTokens(page);
  expect(await page.evaluate(() => {
    const h1 = document.querySelector<HTMLElement>('h1.map-detail-h1')!;
    const cs = getComputedStyle(h1);
    return { fv: h1.matches(':focus-visible'), style: cs.outlineStyle, width: cs.outlineWidth, offset: cs.outlineOffset, color: cs.outlineColor };
  }), 'back to islands 4v4 ring').toEqual({ fv: true, style: 'solid', width: '2px', offset: '4px', color: backTok.focus });

  // In-app mouse click -> focused without visible ring
  await openCold('/maps', '[data-map-link="arena"]');
  await page.locator('[data-map-link="arena"]').click();
  await expect(page.locator('h1.map-detail-h1')).toBeFocused();
  const mouseStyle = await page.evaluate(() => {
    const h1 = document.querySelector<HTMLElement>('h1.map-detail-h1')!;
    return { fv: h1.matches(':focus-visible'), outline: getComputedStyle(h1).outlineStyle };
  });
  expect(mouseStyle, 'mouse click no ring').toEqual({ fv: false, outline: 'none' });

  // In-app keyboard Enter -> focused with --color-focus ring (light & dark) + 4 chapters
  for (const theme of ['light', 'dark'] as const) {
    await applyTheme(page, theme);
    await openRoute(page, '/maps', '[data-map-link="arabia"]', { viewport: { width: 1280, height: 900 }, theme });
    const link = page.locator('[data-map-link="arabia"]');
    await link.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('h1.map-detail-h1')).toBeFocused();
    const tok = await readTokens(page);
    const ring = await page.evaluate(() => {
      const h1 = document.querySelector<HTMLElement>('h1.map-detail-h1')!;
      const cs = getComputedStyle(h1);
      return { fv: h1.matches(':focus-visible'), style: cs.outlineStyle, width: cs.outlineWidth, offset: cs.outlineOffset, color: cs.outlineColor, radius: cs.borderRadius, shadow: cs.boxShadow };
    });
    expect(ring, `keyboard h1 ${theme}`).toEqual({ fv: true, style: 'solid', width: '2px', offset: '4px', color: tok.focus, radius: '2px', shadow: 'none' });
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: '地形与距离', exact: true }), `next Tab ${theme}`).toBeFocused();

    for (const [btn, targetSel, expectedOffset] of [
      ['地形与距离', '#map-wb-topology-head', '4px'],
      ['资源分布', '#map-wb-zones-head', '4px'],
      ['开局条件', '#map-opening-head', '4px'],
      ['数据口径', '#map-wb-provenance-details > summary', '2px'],
    ] as const) {
      await page.getByRole('button', { name: btn, exact: true }).focus();
      await page.keyboard.press('Enter');
      await expect.poll(() => page.evaluate((sel) => document.activeElement === document.querySelector(sel), targetSel), `${theme} chapter ${btn}`).toBe(true);
      const chRing = await page.evaluate((sel) => {
        const el = document.querySelector<HTMLElement>(sel)!;
        const cs = getComputedStyle(el);
        return { style: cs.outlineStyle, width: cs.outlineWidth, offset: cs.outlineOffset, color: cs.outlineColor };
      }, targetSel);
      expect(chRing, `${theme} chapter ring ${btn}`).toEqual({ style: 'solid', width: '2px', offset: expectedOffset, color: tok.focus });
    }
  }
}
