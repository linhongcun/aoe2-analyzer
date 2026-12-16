import AxeBuilder from '@axe-core/playwright';
import {
  clickJumpAndExpectLanding,
  dockButton,
  dockButtonMetrics,
  expectCalcDockMatchesGeometry,
  expectCriticalThreshold,
  expectJumpVisibleAcrossRange,
  measureCalcDock,
  scrollCriticalToSafety,
  scrollTitleUnderBar,
  scrollToDocumentTop,
  settleCalcDock,
  touchCancelPress,
  touchTapAcrossScroll,
  waitForScrollSettled,
  type CalcDockMetrics,
  type CalcDockSelectors,
} from './calcDock';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, expectUnobscured44Targets, openHash as openHashInPage, test, type Page } from './fixtures';

const ecoSelectors: CalcDockSelectors = {
  title: '#eco-result-title',
  critical: '.eco-kpi-primary, .eco-state-headline, .eco-error-list > li:first-child',
  scope: '#eco-result',
};
const ecoNormalCritical: CalcDockSelectors = { ...ecoSelectors, critical: '.eco-kpi-primary' };
const productionSelectors: CalcDockSelectors = {
  title: '#production-summary-title',
  critical: '.production-errors ul > li:first-child, .production-empty-box, .supply-pending-main, .production-hero-main',
  scope: '#production-summary',
};
const productionNormalCritical: CalcDockSelectors = { ...productionSelectors, critical: '.production-hero-main' };
const mobileWidths = [
  { width: 390, height: 844, start: 430, end: 580 },
  { width: 360, height: 800, start: 475, end: 620 },
] as const;

function visibleDockButton(metrics: CalcDockMetrics, label: string): boolean {
  return Boolean(dockButtonMetrics(metrics, label));
}

async function expectProductionMutex(page: Page, label: string): Promise<CalcDockMetrics> {
  const metrics = await expectCalcDockMatchesGeometry(page, productionSelectors, label);
  const leftLabels = ['看结果', '返回编辑', '去修正'].filter((name) => visibleDockButton(metrics, name));
  expect(leftLabels, `${label} 左侧动作严格二选一`).toHaveLength(1);
  const left = dockButtonMetrics(metrics, leftLabels[0]!);
  const copy = dockButtonMetrics(metrics, '复制方案链接');
  expect(copy, `${label} 复制始终保留`).toBeTruthy();
  expect(copy!.x, `${label} 复制始终在右侧`).toBeGreaterThan(left!.x);
  return metrics;
}

async function expectStrictCalcAxe(page: Page, label: string): Promise<void> {
  await expect(page.locator('ul[role="status"], ol[role="status"]'), `${label} 禁止 ul/ol[role=status]`).toHaveCount(0);
  const result = await new AxeBuilder({ page }).include('main .pane').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(
    result.violations.flatMap((violation) => violation.nodes.map((node) => ({ id: violation.id, target: node.target.join(' ') }))),
    `${label} Axe 严格零违规`,
  ).toEqual([]);
}

async function expectMinimumFontSizes(page: Page, label: string): Promise<void> {
  const small = await page.evaluate(() => {
    const root = document.querySelector('main .pane');
    if (!root) return [{ text: 'missing main .pane', fontSize: 0 }];
    const out: { text: string; fontSize: number }[] = [];
    const seen = new Set<string>();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = (node.textContent ?? '').trim();
      if (!text) continue;
      const el = node.parentElement;
      if (!el) continue;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      if (!(el as HTMLElement).offsetParent && style.position !== 'fixed') continue;
      const fontSize = Number.parseFloat(style.fontSize);
      const key = `${text}\n${fontSize}`;
      if (fontSize < 12 && !seen.has(key)) {
        seen.add(key);
        out.push({ text: text.replace(/\s+/g, ' ').slice(0, 56), fontSize });
      }
    }
    return out;
  });
  expect(small, label).toEqual([]);
}

