import type { MarketConfig, MarketPlan } from '../../src/domain/market';
import type { Page } from './fixtures';
import { expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, expectUnobscured44Targets } from './fixtures';
import { hashParams, pickAge, pickCiv, test } from './fixtures';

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
type PlanPatch = Omit<Partial<MarketPlan>, 'stock' | 'base'> & { stock?: Partial<MarketPlan['stock']>; base?: Partial<MarketPlan['base']> };
function patchPlan(plan: MarketPlan, patch: PlanPatch): MarketPlan {
  return { ...plan, ...patch, stock: { ...plan.stock, ...patch.stock }, base: { ...plan.base, ...patch.base } };
}
function marketHash(editA: PlanPatch = {}, editB: PlanPatch = {}): string {
  const config: MarketConfig = { plans: [defaultMarketPlan(), defaultMarketPlan()] };
  config.plans[0] = patchPlan(config.plans[0], editA);
  config.plans[1] = patchPlan(config.plans[1], editB);
  return '/market?' + new URLSearchParams({ v: '1', state: JSON.stringify(config) }).toString();
}
const readMarketPlans = async (page: Page): Promise<[MarketPlan, MarketPlan]> => (JSON.parse(hashParams(page).get('state')!) as MarketConfig).plans;

test('经济科技收益（#214）：回本估算、分享往返、0 村民边界、字段报错校验与坏链拦截', async ({ page, context, openHash }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openHash('/eco-payoff', { ready: '[data-testid="eco-balance"]', viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('eco-balance')).toContainText('从现在起约');

  await page.getByRole('textbox', { name: '木材村民数', exact: true }).fill('17');
  await page.getByRole('textbox', { name: '观察时长', exact: true }).fill('8.5');
  await page.getByRole('checkbox', { name: '已有独轮推车', exact: true }).check();
  const gain = await page.getByTestId('eco-gain-Wood').textContent();

  await page.getByRole('button', { name: '复制方案链接', exact: true }).click();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toContain('/eco-payoff?');
  await page.goto(link);
  await expect(page.getByRole('textbox', { name: '木材村民数', exact: true })).toHaveValue('17');
  await expect(page.getByTestId('eco-gain-Wood')).toHaveText(gain!);

  // 边界值与非法输入校验
  await page.getByRole('textbox', { name: '木材村民数', exact: true }).fill('0');
  await expect(page.getByTestId('eco-balance')).toContainText('无有限平衡时间');
  await page.getByRole('textbox', { name: '木材村民数', exact: true }).fill('-1');
  await expect(page.getByRole('alert')).toContainText('村民数须为');
  await expect(page.getByTestId('eco-balance')).toHaveCount(0);

  await openHash('/eco-payoff?target=no&age=2&age=3', { ready: '.eco-errors' });
  await expect(page.getByRole('alert')).toContainText('链接参数');
  await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeDisabled();
});

test('市场买卖预算（#215）：顺序失败提示、A/B 双方案萨拉森 5% 税率、分享往返、行会与坏链重置', async ({ page, context, openHash }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openHash('/market', { ready: '[data-testid="market-summary-0"]', viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('market-summary-0')).toContainText('全部成交');

  // 上移导致库存不足报错 -> 恢复 -> 复制到 B 切萨拉森（5% 锁定行会）-> 分享还原
  await page.getByRole('button', { name: '上移第 2 单', exact: true }).click();
  await expect(page.getByTestId('market-failure')).toContainText('第 1 单第 1 组未成交');
  await page.getByRole('button', { name: '下移第 1 单', exact: true }).click();
  await expect(page.getByTestId('market-failure')).toHaveCount(0);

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
  await pickCiv(page, '#market-civ-b', 'Saracens');
  await expect(page.getByRole('checkbox', { name: /已研究行会/ })).toBeDisabled();
  await expect(page.getByTestId('market-summary-1')).toContainText('5%');
  await page.getByRole('spinbutton', { name: '黄金库存', exact: true }).fill('200');
  await page.getByRole('button', { name: '复制两份方案链接' }).click();
  const url = await page.evaluate(() => navigator.clipboard.readText());
  await page.goto(url);
  await page.getByRole('button', { name: '编辑方案 B', exact: true }).click();
  await expect(page.locator('#market-civ-b')).toHaveAttribute('data-value', 'Saracens');
  await expect(page.getByRole('spinbutton', { name: '黄金库存', exact: true })).toHaveValue('200');

  // 坏链拦截与重置
  await openHash('/market?v=2&state=bad', { ready: '[role="alert"]' });
  await expect(page.getByRole('alert')).toContainText('方案链接无效');
  await page.getByRole('button', { name: '重置两案', exact: true }).click();
  await expect(page.getByTestId('market-result')).toBeVisible();
});

test('#2306 市场三视口双主题四种覆盖组合就地撤销、焦点与 Axe', async ({ page, openHash }) => {
  const sellStone = { resource: 'Stone' as const, direction: 'sell' as const, lots: '2' };
  const buyFood = { resource: 'Food' as const, direction: 'buy' as const, lots: '1' };
  const planA = { civ: 'Saracens', stock: { Gold: '150' }, orders: [sellStone, buyFood] };
  const planB = {
    civ: 'Hindustanis',
    unique: true,
    stock: { Food: '500', Wood: '100', Gold: '777', Stone: '300' },
    orders: [
      { resource: 'Wood' as const, direction: 'buy' as const, lots: '2' },
      { resource: 'Stone' as const, direction: 'sell' as const, lots: '1' },
      { resource: 'Food' as const, direction: 'buy' as const, lots: '3' },
    ],
  };
  const letter = (index: number) => (index === 0 ? 'A' : 'B');
  for (const viewport of [
    { width: 360, height: 800 },
    { width: 390, height: 844 },
    { width: 1280, height: 900 },
  ]) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash(marketHash(planA, planB), { ready: '[data-testid="market-summary-0"]', viewport, theme });
      for (const [step, packed] of [0, 2, 3, 1].entries()) {
        const edit = packed >> 1;
        const source = packed & 1;
        const target = source === 0 ? 1 : 0;
        await page.getByRole('button', { name: `编辑方案 ${letter(edit)}`, exact: true }).click();
        const before = await readMarketPlans(page);
        await page.getByRole('button', { name: `用 ${letter(source)} 覆盖 ${letter(target)}`, exact: true }).click();
        const feedback = page.locator('#market-feedback-text');
        await expect(feedback).toContainText(`${letter(source)} 已保留，${letter(target)} 已被覆盖。`);
        await expect(feedback).toContainText(`正在编辑 ${letter(edit)}。修改后将无法撤销。`);
        await expect(page.locator(`#market-edit-${edit === 0 ? 'a' : 'b'}`)).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('#market-undo')).toBeFocused();
        await expect(page.locator('.market-summary')).toHaveCount(1);
        await expect(page.locator(`#market-summary-${edit}`)).toHaveText('A、B 相同');
        if (step === 0) {
          const box = await page.locator('#market-undo').boundingBox();
          expect([box!.width, box!.height].every((size) => size >= 44)).toBe(true);
          await expectNoHorizontalOverflow(page, `市场撤销 ${viewport.width} ${theme}`);
          await expectAxeClean(page, { include: 'main', tags: AXE_TAGS, label: `市场撤销 ${viewport.width} ${theme}` });
        }
        await page.locator('#market-undo').click();
        await expect(page.locator('.market-summary')).toHaveCount(2);
        await expect(feedback).toContainText(`已恢复方案 ${letter(target)}。`);
        await expect(page.locator('#market-feedback-text')).toBeFocused();
        await expect(await readMarketPlans(page)).toEqual(before);
        await expect(page.getByRole('button', { name: `用 ${letter(source)} 覆盖 ${letter(target)}`, exact: true })).toBeEnabled();
      }
    }
  }
});

