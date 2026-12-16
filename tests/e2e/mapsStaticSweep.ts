import { expect, test, type Page, type Request, type Response } from '@playwright/test';
import { formatMapsDiag, formatRequestObservation, type MapsManifestRequestObservation } from './mapsTableValidation';
import { openAllDetails } from './relicDetails412';

export const DEFAULT_MAPS_DESKTOP_ID = 'arabia';
export const DEFAULT_MAPS_DESKTOP_SIZE = '1v1';
export const MAPS_MANIFEST_URL_RE = /(?:\/assets\/[a-z0-9-]+-[^/]+\.json|\/map-replay-manifests\/[a-z0-9-]+\.json)(?:\?|$)/i;
const ISO_DATE_RE = /\b\d{4}-\d{2}-\d{2}\b/;

export interface MapsDesktopReadyOptions {
  readonly timeout?: number;
  readonly trackRequests?: boolean;
  readonly expandDetails?: boolean;
  readonly expectedMapId?: string;
  readonly expectedSize?: string;
}

export interface MapsMobileReadyOptions {
  readonly timeout?: number;
  readonly expandDetails?: boolean;
}

interface DesktopSnapshot {
  readonly detailVisible: boolean;
  readonly mapId: string | null;
  readonly workbenchMounted: boolean;
  readonly workbenchVisible: boolean;
  readonly activeSize: string | null;
  readonly layer1Mounted: boolean;
  readonly layer1Open: boolean;
  readonly layer2Mounted: boolean;
  readonly layer2Open: boolean;
  readonly layer2Summary: string;
  readonly loadingVisible: boolean;
  readonly loadingText: string;
  readonly errorVisible: boolean;
  readonly errorText: string;
  readonly emptyVisible: boolean;
  readonly emptyText: string;
  readonly tableAttached: boolean;
  readonly tableVisible: boolean;
  readonly tableWrapAriaLabel: string;
  readonly tbodyRowCount: number;
  readonly visibleTbodyRowCount: number;
  readonly firstRowVisible: boolean;
  readonly firstRowMatchId: string;
  readonly firstCellVisible: boolean;
  readonly firstCellText: string;
  readonly matchIdReadable: boolean;
  readonly dateReadable: boolean;
}

interface MobileSnapshot {
  readonly hash: string;
  readonly mainTextLen: number;
  readonly searchVisible: boolean;
  readonly filterVisible: boolean;
  readonly toolbarTypeSelects: number;
  readonly catalogVisible: boolean;
  readonly totalButtons: number;
  readonly visibleButtons: number;
  readonly detailVisible: boolean;
  readonly workbenchCount: number;
}

function pollOptions(timeout?: number): { timeout: number } | undefined {
  if (timeout !== undefined) return { timeout };
  try {
    const existing = test.info().config.expect?.timeout;
    return existing !== undefined ? { timeout: existing } : undefined;
  } catch {
    return undefined;
  }
}

function mapsDiagError(width: number, mapId: string | null, matchSize: string | null, stage: string, detail: string, observation: string): Error {
  return new Error(formatMapsDiag({ width, route: '/maps', mapId, matchSize, stage, detail, observation }));
}

async function readMobileSnapshot(page: Page): Promise<MobileSnapshot> {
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
    const labels = [...(main?.querySelectorAll('label') ?? [])];
    const searchControl = labels.find((l) => (l.textContent ?? '').includes('搜索地图'))?.querySelector('input') ?? null;
    const filterControl = main?.querySelector('.map-catalog-toolbar button[aria-controls="map-filter-drawer"]') ?? null;
    const catalog = main?.querySelector('nav[aria-label="选择地图"]') ?? null;
    const buttons = [...(catalog?.querySelectorAll('button') ?? [])];
    const visibleButtons = buttons.filter((b) => isVis(b) && (b.textContent ?? '').trim().length > 0).length;
    return {
      hash: window.location.hash,
      mainTextLen: (main?.textContent ?? '').trim().length,
      searchVisible: isVis(searchControl),
      filterVisible: isVis(filterControl),
      toolbarTypeSelects: main?.querySelectorAll('.map-catalog-toolbar .map-type-field select').length ?? 0,
      catalogVisible: isVis(catalog),
      totalButtons: buttons.length,
      visibleButtons,
      detailVisible: isVis(main?.querySelector('.map-detail-pane') ?? null) || isVis(main?.querySelector('#map-details') ?? null),
      workbenchCount: main?.querySelectorAll('[data-testid="map-physical-workbench"]').length ?? 0,
    };
  });
}

