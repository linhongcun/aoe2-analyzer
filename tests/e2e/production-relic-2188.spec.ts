import { expect, hashParams, openHash as openHashInPage, test, watchPageErrors, type Page } from './fixtures';

const relicModule = /\/(?:assets\/relicIncome-[^/]+\.js|src\/data\/relicIncome\.ts)(?:\?|$)/;
const sample = '/production?civ=Burgundians&age=3&walk=3&farm=1&techs=&rows=38%3A101%3A2%2C83%3A109%3A1';
const enabledSample = `${sample}&sup=1&relics=4`;

function trackRelicRequests(page: Page) {
  const urls: string[] = [];
  page.on('request', (request) => {
    if (relicModule.test(request.url())) urls.push(request.url());
  });
  return urls;
}

async function holdRelicModule(page: Page) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route(relicModule, async (route) => {
    await gate;
    await route.continue();
  });
  return { release: () => release() };
}

async function expectBurgundiansLedger(page: Page, total: '21' | '26' | '30' | '69') {
  await expect(page.getByTestId('production-total')).toHaveText(`合计 ${total} 人`);
  if (total === '21') {
    await expect(page.getByTestId('supply-entities')).toContainText('21 名村民');
    await expect(page.getByTestId('supply-entities')).toContainText('4 件圣物');
    await expect(page.getByTestId('supply-saved')).toContainText('净省 9 人口');
    await expect(page.getByTestId('production-resource-Food')).toContainText('−80 / 分钟');
    await expect(page.getByTestId('production-resource-Food')).toContainText('10 人');
    await expect(page.getByTestId('production-resource-Gold')).toContainText('−120 / 分钟');
    await expect(page.getByTestId('production-resource-Gold')).toContainText('11 人');
  }
}

async function installTotalWatch(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __productionRelicTotals?: string[] };
    w.__productionRelicTotals = [];
    const read = () => {
      const text = document.querySelector('[data-testid="production-total"]')?.textContent?.replace(/\s+/g, ' ').trim();
      if (text && w.__productionRelicTotals![w.__productionRelicTotals!.length - 1] !== text) w.__productionRelicTotals!.push(text);
    };
    new MutationObserver(read).observe(document, { childList: true, subtree: true, characterData: true, attributes: true });
  });
}

async function watchedTotals(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as { __productionRelicTotals?: string[] }).__productionRelicTotals ?? []);
}

type Corruption = 'invalid-missing-url' | 'syntax' | 'truncated';

async function routeRelicCorruption(page: Page, corruption: Corruption) {
  let index = 0;
  const urls: string[] = [];
  let releaseSecond!: () => void;
  const secondGate = new Promise<void>((resolve) => (releaseSecond = resolve));
  await page.route(relicModule, async (route) => {
    index += 1;
    urls.push(route.request().url());
    if (index >= 3) {
      await route.continue();
      return;
    }
    if (index === 2) await secondGate;
    if (corruption === 'invalid-missing-url') {
      await route.fulfill({
        status: 200,
        contentType: 'text/javascript',
        body: 'const invalidRelic2188={};export{invalidRelic2188 as RELIC_INCOME_RAW};',
      });
      return;
    }
    if (corruption === 'syntax') {
      await route.fulfill({ status: 200, contentType: 'text/javascript', body: 'const brokenRelic2188 = ; export { brokenRelic2188 as RELIC_INCOME_RAW };' });
      return;
    }
    const response = await route.fetch();
    const original = await response.text();
    const executable = original.split('//# sourceMappingURL=')[0] ?? original;
    await route.fulfill({ response, status: 200, contentType: 'text/javascript', body: executable.slice(0, Math.floor(executable.length / 2)) });
  });
  return { count: () => urls.length, urls, releaseSecond: () => releaseSecond() };
}

