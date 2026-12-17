import type { MarketConfig, MarketPlan } from '../../src/domain/market';
import { expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, test, type Page } from './fixtures';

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

async function assertMergedJump(page: Page, active: 0 | 1, label: string) {
  await page.getByRole('button', { name: `编辑方案 ${active === 0 ? 'A' : 'B'}`, exact: true }).click();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.getByRole('button', { name: '看结果', exact: true }).click();
  await expect(page.locator(`#market-summary-${active}`)).toBeFocused();
  await expect(page.getByRole('button', { name: '看结果', exact: true })).toHaveCount(0);
  const bar = await page.locator('.tool-head-actions').boundingBox();
  const critical = await page.locator(`[data-market-critical="${active}"]`).boundingBox();
  expect(bar, `${label} 吸底栏`).not.toBeNull();
  expect(critical, `${label} 临界摘要`).not.toBeNull();
  expect(critical!.y + critical!.height, `${label} 临界底边不遮挡`).toBeLessThanOrEqual(bar!.y - 8);
}

test('市场同条件合并单卡：390/360 双主题 A/B 跳转减负与 768 双案单列防回归', async ({ page, openHash }) => {
  await openHash(marketHash({ stock: { Gold: '10' } }, {}), { ready: '.market-summary', viewport: { width: 768, height: 900 } });
  const cards = page.locator('.market-summary');
  await expect(cards).toHaveCount(2);
  const [c0, c1] = [await cards.nth(0).boundingBox(), await cards.nth(1).boundingBox()];
  expect(c1!.y).toBeGreaterThanOrEqual(c0!.y + c0!.height);
  await expectNoHorizontalOverflow(page, '768 双案单列');

  for (const width of [360, 390] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash('/market', { ready: '.market-summary', viewport: { width, height: width === 360 ? 800 : 844 }, theme });
      await expect(cards).toHaveCount(1);
      if (width === 390) {
        const box = await page.locator('.market-compare').boundingBox();
        expect(box!.height, `390 ${theme} 对照区高度缩减 ≥40%`).toBeLessThanOrEqual(1204 * 0.6);
      }
      for (const active of [0, 1] as const) {
        await assertMergedJump(page, active, `${width} ${theme} 案 ${active}`);
      }
      await expectNoHorizontalOverflow(page, `${width} ${theme} 合并单卡`);
      await expectNoWrappedNums(page, '.market-compare', `${width} ${theme} 合并单卡数字`);
      await expectAxeClean(page, { include: 'main', tags: AXE_TAGS, label: `${width} ${theme} 合并单卡 Axe` });
    }
  }
});
