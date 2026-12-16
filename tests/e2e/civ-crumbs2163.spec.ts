import AxeBuilder from '@axe-core/playwright';
import { expect, expectNoHorizontalOverflow, test, type Page } from './fixtures';

test.use({ hasTouch: true, isMobile: true, deviceScaleFactor: 1 });

const widths = [360, 375, 390] as const;
const themes = ['light', 'dark'] as const;
type Theme = (typeof themes)[number];
type TapRecord = {
  type: string;
  trusted?: boolean;
  target?: string | null;
  actionable?: string | null;
  text?: string | null;
  detail?: string;
};

const crumbTargets = [
  { index: 0, name: '首页', hash: '#/', ready: '#home #site-title' },
  { index: 1, name: '文明', hash: '#/civs', ready: '#list #q' },
] as const;

async function prepareTouchPage(page: Page, theme: Theme, events?: TapRecord[]) {
  await page.addInitScript((t) => {
    try {
      localStorage.setItem('aoe2-theme', t);
    } catch {
      void 0;
    }
  }, theme);
  if (events) {
    await page.exposeFunction('recordCivCrumb2163', (event: TapRecord) => events.push(event));
    await page.addInitScript(() => {
      const win = window as unknown as { recordCivCrumb2163?: (event: TapRecord) => void };
      const describe = (el: Element | null) => {
        if (!el) return null;
        const cls = typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().replace(/\s+/g, '.')}` : '';
        return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${cls}`;
      };
      for (const type of ['pointerdown', 'click']) {
        window.addEventListener(
          type,
          (event) => {
            const target = event.target instanceof Element ? event.target : null;
            const actionable = target?.closest('a,button') ?? null;
            win.recordCivCrumb2163?.({
              type,
              trusted: event.isTrusted,
              target: describe(target),
              actionable: describe(actionable),
              text: actionable?.textContent?.trim() ?? null,
            });
          },
          true,
        );
      }
      const observer = new MutationObserver((mutations) => {
        for (const mutation of mutations) {
          if (mutation.type === 'attributes' && mutation.target instanceof HTMLElement && mutation.target.id === 'civ-head-switch') {
            win.recordCivCrumb2163?.({ type: 'picker-aria', detail: mutation.target.getAttribute('aria-expanded') ?? '' });
          }
          for (const node of mutation.addedNodes) {
            if (node instanceof Element && (node.matches('.cp-panel') || node.querySelector('.cp-panel')))
              win.recordCivCrumb2163?.({ type: 'picker-inserted' });
          }
        }
      });
      observer.observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-expanded'] });
    });
  }
}

async function openCivFresh(page: Page, en: string) {
  const target = `./#/civ/${en}`;
  if (page.url().startsWith('http')) {
    await page.goto(target, { waitUntil: 'networkidle' });
    await page.reload({ waitUntil: 'networkidle' });
  } else {
    await page.goto(target, { waitUntil: 'networkidle' });
  }
  await expect(page.locator('#detail h1')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator('#civ-head-switch')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('.cp-panel')).toHaveCount(0);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
}

async function crumbPoint(page: Page, index: number, edge: 0 | 1 | 2) {
  return page
    .locator('nav.crumbs a')
    .nth(index)
    .evaluate((el, which) => {
      const r = el.getBoundingClientRect();
      const ys = [Math.ceil(r.top), Math.floor(r.top + r.height / 2), Math.ceil(r.bottom) - 1];
      return { x: Math.floor(r.left + r.width / 2), y: ys[which]!, rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom } };
    }, edge);
}