async function expectDockFontAndHitArea(page: Page, label: string): Promise<void> {
  const smallFonts = await page.locator('.tool-head-actions').evaluate((root) =>
    [...root.querySelectorAll<HTMLElement>('button, .calc-dock-note')]
      .filter((el) => {
        const rect = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return style.display !== 'none' && rect.width > 0 && Number.parseFloat(style.fontSize) < 12;
      })
      .map((el) => `${el.textContent?.trim()}:${getComputedStyle(el).fontSize}`),
  );
  expect(smallFonts, `${label} 底栏字号不得小于 12px`).toEqual([]);
  await expectUnobscured44Targets(page.locator('.tool-head-actions button'), `${label} 底栏按钮连续命中区`);
}

async function returnToInputAndExpectJump(page: Page, focusSelector: string, label: string): Promise<void> {
  const returnButton = page.getByTestId('eco-return-btn');
  await returnButton.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'auto' }));
  await waitForScrollSettled(page);
  await returnButton.click();
  await waitForScrollSettled(page);
  await settleCalcDock(page);
  await expect(page.locator(focusSelector), `${label} 返回后聚焦原控件`).toBeFocused();
  const metrics = await measureCalcDock(page, ecoSelectors);
  expect(visibleDockButton(metrics, '看结果'), `${label} 返回后看结果须立即可再点`).toBe(true);
}