async function saturateResourceTimingBuffer(page: Page) {
  const resourceCount = () => page.evaluate(() => performance.getEntriesByType('resource').length);
  const settleResources = async () => {
    let previous = -1;
    let stableRounds = 0;
    for (let round = 0; round < 100; round += 1) {
      const count = await resourceCount();
      if (count >= 250) return count;
      stableRounds = count === previous ? stableRounds + 1 : 0;
      if (stableRounds >= 4) return count;
      previous = count;
      await page.waitForTimeout(100);
    }
    return resourceCount();
  };
  for (const route of [
    '/',
    '/civs',
    '/units',
    '/techs',
    '/buildings',
    '/formations',
    '/duel',
    '/sandbox',
    '/simulator',
    '/siege',
    '/maps',
    '/construction',
    '/eco-payoff',
    '/market',
  ]) {
    if ((await resourceCount()) >= 250) break;
    await page.goto(`./#${route}`, { waitUntil: 'domcontentloaded' });
    if ((await settleResources()) >= 250) break;
  }
  await expect.poll(resourceCount, { timeout: 15_000 }).toBe(250);
}

async function routeInvalidThenHeldSuccess(page: Page) {
  let index = 0;
  const urls: string[] = [];
  let releaseSecond!: () => void;
  const secondGate = new Promise<void>((resolve) => (releaseSecond = resolve));
  await page.route(relicModule, async (route) => {
    index += 1;
    urls.push(route.request().url());
    if (index === 1) {
      await route.fulfill({
        status: 200,
        contentType: 'text/javascript',
        body: 'const retryInvalidRelic2188={};export{retryInvalidRelic2188 as RELIC_INCOME_RAW};',
      });
      return;
    }
    if (index === 2) await secondGate;
    await route.continue();
  });
  return { count: () => urls.length, urls, releaseSecond: () => releaseSecond() };
}

async function routeLateRelic(page: Page, outcome: 'success' | 'failure') {
  let index = 0;
  let releaseFirst!: () => void;
  const firstGate = new Promise<void>((resolve) => (releaseFirst = resolve));
  const urls: string[] = [];
  await page.route(relicModule, async (route) => {
    index += 1;
    urls.push(route.request().url());
    if (index > 1) {
      await route.continue();
      return;
    }
    await firstGate;
    if (outcome === 'success') await route.continue();
    else
      await route.fulfill({
        status: 200,
        contentType: 'text/javascript',
        body: 'const lateInvalidRelic2188={};export{lateInvalidRelic2188 as RELIC_INCOME_RAW};',
      });
  });
  return { count: () => urls.length, urls, releaseFirst: () => releaseFirst() };
}

function gothsArmySupplyHash() {
  const rows = [
    { unit: 761, qty: '1' },
    { unit: 359, qty: '1' },
    { unit: 36, qty: '1' },
  ];
  const source = new URLSearchParams({
    mode: 'army-cost',
    acv: '1',
    acdata: '188329',
    civ: 'Goths',
    age: '4',
    acunits: JSON.stringify(rows),
    acdone: JSON.stringify([]),
    actargets: JSON.stringify([]),
  }).toString();
  const plan = {
    stance: 'plan',
    planned: [16, 47],
    walk: 3,
    farm: 1,
    rows: [
      { building: 12, count: '2', confirmed: true },
      { building: 12, count: '3', confirmed: true },
      { building: 49, count: '1', confirmed: true },
    ],
    supply: { enabled: true, relics: '4', atheism: false, ships: '0', fishSource: 'deep', fishWalk: 3, fishTechs: [], foodTask: 'farm', mahayana: false },
  };
  return '/production?' + new URLSearchParams({ mode: 'army-supply', asv: '2', asSource: source, asPlan: JSON.stringify(plan) }).toString();
}

test('原勃艮第分享链接在 1280 与 390 直开后自动出 21 人且只请求一次', async ({ browser }) => {
  for (const sampleCase of [
    { width: 1280, height: 900, theme: 'light' as const },
    { width: 390, height: 844, theme: 'dark' as const },
  ]) {
    const context = await browser.newContext({ viewport: { width: sampleCase.width, height: sampleCase.height }, colorScheme: sampleCase.theme });
    try {
      const page = await context.newPage();
      const assertErrors = watchPageErrors(page);
      const urls = trackRelicRequests(page);
      await openHashInPage(page, enabledSample, {
        ready: '[data-testid="production-total"]',
        viewport: { width: sampleCase.width, height: sampleCase.height },
        theme: sampleCase.theme,
      });
      await expectBurgundiansLedger(page, '21');
      expect(hashParams(page).toString()).toBe(enabledSample.slice('/production?'.length));
      expect(urls).toHaveLength(1);
      assertErrors();
    } finally {
      await context.close();
    }
  }
});

