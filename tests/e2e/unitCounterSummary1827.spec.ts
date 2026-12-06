import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { expectAgeValue, pickAge } from './helpers/agePicker';
import { openCounterDetails } from './reverseCounterDetails';

async function expectNowrap(page: import('@playwright/test').Page, scope: string) {
  const wrapped = await page
    .locator(`${scope} .num.nw`)
    .evaluateAll((items) =>
      items.filter((item) => new Set(Array.from(item.getClientRects(), (rect) => Math.round(rect.top))).size > 1).map((item) => item.textContent),
    );
  expect(wrapped).toEqual([]);
}

test('issue 1827 代表单位默认双栏摘要、计数与空态精确呈现', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const cases = [
    { id: 8, positive: ['长矛兵+2'], threats: ['精锐掷矛手', '日本武士日本独有', '近卫军哥特独有'], count: '18 项' },
    { id: 530, positive: ['长矛兵+2'], threats: ['精锐掷矛手', '精锐日本武士日本独有', '精锐近卫军哥特独有'], count: '18 项' },
    { id: 4, positive: ['长矛兵+3'], threats: ['掷矛手', '近卫军哥特独有', '虎豹骑魏独有'], count: '16 项' },
    { id: 125, positive: [], threats: ['轻型骑兵', '鹰勇士', '投石手'], count: '8 项' },
    { id: 83, positive: ['重型攻城武器+6', '石质防御+6', '所有建筑+3'], threats: [], count: null },
    { id: 93, positive: ['骑兵+15', '战象+15', '骆驼+12'], threats: ['火枪手', '步弓手', '掷矛手'], count: '58 项' },
    { id: 331, positive: ['所有建筑+250'], threats: ['重型冲车', '爆破兵', '炮舰'], count: '36 项' },
  ] as const;
  for (const item of cases) {
    await page.goto(`./#/unit/${item.id}`);
    const positiveCard = page.locator('[data-t="counter-positive-card"]');
    const threatCard = page.locator('[data-t="counter-threat-card"]');
    await expect(positiveCard).toBeVisible();
    await expect(threatCard).toBeVisible();
    for (const text of item.positive) {
      const match = text.match(/^(.*?)(\+\d+)$/u)!;
      await expect(positiveCard.locator('[data-t="counter-positive-item"]').filter({ hasText: match[1]! }).first()).toContainText(match[2]!);
    }
    if (!item.positive.length) await expect(positiveCard).toContainText('基础目录无额外类别攻击加成');
    for (const label of item.threats) await expect(threatCard).toContainText(label.replace(/(日本|哥特|魏)独有/u, ''));
    if (!item.threats.length) await expect(threatCard).toContainText('基础目录未找到正贡献类别匹配');
    const toggle = page.locator('[data-t="counter-details-toggle"]');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toContainText(item.count ? `共 ${item.count}反向贡献` : '展开护甲类别与筛选依据');
  }
});

test('issue 1827 骑士空态、负修正与教学案例三处快捷入口滚动聚焦', async ({ page }) => {
  await page.goto('./#/unit/38');
  await expect(page.locator('[data-t="counter-positive-empty"]')).toContainText('基础目录无额外类别攻击加成');
  for (const label of ['长枪兵', '骆驼兵', '火矛兵']) await expect(page.locator('[data-t="counter-threat-card"]')).toContainText(label);
  await expect(page.locator('[data-t="counter-details-toggle"]')).toContainText('共 27 项反向贡献');

  await page.locator('[data-t="counter-negative-jump"]').click();
  await expect(page.locator('[data-t="counter-details-toggle"]')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#unit-counter-bonus-title')).toBeFocused();
  await expect(page.locator('[data-t="negative-bonus-note"]')).toBeVisible();

  await page.locator('[data-t="counter-details-toggle"]').click();
  await expect(page.locator('[data-t="counter-knight-case-note"]')).toBeVisible();
  await page.locator('[data-t="counter-knight-case-jump"]').click();
  await expect(page.locator('#ud-reverse-case-title')).toBeFocused();
  await expect(page.locator('[data-t="knight-response-case"]')).toContainText('普通骑士的两种应对');

  await page.goto('./#/unit/93');
  await page.locator('[data-t="counter-positive-more"]').click();
  await expect(page.locator('#unit-counter-bonus-title')).toBeFocused();
  await expect(page.locator('[data-t="negative-bonus-note"]')).toHaveCount(0);
});

test('issue 1827 会话往返保持展开与筛选，折叠态不占恢复', async ({ page }) => {
  await page.goto('./#/unit/8');
  await openCounterDetails(page);
  await pickAge(page, '#reverse-counter-age', '3');
  await page.locator('[data-t="counter-threat-link"]').first().click();
  await expect(page).toHaveURL(/#\/unit\/6$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/unit\/8$/);
  await expect(page.locator('[data-t="counter-details-toggle"]')).toHaveAttribute('aria-expanded', 'true');
  await expectAgeValue(page.locator('#reverse-counter-age'), '3');

  await page.locator('[data-t="counter-details-toggle"]').click();
  await page.locator('[data-t="counter-threat-link"]').first().click();
  await page.goBack();
  await expect(page.locator('[data-t="counter-details-toggle"]')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#reverse-counter-age')).toHaveCount(0);
});

test('issue 1827 子形态独立摘要并隐藏逐行 PK', async ({ page }) => {
  for (const id of [1252, 1253, 1738, 1740, 1980]) {
    await page.goto(`./#/unit/${id}`);
    await expect(page.locator('[data-t="counter-positive-card"]')).toBeVisible();
    await openCounterDetails(page);
    await expect(page.locator('[data-t="reverse-counter-pk"]')).toHaveCount(0);
  }
});

test('issue 1827 科技树异常自动展开完整依据，用户可按有效状态收起', async ({ page }) => {
  await page.route(/\/assets\/trees-[^/]+\.js$/, async (route) => route.abort('failed'));
  await page.goto('./#/unit/8');
  const toggle = page.locator('[data-t="counter-details-toggle"]');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#unit-counter-details')).toBeVisible();
  await expect(page.locator('#unit-counter-details')).toContainText('可用性资料加载失败');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#unit-counter-details')).toHaveCount(0);
});

for (const width of [1280, 390, 360])
  for (const theme of ['light', 'dark'] as const)
    test(`issue 1827 ${width}px ${theme} 摘要排版、热区、零溢出与无障碍`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
      await page.goto('./#/unit/8');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(page.locator('[data-t="counter-positive-card"]')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await expectNowrap(page, '#unit-reverse-counters');
      const hitWidths = await page.locator('[data-t="counter-threat-link"], [data-t="counter-details-toggle"]').evaluateAll((items) =>
        items.map((item) => {
          const rect = item.getBoundingClientRect();
          return { width: rect.width, height: rect.height };
        }),
      );
      for (const box of hitWidths) {
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
      }
      await openCounterDetails(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await expectNowrap(page, '#unit-reverse-counters');
      const axe = await new AxeBuilder({ page }).include('#unit-reverse-counters').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(axe.violations).toEqual([]);
    });
