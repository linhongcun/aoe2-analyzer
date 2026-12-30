/**
 * 圣物旧路由重定向契约（含大小写/尾斜线/32-33 位边界/4 类异常横幅）与生产圣物懒加载重试（issue 2626）。
 */
import { createHash } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { applyTheme, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, expectUnobscured44Targets, guardPage } from './fixtures';
import { openRoute } from './helpers/journey';
import { verifyMarketLedgerMobileLayout } from './helpers/production';

guardPage();

test('legacy /relic-income redirects: bare, normalized casing/slash, deterministic v=1, 32/33-char & 4 error banners', async ({ page }) => {
  // 1. 裸链、尾斜线与大小写变体一步直达造价与金流看板（绝不误入建筑 109）
  for (const path of ['/relic-income', '/relic-income/', '/RELIC-INCOME']) {
    await page.goto(`./#${path}`);
    await expect(page.getByTestId('dashboard-migration-banner')).toContainText('圣物收益已移至造价与金流看板');
    await expect.poll(() => new URL(page.url()).hash).toBe('#/dashboards/gold-and-cost');
    await expect(page.locator('.dash-fallback-banner')).toHaveCount(1);
    await expect(page.locator('#building')).toHaveCount(0);
  }
  // 关闭横幅后不残留，也不影响复制链接
  await page.getByTestId('dashboard-migration-banner').getByRole('button', { name: '关闭提示' }).click();
  await expect(page.getByTestId('dashboard-migration-banner')).toHaveCount(0);

  // 2. 看板 7 条示例产线全指 /production，并带战略深链（spanFull）
  const prodLinks = page.locator('#dash-econ-relic a[href^="#/production?"]');
  expect(await prodLinks.count()).toBeGreaterThanOrEqual(7);
  await expect(page.locator('a[href="#/strategy?map=arena&topic=relics"]')).toBeVisible();

  // 3. 确定性合法 v=1 书签（含印度斯坦大干道 + a1/a2/a3 静默忽略 + 32 位前导零）直达 /production
  await page.goto('./#/relic-income?v=1&civ=Hindustanis&count=2&minutes=10&target=0&gtr=1&atheism=one&a1=Aztecs&a2=Franks');
  await expect(page.getByTestId('production-transfer')).toContainText('圣物收益已移至持续生产');
  await expect.poll(() => new URL(page.url()).hash).toBe('#/production?civ=Hindustanis&age=3&sup=1&relics=2&ath=1&techs=506&gtr=1');
  await page.getByTestId('production-transfer').getByRole('button', { name: '知道了' }).click();
  await expect(page.getByTestId('production-transfer')).toHaveCount(0);

  const pad32 = '0'.repeat(31) + '2';
  await page.goto(`./#/relic-income?v=1&civ=Burgundians&count=${pad32}&minutes=10&target=0&gtr=0&atheism=none`);
  await expect.poll(() => new URL(page.url()).hash).toBe('#/production?civ=Burgundians&age=3&sup=1&relics=2');

  // 4. 33 位超长与 4 类不确定/越界/损坏书签回看板，严禁折算
  const pad33 = '0'.repeat(32) + '2';
  for (const [q, text] of [
    [`v=1&civ=Burgundians&count=${pad33}&minutes=10&target=0&gtr=0&atheism=none`, '圣物数量应为 0 至 20 件的整数'],
    ['v=1&civ=Burgundians&count=2&minutes=10&target=0&gtr=0&atheism=unknown', '无神论状态不确定'],
    ['v=1&civ=Burgundians&count=21&minutes=10&target=0&gtr=0&atheism=none', '圣物数量应为 0 至 20 件的整数'],
    ['v=1&civ=Burgundians&count=2&minutes=10&target=0&gtr=1&atheism=none', '大干道与文明不符'],
    ['v=2&civ=Burgundians&count=2&minutes=10&target=0&gtr=0&atheism=none', '参数无效或版本不受支持'],
  ] as const) {
    await page.goto(`./#/relic-income?${q}`);
    await expect(page.getByTestId('dashboard-migration-banner')).toContainText(text);
    await expect.poll(() => new URL(page.url()).hash).toBe('#/dashboards/gold-and-cost');
  }
});

