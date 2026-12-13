import AxeBuilder from '@axe-core/playwright';
import { applyTheme, expect, expectNoHorizontalOverflow, expectNoWrappedNums, expectUnobscured44Targets, hashParams, openHash as openHashPage, test, type Page } from './fixtures';
import { createBuildingD22EvidenceCollector } from './helpers/buildingD22Evidence';

const axeTags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const matrixWidths = [360, 390, 720, 721, 900, 901, 1100, 1101, 1280, 1440] as const;
const compactWhitespace = (text: string) => text.replace(/\s+/g, '');

async function tokenColor(page: Page, token: string, property: 'color' | 'background-color'): Promise<string> {
  return page.evaluate(
    ([name, prop]) => {
      const probe = document.createElement('div');
      probe.style.setProperty(prop, `var(${name})`);
      document.body.appendChild(probe);
      const computed = getComputedStyle(probe);
      const value = prop === 'color' ? computed.color : computed.backgroundColor;
      probe.remove();
      return value;
    },
    [token, property] as const,
  );
}

const expectedLabelTargets = [
  '.bd-armour-details > summary',
  '.et-entry.ds-wrap[data-impact="rework"]:nth-child(1) > .has-vers.et-entry-meta.ds-inline-sm > .et-vers.ds-inline-sm > .et-vtag.is-link[title="在新窗口打开 ageofempires.com 官方更新公告"]',
  '.et-entry.ds-wrap[data-impact="nerf"] > .has-vers.et-entry-meta.ds-inline-sm > .et-vers.ds-inline-sm > .et-vtag.is-link[title="在新窗口打开 ageofempires.com 官方更新公告"]',
  '.is-latest > .et-entries > .et-entry.ds-wrap[data-impact="buff"] > .has-vers.et-entry-meta.ds-inline-sm > .et-vers.ds-inline-sm > .et-vtag.is-link[title="在新窗口打开 ageofempires.com 官方更新公告"]',
  '.et-entry.ds-wrap[data-impact="buff"]:nth-child(1) > .has-vers.et-entry-meta.ds-inline-sm > .et-vers.ds-inline-sm > .et-vtag.is-link[title="在新窗口打开 ageofempires.com 官方更新公告"]',
  '.et-entry.ds-wrap[data-impact="buff"]:nth-child(2) > .has-vers.et-entry-meta.ds-inline-sm > .et-vers.ds-inline-sm > .et-vtag.is-link[title="在新窗口打开 ageofempires.com 官方更新公告"]',
];
const expectedSkeletonCivs = [
  'Byzantines',
  'Franks',
  'Britons',
  'Burgundians',
  'Georgians',
  'Gurjaras',
  'Italians',
  'Jurchens',
  'Khmer',
  'Lithuanians',
  'Malians',
  'Mapuche',
];
const expectedSkeletonTargets = expectedSkeletonCivs.flatMap((civ) =>
  [9, 10].map((cell) => `tr[data-civ="${civ}"] > .ucr-num-cell:nth-child(${cell}) > .bcr-skel[aria-label="加载中"]`),
);

async function expectBuildingAxeNoNewViolations(page: Page, label: string, width: number): Promise<void> {
  const result = await new AxeBuilder({ page }).include('#building').withTags(axeTags).analyze();
  const unexpected = result.violations
    .filter((violation) => violation.id !== 'label-content-name-mismatch' && violation.id !== 'aria-prohibited-attr')
    .map((violation) => ({ id: violation.id, impact: violation.impact, nodes: violation.nodes.map((node) => node.target.join(' ')).slice(0, 8) }));
  expect(unexpected, `${label} 不应有新增 Axe 违规`).toEqual([]);

  const mismatch = result.violations.find((violation) => violation.id === 'label-content-name-mismatch');
  expect(mismatch?.nodes.map((node) => node.target.join(' ')) ?? [], `${label} 既有 label-content-name-mismatch 节点必须逐点一致`).toEqual(
    expectedLabelTargets,
  );

  const prohibited = result.violations.find((violation) => violation.id === 'aria-prohibited-attr');
  const expectedProhibited = width <= 720 ? [] : expectedSkeletonTargets;
  expect(prohibited?.nodes.map((node) => node.target.join(' ')) ?? [], `${label} 既有 aria-prohibited-attr 节点必须逐点一致`).toEqual(expectedProhibited);
}