async function expectTapOutcome(page: Page, target: (typeof crumbTargets)[number], events: TapRecord[], x: number, y: number) {
  await page.touchscreen.tap(x, y);
  await page.waitForURL((url) => url.hash === target.hash);
  await expect(page.locator(target.ready)).toBeVisible();
  await expect(page.locator('.cp-panel')).toHaveCount(0);
  const pointer = events.find((event) => event.type === 'pointerdown');
  const click = events.find((event) => event.type === 'click');
  expect(pointer, `${target.name} ${x},${y} 必须有可信 pointerdown`).toMatchObject({ trusted: true });
  expect(click, `${target.name} ${x},${y} 必须有可信 click`).toMatchObject({ trusted: true });
  for (const [kind, event] of [
    ['pointerdown', pointer],
    ['click', click],
  ] as const) {
    expect(event?.actionable, `${target.name} ${kind} 目标`).toBe('a');
    expect(event?.text, `${target.name} ${kind} 文本`).toBe(target.name);
  }
  expect(
    events.filter((event) => event.type.startsWith('picker')),
    `${target.name} 不得瞬时展开切换器`,
  ).toEqual([]);
}

async function pixelAudit(page: Page, width: number, theme: Theme) {
  const result = await page.evaluate(() => {
    const round = (n: number) => Math.round(n * 100) / 100;
    const describe = (el: Element | null) => {
      if (!el) return 'none';
      const cls = typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().replace(/\s+/g, '.')}` : '';
      const actionable = el.closest('a,button');
      const actionCls =
        actionable && typeof actionable.className === 'string' && actionable.className.trim() ? `.${actionable.className.trim().replace(/\s+/g, '.')}` : '';
      return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${cls}|closest=${actionable ? `${actionable.tagName.toLowerCase()}${actionable.id ? `#${actionable.id}` : ''}${actionCls}` : 'none'}`;
    };
    const scan = (el: Element, label: string, forced?: { x: number; y: number; endX: number; endY: number }) => {
      const r = el.getBoundingClientRect();
      const box = forced ?? { x: Math.ceil(r.left), y: Math.ceil(r.top), endX: Math.ceil(r.right), endY: Math.ceil(r.bottom) };
      const misses: string[] = [];
      let checked = 0;
      for (let y = box.y; y < box.endY; y++) {
        for (let x = box.x; x < box.endX; x++) {
          checked++;
          const hit = document.elementFromPoint(x, y);
          if (hit?.closest('a,button') !== el && misses.length < 8) misses.push(`${label}@${x},${y}:${describe(hit)}`);
        }
      }
      let textCenter: { x: number; y: number; inside: boolean } | null = null;
      const text = [...el.childNodes].find((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim());
      if (text) {
        const range = document.createRange();
        range.selectNodeContents(text);
        const tr = range.getBoundingClientRect();
        const x = tr.left + tr.width / 2;
        const y = tr.top + tr.height / 2;
        textCenter = { x: round(x), y: round(y), inside: document.elementFromPoint(Math.floor(x), Math.floor(y))?.closest('a,button') === el };
      }
      return {
        label,
        text: el.textContent?.trim() ?? '',
        box: { ...box, width: box.endX - box.x, height: box.endY - box.y },
        rect: { left: round(r.left), top: round(r.top), right: round(r.right), bottom: round(r.bottom), width: round(r.width), height: round(r.height) },
        checked,
        misses,
        textCenter,
      };
    };
    const links = [...document.querySelectorAll('nav.crumbs a')];
    const trigger = document.querySelector('#civ-head-switch');
    const actions = document.querySelector('.civ-top-actions');
    if (links.length !== 2 || !trigger || !actions) return { error: 'missing controls' } as const;
    const tr = trigger.getBoundingClientRect();
    const cx = Math.floor(tr.left + tr.width / 2);
    const cy = Math.floor(tr.top + tr.height / 2);
    const central = { x: cx - 22, y: cy - 22, endX: cx + 22, endY: cy + 22 };
    const scannedLinks = links.map((el, index) => scan(el, index === 0 ? '首页' : '文明'));
    const switchCenter = scan(trigger, '切换器中央44×44', central);
    const ar = actions.getBoundingClientRect();
    const relation = {
      horizontalOrder: scannedLinks[0]!.box.endX <= scannedLinks[1]!.box.x,
      linksAboveActions: scannedLinks.every((link) => link.box.endY <= Math.ceil(ar.top)),
      homeEndY: scannedLinks[0]!.box.endY,
      civsEndY: scannedLinks[1]!.box.endY,
      actionsTop: round(ar.top),
      scrollWidthDelta: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
    return { scannedLinks, switchCenter, relation } as const;
  });
  expect('error' in result ? result.error : '', `${width}px ${theme} 页头控件齐全`).toBe('');
  if ('error' in result) return;
  for (const target of [...result.scannedLinks, result.switchCenter]) {
    expect(target.box.width, `${width}px ${theme} ${target.label} 命中宽`).toBeGreaterThanOrEqual(44);
    expect(target.box.height, `${width}px ${theme} ${target.label} 命中高`).toBeGreaterThanOrEqual(44);
    expect(target.misses, `${width}px ${theme} ${target.label} 逐像素命中`).toEqual([]);
    if (target.textCenter) expect(target.textCenter.inside, `${width}px ${theme} ${target.label} 文字中心`).toBe(true);
  }
  expect(result.relation.horizontalOrder, `${width}px ${theme} 首页右界不得越过文明左界`).toBe(true);
  expect(result.relation.linksAboveActions, `${width}px ${theme} 链接下界不得越过操作条上界`).toBe(true);
  expect(result.relation.scrollWidthDelta, `${width}px ${theme} 页面横溢`).toBe(0);
}

for (const width of widths) {
  for (const theme of themes) {
    test(`#2163 @${width} ${theme}：两链接逐像素独立命中，36 次点按与法兰克下缘`, async ({ page }) => {
      test.setTimeout(180_000);
      const events: TapRecord[] = [];
      await prepareTouchPage(page, theme, events);
      await page.setViewportSize({ width, height: 800 });
      await openCivFresh(page, 'Britons');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await pixelAudit(page, width, theme);
      const taps: object[] = [];

      for (const target of crumbTargets) {
        for (const edge of [0, 1, 2] as const) {
          events.length = 0;
          await openCivFresh(page, 'Britons');
          const point = await crumbPoint(page, target.index, edge);
          await expectTapOutcome(page, target, events, point.x, point.y);
          taps.push({ civ: 'Britons', target: target.name, edge, x: point.x, y: point.y, events: [...events], landed: page.url() });
        }
      }

      events.length = 0;
      await openCivFresh(page, 'Britons');
      const upper = await page.locator('#civ-head-switch').evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { x: Math.floor(r.left + r.width / 2), y: Math.ceil(r.top) };
      });
      await page.touchscreen.tap(upper.x, upper.y);
      await expect(page.locator('.cp-panel')).toBeVisible();
      await expect(page.locator('.cp-q')).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(page.locator('.cp-panel')).toHaveCount(0);
      await expect(page.locator('#civ-head-switch')).toBeFocused();

      await page.locator('#civ-head-switch').tap();
      await expect(page.locator('.cp-panel')).toBeVisible();
      await page.locator('.cp-q').fill('Franks');
      await page.locator('.cp-panel [role="option"][data-civ="Franks"]').tap();
      await expect(page).toHaveURL(/#\/civ\/Franks$/);
      await expect(page.locator('#detail h1')).toContainText('法兰克');
      await expect(page.locator('nav.crumbs')).toContainText('法兰克');
      await expect(page.locator('[data-testid="civ-identity-facts"]')).toContainText('西欧');
      await expect(page.locator('[data-testid="civ-unique-units"]')).toContainText('掷斧兵');

      for (const target of crumbTargets) {
        events.length = 0;
        await openCivFresh(page, 'Franks');
        const point = await crumbPoint(page, target.index, 2);
        await expectTapOutcome(page, target, events, point.x, point.y);
        taps.push({ civ: 'Franks', target: target.name, edge: 2, x: point.x, y: point.y, events: [...events], landed: page.url() });
      }
      await test.info().attach(`taps-${width}-${theme}.json`, { body: JSON.stringify(taps, null, 2), contentType: 'application/json' });
    });
  }
}

