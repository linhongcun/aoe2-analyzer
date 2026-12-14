import { cpSync, createReadStream, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';
import civs from '../../data/game/civs.json' with { type: 'json' };
import { expect, test, type Locator, type Page } from './fixtures';

const REDIRECT_HASHES = [
  '#compare',
  '#/compare',
  '#/compare/',
  '#/COMPARE',
  '#/compare?a=Franks&b=Britons',
  '#/compare?a=Franks&b=Britons&age=3',
  '#/compare?a=Franks&b=Britons&age=4&gold=none',
  '#/compare?a=Vikings&b=Koreans&theater=naval&age=3',
  '#/compare?theater=naval&gold=none',
  '#/compare?a=Franks',
  '#/compare?a=Unknown&b=Bad&age=9&gold=xxx&theater=air&a=Franks',
  '#/compare#compare-facts',
  '#/compare#compare-eval',
  '#/compare?a=Franks&b=Britons#compare-facts',
  '#/compare?theater=naval#compare-eval',
] as const;

const NOT_FOUND_HASHES = ['#/compar', '#/compare/foo', '#/compare-extra', '#/compare-facts', '#compare-facts', '#/compare-eval', '#compare-eval'] as const;

const STATIC_TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.xml': 'application/xml; charset=utf-8',
};

function staticArtifactPath(root: string, requestUrl: string | undefined): string | null {
  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(requestUrl ?? '/', 'http://static.invalid').pathname);
  } catch {
    return null;
  }
  const clean = normalize(pathname).replace(/^([/\\])+/, '');
  const file = resolve(root, clean);
  if (file !== root && !file.startsWith(root + sep)) return null;
  let target = file;
  if (existsSync(target) && statSync(target).isDirectory()) target = join(target, 'index.html');
  return existsSync(target) && statSync(target).isFile() ? target : null;
}

async function startStaticArtifactServer(root: string): Promise<{ server: Server; url: string }> {
  const server = createServer((req, res) => {
    if (!['GET', 'HEAD'].includes(req.method ?? '')) {
      res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Method Not Allowed\n');
      return;
    }
    const file = staticArtifactPath(root, req.url);
    if (!file) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
      res.end('Not Found\n');
      return;
    }
    res.writeHead(200, {
      'content-type': STATIC_TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
      'content-length': statSync(file).size,
      'cache-control': 'no-store',
    });
    if (req.method === 'HEAD') res.end();
    else createReadStream(file).pipe(res);
  });
  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(0, '127.0.0.1', () => resolveListen());
  });
  return { server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/` };
}

async function closeStaticArtifactServer(server: Server): Promise<void> {
  const closing = new Promise<void>((resolveClose) => server.close(() => resolveClose()));
  server.closeAllConnections();
  await closing;
}

async function withStaticArtifactServer<T>(root: string, run: (baseUrl: string) => Promise<T>): Promise<T> {
  const { server, url } = await startStaticArtifactServer(root);
  try {
    return await run(url);
  } finally {
    await closeStaticArtifactServer(server);
  }
}

async function probeRetiredCompareEntity404(page: Page, baseUrl: string): Promise<void> {
  const expectStatus = async (path: string, expected: number) => {
    const response = await page.context().request.get(new URL(path, baseUrl).href);
    const actual = response.status();
    if (actual !== expected) throw new Error(`${path || '/'} expected HTTP ${expected}, actual ${actual}`);
  };
  await expectStatus('/', 200);
  await expectStatus('compare', 404);
  await expectStatus('compare/', 404);
}

async function expectRetiredCompareEntity404(page: Page, distRoot: string): Promise<void> {
  await withStaticArtifactServer(distRoot, (baseUrl) => probeRetiredCompareEntity404(page, baseUrl));
}

function normalizeRetiredHash(hash: string): string {
  return hash.startsWith('#') ? `./${hash}` : `./#${hash}`;
}

async function expectHomeLanding(page: Page) {
  await expect(page.locator('#home [data-testid="home-catalog"]')).toBeVisible();
  await expect.poll(() => new URL(page.url()).hash).toBe('#/');
}