function formatMobileSnapshot(s: MobileSnapshot): string {
  return `hash="${s.hash}" mainTextLen=${s.mainTextLen} 搜索地图=${s.searchVisible} 筛选按钮=${s.filterVisible} 工具栏类型下拉数=${s.toolbarTypeSelects} 选择地图=${s.catalogVisible} 可见地图按钮=${s.visibleButtons}/${s.totalButtons} 详情可见=${s.detailVisible} 工作台数=${s.workbenchCount}`;
}

export async function verifyMapsMobileCatalogReady(page: Page, opts: MapsMobileReadyOptions = {}): Promise<void> {
  const width = page.viewportSize()?.width ?? 360;
  let lastSnap: MobileSnapshot | null = null;
  let terminalError: Error | null = null;
  try {
    await expect
      .poll(async () => {
        const snap = await readMobileSnapshot(page);
        lastSnap = snap;
        if (snap.hash.includes('?')) {
          terminalError = mapsDiagError(
            width,
            'directory',
            'none',
            'mobile-bare-route-check',
            '手机裸路由被补入查询参数，不得自动跳转详情',
            formatMobileSnapshot(snap),
          );
          return 'terminal';
        }
        if (snap.detailVisible || snap.workbenchCount > 0) {
          terminalError = mapsDiagError(
            width,
            'directory',
            'none',
            'mobile-detail-hidden-check',
            '手机裸路由详情或工作台意外可见/挂载',
            formatMobileSnapshot(snap),
          );
          return 'terminal';
        }
        return snap.mainTextLen > 0 && snap.searchVisible && snap.filterVisible && snap.toolbarTypeSelects === 0 && snap.catalogVisible && snap.visibleButtons > 0 ? 'ready' : 'waiting';
      }, pollOptions(opts.timeout))
      .not.toBe('waiting');
  } catch {
    throw mapsDiagError(
      width,
      'directory',
      'none',
      'mobile-catalog-ready',
      '手机目录未就绪（空白、仅标题或空目录）',
      lastSnap ? formatMobileSnapshot(lastSnap) : '无快照',
    );
  }
  if (terminalError) throw terminalError;

  if (opts.expandDetails !== false) {
    await openAllDetails(page);
    const after = await readMobileSnapshot(page);
    if (after.hash.includes('?') || after.detailVisible || after.workbenchCount > 0 || after.visibleButtons === 0) {
      throw mapsDiagError(width, 'directory', 'none', 'mobile-post-expand-check', '展开后手机目录状态异常', formatMobileSnapshot(after));
    }
  }
}

