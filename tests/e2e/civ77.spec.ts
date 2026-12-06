import { expect, test } from '@playwright/test';

for (const width of [360, 375, 390, 1280]) {
  test(`文明详情入口与套件 ${width}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (e) => {
      if (e.type() === 'error') errors.push(e.text());
    });
    await page.goto('./#/civ/Mongols');
    const uniqueUnits = page.getByTestId('civ-unique-units');
    await expect(uniqueUnits).toContainText('蒙古突骑');
    await expect(page.locator('main')).not.toContainText('芒古代');
    await expect(page.locator('#formations')).toBeVisible();
    const buildsLink = page.getByTestId('civ-related-tools').getByRole('link', { name: '开局流程', exact: true });
    await expect(buildsLink).toHaveAttribute('href', '#/sandbox?civ=Mongols');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await uniqueUnits.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath(`civ-${width}.png`), fullPage: true });
    await buildsLink.click();
    await expect(page).toHaveURL(/#\/sandbox\?civ=Mongols/);
    await expect(page.getByText('加载中', { exact: true })).toHaveCount(0);
    await page.goBack();
    await expect(page.locator('header.civ-identity h1')).toContainText('蒙古');
    await page.goto('./#/civ/Vietnamese');
    await expect(page.getByTestId('civ-unique-units')).toContainText('藤弓兵');
    expect(errors).toEqual([]);
  });
}
