import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { activateSandboxChart } from './fixtures';

const housingNote = '满住房仍计入赠送';
const overflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
const wrappedNumericUnits = async (page: Page) =>
  page.locator('main .num, main .nw').evaluateAll((elements) =>
    elements.flatMap((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const tops = [...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top));
      return new Set(tops).size > 1 ? [element.textContent] : [];
    }),
  );

for (const width of [360, 375, 390, 1280])
  for (const theme of ['light', 'dark'])
    test(`#197 魏研究赠村、估算说明与加成 ${width} ${theme}`, async ({ page }, info) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((t) => localStorage.setItem('aoe2-theme', t), theme);
      await page.goto('./#/sandbox?v=1&civ=Wei&age=3&tech=202,14');
      await expect(page.locator('#cbo-result-heading')).toContainText('魏');
      await activateSandboxChart(page);
      await expect(page.locator('.tl-wei-grants')).toBeVisible();
      await expect(page.locator('[data-t="bonus-villager-event"]')).toHaveCount(2);
      await expect(page.locator('[data-t="bonus-villager-event"]').first()).toContainText('1个村民');
      for (const marker of await page.locator('[data-t="bonus-villager-event"]').all())
        await expect(
          marker
            .locator('.nw, .num')
            .filter({ hasText: /^1个村民$/ })
            .first(),
        ).toBeVisible();
      await page.getByRole('button', { name: '估算', exact: true }).click();
      await expect(page.getByRole('dialog', { name: '估算说明' })).toContainText(housingNote);
      await expect(page.getByRole('dialog', { name: '估算说明' })).toContainText('任务分配');
      await expect(
        page
          .getByRole('dialog', { name: '估算说明' })
          .locator('.nw')
          .filter({ hasText: /^0\.1秒$/ }),
      ).toBeVisible();
      expect(await wrappedNumericUnits(page)).toEqual([]);
      await page.getByRole('button', { name: '估算', exact: true }).click();
      await overflow(page);
      expect(await wrappedNumericUnits(page)).toEqual([]);
      if (width === 360 && theme === 'light')
        expect(
          (await new AxeBuilder({ page }).include('.tl-wei-grants').include('[data-testid="timeline-chart"]').withTags(['wcag2a', 'wcag2aa']).analyze()).violations,
        ).toEqual([]);
      await page.evaluate(() => scrollTo(0, 0));
      await page.screenshot({ path: info.outputPath(`wei197-sandbox-${width}-${theme}.png`), fullPage: true });
      await page.goto('./#/civ/Wei/bonus/0');
      await expect(page.locator('#bonus .bonusbody [data-usage="sim"]')).toHaveAttribute('data-on', 'true');
      await expect(page.locator('#bonus .bonusbody [data-usage="sim"]')).toContainText('研究完成');
      await expect(page.locator('#bonus')).not.toContainText('仅文本，未计入数值');
      expect(await wrappedNumericUnits(page)).toEqual([]);
      await overflow(page);
      await page.screenshot({ path: info.outputPath(`wei197-bonus0-${width}-${theme}.png`), fullPage: true });
      expect(errors).toEqual([]);
    });

test('#197 魏可选、刷新/深链与波兰也已支持', async ({ page }) => {
  await page.goto('./#/sandbox');
  await page.locator('#bociv').click();
  const picker = page.getByRole('dialog', { name: '文明', exact: true });
  await expect(picker.locator('[data-civ="Wei"]')).not.toHaveAttribute('aria-disabled', 'true');
  await expect(picker.locator('[data-civ="Poles"]')).not.toHaveAttribute('aria-disabled', 'true');
  await picker.locator('[data-civ="Wei"]').click();
  await expect(page).toHaveURL(/[?&]civ=Wei/);
  await page.reload();
  await expect(page.locator('#bociv')).toContainText('魏');
  await page.goto('./#/sandbox?v=1&civ=Poles&age=2&bld=87:2&prod=83:109:1,4:87:2');
  await expect(page.locator('#cbo-result-heading')).toContainText('波兰');
});
