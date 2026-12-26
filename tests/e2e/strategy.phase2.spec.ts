/** 战略模块二期（issue 2645）全 4 图双向导流、6 专题交互、黑森林 1v1 小样本提示与双主题移动 Axe E2E。 */
import AxeBuilder from '@axe-core/playwright';
import { applyTheme, expect, expectNoHorizontalOverflow, nextFrames, openRoute, test } from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

test('all 4 maps link bi-directionally with #/maps and restore focus on Back', async ({ page }) => {
  const cases = [
    { mapId: 'arena', sizeParam: '', expectedHref: '#/strategy?map=arena&topic=relics' },
    { mapId: 'arabia', sizeParam: '', expectedHref: '#/strategy?map=arabia&topic=hill-control' },
    { mapId: 'black-forest', sizeParam: '', expectedHref: '#/strategy?map=black-forest&topic=chokepoint' },
    { mapId: 'nomad', sizeParam: '', expectedHref: '#/strategy?map=nomad&topic=dock-boom' },
  ] as const;

  for (const c of cases) {
    await openRoute(page, `/maps?map=${c.mapId}${c.sizeParam}`, '[data-testid="map-strategy-card"]', {
      viewport: { width: 1280, height: 900 },
      waitFonts: true,
    });
    const link = page.locator('[data-testid="map-strategy-link"]');
    await expect(link).toHaveAttribute('href', c.expectedHref);
    await link.scrollIntoViewIfNeeded();
    await link.click();
    await expect(page.locator('#strategy-page')).toBeVisible();
    await expect(page.locator('#strategy-results')).toBeVisible();

    await page.goBack();
    await expect(page.locator('[data-testid="map-strategy-link"]')).toBeVisible();
    await nextFrames(page, 4);
    const focused = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
    expect(focused, `${c.mapId} POP return focus`).toBe('map-strategy-link');
  }
});

test('desktop switching across 3 new maps and 6 topics verifies real numbers, BF 1v1 guard, and outbound 1v1 hrefs', async ({ page }) => {
  // Arabia hill-control
  await openRoute(page, '/strategy?map=arabia&topic=hill-control', '#strategy-results', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('#strategy-results')).toContainText('16.25');
  await expect(page.locator('#strategy-results')).toContainText('17');

  // Switch to arabia feudal-pressure
  await page.getByRole('button', { name: '快攻转金' }).click();
  await expect(page.locator('#strategy-results')).toContainText('47.52 秒');
  await expect(page.locator('#strategy-results')).toContainText('44.64 金');

  // Switch to black-forest (default 4v4) and check 40 石 / 48.0 秒
  await page.getByRole('button', { name: '黑森林战略' }).click();
  await expect(page.locator('#strategy-results')).toContainText('40 石 / 48.0 秒');
  await expect(page.locator('#strategy-results')).not.toContainText('非排位，探索视野');

  // Switch black-forest to 1v1: verifies small sample + unranked explored notice & explicit size=1v1 outbound link
  await page.getByRole('button', { name: '1v1' }).click();
  await expect(page.locator('#strategy-results')).toContainText('非排位，探索视野，不能代表常态。');
  const bfMapsLink = page.locator('#strategy-page a', { hasText: '地图资料（黑森林）' });
  await expect(bfMapsLink).toHaveAttribute('href', '#/maps?map=black-forest&size=1v1');

  // Switch to black-forest tree-cut & check Khmer castle route
  await page.getByRole('button', { name: '薄林切林' }).click();
  await expect(page.locator('#strategy-results')).toContainText('重弩战象');
  await expect(page.locator('#strategy-results')).toContainText('无需升级');

  // Switch to nomad (default 1v1 dock-boom) & check payback + explicit size=1v1 outbound link
  await page.getByRole('button', { name: '游牧战略' }).click();
  await expect(page.locator('#strategy-results')).toContainText('16.83 分钟回本');
  const nomadMapsLink = page.locator('#strategy-page a', { hasText: '地图资料（游牧）' });
  await expect(nomadMapsLink).toHaveAttribute('href', '#/maps?map=nomad&size=1v1');

  // Switch to nomad close-neighbor & check Spanish castle / siege example
  await page.getByRole('button', { name: '近邻拍堡' }).click();
  await expect(page.locator('#strategy-results')).toContainText('46.15 秒');
  await expect(page.locator('#strategy-results')).toContainText('75.0 秒');

  // Verify invalid query fails closed
  await openRoute(page, '/strategy?map=black-forest&topic=chokepoint&wsrc=custom', '#strategy-page', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('.st-banner-bad[role="alert"]')).toContainText('部分条件无效');
});

test('mobile 360x800 and 390x844 light/dark pass zero overflow and WCAG 2.1 A/AA Axe across all 6 topics', async ({ page }) => {
  const routes = [
    '/strategy?map=arabia&topic=hill-control',
    '/strategy?map=arabia&topic=feudal-pressure',
    '/strategy?map=black-forest&topic=chokepoint',
    '/strategy?map=black-forest&topic=tree-cut',
    '/strategy?map=nomad&topic=dock-boom',
    '/strategy?map=nomad&topic=close-neighbor',
  ] as const;

  for (const vp of [{ width: 360, height: 800 }, { width: 390, height: 844 }] as const) {
    for (const r of routes) {
      await openRoute(page, r, '#strategy-results', { viewport: vp, waitFonts: true });
      for (const theme of ['light', 'dark'] as const) {
        await applyTheme(page, theme);
        await page.evaluate(() => Promise.all(document.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {}))));
        await nextFrames(page, 2);
        await expectNoHorizontalOverflow(page, `${r} ${theme}@${vp.width}`);
        const axe = await new AxeBuilder({ page }).include('#strategy-page').withTags(AXE_TAGS).analyze();
        expect(axe.violations, `${r} ${theme}@${vp.width} axe`).toEqual([]);
      }
    }
  }
});
