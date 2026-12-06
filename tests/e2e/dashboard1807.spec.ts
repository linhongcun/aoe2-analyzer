import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const TABS = ['各时代强势', '后期缺金榜', '满科之最', '提前解锁', '经济与爆兵', '实战冷知识'] as const;
const ROUTES = [
  '/dashboard',
  '/dashboard?tab=nogold',
  '/dashboard?tab=ceilings',
  '/dashboard?tab=early',
  '/dashboard?tab=economy',
  '/dashboard?tab=combat',
] as const;
const BANNED = [
  '剪刀差',
  '权力窗口',
  '极化度',
  '极化特征',
  '破阈值',
  '破线榜',
  '天花板',
  '经济杠杆',
  '资源结构异类',
  '确定性评估切片',
  '确定性派生',
  '确定性复用',
  '确定性战斗目录',
  '零手写评语',
  '零手写结果表',
  '带参验算闭环',
  '单排净口径',
  '黄金依赖断崖',
  '主战 4 轴峰值',
  '缺金主战峰',
  '四态互斥分桶',
  '有限值可比',
  '独立施工物理量',
  'float32 伪差异',
  'atheism=none',
  'combatAbility',
  '属性 24',
  'bit 1',
  'bit 2',
  'deltas',
  '验证动作',
  '裸 DPS',
  '。；',
] as const;

const errors = new WeakMap<Page, string[]>();

test.beforeEach(({ page }) => {
  const list: string[] = [];
  errors.set(page, list);
  page.on('pageerror', (error) => list.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') list.push(`console.error: ${message.text()}`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400) list.push(`http ${response.status()}: ${response.url()}`);
  });
});

