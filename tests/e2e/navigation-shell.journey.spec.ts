/**
 * Navigation shell & portal journey: desktop dual-dropdown menus covering all home modules,
 * keyboard navigation & Esc focus return, 360px mobile drawer, theme toggle, home quick tools,
 * compare retirement redirects, share receipts & topbar a11y hygiene.
 */
import { readFileSync } from 'node:fs';
import {
  applyTheme,
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectResponsiveClean,
  nextFrames,
  openRoute,
  test,
  type Locator,
  type Page,
} from './helpers/journey';
import { checkShellRouteScroll } from './helpers/routeScroll';

type SourcePins = { patch: { name: string; date: string }; sources: { dat: { commit: string } } };
const PINS = JSON.parse(readFileSync(new URL('../../data/sources/data_sources.json', import.meta.url), 'utf8')) as SourcePins;
const DATA_VERSION_PIN = `${PINS.patch.name} (${PINS.patch.date})；.dat auto-mods@${PINS.sources.dat.commit.slice(0, 7)}`;

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const FEEDBACK_NOTE_TEXT = '将在 GitHub 打开，自动附上页面地址与数据版本。';
const FOOTER_BREAKPOINTS = [
  { width: 1440, height: 900, noteLines: 1 },
  { width: 1280, height: 900, noteLines: 1 },
  { width: 1100, height: 900, noteLines: 1 },
  { width: 1024, height: 900, noteLines: 1 },
  { width: 960, height: 900, noteLines: 1 },
  { width: 959, height: 900, noteLines: 2 },
  { width: 930, height: 900, noteLines: 2 },
  { width: 901, height: 900, noteLines: 2 },
  { width: 900, height: 900, noteLines: 1 },
  { width: 768, height: 900, noteLines: 1 },
  { width: 721, height: 900, noteLines: 1 },
  { width: 390, height: 844, noteLines: 1 },
  { width: 360, height: 800, noteLines: 1 },
] as const;

type Box = { left: number; right: number; top: number; bottom: number; width: number; height: number };
type HitAxis = { center: boolean; count: number };
type FooterLinkMetric = { text: string; dataT: string | null; box: Box; horizontal: HitAxis; vertical: HitAxis };
type FooterLine = { top: number; bottom: number; left: number; right: number; text: string };
type FooterMetrics = {
  links: FooterLinkMetric[];
  linkGap: number;
  noteGap: number;
  noteBox: Box;
  noteLines: FooterLine[];
  noteMaxWidth: string;
  brandTaglineLines: number;
  overlapLinks: boolean;
  overlapNote: boolean;
  footerHeight: number;
  scrollWidth: number;
  innerWidth: number;
};