test('经济科技收益移动端临界安全线、全状态关键内容、动态提示与触屏防误触', async ({ page, context, browser, openHash }) => {
  test.setTimeout(90_000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  for (const vp of mobileWidths) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash('/eco-payoff', { ready: '[data-testid="eco-net"]', viewport: { width: vp.width, height: vp.height }, theme, waitFonts: true });
      await expectJumpVisibleAcrossRange(page, ecoNormalCritical, vp.start, vp.end, 25, `eco ${vp.width} ${theme} 原失效慢滚区`);
      await expectCriticalThreshold(page, ecoNormalCritical, `eco ${vp.width} ${theme} 法线阈值`);
      await page.evaluate(() => window.scrollTo({ left: window.scrollX, top: document.documentElement.scrollHeight, behavior: 'auto' }));
      await settleCalcDock(page);
      const footer = await measureCalcDock(page, ecoNormalCritical);
      expect(footer.title?.top ?? 0, `eco ${vp.width} ${theme} 页脚时已滚过标题`).toBeLessThanOrEqual(-8);
      expect(visibleDockButton(footer, '看结果'), `eco ${vp.width} ${theme} 页脚不得复现看结果`).toBe(false);
    }
  }

  const states: [string, string, string, string][] = [
    ['零采集', '/eco-payoff?civ=Franks&age=2&target=202&known=&distance=3&minutes=10&food=0&wood=0&gold=0&stone=0', '.eco-kpi-primary', '无人采集'],
    [
      '超界错误',
      '/eco-payoff?civ=Franks&age=2&target=202&known=&distance=3&minutes=10&food=0&wood=201&gold=0&stone=0',
      '.eco-error-list > li:first-child',
      '当前方案无法计算',
    ],
    [
      '缺前置',
      '/eco-payoff?civ=Franks&age=3&target=203&known=&distance=3&minutes=10&food=0&wood=10&gold=0&stone=0',
      '.eco-error-list > li:first-child',
      '当前方案无法计算',
    ],
    [
      '坏链锁定',
      '/eco-payoff?civ=Franks&age=2&target=202&known=&distance=3&minutes=10&food=0&wood=10&wood=11&gold=0&stone=0',
      '.eco-error-list > li:first-child',
      '方案链接有误',
    ],
    ['已研究', '/eco-payoff?civ=Franks&age=2&target=202&known=202&distance=3&minutes=10&food=0&wood=10&gold=0&stone=0', '.eco-state-headline', '已研究'],
    ['自动免费', '/eco-payoff?civ=Burmese&age=2&target=202&known=&distance=3&minutes=10&food=0&wood=10&gold=0&stone=0', '.eco-state-headline', '自动免费'],
    ['部分计入', '/eco-payoff?civ=Spanish&age=2&target=202&known=&distance=3&minutes=10&food=0&wood=10&gold=0&stone=0', '.eco-state-headline', '仅部分计入'],
  ];
  for (const vp of mobileWidths)
    for (const [name, hash, critical, text] of states) {
      const selectors = { ...ecoSelectors, critical };
      await openHash(hash, { ready: '#eco-result-title', viewport: { width: vp.width, height: vp.height } });
      await expect(page.locator('#eco-result'), `${name} 状态文案`).toContainText(text);
      const under = await scrollTitleUnderBar(page, selectors, 5);
      expect(visibleDockButton(under, '看结果'), `${vp.width} ${name} 标题与首项内容仍被底栏覆盖时保留`).toBe(true);
      await expectCalcDockMatchesGeometry(page, selectors, `${vp.width} ${name}`);
    }

  await openHash('/eco-payoff', { ready: '[data-testid="eco-net"]', viewport: { width: 390, height: 844 }, waitFonts: true });
  const hidden = await scrollCriticalToSafety(page, ecoNormalCritical, -1);
  expect(visibleDockButton(hidden, '看结果'), '复制前关键读数已完整露出').toBe(false);
  const barBefore = hidden.barHeight ?? 0;
  await dockButton(page, '复制方案链接').click();
  await expect(page.locator('.calc-dock-note')).toHaveText('方案链接已复制。');
  await settleCalcDock(page);
  const noted = await measureCalcDock(page, ecoNormalCritical);
  expect(noted.barHeight ?? 0, '复制提示出现时底栏实际增高').toBeGreaterThan(barBefore);
  expect(visibleDockButton(noted, '看结果'), '提示增高后同滚位须按新栏顶重新显示').toBe(true);
  await page.locator('#eco-worker-Wood').fill('11');
  await expect(page.locator('.calc-dock-note')).toHaveCount(0);
  await settleCalcDock(page);
  const cleared = await measureCalcDock(page, ecoNormalCritical);
  expect(visibleDockButton(cleared, '看结果'), '提示清除后同滚位须按原栏顶重新收起').toBe(false);
  await expectCalcDockMatchesGeometry(page, ecoNormalCritical, '提示清除后的步进编辑位置');

  await scrollCriticalToSafety(page, ecoNormalCritical, 1);
  await page.getByRole('button', { name: '木材村民数增加一人', exact: true }).click();
  await expect(page.locator('#eco-worker-Wood')).toHaveValue('12');
  await expectCalcDockMatchesGeometry(page, ecoNormalCritical, '步进器临界编辑后');
  await page.getByRole('button', { name: '木材村民数减少一人', exact: true }).press('Enter');
  await expect(page.locator('#eco-worker-Wood')).toHaveValue('11');
  await expectCalcDockMatchesGeometry(page, ecoNormalCritical, '键盘步进临界编辑后');

  const isolated = await browser.newContext({
    baseURL: process.env.BASE_URL ?? 'http://localhost:4173/',
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const touchPage = await isolated.newPage();
  await openHashInPage(touchPage, '/eco-payoff', { ready: '[data-testid="eco-net"]', viewport: { width: 390, height: 844 }, waitFonts: true });
  await touchPage.evaluate(() => navigator.clipboard.writeText(''));
  await touchPage.evaluate(() => {
    const clicks: string[] = [];
    (window as unknown as { __dockClickTargets: string[] }).__dockClickTargets = clicks;
    document.addEventListener(
      'click',
      (event) => {
        const action = event.target instanceof Element ? (event.target.closest<HTMLElement>('[data-dock-action]')?.dataset.dockAction ?? 'other') : 'other';
        clicks.push(action);
      },
      true,
    );
  });
  const beforeCross = await scrollCriticalToSafety(touchPage, ecoNormalCritical, 1);
  const jumpBox = (await dockButton(touchPage, '看结果').boundingBox())!;
  await touchTapAcrossScroll(touchPage, { x: jumpBox.x + jumpBox.width / 2, y: jumpBox.y + jumpBox.height / 2 }, beforeCross.scrollY + 2);
  expect(
    await touchPage.evaluate(() => (window as unknown as { __dockClickTargets: string[] }).__dockClickTargets),
    '触屏跨线后浏览器须真实合成复制键点击',
  ).toContain('copy-link');
  expect(await touchPage.evaluate(() => navigator.clipboard.readText()), '按下看结果跨线 2px 后释放不得误复制').toBe('');
  await expect(touchPage.locator('.calc-dock-note')).toHaveCount(0);
  await dockButton(touchPage, '复制方案链接').click();
  await expect(touchPage.locator('.calc-dock-note')).toHaveText('方案链接已复制。');
  await dockButton(touchPage, '复制方案链接').focus();
  await touchPage.keyboard.press('Enter');
  expect(await touchPage.evaluate(() => navigator.clipboard.readText()), '键盘 Enter 激活复制不得被防误触拦截').toContain('#/eco-payoff');

  await touchPage.evaluate(() => navigator.clipboard.writeText(''));
  const cancelBase = await scrollCriticalToSafety(touchPage, ecoNormalCritical, 1);
  const cancelJumpBox = (await dockButton(touchPage, '看结果').boundingBox())!;
  await touchPage.evaluate(() => {
    (window as unknown as { __dockClickTargets: string[] }).__dockClickTargets.length = 0;
  });
  await touchCancelPress(touchPage, { x: cancelJumpBox.x + cancelJumpBox.width / 2, y: cancelJumpBox.y + cancelJumpBox.height / 2 });
  expect(await touchPage.evaluate(() => (window as unknown as { __dockClickTargets: string[] }).__dockClickTargets), '取消手势不得合成底栏点击').toEqual([]);
  expect(await touchPage.evaluate(() => window.scrollY), '取消手势不得触发跳转').toBeCloseTo(cancelBase.scrollY, 0);
  expect(await touchPage.evaluate(() => navigator.clipboard.readText()), '取消手势不得触发复制').toBe('');
  expect(await touchPage.evaluate(() => document.activeElement?.id), '取消手势不得聚焦结果标题').not.toBe('eco-result-title');

  await openHashInPage(touchPage, '/eco-payoff', { ready: '[data-testid="eco-net"]', viewport: { width: 390, height: 844 }, waitFonts: true });
  await touchPage.evaluate(() => navigator.clipboard.writeText(''));
  await touchPage.evaluate(() => {
    (window as unknown as { __dockClickTargets: string[] }).__dockClickTargets.length = 0;
  });
  const reverseBase = await scrollCriticalToSafety(touchPage, ecoNormalCritical, -1);
  const copyBox = (await dockButton(touchPage, '复制方案链接').boundingBox())!;
  await touchTapAcrossScroll(touchPage, { x: copyBox.x + 12, y: copyBox.y + copyBox.height / 2 }, reverseBase.scrollY - 2);
  const afterReverse = await measureCalcDock(touchPage, ecoNormalCritical);
  expect(
    await touchPage.evaluate(() => (window as unknown as { __dockClickTargets: string[] }).__dockClickTargets),
    '反向跨线后浏览器须真实合成跳转键点击',
  ).toContain('jump');
  expect(afterReverse.scrollY, '按下复制跨线 2px 后释放不得误跳转').toBeCloseTo(reverseBase.scrollY - 2, 0);
  expect(afterReverse.activeId, '误跳转防护不得聚焦结果标题').not.toBe('eco-result-title');
  expect(await touchPage.evaluate(() => navigator.clipboard.readText()), '反向跨线不得触发原复制').toBe('');
  await dockButton(touchPage, '看结果').click();
  await waitForScrollSettled(touchPage);
  expect(await touchPage.evaluate(() => document.activeElement?.id), '随后正常轻点看结果仍须生效').toBe('eco-result-title');
  await isolated.close();
});

test('经济科技收益跳转落点、焦点环与连续返回闭环', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  for (const vp of mobileWidths) {
    await openHash('/eco-payoff', { ready: '[data-testid="eco-net"]', viewport: { width: vp.width, height: vp.height }, theme: 'light', waitFonts: true });
    await scrollToDocumentTop(page);
    const landed = await clickJumpAndExpectLanding(page, ecoSelectors, 'eco-result-title', `eco ${vp.width} 默认跳转`);
    expect(landed.title?.bottom ?? 0, '结果标题完整在顶栏下方').toBeGreaterThan(landed.topbarBottom);
    await expect(page.locator('.eco-identity-meta')).toBeVisible();
    await expect(page.getByTestId('eco-verdict')).toBeVisible();
    await returnToInputAndExpectJump(page, '#eco-worker-Wood', `eco ${vp.width} 默认返回`);
    await expect(page.locator('#eco-worker-Wood')).toHaveValue('10');
    await clickJumpAndExpectLanding(page, ecoSelectors, 'eco-result-title', `eco ${vp.width} 再次跳转`);
  }

  await openHash('/eco-payoff?civ=Franks&age=2&target=202&known=&distance=3&minutes=10&food=0&wood=0&gold=0&stone=0', {
    ready: '[data-testid="eco-net"]',
    viewport: { width: 360, height: 800 },
    theme: 'dark',
    waitFonts: true,
  });
  await scrollToDocumentTop(page);
  await clickJumpAndExpectLanding(page, ecoSelectors, 'eco-result-title', 'eco 无人采集键盘 Enter 跳转', { keyboard: true });
  await returnToInputAndExpectJump(page, '#eco-worker-Wood', 'eco 无人采集返回');

  const edits: [string, string, string][] = [
    ['#eco-worker-Food', '2', '食物人数'],
    ['#eco-worker-Gold', '7', '黄金人数'],
    ['#eco-worker-Stone', '4', '石料人数'],
    ['#eco-minutes', '5', '观察时长'],
  ];
  for (const [selector, value, name] of edits) {
    await openHash('/eco-payoff', { ready: '[data-testid="eco-net"]', viewport: { width: 390, height: 844 }, waitFonts: true });
    await scrollToDocumentTop(page);
    await page.locator(selector).fill(value);
    await clickJumpAndExpectLanding(page, ecoSelectors, 'eco-result-title', `eco 编辑${name}后跳转`);
    await expect(page.getByTestId('eco-return-btn')).toHaveText('返回刚改的条件');
    await returnToInputAndExpectJump(page, selector, `eco 编辑${name}后返回`);
    await expect(page.locator(selector)).toHaveValue(value);
  }

  await openHash('/eco-payoff', { ready: '[data-testid="eco-net"]', viewport: { width: 390, height: 844 }, waitFonts: true });
  await scrollToDocumentTop(page);
  await page.locator('#eco-techs-summary').click();
  await page.locator('#eco-known-202').check();
  await page.locator('#eco-techs-summary').click();
  await scrollToDocumentTop(page);
  await clickJumpAndExpectLanding(page, ecoSelectors, 'eco-result-title', 'eco 折叠科技编辑后跳转');
  await returnToInputAndExpectJump(page, '#eco-known-202', 'eco 折叠科技编辑后返回');
  await expect(page.locator('.eco-techs-details')).toHaveAttribute('open', '');

  for (const vp of mobileWidths) {
    await openHash('/eco-payoff?civ=Franks&age=2&target=202&known=&distance=3&minutes=10&food=0&wood=201&gold=0&stone=0', {
      ready: '#eco-result-title',
      viewport: { width: vp.width, height: vp.height },
      theme: vp.width === 360 ? 'dark' : 'light',
      waitFonts: true,
    });
    await scrollToDocumentTop(page);
    await clickJumpAndExpectLanding(page, ecoSelectors, 'eco-result-title', `eco ${vp.width} 错误跳转`);
    await page.getByRole('button', { name: '修正输入', exact: true }).click();
    await waitForScrollSettled(page);
    await expect(page.locator('#eco-worker-Wood'), `eco ${vp.width} 修正输入回焦`).toBeFocused();
    await expect(page.locator('#eco-worker-Wood')).toHaveValue('201');
    const metrics = await measureCalcDock(page, ecoSelectors);
    expect(visibleDockButton(metrics, '看结果'), `eco ${vp.width} 修正返回后立即可再看错误`).toBe(true);
  }
});

