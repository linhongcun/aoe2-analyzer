import type { MarketConfig, MarketPlan } from '../../src/domain/market';
import { expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, expectUnobscured44Targets, expect, pickCiv, test, type Page } from './fixtures';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

const defaultMarketPlan = (): MarketPlan => ({
  civ: 'Britons',
  guilds: false,
  unique: false,
  stock: { Food: '0', Wood: '0', Gold: '0', Stone: '200' },
  base: { Food: '115', Wood: '100', Stone: '130' },
  orders: [
    { resource: 'Stone', direction: 'sell', lots: '2' },
    { resource: 'Food', direction: 'buy', lots: '1' },
  ],
});
const defaultMarketConfig = (): MarketConfig => ({ plans: [defaultMarketPlan(), defaultMarketPlan()] });
const encodeMarket = (config: MarketConfig) => new URLSearchParams({ v: '1', state: JSON.stringify(config) }).toString();

const relicChunk = /\/(?:assets\/relicIncome-[^/]+\.js|src\/data\/relicIncome\.ts)/;

type PlanPatch = Partial<MarketPlan> & { stock?: Partial<MarketPlan['stock']>; base?: Partial<MarketPlan['base']> };
function patchPlan(plan: MarketPlan, patch: PlanPatch): MarketPlan {
  return { ...plan, ...patch, stock: { ...plan.stock, ...patch.stock }, base: { ...plan.base, ...patch.base } };
}
function marketHash(editA: PlanPatch = {}, editB: PlanPatch = {}): string {
  const config: MarketConfig = defaultMarketConfig();
  config.plans[0] = patchPlan(config.plans[0], editA);
  config.plans[1] = patchPlan(config.plans[1], editB);
  return '/market?' + encodeMarket(config);
}
function relicUrl(civ: string, count: string, minutes = '10', target = '0', atheism = 'none', gtr = '0'): string {
  return `/relic-income?v=1&civ=${civ}&count=${count}&minutes=${minutes}&target=${target}&gtr=${gtr}&atheism=${atheism}`;
}
async function expectRelicErrorAlert(page: Page, detail: string) {
  await expect(page.getByRole('alert')).toHaveCount(1);
  await expect(page.getByRole('alert')).toContainText('输入有误，已暂停计算');
  await expect(page.getByRole('alert')).toContainText(detail);
  await expect(page.locator('#relic-result-title')).toHaveText('分资源收入');
  await expect(page.getByTestId('relic-result').getByText('输入有误，已暂停计算')).toHaveCount(1);
}
async function summaryBox(page: Page) {
  const bar = await page.locator('.tool-head-actions').boundingBox();
  const critical = await page.locator('[data-market-critical="1"], [data-relic-critical]').first().boundingBox();
  expect(critical).not.toBeNull();
  expect(bar).not.toBeNull();
  expect(critical!.y + critical!.height).toBeLessThanOrEqual(bar!.y);
}

