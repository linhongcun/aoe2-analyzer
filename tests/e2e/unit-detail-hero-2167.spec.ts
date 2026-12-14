import AxeBuilder from '@axe-core/playwright';
import { expectNoHorizontalOverflow, expectUnobscured44Targets, expect, test, type Page } from './fixtures';

type ThemeName = 'light' | 'dark';
type Viewport = { width: number; height: number };
type Rect = { top: number; right: number; bottom: number; left: number; width: number; height: number };
type HeroMeasure = {
  card: Rect;
  main: Rect;
  stats: Rect;
  decorativeLayers: number;
};

const samples = [
  { id: 77, zh: '长剑士', route: '/unit/77' },
  { id: 359, zh: '长戟兵', route: '/unit/359' },
] as const;
const matrix: readonly Viewport[] = [
  { width: 390, height: 844 },
  { width: 720, height: 900 },
  { width: 721, height: 900 },
  { width: 768, height: 900 },
  { width: 900, height: 900 },
  { width: 901, height: 900 },
  { width: 1280, height: 900 },
];
const themes: readonly ThemeName[] = ['light', 'dark'];
const stateWidths = [390, 721, 900, 901, 1280] as const;

async function measureHero(page: Page): Promise<HeroMeasure> {
  return page.evaluate(async () => {
    const cardEl = document.querySelector<HTMLElement>('#unit .dh-hero-body');
    if (!cardEl) throw new Error('缺少单位身份内容卡');
    await document.fonts.ready;
    const read = (): HeroMeasure => {
      const rect = (el: Element) => {
        const r = el.getBoundingClientRect();
        return { top: r.top, right: r.right, bottom: r.bottom, left: r.left, width: r.width, height: r.height };
      };
      return {
        card: rect(cardEl),
        main: rect(document.querySelector('#unit .dh-main')!),
        stats: rect(document.querySelector('#unit .ud-hero-stats')!),
        decorativeLayers: document.querySelectorAll('#unit .dh-hero-bg, #unit .dh-hero-art, #unit .dh-hero-pattern, #unit .dh-hero-scrim').length,
      };
    };
    const same = (a: HeroMeasure, b: HeroMeasure) =>
      (['card', 'main', 'stats'] as const).every((key) =>
        (['top', 'right', 'bottom', 'left', 'width', 'height'] as const).every((field) => a[key][field] === b[key][field]),
      ) && a.decorativeLayers === b.decorativeLayers;
    let previous = read();
    for (let attempt = 0; attempt < 12; attempt += 1) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const current = read();
      if (same(previous, current)) return current;
      previous = current;
    }
    throw new Error('身份卡布局连续两帧未稳定');
  });
}

async function expectMeasuredContentCard(page: Page, sample: (typeof samples)[number], viewport: Viewport): Promise<HeroMeasure> {
  const measure = await measureHero(page);
  const label = `${sample.zh} ${viewport.width}px`;
  expect(measure.decorativeLayers, `${label} 零装饰图层`).toBe(0);
  expect(measure.card.width, `${label} 内容卡可见`).toBeGreaterThan(0);
  expect(measure.card.height, `${label} 内容由卡片承载`).toBeGreaterThan(44);
  if (viewport.width <= 900) expect(measure.stats.top, `${label} 概要第二行`).toBeGreaterThanOrEqual(measure.main.bottom - 0.5);
  else expect(measure.stats.top, `${label} 桌面概要在卡内`).toBeGreaterThanOrEqual(measure.card.top - 0.5);
  await expectNoHorizontalOverflow(page, `${label} 页面零横溢`);
  return measure;
}

async function expectShareCopyJourney(page: Page, sample: (typeof samples)[number]): Promise<void> {
  const context = page.context();
  await expectUnobscured44Targets(page.locator('.dh-hero .ud-tags a.ud-tag'), `${sample.zh} 身份卡标签可点`);
  const share = page.locator('[data-t="unit-share-card"]');
  const copy = share.getByRole('button', { name: /复制链接|链接已复制/ });
  await copy.scrollIntoViewIfNeeded();
  await copy.click();
  await expect(copy).toHaveText('链接已复制');
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  expect(new URL(clip).pathname.endsWith(`/unit/${sample.id}/`), `${sample.zh} 分享地址`).toBe(true);
  const response = await context.request.get(clip);
  expect(response.status(), `${sample.zh} 分享地址 HTTP 状态`).toBe(200);
}

async function expectHeroAxe(page: Page, label: string): Promise<void> {
  const result = await new AxeBuilder({ page }).include('#unit .dh-hero').withRules(['color-contrast']).analyze();
  expect(
    result.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 5) })),
    `${label} 身份卡文字 Axe AA`,
  ).toEqual([]);
}

