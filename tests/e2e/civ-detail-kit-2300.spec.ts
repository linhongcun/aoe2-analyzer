import type { Page, Route } from '@playwright/test';
import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, expectUnobscured44Targets, openHash as openHashPage, pickCiv, test, watchPageErrors } from './fixtures';

const REGIONAL_UNITS = '[data-testid="civ-regional-units"]';
const REGIONAL_BUILDINGS = '[data-testid="civ-regional-buildings"]';
const UNIQUE_BUILDINGS = '[data-testid="civ-unique-buildings"]';
const KIT_READY = `${REGIONAL_UNITS} a, ${UNIQUE_BUILDINGS} a, ${REGIONAL_BUILDINGS} a`;

type BuildingCase = {
  civ: string;
  group: 'regional' | 'unique';
  ids: readonly number[];
};

const BUILDING_INFO: Record<number, { zh: string; age: number; ageZh: string; text: string }> = {
  1021: { zh: '大商站', age: 4, ageZh: '帝王时代', text: '葡萄牙独特经济建筑。可被动产生木材、食物、黄金和石料资源。需要 20 人口。' },
  1189: { zh: '巨港', age: 3, ageZh: '城堡时代', text: '马来独特建筑，能自动攻击射程内的敌人。用于建造和升级船只，通过捕鱼船存放食物，并可以在海上和其他玩家进行贸易。' },
  1251: { zh: '营垒', age: 3, ageZh: '城堡时代', text: '保加利亚独特防御工事，可用于训练独特单位。各单位可在内部进行驻扎，获得保护。远程士兵和村民可发射额外的炮弹。提供 20 人口。无法被敌方僧侣招降。' },
  1665: { zh: '城楼', age: 1, ageZh: '黑暗时代', text: '西西里独特防御工事，可用于训练独特单位和长矛兵系。各单位可在内部进行驻扎，获得保护。远程士兵和村民可发射额外的炮弹。解锁靶场和马厩。' },
  1734: { zh: '大庄园', age: 1, ageZh: '黑暗时代', text: '波兰独特建筑。用于存放食物和研究农耕科技。可立即收集附近新建农田 10% 的食物。提供 5 人口。建造在果树丛或其他食物来源附近可加快食物采集速度。' },
  1754: { zh: '商队旅馆', age: 4, ageZh: '帝王时代', text: '印度斯坦和波斯的独特经济建筑。可对 8 格范围内的贸易车提供治疗并提升其速度。' },
  1806: { zh: '强化教堂', age: 3, ageZh: '城堡时代', text: '亚美尼亚和格鲁吉亚的独特修道院。用于训练和升级僧侣。驻守圣物可以产生黄金。村民和修道院单位可以在内部驻扎，获得保护。村民和圣物可提供额外的炮弹。无法被敌方僧侣招降。' },
  1808: { zh: '骡车', age: 1, ageZh: '黑暗时代', text: '亚美尼亚和格鲁吉亚的独特移动存放点。用于存放木材、石料、黄金和打猎所获食物。可将其指派到一处资源旁，并使其停留在资源附近直至该处资源被耗尽。' },
  1889: { zh: '牧场', age: 1, ageZh: '黑暗时代', text: '契丹独特的可再生食物来源。提供一定量的食物，休牧后必须重建。每个牧场一次只能有两名村民工作。无法被敌方僧侣招降。' },
  2556: { zh: '聚落', age: 1, ageZh: '黑暗时代', text: '用于存放所有资源并研究经济科技。提供 5 个人口。建造资源附近以加快采集速度。是农田、市场的前置建筑。' },
};

const BUILDING_CASES: readonly BuildingCase[] = [
  { civ: 'Armenians', group: 'regional', ids: [1808, 1806] },
  { civ: 'Georgians', group: 'regional', ids: [1808, 1806] },
  { civ: 'Bulgarians', group: 'unique', ids: [1251] },
  { civ: 'Poles', group: 'unique', ids: [1734] },
  { civ: 'Portuguese', group: 'unique', ids: [1021] },
  { civ: 'Malay', group: 'unique', ids: [1189] },
  { civ: 'Sicilians', group: 'unique', ids: [1665] },
  { civ: 'Incas', group: 'regional', ids: [2556] },
  { civ: 'Khitans', group: 'regional', ids: [1889] },
  { civ: 'Persians', group: 'regional', ids: [1754] },
];

