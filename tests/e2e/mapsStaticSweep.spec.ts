import { readFileSync } from 'node:fs';
import { expect, test } from './fixtures';
import { MAPS_MANIFEST_URL_RE, prepareMapsDesktopReady, prepareMapsStaticPage, verifyMapsMobileCatalogReady } from './mapsStaticSweep';
import { coldStaticPage, hashesInText, loadKnownSha256Set, sampleStaticPage, staticPageFailures, type TableStyle } from './staticSweep338';

const TABLE_GOLDEN = JSON.parse(readFileSync('data/fixtures/e2e/fixtures/v0300-338-tables.json', 'utf8')) as Record<string, TableStyle[]>;
const KNOWN_HASHES = loadKnownSha256Set();
const MARKET_SHA256 = (JSON.parse(readFileSync('data/game/market.json', 'utf8')) as { meta: { datSha256: string } }).meta.datSha256;
const findHashes = (text: string) => hashesInText(text, KNOWN_HASHES);
const checkMapsFailures = (
  width: 360 | 1280,
  sample: Awaited<ReturnType<typeof sampleStaticPage>>,
  override?: { mapId?: string | null; matchSize?: string | null; text?: string },
) =>
  staticPageFailures(
    {
      route: '/maps',
      width,
      tables: sample.tables,
      tableDetails: sample.tableDetails,
      mapId: override?.mapId ?? sample.mapId,
      matchSize: override?.matchSize ?? sample.matchSize,
      expected: TABLE_GOLDEN[`${width} /maps`]!,
      text: override?.text ?? sample.text,
    },
    findHashes,
  );

