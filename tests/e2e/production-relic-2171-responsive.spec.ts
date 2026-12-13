import AxeBuilder from '@axe-core/playwright';
import {
  expect,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  expectUnobscured44Targets,
  openHash as openHashInPage,
  test,
  type Locator,
  type Page,
} from './fixtures';

const enabledSample = '/production?civ=Burgundians&age=3&walk=3&farm=1&techs=&rows=38%3A101%3A2%2C83%3A109%3A1&sup=1&relics=4';
const relicChunk = /\/assets\/relicIncome-[^/]+\.js/;

async function routeRelicOutcomes(page: Page, outcomes: readonly ('fail' | 'success')[], holdAt: readonly number[] = []) {
  let index = 0;
  const requests: string[] = [];
  const gates = new Map<number, () => void>();
  await page.route(relicChunk, async (route) => {
    index += 1;
    const current = index;
    requests.push(route.request().url());
    const outcome = outcomes[Math.min(current - 1, outcomes.length - 1)]!;
    if (holdAt.includes(current)) await new Promise<void>((resolve) => gates.set(current, resolve));
    if (outcome === 'fail') return route.abort();
    return route.continue();
  });
  return { count: () => index, requests, release: (at: number) => gates.get(at)?.() };
}

async function expectNoIncompleteLedger(page: Parameters<typeof openHashInPage>[0]) {
  const hidden = [
    'production-total',
    'production-supply-ledger',
    'supply-kpi-strip',
    'supply-pure-banner',
    'production-resource-Food',
    'production-resource-Wood',
    'production-resource-Gold',
    'production-resource-Stone',
  ];
  for (const testId of hidden) await expect(page.getByTestId(testId)).toHaveCount(0);
}

async function expectRelicIcon(scope: Locator, kind: 'clock' | 'warning') {
  const html = await scope.locator('svg').first().innerHTML();
  expect(html.includes('m21.73 18-8-14'), `${kind} 图标应为真实 SVG`).toBe(kind === 'warning');
  expect(html.includes('<circle') && html.includes('M12 6v6l4 2'), `${kind} 图标应为真实 SVG`).toBe(kind === 'clock');
}

async function expectMutedRetryVisual(button: Locator) {
  const actual = await button.evaluate((el) => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--color-muted)';
    probe.style.backgroundColor = 'var(--color-surface)';
    probe.style.borderColor = 'var(--color-border)';
    document.body.appendChild(probe);
    const cs = getComputedStyle(el);
    const ps = getComputedStyle(probe);
    const out = {
      color: cs.color,
      background: cs.backgroundColor,
      border: cs.borderTopColor,
      cursor: cs.cursor,
      muted: ps.color,
      surface: ps.backgroundColor,
      line: ps.borderTopColor,
    };
    probe.remove();
    return out;
  });
  expect(actual.color, '重试中文字应取 muted 令牌').toBe(actual.muted);
  expect(actual.background, '重试中按钮应回中性 surface').toBe(actual.surface);
  expect(actual.border, '重试中按钮描边应取中性 border 令牌').toBe(actual.line);
  expect(actual.cursor).toBe('not-allowed');
}

async function expectRelicVisualState(page: Page, state: 'error' | 'retrying') {
  const status = page.getByTestId('supply-relic-status');
  const card = page.getByTestId('supply-relic-pending');
  if (state === 'error') {
    await expect(status).toHaveClass(/\bis-error\b/);
    await expect(card).toHaveClass(/\bis-error\b/);
  } else {
    await expect(status).not.toHaveClass(/\bis-error\b/);
    await expect(card).not.toHaveClass(/\bis-error\b/);
  }
  await expectRelicIcon(status.locator('.supply-relic-status-text'), state === 'error' ? 'warning' : 'clock');
  await expectRelicIcon(card.locator('.supply-pending-icon'), state === 'error' ? 'warning' : 'clock');
}

async function expectProductionRelicAxe(page: Parameters<typeof openHashInPage>[0], width: number, label: string) {
  const result = await new AxeBuilder({ page }).include('main .pane').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const mismatchNodes = result.violations
    .filter((violation) => violation.id === 'label-content-name-mismatch')
    .flatMap((violation) => violation.nodes.map((node) => node.target.join(' ')))
    .sort();
  const expectedMismatch = width > 720 ? ['#production-civ', '#production-unit-0', '#production-unit-1'].sort() : [];
  expect(mismatchNodes, `${label} 既有 label-content-name-mismatch 精确节点`).toEqual(expectedMismatch);
  const unexpected = result.violations
    .filter((violation) => violation.id !== 'label-content-name-mismatch')
    .flatMap((violation) => violation.nodes.map((node) => ({ id: violation.id, target: node.target.join(' ') })));
  expect(unexpected, label).toEqual([]);
}

