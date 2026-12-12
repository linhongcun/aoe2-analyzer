import AxeBuilder from '@axe-core/playwright';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, expectUnobscured44Targets, openHash as openHashInPage, test } from './fixtures';

const enabledSample = '/production?civ=Burgundians&age=3&walk=3&farm=1&techs=&rows=38%3A101%3A2%2C83%3A109%3A1&sup=1&relics=4';
const relicChunk = /\/assets\/relicIncome-[^/]+\.js/;

async function routeRelicOutcomes(page: Parameters<typeof openHashInPage>[0], outcomes: readonly ('fail' | 'success')[]) {
  let index = 0;
  await page.route(relicChunk, async (route) => {
    const outcome = outcomes[Math.min(index, outcomes.length - 1)]!;
    index += 1;
    if (outcome === 'fail') await route.abort();
    else await route.continue();
  });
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