test('resource timing 满 250 条时三类损坏分包均可由面板与摘要入口真实重试恢复', async ({ browser }) => {
  test.setTimeout(180_000);
  for (const [entry, focusSelector] of [
    ['panel', '#production-supply-relics'],
    ['summary', '#production-summary-title'],
  ] as const) {
    for (const corruption of ['invalid-missing-url', 'syntax', 'truncated'] as const) {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      try {
        const page = await context.newPage();
        const routed = await routeRelicCorruption(page, corruption);
        await saturateResourceTimingBuffer(page);
        await page.goto(`./#${enabledSample}`, { waitUntil: 'domcontentloaded' });
        const pending = page.getByTestId('supply-relic-pending');
        await expect(pending, `${entry}/${corruption} 首败`).toHaveAttribute('data-state', 'error', { timeout: 15_000 });
        expect(
          await page.evaluate(() => ({
            total: performance.getEntriesByType('resource').length,
            relic: performance
              .getEntriesByType('resource')
              .filter((entry) => /\/(?:assets\/relicIncome-[^/]+\.js|src\/data\/relicIncome\.ts)(?:\?|$)/.test(entry.name)).length,
          })),
        ).toEqual({ total: 250, relic: 0 });

        const retry = page.locator(`[data-relic-retry="${entry}"]`).first();
        await retry.focus();
        await retry.click();
        await expect.poll(() => routed.count()).toBe(2);
        await expect(pending).toHaveAttribute('data-state', 'retrying');
        routed.releaseSecond();
        await expect(pending).toHaveAttribute('data-state', 'error', { timeout: 15_000 });
        await expect(retry).toBeFocused();

        await retry.click();
        await expectBurgundiansLedger(page, '21');
        await expect(page.locator(focusSelector)).toBeFocused();
        expect(routed.count()).toBe(3);
        expect(routed.urls[1]).toContain('relic-retry=');
        expect(routed.urls[2]).toContain('relic-retry=');
        expect(routed.urls[2]).not.toBe(routed.urls[1]);
        for (const url of routed.urls.slice(1)) expect([...new URL(url).searchParams.keys()]).toEqual(['relic-retry']);
        expect(await page.evaluate(() => performance.getEntriesByType('resource').length)).toBe(250);
      } finally {
        await context.close();
      }
    }
  }
});

test('首载与重试在途改成 2 件直接出 26 人；清零或关闭后在途响应不恢复旧抵扣', async ({ browser }) => {
  for (const mode of ['initial-two', 'retry-two', 'zero', 'disabled'] as const) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    try {
      const page = await context.newPage();
      await installTotalWatch(page);
      const urls = trackRelicRequests(page);
      let release: () => void;
      if (mode === 'retry-two') {
        const routed = await routeInvalidThenHeldSuccess(page);
        release = routed.releaseSecond;
        await openHashInPage(page, enabledSample, { ready: '[data-testid="supply-relic-pending"]' });
        await expect(page.getByTestId('supply-relic-pending')).toHaveAttribute('data-state', 'error', { timeout: 15_000 });
        const secondRequest = page.waitForEvent('request', {
          predicate: (request) => relicModule.test(request.url()) && request.url().includes('relic-retry='),
        });
        await page.locator('[data-relic-retry="summary"]').first().click();
        await secondRequest;
      } else {
        const held = await holdRelicModule(page);
        release = held.release;
        const firstRequest = page.waitForEvent('request', { predicate: (request) => relicModule.test(request.url()) });
        await openHashInPage(page, enabledSample, { ready: '[data-testid="supply-relic-pending"]' });
        await firstRequest;
      }

      const input = page.getByRole('textbox', { name: '圣物数量', exact: true });
      if (mode === 'initial-two' || mode === 'retry-two') await input.fill('2');
      else if (mode === 'zero') await input.fill('0');
      else await page.getByRole('checkbox', { name: '启用多元供给与文明采集修正' }).uncheck();
      release();

      if (mode === 'initial-two' || mode === 'retry-two') {
        await expectBurgundiansLedger(page, '26');
        const seen = await watchedTotals(page);
        expect(seen[0], `${mode} 首个可见净账不得闪回 21 人`).toBe('合计 26 人');
        await input.fill('4');
        await expectBurgundiansLedger(page, '21');
      } else {
        await expectBurgundiansLedger(page, '30');
        const seen = await watchedTotals(page);
        expect(seen[0], `${mode} 首个可见净账不得恢复 21 人`).toBe('合计 30 人');
        await expect(page.getByTestId('supply-relic-pending')).toHaveCount(0);
      }
      expect(urls.length).toBeGreaterThan(0);
    } finally {
      await context.close();
    }
  }
});

