import AxeBuilder from '@axe-core/playwright';
import {
  expect,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  expectUnobscured44Targets,
  hashParams,
  openHash as openHashInPage,
  test,
  watchPageErrors,
  type Page,
} from './fixtures';

const relicChunk = /\/assets\/relicIncome-[^/]+\.js/;
const sample = '/production?civ=Burgundians&age=3&walk=3&farm=1&techs=&rows=38%3A101%3A2%2C83%3A109%3A1';
const enabledSample = `${sample}&sup=1&relics=4`;

function trackRelicRequests(page: Page) {
  const urls: string[] = [];
  page.on('request', (req) => {
    if (relicChunk.test(req.url())) urls.push(req.url());
  });
  return urls;
}

async function holdRelicChunk(page: Page) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route(relicChunk, async (route) => {
    await gate;
    await route.continue();
  });
  return { release: () => release() };
}

async function routeRelicOutcomes(page: Page, outcomes: readonly ('fail' | 'success' | 'invalid')[], holdRequests: readonly number[] = []) {
  let index = 0;
  const urls: string[] = [];
  const gates = new Map<number, { promise: Promise<void>; release: () => void }>();
  for (const requestNumber of holdRequests) {
    let release!: () => void;
    const promise = new Promise<void>((resolve) => (release = resolve));
    gates.set(requestNumber, { promise, release });
  }
  await page.route(relicChunk, async (route) => {
    const requestNumber = index + 1;
    const outcome = outcomes[Math.min(index++, outcomes.length - 1)]!;
    urls.push(route.request().url());
    const held = gates.get(requestNumber);
    if (held) await held.promise;
    if (outcome === 'fail') {
      await route.abort();
      return;
    }
    if (outcome === 'success') {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    const body = await response.text();
    const exported = body.match(/export\{[^}]*as RELIC_INCOME_RAW[^}]*\};?\s*$/);
    if (!exported) {
      await route.abort();
      return;
    }
    const invalidBody =
      body.slice(0, exported.index) +
      `const invalidRelic2171={};export{invalidRelic2171 as RELIC_INCOME_RAW};` +
      'const relicModuleUrl2171=import.meta.url;export{relicModuleUrl2171 as RELIC_INCOME_MODULE_URL};';
    await route.fulfill({ response, body: invalidBody, contentType: 'text/javascript' });
  });
  return { count: () => urls.length, urls, release: (requestNumber: number) => gates.get(requestNumber)?.release() };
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

async function expectProductionRelicAxe(page: Page, width: number, label: string) {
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

async function installRelicFrameWatch(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __relicFrameViolations?: { kind: string; state: string; found: string[] }[] };
    w.__relicFrameViolations = [];
    const badSelectors = [
      '[data-testid="production-total"]',
      '[data-testid="production-supply-ledger"]',
      '[data-testid="supply-kpi-strip"]',
      '[data-testid="supply-pure-banner"]',
      '[data-testid="production-resource-Food"]',
      '[data-testid="production-resource-Wood"]',
      '[data-testid="production-resource-Gold"]',
      '[data-testid="production-resource-Stone"]',
    ];
    const check = (kind: string) => {
      const stateNode = document.querySelector<HTMLElement>('[data-testid="supply-relic-pending"], [data-testid="production-pending-badge"]');
      if (!stateNode) return;
      const found = badSelectors.filter((selector) => document.querySelector(selector));
      const bodyText = document.body?.innerText ?? '';
      if (/合计\s*\d+(?:\.\d+)?\s*人/.test(bodyText)) found.push('可见合计人数文本');
      if (/净省\s*\d+(?:\.\d+)?\s*人口/.test(bodyText)) found.push('可见净省人口文本');
      if (found.length) w.__relicFrameViolations!.push({ kind, state: stateNode.getAttribute('data-state') ?? 'badge', found: [...new Set(found)] });
    };
    new MutationObserver(() => check('mutation')).observe(document, { childList: true, subtree: true, attributes: true });
    const started = performance.now();
    const paint = () => {
      check('paint');
      if (performance.now() - started < 3_000) requestAnimationFrame(paint);
    };
    requestAnimationFrame(paint);
  });
}