test('production relic chunk fail/corrupt retry recovery', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 844 } });
  const page = await context.newPage();
  let mode: 'fail' | 'allow' = 'fail';
  await page.route(/\/assets\/relicIncome-[^/]+\.js(?:\?.*)?$/, (route) =>
    mode === 'fail' ? route.abort('failed') : route.continue(),
  );
  try {
    await page.goto('./#/production?civ=Burgundians&age=3&sup=1&relics=2');
    const retry = page.getByTestId('supply-relic-status').getByRole('button', { name: '重新加载圣物数据' });
    await expect(retry).toBeVisible();
    mode = 'allow';
    await retry.click();
    await expect(page.getByTestId('production-total')).toBeVisible();
  } finally {
    await context.close();
  }
});

test('/market 逐组成交明细：360/390 方向与数量同行且落在值列、1280 五列表格对照', async ({ page }) => {
  await verifyMarketLedgerMobileLayout(page, openRoute, expectNoHorizontalOverflow);
});

const ORIGINAL_16_RELIC_HREFS_SHA = '0dfad89f0bd1c43b2f991fefdfe2e457e066c60985f84e5066d0713ec7d7116e';
const RELIC_AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

test('gold-and-cost relic section: DOM order, 4 scopes, 16+1 links, focus & return (issue 2693)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 980 });
  await page.goto('./#/dashboards/gold-and-cost');
  await expect(page.locator('#dash-econ-relic .econ-relic-grid')).toBeVisible();
  await expect(page.locator('#dash-econ-three-relics [data-three-relic-id]')).toHaveCount(5);
  await expect(page.locator('#dash-econ-passive-gold [data-passive-gold-key]')).toHaveCount(4);

  // Real DOM order (not CSS order): 3-relics -> civ grid -> passive gold
  const order = await page.evaluate(() => {
    const a = document.getElementById('dash-econ-three-relics')!;
    const b = document.querySelector('#dash-econ-relic .econ-relic-grid')!;
    const c = document.getElementById('dash-econ-passive-gold')!;
    return {
      threeBeforeGrid: Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING),
      gridBeforePassive: Boolean(b.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING),
      threeIds: [...document.querySelectorAll('#dash-econ-three-relics [data-three-relic-id]')].map((el) => el.getAttribute('data-three-relic-id')),
      passiveKeys: [...document.querySelectorAll('#dash-econ-passive-gold [data-passive-gold-key]')].map((el) => el.getAttribute('data-passive-gold-key')),
    };
  });
  expect(order.threeBeforeGrid).toBe(true);
  expect(order.gridBeforePassive).toBe(true);
  expect(order.threeIds).toEqual(['romans-scorpion', 'burgundians-hc', 'poles-cavalier', 'varangians-guard', 'varangians-hersir-joint']);
  expect(order.passiveKeys).toEqual(['feitoria', 'varangian-trap', 'paper-money', 'vineyards']);

  // Zero stale positional/input copy & explicit read-only premises
  const sectionText = await page.locator('#dash-econ-relic').innerText();
  expect(sectionText).not.toContain('填写的数量');
  expect(sectionText).not.toContain('左栏');
  expect(sectionText).not.toContain('右栏');
  expect(sectionText).not.toContain('左侧');
  expect(sectionText).toContain('不拿单位单价直比 90');
  expect(sectionText).toContain('敌方无神论');
  expect(sectionText).toContain('亚美尼亚');
  expect(sectionText).toContain('不会额外再加 1 件');
  expect(sectionText).toContain('团战商路另列 7 项固定机制');
  expect(sectionText).toContain('10 分钟共 600 金 + 400 食');
  expect(sectionText).toContain('骆驼兵');

  // Burgundians dual rows + joint supply isolation (including verdict inline spacing)
  expect(await page.locator('[data-three-relic-id="romans-scorpion"] .er-verdict').innerText()).toBe('1 座可覆盖');
  expect(await page.locator('[data-three-relic-id="varangians-hersir-joint"] .er-verdict').innerText()).toBe('纯 3 件不够');
  const burgText = await page.locator('[data-three-relic-id="burgundians-hc"]').innerText();
  for (const snippet of ['88.24 金/分', '余 +1.76 金/分', '117.35 金/分', '缺 −25.63 金/分', '开征招已计葡萄园副产 +1.72 金/分', '60 食/分', '2 名葡萄园农夫']) {
    expect(burgText, snippet).toContain(snippet);
  }
  const jointText = await page.locator('[data-three-relic-id="varangians-hersir-joint"]').innerText();
  for (const snippet of ['纯 3 件不够', '190.83 金/分', '41 艘养鱼场渔船', '41 供给人口', '约 4.6 名养鱼场续建伐木工']) {
    expect(jointText, snippet).toContain(snippet);
  }

  // Exact 16 original hrefs byte-identical (SHA-256) + 1 custom entry = 17 links
  const allLinks = await page.locator('#dash-econ-relic a[href^="#/production?"]').evaluateAll((els) =>
    els.map((el) => ({
      href: el.getAttribute('href')!,
      key: el.getAttribute('data-dash-return-key') ?? '',
    })),
  );
  expect(allLinks).toHaveLength(17);
  expect(new Set(allLinks.map((l) => l.key)).size).toBe(17);
  expect(allLinks.filter((l) => l.key === 'relic:custom').map((l) => l.href)).toEqual(['#/production?sup=1&relics=3']);
  const original16 = allLinks
    .filter((l) => l.key !== 'relic:custom')
    .map((l) => l.href)
    .sort((a, b) => Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8')));
  expect(original16).toHaveLength(16);
  expect(createHash('sha256').update(original16.join('\n'), 'utf8').digest('hex')).toBe(ORIGINAL_16_RELIC_HREFS_SHA);

  // Page-internal jump button focuses civ heading below topbar, URL unchanged, next Tab lands on Aztecs
  const beforeUrl = page.url();
  await page.getByRole('button', { name: '文明收益与加攻' }).click();
  await expect(page.locator('#dash-econ-civ-relics-title')).toBeFocused();
  expect(page.url()).toBe(beforeUrl);
  const civHeadingPos = await page.evaluate(() => {
    const h = document.getElementById('dash-econ-civ-relics-title')!.getBoundingClientRect();
    const topbar = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
    return { top: h.top, topbar };
  });
  expect(civHeadingPos.top).toBeGreaterThanOrEqual(civHeadingPos.topbar + 8);
  await page.keyboard.press('Tab');
  await expect(page.locator('[data-dash-return-key="relic:sample:Aztecs"]')).toBeFocused();

  // Round-trip: custom entry -> verify 0 / 20 / 3 & atheism toggle (15 金/分) -> return to origin link
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator('[data-dash-return-key="relic:custom"]').click();
  await expect.poll(() => new URL(page.url()).hash).toBe('#/production?sup=1&relics=3');
  const relicInput = page.getByRole('textbox', { name: '圣物数量' });
  await expect(relicInput).toBeVisible();
  await expect(relicInput).toHaveValue('3');
  await relicInput.fill('0');
  await expect(relicInput).toHaveValue('0');
  await relicInput.fill('20');
  await expect(relicInput).toHaveValue('20');
  await relicInput.fill('3');
  await expect(relicInput).toHaveValue('3');
  const atheismSelect = page.getByLabel('敌方匈奴无神论');
  await atheismSelect.selectOption('one');
  await expect(page.locator('#production-supply-body')).toContainText('15 金/分');
  await atheismSelect.selectOption('none');
  await page.goBack();
  await expect.poll(() => new URL(page.url()).hash).toBe('#/dashboards/gold-and-cost');
  await expect(page.locator('[data-dash-return-key="relic:custom"]')).toBeFocused();

  // Round-trip: Burgundians 3-relic imperial HC & 2-relic castle sample restore distinct origin links
  for (const [key, expectedHashPart] of [
    ['relic:burgundians-hc', 'age=4&walk=3&farm=1'],
    ['relic:sample:Burgundians', 'age=3&sup=1&relics=2&rows=38%3A101%3A1'],
  ] as const) {
    const link = page.locator(`[data-dash-return-key="${key}"]`);
    await link.scrollIntoViewIfNeeded();
    await link.click();
    await expect.poll(() => new URL(page.url()).hash).toContain(expectedHashPart);
    await page.goBack();
    await expect.poll(() => new URL(page.url()).hash).toBe('#/dashboards/gold-and-cost');
    await expect(page.locator(`[data-dash-return-key="${key}"]`)).toBeFocused();
  }
});