async function readDesktopSnapshot(page: Page): Promise<DesktopSnapshot> {
  return page.evaluate((dateSource) => {
    const dateRe = new RegExp(dateSource);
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
    const visibleText = (root: Element | null): string => {
      if (!root || !isVis(root)) return '';
      const chunks: string[] = [];
      const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = tw.nextNode() as Text | null; n; n = tw.nextNode() as Text | null) {
        if (n.data.trim() && n.parentElement && isVis(n.parentElement)) chunks.push(n.data);
      }
      return chunks.join(' ').replace(/\s+/g, ' ').trim();
    };
    const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const main = document.querySelector('main');
    const detail = main?.querySelector('#map-details') ?? null;
    const workbench = detail?.querySelector('[data-testid="map-physical-workbench"]') ?? null;
    const activeSizeEl =
      workbench?.querySelector('[data-testid="map-wb-controls"] [role="group"][aria-label="对局规模"] button[aria-pressed="true"] .map-wb-size-main') ?? null;
    const layer1 = workbench?.querySelector<HTMLDetailsElement>('#map-wb-provenance-details') ?? null;
    const layer2 = layer1?.querySelector<HTMLDetailsElement>('[data-testid="map-replay-manifest-details"]') ?? null;
    const layer2Summary = (layer2?.querySelector(':scope > summary')?.textContent ?? '').replace(/\s+/g, ' ').trim();
    const loadingEl = layer2?.querySelector('[data-testid="map-manifest-loading"]') ?? null;
    const errorEl = layer2?.querySelector('[data-testid="map-manifest-error"]') ?? null;
    const emptyEl = layer2?.querySelector('[data-testid="map-manifest-empty"]') ?? null;
    const table = layer2?.querySelector('table[data-testid="map-manifest-table"]') ?? null;
    const tableWrapAriaLabel = (table?.closest('.map-wb-table-wrap')?.getAttribute('aria-label') ?? '').trim();
    const tbodyRows = [...(table?.querySelectorAll('tbody tr') ?? [])];
    const visibleTbodyRowCount = tbodyRows.filter((row) => isVis(row) && visibleText(row).length > 0).length;
    const firstRow = tbodyRows[0] ?? null;
    const firstRowVisible = isVis(firstRow);
    const firstRowMatchId = (firstRow?.getAttribute('data-manifest-match-id') ?? '').trim();
    const firstCell = firstRow?.querySelector('td') ?? null;
    const firstCellVisible = isVis(firstCell);
    const firstCellText = visibleText(firstCell);
    const matchIdReadable = firstRowMatchId.length > 0 && firstCellVisible && new RegExp(`(?:^|\\D)${esc(firstRowMatchId)}(?:\\D|$)`).test(firstCellText);
    const dateEl = firstCell?.querySelector('.map-manifest-date') ?? null;
    const dateReadable = dateEl ? isVis(dateEl) && dateRe.test(visibleText(dateEl)) : dateRe.test(firstCellText);
    return {
      detailVisible: isVis(detail),
      mapId: detail?.getAttribute('data-map-id') ?? null,
      workbenchMounted: Boolean(workbench),
      workbenchVisible: isVis(workbench),
      activeSize: activeSizeEl ? (activeSizeEl.textContent ?? '').trim() : null,
      layer1Mounted: Boolean(layer1 && layer1.querySelector(':scope > summary')),
      layer1Open: Boolean(layer1?.open),
      layer2Mounted: Boolean(layer2 && layer2.querySelector(':scope > summary')),
      layer2Open: Boolean(layer2?.open),
      layer2Summary,
      loadingVisible: isVis(loadingEl),
      loadingText: (loadingEl?.textContent ?? '').replace(/\s+/g, ' ').trim(),
      errorVisible: isVis(errorEl),
      errorText: (errorEl?.textContent ?? '').replace(/\s+/g, ' ').trim(),
      emptyVisible: isVis(emptyEl),
      emptyText: (emptyEl?.textContent ?? '').replace(/\s+/g, ' ').trim(),
      tableAttached: Boolean(table),
      tableVisible: isVis(table),
      tableWrapAriaLabel,
      tbodyRowCount: tbodyRows.length,
      visibleTbodyRowCount,
      firstRowVisible,
      firstRowMatchId,
      firstCellVisible,
      firstCellText,
      matchIdReadable,
      dateReadable,
    };
  }, ISO_DATE_RE.source);
}

function formatDesktopSnapshot(s: DesktopSnapshot, reqObs: MapsManifestRequestObservation): string {
  return [
    formatRequestObservation(reqObs),
    `工作台=${s.workbenchMounted}/${s.workbenchVisible}`,
    `一级详情=${s.layer1Mounted}/open:${s.layer1Open}`,
    `二级清单=${s.layer2Mounted}/open:${s.layer2Open}`,
    `加载态=${s.loadingVisible}${s.loadingText ? `("${s.loadingText}")` : ''}`,
    `报错态=${s.errorVisible}${s.errorText ? `("${s.errorText}")` : ''}`,
    `空态=${s.emptyVisible}${s.emptyText ? `("${s.emptyText}")` : ''}`,
    `清单表=${s.tableAttached}/${s.tableVisible}(aria="${s.tableWrapAriaLabel}")`,
    `tbody行=${s.visibleTbodyRowCount}/${s.tbodyRowCount}`,
    `首行可见=${s.firstRowVisible}`,
    `matchId="${s.firstRowMatchId}"(可读=${s.matchIdReadable},日期可读=${s.dateReadable},首格="${s.firstCellText}")`,
  ].join(', ');
}