test.afterEach(async ({ page }) => {
  expect(errors.get(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

async function openDashboard(page: Page, route = '/dashboard', viewport = { width: 1280, height: 900 }, theme: 'light' | 'dark' = 'light') {
  await page.setViewportSize(viewport);
  await page.goto(`./#${route}`, { waitUntil: 'networkidle' });
  await page.evaluate((value) => {
    localStorage.setItem('aoe2-theme', value);
    document.documentElement.dataset.theme = value;
  }, theme);
  await expect(page.getByRole('heading', { level: 1, name: '1v1 数据看板' })).toBeVisible();
  await expect(page.locator('main section[id]').first()).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

function assetNames(page: Page): string[] {
  return (page as unknown as { __assets?: string[] }).__assets ?? [];
}

async function waitScissorsReady(page: Page) {
  await expect(page.locator('#dash-scissors .dash-kpi-grid')).toBeVisible();
}

async function clickScissorsOption(page: Page, groupLabel: '时代' | '排序', optionText: string) {
  const button = page.locator(`#dash-scissors [aria-label="${groupLabel}"] button`, { hasText: optionText });
  await expect(button).toBeVisible();
  await button.click();
}

async function selectNoneMilPeak(page: Page) {
  await clickScissorsOption(page, '排序', '无金主力最强');
}

async function lineText(page: Page, selector: string): Promise<string[]> {
  return page.locator(selector).evaluate((root) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const parts: Array<{ x: number; y: number; text: string }> = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent?.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) {
        if (rect.width > 0 && rect.height > 0) parts.push({ x: rect.x, y: rect.y, text: node.textContent ?? '' });
      }
      range.detach();
    }
    parts.sort((a, b) => a.y - b.y || a.x - b.x);
    const lines: Array<{ top: number; text: string }> = [];
    for (const part of parts) {
      const line = lines.find((item) => Math.abs(item.top - part.y) <= 2);
      if (line) line.text += part.text;
      else lines.push({ top: part.y, text: part.text });
    }
    return lines.map((line) => line.text);
  });
}

async function linesStartingWithComma(page: Page, selector: string): Promise<string[]> {
  const lines = await lineText(page, selector);
  return lines.filter((line) => line.trimStart().startsWith('、'));
}

async function scissorsNowrapViolations(page: Page): Promise<string[]> {
  return page.locator('#dash-scissors').evaluate((root) => {
    const bad: string[] = [];
    for (const element of root.querySelectorAll<HTMLElement>('.num, .nw')) {
      const rects = [...element.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0);
      if (!rects.length) continue;
      const distinctTops = new Set(rects.map((rect) => Math.round(rect.top)));
      const style = getComputedStyle(element);
      const fontSize = parseFloat(style.fontSize) || 12;
      const parsedLineHeight = parseFloat(style.lineHeight);
      const lineHeight = Number.isFinite(parsedLineHeight) ? parsedLineHeight : fontSize * 1.2;
      const height = element.getBoundingClientRect().height;
      if (distinctTops.size > 1 || height > lineHeight * 1.8 + 2) {
        bad.push(`${element.tagName}.${element.className}:${element.textContent?.slice(0, 40) ?? ''}:tops=${distinctTops.size}:h=${height.toFixed(1)}`);
      }
    }
    return bad.slice(0, 10);
  });
}

async function scissorsTouchViolations(page: Page): Promise<string[]> {
  return page.locator('#dash-scissors').evaluate((root) => {
    const bad: string[] = [];
    const targets = root.querySelectorAll<HTMLElement>(
      '.dash-mobile-list .dash-civ-link, .dash-mobile-list .dash-row-compare, .dash-expand-btn, .dash-cross-link-btn, .dash-mobile-rep .dash-rep-link',
    );
    for (const element of targets) {
      const rect = element.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (rect.width + 0.5 < 44 || rect.height + 0.5 < 44) {
        bad.push(
          `${element.tagName}.${element.className}:${element.textContent?.trim().slice(0, 24) ?? ''}:${rect.width.toFixed(1)}x${rect.height.toFixed(1)}`,
        );
      }
    }
    return bad.slice(0, 10);
  });
}

async function scissorsDesktopPeakAlignment(page: Page): Promise<{ count: number; spread: number }> {
  return page.locator('#dash-scissors .dash-scissors-table').evaluate((table) => {
    const xs = [...table.querySelectorAll<HTMLElement>('.dash-peak-units')]
      .map((element) => element.getBoundingClientRect())
      .filter((rect) => rect.width > 0 && rect.height > 0)
      .map((rect) => rect.x);
    return { count: xs.length, spread: xs.length ? Math.max(...xs) - Math.min(...xs) : 0 };
  });
}

test.beforeEach(({ page }) => {
  const assets: string[] = [];
  (page as unknown as { __assets?: string[] }).__assets = assets;
  page.on('request', (request) => {
    const name = request.url().split('/').pop() ?? '';
    if (/\.(?:js|json)$/.test(name)) assets.push(name);
  });
});

test('6 个白话专题桌面单行、手机 3×2 网格且首屏零裁切', async ({ page }) => {
  await openDashboard(page);
  const tabs = page.locator('[role="tab"]');
  await expect(tabs).toHaveCount(6);
  await expect(tabs).toHaveText([...TABS]);
  const desktopBoxes = await tabs.evaluateAll((nodes) =>
    nodes.map((node) => {
      const rect = node.getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    }),
  );
  expect(new Set(desktopBoxes.map((box) => Math.round(box.y))).size).toBe(1);
  expect(desktopBoxes.every((box) => box.width >= 90 && box.height >= 44)).toBe(true);
  const firstResultY = await page.locator('#dash-age-windows').evaluate((node) => node.getBoundingClientRect().top);
  expect(firstResultY).toBeLessThan(900);

  for (const viewport of [
    { width: 390, height: 844 },
    { width: 360, height: 760 },
  ]) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(100);
    const boxes = await tabs.evaluateAll((nodes) =>
      nodes.map((node) => {
        const rect = node.getBoundingClientRect();
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
      }),
    );
    expect(new Set(boxes.map((box) => Math.round(box.y))).size).toBe(2);
    expect(boxes.every((box) => box.width >= 100 && box.height >= 44)).toBe(true);
    expect(boxes.every((box) => box.x >= 0 && box.x + box.width <= viewport.width + 1)).toBe(true);
    expect(new Set(boxes.slice(0, 3).map((box) => Math.round(box.y))).size).toBe(1);
    expect(new Set(boxes.slice(3).map((box) => Math.round(box.y))).size).toBe(1);
  }
});

test('6 个专题正文 33 项黑话、裸 DPS 与反向连续标点 0 命中', async ({ page }) => {
  for (const route of ROUTES) {
    await openDashboard(page, route);
    await page.waitForTimeout(700);
    const text = await page.locator('#dashboard').innerText();
    for (const term of BANNED) expect(text, `${route} contains ${term}`).not.toContain(term);
  }
});

test('旧锚点单次静默替换、非法 theater 清理与未知专题白话提示', async ({ page }) => {
  await openDashboard(page, '/dashboard?tab=windows#dash-scissors');
  await expect(page).toHaveURL(/#\/dashboard\?tab=nogold$/);
  await expect(page.getByRole('tab', { name: '后期缺金榜' })).toHaveAttribute('aria-selected', 'true');

  await openDashboard(page, '/dashboard?tab=ceilings#thresholds-early');
  await expect(page).toHaveURL(/#\/dashboard\?tab=early$/);
  await expect(page.getByRole('tab', { name: '提前解锁' })).toHaveAttribute('aria-selected', 'true');

  await openDashboard(page, '/dashboard?tab=economy&theater=naval#unknown-anchor');
  await expect(page).toHaveURL(/#\/dashboard\?tab=economy$/);

  await openDashboard(page, '/dashboard?tab=nope');
  await expect(page).toHaveURL(/#\/dashboard$/);
  await expect(page.locator('.dash-fallback-banner')).toContainText('未找到「nope」专题，已为你切回默认专题「各时代强势」。');
  await page.getByRole('button', { name: '关闭提示' }).click();
  await expect(page.locator('.dash-fallback-banner')).toHaveCount(0);
});

test('windows 冷开不请求缺金或海战切片，early 冷开不请求满科引擎且网格样式生效', async ({ page }) => {
  await openDashboard(page, '/dashboard');
  await page.waitForTimeout(1000);
  expect(assetNames(page).some((name) => name.includes('a4_none') || name.includes('naval'))).toBe(false);
  expect(assetNames(page).some((name) => /^civ_evaluation(?:-[^/]*)?\.json$/.test(name))).toBe(true);

  await openDashboard(page, '/dashboard?tab=early');
  await page.waitForTimeout(1200);
  const assets = assetNames(page);
  expect(assets.some((name) => name.startsWith('CeilingsView-'))).toBe(false);
  expect(assets.some((name) => name.startsWith('dashboardCeilings-'))).toBe(false);
  expect(assets.some((name) => name.startsWith('dashboardCeilingsEarly-'))).toBe(true);
  await expect(page.locator('.ceil-early-grid').first()).toHaveCSS('display', 'grid');
});

test('nogold 跨专题指路冷加载、刷新不重复滚动、后退热缓存复点无竞态', async ({ page }) => {
  await openDashboard(page, '/dashboard?tab=nogold', { width: 390, height: 844 });
  const crossLink = page.locator('.dash-cross-link-btn');
  await expect(crossLink).toBeVisible();
  await crossLink.click();
  await expect(page).toHaveURL(/#\/dashboard\?tab=economy$/);
  await expect(page.locator('#dash-econ-a2')).toBeVisible();
  await expect.poll(async () => page.locator('#dash-econ-a2').evaluate((node) => node.getBoundingClientRect().top)).toBeLessThan(844);
  await expect.poll(async () => page.locator('#dash-econ-a2').evaluate((node) => node.getBoundingClientRect().top)).toBeGreaterThan(50);

  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('#dash-econ-a2')).toBeVisible();
  expect(await page.evaluate(() => scrollY)).toBe(0);

  await page.goBack({ waitUntil: 'networkidle' });
  await expect(page).toHaveURL(/#\/dashboard\?tab=nogold$/);
  await expect(crossLink).toBeVisible();
  await crossLink.scrollIntoViewIfNeeded();
  await crossLink.click();
  await expect(page).toHaveURL(/#\/dashboard\?tab=economy$/);
  await expect(page.locator('#dash-econ-a2')).toBeVisible();
  await expect.poll(async () => page.locator('#dash-econ-a2').evaluate((node) => node.getBoundingClientRect().top)).toBeLessThan(844);
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(500);
});

test('issue 1818 nogold 三时代卡 3、代表兵种名、僧侣去重与蜀双轴桌面端正确', async ({ page }) => {
  await openDashboard(page, '/dashboard?tab=nogold', { width: 1280, height: 900 });
  await waitScissorsReady(page);
  const cards = page.locator('#dash-scissors .dash-kpi');
  await expect(cards).toHaveCount(3);
  await expect(cards.nth(0)).toContainText('断金后均分掉最多');
  await expect(cards.nth(1)).toContainText('没金时 7 项均分最高');
  await expect(cards.nth(2)).toContainText('没金时主力最高分');
  await expect(cards.nth(2)).toContainText('9.6');
  await expect(cards.nth(2)).toContainText('马扎尔');
  await expect(cards.nth(2)).toContainText('精锐马扎尔骠骑');
  expect(await cards.nth(2).locator('small strong').count()).toBe(0);

  await selectNoneMilPeak(page);
  await page.locator('#dash-scissors .dash-expand-btn').click();
  const rows = page.locator('#dash-scissors .dash-scissors-table tbody tr');
  const magyars = rows.filter({ hasText: '马扎尔' }).first();
  await expect(magyars.locator('.dash-peak-score')).toHaveText('9.6');
  await expect(magyars.locator('.dash-peak-unit')).toHaveText('精锐马扎尔骠骑');
  await expect(magyars.locator('.dash-peak-axis')).toHaveText('（骑兵）');
  await expect(rows.filter({ hasText: '马来' }).first().locator('.dash-peak-unit')).toHaveText('双手剑士');
  await expect(rows.filter({ hasText: '图皮' }).first().locator('.dash-peak-unit')).toHaveText('投石手');
  await expect(rows.filter({ hasText: '波兰' }).first().locator('.dash-peak-unit')).toHaveText('波兰翼骑兵');

  const bohemians = rows.filter({ hasText: '波希米亚' }).first();
  await expect(bohemians.locator('.dash-rank-badge')).toContainText('第 5');
  await expect(bohemians.locator('.dash-peak-score')).toHaveText('8.8');
  await expect(bohemians.locator('.dash-peak-unit')).toHaveText('僧侣');
  await expect(bohemians.locator('.dash-peak-axis')).toHaveCount(0);
  await expect(bohemians).not.toContainText('僧侣（僧侣）');

  const sectionText = await page.locator('#dash-scissors').innerText();
  expect(sectionText).not.toMatch(/（[^）]*，[+−-]\d+\.\d）/);
  expect(sectionText).not.toContain('+5.3');
  expect(sectionText).not.toContain('+2.7');
  expect(sectionText).not.toContain('+1.0');
  expect(await page.locator('#dash-scissors .dash-scissors-table .dash-peak-cell a').count()).toBe(0);
  const compareLink = magyars.locator('.dash-row-compare');
  await expect(compareLink).toBeVisible();
  const compareHref = await compareLink.getAttribute('href');
  expect(compareHref).toContain('compare');
  expect(compareHref).toContain('a=Magyars');
  expect(compareHref).toContain('gold=none');
  const civLink = magyars.locator('.dash-civ-link');
  await expect(civLink).toBeVisible();
  await expect(civLink).toHaveAttribute('href', '#/civ/Magyars');
  await expect(page.locator('#dash-scissors .dash-expand-btn')).toBeVisible();

  await clickScissorsOption(page, '时代', '城堡');
  await expect(cards.nth(2)).toContainText('9.6');
  await expect(cards.nth(2)).toContainText('马扎尔');
  await expect(cards.nth(2)).toContainText('马扎尔骠骑');
  await page.locator('#dash-scissors .dash-expand-btn').click();
  const shu = rows.filter({ hasText: '蜀' }).first();
  await expect(shu.locator('.dash-rank-badge')).toContainText('第 55');
  await expect(shu.locator('.dash-peak-score')).toHaveText('4.1');
  expect(await shu.locator('.dash-peak-item').evaluateAll((nodes) => nodes.map((node) => node.textContent))).toEqual([
    '精锐掷矛手（远程）、',
    '长枪兵（步兵）',
  ]);
  expect(await shu.locator('wbr').count()).toBe(1);

  await clickScissorsOption(page, '时代', '封建');
  await expect(cards.nth(2)).toContainText('9.3');
  await expect(cards.nth(2)).toContainText('女真');
  await expect(cards.nth(2)).toContainText('斥候骑兵');
  await expect(page.locator('#dash-scissors .dash-list-note')).toHaveText(
    '主力列兵种为该轴首推免金代表，分数反映整条轴无金表现；免金转化科技按已研究生效计。点文明名看文明详情；点行尾「去对比」会带入缺金状态，可在文明对比页看科技前提与逐轴相对有金的分差，对侧文明自动补齐。',
  );

  await clickScissorsOption(page, '时代', '帝王');
  await selectNoneMilPeak(page);
  const imperialMagyars = rows.filter({ hasText: '马扎尔' }).first();
  await imperialMagyars.locator('.dash-row-compare').click();
  await expect(page).toHaveURL(/#\/compare\?.*a=Magyars.*gold=none/);
  await expect(page.locator('#compare-eval')).toBeVisible();
});

test('issue 1818 nogold 390 手机卡片僧侣去重、蜀双轴与触控结构正确', async ({ page }) => {
  await openDashboard(page, '/dashboard?tab=nogold', { width: 390, height: 844 });
  await waitScissorsReady(page);
  await selectNoneMilPeak(page);
  await expect(page.locator('#dash-scissors .dash-scissors-table')).toBeHidden();
  const cards = page.locator('#dash-scissors .dash-mobile-list > li');
  const bohemians = cards.filter({ hasText: '波希米亚' }).first();
  await expect(bohemians.locator('.dash-peak-score')).toHaveText('8.8');
  await expect(bohemians.locator('.dash-peak-unit')).toHaveText('僧侣');
  await expect(bohemians.locator('.dash-peak-axis')).toHaveCount(0);
  await expect(bohemians).not.toContainText('僧侣（僧侣）');
  const peakDd = bohemians.locator('dd.dash-peak-dd');
  await expect(peakDd).toHaveCSS('white-space', 'normal');
  await expect(bohemians.locator('dt', { hasText: '无金最强主力' })).toHaveCSS('white-space', 'nowrap');
  await expect(bohemians.locator('.dash-civ-link')).toBeVisible();
  await expect(bohemians.locator('.dash-row-compare')).toBeVisible();

  await clickScissorsOption(page, '时代', '城堡');
  await page.locator('#dash-scissors .dash-expand-btn').click();
  const shu = cards.filter({ hasText: '蜀' }).first();
  await expect(shu.locator('.dash-peak-score')).toHaveText('4.1');
  expect(await shu.locator('.dash-peak-item').evaluateAll((nodes) => nodes.map((node) => node.textContent))).toEqual([
    '精锐掷矛手（远程）、',
    '长枪兵（步兵）',
  ]);
  expect(await scissorsTouchViolations(page)).toEqual([]);
  expect(await scissorsNowrapViolations(page)).toEqual([]);
});

test('390 首屏可见首条排名、四处榜单去重减高、单字触控与同行对齐达标', async ({ page }) => {
  const auditRows = (selector: string) =>
    page.locator(selector).evaluate((root) => {
      const visible = (el: HTMLElement) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };
      const detailBtns = [...root.querySelectorAll<HTMLElement>('a')].filter((a) => visible(a) && a.textContent?.trim() === '文明详情').length;
      const smallTouch: string[] = [];
      for (const a of root.querySelectorAll<HTMLElement>('.dash-civ-link, .dash-row-compare')) {
        if (!visible(a)) continue;
        const r = a.getBoundingClientRect();
        if (r.width + 0.5 < 44 || r.height + 0.5 < 44) smallTouch.push(`${a.className}:${a.textContent?.trim()}:${r.width.toFixed(1)}x${r.height.toFixed(1)}`);
      }
      const misaligned: string[] = [];
      for (const head of root.querySelectorAll<HTMLElement>('.dash-mini-main, .dash-mobile-head.dash-row-head')) {
        const civ = head.querySelector<HTMLElement>('.dash-civ-link');
        const cmp = head.querySelector<HTMLElement>('.dash-row-compare');
        if (!civ || !cmp || !visible(civ) || !visible(cmp)) continue;
        const rc = civ.getBoundingClientRect();
        const rm = cmp.getBoundingClientRect();
        const diff = Math.abs(rc.top + rc.height / 2 - (rm.top + rm.height / 2));
        if (rm.left > rc.left && diff >= 6) misaligned.push(`${civ.textContent?.trim()}:${diff.toFixed(1)}`);
      }
      const nestedRep = root.querySelectorAll('.dash-rep-link a').length;
      return { detailBtns, smallTouch, misaligned, nestedRep };
    });

  await openDashboard(page, '/dashboard', { width: 390, height: 844 });
  await expect(page.locator('#dash-age-windows .dash-mini-ranking li').first()).toBeVisible();
  const firstTop = await page.locator('#dash-age-windows .dash-mini-ranking li').first().evaluate((n) => n.getBoundingClientRect().top);
  expect(firstTop).toBeLessThan(844);
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(7190);
  const landVisibleRows = await page.locator('#dash-age-windows .dash-mini-ranking > li, #dash-polarization .dash-mini-ranking > li').evaluateAll(
    (nodes) => nodes.filter((n) => n.getBoundingClientRect().height > 0).length,
  );
  expect(landVisibleRows).toBe(30);
  expect(await auditRows('.dash-windows')).toEqual({ detailBtns: 0, smallTouch: [], misaligned: [], nestedRep: 0 });

  await openDashboard(page, '/dashboard?theater=naval', { width: 390, height: 844 });
  await expect(page.locator('#dash-naval .dash-mobile-list > li').first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(3270);
  expect(await page.locator('#dash-naval .dash-mobile-list > li').count()).toBe(5);
  expect(await auditRows('#dash-naval')).toEqual({ detailBtns: 0, smallTouch: [], misaligned: [], nestedRep: 0 });

  await openDashboard(page, '/dashboard?tab=nogold', { width: 390, height: 844 });
  await waitScissorsReady(page);
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(4470);
  expect(await page.locator('#dash-scissors .dash-mobile-list > li').count()).toBe(5);
  expect(await auditRows('#dash-scissors')).toEqual({ detailBtns: 0, smallTouch: [], misaligned: [], nestedRep: 0 });

  await openDashboard(page, '/dashboard?tab=nogold', { width: 360, height: 760 });
  await waitScissorsReady(page);
  await clickScissorsOption(page, '时代', '城堡');
  await selectNoneMilPeak(page);
  await page.locator('#dash-scissors .dash-expand-btn').click();
  const shuCard = page.locator('#dash-scissors .dash-mobile-list > li', { hasText: '蜀' }).first();
  for (const sel of ['.dash-civ-link', '.dash-row-compare']) {
    const box = await shuCard.locator(sel).boundingBox();
    expect(box, `360 蜀 ${sel}`).not.toBeNull();
    expect(box!.width).toBeGreaterThanOrEqual(43.5);
    expect(box!.height).toBeGreaterThanOrEqual(43.5);
  }
});

test('1280×900 经济专题 6 枚快跳单行且 A2 卡片为 2×2', async ({ page }) => {
  await openDashboard(page, '/dashboard?tab=economy', { width: 1280, height: 900 });
  const buttons = page.locator('.econ-anchor-nav button');
  await expect(buttons).toHaveCount(6);
  const buttonTops = await buttons.evaluateAll((nodes) => nodes.map((node) => Math.round(node.getBoundingClientRect().top)));
  expect(new Set(buttonTops).size).toBe(1);

  const cards = page.locator('.econ-a2-card');
  await expect(cards).toHaveCount(4);
  const cardTops = await cards.evaluateAll((nodes) => nodes.map((node) => Math.round(node.getBoundingClientRect().top)));
  const rows = new Map<number, number>();
  for (const top of cardTops) {
    const rowTop = [...rows.keys()].find((known) => Math.abs(known - top) <= 2) ?? top;
    rows.set(rowTop, (rows.get(rowTop) ?? 0) + 1);
  }
  expect([...rows.values()].sort((a, b) => a - b)).toEqual([2, 2]);
});

test('并列文明名与蜀双轴后置顿号在 5 处容器内没有行首孤立顿号', async ({ page }) => {
  await openDashboard(page, '/dashboard?tab=nogold', { width: 360, height: 760 });
  await waitScissorsReady(page);
  await selectNoneMilPeak(page);
  for (const selector of ['#dash-scissors .dash-kpi-grid', '#dash-scissors .dash-mobile-list', '#dash-scissors .dash-scissors-table']) {
    expect(await linesStartingWithComma(page, selector), selector).toEqual([]);
  }

  await clickScissorsOption(page, '时代', '城堡');
  await page.locator('#dash-scissors .dash-expand-btn').click();
  await expect(page.locator('#dash-scissors .dash-mobile-list > li', { hasText: '蜀' })).toBeVisible();
  for (const selector of ['#dash-scissors .dash-kpi-grid', '#dash-scissors .dash-mobile-list', '#dash-scissors .dash-scissors-table']) {
    expect(await linesStartingWithComma(page, selector), `castle ${selector}`).toEqual([]);
  }
  await page.waitForLoadState('networkidle');

  await openDashboard(page, '/dashboard?tab=combat', { width: 360, height: 760 });
  for (const selector of ['#dash-combat-mechanisms', '#dash-combat-team-bonuses']) {
    expect(await linesStartingWithComma(page, selector), selector).toEqual([]);
  }
});

test('四宽双主题六专题看板无 color-contrast 违规、无横向溢出且正文不小于 12px', async ({ page }) => {
  test.setTimeout(240000);
  const widths = [
    { width: 1280, height: 900 },
    { width: 960, height: 800 },
    { width: 390, height: 844 },
    { width: 360, height: 760 },
  ];
  for (const viewport of widths) {
    for (const route of ROUTES) {
      await openDashboard(page, route, viewport, 'light');
      await page.waitForTimeout(500);
      for (const theme of ['light', 'dark'] as const) {
        await page.evaluate((value) => {
          localStorage.setItem('aoe2-theme', value);
          document.documentElement.dataset.theme = value;
        }, theme);
        const label = `${theme} ${viewport.width} ${route}`;
        const result = await new AxeBuilder({ page }).include('#dashboard').withRules(['color-contrast']).analyze();
        expect(result.violations, label).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        const tooSmall = await page.locator('#dashboard').evaluate((root) => {
          const bad: string[] = [];
          for (const element of root.querySelectorAll('*')) {
            const text = [...element.childNodes]
              .filter((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())
              .map((node) => node.textContent?.trim())
              .join(' ');
            if (text && parseFloat(getComputedStyle(element).fontSize) < 12)
              bad.push(`${element.tagName}.${String((element as HTMLElement).className)}:${text.slice(0, 30)}`);
          }
          return bad.slice(0, 5);
        });
        expect(tooSmall, label).toEqual([]);
        if (route === '/dashboard?tab=nogold') {
          expect(await scissorsNowrapViolations(page), label).toEqual([]);
        }
      }
      if (route === '/dashboard?tab=nogold') {
        for (const selector of ['#dash-scissors .dash-kpi-grid', '#dash-scissors .dash-mobile-list', '#dash-scissors .dash-scissors-table']) {
          expect(await linesStartingWithComma(page, selector), `${viewport.width} ${selector}`).toEqual([]);
        }
        if (viewport.width <= 760) {
          expect(await scissorsTouchViolations(page), `${viewport.width} touch`).toEqual([]);
        } else {
          const alignment = await scissorsDesktopPeakAlignment(page);
          expect(alignment.count, `${viewport.width} peak count`).toBeGreaterThanOrEqual(8);
          expect(alignment.spread, `${viewport.width} peak alignment`).toBeLessThanOrEqual(1);
        }
      }
    }
  }
});