async function heroCostGeometry(page: Page) {
  return page.evaluate(async () => {
    await Promise.all(
      [...document.querySelectorAll('[data-t="hero-cost-pills"] img')].map((img) =>
        (img as HTMLImageElement).complete ? Promise.resolve() : (img as HTMLImageElement).decode().catch(() => undefined),
      ),
    );
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const box = (el: Element) => {
      const rect = el.getBoundingClientRect();
      return { x: rect.x, y: rect.y, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height };
    };
    const node = (el: Element) => ({
      ...box(el),
      text: (el.textContent ?? '').replace(/\s+/g, ''),
      scrollWidth: (el as HTMLElement).scrollWidth,
      clientWidth: (el as HTMLElement).clientWidth,
      clippedX: (el as HTMLElement).scrollWidth > (el as HTMLElement).clientWidth + 0.5,
    });
    const lineCount = (el: Element) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const lines: { top: number; bottom: number }[] = [];
      for (const r of [...range.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0)) {
        if (!lines.some((line) => r.top < line.bottom - 2 && r.bottom > line.top + 2)) lines.push({ top: r.top, bottom: r.bottom });
      }
      return lines.length;
    };
    const bar = document.querySelector('[data-t="hero-cost-pills"]');
    if (!bar) throw new Error('hero-cost-pills missing');
    const groups = [...bar.querySelectorAll('.dh-pill-group')].map((el) => {
      const rect = el.getBoundingClientRect();
      return {
        ...node(el),
        label: node(el.querySelector('.dh-pill-label') ?? el),
        items: [...el.querySelectorAll('.dh-pill-item')].map((item) => {
          const r = item.getBoundingClientRect();
          return {
            ...node(item),
            lineCount: lineCount(item),
            icons: [...item.querySelectorAll('img.si')].map((img) => {
              const icon = (img as HTMLImageElement).getBoundingClientRect();
              return {
                complete: (img as HTMLImageElement).complete,
                naturalWidth: (img as HTMLImageElement).naturalWidth,
                visible: icon.left >= r.left - 0.5 && icon.right <= r.right + 0.5 && icon.top >= r.top - 0.5 && icon.bottom <= r.bottom + 0.5,
              };
            }),
            visible:
              r.width > 0 &&
              r.height > 0 &&
              r.left >= rect.left - 0.5 &&
              r.right <= rect.right + 0.5 &&
              r.top >= rect.top - 0.5 &&
              r.bottom <= rect.bottom + 0.5,
          };
        }),
      };
    });
    const copy = document.querySelector('.dh-actions .detail-copy-button');
    return {
      page: { scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth },
      bar: node(bar),
      copy: copy ? box(copy) : null,
      groups,
    };
  });
}

type RectLike = { x: number; y: number; right: number; bottom: number };
const overlapArea = (a: RectLike, b: RectLike) =>
  Math.max(0, Math.min(a.right, b.right) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y));
const centerDiff = (a: RectLike & { height: number }, b: RectLike & { height: number }) => Math.abs(a.y + a.height / 2 - (b.y + b.height / 2));