function detectScopeMismatch(snap: DesktopSnapshot, expectedMapId: string, expectedSize: string): string | null {
  if (snap.mapId && snap.mapId !== expectedMapId) return `当前详情地图不符：预期 "${expectedMapId}"，实读 "${snap.mapId}"`;
  if (snap.activeSize && snap.activeSize !== expectedSize) return `当前对局规模不符：预期 "${expectedSize}"，实读 "${snap.activeSize}"`;
  if (snap.layer2Summary && !snap.layer2Summary.includes(expectedSize)) return `录像清单入口规模不符：预期含 "${expectedSize}"，实读 "${snap.layer2Summary}"`;
  if (snap.tableVisible && snap.tableWrapAriaLabel && !snap.tableWrapAriaLabel.includes(expectedSize)) {
    return `录像清单表容器规模不符：预期含 "${expectedSize}"，实读 "${snap.tableWrapAriaLabel}"`;
  }
  return null;
}

export async function prepareMapsDesktopReady(page: Page, opts: MapsDesktopReadyOptions = {}): Promise<MapsManifestRequestObservation> {
  const width = page.viewportSize()?.width ?? 1280;
  const expectedMapId = opts.expectedMapId ?? DEFAULT_MAPS_DESKTOP_ID;
  const expectedSize = opts.expectedSize ?? DEFAULT_MAPS_DESKTOP_SIZE;
  const trackRequests = opts.trackRequests !== false;
  const reqObs: MapsManifestRequestObservation = trackRequests
    ? { mode: 'tracked', status: 'not_observed', requestCount: 0 }
    : { mode: 'untracked', status: 'unknown', requestCount: 0 };

  let mountSnap: DesktopSnapshot | null = null;
  let mountError: Error | null = null;
  try {
    await expect
      .poll(async () => {
        const snap = await readDesktopSnapshot(page);
        mountSnap = snap;
        const scopeDetail = detectScopeMismatch(snap, expectedMapId, expectedSize);
        if (scopeDetail) {
          mountError = mapsDiagError(width, snap.mapId, snap.activeSize, 'map-scope-mismatch', scopeDetail, formatDesktopSnapshot(snap, reqObs));
          return 'terminal';
        }
        const mounted =
          snap.detailVisible &&
          snap.mapId === expectedMapId &&
          snap.workbenchMounted &&
          snap.workbenchVisible &&
          snap.activeSize === expectedSize &&
          snap.layer1Mounted &&
          snap.layer2Mounted;
        return mounted ? 'ready' : 'waiting';
      }, pollOptions(opts.timeout))
      .not.toBe('waiting');
  } catch {
    throw mapsDiagError(
      width,
      mountSnap?.mapId ?? null,
      mountSnap?.activeSize ?? null,
      'mount-check',
      '工作台、一级溯源或嵌套录像清单入口未完成挂载',
      mountSnap ? formatDesktopSnapshot(mountSnap, reqObs) : '无快照',
    );
  }
  if (mountError) throw mountError;

  const onRequest = (req: Request) => {
    if (!MAPS_MANIFEST_URL_RE.test(req.url())) return;
    reqObs.requestCount += 1;
    reqObs.status = 'pending';
    reqObs.url = req.url();
  };
  const onResponse = (res: Response) => {
    if (!MAPS_MANIFEST_URL_RE.test(res.url())) return;
    reqObs.status = 'responded';
    reqObs.httpStatus = res.status();
    reqObs.url = res.url();
  };
  const onRequestFailed = (req: Request) => {
    if (!MAPS_MANIFEST_URL_RE.test(req.url())) return;
    reqObs.status = 'failed';
    reqObs.failureText = req.failure()?.errorText ?? 'requestfailed';
    reqObs.url = req.url();
  };

  if (trackRequests) {
    page.on('request', onRequest);
    page.on('response', onResponse);
    page.on('requestfailed', onRequestFailed);
  }

  try {
    if (opts.expandDetails !== false) await openAllDetails(page);

    let lastSnap: DesktopSnapshot | null = null;
    let terminalError: Error | null = null;
    try {
      await expect
        .poll(async () => {
          const snap = await readDesktopSnapshot(page);
          lastSnap = snap;
          const scopeDetail = detectScopeMismatch(snap, expectedMapId, expectedSize);
          if (scopeDetail) {
            terminalError = mapsDiagError(width, snap.mapId, snap.activeSize, 'map-scope-mismatch', scopeDetail, formatDesktopSnapshot(snap, reqObs));
            return 'terminal';
          }
          if (!snap.layer1Mounted || !snap.layer2Mounted) {
            terminalError = mapsDiagError(
              width,
              snap.mapId,
              snap.activeSize,
              'hierarchy-unmounted',
              '展开后溯源或录像清单层级丢失',
              formatDesktopSnapshot(snap, reqObs),
            );
            return 'terminal';
          }
          if (snap.errorVisible) {
            terminalError = mapsDiagError(
              width,
              snap.mapId,
              snap.activeSize,
              'manifest-load-error',
              `录像清单加载报错：${snap.errorText || '未知错误'}`,
              formatDesktopSnapshot(snap, reqObs),
            );
            return 'terminal';
          }
          if (snap.emptyVisible) {
            terminalError = mapsDiagError(
              width,
              snap.mapId,
              snap.activeSize,
              'manifest-empty',
              `录像清单返回为空：${snap.emptyText || '0 条记录'}`,
              formatDesktopSnapshot(snap, reqObs),
            );
            return 'terminal';
          }
          const ready =
            snap.mapId === expectedMapId &&
            snap.activeSize === expectedSize &&
            snap.layer1Open &&
            snap.layer2Open &&
            snap.tableVisible &&
            snap.tableWrapAriaLabel.includes(expectedSize) &&
            snap.tbodyRowCount > 0 &&
            snap.visibleTbodyRowCount > 0 &&
            snap.firstRowVisible &&
            snap.firstRowMatchId.length > 0 &&
            snap.matchIdReadable &&
            snap.dateReadable;
          return ready ? 'ready' : 'waiting';
        }, pollOptions(opts.timeout))
        .not.toBe('waiting');
    } catch {
      const snap = lastSnap;
      let stage = 'manifest-readiness-timeout';
      let detail = '录像清单在时限内未就绪';
      if (snap && (!snap.layer1Open || !snap.layer2Open)) {
        stage = 'details-open-timeout';
        detail = '两层溯源详情未能同时保持打开';
      } else if (snap && snap.tableAttached && snap.tbodyRowCount === 0) {
        stage = 'manifest-header-only';
        detail = '录像清单表仅渲染表头、无 tbody 对局行';
      } else if (snap && snap.tableAttached && (!snap.firstRowVisible || !snap.matchIdReadable || !snap.dateReadable)) {
        stage = 'manifest-row-invalid';
        detail = '录像清单首行不可见、缺少有效 data-manifest-match-id 或缺少可读对局 ID/日期';
      }
      throw mapsDiagError(
        width,
        snap?.mapId ?? expectedMapId,
        snap?.activeSize ?? expectedSize,
        stage,
        detail,
        snap ? formatDesktopSnapshot(snap, reqObs) : formatRequestObservation(reqObs),
      );
    }
    if (terminalError) throw terminalError;
    return reqObs;
  } finally {
    if (trackRequests) {
      page.off('request', onRequest);
      page.off('response', onResponse);
      page.off('requestfailed', onRequestFailed);
    }
  }
}

export async function prepareMapsStaticPage(page: Page): Promise<void> {
  const width = page.viewportSize()?.width ?? 1280;
  if (width <= 900) {
    await verifyMapsMobileCatalogReady(page);
    return;
  }
  await prepareMapsDesktopReady(page);
}