test('#2306 市场缺失原单回退文明、重置撤销还原折叠态与写入失效', async ({ page, openHash }) => {
  const orders = [
    { resource: 'Stone' as const, direction: 'sell' as const, lots: '1' },
    { resource: 'Food' as const, direction: 'buy' as const, lots: '1' },
    { resource: 'Wood' as const, direction: 'sell' as const, lots: '3' },
  ];
  await openHash(marketHash({}, { stock: { Gold: '777' }, orders }), {
    ready: '[data-testid="market-summary-0"]',
    viewport: { width: 390, height: 844 },
    theme: 'dark',
  });
  await page.getByRole('button', { name: '编辑方案 B', exact: true }).click();
  await page.locator('#market-order-b-3-lots').fill('4');
  await page.getByRole('button', { name: '用 A 覆盖 B', exact: true }).click();
  await expect(page.locator('#market-edit-b')).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '返回编辑 B', exact: true }).click();
  await expect(page.locator('#market-civ-b')).toBeFocused();
  await page.locator('#market-undo').click();
  await expect(page.locator('#market-order-b-3-lots')).toHaveValue('4');
  await page.getByRole('button', { name: '看 B 明细', exact: true }).click();
  await page.getByRole('button', { name: '返回编辑 B', exact: true }).click();
  await expect(page.locator('#market-order-b-3-lots')).toBeFocused();

  await page.locator('summary').filter({ hasText: '手续费前基价' }).click();
  await page.locator('#market-base-b-food').fill('112');
  const beforeReset = await readMarketPlans(page);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.getByRole('button', { name: '重置两案', exact: true }).click();
  await expect(page.locator('#market-feedback-text')).toContainText('两案已恢复默认条件。');
  await expect(page.locator('#market-undo')).toBeFocused();
  await page.locator('#market-undo').click();
  await expect(await readMarketPlans(page)).toEqual(beforeReset);
  await expect(page.locator('#market-edit-b')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.market-base')).toHaveJSProperty('open', true);
  await expect(page.locator('#market-base-b-food')).toHaveValue('112');

  await page.getByRole('button', { name: '用 B 覆盖 A', exact: true }).click();
  await page.locator('#market-stock-b-food').fill('5');
  await expect(page.locator('#market-undo')).toHaveCount(0);
  await page.getByRole('button', { name: '用 B 覆盖 A', exact: true }).click();
  await page.locator('#market-dismiss').click();
  await expect(page.locator('#market-undo')).toHaveCount(0);
  await expect(page.locator('#market-edit-b')).toBeFocused();
});