test('真实离页后迟到成功或失败不改写当前方案，返回原方案可加载或重试', async ({ browser }) => {
  for (const outcome of ['success', 'failure'] as const) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    try {
      const page = await context.newPage();
      const routed = await routeLateRelic(page, outcome);
      const firstRequest = page.waitForEvent('request', { predicate: (request) => relicModule.test(request.url()) });
      await openHashInPage(page, enabledSample, { ready: '[data-testid="supply-relic-pending"]' });
      await firstRequest;

      await page.goto('./#/', { waitUntil: 'domcontentloaded' });
      await expect(page.locator('#home')).toBeVisible();
      await page.goto(`./#${sample}`, { waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('production-total')).toHaveText('合计 30 人');
      const copy = page.getByRole('button', { name: '复制方案链接', exact: true });
      await copy.focus();
      const finished = page.waitForEvent('requestfinished', { predicate: (request) => relicModule.test(request.url()) });
      routed.releaseFirst();
      await finished;
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve(null))));

      expect(hashParams(page).toString()).toBe(sample.slice('/production?'.length));
      await expect(page.getByTestId('production-total')).toHaveText('合计 30 人');
      await expect(page.getByTestId('supply-relic-pending')).toHaveCount(0);
      await expect(copy).toBeFocused();
      await expect(page.getByTestId('supply-relic-announcement')).toHaveText('');

      await page.goto(`./#${enabledSample}`, { waitUntil: 'domcontentloaded' });
      if (outcome === 'success') {
        await expectBurgundiansLedger(page, '21');
      } else {
        await expect(page.getByTestId('supply-relic-pending')).toHaveAttribute('data-state', 'error', { timeout: 15_000 });
        await page.locator('[data-relic-retry="summary"]').first().click();
        await expectBurgundiansLedger(page, '21');
        expect(
          routed.urls.some((url) => url.includes('relic-retry=')),
          '离页失败后的重试必须重新请求',
        ).toBe(true);
      }
    } finally {
      await context.close();
    }
  }
});

test('未展开未启用冷开零请求；收起不取消首载；阵容持续供给样本出 69 人', async ({ page, browser, openHash }) => {
  const urls = trackRelicRequests(page);
  const held = await holdRelicModule(page);
  await openHash(sample, { ready: '[data-testid="production-total"]', viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('production-total')).toHaveText('合计 30 人');
  expect(urls).toEqual([]);

  const firstRequest = page.waitForEvent('request', { predicate: (request) => relicModule.test(request.url()) });
  await page.locator('#production-supply-toggle').click();
  await firstRequest;
  await page.locator('#production-supply-toggle').click();
  await expect(page.locator('#production-supply-toggle')).toHaveAttribute('aria-expanded', 'false');
  await page.locator('#production-supply-toggle').click();
  await page.getByRole('checkbox', { name: '启用多元供给与文明采集修正' }).check();
  await page.getByRole('textbox', { name: '圣物数量', exact: true }).fill('4');
  await expect(page.getByTestId('supply-relic-pending')).toBeVisible();
  held.release();
  await expectBurgundiansLedger(page, '21');
  expect(urls).toHaveLength(1);

  const armyContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  try {
    const armyPage = await armyContext.newPage();
    const armyUrls = trackRelicRequests(armyPage);
    const armyHeld = await holdRelicModule(armyPage);
    await openHashInPage(armyPage, gothsArmySupplyHash(), { ready: '[data-testid="supply-relic-pending"]', viewport: { width: 1280, height: 900 } });
    await expect(armyPage.getByTestId('supply-pending-demand')).toContainText('713.05');
    armyHeld.release();
    await expectBurgundiansLedger(armyPage, '69');
    await expect(armyPage.getByTestId('supply-entities')).toContainText('69 名村民');
    await expect(armyPage.getByTestId('supply-saved')).toContainText('纯村民基线 76 人口');
    expect(armyUrls).toHaveLength(1);
  } finally {
    await armyContext.close();
  }
});
