import { createServer, type Server } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import type { Route } from '@playwright/test';
import { expect, test, type Page } from './fixtures';

test.use({ allowConsoleErrors: true });

const DIST = resolve('dist');
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
};

let server: Server;
let origin = '';

test.beforeAll(async () => {
  server = createServer((req, res) => {
    void (async () => {
      try {
        const url = new URL(req.url ?? '/', 'http://strict.local');
        const pathname = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
        const file = normalize(join(DIST, pathname));
        if (file !== DIST && !file.startsWith(`${DIST}${sep}`)) throw new Error('outside dist');
        const body = await readFile(file);
        res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
        res.end(body);
      } catch {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
        res.end('not found');
      }
    })();
  });
  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(0, '127.0.0.1', () => resolveListen());
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('strict static server missing port');
  origin = `http://127.0.0.1:${address.port}/`;
});

test.afterAll(async () => {
  await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
});

const ENTRY_RE = /\/assets\/index-[^/]+\.js(?:\?.*)?$/;
const CORE_RE = /\/assets\/core-[^/]+\.js(?:\?.*)?$/;
const MANUAL_COPY = '站点可能刚刚发布了新版本，或当前网络出现波动，导致页面资源未能拉取。请手动刷新页面以获取最新资源。';
const RETRIED_COPY = '站点可能刚刚发布了新版本，或当前网络出现波动，导致页面资源未能拉取。系统已自动尝试重新加载 1 次，仍未恢复。';

function hashUrl(hash: string): string {
  return `${origin}#${hash}`;
}

async function gotoHash(page: Page, hash: string): Promise<void> {
  await page.goto(hashUrl(hash), { waitUntil: 'load' });
}

async function fulfill503(route: Route): Promise<void> {
  await route.fulfill({
    status: 503,
    contentType: 'text/html; charset=utf-8',
    headers: { 'cache-control': 'no-store', 'retry-after': '0', 'x-cache': 'MISS' },
    body: '<!doctype html><title>upstream 503</title>',
  });
}

async function primeTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
}

async function disableSessionStorage(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'sessionStorage', {
      configurable: true,
      get() {
        throw new DOMException('session storage disabled', 'SecurityError');
      },
    });
  });
}

function uncaughtPageErrors(pageErrors: string[]): string[] {
  return pageErrors.filter((line) => line.startsWith('pageerror:'));
}