test('#2249 圣物快捷与手填同值、非法输入逐字段暂停、零值与 7.5 分钟时间对照', async ({ page, openHash }) => {
  await openHash('/relic-income', { ready: '[data-testid="relic-rate-Gold"]', viewport: { width: 390, height: 844 } });
  await expect(page.getByRole('button', { name: '1 件', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: '2 件', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('textbox', { name: '已生效圣物数量', exact: true }).fill('2');
  await expect(page.getByRole('button', { name: '2 件', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('relic-rate-Gold')).toHaveText('60 金／游戏分钟');
  for (const bad of ['0', '6', '1.5', '1000001']) {
    await page.getByRole('textbox', { name: '已生效圣物数量', exact: true }).fill(bad);
    await expect(page.getByRole('button', { name: '1 件', exact: true })).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByRole('button', { name: '5 件', exact: true })).toHaveAttribute('aria-pressed', 'false');
  }
  await expectRelicErrorAlert(page, '请检查生效件数。');
  await expect(page.getByText('圣物数量须为 0–1000000 的整数。')).toBeVisible();
  await expect(page.locator('#relic-count')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#relic-minutes')).not.toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeDisabled();
  await page.getByRole('textbox', { name: '已生效圣物数量', exact: true }).fill('');
  await expect(page.getByRole('textbox', { name: '已生效圣物数量', exact: true })).toHaveValue('');
  await expectRelicErrorAlert(page, '请检查生效件数。');
  await page.getByRole('button', { name: '修正输入', exact: true }).click();
  await expect(page.locator('#relic-count')).toBeFocused();
  await page.getByRole('textbox', { name: '已生效圣物数量', exact: true }).fill('0');
  await expect(page.getByText('没有生效的圣物，本期无贡献。')).toBeVisible();
  await page.getByRole('textbox', { name: '目标黄金／游戏分钟', exact: true }).fill('100');
  await expect(page.getByTestId('relic-gap')).toHaveText('100 金');
  await page.getByRole('textbox', { name: '持续游戏分钟', exact: true }).fill('0');
  await expect(page.getByTestId('relic-total-Gold')).toHaveText('0 金');
  await expect(page.getByTestId('relic-rate-Gold')).toHaveText('0 金／游戏分钟');

  await openHash(relicUrl('Burgundians', '2', '7.5', '100'), { ready: '[data-testid="relic-rate-Gold"]' });
  await expect(page.getByTestId('relic-rate-Gold')).toHaveText('60 金／游戏分钟');
  await expect(page.getByTestId('relic-rate-Food')).toHaveText('40 食物／游戏分钟');
  await expect(page.getByTestId('relic-covered')).toHaveText('60 金');
  await expect(page.getByTestId('relic-gap')).toHaveText('40 金');
  const rows = page.locator('.relic-timeline-row:not(.is-head)');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('5');
  await expect(rows.nth(0)).toContainText('300');
  await expect(rows.nth(0)).toContainText('200');
  await expect(rows.nth(1)).toContainText('7.5 终点');
  await expect(rows.nth(1)).toContainText('450');
  await expect(rows.nth(1)).toContainText('300');
});

test('#2249 圣物文明特例、无神论暂停复开、干道冲突、旧链与坏链恢复', async ({ page, context, openHash }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openHash(relicUrl('Burgundians', '2', '10', '100'), { ready: '[data-testid="relic-rate-Gold"]', viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('relic-total-Gold')).toHaveText('600 金');
  await expect(page.getByTestId('relic-total-Food')).toHaveText('400 食物');
  await page.getByRole('combobox', { name: '无神论状态', exact: true }).selectOption('one');
  await expect(page.getByTestId('relic-rate-Gold')).toHaveText('30 金／游戏分钟');
  await expect(page.getByTestId('relic-rate-Food')).toHaveText('20 食物／游戏分钟');
  await expect(page.getByTestId('relic-gap')).toHaveText('70 金');
  await page.getByRole('combobox', { name: '无神论状态', exact: true }).selectOption('unknown');
  await expect(page.locator('#relic-result-title')).toHaveText('黄金与食物已暂停');
  await expect(page.getByTestId('relic-rate-Gold')).toHaveCount(0);
  await expect(page.getByText('黄金、食物、来源贡献、目标覆盖、缺口和时间对照均已暂停。')).toBeVisible();
  await expect(page.getByText('木材、石料收入均为 0。食物不抵黄金，黄金达标不代表整条产线可以持续。')).toBeVisible();
  await page.getByRole('button', { name: '复制方案链接', exact: true }).click();
  const pausedUrl = await page.evaluate(() => navigator.clipboard.readText());
  await page.goto(pausedUrl);
  await expect(page.locator('#relic-result-title')).toHaveText('黄金与食物已暂停');
  await page.getByRole('button', { name: '确认无神论状态', exact: true }).click();
  await expect(page.locator('#relic-atheism')).toBeFocused();
  await page.getByRole('combobox', { name: '无神论状态', exact: true }).selectOption('none');
  await expect(page.getByTestId('relic-rate-Gold')).toHaveText('60 金／游戏分钟');

  for (const [civ, count, gtr, gold] of [
    ['Aztecs', '1', '0', '39.9 金／游戏分钟'],
    ['Hindustanis', '1', '1', '33 金／游戏分钟'],
    ['Lithuanians', '5', '0', '150 金／游戏分钟'],
  ] as const) {
    await openHash(relicUrl(civ, count, '10', '0', 'none', gtr), { ready: '[data-testid="relic-rate-Gold"]' });
    await expect(page.getByTestId('relic-rate-Gold')).toHaveText(gold);
  }
  await expect(page.getByTestId('relic-lithuanian')).toContainText('不适用于翼骑兵');
  await expect(page.getByTestId('relic-lithuanian-bonus')).toContainText('+4');
  await openHash(relicUrl('Armenians', '2'), { ready: '[data-testid="relic-rate-Gold"]' });
  await expect(page.getByTestId('relic-warnings')).toContainText('不会再加一件');

  await openHash(relicUrl('Hindustanis', '1', '10', '0', 'none', '1'), { ready: '[data-testid="relic-rate-Gold"]' });
  await pickCiv(page, '#relic-civ', 'Franks');
  await expect(page.locator('#relic-error-grand-trunk-road')).toHaveText('当前文明无法研究大干道。');
  await expect(page.getByRole('alert')).toContainText('请取消大干道或改选印度斯坦。');
  await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeDisabled();
  const trunkCheck = page.getByRole('checkbox', { name: '本方已研究大干道（仅印度斯坦）', exact: true });
  await expect(trunkCheck).toBeChecked();
  await trunkCheck.click();
  await expect(trunkCheck).toHaveCount(0);
  await expect(page.locator('#relic-civ')).toBeFocused();
  await expect(page).toHaveURL(/civ=Franks.*gtr=0/);
  await expect(page.getByTestId('relic-rate-Gold')).toHaveText('30 金／游戏分钟');
  await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeEnabled();

  await openHash(relicUrl('Burgundians', '0', '0', '100', 'multiple'), { ready: '#relic-result-title' });
  await expect(page.locator('#relic-result-title')).toHaveText('黄金与食物已暂停');
  await expect(page.locator('#relic-atheism')).toContainText('旧链接含多个来源（已暂停）');
  await openHash(relicUrl('Burgundians', '2', '10', '100') + '&a1=Huns&a2=Huns&a3=Huns', { ready: '[data-testid="relic-rate-Gold"]' });
  await expect(page).toHaveURL(/^(?!.*a1=).*$/);
  await expect(page.getByTestId('relic-rate-Gold')).toHaveText('60 金／游戏分钟');
  await openHash('/relic-income?v=2&civ=Franks', { ready: '#relic-bad-link-title' });
  await expect(page.getByRole('alert')).toContainText('方案链接损坏，已暂停编辑和计算');
  await expect(page.getByLabel('原方案链接', { exact: true })).toHaveValue(/v=2/);
  await page.getByRole('button', { name: '重置圣物方案', exact: true }).click();
  await expect(page.getByTestId('relic-rate-Gold')).toHaveText('30 金／游戏分钟');
  await expect(page.locator('#relic-civ')).toBeFocused();
});

test('#2249 圣物数据失败原地重试重新请求、校验数据且期间改值不抢焦点', async ({ page, openHash }) => {
  let index = 0;
  const urls: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route(relicChunk, async (route) => {
    const request = ++index;
    urls.push(route.request().url());
    if (request === 1) {
      return route.fulfill({
        contentType: 'text/javascript',
        body: 'const invalidRelic2249={};export{invalidRelic2249 as RELIC_INCOME_RAW};export const RELIC_INCOME_MODULE_URL=import.meta.url;',
      });
    }
    await gate;
    return route.continue();
  });
  await openHash(relicUrl('Burgundians', '1'), { ready: '.relic-load-state', viewport: { width: 1280, height: 900 } });
  await expect(page.getByText('固定圣物数据加载失败，已暂停计算。')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '重试加载数据', exact: true }).click();
  await expect(page.getByText('正在重试加载数据…')).toBeVisible();
  await page.getByRole('textbox', { name: '已生效圣物数量', exact: true }).fill('2');
  await expect(page.getByRole('textbox', { name: '已生效圣物数量', exact: true })).toBeFocused();
  release();
  await expect(page.getByTestId('relic-rate-Gold')).toHaveText('60 金／游戏分钟', { timeout: 15_000 });
  await expect(page.getByRole('textbox', { name: '已生效圣物数量', exact: true })).toBeFocused();
  expect(index).toBe(2);
  expect(new URL(urls[1]!).origin).toBe(new URL(page.url()).origin);
  expect(urls[1]).toContain('relic-retry=');
  expect([...new URL(urls[1]!).searchParams.keys()]).toEqual(['relic-retry']);
});

test('#2249 圣物剪贴板拒绝给手选框，改值清理且过期异步回执不覆盖', async ({ page, openHash }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { copyMode: string; settle?: () => void };
    w.copyMode = 'hold';
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: () =>
          new Promise<void>((resolve, reject) => {
            if (w.copyMode === 'reject') reject(new Error('denied'));
            else w.settle = resolve;
          }),
      },
    });
  });
  await openHash('/relic-income', { ready: '[data-testid="relic-rate-Gold"]' });
  await page.getByRole('button', { name: '复制方案链接', exact: true }).click();
  await page.getByRole('textbox', { name: '已生效圣物数量', exact: true }).fill('2');
  await expect(page.getByRole('textbox', { name: '已生效圣物数量', exact: true })).toHaveValue('2');
  await expect(page).toHaveURL(/count=2/);
  await page.waitForTimeout(100);
  await page.evaluate(() => (window as unknown as { settle?: () => void }).settle?.());
  await expect(page.getByText('方案链接已复制，包含文明、圣物数、时长与研究状态。')).toHaveCount(0);
  await page.evaluate(() => {
    (window as unknown as { copyMode: string }).copyMode = 'reject';
  });
  await page.getByRole('button', { name: '复制方案链接', exact: true }).click();
  const manual = page.getByLabel('完整方案链接', { exact: true });
  await expect(manual).toBeVisible();
  await expect(manual).toBeFocused();
  expect(await manual.evaluate((el: HTMLTextAreaElement) => el.selectionEnd - el.selectionStart)).toBeGreaterThan(20);
  await expect(page.getByText('自动复制失败，请手动复制完整方案链接。')).toBeVisible();
  await page.getByRole('textbox', { name: '持续游戏分钟', exact: true }).fill('5');
  await expect(manual).toHaveCount(0);
  await expect(page.getByText('自动复制失败，请手动复制完整方案链接。')).toHaveCount(0);

  await openHash('/market', { ready: '[data-testid="market-summary-0"]' });
  await page.getByRole('button', { name: '复制两份方案链接', exact: true }).click();
  const marketManual = page.getByLabel('手动复制方案链接', { exact: true });
  await expect(marketManual).toBeVisible();
  await expect(marketManual).toBeFocused();
  await expect(page.getByText('自动复制失败，请手动复制下方链接。')).toBeVisible();
  await page.getByRole('button', { name: '重置两案', exact: true }).click();
  await expect(marketManual).toHaveCount(0);
  await expect(page.getByText('自动复制失败，请手动复制下方链接。')).toHaveCount(0);
  await expect(page.locator('#market-undo')).toHaveCount(0);
  await expect(page.locator('#market-civ-a')).toBeFocused();
});

