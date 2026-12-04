import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const NE_ARROW = String.fromCodePoint(0x2197);
const FORBIDDEN_TEXTS = ['依据与原文', '日期未登记', '版本未登记', '处理完成不代表事实已核实', '社区事实未核实', '查看完整历史', '旧记录：', NE_ARROW];

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

function trackTimelineShards(page: Page) {
  const urls: string[] = [];
  page.on('request', (request) => {
    const url = request.url();
    if (/(?:civs|units|buildings)-[^/]+\.json|civ-updates/i.test(url)) urls.push(url);
  });
  return urls;
}

test('按需单分片拉取：文明、单位（含共享/子形态/1:1）与建筑各自仅拉取对应分片', async ({ page }) => {
  const errors = watchErrors(page);
  const requests = trackTimelineShards(page);

  await page.goto('./#/civ/Chinese');
  const civSection = page.getByTestId('civ-patches');
  await expect(civSection).toBeVisible();
  await expect(civSection.locator('.et-group')).toHaveCount(3);
  await expect(civSection.locator('.et-entry')).toHaveCount(7);
  const civToggle = civSection.locator('.et-toggle');
  await expect(civToggle).toHaveAttribute('aria-expanded', 'false');
  await expect(civToggle).toContainText('8 个时代');
  await expect(civToggle).toContainText('19 条');
  expect(requests.some((u) => /civs-[^/]+\.json/.test(u))).toBe(true);
  expect(requests.some((u) => /(?:units|buildings)-[^/]+\.json|civ-updates/.test(u))).toBe(false);

  // 键盘 Enter / Space 展开与收起，焦点保持在按钮本身
  await civToggle.focus();
  await page.keyboard.press('Enter');
  await expect(civToggle).toHaveAttribute('aria-expanded', 'true');
  await expect(civToggle).toContainText('收起较早版本');
  await expect(civToggle).toBeFocused();
  await expect(civSection.locator('.et-group')).toHaveCount(11);
  await expect(civSection.locator('.et-entry')).toHaveCount(26);
  await page.keyboard.press('Space');
  await expect(civToggle).toHaveAttribute('aria-expanded', 'false');
  await expect(civToggle).toBeFocused();
  await expect(civSection.locator('.et-group')).toHaveCount(3);
  await expect(civSection.locator('.et-entry')).toHaveCount(7);

  const civBodyText = await civSection.innerText();
  for (const forbidden of FORBIDDEN_TEXTS) expect(civBodyText).not.toContain(forbidden);

  // 单位分片：全显共享页（钦察 1231）不显展开按钮；共享页切换（1225 -> 1252）重置展开态；1:1（38）无共享提示
  requests.length = 0;
  await page.goto('./#/unit/1231');
  const unitSection = page.locator('#unit-history');
  await expect(unitSection.getByTestId('et-shared-note')).toBeVisible();
  await expect(unitSection.locator('.et-toggle')).toHaveCount(0);
  expect(requests.some((u) => /units-[^/]+\.json/.test(u))).toBe(true);
  expect(requests.some((u) => /(?:civs|buildings)-[^/]+\.json|civ-updates/.test(u))).toBe(false);

  await page.goto('./#/unit/1225');
  await expect(unitSection.getByTestId('et-shared-note')).toBeVisible();
  const konnikToggle = unitSection.locator('.et-toggle');
  await expect(konnikToggle).toHaveAttribute('aria-expanded', 'false');
  await konnikToggle.click();
  await expect(konnikToggle).toHaveAttribute('aria-expanded', 'true');
  await page.evaluate(() => {
    window.location.hash = '/unit/1252';
  });
  await expect(unitSection.getByTestId('et-shared-note')).toBeVisible();
  await expect(unitSection.locator('.et-toggle')).toHaveAttribute('aria-expanded', 'false');

  await page.goto('./#/unit/38');
  await expect(unitSection.locator('.et-group').first()).toBeVisible();
  await expect(unitSection.getByTestId('et-shared-note')).toHaveCount(0);

  // 建筑分片（瞭望箭塔 79）含成王败寇，零额外分片请求
  requests.length = 0;
  await page.goto('./#/building/79');
  const buildingSection = page.locator('#building-history');
  await expect(buildingSection.locator('.et-group')).toHaveCount(2);
  await expect(buildingSection).toContainText('成王败寇');
  await buildingSection.locator('.et-toggle').click();
  await expect(buildingSection.locator('.et-group')).toHaveCount(9);
  expect(requests.some((u) => /buildings-[^/]+\.json/.test(u))).toBe(true);
  expect(requests.some((u) => /(?:civs|units)-[^/]+\.json|civ-updates/.test(u))).toBe(false);

  const buildingText = await buildingSection.innerText();
  for (const forbidden of FORBIDDEN_TEXTS) expect(buildingText).not.toContain(forbidden);
  expect(errors).toEqual([]);
});

