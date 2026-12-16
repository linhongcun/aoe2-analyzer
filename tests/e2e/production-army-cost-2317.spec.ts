import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, hashParams, pickAge, test, type Page } from './fixtures';

const ARMY_DESC = '从已完成科技起算，补齐阵容新增多少训练与研究费？';
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const MODE_TITLES = ['持续生产', '训练总价', '跨文明训练对照', '阵容新增费用'] as const;

type Rect = { x: number; y: number; width: number; height: number };
type HeadGeometry = {
  scrollY: number;
  documentScrollWidth: number;
  innerWidth: number;
  crumbs: Rect;
  h1: Rect;
  desc: Rect & { lines: number; text: string; whiteSpace: string };
  nav: Rect;
  entries: (Rect & { text: string })[];
};
type ModeKey = 'legacy' | 'total' | 'compare' | 'army';
type ModeDef = { key: ModeKey; title: (typeof MODE_TITLES)[number]; hash: string; ready: string };

const MODES: ModeDef[] = [
  { key: 'legacy', title: '持续生产', hash: '/production', ready: '[data-testid="production-page"]' },
  { key: 'total', title: '训练总价', hash: '/production?mode=train-total', ready: '[data-testid="train-total-page"]' },
  {
    key: 'compare',
    title: '跨文明训练对照',
    hash: '/production?mode=train-compare&v=1&unit=38&age=3&n=10&civs=Franks,Huns',
    ready: '[data-testid="train-compare-page"]',
  },
  { key: 'army', title: '阵容新增费用', hash: '/production?mode=army-cost', ready: '[data-testid="army-cost-page"]' },
];

function armyCostHash({
  civ = 'Franks',
  age = '4',
  rows = [],
  done = [],
  targets = [],
}: {
  civ?: string;
  age?: string;
  rows?: { unit: number; qty: string }[];
  done?: string[];
  targets?: string[];
} = {}) {
  return (
    '/production?' +
    new URLSearchParams({
      mode: 'army-cost',
      acv: '1',
      acdata: '188329',
      civ,
      age,
      acunits: JSON.stringify(rows),
      acdone: JSON.stringify(done),
      actargets: JSON.stringify(targets),
    }).toString()
  );
}

const EXAMPLE_HASH = armyCostHash({ rows: [{ unit: 569, qty: '10' }] });
const BAD_ARMY_HASH = '/production?mode=army-cost&acv=1&acdata=188329&civ=Franks&age=4&acunits=bad&acdone=%5B%5D&actargets=%5B%5D';

async function settleLayout(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}

async function scrollPageTop(page: Page): Promise<void> {
  await page.evaluate(() => window.scrollTo({ left: 0, top: 0, behavior: 'auto' }));
  await settleLayout(page);
}

async function waitForScrollSteady(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        let last = window.scrollY;
        let steady = 0;
        const frame = () => {
          steady = window.scrollY === last ? steady + 1 : 0;
          last = window.scrollY;
          if (steady >= 3) resolve();
          else requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      }),
  );
}

async function headGeometry(page: Page): Promise<HeadGeometry> {
  await settleLayout(page);
  return page.evaluate(() => {
    const rectOf = (selector: string) => {
      const el = document.querySelector(selector);
      if (!el) throw new Error(`missing ${selector}`);
      const rect = el.getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    };
    const lineCount = (el: Element) => {
      const lines: { top: number; bottom: number }[] = [];
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent?.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const rect of [...range.getClientRects()].filter((item) => item.width > 0 && item.height > 0)) {
          const line = lines.find((item) => rect.top < item.bottom - 2 && rect.bottom > item.top + 2);
          if (line) {
            line.top = Math.min(line.top, rect.top);
            line.bottom = Math.max(line.bottom, rect.bottom);
          } else {
            lines.push({ top: rect.top, bottom: rect.bottom });
          }
        }
      }
      return lines.length;
    };
    const descEl = document.querySelector('.prod-head .tool-head-desc');
    if (!descEl) throw new Error('missing production description');
    const descRect = descEl.getBoundingClientRect();
    return {
      scrollY: window.scrollY,
      documentScrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      crumbs: rectOf('.prod-head .crumbs'),
      h1: rectOf('.prod-head h1'),
      desc: {
        x: descRect.x,
        y: descRect.y,
        width: descRect.width,
        height: descRect.height,
        lines: lineCount(descEl),
        text: descEl.textContent ?? '',
        whiteSpace: getComputedStyle(descEl).whiteSpace,
      },
      nav: rectOf('nav.team-sections'),
      entries: [...document.querySelectorAll('.prod-mode-item > .community-tool-entry')].map((el) => {
        const rect = el.getBoundingClientRect();
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, text: (el.textContent ?? '').trim() };
      }),
    };
  });
}

