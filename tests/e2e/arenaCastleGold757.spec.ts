import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { noOverflow, setTheme, wrappedNums } from './v0290-helpers';

const widths = [360, 375, 390, 1280] as const;
const civs = [
  ['Muisca', '穆伊斯卡', '点城堡黄金', '若开局黄金按模型为 100 黄金，差额 0 黄金', '先付织布 50 黄金，还差 50 黄金'],
  ['Ethiopians', '埃塞俄比亚', '到达封建入账', '加上封建入账 100 黄金，差额 0 黄金', '不能支付点击城堡的费用'],
  ['Varangians', '瓦兰吉人', '牧羊、狩猎', '至少还要产生 100 黄金', '至少还要产生 150 黄金'],
] as const;

async function openHash(page: Page, hash: string, width: number, theme: 'dark' | 'light') {
  await page.setViewportSize({ width, height: 900 });
  await setTheme(page, theme);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.goto(`./#${hash}`);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  return errors;
}

test('竞技场 3 国黄金收支已迁至地图页，文明页与其他页不挂', async ({ page }) => {
  const errors = await openHash(page, '/civ/Franks', 1280, 'dark');
  await expect(page.locator('#detail h1')).toContainText('法兰克');
  await expect(page.getByTestId('arena-castle-gold')).toHaveCount(0);
  for (const hash of ['/civ/Muisca', '/civ/Ethiopians', '/civ/Varangians', '/civ/Vietnamese', '/bonuses', '/builds', '/civ/Muisca/bonus/0']) {
    await page.goto(`./#${hash}`);
    await expect(page.getByTestId('arena-castle-gold')).toHaveCount(0);
  }
  await page.goto('./#/maps?map=arabia');
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'arabia');
  await expect(page.getByTestId('arena-castle-gold')).toHaveCount(0);
  await page.goto('./#/maps?map=nomad&civ=Muisca');
  await expect(page.getByTestId('map-tactics-filters')).toBeVisible();
  await expect(page.getByTestId('arena-castle-gold')).toHaveCount(0);
  expect(errors).toEqual([]);
  await noOverflow(page);
});

for (const width of widths) {
  for (const [en, zh, marker, plain, loom] of civs) {
    test(`Issue 757 ${zh} 竞技场黄金收支 ${width} 深色`, async ({ page }, info) => {
      const errors = await openHash(page, `/maps?map=arena&civ=${en}`, width, 'dark');
      await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'arena');
      const card = page.getByTestId('arena-castle-gold');
      await expect(card).toBeVisible();
      await expect(card).toHaveAttribute('data-civ', en);
      await expect(card.locator('h5')).toHaveCount(1);
      await expect(card.locator('h2')).toHaveCount(0);
      await expect(page.locator('.map-guide article')).toHaveCount(1);
      await expect(page.locator('#map-details summary')).toHaveCount(1);
      await expect(card).toContainText(`竞技场黄金收支 · ${zh}`);
      await expect(card).toContainText('不是已实测的完整直城流程');
      await expect(card).toContainText('不等于没有黄金收入');
      await expect(card).toContainText('也不表示一定成功');
      await expect(card).toContainText(marker);
      await expect(card).toContainText(plain);
      await expect(card).toContainText(loom);
      await expect(card).toContainText('通用城堡费用');
      await expect(card).toContainText('本站模型假设');
      await expect(card).toContainText('仍待核验');
      await expect(card).toContainText('不是库存 0');
      await expect(card.locator('[data-field="start"]')).toHaveAttribute('data-pending', 'true');
      await expect(card).toContainText('800 食物');
      await expect(card).toContainText('200 黄金');
      await expect(card).toContainText('50 黄金');
      await expect(card).toContainText('DE Update 188329 (2026-10-28)');
      await expect(card).toContainText('2026-10-27');
      await expect(card).toContainText('不是官方发布日期');
      await expect(card).toContainText('2026-11-07');
      await expect(card).not.toContainText('10%');
      await expect(card).not.toContainText('10.01');
      await expect(card).not.toContainText('1000');
      await expect(card).not.toContainText('1500');
      await expect(card).not.toContainText('实测通过');
      await expect(card).toContainText('不写固定人数和时间');
      await expect(card).not.toContainText(/\d+\s*人口/);
      if (en === 'Varangians') {
        await expect(card.locator('[data-field="ratio"]')).toHaveText('待确认');
        await expect(card.locator('[data-field="gather"]')).toHaveText('待确认');
        await expect(card).toContainText('捕鱼不是竞技场的默认资源');
      }
      if (en === 'Ethiopians') await expect(card).toContainText('不计入这条标准黑暗开局');
      await expect(card.locator('[data-link="castle-tech"]')).toHaveAttribute('href', /\/tech\/102$/);
      await expect(card.locator('[data-link="loom-tech"]')).toHaveAttribute('href', /\/tech\/22$/);
      for (const link of await card.locator('a').all()) {
        const bounds = await link.boundingBox();
        expect(bounds!.width).toBeGreaterThanOrEqual(44);
        expect(bounds!.height).toBeGreaterThanOrEqual(44);
      }
      expect(await wrappedNums(page, '[data-testid="arena-castle-gold"]')).toEqual([]);
      expect((await new AxeBuilder({ page }).include('[data-testid="arena-castle-gold"]').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
      expect(errors).toEqual([]);
      await noOverflow(page);
      await card.scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath(`arena-${en}-${width}-dark.png`), fullPage: true });
    });
  }
}

test('Issue 757 穆伊斯卡浅色 1280 仍可读', async ({ page }) => {
  const errors = await openHash(page, '/maps?map=arena&civ=Muisca', 1280, 'light');
  const card = page.getByTestId('arena-castle-gold');
  await expect(card).toBeVisible();
  await expect(card).toContainText('若开局黄金按模型为 100 黄金，先付织布 50 黄金，还差 50 黄金');
  expect(await wrappedNums(page, '[data-testid="arena-castle-gold"]')).toEqual([]);
  expect((await new AxeBuilder({ page }).include('[data-testid="arena-castle-gold"]').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
  expect(errors).toEqual([]);
  await noOverflow(page);
});
