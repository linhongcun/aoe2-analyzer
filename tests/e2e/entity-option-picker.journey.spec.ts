/**
 * 共享 EntityOptionPicker 全站 9 处（10 标签）端到端回归（issue 2625）：
 * 长表拼音检索、训练地点只读/纠错/清除、双层 Esc/Tab、模态底栏动态避让（含 125% 缩放）、
 * 马普切聚落同步、断图 A->B->A 重试、900x900 统一断点与四宽双主题 Axe 零违规。
 */
import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, hashParams, openRoute, pickAge, pickCiv, test } from './helpers/journey';
import { pickEntityOption } from './helpers/entityPicker';
import { armyCostHash } from './helpers/production';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

test('4 searchable long-list pickers: siege, construction, techs, and eco-payoff', async ({ page }) => {
  await openRoute(page, '/siege?unit=36&n=1&bldg=82', '#siege-building', { viewport: { width: 1280, height: 900 } });
  await pickEntityOption(page, '#siege-building', { query: 'yl', value: '1251' });
  expect(hashParams(page).get('bldg')).toBe('1251');
  await pickEntityOption(page, '#siege-building', { query: 'ying lei', value: '1251' });

  await openRoute(page, '/construction', '#construction-building', { viewport: { width: 1280, height: 900 } });
  await pickEntityOption(page, '#construction-building', { query: 'yyc', value: '199' });
  await expect(page.locator('#construction-building')).toContainText('非村民施工');

  await openRoute(page, '/techs', '#tb', { viewport: { width: 1280, height: 900 } });
  const filterBtn = page.locator('.cat-filter-toggle');
  if ((await filterBtn.isVisible()) && (await filterBtn.getAttribute('aria-expanded')) === 'false') {
    await filterBtn.click();
  }
  await pickEntityOption(page, '#tb', { query: 'dx', value: '209' });
  await expect(page.locator('#tb')).toHaveClass(/is-on/);
  await pickEntityOption(page, '#tb', { query: 'bx', value: '' });
  await expect(page.locator('#tb')).not.toHaveClass(/is-on/);

  await openRoute(page, '/eco-payoff', '#eco-target', { viewport: { width: 1280, height: 900 } });
  await pickCiv(page, '#eco-civ', 'Hindustanis');
  await pickAge(page, '#eco-age', '4');
  await page.locator('#eco-target').click();
  const ecoPanel = page.locator('.cp-panel.eop-panel');
  await expect(ecoPanel).toBeVisible();
  await expect(ecoPanel.locator('.eop-group-head')).toHaveCount(4);
  const ecoInput = ecoPanel.getByRole('combobox');
  await ecoInput.fill('jin kuang');
  await expect(ecoPanel.locator('[role="option"][data-option-value="55"]')).toBeVisible();
  await ecoInput.fill('');
  await ecoInput.press('End');
  await expect(ecoPanel.locator('[role="option"].act')).toHaveAttribute('data-option-value', '506');
  await page.keyboard.press('Escape');
  await expect(ecoPanel).toHaveCount(0);
  await expect(page.locator('#eco-target')).toBeFocused();

  await pickCiv(page, '#eco-civ', 'Franks');
  await pickAge(page, '#eco-age', '2');
  await page.locator('#eco-target').click();
  await expect(page.locator('.cp-panel.eop-panel .eop-group-head')).toHaveCount(3);
  await page.keyboard.press('Escape');
});

test('production readonly/switch/invalid focus fallback & army-supply clear action', async ({ page }) => {
  await openRoute(page, '/production?civ=Mapuche&age=4&rows=359:12:1', '[data-testid="production-page"]', { viewport: { width: 1280, height: 900 } });
  await pickEntityOption(page, '#production-building-0', '2556');
  await expect(page.locator('#production-building-0')).toContainText('聚落');

  await openRoute(page, '/production?civ=Franks&age=3&rows=38:12:1', '[data-testid="production-page"]', { viewport: { width: 1280, height: 900 } });
  await page.locator('#production-building-0').click();
  const panel = page.locator('.cp-panel.eop-panel');
  await expect(panel).toBeVisible();
  await panel.locator('[role="option"]').first().click();
  await expect(panel).toHaveCount(0);
  await expect(page.locator('#production-building-0')).toHaveClass(/eop-readonly/);

  const franksPaladin = armyCostHash({ civ: 'Franks', rows: [{ unit: 569, qty: '10' }] });
  await openRoute(page, franksPaladin, '[data-testid="army-cost-page"]', { viewport: { width: 1280, height: 900 } });
  await page.getByRole('link', { name: '用这些兵种规划持续生产' }).click();
  await expect(page.getByTestId('army-supply-page')).toBeVisible();
  await page.getByRole('checkbox', { name: '第 1 行 确认形态' }).check();
  await pickEntityOption(page, '#army-supply-building-0', { label: '马厩' });
  await page.locator('#army-supply-building-0').click();
  await page.locator('.eop-clear-btn').click();
  await expect(page.locator('#army-supply-building-0')).toContainText('请选择建筑');
});

