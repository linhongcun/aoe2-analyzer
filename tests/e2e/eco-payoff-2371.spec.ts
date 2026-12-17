import AxeBuilder from '@axe-core/playwright';
import {
  clickJumpAndExpectLanding,
  dockButtonMetrics,
  expectCalcDockMatchesGeometry,
  expectedCalcDockJump,
  measureCalcDock,
  scrollCriticalToSafety,
  scrollToDocumentTop,
  settleCalcDock,
  type CalcDockSelectors,
} from './calcDock';
import { applyTheme, expect, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test, type Page } from './fixtures';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const ECO_DOCK_SELECTORS: CalcDockSelectors = {
  title: '#eco-result-title',
  critical: '.eco-kpi-primary, .eco-state-headline, .eco-error-list > li:first-child',
  scope: '#eco-result',
};

async function assertStrictA11y(page: Page, label: string) {
  await expect(page.locator('ul[role="status"], ol[role="status"]'), `${label} 禁止 ul/ol[role=status]`).toHaveCount(0);
  const axe = await new AxeBuilder({ page }).include('main .pane').withTags(AXE_TAGS).analyze();
  expect(
    axe.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ')) })),
    `${label} WCAG 2A/2AA/2.1A/2.1AA 零违规`,
  ).toEqual([]);
}

async function listTestIdSuffixes(page: Page, containerTestId: string, prefix: string): Promise<string[]> {
  return page
    .getByTestId(containerTestId)
    .locator(`[data-testid^="${prefix}"]`)
    .evaluateAll((els, p) => els.map((el) => (el.getAttribute('data-testid') ?? '').slice(p.length)), prefix);
}

async function expectBreadcrumbsInteractive44(page: Page, label: string) {
  const result = await page.evaluate(() => {
    const home = document.querySelector<HTMLAnchorElement>('.eco-payoff header.tool-head nav.crumbs a[href]');
    const fb = document.querySelector<HTMLAnchorElement>('.eco-payoff header.tool-head .crumbs-row > a.fbbtn[href]');
    const checkHit = (el: HTMLElement | null) => {
      if (!el) return null;
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden') return { visible: false, width: 0, height: 0, hitBottom: true };
      const r = el.getBoundingClientRect();
      const hitEl = document.elementFromPoint(r.left + r.width / 2, r.bottom - 2);
      return {
        visible: true,
        width: r.width,
        height: r.height,
        hitBottom: Boolean(hitEl && (hitEl === el || el.contains(hitEl))),
      };
    };
    return { home: checkHit(home), fb: checkHit(fb) };
  });
  expect(result.home?.visible, `${label} 首页链接可见`).toBe(true);
  expect(result.home!.width, `${label} 首页链接宽度`).toBeGreaterThanOrEqual(44);
  expect(result.home!.height, `${label} 首页链接高度`).toBeGreaterThanOrEqual(44);
  expect(result.home!.hitBottom, `${label} 首页链接底边不被遮挡`).toBe(true);
  if (result.fb?.visible) {
    expect(result.fb.width, `${label} 反馈链接宽度`).toBeGreaterThanOrEqual(44);
    expect(result.fb.height, `${label} 反馈链接高度`).toBeGreaterThanOrEqual(44);
  }
}