function expectRectClose(actual: Rect, expected: Rect, label: string, keys: (keyof Rect)[] = ['x', 'y', 'width', 'height']): void {
  for (const key of keys) expect(Math.abs(actual[key] - expected[key]), `${label} ${key}`).toBeLessThanOrEqual(1);
}

function expectSameHead(actual: HeadGeometry, expected: HeadGeometry, label: string, strictCopyWidth = true): void {
  expect(actual.scrollY, `${label} 页顶`).toBe(0);
  expectRectClose(actual.crumbs, expected.crumbs, `${label} 面包屑`);
  expectRectClose(actual.h1, expected.h1, `${label} 标题`, strictCopyWidth ? undefined : ['x', 'y', 'height']);
  expectRectClose(actual.desc, expected.desc, `${label} 导语`, strictCopyWidth ? undefined : ['x', 'y', 'height']);
  expectRectClose(actual.nav, expected.nav, `${label} 模式导航`);
  expect(
    actual.entries.map((entry) => entry.text),
    `${label} 四个模式`,
  ).toEqual([...MODE_TITLES]);
  expect(actual.entries, `${label} 模式格数量`).toHaveLength(4);
  for (const [index, entry] of actual.entries.entries()) {
    expectRectClose(entry, expected.entries[index]!, `${label} 模式格 ${entry.text}`);
  }
}

async function openMode(page: Page, openHash: (hash: string, opts?: object) => Promise<void>, mode: ModeDef, viewport: { width: number; height: number }) {
  await openHash(mode.hash, { ready: mode.ready, viewport, waitFonts: true });
  await expect(page.getByRole('heading', { level: 1, name: mode.title, exact: true })).toBeVisible();
  await scrollPageTop(page);
}

async function clickMode(page: Page, mode: ModeDef): Promise<void> {
  expect(await page.evaluate(() => window.scrollY), `${mode.title} 切换前保持页顶`).toBe(0);
  await page.getByRole('navigation', { name: '生产模式' }).getByRole('link', { name: mode.title, exact: true }).click();
  await expect(page.locator(mode.ready)).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: mode.title, exact: true })).toBeVisible();
  await settleLayout(page);
}

async function pickerMetrics(page: Page, selector: string) {
  return page.locator(selector).evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const textEl = el.querySelector('.cp-name, .agep-trigger-text');
    const lines: { top: number; bottom: number }[] = [];
    if (textEl) {
      const walker = document.createTreeWalker(textEl, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent?.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const item of [...range.getClientRects()].filter((entry) => entry.width > 0 && entry.height > 0)) {
          const line = lines.find((entry) => item.top < entry.bottom - 2 && item.bottom > entry.top + 2);
          if (line) {
            line.top = Math.min(line.top, item.top);
            line.bottom = Math.max(line.bottom, item.bottom);
          } else lines.push({ top: item.top, bottom: item.bottom });
        }
      }
    }
    return {
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
      lines: lines.length,
      scrollWidth: textEl?.scrollWidth ?? 0,
      clientWidth: textEl?.clientWidth ?? 0,
      text: textEl?.textContent ?? '',
      aria: el.getAttribute('aria-label') ?? '',
    };
  });
}

