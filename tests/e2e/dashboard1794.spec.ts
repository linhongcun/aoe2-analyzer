import { expect, test, type Page } from '@playwright/test';

const errors = new WeakMap<Page, string[]>();
const evalRequests = new WeakMap<Page, string[]>();

test.beforeEach(({ page }) => {
  const list: string[] = [];
  const requests: string[] = [];
  errors.set(page, list);
  evalRequests.set(page, requests);
  page.on('pageerror', (error) => list.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') list.push(`console.error: ${message.text()}`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400) list.push(`http ${response.status()}: ${response.url()}`);
  });
  page.on('request', (request) => {
    if (/civ_evaluation[^/]*\.json/.test(request.url())) requests.push(request.url());
  });
});

test.afterEach(async ({ page }) => {
  expect(errors.get(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

async function open(page: Page, route = '/dashboard', viewport = { width: 1280, height: 900 }) {
  await page.setViewportSize(viewport);
  await page.goto(`./#${route}`, { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { level: 1, name: '1v1 数据看板' })).toBeVisible();
  await expect(page.locator('#dash-age-windows, #dash-naval').first()).toBeVisible();
}

test('issue 1794 dashboard windows: static shell, six tabs, cold land slices and zero naval or no-gold bytes', async ({ page, baseURL }) => {
  const response = await page.request.get(`${baseURL}dashboard/`);
  expect(response.status()).toBe(200);
  await open(page);
  await expect(page.locator('[role="tab"]')).toHaveCount(6);
  await expect(page.getByRole('tab', { name: '各时代强势' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#dash-age-windows')).toContainText('西西里');
  await expect(page.locator('#dash-polarization')).toContainText('葡萄牙');
  const urls = evalRequests.get(page)!;
  expect(urls.some((url) => url.includes('naval') || url.includes('_none'))).toBe(false);
  expect(urls.some((url) => /civ_evaluation(?:-[^/]*)?\.json/.test(url))).toBe(true);
  expect(urls.some((url) => url.includes('a3_full'))).toBe(true);
  expect(urls.some((url) => url.includes('a2_full'))).toBe(true);
});

test('issue 1794 dashboard windows: age cards, polarization samples, expansion and compare links stay deterministic', async ({ page }) => {
  await open(page);
  const age = page.locator('#dash-age-windows');
  await expect(age).toContainText('封建早发力');
  await expect(age).toContainText('城堡强势期');
  await expect(age).toContainText('后期大核');
  await age.getByRole('button', { name: /展开全部/ }).first().click();
  await expect(age.getByRole('button', { name: /收起/ }).first()).toBeVisible();
  await expect(age.getByRole('link', { name: '去对比' }).first()).toHaveAttribute('href', /compare\?a=/);

  const polar = page.locator('#dash-polarization');
  await expect(polar).toContainText('最没短板');
  await expect(polar).toContainText('最均衡');
  await expect(polar).toContainText('最偏科');
  await polar.getByRole('button', { name: /含无骑兵全/ }).click();
  await expect(polar).toContainText('无骑兵线');
  await polar.getByRole('button', { name: /7 项齐全/ }).click();
  await expect(polar).toContainText('葡萄牙');
});

test('issue 1794 dashboard windows: naval theater is lazy, URL-owned and can return to land', async ({ page }) => {
  await open(page);
  expect(evalRequests.get(page)!.some((url) => url.includes('naval'))).toBe(false);
  await page.getByRole('button', { name: '海战 6 项' }).click();
  await expect(page).toHaveURL(/tab=windows&theater=naval|theater=naval/);
  await expect(page.locator('#dash-naval')).toBeVisible();
  await expect(page.locator('#dash-naval')).toContainText('6 项均分');
  await expect.poll(() => evalRequests.get(page)!.some((url) => url.includes('naval_a4'))).toBe(true);
  expect(evalRequests.get(page)!.some((url) => url.includes('_none'))).toBe(false);
  await page.locator('#dash-naval').getByRole('button', { name: /展开全部/ }).click();
  await expect(page.locator('#dash-naval')).toContainText('收起');
  await page.getByRole('button', { name: '陆战 7 项' }).click();
  await expect(page).toHaveURL(/#\/dashboard$/);
  await expect(page.locator('#dash-age-windows')).toBeVisible();
});

test('issue 1794 dashboard windows: 360px cards keep actions and rankings readable without horizontal scrolling', async ({ page }) => {
  await open(page, '/dashboard', { width: 360, height: 760 });
  await expect(page.locator('#dash-age-windows .dash-mobile-list, #dash-age-windows .dash-mini-ranking').first()).toBeVisible();
  await expect(page.locator('#dash-polarization')).toContainText('最没短板');
  await page.getByRole('button', { name: '海战 6 项' }).click();
  await expect(page.locator('#dash-naval')).toBeVisible();
  await expect(page.locator('#dash-naval .dash-mobile-list')).toBeVisible();
});