test('gold-and-cost relic section: positions, 44px targets, no wrap & Axe across 4 viewports x 2 themes (issue 2693)', async ({ page }) => {
  const baselines = [
    { vp: { width: 1440, height: 980 }, maxThree: 1312, maxFirst: 1446, maxBurg: 1650 },
    { vp: { width: 1280, height: 900 }, maxThree: 1312, maxFirst: 1446, maxBurg: 1650 },
    { vp: { width: 390, height: 844 }, maxThree: 2757, maxFirst: 2948, maxBurg: 3464 },
    { vp: { width: 360, height: 800 }, maxThree: 2818, maxFirst: 3033, maxBurg: 3548 },
  ] as const;

  for (const { vp, maxThree, maxFirst, maxBurg } of baselines) {
    await page.setViewportSize(vp);
    await page.goto('./#/dashboards/gold-and-cost');
    await expect(page.locator('#dash-econ-relic .econ-relic-grid')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);

    for (const theme of ['light', 'dark'] as const) {
      await applyTheme(page, theme);
      await page.evaluate(() => Promise.all(document.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {}))));
      await page.evaluate(() => window.scrollTo(0, 0));
      const pos = await page.evaluate(() => {
        const topOf = (sel: string) => Math.round(document.querySelector(sel)!.getBoundingClientRect().top + window.scrollY);
        return {
          q: topOf('#dash-econ-relic'),
          three: topOf('#dash-econ-three-relics'),
          first: topOf('[data-three-relic-id="romans-scorpion"]'),
          burg: topOf('[data-three-relic-id="burgundians-hc"]'),
        };
      });
      expect(pos.three, `three@${vp.width}-${theme}`).toBeLessThan(maxThree);
      expect(pos.first, `first@${vp.width}-${theme}`).toBeLessThan(maxFirst);
      expect(pos.burg, `burg@${vp.width}-${theme}`).toBeLessThan(maxBurg);

      await expectNoHorizontalOverflow(page, `overflow@${vp.width}-${theme}`);
      await expectNoWrappedNums(page, '#dashboard', `wrappedNums@${vp.width}-${theme}`);
      await expectUnobscured44Targets(page.locator('#dash-econ-relic :is(a, button)'), `targets44@${vp.width}-${theme}`);
      await expectAxeClean(page, { include: '#dashboard', tags: RELIC_AXE_TAGS, label: `axe@${vp.width}-${theme}` });
    }
  }
});

