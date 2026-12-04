import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { openCounterDetails } from './reverseCounterDetails';

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

async function expectNoWrap(page: Page) {
  const wrapped = await page.locator('#unit-notes .nw').evaluateAll((els) =>
    els
      .filter((el) => {
        const rects = [...el.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
        return new Set(rects.map((r) => Math.round(r.top))).size > 1;
      })
      .map((el) => el.textContent),
  );
  expect(wrapped).toEqual([]);
}

async function expectHotspots(page: Page) {
  for (const selector of ['.ud-trait-link', '.ud-trait-links a', '.detail-source a']) {
    const boxes = await page.locator('#unit-notes ' + selector).evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()));
    for (const box of boxes) {
      expect(box.width, selector).toBeGreaterThanOrEqual(44);
      expect(box.height, selector).toBeGreaterThanOrEqual(44);
    }
  }
}

test('#1816 诸葛弩 390px 纵高压缩、反查跳转与弹道学链接', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./#/unit/73');
  await expect(page.locator('#unit h1')).toContainText('诸葛弩');
  const notes = page.locator('#unit-notes');
  await expect(notes).toBeVisible();
  const box = await notes.boundingBox();
  expect(box!.height).toBeLessThan(771);
  await expect(notes.getByRole('heading', { name: '特性与说明', exact: true })).toBeVisible();
  await expect(notes).not.toContainText('落点散布');
  await expect(notes.locator('.ud-arms')).toHaveCount(0);

  await expect(notes.locator('.ud-reverse-jump-inline')).toHaveCount(0);
  await expect(page.locator('#unit-reverse-counters')).toBeVisible();
  await notes.locator('.ud-trait-link').click();
  await expect(page).toHaveURL(/#\/tech\/93$/);
  expect(errors).toEqual([]);
});