function buildingGroup(page: Page, group: BuildingCase['group']) {
  return page.locator(group === 'regional' ? REGIONAL_BUILDINGS : UNIQUE_BUILDINGS);
}

async function stageHrefs(page: Page, rootId: number) {
  return page.locator(`${REGIONAL_UNITS} .kit-reg-line[data-root-unit="${rootId}"] .kit-stage-link`).evaluateAll((els) => els.map((el) => el.getAttribute('href')));
}

async function expectFocusedTargetClear(page: Page, label: string) {
  const focus = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const nav = document.querySelector('nav.civ-chapters')?.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return {
      href: el.getAttribute('href'),
      text: (el.textContent ?? '').replace(/\s+/g, ' ').trim(),
      top: rect.top,
      bottom: rect.bottom,
      navBottom: nav?.bottom ?? 0,
      scrollMarginTop: parseFloat(getComputedStyle(el).scrollMarginTop),
      centerHit: hit instanceof Element && hit.closest('a,button') === el,
    };
  });
  expect(focus, `${label}：当前焦点应存在于套件`).not.toBeNull();
  expect(focus!.scrollMarginTop, `${label}：焦点滚动留白至少 117px`).toBeGreaterThanOrEqual(117);
  expect(focus!.top, `${label}：焦点顶部不得进入吸顶区`).toBeGreaterThanOrEqual(focus!.navBottom - 0.51);
  expect(focus!.centerHit, `${label}：焦点中心点应归属当前链接`).toBe(true);
  return focus!;
}

async function lineStartPunctuation(page: Page, scope: string) {
  return page.locator(scope).evaluateAll((roots) =>
    roots.flatMap((root) => {
      const rootRect = root.getBoundingClientRect();
      const style = getComputedStyle(root);
      const contentLeft = rootRect.left + parseFloat(style.paddingLeft) + parseFloat(style.borderLeftWidth);
      const firstLineTop = rootRect.top;
      const found: { char: string; left: number; top: number; text: string }[] = [];
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node.textContent ?? '';
        for (let index = 0; index < text.length; index += 1) {
          const char = text[index]!;
          if (!'；;，。、'.includes(char)) continue;
          const range = document.createRange();
          range.setStart(node, index);
          range.setEnd(node, index + 1);
          const rect = range.getClientRects()[0];
          if (rect && rect.top > firstLineTop + 3 && rect.left <= contentLeft + 2) {
            found.push({ char, left: rect.left, top: rect.top, text: (root.textContent ?? '').trim().slice(0, 80) });
          }
        }
      }
      return found;
    }),
  );
}

async function holdCore(page: Page) {
  let release!: () => void;
  let requests = 0;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/assets\/core-[^/]+\.js(?:\?.*)?$/, async (route: Route) => {
    requests += 1;
    await held;
    await route.continue();
  });
  return {
    wait: () => expect.poll(() => requests, '必须实际拦截核心分包').toBe(1),
    release,
    dispose: async () => {
      release();
      await page.unrouteAll({ behavior: 'wait' });
    },
  };
}

