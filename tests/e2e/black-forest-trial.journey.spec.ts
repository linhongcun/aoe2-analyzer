import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.describe('黑森林 1v1 三档试算、断网重试与 360/390 双主题旅程（issue 2629）', () => {
  test('手点三档与分享链接重开均真实联动数值且零旧单局残留', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    await page.goto('./#/sandbox?v=1&map=black-forest&size=1v1&trial=bf_1v1&tier=min&herd=cow');
    await expect(page.getByTestId('bf-trial-panel')).toBeVisible();
    const minWalk = (await page.getByTestId('bf-choke-walkable').textContent()) ?? '';
    expect(page.url()).toContain('tier=min');
    expect(page.url()).toContain('herd=cow');
    expect(await page.content()).not.toMatch(/526233032|单局样本试算|本局两家均未观察到家池/);

    // 手点切至偏远档，核对数值变化与 URL
    await page.getByTestId('sbx-result-tier-max').click();
    await expect(page).toHaveURL(/tier=max/);
    await expect(page.getByTestId('bf-choke-walkable')).not.toHaveText(minWalk);
    const maxWalk = (await page.getByTestId('bf-choke-walkable').textContent()) ?? '';

    // 分享链接重开验证数值与档位一致
    const reopenUrl = page.url();
    await page.goto('./#/');
    await page.goto(reopenUrl);
    await expect(page.getByTestId('bf-trial-panel')).toBeVisible();
    await expect(page.getByTestId('bf-choke-walkable')).toHaveText(maxWalk);
    await expect(page.getByTestId('sbx-result-tier-max')).toHaveAttribute('aria-checked', 'true');
    expect(errors).toEqual([]);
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