async function measureSharedFooter(page: Page): Promise<FooterMetrics> {
  return page.locator('footer.editorial-footer').evaluate((footer) => {
    const rect = (el: Element): Box => {
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
    };
    const links = [...footer.querySelectorAll<HTMLElement>('.footer-feedback a.fblink')];
    const note = footer.querySelector<HTMLElement>('.footer-feedback-note');
    if (!note || links.length !== 2) throw new Error('共享页脚反馈结构不完整');
    footer.querySelector<HTMLElement>('.footer-feedback')?.scrollIntoView({ block: 'center', inline: 'center' });

    const hitMetric = (el: HTMLElement) => {
      const box = rect(el);
      const cx = box.left + box.width / 2;
      const cy = box.top + box.height / 2;
      const hitAt = (x: number, y: number) => {
        const hit = document.elementFromPoint(x, y);
        return Boolean(hit && (hit === el || el.contains(hit)));
      };
      const scan = (dx: 0 | 1, dy: 0 | 1): HitAxis => {
        const center = hitAt(cx, cy);
        if (!center) return { center, count: 0 };
        let count = 1;
        for (let step = 1; step < 120 && hitAt(cx + dx * step, cy + dy * step); step += 1) count += 1;
        for (let step = 1; step < 120 && hitAt(cx - dx * step, cy - dy * step); step += 1) count += 1;
        return { center, count };
      };
      return { horizontal: scan(1, 0), vertical: scan(0, 1) };
    };

    const noteLines = (() => {
      const textNode = [...note.childNodes].find((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) as Text | undefined;
      if (!textNode) return [] as FooterLine[];
      const rows: FooterLine[] = [];
      const range = document.createRange();
      for (let index = 0; index < textNode.data.length; index += 1) {
        range.setStart(textNode, index);
        range.setEnd(textNode, index + 1);
        const r = range.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        let row = rows.find((item) => r.top < item.bottom - 2 && r.bottom > item.top + 2);
        if (!row) {
          row = { top: r.top, bottom: r.bottom, left: r.left, right: r.right, text: '' };
          rows.push(row);
        }
        row.top = Math.min(row.top, r.top);
        row.bottom = Math.max(row.bottom, r.bottom);
        row.left = Math.min(row.left, r.left);
        row.right = Math.max(row.right, r.right);
        row.text += textNode.data[index];
      }
      return rows.sort((a, b) => a.top - b.top);
    })();

    const countDirectTextLines = (el: Element | null): number => {
      if (!el) return 0;
      const textNode = [...el.childNodes].find((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) as Text | undefined;
      if (!textNode) return 0;
      const rows: Array<{ top: number; bottom: number }> = [];
      const range = document.createRange();
      for (let index = 0; index < textNode.data.length; index += 1) {
        range.setStart(textNode, index);
        range.setEnd(textNode, index + 1);
        const r = range.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        let row = rows.find((item) => r.top < item.bottom - 2 && r.bottom > item.top + 2);
        if (!row) {
          row = { top: r.top, bottom: r.bottom };
          rows.push(row);
        }
        row.top = Math.min(row.top, r.top);
        row.bottom = Math.max(row.bottom, r.bottom);
      }
      return rows.length;
    };
    const brandTaglineLines = countDirectTextLines(footer.querySelector('.footer-brand > span'));

    const first = rect(links[0]!);
    const second = rect(links[1]!);
    const noteBox = rect(note);
    const hitLinks = links.map((el) => {
      const hit = hitMetric(el);
      return { text: (el.textContent ?? '').trim(), dataT: el.getAttribute('data-t'), box: rect(el), horizontal: hit.horizontal, vertical: hit.vertical };
    });
    return {
      links: hitLinks,
      linkGap: second.left - first.right,
      noteGap: noteBox.top - Math.max(first.bottom, second.bottom),
      noteBox,
      noteLines,
      noteMaxWidth: getComputedStyle(note).maxWidth,
      brandTaglineLines,
      overlapLinks: first.right > second.left && second.right > first.left,
      overlapNote: noteBox.top < Math.max(first.bottom, second.bottom),
      footerHeight: rect(footer).height,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth,
    };
  });
}

async function readFooterClickLog(page: Page): Promise<string[]> {
  return page.evaluate(() => [...((window as unknown as { __footerClickLog?: string[] }).__footerClickLog ?? [])]);
}

async function readFooterBuildIdentity(page: Page): Promise<{ version: string; build: string }> {
  return page.evaluate(() => {
    const version = document.querySelector('[data-t="footer-app-version"]')?.textContent?.trim();
    const build = document.querySelector('[data-t="footer-build"]')?.textContent?.trim();
    if (!version || !build) throw new Error('共享页脚版本结构不完整');
    return { version, build };
  });
}

async function writeFooterBuildIdentity(page: Page, identity: { version: string; build: string }): Promise<void> {
  await page.evaluate((next) => {
    const version = document.querySelector('[data-t="footer-app-version"]');
    const build = document.querySelector('[data-t="footer-build"]');
    if (!version || !build) throw new Error('共享页脚版本结构不完整');
    version.textContent = next.version;
    build.textContent = next.build;
  }, identity);
  await nextFrames(page, 2);
}

async function setFooterZoomTest(page: Page, enabled: boolean): Promise<void> {
  await page.evaluate((on) => {
    const id = 'footer-zoom-14-test';
    document.getElementById(id)?.remove();
    if (!on) return;
    const style = document.createElement('style');
    style.id = id;
    style.textContent =
      'footer.editorial-footer, footer.editorial-footer .footer-feedback-note, footer.editorial-footer .footer-brand strong { font-size: 14px !important; }';
    document.head.append(style);
  }, enabled);
  await nextFrames(page, 2);
}

async function expectSharedFooterGeometry(page: Page, theme: 'light' | 'dark', width: number, noteLines: number): Promise<FooterMetrics> {
  const metrics = await measureSharedFooter(page);
  const label = `${theme}@${width}`;
  expect(metrics.scrollWidth, `${label} 不应横向溢出`).toBeLessThanOrEqual(metrics.innerWidth);
  expect(metrics.links.map((link) => link.dataT), label).toEqual(['feedback', 'feature']);
  for (const link of metrics.links) {
    expect(link.box.width, `${label} ${link.text} 盒宽`).toBeGreaterThanOrEqual(44);
    expect(link.box.height, `${label} ${link.text} 盒高`).toBeGreaterThanOrEqual(44);
    expect(link.horizontal.center, `${label} ${link.text} 横向中心命中`).toBe(true);
    expect(link.vertical.center, `${label} ${link.text} 纵向中心命中`).toBe(true);
    expect(link.horizontal.count, `${label} ${link.text} 横向逐像素连续命中`).toBeGreaterThanOrEqual(44);
    expect(link.vertical.count, `${label} ${link.text} 纵向逐像素连续命中`).toBeGreaterThanOrEqual(44);
  }
  expect(Math.abs(metrics.linkGap - 16), `${label} 两链接间距`).toBeLessThanOrEqual(0.6);
  expect(Math.abs(metrics.noteGap - 6), `${label} 说明净距`).toBeLessThanOrEqual(0.6);
  expect(metrics.overlapLinks, `${label} 链接热区不应重叠`).toBe(false);
  expect(metrics.overlapNote, `${label} 操作与说明不应重叠`).toBe(false);
  expect(metrics.noteLines.map((line) => line.text).join(''), `${label} 说明原文`).toBe(FEEDBACK_NOTE_TEXT);
  expect(metrics.noteLines, `${label} 说明行数`).toHaveLength(noteLines);
  for (const line of metrics.noteLines) {
    if (metrics.noteLines.length > 1) expect(line.text.length, `${label} 不允许单字孤行`).toBeGreaterThan(1);
    const centerDelta = Math.abs((line.left + line.right) / 2 - (metrics.noteBox.left + metrics.noteBox.right) / 2);
    expect(centerDelta, `${label} 说明行居中`).toBeLessThanOrEqual(2);
  }
  if (width >= 901 && width <= 959) expect(metrics.noteMaxWidth, `${label} 窄三栏说明宽度`).toBe('240px');
  if (width === 1280) {
    expect(metrics.footerHeight, `${label} 页脚总高`).toBeLessThanOrEqual(190);
    expect(metrics.footerHeight - 166.23, `${label} 页脚高度增幅`).toBeLessThanOrEqual(24);
  }
  return metrics;
}

test('desktop dual-dropdown navigation covers all home modules with full keyboard support', async ({ page }) => {
  await openRoute(page, '/', '#home [data-testid="home-catalog"]', { viewport: { width: 1280, height: 900 } });
  const home = page.locator('#home');
  await expect(home.locator('.home-group-title')).toHaveText(['战斗模拟', '经济与建造', '数据看板', '资料百科']);

  // Wiki menu: 6 links + Esc returns focus
  const wikiTrigger = page.getByRole('button', { name: '百科', exact: true });
  const wikiPanel = page.locator('#wiki-menu');
  await wikiTrigger.click();
  await expect(wikiPanel).toBeVisible();
  await expect(wikiPanel.getByRole('link')).toHaveCount(6);
  await page.keyboard.press('Escape');
  await expect(wikiPanel).toBeHidden();
  await expect(wikiTrigger).toBeFocused();

  // Tools menu: 3 groups, 9 links, keyboard Home/End/ArrowDown/Esc
  const toolsTrigger = page.getByRole('button', { name: '工具', exact: true });
  const toolsPanel = page.locator('#tools-menu');
  await toolsTrigger.focus();
  await page.keyboard.press('Enter');
  await expect(toolsPanel).toBeVisible();
  await expect(toolsPanel.locator('.tools-group-name')).toHaveText(['战斗模拟', '经济与建造', '数据看板']);
  await expect(toolsPanel.getByRole('link')).toHaveCount(15);

  // Union of topbar nav links covers every active home route
  const homeHrefs = await home
    .locator('a[href^="#/"]')
    .evaluateAll((links) => [...new Set(links.map((l) => l.getAttribute('href')).filter((h) => h && h !== '#/about-data'))].sort());
  const navHrefs = await page
    .locator('nav.mainnav a:not(.drawer-data-link):not(.drawer-repo-link)')
    .evaluateAll((links) => [...new Set(links.map((l) => l.getAttribute('href')).filter((h) => h && h !== '#/'))].sort());
  expect(navHrefs).toEqual(homeHrefs);

  await page.keyboard.press('Tab');
  await expect(toolsPanel.getByRole('link').first()).toBeFocused();
  await page.keyboard.press('End');
  await expect(toolsPanel.getByRole('link').last()).toBeFocused();
  await page.keyboard.press('Home');
  await expect(toolsPanel.getByRole('link').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(toolsPanel).toBeHidden();
  await expect(toolsTrigger).toBeFocused();
});

test('360px mobile drawer, active group expansion, theme toggle & compare retirement redirects', async ({ page }) => {
  await openRoute(page, '/siege', 'main h1', { viewport: { width: 360, height: 900 } });
  const menuBtn = page.getByRole('button', { name: '菜单', exact: true });
  await menuBtn.click();
  const nav = page.getByRole('dialog', { name: '主导航', exact: true });
  await expect(nav).toBeVisible();
  await expect(nav.locator('.drawer-quick a')).toHaveCount(6);

  const groups = page.locator('#tools-menu > details');
  await expect(groups).toHaveCount(3);
  await expect(groups.nth(0)).toHaveJSProperty('open', true);
  await expect(groups.nth(1)).toHaveJSProperty('open', false);
  await expect(groups.nth(2)).toHaveJSProperty('open', false);
  await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(menuBtn).toBeFocused();

  // Compare retirement routes land cleanly on home without history loop
  for (const legacy of ['/compare', '/compare?a=Franks&b=Britons', '/compare?theater=naval#compare-eval']) {
    await openRoute(page, legacy, '#home');
    await expect(page).toHaveURL(/#\/$/);
  }

  // Theme toggle & WCAG AA across home shell
  await applyTheme(page, 'dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await applyTheme(page, 'light');
  await expectResponsiveClean(page, { scope: 'body', widths: [360, 1280], themes: ['light', 'dark'], label: 'nav-shell' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectAxeClean(page, { include: 'header.topbar', tags: AXE_TAGS, label: 'topbar axe' });
  await expectNoHorizontalOverflow(page);
});

test('shared footer feedback actions stay separated and keep 44px pixel-accurate hit areas across breakpoints', async ({ page }) => {
  await openRoute(page, '/', '#home [data-testid="home-catalog"]', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.evaluate(() => {
    const win = window as unknown as { __footerClickLog?: string[] };
    win.__footerClickLog = [];
    document.querySelector('.footer-feedback-actions')?.addEventListener(
      'click',
      (event) => {
        if (!(event.target instanceof Element)) return;
        const link = event.target.closest('a.fblink');
        if (!link) return;
        event.preventDefault();
        win.__footerClickLog?.push(link.getAttribute('data-t') ?? 'unknown');
      },
      true,
    );
  });

  for (const theme of ['light', 'dark'] as const) {
    await applyTheme(page, theme);
    for (const breakpoint of FOOTER_BREAKPOINTS) {
      await page.setViewportSize({ width: breakpoint.width, height: breakpoint.height });
      await nextFrames(page, 2);
      await expectSharedFooterGeometry(page, theme, breakpoint.width, breakpoint.noteLines);
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    await nextFrames(page, 2);
    await measureSharedFooter(page);
    await expectAxeClean(page, { include: 'footer.editorial-footer', tags: AXE_TAGS, label: `${theme} shared footer axe` });
  }

  await applyTheme(page, 'light');
  await page.setViewportSize({ width: 1280, height: 900 });
  await nextFrames(page, 2);
  const metrics = await measureSharedFooter(page);
  await page.evaluate(() => {
    (window as unknown as { __footerClickLog?: string[] }).__footerClickLog = [];
  });
  for (const index of [0, 1] as const) {
    const box = metrics.links[index]!.box;
    const x = box.left + box.width / 2;
    await page.mouse.click(x, box.top + 2);
    await page.mouse.click(x, box.bottom - 2);
    expect(await readFooterClickLog(page)).toHaveLength((index + 1) * 2);
  }
  const clickLog = await readFooterClickLog(page);
  expect(clickLog).toEqual(['feedback', 'feedback', 'feature', 'feature']);
  await page.mouse.click(metrics.noteBox.left + metrics.noteBox.width / 2, metrics.noteBox.top + metrics.noteBox.height / 2);
  expect(await readFooterClickLog(page)).toEqual(clickLog);
});

test('shared footer keeps the note stable with worst-case injected build metadata', async ({ page }) => {
  await openRoute(page, '/', '#home [data-testid="home-catalog"]', { viewport: { width: 960, height: 900 }, waitFonts: true });
  const identity = await readFooterBuildIdentity(page);

  for (const theme of ['light', 'dark'] as const) {
    await applyTheme(page, theme);
    await page.setViewportSize({ width: 960, height: 900 });
    await writeFooterBuildIdentity(page, identity);
    const real = await expectSharedFooterGeometry(page, theme, 960, 1);
    expect(real.brandTaglineLines, `${theme}@960 真实构建信息左栏说明行数`).toBeLessThanOrEqual(2);

    await writeFooterBuildIdentity(page, { version: 'v0.270.100', build: '构建 8888888' });
    const widest = await expectSharedFooterGeometry(page, theme, 960, 1);
    expect(widest.noteLines[0]?.text, `${theme}@960 最宽构建信息说明单行`).toBe(FEEDBACK_NOTE_TEXT);
    expect(widest.brandTaglineLines, `${theme}@960 最宽构建信息左栏说明行数`).toBeLessThanOrEqual(2);

    for (const width of [959, 930, 901] as const) {
      await page.setViewportSize({ width, height: 900 });
      await nextFrames(page, 2);
      const narrow = await expectSharedFooterGeometry(page, theme, width, 2);
      expect(narrow.brandTaglineLines, `${theme}@${width} 最宽构建信息左栏说明行数`).toBeLessThanOrEqual(2);
      const widths = narrow.noteLines.map((line) => line.right - line.left);
      const balance = Math.min(...widths) / Math.max(...widths);
      expect(balance, `${theme}@${width} 窄三栏说明均衡两行`).toBeGreaterThan(0.5);
    }

    await page.setViewportSize({ width: 960, height: 900 });
    await setFooterZoomTest(page, true);
    const zoomedProbe = await measureSharedFooter(page);
    expect(zoomedProbe.noteLines.length, `${theme}@960 14px 说明自然折行`).toBeGreaterThan(1);
    await expectSharedFooterGeometry(page, theme, 960, zoomedProbe.noteLines.length);
    await setFooterZoomTest(page, false);
  }
});

test('shared footer keyboard order, contracts, disclosure and isolated feedback entry points survive intact', async ({ page }) => {
  const linkContract = async (link: Locator, label: 'data' | 'feature') => {
    const href = await link.getAttribute('href');
    expect(href).toBeTruthy();
    const url = new URL(href!);
    expect(url.origin + url.pathname).toBe('https://github.com/linhongcun/aoe2-analyzer/issues/new');
    expect(url.searchParams.get('labels')).toBe(label);
    expect(url.searchParams.get('body')).toContain(`- 页面：${page.url()}`);
    expect(url.searchParams.get('body')).toContain(`数据版本：${DATA_VERSION_PIN}；构建 `);
    expect(url.searchParams.get('body')).toMatch(/数据版本：[^\n]+；构建 [0-9a-f]{7}/);
    await expect(link).toHaveAttribute('target', '_blank');
    expect((await link.getAttribute('rel'))?.split(/\s+/).sort()).toEqual(['noopener', 'noreferrer']);
  };

  await openRoute(page, '/', '#home [data-testid="home-catalog"]', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  const footer = page.locator('footer.editorial-footer');
  const feedback = footer.locator('[data-t="feedback"]');
  const feature = footer.locator('[data-t="feature"]');
  const version = footer.locator('[data-t="footer-version"]');
  const summary = footer.locator('.footer-sources summary');

  await feedback.focus();
  await page.keyboard.press('Tab');
  await expect(feature).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(feedback).toBeFocused();
  const lightFocus = await feedback.evaluate((el) => {
    const style = getComputedStyle(el);
    return { visible: el.matches(':focus-visible'), width: style.outlineWidth, style: style.outlineStyle, color: style.outlineColor, shadow: style.boxShadow };
  });
  expect(lightFocus).toMatchObject({ visible: true, width: '2px', style: 'solid', color: 'rgb(15, 118, 110)' });
  expect(lightFocus.shadow).not.toBe('none');

  await page.keyboard.press('Tab');
  await expect(feature).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(version).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(summary).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(version).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(feature).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(feedback).toBeFocused();

  const clearances = await measureSharedFooter(page);
  expect(clearances.linkGap - 8, '双侧焦点外扩后的链接净空').toBeGreaterThanOrEqual(7.5);
  expect(clearances.noteGap - 4, '焦点外扩后的说明净空').toBeGreaterThanOrEqual(1.5);

  await applyTheme(page, 'dark');
  await feedback.focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  const darkFocus = await feedback.evaluate((el) => {
    const style = getComputedStyle(el);
    return { visible: el.matches(':focus-visible'), color: style.outlineColor, shadow: style.boxShadow };
  });
  expect(darkFocus).toMatchObject({ visible: true, color: 'rgb(94, 234, 212)' });
  expect(darkFocus.shadow).not.toBe('none');

  await linkContract(feedback, 'data');
  await linkContract(feature, 'feature');

  const details = footer.locator('details.footer-sources');
  await expect(details).toHaveJSProperty('open', false);
  await summary.click();
  await expect(details).toHaveJSProperty('open', true);
  await expect(details.locator('> div')).toBeVisible();
  await summary.click();
  await expect(details).toHaveJSProperty('open', false);
  await summary.focus();
  await page.keyboard.press('Enter');
  await expect(details).toHaveJSProperty('open', true);
  await page.keyboard.press('Enter');
  await expect(details).toHaveJSProperty('open', false);

  await openRoute(page, '/unit/569', '#unit', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  const unitFeedback = page.locator('footer.editorial-footer [data-t="feedback"]');
  const unitHref = new URL((await unitFeedback.getAttribute('href'))!);
  expect(unitHref.searchParams.get('title')).toContain('单位 569');
  expect(unitHref.searchParams.get('body')).toContain('- 类型/ID：单位 / 569');
  expect(unitHref.searchParams.get('body')).toContain('/unit/569');
  await expect(unitFeedback).toHaveAttribute('target', '_blank');
  expect((await unitFeedback.getAttribute('rel'))?.split(/\s+/).sort()).toEqual(['noopener', 'noreferrer']);

  await openRoute(page, '/civ/Franks', '#detail h1', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('footer.editorial-footer')).toHaveCount(0);
  const civFooter = page.locator('footer.civ-about-feedback');
  await expect(civFooter).toHaveCount(1);
  await expect(civFooter.locator('.footer-feedback-actions')).toHaveCount(0);
  const civToggle = civFooter.locator('.civ-about-toggle');
  await expect(civToggle).toHaveAttribute('aria-expanded', 'false');
  const quickBox = await civFooter.locator('.civ-about-bar > a.fblink').boundingBox();
  expect(quickBox?.height).toBeGreaterThanOrEqual(44);
  await civToggle.click();
  await expect(civToggle).toHaveAttribute('aria-expanded', 'true');
  const civContent = civFooter.locator('.civ-about-content');
  await expect(civContent).toBeVisible();
  await expect(civContent.locator('> p').first()).toHaveText(FEEDBACK_NOTE_TEXT);
  const civLinks = civContent.locator('> p.civ-about-links a.fblink');
  await expect(civLinks).toHaveCount(2);
  for (const box of await civLinks.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()))) {
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  await civToggle.click();
  await expect(civToggle).toHaveAttribute('aria-expanded', 'false');
  await expect(civContent).toBeHidden();

  await openRoute(page, '/unit/569', '#unit', { viewport: { width: 1280, height: 900 } });
  const crumbFeedback = page.locator('main .crumbs-row > a.fbbtn[href]');
  await expect(crumbFeedback).toBeVisible();
  await expect(crumbFeedback).not.toHaveClass(/fblink/);
  await expect(page.locator('footer.editorial-footer')).toHaveCount(1);

  await openRoute(page, '/builds', '#builds [data-testid="sbx-reading-tabs"]', { viewport: { width: 1280, height: 900 } });
  const buildFeedback = page.locator('main .bo-feedback-empty a.fblink');
  await expect(buildFeedback).toBeVisible();
  expect(await buildFeedback.evaluate((el) => el.closest('footer.editorial-footer'))).toBeNull();
  await page.setViewportSize({ width: 390, height: 844 });
  await nextFrames(page, 2);
  const buildBox = await buildFeedback.boundingBox();
  expect(buildBox?.width).toBeGreaterThanOrEqual(44);
  expect(buildBox?.height).toBeGreaterThanOrEqual(44);
});

test('share receipts reset cleanly when switching entities or parameters', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openRoute(page, '/duel?m=r&bud=1500', '[data-t="duel-compare-a"]', { viewport: { width: 1280, height: 900 } });
  const copyBtn = page.getByRole('button', { name: /复制页面链接|链接已复制/ }).first();
  await expect(copyBtn).toHaveText('复制页面链接');
  await copyBtn.click();
  await expect(copyBtn).toHaveText('链接已复制');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('bud=1500');

  await page.locator('#duel-bud').fill('1501');
  await expect(copyBtn).toHaveText('复制页面链接');
  await copyBtn.click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('bud=1501');
});

test('route scroll: warm shell links reset to top, explicit hash/tab anchors land, and #duel-model remembers open/collapsed state', ({ page }) => {
  test.setTimeout(90_000);
  return checkShellRouteScroll(page);
});

test('compact topbar & mobile drawer theme radios keep accessible names, geometry, keyboard sync and persistence (issue 2684)', async ({ page }) => {
  type Geo = { d: string; b: [number, number, number, number]; i: [number, number, number, number] };
  const readGeo = (group: Locator): Promise<Geo[]> => group.locator('[role="radio"]').evaluateAll((els) => els.map((el) => {
    const s = el.querySelector('span'), br = el.getBoundingClientRect(), ir = el.querySelector('svg')?.getBoundingClientRect() ?? new DOMRect();
    return { d: s ? getComputedStyle(s).display : '', b: [br.x, br.y, br.width, br.height], i: [ir.x, ir.y, ir.width, ir.height] };
  }));
  const check = async (group: Locator, exp: 'light' | 'dark', label: string, vis?: boolean, eq?: Geo[]) => {
    for (const [name, val] of [['浅色', 'light'], ['深色', 'dark']] as const) {
      const r = group.getByRole('radio', { name, exact: true });
      await expect(r, `${label} ${name}`).toBeVisible();
      await expect(r).toHaveAttribute('aria-label', name); await expect(r).not.toHaveAttribute('title', /.*/);
      await expect(r).toHaveAttribute('aria-checked', String(exp === val)); await expect(r).toHaveAttribute('tabindex', exp === val ? '0' : '-1');
    }
    await expect(page.locator('html'), label).toHaveAttribute('data-theme', exp);
    if (vis === undefined) return eq;
    const geo = await readGeo(group);
    expect(geo, label).toHaveLength(2);
    for (const { d, b: [bx, by, bw, bh], i: [ix, iy, iw, ih] } of geo) {
      expect(vis ? d !== 'none' : d === 'none', label).toBe(true);
      expect(bw >= 44 && bh >= 44 && iw > 0 && ih > 0 && ix >= bx && iy >= by && ix + iw <= bx + bw && iy + ih <= by + bh, label).toBe(true);
    }
    if (eq) expect(geo, label).toEqual(eq);
    await expectNoHorizontalOverflow(page, label);
    await expectAxeClean(page, { include: 'header.topbar', tags: AXE_TAGS, label });
    return geo;
  };
  await openRoute(page, '/', '#home [data-testid="home-catalog"]', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  const bar = page.locator('header.topbar .theme-switch[role="radiogroup"]');
  const [lBtn, dBtn] = [bar.getByRole('radio', { name: '浅色', exact: true }), bar.getByRole('radio', { name: '深色', exact: true })];
  for (const width of [901, 1020, 1021, 1280] as const) {
    await page.setViewportSize({ width, height: 900 }); await lBtn.click(); await nextFrames(page, 2);
    const light = await check(bar, 'light', `home light@${width}`, width > 1020);
    expect(light!.every((g) => (width <= 1020 ? Math.round(g.b[2]) === 44 : g.b[2] > 44)), `width@${width}`).toBe(true);
    await dBtn.click(); await nextFrames(page, 2);
    await check(bar, 'dark', `home dark@${width}`, width > 1020, width <= 1020 ? light : undefined);
  }
  const mob = page.getByRole('dialog', { name: '主导航', exact: true }).locator('.theme-segments[role="radiogroup"]');
  await lBtn.click(); await page.setViewportSize({ width: 900, height: 900 });
  await page.getByRole('button', { name: '菜单', exact: true }).click();
  const mg = await check(mob, 'light', 'drawer light@900', true);
  expect(Math.abs(mg![0]!.b[2] - mg![1]!.b[2])).toBeLessThanOrEqual(1);
  await page.keyboard.press('Escape'); await page.setViewportSize({ width: 901, height: 900 });
  await dBtn.click(); await check(bar, 'dark', 'click dark@901'); expect(await page.evaluate(() => localStorage.getItem('aoe2-theme'))).toBe('dark');
  await lBtn.click(); await check(bar, 'light', 'click light@901'); await lBtn.focus();
  for (const [k, exp, foc] of [['ArrowRight', 'dark', dBtn], ['ArrowRight', 'light', lBtn], ['ArrowLeft', 'dark', dBtn], ['Home', 'light', lBtn], ['End', 'dark', dBtn]] as const) {
    await page.keyboard.press(k); await expect(foc).toBeFocused(); await check(bar, exp, `${k}@901`);
  }
  expect(await page.evaluate(() => localStorage.getItem('aoe2-theme'))).toBe('dark');
  await page.reload(); await expect(page.locator('#home [data-testid="home-catalog"]')).toBeVisible({ timeout: 15_000 });
  await check(bar, 'dark', 'reloaded@901'); await page.setViewportSize({ width: 900, height: 900 });
  await page.getByRole('button', { name: '菜单', exact: true }).click(); await check(mob, 'dark', 'synced drawer@900', true);
  await mob.getByRole('radio', { name: '浅色', exact: true }).click(); await check(mob, 'light', 'drawer click@900');
  for (const width of [901, 1020] as const) {
    await openRoute(page, '/strategy', 'main h1', { viewport: { width, height: 900 } });
    await check(bar, 'light', `strategy@${width}`, false);
  }
});
