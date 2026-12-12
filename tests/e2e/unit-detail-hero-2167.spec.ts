import AxeBuilder from '@axe-core/playwright';
import { expectNoHorizontalOverflow, expectUnobscured44Targets, expect, test, type Page } from './fixtures';

type ThemeName = 'light' | 'dark';
type Viewport = { width: number; height: number };
type Rect = { top: number; right: number; bottom: number; left: number; width: number; height: number };
type HeroMeasure = {
  card: Rect;
  main: Rect;
  actions: Rect;
  copy: Rect;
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
        actions: rect(document.querySelector('#unit .dh-actions')!),
        copy: rect(document.querySelector('#unit .detail-copy-button')!),
        decorativeLayers: document.querySelectorAll('#unit .dh-hero-bg, #unit .dh-hero-art, #unit .dh-hero-pattern, #unit .dh-hero-scrim').length,
      };
    };
    const same = (a: HeroMeasure, b: HeroMeasure) =>
      (['card', 'main', 'actions', 'copy'] as const).every((key) =>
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
  if (viewport.width <= 900) expect(measure.actions.top, `${label} 操作第二行`).toBeGreaterThanOrEqual(measure.main.bottom - 0.5);
  else expect(measure.copy.top, `${label} 桌面操作在卡内`).toBeGreaterThanOrEqual(measure.card.top - 0.5);
  await expectNoHorizontalOverflow(page, `${label} 页面零横溢`);
  return measure;
}

async function expectCopyJourney(page: Page, sample: (typeof samples)[number], theme: ThemeName): Promise<void> {
  const context = page.context();
  const copy = page.locator('.dh-actions .detail-copy-button');
  const building = page.locator('.dh-hero .ud-tags a.ud-tag').first();
  await expectUnobscured44Targets(page.locator('.dh-hero .ud-tags a.ud-tag, .dh-actions .detail-copy-button'), `${sample.zh} 卡内连续可点`);
  const centerHit = await copy.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return Boolean(hit && (hit === el || el.contains(hit)));
  });
  expect(centerHit, `${sample.zh} 复制中心命中`).toBe(true);
  await building.focus();
  await page.keyboard.press('Tab');
  await expect(copy).toBeFocused();
  const focus = await copy.evaluate((el) => {
    const style = getComputedStyle(el);
    return { width: Number.parseFloat(style.outlineWidth), style: style.outlineStyle, offset: Number.parseFloat(style.outlineOffset) };
  });
  expect(focus).toEqual({ width: 2, style: 'solid', offset: 2 });
  await page.keyboard.press(theme === 'light' ? 'Enter' : ' ');
  await expect(copy.locator('[role="status"]')).toHaveText('链接已复制');
  let clip = await page.evaluate(() => navigator.clipboard.readText());
  expect(new URL(clip).pathname.endsWith(`/unit/${sample.id}/`), `${sample.zh} 键盘复制地址`).toBe(true);
  await page.keyboard.press('Shift+Tab');
  await expect(building).toBeFocused();
  await copy.click();
  await expect(copy.locator('[role="status"]')).toHaveText('链接已复制');
  clip = await page.evaluate(() => navigator.clipboard.readText());
  expect(new URL(clip).pathname.endsWith(`/unit/${sample.id}/`), `${sample.zh} 实点复制地址`).toBe(true);
  const response = await context.request.get(clip);
  expect(response.status(), `${sample.zh} 分享地址 HTTP 状态`).toBe(200);
  const opened = await context.newPage();
  try {
    await opened.goto(clip);
    await expect(opened.locator('#unit h1')).toContainText(sample.zh, { timeout: 15_000 });
  } finally {
    await opened.close();
  }
}

async function expectHeroAxe(page: Page, label: string): Promise<void> {
  const result = await new AxeBuilder({ page }).include('#unit .dh-hero').withRules(['color-contrast']).analyze();
  expect(
    result.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 5) })),
    `${label} 身份卡文字 Axe AA`,
  ).toEqual([]);
}