test('#2249 市场验收表四行：零成交、两类部分成交与全部成交首停报价', async ({ page, openHash }) => {
  await openHash(
    marketHash({
      stock: { Stone: '100' },
      orders: [
        { resource: 'Food', direction: 'buy', lots: '1' },
        { resource: 'Stone', direction: 'sell', lots: '2' },
      ],
    }),
    { ready: '[data-testid="market-summary-0"]' },
  );
  await expect(page.getByTestId('market-status-pill-0')).toHaveText('零成交');
  await expect(page.getByTestId('market-progress-0')).toHaveText('已成交 0 / 3 组');
  await expect(page.getByTestId('market-summary-0')).toContainText('第 1 单第 1 组 · 买入食物');
  await expect(page.getByTestId('market-summary-0')).toContainText('黄金需 150，现有 0，缺 150。');
  await expect(page.getByTestId('market-summary-0')).toContainText('本组报价 150 金 · 黄金不足');

  await openHash(marketHash({ stock: { Stone: '100' } }), { ready: '[data-testid="market-summary-0"]' });
  await expect(page.getByTestId('market-status-pill-0')).toHaveText('部分成交');
  await expect(page.getByTestId('market-progress-0')).toHaveText('已成交 1 / 3 组');
  await expect(page.getByTestId('market-summary-0')).toContainText('第 1 单第 2 组 · 卖出石料');
  await expect(page.getByTestId('market-summary-0')).toContainText('石料需 100，现有 0，缺 100。');
  await expect(page.getByTestId('market-summary-0')).toContainText('本组报价 90 金 · 库存不足');

  await openHash(
    marketHash({
      stock: { Stone: '100' },
      orders: [
        { resource: 'Stone', direction: 'sell', lots: '1' },
        { resource: 'Food', direction: 'buy', lots: '1' },
      ],
    }),
    { ready: '[data-testid="market-summary-0"]' },
  );
  await expect(page.getByTestId('market-summary-0')).toContainText('第 2 单第 1 组 · 买入食物');
  await expect(page.getByTestId('market-summary-0')).toContainText('黄金需 150，现有 91，缺 59。');

  await openHash('/market', { ready: '[data-testid="market-summary-0"]' });
  await expect(page.getByTestId('market-status-pill-0')).toHaveText('全部成交');
  await expect(page.getByTestId('market-progress-0')).toHaveText('已成交 3 / 3 组');
  const summary = page.getByTestId('market-summary-0');
  await expect(summary).toContainText('累计获金 181');
  await expect(summary).toContainText('累计花金 150');
  await expect(summary).toContainText('黄金净变动 +31');
  await expect(summary).toContainText('食物净变动 +100');
  await expect(summary).toContainText('石料净变动 -200');
  await expect(summary).toContainText('下一组报价 152 金 · 黄金不足');
});