async function expectPillBasics(page: Page, label: string) {
  const geometry = await heroCostGeometry(page);
  await expectNoHorizontalOverflow(page, `${label} 页面无横向滚动`);
  await expectNoWrappedNums(page, '[data-t="hero-cost-pills"]', `${label} 数字与单位不拆行`);
  expect(geometry.page.scrollWidth, `${label} 页面横向溢出`).toBeLessThanOrEqual(geometry.page.clientWidth);
  expect(geometry.bar.scrollWidth, `${label} 胶囊条横向溢出`).toBeLessThanOrEqual(geometry.bar.clientWidth);
  expect(geometry.groups, label).toHaveLength(2);
  for (const [groupIndex, group] of geometry.groups.entries()) {
    expect(group.height, `${label} ${group.text} 组高`).toBeGreaterThanOrEqual(44);
    expect(group.scrollWidth, `${label} ${group.text} 组横向溢出`).toBeLessThanOrEqual(group.clientWidth);
    expect(centerDiff(group.label, group.items[0]!), `${label} ${group.text} 标签与首项垂直中心`).toBeLessThanOrEqual(1);
    for (const [index, item] of group.items.entries()) {
      expect(item.visible, `${label} ${item.text} 完整可见`).toBe(true);
      expect(item.clippedX, `${label} ${item.text} 无横向裁切`).toBe(false);
      expect(item.lineCount, `${label} ${item.text} 单项单行`).toBe(1);
      if (groupIndex === 0) expect(item.icons, `${label} ${item.text} 资源图标解码且在项内`).toEqual([{ complete: true, naturalWidth: 40, visible: true }]);
      for (const other of group.items.slice(index + 1)) expect(overlapArea(item, other), `${label} 项间无交叠`).toBeLessThanOrEqual(0.5);
    }
  }
  expect(overlapArea(geometry.groups[0]!, geometry.groups[1]!), `${label} 两组无交叠`).toBeLessThanOrEqual(0.5);
  if (geometry.copy) for (const group of geometry.groups) expect(overlapArea(group, geometry.copy!), `${label} 复制按钮无交叠`).toBeLessThanOrEqual(0.5);
  return geometry.groups;
}