test('持续生产移动端临界互斥、全分支关键内容与返回聚焦', async ({ page, browser, openHash }) => {
  test.setTimeout(90_000);
  for (const vp of mobileWidths) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash('/production', { ready: '[data-testid="production-total"]', viewport: { width: vp.width, height: vp.height }, theme, waitFonts: true });
      for (let y = 1400; y <= 1650; y += 50) {
        await page.evaluate((top) => window.scrollTo({ left: window.scrollX, top, behavior: 'auto' }), y);
        await settleCalcDock(page);
        await expectProductionMutex(page, `production ${vp.width} ${theme} scrollY=${y}`);
      }
      await expectCriticalThreshold(page, productionNormalCritical, `production ${vp.width} ${theme} 合计行阈值`);
      if (vp.width === 390) {
        await page.evaluate(() => window.scrollTo({ top: 1457, behavior: 'auto' }));
        await settleCalcDock(page);
        const oldFailure = await expectProductionMutex(page, 'production 390 原失效位 1457');
        expect(visibleDockButton(oldFailure, '看结果'), '390 原失效位必须保留看结果').toBe(true);
      }
    }
  }

  await openHash('/production', { ready: '[data-testid="production-total"]', viewport: { width: 390, height: 844 }, waitFonts: true });
  await scrollToDocumentTop(page);
  await clickJumpAndExpectLanding(page, productionSelectors, 'production-summary-title', 'production 默认跳转');
  await dockButton(page, '返回编辑').click({ force: true });
  await waitForScrollSettled(page);
  await expect(page.locator('#production-count-0')).toBeFocused();
  const returned = await expectProductionMutex(page, 'production 默认返回后');
  expect(visibleDockButton(returned, '看结果'), '默认返回后立即可再看结果').toBe(true);

  await openHash('/production', { ready: '[data-testid="production-total"]', viewport: { width: 390, height: 844 } });
  await scrollToDocumentTop(page);
  await page.getByRole('button', { name: '删除需求 1', exact: true }).click();
  await expect(page.getByTestId('production-empty')).toBeVisible();
  const emptyUnder = await scrollTitleUnderBar(page, productionSelectors, 5);
  expect(visibleDockButton(emptyUnder, '看结果'), '空需求提示仍被遮挡时保留').toBe(true);
  await expectCriticalThreshold(page, { ...productionSelectors, critical: '.production-empty-box' }, 'production 空需求阈值');
  await clickJumpAndExpectLanding(page, productionSelectors, 'production-summary-title', 'production 空需求跳转');
  await dockButton(page, '返回编辑').click({ force: true });
  await waitForScrollSettled(page);
  await expect(page.getByRole('button', { name: '添加需求', exact: true })).toBeFocused();

  await openHash('/production?civ=Franks&age=3&walk=3&farm=1&techs=&rows=38:101:101', { ready: '.production-errors', viewport: { width: 390, height: 844 } });
  await scrollToDocumentTop(page);
  const errorUnder = await scrollTitleUnderBar(page, productionSelectors, 5);
  expect(visibleDockButton(errorUnder, '看结果'), '首条输入错误仍被遮挡时保留').toBe(true);
  await expectCriticalThreshold(page, { ...productionSelectors, critical: '.production-errors ul > li:first-child' }, 'production 输入错误阈值');
  await clickJumpAndExpectLanding(page, productionSelectors, 'production-summary-title', 'production 输入错误跳转');
  await dockButton(page, '去修正').click({ force: true });
  await waitForScrollSettled(page);
  await expect(page.locator('#production-count-0')).toBeFocused();
  await expect(page.locator('#production-count-0')).toHaveValue('101');
  await page.locator('#production-count-0').fill('2');
  await expect(page.getByTestId('production-total')).toBeVisible();

  await openHash('/production?civ=Franks&age=3&walk=3&farm=1&techs=&rows=999999:101:2', { ready: '.production-errors', viewport: { width: 390, height: 844 } });
  await scrollToDocumentTop(page);
  await scrollTitleUnderBar(page, productionSelectors, 5);
  const badLink = await expectProductionMutex(page, 'production 坏链临界');
  expect(visibleDockButton(badLink, '看结果'), '坏链首错仍被遮挡时保留').toBe(true);
  expect(dockButtonMetrics(badLink, '复制方案链接')?.disabled, '坏链复制保持禁用').toBe(true);
  await expect(page.getByRole('button', { name: '清除无效链接与不可用科技', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '重置方案', exact: true })).toBeVisible();

  const relicChunk = /\/(?:assets\/relicIncome-[^/]+\.js|src\/data\/relicIncome\.ts)(?:\?|$)/;
  let releaseRelic!: () => void;
  const gate = new Promise<void>((resolve) => (releaseRelic = resolve));
  await page.route(relicChunk, async (route) => {
    await gate;
    await route.continue();
  });
  await openHash('/production?civ=Burgundians&age=3&walk=3&farm=1&techs=&rows=38%3A101%3A2%2C83%3A109%3A1&sup=1&relics=4', {
    ready: '[data-testid="supply-relic-pending"]',
    viewport: { width: 390, height: 844 },
  });
  const pendingSelectors = { ...productionSelectors, critical: '.supply-pending-main' };
  const pendingUnder = await scrollTitleUnderBar(page, pendingSelectors, 5);
  expect(visibleDockButton(pendingUnder, '看结果'), '圣物待就绪主提示仍被遮挡时保留').toBe(true);
  await expectCriticalThreshold(page, pendingSelectors, 'production 圣物待就绪阈值');
  releaseRelic();
  await expect(page.getByTestId('production-total')).toHaveText('合计 21 人');
  await expectProductionMutex(page, 'production 圣物数据就绪后重算');

  const failureContext = await browser.newContext({ baseURL: process.env.BASE_URL ?? 'http://localhost:4173/', viewport: { width: 390, height: 844 } });
  try {
    const failurePage = await failureContext.newPage();
    let relicRequests = 0;
    await failurePage.route(relicChunk, async (route) => {
      relicRequests += 1;
      if (relicRequests === 1) {
        await route.fulfill({
          status: 200,
          contentType: 'text/javascript',
          body: 'const invalidRelicCalcDock={};export{invalidRelicCalcDock as RELIC_INCOME_RAW};',
        });
        return;
      }
      await route.continue();
    });
    await openHashInPage(failurePage, '/production?civ=Burgundians&age=3&walk=3&farm=1&techs=&rows=38%3A101%3A2%2C83%3A109%3A1&sup=1&relics=4', {
      ready: '[data-testid="supply-relic-pending"]',
      viewport: { width: 390, height: 844 },
      waitFonts: true,
    });
    const failedPending = failurePage.getByTestId('supply-relic-pending');
    await expect(failedPending, '圣物损坏分包须进入失败提示').toHaveAttribute('data-state', 'error', { timeout: 15_000 });
    const failureUnder = await scrollTitleUnderBar(failurePage, pendingSelectors, 5);
    expect(visibleDockButton(failureUnder, '看结果'), '圣物失败标题与正文仍被遮挡时保留').toBe(true);
    await expectCriticalThreshold(failurePage, pendingSelectors, 'production 圣物失败阈值');
    await clickJumpAndExpectLanding(failurePage, productionSelectors, 'production-summary-title', 'production 圣物失败跳转');
    await expect(failurePage.locator('[data-relic-retry="panel"]').first(), '圣物失败保留面板重试').toBeVisible();
    await failurePage.locator('[data-relic-retry="panel"]').first().click();
    await expect(failurePage.getByTestId('production-total'), '圣物失败重试恢复后重算合计').toHaveText('合计 21 人', { timeout: 15_000 });
    expect(relicRequests, '圣物失败与重试必须发出两次真实数据请求').toBe(2);
    const recovered = await expectCalcDockMatchesGeometry(failurePage, productionSelectors, 'production 圣物失败恢复后');
    expect(dockButtonMetrics(recovered, '复制方案链接')?.disabled, '圣物恢复后复制可用').toBe(false);
  } finally {
    await failureContext.close();
  }
});

