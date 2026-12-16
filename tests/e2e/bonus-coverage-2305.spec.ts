import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, expectUnobscured44Targets, test, type Page } from './fixtures';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const VIEWPORTS = [
  { width: 360, height: 800 },
  { width: 390, height: 844 },
  { width: 1280, height: 900 },
] as const;

type UsageRow = [string, string];

async function usageRows(page: Page): Promise<UsageRow[]> {
  return page
    .locator('.bonus-coverage .busage li')
    .evaluateAll((els) => els.map((el) => [el.getAttribute('data-usage') ?? '', el.getAttribute('data-on') ?? '']) as [string, string][]);
}

async function assertRepresentativeCopy(page: Page, key: string): Promise<void> {
  if (key === 'forager') {
    await expect(page.locator('.bonus-coverage')).toContainText('这条加成在游戏内生效，本站计算工具目前未计入。');
    await expect(page.locator('.bonus-coverage')).toContainText('未收录结构化对象名单和原始效果记录。生效时代以游戏原文为准。');
    await expect(page.locator('.bonus-objects')).toHaveCount(0);
    await expect(page.locator('.bonus-raw-section')).toHaveCount(0);
    await expect(page.locator('.busage')).toHaveCount(0);
    const asideY = await page.locator('.bon-aside').evaluate((el) => el.getBoundingClientRect().top);
    expect(asideY).toBeLessThan(844);
    return;
  }
  if (key === 'castle') {
    await expect(page.locator('[data-t="bonus-mention-chips"] a[href="#/building/82"]')).toHaveCount(1);
    await expect(page.locator('.datfx > summary')).toContainText('游戏数据原始效果（2 条）');
    await expect(page.locator('.bonus-coverage')).toContainText('效果以游戏原文为准。');
    return;
  }
  if (key === 'archery') {
    expect(await usageRows(page)).toEqual([
      ['sim', 'false'],
      ['construction', 'false'],
    ]);
    await expect(page.locator('[data-usage="construction"] a')).toHaveAttribute('href', '#/construction');
    await expect(page.locator('[data-usage="construction"]')).toContainText('本条只改变建筑的工作速率，不影响建造者速率和施工工期。');
    await expect(page.locator('[data-t="bonus-mention-chips"]')).toContainText('靶场');
    return;
  }
  if (key === 'relic') {
    expect(await usageRows(page)).toEqual([
      ['relic', 'true'],
      ['sim', 'false'],
    ]);
    await expect(page.locator('[data-usage="relic"] a')).toHaveAttribute('href', '#/relic-income');
    await expect(page.locator('[data-usage="relic"]')).toContainText('本方选用该文明时自动生效');
    return;
  }
  if (key === 'paladin') {
    expect(await usageRows(page)).toEqual([
      ['simulator', 'true'],
      ['duel', 'true'],
    ]);
    await expect(page.locator('[data-usage="simulator"] a')).toHaveAttribute('href', '#/simulator?civ=Franks');
    await expect(page.locator('[data-usage="duel"] a')).toHaveAttribute('href', '#/duel');
    await expect(page.locator('.bonus-coverage')).toContainText('选择对应文明和生效时代后，工具会自动计算这项加成。');
    return;
  }
  expect(await usageRows(page)).toEqual([
    ['building', 'true'],
    ['construction', 'true'],
    ['sim', 'false'],
  ]);
  await expect(page.locator('[data-usage="building"] a')).toHaveAttribute('href', '#/building/109?civ=Spanish');
  await expect(page.locator('[data-usage="building"]')).toContainText('按文明和时代计算适用建筑的属性。');
}

