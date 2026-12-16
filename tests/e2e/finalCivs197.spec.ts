import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import civs from '../../data/game/civs.json' with { type: 'json' };
import { activateSandboxChart } from './fixtures';

const CIVS = [
  { en: 'Poles', zh: '波兰', note: '未指定农田与大庄园的邻接' },
  { en: 'Romans', zh: '罗马', note: '村民采集与建造加成已计入；修理未模拟' },
];
const layout = async (page: Page) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(
    await page.locator('main .num, main .nw').evaluateAll((els) =>
      els.flatMap((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top))).size > 1 ? [el.textContent] : [];
      }),
    ),
  ).toEqual([]);
};

for (const width of [360, 375, 390, 1280])
  for (const theme of ['light', 'dark'])
    test(`#197 最后两文明自由推演与无障碍 ${width} ${theme}`, async ({ page }, info) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((mode) => localStorage.setItem('aoe2-theme', mode), theme);
      for (const civ of CIVS) {
        await page.goto(`./#/sandbox?v=1&civ=${civ.en}&age=3&bld=109:2&prod=83:109:3`);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await expect(page.locator('#cbo-result-heading')).toContainText(civ.zh);
        await expect(page.locator('.cbo-result')).toBeVisible();
        await activateSandboxChart(page);
        await layout(page);
        if (width === 360 && theme === 'light')
          expect((await new AxeBuilder({ page }).include('.cbo-result').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
        await page.screenshot({ path: info.outputPath(`${civ.en}-sandbox-${width}-${theme}.png`), fullPage: true });
      }
      expect(errors).toEqual([]);
    });

test('#197 全部56文明可选；最后两文明刷新与加成用途说明', async ({ page }, info) => {
  await page.goto('./#/sandbox');
  await page.locator('#bociv').click();
  const picker = page.getByRole('dialog', { name: '文明', exact: true });
  expect(civs).toHaveLength(56);
  await expect(picker.locator('[data-civ][aria-disabled="true"]')).toHaveCount(0);
  for (const civ of civs) await expect(picker.locator(`[data-civ="${civ.en}"]`)).toBeAttached();
  await picker.locator('[data-civ="Poles"]').click();
  await expect(page).toHaveURL(/[?&]civ=Poles/);
  await page.reload();
  await expect(page.locator('#bociv')).toContainText('波兰');
  for (const civ of CIVS) {
    await page.goto(`./#/civ/${civ.en}/bonus/0`);
    const usage = page.locator('#bonus .bonusbody [data-usage="sim"]');
    await expect(usage).toHaveAttribute('data-on', 'true');
    await expect(usage).toContainText(civ.note);
    await layout(page);
    await page.screenshot({ path: info.outputPath(`${civ.en}-bonus.png`), fullPage: true });
  }
  await page.goto('./#/civ/Poles/bonus/2');
  await expect(page.locator('#bonus .bonusbody [data-usage="sim"]')).toHaveAttribute('data-on', 'false');
  await expect(page.locator('#bonus .bonusbody [data-usage="sim"]')).toContainText('当前8个模板均无采石分工');
});