test('formations Mapuche settlement sync & Muisca dual-layer modal Esc/Tab + dynamic footer avoidance', async ({ page }) => {
  await openRoute(page, '/formations?civ=Mapuche&route=mapuche-halberdier-skirmisher-zero-gold&sites=359%3A2556', '[data-testid="fm-lineup-card"]', {
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.getByTestId('fm-lineup-card')).toContainText('聚落（默认兵营）');

  // Desktop wide side-open clears stale bottom
  await openRoute(page, '/formations?civ=Muisca&route=muisca-temple-guard-slinger', '#fm-production-confirm', {
    viewport: { width: 1440, height: 900 },
  });
  await page.locator('#fm-production-confirm').click();
  const siteBtn = page.getByTestId('fm-prod-site-2586');
  await siteBtn.click();
  const desktopPanel = page.locator('.cp-panel.eop-panel');
  await expect(desktopPanel).toBeVisible();
  const desktopBottom = await desktopPanel.evaluate((el) => el.style.bottom);
  expect(desktopBottom).toBe('auto');
  // Dual-layer Escape & Tab stay inside inner picker
  await page.keyboard.press('Tab');
  expect(await desktopPanel.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(desktopPanel).toHaveCount(0);
  await expect(page.getByTestId('fm-production-modal')).toBeVisible();
  await expect(siteBtn).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('fm-production-modal')).toHaveCount(0);

  // 900x900 unified drawer mode (no desktop inline left/width)
  await page.setViewportSize({ width: 900, height: 900 });
  await page.locator('#fm-production-confirm').click();
  await siteBtn.click();
  const p900 = page.locator('.cp-panel.eop-panel');
  await expect(p900).toHaveAttribute('data-placement', 'sheet');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  // Mobile 390x844 and 360x800 dynamic footer avoidance + mask blocks click-through
  for (const vp of [{ width: 390, height: 844 }, { width: 360, height: 800 }]) {
    await page.setViewportSize(vp);
    await page.locator('#fm-production-confirm').click();
    await siteBtn.click();
    const sheet = page.locator('.cp-panel.eop-panel');
    await expect(sheet).toBeVisible();
    const metrics = await page.evaluate(() => {
      const p = document.querySelector('.cp-panel.eop-panel')!.getBoundingClientRect();
      const f = document.querySelector('.fm-modal-actions')!.getBoundingClientRect();
      const btn = document.querySelector('[data-testid="fm-prod-modal-submit"]')!.getBoundingClientRect();
      const hit = document.elementFromPoint(btn.left + btn.width / 2, btn.top + btn.height / 2);
      return { pBottom: p.bottom, fTop: f.top, hitMask: Boolean(hit?.classList.contains('eop-mask')) };
    });
    expect(metrics.pBottom, `vp ${vp.width}x${vp.height}`).toBeLessThanOrEqual(metrics.fTop - 5);
    expect(metrics.hitMask, `vp ${vp.width}x${vp.height} mask blocks submit`).toBe(true);
    await page.locator('.eop-mask').click({ position: { x: vp.width / 2, y: vp.height - 20 } });
    await expect(sheet).toHaveCount(0);
    await expect(page.getByTestId('fm-production-modal')).toBeVisible();
    await page.keyboard.press('Escape');
  }
});

test('125% visualViewport zoom on Muisca modal avoids footer & lets last option update summary', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'CDP Emulation.setPageScaleFactor is Chromium-only');
  const cdp = await page.context().newCDPSession(page);
  for (const vp of [{ width: 390, height: 844 }, { width: 360, height: 800 }]) {
    await page.setViewportSize(vp);
    await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1.25 });
    await openRoute(page, '/formations?civ=Muisca&route=muisca-temple-guard-slinger', '#fm-production-confirm', { viewport: vp });
    await page.locator('#fm-production-confirm').click();
    await page.getByTestId('fm-prod-site-2586').click();
    const sheet = page.locator('.cp-panel.eop-panel');
    await expect(sheet).toBeVisible();
    const g = await page.evaluate(() => {
      const p = document.querySelector('.cp-panel.eop-panel')!.getBoundingClientRect();
      const f = document.querySelector('.fm-modal-actions')!.getBoundingClientRect();
      const vv = window.visualViewport;
      const limit = Math.min(f.top, (vv?.offsetTop ?? 0) + (vv?.height ?? window.innerHeight));
      return { pBottom: p.bottom, limit };
    });
    expect(g.pBottom, `125% ${vp.width}x${vp.height}`).toBeLessThanOrEqual(g.limit - 5);
    const lastOpt = sheet.locator('[role="option"][data-option-value="104"]');
    await lastOpt.scrollIntoViewIfNeeded();
    await lastOpt.click();
    await expect(page.getByTestId('fm-prod-summary')).toContainText('共需 修道院 1 座');
    await page.keyboard.press('Escape');
  }
  await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
});