test('2371-1：默认单卡铺宽与 390 高度收短、上下同序、零值去强调色与全满无折叠条', async ({ page, openHash }) => {
  await openHash('/eco-payoff', { ready: '[data-testid="eco-net"]', viewport: { width: 1280, height: 900 }, waitFonts: true });
  expect(await listTestIdSuffixes(page, 'eco-gain-rows', 'eco-summary-')).toEqual(['Wood']);
  expect(await listTestIdSuffixes(page, 'eco-resource-grid', 'eco-resource-')).toEqual(['Wood']);
  await expect(page.getByTestId('eco-resource-Food')).toHaveCount(0);
  await expect(page.getByTestId('eco-resource-Gold')).toHaveCount(0);
  await expect(page.getByTestId('eco-resource-Stone')).toHaveCount(0);

  const gridBox = (await page.getByTestId('eco-resource-grid').boundingBox())!;
  const woodBox = (await page.getByTestId('eco-resource-Wood').boundingBox())!;
  expect(woodBox.width, '桌面单卡应铺满网格宽').toBeGreaterThanOrEqual(gridBox.width - 2);

  const toggle = page.getByTestId('eco-idle-toggle');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toHaveAttribute('aria-controls', 'eco-rate-list');
  await expect(toggle).toContainText('查看单人采集率');
  await expect(toggle).toContainText('无人采集（3 项）食物、黄金、石料');
  await expect(page.locator('#eco-rate-list')).toBeHidden();

  // 390 手机默认态：明细区显著短于现网 1,089 px
  await page.setViewportSize({ width: 390, height: 844 });
  const detailBox = (await page.getByTestId('eco-detail-section').boundingBox())!;
  expect(detailBox.height, '390 默认明细段应显著缩减至约 434px').toBeLessThan(560);

  // 混合有增量 + 零增量：木材排在食物前面，食物真实收入完整可见且零累计不使用青绿强调色
  await openHash('/eco-payoff?civ=Franks&age=2&target=202&known=&distance=3&minutes=10&food=10&wood=10&gold=0&stone=0', {
    ready: '[data-testid="eco-resource-Wood"]',
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  expect(await listTestIdSuffixes(page, 'eco-gain-rows', 'eco-summary-')).toEqual(['Wood', 'Food']);
  expect(await listTestIdSuffixes(page, 'eco-resource-grid', 'eco-resource-')).toEqual(['Wood', 'Food']);
  await expect(page.getByTestId('eco-resource-Food')).toContainText('318.00 / 分钟');
  await expect(page.getByTestId('eco-gain-Food')).toHaveText('0.00');
  await expect(page.getByTestId('eco-idle-toggle')).toContainText('无人采集（2 项）黄金、石料');

  const gainColors = await page.evaluate(() => {
    const wood = document.querySelector<HTMLElement>('[data-testid="eco-gain-Wood"]')!;
    const food = document.querySelector<HTMLElement>('[data-testid="eco-gain-Food"]')!;
    return {
      woodEmph: wood.closest('.eco-resource-total')?.classList.contains('is-emph'),
      foodEmph: food.closest('.eco-resource-total')?.classList.contains('is-emph'),
      woodColor: getComputedStyle(wood).color,
      foodColor: getComputedStyle(food).color,
    };
  });
  expect(gainColors.woodEmph).toBe(true);
  expect(gainColors.foodEmph).toBe(false);
  expect(gainColors.foodColor).not.toBe(gainColors.woodColor);

  // 研究尚未完成（0.3 分钟）：木材仍排首位，累计 0.00 去强调色
  await page.locator('#eco-minutes').fill('0.3');
  await expect(page.getByTestId('eco-verdict')).toContainText('研究尚未完成');
  expect(await listTestIdSuffixes(page, 'eco-gain-rows', 'eco-summary-')).toEqual(['Wood', 'Food']);
  expect(await listTestIdSuffixes(page, 'eco-resource-grid', 'eco-resource-')).toEqual(['Wood', 'Food']);
  await expect(page.getByTestId('eco-gain-Wood')).toHaveText('0.00');
  const shortEmph = await page.getByTestId('eco-gain-Wood').evaluate((el) => el.closest('.eco-resource-total')?.classList.contains('is-emph'));
  expect(shortEmph).toBe(false);

  // 三项有人 + 一项零人（金矿开采）：首卡黄金铺满，另两卡并排，仅石料收起
  await openHash('/eco-payoff?civ=Franks&age=2&target=55&known=&distance=3&minutes=10&food=12&wood=10&gold=6&stone=0', {
    ready: '[data-testid="eco-resource-Gold"]',
    viewport: { width: 1280, height: 900 },
  });
  expect(await listTestIdSuffixes(page, 'eco-gain-rows', 'eco-summary-')).toEqual(['Gold', 'Food', 'Wood']);
  expect(await listTestIdSuffixes(page, 'eco-resource-grid', 'eco-resource-')).toEqual(['Gold', 'Food', 'Wood']);
  await expect(page.getByTestId('eco-idle-toggle')).toContainText('无人采集（1 项）石料');
  const threeGrid = (await page.getByTestId('eco-resource-grid').boundingBox())!;
  const goldBox = (await page.getByTestId('eco-resource-Gold').boundingBox())!;
  const foodBox = (await page.getByTestId('eco-resource-Food').boundingBox())!;
  const woodBox3 = (await page.getByTestId('eco-resource-Wood').boundingBox())!;
  expect(goldBox.width, '3 张卡时首卡铺满').toBeGreaterThanOrEqual(threeGrid.width - 2);
  expect(Math.abs(foodBox.y - woodBox3.y), '后两张卡并排').toBeLessThanOrEqual(2);

  // 全 4 项均有人采集：不渲染零人折叠入口
  await openHash('/eco-payoff?civ=Franks&age=2&target=202&known=&distance=3&minutes=10&food=8&wood=10&gold=6&stone=4', {
    ready: '[data-testid="eco-resource-Wood"]',
    viewport: { width: 1280, height: 900 },
  });
  expect(await listTestIdSuffixes(page, 'eco-gain-rows', 'eco-summary-')).toEqual(['Wood', 'Food', 'Gold', 'Stone']);
  expect(await listTestIdSuffixes(page, 'eco-resource-grid', 'eco-resource-')).toEqual(['Wood', 'Food', 'Gold', 'Stone']);
  await expect(page.getByTestId('eco-idle-rates')).toHaveCount(0);
});

test('2371-2：折叠键盘与点击交互、单人速率提速标记、全员零增量与全零村民空态唯一返回', async ({ page, openHash }) => {
  // 10 食 + 0 木 + 双刃斧：食物完整保留，折叠表木材标变化
  await openHash('/eco-payoff?civ=Franks&age=2&target=202&known=&distance=3&minutes=10&food=10&wood=0&gold=0&stone=0', {
    ready: '[data-testid="eco-resource-Food"]',
    viewport: { width: 1280, height: 900 },
  });
  expect(await listTestIdSuffixes(page, 'eco-resource-grid', 'eco-resource-')).toEqual(['Food']);
  const toggle = page.getByTestId('eco-idle-toggle');
  await expect(toggle).toContainText('无人采集（3 项）木材、黄金、石料');

  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(toggle).toContainText('收起单人采集率');
  await expect(toggle).toBeFocused();
  const table = page.getByRole('table', { name: '无人采集资源的单人采集率' });
  await expect(table).toBeVisible();
  const woodRow = table.locator('tbody tr', { hasText: '木材' });
  await expect(woodRow).toHaveAttribute('data-rate-changed', 'true');
  await expect(woodRow).toContainText('18.10');
  await expect(woodRow).toContainText('20.78');
  await expect(woodRow).toContainText('速率有变化，');
  await expect(table.locator('[data-testid^="eco-resource-"], [data-testid^="eco-gain-"]')).toHaveCount(0);

  await page.keyboard.press('Space');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#eco-rate-list')).toBeHidden();
  await expect(toggle).toBeFocused();

  // 印度斯坦大干道 10 食 + 10 木 + 0 金：折叠表黄金标变化 17.74 -> 19.09
  await openHash('/eco-payoff?civ=Hindustanis&age=3&target=506&known=&distance=3&minutes=10&food=10&wood=10&gold=0&stone=0', {
    ready: '[data-testid="eco-resource-Food"]',
    viewport: { width: 1280, height: 900 },
  });
  expect(await listTestIdSuffixes(page, 'eco-resource-grid', 'eco-resource-')).toEqual(['Food', 'Wood']);
  await page.getByTestId('eco-idle-toggle').click();
  const goldRow = page.getByRole('table', { name: '无人采集资源的单人采集率' }).locator('tbody tr', { hasText: '黄金' });
  await expect(goldRow).toHaveAttribute('data-rate-changed', 'true');
  await expect(goldRow).toContainText('17.74');
  await expect(goldRow).toContainText('19.09');

  // 全 0 村民态：两处空态、无四行回退、唯一返回按钮、四项单人采集率入口可展开
  await openHash('/eco-payoff?civ=Franks&age=2&target=202&known=&distance=3&minutes=10&food=0&wood=0&gold=0&stone=0', {
    ready: '[data-testid="eco-verdict"]',
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.getByTestId('eco-verdict')).toContainText('无人采集');
  await expect(page.getByTestId('eco-summary-empty')).toHaveText('分配村民后，可查看每分钟和期内增量。');
  await expect(page.getByTestId('eco-detail-empty')).toHaveText('四项资源均未分配村民，暂无总收入与增量。');
  await expect(page.getByTestId('eco-gain-rows')).toHaveCount(0);
  await expect(page.getByTestId('eco-resource-grid')).toHaveCount(0);
  await expect(page.getByTestId('eco-return-btn')).toHaveCount(1);
  await expect(page.getByTestId('eco-idle-toggle')).toContainText('无人采集（4 项）食物、木材、黄金、石料');
  await page.getByTestId('eco-idle-toggle').click();
  await expect(page.getByRole('table', { name: '无人采集资源的单人采集率' }).locator('tbody tr')).toHaveCount(4);
});

test('2371-3：改人数含短暂删空保留展开意图、全满复位、重置与分享链接复开复位、复制切主题不改态', async ({ page, context, openHash }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openHash('/eco-payoff', { ready: '[data-testid="eco-net"]', viewport: { width: 1280, height: 900 }, theme: 'light' });

  const toggle = page.getByTestId('eco-idle-toggle');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');

  // 切换主题与复制链接不改变展开状态，且链接仍为既有 10 参数
  await applyTheme(page, 'dark');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await applyTheme(page, 'light');
  await page.getByRole('button', { name: '复制方案链接', exact: true }).click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  const parsed = new URL(copied.replace('/#/', '/'));
  expect([...parsed.searchParams.keys()].sort()).toEqual(['age', 'civ', 'distance', 'food', 'gold', 'known', 'minutes', 'stone', 'target', 'wood']);

  // 动态增人：黄金 0 -> 6，保持展开并移入明细区
  await page.locator('#eco-worker-Gold').fill('6');
  expect(await listTestIdSuffixes(page, 'eco-resource-grid', 'eco-resource-')).toEqual(['Wood', 'Gold']);
  await expect(toggle).toContainText('无人采集（2 项）食物、石料');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');

  // 删空再填入期间保留展开意图且不抢走输入焦点
  await page.locator('#eco-worker-Wood').focus();
  await page.locator('#eco-worker-Wood').fill('');
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.locator('#eco-worker-Wood')).toBeFocused();
  await page.locator('#eco-worker-Wood').fill('5');
  await expect(page.locator('#eco-worker-Wood')).toBeFocused();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');

  // 降为全 0 仍维持展开
  await page.locator('#eco-worker-Wood').fill('0');
  await page.locator('#eco-worker-Gold').fill('0');
  await expect(toggle).toContainText('无人采集（4 项）食物、木材、黄金、石料');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');

  // 补满 4 项后入口消失并复位，再调回 0 时恢复默认收起
  await page.locator('#eco-worker-Food').fill('4');
  await page.locator('#eco-worker-Wood').fill('6');
  await page.locator('#eco-worker-Gold').fill('3');
  await page.locator('#eco-worker-Stone').fill('2');
  await expect(page.getByTestId('eco-idle-rates')).toHaveCount(0);
  await page.locator('#eco-worker-Stone').fill('0');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');

  // 展开后点击重置恢复默认收起
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('button', { name: '重置', exact: true }).click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toContainText('无人采集（3 项）食物、黄金、石料');

  // 展开后同页跳转至另一分享方案恢复默认收起，且重新打开已复制链接同样默认收起
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await openHash('/eco-payoff?civ=Burmese&age=2&target=202&known=&distance=3&minutes=10&food=0&wood=10&gold=0&stone=0', {
    ready: '[data-testid="eco-verdict"]',
  });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');

  await page.goto(copied);
  await expect(page.getByTestId('eco-net')).toHaveText('+496.84 村民秒');
  expect(hashParams(page).get('wood')).toBe('10');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
});

test('2371-4：390/360 双主题极短页吸底栏几何、往返回焦、44px 页头热区与严格 Axe 零违规', async ({ page, openHash }) => {
  const shortCases: { name: string; hash: string; vp: { width: number; height: number }; theme: 'light' | 'dark' }[] = [
    {
      name: '390 浅色 全零已研究',
      hash: '/eco-payoff?civ=Franks&age=2&target=202&known=202&distance=3&minutes=10&food=0&wood=0&gold=0&stone=0',
      vp: { width: 390, height: 844 },
      theme: 'light',
    },
    {
      name: '360 深色 全零自动免费',
      hash: '/eco-payoff?civ=Burmese&age=2&target=202&known=&distance=3&minutes=10&food=0&wood=0&gold=0&stone=0',
      vp: { width: 360, height: 800 },
      theme: 'dark',
    },
  ];

  for (const item of shortCases) {
    await openHash(item.hash, { ready: '[data-testid="eco-verdict"]', viewport: item.vp, theme: item.theme, waitFonts: true });
    await scrollToDocumentTop(page);
    await expectNoHorizontalOverflow(page, `${item.name} 初始`);
    await expectNoWrappedNums(page, 'main', `${item.name} 初始`);
    await expectBreadcrumbsInteractive44(page, item.name);

    // 慢滚临界阈值：按实际矩形与 expectedCalcDockJump 逐点核验，规避 360×800 0.03px 取整差误判
    for (const offset of [2, 1, 0, -1, -2, 1]) {
      const m = await scrollCriticalToSafety(page, ECO_DOCK_SELECTORS, offset);
      expect(Boolean(dockButtonMetrics(m, '看结果')), `${item.name} offset=${offset} 显隐须与几何一致`).toBe(expectedCalcDockJump(m));
    }

    // 回到顶部，编辑黄金人数（1 -> 0 触发真实修改）-> 看结果精确落位 -> 展开单人速率不丢焦点 -> 滚至页底不复现 -> 返回刚改条件回焦黄金
    await scrollToDocumentTop(page);
    await page.locator('#eco-worker-Gold').fill('1');
    await page.locator('#eco-worker-Gold').fill('0');
    await scrollToDocumentTop(page);
    await clickJumpAndExpectLanding(page, ECO_DOCK_SELECTORS, 'eco-result-title', `${item.name} 看结果落位`);

    const toggle = page.getByTestId('eco-idle-toggle');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(toggle).toBeFocused();
    await expectNoHorizontalOverflow(page, `${item.name} 展开表`);
    await expectNoWrappedNums(page, 'main', `${item.name} 展开表`);
    await expectCalcDockMatchesGeometry(page, ECO_DOCK_SELECTORS, `${item.name} 展开后几何`);
    await assertStrictA11y(page, `${item.name} 展开态`);

    await page.evaluate(() => window.scrollTo({ left: 0, top: document.documentElement.scrollHeight, behavior: 'auto' }));
    await settleCalcDock(page);
    const atBottom = await measureCalcDock(page, ECO_DOCK_SELECTORS);
    expect(Boolean(dockButtonMetrics(atBottom, '看结果')), `${item.name} 页底不得复现看结果`).toBe(false);

    await page.getByTestId('eco-return-btn').click();
    await expect(page.locator('#eco-worker-Gold')).toBeFocused();
    await expect(page.getByTestId('eco-return-btn')).toHaveText('返回刚改的条件');
  }

  // 桌面 1280 双主题展开态 + 页头「首页」「报错/反馈」44px 热区 + Axe 零违规
  for (const theme of ['light', 'dark'] as const) {
    await openHash('/eco-payoff?civ=Franks&age=2&target=202&known=&distance=3&minutes=10&food=10&wood=10&gold=0&stone=0', {
      ready: '[data-testid="eco-resource-Wood"]',
      viewport: { width: 1280, height: 900 },
      theme,
      waitFonts: true,
    });
    await scrollToDocumentTop(page);
    await expectBreadcrumbsInteractive44(page, `1280 ${theme}`);
    await page.getByTestId('eco-idle-toggle').click();
    await expectNoHorizontalOverflow(page, `1280 ${theme} 展开态`);
    await expectNoWrappedNums(page, 'main', `1280 ${theme} 展开态`);
    await assertStrictA11y(page, `1280 ${theme} 展开态`);
  }
});
