import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const EXPECTED_FAVICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
  <rect width="32" height="32" rx="6" fill="#a65a14"/>
  <g fill="#fff">
    <path d="M4 4 10 6 23 20 20 23 6 10Z"/>
    <path d="M28 4 26 10 12 23 9 20 22 6Z"/>
  </g>
  <g fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round">
    <path d="m7.5 18.5 6 6 M18.5 24.5l6-6"/>
    <path d="m10 22-5 5 m17-5 5 5"/>
  </g>
</svg>
`;

const PROJECT_SITE = new URL('https://linhongcun.github.io/aoe2-analyzer/');
const STATIC_PAGES = [
  { file: 'dist/index.html', path: '', og: 'og/default.png' },
  { file: 'dist/civ/Chinese/index.html', path: 'civ/Chinese/', og: 'og/civ-Chinese.png' },
  { file: 'dist/unit/5/index.html', path: 'unit/5/', og: 'og/default.png' },
] as const;

test('#30 图标精确匹配体验设计', () => {
  expect(readFileSync('public/favicon.svg', 'utf8')).toBe(EXPECTED_FAVICON);
  expect(readFileSync('dist/favicon.svg', 'utf8')).toBe(EXPECTED_FAVICON);
});

test('#30 首页和静态深链在 Pages 子路径解析 favicon，OG 与城堡图保持独立', () => {
  for (const entry of STATIC_PAGES) {
    const html = readFileSync(entry.file, 'utf8');
    const href = /<link rel="icon"[^>]*href="([^"]+)"/.exec(html)?.[1];
    expect(href).toBe('./favicon.svg');
    const pageUrl = new URL(entry.path, PROJECT_SITE);
    const baseHref = /<base href="([^"]+)"/.exec(html)?.[1] ?? './';
    const iconUrl = new URL(href!, new URL(baseHref, pageUrl));
    expect(iconUrl.pathname).toBe('/aoe2-analyzer/favicon.svg');
    const ogHref = /<meta property="og:image" content="([^"]+)"/.exec(html)?.[1];
    expect(new URL(ogHref!, pageUrl).pathname).toBe(new URL(entry.og, PROJECT_SITE).pathname);
    expect(new URL(ogHref!, pageUrl).pathname).not.toBe(iconUrl.pathname);
  }
  expect(existsSync('dist/img/buildings/7.webp')).toBe(true);
  expect(existsSync('dist/og/default.png')).toBe(true);
  expect(existsSync('dist/og/civ-Chinese.png')).toBe(true);
});

test('#30 SVG 请求正常，首页和静态深链无 404 或域名根 favicon 请求', async ({ page, baseURL }) => {
  const bad: string[] = [];
  const rootFaviconRequests: string[] = [];
  page.on('response', (response) => {
    if (response.status() >= 400) bad.push(`${response.status()} ${response.url()}`);
  });
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/favicon.ico') rootFaviconRequests.push(request.url());
  });
  const checkFavicon = async () => {
    const href = await page.locator('link[rel="icon"]').evaluate((link: HTMLLinkElement) => link.href);
    expect(href.startsWith(new URL('./', baseURL).href)).toBe(true);
    const response = await page.request.get(href);
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toContain('image/svg+xml');
  };

  await page.goto('./');
  await page.locator('#home').waitFor();
  await checkFavicon();
  await page.goto('./#/civs');
  await page.locator('#grid .card').first().waitFor();
  await checkFavicon();
  await page.goto('civ/Chinese/');
  await page.locator('#detail h1').waitFor();
  await checkFavicon();
  await page.goto('unit/5/');
  await page.locator('#unit h1').waitFor();
  await checkFavicon();

  await page.goto('./#/building/82');
  await expect(page.locator('#building h1')).toContainText('城堡');
  const castleIcon = page.locator('#building .bd-icon img');
  await expect(castleIcon).toHaveAttribute('src', /img\/buildings\/7\.webp$/);
  const castleResponse = await page.request.get(await castleIcon.evaluate((image: HTMLImageElement) => image.currentSrc));
  expect(castleResponse.status()).toBe(200);
  expect(castleResponse.headers()['content-type']).toContain('image/webp');
  expect(rootFaviconRequests).toEqual([]);
  expect(bad).toEqual([]);
});