test('无日志空态（含 no-log 共享单位页）、骨架加载态与失败点击重试恢复', async ({ page }) => {
  await page.goto('./#/civ/Danes');
  const danes = page.getByTestId('civ-patches');
  await expect(danes.getByTestId('et-empty')).toBeVisible();
  await expect(danes.getByRole('link', { name: /seicing\.com/ })).toHaveAttribute('href', /seicing\.com\/html\/aoe2\//);
  await expect(danes.locator('.et-count')).toHaveCount(0);

  // no-log 共享单位页（辽刀 1920）：展示空态与来源链接，绝不展示共享提示
  await page.goto('./#/unit/1920');
  const liao = page.locator('#unit-history');
  await expect(liao.getByTestId('et-empty')).toBeVisible();
  await expect(liao.getByRole('link', { name: /seicing\.com/ })).toHaveAttribute('href', /seicing\.com\/html\/aoe2\//);
  await expect(liao.getByTestId('et-shared-note')).toHaveCount(0);

  // 受控路由拦截：先呈现加载骨架态，再返回 500 进入错误重试态，点击重试后恢复
  let releasePending!: () => void;
  const gate = new Promise<void>((resolve) => {
    releasePending = resolve;
  });
  let attempt = 0;
  await page.route(/\/assets\/buildings-[^/]+\.json/, async (route) => {
    attempt += 1;
    if (attempt === 1) {
      await gate;
      await route.fulfill({ status: 500, body: 'error' });
      return;
    }
    await route.continue();
  });

  try {
    await page.goto('./#/building/79', { waitUntil: 'domcontentloaded' });
    const sec = page.locator('#building-history');
    await expect(sec.locator('.et-skeleton')).toBeVisible();
    await expect(sec).toContainText('正在加载更新日志…');
    releasePending();
    await expect(sec.locator('.et-error')).toBeVisible();
    await expect(sec).toContainText('更新日志加载失败，请稍后重试。');
    const retryBtn = sec.getByRole('button', { name: '重试', exact: true });
    await retryBtn.click();
    await expect(sec.locator('.et-group').first()).toBeVisible();
    await expect(sec.locator('.et-error')).toHaveCount(0);
  } finally {
    releasePending();
  }
});

test('旧版本路径 replace 回首页，退役与缺失实体统一 NotFound', async ({ page }) => {
  const errors = watchErrors(page);

  await page.goto('./#/tech/435');
  await expect(page.locator('#tech h1')).toBeVisible();
  await expect(page.locator('#tech-history')).toHaveCount(0);
  await page.goto('./#/tech/435?tab=history');
  await expect(page.locator('#tech h1')).toBeVisible();
  await expect(page.locator('#tech-history')).toHaveCount(0);

  for (const missingPath of ['#/tech/716', '#/tech/legacy-berserkergang', '#/tech/legacy-zealotry', '#/tech/99999']) {
    await page.goto(`./${missingPath}`);
    await expect(page.locator('.not-found-page')).toBeVisible();
    await expect(page.locator('#historical-entity')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1, name: '找不到该页', exact: true })).toBeVisible();
    await expect(page).toHaveTitle('找不到该页 | 帝国时代 II 分析器');
  }

  for (const [path, section] of [
    ['#/unit/99999', '单位'],
    ['#/building/99999', '建筑'],
    ['#/civ/Unknown', '文明'],
  ] as const) {
    await page.goto(`./${path}`);
    await expect(page.locator('.not-found-page')).toBeVisible();
    await expect(page).toHaveTitle('找不到该页 | 帝国时代 II 分析器');
    const crumbs = page.locator('nav[aria-label="面包屑"]');
    await expect(crumbs.getByRole('link', { name: section, exact: true })).toBeVisible();
    await expect(crumbs).toContainText('找不到该页');
  }

  await page.goto('./#/unit/99999');
  const suggestions = page.locator('.not-found-suggestions a');
  await expect(suggestions.nth(0)).toHaveText('单位');
  await expect(suggestions.nth(1)).toHaveText('单位 PK');
  expect(await suggestions.count()).toBeLessThanOrEqual(3);

  // 所有旧版本页与旧实体书签（包括曾有效的 obj/histEntity 参数）都 replace 到干净首页。
  const legacyPaths = [
    '#/patches',
    '#/patches/185872',
    '#/patches?q=archer&kind=nerf&type=unit&civ=Franks&ctype=fix',
    '#/patches?obj=civ:chinese',
    '#/patches?obj=civ:franks',
    '#/patches?histEntity=civ/Franks',
    '#/patches?histEntity=civ/FRANKS',
    '#/patches?obj=unit:1252',
    '#/patches?obj=building:79',
    '#/patches?obj=tech:435',
    '#/patches?obj=tech:716@retired',
    '#/patches?histEntity=tech/legacy-berserkergang@retired',
    '#/patches?obj=foo:1',
    '#/patches?obj=unit:999999',
    '#/patches?obj=civ:Franks&obj=civ:Chinese',
    '#/patches?obj=unit:1252&histEntity=unit/1231',
    '#/patches/185872?obj=unit:1252',
  ];
  for (const path of legacyPaths) {
    await page.goto('about:blank');
    await page.goto(`./${path}`);
    await expect(page).toHaveURL(/#\/$/);
    await expect(page.locator('#home')).toBeVisible();
  }

  await page.goto('./#/unit/1252');
  await expect(page.locator('#unit')).toBeVisible();
  await page.evaluate(() => {
    window.location.hash = '/patches/185872?obj=unit:1252';
  });
  await expect(page).toHaveURL(/#\/$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/unit\/1252$/);

  expect(errors).toEqual([]);
});

const VIEWPORTS = [
  [1280, 800],
  [390, 844],
  [360, 760],
] as const;

async function assertTimelineAlignment(
  page: Page,
  sectionSelector: string,
  expectedGroups: number,
  expectedDlcIndices: readonly number[],
  fallbackLabels: readonly string[] = [],
) {
  const section = page.locator(sectionSelector);
  await expect(section.locator('.et-group').first()).toBeVisible();
  const toggle = section.locator('.et-toggle');
  if ((await toggle.count()) > 0 && (await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
  await expect(section.locator('.et-group')).toHaveCount(expectedGroups);
  for (let i = 0; i < expectedGroups; i += 1) await section.locator('.et-group').nth(i).scrollIntoViewIfNeeded();
  await expect
    .poll(() => section.evaluate((root) => [...root.querySelectorAll<HTMLImageElement>('.et-node-img')].every((i) => i.complete && i.naturalWidth > 0)))
    .toBe(true);

  const metrics = await section.evaluate((root) => {
    let wrapped = 0;
    for (const el of root.querySelectorAll('.num.nw, .et-res.nw')) {
      const range = document.createRange();
      range.selectNodeContents(el);
      const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
      if (rects.length > 1 && Math.max(...rects.map((r) => r.top)) >= Math.min(...rects.map((r) => r.bottom)) - 1) wrapped += 1;
    }
    const groups = [...root.querySelectorAll<HTMLLIElement>('.et-group')].map((group, idx, arr) => {
      const node = group.querySelector<HTMLElement>('.et-node')!;
      const title = group.querySelector<HTMLElement>('.et-group-title')!;
      const nr = node.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(title);
      const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
      const firstLine = rects.filter((r) => r.top < rects[0]!.bottom - 1);
      const firstCenter = (Math.min(...firstLine.map((r) => r.top)) + Math.max(...firstLine.map((r) => r.bottom))) / 2;
      const tcs = getComputedStyle(title);
      const bcs = getComputedStyle(group, '::before');
      const img = node.querySelector<HTMLImageElement>('.et-node-img');
      return {
        isLast: idx === arr.length - 1,
        label: title.textContent?.trim() ?? '',
        size: [Math.round(nr.width * 10) / 10, Math.round(nr.height * 10) / 10],
        ariaHidden: node.getAttribute('aria-hidden'),
        focusables: node.querySelectorAll('a,button,[tabindex]').length,
        deltaY: nr.top + nr.height / 2 - firstCenter,
        titleStyle: [tcs.marginTop, tcs.marginBottom, tcs.fontSize, tcs.lineHeight, tcs.fontWeight],
        before: [bcs.display, bcs.width, bcs.top, bcs.left, bcs.bottom],
        afterContent: getComputedStyle(group, '::after').content,
        imgSrc: img?.getAttribute('src') ?? null,
        imgOk: img ? img.complete && img.naturalWidth > 0 && img.alt === '' && !img.hasAttribute('title') : false,
        hasSvg: Boolean(node.querySelector('svg.et-node-ic')),
      };
    });
    return { overflow: document.documentElement.scrollWidth > innerWidth, wrapped, groups };
  });

  expect(metrics.overflow).toBe(false);
  expect(metrics.wrapped).toBe(0);
  expect(metrics.groups).toHaveLength(expectedGroups);
  const actualDlcIndices: number[] = [];
  for (const g of metrics.groups) {
    expect(g.size, g.label).toEqual([30, 30]);
    expect(g.ariaHidden).toBe('true');
    expect(g.focusables).toBe(0);
    expect(Math.abs(g.deltaY), `${sectionSelector} ${g.label}`).toBeLessThanOrEqual(1);
    expect(g.titleStyle, `${sectionSelector} ${g.label}`).toEqual(['0px', '0px', '15px', '22px', '700']);
    expect(g.afterContent).toBe('none');
    if (g.isLast) expect(g.before[0]).toBe('none');
    else expect([g.before[0] !== 'none', g.before[1], g.before[2], g.before[3], g.before[4]]).toEqual([true, '2px', '30px', '14px', '0px']);
    if (fallbackLabels.includes(g.label)) {
      expect(g.imgSrc).toBeNull();
      expect(g.hasSvg).toBe(true);
    } else {
      expect(g.imgOk, g.label).toBe(true);
      expect(g.hasSvg).toBe(false);
      const match = g.imgSrc?.match(/img\/dlc\/(\d+)\.webp$/);
      expect(match, String(g.imgSrc)).not.toBeNull();
      actualDlcIndices.push(Number(match![1]));
    }
  }
  expect(actualDlcIndices).toEqual(expectedDlcIndices);
  for (const control of [section.locator('.et-toggle'), section.locator('.et-source a')]) {
    const box = await control.boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);
  }
  const axe = await new AxeBuilder({ page }).include(sectionSelector).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(axe.violations).toEqual([]);
}

for (const theme of ['light', 'dark'] as const) {
  for (const [width, height] of VIEWPORTS) {
    test(`文明页响应式与节点对齐 ${theme} ${width}x${height}：对齐、防穿透、44px 与 axe 零违规`, async ({ page }) => {
      const errors = watchErrors(page);
      await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
      await page.setViewportSize({ width, height });
      await page.goto('./#/civ/Chinese');
      const civPatches = page.getByTestId('civ-patches');
      await expect(civPatches.locator('.et-group').first()).toBeVisible();

      const civCard = await civPatches.evaluate((section) => {
        const readRoot = document.querySelector('.civ-read')!;
        const probe = document.createElement('span');
        probe.style.color = getComputedStyle(readRoot).getPropertyValue('--civ-gold').trim();
        readRoot.appendChild(probe);
        const resolvedGold = getComputedStyle(probe).color;
        probe.remove();
        const bodyNum = section.querySelector('.et-text .num');
        const h = section.querySelector<HTMLElement>('#patches-title')!;
        const [hcs, scs] = [getComputedStyle(h), getComputedStyle(section)];
        const detail = document.querySelector('#detail')?.textContent ?? '';
        return {
          okNum: Boolean(bodyNum) && getComputedStyle(bodyNum!).color !== resolvedGold,
          retired: [document.querySelectorAll('#history,[data-testid="civ-history"],[data-testid="civ-history-summary"]').length, ['历史资料', '历史与更新', '历史背景用于了解来历'].some((t) => detail.includes(t))],
          heading: [h.tagName, h.tabIndex, hcs.fontSize, hcs.marginTop, hcs.marginBottom],
          counts: [section.querySelectorAll('h2').length, section.querySelectorAll('h3.et-group-title').length, section.querySelectorAll('h4.et-group-title').length],
          card: [scs.borderTopWidth, scs.borderRightWidth, scs.borderBottomWidth, scs.borderLeftWidth, Number.parseFloat(scs.borderTopLeftRadius) > 0, scs.paddingTop],
        };
      });
      expect(civCard).toEqual({ okNum: true, retired: [0, false], heading: ['H2', -1, '22px', '0px', '0px'], counts: [1, 3, 0], card: ['1px', '1px', '1px', '1px', true, width <= 600 ? '20px' : '24px'] });

      await assertTimelineAlignment(page, '[data-testid="civ-patches"]', 11, [13, 12, 11, 10, 9, 7, 6, 5, 2, 1, 0]);
      const iconOk = await civPatches.evaluate((section) => {
        const imgs = [...section.querySelectorAll<HTMLImageElement>('.et-res img.si')];
        return imgs.length > 0 && imgs.every((img) => img.complete && img.naturalWidth > 0 && img.alt === '' && !img.hasAttribute('title'));
      });
      expect(iconOk).toBe(true);
      expect(errors).toEqual([]);
    });
  }

  const extraSamples: readonly [string, string, string, number, readonly number[], readonly string[]][] = [
    ['单位页', './#/unit/83?tab=history', '#unit-history', 10, [11, 9, 8, 6, 5, 4, 3, 2, 1, 0], []],
    ['建筑页', './#/building/79?tab=history', '#building-history', 9, [12, 8, 5, 4, 3, 2, 1, 0], ['成王败寇']],
  ];
  for (const [name, url, sel, groups, dlc, fallback] of extraSamples) {
    test(`${name}三宽节点对齐与 axe 零违规 ${theme}`, async ({ page }) => {
      const errors = watchErrors(page);
      await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(url);
      for (const [width, height] of VIEWPORTS) {
        await page.setViewportSize({ width, height });
        await assertTimelineAlignment(page, sel, groups, dlc, fallback);
      }
      expect(errors).toEqual([]);
    });
  }
}

test('按需懒加载与丹麦无日志页：折叠隐藏组零提前请求，丹麦时间线零节点零额外 DLC 图请求', async ({ page }) => {
  const errors = watchErrors(page);
  const dlcRequests: string[] = [];
  page.on('request', (req) => {
    if (/img\/dlc\/\d+\.webp/.test(req.url())) dlcRequests.push(req.url());
  });

  await page.goto('./#/civ/Chinese');
  const civPatches = page.getByTestId('civ-patches');
  await expect(civPatches.locator('.et-group')).toHaveCount(3);
  await civPatches.scrollIntoViewIfNeeded();
  await expect(civPatches.locator('.et-node-img')).toHaveCount(3);
  expect(dlcRequests.filter((u) => /img\/dlc\/(?:[1-9]|10)\.webp/.test(u))).toEqual([]);
  await civPatches.locator('.et-toggle').click();
  await expect(civPatches.locator('.et-node-img')).toHaveCount(11);

  dlcRequests.length = 0;
  await page.goto('./#/civ/Danes?tab=history');
  const danes = page.getByTestId('civ-patches');
  await expect(danes.getByTestId('et-empty')).toContainText('暂无已收录的平衡更新记录。');
  await expect(danes.locator('.et-node')).toHaveCount(0);
  await expect(danes.locator('img[src*="img/dlc/"]')).toHaveCount(0);
  // 排除丹麦自身页头自带的 img/dlc/13.webp，确认时间线不触发任何其他 DLC 图标请求
  expect(dlcRequests.filter((u) => /img\/dlc\/(?:[0-9]|1[0-2])\.webp/.test(u))).toEqual([]);
  expect(errors).toEqual([]);
});

test('404 坏图 onError 优雅降级为 swords 且不影响同组其他 DLC 图标', async ({ page }) => {
  const unexpectedErrors: string[] = [];
  page.on('pageerror', (error) => unexpectedErrors.push(error.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !/404|Failed to load resource/i.test(msg.text())) unexpectedErrors.push(msg.text());
  });
  let hit404 = false;
  await page.route(/img\/dlc\/11\.webp$/, async (route) => {
    hit404 = true;
    await route.fulfill({ status: 404, body: 'not found' });
  });

  await page.goto('./#/unit/83?tab=history');
  const section = page.locator('#unit-history');
  await expect(section.locator('.et-group')).toHaveCount(3);
  for (let i = 0; i < 3; i += 1) await section.locator('.et-group').nth(i).scrollIntoViewIfNeeded();
  await expect.poll(() => hit404).toBe(true);
  await expect(section.locator('.et-group.is-latest .et-node img')).toHaveCount(0);
  await expect(section.locator('.et-group.is-latest .et-node svg.et-node-ic')).toHaveCount(1);
  await expect
    .poll(() =>
      section.evaluate((root) => {
        const imgs = [...root.querySelectorAll<HTMLImageElement>('.et-group:not(.is-latest) .et-node-img')];
        return imgs.length === 2 && imgs.every((img) => img.complete && img.naturalWidth > 0);
      }),
    )
    .toBe(true);

  const check = await section.locator('.et-group.is-latest').evaluate((first) => {
    const nr = first.querySelector<HTMLElement>('.et-node')!.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(first.querySelector<HTMLElement>('.et-group-title')!);
    const r = range.getClientRects()[0]!;
    return { size: [Math.round(nr.width * 10) / 10, Math.round(nr.height * 10) / 10], deltaY: nr.top + nr.height / 2 - (r.top + r.height / 2) };
  });
  expect(check.size).toEqual([30, 30]);
  expect(Math.abs(check.deltaY)).toBeLessThanOrEqual(1);
  expect(unexpectedErrors).toEqual([]);
});

test('360x760 窄屏长标题双行换行时节点仍锚定首行文字中心且零横向溢出', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 360, height: 760 });
  await page.goto('./#/unit/83?tab=history');
  const secondGroup = page.locator('#unit-history .et-group').nth(1);
  await expect(secondGroup).toBeVisible();
  await secondGroup.scrollIntoViewIfNeeded();

  const wrapped = await secondGroup.evaluate((group) => {
    const title = group.querySelector<HTMLElement>('.et-group-title')!;
    title.textContent = '罗马归来与皇家山脉资料片超长平衡性调整记录';
    const nr = group.querySelector<HTMLElement>('.et-node')!.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(title);
    const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
    const lineTops: number[] = [];
    for (const r of rects) if (!lineTops.some((top) => Math.abs(top - r.top) < 2)) lineTops.push(r.top);
    const firstLine = rects.filter((r) => r.top < rects[0]!.bottom - 1);
    const firstCenter = (Math.min(...firstLine.map((r) => r.top)) + Math.max(...firstLine.map((r) => r.bottom))) / 2;
    return { lineCount: lineTops.length, deltaY: nr.top + nr.height / 2 - firstCenter, overflow: document.documentElement.scrollWidth > innerWidth };
  });
  expect(wrapped.lineCount).toBeGreaterThanOrEqual(2);
  expect(Math.abs(wrapped.deltaY)).toBeLessThanOrEqual(1);
  expect(wrapped.overflow).toBe(false);
  expect(errors).toEqual([]);
});