test('mixed duel pair & single B route icons, trebuchet badge, mobile footer avoidance & broken image retry', async ({ page }) => {
  await openRoute(page, '/duel?m=mix', '[data-testid="mix-steady-load-trigger"]', { viewport: { width: 360, height: 800 } });
  await page.getByTestId('mix-steady-load-trigger').click();
  await expect(page.getByTestId('mix-steady-modal')).toBeVisible();
  await page.locator('#mix-steady-civ-a').click();
  await page.locator('.cp-panel .cp-q').fill('日本');
  await page.locator('.cp-panel .cp-opt[data-civ="Japanese"]').click();
  await page.getByTestId('mix-steady-route-a').click();
  const sheet = page.locator('.cp-panel.eop-panel');
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText('PK 不含巨投');
  const pairMetrics = await page.evaluate(() => {
    const p = document.querySelector('.cp-panel.eop-panel')!.getBoundingClientRect();
    const f = document.querySelector('.mix-steady-foot')!.getBoundingClientRect();
    return { pBottom: p.bottom, fTop: f.top };
  });
  expect(pairMetrics.pBottom).toBeLessThanOrEqual(pairMetrics.fTop - 5);
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(page.getByTestId('mix-steady-modal')).toBeVisible();

  await page.getByTestId('mix-steady-tab-single').click();
  await page.locator('#mix-single-b-civ').click();
  await page.locator('.cp-panel .cp-q').fill('日本');
  await page.locator('.cp-panel .cp-opt[data-civ="Japanese"]').click();
  await page.getByTestId('mix-single-b-route').click();
  await expect(page.locator('.cp-panel.eop-panel .eop-route-thumbs .uico').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
});

test.describe('broken image fallback and A->B->A retry', () => {
  test.use({ allowConsoleErrors: true });
  test('broken building icon degrades to fallback and retries on A->B->A switch', async ({ page }) => {
    let failOnce = true;
    await page.route('**/img/buildings/7.webp', (route) => {
      if (failOnce) {
        failOnce = false;
        return route.abort();
      }
      return route.continue();
    });
    await openRoute(page, '/siege?unit=36&n=1&bldg=82', '#siege-building', { viewport: { width: 1280, height: 900 } });
    await page.locator('#siege-building').scrollIntoViewIfNeeded();
    await expect(page.locator('#siege-building .uop-noico')).toBeVisible();
    await pickEntityOption(page, '#siege-building', '12');
    await pickEntityOption(page, '#siege-building', '82');
    await expect(page.locator('#siege-building img.uico')).toBeVisible();
  });
});

test('4-width dual-theme Axe WCAG 2.1 AA and overflow hygiene', async ({ page }) => {
  const widths = [
    { width: 1440, height: 900 },
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
    { width: 360, height: 800 },
  ];
  for (const vp of widths) {
    await openRoute(page, '/siege?unit=36&n=1&bldg=82', '[data-testid="siege-result"]', { viewport: vp });
    const toggle = page.getByTestId('siege-conditions-toggle');
    if (vp.width <= 900 && (await toggle.isVisible()) && (await toggle.getAttribute('aria-expanded')) === 'false') {
      await toggle.click();
    }
    await expect(page.locator('#siege-building')).toBeVisible();
    for (const theme of ['light', 'dark'] as const) {
      await applyTheme(page, theme);
      await expectNoHorizontalOverflow(page, `siege picker ${vp.width} ${theme}`);
      await page.locator('#siege-building').click();
      const panel = page.locator('.cp-panel.eop-panel');
      await expect(panel).toBeVisible();
      if (vp.width <= 900) {
        const minH = await panel.locator('[role="option"]').first().evaluate((el) => el.getBoundingClientRect().height);
        expect(minH).toBeGreaterThanOrEqual(52);
      }
      await expectAxeClean(page, { include: '.cp-panel.eop-panel', tags: AXE_TAGS, label: `eop ${vp.width} ${theme}` });
      await page.keyboard.press('Escape');
    }
  }
});