test.describe('地图页静态表格检查：360 目录与 1280 异步清单就绪采样', () => {
  test('360×900 冷开裸路由：显示目录且零表、零清单请求、不补参数', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 900 });
    const manifestReqs: string[] = [];
    page.on('request', (req) => {
      if (MAPS_MANIFEST_URL_RE.test(req.url())) manifestReqs.push(req.url());
    });

    await coldStaticPage(page, '/maps', async (p) => prepareMapsStaticPage(p));
    expect(new URL(page.url()).hash).toBe('#/maps');
    expect(manifestReqs).toEqual([]);
    const sample = await sampleStaticPage(page, { includeText: false });
    expect(sample.tables).toEqual([]);
    expect(checkMapsFailures(360, sample, { text: '' })).toEqual({ badHashes: [], tableDiffs: [] });
  });

  test('360×900 负例：空白、仅标题、空目录、详情意外可见或出现意外表格均失败', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 900 });
    await page.goto('./#/maps', { waitUntil: 'networkidle' });
    await verifyMapsMobileCatalogReady(page, { expandDetails: false });

    // 空目录（仅保留标题与框架，移除地图按钮）
    await page.evaluate(() => {
      document.querySelectorAll('main nav[aria-label="选择地图"] button').forEach((b) => b.remove());
    });
    await expect(verifyMapsMobileCatalogReady(page, { timeout: 600, expandDetails: false })).rejects.toThrow(
      /@360 #\/maps \[map=directory size=none\] \[阶段:mobile-catalog-ready\].*可见地图按钮=0\/0/,
    );

    // 空白 main 与仅标题
    await page.evaluate(() => {
      const main = document.querySelector('main');
      if (main) main.innerHTML = '';
    });
    await expect(verifyMapsMobileCatalogReady(page, { timeout: 600, expandDetails: false })).rejects.toThrow(
      /@360 #\/maps.*\[阶段:mobile-catalog-ready\].*mainTextLen=0/,
    );
    await page.evaluate(() => {
      const main = document.querySelector('main');
      if (main) main.innerHTML = '<h1>标准随机地图</h1>';
    });
    await expect(verifyMapsMobileCatalogReady(page, { timeout: 600, expandDetails: false })).rejects.toThrow(
      /@360 #\/maps.*\[阶段:mobile-catalog-ready\].*搜索地图=false.*选择地图=false/,
    );

    // 详情意外可见（移动端不挂载隐藏详情节点，显式注入一块可见的意外详情验证检查仍能精准拦截）
    await page.goto('about:blank');
    await page.goto('./#/maps', { waitUntil: 'networkidle' });
    await verifyMapsMobileCatalogReady(page, { expandDetails: false });
    await page.evaluate(() => {
      const main = document.querySelector('main');
      const unexpected = document.createElement('article');
      unexpected.id = 'map-details';
      unexpected.className = 'map-detail-pane';
      unexpected.textContent = '意外可见的地图详情';
      main?.appendChild(unexpected);
    });
    await expect(verifyMapsMobileCatalogReady(page, { timeout: 600, expandDetails: false })).rejects.toThrow(
      /@360 #\/maps.*\[阶段:mobile-detail-hidden-check\].*详情可见=true/,
    );

    // main 中出现意外表格
    await page.goto('about:blank');
    await page.goto('./#/maps', { waitUntil: 'networkidle' });
    await verifyMapsMobileCatalogReady(page, { expandDetails: false });
    await page.evaluate(() => {
      const main = document.querySelector('main');
      const t = document.createElement('table');
      t.innerHTML = '<tbody><tr><td>unexpected</td></tr></tbody>';
      main?.appendChild(t);
    });
    const sample = await sampleStaticPage(page);
    const failures = checkMapsFailures(360, sample, { mapId: 'directory', matchSize: 'none', text: '' });
    expect(failures.tableDiffs.join('\n')).toMatch(/@360 #\/maps.*\[阶段:maps-mobile-table-check\].*实读 1 张表/);
  });

  test('1280×900 常规与受控慢响应：暂缓放行前不判成败也不写入基准，放行后同次采样三表与正文通过', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });

    // 1. 常规冷开通过（全页详情展开、12 位短指纹通过）
    await coldStaticPage(page, '/maps', async (p) => prepareMapsStaticPage(p));
    await expect(page.locator('main details:not([open])')).toHaveCount(0);
    const normalSample = await sampleStaticPage(page, { includeText: true });
    expect(normalSample.tables).toEqual(TABLE_GOLDEN['1280 /maps']);
    expect(normalSample.tableDetails).toHaveLength(3);
    expect(normalSample.mapId).toBe('arabia');
    expect(normalSample.matchSize).toBe('1v1');
    expect(checkMapsFailures(1280, normalSample)).toEqual({ badHashes: [], tableDiffs: [] });

    // 2. 受控慢响应：扣住 arabia-*.json，放行前 DOM 仅 2 表，不得放行或写入基准
    let release!: () => void;
    let intercepted = 0;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(MAPS_MANIFEST_URL_RE, async (route) => {
      intercepted += 1;
      await gate;
      await route.continue();
    });

    const recorded: Record<string, TableStyle[]> = {};
    let readyResolved = false;
    let flowPromise: Promise<void> | undefined;
    try {
      await page.goto('about:blank');
      await page.goto('./#/maps', { waitUntil: 'networkidle' });
      expect(intercepted, '展开前不得预拉录像清单').toBe(0);

      flowPromise = prepareMapsDesktopReady(page).then(async () => {
        readyResolved = true;
        const sampled = await sampleStaticPage(page, { includeText: true });
        recorded['1280 /maps'] = sampled.tables;
        expect(checkMapsFailures(1280, sampled)).toEqual({ badHashes: [], tableDiffs: [] });
      });

      await expect.poll(() => intercepted, '展开二级后必须实际扣住清单请求').toBe(1);
      await expect(page.getByTestId('map-manifest-loading')).toBeVisible();
      // 放行前页面仅有 2 张表，就绪辅助与基准写入都必须继续等待
      const beforeReleaseTables = await page.locator('main table').count();
      expect(beforeReleaseTables).toBe(2);
      expect(readyResolved, '放行前不得放行就绪判断').toBe(false);
      expect('1280 /maps' in recorded, '放行前不得把两表写入基准').toBe(false);

      release();
      await flowPromise;
      expect(readyResolved).toBe(true);
      expect(recorded['1280 /maps']).toEqual(TABLE_GOLDEN['1280 /maps']);
    } finally {
      release();
      await page.unrouteAll({ behavior: 'wait' });
      await flowPromise;
    }
  });

  test('AC4 延迟显示行同时注入受检长串（64 位与 16 位已知前缀）并改表样式，两类差异同时报出', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const knownPrefix16 = MARKET_SHA256.slice(0, 16);
    const fullHex64 = 'a1b2c3d4'.repeat(8);
    let release!: () => void;
    let intercepted = 0;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    await page.route(MAPS_MANIFEST_URL_RE, async (route) => {
      intercepted += 1;
      const upstream = await route.fetch();
      const body = (await upstream.json()) as {
        sizes: Record<string, { entries: Array<Record<string, unknown>> }>;
      };
      const firstEntry = body.sizes['1v1']?.entries[0];
      if (firstEntry) {
        firstEntry.ratingBand = `${String(firstEntry.ratingBand ?? 'any')} ${knownPrefix16} ${fullHex64}`;
      }
      await gate;
      await route.fulfill({
        status: upstream.status(),
        contentType: 'application/json',
        body: JSON.stringify(body),
      });
    });

    let readyPromise: Promise<unknown> | undefined;
    try {
      await page.goto('./#/maps', { waitUntil: 'networkidle' });
      readyPromise = prepareMapsDesktopReady(page);
      await expect.poll(() => intercepted).toBe(1);
      await page.addStyleTag({ content: 'table.map-manifest-table { display: block !important; overflow-x: auto !important; }' });
      release();
      await readyPromise;

      const sampled = await sampleStaticPage(page, { includeText: true });
      const failures = checkMapsFailures(1280, sampled);
      expect(failures.badHashes.length, '必须报出延迟行注入的长哈希与已知 16 位前缀').toBeGreaterThan(0);
      expect(failures.badHashes[0]).toContain(knownPrefix16);
      expect(failures.badHashes[0]).toContain(fullHex64.slice(0, 16));
      expect(failures.tableDiffs.length, '必须同时报出表格样式偏差').toBeGreaterThan(0);
      expect(failures.tableDiffs[0]).toMatch(/表 3（录像清单）display 不符：预期 "table"，实读 "block"/);
      expect(failures.tableDiffs[0]).toMatch(/表 3（录像清单）overflowX 不符：预期 "visible"，实读 "auto"/);
    } finally {
      release();
      await page.unrouteAll({ behavior: 'wait' });
      await readyPromise?.catch(() => undefined);
    }
  });

  test('AC5 负例：请求持续未返回限时失败并标明请求与加载态，未挂监听时如实标明未知请求状态', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    let release!: () => void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(MAPS_MANIFEST_URL_RE, async (route) => {
      await hold;
      await route.abort('aborted').catch(() => undefined);
    });

    try {
      await page.goto('./#/maps', { waitUntil: 'networkidle' });
      let errMsg = '';
      try {
        await prepareMapsDesktopReady(page, { timeout: 1_200 });
      } catch (err) {
        errMsg = err instanceof Error ? err.message : String(err);
      }
      expect(errMsg).toContain('@1280 #/maps [map=arabia size=1v1] [阶段:manifest-readiness-timeout]');
      expect(errMsg).toContain('请求状态=已发出未返回');
      expect(errMsg).toContain('加载态=true');
      expect(errMsg).not.toContain('maps-table-check');

      // 未挂载请求监听（trackRequests: false）时如实标明请求状态=未知
      let untrackedMsg = '';
      try {
        await prepareMapsDesktopReady(page, { timeout: 600, trackRequests: false, expandDetails: false });
      } catch (err) {
        untrackedMsg = err instanceof Error ? err.message : String(err);
      }
      expect(untrackedMsg).toContain('请求状态=未知');
      expect(untrackedMsg).toContain('[阶段:manifest-readiness-timeout]');
    } finally {
      release();
      await page.unrouteAll({ behavior: 'wait' });
    }
  });

  test('AC5 负例：已返回为空、仅表头、隐藏占位行、层级未挂载与错图错规模均给出可定位诊断', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });

    // 1. 已返回 HTTP 200 但 1v1 entries 为空
    await page.route(MAPS_MANIFEST_URL_RE, async (route) => {
      const upstream = await route.fetch();
      const body = (await upstream.json()) as {
        sizes: Record<string, Record<string, unknown>>;
      };
      body.sizes['1v1'] = {
        ...body.sizes['1v1'],
        sampleMatchCount: 0,
        isMultiSeedCalibrated: false,
        revealMapBreakdown: { normalMatchCount: 0, exploredMatchCount: 0 },
        entries: [],
      };
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    });
    await page.goto('./#/maps', { waitUntil: 'networkidle' });
    await expect(prepareMapsDesktopReady(page)).rejects.toThrow(
      /@1280 #\/maps \[map=arabia size=1v1\] \[阶段:manifest-empty\].*请求状态=已返回 HTTP 200.*空态=true.*tbody行=0\/0/,
    );
    await page.unrouteAll({ behavior: 'wait' });

    // 2. 仅表头（无 tbody 行）与隐藏占位行
    await page.goto('about:blank');
    await page.goto('./#/maps', { waitUntil: 'networkidle' });
    await prepareMapsDesktopReady(page);

    await page.evaluate(() => {
      const tbody = document.querySelector('table[data-testid="map-manifest-table"] tbody');
      if (tbody) tbody.innerHTML = '';
    });
    await expect(prepareMapsDesktopReady(page, { timeout: 600, trackRequests: false, expandDetails: false })).rejects.toThrow(
      /@1280 #\/maps \[map=arabia size=1v1\] \[阶段:manifest-header-only\].*tbody行=0\/0/,
    );

    await page.evaluate(() => {
      const tbody = document.querySelector('table[data-testid="map-manifest-table"] tbody');
      if (tbody) {
        tbody.innerHTML = '<tr hidden data-manifest-match-id="999999"><td><span>1. 999999</span><span class="map-manifest-date">2026-12-07</span></td></tr>';
      }
    });
    await expect(prepareMapsDesktopReady(page, { timeout: 600, trackRequests: false, expandDetails: false })).rejects.toThrow(
      /@1280 #\/maps \[map=arabia size=1v1\] \[阶段:manifest-row-invalid\].*tbody行=0\/1.*首行可见=false/,
    );
    await page.evaluate(() => {
      const tbody = document.querySelector('table[data-testid="map-manifest-table"] tbody');
      if (tbody) {
        tbody.innerHTML = '<tr data-manifest-match-id="526298594"><td><span>1. 111111111</span><span class="map-manifest-date">2026-12-07</span></td></tr>';
      }
    });
    await expect(prepareMapsDesktopReady(page, { timeout: 600, trackRequests: false, expandDetails: false })).rejects.toThrow(
      /@1280 #\/maps \[map=arabia size=1v1\] \[阶段:manifest-row-invalid\].*可读=false/,
    );
    await page.evaluate(() => {
      const tbody = document.querySelector('table[data-testid="map-manifest-table"] tbody');
      if (tbody) {
        tbody.innerHTML = '<tr data-manifest-match-id="526298594"><td><span>1. 526298594</span></td></tr>';
      }
    });
    await expect(prepareMapsDesktopReady(page, { timeout: 600, trackRequests: false, expandDetails: false })).rejects.toThrow(
      /@1280 #\/maps \[map=arabia size=1v1\] \[阶段:manifest-row-invalid\].*日期可读=false/,
    );

    // 3. 层级未挂载（移除嵌套 map-replay-manifest-details）
    await page.goto('about:blank');
    await page.goto('./#/maps', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('map-replay-manifest-details')).toBeAttached();
    await page.evaluate(() => {
      document.querySelector('[data-testid="map-replay-manifest-details"]')?.remove();
    });
    await expect(prepareMapsDesktopReady(page, { timeout: 600 })).rejects.toThrow(/@1280 #\/maps \[map=arabia size=1v1\] \[阶段:mount-check\].*二级清单=false/);

    // 4. 错图与错规模
    await page.goto('about:blank');
    await page.goto('./#/maps', { waitUntil: 'networkidle' });
    await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'arabia');
    await page.evaluate(() => {
      document.querySelector('#map-details')?.setAttribute('data-map-id', 'arena');
    });
    await expect(prepareMapsDesktopReady(page, { timeout: 600 })).rejects.toThrow(
      /@1280 #\/maps \[map=arena size=1v1\] \[阶段:map-scope-mismatch\].*当前详情地图不符：预期 "arabia"，实读 "arena"/,
    );

    await page.goto('about:blank');
    await page.goto('./#/maps', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('map-physical-workbench')).toBeVisible();
    await page.getByRole('group', { name: '对局规模' }).getByRole('button', { name: /4v4/ }).click();
    await expect(prepareMapsDesktopReady(page, { timeout: 600 })).rejects.toThrow(
      /@1280 #\/maps \[map=arabia size=4v4\] \[阶段:map-scope-mismatch\].*当前对局规模不符：预期 "1v1"，实读 "4v4"/,
    );
  });

  test('AC3+AC5 负例：漏表、增表、前两表互换错序、类名与四项计算样式偏差均列明表序、预期与实读值', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const runTableCheck = async () => checkMapsFailures(1280, await sampleStaticPage(page), { text: '' }).tableDiffs;

    // 1. 漏表（删掉第 3 表留 2 表，绝不能放宽为两表/三表都通过）
    await coldStaticPage(page, '/maps', async (p) => prepareMapsStaticPage(p));
    await page.evaluate(() => {
      document.querySelector('table[data-testid="map-manifest-table"]')?.remove();
    });
    const missingDiff = (await runTableCheck()).join('\n');
    expect(missingDiff).toContain('表数不足（漏表）：预期 3 张，实读 2 张');
    expect(missingDiff).toContain('表 3（录像清单）缺失');

    // 2. 增表（追加第 4 表，绝不滤掉额外表）
    await coldStaticPage(page, '/maps', async (p) => prepareMapsStaticPage(p));
    await page.evaluate(() => {
      const extra = document.createElement('table');
      extra.className = 'extra-debug-table';
      extra.innerHTML = '<thead><tr><th>额外列</th></tr></thead><tbody><tr><td>1</td></tr></tbody>';
      document.querySelector('main')?.appendChild(extra);
    });
    const extraDiff = (await runTableCheck()).join('\n');
    expect(extraDiff).toContain('表数过多（增表）：预期 3 张，实读 4 张');
    expect(extraDiff).toContain('表 4 多余：预期 无，实读 cls="extra-debug-table"');

    // 3. 错序：前两表互换（二者完整类名和计算样式完全相同，必须靠表头/语义标识识别失败）
    await coldStaticPage(page, '/maps', async (p) => prepareMapsStaticPage(p));
    await page.evaluate(() => {
      const wraps = [...document.querySelectorAll('.map-prov-tables > .map-wb-table-wrap')];
      if (wraps.length >= 2) {
        wraps[0]!.parentElement!.insertBefore(wraps[1]!, wraps[0]!);
      }
    });
    const swapDiff = (await runTableCheck()).join('\n');
    expect(swapDiff).toContain('表 1（预期 来源口径）语义/顺序不符');
    expect(swapDiff).toContain('首列="路段 / 指标"');
    expect(swapDiff).toContain('表 2（预期 距离统计）语义/顺序不符');
    expect(swapDiff).toContain('首列="数据项"');

    // 4. 类名与四项计算样式（display / overflowX / tr / td）偏差
    await coldStaticPage(page, '/maps', async (p) => prepareMapsStaticPage(p));
    await page.evaluate(() => {
      const tables = [...document.querySelectorAll('main table')];
      tables[2]!.className = 'map-wb-prov-table';
      (tables[0] as HTMLElement).style.display = 'block';
      (tables[1] as HTMLElement).style.overflowX = 'clip';
      const bodyTr = tables[2]!.querySelector<HTMLElement>('tbody tr');
      if (bodyTr) bodyTr.style.display = 'block';
      const bodyTd = tables[2]!.querySelector<HTMLElement>('tbody tr td');
      if (bodyTd) bodyTd.style.display = 'block';
    });
    const styleDiff = (await runTableCheck()).join('\n');
    expect(styleDiff).toContain('表 1（来源口径）display 不符：预期 "table"，实读 "block"');
    expect(styleDiff).toContain('表 2（距离统计）overflowX 不符：预期 "visible"，实读 "clip"');
    expect(styleDiff).toContain('表 3（录像清单）类名不符：预期 "map-wb-prov-table map-manifest-table"，实读 "map-wb-prov-table"');
    expect(styleDiff).toContain('表 3（录像清单）首正文行 tr display 不符：预期 "table-row"，实读 "block"');
    expect(styleDiff).toContain('表 3（录像清单）首正文格 td/th display 不符：预期 "table-cell"，实读 "block"');
  });
});

test.describe('AC5 负例：录像清单加载报错（允许注入 500 控制台错误）', () => {
  test.use({ allowConsoleErrors: true });

  test('1280×900 拦截清单返回 HTTP 500 时立即报错并带请求状态与错误信息', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.route(MAPS_MANIFEST_URL_RE, async (route) => {
      await route.fulfill({ status: 500, contentType: 'text/plain', body: 'manifest upstream failed' });
    });

    try {
      await page.goto('./#/maps', { waitUntil: 'networkidle' });
      await expect(prepareMapsDesktopReady(page)).rejects.toThrow(
        /@1280 #\/maps \[map=arabia size=1v1\] \[阶段:manifest-load-error\].*HTTP 500.*请求状态=已返回 HTTP 500/,
      );
    } finally {
      await page.unrouteAll({ behavior: 'wait' });
    }
  });
});
