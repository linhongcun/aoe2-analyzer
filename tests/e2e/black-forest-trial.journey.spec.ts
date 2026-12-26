import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.describe('黑森林 1v1 三档试算、断网重试与 360/390 双主题旅程（issue 2629）', () => {
  test('手点三档与分享链接重开均真实联动林道与城堡时间线且零旧单局残留', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    await page.goto('./#/sandbox?v=1&map=black-forest&size=1v1&trial=bf_1v1&tier=min&herd=cow');
    await expect(page.getByTestId('bf-trial-panel')).toBeVisible();
    const minWalk = (await page.getByTestId('bf-choke-walkable').textContent()) ?? '';
    await expect(page.getByTestId('sbx-ms-reach_age')).toContainText('17:45.5');
    expect(page.url()).toContain('tier=min');
    expect(page.url()).toContain('herd=cow');
    expect(await page.content()).not.toMatch(/526233032|单局样本试算|本局两家均未观察到家池/);

    // 手点切至典型档，核对实际到达城堡时间线（非单调：17:45.5 -> 17:09.5 -> 17:20.4）
    await page.getByTestId('sbx-result-tier-typical').click();
    await expect(page).toHaveURL(/tier=typical/);
    await expect(page.getByTestId('bf-choke-walkable')).not.toHaveText(minWalk);
    const typWalk = (await page.getByTestId('bf-choke-walkable').textContent()) ?? '';
    await expect(page.getByTestId('sbx-ms-reach_age')).toContainText('17:09.5');

    // 手点切至偏远档，核对林道与城堡时间线同步更新
    await page.getByTestId('sbx-result-tier-max').click();
    await expect(page).toHaveURL(/tier=max/);
    await expect(page.getByTestId('bf-choke-walkable')).not.toHaveText(typWalk);
    const maxWalk = (await page.getByTestId('bf-choke-walkable').textContent()) ?? '';
    await expect(page.getByTestId('sbx-ms-reach_age')).toContainText('17:20.4');

    // 分享链接重开验证三档里程碑与面板数值均一致
    for (const [tier, expectedReach, expectedWalk] of [
      ['min', '17:45.5', minWalk],
      ['typical', '17:09.5', typWalk],
      ['max', '17:20.4', maxWalk],
    ] as const) {
      await page.goto('./#/');
      await page.goto(`./#/sandbox?v=1&map=black-forest&size=1v1&trial=bf_1v1&tier=${tier}&herd=cow`);
      await expect(page.getByTestId('bf-trial-panel')).toBeVisible();
      await expect(page.getByTestId('bf-choke-walkable')).toHaveText(expectedWalk);
      await expect(page.getByTestId('sbx-ms-reach_age')).toContainText(expectedReach);
      await expect(page.getByTestId(`sbx-result-tier-${tier}`)).toHaveAttribute('aria-checked', 'true');
    }
    expect(errors).toEqual([]);
  });

  test('他图首次手选黑森林回到典型档，桌面非排位清单 aria-label 一致（P2-1/P2-3）', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('./#/sandbox?map=arena&tier=max');
    await expect(page.getByTestId('sbx-map-tier-max')).toHaveAttribute('aria-checked', 'true');
    await page.getByTestId('sbx-map-opt-black-forest').click();
    await expect(page.getByTestId('sbx-map-tier-typical')).toHaveAttribute('aria-checked', 'true');
    await page.getByTestId('sbx-map-tier-max').click();
    await expect(page.getByTestId('sbx-map-tier-max')).toHaveAttribute('aria-checked', 'true');
    // 重复点击黑森林保留当前已选档位
    await page.getByTestId('sbx-map-opt-black-forest').click();
    await expect(page.getByTestId('sbx-map-tier-max')).toHaveAttribute('aria-checked', 'true');

    // 桌面展开非排位黑森林 1v1 录像清单，核对表格容器 aria-label
    await page.goto('./#/maps?map=black-forest&size=1v1');
    await page.getByTestId('map-wb-provenance-details').locator('summary').first().click();
    const drawer = page.getByTestId('map-replay-manifest-details');
    await drawer.locator('summary').click();
    await expect(page.getByTestId('map-manifest-table')).toBeVisible();
    await expect(drawer.locator('.map-wb-table-wrap')).toHaveAttribute('aria-label', '1v1 非排位录像清单');
  });

  test('360×820 下模型分包与懒面板分包两路断网重试均恢复且保留 max/cow/v=1/trial', async ({ browser }) => {
    // 1) 拦截模型分包首请求
    const ctxModel = await browser.newContext({ viewport: { width: 360, height: 820 } });
    const pModel = await ctxModel.newPage();
    let modelHits = 0;
    await pModel.route('**/mapModel-black-forest-1v1-*.js', async (route) => {
      modelHits += 1;
      if (modelHits === 1) { await route.abort('failed'); return; }
      await route.continue();
    });
    await pModel.goto('./#/sandbox?v=1&map=black-forest&size=1v1&trial=bf_1v1&tier=max&herd=cow');
    await expect(pModel.getByRole('alert')).toContainText('黑森林 1v1 资料加载失败');
    expect(modelHits).toBe(1);
    await pModel.getByRole('button', { name: '重新加载' }).click();
    await expect(pModel.getByTestId('bf-trial-panel')).toHaveCount(1);
    expect(modelHits).toBe(2);
    expect(pModel.url()).toMatch(/v=1.*tier=max.*herd=cow|tier=max.*herd=cow/);
    expect(await pModel.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await ctxModel.close();

    // 2) 拦截懒面板分包首请求，局部重试不丢外层规划器状态
    const ctxPanel = await browser.newContext({ viewport: { width: 360, height: 820 } });
    const pPanel = await ctxPanel.newPage();
    let panelHits = 0;
    await pPanel.route('**/BlackForestTrialPanel-*.js', async (route) => {
      panelHits += 1;
      if (panelHits === 1) { await route.abort('failed'); return; }
      await route.continue();
    });
    await pPanel.goto('./#/sandbox?v=1&map=black-forest&size=1v1&trial=bf_1v1&tier=max&herd=cow');
    await expect(pPanel.getByTestId('bf-panel-load-error')).toBeVisible();
    expect(panelHits).toBe(1);
    await pPanel.getByTestId('bf-panel-retry-btn').click();
    await expect(pPanel.getByTestId('bf-panel-load-error')).toHaveCount(0);
    await expect(pPanel.getByTestId('bf-trial-panel')).toHaveCount(1);
    expect(panelHits).toBe(2);
    expect(pPanel.url()).toContain('tier=max');
    expect(pPanel.url()).toContain('herd=cow');
    expect(pPanel.url()).toContain('trial=bf_1v1');
    expect(await pPanel.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await ctxPanel.close();
  });

  test('360/390 双主题零横溢且 Axe wcag2a/wcag2aa 零违规', async ({ page }) => {
    for (const vp of [{ width: 360, height: 820 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(vp);
      for (const theme of ['light', 'dark'] as const) {
        await page.goto('./#/sandbox?v=1&map=black-forest&size=1v1&trial=bf_1v1&tier=typical');
        await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
        await expect(page.getByTestId('bf-trial-panel')).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${vp.width}-${theme}`).toBe(true);
        const violations = (await new AxeBuilder({ page }).include('[data-testid="bf-trial-panel"]').withTags(['wcag2a', 'wcag2aa']).analyze()).violations;
        expect(violations, `${vp.width}-${theme}`).toEqual([]);
      }
    }
  });
});
