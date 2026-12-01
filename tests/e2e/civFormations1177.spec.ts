import { expect, test } from '@playwright/test';

const weiHash = '#/civ/Wei#formation-wei-hussar-xianbei';

for (const width of [1280, 360]) {
  test(`#1698 ${width}px 魏鲜卑过渡路线保留旧锚点与当前核心`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`./${weiHash}`);

    const section = page.locator('#formations');
    await expect(section.getByRole('tab')).toHaveCount(4);
    const route = section.locator('article');
    await expect(route).toHaveCount(1);
    await expect(route.getByRole('heading', { name: '鲜卑过渡' })).toBeVisible();
    await expect(route.locator('.formation-condition')).toContainText('当前场景');
    await expect(route.locator('.formation-status')).toContainText('过渡窗口未实战验证');
    await expect(route.getByRole('heading', { name: '城堡阶段' })).toBeVisible();
    await expect(route.getByRole('heading', { name: '早帝王延续' })).toBeVisible();
    await expect(route).toContainText('不要求先做翼骑兵、精锐护甲或曹操');
    await expect(route.locator('.formation-scenario-panel')).toHaveCount(0);
    await expect(route.locator('a[href*="/unit/441"], a[href*="/tech/1062"], a[href*="/unit/1954"]')).toHaveCount(0);

    const lightCavalry = route.getByRole('link', { name: /轻型骑兵/ });
    const xianbei = route.getByRole('link', { name: /鲜卑掠骑兵/ });
    await expect(lightCavalry).toBeVisible();
    await expect(xianbei).toBeVisible();
    await expect(lightCavalry).toHaveAttribute('href', '#/unit/546?civ=Wei');
    await expect(xianbei).toHaveAttribute('href', '#/unit/1952?civ=Wei');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    await lightCavalry.press('Enter');
    await expect(page).toHaveURL(/#\/unit\/546\?civ=Wei(?:&[^#]*)?$/);
    await page.goBack();
    await expect(page).toHaveURL(/#\/civ\/Wei#formation-wei-hussar-xianbei$/);
    await expect(lightCavalry).toBeFocused();
  });
}