test('#2163 手机页头状态、复制提示、反馈、首屏与 Axe', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    const copied: string[] = [];
    Object.defineProperty(window, '__copiedLinks2163', { configurable: true, value: copied });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (text: string) => {
          copied.push(text);
          return Promise.resolve();
        },
      },
    });
  });
  await openHash('/civ/Britons?civList=q%3DBohemians', { ready: '#detail h1', viewport: { width: 390, height: 800 }, theme: 'light', waitFonts: true });
  await expectNoHorizontalOverflow(page);
  await expect(page.locator('.civ-list-link')).toHaveText('返回筛选结果');
  await expect(page.locator('.civ-list-link')).toHaveAttribute('href', '#/civs?q=Bohemians');
  await expect(page.locator('[data-bonus-id="Britons-0"]')).toBeVisible();
  const firstScreen = await page.evaluate(() => {
    const bonus = document.querySelector('[data-bonus-id="Britons-0"]')!.getBoundingClientRect();
    return { bonusBottom: bonus.bottom, chapters: [...document.querySelectorAll('nav.civ-chapters a')].map((el) => el.textContent?.trim()) };
  });
  expect(firstScreen.bonusBottom).toBeLessThanOrEqual(800);
  expect(firstScreen.chapters).toEqual(['概览', '加成', '兵种与科技', '科技树', '更新日志', '工具 · 阵容推荐']);

  const copy = page.getByRole('button', { name: '复制链接', exact: true });
  await copy.focus();
  await expect(page.locator('.detail-copy-tip')).toBeVisible();
  const tipGeometry = await page.evaluate(() => {
    const rect = (sel: string) => document.querySelector(sel)?.getBoundingClientRect();
    const overlap = (a?: DOMRect, b?: DOMRect) => Boolean(a && b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top);
    const tip = rect('.detail-copy-tip')!;
    const style = getComputedStyle(document.querySelector('.detail-copy-tip')!);
    return {
      overlapsCrumbs: overlap(tip, rect('nav.crumbs')),
      overlapsTrigger: overlap(tip, rect('#civ-head-switch')),
      overlapsCopy: overlap(tip, rect('.detail-copy-button')),
      overlapsDlc: overlap(tip, rect('.civ-dlc')),
      pointerEvents: style.pointerEvents,
      bottom: style.bottom,
      top: style.top,
    };
  });
  expect(tipGeometry).toMatchObject({ overlapsCrumbs: false, overlapsTrigger: false, overlapsCopy: false, overlapsDlc: false, pointerEvents: 'none' });

  await copy.tap();
  await expect(page.locator('.detail-copy-toast')).toContainText('链接已复制');
  const copiedLinks = await page.evaluate(() => (window as unknown as { __copiedLinks2163: string[] }).__copiedLinks2163);
  expect(copiedLinks).toHaveLength(1);
  expect(copiedLinks[0]).toContain('/civ/Britons');
  await expect(page.locator('.detail-copy-sr')).toHaveText('链接已复制');
  const toastGeometry = await page.evaluate(() => {
    const rect = (sel: string) => document.querySelector(sel)?.getBoundingClientRect();
    const overlap = (a?: DOMRect, b?: DOMRect) => Boolean(a && b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top);
    const tip = rect('.detail-copy-toast')!;
    return {
      overlapsCrumbs: overlap(tip, rect('nav.crumbs')),
      overlapsTrigger: overlap(tip, rect('#civ-head-switch')),
      overlapsDlc: overlap(tip, rect('.civ-dlc')),
      pointerEvents: getComputedStyle(document.querySelector('.detail-copy-toast')!).pointerEvents,
    };
  });
  expect(toastGeometry).toMatchObject({ overlapsCrumbs: false, overlapsTrigger: false, overlapsDlc: false, pointerEvents: 'none' });

  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: () => Promise.reject(new DOMException('denied', 'NotAllowedError')) });
  });
  await expect(page.locator('.detail-copy-toast')).toHaveCount(0, { timeout: 3_000 });
  await copy.tap();
  const fallback = page.locator('.detail-copy-fallback');
  await expect(fallback).toBeVisible();
  const input = fallback.locator('input');
  await expect(input).toHaveValue(/\/civ\/Britons\//);
  const fallbackGeometry = await page.evaluate(() => {
    const fallbackBox = document.querySelector('.detail-copy-fallback')!.getBoundingClientRect();
    const heroBox = document.querySelector('.civ-identity .dh-hero-body')!.getBoundingClientRect();
    return { fallbackBottom: fallbackBox.bottom, heroTop: heroBox.top };
  });
  expect(fallbackGeometry.fallbackBottom).toBeLessThanOrEqual(fallbackGeometry.heroTop);
  await input.tap();
  const selection = await input.evaluate((el) => ({
    start: (el as HTMLInputElement).selectionStart,
    end: (el as HTMLInputElement).selectionEnd,
    length: (el as HTMLInputElement).value.length,
  }));
  expect(selection).toEqual({ start: 0, end: selection.length, length: selection.length });

  await page.locator('.civ-about-toggle').scrollIntoViewIfNeeded();
  await expect(page.locator('.civ-about-toggle')).toContainText('展开');
  await page.locator('.civ-about-toggle').tap();
  await expect(page.locator('.civ-about-toggle')).toContainText('收起');
  const feedback = page.locator('.civ-about-content [data-t="feedback"]').first();
  await expect(feedback).toBeVisible();
  const href = await feedback.getAttribute('href');
  expect(href).toContain('github.com/linhongcun/aoe2-analyzer/issues/new');
  expect(decodeURIComponent(href ?? '')).toContain('/civ/Britons');
  const [popup] = await Promise.all([page.context().waitForEvent('page'), feedback.tap()]);
  await popup.close();

  const axeClosed = await new AxeBuilder({ page }).include('.civ-identity').analyze();
  expect(axeClosed.violations.map((v) => v.id)).toEqual([]);
  await page.locator('#civ-head-switch').tap();
  await expect(page.locator('.cp-panel')).toBeVisible();
  const axeOpen = await new AxeBuilder({ page }).include('.civ-identity').analyze();
  expect(axeOpen.violations.map((v) => v.id)).toEqual([]);
});