test('区域单位完整升级线、关联排序、逐阶点击与三无文明隐藏', async ({ page, openHash }) => {
  test.setTimeout(180_000);

  await openHash('/civ/Aztecs', { ready: KIT_READY, viewport: { width: 1280, height: 900 } });
  const aztecEagle = page.locator(`${REGIONAL_UNITS} .kit-reg-line[data-root-unit="751"]`);
  await expect(aztecEagle.locator('.kit-stage-link')).toHaveCount(3);
  await expect(aztecEagle.locator('.kit-stage-name')).toHaveText(['鹰斥候', '鹰勇士', '精锐鹰勇士']);
  await expect(aztecEagle).not.toContainText('加成/独科相关');
  expect(await stageHrefs(page, 751)).toEqual(['#/unit/751?civ=Aztecs', '#/unit/753?civ=Aztecs', '#/unit/752?civ=Aztecs']);
  await aztecEagle.locator('a[href="#/unit/753?civ=Aztecs"]').click();
  await expect(page).toHaveURL(/#\/unit\/753\?civ=Aztecs$/);

  await openHash('/civ/Mayans', { ready: KIT_READY, viewport: { width: 1280, height: 900 } });
  const mayanLines = page.locator(`${REGIONAL_UNITS} .kit-reg-line`);
  await expect(mayanLines).toHaveCount(1);
  const mayanEagle = page.locator(`${REGIONAL_UNITS} .kit-reg-line[data-root-unit="751"]`);
  await expect(mayanEagle).toContainText('加成/独科相关');
  await expect(mayanEagle).toContainText('封建时代起');
  await expect(page.locator(`${REGIONAL_UNITS} > *`).nth(1)).toHaveAttribute('data-root-unit', '751');
  await expect(page.locator(`${REGIONAL_UNITS} a[href="#/unit/2633?civ=Mayans"]`)).toHaveCount(1);

  await openHash('/civ/Incas', { ready: KIT_READY, viewport: { width: 1280, height: 900 } });
  const incaLine = page.locator(`${REGIONAL_UNITS} .kit-reg-line[data-root-unit="2550"]`);
  await expect(incaLine.locator('.kit-stage-link')).toHaveCount(4);
  await expect(incaLine.locator('.kit-stage-name')).toHaveText(['蔷琵斥候', '蔷琵步兵', '蔷琵战士', '精锐蔷琵战士']);
  expect(await stageHrefs(page, 2550)).toEqual(['#/unit/2550?civ=Incas', '#/unit/2588?civ=Incas', '#/unit/2552?civ=Incas', '#/unit/2554?civ=Incas']);
  await incaLine.locator('a[href="#/unit/2552?civ=Incas"]').click();
  await expect(page).toHaveURL(/#\/unit\/2552\?civ=Incas$/);

  await openHash('/civ/Khitans', { ready: KIT_READY, viewport: { width: 390, height: 844 } });
  await expect(page.locator(`${REGIONAL_UNITS} .kit-reg-line`)).toHaveCount(4);
  expect(await page.locator(`${REGIONAL_UNITS} .kit-reg-line`).evaluateAll((els) => els.map((el) => el.getAttribute('data-root-unit')))).toEqual(['329', '1370', '1901', '1904']);
  for (const root of ['329', '1370', '1901', '1904']) await expect(page.locator(`${REGIONAL_UNITS} .kit-reg-line[data-root-unit="${root}"] .kit-stage-link`)).toHaveCount(2);
  await expect(buildingGroup(page, 'regional')).toContainText('牧场');
  await expectNoHorizontalOverflow(page, '契丹 390px 区域单位线零横溢');

  await openHash('/civ/Portuguese', { ready: KIT_READY });
  await expect(page.locator(`${REGIONAL_UNITS} .kit-reg-line`)).toHaveCount(0);
  await expect(page.locator(`${REGIONAL_UNITS} a.kit-reg-single[href="#/unit/2700?civ=Portuguese"]`)).toHaveCount(1);
  await expect(buildingGroup(page, 'unique')).toContainText('大商站');

  await openHash('/civ/Britons', { ready: KIT_READY });
  const britonLine = page.locator(`${REGIONAL_UNITS} .kit-reg-line[data-root-unit="2700"]`);
  await expect(britonLine.locator('.kit-stage-link')).toHaveCount(2);
  await expect(britonLine).not.toContainText('加成/独科相关');
  await openHash('/civ/Franks', { ready: KIT_READY });
  const frankLine = page.locator(`${REGIONAL_UNITS} .kit-reg-line[data-root-unit="2700"]`);
  await expect(frankLine.locator('.kit-stage-link')).toHaveCount(2);
  await expect(frankLine).toContainText('加成/独科相关');

  for (const civ of ['Japanese', 'Magyars', 'Slavs']) {
    await openHash(`/civ/${civ}`, { ready: '[data-testid="civ-unique-units"] a' });
    await expect(page.locator(REGIONAL_UNITS)).toHaveCount(0);
    await expect(page.locator(REGIONAL_BUILDINGS)).toHaveCount(0);
    await expect(page.locator(UNIQUE_BUILDINGS)).toHaveCount(0);
    await expect(page.locator('.civ-kit-cols.is-unique-only')).toHaveCount(1);
    await expect(page.locator('#kit')).not.toContainText('暂无');
    await expect(page.locator('#kit')).not.toContainText('没有区域');
  }
});

test('十座独特与区域建筑完整首段、时代、整行点击与键盘触达', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const item of BUILDING_CASES) {
    await openHash(`/civ/${item.civ}`, { ready: KIT_READY, viewport: { width: 1280, height: 900 } });
    const group = buildingGroup(page, item.group);
    await expect(group).toBeVisible();
    await expect(group.locator('.kit-name')).toHaveText(item.ids.map((id) => BUILDING_INFO[id]!.zh));
    for (const id of item.ids) {
      const info = BUILDING_INFO[id]!;
      const row = group.locator(`a[href="#/building/${id}?civ=${item.civ}&age=${info.age}"]`);
      await expect(row, `${item.civ} ${info.zh} 精确链接`).toHaveCount(1);
      await expect(row.locator('.kit-age')).toHaveText(info.ageZh);
      await expect(row.locator('.kit-bdesc')).toHaveText(info.text);
    }
  }

  await openHash('/civ/Armenians', { ready: KIT_READY, viewport: { width: 1280, height: 900 } });
  await buildingGroup(page, 'regional').locator('a[href="#/building/1808?civ=Armenians&age=1"] .kit-bdesc').click();
  await expect(page).toHaveURL(/#\/building\/1808\?civ=Armenians&age=1$/);
  await expect(page.locator('h1').first()).toContainText('骡车');

  await openHash('/civ/Portuguese', { ready: KIT_READY, viewport: { width: 390, height: 844 } });
  const feitoria = buildingGroup(page, 'unique').locator('a[href="#/building/1021?civ=Portuguese&age=4"]');
  await feitoria.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/building\/1021\?civ=Portuguese&age=4$/);
  await expect(page.locator('h1').first()).toContainText('大商站');
});