async function expectPickerPair(page: Page, width: number, civSelector: string, ageSelector: string, label: string) {
  const civ = await pickerMetrics(page, civSelector);
  const age = await pickerMetrics(page, ageSelector);
  const expectedWidth = width === 360 ? 139 : 154;
  for (const [name, item] of [
    ['文明', civ],
    ['时代', age],
  ] as const) {
    expect(Math.abs(item.width - expectedWidth), `${label} ${name}宽`).toBeLessThanOrEqual(0.6);
    expect(item.height, `${label} ${name}高`).toBeGreaterThanOrEqual(44);
  }
  expect(Math.abs(civ.width - age.width), `${label} 双列同宽`).toBeLessThanOrEqual(1);
  expect(Math.abs(civ.height - age.height), `${label} 双列等高`).toBeLessThanOrEqual(1);
  expect(Math.abs(civ.y - age.y), `${label} 双列同排`).toBeLessThanOrEqual(1);
  return { civ, age };
}

async function expectExampleAmounts(page: Page): Promise<void> {
  const grids = await page
    .locator('.army-results .army-resources')
    .evaluateAll((groups) =>
      groups.map((group) =>
        Object.fromEntries([...group.children].map((item) => [item.querySelector('span')?.textContent, item.querySelector('strong')?.textContent])),
      ),
    );
  expect(grids.slice(0, 3), '法兰克 10 游侠三组金额').toEqual([
    { 食物: '2,200', 木材: '0', 黄金: '1,800', 石料: '0' },
    { 食物: '600', 木材: '0', 黄金: '750', 石料: '0' },
    { 食物: '1,600', 木材: '0', 黄金: '1,050', 石料: '0' },
  ]);
}

test('2317-1：窄屏四常驻模式双向切换与阵容费用关键状态页头零位移', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  for (const viewport of [
    { width: 360, height: 800 },
    { width: 390, height: 844 },
    { width: 720, height: 900 },
  ]) {
    const label = `${viewport.width} 窄屏`;
    const baseline = new Map<ModeKey, HeadGeometry>();
    for (const mode of MODES) {
      await openMode(page, openHash, mode, viewport);
      baseline.set(mode.key, await headGeometry(page));
    }
    const baseLegacy = baseline.get('legacy')!;
    for (const mode of MODES) {
      const geometry = baseline.get(mode.key)!;
      expectSameHead(geometry, baseLegacy, `${label} ${mode.title} 直达`);
      expect(geometry.desc.lines, `${label} ${mode.title} 导语单行`).toBe(1);
    }
    expect(baseLegacy.documentScrollWidth, `${label} 零横溢`).toBeLessThanOrEqual(viewport.width);

    let current: ModeKey = 'legacy';
    await openMode(page, openHash, MODES[0]!, viewport);
    for (const from of MODES) {
      for (const to of MODES) {
        if (from.key === to.key) continue;
        if (current !== from.key) {
          await openMode(page, openHash, from, viewport);
        }
        await clickMode(page, to);
        const geometry = await headGeometry(page);
        expectSameHead(geometry, baseline.get(to.key)!, `${label} ${from.title} 切 ${to.title}`);
        expect(geometry.desc.lines, `${label} ${to.title} 切后导语单行`).toBe(1);
        current = to.key;
      }
    }

    await openHash('/production?mode=army-cost', { ready: '[data-testid="army-cost-page"]', viewport, waitFonts: true });
    await scrollPageTop(page);
    expectSameHead(await headGeometry(page), baseLegacy, `${label} 空账页头`);
    await expect(page.locator('.army-boundary').first()).toContainText('本期只算新增训练与研究。');

    await openHash(EXAMPLE_HASH, { ready: '#army-result-title', viewport, waitFonts: true });
    await scrollPageTop(page);
    expectSameHead(await headGeometry(page), baseLegacy, `${label} 示例账页头`);

    await page.getByRole('button', { name: '编辑研究', exact: true }).click();
    await expect(page.getByRole('heading', { level: 2, name: '编辑研究', exact: true })).toBeFocused();
    await scrollPageTop(page);
    expectSameHead(await headGeometry(page), baseLegacy, `${label} 编辑研究页头`);
    await page.getByRole('button', { name: '完成编辑', exact: true }).click();
    await expect(page.getByRole('button', { name: '编辑研究', exact: true })).toBeFocused();

    await openHash(EXAMPLE_HASH, { ready: '#army-result-title', viewport, waitFonts: true });
    await page.getByRole('link', { name: '用这些兵种规划持续生产', exact: true }).click();
    await expect(page.getByTestId('army-supply-page')).toBeVisible();
    await scrollPageTop(page);
    await page.getByRole('navigation', { name: '生产模式' }).getByRole('link', { name: '阵容新增费用', exact: true }).click();
    await expect(page.getByTestId('army-cost-page')).toBeVisible();
    await expect(page.getByText('原兵种、数量和研究状态未更改。', { exact: true })).toBeVisible();
    expectSameHead(await headGeometry(page), baseLegacy, `${label} 补给回原账页头`);

    await openHash(MODES[2]!.hash, { ready: MODES[2]!.ready, viewport, waitFonts: true });
    await page.getByRole('navigation', { name: '生产模式' }).getByRole('link', { name: '阵容新增费用', exact: true }).click();
    await expect(page.getByTestId('army-cost-page')).toBeVisible();
    await scrollPageTop(page);
    expectSameHead(await headGeometry(page), baseLegacy, `${label} 对照恢复草稿页头`);

    await openHash(BAD_ARMY_HASH, { ready: '[data-testid="army-cost-page"]', viewport, waitFonts: true });
    await expect(page.getByRole('heading', { level: 2, name: '无法打开这个方案链接', exact: true })).toBeVisible();
    await scrollPageTop(page);
    expectSameHead(await headGeometry(page), baseLegacy, `${label} 坏链提示页头`);
  }

  await openHash('/production?mode=army-cost', { ready: '[data-testid="army-cost-page"]', viewport: { width: 320, height: 740 }, waitFonts: true });
  const narrow = await headGeometry(page);
  expect(narrow.desc.text).toBe(ARMY_DESC);
  expect(narrow.desc.lines, '320 导语允许自然折行').toBeGreaterThan(1);
  expect(narrow.desc.whiteSpace, '320 导语未禁用折行').toBe('normal');
  expect(narrow.documentScrollWidth, '320 零横溢').toBeLessThanOrEqual(320);
  await expect(page.locator('.prod-head .tool-head-desc')).toBeVisible();
});