test('#2163 键盘、有效无效无来路、关闭取消与长名布局', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  for (const [route, expected, note] of [
    ['/civ/Britons?civList=q%3DBohemians', '返回筛选结果', ''],
    ['/civ/Britons?civList=bad', '文明列表', '原筛选条件无法恢复，将打开全部文明。'],
    ['/civ/Britons', '文明列表', ''],
  ] as const) {
    await openHash(route, { ready: '#detail h1', viewport: { width: 390, height: 800 }, theme: 'dark', waitFonts: true });
    await expect(page.locator('.civ-list-link')).toHaveText(expected);
    if (note) {
      await expect(page.locator('#civ-list-return-note')).toHaveText(note);
      await expect(page.locator('.civ-list-link')).toHaveAttribute('aria-describedby', 'civ-list-return-note');
    } else {
      await expect(page.locator('#civ-list-return-note')).toHaveCount(0);
    }
  }

  let reachedHome = await page.evaluate(() => document.activeElement === document.querySelector('nav.crumbs a'));
  for (let step = 0; step < 60 && !reachedHome; step += 1) {
    await page.keyboard.press('Tab');
    reachedHome = await page.evaluate(() => document.activeElement === document.querySelector('nav.crumbs a'));
  }
  expect(reachedHome, 'Tab 可到达面包屑首页').toBe(true);
  await expect(page.locator('nav.crumbs a').first()).toBeFocused();
  const homeFocus = await page
    .locator('nav.crumbs a')
    .first()
    .evaluate((el) => {
      const s = getComputedStyle(el);
      return { width: Number.parseFloat(s.outlineWidth), offset: Number.parseFloat(s.outlineOffset) };
    });
  expect(homeFocus.width).toBeGreaterThanOrEqual(2);
  expect(homeFocus.offset).toBe(-2);
  await page.keyboard.press('Tab');
  await expect(page.locator('nav.crumbs a').nth(1)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('#civ-head-switch')).toBeFocused();
  const switchFocus = await page.locator('#civ-head-switch').evaluate((el) => Number.parseFloat(getComputedStyle(el).outlineOffset));
  expect(switchFocus).toBe(2);
  await page.keyboard.press('Enter');
  await expect(page.locator('.cp-panel')).toBeVisible();
  await expect(page.locator('.cp-q')).toBeFocused();
  await page.locator('.cp-panel .cp-sheet-close').tap();
  await expect(page.locator('.cp-panel')).toHaveCount(0);
  await expect(page.locator('#civ-head-switch')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.cp-q')).toBeFocused();
  await page.keyboard.type('Franks');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/civ\/Franks/);
  await expect(page.locator('#detail h1')).toContainText('法兰克');

  for (const en of ['Gurjaras', 'Ethiopians', 'Wu']) {
    await openHash(`/civ/${en}`, { ready: '#detail h1', viewport: { width: 360, height: 800 }, theme: 'light' });
    await expectNoHorizontalOverflow(page, `${en} 长名与多特色窄屏布局`);
  }
});