test.describe('2174 两单位七宽双主题纯内容卡与复制', () => {
  for (const sample of samples) {
    for (const theme of themes) {
      test(`${sample.zh} ${theme} 28 组中的 7 宽`, async ({ page, context, openHash }) => {
        test.setTimeout(240_000);
        await context.grantPermissions(['clipboard-read', 'clipboard-write']);
        await openHash(sample.route, { ready: '#unit h1', viewport: matrix[0], theme, waitFonts: true });
        for (const viewport of matrix) {
          await page.setViewportSize(viewport);
          const measure = await expectMeasuredContentCard(page, sample, viewport);
          expect(measure.card.width).toBeGreaterThan(0);
          await expectHeroAxe(page, `${sample.zh} ${viewport.width}px ${theme}`);
          await expectCopyJourney(page, sample, theme);
        }

        await openHash(sample.route, { ready: '#unit h1', viewport: { width: 720, height: 900 }, theme, waitFonts: true });
        const signatures = new Map<string, unknown>();
        const sign = async (viewport: Viewport) => {
          await page.setViewportSize(viewport);
          const m = await measureHero(page);
          return { card: m.card, main: m.main, actions: m.actions };
        };
        signatures.set('720-a', await sign({ width: 720, height: 900 }));
        await sign({ width: 721, height: 900 });
        signatures.set('720-b', await sign({ width: 720, height: 900 }));
        expect(signatures.get('720-b'), '720-721-720 布局一致').toEqual(signatures.get('720-a'));
        await sign({ width: 721, height: 900 });
        signatures.set('900-a', await sign({ width: 900, height: 900 }));
        await sign({ width: 901, height: 900 });
        signatures.set('900-b', await sign({ width: 900, height: 900 }));
        expect(signatures.get('900-b'), '900-901-900 布局一致').toEqual(signatures.get('900-a'));
      });
    }
  }
});

test.describe('2174 撤图后卡高与请求', () => {
  test.use({ allowConsoleErrors: true });

  for (const sample of samples) {
    for (const theme of themes) {
      test(`${sample.zh} ${theme} 无旧图请求 390/721/900`, async ({ page, context, openHash }) => {
        test.setTimeout(180_000);
        await context.grantPermissions(['clipboard-read', 'clipboard-write']);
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
          const copy = page.locator('.dh-actions .detail-copy-button');
          await copy.click();
          await expect(copy.locator('[role="status"]')).toHaveText('链接已复制');
          const clip = await page.evaluate(() => navigator.clipboard.readText());
          expect(new URL(clip).pathname.endsWith(`/unit/${sample.id}/`)).toBe(true);
        }
        expect(retiredRequests).toEqual([]);
      });
    }
  }
});