test.describe('两单位七宽双主题纯内容卡与同源分享复制', () => {
  for (const sample of samples) {
    for (const theme of themes) {
      test(`${sample.zh} ${theme} 七宽布局稳定与分享复制`, async ({ page, context, openHash }) => {
        test.setTimeout(240_000);
        await context.grantPermissions(['clipboard-read', 'clipboard-write']);
        await openHash(sample.route, { ready: '#unit h1', viewport: matrix[0], theme, waitFonts: true });
        for (const viewport of matrix) {
          await page.setViewportSize(viewport);
          const measure = await expectMeasuredContentCard(page, sample, viewport);
          expect(measure.card.width).toBeGreaterThan(0);
          await expectHeroAxe(page, `${sample.zh} ${viewport.width}px ${theme}`);
        }
        await expectShareCopyJourney(page, sample);

        await openHash(sample.route, { ready: '#unit h1', viewport: { width: 720, height: 900 }, theme, waitFonts: true });
        const sign = async (viewport: Viewport) => {
          await page.setViewportSize(viewport);
          const m = await measureHero(page);
          return { card: m.card, main: m.main, stats: m.stats };
        };
        const a720 = await sign({ width: 720, height: 900 });
        await sign({ width: 721, height: 900 });
        expect(await sign({ width: 720, height: 900 }), '720-721-720 布局一致').toEqual(a720);
        const a900 = await sign({ width: 900, height: 900 });
        await sign({ width: 901, height: 900 });
        expect(await sign({ width: 900, height: 900 }), '900-901-900 布局一致').toEqual(a900);
      });
    }
  }
});

test.describe('撤图后卡高与零旧装饰图请求', () => {
  test.use({ allowConsoleErrors: true });

  for (const sample of samples) {
    for (const theme of themes) {
      test(`${sample.zh} ${theme} 无旧图请求 390/721/900`, async ({ page, context, openHash }) => {
        test.setTimeout(180_000);
        const retiredRequests: string[] = [];
        page.on('request', (request) => {
          if (request.url().includes('/img/atmosphere/')) retiredRequests.push(request.url());
        });
        const cdp = await context.newCDPSession(page);
        await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
        await openHash(sample.route, { ready: '#unit h1', viewport: { width: 390, height: 844 }, theme, waitFonts: true });
        for (const width of [390, 721, 900] as const) {
          await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
          const measured = await measureHero(page);
          expect(measured.decorativeLayers).toBe(0);
          expect(measured.card.height).toBeGreaterThan(44);
          await expect(page.locator('#unit h1')).toContainText(sample.zh);
        }
        expect(retiredRequests).toEqual([]);
      });
    }
  }
});

test.describe('分享区剪贴板拒绝回退与恢复', () => {
  for (const sample of samples) {
    for (const theme of themes) {
      test(`${sample.zh} ${theme} 拒绝写入与恢复`, async ({ page, context, openHash }) => {
        test.setTimeout(180_000);
        await context.grantPermissions(['clipboard-read', 'clipboard-write']);
        await page.addInitScript(() => {
          const original = navigator.clipboard.writeText.bind(navigator.clipboard);
          Object.defineProperty(navigator.clipboard, 'writeText', {
            configurable: true,
            value: (text: string) => {
              if ((window as unknown as { __denyClipboard?: boolean }).__denyClipboard) {
                return Promise.reject(new DOMException('denied by test', 'NotAllowedError'));
              }
              return original(text);
            },
          });
        });
        await openHash(sample.route, { ready: '[data-t="unit-share-card"]', viewport: { width: 390, height: 844 }, theme, waitFonts: true });
        for (const width of stateWidths) {
          await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
          await page.evaluate(() => {
            (window as unknown as { __denyClipboard?: boolean }).__denyClipboard = true;
          });
          const share = page.locator('[data-t="unit-share-card"]');
          const copy = share.getByRole('button', { name: /复制链接|链接已复制/ });
          await copy.scrollIntoViewIfNeeded();
          await copy.click();
          await expect(share.locator('[data-t="share-copy-failure"]')).toBeVisible();
          await expect(share.locator(`a[href*="/unit/${sample.id}"]`)).toBeVisible();

          await page.evaluate(() => {
            (window as unknown as { __denyClipboard?: boolean }).__denyClipboard = false;
          });
          await copy.click();
          await expect(share.locator('[data-t="share-copy-failure"]')).toHaveCount(0);
          await expect(copy).toHaveText('链接已复制');
        }
      });
    }
  }
});

test('长矛兵说明与长标题实际边界抽查', async ({ page, openHash }) => {
  await openHash('/unit/93', { ready: '#unit h1', viewport: { width: 721, height: 900 }, theme: 'dark', waitFonts: true });
  const kicker = page.locator('#unit .dh-hero .dh-main > .ud-kicker');
  await expect(kicker).toContainText('通常在封建时代可用；亚美尼亚可在黑暗时代训练长矛兵。');
  await expectHeroAxe(page, '长矛兵 721px dark');

  await openHash('/unit/2584', { ready: '#unit h1', viewport: { width: 721, height: 900 }, theme: 'dark', waitFonts: true });
  const h1 = page.locator('#unit h1');
  const title = await h1.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return {
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      bottom: r.bottom,
      cardBottom: document.querySelector('.dh-hero-body')!.getBoundingClientRect().bottom,
    };
  });
  expect(title.scrollWidth).toBeLessThanOrEqual(title.clientWidth + 1);
  expect(title.bottom).toBeLessThanOrEqual(title.cardBottom + 0.5);
  await expectHeroAxe(page, '长标题 721px dark');
});