test('D2-1 深色纯内容卡、无英文眉题且与章节条保持断点间距', async ({ page, openHash }) => {
  for (const route of ['/building/82', '/building/1665', '/building/12'] as const) {
    for (const viewport of [
      { width: 1280, height: 900 },
      { width: 390, height: 844 },
    ] as const) {
      await openHash(route, { ready: '#building h1', viewport });
      await expect(page.locator('#building .dh-kicker')).toHaveCount(0);
      const actual = await page.evaluate(() => {
        const card = document.querySelector('.dh-hero-body');
        const nav = document.querySelector('nav.bd-jump');
        const h1 = document.querySelector('#building h1');
        const en = document.querySelector('#building .bd-en');
        if (!card || !nav || !h1 || !en) return null;
        const cardRect = card.getBoundingClientRect();
        const navRect = nav.getBoundingClientRect();
        const cardStyle = getComputedStyle(card);
        const h1Style = getComputedStyle(h1);
        const enStyle = getComputedStyle(en);
        const rgb = (value: string) => {
          const match = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(value);
          return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : [0, 0, 0];
        };
        const luminance = (value: string) => {
          const [r, g, b] = rgb(value).map((channel) => {
            const x = channel / 255;
            return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const ratio = (fg: string, bg: string) => {
          const a = luminance(fg);
          const b = luminance(bg);
          return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        };
        return {
          bgColor: cardStyle.backgroundColor,
          bgRadius: Number.parseFloat(cardStyle.borderTopLeftRadius),
          h1Color: h1Style.color,
          h1FontSize: Number.parseFloat(h1Style.fontSize),
          h1Contrast: ratio(h1Style.color, cardStyle.backgroundColor),
          enContrast: ratio(enStyle.color, cardStyle.backgroundColor),
          decorativeLayers: document.querySelectorAll('#building .dh-hero-stage, #building .dh-hero-bg, #building .dh-hero-pattern, #building .dh-hero-scrim, #building .dh-hero-art').length,
          gap: navRect.top - cardRect.bottom,
        };
      });
      expect(actual, `${route} ${viewport.width}px 内容卡节点必须齐全`).not.toBeNull();
      expect(actual!.bgColor).toBe(await tokenColor(page, '--color-bento-dark', 'background-color'));
      expect(actual!.h1Color).toBe(await tokenColor(page, '--color-bento-dark-text', 'color'));
      expect(actual!.h1FontSize).toBeCloseTo(viewport.width <= 720 ? 30 : 48, 1);
      expect(actual!.h1Contrast, `${route} ${viewport.width}px 标题对比度`).toBeGreaterThanOrEqual(4.5);
      expect(actual!.enContrast, `${route} ${viewport.width}px 正文对比度`).toBeGreaterThanOrEqual(4.5);
      expect(actual!.bgRadius).toBeCloseTo(viewport.width <= 900 ? 18 : 24, 1);
      expect(actual!.decorativeLayers).toBe(0);
      expect(Math.abs(actual!.gap - 16), `${route} ${viewport.width}px 内容卡到章节条间距`).toBeLessThanOrEqual(1);
    }
  }
});

test('D2-1R 纯内容卡零旧图请求、图标异常恢复与操作可用', async ({ page, context, openHash }) => {
  test.setTimeout(180_000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const retiredRequests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/img/atmosphere/')) retiredRequests.push(request.url());
  });
  const measureCard = async () =>
    page.evaluate(() => {
      const rect = (selector: string) => document.querySelector(selector)?.getBoundingClientRect();
      const card = rect('.dh-hero-body');
      const actions = rect('.dh-actions');
      const copy = rect('.dh-actions .detail-copy-button');
      const icon = rect('.dh-media');
      const h1 = rect('#building h1');
      const top = rect('.dh-hero-top');
      const h1Style = getComputedStyle(document.querySelector('#building h1')!);
      return {
        card: card?.toJSON(), actions: actions?.toJSON(), copy: copy?.toJSON(), icon: icon?.toJSON(), h1: h1?.toJSON(), top: top?.toJSON(),
        decorativeLayers: document.querySelectorAll('#building .dh-hero-stage, #building .dh-hero-bg, #building .dh-hero-pattern, #building .dh-hero-scrim, #building .dh-hero-art').length,
        contentHeroes: document.querySelectorAll('#building .dh-hero-content').length,
        h1FontSize: Number.parseFloat(h1Style.fontSize),
        scrollDelta: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
  const expectHeroContrast = async (label: string) => {
    const result = await new AxeBuilder({ page }).include('#building .dh-hero').withRules(['color-contrast']).analyze();
    expect(result.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 5) })), `${label} 内容卡 Axe AA`).toEqual([]);
  };

  for (const width of [721, 768, 900, 901, 1280] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash('/building/82', { ready: '#building h1', viewport: { width, height: 900 }, theme, waitFonts: true });
      const m = await measureCard();
      const label = `${width}px ${theme}`;
      expect(m.contentHeroes, label).toBe(1);
      expect(m.decorativeLayers, label).toBe(0);
      expect(m.scrollDelta, label).toBeLessThanOrEqual(1);
      const expectedPad = width > 1100 ? 40 : width > 900 ? 32 : 24;
      expect(Math.abs(m.card!.right - m.actions!.right - expectedPad), `${label} 操作右缘`).toBeLessThanOrEqual(1);
      expect(m.actions!.top, `${label} 操作在卡内`).toBeGreaterThanOrEqual(m.card!.top - 0.5);
      expect(m.actions!.bottom, `${label} 操作不越出卡底`).toBeLessThanOrEqual(m.card!.bottom + 0.5);
      expect(m.copy!.width, `${label} 复制命中宽`).toBeGreaterThanOrEqual(44);
      expect(m.copy!.height, `${label} 复制命中高`).toBeGreaterThanOrEqual(44);
      expect(m.h1FontSize, `${label} 标题字号`).toBeCloseTo(width > 1100 ? 48 : width > 900 ? 40 : 36, 1);
      await expect(page.locator('[data-t="hero-cost-pills"]')).toContainText('650');
      await expect(page.locator('[data-t="hero-cost-pills"]')).toContainText('200');
      await expectUnobscured44Targets(page.locator('.dh-hero-top nav.crumbs a:visible, .dh-hero-top .crumbs-row > a.fbbtn[href]:visible'), `${label} 面包屑与反馈连续命中`);
    }
  }

  for (const width of [390, 720] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash('/building/82', { ready: '#building h1', viewport: { width, height: width === 390 ? 844 : 900 }, theme, waitFonts: true });
      const m = await measureCard();
      const label = `${width}px ${theme}`;
      expect(m.decorativeLayers, label).toBe(0);
      expect(m.card!.top - m.top!.bottom, `${label} 无旧画窗预留顶部空白`).toBeLessThanOrEqual(24);
      expect(m.actions!.top, `${label} 操作位于第二行`).toBeGreaterThanOrEqual(m.h1!.bottom - 0.5);
      expect(m.scrollDelta, label).toBeLessThanOrEqual(1);
      await expectUnobscured44Targets(
        page.locator('.dh-hero-top nav.crumbs a:visible, .dh-hero-top .crumbs-row > a.fbbtn[href]:visible, .dh-actions .detail-copy-button'),
        `${label} 页头控件连续命中`,
      );
      await expectHeroContrast(label);
    }
  }
  expect(retiredRequests).toEqual([]);

  await openHash('/building/82', { ready: '#building h1', viewport: { width: 1280, height: 900 }, theme: 'light', waitFonts: true });
  const copy = page.locator('.dh-actions .detail-copy-button');
  await page.locator('.dh-hero-top nav.crumbs a').first().focus();
  for (let i = 0; i < 3; i += 1) await page.keyboard.press('Tab');
  await expect(copy).toBeFocused();
  const focus = await copy.evaluate((el) => {
    const style = getComputedStyle(el);
    return { width: Number.parseFloat(style.outlineWidth), style: style.outlineStyle, offset: Number.parseFloat(style.outlineOffset) };
  });
  expect(focus).toEqual({ width: 2, style: 'solid', offset: 2 });
  await page.keyboard.press('Enter');
  await expect(copy.locator('[role="status"]')).toHaveText('链接已复制');
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  expect(new URL(clip).pathname.endsWith('/building/82/')).toBe(true);

  const srcPath = await page.locator('#building .dh-media img').first().evaluate((img: HTMLImageElement) => new URL(img.currentSrc || img.src).pathname);
  await page.route(`**${srcPath}`, (route) => route.fulfill({ status: 200, contentType: 'image/webp', body: '' }));
  await page.reload();
  await expect(page.locator('#building h1')).toContainText('城堡');
  await expect(page.locator('#building .dh-media')).toHaveCount(0);
  await expect(page.locator('#building .dh-hero')).toHaveClass(/\bno-media\b/);
  await expect(page.locator('.dh-actions .detail-copy-button')).toBeVisible();
  expect((await measureCard()).decorativeLayers).toBe(0);
  await page.unroute(`**${srcPath}`);
  await openHash('/building/109', { ready: '#building h1', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#building .dh-media img')).toBeVisible();

  await page.evaluate(() => {
    const orig = navigator.clipboard.writeText.bind(navigator.clipboard);
    Object.defineProperty(navigator.clipboard, 'writeText', {
      configurable: true,
      value: (text: string) =>
        (window as unknown as { __denyBuildingClip?: boolean }).__denyBuildingClip
          ? Promise.reject(new DOMException('denied', 'NotAllowedError'))
          : orig(text),
    });
  });
  for (const theme of ['light', 'dark'] as const) {
    await openHash('/building/276', { ready: '#building h1', viewport: { width: 390, height: 844 }, theme, waitFonts: true });
    await page.evaluate(() => {
      (window as unknown as { __denyBuildingClip?: boolean }).__denyBuildingClip = true;
    });
    const beforeH = await page.locator('#building .dh-hero-body').evaluate((el) => el.getBoundingClientRect().height);
    const btn = page.locator('#building .dh-actions .detail-copy-button');
    await btn.click();
    const fallback = page.locator('#building .detail-copy-fallback');
    await expect(fallback).toBeVisible();
    await page.keyboard.press('Tab');
    const fbInput = fallback.locator('input');
    await expect(fbInput).toBeFocused();
    const state = await page.evaluate(() => {
      const card = document.querySelector('#building .dh-hero-body')!.getBoundingClientRect();
      const nav = document.querySelector('#building nav.bd-jump')!.getBoundingClientRect();
      const fb = document.querySelector('#building .detail-copy-fallback')!;
      const fbRect = fb.getBoundingClientRect();
      const input = fb.querySelector('input')!;
      const overlap =
        Math.max(0, Math.min(fbRect.right, nav.right) - Math.max(fbRect.left, nav.left)) *
        Math.max(0, Math.min(fbRect.bottom, nav.bottom) - Math.max(fbRect.top, nav.top));
      return {
        position: getComputedStyle(fb).position,
        cardH: card.height,
        overlap,
        color: getComputedStyle(fb).color,
        outlineColor: getComputedStyle(input).outlineColor,
        selStart: input.selectionStart,
        selEnd: input.selectionEnd,
        valLen: input.value.length,
        url: input.value,
      };
    });
    expect(state.position).toBe('static');
    expect(state.cardH, `building/276 390px ${theme} 卡片随回退自然增高`).toBeGreaterThan(beforeH + 10);
    expect(state.overlap, `building/276 390px ${theme} 回退不遮挡章节条`).toBe(0);
    expect(state.color).toBe(await tokenColor(page, '--color-text', 'color'));
    expect(state.outlineColor).toBe(await tokenColor(page, '--color-focus', 'color'));
    expect(state.selStart).toBe(0);
    expect(state.selEnd).toBe(state.valLen);
    expect(new URL(state.url).pathname.endsWith('/building/276/')).toBe(true);
    await expectHeroContrast(`building/276 390px ${theme} 复制回退`);

    await page.evaluate(() => {
      (window as unknown as { __denyBuildingClip?: boolean }).__denyBuildingClip = false;
    });
    await btn.click();
    await expect(fallback).toHaveCount(0);
    const afterH = await page.locator('#building .dh-hero-body').evaluate((el) => el.getBoundingClientRect().height);
    expect(Math.abs(afterH - beforeH), `building/276 390px ${theme} 恢复后回到初高`).toBeLessThanOrEqual(1.5);
  }
});

test('D2-2 造价工期逐字保留并按可用宽度整块换行', async ({ page, openHash, browser }) => {
  test.setTimeout(120_000);
  const evidence = createBuildingD22EvidenceCollector(browser);
  const expectedTexts: Record<number, string> = {
    82: '目录造价650石料面板工期200秒',
    1251: '目录造价350石料面板工期150秒',
    12: '目录造价175木材面板工期50秒',
    1665: '目录造价50木材175石料面板工期125秒',
    276: '目录造价1000木材1000黄金1000石料面板工期3500秒',
  };
  try {
    for (const width of [360, 390] as const) {
      for (const theme of ['light', 'dark'] as const) {
        for (const id of [82, 1251, 12] as const) {
          const label = `${width}px ${theme} /building/${id}`;
          await openHash(`/building/${id}`, { ready: '#building h1', viewport: { width, height: 844 }, theme, waitFonts: true });
          expect(compactWhitespace(await page.locator('[data-t="hero-cost-pills"]').innerText())).toBe(expectedTexts[id]);
          const groups = await expectPillBasics(page, label);
          await evidence.record(page, { id, width, height: 844, requestedTheme: theme });
          expect(Math.abs(groups[0]!.y - groups[1]!.y), `${label} 造价与工期同排`).toBeLessThanOrEqual(1);
          expect(Math.abs(groups[1]!.x - groups[0]!.right - 8), `${label} 两组水平间距`).toBeLessThanOrEqual(1);
        }

        const towerLabel = `${width}px ${theme} /building/1665`;
        await openHash('/building/1665', { ready: '#building h1', viewport: { width, height: 844 }, theme, waitFonts: true });
        expect(compactWhitespace(await page.locator('[data-t="hero-cost-pills"]').innerText())).toBe(expectedTexts[1665]);
        let groups = await expectPillBasics(page, towerLabel);
        await evidence.record(page, { id: 1665, width, height: 844, requestedTheme: theme });
        expect(groups[0]!.items).toHaveLength(2);
        expect(Math.abs(groups[0]!.items[0]!.y - groups[0]!.items[1]!.y), `${towerLabel} 两项资源同排`).toBeLessThanOrEqual(1);
        expect(groups[1]!.y, `${towerLabel} 工期整组换行`).toBeGreaterThan(groups[0]!.y);
        expect(Math.abs(groups[1]!.x - groups[0]!.x), `${towerLabel} 工期与造价左对齐`).toBeLessThanOrEqual(1);
        expect(Math.abs(groups[1]!.y - groups[0]!.bottom - 8), `${towerLabel} 造价与工期垂直间距`).toBeLessThanOrEqual(1);

        const wonderLabel = `${width}px ${theme} /building/276`;
        await openHash('/building/276', { ready: '#building h1', viewport: { width, height: 844 }, theme, waitFonts: true });
        expect(compactWhitespace(await page.locator('[data-t="hero-cost-pills"]').innerText())).toBe(expectedTexts[276]);
        groups = await expectPillBasics(page, wonderLabel);
        await evidence.record(page, { id: 276, width, height: 844, requestedTheme: theme });
        expect(groups[0]!.items.map((item) => item.text)).toEqual(['1000木材', '1000黄金', '1000石料']);
        expect(groups[1]!.items.map((item) => item.text)).toEqual(['3500秒']);
      }
    }

    for (const width of [720, 1280] as const) {
      for (const id of [82, 1665, 276] as const) {
        const label = `${width}px /building/${id}`;
        await openHash(`/building/${id}`, { ready: '#building h1', viewport: { width, height: 900 }, waitFonts: true });
        const groups = await expectPillBasics(page, label);
        await evidence.record(page, { id, width, height: 900, requestedTheme: null });
        expect(Math.abs(groups[0]!.y - groups[1]!.y), `${label} 造价与工期同排`).toBeLessThanOrEqual(1);
      }
    }
    await evidence.recordExtraWide(page, openHash);
    evidence.markCompleted();
  } finally {
    evidence.flush();
  }
});

test('D2-3 目录基础属性 Bento 小格保序、令牌底色与数字单行', async ({ page, openHash }) => {
  await openHash('/building/82', { ready: '#building-core .bd-stat-grid [data-stat]', viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#building-core .bd-stat-grid [data-stat]')).toHaveText(
    ['生命4800', '近战护甲8', '穿刺护甲11', '视野11', '驻扎20', '人口20', '射程8最小射程 1', '攻击间隔2秒'],
    { normalizeInnerText: true },
  );
  const order = await page.locator('#building-core .bd-stat-grid [data-stat]').evaluateAll((els) => els.map((el) => el.getAttribute('data-stat')));
  expect(order).toEqual(['hp', 'ma', 'pa', 'los', 'gar', 'pop', 'rng', 'rof']);
  const actual = await page.evaluate(() => {
    const stats = [...document.querySelectorAll('#building-core .bd-stat-grid > .bd-stat')];
    const first = stats[0]?.getBoundingClientRect();
    const fourth = stats[3]?.getBoundingClientRect();
    const sample = stats[0];
    if (!first || !fourth || !sample) return null;
    const style = getComputedStyle(sample);
    return { firstTop: first.top, fourthTop: fourth.top, backgroundColor: style.backgroundColor, radius: Number.parseFloat(style.borderTopLeftRadius) };
  });
  expect(actual).not.toBeNull();
  expect(actual!.backgroundColor).toBe(await tokenColor(page, '--color-surface-2', 'background-color'));
  expect(actual!.radius).toBeCloseTo(18, 1);
  expect(Math.abs(actual!.firstTop - actual!.fourthTop)).toBeLessThanOrEqual(1);
  await expectNoWrappedNums(page, '#building-core', '目录基础属性数字不折行');
});

test('D2-4 #2058 三工具引导、唯一文明播报与 trees 冷载次数', async ({ page, openHash, browser }) => {
  test.setTimeout(120_000);
  await openHash('/building/82', { ready: '#building h1', viewport: { width: 1280, height: 900 } });
  await page.locator('.bd-btn-guide').first().click();
  await expect(page.locator('.cp-panel')).toBeVisible();
  await expect(page.locator('.cp-panel .cp-q')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.cp-panel')).toHaveCount(0);

  await openHash('/building/82', { ready: '#building h1', viewport: { width: 390, height: 844 } });
  await page.locator('.bd-btn-guide').first().scrollIntoViewIfNeeded();
  const beforeY = await page.evaluate(() => window.scrollY);
  await page.locator('.bd-btn-guide').first().click();
  await expect(page.locator('.cp-panel')).toBeVisible();
  const sheet = await page.locator('.cp-panel').boundingBox();
  expect(sheet).not.toBeNull();
  expect(sheet!.x).toBeLessThanOrEqual(1);
  expect(Math.abs(sheet!.width - 390)).toBeLessThanOrEqual(1);
  expect(Math.abs(sheet!.y + sheet!.height - 844)).toBeLessThanOrEqual(1);
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - beforeY), '390px 底部抽屉不跳屏').toBeLessThanOrEqual(1);

  await openHash('/building/1665', { ready: '#building h1', viewport: { width: 1280, height: 900 } });
  await page.locator('.bd-btn-guide').first().click();
  await expect(page.locator('.cp-panel')).toHaveCount(0);
  expect(hashParams(page).get('civ')).toBe('Sicilians');
  await expect(page.locator('.bd-cost-col [role="status"]')).toHaveText('已选定西西里，点「比较多人施工」进入。');

  const countTreeRequests = async (id: number) => {
    const context = await browser.newContext({ baseURL: process.env.BASE_URL ?? 'http://localhost:4173/' });
    const coldPage = await context.newPage();
    const requests: string[] = [];
    coldPage.on('request', (request) => {
      if (/\/(?:assets\/)?trees(?:-[^/]+)?\.(?:json|js)(?:\?.*)?$/.test(request.url())) requests.push(request.url());
    });
    await openHashPage(coldPage, `/building/${id}`, { ready: '#building h1', viewport: { width: 1280, height: 900 } });
    await coldPage.waitForLoadState('networkidle');
    await context.close();
    return requests;
  };
  expect(await countTreeRequests(1665), '城楼冷载不请求 trees').toEqual([]);
  expect(await countTreeRequests(82), '城堡冷载仅各文明满科技对照请求 trees 一次').toHaveLength(1);
});

test('D2-5 正文相邻白卡间距按断点收敛', async ({ page, openHash }) => {
  for (const [width, expected] of [
    [1280, 20],
    [390, 16],
  ] as const) {
    await openHash('/building/82', { ready: '#building-prod', viewport: { width, height: 900 } });
    const gap = await page.evaluate(() => {
      const sections = [...document.querySelectorAll('.ds-main-rest > section')];
      if (sections.length < 2) return null;
      return sections[1]!.getBoundingClientRect().top - sections[0]!.getBoundingClientRect().bottom;
    });
    expect(gap, `${width}px 工作区与生产卡必须相邻`).not.toBeNull();
    expect(Math.abs(gap! - expected), `${width}px 正文相邻白卡间距`).toBeLessThanOrEqual(1);
  }
});

test('D2-6 十档宽度双主题零横溢、数字单行、触控目标与 Axe 无新增', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  await openHash('/building/82', { ready: '#building h1', viewport: { width: matrixWidths[0], height: 900 }, theme: 'light', waitFonts: true });
  await expect(page.locator('#building-core .bd-stat-grid [data-stat]').first()).toBeVisible();
  await expect(page.locator('#building-prod')).toBeVisible();
  await expect(page.locator('#building-history .et-group').first()).toBeVisible();

  for (const width of matrixWidths) {
    await page.setViewportSize({ width, height: 900 });
    for (const theme of ['light', 'dark'] as const) {
      await applyTheme(page, theme);
      await page.waitForTimeout(80);
      const label = `${width}px ${theme}`;
      await expectNoHorizontalOverflow(page, `${label} 页面零横溢`);
      await expectNoWrappedNums(page, '#building', `${label} 数字与单位不折行`);
      const tooSmall = await page.evaluate(() => {
        const out: { scope: string; text: string; width: number; height: number }[] = [];
        for (const scope of ['.dh-hero-body', 'nav.bd-jump', '.ds-context-bar', '.bd-cost-col']) {
          const root = document.querySelector(scope);
          if (!root) continue;
          for (const el of root.querySelectorAll<HTMLElement>(
            'a[href], button, input, select, textarea, summary, [role="button"], [role="radio"], [role="link"]',
          )) {
            const rect = el.getBoundingClientRect();
            const style = getComputedStyle(el);
            if (style.display === 'none' || style.visibility === 'hidden' || rect.width === 0 || rect.height === 0) continue;
            if (rect.width < 44 || rect.height < 44) out.push({ scope, text: (el.textContent ?? '').trim(), width: rect.width, height: rect.height });
          }
        }
        return out;
      });
      expect(tooSmall, `${label} 改动区可点目标至少 44×44`).toEqual([]);
      await expectBuildingAxeNoNewViolations(page, `${label} #building`, width);
    }
  }
});