test('2317-2：360 与 390 文明时代选择器同排等高、整词单行、省略全名与双主题无障碍', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const viewport of [
    { width: 360, height: 800 },
    { width: 390, height: 844 },
  ]) {
    const label = `${viewport.width} 选择器`;
    await openHash('/production?mode=train-total', { ready: '[data-testid="train-total-page"]', viewport, waitFonts: true });
    const train = await expectPickerPair(page, viewport.width, '#train-total-civ', '#train-total-age', `${label} 训练总价`);
    await openHash('/production?mode=army-cost', { ready: '[data-testid="army-cost-page"]', viewport, waitFonts: true });
    const army = await expectPickerPair(page, viewport.width, '#army-civ', '#army-age', `${label} 阵容新增费用`);
    expect(Math.abs(army.civ.width - train.civ.width), `${label} 文明宽对照训练总价`).toBeLessThanOrEqual(1);
    expect(Math.abs(army.age.width - train.age.width), `${label} 时代宽对照训练总价`).toBeLessThanOrEqual(1);

    for (const age of ['1', '2', '3', '4']) {
      await pickAge(page, '#army-age', age);
      const item = await pickerMetrics(page, '#army-age');
      expect(item.lines, `${label} 时代 ${age} 单行`).toBe(1);
      expect(item.scrollWidth - item.clientWidth, `${label} 时代 ${age} 不截断`).toBeLessThanOrEqual(1);
      expect(item.height, `${label} 时代 ${age} 高`).toBeGreaterThanOrEqual(44);
    }

    for (const [civ, zh] of [
      ['Hindustanis', '印度斯坦'],
      ['Saxons', '撒克逊人'],
      ['Muisca', '穆伊斯卡'],
    ] as const) {
      await openHash(armyCostHash({ civ }), { ready: '#army-civ', viewport, waitFonts: true });
      const item = await pickerMetrics(page, '#army-civ');
      expect(item.lines, `${label} ${zh} 单行`).toBe(1);
      expect(item.scrollWidth - item.clientWidth, `${label} ${zh} 完整不截断`).toBeLessThanOrEqual(1);
      expect(item.height, `${label} ${zh} 不撑高`).toBeGreaterThanOrEqual(44);
    }

    await openHash(armyCostHash({ civ: 'Ethiopians' }), { ready: '#army-civ', viewport, waitFonts: true });
    const ethiopian = await pickerMetrics(page, '#army-civ');
    expect(ethiopian.lines, `${label} 埃塞俄比亚收起单行`).toBe(1);
    expect(ethiopian.height, `${label} 埃塞俄比亚不低于触控高度`).toBeGreaterThanOrEqual(44);
    expect(ethiopian.height, `${label} 埃塞俄比亚不撑高`).toBeLessThanOrEqual(45);
    expect(ethiopian.aria, `${label} 埃塞俄比亚无障碍全名`).toContain('埃塞俄比亚');
    if (viewport.width === 360) {
      expect(ethiopian.scrollWidth, '360 埃塞俄比亚按共享规则省略').toBeGreaterThan(ethiopian.clientWidth + 1);
    } else {
      expect(ethiopian.scrollWidth - ethiopian.clientWidth, '390 埃塞俄比亚完整不截断').toBeLessThanOrEqual(1);
    }
    await page.locator('#army-civ').click();
    const panel = page.locator('.cp-panel');
    await expect(panel).toBeVisible();
    await expect(panel.locator('[role="option"][data-civ="Ethiopians"]')).toContainText('埃塞俄比亚');
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(page.locator('#army-civ')).toBeFocused();
    await expectNoHorizontalOverflow(page, `${label} 零横溢`);
  }

  await openHash('/production?mode=army-cost', {
    ready: '[data-testid="army-cost-page"]',
    viewport: { width: 390, height: 844 },
    theme: 'light',
    waitFonts: true,
  });
  await expectAxeClean(page, { include: 'main .pane', tags: AXE_TAGS, label: '390 浅色 Axe' });
  expect(await page.locator('ul[role="status"], ol[role="status"]').count(), '390 浅色状态列表').toBe(0);
  await applyTheme(page, 'dark');
  await expectAxeClean(page, { include: 'main .pane', tags: AXE_TAGS, label: '390 深色 Axe' });
  expect(await page.locator('ul[role="status"], ol[role="status"]').count(), '390 深色状态列表').toBe(0);
});

