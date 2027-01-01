import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const BASE_PROD_URL = './#/production?civ=Saxons&age=4&walk=3&farm=1&techs=13,14,55,182,202,203,213,221,249,278,315&rows=2706:82:2';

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
    await page.goto('./#/production?mode=train-total&civ=Saxons&age=4&units=2706:60,331:4&stc=4');
    await expect(page.getByTestId('train-total-page')).toBeVisible();
    await expect(page.locator('[data-testid="train-total-page"]')).toContainText('4,640');
    await expect(page.locator('[data-testid="train-total-page"]')).toContainText('2,480');

    // 阵容推荐：撒克逊 0 -> 4 控更新稳态村民，开启前线外算并去生产页精调
    await page.goto('./#/formations?civ=Saxons&age=4&route=saxons-retainer-tower');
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
    await page.goto('./#/production?civ=Saxons&age=4&stc=9&fb=235:99');
    await expect(page.locator('[role="alert"]')).toHaveCount(1);
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).disableRules(['color-contrast']).analyze();
    expect(axe.violations).toEqual([]);
  });

  test('R1 P1-1/2: 逐键 sdrop=12.5、越界 16、重复参数与前线周期 20/0/导航同步及 fm 阻断', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${BASE_PROD_URL}&fb=235:1&sup=1&sdrop=1`);
    await expect(page.getByTestId('production-total')).toContainText('56');

    // P1-1: 全选 sdrop 逐键输入 12.5 -> 88 人
    const sdropInput = page.getByTestId('production-supply-sdrop');
    await sdropInput.click();
    await sdropInput.press('ControlOrMeta+a');
    await sdropInput.pressSequentially('12.5');
    await expect(sdropInput).toHaveValue('12.5');
    await expect(page).toHaveURL(/sdrop=12\.5/);
    await expect(page.getByTestId('production-total')).toContainText('88');

    // P1-1: 逐键输入 16 保留输入并报错阻断（不静默归零）
    await sdropInput.click();
    await sdropInput.press('ControlOrMeta+a');
    await sdropInput.pressSequentially('16');
    await expect(sdropInput).toHaveValue('16');
    await expect(page.getByTestId('sdrop-error')).toBeVisible();
    await expect(page.getByTestId('sdrop-fill-gap')).toBeDisabled();
    await expect(page.locator('[role="alert"]')).toBeVisible();
    await page.getByTestId('sdrop-restore').click();
    await expect(sdropInput).toHaveValue('1');
    await expect(page.getByTestId('production-total')).toContainText('56');

    // P1-1: URL 重复 sdrop=1&sdrop=2 报错阻断
    await page.goto(`${BASE_PROD_URL}&fb=235:1&sup=1&sdrop=1&sdrop=2`);
    await expect(page.locator('[role="alert"]')).toContainText('重复');
    await expect(page.getByTestId('production-total')).toHaveCount(0);

    // P1-2: 逐键输入周期 20 后失焦，保留错误草稿不静默按 2 计算
    await page.goto(`${BASE_PROD_URL}&fb=235:1`);
    await expect(page.getByTestId('production-total')).toContainText('53');
    const periodInput = page.getByTestId('frontline-period-0');
    await periodInput.click();
    await periodInput.press('ControlOrMeta+a');
    await periodInput.pressSequentially('20');
    await periodInput.blur();
    await expect(periodInput).toHaveValue('20');
    await expect(page.getByTestId('frontline-error-0')).toBeVisible();
    await expect(page.getByTestId('production-total')).toHaveCount(0);
    await expect(page.locator('[role="alert"]')).toBeVisible();

    // P1-2: 合法输入 2 后同标签切到 fb=235:1 再前进后退，输入框与账本严格同步
    await periodInput.click();
    await periodInput.press('ControlOrMeta+a');
    await periodInput.pressSequentially('2');
    await expect(page).toHaveURL(/fb=235%3A2|fb=235:2/);
    await expect(page.getByTestId('production-total')).toContainText('50');
    await page.goto(`${BASE_PROD_URL}&fb=235:1`);
    await expect(periodInput).toHaveValue('1');
    await expect(page.getByTestId('production-total')).toContainText('53');
    await page.goBack();
    await expect(periodInput).toHaveValue('2');
    await expect(page.getByTestId('production-total')).toContainText('50');
    await page.goForward();
    await expect(periodInput).toHaveValue('1');
    await expect(page.getByTestId('production-total')).toContainText('53');

    // P1-2: 带有效 fm 来源时输入周期 0 -> 隐藏旧合计且禁用应用回填
    await page.goto('./#/formations?civ=Saxons&age=4&route=saxons-retainer-tower&stc=4&fb=235:1');
    await page.getByTestId('fm-frontline-to-prod').click();
    await expect(page).toHaveURL(/#\/production\?.*fm=/);
    await expect(page.getByTestId('production-apply-backfill')).toBeEnabled();
    const fmPeriod = page.getByTestId('frontline-period-0');
    await fmPeriod.click();
    await fmPeriod.press('ControlOrMeta+a');
    await fmPeriod.pressSequentially('0');
    await expect(page.getByTestId('production-total')).toHaveCount(0);
    await expect(page.getByTestId('production-apply-backfill')).toBeDisabled();
  });

  test('R1 P1-3/P2-4: 阵容不可建造建筑撤合计拒带出、部分坏行保留、失焦保错与带行可折叠', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    // P1-3: fb=235:1,1665:2 不显示免费、不报另计 8 人、不给带错跳转；主稳态保持可见
    await page.goto('./#/formations?civ=Saxons&age=4&route=saxons-retainer-tower&fb=235:1,1665:2');
    await expect(page.getByTestId('fm-frontline-row-1')).toBeVisible();
    await expect(page.getByTestId('fm-frontline-row-1')).not.toContainText('免费');
    await expect(page.getByTestId('fm-frontline-row-1')).toContainText('不可建造');
    await expect(page.getByTestId('fm-frontline-summary')).toHaveCount(0);
    await expect(page.getByTestId('fm-frontline-to-prod')).toHaveCount(0);
    await expect(page.getByTestId('fm-steady-workspace')).toBeVisible();

    // P1-3: 仅留 1665:2 不报另计 0 人
    await page.goto('./#/formations?civ=Saxons&age=4&route=saxons-retainer-tower&fb=1665:2');
    await expect(page.getByTestId('fm-frontline-row-0')).toContainText('不可建造');
    await expect(page.getByTestId('fm-frontline-summary')).toHaveCount(0);

    // P1-3: 部分坏行 fb=235:1,109:0 保留两行且 row-1 显示行错误
    await page.goto('./#/formations?civ=Saxons&age=4&route=saxons-retainer-tower&fb=235:1,109:0');
    await expect(page.getByTestId('fm-frontline-row-0')).toBeVisible();
    await expect(page.getByTestId('fm-frontline-row-1')).toBeVisible();
    await expect(page.getByTestId('fm-frontline-period-1')).toHaveValue('0');
    await expect(page.getByTestId('fm-frontline-error-1')).toBeVisible();
    await expect(page.getByTestId('fm-frontline-summary')).toHaveCount(0);

    // P1-2 (formations): 失焦保留错误草稿并撤下合计
    await page.goto('./#/formations?civ=Saxons&age=4&route=saxons-retainer-tower&fb=235:1');
    await expect(page.getByTestId('fm-frontline-summary')).toBeVisible();
    const fmP0 = page.getByTestId('fm-frontline-period-0');
    await fmP0.click();
    await fmP0.press('ControlOrMeta+a');
    await fmP0.pressSequentially('20');
    await fmP0.blur();
    await expect(fmP0).toHaveValue('20');
    await expect(page.getByTestId('fm-frontline-error-0')).toBeVisible();
    await expect(page.getByTestId('fm-frontline-summary')).toHaveCount(0);

    // P2-4: 带行入场后连续点击两次标题正确切换 true -> false -> true
    await page.goto('./#/formations?civ=Saxons&age=4&route=saxons-retainer-tower&fb=235:1');
    const toggle = page.locator('#fm-frontline-title');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  });

  test('R1 P2-1/2/3: 满行完整 WCAG 2.1 A/AA Axe、步进按钮热区 >= 44px 与 360 宽单套底抽屉头部', async ({ page }) => {
    // 1280px 带前线行 + sdrop 核对步进热区与完整 Axe
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${BASE_PROD_URL}&fb=235:1&sup=1&sdrop=1`);
    await expect(page.getByTestId('frontline-row-0')).toBeVisible();
    const prodAxe1280 = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).disableRules(['color-contrast']).analyze();
    expect(prodAxe1280.violations).toEqual([]);
    for (const sel of [
      'button[aria-label="资源点节奏减 0.5 座/分"]',
      'button[aria-label="资源点节奏加 0.5 座/分"]',
      'button[aria-label="前线建筑 1 周期减 0.5 分钟"]',
      'button[aria-label="前线建筑 1 周期加 0.5 分钟"]',
    ]) {
      const box = await page.locator(sel).boundingBox();
      expect(box && box.width >= 44 && box.height >= 44, sel).toBe(true);
    }

    // 360px 窄屏核对步进热区 >= 44px、单套底抽屉头部与无横溢
    await page.setViewportSize({ width: 360, height: 800 });
    for (const sel of [
      'button[aria-label="资源点节奏减 0.5 座/分"]',
      'button[aria-label="资源点节奏加 0.5 座/分"]',
      'button[aria-label="累计资源点减 1 座"]',
      'button[aria-label="累计资源点加 1 座"]',
      'button[aria-label="前线建筑 1 周期减 0.5 分钟"]',
      'button[aria-label="前线建筑 1 周期加 0.5 分钟"]',
    ]) {
      const box = await page.locator(sel).boundingBox();
      expect(box && box.width >= 44 && box.height >= 44, `360 ${sel}`).toBe(true);
    }
    await page.locator('#frontline-bldg-0').click();
    const dialog = page.locator('[role="dialog"]');
    await expect(dialog).toBeVisible();
    const visTitles = await dialog.locator('.up-sheet-title, .uop-dialog-title').filter({ visible: true }).count();
    const visCloses = await dialog.locator('button[aria-label="关闭"]').filter({ visible: true }).count();
    expect(visTitles).toBe(1);
    expect(visCloses).toBe(1);
    await page.keyboard.press('Escape');

    // 阵容页带行状态完整 Axe 2.1 A/AA
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('./#/formations?civ=Saxons&age=4&route=saxons-retainer-tower&fb=235:1');
    await expect(page.getByTestId('fm-frontline-row-0')).toBeVisible();
    const fmAxe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).disableRules(['color-contrast']).analyze();
    expect(fmAxe.violations).toEqual([]);
  });

  test('R2 P1-1..4: 阵容全入口联动拦截、同建筑分行 fm 往返、折叠供给保错与多行坏链修复保焦', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });

    // R2 P1-1: 逐键改 20 失焦、235:1,109:0 与 235:1,1665:2 统一禁用复制/抽屉/供给精调链接，主稳态保持可见
    await page.goto('./#/formations?civ=Saxons&age=4&route=saxons-retainer-tower&fb=235:1');
    await expect(page.getByTestId('fm-action-production')).toBeEnabled();
    const fmP0 = page.getByTestId('fm-frontline-period-0');
    await fmP0.click();
    await fmP0.press('ControlOrMeta+a');
    await fmP0.pressSequentially('20');
    await fmP0.blur();
    await expect(page.getByTestId('fm-frontline-error-0')).toBeVisible();
    await expect(page.getByTestId('fm-action-production')).toBeDisabled();
    await expect(page.getByTestId('formation-copy-link')).toBeDisabled();
    await expect(page.getByTestId('fm-steady-workspace')).toBeVisible();

    await page.goto('./#/formations?civ=Saxons&age=4&route=saxons-retainer-tower&fb=235:1,109:0');
    await expect(page.getByTestId('fm-frontline-error-1')).toBeVisible();
    await expect(page.getByTestId('fm-action-production')).toBeDisabled();
    await expect(page.getByTestId('formation-copy-link')).toBeDisabled();
    await page.getByTestId('fm-steady-supply-toggle').click();
    await expect(page.getByTestId('fm-steady-supply-production')).toBeDisabled();

    await page.goto('./#/formations?civ=Saxons&age=4&route=saxons-retainer-tower&fb=235:1,1665:2');
    await expect(page.getByTestId('fm-frontline-row-1')).toContainText('不可建造');
    await expect(page.getByTestId('fm-action-production')).toBeDisabled();
    await expect(page.getByTestId('formation-copy-link')).toBeDisabled();

    // R2 P1-2: 手填同建筑分行 235:1,235:1.5 -> 去持续生产精调正常识别来源并可回填
    await page.goto('./#/formations?civ=Saxons&age=4&route=saxons-retainer-tower&fb=235:1');
    await page.getByTestId('fm-frontline-add-btn').click();
    await expect(page).toHaveURL(/fb=235(%3A|:)1(%2C|,)235(%3A|:)1\.5/);
    await page.getByTestId('fm-frontline-to-prod').click();
    await expect(page).toHaveURL(/#\/production\?.*fm=/);
    await expect(page.getByTestId('production-origin-banner')).toBeVisible();
    await expect(page.getByTestId('production-origin-banner')).not.toContainText('无法识别');
    await expect(page.getByTestId('production-apply-backfill')).toBeEnabled();

    // R2 P1-3: sdrop=16 报错后折叠供给面板仍保持报错/无合计/禁用回填与复制，再展开仍显示 16
    await page.locator('#production-supply-toggle').click();
    await page.locator('#production-supply-body input[type="checkbox"]').first().check();
    await page.getByTestId('sdrop-fill-gap').click();
    const sdrop = page.getByTestId('production-supply-sdrop');
    await sdrop.click();
    await sdrop.press('ControlOrMeta+a');
    await sdrop.pressSequentially('16');
    await expect(page.getByTestId('sdrop-error')).toBeVisible();
    await expect(page.getByTestId('production-total')).toHaveCount(0);
    await expect(page.getByTestId('production-apply-backfill')).toBeDisabled();
    await page.locator('#production-supply-toggle').click();
    await expect(page.locator('[role="alert"]')).toBeVisible();
    await expect(page.getByTestId('production-total')).toHaveCount(0);
    await expect(page.getByTestId('production-apply-backfill')).toBeDisabled();
    await page.locator('#production-supply-toggle').click();
    await expect(page.getByTestId('production-supply-sdrop')).toHaveValue('16');
    await expect(page.getByTestId('sdrop-error')).toBeVisible();

    // R2 P1-4: 生产页 fb=235:1,109:0 全选第二行逐键输入 12.5 全程不折叠不失焦，最终报价 55 人
    await page.goto(`${BASE_PROD_URL}&fb=235:1,109:0`);
    const p1 = page.getByTestId('frontline-period-1');
    await expect(p1).toBeVisible();
    await p1.click();
    await p1.press('ControlOrMeta+a');
    await p1.pressSequentially('12.5');
    await expect(p1).toBeFocused();
    await expect(p1).toHaveValue('12.5');
    await expect(page).toHaveURL(/fb=235(%3A|:)1(%2C|,)109(%3A|:)12\.5/);
    await expect(page.getByTestId('production-total')).toContainText('55');
  });
});
