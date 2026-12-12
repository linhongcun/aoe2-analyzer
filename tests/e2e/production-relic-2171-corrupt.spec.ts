import { expect, openHash as openHashInPage, test, type Page } from './fixtures';

const relicChunk = /\/assets\/relicIncome-[^/]+\.js/;
const enabledSample = '/production?civ=Burgundians&age=3&walk=3&farm=1&techs=&rows=38%3A101%3A2%2C83%3A109%3A1&sup=1&relics=4';

type RelicCorruption = 'invalid-missing-url' | 'syntax' | 'truncated';

async function routeRelicCorruption(page: Page, corruption: RelicCorruption) {
  let index = 0;
  const urls: string[] = [];
  let releaseSecond!: () => void;
  const secondGate = new Promise<void>((resolve) => (releaseSecond = resolve));
  await page.route(relicChunk, async (route) => {
    index += 1;
    urls.push(route.request().url());
    if (index >= 3) {
      await route.continue();
      return;
    }
    if (index === 2) await secondGate;
    const response = await route.fetch();
    const original = await response.text();
    const body =
      corruption === 'invalid-missing-url'
        ? 'const invalidRelic2171={};export{invalidRelic2171 as RELIC_INCOME_RAW};'
        : corruption === 'syntax'
          ? 'const brokenRelic2171 = ; export { brokenRelic2171 as RELIC_INCOME_RAW };'
          : original.slice(0, Math.floor(original.length / 2));
    await route.fulfill({ response, status: 200, body, contentType: 'text/javascript' });
  });
  return { count: () => urls.length, urls, releaseSecond: () => releaseSecond() };
}

async function expectNoIncompleteLedger(page: Page) {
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

test('#2171 损坏分包不导出模块地址、语法错误或截半时，两入口重试仍真实重新取数并恢复', async ({ browser }) => {
  const cases: [RelicCorruption, string][] = [
    ['invalid-missing-url', '有效 JS 但坏数据且不导出模块地址'],
    ['syntax', '语法错误分包'],
    ['truncated', '真实分包截半'],
  ];
  for (const [corruption, label] of cases) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    try {
      const page = await context.newPage();
      const routed = await routeRelicCorruption(page, corruption);
      await openHashInPage(page, enabledSample, { ready: '[data-testid="supply-relic-pending"]', viewport: { width: 1280, height: 900 } });
      const pending = page.getByTestId('supply-relic-pending');
      await expect(pending, `${label} 首败`).toHaveAttribute('data-state', 'error', { timeout: 15_000 });
      await expectNoIncompleteLedger(page);

      await page.locator('[data-relic-retry="panel"]').first().click();
      await expect.poll(() => routed.count(), { message: `${label} 面板重试必须发出第二次真实请求` }).toBe(2);
      await expect(pending, `${label} 面板重试中`).toHaveAttribute('data-state', 'retrying');
      routed.releaseSecond();
      await expect(pending, `${label} 第二次仍损坏时必须真实再败`).toHaveAttribute('data-state', 'error', { timeout: 15_000 });
      await expect(page.getByTestId('production-total'), `${label} 第二次仍损坏时不得出账`).toHaveCount(0);

      await page.locator('[data-relic-retry="summary"]').first().click();
      await expect(page.getByTestId('production-total'), `${label} 摘要再次重试后必须恢复`).toHaveText('合计 21 人', { timeout: 15_000 });
      expect(routed.count(), `${label} 首败、再败、恢复必须对应三次真实请求`).toBe(3);
      expect(routed.urls[1], `${label} 面板重试必须绕开失败模块缓存`).toContain('relic-retry=');
      expect(routed.urls[2], `${label} 摘要重试必须绕开失败模块缓存`).toContain('relic-retry=');
      expect(routed.urls[2], `${label} 两次重试不得复用同一 cache-buster`).not.toBe(routed.urls[1]);
      for (const url of routed.urls.slice(1))
        expect([...new URL(url).searchParams.keys()], `${label} 重试 URL 只允许 relic-retry 查询参数`).toEqual(['relic-retry']);
    } finally {
      await context.close();
    }
  }
});
