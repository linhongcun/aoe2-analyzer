import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, test, type Page } from './fixtures';

type Catalog = {
  key: string; route: string; root: string; grid: string; head: string; row: string;
  search: string; shortQuery: string; sort: string; scrolls: number[]; cells: string[]; statCells: string[];
};

const UNIT_CELLS = ['.unit-id', '.unit-mid', '.unit-stats [data-stat="hp"]', '.unit-stats [data-stat="atk"]', '.unit-stats [data-stat="ma"]', '.unit-stats [data-stat="pa"]', '.unit-stats [data-stat="rng"]', '.unit-row-action'];

const CATALOGS: Catalog[] = [
  {
    key: 'units', route: '/units', root: '#units', grid: '#ugrid', head: '.unit-head', row: '.unit-row',
    search: '#uq', shortQuery: '战船', sort: 'hp', scrolls: [3600], cells: UNIT_CELLS,
    statCells: ['.unit-stats [data-stat="hp"]', '.unit-stats [data-stat="atk"]', '.unit-stats [data-stat="ma"]', '.unit-stats [data-stat="pa"]', '.unit-stats [data-stat="rng"]'],
  },
  {
    key: 'buildings', route: '/buildings', root: '#buildings', grid: '#bgrid', head: '.b-head', row: '.b-row',
    search: '#bq', shortQuery: '马厩', sort: 'hp', scrolls: [1400],
    cells: ['.b-row-id', '.b-row-meta', '.b-row-cost', '.b-row-stats', '.b-row-roster', '.b-row-action'], statCells: [],
  },
  {
    key: 'techs', route: '/techs', root: '#techs', grid: '#tgrid', head: '.tech-head', row: '.tech-row',
    search: '#tq', shortQuery: '双刃斧', sort: 'time', scrolls: [3600, 11000],
    cells: ['.tech-id', '.tech-pair', '.tech-cost', '.tech-tail', '.tech-row-action'], statCells: [],
  },
];

async function setCatalogView(page: Page, cat: Catalog, view: 'grid' | 'compact'): Promise<void> {
  const results = page.locator(`${cat.root} [data-view]`).first();
  if ((await results.getAttribute('data-view')) === view) return;
  await page.locator(`${cat.root} .cat-view-toggle`).getByRole('button', { name: view === 'grid' ? '网格' : '紧凑', exact: true }).click();
  await expect(results).toHaveAttribute('data-view', view);
  await page.waitForTimeout(140);
}

async function openCompact(page: Page, openHash: (hash: string, opts?: object) => Promise<void>, cat: Catalog, viewport: { width: number; height: number }, suffix = ''): Promise<void> {
  await openHash(`${cat.route}${suffix}`, { ready: `${cat.grid} article`, viewport, waitFonts: true });
  await setCatalogView(page, cat, 'compact');
}

async function scrollY(page: Page, y: number): Promise<void> {
  await page.evaluate((value) => window.scrollTo(0, value), y);
  await page.waitForTimeout(140);
}

async function readHead(page: Page, cat: Catalog) {
  return page.evaluate(({ root, head, grid }) => {
    const h = document.querySelector<HTMLElement>(`${root} ${head}`);
    const col = document.querySelector<HTMLElement>(`${root} .ec-results-col`);
    const topbar = document.querySelector<HTMLElement>('header.topbar');
    const aside = document.querySelector<HTMLElement>(`${root} .ec-preview-aside`);
    const rect = (el: Element | null | undefined) => {
      const r = el?.getBoundingClientRect();
      return r ? { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height } : null;
    };
    const cs = h ? getComputedStyle(h) : null;
    return {
      headerH: topbar?.getBoundingClientRect().height ?? 0,
      head: rect(h), col: rect(col), aside: rect(aside),
      display: cs?.display ?? 'missing', position: cs?.position ?? 'missing', top: cs?.top ?? 'auto', zIndex: cs?.zIndex ?? 'auto',
      view: document.querySelector<HTMLElement>(grid)?.dataset.view ?? '',
      docScrollWidth: document.documentElement.scrollWidth,
      docClientWidth: document.documentElement.clientWidth,
    };
  }, { root: cat.root, head: cat.head, grid: cat.grid });
}

