import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const BASE_PROD_URL = '/#/production?civ=Saxons&age=4&walk=3&farm=1&techs=13,14,55,182,202,203,213,221,249,278,315&rows=2706:82:2';

test.describe('前线拍建筑与撒克逊 1469/1465 端到端旅程', () => {
  test('生产页 stc 0 到 4、前线建筑合并与施工直达、资源点补齐与累计速查卡', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(BASE_PROD_URL);
    await expect(page.getByTestId('production-total')).toContainText('46');

    // stc 键盘/点击切换 0 -> 4
    await page.getByTestId('production-stc-4').click();
    await expect(page).toHaveURL(/stc=4/);
    await expect(page.getByTestId('production-total')).toContainText('37');

    // 切回 0 添加前线大型箭塔 235 (1m) 核对合并 53 vs 单独 54
    await page.getByTestId('production-stc-0').click();
    await expect(page.getByTestId('production-total')).toContainText('46');
    await page.getByTestId('frontline-add-btn').click();
    await expect(page.getByTestId('frontline-row-0')).toBeVisible();
    await page.locator('#frontline-bldg-0').click();
    await page.locator('[role="option"][data-building="235"]').click();
    await page.getByTestId('frontline-period-0').fill('1');
    await page.getByTestId('frontline-period-0').blur();
    await expect(page.getByTestId('production-total')).toContainText('53');
    await expect(page.getByTestId('frontline-summary-compare')).toContainText('+7');

    // 打开多元供给，验证 sdrop 1.0 -> 一键补齐 12.5 与累计卡
    await page.locator('#production-supply-toggle').click();
    await page.locator('#production-supply-body input[type="checkbox"]').first().check();
    const sdropInput = page.getByTestId('production-supply-sdrop');
    await sdropInput.fill('1');
    await expect(page.getByTestId('production-total')).toContainText('56');
    await page.getByTestId('sdrop-fill-gap').click();
    await expect(sdropInput).toHaveValue('12.5');
    await expect(page.getByTestId('production-total')).toContainText('88');
    await expect(page.getByTestId('sdrop-cum-card')).toBeVisible();
    await page.getByTestId('sdrop-link-0').click();
    await expect(page.getByTestId('sdrop-cum-input')).toHaveValue('13');
    await expect(page.getByTestId('sdrop-cum-card')).toContainText('余石 +5 石');

    // 从生产前线行点入施工页 0 错加载
    await page.getByTestId('frontline-construct-0').click();
    await expect(page).toHaveURL(/#\/construction\?/);
    await expect(page.locator('[role="alert"]')).toHaveCount(0);
  });

  test('训练总价 stc=4 与阵容推荐 stc/前线外算双向往返', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/#/production?mode=train-total&civ=Saxons&age=4&units=2706:60,331:4&stc=4');
    await expect(page.getByTestId('train-total-page')).toBeVisible();
    await expect(page.locator('[data-testid="train-total-page"]')).toContainText('4,640');
    await expect(page.locator('[data-testid="train-total-page"]')).toContainText('2,480');

    // 阵容推荐：撒克逊 0 -> 4 控更新稳态村民，开启前线外算并去生产页精调
    await page.goto('/#/formations?civ=Saxons&age=4&route=saxons-retainer-tower');
    await expect(page.getByTestId('fm-stc')).toBeVisible();
    await page.getByTestId('fm-stc-4').click();
    await expect(page).toHaveURL(/stc=4/);
    await page.locator('#fm-frontline-title').click();
    await page.getByTestId('fm-frontline-preset-btn').click();
    await expect(page.getByTestId('fm-frontline-summary')).toBeVisible();
    await page.getByTestId('fm-frontline-to-prod').click();
    await expect(page).toHaveURL(/#\/production\?.*fm=/);
    await expect(page.getByTestId('production-origin-banner')).toBeVisible();
    await expect(page.getByTestId('production-stc-4')).toHaveAttribute('aria-checked', 'true');
  });

  test('360px 窄屏唯一 alert 与 Axe 无障碍基线', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/#/production?civ=Saxons&age=4&stc=9&fb=235:99');
    await expect(page.locator('[role="alert"]')).toHaveCount(1);
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).disableRules(['color-contrast']).analyze();
    expect(axe.violations).toEqual([]);
  });
});