test('#2163 1280 双主题桌面对照与断点边界', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  for (const theme of themes) {
    await openHash('/civ/Britons', { ready: '#detail h1', viewport: { width: 1280, height: 900 }, theme, waitFonts: true });
    const desktop = await page.evaluate(() => {
      const rect = (sel: string, index = 0) => document.querySelectorAll(sel)[index]?.getBoundingClientRect();
      const row = rect('.crumbs-row');
      const controls = rect('.civ-top-controls');
      const navs = [rect('nav.crumbs a', 0), rect('nav.crumbs a', 1)];
      return {
        rowTop: row?.top,
        controlsTop: controls?.top,
        navTops: navs.map((r) => r?.top),
        rowHeight: row?.height,
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    expect(desktop.controlsTop!).toBeLessThan(desktop.rowTop! + desktop.rowHeight!);
    expect(desktop.rowTop!).toBeLessThan(desktop.controlsTop! + 44);
    expect(Math.max(...desktop.navTops.map((v) => v!)) - Math.min(...desktop.navTops.map((v) => v!))).toBeLessThanOrEqual(1);
    expect(desktop.rowHeight!).toBeLessThanOrEqual(40);
    expect(desktop.overflow).toBe(0);
    for (const target of crumbTargets) {
      await openHash('/civ/Britons', { ready: '#detail h1', viewport: { width: 1280, height: 900 }, theme });
      const point = await crumbPoint(page, target.index, 2);
      await page.mouse.click(point.x, point.y);
      await page.waitForURL((url) => url.hash === target.hash);
      await expect(page.locator(target.ready)).toBeVisible();
    }
    await openHash('/civ/Britons', { ready: '#detail h1', viewport: { width: 1280, height: 900 }, theme });
    await page.locator('#civ-head-switch').click();
    await expect(page.locator('.cp-panel')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#civ-head-switch')).toBeFocused();
  }

  for (const width of [600, 601, 720, 721, 900, 901] as const) {
    for (const theme of themes) {
      await openHash('/civ/Britons', { ready: '#detail h1', viewport: { width, height: 800 }, theme, waitFonts: true });
      const metrics = await page.evaluate(() => {
        const top = document.querySelector('.civ-identity .dh-hero-top')!;
        const s = getComputedStyle(top);
        const feedback = document.querySelector('.crumbs-row > a.fbbtn');
        return {
          paddingTop: Number.parseFloat(s.paddingTop),
          rowGap: Number.parseFloat(s.rowGap),
          feedbackVisible: feedback ? getComputedStyle(feedback).display !== 'none' : false,
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        };
      });
      if (width <= 720) {
        expect(metrics.paddingTop).toBe(16);
        expect(metrics.rowGap).toBe(16);
      } else {
        expect(metrics.paddingTop).not.toBe(16);
      }
      expect(metrics.feedbackVisible).toBe(width > 600);
      expect(metrics.overflow).toBe(0);
      if (width === 900 || width === 901) {
        await page.locator('#civ-head-switch').tap();
        await expect(page.locator('.cp-panel')).toBeVisible();
        const panelPosition = await page.locator('.cp-panel').evaluate((el) => getComputedStyle(el).position);
        expect(panelPosition, `${width}px 切换器弹层位置`).toBe(width === 900 ? 'fixed' : 'absolute');
        await page.keyboard.press('Escape');
        await expect(page.locator('.cp-panel')).toHaveCount(0);
      }
    }
  }
});