async function expectMinRenderedFont(page: Page, selector: string, label: string): Promise<void> {
  const small = await page.locator(selector).first().evaluate((root) => {
    const out: string[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
    let el = walker.nextNode() as HTMLElement | null;
    while (el) {
      const ownText = [...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim().length > 0);
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      const fontSize = Number.parseFloat(style.fontSize);
      if (ownText && rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && fontSize < 12) {
        out.push(`${el.tagName}.${String(el.className)}:${style.fontSize}:${el.textContent?.trim().slice(0, 32) ?? ''}`);
      }
      el = walker.nextNode() as HTMLElement | null;
    }
    return out.slice(0, 12);
  });
  expect(small, label).toEqual([]);
}

async function openEvidenceDialog(page: Page, bonusId: string) {
  const trigger = page.locator(`[data-bonus-id="${bonusId}"]`).getByRole('button', { name: /作用与依据/u });
  await trigger.click();
  const dialog = page.locator('dialog[open]');
  await expect(dialog.locator('.bonus-coverage')).toBeVisible({ timeout: 15_000 });
  return { dialog, trigger };
}

test('六类代表加成详情在三种宽度双主题下结构、文案、无障碍与数字保护同时成立', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  const cases = [
    { key: 'forager', route: '/civ/Franks/bonus/0' },
    { key: 'castle', route: '/civ/Franks/bonus/3' },
    { key: 'archery', route: '/civ/Britons/bonus/team' },
    { key: 'relic', route: '/civ/Aztecs/bonus/team' },
    { key: 'paladin', route: '/civ/Franks/bonus/2' },
    { key: 'builder', route: '/civ/Spanish/bonus/0' },
  ] as const;

  for (const item of cases) {
    for (const viewport of VIEWPORTS) {
      await openHash(item.route, { ready: '.bonus-coverage', viewport, theme: 'light', waitFonts: true });
      if (viewport.width === 390) await assertRepresentativeCopy(page, item.key);
      for (const theme of ['light', 'dark'] as const) {
        await applyTheme(page, theme);
        const label = `${item.key} ${viewport.width} ${theme}`;
        await expectNoHorizontalOverflow(page, label);
        await expectNoWrappedNums(page, '#bonus', `${label} 数字不折行`);
        await expectAxeClean(page, { tags: AXE_TAGS, label: `${label} Axe` });
        await expectMinRenderedFont(page, '#bonus', `${label} 渲染字号不低于 12px`);
      }
    }
  }
});

test('901 px 双栏窄主栏按正文容器宽度切换工具行网格', async ({ page, openHash }) => {
  await openHash('/civ/Spanish/bonus/0', { ready: '.bonus-coverage', viewport: { width: 901, height: 900 }, theme: 'light' });
  const narrow = await page.locator('.bonus-coverage').evaluate((el) => ({
    width: el.getBoundingClientRect().width,
    columns: getComputedStyle(el.querySelector('.busage li')!).gridTemplateColumns,
  }));
  expect(narrow.width).toBeLessThan(560);
  expect(narrow.columns.split(' ').filter(Boolean)).toHaveLength(2);
  await expectNoHorizontalOverflow(page, '901 px 窄主栏');

  await openHash('/civ/Spanish/bonus/0', { ready: '.bonus-coverage', viewport: { width: 1280, height: 900 }, theme: 'light' });
  const wide = await page.locator('.bonus-coverage').evaluate((el) => ({
    width: el.getBoundingClientRect().width,
    columns: getComputedStyle(el.querySelector('.busage li')!).gridTemplateColumns,
  }));
  expect(wide.width).toBeGreaterThanOrEqual(560);
  expect(wide.columns.split(' ').filter(Boolean)).toHaveLength(3);
});

async function expandFirstRawTarget(page: Page) {
  await page.locator('.datfx > summary').click();
  const first = page.locator('.bonus-raw-target').first();
  await expect(first).toBeVisible();
  await first.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  await page.waitForTimeout(50);
  return first;
}

