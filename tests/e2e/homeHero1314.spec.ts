import { statSync } from 'node:fs';
import { expect, test, type Page, type Response } from '@playwright/test';

const HERO_PATH_RE = /\/img\/atmosphere\/home-hero\.webp(?:\?|$)/;
const MAX_HERO_BYTES = 150 * 1024;

function watchPage(page: Page) {
  const errors: string[] = [];
  const heroResponses: Response[] = [];
  const externalBad: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('response', (response) => {
    if (HERO_PATH_RE.test(response.url())) heroResponses.push(response);
    const host = new URL(response.url()).host;
    const pageHost = new URL(page.url()).host;
    if (host !== pageHost && /\.(woff2?|png|jpe?g|webp|avif)(?:\?|$)/i.test(response.url())) externalBad.push(response.url());
  });
  return { errors, heroResponses, externalBad };
}

async function openHome(page: Page, theme: 'light' | 'dark', width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
  const tracker = watchPage(page);
  await page.goto('./#/');
  await expect(page.locator('#home')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return tracker;
}

async function expectHeroImage(page: Page, heroResponses: Response[]) {
  const art = page.locator('.home-mast-art');
  await expect(art).toBeVisible();
  await expect(art).toHaveAttribute('alt', '');
  await expect(art).toHaveAttribute('width', '1376');
  await expect(art).toHaveAttribute('height', '768');
  await expect(art).toHaveAttribute('decoding', 'async');
  await expect(art).toHaveAttribute('fetchpriority', 'high');
  await expect
    .poll(async () =>
      art.evaluate((el) => ({
        complete: (el as HTMLImageElement).complete,
        naturalWidth: (el as HTMLImageElement).naturalWidth,
        naturalHeight: (el as HTMLImageElement).naturalHeight,
      })),
    )
    .toEqual({ complete: true, naturalWidth: 1376, naturalHeight: 768 });
  if (heroResponses.length > 0) {
    expect(heroResponses.some((response) => response.status() === 200)).toBe(true);
    for (const response of heroResponses) expect(new URL(response.url()).origin).toBe(new URL(page.url()).origin);
  }
}

for (const theme of ['light', 'dark'] as const) {
  test(`#1314 桌面 1280×900 ${theme}：Hero 图像、逐字文案、双 CTA 与动态统计完整`, async ({ page }) => {
    const { errors, heroResponses, externalBad } = await openHome(page, theme, 1280, 900);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expectHeroImage(page, heroResponses);
    await expect(page.locator('.home-kicker')).toHaveText('1V1 资料与计算 · AGE OF EMPIRES II: DE');
    await expect(page.locator('#site-title')).toHaveText('帝国时代 II 分析器');
    await expect(page.locator('.home-lede')).toHaveText(
      '基于决定版固定 .dat 数据的 1v1 资料库与模拟推演台。查文明与兵种，用沙盘做单变量 A/B 对照，算战斗对抗与产能费用。',
    );
    await expect(page.getByRole('link', { name: /探索文明百科/ })).toHaveAttribute('href', '#/civs');
    await expect(page.getByRole('link', { name: /进入沙盘推演/ })).toHaveAttribute('href', '#/sandbox');
    await expect(page.getByRole('link', { name: /单位 PK 模拟/ })).toHaveAttribute('href', '#/duel');
    await expect(page.locator('.home-data-note')).toContainText('当前数据版本：DE ');
    await expect(page.locator('.home-data-note')).toContainText('免费开源 · 静态数据离线可用');
    await expect(page.locator('.home-stat dt')).toHaveText(['决定版文明', '作战单位家族', '可研科技项', '游戏建筑']);
    const values = await page.locator('.home-stat dd').allTextContents();
    expect(values).toHaveLength(4);
    for (const value of values) {
      expect(value).toMatch(/^\d+$/);
      expect(Number(value)).toBeGreaterThan(0);
    }
    expect(statSync('public/img/atmosphere/home-hero.webp').size).toBeLessThanOrEqual(MAX_HERO_BYTES);
    expect(externalBad).toEqual([]);
    expect(errors).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

for (const width of [360, 390] as const) {
  for (const theme of ['light', 'dark'] as const) {
    test(`#1314 窄屏 ${width}×844 ${theme}：右焦构图、零横向溢出、字号与 .num/.nw 合规`, async ({ page }) => {
      const { errors } = await openHome(page, theme, width, 844);
      await expectHeroImage(page, []);
      const objectPosition = await page.locator('.home-mast-art').evaluate((el) => getComputedStyle(el).objectPosition);
      expect(parseFloat(objectPosition)).toBeGreaterThan(50);
      expect(
        await page.locator('#home .num').evaluateAll((items) =>
          items.every((item) => {
            const range = document.createRange();
            range.selectNodeContents(item);
            return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size <= 1;
          }),
        ),
      ).toBe(true);
      const tooSmall = await page.locator('#home').evaluate((root) =>
        [...root.querySelectorAll('*')].flatMap((el) => {
          const style = getComputedStyle(el);
          const text = [...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim());
          return text && parseFloat(style.fontSize) < 12 ? [`${el.tagName}.${el.className}:${style.fontSize}`] : [];
        }),
      );
      expect(tooSmall).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect(errors).toEqual([]);
    });
  }
}

test('#1314 图片加载失败降级：无运行时错误、Hero 高度不塌陷且 CTA 仍可导航', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/img/atmosphere/home-hero.webp', (route) => route.abort());
  await page.goto('./#/');
  await expect(page.locator('#home')).toBeVisible();
  await expect(page.locator('.home-mast')).toBeVisible();
  const height = await page.locator('.home-mast').evaluate((el) => el.getBoundingClientRect().height);
  expect(height).toBeGreaterThanOrEqual(400);
  await expect.poll(async () => page.locator('.home-mast-art').count()).toBe(0);
  await page.getByRole('link', { name: /单位 PK 模拟/ }).click();
  await expect(page).toHaveURL(/#\/duel/);
  expect(errors).toEqual([]);
});