test('套件真实 Tab 与 Shift+Tab 反向焦点均避开吸顶章节条', async ({ page, openHash }) => {
  test.setTimeout(150_000);
  for (const viewport of [
    { width: 360, height: 800 },
    { width: 390, height: 844 },
  ] as const) {
    await openHash('/civ/Armenians', { ready: KIT_READY, viewport, theme: 'light', waitFonts: true });
    await page.locator('nav.civ-chapters a', { hasText: '兵种与科技' }).click();
    await expect(page.locator('#civ-kit-title')).toBeFocused();
    await page.waitForTimeout(120);

    for (let index = 0; index < 8; index += 1) await page.keyboard.press('Tab');
    await expect(page.locator('a[href="#/building/1806?civ=Armenians&age=3"]')).toBeFocused();
    await expectFocusedTargetClear(page, `${viewport.width}px 强化教堂正向落点`);

    const reverseHrefs = [
      '#/building/1808?civ=Armenians&age=1',
      '#/unit/1795?civ=Armenians',
      '#/tech/921',
      '#/tech/922',
    ];
    for (const [index, href] of reverseHrefs.entries()) {
      await page.keyboard.press('Shift+Tab');
      await page.waitForTimeout(100);
      const focus = await expectFocusedTargetClear(page, `${viewport.width}px 第 ${index + 1} 次 Shift+Tab`);
      expect(focus.href, `${viewport.width}px 第 ${index + 1} 次 Shift+Tab 焦点目标`).toBe(href);
    }
    await expect(page.locator('a[href="#/tech/922"]')).toBeFocused();
  }
});

