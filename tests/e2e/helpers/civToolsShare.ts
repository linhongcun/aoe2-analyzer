import type { Browser, BrowserContext } from '@playwright/test';
import { expect, expectNoHorizontalOverflow, nextFrames, openRoute, pickCiv, type Page } from './journey';

const EXPECTED_TOOLS = [
  { testId: 'civ-profile-tool-formations', path: '/formations?civ=', label: '阵容推荐', desc: '默认帝王，可调时代、黄金档位和兵量', featured: true },
  { testId: 'civ-profile-tool-builds', path: '/sandbox?civ=', label: '沙盘推演', desc: '推演经济发展与升时代时机', featured: false },
  { testId: 'civ-profile-tool-production', path: '/production?civ=', label: '持续生产', desc: '算不停出兵所需村民配比', featured: false },
  { testId: 'civ-profile-tool-train-total', path: '/production?mode=train-total&civ=', label: '训练总价', desc: '按兵量算资源总价和训练耗时', featured: false },
] as const;

async function assertToolsAndMeta(page: Page, civEn: string, civZh: string): Promise<void> {
  await expect(page.locator('#more')).toHaveCount(0);
  await expect(page.locator('[data-testid="civ-more"]')).toHaveCount(0);
  await expect(page.locator('main > .page-share')).toHaveCount(0);

  const card = page.getByTestId('civ-profile-card');
  await expect(card.locator('#civ-profile-title')).toHaveText('准备一局');
  await expect(card.locator('#civ-profile-tools-title')).toHaveText(`只带入${civZh}，其余条件在工具里设置。`);

  const links = card.locator('.civ-profile-tools a.civ-tool-link');
  await expect(links).toHaveCount(4);
  for (let i = 0; i < EXPECTED_TOOLS.length; i++) {
    const spec = EXPECTED_TOOLS[i]!;
    const el = links.nth(i);
    await expect(el).toHaveAttribute('data-testid', spec.testId);
    await expect(el).toHaveAttribute('href', `#${spec.path}${civEn}`);
    await expect(el.locator('.civ-tool-name')).toHaveText(spec.label);
    await expect(el.locator('.civ-tool-desc')).toHaveText(spec.desc);
    await expect(el).toHaveClass(spec.featured ? /\bis-featured\b/ : /^(?!.*\bis-featured\b).*$/);
  }

  const mainToolHrefs = await page.locator('main a[href]').evaluateAll((els) =>
    els.map((el) => el.getAttribute('href') ?? '').filter((h) => /^#\/(formations|sandbox|production)\b/.test(h)),
  );
  expect(mainToolHrefs.sort()).toEqual(EXPECTED_TOOLS.map((t) => `#${t.path}${civEn}`).sort());

  const shareCard = page.locator('#patches + [data-testid="civ-share-card"]');
  await expect(shareCard).toHaveCount(1);
  await expect(shareCard.locator('#civ-share-title')).toHaveText(`分享${civZh}资料`);
  await expect(page.locator('[data-testid="civ-share-card"]')).toHaveCount(1);
  await expect.poll(() => page.title()).toContain(civZh);
  const meta = await page.evaluate(() => ({
    description: document.head.querySelector('meta[name="description"]')?.getAttribute('content') ?? '',
    ogTitle: document.head.querySelector('meta[property="og:title"]')?.getAttribute('content') ?? '',
    ogUrl: document.head.querySelector('meta[property="og:url"]')?.getAttribute('content') ?? '',
    canonical: document.head.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? '',
  }));
  expect(meta.description.length).toBeGreaterThan(0);
  expect(meta.ogTitle).toContain(civZh);
  expect(meta.ogUrl).toContain(`/civ/${civEn}`);
  expect(meta.canonical).toContain(`/civ/${civEn}`);
}

export async function checkCivToolsShareJourney(page: Page, context: BrowserContext, browser: Browser): Promise<void> {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openRoute(page, '/civ/Franks', '[data-testid="civ-share-card"]', { viewport: { width: 1440, height: 900 }, theme: 'light', waitFonts: true });
  await assertToolsAndMeta(page, 'Franks', '法兰克');

  // 5 章导航与单调高亮
  const chapters = page.locator('nav.civ-chapters a');
  await expect(chapters).toHaveCount(5);
  await expect(chapters).toHaveText(['概览', '加成', '兵种与科技', '科技树', '更新日志']);
  const seenChapters: number[] = [];
  for (const id of ['identity', 'bonuses', 'kit', 'techtree', 'patches']) {
    await page.evaluate((targetId) => {
      if (targetId === 'identity') {
        window.scrollTo({ top: 0, behavior: 'instant' });
        return;
      }
      const el = document.getElementById(targetId)!;
      const nav = document.querySelector('nav.civ-chapters')!;
      const bar = nav.getBoundingClientRect().height + (document.querySelector('header.topbar')?.getBoundingClientRect().height ?? 0);
      window.scrollTo({ top: Math.max(0, window.scrollY + el.getBoundingClientRect().top - bar - 4), behavior: 'instant' });
    }, id);
    await nextFrames(page, 6);
    const activeIdx = await chapters.evaluateAll((els) => els.findIndex((e) => e.getAttribute('aria-current') === 'location'));
    if (activeIdx >= 0 && seenChapters[seenChapters.length - 1] !== activeIdx) seenChapters.push(activeIdx);
  }
  expect(seenChapters).toEqual([0, 1, 2, 3, 4]);
  await chapters.last().click();
  await expect.poll(() => new URL(page.url()).hash).toBe('#/civ/Franks#patches');

  // 切文明验证同步更新
  await pickCiv(page, '#civ-head-switch', 'Armenians', { assertValue: false });
  await expect(page.locator('#detail h1')).toContainText('亚美尼亚');
  await expect(page.getByTestId('civ-share-card')).toBeVisible();
  await assertToolsAndMeta(page, 'Armenians', '亚美尼亚');

  // 4 项工具点击后 POP 精准复焦（区分两个 /production 入口）
  for (const tool of EXPECTED_TOOLS) {
    await openRoute(page, '/civ/Franks', `[data-testid="${tool.testId}"]`, { viewport: { width: 1280, height: 900 }, theme: 'light' });
    await page.getByTestId(tool.testId).click();
    await expect.poll(() => new URL(page.url()).hash).toBe(`#${tool.path}Franks`);
    await page.goBack();
    await expect(page.getByTestId(tool.testId)).toBeFocused({ timeout: 5_000 });
  }

  // 过期快照：status 提示 + 标题回焦 + Tab 到首项 + 切换文明清理
  await openRoute(page, '/civ/Franks', '[data-testid="civ-profile-tool-production"]', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  await page.getByTestId('civ-profile-tool-production').click();
  await expect(page).toHaveURL(/#\/production\?civ=Franks$/);
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      const target = document.querySelector('[data-testid="civ-profile-tool-production"]');
      if (!target) return;
      target.removeAttribute('data-testid');
      observer.disconnect();
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  });
  await page.goBack();
  await expect(page.getByTestId('civ-profile-card').locator('[role="status"]')).toHaveText('原入口已不可用，已返回工具。');
  await expect(page.locator('#civ-profile-title')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('civ-profile-tool-formations')).toBeFocused();
  await pickCiv(page, '#civ-head-switch', 'Armenians', { assertValue: false });
  await expect(page.getByTestId('civ-profile-card').locator('[role="status"]')).toHaveCount(0);

  // 临界宽度 720 / 721 / 900 / 901 网格列数
  await openRoute(page, '/civ/Franks', '[data-testid="civ-share-card"]', { viewport: { width: 1440, height: 900 }, theme: 'light' });
  const toolsGrid = page.locator('.civ-profile-tools');
  for (const [w, expectedCols] of [[720, 1], [721, 2], [900, 2], [901, 1]] as const) {
    await page.setViewportSize({ width: w, height: 900 });
    await nextFrames(page, 2);
    const cols = await toolsGrid.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length);
    expect(cols, `${w}px .civ-profile-tools columns`).toBe(expectedCols);
  }

  // 四宽分享轻卡与更新日志左右缘偏差 <= 1px、无横溢、按钮不重叠、用途单行
  for (const vp of [{ width: 1440, height: 900 }, { width: 1280, height: 900 }, { width: 390, height: 844 }, { width: 360, height: 844 }] as const) {
    await page.setViewportSize(vp);
    await nextFrames(page, 3);
    const geom = await page.evaluate(() => {
      const patches = document.getElementById('patches')!.getBoundingClientRect();
      const share = document.querySelector<HTMLElement>('[data-testid="civ-share-card"]')!.getBoundingClientRect();
      const inFull = Boolean(document.querySelector('.ds-full > #patches + [data-testid="civ-share-card"]'));
      const btns = [...document.querySelectorAll<HTMLElement>('[data-testid="civ-share-card"] .share-actions > button')].map((b) => {
        const r = b.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, height: r.height };
      });
      const descsWrapped = [...document.querySelectorAll<HTMLElement>('.civ-profile-tools .civ-tool-desc')].map((d) => {
        const range = document.createRange();
        range.selectNodeContents(d);
        return { text: d.textContent, lines: range.getClientRects().length };
      });
      return { inFull, leftDiff: Math.abs(share.left - patches.left), rightDiff: Math.abs(share.right - patches.right), btns, descsWrapped };
    });
    expect(geom.inFull, `${vp.width} in .ds-full`).toBe(true);
    expect(geom.leftDiff, `${vp.width} left diff`).toBeLessThanOrEqual(1);
    expect(geom.rightDiff, `${vp.width} right diff`).toBeLessThanOrEqual(1);
    expect(geom.btns).toHaveLength(2);
    expect(geom.btns[0]!.height).toBeGreaterThanOrEqual(44);
    expect(geom.btns[1]!.height).toBeGreaterThanOrEqual(44);
    const overlaps =
      geom.btns[0]!.right > geom.btns[1]!.left + 0.5 &&
      geom.btns[0]!.left < geom.btns[1]!.right - 0.5 &&
      geom.btns[0]!.bottom > geom.btns[1]!.top + 0.5 &&
      geom.btns[0]!.top < geom.btns[1]!.bottom - 0.5;
    expect(overlaps, `${vp.width} share buttons overlap`).toBe(false);
    for (const d of geom.descsWrapped) expect(d.lines, `${vp.width} single-line desc: ${d.text}`).toBe(1);
    await expectNoHorizontalOverflow(page, `${vp.width} civ detail overflow`);
  }

  // 双复制入口、分享图生成/收起、切换文明清旧回执及折叠页脚展开收起
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await nextFrames(page, 2);
  await page.locator('.civ-top-actions .detail-copy-button').click();
  await expect(page.locator('.civ-top-actions .detail-copy-button')).toContainText('链接已复制');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('/civ/Franks');

  const shareCard = page.getByTestId('civ-share-card');
  await shareCard.scrollIntoViewIfNeeded();
  await shareCard.getByRole('button', { name: '复制页面链接' }).click();
  await expect(shareCard.getByRole('button', { name: '链接已复制' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('/civ/Franks');

  await shareCard.getByRole('button', { name: '生成分享图' }).click();
  const previewImg = shareCard.locator('.share-preview img');
  await expect(previewImg).toBeVisible({ timeout: 10_000 });
  await expect(previewImg).toHaveAttribute('width', '1200');
  await expect(previewImg).toHaveAttribute('height', '630');
  await shareCard.getByRole('button', { name: '收起图片' }).click();
  await expect(previewImg).toHaveCount(0);

  await pickCiv(page, '#civ-head-switch', 'Armenians', { assertValue: false });
  await expect(page.getByTestId('civ-share-card').getByRole('button', { name: '复制页面链接' })).toBeVisible();

  const aboutFooter = page.locator('footer.civ-about-feedback');
  await expect(aboutFooter).toHaveCount(1);
  const aboutToggle = aboutFooter.locator('button.civ-about-toggle');
  await aboutToggle.focus();
  await expect(aboutToggle).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('Enter');
  await expect(aboutToggle).toHaveAttribute('aria-expanded', 'true');
  await expect(aboutToggle).toBeFocused();
  await page.keyboard.press('Space');
  await expect(aboutToggle).toHaveAttribute('aria-expanded', 'false');
  await expect(aboutToggle).toBeFocused();

  // 模拟剪贴板拒绝与绘图错误共存且后备链接唯一
  const ctxErr = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const pErr = await ctxErr.newPage();
  const errConsole: string[] = [];
  pErr.on('pageerror', (e) => errConsole.push(String(e)));
  try {
    await pErr.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: () => Promise.reject(new DOMException('denied', 'NotAllowedError')) },
      });
      const orig = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type: string, ...args: unknown[]) {
        if (type === '2d') return null;
        return orig.apply(this, [type, ...args] as [string]);
      } as typeof orig;
    });
    await openRoute(pErr, '/civ/Franks', '[data-testid="civ-share-card"]', { viewport: { width: 390, height: 844 } });
    const card = pErr.getByTestId('civ-share-card');
    await card.scrollIntoViewIfNeeded();
    await card.getByRole('button', { name: '生成分享图' }).click();
    await card.getByRole('button', { name: '复制页面链接' }).click();
    await expect(card.locator('[role="alert"]')).toHaveCount(2);
    await expect(card.locator('.share-image > a')).toHaveCount(1);
    expect(errConsole).toEqual([]);
  } finally {
    await ctxErr.close();
  }

  // 旧 #more 直开无旧块、无报错
  await openRoute(page, '/civ/Franks#more', '[data-testid="civ-profile-tool-formations"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#more')).toHaveCount(0);
  await expect(page.getByTestId('civ-profile-tool-formations')).toBeVisible();
}
