import { expect, test } from '@playwright/test';
import { activateSandboxChart } from './fixtures';

for (const width of [360, 375, 390, 1280])
  for (const theme of ['light', 'dark'])
    test(`#197 蜀自由推演：四宽双主题 ${width} ${theme}`, async ({ page }, info) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
      await page.goto('./#/sandbox?v=1&civ=Shu&age=2&bld=87:2&prod=83:109:1,4:87:2');
      await expect(page.locator('#cbo-result-heading')).toContainText('蜀');
      await expect(page.locator('.cbo-result')).toBeVisible();
      await activateSandboxChart(page);
      await page.getByRole('button', { name: '估算', exact: true }).click();
      await expect(page.getByRole('dialog', { name: '估算说明' })).toContainText('伐木有效收入');
      await page.getByRole('button', { name: '估算', exact: true }).click();
      await page.screenshot({ path: info.outputPath(`shu-${width}-${theme}.png`), fullPage: true });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect(errors).toEqual([]);
    });

test('#197 蜀可选、刷新与深链保留，波兰也已支持', async ({ page }) => {
  await page.goto('./#/sandbox');
  await page.locator('#bociv').click();
  const picker = page.getByRole('dialog', { name: '文明' });
  await expect(picker.locator('[data-civ="Shu"]')).not.toHaveAttribute('aria-disabled', 'true');
  await expect(picker.locator('[data-civ="Poles"]')).not.toHaveAttribute('aria-disabled', 'true');
  await picker.locator('[data-civ="Shu"]').click();
  await expect(page).toHaveURL(/[?&]civ=Shu/);
  await page.reload();
  await expect(page.locator('#bociv')).toContainText('蜀');
  await page.goto('./#/sandbox?v=1&civ=Poles&age=2&bld=87:2&prod=83:109:1,4:87:2');
  await expect(page.locator('#cbo-result-heading')).toContainText('波兰');
});

test('#197 蜀真实成本仍独立未计入', async ({ page }) => {
  await page.goto('./#/duel?a=74.Shu.3.f.&b=74.Magyars.3.f.&m=t');
  await expect(page.locator('[data-t="rc-a"] [data-t="rc-unsupported"]')).toHaveText('未计入：蜀 伐木同时产食物（伐木兼产食物，未建模）');
});