test('#2171 关键宽度浅深失败态零溢出、命中区、Axe 精确节点与 360 折叠键盘恢复路径', async ({ browser }) => {
  const widths = [
    { width: 360, theme: 'light' as const, axe: true, keyboard: true },
    { width: 720, theme: 'dark' as const, axe: false, keyboard: false },
    { width: 721, theme: 'light' as const, axe: false, keyboard: false },
    { width: 900, theme: 'dark' as const, axe: false, keyboard: false },
    { width: 901, theme: 'light' as const, axe: false, keyboard: false },
    { width: 1280, theme: 'light' as const, axe: true, keyboard: false },
  ];
  for (const item of widths) {
    const context = await browser.newContext({ viewport: { width: item.width, height: 900 } });
    try {
      const page = await context.newPage();
      const runtimeErrors: string[] = [];
      page.on('pageerror', (error) => runtimeErrors.push(error.message));
      await routeRelicOutcomes(page, ['fail', 'success']);
      await openHashInPage(page, enabledSample, {
        ready: '[data-testid="supply-relic-pending"]',
        viewport: { width: item.width, height: 900 },
        theme: item.theme,
      });
      const pending = page.getByTestId('supply-relic-pending');
      await expect(pending).toHaveAttribute('data-state', 'error', { timeout: 15_000 });
      await expect(page.getByTestId('supply-relic-status')).toContainText('暂不能分民');
      await expect(pending).toContainText('4 件圣物尚未计入。设置已保留。清零圣物数量可保留其他供给，关闭多元供给可恢复基础方案。');
      await expectNoIncompleteLedger(page);
      await expectNoHorizontalOverflow(page, `${item.width}px ${item.theme} 失败态`);
      await expectNoWrappedNums(page, 'main', `${item.width}px ${item.theme} 失败态数字`);
      await expectUnobscured44Targets(page.locator('[data-relic-retry]:visible'), `${item.width}px ${item.theme} 两条重试入口命中区`);
      if (item.axe) await expectProductionRelicAxe(page, item.width, `${item.width}px ${item.theme} 失败态 Axe`);

      if (item.keyboard) {
        const toggle = page.locator('#production-supply-toggle');
        const panelRetry = page.locator('[data-relic-retry="panel"]').first();
        await toggle.click();
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
        await expect(page.locator('#production-supply-body')).toHaveCount(0);
        await expect(page.getByTestId('supply-relic-status')).toBeVisible();
        await expect(panelRetry).toBeVisible();
        await page.keyboard.press('Tab');
        await expect(panelRetry, '360px 折叠后一次 Tab 应到面板重试').toBeFocused();
        await page.keyboard.press('Enter');
        await expect(page.getByTestId('production-total')).toHaveText('合计 21 人', { timeout: 15_000 });
        await expect(toggle, '360px 收起状态从面板重试成功后回折叠按钮').toBeFocused();
        await expectNoHorizontalOverflow(page, '360px 成功收起态');
      }
      expect(runtimeErrors, `${item.width}px 受控失败态不应出现页面运行时异常`).toEqual([]);
    } finally {
      await context.close();
    }
  }
});

