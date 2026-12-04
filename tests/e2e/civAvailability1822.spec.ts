import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

async function setTheme(page: Page, theme: 'light' | 'dark') {
  await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
}

async function open(page: Page, route: string, waitSelector: string) {
  await page.goto('./#' + route);
  await expect(page.locator(waitSelector).first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

async function caHealth(page: Page, label: string) {
  const metrics = await page.evaluate(() => {
    const root = document.querySelector('.ca');
    if (!root) return { found: false, overflow: 1, wrapped: ['missing'], tiny: ['missing'] };
    const wrapped: string[] = [];
    for (const el of root.querySelectorAll('.nw')) {
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      const range = document.createRange();
      range.selectNodeContents(el);
      const lines = new Set([...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0).map((r) => Math.round(r.top / 4)));
      if (lines.size > 1) wrapped.push((el.textContent ?? '').trim());
    }
    const tiny: string[] = [];
    for (const el of root.querySelectorAll('button, a')) {
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      if (rect.width < 43.5 || rect.height < 43.5) tiny.push(`${(el.textContent ?? '').trim()}:${Math.round(rect.width)}x${Math.round(rect.height)}`);
    }
    return { found: true, overflow: document.documentElement.scrollWidth - window.innerWidth, wrapped, tiny };
  });
  expect(metrics.found, label).toBe(true);
  expect(metrics.overflow, `${label} page overflow`).toBeLessThanOrEqual(0);
  expect(metrics.wrapped, `${label} .nw wrapped`).toEqual([]);
  expect(metrics.tiny, `${label} tiny controls`).toEqual([]);
}

test('#1822 majority 高度降幅、双态上下文与折叠闭环', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setTheme(page, 'light');
  await open(page, '/unit/77?civ=Chinese', '#unit h1');
  const ca = page.locator('#unit-related .ca');
  await expect(ca).toContainText('可用文明');
  await expect(ca.locator('.ca-ratio')).toHaveText('51/56');
  await expect(ca).toContainText('当前：中国 · 可用');
  await expect(ca).toContainText('以下 5 个文明不可训练，其余 51 个可用');
  await expect(ca.locator('.ca-grid a.civchip')).toHaveCount(5);
  await expect(ca.getByRole('link', { name: '印加（不可训练，点击查看文明详情）' })).toBeVisible();
  const height = await ca.evaluate((el) => el.getBoundingClientRect().height);
  expect(height, '390px 高度应较旧版 1222px 降低至少 70%').toBeLessThanOrEqual(1222 * 0.3);
  await caHealth(page, 'unit77 majority 390');

  await open(page, '/unit/77?civ=Jurchens', '#unit h1');
  await expect(ca).toContainText('当前：女真 · 不可用');
  await ca.getByRole('radio', { name: '可用 (51)' }).click();
  await expect(ca.locator('.ca-grid a.civchip')).toHaveCount(12);
  await expect(ca).toContainText('共 51 个文明可训练，当前显示前 12 个');
  await ca.getByRole('button', { name: /展开其余 39 个/ }).click();
  await expect(ca.locator('.ca-grid a.civchip')).toHaveCount(51);
  const collapse = ca.getByRole('button', { name: /收起至前 12 个/ });
  await collapse.click();
  await expect(ca.locator('.ca-grid a.civchip')).toHaveCount(12);
  await expect(ca.getByRole('button', { name: /展开其余 39 个/ })).toBeFocused();
});

test('#1822 建筑与科技上下文负态、满科技对照入口和独有标题', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setTheme(page, 'dark');
  await open(page, '/building/50?civ=Khitans', '#building h1');
  const buildingCa = page.locator('#building-civs .ca');
  await expect(buildingCa).toContainText('可建造文明');
  await expect(buildingCa.locator('.ca-ratio')).toHaveText('55/56');
  await expect(buildingCa).toContainText('当前：契丹 · 不可用');
  await expect(buildingCa).toContainText('以下 1 个文明不可建造，其余 55 个可用');
  await expect(buildingCa.locator('.ca-grid a.civchip[href$="/civ/Khitans"]')).toHaveCount(1);
  await buildingCa.getByRole('link', { name: '看各文明满科技对照' }).click();
  await expect(page.locator('#building-civ-rank')).toBeInViewport();
  await caHealth(page, 'building50 dark 390');

  await open(page, '/tech/212?civ=Burmese', '#tech h1');
  const techCa = page.locator('#tech-civs .ca');
  await expect(techCa).toContainText('可研究文明');
  await expect(techCa).toContainText('当前：缅甸 · 不可用');
  await expect(techCa).toContainText('以下 1 个文明不可研究，其余 55 个可用');
  await expect(techCa.locator('.ca-grid a.civchip[href$="/civ/Burmese"]')).toHaveCount(1);

  await open(page, '/tech/996?civ=Jurchens', '#tech h1');
  await expect(page.locator('#tech-civs .ca')).toContainText('所属文明');
  await expect(page.locator('#tech-civs .ca')).not.toContainText('当前：');
  await expect(page.locator('#tech-civs .ca .civchip')).toHaveCount(1);
  await open(page, '/tech/1014', '#tech h1');
  await expect(page.locator('#tech-civs .ca')).toContainText('可研究文明');
  await expect(page.locator('#tech-civs .ca .civchip')).toContainText('契丹');
  await expect(page.locator('#tech')).not.toContainText('独特科技');
});

