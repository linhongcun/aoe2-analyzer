// Runs only in the Release workflow against the deployed website, never in the normal local test suite.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium, expect } from '@playwright/test';

function argValue(flag) {
  const position = process.argv.indexOf(flag);
  return position >= 0 ? process.argv[position + 1] : undefined;
}
const site = new URL(argValue('--url') ?? process.env.RELEASE_SITE_URL ?? 'https://linhongcun.github.io/aoe2-analyzer/');
if (!site.pathname.endsWith('/')) site.pathname += '/';
const version = process.env.RELEASE_VERSION;
const sha = process.env.EXPECTED_DEPLOYED_SHA;
assert.match(version ?? '', /^v\d+\.\d+\.\d+$/);
assert.match(sha ?? '', /^[0-9a-f]{40}$/);
const check = expect.configure({ timeout: 15_000 });
const browser = await chromium.launch();
const errors = [];
let page;
try {
  const context = await browser.newContext();
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: site.origin });
  context.on('page', (opened) => {
    opened.on('pageerror', (error) => errors.push(error.message));
    opened.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
  });
  page = await context.newPage();
  const url = new URL(site);
  url.searchParams.set('_release_check', String(Date.now()));
  url.hash = '/duel';
  await page.goto(url.href);
  await check(page.locator('[data-t="footer-app-version"]').first()).toHaveText(version);
  const footer = await page.locator('[data-t="footer-build"]').first().textContent();
  const build = footer?.match(/[0-9a-f]{7,40}/)?.[0];
  assert.ok(build && sha.startsWith(build), 'Published footer must identify the successful main deployment');

  await check(page.locator('[data-testid="champi-presets"]')).toBeVisible();
  await page.locator('[data-testid="champi-presets"] summary.duel-champi-summary').click();
  const feudalCard = page.locator('[data-champi-preset="feudal"]');
  await feudalCard.getByRole('button', { name: /复制链接/ }).click();
  await check(feudalCard.getByRole('status')).toHaveText('参考对照链接已复制。');
  const copied = new URL(await page.evaluate(() => navigator.clipboard.readText()));
  assert.equal(copied.origin, site.origin);
  assert.equal(copied.pathname, new URL('duel/', site).pathname);
  assert.equal(copied.hash, '');
  assert.deepEqual([...copied.searchParams.keys()], ['a', 'b', 'm']);
  assert.equal(copied.searchParams.get('a'), '2588.Muisca.2.c');
  assert.equal(copied.searchParams.get('b'), '4.Franks.2.c');
  assert.equal(copied.searchParams.get('m'), '1');
  const fresh = await context.newPage();
  await fresh.goto(copied.href);
  await check(fresh.locator('#duel-res')).toBeVisible();
  await check(fresh.locator('[data-t="duel-compare-a"]')).toContainText('穆伊斯卡');
  await check(fresh.locator('[data-t="duel-compare-b"]')).toContainText('法兰克');
  await fresh.reload();
  await check(fresh.locator('#duel-res')).toBeVisible();
  await check(fresh.locator('[data-t="duel-compare-a"]')).toContainText('穆伊斯卡');
  await check(fresh.locator('[data-t="duel-compare-b"]')).toContainText('法兰克');
  await fresh.close();

  const retired = new URL(site);
  retired.searchParams.set('_release_check', String(Date.now()));
  retired.hash = '/compare?a=Franks&b=Britons';
  await page.goto(retired.href);
  await check(page.locator('#home')).toBeVisible();
  assert.equal(new URL(page.url()).hash, '#/', 'retired compare hash must replace to the clean home hash');
  for (const entityPath of ['compare', 'compare/']) {
    const response = await context.request.get(new URL(entityPath, site).href);
    assert.equal(response.status(), 404, `retired static entity page ${entityPath} must return HTTP 404`);
  }
  assert.deepEqual(errors, [], 'Published release smoke must have no browser errors');
  console.log(`Verified live ${version} at ${build}: Duel Champi static share, retired compare redirect and entity-page 404`);
} finally {
  if (page) {
    mkdirSync('test-results', { recursive: true });
    await page.screenshot({ path: 'test-results/release-online-smoke.png', fullPage: true }).catch(() => {});
  }
  await browser.close();
}