async function relicFrameViolations(page: Page) {
  return page.evaluate(() => (window as unknown as { __relicFrameViolations?: unknown[] }).__relicFrameViolations ?? []);
}

function trackRelicEvents(page: Page) {
  const events: string[] = [];
  page.on('request', (req) => {
    if (relicChunk.test(req.url())) events.push('relic:request');
  });
  page.on('requestfinished', (req) => {
    if (relicChunk.test(req.url())) events.push('relic:requestfinished');
  });
  page.on('requestfailed', (req) => {
    if (relicChunk.test(req.url())) events.push('relic:requestfailed');
  });
  return { events, mark: (name: string) => events.push(`ui:${name}`) };
}

function expectEventSubsequence(events: readonly string[], expected: readonly string[], label: string) {
  let position = -1;
  for (const item of expected) {
    const found = events.findIndex((event, index) => index > position && event === item);
    expect(found, `${label} 缺少 ${item}；实际 ${events.join(' > ')}`).toBeGreaterThan(position);
    position = found;
  }
}

async function expectBurgundiansRelicLedger(page: Page) {
  await expect(page.getByTestId('production-total')).toHaveText('合计 21 人');
  const summary: [string, string[]][] = [
    ['supply-entities', ['21 名村民', '4 件圣物']],
    ['supply-population', ['21 人口']],
    ['supply-saved', ['净省 9 人口', '少派 9 名村民', '纯村民基线 30 人口']],
  ];
  const resources: [string, string[]][] = [
    ['production-resource-Food', ['毛需求', '360 / 分钟', '圣物抵扣（4 件）', '−80 / 分钟', '净缺口', '280 / 分钟', '10 人']],
    ['production-resource-Gold', ['毛需求', '300 / 分钟', '圣物抵扣（4 件）', '−120 / 分钟', '净缺口', '180 / 分钟', '11 人']],
    ['production-resource-Wood', ['0 人', '无持续消耗与外部供给']],
    ['production-resource-Stone', ['0 人', '无持续消耗与外部供给']],
  ];
  for (const [testId, texts] of [...summary, ...resources]) for (const text of texts) await expect(page.getByTestId(testId)).toContainText(text);
}

const GOTHS_ROWS = [
  { unit: 761, qty: '1' },
  { unit: 359, qty: '1' },
  { unit: 36, qty: '1' },
];
const GOTHS_SUPPLY_ROWS = [
  { building: 12, count: '2', confirmed: true },
  { building: 12, count: '3', confirmed: true },
  { building: 49, count: '1', confirmed: true },
];

function gothsArmySupplyHash(withRelics: boolean) {
  const source = new URLSearchParams({
    mode: 'army-cost',
    acv: '1',
    acdata: '188329',
    civ: 'Goths',
    age: '4',
    acunits: JSON.stringify(GOTHS_ROWS),
    acdone: JSON.stringify([]),
    actargets: JSON.stringify([]),
  }).toString();
  const asPlan: Record<string, unknown> = { stance: 'plan', planned: [16, 47], walk: 3, farm: 1, rows: GOTHS_SUPPLY_ROWS };
  if (withRelics) {
    asPlan.supply = {
      enabled: true,
      relics: '4',
      atheism: false,
      ships: '0',
      fishSource: 'deep',
      fishWalk: 3,
      fishTechs: [],
      foodTask: 'farm',
      mahayana: false,
    };
  }
  return (
    '/production?' + new URLSearchParams({ mode: 'army-supply', asv: withRelics ? '2' : '1', asSource: source, asPlan: JSON.stringify(asPlan) }).toString()
  );
}

