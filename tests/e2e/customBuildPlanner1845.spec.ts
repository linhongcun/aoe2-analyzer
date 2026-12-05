import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const hashQuery = (page: Page) => new URLSearchParams(new URL(page.url()).hash.split('?')[1] ?? '');
const tab = (page: Page) => page.getByRole('tab', { name: /自定义目标规划/ });

async function pickCiv(page: Page, en: string, zh: string) {
  await page.locator('#bociv').click();
  const dialog = page.getByRole('dialog', { name: '文明' });
  await dialog.getByRole('combobox').fill(zh);
  await dialog.locator(`[data-civ="${en}"]`).click();
}

test('issue 1845 自定义入口、快捷示例、实算结果与模板隔离', async ({ page }) => {
  await page.goto('./#/builds');
  await expect(page.locator('[data-t="build-order"]')).toHaveCount(8);
  await expect(page.locator('.cbo')).toHaveCount(0);
  await pickCiv(page, 'Bengalis', '孟加拉');
  await tab(page).click();
  await expect.poll(() => hashQuery(page).get('mode')).toBe('custom');
  await expect(page.getByRole('heading', { name: '实战快捷示例' })).toBeVisible();
  await expect(page.getByRole('button', { name: /孟加拉 · 拍堡出战车/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /直城双马厩骑士/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /高棉 · 免前置出重弩战象/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /匈奴 · 封建免房斥候/ })).toBeVisible();
  await page.getByRole('button', { name: /孟加拉 · 拍堡出战车/ }).click();
  await expect(page.getByRole('heading', { name: /孟加拉 · 城堡自定义开局/ })).toBeVisible({ timeout: 20000 });
  await expect(page.getByText('实算可行')).toBeVisible();
  await expect(page.getByRole('region', { name: '时间线' })).toBeVisible();
  await expect(page.getByText('落地稳态分民核对')).toBeVisible();
  await expect(page.getByRole('heading', { name: /手动微调/ })).toBeVisible();
  await expect.poll(() => hashQuery(page).get('v')).toBe('1');
  const alerts = await page.getByRole('alert').count();
  expect(alerts).toBeLessThanOrEqual(1);
});

test('issue 1845 分享重放、容错、微调守恒与模板回归', async ({ page }) => {
  await page.goto('./#/builds?mode=custom&v=1&civ=Bengalis&bld=82:1&tech=202&loom=dark&prod=83:109:1,1759:82:1&maint=1&deer=0&dist=4&house=1');
  await expect(page.getByRole('heading', { name: /孟加拉 · 城堡自定义开局/ })).toBeVisible({ timeout: 20000 });
  await expect(page.getByRole('button', { name: '复制链接' }).first()).toBeEnabled();
  await page.getByRole('button', { name: /采金切入减少/ }).click();
  await expect.poll(() => hashQuery(page).get('ov')).toContain('gd:');
  await page.getByRole('button', { name: /恢复引擎推荐值/ }).click();
  await expect.poll(() => hashQuery(page).get('ov')).toBeNull();

  await page.goto('./#/builds?mode=custom&v=2&civ=NoSuch&age=4&bld=999:9&prod=999:999:9&ov=fv:99&x-unrelated=keep');
  await expect(page.getByText(/分享链接已自动容错修正/)).toBeVisible();
  await expect.poll(() => hashQuery(page).get('x-unrelated')).toBe('keep');

  await page.goto('./#/builds');
  await expect(page.locator('[data-t="build-order"]')).toHaveCount(8);
  await page.goto('./#/builds?bo=fast-castle-knights');
  await expect(page.getByRole('list', { name: '时间线' })).toBeVisible();
});

test('issue 1845 移动视口不横向溢出且热区达标', async ({ page }) => {
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('./#/builds?mode=custom&v=1&civ=Bengalis&bld=82:1&prod=83:109:1,1759:82:1');
    await expect(page.getByRole('heading', { name: /孟加拉 · 城堡自定义开局/ })).toBeVisible({ timeout: 20000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const small = await page.locator('button, select, input, summary').evaluateAll((nodes) =>
      nodes
        .filter((n) => {
          const r = n.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && (r.width < 43 || r.height < 43);
        })
        .map((n) => `${n.tagName}:${n.textContent?.slice(0, 12)}`),
    );
    expect(small).toEqual([]);
  }
});

test('issue 1845 Axe WCAG AA 自定义结果与模板目录零违规', async ({ page }) => {
  await page.goto('./#/builds?mode=custom&v=1&civ=Bengalis&bld=82:1&prod=83:109:1,1759:82:1');
  await expect(page.getByRole('region', { name: '时间线' })).toBeVisible({ timeout: 20000 });
  const custom = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(custom.violations).toEqual([]);
  await page.goto('./#/builds');
  const templates = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(templates.violations).toEqual([]);
});