test('#1822 all、minority、unique 三类数据态与折叠数量', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await setTheme(page, 'light');
  for (const [route, root, title, verb] of [
    ['/unit/4', '#unit-related', '可用文明', '训练'],
    ['/building/82', '#building-civs', '可建造文明', '建造'],
    ['/tech/22', '#tech-civs', '可研究文明', '研究'],
  ] as const) {
    await open(page, route, 'h1');
    const ca = page.locator(`${root} .ca`);
    await expect(ca).toContainText(title);
    await expect(ca.locator('.ca-ratio')).toHaveText('56/56');
    await expect(ca).toContainText(`全文明通用 · 所有 56 个文明均可${verb}`);
    await expect(ca.locator('.ca-grid')).toHaveCount(0);
    await ca.getByRole('button', { name: '查看文明列表' }).click();
    await expect(ca.locator('.ca-grid a.civchip')).toHaveCount(12);
    await ca.getByRole('button', { name: /展开其余 44 个/ }).click();
    await expect(ca.locator('.ca-grid a.civchip')).toHaveCount(56);
    await ca.getByRole('button', { name: '收起列表' }).click();
    await expect(ca.locator('.ca-grid')).toHaveCount(0);
  }

  await open(page, '/unit/36', '#unit h1');
  const minority = page.locator('#unit-related .ca');
  await expect(minority.locator('.ca-ratio')).toHaveText('25/56');
  await expect(minority.getByRole('radio', { name: '可用 (25)' })).toHaveAttribute('aria-checked', 'true');
  await expect(minority.locator('.ca-grid a.civchip')).toHaveCount(12);
  await expect(minority.getByRole('button', { name: /展开其余 13 个/ })).toBeVisible();

  await open(page, '/unit/492?civ=Ethiopians', '#unit h1');
  const longest = page.locator('#unit-related .ca');
  await expect(longest).toContainText('当前：埃塞俄比亚 · 可用');
  await expect(longest).toContainText('仅 26 个不可用');
  await expect(longest.locator('.ca-grid a.civchip')).toHaveCount(12);

  await open(page, '/unit/753', '#unit h1');
  const regional = page.locator('#unit-related .ca');
  await expect(regional.locator('.ca-ratio')).toHaveText('2/56');
  await expect(regional.locator('.ca-grid a.civchip')).toHaveCount(2);
  await expect(regional).toContainText('阿兹特克');
  await expect(regional).toContainText('玛雅');
});

test('#1822 键盘漫游与路由切换复位', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await setTheme(page, 'light');
  await open(page, '/unit/77', '#unit h1');
  const ca = page.locator('#unit-related .ca');
  const unavailable = ca.getByRole('radio', { name: '仅 5 个不可用' });
  const available = ca.getByRole('radio', { name: '可用 (51)' });
  await unavailable.focus();
  await expect(unavailable).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(available).toBeFocused();
  await expect(available).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('ArrowLeft');
  await expect(unavailable).toBeFocused();
  await expect(unavailable).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('End');
  await expect(available).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Home');
  await expect(unavailable).toHaveAttribute('aria-checked', 'true');

  await available.click();
  await ca.getByRole('button', { name: /展开其余 39 个/ }).click();
  await expect(ca.locator('.ca-grid a.civchip')).toHaveCount(51);
  await page.goto('./#/unit/492');
  await expect(page.locator('#unit h1')).toContainText('劲弩手');
  const next = page.locator('#unit-related .ca');
  await expect(next).toContainText('仅 26 个不可用');
  await expect(next.locator('.ca-grid a.civchip')).toHaveCount(12);
  await page.goto('./#/unit/77');
  await expect(page.locator('#unit h1')).toContainText('长剑士');
  await expect(ca.locator('.ca-grid a.civchip')).toHaveCount(5);
});

for (const width of [1280, 390, 360])
  for (const theme of ['light', 'dark'] as const)
    test(`#1822 ${theme}@${width} 零溢出、44px 触控盒、不折行与 Axe 对比度`, async ({ page }) => {
      test.setTimeout(60_000);
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      await page.setViewportSize({ width, height: 900 });
      await setTheme(page, theme);
      for (const [route, wait] of [
        ['/unit/492?civ=Ethiopians', '#unit h1'],
        ['/tech/212?civ=Burmese', '#tech h1'],
        ['/building/82', '#building h1'],
      ] as const) {
        await open(page, route, wait);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await caHealth(page, `${route} ${theme}@${width}`);
        const axe = await new AxeBuilder({ page }).include('.ca').withRules(['color-contrast']).analyze();
        expect(
          axe.violations.map((violation) => violation.id),
          `${route} ${theme}@${width} axe`,
        ).toEqual([]);
      }
      expect(errors).toEqual([]);
    });