test('亚美尼亚 390 点击后零额外滚动即见区域建筑且科技标点不落行首', async ({ page, openHash, browser }) => {
  test.setTimeout(150_000);
  for (const theme of ['light', 'dark'] as const) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const freshPage = await context.newPage();
    const expectNoErrors = watchPageErrors(freshPage);
    try {
      await openHashPage(freshPage, '/civ/Armenians', { ready: KIT_READY, viewport: { width: 390, height: 844 }, theme, waitFonts: true });
      await freshPage.waitForLoadState('networkidle');
      await freshPage.locator('nav.civ-chapters a', { hasText: '兵种与科技' }).click();
      await expect(freshPage.locator('#civ-kit-title')).toBeFocused();
      await freshPage.waitForTimeout(500);

      const metrics = await freshPage.evaluate(() => {
        const rectOf = (selector: string) => document.querySelector(selector)?.getBoundingClientRect();
        const groupTitle = rectOf('[data-testid="civ-regional-buildings"] .civ-group-title');
        const muleRow = rectOf('a[href="#/building/1808?civ=Armenians&age=1"]');
        const muleDesc = rectOf('a[href="#/building/1808?civ=Armenians&age=1"] .kit-bdesc');
        const nav = rectOf('nav.civ-chapters');
        return {
          navBottom: nav?.bottom ?? 0,
          groupTitleTop: groupTitle?.top ?? Number.POSITIVE_INFINITY,
          groupTitleBottom: groupTitle?.bottom ?? Number.POSITIVE_INFINITY,
          muleRowBottom: muleRow?.bottom ?? Number.POSITIVE_INFINITY,
          muleDescBottom: muleDesc?.bottom ?? Number.POSITIVE_INFINITY,
        };
      });
      expect(metrics.groupTitleTop, `390 ${theme} 区域建筑标题应完整进入吸顶区以下`).toBeGreaterThanOrEqual(metrics.navBottom);
      expect(metrics.groupTitleTop, `390 ${theme} 区域建筑标题应在点击原始落点提前触达`).toBeLessThanOrEqual(700);
      expect(metrics.groupTitleBottom, `390 ${theme} 区域建筑标题应完整留在首屏`).toBeLessThanOrEqual(844);
      expect(metrics.muleRowBottom, `390 ${theme} 骡车完整行应落入首屏`).toBeLessThanOrEqual(844);
      expect(metrics.muleDescBottom, `390 ${theme} 骡车说明应读完`).toBeLessThanOrEqual(844);
      expect(await lineStartPunctuation(freshPage, '[data-testid="civ-unique-techs"] .kit-sub'), `390 ${theme} 独特科技标点不落行首`).toEqual([]);
    } finally {
      try {
        expectNoErrors();
      } finally {
        await context.close();
      }
    }
  }

  await openHash('/civ/Armenians', { ready: KIT_READY, viewport: { width: 1280, height: 900 }, theme: 'light', waitFonts: true });
  expect(await lineStartPunctuation(page, '[data-testid="civ-unique-techs"] .kit-sub'), '1280 浅色亚美尼亚独特科技标点不落行首').toEqual([]);
});

