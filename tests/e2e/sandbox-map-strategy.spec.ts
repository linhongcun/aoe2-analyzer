import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, pickCiv, test, watchPageErrors, type Page } from './fixtures';

interface MapModelDistanceRange {
  readonly min: number;
  readonly typical: number;
  readonly max: number;
}
interface Arabia1v1Snapshot {
  readonly distances: {
    readonly ownTcToEnemyTcTiles: {
      readonly range: MapModelDistanceRange;
      readonly samples?: { readonly sampleMatchCount?: number };
    };
    readonly mainGoldToSecondaryGoldTiles: { readonly range: MapModelDistanceRange };
  };
}

const ARABIA_1V1 = (
  JSON.parse(readFileSync(new URL('../../data/game/mapModels.json', import.meta.url), 'utf8')) as {
    readonly maps: readonly { readonly mapId: string; readonly matchSize: string }[];
  }
).maps.find((m) => m.mapId === 'arabia' && m.matchSize === '1v1') as unknown as Arabia1v1Snapshot;

const fmtTiles = (val: number) => val.toLocaleString('zh-CN', { maximumFractionDigits: 2 });

async function ensureStrategyExpanded(page: Page) {
  const toggle = page.getByTestId('sbx-ms-toggle');
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') {
    await toggle.click();
  }
}