test('#2306 手机中段滚动重置整条反馈完整可见', async ({ page, openHash }) => {
  for (const viewport of [
    { width: 360, height: 800 },
    { width: 390, height: 844 },
  ]) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash('/market', { ready: '[data-testid="market-summary-0"]', viewport, theme });
      await page.locator('#market-stock-a-wood').fill('1');
      await page.evaluate(() => window.scrollTo(0, 400));
      expect(await page.evaluate(() => window.scrollY)).toBe(400);
      await page.getByRole('button', { name: '重置两案', exact: true }).click();
      await expect(page.locator('#market-undo')).toBeFocused();
      await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      const metrics = await page.evaluate(() => {
        const feedback = document.getElementById('market-feedback')!.getBoundingClientRect();
        const topbarBottom = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
        const top = Math.max(0, topbarBottom) + 12;
        const dock = document.querySelector('.tool-head-actions')?.getBoundingClientRect();
        const bottom = Math.min(window.innerHeight - 12, (dock?.top ?? window.innerHeight) - 12);
        return { top: feedback.top, bottom: feedback.bottom, safeTop: top, safeBottom: bottom, scrollY: window.scrollY };
      });
      expect(metrics.top, `${viewport.width} ${theme} 反馈顶边`).toBeGreaterThanOrEqual(metrics.safeTop);
      expect(metrics.bottom, `${viewport.width} ${theme} 反馈底边`).toBeLessThanOrEqual(metrics.safeBottom);
    }
  }
});