test('冷启动直达原始记录对象触区连续且不误触相邻对象', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const viewport of [{ width: 360, height: 800 }, { width: 390, height: 844 }]) {
    for (const point of ['center', 'lower'] as const) {
      await openHash('/civ/Franks/bonus/2', { ready: '.datfx', viewport, theme: 'light' });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.locator('.datfx').first()).toBeVisible({ timeout: 15_000 });
      await page.evaluate(() => document.fonts.ready);
      const first = await expandFirstRawTarget(page);
      if (point === 'center') {
        const probes = await page.locator('.bonus-raw-target').evaluateAll((els) =>
          els.slice(0, 12).map((el) => {
            const rect = el.getBoundingClientRect();
            const lines: { top: number; bottom: number }[] = [];
            const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
              if (!node.textContent?.trim()) continue;
              const range = document.createRange();
              range.selectNodeContents(node);
              for (const item of [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0)) {
                if (!lines.some((line) => item.top < line.bottom - 2 && item.bottom > line.top + 2)) lines.push({ top: item.top, bottom: item.bottom });
              }
            }
            return {
              text: (el.textContent ?? '').replace(/\s+/g, ' ').trim(),
              x: rect.x,
              y: rect.y,
              right: rect.right,
              bottom: rect.bottom,
              width: rect.width,
              height: rect.height,
              boxes: el.getClientRects().length,
              lines: lines.length,
            };
          }),
        );
        expect(probes[0]?.text, `${viewport.width} 首个对象`).toBe('蒙古突骑 #11');
        for (const probe of probes) {
          expect(probe.width, `${viewport.width} ${probe.text} 触宽`).toBeGreaterThanOrEqual(44);
          expect(probe.height, `${viewport.width} ${probe.text} 触高`).toBeGreaterThanOrEqual(44);
          expect(probe.boxes, `${viewport.width} ${probe.text} 单盒`).toBe(1);
          expect(probe.lines, `${viewport.width} ${probe.text} 单行`).toBe(1);
        }
        const overlaps = probes.slice(1).flatMap((probe, index) => {
          const prev = probes[index]!;
          const width = Math.max(0, Math.min(prev.right, probe.right) - Math.max(prev.x, probe.x));
          const height = Math.max(0, Math.min(prev.bottom, probe.bottom) - Math.max(prev.y, probe.y));
          return width * height > 0.01 ? [`${prev.text} / ${probe.text}`] : [];
        });
        expect(overlaps, `${viewport.width} 相邻对象零重叠`).toEqual([]);
        await expectNoHorizontalOverflow(page, `${viewport.width} 原始记录横向`);
      }
      const box = await first.boundingBox();
      expect(box, `${viewport.width} 首个对象包围盒`).not.toBeNull();
      const x = box!.x + box!.width / 2;
      const y = box!.y + box!.height / 2 + (point === 'lower' ? 18 : 0);
      await page.mouse.click(x, y);
      await expect(page, `${viewport.width} ${point} 命中首个对象`).toHaveURL(/#\/unit\/11$/);
    }
  }
});

test('推断词条芯片桌面触高与覆盖主标题字号符合设计', async ({ page, openHash }) => {
  await openHash('/civ/Franks/bonus/3', { ready: '[data-t="bonus-mention-chips"]', viewport: { width: 1280, height: 900 }, theme: 'light', waitFonts: true });
  const castle = page.locator('[data-t="bonus-mention-chips"] a[href="#/building/82"]');
  await expect(castle).toHaveCount(1);
  const castleBox = await castle.boundingBox();
  expect(castleBox?.width ?? 0, '1280 城堡芯片触宽').toBeGreaterThanOrEqual(44);
  expect(castleBox?.height ?? 0, '1280 城堡芯片触高').toBeGreaterThanOrEqual(44);
  await expect(page.locator('.bonus-coverage-title')).toHaveCSS('font-size', '18px');

  await openHash('/civ/Saracens/bonus/0', { ready: '[data-t="bonus-mention-chips"]', viewport: { width: 1280, height: 900 }, theme: 'light', waitFonts: true });
  const market = page.locator('[data-t="bonus-mention-chips"] a[href="#/building/84"]');
  await expect(market).toHaveCount(1);
  expect((await market.boundingBox())?.height ?? 0, '1280 市场芯片触高').toBeGreaterThanOrEqual(44);

  for (const viewport of [{ width: 360, height: 800 }, { width: 390, height: 844 }]) {
    await openHash('/civ/Franks/bonus/3', { ready: '.bonus-coverage-title', viewport, theme: 'light', waitFonts: true });
    await expect(page.locator('.bonus-coverage-title'), `${viewport.width} 覆盖主标题`).toHaveCSS('font-size', '17px');
  }
});

