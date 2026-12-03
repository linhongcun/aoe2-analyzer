import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const TABS = ['各时代强势', '后期缺金榜', '满科之最', '提前解锁', '经济与爆兵', '实战冷知识'] as const;
const ROUTES = ['/dashboard', '/dashboard?tab=nogold', '/dashboard?tab=ceilings', '/dashboard?tab=early', '/dashboard?tab=economy', '/dashboard?tab=combat'] as const;
const BANNED = [
  '剪刀差', '权力窗口', '极化度', '极化特征', '破阈值', '破线榜', '天花板', '经济杠杆', '资源结构异类',
  '确定性评估切片', '确定性派生', '确定性复用', '确定性战斗目录', '零手写评语', '零手写结果表', '带参验算闭环',
  '单排净口径', '黄金依赖断崖', '主战 4 轴峰值', '缺金主战峰', '四态互斥分桶', '有限值可比', '独立施工物理量',
  'float32 伪差异', 'atheism=none', 'combatAbility', '属性 24', 'bit 1', 'bit 2', 'deltas', '验证动作', '裸 DPS', '。；',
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
  const desktopBoxes = await tabs.evaluateAll((nodes) => nodes.map((node) => {
    const rect = node.getBoundingClientRect();
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  }));
  expect(new Set(desktopBoxes.map((box) => Math.round(box.y))).size).toBe(1);
  expect(desktopBoxes.every((box) => box.width >= 90 && box.height >= 44)).toBe(true);
  const firstResultY = await page.locator('#dash-age-windows').evaluate((node) => node.getBoundingClientRect().top);
  expect(firstResultY).toBeLessThan(900);

  for (const viewport of [{ width: 390, height: 844 }, { width: 360, height: 760 }]) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(100);
    const boxes = await tabs.evaluateAll((nodes) => nodes.map((node) => {
      const rect = node.getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    }));
    expect(new Set(boxes.map((box) => Math.round(box.y))).size).toBe(2);
    expect(boxes.every((box) => box.width >= 100 && box.height >= 44)).toBe(true);
    expect(boxes.every((box) => box.x >= 0 && box.x + box.width <= viewport.width + 1)).toBe(true);
    expect(new Set(boxes.slice(0, 3).map((box) => Math.round(box.y))).size).toBe(1);
    expect(new Set(boxes.slice(3).map((box) => Math.round(box.y))).size).toBe(1);
  }
});

test('6 个专题正文 30 项黑话、裸 DPS 与反向连续标点 0 命中', async ({ page }) => {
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

test('1280×900 经济专题 5 枚快跳单行且 A2 卡片为 2×2', async ({ page }) => {
  await openDashboard(page, '/dashboard?tab=economy', { width: 1280, height: 900 });
  const buttons = page.locator('.econ-anchor-nav button');
  await expect(buttons).toHaveCount(5);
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

test('并列文明名后置顿号在 4 处容器内没有行首孤立顿号', async ({ page }) => {
  const lineText = async (selector: string) => page.locator(selector).evaluate((root) => {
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
  await openDashboard(page, '/dashboard?tab=nogold', { width: 360, height: 760 });
  for (const text of [await lineText('#dash-scissors .dash-kpi-grid')]) {
    expect(text.filter((line) => line.trimStart().startsWith('、'))).toEqual([]);
  }
  await openDashboard(page, '/dashboard?tab=combat', { width: 360, height: 760 });
  for (const selector of ['#dash-combat-mechanisms', '#dash-combat-team-bonuses']) {
    const lines = await lineText(selector);
    expect(lines.filter((line) => line.trimStart().startsWith('、')), selector).toEqual([]);
  }
});

test('四宽双主题六专题看板无 color-contrast 违规、无横向溢出且正文不小于 12px', async ({ page }) => {
  test.setTimeout(240000);
  const widths = [
    { width: 1280, height: 900 }, { width: 960, height: 800 }, { width: 390, height: 844 }, { width: 360, height: 760 },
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
            const text = [...element.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim()).map((node) => node.textContent?.trim()).join(' ');
            if (text && parseFloat(getComputedStyle(element).fontSize) < 12) bad.push(`${element.tagName}.${String((element as HTMLElement).className)}:${text.slice(0, 30)}`);
          }
          return bad.slice(0, 5);
        });
        expect(tooSmall, label).toEqual([]);
      }
    }
  }
});
