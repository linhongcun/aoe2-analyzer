import { expect, type Page } from '@playwright/test';
import type { MapsTableDetail } from './mapsTableValidation';
import { openAllDetails } from './relicDetails412';
import type { TableStyle } from './staticSweepValidation';

export {
  EXPECTED_STATIC_PAGE_COUNT,
  REQUIRED_STATIC_ROUTES,
  STATIC_TABLE_WIDTHS,
  assertCompleteRecord,
  assertStaticPageInventory,
  assertTableGoldenCoverage,
  createTableFixtureWriter,
  explicitTableKeyOwners,
  hashesInText,
  inspectTableGoldenCoverage,
  loadKnownSha256Set,
  staticPageFailures,
  staticSweepMode,
  staticSweepPlan,
  type FixtureGroup,
  type TableGoldenCoverageReport,
  type TableStyle,
} from './staticSweepValidation';

export interface StaticPageSample {
  readonly tables: TableStyle[];
  readonly tableDetails: MapsTableDetail[];
  readonly text: string;
  readonly mapId: string | null;
  readonly matchSize: string | null;
}

interface FormationsReadySnapshot {
  readonly pageVisible: boolean;
  readonly h1Text: string;
  readonly panelVisible: boolean;
  readonly bannerVisible: boolean;
  readonly loadingCount: number;
  readonly errorCount: number;
}

async function readFormationsReadySnapshot(page: Page): Promise<FormationsReadySnapshot> {
  return page.evaluate(() => {
    const isVis = (el: Element | null): boolean => {
      if (!el) return false;
      for (let cur: Element | null = el; cur; cur = cur.parentElement) {
        if (cur.hasAttribute('hidden')) return false;
        const cs = getComputedStyle(cur);
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse' || cs.opacity === '0') return false;
      }
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && el.getClientRects().length > 0;
    };
    const main = document.querySelector('main');
    if (!main) {
      return { pageVisible: false, h1Text: '', panelVisible: false, bannerVisible: false, loadingCount: 0, errorCount: 0 };
    }
    const pageRoot = main.querySelector('[data-testid="formations-page"]');
    const h1 = main.querySelector('h1');
    const panel = main.querySelector('[data-testid="formation-route-panel"]');
    const banner = main.querySelector('[data-testid="fm-default-example-banner"]');
    const loadingNodes = [...main.querySelectorAll('[data-testid="formations-loading"]')].filter((el) => isVis(el));
    const errorNodes = [...main.querySelectorAll('[data-testid="formations-error"], [data-testid="formations-invalid-civ"], [role="alert"]')].filter((el) =>
      isVis(el),
    );
    return {
      pageVisible: isVis(pageRoot),
      h1Text: isVis(h1) ? (h1?.textContent ?? '').replace(/\s+/g, ' ').trim() : '',
      panelVisible: isVis(panel),
      bannerVisible: isVis(banner),
      loadingCount: loadingNodes.length,
      errorCount: errorNodes.length,
    };
  });
}

/** 阵容推荐默认示例态就绪检查：加载中或报错态不得被当作零表，须实见「阵容推荐」、默认示例条与推荐面板（issue 2615）。 */
export async function prepareFormationsStaticPage(page: Page, opts: { readonly timeout?: number; readonly expandDetails?: boolean } = {}) {
  const width = page.viewportSize()?.width ?? 0;
  let last: FormationsReadySnapshot | null = null;
  const pollOpts = opts.timeout !== undefined ? { timeout: opts.timeout } : undefined;
  try {
    await expect
      .poll(async () => {
        last = await readFormationsReadySnapshot(page);
        if (last.loadingCount > 0) return 'loading';
        if (last.errorCount > 0) return 'error';
        if (last.pageVisible && last.h1Text.includes('阵容推荐') && last.panelVisible && last.bannerVisible) {
          return 'ready';
        }
        return 'not-ready';
      }, pollOpts)
      .toBe('ready');
  } catch {
    const snap = last ?? (await readFormationsReadySnapshot(page));
    if (snap.loadingCount > 0) {
      throw new Error(`@${width} #/formations：页面仍处于加载状态（loading=${snap.loadingCount}），不得将加载中当作零表`);
    }
    if (snap.errorCount > 0) {
      throw new Error(`@${width} #/formations：页面处于报错状态（error=${snap.errorCount}），不得将报错当作零表`);
    }
    throw new Error(
      `@${width} #/formations：未就绪，缺少「阵容推荐」、默认示例条或路线面板（pageVisible=${snap.pageVisible}，h1=「${snap.h1Text}」，panelVisible=${snap.panelVisible}，bannerVisible=${snap.bannerVisible}）`,
    );
  }
  if (opts.expandDetails !== false) {
    await openAllDetails(page);
  }
}