test('#2306 市场草稿恢复、只读保留、写入失效与外链边界', async ({ page, context, openHash }) => {
  test.setTimeout(60_000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(() => {
    const w = window as unknown as { settle?: () => void };
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: () =>
          new Promise<void>((resolve) => {
            w.settle = resolve;
          }),
      },
    });
  });
  const richOrders = [
    { resource: 'Stone' as const, direction: 'sell' as const, lots: '30' },
    { resource: 'Food' as const, direction: 'buy' as const, lots: '1' },
  ];
  const richA = { stock: { Stone: '3000', Gold: '150', Wood: '1' }, orders: richOrders };
  const draftB = { stock: { Gold: '' } };
  const draftHash = marketHash(richA, draftB);
  const openFresh = async (hash: string) => {
    await openHash(hash, { ready: '[data-testid="market-summary-0"]' });
    await page.reload();
    await expect(page.locator('[data-testid="market-summary-0"]')).toBeVisible();
  };
  const armOverwrite = async () => {
    await page.getByRole('button', { name: '用 A 覆盖 B', exact: true }).click();
    await expect(page.locator('#market-undo')).toBeFocused();
  };

  await openFresh(draftHash);
  await page.getByRole('button', { name: '编辑方案 B', exact: true }).click();
  const replaceNote = page.locator('.market-copy-direction.is-replace');
  const replaceNoteBox = await replaceNote.boundingBox();
  await page.mouse.click(replaceNoteBox!.x + replaceNoteBox!.width / 2, replaceNoteBox!.y + replaceNoteBox!.height / 2);
  await expect(page.locator('#market-undo')).toBeFocused();
  await page.locator('#market-undo').click();
  await expect(page.locator('#market-stock-b-gold')).toHaveValue('');
  await expect(page.getByTestId('market-errors-1')).toBeVisible();
  await expect(page.getByTestId('market-summary-0')).toBeVisible();
  await expect(page.getByRole('button', { name: '用 A 覆盖 B', exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: '用 B 覆盖 A', exact: true })).toBeDisabled();

  await armOverwrite();
  await page.getByRole('button', { name: '编辑方案 A', exact: true }).click();
  await page.getByRole('button', { name: '编辑方案 B', exact: true }).click();
  await page.locator('.market-base summary').click();
  await page.locator('.market-base summary').click();
  await page.getByRole('button', { name: '看 B 明细', exact: true }).click();
  await page.getByRole('button', { name: '下一页', exact: true }).click();
  await expect(page.locator('.market-pagination')).toContainText('2 / 2 页');
  await page.getByRole('button', { name: '返回编辑 B', exact: true }).click();
  await page.getByRole('button', { name: '复制两份方案链接', exact: true }).click();
  await page.waitForTimeout(100);
  await page.evaluate(() => (window as unknown as { settle?: () => void }).settle?.());
  await expect(page.locator('#market-undo')).toBeVisible();
  await page.waitForTimeout(10_500);
  await expect(page.locator('#market-undo')).toBeVisible();
  await page.locator('#market-undo').click();
  await expect(page.locator('#market-feedback-text')).toContainText('已恢复方案 B。');

  const writeCases: Array<[string, () => Promise<void>, string?]> = [
    ['文明', async () => pickCiv(page, '#market-civ-a', 'Franks')],
    ['行会', async () => page.getByRole('checkbox', { name: /已研究行会/ }).click()],
    ['特色科技', async () => page.getByRole('checkbox', { name: /已研究大干道/ }).click(), marketHash({ ...richA, civ: 'Hindustanis' }, draftB)],
    ['库存', async () => page.locator('#market-stock-a-food').fill('5')],
    [
      '基价',
      async () => {
        await page.locator('.market-base summary').click();
        await page.locator('#market-base-a-food').fill('112');
      },
    ],
    [
      '恢复初始行情',
      async () => {
        await page.locator('.market-base summary').click();
        await page.getByRole('button', { name: '恢复本案初始行情', exact: true }).click();
      },
    ],
    ['添加交易', async () => page.locator('#market-add-a').click()],
    ['订单方向', async () => page.locator('#market-order-a-1-direction').selectOption('buy')],
    ['订单资源', async () => page.locator('#market-order-a-1-resource').selectOption('Wood')],
    ['订单组数', async () => page.locator('#market-order-a-1-lots').fill('2')],
    ['订单调序', async () => page.getByRole('button', { name: '下移第 1 单', exact: true }).click()],
    ['订单删除', async () => page.getByRole('button', { name: '删除第 1 单', exact: true }).click()],
  ];
  for (const [name, mutate, hash] of writeCases) {
    await openFresh(hash ?? draftHash);
    await armOverwrite();
    await mutate();
    await expect(page.locator('#market-undo'), name).toHaveCount(0);
  }

  await openFresh(draftHash);
  await armOverwrite();
  const overwritten = await readMarketPlans(page);
  await page.getByRole('button', { name: '重置两案', exact: true }).click();
  await expect(page.locator('#market-feedback-text')).toContainText('两案已恢复默认条件。');
  await page.locator('#market-undo').click();
  await expect(await readMarketPlans(page)).toEqual(overwritten);

  await openFresh(draftHash);
  await armOverwrite();
  await page.getByRole('button', { name: '重置两案', exact: true }).click();
  await expect(page.locator('#market-undo')).toBeVisible();
  await page.getByRole('button', { name: '重置两案', exact: true }).click();
  await expect(page.locator('#market-undo')).toHaveCount(0);
  await expect(page.locator('#market-civ-a')).toBeFocused();

  await openFresh(draftHash);
  await armOverwrite();
  const sharedUrl = page.url();
  const reopened = await context.newPage();
  await reopened.goto(sharedUrl);
  await expect(reopened.locator('.market-summary')).toHaveCount(1);
  await expect(reopened.locator('[data-testid="market-summary-0"]')).toBeVisible();
  await expect(reopened.locator('#market-undo')).toHaveCount(0);
  await reopened.close();
  await page.locator('.market-page').getByRole('link', { name: '圣物收益', exact: true }).click();
  await expect(page.locator('[data-testid="relic-rate-Gold"]')).toBeVisible();
  await page.goBack();
  await expect(page.locator('[data-testid="market-summary-0"]')).toBeVisible();
  await expect(page.locator('#market-undo')).toHaveCount(0);

  await openFresh(draftHash);
  await armOverwrite();
  await page.getByRole('button', { name: '复制两份方案链接', exact: true }).click();
  await page.waitForTimeout(100);
  await page.locator('#market-stock-a-food').fill('5');
  await expect(page.locator('#market-undo')).toHaveCount(0);
  await page.evaluate(() => (window as unknown as { settle?: () => void }).settle?.());
  await page.waitForTimeout(100);
  await expect(page.getByText('方案链接已复制，包含两份方案、库存与交易顺序。')).toHaveCount(0);
});