async function measureAlignment(page: Page, cat: Catalog, rowSelector: string) {
  const out = await page.locator(rowSelector).first().evaluate((row, cfg) => {
    const root = row.closest(cfg.root);
    const head = root?.querySelector<HTMLElement>(cfg.head);
    const grid = root?.querySelector<HTMLElement>(cfg.grid);
    if (!head || !grid) return { missing: true } as const;
    const box = (el: Element) => el.getBoundingClientRect();
    const textRight = (el: Element) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return range.getBoundingClientRect().right;
    };
    const headCells = [...head.children].map((el) => box(el));
    const rowEls = cfg.cells.map((sel) => row.querySelector(sel));
    const deltas: number[] = [];
    rowEls.forEach((el, index) => {
      const expected = headCells[index];
      if (!el || !expected) return;
      const actual = box(el);
      deltas.push(Math.abs(actual.left - expected.left), Math.abs(actual.right - expected.right));
    });
    const numericDeltas: number[] = [];
    cfg.statCells.forEach((sel, statIndex) => {
      const cell = row.querySelector(sel);
      const value = cell?.querySelector('dd') ?? cell;
      const headCell = head.children[statIndex + 2];
      if (value && headCell) numericDeltas.push(Math.abs(textRight(value) - textRight(headCell)));
    });
    return {
      missing: false as const,
      maxDelta: deltas.length ? Math.max(...deltas) : 0,
      maxNumericDelta: numericDeltas.length ? Math.max(...numericDeltas) : 0,
      gridScrollWidth: grid.scrollWidth,
      gridClientWidth: grid.clientWidth,
      headWidth: head.getBoundingClientRect().width,
      rowWidth: row.getBoundingClientRect().width,
    };
  }, { root: cat.root, head: cat.head, grid: cat.grid, cells: cat.cells, statCells: cat.statCells });
  expect(out.missing, `${cat.key} 对齐测量缺少表头`).toBe(false);
  if (out.missing) throw new Error('missing alignment subject');
  return out;
}

async function expectAlignment(page: Page, cat: Catalog, label: string): Promise<void> {
  for (const state of [`${cat.grid} ${cat.row}:not(.is-selected):not(.is-return-target)`, `${cat.grid} ${cat.row}.is-selected`]) {
    if ((await page.locator(state).count()) === 0) continue;
    const out = await measureAlignment(page, cat, state);
    expect(out.maxDelta, `${label} ${cat.key} 列边界`).toBeLessThanOrEqual(1);
    expect(out.maxNumericDelta, `${label} ${cat.key} 数字右缘`).toBeLessThanOrEqual(1);
    expect(out.gridScrollWidth, `${label} ${cat.key} 零横向溢出`).toBe(out.gridClientWidth);
    expect(Math.abs(out.headWidth - out.rowWidth), `${label} ${cat.key} 表头行同宽`).toBeLessThanOrEqual(0.5);
  }
}

async function expectHitInside(page: Page, selector: string, label: string): Promise<void> {
  const result = await page.locator(selector).first().evaluate((el) => {
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + Math.min(r.height / 2, 80);
    const hit = document.elementFromPoint(x, y);
    return { inside: Boolean(hit && (hit === el || el.contains(hit))), hit: hit ? `${hit.tagName}.${String(hit.className)}` : 'none', x, y };
  });
  expect(result, label).toMatchObject({ inside: true });
}

async function closePreviewIfOpen(page: Page): Promise<void> {
  const close = page.locator('.ec-preview-close');
  if ((await close.count()) > 0) {
    await close.first().click();
    await expect(page.locator('.ec-preview-aside')).toHaveCount(0);
    await page.waitForTimeout(140);
  }
}