export async function coldStaticPage(page: Page, route: string, ready: (page: Page, route: string) => Promise<void>) {
  await page.goto('about:blank');
  await page.goto(`./#${route}`, { waitUntil: 'networkidle' });
  await expect(page.locator('main')).not.toBeEmpty();
  // #1914 窄屏裸 /maps 直接呈现目录 h1；带 ?map= 详情态隐藏目录 h1 并呈现 h3.map-detail-title。
  const heading = route === '/maps' ? page.locator('main h1, main h3.map-detail-title') : page.locator('main h1, main h2');
  await expect(heading.locator('visible=true').first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await ready(page, route);
}

export async function sampleStaticPage(page: Page, opts: { readonly includeText?: boolean } = {}): Promise<StaticPageSample> {
  const includeText = Boolean(opts.includeText);
  return page.locator('main').evaluate((main, wantText) => {
    const isVis = (el: Element | null): boolean => {
      if (!el) return false;
      for (let cur: Element | null = el; cur; cur = cur.parentElement) {
        if (cur.hasAttribute('hidden')) return false;
        const cs = getComputedStyle(cur);
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse' || cs.opacity === '0') return false;
      }
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && el.getClientRects().length > 0;
    };
    const details = [...main.querySelectorAll('table')].map((t) => {
      const bodyRows = [...t.querySelectorAll('tbody tr')];
      const bodyTr = bodyRows[0] ?? null;
      const bodyTd = bodyTr?.querySelector('td, th') ?? null;
      const tr = bodyTr ?? t.querySelector('tr');
      const td = tr?.querySelector('td, th') ?? null;
      const cs = getComputedStyle(t);
      const style = {
        cls: t.className,
        display: cs.display,
        overflowX: cs.overflowX,
        tr: tr ? getComputedStyle(tr).display : null,
        td: td ? getComputedStyle(td).display : null,
      };
      const visibleTbodyRowCount = bodyRows.filter((row) => isVis(row) && (row.textContent ?? '').trim().length > 0).length;
      const firstHeader = (t.querySelector('thead th, tr th')?.textContent ?? '').replace(/\s+/g, ' ').trim();
      return {
        style,
        testId: t.getAttribute('data-testid'),
        firstHeader,
        tbodyRowCount: bodyRows.length,
        visibleTbodyRowCount,
        bodyTrDisplay: bodyTr ? getComputedStyle(bodyTr).display : null,
        bodyTdDisplay: bodyTd ? getComputedStyle(bodyTd).display : null,
      };
    });
    const mapId = main.querySelector('#map-details')?.getAttribute('data-map-id') ?? null;
    const sizeEl = main.querySelector('[data-testid="map-wb-controls"] [role="group"][aria-label="对局规模"] button[aria-pressed="true"] .map-wb-size-main');
    const matchSize = sizeEl ? (sizeEl.textContent ?? '').trim() : null;
    return {
      tables: details.map((d) => d.style),
      tableDetails: details,
      text: wantText ? (main.textContent ?? '') : '',
      mapId,
      matchSize,
    };
  }, includeText);
}

export async function tableStyles(page: Page): Promise<TableStyle[]> {
  return (await sampleStaticPage(page)).tables;
}