test('市场同条件合并单卡：展开收合、反例护栏、逐案修错与四类有效态手机跳转', async ({ page, openHash }) => {
  test.setTimeout(60_000);
  const o = (direction: 'buy' | 'sell', resource: 'Food' | 'Wood' | 'Stone', lots: string) => ({ direction, resource, lots });
  const [cards, sub, ready] = [page.locator('.market-summary'), page.locator('.market-compare .market-section-head p'), '.market-summary'];
  const btn = (name: string) => page.getByRole('button', { name, exact: true });
  const merged = async (i: 0 | 1, text?: string) => {
    const l = i ? 'B' : 'A';
    await Promise.all([expect(cards).toHaveCount(1), expect(page.locator(`#market-summary-${i}`)).toHaveText('A、B 相同')]);
    await Promise.all([expect(page.locator('.market-editing-pill')).toHaveText(`正在编辑 ${l}`), expect(btn(`看 ${l} 明细`)).toBeVisible()]);
    await expect(sub).toHaveText('条件相同，改任一案即展开对照。报价含手续费');
    if (text) await expect(page.getByTestId(`market-summary-${i}`)).toContainText(text);
  };
  await openHash('/market', { ready, viewport: { width: 1280, height: 900 } });
  await merged(0);
  await btn('编辑方案 B').click();
  await merged(1);
  await btn('编辑方案 A').click();
  const goldA = page.locator('#market-stock-a-gold');
  await goldA.fill('10');
  await Promise.all([expect(goldA).toBeFocused(), expect(cards).toHaveCount(2), expect(sub).toHaveText('各案独立计算，报价含手续费')]);
  await Promise.all([expect(page.getByTestId('market-summary-0')).toContainText('41 金'), expect(page.getByTestId('market-summary-1')).toContainText('31 金')]);
  await goldA.fill('0');
  await expect(goldA).toBeFocused();
  await merged(0);
  await openHash(marketHash({ base: { Stone: '131' } }, { base: { Stone: '131' } }), { ready });
  await btn('编辑方案 B').click();
  await page.locator('.market-base summary').click();
  await merged(1, '期末有 32 金');
  await btn('重置两案').click();
  await merged(0, '期末有 31 金');
  await page.locator('#market-undo').click();
  await merged(1, '期末有 32 金');
  await expect(page.locator('.market-base')).toHaveJSProperty('open', true);
  const [f1, w1, bad] = [o('buy', 'Food', '1'), o('buy', 'Wood', '1'), { orders: [o('sell', 'Stone', '0'), o('buy', 'Food', '1')] }];
  for (const h of [
    marketHash({}, { civ: 'Franks' }),
    marketHash({}, { stock: { Gold: '181', Stone: '0' }, orders: [f1] }),
    marketHash({ stock: { Gold: '300', Stone: '0' }, orders: [f1, w1] }, { stock: { Gold: '300', Stone: '0' }, orders: [w1, f1] }),
    marketHash({}, { civ: 'Saracens', stock: { Gold: '152', Stone: '0' }, orders: [f1] }),
    marketHash({ base: { Stone: '131' } }, {}),
    marketHash({ stock: { Gold: '00' } }, {}),
    marketHash(bad, bad),
  ]) {
    await openHash(h, { ready });
    await Promise.all([expect(cards).toHaveCount(2), expect(sub).toHaveText('各案独立计算，报价含手续费')]);
  }
  await page.locator('.market-comparison').getByRole('button', { name: '修正方案 A', exact: true }).click();
  await page.locator('#market-order-a-1-lots').fill('2');
  await expect(cards).toHaveCount(2);
  await page.locator('.market-comparison').getByRole('button', { name: '修正方案 B', exact: true }).click();
  await page.locator('#market-order-b-1-lots').fill('2');
  await merged(1);
  for (const [patch, label, n] of [
    [{ orders: [o('sell', 'Stone', '2'), o('buy', 'Food', '2')] }, '部分成交', 2],
    [{ stock: { Stone: '0' } }, '零成交', 1],
    [{ orders: [] }, '未添加交易', 0],
  ] as Array<[PlanPatch, string, number]>) {
    await openHash(marketHash(patch, patch), { ready, viewport: { width: 360, height: 800 }, theme: 'dark' });
    await btn('编辑方案 A').click();
    await merged(0);
    if (n) await btn(`回第 ${n} 单`).click();
    else await expect(page.locator('.market-compare .market-empty')).toHaveText('未添加交易。添加一单一组即可试算。');
    if (n) await expect(page.locator(`#market-order-a-${n}-lots`)).toBeFocused();
    else await expect(page.locator('.market-progress, .market-stop, .market-next')).toHaveCount(0);
    await btn('编辑方案 B').click();
    await page.evaluate(() => window.scrollTo(0, 0));
    await btn('看结果').click();
    await Promise.all([expect(page.locator('#market-summary-1')).toBeFocused(), expect(btn('看结果')).toHaveCount(0)]);
    const [bar, critical] = [await page.locator('.tool-head-actions').boundingBox(), await page.locator('[data-market-critical="1"]').boundingBox()];
    expect(critical!.y + critical!.height, label).toBeLessThanOrEqual(bar!.y - 8);
    if (n) await btn(`回第 ${n} 单`).click();
    if (n) await expect(page.locator(`#market-order-b-${n}-lots`)).toBeFocused();
    await expectNoWrappedNums(page, '.market-compare', `360 ${label}`);
    await expectUnobscured44Targets(page.locator('.market-compare button:visible'), `360 ${label} 按钮`);
    await expectAxeClean(page, { include: 'main', tags: AXE_TAGS, label: `360 ${label} Axe` });
  }
});