test('文明页作用与依据弹窗只保留一枚等级胶囊且短内容无内部滚动', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1280, height: 900 },
  ]) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash('/civ/Franks', { ready: '[data-bonus-id="Franks-0"]', viewport, theme });
      const { dialog, trigger } = await openEvidenceDialog(page, 'Franks-0');
      await expect(dialog.locator('.bonus-coverage-title .tag')).toHaveCount(1);
      const levelTexts = (await dialog.locator('.tag').allTextContents()).map((x) => x.trim()).filter((x) => ['仅文本', '部分计入', '已计入'].includes(x));
      expect(levelTexts, `${viewport.width} ${theme} 等级胶囊`).toEqual(['仅文本']);
      for (const old of ['暂无已计入的记录', '暂无结构化对象明细', '暂无逐工具明细', '暂无本条对应的原始数据记录']) {
        await expect(dialog).not.toContainText(old);
      }
      const metrics = await dialog.locator('.civ-bonus-dialog-scroll').evaluate((el) => ({
        clientWidth: el.clientWidth,
        scrollWidth: el.scrollWidth,
        clientHeight: el.clientHeight,
        scrollHeight: el.scrollHeight,
      }));
      expect(metrics.scrollWidth, `${viewport.width} ${theme} 弹窗横向`).toBeLessThanOrEqual(metrics.clientWidth);
      expect(metrics.scrollHeight, `${viewport.width} ${theme} 短内容纵向`).toBeLessThanOrEqual(metrics.clientHeight + 1);
      await expectUnobscured44Targets(dialog.locator('.civ-bonus-dialog-detail, .civ-bonus-dialog-close'), `${viewport.width} ${theme} 弹窗操作区`);
      await expectAxeClean(page, { tags: AXE_TAGS, label: `${viewport.width} ${theme} 弹窗 Axe` });
      await expectMinRenderedFont(page, 'dialog[open]', `${viewport.width} ${theme} 弹窗渲染字号不低于 12px`);
      if (viewport.width === 390 && theme === 'light') {
        await expect(dialog.locator('#civ-bonus-dialog-title')).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(dialog.getByRole('button', { name: '关闭作用与依据', exact: true })).toBeFocused();
        await page.keyboard.press('Shift+Tab');
        await expect(dialog.getByRole('button', { name: '关闭', exact: true })).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(dialog.getByRole('button', { name: '关闭作用与依据', exact: true })).toBeFocused();
      }
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(trigger).toBeFocused({ timeout: 10_000 });
    }
  }

  await openHash('/civ/Franks', { ready: '[data-bonus-id="Franks-0"]', viewport: { width: 1280, height: 900 }, theme: 'light' });
  const variants = [
    { id: 'Franks-3', text: '游戏数据原始效果（2 条）' },
    { id: 'Franks-2', text: '科技模拟器' },
    { id: 'Franks-1', text: '开局方案已包含这项加成。' },
  ] as const;
  for (const item of variants) {
    const { dialog } = await openEvidenceDialog(page, item.id);
    await expect(dialog).toContainText(item.text);
    if (item.id === 'Franks-3') await expect(dialog.locator('[data-t="bonus-mention-chips"] a[href="#/building/82"]')).toHaveCount(1);
    if (item.id === 'Franks-2')
      expect(await usageRows(page)).toEqual([
        ['simulator', 'true'],
        ['duel', 'true'],
      ]);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  }

  const { dialog } = await openEvidenceDialog(page, 'Franks-0');
  await dialog.getByRole('link', { name: '查看完整详情', exact: true }).click();
  await expect(page).toHaveURL(/#\/civ\/Franks\/bonus\/0$/);
  await expect(page.locator('#bonus .bonus-coverage')).toBeVisible();
});

test('详情页复制链接成功提示与剪贴板拒绝回退', async ({ page, openHash }) => {
  await page.addInitScript(() => {
    const copied: string[] = [];
    Object.defineProperty(window, '__copiedLinks', { configurable: true, value: copied });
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
  await openHash('/civ/Franks/bonus/0', { ready: '.bonus-coverage', viewport: { width: 390, height: 844 }, theme: 'light' });
  const copyButton = page.getByRole('button', { name: '复制链接', exact: true });
  await copyButton.click();
  await expect(page.locator('.detail-copy [role="status"]').first()).toHaveText('链接已复制');
  expect(await page.evaluate(() => (window as unknown as { __copiedLinks: string[] }).__copiedLinks[0])).toContain('/civ/Franks/bonus/0/');

  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, 'writeText', {
      configurable: true,
      value: () => Promise.reject(new DOMException('denied', 'NotAllowedError')),
    });
  });
  await copyButton.click();
  const fallback = page.locator('.detail-copy-fallback');
  await expect(fallback).toBeVisible();
  await expect(fallback).toContainText('请复制页面链接');
  await expect(fallback.locator('input')).toHaveValue(/\/civ\/Franks\/bonus\/0\//u);
});