async function expectEntryRecovery(page: Page, hashPath: string, theme: 'light' | 'dark'): Promise<void> {
  const recovery = page.locator('[data-testid="error-recovery"]');
  await expect(recovery).toBeVisible({ timeout: 15_000 });
  await expect(recovery).toHaveAttribute('data-error-kind', 'chunk');
  await expect(recovery).toHaveAttribute('data-error-shell', 'standalone');
  await expect(recovery.locator('.er-badge')).toHaveText('站点资源加载失败');
  await expect(recovery.locator('.er-title')).toHaveText('站点已更新，或页面资源暂时无法加载');
  await expect(recovery.locator('.er-desc')).toHaveText(MANUAL_COPY);
  await expect(recovery.locator('.er-code')).toHaveText(hashPath);
  await expect(recovery.getByRole('button', { name: '刷新页面' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  expect(await page.locator('#root').evaluate((el) => el.innerHTML.length), '#root 不再空白').toBeGreaterThan(0);
}

async function expectRouteRecovery(page: Page, copy: string, theme: 'light' | 'dark'): Promise<void> {
  const recovery = page.locator('[data-testid="error-recovery"]');
  await expect(recovery).toBeVisible({ timeout: 15_000 });
  await expect(recovery).toHaveAttribute('data-error-kind', 'chunk');
  await expect(recovery).toHaveAttribute('data-error-shell', 'route');
  await expect(recovery.locator('.er-badge')).toHaveText('站点资源加载失败');
  await expect(recovery.locator('.er-title')).toHaveText('站点已更新，或页面资源暂时无法加载');
  await expect(recovery.locator('.er-desc')).toHaveText(copy);
  await expect(recovery.locator('.er-code')).toHaveText('#/building/82');
  await expect(recovery.getByRole('button', { name: '刷新页面' })).toBeVisible();
  await expect(recovery.getByRole('button', { name: '返回首页' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await expect(page.getByText('加载中…', { exact: true })).toHaveCount(0);
}

test('入口脚本首次 503 自动重载一次，上游恢复后地址与首页正常', async ({ page, pageErrors }) => {
  let entryRequests = 0;
  let failures = 0;
  await page.route(ENTRY_RE, async (route) => {
    entryRequests += 1;
    if (entryRequests === 1) {
      failures += 1;
      await fulfill503(route);
    } else await route.continue();
  });
  await gotoHash(page, '/');
  await expect(page.locator('#home [data-testid="home-catalog"]')).toBeVisible({ timeout: 15_000 });
  expect([entryRequests, failures], '入口脚本只在首次失败并精确自动重载一次').toEqual([2, 1]);
  expect(page.url()).toBe(hashUrl('/'));
  await expect(page.locator('[data-testid="error-recovery"]')).toHaveCount(0);
  expect(uncaughtPageErrors(pageErrors)).toEqual([]);
});

test('入口脚本连续 503 进入浅色静态恢复，手动刷新后恢复首页', async ({ page, pageErrors }) => {
  await primeTheme(page, 'light');
  let entryRequests = 0;
  let failing = true;
  await page.route(ENTRY_RE, async (route) => {
    entryRequests += 1;
    if (failing) await fulfill503(route);
    else await route.continue();
  });
  await gotoHash(page, '/');
  await expectEntryRecovery(page, '#/', 'light');
  expect(entryRequests, '首次自动重载一次后防循环，不继续整页重载').toBe(2);

  failing = false;
  await page.getByRole('button', { name: '刷新页面' }).click();
  await expect(page.locator('#home [data-testid="home-catalog"]')).toBeVisible({ timeout: 15_000 });
  expect(entryRequests).toBe(3);
  expect(page.url()).toBe(hashUrl('/'));
  expect(uncaughtPageErrors(pageErrors)).toEqual([]);
});

test('入口脚本 503 且会话存储禁用进入深色静态恢复，不先自动重载', async ({ page, pageErrors }) => {
  await primeTheme(page, 'dark');
  await disableSessionStorage(page);
  let entryRequests = 0;
  let failing = true;
  await page.route(ENTRY_RE, async (route) => {
    entryRequests += 1;
    if (failing) await fulfill503(route);
    else await route.continue();
  });
  await gotoHash(page, '/');
  await expectEntryRecovery(page, '#/', 'dark');
  expect(entryRequests, '会话存储不可用时不做自动重载').toBe(1);

  failing = false;
  await page.getByRole('button', { name: '刷新页面' }).click();
  await expect(page.locator('#home [data-testid="home-catalog"]')).toBeVisible({ timeout: 15_000 });
  expect(entryRequests).toBe(2);
  expect(uncaughtPageErrors(pageErrors)).toEqual([]);
});

test('入口正常加载不追加文档请求且零兜底闪现', async ({ page, pageErrors }) => {
  const documentRequests: string[] = [];
  page.on('request', (request) => {
    if (request.resourceType() === 'document') documentRequests.push(request.url());
  });
  await gotoHash(page, '/');
  await expect(page.locator('#home [data-testid="home-catalog"]')).toBeVisible({ timeout: 15_000 });
  expect(documentRequests, '正常路径只请求一次入口 HTML，不增加探针或额外文档请求').toHaveLength(1);
  await expect(page.locator('[data-testid="error-recovery"]')).toHaveCount(0);
  expect(uncaughtPageErrors(pageErrors)).toEqual([]);
});

test('建筑详情核心数据首次 503 自动重载一次并恢复城堡详情', async ({ page, pageErrors }) => {
  let coreRequests = 0;
  await page.route(CORE_RE, async (route) => {
    coreRequests += 1;
    if (coreRequests === 1) await fulfill503(route);
    else await route.continue();
  });
  await gotoHash(page, '/building/82');
  await expect(page.locator('#building h1')).toContainText('城堡', { timeout: 15_000 });
  expect(coreRequests, '核心数据首次失败后精确自动重载一次').toBe(2);
  expect(page.url()).toBe(hashUrl('/building/82'));
  await expect(page.locator('[data-testid="error-recovery"]')).toHaveCount(0);
  expect(uncaughtPageErrors(pageErrors)).toEqual([]);
});

test('建筑详情核心数据连续 503 进入浅色路由级恢复，刷新后恢复', async ({ page, pageErrors }) => {
  await primeTheme(page, 'light');
  let coreRequests = 0;
  let failing = true;
  await page.route(CORE_RE, async (route) => {
    coreRequests += 1;
    if (failing) await fulfill503(route);
    else await route.continue();
  });
  await gotoHash(page, '/building/82');
  await expectRouteRecovery(page, RETRIED_COPY, 'light');
  expect(coreRequests, '首次自动重载后防循环窗口内第二次失败').toBe(2);

  failing = false;
  await page.getByRole('button', { name: '刷新页面' }).click();
  await expect(page.locator('#building h1')).toContainText('城堡', { timeout: 15_000 });
  expect(coreRequests).toBe(3);
  expect(uncaughtPageErrors(pageErrors)).toEqual([]);
});

test('建筑详情核心数据 503 且会话存储禁用进入深色路由级恢复，返回首页再进入可恢复', async ({ page, pageErrors }) => {
  await primeTheme(page, 'dark');
  await disableSessionStorage(page);
  let coreRequests = 0;
  let failing = true;
  await page.route(CORE_RE, async (route) => {
    coreRequests += 1;
    if (failing) await fulfill503(route);
    else await route.continue();
  });
  await gotoHash(page, '/building/82');
  await expectRouteRecovery(page, MANUAL_COPY, 'dark');
  expect(coreRequests, '会话存储不可用时不做自动重载').toBe(1);

  await page.getByRole('button', { name: '返回首页' }).click();
  await expect(page.locator('#home [data-testid="home-catalog"]')).toBeVisible({ timeout: 15_000 });
  expect(new URL(page.url()).hash).toBe('#/');

  failing = false;
  await gotoHash(page, '/building/82');
  await expect(page.locator('#building h1')).toContainText('城堡', { timeout: 15_000 });
  expect(coreRequests, '失败不被永久缓存，返回首页再进入会重新请求').toBe(2);
  expect(uncaughtPageErrors(pageErrors)).toEqual([]);
});

test('核心数据 503 时首页与含反馈入口页面不升级，文明详情既有局部失败态不变', async ({ page, pageErrors }) => {
  let failing = true;
  await page.route(CORE_RE, async (route) => {
    if (failing) await fulfill503(route);
    else await route.continue();
  });

  await gotoHash(page, '/');
  await expect(page.locator('#home [data-testid="home-catalog"]')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('a[data-t="feedback"]').first()).toBeVisible();
  await expect(page.locator('[data-testid="error-recovery"]')).toHaveCount(0);

  await gotoHash(page, '/about-data');
  await expect(page.locator('main table.stat').first()).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('a[data-t="feedback"]').first()).toBeVisible();
  await expect(page.locator('[data-testid="error-recovery"]')).toHaveCount(0);

  await gotoHash(page, '/siege?unit=36');
  await expect(page.locator('[data-testid="siege-load-error"]')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('a[data-t="feedback"]').first()).toBeVisible();
  await expect(page.locator('[data-testid="error-recovery"]')).toHaveCount(0);

  await gotoHash(page, '/civ/Franks#kit');
  await expect(page.locator('.civ-core-error')).toContainText('兵种、科技和建筑加载失败。', { timeout: 15_000 });
  await expect(page.locator('[data-testid="error-recovery"]')).toHaveCount(0);

  failing = false;
  await page.getByRole('button', { name: '重新加载' }).click();
  await expect(page.locator('[data-testid="civ-unique-techs"] > a.kit-row').first()).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[data-testid="error-recovery"]')).toHaveCount(0);
  expect(uncaughtPageErrors(pageErrors)).toEqual([]);
});