for (const width of [1280, 390, 360])
  for (const theme of ['light', 'dark'] as const)
    test(`#1816 ${width}px ${theme} 零溢出、热区、不折行与双主题无障碍`, async ({ page }) => {
      const errors = watchErrors(page);
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
      await page.goto('./#/unit/73');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(page.locator('#unit-notes')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await expectHotspots(page);
      await expectNoWrap(page);
      const staticPills = await page.locator('#unit-notes .ud-trait-pill').evaluateAll((els) => els.map((el) => (el as HTMLElement).tabIndex));
      expect(staticPills.every((index) => index < 0)).toBe(true);
      const axe = await new AxeBuilder({ page }).include('#unit-notes').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(axe.violations).toEqual([]);
      expect(errors).toEqual([]);
    });

test('#1816 代表场景：零占位、招降分层、溅射、特殊护甲与巨投注记', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 390, height: 844 });

  await page.goto('./#/unit/38');
  await expect(page.locator('#unit-notes [data-t="unit-traits-section"]')).toHaveCount(0);
  await expect(page.locator('#unit-notes')).not.toContainText('护甲类别');

  await page.goto('./#/unit/125');
  await expect(page.locator('#unit-notes [data-t="unit-traits-section"]')).toHaveCount(0);
  await expect(page.locator('#conversion')).toBeVisible();
  await expect(page.locator('[data-conversion="caster-tasks"]')).toBeVisible();
  const casterCards = await page.locator('.ud-caster-card').count();
  expect(casterCards).toBeGreaterThan(0);
  const casterLinkBox = await page.locator('[data-conversion="caster-tasks"] a').first().boundingBox();
  expect(casterLinkBox!.height).toBeGreaterThanOrEqual(44);

  await page.goto('./#/unit/448');
  const conversion = page.locator('[data-trait="conversion"]');
  await expect(conversion).toContainText('自带抗性');
  await expect(conversion).toContainText('机会修正 2');
  await expect(conversion).toContainText('+3 / +1');
  await expect(conversion.getByRole('link', { name: /虔诚/ })).toBeVisible();
  await expect(conversion.getByRole('link', { name: /信念/ })).toBeVisible();
  await expect(conversion.getByRole('link', { name: /僧侣招降机制/ })).toBeVisible();

  await page.goto('./#/unit/873');
  await expect(conversion.locator('[data-conversion-target="bengali"]')).toContainText('仅孟加拉适用');
  await expect(conversion).not.toContainText('自带抗性');
  await page.goto('./#/unit/873?civ=Bengalis');
  await expect(conversion.locator('[data-conversion-target="bengali"]')).toContainText('孟加拉加成');
  await page.goto('./#/unit/873?civ=Gurjaras');
  await expect(conversion).toHaveCount(0);

  await page.goto('./#/unit/1132');
  await expect(conversion.locator('[data-conversion-layer="base"]')).toContainText('自带抗性');
  await expect(conversion.locator('[data-conversion-target="bengali"]')).toContainText('仅孟加拉适用');
  await expect(conversion.locator('.ud-trait-extra')).toHaveCount(1);

  await page.goto('./#/unit/550');
  await expect(page.locator('[data-accuracy="ballistics"]')).toContainText('不受大学弹道学影响');
  await expect(page.locator('[data-trait="blast"]')).toContainText('含树木');
  await expect(page.getByRole('region', { name: '溅射与最小射程', exact: true })).toHaveCount(0);

  await page.goto('./#/unit/1911');
  await expect(page.locator('[data-accuracy="panel"]')).toContainText('目录 0% 不表示打不中，主弹照常命中主目标。');
  await expect(page.locator('[data-trait="blast"]')).not.toContainText('编码');
  await expect(page.locator('[data-trait="blast"] .ud-trait-pill.is-warn')).toHaveCount(0);
  await expect(page.locator('[data-trait="friendly-fire"]')).toContainText('受友军溅射 ×0.5');

  await page.goto('./#/unit/329');
  await openCounterDetails(page);
  await expect(page.locator('[data-t="royal-heirs-armc"]')).toBeVisible();
  await expect(page.locator('#unit-counter-details .tag', { hasText: '骑乘减伤' })).toContainText('骑乘减伤 -3');
  await page.goto('./#/unit/40');
  await openCounterDetails(page);
  await expect(page.locator('#unit-counter-details')).toContainText('骑兵 12');
  await page.goto('./#/unit/331');
  await openCounterDetails(page);
  await expect(page.locator('[data-accuracy="panel"]')).toContainText('92%（打包记录）');
  await expect(page.locator('[data-t="trebuchet-armor"]')).toContainText('目录打包记录的护甲类别');
  await expectHotspots(page);
  expect(errors).toEqual([]);
});

test('#1816 说明区内键盘顺序自上而下，非目标模拟器/PK/弹道学页回归', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/unit/73');
  const notes = page.locator('#unit-notes');
  const focusables = notes.locator('a, button');
  await focusables.first().focus();
  const firstText = (await page.evaluate(() => document.activeElement?.textContent?.trim())) ?? '';
  await page.keyboard.press('Tab');
  const secondText = (await page.evaluate(() => document.activeElement?.textContent?.trim())) ?? '';
  const domTexts = (await focusables.evaluateAll((els) => els.slice(0, 2).map((el) => el.textContent?.trim() ?? ''))) as string[];
  expect([firstText, secondText]).toEqual(domTexts);

  await page.goto('./#/unit/38/Franks/4/?tab=sim');
  await expect(page.locator('#sim')).toBeVisible();
  await expect(page.locator('#sim')).toContainText('克制加成 / Bonus damage');
  await page.goto('./#/tech/93');
  await expect(page.getByRole('region', { name: '准确度与弹道学', exact: true })).toContainText('单位 PK 未模拟弹道和走位');
  await page.goto('./#/duel?a=38.Franks.3..&b=8.Britons.3..&m=1');
  await expect(page.locator('#duel-res')).toBeVisible();
});