test.describe('行内弹窗失败恢复', () => {
  test.use({ allowConsoleErrors: true });

  test('局部分包读取失败保留原文并可手动重试恢复', async ({ page, openHash }) => {
    let failRenderer = true;
    await page.route(/\/assets\/BonusBody-[^/]+\.js(?:\?.*)?$/u, (route) =>
      failRenderer ? route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not Found' }) : route.continue(),
    );
    await openHash('/civ/Franks', { ready: '[data-bonus-id="Franks-0"]', viewport: { width: 390, height: 844 }, theme: 'light' });
    const trigger = page.locator('[data-bonus-id="Franks-0"]').getByRole('button', { name: /作用与依据/u });
    await trigger.click();
    const dialog = page.locator('dialog[open]');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('采果工的工作速度 +15%');
    await expect(dialog.locator('[role="alert"]')).toContainText('这条加成的明细读取失败。仍可阅读上方游戏说明，也可以重试或查看完整详情。');
    failRenderer = false;
    await dialog.getByRole('button', { name: '重试读取明细', exact: true }).click();
    await expect(dialog.locator('.bonus-coverage')).toBeVisible({ timeout: 15_000 });
    await expect(dialog).toContainText('本站计算覆盖');
    await page.unroute(/\/assets\/BonusBody-[^/]+\.js(?:\?.*)?$/u);
  });
});