async function expectNoRetiredCompareLinks(page: Page, scope: string, label: string) {
  const bad = await page.locator(`${scope} a[href]`).evaluateAll((links) =>
    links
      .map((link) => link.getAttribute('href') ?? '')
      .filter((href) => {
        const path = (href.startsWith('#') ? href.slice(1) : href).split(/[?#]/)[0].replace(/\/+$/, '') || '/';
        return path === '/compare';
      }),
  );
  expect(bad, label).toEqual([]);
}

async function expectNoCompareSuggestions(page: Page) {
  const hrefs = await page.locator('.not-found-suggestions a').evaluateAll((links) => links.map((link) => link.getAttribute('href') ?? ''));
  for (const href of hrefs) expect(href.split(/[?#]/)[0]).not.toBe('#/compare');
}

test('15 种旧对比地址在 1280 与 390 双宽均干净落地首页', async ({ page }) => {
  test.setTimeout(120_000);
  for (const width of [1280, 390] as const) {
    await page.setViewportSize({ width, height: 900 });
    for (const hash of REDIRECT_HASHES) {
      await page.goto(normalizeRetiredHash(hash));
      await expectHomeLanding(page);
      await expect(page.locator('.not-found-page')).toHaveCount(0);
    }
  }
});

test('维护者原链单次 replace、恢复首页元数据、刷新与后退前进不回环', async ({ page, openHash }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openHash('/civ/Franks', { ready: '#detail h1' });
  const beforeIdx = await page.evaluate(() => (typeof window.history.state?.idx === 'number' ? window.history.state.idx : null));
  await page.evaluate(() => {
    window.location.hash = '/compare?a=Franks&b=Britons';
  });
  await expectHomeLanding(page);
  const afterIdx = await page.evaluate(() => (typeof window.history.state?.idx === 'number' ? window.history.state.idx : null));
  if (beforeIdx !== null && afterIdx !== null) expect(afterIdx).toBe(beforeIdx + 1);

  await expect(page).toHaveTitle('帝国时代 II 分析器');
  const meta = await page.evaluate(() => ({
    base: document.baseURI,
    canonical: document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href ?? '',
    ogUrl: document.head.querySelector<HTMLMetaElement>('meta[property="og:url"]')?.content ?? '',
    ogImage: document.head.querySelector<HTMLMetaElement>('meta[property="og:image"]')?.content ?? '',
  }));
  const homeRoot = new URL(meta.base);
  homeRoot.hash = '';
  homeRoot.search = '';
  expect(meta.canonical).toBe(homeRoot.href);
  expect(meta.ogUrl).toBe(homeRoot.href);
  expect(meta.ogImage).toBe(new URL('og/default.png', homeRoot).href);

  await page.reload();
  await expectHomeLanding(page);
  await page.goBack();
  await expect(page).toHaveURL(/#\/civ\/Franks$/);
  await expect(page.locator('#detail h1')).toBeVisible();
  await page.goForward();
  await expectHomeLanding(page);
});

test('非精确旧路径走站内 404 且不推荐退役页，实体页请求级返回 HTTP 404', async ({ page, openHash }) => {
  for (const hash of NOT_FOUND_HASHES) {
    await openHash(hash, { ready: '.not-found-page', viewport: { width: 390, height: 844 } });
    await expect(page.getByRole('heading', { level: 1, name: '找不到该页', exact: true })).toBeVisible();
    await expectNoCompareSuggestions(page);
  }

  const distRoot = resolve('dist');
  expect(existsSync(join(distRoot, 'compare')), 'dist/compare 目录必须不存在').toBe(false);
  expect(existsSync(join(distRoot, 'compare', 'index.html')), 'dist/compare/index.html 必须不存在').toBe(false);
  await expectRetiredCompareEntity404(page, distRoot);

  const tempBase = mkdtempSync(join(tmpdir(), 'aoe2-compare-retire-'));
  try {
    const copyRoot = join(tempBase, 'root');
    cpSync(distRoot, copyRoot, { recursive: true });
    mkdirSync(join(copyRoot, 'compare'), { recursive: true });
    writeFileSync(join(copyRoot, 'compare', 'index.html'), 'RETIRED_COMPARE_RESIDUAL\n');
    await withStaticArtifactServer(copyRoot, async (baseUrl) => {
      const marker = await page.context().request.get(new URL('compare/', baseUrl).href);
      expect(marker.status(), '隔离副本中的占位实体页应先可检出').toBe(200);
      expect(await marker.text()).toContain('RETIRED_COMPARE_RESIDUAL');
      let detection = '';
      try {
        await probeRetiredCompareEntity404(page, baseUrl);
      } catch (error) {
        detection = error instanceof Error ? error.message : String(error);
      }
      expect(detection, '同一 404 检查必须在残留实体页返回 200 时失败').toContain('expected HTTP 404, actual 200');
    });
  } finally {
    rmSync(tempBase, { recursive: true, force: true });
  }
});

test('全局搜索过滤退役目标并保留阵容、数据看板与跨文明训练对照命中', async ({ page, openHash }) => {
  await openHash('/', { ready: '#home [data-testid="home-catalog"]' });
  const openSearch = async () => {
    await page.keyboard.press('Control+k');
    const dialog = page.getByRole('dialog', { name: '全局搜索', exact: true });
    await expect(dialog).toBeVisible();
    return dialog;
  };

  for (const query of ['文明对比', 'Compare', '海战评估', 'naval']) {
    const dialog = await openSearch();
    const input = dialog.getByRole('combobox', { name: '全局搜索', exact: true });
    await input.fill(query);
    await page.waitForTimeout(100);
    const titles = await dialog.locator('[role="option"] .cmdk-t b').allTextContents();
    expect(
      titles.map((title) => title.trim()),
      query,
    ).not.toContain('文明对比');
    const body = await dialog.innerText();
    expect(body, query).not.toContain('陆战、海战客观能力');
    expect(body, query).not.toContain('对照文明差异');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  }

  for (const [query, hit, url] of [
    ['配兵', '阵容推荐', /#\/formations/],
    ['数据看板', '1v1 数据看板', /#\/dashboard/],
    ['跨文明训练对照', '跨文明训练对照', /#\/production\?mode=train-compare/],
  ] as const) {
    const dialog = await openSearch();
    await dialog.getByRole('combobox', { name: '全局搜索', exact: true }).fill(query);
    const option = dialog.getByRole('option', { name: new RegExp(hit) }).first();
    await expect(option).toBeVisible();
    await option.click();
    await expect(page).toHaveURL(url);
    await page.keyboard.press('Escape');
  }
});

test('首页一步进阵容，法兰克与维京详情带参进阵容且后退恢复焦点', async ({ page, openHash }) => {
  await openHash('/', { ready: '#home [data-testid="home-catalog"]', viewport: { width: 1280, height: 900 } });
  await page.locator('.home-quick-card[data-k="formations"]').click();
  await expect(page).toHaveURL(/#\/formations$/);
  await expect(page.locator('[data-testid="formations-page"]')).toBeVisible();

  for (const en of ['Franks', 'Vikings'] as const) {
    await openHash(`/civ/${en}`, { ready: '#detail h1', viewport: { width: 1280, height: 900 } });
    const tool = page.getByTestId('civ-tool-formations');
    await expect(tool).toHaveAttribute('href', `#/formations?civ=${en}`);
    await tool.scrollIntoViewIfNeeded();
    await tool.click();
    await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=${en}`));
    await expect(page.locator('[data-testid="formations-result"]')).toBeVisible({ timeout: 20_000 });
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`#\\/civ\\/${en}$`));
    await expect(page.getByTestId('civ-tool-formations')).toBeFocused({ timeout: 10_000 });
  }
});

test('56 文明详情在双宽精确保留 8 个核心操作链接且零旧对比入口', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  expect(civs).toHaveLength(56);
  for (const width of [1280, 390] as const) {
    await page.setViewportSize({ width, height: 900 });
    for (const civ of civs) {
      const en = civ.en;
      await openHash(`/civ/${en}`, { ready: '#detail h1' });
      await expect(page.locator('#detail h1')).toContainText(en);
      await expectNoRetiredCompareLinks(page, '#detail', `${en} @${width}`);
      for (const removed of ['civ-head-compare', 'civ-profile-tool-compare', 'civ-tool-compare']) {
        await expect(page.getByTestId(removed), `${en} ${removed}`).toHaveCount(0);
      }
      const expected = [
        ['civ-head-techtree', `#/civ/${en}#techtree`],
        ['civ-profile-tool-builds', `#/sandbox?civ=${en}`],
        ['civ-profile-tool-production', `#/production?civ=${en}`],
        ['civ-profile-tool-train-total', `#/production?mode=train-total&civ=${en}`],
        ['civ-tool-builds', `#/sandbox?civ=${en}`],
        ['civ-tool-production', `#/production?civ=${en}`],
        ['civ-tool-train-total', `#/production?mode=train-total&civ=${en}`],
        ['civ-tool-formations', `#/formations?civ=${en}`],
      ] as const;
      for (const [testId, href] of expected) {
        const link = page.getByTestId(testId);
        await expect(link, `${en} ${testId}`).toHaveCount(1);
        await expect(link, `${en} ${testId} href`).toHaveAttribute('href', href);
      }
    }
  }
});

async function tabToFeudalExpandButton(page: Page): Promise<number> {
  for (let presses = 1; presses <= 170; presses++) {
    await page.keyboard.press('Tab');
    const reached = await page.evaluate(() => {
      const el = document.activeElement;
      if (!(el instanceof HTMLElement) || !el.classList.contains('dash-expand-btn')) return false;
      return el.closest('#dash-age-windows .dash-subcard')?.querySelector('h3')?.textContent?.trim() === '封建早发力';
    });
    if (reached) return presses;
  }
  throw new Error('连续 Tab 未到达封建早发力展开按钮');
}

async function measureExpandButtonHitTarget(button: Locator) {
  return button.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const headerBottom = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
    const x = rect.left + rect.width / 2;
    const hits = [rect.top + 2, rect.top + rect.height / 2, rect.bottom - 2].map((y) => {
      const hit = document.elementFromPoint(x, y);
      return {
        x,
        y,
        tag: hit?.tagName ?? '',
        inButton: Boolean(hit && (hit === el || el.contains(hit))),
        inHeader: Boolean(hit?.closest('header.topbar')),
      };
    });
    return {
      top: rect.top,
      bottom: rect.bottom,
      headerBottom,
      innerHeight: window.innerHeight,
      hits,
      ok: rect.top >= headerBottom && rect.bottom <= window.innerHeight && hits.every((hit) => hit.inButton && !hit.inHeader),
    };
  });
}

async function expectExpandButtonVisibleHitTarget(button: Locator, label: string) {
  const measure = () => measureExpandButtonHitTarget(button);
  await expect.poll(async () => (await measure()).ok, `${label}：收起按钮须完整露出且上中下命中自身`).toBe(true);
  const final = await measure();
  expect(final.top, `${label} top 不得被吸顶顶栏覆盖`).toBeGreaterThanOrEqual(final.headerBottom);
  expect(final.bottom, `${label} bottom 不得超出视口`).toBeLessThanOrEqual(final.innerHeight);
  for (const hit of final.hits) {
    expect(hit.inButton, `${label} y=${hit.y} 应命中按钮或其子元素，实际 ${hit.tag}`).toBe(true);
    expect(hit.inHeader, `${label} y=${hit.y} 不得命中吸顶顶栏`).toBe(false);
  }
}

async function expectDashboardClean(page: Page, label: string) {
  await expectNoRetiredCompareLinks(page, '#dashboard', label);
  const text = await page.locator('#dashboard').innerText();
  expect(text, label).not.toContain('去对比');
  expect(text, label).not.toContain('双文明雷达');
}

test('1v1 数据看板 6 专题与海战/缺金 3 时代在双宽含隐藏 DOM 零旧对比链接', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  for (const width of [1280, 390] as const) {
    await page.setViewportSize({ width, height: 900 });

    await openHash('/dashboard', { ready: '#dash-age-windows' });
    await expect(page.locator('#dash-age-windows .dash-mini-ranking li').first()).toBeVisible();
    await expectDashboardClean(page, `land windows ${width}`);

    await openHash('/dashboard?theater=naval', { ready: '#dash-naval' });
    for (const age of ['帝王', '城堡', '封建'] as const) {
      await page.locator('.dash-age-control').getByRole('radio', { name: age, exact: true }).click();
      await expect(
        page.locator(width <= 720 ? '#dash-naval .dash-mobile-list > li:visible' : '#dash-naval .dash-table tbody tr[data-en]:visible').first(),
      ).toBeVisible({
        timeout: 15_000,
      });
      await expectDashboardClean(page, `naval ${age} ${width}`);
    }

    await openHash('/dashboard?tab=nogold', { ready: '#dash-scissors' });
    for (const age of ['帝王', '城堡', '封建'] as const) {
      await page.locator('#dash-scissors .dash-filter-row .agep-inline').getByRole('radio', { name: age, exact: true }).click();
      await expect(
        page.locator(width <= 720 ? '#dash-scissors .dash-mobile-list > li:visible' : '#dash-scissors .dash-table tbody tr[data-en]:visible').first(),
      ).toBeVisible({ timeout: 15_000 });
      await expectDashboardClean(page, `nogold ${age} ${width}`);
    }

    for (const [route, ready] of [
      ['/dashboard?tab=ceilings', '#thresholds-range'],
      ['/dashboard?tab=early', '#thresholds-early'],
      ['/dashboard?tab=economy', '#dash-econ-resources'],
      ['/dashboard?tab=combat', '#dash-combat-breakpoints'],
    ] as const) {
      await openHash(route, { ready });
      await expectDashboardClean(page, `${route} ${width}`);
    }
  }
});

test('看板键盘展开收起回焦、文明链接后退回焦与失败重试回标题焦点', async ({ page, openHash }) => {
  test.setTimeout(160_000);
  for (const width of [1280, 390] as const) {
    const height = width === 390 ? 844 : 900;
    await openHash('/dashboard', { ready: '#dash-age-windows', viewport: { width, height } });
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      window.scrollTo(0, 0);
    });
    const feudal = page.locator('#dash-age-windows .dash-subcard').first();
    const expand = feudal.locator('.dash-expand-btn');
    const beforeCount = await feudal
      .locator('.dash-mini-ranking > li')
      .evaluateAll((nodes) => nodes.filter((node) => node.getBoundingClientRect().height > 0).length);

    await tabToFeudalExpandButton(page);
    await expect(expand).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(feudal.locator('.dash-mini-ranking > li').nth(beforeCount)).toBeVisible();
    const expectedKey = await feudal.locator('.dash-mini-ranking > li').nth(beforeCount).locator('a.dash-civ-link').getAttribute('data-dash-civ-key');
    expect(expectedKey).toMatch(/^feudal:/);
    await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('data-dash-civ-key') ?? '')).toBe(expectedKey);

    await tabToFeudalExpandButton(page);
    await expect(expand).toBeFocused();
    await expect(expand).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Enter');
    await expect(expand).toBeFocused();
    await expect(expand).toHaveAttribute('aria-expanded', 'false');
    await expectExpandButtonVisibleHitTarget(expand, `封建早发力收起 @${width}`);
    expect(
      await feudal.locator('.dash-mini-ranking > li').evaluateAll((nodes) => nodes.filter((node) => node.getBoundingClientRect().height > 0).length),
      `收起后可见行数 @${width}`,
    ).toBe(beforeCount);
  }

  await openHash('/dashboard', { ready: '#dash-age-windows', viewport: { width: 1280, height: 900 } });
  const cumans = page.locator('[data-dash-civ-key="feudal:Cumans"]').first();
  await expect(cumans).toBeVisible();
  await cumans.click();
  await expect(page.locator('#detail h1')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#dash-age-windows')).toBeVisible();
  await expect(page.locator('[data-dash-civ-key="feudal:Cumans"]').first()).toBeFocused({ timeout: 10_000 });
});

test.describe('看板失败恢复（允许预期资源 404）', () => {
  test.use({ allowConsoleErrors: true });

  test('看板陆战切片失败重试成功后焦点回到节标题', async ({ page }) => {
    let fail = true;
    await page.route(/civ_evaluation-[^/]*\.json(?:\?.*)?$/, async (route) => {
      if (fail) await route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not Found' });
      else await route.continue();
    });
    await page.goto('./#/dashboard');
    const retry = page.getByRole('button', { name: '重新加载', exact: true }).first();
    await expect(retry).toBeVisible({ timeout: 15_000 });
    fail = false;
    await retry.click();
    await expect(page.locator('#dash-age-windows .dash-mini-ranking li').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('#dash-age-windows-title')).toBeFocused({ timeout: 10_000 });
  });
});