test('文明页去壳纯化：跨文明刷新重置、章节焦点环与历史入口契约', async ({ page }) => {
  const errors = watchErrors(page);
  const setHash = (h: string) => page.evaluate((next) => { window.location.hash = next; }, h);
  const expectAtPatches = async () => {
    await expect(page.locator('#patches')).toBeVisible();
    await expect(page.locator('nav.civ-chapters [aria-current="location"]')).toHaveText('更新日志');
    await expect.poll(() => page.evaluate(() => { const [n, s] = [document.querySelector('nav.civ-chapters')?.getBoundingClientRect(), document.getElementById('patches')?.getBoundingClientRect()]; return Boolean(n && s && s.top >= n.bottom - 1 && s.top <= innerHeight * 0.6); })).toBe(true);
  };
  await page.goto('./#/civ/Franks');
  const patches = page.getByTestId('civ-patches');
  await expect(patches.locator('.et-group').first()).toBeVisible();
  const franksSource = await patches.getByRole('link', { name: /seicing\.com/ }).getAttribute('href');
  await patches.locator('.et-toggle').click();
  await expect(patches.locator('.et-group')).toHaveCount(9);
  await setHash('/civ/Khitans');
  await expect(patches.getByRole('link', { name: /seicing\.com/ })).not.toHaveAttribute('href', franksSource ?? '');
  await expect(patches.locator('.et-group-title').first()).toHaveText('最后的酋长');
  await expect(patches.locator('.et-toggle')).toHaveCount(0);
  await setHash('/civ/Franks');
  await expect(patches.locator('.et-toggle')).toHaveAttribute('aria-expanded', 'false');
  for (const [width, height] of VIEWPORTS) {
    await page.setViewportSize({ width, height });
    await page.goto('./#/civ/Chinese?civList=q%3DChinese');
    const patchLink = page.locator('nav.civ-chapters').getByRole('link', { name: '更新日志', exact: true });
    await patchLink.click();
    await expect(page).toHaveURL(/#\/civ\/Chinese\?civList=q%3DChinese#patches$/);
    await expectAtPatches();
    await expect.poll(() => page.locator('#patches-title').evaluate((el) => [document.activeElement === el, getComputedStyle(el).outlineStyle])).toEqual([true, 'none']);
    await page.goto('./#/civ/Chinese?civList=q%3DChinese');
    await patchLink.focus();
    await page.keyboard.press('Enter');
    await expectAtPatches();
    await expect.poll(() => page.locator('#patches-title').evaluate((el) => [document.activeElement === el, getComputedStyle(el).outlineStyle])).toEqual([true, 'solid']);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./#/civs');
  await setHash('/civ/Chinese?civList=q%3DChinese#history');
  await expect(page).toHaveURL(/#\/civ\/Chinese\?civList=q%3DChinese#patches$/);
  await expectAtPatches();
  await page.goBack();
  await expect(page).toHaveURL(/#\/civs$/);
  await page.goto('about:blank');
  await page.goto('./#/civ/Chinese?tab=history');
  await expect(page).toHaveURL(/#\/civ\/Chinese\?tab=history$/);
  await expectAtPatches();
  expect(errors).toEqual([]);
});

test('Issue 1678：过滤后空态收敛、188329 校准徽标与分组计数', async ({ page }) => {
  const errors = watchErrors(page);

  await page.goto('./#/civ/Varangians');
  const vg = page.getByTestId('civ-patches');
  await expect(vg.getByTestId('et-empty')).toContainText('暂无已收录的平衡更新记录。');
  await expect(vg.getByRole('link', { name: /seicing\.com/ })).toHaveAttribute('href', /seicing\.com\/html\/aoe2\//);
  await expect(vg.locator('.et-count')).toHaveCount(0);
  await expect(vg.locator('.et-node')).toHaveCount(0);

  for (const uid of ['2708', '2709']) {
    await page.goto(`./#/unit/${uid}?tab=history`);
    const sec = page.locator('#unit-history');
    await expect(sec.getByTestId('et-empty')).toBeVisible();
    await expect(sec.getByTestId('et-shared-note')).toHaveCount(0);
    await expect(sec.locator('.et-count')).toHaveCount(0);
  }

  await page.goto('./#/unit/2550?tab=history');
  const scout = page.locator('#unit-history');
  const g14 = scout.locator('.et-group', { hasText: '维京传奇' });
  await expect(g14.locator('.et-entry')).toHaveCount(1);
  await expect(g14.locator('.et-ver')).toContainText('188329');
  await expect(g14).toContainText('对骑兵和骆驼兵的额外伤害从+1上调到+2');
  const scoutText = await scout.innerText();
  for (const bad of ['【待补充】', '185872', '训练时间从42秒下调到37秒']) expect(scoutText).not.toContain(bad);

  for (const [uid, frag] of [
    ['873', '生命值从230下调到220'],
    ['875', '生命值从280下调到270'],
  ] as const) {
    await page.goto(`./#/unit/${uid}?tab=history`);
    const sec = page.locator('#unit-history');
    const g = sec.locator('.et-group', { hasText: '维京传奇' });
    await expect(g.locator('.et-entry')).toHaveCount(2);
    await expect(g.locator('.et-ver', { hasText: '188329' })).toHaveCount(2);
    await expect(g).toContainText(frag);
    const text = await sec.innerText();
    for (const bad of ['185872', '【待补充】']) expect(text).not.toContain(bad);
  }

  await page.goto('./#/building/598?tab=history');
  const bld = page.locator('#building-history');
  const toggle = bld.locator('.et-toggle');
  await expect(toggle).toBeVisible();
  await toggle.click();
  await expect(bld.locator('.et-group')).toHaveCount(6);
  await expect(bld.locator('.et-entry')).toHaveCount(8);
  const bldText = await bld.innerText();
  for (const bad of ['【待补充】', '维京传奇', '哨站建造时间从15秒上调到20秒']) expect(bldText).not.toContain(bad);

  for (const [url, sel] of [
    ['./#/civ/Dravidians', '[data-testid="civ-patches"]'],
    ['./#/unit/1735?tab=history', '#unit-history'],
  ] as const) {
    await page.goto(url);
    const sec = page.locator(sel);
    const row = sec.locator('.et-entry', { hasText: '印度剑客攻击力从8/10上调到9/11' });
    await expect(row).toHaveCount(1);
    await expect(row.locator('.et-ver')).toHaveText('141935');
    await expect(row.locator('.et-text')).toContainText('印度剑客攻击力从8/10上调到9/11');
    const text = await sec.innerText();
    expect(text).not.toContain('141935版本更新后，');
    expect(text).not.toContain('【待补充】');
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./#/civ/Varangians');
  await expect(vg.getByTestId('et-empty')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});