test('#2249 市场 149/150 临界、大干道 +105、卖木报价与 25+1 分页', async ({ page, openHash }) => {
  for (const [gold, status] of [
    ['149', '零成交'],
    ['150', '全部成交'],
  ] as const) {
    await openHash(marketHash({ stock: { Gold: gold, Stone: '0' }, orders: [{ resource: 'Food', direction: 'buy', lots: '1' }] }), {
      ready: '[data-testid="market-summary-0"]',
    });
    await expect(page.getByTestId('market-status-pill-0')).toHaveText(status);
    if (gold === '149') await expect(page.getByTestId('market-summary-0')).toContainText('黄金需 150，现有 149，缺 1。');
  }
  await openHash(marketHash({ civ: 'Hindustanis', unique: true }), { ready: '[data-testid="market-summary-0"]' });
  await expect(page.getByTestId('market-summary-0')).toContainText('有效费率 10% · 大干道');
  await expect(page.getByTestId('market-summary-0')).toContainText('黄金净变动 +105');

  await openHash(marketHash({ stock: { Wood: '500', Stone: '0' }, orders: [{ resource: 'Wood', direction: 'sell', lots: '5' }] }), {
    ready: '[data-testid="market-summary-0"]',
  });
  await expect(page.getByTestId('market-summary-0')).toContainText('累计获金 336');
  await expect(page.getByTestId('market-summary-0')).toContainText('下一组报价 63 金 · 库存不足');

  await openHash(marketHash({ stock: { Wood: '2600', Stone: '0' }, orders: [{ resource: 'Wood', direction: 'sell', lots: '27' }] }), {
    ready: '[data-testid="market-summary-0"]',
  });
  await expect(page.getByTestId('market-progress-0')).toHaveText('已成交 26 / 27 组');
  await expect(page.getByTestId('market-failure')).toContainText('第 1 单第 27 组未成交，缺 100 木材。本组及后续未入账。');
  await expect(page.getByTestId('market-trade')).toHaveCount(25);
  await expect(page.locator('.market-stock')).toContainText('1,365');
  await expect(page.getByTestId('market-summary-0')).toContainText('本组报价 34 金 · 库存不足');
  await page.getByRole('button', { name: '下一页', exact: true }).click();
  await expect(page.getByTestId('market-trade')).toHaveCount(1);
  await expect(page.locator('#market-result-title')).toBeFocused();
});