test('施工时间估算（#227）：非线性多人加速、停采估算、西西里首座/库曼二 TC 与鱼笼/箭塔前置校验', async ({ page, openHash }) => {
  await openHash('/construction', { ready: '[data-testid="construction-seconds"]', viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('construction-seconds')).toHaveText('12.5 秒');
  await expect(page.getByTestId('construction-work')).toHaveText('50 村民秒');
  await page.getByLabel('施工人数', { exact: true }).fill('1');
  await expect(page.getByTestId('construction-seconds')).toHaveText('25 秒');

  // 非法输入暂停结果；选原采集任务显示停采估算并持久化
  await page.getByLabel('施工人数', { exact: true }).fill('0');
  await expect(page.getByTestId('construction-seconds')).toHaveCount(0);
  await page.getByLabel('施工人数', { exact: true }).fill('4');
  await page.getByLabel('原采集任务', { exact: true }).selectOption('wood');
  await expect(page.getByText('原任务停采估算', { exact: true })).toBeVisible();

  // 西西里 TC 75s / 黑暗首座 150s；库曼封建二 TC 270s；养鱼场 199 报错；大型箭塔需先勾前置
  const base = '/construction?cv=1&civ=Sicilians&age=3&techs=&builders=1&baseline=1&tc=1&task=&walk=3&farm=0&building=109';
  await openHash(base, { ready: '[data-testid="construction-seconds"]' });
  await expect(page.getByTestId('construction-seconds')).toHaveText('75 秒');
  await page.getByLabel('已完成过首座城镇中心', { exact: true }).uncheck();
  await pickAge(page, '#construction-age', '1');
  await expect(page.getByTestId('construction-seconds')).toHaveText('150 秒');

  await openHash('/construction?cv=1&civ=Cumans&age=2&techs=&builders=1&baseline=1&tc=1&task=&walk=3&farm=0&building=109', {
    ready: '[data-testid="construction-seconds"]',
  });
  await expect(page.getByTestId('construction-seconds')).toHaveText('270 秒');

  await openHash('/construction?cv=1&civ=Britons&age=4&techs=&builders=4&baseline=1&tc=1&task=&walk=3&farm=0&building=235', {
    ready: '[role="alert"]',
  });
  await page.getByLabel('大型箭塔', { exact: true }).check();
  await expect(page.getByLabel('警戒箭塔', { exact: true })).toBeChecked();
  await expect(page.getByTestId('construction-seconds')).toBeVisible();
});

test('圣物收益估算（#238）：1v1 阿兹特克 79.8 金/分、勃艮第产食、印度斯坦大干道、无神论减半与分享往返', async ({ page, context, openHash }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openHash('/relic-income', { ready: '[data-testid="relic-rate-Gold"]', viewport: { width: 390, height: 844 } });
  await expect(page.getByTestId('relic-rate-Gold')).toHaveText('30 金／游戏分钟');
  await page.getByRole('textbox', { name: '已生效圣物数量', exact: true }).fill('2');
  await page.getByRole('textbox', { name: '目标黄金／游戏分钟', exact: true }).fill('100');

  await pickCiv(page, '#relic-civ', 'Aztecs');
  await expect(page.getByTestId('relic-rate-Gold')).toHaveText('79.8 金／游戏分钟');
  await pickCiv(page, '#relic-civ', 'Burgundians');
  await expect(page.getByTestId('relic-rate-Food')).toHaveText('40 食物／游戏分钟');

  await pickCiv(page, '#relic-civ', 'Hindustanis');
  await page.getByRole('checkbox', { name: '本方已研究大干道（仅印度斯坦）', exact: true }).check();
  await expect(page.getByTestId('relic-rate-Gold')).toHaveText('66 金／游戏分钟');
  await page.getByRole('combobox', { name: '无神论状态', exact: true }).selectOption('one');
  await expect(page.getByTestId('relic-rate-Gold')).toHaveText('33 金／游戏分钟');
  await expect(page.getByTestId('relic-gap')).toHaveText('67 金');
  await expectNoHorizontalOverflow(page);

  await page.getByRole('button', { name: '复制方案链接', exact: true }).click();
  const shared = await page.evaluate(() => navigator.clipboard.readText());
  expect(shared).toContain('#/relic-income?');
  await page.goto(shared);
  await expect(page.getByTestId('relic-total-Gold')).toHaveText('330 金');
});