test('#2171 三条独立真实时序同账：收起后完成、展开就绪启用与冷开直启（真实分包受控）', async ({ page, context, browser, openHash }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await installRelicFrameWatch(page);
  const urls = trackRelicRequests(page);
  const timing = trackRelicEvents(page);
  const held = await holdRelicChunk(page);
  await openHash(sample, { ready: '[data-testid="production-total"]', viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('production-total')).toHaveText('合计 30 人');
  expect(urls, '冷开基础方案且未展开未启用时不得请求圣物分包').toEqual([]);

  const firstRequest = page.waitForEvent('request', { predicate: (req) => relicChunk.test(req.url()) });
  timing.mark('A 首次展开');
  await page.locator('#production-supply-toggle').click();
  await firstRequest;
  timing.mark('A 返回前收起');
  await page.locator('#production-supply-toggle').click();
  await expect(page.locator('#production-supply-toggle')).toHaveAttribute('aria-expanded', 'false');
  timing.mark('A 原实例重开');
  await page.locator('#production-supply-toggle').click();
  timing.mark('A 启用并填 4');
  await page.getByRole('checkbox', { name: '启用多元供给与文明采集修正' }).check();
  await page.getByRole('textbox', { name: '圣物数量', exact: true }).fill('4');

  await expect(page.getByTestId('production-pending-badge')).toHaveText('暂不能分民');
  const pending = page.getByTestId('supply-relic-pending');
  await expect(pending).toBeVisible();
  expect(['pending', 'loading'], '首帧只允许待载或加载态').toContain(await pending.getAttribute('data-state'));
  await expect(pending).toContainText('4 件圣物尚未计入。加载完成后会按最新设置自动计算。');
  await expect(page.getByTestId('supply-relic-status')).toContainText('暂不能分民');
  await expect(page.getByTestId('supply-pending-demand')).toContainText('生产毛需求');
  await expect(page.getByTestId('supply-pending-demand')).toContainText('食物');
  await expect(page.getByTestId('supply-pending-demand')).toContainText('360');
  await expect(page.getByTestId('supply-pending-demand')).toContainText('黄金');
  await expect(page.getByTestId('supply-pending-demand')).toContainText('300');
  await expectNoIncompleteLedger(page);
  await expect(page.getByRole('textbox', { name: '圣物数量', exact: true })).toBeEnabled();
  await expect(page.getByRole('combobox', { name: '敌方匈奴无神论', exact: true })).toBeEnabled();

  await page.getByRole('button', { name: '复制方案链接', exact: true }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain('sup=1');
  expect(copied).toContain('relics=4');
  expect(new URL(copied).hash, '相同配置的分享编码必须与当前正规编码逐字一致').toBe(new URL(page.url()).hash);
  expect(copied).not.toContain('relicLoad');
  expect(copied).not.toContain('relicState');

  await page.locator('#production-supply-toggle').click();
  await expect(page.locator('#production-supply-body')).toHaveCount(0);
  await expect(page.locator('#production-supply-toggle')).not.toHaveAttribute('aria-controls');
  await expect(page.getByTestId('supply-relic-status')).toBeVisible();
  timing.mark('A 收起后放行');
  held.release();

  await expectBurgundiansRelicLedger(page);
  timing.mark('A 账本 21');
  await expect(page.getByTestId('supply-relic-announcement')).toHaveText('已计入 4 件圣物，合计 21 人。');
  await expect(page.getByTestId('supply-head-badge')).toHaveText('已启用 · 4 件圣物已计入');

  await page.locator('#production-supply-toggle').click();
  await page.getByRole('textbox', { name: '圣物数量', exact: true }).fill('2');
  await expect(page.getByTestId('production-total')).toHaveText('合计 26 人');
  await expect(page.getByTestId('production-resource-Food')).toContainText('320 / 分钟');
  await expect(page.getByTestId('production-resource-Food')).toContainText('12 人');
  await expect(page.getByTestId('production-resource-Gold')).toContainText('240 / 分钟');
  await expect(page.getByTestId('production-resource-Gold')).toContainText('14 人');
  await page.getByRole('textbox', { name: '圣物数量', exact: true }).fill('4');
  await expect(page.getByTestId('production-total')).toHaveText('合计 21 人');

  await page.getByRole('textbox', { name: '捕鱼船数量', exact: true }).fill('8');
  await page.getByRole('checkbox', { name: /刺网/ }).check();
  await expect(page.getByRole('checkbox', { name: /钓线/ })).toBeChecked();
  await expect(page.getByTestId('supply-fish-badge')).toHaveText('单船 27.8 食/分');
  await expect(page.getByTestId('production-total')).toHaveText('合计 14 人');
  await expect(page.getByTestId('supply-entities')).toContainText('14 名村民');
  await expect(page.getByTestId('supply-entities')).toContainText('8 艘渔船');
  await expect(page.getByTestId('supply-entities')).toContainText('4 件圣物');
  await expect(page.getByTestId('supply-population')).toContainText('22 人口');
  await page.getByRole('textbox', { name: '圣物数量', exact: true }).fill('0');
  await expect(page.getByTestId('production-total')).toHaveText('合计 22 人');
  await expect(page.getByTestId('supply-population')).toContainText('30 人口');
  await expect(page.getByRole('textbox', { name: '捕鱼船数量', exact: true })).toHaveValue('8');
  await expect(page.getByTestId('supply-entities')).toContainText('22 名村民');
  await expect(page.getByTestId('supply-entities')).toContainText('8 艘渔船');

  await page.getByRole('checkbox', { name: '启用多元供给与文明采集修正' }).uncheck();
  await expect(page.getByTestId('production-total')).toHaveText('合计 30 人');
  expect(
    urls.filter((url) => relicChunk.test(url)),
    '同一实例只发起一次真实圣物分包请求',
  ).toHaveLength(1);
  expect(await relicFrameViolations(page), '待载/加载首帧不得绘制人数、净账或纯船结论').toEqual([]);
  expectEventSubsequence(
    timing.events,
    ['ui:A 首次展开', 'relic:request', 'ui:A 返回前收起', 'ui:A 原实例重开', 'ui:A 启用并填 4', 'ui:A 收起后放行', 'relic:requestfinished', 'ui:A 账本 21'],
    'A 同实例收起时序',
  );

  const heldOpenContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  try {
    const openPage = await heldOpenContext.newPage();
    const assertOpenPageErrors = watchPageErrors(openPage);
    await installRelicFrameWatch(openPage);
    const openTiming = trackRelicEvents(openPage);
    const openHeld = await holdRelicChunk(openPage);
    await openHashInPage(openPage, sample, { ready: '[data-testid="production-total"]', viewport: { width: 1280, height: 900 } });
    expect(
      openTiming.events.filter((event) => event === 'relic:request'),
      'B 未展开前零请求',
    ).toEqual([]);
    const openRequest = openPage.waitForEvent('request', { predicate: (req) => relicChunk.test(req.url()) });
    openTiming.mark('B 展开');
    await openPage.locator('#production-supply-toggle').click();
    await openRequest;
    openTiming.mark('B 保持展开并放行');
    openHeld.release();
    await expect(openPage.locator('#production-supply-body')).toContainText('每件 +30 金 +20 食/分');
    openTiming.mark('B 就绪后启用并填 4');
    await openPage.getByRole('checkbox', { name: '启用多元供给与文明采集修正' }).check();
    await openPage.getByRole('textbox', { name: '圣物数量', exact: true }).fill('4');
    await expectBurgundiansRelicLedger(openPage);
    openTiming.mark('B 账本 21');
    expectEventSubsequence(
      openTiming.events,
      ['ui:B 展开', 'relic:request', 'ui:B 保持展开并放行', 'relic:requestfinished', 'ui:B 就绪后启用并填 4', 'ui:B 账本 21'],
      'B 展开就绪时序',
    );
    expect(await relicFrameViolations(openPage), 'B 首帧不得绘制人数或净账').toEqual([]);
    assertOpenPageErrors();
  } finally {
    await heldOpenContext.close();
  }

  const directContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  try {
    const directPage = await directContext.newPage();
    const assertDirectPageErrors = watchPageErrors(directPage);
    await installRelicFrameWatch(directPage);
    const directTiming = trackRelicEvents(directPage);
    const directHeld = await holdRelicChunk(directPage);
    const directRequest = directPage.waitForEvent('request', { predicate: (req) => relicChunk.test(req.url()) });
    directTiming.mark('C 冷开直启');
    await openHashInPage(directPage, enabledSample, { ready: '[data-testid="supply-relic-pending"]', viewport: { width: 1280, height: 900 } });
    await directRequest;
    await expect(directPage.locator('#production-supply-toggle')).toHaveAttribute('aria-expanded', 'true');
    await expect(directPage.getByTestId('production-pending-badge')).toHaveText('暂不能分民');
    await expect(directPage.getByTestId('supply-pending-demand')).toContainText('360');
    await expect(directPage.getByTestId('supply-pending-demand')).toContainText('300');
    await expectNoIncompleteLedger(directPage);
    directTiming.mark('C 放行');
    directHeld.release();
    await expectBurgundiansRelicLedger(directPage);
    directTiming.mark('C 账本 21');
    expectEventSubsequence(directTiming.events, ['ui:C 冷开直启', 'relic:request', 'ui:C 放行', 'relic:requestfinished', 'ui:C 账本 21'], 'C 冷开直启时序');
    expect(
      directTiming.events.filter((event) => event === 'relic:request'),
      'C 直开只请求一次',
    ).toHaveLength(1);
    expect(await relicFrameViolations(directPage), 'C 首帧不得绘制人数或净账').toEqual([]);
    assertDirectPageErrors();
  } finally {
    await directContext.close();
  }
});

test('#2171 读取失败保留输入与两条重试入口；失败再败不丢焦，成功后按入口回焦', async ({ browser }) => {
  const firstContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await firstContext.newPage();
  await installRelicFrameWatch(page);
  const outcomes = await routeRelicOutcomes(page, ['fail', 'fail', 'success'], [2]);
  await openHashInPage(page, enabledSample, { ready: '[data-testid="supply-relic-pending"]', viewport: { width: 1280, height: 900 } });
  const pending = page.getByTestId('supply-relic-pending');
  await expect(pending).toHaveAttribute('data-state', 'error', { timeout: 15_000 });
  await expect(pending).toContainText('圣物数据加载失败');
  await expect(pending).toContainText('4 件圣物尚未计入。设置已保留。清零圣物数量可保留其他供给，关闭多元供给可恢复基础方案。');
  await expectNoIncompleteLedger(page);
  await expect(page.getByRole('textbox', { name: '圣物数量', exact: true })).toHaveValue('4');
  const panelRetry = page.locator('[data-relic-retry="panel"]').first();
  const summaryRetry = page.locator('[data-relic-retry="summary"]').first();
  await expect(panelRetry).toHaveText('重新加载圣物数据');
  await expect(summaryRetry).toHaveText('重新加载圣物数据');

  await panelRetry.click();
  await expect(panelRetry).toHaveText('正在重新加载…');
  await expect(panelRetry).toHaveAttribute('aria-disabled', 'true');
  await expect(summaryRetry).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Enter');
  expect(outcomes.count(), '重试中重复激活不得产生并发请求').toBe(2);
  await page.keyboard.press('Space');
  expect(outcomes.count(), '原入口空格重复激活同样不得产生并发请求').toBe(2);
  await expect(summaryRetry, '另一入口同步停止接受重复操作').toHaveAttribute('aria-disabled', 'true');
  outcomes.release(2);
  await expect(pending).toHaveAttribute('data-state', 'error', { timeout: 15_000 });
  await expect(panelRetry, '再败后焦点留在原面板重试入口').toBeFocused();

  await panelRetry.click();
  await expect(page.getByTestId('production-total')).toHaveText('合计 21 人', { timeout: 15_000 });
  await expect(page.getByRole('textbox', { name: '圣物数量', exact: true })).toBeFocused();
  expect(outcomes.count()).toBe(3);
  expect(new URL(outcomes.urls[1]!).origin, '重试必须留在当前同源').toBe(new URL(page.url()).origin);
  expect(outcomes.urls[1], '首败后的重试必须绕开失败模块缓存并发出真实请求').toContain('relic-retry=');
  expect(outcomes.urls[2], '再次重试必须另行发出真实请求').toContain('relic-retry=');
  expect(outcomes.urls[2]).not.toBe(outcomes.urls[1]);
  for (const url of outcomes.urls.slice(1)) expect([...new URL(url).searchParams.keys()], '重试 URL 只允许 relic-retry 查询参数').toEqual(['relic-retry']);
  expect(await relicFrameViolations(page), '失败/重试首帧不得绘制人数或净账').toEqual([]);
  await firstContext.close();

  const isolated = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page2 = await isolated.newPage();
  await installRelicFrameWatch(page2);
  const outcomes2 = await routeRelicOutcomes(page2, ['fail', 'fail', 'success']);
  await openHashInPage(page2, enabledSample, { ready: '[data-testid="supply-relic-pending"]', viewport: { width: 390, height: 844 }, theme: 'dark' });
  const pending2 = page2.getByTestId('supply-relic-pending');
  await expect(pending2).toHaveAttribute('data-state', 'error', { timeout: 15_000 });
  await expectUnobscured44Targets(page2.locator('[data-relic-retry]:visible'), '390px 深色两条圣物重试入口命中区');
  await expectNoHorizontalOverflow(page2, '390px 深色失败态');
  await expectNoWrappedNums(page2, 'main', '390px 深色失败态数字');
  await expectProductionRelicAxe(page2, 390, '390px 深色失败态 Axe');
  const summaryRetry2 = page2.locator('[data-relic-retry="summary"]').first();
  await summaryRetry2.press('Enter');
  await expect(pending2).toHaveAttribute('data-state', 'error', { timeout: 15_000 });
  await expect(summaryRetry2).toBeFocused();
  await summaryRetry2.press('Space');
  await expect(page2.getByTestId('production-total')).toHaveText('合计 21 人', { timeout: 15_000 });
  await expect(page2.locator('#production-summary-title')).toBeFocused();
  expect(outcomes2.count()).toBe(3);
  await expectProductionRelicAxe(page2, 390, '390px 深色成功态 Axe');
  expect(await relicFrameViolations(page2), '摘要重试首帧不得绘制人数或净账').toEqual([]);
  await isolated.close();

  const movedContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const movedPage = await movedContext.newPage();
  const movedOutcomes = await routeRelicOutcomes(movedPage, ['fail', 'success'], [2]);
  await openHashInPage(movedPage, enabledSample, { ready: '[data-testid="supply-relic-pending"]' });
  await expect(movedPage.getByTestId('supply-relic-pending')).toHaveAttribute('data-state', 'error', { timeout: 15_000 });
  await movedPage.locator('[data-relic-retry="summary"]').first().click();
  const movedInput = movedPage.getByRole('textbox', { name: '圣物数量', exact: true });
  await movedInput.click();
  await movedInput.fill('2');
  movedOutcomes.release(2);
  await expect(movedPage.getByTestId('production-total')).toHaveText('合计 26 人', { timeout: 15_000 });
  await expect(movedPage.getByTestId('production-resource-Food')).toContainText('320 / 分钟');
  await expect(movedPage.getByTestId('production-resource-Gold')).toContainText('240 / 分钟');
  await expect(movedInput).toBeFocused();
  await expect(movedPage.locator('#production-summary-title')).not.toBeFocused();
  await movedContext.close();

  const closedContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const closedPage = await closedContext.newPage();
  const closedOutcomes = await routeRelicOutcomes(closedPage, ['fail', 'success'], [2]);
  await openHashInPage(closedPage, enabledSample, { ready: '[data-testid="supply-relic-pending"]' });
  await expect(closedPage.getByTestId('supply-relic-pending')).toHaveAttribute('data-state', 'error', { timeout: 15_000 });
  await closedPage.locator('[data-relic-retry="panel"]').first().click();
  await closedPage.getByRole('checkbox', { name: '启用多元供给与文明采集修正' }).uncheck();
  closedOutcomes.release(2);
  await expect(closedPage.getByTestId('production-total')).toHaveText('合计 30 人', { timeout: 15_000 });
  await expect(closedPage.getByTestId('supply-relic-pending')).toHaveCount(0);
  await expect(closedPage.getByTestId('production-supply-ledger')).toHaveCount(0);
  await expect(closedPage.locator('#production-summary-title')).not.toBeFocused();
  await closedContext.close();
});

test('#2171 阵容持续供给投影共用圣物门禁：未就绪只给毛需求，就绪后精确对账并可关闭回 76 人', async ({ browser }) => {
  const armyContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  try {
    const page = await armyContext.newPage();
    const assertPageErrors = watchPageErrors(page);
    await installRelicFrameWatch(page);
    const timing = trackRelicEvents(page);
    const held = await holdRelicChunk(page);
    await openHashInPage(page, gothsArmySupplyHash(false), { ready: '[data-testid="production-total"]', viewport: { width: 1280, height: 900 } });
    await expect(page.getByTestId('army-supply-page')).toBeVisible();
    await expect(page.getByTestId('production-total')).toHaveText('合计 76 人');
    await expect(page.getByTestId('army-supply-rate')).toHaveText(['9 名 / 分钟', '9.82 名 / 分钟', '1.07 名 / 分钟']);
    await expect(page.getByTestId('supply-head-badge')).toHaveText('未启用 · 基础基线');
    expect(hashParams(page).get('asv')).toBe('1');
    expect(
      timing.events.filter((event) => event === 'relic:request'),
      '阵容未启用供给时零圣物请求',
    ).toEqual([]);

    const request = page.waitForEvent('request', { predicate: (req) => relicChunk.test(req.url()) });
    timing.mark('阵容切到 asv2 启用 4 件');
    await openHashInPage(page, gothsArmySupplyHash(true), { ready: '[data-testid="supply-relic-pending"]', viewport: { width: 1280, height: 900 } });
    await request;
    expect(hashParams(page).get('asv')).toBe('2');
    await expect(page.getByTestId('production-pending-badge')).toHaveText('暂不能分民');
    await expect(page.getByTestId('supply-relic-status')).toContainText('暂不能分民');
    await expect(page.getByTestId('supply-relic-pending')).toContainText('4 件圣物尚未计入。加载完成后会按最新设置自动计算。');
    await expect(page.getByTestId('supply-pending-demand')).toContainText('713.05');
    await expect(page.getByTestId('supply-pending-demand')).toContainText('461.57');
    await expect(page.getByTestId('army-supply-rate')).toHaveText(['9 名 / 分钟', '9.82 名 / 分钟', '1.07 名 / 分钟']);
    await expectNoIncompleteLedger(page);

    timing.mark('阵容放行');
    held.release();
    await expect(page.getByTestId('production-total')).toHaveText('合计 69 人');
    timing.mark('阵容账本 69');
    await expect(page.getByTestId('army-supply-rate')).toHaveText(['9 名 / 分钟', '9.82 名 / 分钟', '1.07 名 / 分钟']);
    await expect(page.getByTestId('supply-entities')).toContainText('69 名村民');
    await expect(page.getByTestId('supply-entities')).toContainText('4 件圣物');
    await expect(page.getByTestId('supply-population')).toContainText('69 人口');
    await expect(page.getByTestId('supply-saved')).toContainText('净省 7 人口');
    await expect(page.getByTestId('supply-saved')).toContainText('少派 7 名村民');
    await expect(page.getByTestId('supply-saved')).toContainText('纯村民基线 76 人口');
    await expect(page.getByTestId('production-resource-Food')).toContainText('26 人');
    await expect(page.getByTestId('production-resource-Food')).toContainText('713.05 / 分钟');
    await expect(page.getByTestId('production-resource-Gold')).toContainText('20 人');
    await expect(page.getByTestId('production-resource-Gold')).toContainText('461.57 / 分钟');
    await expect(page.getByTestId('production-resource-Gold')).toContainText('圣物抵扣（4 件）');
    await expect(page.getByTestId('production-resource-Gold')).toContainText('−120 / 分钟');
    await expect(page.getByTestId('production-resource-Gold')).toContainText('341.57 / 分钟');
    await expect(page.getByTestId('supply-head-badge')).toHaveText('已启用 · 4 件圣物已计入');
    expectEventSubsequence(
      timing.events,
      ['ui:阵容切到 asv2 启用 4 件', 'relic:request', 'ui:阵容放行', 'relic:requestfinished', 'ui:阵容账本 69'],
      '阵容投影时序',
    );
    expect(
      timing.events.filter((event) => event === 'relic:request'),
      '阵容切换只请求一次',
    ).toHaveLength(1);
    expect(await relicFrameViolations(page), '阵容未就绪首帧不得绘制人数或净账').toEqual([]);

    await page.getByRole('checkbox', { name: '启用多元供给与文明采集修正' }).uncheck();
    await expect(page.getByTestId('production-total')).toHaveText('合计 76 人');
    expect(hashParams(page).get('asv')).toBe('1');
    const sourceQuery = hashParams(page).get('asSource');
    await page.getByRole('link', { name: '返回原阵容账本', exact: true }).click();
    await expect(page.getByTestId('army-cost-page')).toBeVisible();
    expect(hashParams(page).toString(), '返回原阵容账本的查询逐字一致').toBe(sourceQuery);
    assertPageErrors();
  } finally {
    await armyContext.close();
  }
});

test('#2171 校验失败可经真实重试成功；零圣物失败不影响计算，非法输入仍走原校验', async ({ page, browser, openHash }) => {
  const outcomes = await routeRelicOutcomes(page, ['invalid', 'success']);
  await openHash(enabledSample, { ready: '[data-testid="supply-relic-pending"]', viewport: { width: 1280, height: 900 } });
  const pending = page.getByTestId('supply-relic-pending');
  await expect(pending).toHaveAttribute('data-state', 'error', { timeout: 15_000 });
  await expectNoIncompleteLedger(page);
  await page.locator('[data-relic-retry="summary"]').first().click();
  await expect(page.getByTestId('production-total')).toHaveText('合计 21 人', { timeout: 15_000 });
  expect(outcomes.count(), '校验失败后的重试必须重新读取同源圣物分包').toBe(2);

  await page.getByRole('textbox', { name: '圣物数量', exact: true }).fill('21');
  await expect(page.locator('#production-supply-relics-error')).toContainText('圣物数量须为 0–20 的整数。');
  await expect(page.getByTestId('supply-relic-pending')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeDisabled();
  await page.getByRole('textbox', { name: '圣物数量', exact: true }).fill('4');
  await expect(page.getByTestId('production-total')).toHaveText('合计 21 人');

  const isolated = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const zeroPage = await isolated.newPage();
  await routeRelicOutcomes(zeroPage, ['fail']);
  await openHashInPage(zeroPage, sample, { ready: '[data-testid="production-total"]' });
  await zeroPage.locator('#production-supply-toggle').click();
  await zeroPage.getByRole('checkbox', { name: '启用多元供给与文明采集修正' }).check();
  await zeroPage.getByRole('textbox', { name: '捕鱼船数量', exact: true }).fill('8');
  await expect(zeroPage.getByTestId('supply-relic-zero-error')).toContainText('当前方案不使用圣物，计算不受影响。', { timeout: 15_000 });
  await expect(zeroPage.getByTestId('production-total')).toBeVisible();
  await expect(zeroPage.getByTestId('supply-pure-banner')).toBeVisible();
  await expect(zeroPage.getByTestId('supply-relic-pending')).toHaveCount(0);
  await expect(zeroPage.locator('[data-relic-retry="summary"]')).toHaveCount(0);
  await zeroPage.getByRole('textbox', { name: '圣物数量', exact: true }).fill('4');
  await expect(zeroPage.getByTestId('supply-relic-pending')).toHaveAttribute('data-state', 'error');
  await expect(zeroPage.getByTestId('production-total')).toHaveCount(0);
  await zeroPage.getByRole('textbox', { name: '圣物数量', exact: true }).fill('0');
  await expect(zeroPage.getByTestId('supply-relic-pending')).toHaveCount(0);
  await expect(zeroPage.getByTestId('production-total')).toBeVisible();
  await expect(zeroPage.getByTestId('supply-relic-zero-error')).toContainText('当前方案不使用圣物，计算不受影响。');
  await isolated.close();
});