test.describe('Issue 1989 · 沙盘地图策略推演 AC1–AC9 端到端实测', () => {
  test('AC1：自由推演/旧 mode=ab 降级边界、冷载隔离与双图懒分包网络实证', async ({ browser }) => {
    // 1. 裸 #/sandbox、旧 ?mode=ab 降级、通用标准陆图自由推演：零策略 DOM、零策略懒包、零 assets/relicIncome-*.js
    const ctx1 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page1 = await ctx1.newPage();
    const clean1 = watchPageErrors(page1);
    const reqs1: string[] = [];
    page1.on('request', (req) => reqs1.push(req.url()));

    await page1.goto('./#/sandbox');
    await expect(page1.locator('.cbo-layout')).toBeVisible();
    await expect(page1.getByTestId('sandbox-map-strategy')).toHaveCount(0);

    await page1.goto('./#/sandbox?mode=ab');
    await expect(page1.locator('.cbo-layout')).toBeVisible();
    await expect(page1.getByTestId('bo-legacy-notice')).toBeVisible();
    await expect(page1.getByTestId('sandbox-map-strategy')).toHaveCount(0);

    await page1.goto('./#/sandbox?v=1&civ=Franks&age=2&bld=101:1&prod=83:109:1,448:101:1');
    await expect(page1.locator('.cbo-result')).toBeVisible({ timeout: 20_000 });
    await expect(page1.getByTestId('sandbox-map-strategy')).toHaveCount(0);

    expect(reqs1.filter((u) => /SandboxMapStrategySlot|SandboxArabiaStrategyPanel|SandboxArenaStrategyPanel|\/assets\/relicIncome-/.test(u))).toEqual([]);
    clean1();
    await ctx1.close();

    // 2. 阿拉伯自由推演：折叠态零策略重包；展开后仅加载阿拉伯，仍零竞技场与零 relicIncome-*.js
    const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page2 = await ctx2.newPage();
    const clean2 = watchPageErrors(page2);
    const reqs2: string[] = [];
    page2.on('request', (req) => reqs2.push(req.url()));

    await page2.goto('./#/sandbox?v=1&map=arabia&civ=Franks&age=2&bld=101:1&prod=83:109:1,448:101:1');
    await expect(page2.getByTestId('sandbox-map-strategy')).toBeVisible({ timeout: 20_000 });
    await expect(page2.getByTestId('sbx-ms-toggle')).toHaveAttribute('aria-expanded', 'false');
    expect(reqs2.filter((u) => /SandboxArabiaStrategyPanel|SandboxArenaStrategyPanel|\/assets\/relicIncome-/.test(u))).toEqual([]);

    await page2.getByTestId('sbx-ms-toggle').click();
    await expect(page2.getByTestId('arabia-strategy-panel')).toBeVisible();
    expect(reqs2.some((u) => /SandboxArabiaStrategyPanel/.test(u))).toBe(true);
    expect(reqs2.filter((u) => /SandboxArenaStrategyPanel|\/assets\/relicIncome-/.test(u))).toEqual([]);
    clean2();
    await ctx2.close();

    // 3. 竞技场自由推演：折叠态零 Arena 与零 relicIncome-*.js；展开后按需加载唯一 assets/relicIncome-*.js
    const ctx3 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page3 = await ctx3.newPage();
    const clean3 = watchPageErrors(page3);
    const reqs3: string[] = [];
    page3.on('request', (req) => reqs3.push(req.url()));

    await page3.goto('./#/sandbox?v=1&map=arena&civ=Spanish&bld=101:2&prod=83:109:1,38:101:2');
    await expect(page3.getByTestId('sandbox-map-strategy')).toBeVisible({ timeout: 20_000 });
    expect(reqs3.filter((u) => /SandboxArenaStrategyPanel|\/assets\/relicIncome-/.test(u))).toEqual([]);

    await page3.getByTestId('sbx-ms-toggle').click();
    await expect(page3.getByTestId('arena-strategy-panel')).toBeVisible();
    await expect.poll(() => reqs3.filter((u) => /\/assets\/relicIncome-[^/]+\.js/.test(u)).length).toBe(1);
    clean3();
    await ctx3.close();
  });

  test('AC2：阿拉伯 1v1 行军窗口、阿兹特克无骑过滤与外部骚扰预设一键联动（含自由推演一次性定位不劫持）', async ({ page, openHash }) => {
    const tcTypical = fmtTiles(ARABIA_1V1.distances.ownTcToEnemyTcTiles.range.typical);
    const tcMax = fmtTiles(ARABIA_1V1.distances.ownTcToEnemyTcTiles.range.max);
    const relocTypical = fmtTiles(ARABIA_1V1.distances.mainGoldToSecondaryGoldTiles.range.typical);
    const sampleMatches = ARABIA_1V1.distances.ownTcToEnemyTcTiles.samples?.sampleMatchCount ?? 30;

    await openHash('/sandbox?v=1&map=arabia&civ=Franks&age=2&bld=101:1&prod=83:109:1,448:101:1', {
      ready: '[data-testid="sandbox-map-strategy"]',
      viewport: { width: 1280, height: 900 },
    });
    await expect(page.getByTestId('sbx-ms-summary')).toContainText(`${tcTypical} 格`);
    await expect(page.getByTestId('sbx-ms-summary')).toContainText(`${relocTypical} 格`);

    await page.getByTestId('sbx-ms-toggle').click();
    const arPanel = page.getByTestId('arabia-strategy-panel');
    await expect(arPanel).toBeVisible();
    await expect(arPanel).toContainText(`${sampleMatches} 局`);
    await expect(page.locator('main')).not.toContainText(/3 局|待 ≥ 30 局校准|17\.03–19\.42/);
    await expect(page.getByTestId('arabia-hidden-units')).toContainText('骑士须城堡时代解锁');
    await expect(page.getByTestId('arabia-scout-wiki-link')).toHaveAttribute('href', '#/unit/448');

    // 切局部参照时代至城堡：骑士显现；进入编辑态切布局档位至偏远并返方案后重算偏远双 TC 距离
    await arPanel.getByRole('radio', { name: '城堡' }).click();
    await expect(page.locator('[data-testid="arabia-travel-grid"] [data-unit-id="38"]')).toBeVisible();
    await page.getByTestId('sbx-edit-config-btn').click();
    await page.getByRole('radiogroup', { name: '布局档位' }).getByRole('radio', { name: '偏远' }).click();
    await page.getByTestId('sbx-return-plan-btn').click();
    await expect(page.getByTestId('sbx-ms-summary')).toContainText(`${tcMax} 格`);

    // 阿兹特克无骑过滤
    await openHash('/sandbox?v=1&map=arabia&civ=Aztecs&age=3', {
      ready: '[data-testid="sandbox-map-strategy"]',
      viewport: { width: 1280, height: 900 },
    });
    await ensureStrategyExpanded(page);
    await expect(page.getByTestId('arabia-hidden-units')).toContainText('阿兹特克科技树无骑士');
    await expect(page.getByTestId('arabia-scout-wiki-link')).toHaveAttribute('href', '#/unit/751');

    // 自由推演（P1-2）：点阿拉伯转次金联动自动展开编辑区与高级设置并激活预设；再返方案点查看不重复添加；后续手动折叠再展开不劫持焦点至骚扰区
    await openHash('/sandbox?v=1&civ=Franks&map=arabia&bld=101:2&prod=83:109:1,38:101:2', {
      ready: '[data-testid="sandbox-map-strategy"]',
      viewport: { width: 1280, height: 900 },
    });
    await ensureStrategyExpanded(page);
    await page.getByTestId('arabia-reloc-add-btn').click();
    await expect(page.getByTestId('cbo-adv-toggle')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('[data-harass-preset="gold-relocate-camp-1200"]')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('sbx-return-plan-btn').click();
    await expect(page.getByTestId('harass-receipt-strip')).toBeVisible();
    await ensureStrategyExpanded(page);
    await expect(page.getByTestId('arabia-reloc-view-btn')).toBeVisible();
    await page.getByTestId('arabia-reloc-view-btn').click();
    await expect(page.locator('[data-harass-preset="gold-relocate-camp-1200"]')).toHaveAttribute('aria-pressed', 'true');

    // 手动折叠再展开高级设置，焦点停留在折叠按钮而不被劫持至骚扰预设
    await page.getByTestId('cbo-adv-toggle').click();
    await expect(page.getByTestId('cbo-adv-toggle')).toHaveAttribute('aria-expanded', 'false');
    await page.getByTestId('cbo-adv-toggle').click();
    await expect(page.getByTestId('cbo-adv-toggle')).toHaveAttribute('aria-expanded', 'true');
    await page.waitForTimeout(100);
    const activeTestId = await page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? '');
    expect(activeTestId).toBe('cbo-adv-toggle');
  });

  test('AC3 + AC4：竞技场 4 主题、4 东亚 280/1904、4 跨工具真实水合与唯一 role="alert"', async ({ browser, page, openHash }) => {
    test.setTimeout(90_000);
    await openHash('/sandbox?v=1&map=arena&civ=Spanish&bld=101:2&prod=83:109:1,38:101:2', {
      ready: '[data-testid="sandbox-map-strategy"]',
      viewport: { width: 1280, height: 900 },
    });
    await page.getByTestId('sbx-ms-toggle').click();
    const panel = page.getByTestId('arena-strategy-panel');
    await expect(panel).toBeVisible();
    // 禁用原生 <select>
    await expect(panel.locator('select')).toHaveCount(0);

    // 射程 199 + 200 = 10 格，未侦察禁绿，非前向主金多局实测分位（零旧单局 525588965 / 18.46 / 13.42），浆果未采样
    await page.getByTestId('arena-rtech-200').click();
    await expect(page.getByTestId('arena-effective-range')).toContainText('10 格');
    await expect(panel.locator('[data-target-id="enemyGold"] [data-badge-tone]')).toHaveAttribute('data-badge-tone', 'warn');
    const backGoldNote = page.getByTestId('arena-backgold-sample');
    await expect(backGoldNote).toContainText('非前向主金实测分位');
    await expect(backGoldNote).toContainText('中位');
    await expect(backGoldNote).toContainText('P10–P90');
    const panelText = await panel.innerText();
    expect(panelText).not.toContain('13.42');
    expect(panelText).not.toContain('525588965');
    expect(panelText).not.toContain('18.46');
    await expect(panel.locator('[data-target-id="enemyBerries"]')).toContainText('距石墙净距尚未采样校准');

    // 对手拜占庭 -> Tab 2 守方墙血警示；对手匈奴 -> Tab 3 无神论警示
    const oppBtnId = await panel.locator('.sbx-ms-opp-field .cp-trigger').getAttribute('id');
    await pickCiv(page, `#${oppBtnId}`, 'Byzantines');
    await page.getByTestId('arena-tab-btn-breach').click();
    await expect(page.getByTestId('arena-defender-caveats')).toContainText('拜占庭');

    await pickCiv(page, `#${oppBtnId}`, 'Huns');
    await page.getByTestId('arena-tab-btn-relic').click();
    await expect(page.getByTestId('arena-relic-civ-notes')).toContainText('匈奴');

    // 真实点击 4 条跨工具目的地：construction、siege（石墙+城门）、relic-income
    const relicHref = (await page.getByTestId('arena-relic-tool-link').getAttribute('href'))!;
    expect(relicHref).not.toContain('map=');
    await page.getByTestId('arena-tab-btn-castle').click();
    const consHref = (await page.getByTestId('arena-construction-link').getAttribute('href'))!;
    expect(consHref).not.toContain('map=');
    await page.getByTestId('arena-tab-btn-breach').click();
    const siegeWallHref = (await page.getByTestId('arena-siege-wall-1258').getAttribute('href'))!;
    const siegeGateHref = (await page.getByTestId('arena-siege-gate-1258').getAttribute('href'))!;
    expect(siegeWallHref).toContain('bldg=117');
    expect(siegeGateHref).toContain('bldg=487');

    for (const dest of [consHref, siegeWallHref, siegeGateHref, relicHref]) {
      await page.goto(`./${dest}`);
      await expect(page.locator('main h1').first()).toBeVisible();
      await expect(page.getByRole('alert')).toHaveCount(0);
    }

    // 西西里 1665 城楼拍塔与切离自动回退
    await openHash('/sandbox?v=1&map=arena&civ=Sicilians&age=3', {
      ready: '[data-testid="sandbox-map-strategy"]',
      viewport: { width: 1280, height: 900 },
    });
    await ensureStrategyExpanded(page);
    await expect(page.getByTestId('arena-overlay-bldg-79')).toBeDisabled();
    await page.getByTestId('arena-overlay-bldg-1665').click();
    await page.getByTestId('arena-drop-mode-tower').click();
    await expect(page.getByTestId('arena-drop-ledger')).toContainText('城楼造价');
    await page.getByTestId('sbx-edit-config-btn').click();
    await pickCiv(page, '#bociv', 'Spanish');
    await page.getByTestId('sbx-return-plan-btn').click();
    await ensureStrategyExpanded(page);
    // 时代降级同步清理 rangeTechIds：帝王勾选护腕(201) -> 降回城堡 -> 再切帝王不自动复选
    const arenaAgeGroup = page.getByRole('radiogroup', { name: '竞技场策略参照时代' });
    await arenaAgeGroup.getByRole('radio', { name: '帝王' }).click();
    await page.getByTestId('arena-rtech-201').click();
    await expect(page.getByTestId('arena-rtech-201')).toHaveAttribute('aria-pressed', 'true');
    await arenaAgeGroup.getByRole('radio', { name: '城堡' }).click();
    await arenaAgeGroup.getByRole('radio', { name: '帝王' }).click();
    await expect(page.getByTestId('arena-rtech-201')).toHaveAttribute('aria-pressed', 'false');

    // 库曼封建：拍堡锁 + 拍塔可用 + 1,080 HP 锤墙 + 禁围圣物
    await openHash('/sandbox?v=1&map=arena&civ=Cumans&age=2&bld=101:1&prod=83:109:1,448:101:1', {
      ready: '[data-testid="sandbox-map-strategy"]',
      viewport: { width: 1280, height: 900 },
    });
    await ensureStrategyExpanded(page);
    await page.getByTestId('arena-tab-btn-castle').click();
    await page.getByTestId('arena-drop-mode-castle').click();
    await expect(page.getByTestId('arena-castle-feudal-lock')).toBeVisible();
    await expect(page.getByTestId('arena-construction-link')).toHaveCount(0);
    await page.getByTestId('arena-drop-mode-tower').click();
    await expect(page.getByTestId('arena-construction-link')).toBeVisible();
    await page.getByTestId('arena-tab-btn-breach').click();
    await expect(page.getByTestId('arena-tab-breach')).toContainText('1,080 HP');
    await expect(page.getByTestId('arena-siege-wall-1258')).toBeVisible();
    await page.getByTestId('arena-tab-btn-relic').click();
    await expect(page.getByTestId('arena-relic-wall-blocked')).toBeVisible();

    // 中国 4 东亚文明：完整展示 280 不可训虚线卡与 1904 规则未核实虚线卡且零 /siege 链
    await openHash('/sandbox?v=1&map=arena&civ=Chinese&age=3', {
      ready: '[data-testid="sandbox-map-strategy"]',
      viewport: { width: 1280, height: 900 },
    });
    await ensureStrategyExpanded(page);
    await page.getByTestId('arena-tab-btn-breach').click();
    const unv = page.getByTestId('arena-breach-unverified');
    await expect(unv.locator('[data-unit-id="280"][data-row-kind="mangonel_unavailable"]')).toContainText('本文明不可训练');
    await expect(unv.locator('[data-unit-id="1904"][data-row-kind="rocket_cart"]')).toContainText('规则未核实');
    await expect(unv.locator('a[href*="/siege"]')).toHaveCount(0);

    // 圣物分包失败 -> 单 alert + 重试恢复
    const ctxErr = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const pageErr = await ctxErr.newPage();
    let blockRelic = true;
    await pageErr.route(/\/assets\/relicIncome-[^/]+\.js(?:\?.*)?$/, (route) => (blockRelic ? route.abort() : route.continue()));
    await pageErr.goto('./#/sandbox?v=1&map=arena&civ=Franks&age=3');
    await expect(pageErr.getByTestId('sandbox-map-strategy')).toBeVisible({ timeout: 20_000 });
    await pageErr.getByTestId('sbx-ms-toggle').click();
    await pageErr.getByTestId('arena-tab-btn-relic').click();
    await expect(pageErr.getByTestId('arena-relic-error')).toHaveAttribute('role', 'alert');
    await expect(pageErr.getByRole('alert')).toHaveCount(1);

    // 放行并重试恢复
    blockRelic = false;
    await pageErr.getByTestId('arena-relic-retry').click();
    await expect(pageErr.getByTestId('arena-relic-income')).toContainText('900 金');
    await ctxErr.close();

    // 自由推演不可行 + 圣物失败组合：全页仍严格唯一 role="alert"（P1-4）
    const ctxCustomErr = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const pageCustomErr = await ctxCustomErr.newPage();
    await pageCustomErr.route(/\/assets\/relicIncome-[^/]+\.js(?:\?.*)?$/, (route) => route.abort());
    await pageCustomErr.goto('./#/sandbox?v=1&civ=Spanish&map=arena&age=2&bld=101:2&prod=83:109:1,448:101:2&ov=fv:14');
    await expect(pageCustomErr.locator('.cbo-result')).toBeVisible({ timeout: 25_000 });
    await expect(pageCustomErr.getByRole('alert')).toHaveCount(1);
    await pageCustomErr.getByTestId('sbx-ms-toggle').click();
    await pageCustomErr.getByTestId('arena-tab-btn-relic').click();
    await expect(pageCustomErr.getByTestId('arena-relic-error')).toHaveAttribute('role', 'status');
    await expect(pageCustomErr.getByRole('alert')).toHaveCount(1);
    await ctxCustomErr.close();
  });

  test('AC5 + AC6 + AC7：Generic 通用基线零坏链、URL 不可变、纯物理回跳 #/maps 与 1v1 严守', async ({ page, openHash }) => {
    await openHash('/sandbox?v=1&map=arena', {
      ready: '[data-testid="sandbox-map-strategy"]',
      viewport: { width: 1280, height: 900 },
    });
    const hashBefore = await page.evaluate(() => window.location.hash);
    await page.getByTestId('sbx-ms-toggle').click();
    const panel = page.getByTestId('arena-strategy-panel');
    await expect(page.getByTestId('sbx-ms-generic-note')).toBeVisible();
    await expect(page.getByTestId('arena-overlay-bldg-1665')).toBeDisabled();
    await page.getByTestId('arena-rtech-200').click();
    await expect(page.getByTestId('arena-effective-range')).toContainText('10 格');
    await expect(page.getByTestId('arena-construction-generic-hint')).toBeVisible();
    await page.getByTestId('arena-tab-btn-breach').click();
    for (const banned of [1744, 1746, 1904, 1907, 1942]) {
      await expect(panel.locator(`[data-unit-id="${banned}"]`)).toHaveCount(0);
    }
    const genSiegeHref = (await page.getByTestId('arena-siege-wall-1258').getAttribute('href'))!;
    expect(genSiegeHref).not.toContain('civ=');
    await page.getByTestId('arena-tab-btn-relic').click();
    await expect(page.getByTestId('arena-relic-generic-hint')).toBeVisible();
    await expect(page.getByTestId('arena-relic-wall-allowed')).toContainText('20 石');
    await page.getByTestId('arena-tab-btn-treecut').click();
    await expect(page.locator('[data-testid="arena-tab-treecut"] a[href*="/siege"]')).toHaveCount(0);
    // 全策略区零 civ=Generic，且所有局部操作零改写 URL
    await expect(panel.locator('a[href*="civ=Generic"]')).toHaveCount(0);
    expect(await page.evaluate(() => window.location.hash)).toBe(hashBefore);
    // 1v1 严守：无 2v2/3v3/4v4 切换
    await expect(page.getByRole('button', { name: /2v2|3v3|4v4/ })).toHaveCount(0);

    // 自由推演与旧 mode=ab 降级视图纯物理回跳 #/maps 均不含 civ=
    await openHash('/sandbox?civ=Franks&map=arena&tier=min', { ready: '[data-testid="build-map-env-bar"]' });
    await expect(page.locator('[data-testid="build-map-env-bar"] a[href*="/maps"]')).toHaveAttribute('href', '#/maps?map=arena&seed=min');

    await openHash('/sandbox?civ=Franks&map=arena&tier=min&herd=cow', { ready: '[data-testid="build-map-env-bar"]' });
    await expect(page.locator('[data-testid="build-map-env-bar"] a[href*="/maps"]')).toHaveAttribute('href', '#/maps?map=arena&seed=min&herd=cow');

    await openHash('/sandbox?mode=ab&v=1&civ=Franks&map=arena&tier=min&b_civ=Spanish&b_map=arabia&b_tier=max', {
      ready: '[data-testid="bo-legacy-notice"]',
    });
    await expect(page.locator('[data-testid="build-map-env-bar"] a[href*="/maps"]')).toHaveAttribute('href', '#/maps?map=arena&seed=min');
    await expect(page.getByTestId('sandbox-map-strategy')).toHaveCount(0);
  });

  test('AC9：1280/390/360 浅深双主题零溢出、不折行、44px 触控盒、配色隔离与 Axe WCAG 2A/2AA 零违规', async ({ page, openHash }) => {
    test.setTimeout(120_000);
    for (const [route, readySel, isArena] of [
      ['/sandbox?v=1&map=arabia&civ=Franks&age=2&bld=101:1&prod=83:109:1,448:101:1', '[data-testid="arabia-strategy-panel"]', false],
      ['/sandbox?v=1&map=arena&civ=Spanish&bld=101:2&prod=83:109:1,38:101:2', '[data-testid="arena-strategy-panel"]', true],
    ] as const) {
      for (const theme of ['light', 'dark'] as const) {
        for (const width of [1280, 390, 360] as const) {
          await openHash(route, { ready: '[data-testid="sandbox-map-strategy"]', viewport: { width, height: 844 } });
          await page.evaluate((t) => {
            document.documentElement.dataset.theme = t;
          }, theme);
          const toggle = page.getByTestId('sbx-ms-toggle');
          const box = await toggle.boundingBox();
          expect(box!.height, `${route} ${theme} ${width} toggle height`).toBeGreaterThanOrEqual(44);
          await ensureStrategyExpanded(page);
          await expect(page.locator(readySel)).toBeVisible();
          if (width === 1280) {
            const colors = await page.evaluate(() => {
              const shell = document.querySelector<HTMLElement>('[data-testid="sandbox-map-strategy"]');
              const physLink = document.querySelector<HTMLElement>('[data-testid="sbx-ms-physical-link"]');
              const probe = document.createElement('span');
              probe.style.color = 'var(--color-text)';
              document.body.appendChild(probe);
              const expectedText = getComputedStyle(probe).color;
              probe.style.color = 'var(--color-link)';
              const expectedLink = getComputedStyle(probe).color;
              probe.remove();
              return {
                shell: shell ? getComputedStyle(shell).color : '',
                physLink: physLink ? getComputedStyle(physLink).color : '',
                expectedText,
                expectedLink,
              };
            });
            expect(colors.shell, `${route} ${theme} shell text color`).toBe(colors.expectedText);
            expect(colors.shell, `${route} ${theme} shell not link blue`).not.toBe(colors.expectedLink);
            expect(colors.physLink, `${route} ${theme} phys link color`).toBe(colors.expectedLink);
          }
          await expectNoHorizontalOverflow(page);
          await expectNoWrappedNums(page, '[data-testid="sandbox-map-strategy"]');
          if (isArena && width === 360) {
            for (const tabId of ['castle', 'breach', 'relic', 'treecut'] as const) {
              await page.getByTestId(`arena-tab-btn-${tabId}`).click();
              await expect(page.getByTestId(`arena-tab-${tabId}`)).toBeVisible();
              await expectNoHorizontalOverflow(page);
              await expectNoWrappedNums(page, '[data-testid="sandbox-map-strategy"]');
            }
          }
          if (width === 1280 || width === 390) {
            const axe = await new AxeBuilder({ page }).include('[data-testid="sandbox-map-strategy"]').withTags(['wcag2a', 'wcag2aa']).analyze();
            expect(axe.violations, `${route} ${theme} ${width} axe`).toEqual([]);
          }
        }
      }
    }

    // 360px 窄屏专项巡检：中国（440/280/1904 三张虚线卡）与勃艮第（圣物产食胶囊）全 4 Tab 零溢出且虚线卡右框在容器内
    for (const civ of ['Chinese', 'Burgundians'] as const) {
      await openHash(`/sandbox?v=1&map=arena&civ=${civ}&age=3`, {
        ready: '[data-testid="sandbox-map-strategy"]',
        viewport: { width: 360, height: 844 },
      });
      await ensureStrategyExpanded(page);
      for (const tabId of ['castle', 'breach', 'relic', 'treecut'] as const) {
        await page.getByTestId(`arena-tab-btn-${tabId}`).click();
        await expect(page.getByTestId(`arena-tab-${tabId}`)).toBeVisible();
        await expectNoHorizontalOverflow(page);
        await expectNoWrappedNums(page, '[data-testid="sandbox-map-strategy"]');
        if (tabId === 'breach') {
          const bounds = await page.evaluate(() => {
            const slot = document.querySelector<HTMLElement>('[data-testid="sandbox-map-strategy"]');
            const slotRight = slot ? slot.getBoundingClientRect().right : 0;
            const cards = [...document.querySelectorAll<HTMLElement>('.sbx-arena-breach-card.is-dashed')];
            return { slotRight, cardRights: cards.map((c) => c.getBoundingClientRect().right) };
          });
          expect(bounds.cardRights.length).toBeGreaterThan(0);
          for (const right of bounds.cardRights) {
            expect(right, `${civ} 360px dashed card right <= slotRight`).toBeLessThanOrEqual(bounds.slotRight + 0.5);
          }
        }
      }
    }
  });
});