test('七类工具入口从覆盖行直达对应页面且多人施工保持裸路由', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  const scenarios = [
    { route: '/civ/Franks/bonus/2', usage: 'simulator', url: /#\/simulator\?[^#]*civ=Franks/, ready: '#simwork .simtab' },
    { route: '/civ/Franks/bonus/2', usage: 'duel', url: /#\/duel$/, ready: '#duel-a' },
    { route: '/civ/Spanish/bonus/0', usage: 'building', url: /#\/building\/109\?civ=Spanish$/, ready: 'main h1' },
    { route: '/civ/Spanish/bonus/0', usage: 'construction', url: /#\/construction$/, ready: '[data-testid="construction-page"]' },
    { route: '/civ/Spanish/bonus/0', usage: 'sim', url: /#\/sandbox\?[^#]*civ=Spanish/, ready: '.cbo-layout' },
    { route: '/civ/Aztecs/bonus/team', usage: 'relic', url: /#\/relic-income$/, ready: '[data-testid="relic-income-page"]' },
    { route: '/civ/Turks/bonus/1', usage: 'armyCost', url: /#\/production\?mode=army-cost&civ=Turks$/, ready: '[data-testid="army-cost-page"]' },
  ] as const;

  for (const item of scenarios) {
    await openHash(item.route, { ready: '.bonus-coverage', viewport: { width: 1280, height: 900 }, theme: 'light' });
    const link = page.locator(`[data-usage="${item.usage}"] a`).first();
    await expect(link).toBeVisible();
    await link.click();
    await expect(page).toHaveURL(item.url);
    await expect(page.locator(item.ready).first()).toBeVisible({ timeout: 20_000 });
    if (item.usage === 'construction') await expect(page.locator('[data-testid="construction-seconds"]')).toBeVisible();
  }
});

test('原始记录与措辞说明独立折叠、键盘可用并随条目切换复位', async ({ page, openHash }) => {
  await openHash('/civ/Franks/bonus/0', { ready: '.bonus-wording', viewport: { width: 390, height: 844 }, theme: 'light' });
  const wording = page.locator('.bonus-wording');
  await expect(wording).not.toHaveAttribute('open', '');
  await expectUnobscured44Targets(page.locator('.bonus-wording > summary'), '措辞说明热区');
  await wording.locator('summary').click();
  await expect(wording).toHaveAttribute('open', '');
  await expect(wording).toContainText('完成同样的工作，新耗时为 原耗时 ÷（1 + 速率增幅）。例如，速率提高 25%，耗时减少 20%。');
  await wording.locator('summary').press('Enter');
  await expect(wording).not.toHaveAttribute('open', '');

  await openHash('/civ/Franks/bonus/3', { ready: '.datfx', viewport: { width: 390, height: 844 }, theme: 'light' });
  const raw = page.locator('.datfx');
  await expect(raw).not.toHaveAttribute('open', '');
  await expectUnobscured44Targets(page.locator('.datfx > summary'), '原始记录热区');
  await raw.locator('summary').click();
  await expect(raw).toHaveAttribute('open', '');
  await expect(raw.locator('.bonus-raw-entry')).toHaveCount(2);
  await expect(page.locator('.bonus-wording')).toHaveCount(0);

  await page.locator('.bon-aside a', { hasText: '采果工的工作速度' }).click();
  await expect(page).toHaveURL(/#\/civ\/Franks\/bonus\/0$/);
  await page.locator('.bon-aside a', { hasText: '城堡在城堡' }).click();
  await expect(page).toHaveURL(/#\/civ\/Franks\/bonus\/3$/);
  await expect(page.locator('.datfx')).not.toHaveAttribute('open', '');

  await openHash('/civ/Khitans/bonus/1', { ready: '.bonus-wording', viewport: { width: 390, height: 844 }, theme: 'light' });
  await expect(page.locator('.bonus-wording')).toContainText('措辞说明 · 科技效果更强');
  await page.locator('.bonus-wording > summary').click();
  await expect(page.locator('.bonus-wording')).toContainText('放大的是这项科技带来的增量。单位原有的属性值不随之放大，适用范围以本文明的科技说明为准。');
});

test('加成目录往返在普通与减弱动效下精准恢复筛选、滚位、行顶与焦点', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  const scenarios = [
    {
      motion: 'no-preference',
      viewport: { width: 1280, height: 900 },
      query: '城堡',
      path: '/bonuses?q=%E5%9F%8E%E5%A0%A1',
      filter: /仅文本 17/,
      count: 17,
      key: 'Franks:3',
      detail: /#\/civ\/Franks\/bonus\/3$/,
    },
    {
      motion: 'no-preference',
      viewport: { width: 390, height: 844 },
      query: '城堡',
      path: '/bonuses?q=%E5%9F%8E%E5%A0%A1',
      filter: /仅文本 17/,
      count: 17,
      key: 'Franks:3',
      detail: /#\/civ\/Franks\/bonus\/3$/,
    },
    {
      motion: 'reduce',
      viewport: { width: 1280, height: 900 },
      query: '城堡',
      path: '/bonuses?q=%E5%9F%8E%E5%A0%A1',
      filter: /仅文本 17/,
      count: 17,
      key: 'Franks:3',
      detail: /#\/civ\/Franks\/bonus\/3$/,
    },
    {
      motion: 'reduce',
      viewport: { width: 390, height: 844 },
      query: '法兰克',
      path: '/bonuses?q=%E6%B3%95%E5%85%B0%E5%85%8B',
      filter: /仅文本 2/,
      count: 2,
      key: 'Franks:0',
      detail: /#\/civ\/Franks\/bonus\/0$/,
    },
  ] as const;

  for (const item of scenarios) {
    await page.emulateMedia({ reducedMotion: item.motion });
    await page.goto('about:blank');
    await openHash(item.path, { ready: '#blist li', viewport: item.viewport, waitFonts: true });
    await applyTheme(page, 'light');
    const levelRadio = page.getByRole('radio', { name: item.filter });
    await expect(levelRadio).toBeVisible();
    if ((await levelRadio.getAttribute('aria-checked')) !== 'true') await levelRadio.click();
    await expect(levelRadio).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('#blist li')).toHaveCount(item.count);
    if (item.motion === 'reduce') {
      const transition = await page.evaluate(() => getComputedStyle(document.querySelector('main#main-content')!).transitionProperty);
      expect(transition).toBe('none');
    }
    const row = page.locator(`[data-bonus-key="${item.key}"]`);
    await row.scrollIntoViewIfNeeded();
    await page.waitForTimeout(80);
    const before = await row.evaluate((el) => ({ top: el.getBoundingClientRect().top, scrollY: window.scrollY }));
    await row.click();
    await expect(page).toHaveURL(item.detail);
    await expect(page.locator('.bonus-coverage')).toBeVisible({ timeout: 15_000 });
    await page.goBack();
    await expect(page.locator('#blist li')).toHaveCount(item.count);
    await expect(page.locator('#bcnt')).toContainText(`${item.count} / 281 条`);
    await expect(page.locator('#bq')).toHaveValue(item.query);
    await expect(row).toBeFocused({ timeout: 10_000 });

    const readings: { top: number; scrollY: number }[] = [];
    for (const wait of [80, 900]) {
      await page.waitForTimeout(wait);
      readings.push(await row.evaluate((el) => ({ top: el.getBoundingClientRect().top, scrollY: window.scrollY })));
    }
    for (const after of readings) {
      expect(Math.abs(after.top - before.top), `${item.motion} ${item.viewport.width} ${item.key} 行顶`).toBeLessThanOrEqual(1);
      expect(Math.abs(after.scrollY - before.scrollY), `${item.motion} ${item.viewport.width} ${item.key} 滚位`).toBeLessThanOrEqual(1);
    }
    expect(Math.abs(readings[1]!.top - readings[0]!.top), '恢复后行顶稳定').toBeLessThanOrEqual(1);
  }
  await page.emulateMedia({ reducedMotion: 'no-preference' });
});