test('2317-3：721 至 1440 宽屏四常驻模式页头对齐、单行四格与零溢出', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const width of [721, 768, 900, 901, 1024, 1280, 1440]) {
    const viewport = { width, height: width === 768 ? 1024 : width === 1024 ? 768 : 900 };
    const label = `${width} 宽屏`;
    const baseline = new Map<ModeKey, HeadGeometry>();
    for (const mode of MODES) {
      await openMode(page, openHash, mode, viewport);
      baseline.set(mode.key, await headGeometry(page));
    }
    const baseLegacy = baseline.get('legacy')!;
    for (const mode of MODES) {
      const geometry = baseline.get(mode.key)!;
      expectSameHead(geometry, baseLegacy, `${label} ${mode.title}`, false);
      expect(
        Math.max(...geometry.entries.map((entry) => entry.y)) - Math.min(...geometry.entries.map((entry) => entry.y)),
        `${label} 四格同排`,
      ).toBeLessThanOrEqual(1);
      for (const entry of geometry.entries) expect(Math.abs(entry.height - 56), `${label} ${entry.text} 高 56`).toBeLessThanOrEqual(1);
      expect(geometry.documentScrollWidth, `${label} 零横溢`).toBeLessThanOrEqual(width);
    }
  }
});

test('2317-4：示例金额、看结果、补给回程、对照恢复与坏链业务链零退化', async ({ page, context, openHash }) => {
  test.setTimeout(180_000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const viewport = { width: 390, height: 844 };
  await openHash('/production?mode=army-cost', { ready: '[data-testid="army-cost-page"]', viewport, waitFonts: true });
  const baseHead = await headGeometry(page);
  await page.getByTestId('army-cost-example').click();
  await expect(page.locator('#army-result-title')).toBeVisible();
  await expectExampleAmounts(page);
  await expect(page.getByText('训练费', { exact: true })).toBeVisible();
  await expect(page.getByText('一次性研究 / 升级费', { exact: true })).toBeVisible();

  await page.locator('.calc-dock-jump').click();
  await expect(page.locator('#army-result-title')).toBeFocused();
  await expect.poll(async () => page.evaluate(() => window.scrollY), { message: '看结果开始滚动到结果区' }).toBeGreaterThan(500);
  await waitForScrollSteady(page);
  const jump = await page.evaluate(() => {
    const target = document.querySelector('#army-result-title');
    const topbar = document.querySelector('header.topbar');
    if (!target || !topbar) throw new Error('missing jump target or topbar');
    const rect = target.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + 4);
    return { top: rect.top, topbarBottom: topbar.getBoundingClientRect().bottom, hitInside: hit === target || target.contains(hit) };
  });
  expect(jump.top, '看结果标题不被顶栏遮挡').toBeGreaterThanOrEqual(jump.topbarBottom);
  expect(jump.hitInside, '看结果标题中心可命中').toBe(true);

  const ledgerQuery = hashParams(page).toString();
  await scrollPageTop(page);
  await page.getByRole('link', { name: '用这些兵种规划持续生产', exact: true }).click();
  await expect(page.getByTestId('army-supply-page')).toBeVisible();
  expect(hashParams(page).get('mode')).toBe('army-supply');
  await scrollPageTop(page);
  await page.getByRole('navigation', { name: '生产模式' }).getByRole('link', { name: '阵容新增费用', exact: true }).click();
  await expect(page.getByTestId('army-cost-page')).toBeVisible();
  await expect(page.getByText('原兵种、数量和研究状态未更改。', { exact: true })).toBeVisible();
  expect(hashParams(page).toString(), '第四格回原账查询逐字一致').toBe(ledgerQuery);
  expectSameHead(await headGeometry(page), baseHead, '390 第四格回原账页头');

  await page.getByRole('link', { name: '用这些兵种规划持续生产', exact: true }).click();
  await expect(page.getByTestId('army-supply-page')).toBeVisible();
  await scrollPageTop(page);
  await page.getByRole('link', { name: '返回原阵容账本', exact: true }).click();
  await expect(page.getByTestId('army-cost-page')).toBeVisible();
  await expect(page.getByText('原兵种、数量和研究状态未更改。', { exact: true })).toBeVisible();
  expect(hashParams(page).toString(), '返回原阵容账本查询逐字一致').toBe(ledgerQuery);

  await openHash(MODES[2]!.hash, { ready: MODES[2]!.ready, viewport, waitFonts: true });
  await scrollPageTop(page);
  const armyItem = page.getByRole('navigation', { name: '生产模式' }).locator('.prod-mode-item').nth(3);
  await expect(armyItem).toContainText('恢复账本');
  await armyItem.getByRole('link', { name: '阵容新增费用', exact: true }).click();
  await expect(page.getByTestId('army-cost-page')).toBeVisible();
  expect(hashParams(page).toString(), '对照恢复草稿查询逐字一致').toBe(ledgerQuery);
  await expect(page.getByTestId('production-transfer')).toContainText('已恢复法兰克帝王时代账本');
  expectSameHead(await headGeometry(page), baseHead, '390 对照恢复草稿页头');

  await openHash('/production?mode=train-total', { ready: '[data-testid="train-total-page"]', viewport, waitFonts: true });
  const crumbs = page.getByRole('navigation', { name: '面包屑' });
  await expect(crumbs.getByRole('link', { name: '首页', exact: true })).toBeVisible();
  await expect(crumbs.getByText('训练总价', { exact: true })).toBeVisible();
  await expect(crumbs.getByRole('link', { name: '生产与费用', exact: true })).toHaveCount(0);

  await openHash(BAD_ARMY_HASH, { ready: '[data-testid="army-cost-page"]', viewport, waitFonts: true });
  await expect(page.getByRole('heading', { level: 2, name: '无法打开这个方案链接', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '复制原始参数', exact: true })).toBeVisible();
  const originalParams = await page.locator('.army-actions textarea').inputValue();
  await page.getByRole('button', { name: '复制原始参数', exact: true }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(originalParams);
  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: '重新开始', exact: true }).click();
  await expect(page.locator('#army-civ')).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: '无法打开这个方案链接', exact: true })).toHaveCount(0);
});