test('#2249 市场 20 单/10,000 组边界、越界首错、调序删行焦点与播报', async ({ page, openHash }) => {
  const full = marketHash({ stock: { Wood: '1000000', Stone: '0' }, orders: [{ resource: 'Wood', direction: 'sell', lots: '10000' }] });
  await openHash(full, { ready: '[data-testid="market-summary-0"]' });
  await expect(page.getByTestId('market-status-pill-0')).toHaveText('全部成交');
  await expect(page.getByTestId('market-progress-0')).toHaveText('已成交 10,000 / 10,000 组');

  await openHash(
    marketHash({
      orders: [
        { resource: 'Food', direction: 'buy', lots: '6000' },
        { resource: 'Food', direction: 'buy', lots: '5000' },
      ],
    }),
    { ready: '[data-testid="market-errors-0"]' },
  );
  await expect(page.getByTestId('market-errors-0')).toContainText('合计超过 10,000 组，请减少组数。');
  await expect(page.getByTestId('market-status-pill-0')).toHaveText('待修正');
  await expect(page.getByTestId('market-status-pill-1')).toHaveText('全部成交');
  await expect(page.getByRole('button', { name: '复制两份方案链接', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '去首个错误', exact: true }).click();
  await expect(page.locator('#market-order-a-2-lots')).toBeFocused();

  const twenty = Array.from({ length: 20 }, () => ({ resource: 'Wood' as const, direction: 'sell' as const, lots: '1' }));
  await openHash(marketHash({ stock: { Wood: '2000', Stone: '0' }, orders: twenty }), { ready: '[data-testid="market-summary-0"]' });
  await expect(page.getByTestId('market-order')).toHaveCount(20);
  await expect(page.getByRole('button', { name: '添加交易', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '删除第 20 单', exact: true }).click();
  await expect(page.locator('#market-order-a-19-direction')).toBeFocused();
  await expect(page.locator('.market-sr-only')).toHaveText('已删除第 20 单。');
  await page.getByRole('button', { name: '下移第 1 单', exact: true }).click();
  await expect(page.locator('#market-order-a-2-down')).toBeFocused();
  await expect(page.locator('.market-sr-only')).toHaveText('已移至第 2 单。');
});

test('#2249 市场双向覆盖独立副本、单案错误另一案照算、库存七位两列与坏链重置', async ({ page, openHash }) => {
  await openHash('/market', { ready: '[data-testid="market-summary-0"]', viewport: { width: 390, height: 844 } });
  await page.getByRole('button', { name: '下移第 1 单', exact: true }).click();
  await expect(page.locator('#market-order-a-2-lots')).toBeFocused();
  await page.getByRole('button', { name: '上移第 2 单', exact: true }).click();
  await expect(page.locator('#market-order-a-1-lots')).toBeFocused();
  await expect(page.getByRole('button', { name: '用 A 覆盖 B', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: '用 B 覆盖 A', exact: true })).toBeDisabled();
  await expect(page.locator('#market-copy-hint')).toHaveText('两案当前条件相同');
  await page.locator('#market-stock-a-wood').fill('1');
  await page.getByRole('button', { name: '用 A 覆盖 B', exact: true }).click();
  await expect(page.locator('#market-feedback-text')).toContainText('A 已保留，B 已被覆盖。');
  await expect(page.locator('#market-feedback-text')).toContainText('正在编辑 A。修改后将无法撤销。');
  await expect(page.locator('#market-undo')).toBeFocused();
  await expect(page.locator('.market-sr-only')).toHaveText('');
  await page.getByRole('button', { name: '编辑方案 B', exact: true }).click();
  await page.locator('#market-order-b-1-lots').fill('1');
  await expect(page.getByTestId('market-progress-0')).toHaveText('已成交 3 / 3 组');
  await expect(page.getByTestId('market-progress-1')).toHaveText('已成交 1 / 2 组');
  await page.locator('#market-order-b-1-lots').fill('2');
  await page.locator('#market-stock-b-stone').fill('100');
  await expect(page.getByTestId('market-summary-0')).toContainText('石料净变动 -200');
  await expect(page.getByTestId('market-summary-1')).toContainText('石料净变动 -100');
  await page.locator('#market-stock-b-food').fill('999999');
  const before = await page.locator('#market-stock-b-food').boundingBox();
  await page.locator('#market-stock-b-food').fill('1000000');
  const after = await page.locator('#market-stock-b-food').boundingBox();
  expect(after!.width).toBeLessThan(before!.width);
  await expect(page.locator('#market-stock-b-food')).toBeFocused();

  await page.locator('#market-stock-b-gold').fill('');
  await expect(page.getByTestId('market-status-pill-0')).toHaveText('全部成交');
  await expect(page.getByTestId('market-status-pill-1')).toHaveText('待修正');
  await expect(page.getByText('B 案待修正，暂不能复制两份方案链接。')).toBeVisible();
  await expect(page.getByRole('button', { name: '用 B 覆盖 A', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '去首个错误', exact: true }).click();
  await expect(page.locator('#market-stock-b-gold')).toBeFocused();
  await page.locator('#market-stock-b-gold').fill('200');
  await page.getByRole('button', { name: '用 B 覆盖 A', exact: true }).click();
  await expect(page.locator('#market-feedback-text')).toContainText('B 已保留，A 已被覆盖。');
  await expect(page.locator('#market-feedback-text')).toContainText('正在编辑 B。修改后将无法撤销。');
  await expect(page.locator('#market-undo')).toBeFocused();
  await expect(page.locator('.market-sr-only')).toHaveText('');
  await expect(page.locator('.market-summary')).toHaveCount(1);
  await expect(page.locator('#market-summary-1')).toHaveText('A、B 相同');
  await expect(page.locator('#market-summary-0')).toHaveCount(0);
  await expect(page.getByTestId('market-summary-1')).toContainText('石料净变动 -100');

  await openHash(marketHash({ civ: 'Saracens', guilds: true }), { ready: '[data-testid="market-summary-0"]' });
  await page.getByRole('button', { name: '编辑方案 A', exact: true }).click();
  await expect(page.locator('#market-error-a-guilds')).toHaveText('该文明没有行会，请取消已研究状态。');
  await expect(page.getByRole('checkbox', { name: '已研究行会（该文明无此科技）', exact: true })).toBeEnabled();
  await page.getByRole('checkbox', { name: '已研究行会（该文明无此科技）', exact: true }).uncheck();
  await expect(page.getByTestId('market-status-pill-0')).toHaveText('全部成交');

  await openHash('/market?v=2&state=bad', { ready: '#market-bad-link-title' });
  await expect(page.getByRole('alert')).toContainText('方案链接无效或版本不支持');
  await expect(page.getByRole('alert')).toContainText('两案均已暂停编辑和计算。重置后将恢复两份默认方案。');
  await page.getByRole('button', { name: '恢复两份默认方案', exact: true }).click();
  await expect(page.locator('.market-summary')).toHaveCount(1);
  await expect(page.getByTestId('market-summary-0')).toBeVisible();
  await expect(page.locator('#market-civ-a')).toBeFocused();
  await expect(page.locator('#market-undo')).toHaveCount(0);
  await openHash(marketHash({ stock: { Gold: '10' } }, {}), { ready: '[data-testid="market-summary-0"]', viewport: { width: 768, height: 900 } });
  const [c0, c1] = [await page.locator('.market-summary').nth(0).boundingBox(), await page.locator('.market-summary').nth(1).boundingBox()];
  expect(c1!.y).toBeGreaterThanOrEqual(c0!.y + c0!.height);
  await expectNoHorizontalOverflow(page, '768 双案单列');
});

test('#2249 390 编辑 B 看结果直达当前案首停且不被底栏遮挡，两页窄屏目标不折行', async ({ page, openHash }) => {
  await openHash(
    marketHash(
      {},
      {
        orders: [
          { resource: 'Food', direction: 'buy', lots: '1' },
          { resource: 'Stone', direction: 'sell', lots: '2' },
        ],
      },
    ),
    { ready: '[data-testid="market-summary-0"]', viewport: { width: 390, height: 844 }, theme: 'dark' },
  );
  await page.getByRole('button', { name: '编辑方案 B', exact: true }).click();
  await expect(page.locator('.market-summary').first().locator('h3')).toHaveText('方案 B');
  await page.getByRole('button', { name: '看结果', exact: true }).click();
  await expect(page.locator('#market-summary-1')).toBeFocused();
  await expect(page.getByRole('button', { name: '看结果', exact: true })).toHaveCount(0);
  await summaryBox(page);
  await page.getByRole('button', { name: '回第 1 单', exact: true }).click();
  await expect(page.locator('#market-order-b-1-lots')).toBeFocused();
  await page.locator('summary').filter({ hasText: '手续费前基价' }).click();
  await page.locator('#market-base-b-food').fill('111');
  await page.getByRole('button', { name: '看 B 明细', exact: true }).click();
  await expect(page.locator('#market-result-title')).toBeFocused();
  await page.getByRole('button', { name: '返回编辑 B', exact: true }).click();
  await expect(page.locator('#market-base-b-food')).toBeFocused();
  await expect(page.locator('#market-base-b-food')).toBeVisible();
  await expectNoHorizontalOverflow(page, '390 市场深色');
  await expectNoWrappedNums(page, '[data-testid="market-page"]', '390 市场数字');
  await expectAxeClean(page, { include: 'main', tags: AXE_TAGS, label: '390 深色市场停点 Axe' });

  await openHash(relicUrl('Burgundians', '2', '10', '100', 'unknown'), { ready: '#relic-result-title', viewport: { width: 390, height: 844 }, theme: 'dark' });
  await page.getByRole('button', { name: '看结果', exact: true }).click();
  await expect(page.locator('#relic-result-title')).toBeFocused();
  await expect(page.getByRole('button', { name: '看结果', exact: true })).toHaveCount(0);
  await summaryBox(page);
  await expectNoHorizontalOverflow(page, '390 圣物暂停');
  await expectNoWrappedNums(page, '[data-testid="relic-income-page"]', '390 圣物数字');
  await expectAxeClean(page, { include: 'main', tags: AXE_TAGS, label: '390 深色圣物暂停 Axe' });
});

test('#2249 两页 360/390/1280 浅深主题 Axe 零违规、零 status 列表与触控热区', async ({ page, openHash }) => {
  for (const route of ['relic-income', 'market'] as const) {
    const ready = route === 'market' ? '.market-summary' : '[data-testid="relic-rate-Gold"]';
    for (const width of [360, 390, 1280]) {
      for (const theme of ['light', 'dark'] as const) {
        await openHash('/' + route, { ready, viewport: { width, height: width > 500 ? 900 : 844 }, theme });
        await expectAxeClean(page, { include: 'main', tags: AXE_TAGS, label: `${route} ${width} ${theme}` });
        await expect(page.locator('ul[role="status"], ol[role="status"]')).toHaveCount(0);
        await expectNoHorizontalOverflow(page, `${route} ${width} ${theme}`);
        if (route === 'market' && width < 500) {
          if (width === 390) expect((await page.locator('.market-compare').boundingBox())!.height).toBeLessThanOrEqual(1204 * 0.6);
          for (const active of [0, 1] as const) {
            await page.getByRole('button', { name: `编辑方案 ${active === 0 ? 'A' : 'B'}`, exact: true }).click();
            await page.evaluate(() => window.scrollTo(0, 0));
            await page.getByRole('button', { name: '看结果', exact: true }).click();
            await expect(page.locator(`#market-summary-${active}`)).toBeFocused();
            await expect(page.getByRole('button', { name: '看结果', exact: true })).toHaveCount(0);
            const bar = await page.locator('.tool-head-actions').boundingBox();
            const critical = await page.locator(`[data-market-critical="${active}"]`).boundingBox();
            expect(critical!.y + critical!.height).toBeLessThanOrEqual(bar!.y - 8);
          }
        }
      }
    }
    await openHash('/' + route, { ready, viewport: { width: 390, height: 844 } });
    for (const details of await page.locator('[data-testid$="-page"] details').all()) await details.evaluate((el: HTMLDetailsElement) => (el.open = true));
    await expectUnobscured44Targets(page.locator('[data-testid$="-page"] :is(button, input, select, textarea, summary, a):visible'), `${route} 390 控件命中区`);
  }
});

test('#2249/#2171/#2245 跨页勃艮第双马厩并产：圣物 4/2/4/关闭对应 21/26/21/30 人', async ({ page, openHash }) => {
  const sample = '/production?civ=Burgundians&age=3&walk=3&farm=1&techs=&rows=38%3A101%3A2%2C83%3A109%3A1';
  await openHash(sample, { ready: '[data-testid="production-total"]', viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('production-total')).toHaveText('合计 30 人');
  await page.locator('#production-supply-toggle').click();
  await page.getByRole('checkbox', { name: '启用多元供给与文明采集修正' }).check();
  await page.getByRole('textbox', { name: '圣物数量', exact: true }).fill('4');
  await expect(page.getByTestId('production-total')).toHaveText('合计 21 人', { timeout: 15_000 });
  await page.getByRole('textbox', { name: '圣物数量', exact: true }).fill('2');
  await expect(page.getByTestId('production-total')).toHaveText('合计 26 人', { timeout: 15_000 });
  await page.getByRole('textbox', { name: '圣物数量', exact: true }).fill('4');
  await expect(page.getByTestId('production-total')).toHaveText('合计 21 人', { timeout: 15_000 });
  await page.getByRole('checkbox', { name: '启用多元供给与文明采集修正' }).uncheck();
  await expect(page.getByTestId('production-total')).toHaveText('合计 30 人', { timeout: 15_000 });
});

test('圣物大干道显隐防误选、印度斯坦定量护栏、旧冲突链一键修复与双宽同步安全聚焦', async ({ page, context, openHash }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const trunk = page.getByRole('checkbox', { name: '本方已研究大干道（仅印度斯坦）', exact: true });
  const copyBtn = page.getByRole('button', { name: '复制方案链接', exact: true });
  const fixBtn = page.getByRole('button', { name: '修正输入', exact: true });
  const expectIds = async (pairs: readonly (readonly [string, string])[]) => {
    for (const [id, text] of pairs) await expect(page.getByTestId(id)).toHaveText(text);
  };
  const evalFix = (click: boolean) =>
    page.evaluate((doClick) => {
      if (doClick) [...document.querySelectorAll<HTMLButtonElement>('.relic-error button')].find((el) => el.textContent?.trim() === '修正输入')!.click();
      const top = (document.querySelector<HTMLElement>('header.topbar')?.getBoundingClientRect().bottom ?? 0) + 8;
      const bar = document.querySelector<HTMLElement>('.tool-head-actions'), br = bar?.getBoundingClientRect();
      const bottom = (bar && br && br.height > 0 && getComputedStyle(bar).position === 'fixed' ? br.top : window.innerHeight) - 8;
      return { id: document.activeElement?.id ?? '', y: window.scrollY, top, bottom, box: document.querySelector<HTMLElement>('[data-testid="relic-trunk-conflict"]')?.getBoundingClientRect() };
    }, click);
  await openHash('/relic-income', { ready: '[data-testid="relic-rate-Gold"]', viewport: { width: 1280, height: 900 } });
  await expect(trunk).toHaveCount(0);
  await expectIds([['relic-rate-Gold', '30 金／游戏分钟']]);
  await expect(copyBtn).toBeEnabled();
  for (const civ of ['Aztecs', 'Burgundians', 'Lithuanians', 'Armenians']) { await pickCiv(page, '#relic-civ', civ); await expect(trunk).toHaveCount(0); }
  await pickCiv(page, '#relic-civ', 'Hindustanis');
  await trunk.check();
  await expect(trunk).toBeFocused();
  await expectIds([['relic-rate-Gold', '33 金／游戏分钟'], ['relic-total-Gold', '330 金']]);
  await page.locator('.relic-details summary').first().click();
  await expect(page.getByTestId('relic-source-grandTrunkRoad-Gold')).toContainText('倍率 1.1');
  await trunk.uncheck();
  await expect(trunk).toBeVisible();
  await expectIds([['relic-rate-Gold', '30 金／游戏分钟']]);
  await trunk.check();
  await page.getByRole('combobox', { name: '无神论状态', exact: true }).selectOption('one');
  await expectIds([['relic-rate-Gold', '16.5 金／游戏分钟'], ['relic-total-Gold', '165 金']]);
  await copyBtn.click();
  const shared = await page.evaluate(() => navigator.clipboard.readText());
  expect(shared).toMatch(/civ=Hindustanis.*gtr=1/);
  await page.goto(shared);
  await expectIds([['relic-rate-Gold', '16.5 金／游戏分钟']]);
  const burgConflict = relicUrl('Burgundians', '3', '20', '60', 'one', '1');
  await openHash(burgConflict, { ready: '[data-testid="relic-trunk-conflict"]', viewport: { width: 1280, height: 900 } });
  await expect(page).toHaveURL(/civ=Burgundians.*gtr=1/);
  await expectRelicErrorAlert(page, '请取消大干道或改选印度斯坦。');
  expect(await trunk.evaluate((el) => [el.getAttribute('aria-invalid'), el.getAttribute('aria-describedby')])).toEqual(['true', 'relic-error-grand-trunk-road']);
  const beforeScroll = await page.evaluate(() => window.scrollY);
  expect(await evalFix(true)).toMatchObject({ id: 'relic-grand-trunk-road', y: beforeScroll });
  await page.getByRole('button', { name: '取消大干道', exact: true }).click();
  await expect(trunk).toHaveCount(0);
  await expect(page.locator('#relic-civ')).toBeFocused();
  await expect(page.locator('.cp-panel')).toHaveCount(0);
  await expect(page).toHaveURL(/civ=Burgundians&count=3&minutes=20&target=60&gtr=0&atheism=one/);
  await expectIds([['relic-rate-Gold', '45 金／游戏分钟'], ['relic-rate-Food', '30 食物／游戏分钟'], ['relic-covered', '45 金'], ['relic-gap', '15 金']]);
  await expect(copyBtn).toBeEnabled();
  for (const theme of ['light', 'dark'] as const) {
    await openHash(burgConflict, { ready: '[data-testid="relic-trunk-conflict"]', viewport: { width: 390, height: 844 }, theme });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByRole('button', { name: '看结果', exact: true }).click();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(200);
    expect((await evalFix(true)).id).toBe('relic-grand-trunk-road');
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const s = await evalFix(false);
    expect(s.id === 'relic-grand-trunk-road' && s.box!.top >= s.top - 1 && s.box!.bottom <= s.bottom + 1).toBe(true);
    await expectNoHorizontalOverflow(page, `390 ${theme} 冲突无横溢`);
    await expectNoWrappedNums(page, '[data-testid="relic-income-page"]', `390 ${theme} 冲突数字`);
    await expectAxeClean(page, { include: 'main', tags: AXE_TAGS, label: `390 ${theme} 冲突 Axe` });
    await expectUnobscured44Targets(page.locator('[data-testid="relic-income-page"] :is(button,input,select,a):visible'), `390 ${theme} 冲突热区`);
  }
  await trunk.focus();
  for (const label of ['取消大干道', '改选印度斯坦']) { await page.keyboard.press('Tab'); await expect(page.getByRole('button', { name: label, exact: true })).toBeFocused(); }
  await page.keyboard.press('Enter');
  await expect(trunk).toBeFocused();
  await expect(trunk).toBeChecked();
  expect(await trunk.evaluate((el) => [el.getAttribute('aria-invalid'), el.getAttribute('aria-describedby')])).toEqual([null, null]);
  await expect(page).toHaveURL(/civ=Hindustanis&count=3&minutes=20&target=60&gtr=1&atheism=one/);
  await expectIds([['relic-rate-Gold', '49.5 金／游戏分钟'], ['relic-total-Gold', '990 金'], ['relic-gap', '10.5 金']]);
  await openHash(relicUrl('Franks', '1', '10', '0', 'none', '1'), { ready: '[data-testid="relic-trunk-conflict"]', viewport: { width: 1280, height: 900 } });
  const countInput = page.getByRole('textbox', { name: '已生效圣物数量', exact: true });
  await countInput.fill('-1');
  await expectRelicErrorAlert(page, '请检查生效件数。');
  await fixBtn.click();
  await expect(page.locator('#relic-count')).toBeFocused();
  await countInput.fill('1');
  await expect(page.locator('#relic-count')).not.toHaveAttribute('aria-invalid', 'true');
  await expectRelicErrorAlert(page, '请取消大干道或改选印度斯坦。');
  await fixBtn.click();
  await expect(trunk).toBeFocused();
  await page.keyboard.press('Space');
  await expect(trunk).toHaveCount(0);
  await expect(page.locator('#relic-civ')).toBeFocused();
  await expect(page).toHaveURL(/civ=Franks&count=1&minutes=10&target=0&gtr=0&atheism=none/);
  await openHash('/relic-income?gtr=1', { ready: '#relic-bad-link-title' });
  await expect(page.getByRole('alert')).toContainText('方案链接损坏，已暂停编辑和计算');
  await expect(page.getByTestId('relic-trunk-conflict')).toHaveCount(0);
});