test('gold-and-cost relic section: independent pending/error/retry for relicIncome and trees (issue 2693)', async ({ browser }) => {
  // 1) relicIncome hold -> single busy -> abort -> single alert -> Enter retry focuses heading & recovers
  const ctx1 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const p1 = await ctx1.newPage();
  let mode: 'hold-fail' | 'allow' = 'hold-fail';
  let relicHits = 0;
  let treeHits = 0;
  let releaseRelic!: () => void;
  const relicHeld = new Promise<void>((res) => (releaseRelic = res));
  await p1.route(/\/assets\/relicIncome-[^/]+\.js(?:\?.*)?$/, async (route) => {
    relicHits += 1;
    if (mode === 'hold-fail') {
      await relicHeld;
      await route.abort('failed');
    } else {
      await route.continue();
    }
  });
  await p1.route(/\/assets\/trees-[^/]+\.js(?:\?.*)?$/, async (route) => {
    treeHits += 1;
    await route.continue();
  });
  try {
    await p1.goto('./#/dashboards/gold-and-cost');
    await expect.poll(() => relicHits).toBe(1);
    await expect(p1.locator('#dash-econ-relic .econ-loading[aria-busy="true"]')).toHaveCount(1);
    await expect(p1.locator('#dash-econ-relic .econ-relic-grid')).toHaveCount(0);
    await expect(p1.getByRole('button', { name: '文明收益与加攻' })).toHaveCount(0);
    await expect(p1.locator('[data-dash-return-key="relic:custom"]')).toBeVisible();
    await expect(p1.locator('#dash-econ-passive-gold [data-passive-gold-key]')).toHaveCount(4);

    releaseRelic();
    await expect(p1.locator('#dash-econ-relic [role="alert"]')).toHaveCount(1);
    await expect(p1.locator('#dash-econ-relic [role="alert"]')).toContainText('圣物收益 · 读取失败');
    await expect(p1.locator('#dash-econ-passive-gold [data-passive-gold-key]')).toHaveCount(4);
    await expect(p1.locator('#dash-econ-trade li.econ-trade-card')).toHaveCount(7);

    mode = 'allow';
    const retryBtn = p1.locator('#dash-econ-relic').getByRole('button', { name: '重新加载' });
    await retryBtn.focus();
    await p1.keyboard.press('Enter');
    await expect(p1.locator('#dash-econ-three-relics-title')).toBeFocused();
    await expect(p1.locator('#dash-econ-relic .econ-relic-grid')).toBeVisible();
    await expect(p1.locator('#dash-econ-three-relics [data-three-relic-id]')).toHaveCount(5);
    await expect(p1.getByRole('button', { name: '文明收益与加攻' })).toBeVisible();
    expect(relicHits).toBe(2);
    expect(treeHits).toBe(1);
  } finally {
    releaseRelic();
    await ctx1.close();
  }

  // 2) trees abort keeps 1/2-relic & Lithuanian links (7) readable and recovers on retry
  const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 980 } });
  const p2 = await ctx2.newPage();
  let failTrees = true;
  await p2.route(/\/assets\/trees-[^/]+\.js(?:\?.*)?$/, (route) => (failTrees ? route.abort('failed') : route.continue()));
  try {
    await p2.goto('./#/dashboards/gold-and-cost');
    await expect(p2.locator('#dash-econ-relic .econ-relic-grid')).toBeVisible();
    await expect(p2.locator('#dash-econ-relic [role="alert"]')).toHaveCount(2);
    await expect(p2.locator('#dash-econ-relic .econ-relic-grid a[href^="#/production?"]')).toHaveCount(7);
    await expect(p2.locator('#dash-econ-trade tbody tr')).toHaveCount(7);

    failTrees = false;
    await p2.locator('#dash-econ-three-relics').getByRole('button', { name: '重新加载' }).click();
    await expect(p2.locator('#dash-econ-three-relics [data-three-relic-id]')).toHaveCount(5);
    await expect(p2.locator('#dash-econ-passive-gold [data-passive-gold-key]')).toHaveCount(4);
  } finally {
    await ctx2.close();
  }
});