test('#2171 返工：两条重试入口在重试中呈中性禁用视觉，再败恢复失败态并成功回焦', async ({ browser }) => {
  const paths = [
    { width: 1280, theme: 'light' as const, entry: 'panel' as const },
    { width: 390, theme: 'dark' as const, entry: 'summary' as const },
  ];
  for (const item of paths) {
    const context = await browser.newContext({ viewport: { width: item.width, height: 900 } });
    try {
      const page = await context.newPage();
      const runtimeErrors: string[] = [];
      page.on('pageerror', (error) => runtimeErrors.push(error.message));
      const outcomes = await routeRelicOutcomes(page, ['fail', 'fail', 'success'], [2]);
      await openHashInPage(page, enabledSample, {
        ready: '[data-testid="supply-relic-pending"]',
        viewport: { width: item.width, height: 900 },
        theme: item.theme,
      });
      const card = page.getByTestId('supply-relic-pending');
      const panelRetry = page.locator('[data-relic-retry="panel"]').first();
      const summaryRetry = page.locator('[data-relic-retry="summary"]').first();
      await expect(card).toHaveAttribute('data-state', 'error', { timeout: 15_000 });
      await expectRelicVisualState(page, 'error');
      await expect(panelRetry).toHaveText('重新加载圣物数据');
      await expect(summaryRetry).toHaveText('重新加载圣物数据');
      if (item.entry === 'panel' && (await page.locator('#production-supply-toggle').getAttribute('aria-expanded')) === 'false') {
        await page.locator('#production-supply-toggle').click();
      }
      await page.evaluate(() => {
        (window as unknown as { __retryNodes: { panel: Element | null; summary: Element | null } }).__retryNodes = {
          panel: document.querySelector('[data-relic-retry="panel"]'),
          summary: document.querySelector('[data-relic-retry="summary"]'),
        };
      });
      if (item.entry === 'panel') await panelRetry.click();
      else {
        await summaryRetry.focus();
        await page.keyboard.press('Enter');
      }

      await expect(card).toHaveAttribute('data-state', 'retrying');
      await expectRelicVisualState(page, 'retrying');
      await expect(panelRetry).toHaveText('正在重新加载…');
      await expect(summaryRetry).toHaveText('正在重新加载…');
      for (const button of [panelRetry, summaryRetry]) {
        await expect(button).toHaveAttribute('aria-disabled', 'true');
        await expectMutedRetryVisual(button);
      }
      const nodeState = await page.evaluate(() => {
        const nodes = (window as unknown as { __retryNodes: { panel: Element | null; summary: Element | null } }).__retryNodes;
        return {
          panelSame: document.querySelector('[data-relic-retry="panel"]') === nodes.panel,
          summarySame: document.querySelector('[data-relic-retry="summary"]') === nodes.summary,
          panelFocused: document.activeElement === nodes.panel,
          summaryFocused: document.activeElement === nodes.summary,
        };
      });
      expect(nodeState.panelSame, '面板重试必须保留原按钮节点').toBe(true);
      expect(nodeState.summarySame, '摘要重试必须保留原按钮节点').toBe(true);
      expect(item.entry === 'panel' ? nodeState.panelFocused : nodeState.summaryFocused, '重试中原入口必须保留焦点').toBe(true);
      await page.keyboard.press('Enter');
      await page.keyboard.press(' ');
      expect(outcomes.count(), '重试中 Enter/Space 不得触发并发请求').toBe(2);

      outcomes.release(2);
      await expect(card).toHaveAttribute('data-state', 'error', { timeout: 15_000 });
      await expectRelicVisualState(page, 'error');
      await expect(panelRetry).toHaveText('重新加载圣物数据');
      await expect(summaryRetry).toHaveText('重新加载圣物数据');
      expect(await panelRetry.getAttribute('aria-disabled')).toBeNull();
      expect(await summaryRetry.getAttribute('aria-disabled')).toBeNull();
      const focusAfterFailure = await page.evaluate(() => {
        const nodes = (window as unknown as { __retryNodes: { panel: Element | null; summary: Element | null } }).__retryNodes;
        return { panel: document.activeElement === nodes.panel, summary: document.activeElement === nodes.summary };
      });
      expect(item.entry === 'panel' ? focusAfterFailure.panel : focusAfterFailure.summary, '再次失败后焦点必须留在原入口').toBe(true);

      if (item.entry === 'panel') await panelRetry.click();
      else await page.keyboard.press('Enter');
      await expect(page.getByTestId('production-total')).toHaveText('合计 21 人', { timeout: 15_000 });
      if (item.entry === 'panel') await expect(page.getByRole('textbox', { name: '圣物数量', exact: true })).toBeFocused();
      else await expect(page.locator('#production-summary-title')).toBeFocused();
      expect(outcomes.count()).toBe(3);
      const retryKeys = outcomes.requests.slice(1).map((url) => new URL(url).searchParams.get('relic-retry'));
      expect(retryKeys.every(Boolean), '两次重试都应真实请求 cache-busted 同源分包').toBe(true);
      expect(new Set(retryKeys).size, '两次重试的 cache-buster 不得相同').toBe(2);
      for (const url of outcomes.requests.slice(1))
        expect([...new URL(url).searchParams.keys()], '重试 URL 只允许 relic-retry 查询参数').toEqual(['relic-retry']);
      expect(runtimeErrors, `${item.width}px ${item.theme} 不应出现页面运行时异常`).toEqual([]);
    } finally {
      await context.close();
    }
  }
});

test('#2171 返工：非法圣物数量徽标待修正且不泄露费率，纠正后恢复', async ({ page, openHash }) => {
  await openHash(enabledSample, { ready: '[data-testid="production-total"]', viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('production-total')).toHaveText('合计 21 人');
  const relicSection = page
    .locator('section.supply-section')
    .filter({ has: page.locator('#supply-relic-title') })
    .first();
  const badge = relicSection.locator('.supply-badge').first();
  const input = page.getByRole('textbox', { name: '圣物数量', exact: true });
  await expect(badge).toHaveText('每件 +30 金 +20 食/分');
  for (const value of ['21', '-1', '']) {
    await input.fill(value);
    await expect(input).toHaveValue(value);
    await expect(page.locator('#production-supply-relics-error')).toHaveText('圣物数量须为 0–20 的整数。');
    await expect(badge).toHaveText('待修正');
    await expect(badge).toHaveClass(/\bis-warn\b/);
    await expect(relicSection).not.toContainText('每件 +30 金 +20 食/分');
    await expect(relicSection).not.toContainText('共抵扣');
    await expect(page.getByTestId('supply-relic-pending')).toHaveCount(0);
    await expect(page.getByTestId('production-total')).toHaveCount(0);
    await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeDisabled();
  }
  await input.fill('4');
  await expect(page.getByTestId('production-total')).toHaveText('合计 21 人');
  await expect(badge).toHaveText('每件 +30 金 +20 食/分');
  await expect(relicSection).toContainText('已自动套用勃艮第团队加成');
});