test.describe('核心分包弱网、失败恢复、往返切换与徽章回收', () => {
  test.use({ allowConsoleErrors: true });

  test('核心分包延迟与就绪后切换文明零残留', async ({ page, openHash }) => {
    test.setTimeout(90_000);
    const coreGate = await holdCore(page);
    try {
      await openHash('/civ/Armenians', { ready: '#detail h1', viewport: { width: 390, height: 844 } });
      await coreGate.wait();
      await expect(page.locator('#kit [role="status"]')).toHaveCount(1);
      await expect(page.locator('#kit [role="status"]')).toHaveText('正在加载兵种、科技和建筑…');
      await expect(page.locator(REGIONAL_BUILDINGS)).toHaveCount(0);
      await pickCiv(page, '#civ-head-switch', 'Aztecs');
      await expect(page.locator('[data-testid="civ-identity-facts"]')).toContainText('中美洲');
      await expect(page.locator('#kit [role="status"]')).toHaveCount(1);
      await expect(page.locator('#kit')).not.toContainText('骡车');
      coreGate.release();
      await expect(page.locator(`${REGIONAL_UNITS} .kit-reg-line[data-root-unit="751"]`)).toBeVisible({ timeout: 15_000 });
      await expect(page.locator(REGIONAL_BUILDINGS)).toHaveCount(0);
      await expect(page.locator('#kit')).not.toContainText('强化教堂');

      await pickCiv(page, '#civ-head-switch', 'Armenians');
      await expect(buildingGroup(page, 'regional')).toContainText('骡车');
      await pickCiv(page, '#civ-head-switch', 'Aztecs');
      await expect(page.locator(REGIONAL_BUILDINGS)).toHaveCount(0);
      await expect(page.locator('#kit')).not.toContainText('骡车');
      await pickCiv(page, '#civ-head-switch', 'Armenians');
      await expect(buildingGroup(page, 'regional')).toContainText('强化教堂');
    } finally {
      await coreGate.dispose();
    }
  });

  test('核心分包失败后重新加载回焦标题并恢复套件', async ({ page, openHash }) => {
    let failCore = true;
    await page.route(/\/assets\/core-[^/]+\.js(?:\?.*)?$/, async (route) => {
      if (failCore) return route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not Found' });
      return route.continue();
    });
    await openHash('/civ/Armenians', { ready: '#detail h1', viewport: { width: 390, height: 844 } });
    await expect(page.locator('#kit [role="alert"]')).toHaveCount(1);
    await expect(page.locator('#kit [role="alert"]')).toContainText('兵种、科技和建筑加载失败。');
    await expect(page.locator('[data-testid="civ-identity-facts"]')).toContainText('地中海');
    failCore = false;
    await page.getByRole('button', { name: '重新加载', exact: true }).click();
    await expect(buildingGroup(page, 'regional')).toContainText('骡车', { timeout: 15_000 });
    await expect(page.locator('#civ-kit-title')).toBeFocused();
    await page.unrouteAll({ behavior: 'wait' });
  });

  test('徽章 404 回收媒体列且切换文明后恢复', async ({ page, openHash }) => {
    await page.route(/\/img\/civs\/armenians\.webp$/, (route) => route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not Found' }));
    await openHash('/civ/Armenians', { ready: '#detail h1', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('.civ-identity.no-media')).toHaveCount(1);
    await expect(page.locator('.civ-identity .dh-media')).toHaveCount(0);
    const layout = await page.locator('.civ-identity .dh-hero-body').evaluate((el) => {
      const body = el.getBoundingClientRect();
      const main = el.querySelector('.dh-main')!.getBoundingClientRect();
      return { columns: getComputedStyle(el).gridTemplateColumns.split(' ').length, delta: main.left - body.left };
    });
    expect(layout.columns).toBe(2);
    expect(layout.delta).toBeLessThan(40);
    await pickCiv(page, '#civ-head-switch', 'Aztecs');
    await expect(page.locator('.civ-identity .dh-media')).toHaveCount(1);
    await expect(page.locator('.civ-identity.no-media')).toHaveCount(0);
    await page.unrouteAll({ behavior: 'wait' });
  });
});

test('手机初次高亮、三宽双主题零横溢、数字不折行、热区与无障碍', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  await openHash('/civ/Armenians', { ready: KIT_READY, viewport: { width: 390, height: 844 }, theme: 'light', waitFonts: true });
  await expect(page.locator('nav.civ-chapters [aria-current="location"]')).toHaveText('概览');
  await expect(page.locator('nav.civ-chapters a', { hasText: '兵种与科技' })).toBeVisible();
  await page.locator('nav.civ-chapters a', { hasText: '兵种与科技' }).click();
  await expect(page).toHaveURL(/#\/civ\/Armenians#kit$/);
  await expect(page.locator('nav.civ-chapters [aria-current="location"]')).toHaveText('兵种与科技');
  await expect(page.locator('#civ-kit-title')).toBeFocused();

  for (const width of [360, 390, 1280] as const) {
    await openHash('/civ/Khitans', { ready: KIT_READY, viewport: { width, height: width === 1280 ? 900 : 800 }, theme: 'light', waitFonts: true });
    for (const theme of ['light', 'dark'] as const) {
      await applyTheme(page, theme);
      await expectNoHorizontalOverflow(page, `${width}px ${theme} 契丹套件零横溢`);
      await expectNoWrappedNums(page, '.civ-kit', `${width}px ${theme} 套件数字不折行`);
      await expectUnobscured44Targets(page.locator('#kit a'), `${width}px ${theme} 套件链接连续命中区`);
      await expectAxeClean(page, { include: '.civ-kit', label: `${width}px ${theme} 套件无障碍` });
    }
  }

  await openHash('/civ/Incas', { ready: KIT_READY, viewport: { width: 1280, height: 900 }, theme: 'dark', waitFonts: true });
  await expect(page.locator(`${REGIONAL_UNITS} .kit-reg-line[data-root-unit="2550"] .kit-stage-list`)).toHaveClass(/is-four/);
  await expect(page.locator(REGIONAL_BUILDINGS)).toContainText('5 个人口');
  await expectNoWrappedNums(page, '.civ-kit', '印加聚落人口数字不折行');
  await expectAxeClean(page, { include: '.civ-kit', label: '印加深色套件无障碍' });
});
