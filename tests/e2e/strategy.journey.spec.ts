/** 战略模块（issue 2665）全链路 E2E：首页 5 卡三列防挤压、窄桌面顶栏、地图导流与 POP 回焦、纯单方双专题与双主题 Axe。 */
import AxeBuilder from '@axe-core/playwright';
import { applyTheme, expect, expectNoHorizontalOverflow, nextFrames, openRoute, test } from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

test('home 5-card 3-column grid keeps zero inner overflow at 1100/1280/1440 and topbar fits 901-1020', async ({ page }) => {
  for (const width of [1100, 1280, 1440] as const) {
    await openRoute(page, '/', '#home [data-preview="strategy"]', { viewport: { width, height: 900 }, waitFonts: true });
    await nextFrames(page, 2);
    await expectNoHorizontalOverflow(page, `home@${width}`);

    const metrics = await page.locator('#home .home-quick-card').evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        const copy = el.querySelector('.home-task-copy')!;
        return {
          key: el.getAttribute('data-k'),
          copyWidth: Math.round(copy.clientWidth),
          bottom: Math.round(r.bottom * 100) / 100,
          overflow: Math.max(0, el.scrollWidth - el.clientWidth),
        };
      }),
    );
    expect(metrics.map((m) => m.key), `home@${width}`).toEqual(['formations', 'strategy', 'production']);
    for (const m of metrics) {
      expect(m.copyWidth, `${m.key}@${width} copyWidth`).toBeGreaterThanOrEqual(230);
      expect(m.bottom, `${m.key}@${width} bottom`).toBeLessThanOrEqual(900);
      expect(m.overflow, `${m.key}@${width} inner overflow`).toBe(0);
    }
  }

  for (const width of [901, 1020] as const) {
    await openRoute(page, '/', 'header.topbar.editorial-topbar', { viewport: { width, height: 800 }, waitFonts: true });
    await nextFrames(page, 2);
    await expectNoHorizontalOverflow(page, `topbar@${width}`);
    const verHidden = await page.locator('header.topbar.editorial-topbar .topbar-ver').evaluate((el) => getComputedStyle(el).display === 'none');
    expect(verHidden, `topbar-ver hidden at ${width}`).toBe(true);
    const wrapped = await page.locator('header.topbar.editorial-topbar .ngroup > .nitem, header.topbar.editorial-topbar .wiki-menu > .nitem, header.topbar.editorial-topbar .tools > .nitem').evaluateAll((els) =>
      els.filter((el) => el.getBoundingClientRect().height > 48).length,
    );
    expect(wrapped, `topbar no wrapped items at ${width}`).toBe(0);
  }
});

test('map strategy card navigates from arena and restores focus/scroll on browser Back', async ({ page }) => {
  await openRoute(page, '/maps?map=arena', '[data-testid="map-strategy-card"]', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  const link = page.locator('[data-testid="map-strategy-link"]');
  await expect(link).toHaveAttribute('href', '#/strategy?map=arena&topic=relics');
  await link.scrollIntoViewIfNeeded();
  await link.click();
  await expect(page.locator('#strategy-page')).toBeVisible();
  await expect(page.locator('#strategy-results')).toBeVisible();

  await page.goBack();
  await expect(page.locator('[data-testid="map-strategy-link"]')).toBeVisible();
  await nextFrames(page, 4);
  const focusedId = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
  expect(focusedId).toBe('map-strategy-link');
});

test('strategy workbench switches single-civ topics, sizes, handles bad query recovery, and passes Axe in light/dark', async ({ page }) => {
  await openRoute(page, '/strategy?map=arena&topic=relics', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-page')).toHaveAttribute('data-civ-mode', 'single');
  await expect(page.locator('#strategy-civ-opp')).toHaveCount(0);
  for (const theme of ['light', 'dark'] as const) {
    await applyTheme(page, theme);
    await page.evaluate(() => Promise.all(document.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {}))));
    await nextFrames(page, 2);
    await expectNoHorizontalOverflow(page, `strategy-relics-${theme}@1280`);
    const axe = await new AxeBuilder({ page }).include('#strategy-page').withTags(AXE_TAGS).analyze();
    expect(axe.violations, `relics ${theme} axe`).toEqual([]);
  }

  // Switch to 4 件 preset and verify 3,600 gold & 1v1 light ref
  await page.getByRole('button', { name: '4 件' }).click();
  await expect(page.locator('#strategy-results')).toContainText('3,600 金');
  await expect(page.locator('.st-relic-solo-note')).toContainText('1v1 控图参考');

  // Switch to castle-drop topic and verify forward drop ledger & breach cards + gate 64
  await page.getByRole('button', { name: '隔墙拍堡破墙' }).click();
  await expect(page.locator('#strategy-page')).toHaveAttribute('data-civ-mode', 'single');
  await expect(page.locator('#strategy-results')).toContainText('128.18 秒');
  await expect(page.locator('#strategy-results')).toContainText('65.0 秒');
  await expect(page.locator('#strategy-results')).toContainText('实闭门 · 护甲 6/6 · 105.0 秒');

  // Verify 4v4 hides 1v1 note in relics and drops workshop travel total in castle-drop
  await page.getByRole('button', { name: '4v4' }).click();
  await expect(page.locator('#strategy-results')).toContainText('缺实测距离，暂不合计');
  await page.getByRole('button', { name: '墙外圣物争夺' }).click();
  await expect(page.locator('.st-relic-solo-note')).toHaveCount(0);

  // Bad query shows single alert banner
  await openRoute(page, '/strategy?map=arena&topic=castle-drop&task=food&wk=11', '#strategy-page', { viewport: { width: 390, height: 844 }, waitFonts: true });
  await expectNoHorizontalOverflow(page, 'strategy-mobile@390');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toContainText('已保留有效条件，暂停复制方案和工具链接。');
  const axeMob = await new AxeBuilder({ page }).include('#strategy-page').withTags(AXE_TAGS).analyze();
  expect(axeMob.violations, 'castle-drop mobile axe').toEqual([]);
});