test('吸底操作断点、减少动态效果、无障碍与桌面静态基线', async ({ page, browser, openHash }) => {
  test.setTimeout(90_000);
  for (const width of [720, 721, 900, 901, 1280] as const) {
    await openHash('/production', { ready: '[data-testid="production-total"]', viewport: { width, height: 844 }, waitFonts: true });
    const metrics = await measureCalcDock(page, productionSelectors);
    expect(metrics.fixedBar, `production ${width} 固定栏断点`).toBe(width <= 720);
    expect(visibleDockButton(metrics, '返回编辑'), `production ${width} 不增手机返回键`).toBe(width <= 720 && !visibleDockButton(metrics, '看结果'));
    expect(visibleDockButton(metrics, '复制方案链接'), `production ${width} 复制保留`).toBe(true);
    if (width >= 901) expect(visibleDockButton(metrics, '看结果'), `production ${width} 桌面双栏无看结果`).toBe(false);
  }

  const reduced = await browser.newContext({
    baseURL: process.env.BASE_URL ?? 'http://localhost:4173/',
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
  });
  const reducedPage = await reduced.newPage();
  await openHashInPage(reducedPage, '/eco-payoff', { ready: '[data-testid="eco-net"]', viewport: { width: 390, height: 844 }, waitFonts: true });
  await clickJumpAndExpectLanding(reducedPage, ecoSelectors, 'eco-result-title', 'eco 减少动态效果即时定位');
  await reduced.close();

  const a11yRoutes: [string, string, string][] = [
    ['eco 正常', '/eco-payoff', '[data-testid="eco-net"]'],
    ['eco 错误', '/eco-payoff?civ=Franks&age=2&target=202&known=&distance=3&minutes=10&food=0&wood=201&gold=0&stone=0', '#eco-result-title'],
    ['production 正常', '/production', '[data-testid="production-total"]'],
    ['production 错误', '/production?civ=Franks&age=3&walk=3&farm=1&techs=&rows=38:101:101', '.production-errors'],
  ];
  for (const [name, hash, ready] of a11yRoutes)
    for (const vp of mobileWidths)
      for (const theme of ['light', 'dark'] as const) {
        await openHash(hash, { ready, viewport: { width: vp.width, height: vp.height }, theme, waitFonts: true });
        await scrollTitleUnderBar(page, hash.startsWith('/eco') ? ecoSelectors : productionSelectors, 5);
        await expectNoHorizontalOverflow(page, `${name} ${vp.width} ${theme}`);
        await expectNoWrappedNums(page, 'main', `${name} ${vp.width} ${theme}`);
        await expectMinimumFontSizes(page, `${name} ${vp.width} ${theme} 主内容字号不低于 12px`);
        await expectDockFontAndHitArea(page, `${name} ${vp.width} ${theme}`);
        await expectStrictCalcAxe(page, `${name} ${vp.width} ${theme}`);
      }
});