test.describe('桌面宽容器紧凑目录吸顶表头', () => {
  test('三目录吸顶几何、精确列轨、右栏齐平、开关右栏与缩放对齐', async ({ page, openHash }) => {
    for (const cat of CATALOGS) {
      await openCompact(page, openHash, cat, { width: 1280, height: 900 });
      for (const y of cat.scrolls) {
        await scrollY(page, y);
        const state = await readHead(page, cat);
        expect(state.head?.top, `${cat.key} ${y} 表头顶沿`).toBeCloseTo(state.headerH, 0);
        expect(state.head?.bottom, `${cat.key} ${y} 表头 40px`).toBeCloseTo(state.headerH + 40, 0);
        expect(state.position).toBe('sticky');
        expect(state.zIndex).toBe('8');
        expect(state.aside?.top, `${cat.key} ${y} 右栏同顶沿`).toBeCloseTo(state.headerH, 0);
        expect(Math.abs((state.aside?.top ?? 0) - (state.head?.top ?? 1)), `${cat.key} ${y} 表头右栏齐平`).toBeLessThanOrEqual(0.5);
        expect(state.docScrollWidth).toBe(state.docClientWidth);
        await expectAlignment(page, cat, `${y}`);
      }

      await closePreviewIfOpen(page);
      const wide = await readHead(page, cat);
      expect(wide.col?.width, `${cat.key} 关右栏结果列宽`).toBeCloseTo(1200, 0);
      expect(wide.head?.top).toBeCloseTo(wide.headerH, 0);
      await expectAlignment(page, cat, '关右栏');

      for (const zoom of ['1.25', '1.5']) {
        await page.evaluate((value) => {
          document.documentElement.style.zoom = value;
        }, zoom);
        await page.waitForTimeout(160);
        await expectAlignment(page, cat, `缩放 ${zoom}`);
      }
      await page.evaluate(() => {
        document.documentElement.style.zoom = '';
      });
      await expectNoHorizontalOverflow(page, `${cat.key} 宽容器`);
    }
  });

  test('1024 开关联动、841/801 临界、短顶栏与窄容器零表头', async ({ page, openHash }) => {
    await openCompact(page, openHash, CATALOGS[0]!, { width: 1024, height: 768 });
    await scrollY(page, 3600);
    let state = await readHead(page, CATALOGS[0]!);
    expect(state.col?.width).toBeCloseTo(594, 0);
    expect(state.display).toBe('none');
    expect(state.aside?.top).toBeCloseTo(64, 0);
    await closePreviewIfOpen(page);
    state = await readHead(page, CATALOGS[0]!);
    expect(state.col?.width).toBeCloseTo(944, 0);
    expect(state.head?.top).toBeCloseTo(64, 0);
    await expectAlignment(page, CATALOGS[0]!, '1024 关右栏');

    for (const item of [
      { cat: CATALOGS[0]!, wide: 841, narrow: 840, width: 761 }, { cat: CATALOGS[1]!, wide: 801, narrow: 800, width: 721 }, { cat: CATALOGS[2]!, wide: 801, narrow: 800, width: 721 },
    ] as const) {
      await openCompact(page, openHash, item.cat, { width: item.wide, height: 900 });
      await scrollY(page, item.cat.scrolls[0]!);
      state = await readHead(page, item.cat);
      expect(state.headerH, `${item.cat.key} 短顶栏`).toBe(60);
      expect(state.col?.width).toBeCloseTo(item.width, 0);
      expect(state.head?.top).toBeCloseTo(60, 0);
      expect(state.position).toBe('sticky');
      await expectAlignment(page, item.cat, `${item.wide}`);

      await page.setViewportSize({ width: item.narrow, height: 900 });
      await page.waitForTimeout(160);
      state = await readHead(page, item.cat);
      expect(state.col?.width).toBeCloseTo(item.width - 1, 0);
      expect(state.display, `${item.cat.key} ${item.narrow} 无表头`).toBe('none');
      await expectNoHorizontalOverflow(page, `${item.cat.key} ${item.narrow}`);
    }

    for (const viewport of [{ width: 768, height: 1024 }, { width: 390, height: 844 }, { width: 360, height: 800 }] as const) {
      for (const cat of CATALOGS) {
        await openCompact(page, openHash, cat, viewport);
        state = await readHead(page, cat);
        expect(state.display, `${cat.key} ${viewport.width} 无表头`).toBe('none');
        await expectNoHorizontalOverflow(page, `${cat.key} ${viewport.width}`);
      }
    }
  });

  test('1280×300 短视口表头随列表底边自然释放且不盖页脚', async ({ page, openHash }) => {
    for (const cat of CATALOGS) {
      await openCompact(page, openHash, cat, { width: 1280, height: 300 });
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForTimeout(160);
      const state = await page.evaluate(({ root, head }) => {
        const h = document.querySelector<HTMLElement>(`${root} ${head}`);
        const footer = document.querySelector<HTMLElement>('footer');
        const hr = h?.getBoundingClientRect();
        const fr = footer?.getBoundingClientRect();
        const x = innerWidth / 2;
        const y = fr ? Math.min(innerHeight - 2, fr.top + Math.min(20, fr.height / 2)) : innerHeight - 2;
        const hit = document.elementFromPoint(x, y);
        return {
          headBottom: hr?.bottom ?? -1,
          footerTop: fr?.top ?? -1,
          hitInHead: Boolean(hit && h?.contains(hit)),
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        };
      }, { root: cat.root, head: cat.head });
      expect(state.headBottom, `${cat.key} 表头离开页脚`).toBeLessThanOrEqual(state.footerTop + 0.5);
      expect(state.hitInHead, `${cat.key} 页脚实点不被表头覆盖`).toBe(false);
      expect(state.scrollWidth).toBe(state.clientWidth);
    }
  });

  test('三视口右栏顶沿等于实测顶栏且文明目录筛选卡吸顶零回归', async ({ page, openHash }) => {
    for (const viewport of [{ width: 1280, height: 900 }, { width: 1440, height: 900 }, { width: 1440, height: 1050 }] as const) {
      await openCompact(page, openHash, CATALOGS[0]!, viewport);
      await scrollY(page, 3600);
      const state = await readHead(page, CATALOGS[0]!);
      expect(state.headerH).toBe(64);
      expect(state.aside?.top).toBeCloseTo(64, 0);
      expect(state.head?.top).toBeCloseTo(64, 0);
      const asideCss = await page.locator('.ec-preview-aside').evaluate((el) => getComputedStyle(el).maxHeight);
      expect(asideCss).toBe(`${viewport.height - 64 - 14}px`);
    }

    for (const viewport of [{ width: 1440, height: 900 }, { width: 1440, height: 1050 }] as const) {
      await openCompact(page, openHash, CATALOGS[0]!, viewport);
      await closePreviewIfOpen(page);
      await scrollY(page, 3600);
      const closed = await readHead(page, CATALOGS[0]!);
      expect(closed.col?.width, `${viewport.width}×${viewport.height} 关右栏宽表`).toBeCloseTo(1200, 0);
      expect(closed.head?.top).toBeCloseTo(64, 0);
      await expectAlignment(page, CATALOGS[0]!, `${viewport.width}×${viewport.height} 关右栏`);
    }

    await openHash('/civs', { ready: '#grid .card', viewport: { width: 1280, height: 900 }, waitFonts: true });
    await scrollY(page, 900);
    const civState = await page.evaluate(() => {
      const slot = document.querySelector<HTMLElement>('#list .cat-toolbar-slot');
      const card = document.querySelector<HTMLElement>('#list .cat-filter-card');
      const rect = card?.getBoundingClientRect();
      return { sticky: slot?.classList.contains('is-sticky-toolbar'), position: card ? getComputedStyle(card).position : '', top: rect?.top ?? -1 };
    });
    expect(civState).toMatchObject({ sticky: true, position: 'sticky' });
    expect(civState.top).toBeCloseTo(68, 0);
  });

  test('浅深双主题滚行藏于表头下，浮层与右栏文明面板实点命中在上', async ({ page, openHash }) => {
    for (const theme of ['light', 'dark'] as const) {
      await openHash('/units', { ready: '#ugrid article', viewport: { width: 1280, height: 900 }, theme, waitFonts: true });
      await applyTheme(page, theme);
      await scrollY(page, 3600);
      const cover = await page.evaluate(() => {
        const head = document.querySelector<HTMLElement>('.unit-head')!;
        const rows = [...document.querySelectorAll<HTMLElement>('#ugrid .unit-row')];
        for (let step = 0; step < 12; step++) {
          const hr = head.getBoundingClientRect();
          const row = rows.find((el) => {
            const r = el.getBoundingClientRect();
            return r.top < hr.bottom - 2 && r.bottom > hr.top + 2;
          });
          if (row) {
            const rr = row.getBoundingClientRect();
            const y = Math.max(hr.top + 2, rr.top + 2);
            const hit = document.elementFromPoint(rr.left + 32, y);
            return { found: true, coveredByHead: Boolean(hit && head.contains(hit)), bg: getComputedStyle(head).backgroundColor };
          }
          window.scrollBy(0, 1);
        }
        return { found: false, coveredByHead: false, bg: '' };
      });
      expect(cover.found, `${theme} 找到滚过表头下的行`).toBe(true);
      expect(cover.coveredByHead, `${theme} 行内容不透出表头`).toBe(true);
      expect(cover.bg.startsWith('rgb('), `${theme} 表头实底`).toBe(true);

      await page.getByRole('button', { name: '百科', exact: true }).click();
      await expect(page.locator('#wiki-menu')).toBeVisible();
      await expectHitInside(page, '#wiki-menu', '百科下拉实点');
      expect(await page.locator('#wiki-menu').evaluate((el) => getComputedStyle(el).zIndex)).toBe('35');
      await page.keyboard.press('Escape');

      await page.getByRole('button', { name: '工具', exact: true }).click();
      await expect(page.locator('#tools-menu')).toBeVisible();
      await expectHitInside(page, '#tools-menu', '工具下拉实点');
      expect(await page.locator('#tools-menu').evaluate((el) => getComputedStyle(el).zIndex)).toBe('25');
      await page.keyboard.press('Escape');

      await page.locator('header.topbar .searchbtn').click();
      await expect(page.locator('.cmdk[role="dialog"]')).toBeVisible();
      await expectHitInside(page, '.cmdk[role="dialog"]', '全局搜索实点');
      expect(await page.locator('.cmdk-mask').evaluate((el) => getComputedStyle(el).zIndex)).toBe('50');
      await page.keyboard.press('Escape');

      if (theme === 'light') {
        const trigger = page.locator('#unit-preview-civ');
        await trigger.scrollIntoViewIfNeeded();
        await trigger.click();
        const panel = page.locator('.cp-panel');
        await expect(panel).toBeVisible();
        const panelState = await panel.evaluate((el) => {
          const r = el.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(80, r.height / 2));
          return {
            portal: el.parentElement === document.body,
            position: getComputedStyle(el).position,
            zIndex: getComputedStyle(el).zIndex,
            width: r.width,
            height: r.height,
            insideViewport: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
            hitInside: Boolean(hit && el.contains(hit)),
          };
        });
        expect(panelState).toMatchObject({ portal: true, position: 'fixed', zIndex: '61', insideViewport: true, hitInside: true });
        expect(panelState.width).toBeLessThanOrEqual(420);
        expect(panelState.height).toBeLessThanOrEqual(440);
        await page.keyboard.press('Escape');
        await expect(trigger).toBeFocused();
      }
    }
  });

  test('复制降级浮层保持 30 层且可点，三关键视口整页 Axe 零违规', async ({ page, openHash }) => {
    for (const viewport of [{ width: 1280, height: 900 }, { width: 1440, height: 900 }, { width: 1024, height: 768 }] as const) {
      await openHash('/units', { ready: '#ugrid article', viewport, waitFonts: true });
      await scrollY(page, 1200);
      await expectAxeClean(page, { tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], label: `单位目录 ${viewport.width} 整页 Axe` });
      if (viewport.width === 1280) {
        await page.evaluate(() => {
          Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('denied')) } });
        });
        await page.locator('.ec-copy-filter .detail-copy-button').click();
        const fallback = page.locator('.ec-copy-filter .detail-copy-fallback');
        await expect(fallback).toBeVisible();
        expect(await fallback.evaluate((el) => getComputedStyle(el).zIndex)).toBe('30');
        await expectHitInside(page, '.ec-copy-filter .detail-copy-fallback', '复制降级浮层实点');
      }
    }
  });

  test('键盘 Shift+Tab 完整露出整行，战船双回程保紧凑视图刚看过且无遮挡', async ({ page, openHash }) => {
    await openCompact(page, openHash, CATALOGS[0]!, { width: 1280, height: 900 });
    await page.evaluate(() => window.scrollTo(0, 3600));
    await page.waitForTimeout(120);
    const pair = await page.evaluate(() => {
      const head = document.querySelector<HTMLElement>('.unit-head')!;
      const rows = [...document.querySelectorAll<HTMLElement>('#ugrid .unit-row')];
      let index = -1;
      for (let step = 0; step < 12; step += 1) {
        index = rows.findIndex((el) => {
          const r = el.getBoundingClientRect();
          const hr = head.getBoundingClientRect();
          return r.top < hr.bottom && r.bottom > hr.top + 12;
        });
        if (index >= 0) break;
        window.scrollBy(0, 1);
      }
      const row = rows[index];
      const nextLink = rows[index + 1]?.querySelector<HTMLElement>('.unit-name-link');
      if (!row || !nextLink) return null;
      nextLink.focus({ preventScroll: true });
      return { id: row.dataset.unitId, scrollY: window.scrollY };
    });
    expect(pair?.id).toBeTruthy();
    expect(pair?.scrollY, '键盘遮挡样本位于中段').toBeGreaterThanOrEqual(3600);
    const row = page.locator(`#ugrid [data-unit-id="${pair!.id}"]`);
    await page.keyboard.press('Shift+Tab');
    await expect(row.locator('.unit-preview-btn')).toBeFocused();
    await page.waitForTimeout(180);
    let visibility = await row.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const hr = document.querySelector<HTMLElement>('.unit-head')!.getBoundingClientRect();
      const active = document.activeElement as HTMLElement | null;
      const ar = active?.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, headBottom: hr.bottom, activeTop: ar?.top ?? -1, activeBottom: ar?.bottom ?? -1, viewport: innerHeight };
    });
    expect(visibility.top, '速览按钮所在整行在表头下').toBeGreaterThanOrEqual(visibility.headBottom + 4);
    expect(visibility.bottom).toBeLessThanOrEqual(visibility.viewport + 0.5);

    await page.keyboard.press('Shift+Tab');
    await expect(row.locator('.unit-name-link')).toBeFocused();
    await page.waitForTimeout(120);
    visibility = await row.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const hr = document.querySelector<HTMLElement>('.unit-head')!.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, headBottom: hr.bottom, viewport: innerHeight };
    });
    expect(visibility.top, '名称链接所在整行在表头下').toBeGreaterThanOrEqual(visibility.headBottom + 4);
    expect(visibility.bottom).toBeLessThanOrEqual(visibility.viewport + 0.5);

    const warshipRow = page.locator('#ugrid [data-unit-id="21"]');
    await warshipRow.locator('.unit-preview-btn').click();
    await expect(warshipRow).toHaveClass(/is-selected/);
    const warship = warshipRow.locator('.unit-name-link');
    await warship.click();
    await expect(page).toHaveURL(/#\/unit\/21$/);
    await page.locator('nav.crumbs a', { hasText: '单位' }).click();
    const returned = page.locator('#ugrid [data-unit-id="21"]');
    await expect(page.locator('#ugrid')).toHaveAttribute('data-view', 'compact');
    await expect(returned).toHaveClass(/is-selected/);
    await expect(returned).toHaveClass(/is-return-target/);
    await expect(returned.locator('.ec-item-status')).toHaveText('刚看过');
    await expect(returned.locator('.unit-name-link')).toBeFocused();
    const returnedBox = await returned.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, headBottom: document.querySelector<HTMLElement>('.unit-head')!.getBoundingClientRect().bottom };
    });
    expect(returnedBox.top).toBeGreaterThanOrEqual(returnedBox.headBottom - 0.5);
    const returnedAlignment = await measureAlignment(page, CATALOGS[0]!, '#ugrid [data-unit-id="21"]');
    expect(returnedAlignment.maxDelta, '返回态列边界').toBeLessThanOrEqual(1);
    expect(returnedAlignment.maxNumericDelta, '返回态数字右缘').toBeLessThanOrEqual(1);

    await openCompact(page, openHash, CATALOGS[0]!, { width: 1280, height: 900 });
    await page.locator('#ugrid [data-unit-id="21"] .unit-name-link').click();
    await expect(page).toHaveURL(/#\/unit\/21$/);
    await page.goBack();
    await expect(page.locator('#ugrid')).toHaveAttribute('data-view', 'compact');
    await expect(page.locator('#ugrid [data-unit-id="21"]')).toHaveClass(/is-return-target/);
    await expect(page.locator('#ugrid [data-unit-id="21"] .unit-name-link')).toBeFocused();
  });

  test('排序、筛选空态、短列表与网格切换无吸顶残留', async ({ page, openHash }) => {
    for (const cat of CATALOGS) {
      await openCompact(page, openHash, cat, { width: 1280, height: 900 }, `?sort=${cat.sort}`);
      await expect(page.locator(`${cat.root} ${cat.head}`)).toHaveCount(1);
      await scrollY(page, cat.scrolls[0]!);
      await expectAlignment(page, cat, `${cat.key} 排序态`);

      await page.locator(cat.search).fill('zzzz-no-result');
      await expect(page.locator(`${cat.grid} ${cat.row}`)).toHaveCount(0);
      await scrollY(page, 700);
      const empty = await page.evaluate(({ root, head }) => {
        const h = document.querySelector<HTMLElement>(`${root} ${head}`);
        const state = document.querySelector<HTMLElement>(`${root} .ec-state-box`);
        const hr = h?.getBoundingClientRect();
        const sr = state?.getBoundingClientRect();
        const hit = sr ? document.elementFromPoint(sr.left + sr.width / 2, sr.top + Math.min(30, sr.height / 2)) : null;
        return { headVisible: Boolean(hr && hr.bottom > 64 && hr.top < innerHeight), hitInHead: Boolean(hit && h?.contains(hit)) };
      }, { root: cat.root, head: cat.head });
      expect(empty.headVisible, `${cat.key} 空态无表头残留`).toBe(false);
      expect(empty.hitInHead).toBe(false);

      await page.locator(cat.search).fill(cat.shortQuery);
      await expect(page.locator(`${cat.grid} ${cat.row}`).first()).toBeVisible();
      await scrollY(page, 500);
      expect(await page.locator(`${cat.root} ${cat.head}`).count()).toBe(1);
      await expectNoHorizontalOverflow(page, `${cat.key} 短列表`);

      await setCatalogView(page, cat, 'grid');
      await expect(page.locator(`${cat.root} ${cat.head}`)).toHaveCount(0);
      await scrollY(page, 500);
      await expect(page.locator(`${cat.root} ${cat.head}`)).toHaveCount(0);
      await setCatalogView(page, cat, 'compact');
      await expect(page.locator(`${cat.root} ${cat.head}`)).toHaveCount(1);
    }
  });
});