test.describe('2174 剪贴板拒绝回退', () => {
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
        await openHash(sample.route, { ready: '#unit h1', viewport: { width: 390, height: 844 }, theme, waitFonts: true });
        for (const width of stateWidths) {
          await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
          await page.evaluate(() => {
            (window as unknown as { __denyClipboard?: boolean }).__denyClipboard = true;
          });
          const copy = page.locator('.dh-actions .detail-copy-button');
          const fallback = page.locator('.dh-hero .detail-copy-fallback');
          const beforeCardH = await page.locator('#unit .dh-hero-body').evaluate((el) => el.getBoundingClientRect().height);
          await copy.click();
          await expect(fallback).toBeVisible();
          await expect(copy.locator('[role="status"]')).toHaveText('复制链接');
          await expect(fallback).toContainText('请复制页面链接');
          const layout = await page.evaluate(() => {
            const card = document.querySelector('#unit .dh-hero-body')!.getBoundingClientRect();
            const nav = document.querySelector('#unit nav.ud-jump')!.getBoundingClientRect();
            const fb = document.querySelector('#unit .detail-copy-fallback')!;
            const fbRect = fb.getBoundingClientRect();
            const overlap =
              Math.max(0, Math.min(fbRect.right, nav.right) - Math.max(fbRect.left, nav.left)) *
              Math.max(0, Math.min(fbRect.bottom, nav.bottom) - Math.max(fbRect.top, nav.top));
            return { position: getComputedStyle(fb).position, cardH: card.height, overlap, outsideBottom: fbRect.bottom - card.bottom };
          });
          expect(layout.position, `${sample.zh} ${width}px 回退参与自然排版`).toBe('static');
          expect(layout.cardH, `${sample.zh} ${width}px 身份卡自然增高`).toBeGreaterThan(beforeCardH + 5);
          expect(layout.overlap, `${sample.zh} ${width}px 不遮挡章节条`).toBe(0);
          expect(layout.outsideBottom, `${sample.zh} ${width}px 保持在内容卡内`).toBeLessThanOrEqual(1);
          const input = fallback.locator('input');
          await expect(input).toHaveAttribute('readonly', '');
          await page.keyboard.press('Tab');
          await expect(input).toBeFocused();
          const selection = await input.evaluate((el: HTMLInputElement) => ({
            start: el.selectionStart,
            end: el.selectionEnd,
            length: el.value.length,
            value: el.value,
            color: getComputedStyle(el.parentElement!).color,
            outlineColor: getComputedStyle(el).outlineColor,
          }));
          expect(selection.start).toBe(0);
          expect(selection.end).toBe(selection.length);
          expect(new URL(selection.value).pathname.endsWith(`/unit/${sample.id}/`)).toBe(true);
          const colors = await page.evaluate(() => {
            const probe = document.createElement('div');
            document.body.appendChild(probe);
            probe.style.color = 'var(--color-text)';
            const text = getComputedStyle(probe).color;
            probe.style.color = 'var(--color-focus)';
            const focus = getComputedStyle(probe).color;
            probe.remove();
            return { text, focus };
          });
          expect(selection.color, `${sample.zh} ${width}px 回退提示主题色`).toBe(colors.text);
          expect(selection.outlineColor, `${sample.zh} ${width}px 回退输入焦点色`).toBe(colors.focus);
          await page.evaluate(() => {
            (window as unknown as { __denyClipboard?: boolean }).__denyClipboard = false;
          });
          await copy.click();
          await expect(fallback).toHaveCount(0);
          await expect(copy.locator('[role="status"]')).toHaveText('链接已复制');
          const afterCardH = await page.locator('#unit .dh-hero-body').evaluate((el) => el.getBoundingClientRect().height);
          expect(Math.abs(afterCardH - beforeCardH), `${sample.zh} ${width}px 恢复后回到初始高度`).toBeLessThanOrEqual(1.5);
          const clip = await page.evaluate(() => navigator.clipboard.readText());
          expect(new URL(clip).pathname.endsWith(`/unit/${sample.id}/`)).toBe(true);
        }
      });
    }
  }
});

test('2174 长矛兵说明与长标题实际边界抽查', async ({ page, openHash }) => {
  await openHash('/unit/93', { ready: '#unit h1', viewport: { width: 721, height: 900 }, theme: 'dark', waitFonts: true });
  const kicker = page.locator('#unit .dh-hero .dh-main > .ud-kicker');
  await expect(kicker).toContainText('通常在封建时代可用；亚美尼亚可在黑暗时代训练长矛兵。');
  const style = await kicker.evaluate((el) => {
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return {
      backgroundImage: s.backgroundImage,
      radius: Number.parseFloat(s.borderTopLeftRadius),
      height: r.height,
      lineHeight: Number.parseFloat(s.lineHeight),
      width: r.width,
    };
  });
  expect(style.backgroundImage).toContain('72%');
  expect(style.radius).toBeGreaterThanOrEqual(4);
  expect(style.height).toBeLessThanOrEqual(style.lineHeight * 2 + 0.5);
  await expectHeroAxe(page, '长矛兵 721px dark');

  await openHash('/unit/2584', { ready: '#unit h1', viewport: { width: 721, height: 900 }, theme: 'dark', waitFonts: true });
  const h1 = page.locator('#unit h1');
  const title = await h1.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return {
      fontSize: Number.parseFloat(s.fontSize),
      width: r.width,
      height: r.height,
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      bottom: r.bottom,
      cardBottom: document.querySelector('.dh-hero-body')!.getBoundingClientRect().bottom,
    };
  });
  expect(title.fontSize).toBe(36);
  expect(title.scrollWidth).toBeLessThanOrEqual(title.clientWidth + 1);
  expect(title.bottom).toBeLessThanOrEqual(title.cardBottom + 0.5);
  await expectHeroAxe(page, '长标题 721px dark');
});
