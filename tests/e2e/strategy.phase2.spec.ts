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

  // Switch black-forest to 1v1: calibrated (n=32) clears the single-sample guard, discloses unranked + reveal breakdown, & keeps size=1v1 outbound link
  await page.getByRole('button', { name: '1v1' }).click();
  await expect(page.locator('#strategy-results')).not.toContainText('非排位，探索视野，不能代表常态。');
  await expect(page.locator('.st-physical')).not.toContainText('单局观测值');
  await expect(page.locator('.st-physical')).toContainText('32 局');
  await expect(page.locator('.st-physical')).toContainText('P10–P90：4.0–6.0 格');
  await expect(page.locator('.st-meta-text')).toContainText('非排位标准 2 人局');
  await expect(page.locator('.st-meta-text')).toContainText('常规视野 26 局 / 探索视野 6 局');
  await page.getByRole('button', { name: '查看样本与限制' }).click();
  await expect(page.locator('#strategy-sample-limits')).toContainText('32 局 DE 188329 非排位标准 2 人局录像');
  await expect(page.locator('#strategy-sample-limits')).toContainText('常规视野 26 局 / 探索视野 6 局');
  await expect(page.locator('.st-method-card')).toContainText('官方非排位标准 2 人局录像物理切片');
  await expect(page.locator('.st-method-card')).not.toContainText('官方排位');
  const bfMapsLink = page.locator('#strategy-page a', { hasText: '地图资料（黑森林）' });
  await expect(bfMapsLink).toHaveAttribute('href', '#/maps?map=black-forest&size=1v1');

  // Switch to black-forest tree-cut & check Khmer castle route + unranked source disclosure
  await page.getByRole('button', { name: '薄林切林' }).click();
  await expect(page.locator('#strategy-results')).toContainText('重弩战象');
  await expect(page.locator('#strategy-results')).toContainText('无需升级');
  await expect(page.locator('.st-meta-text')).toContainText('非排位标准 2 人局');
  await expect(page.locator('.st-meta-text')).toContainText('常规视野 26 局 / 探索视野 6 局');
  await expect(page.locator('#strategy-sample-limits')).toContainText('非排位标准 2 人局录像');
  await expect(page.locator('.st-method-card')).toContainText('官方非排位标准 2 人局录像物理切片');
  await expect(page.locator('.st-method-card')).not.toContainText('官方排位');

  // Round-trip back to 4v4 restores ranked source copy cleanly
  await page.getByRole('button', { name: '4v4' }).click();
  await expect(page.locator('.st-meta-text')).toContainText('排位录像');
  await expect(page.locator('.st-method-card')).toContainText('官方排位录像物理切片');
  await expect(page.locator('.st-method-card')).not.toContainText('非排位');
  await page.getByRole('button', { name: '1v1' }).click();
  await expect(page.locator('.st-method-card')).toContainText('官方非排位标准 2 人局录像物理切片');
  await expect(page.locator('.st-method-card')).not.toContainText('官方排位');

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

test.describe('R1 P1-1 nomad 2v2 failure & retry', () => {
  test.use({ allowConsoleErrors: true });
  test('R1 P1-1: nomad dock-boom pauses all fish readings while 2v2 chunk hangs or fails, then recovers on retry', async ({ page }) => {
  let mode: 'hang' | 'fail' | 'allow' = 'hang';
  let releaseHang!: () => void;
  await page.route(/mapModel-nomad-2v2-.*\.js$/, async (route) => {
    if (mode === 'hang') {
      await new Promise<void>((resolve) => { releaseHang = resolve; });
      await route.continue();
      return;
    }
    if (mode === 'fail') {
      await route.abort('failed');
      return;
    }
    await route.continue();
  });

  // 1v1 -> 2v2 pending: zero 16.83 / 86.53 residue
  await openRoute(page, '/strategy?map=nomad&topic=dock-boom', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('16.83 分钟回本');
  await page.getByRole('button', { name: '2v2' }).click();
  await expect(page.locator('#strategy-results')).toContainText('暂不沿用其他规模读数');
  await expect(page.locator('#strategy-results')).not.toContainText('16.83');
  await expect(page.locator('#strategy-results')).not.toContainText('86.53');
  releaseHang();
  await expect(page.locator('#strategy-results')).toContainText('16.42 分钟回本');
  await expect(page.locator('#strategy-results')).toContainText('88.94');

  // Cold-open 2v2 failure shows error + retry button with zero stale readings
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  mode = 'fail';
  await page.route(/mapModel-nomad-2v2-.*\.js$/, async (route) => {
    if (mode === 'fail') await route.abort('failed');
    else await route.continue();
  });
  await page.reload();
  await openRoute(page, '/strategy?map=nomad&topic=dock-boom&size=2v2', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('样本加载失败');
  await expect(page.locator('#strategy-results')).not.toContainText('16.83');
  await expect(page.locator('#strategy-results')).not.toContainText('86.53');

  mode = 'allow';
  await page.locator('#strategy-results').getByRole('button', { name: '重试加载样本' }).click();
  await expect(page.locator('#strategy-results')).toContainText('16.42 分钟回本');
  await expect(page.locator('#strategy-results')).toContainText('88.94');
  });
});

test('R1 P1-2: string drafts preserve key-by-key typing, blank fish dist blocks URL/copy/links, and switching maps clears old draft', async ({ page }) => {
  // Black Forest width 8 -> 12 via selectText + pressSequentially(delay: 140)
  await openRoute(page, '/strategy?map=black-forest&topic=chokepoint', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  const wInput = page.locator('#st-choke-w');
  await wInput.selectText();
  await wInput.pressSequentially('12', { delay: 140 });
  await expect(wInput).toHaveValue('12');
  expect(page.url()).toContain('w=12');
  expect(page.url()).toContain('wsrc=custom');

  // Nomad self drop sec -> 15 via selectText + pressSequentially(delay: 140)
  await openRoute(page, '/strategy?map=nomad&topic=close-neighbor', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  const d1Input = page.locator('#st-close-d1');
  await d1Input.selectText();
  await d1Input.pressSequentially('15', { delay: 140 });
  await expect(d1Input).toHaveValue('15');
  expect(page.url()).toContain('d1=15');
  expect(page.url()).toContain('d1src=custom');

  // Nomad fish dist Backspace clear MUST NOT submit fdist=0 and MUST disable copy & tool links
  await openRoute(page, '/strategy?map=nomad&topic=dock-boom', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  const fdist = page.locator('#st-dock-fdist');
  await fdist.selectText();
  await fdist.press('Backspace');
  await expect(fdist).toHaveValue('');
  expect(page.url()).not.toContain('fdist=0');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toContainText('深海鱼水路距离');
  await expect(page.getByRole('button', { name: '复制方案' })).toBeDisabled();

  // Arena blank relic duration draft -> switch to Nomad clears draft error cleanly
  await openRoute(page, '/strategy?map=arena&topic=relics', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  const minInput = page.locator('#relic-minutes');
  await minInput.selectText();
  await minInput.press('Backspace');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toBeVisible();
  await page.getByRole('button', { name: '游牧战略' }).click();
  await expect(page.locator('#strategy-results')).toContainText('16.83 分钟回本');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
});

test('R1 P1-3, P2-1, P2-3 & P2-4: invalid raiders, hill-control age change, team sandbox src params, and 1280px >= 44px targets', async ({ page }) => {
  for (const bad of ['13', '83'] as const) {
    await openRoute(page, `/strategy?map=arabia&topic=feudal-pressure&raider=${bad}`, '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
    await expect(page.locator('.st-banner-bad[role="alert"]')).toContainText('快攻兵种');
    await expect(page.getByRole('button', { name: '复制方案' })).toBeDisabled();
  }

  // P2-3: team-size sandbox links keep src_map / src_size
  await openRoute(page, '/strategy?map=arabia&topic=feudal-pressure&size=3v3', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  const arSb = page.locator('#strategy-page a', { hasText: '沙盘（' });
  await expect(arSb).toHaveAttribute('href', /src_map=arabia.*src_size=3v3|src_size=3v3.*src_map=arabia/);

  // P2-4 & P2-1: 1280px picker triggers >= 44px; switching Castle -> Feudal flags crossbowman invalid (no silent rewrite to u=74)
  await openRoute(page, '/strategy?map=arabia&topic=hill-control', 'section[aria-label="高地控坡推演条件"]', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('.st-controls .cp-trigger').first()).toBeVisible();
  const heights = await page.locator('.st-controls .cp-trigger').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
  expect(heights.length).toBeGreaterThanOrEqual(4);
  for (const h of heights) expect(h).toBeGreaterThanOrEqual(44);

  await page.getByRole('radiogroup', { name: '时代' }).getByRole('radio', { name: '封建时代' }).click();
  await expect(page.locator('.st-banner-bad[role="alert"]')).toContainText('弩手');
  expect(page.url()).not.toContain('u=74');
  await expect(page.getByRole('button', { name: '复制方案' })).toBeDisabled();
});

test('R2 P1-1: key-by-key two-decimal typing keeps leading zero after dot until blur', async ({ page }) => {
  // Nomad fish dist 3.05 -> 16.45 min, blur normalizes & reload preserves; also 0.01
  await openRoute(page, '/strategy?map=nomad&topic=dock-boom', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  const fdist = page.locator('#st-dock-fdist');
  await fdist.selectText();
  await fdist.pressSequentially('3.05', { delay: 140 });
  await expect(fdist).toHaveValue('3.05');
  expect(page.url()).toContain('fdist=3.05');
  expect(page.url()).toContain('fsrc=custom');
  await expect(page.locator('#strategy-results')).toContainText('16.45 分钟回本');
  await fdist.blur();
  await expect(fdist).toHaveValue('3.05');
  await page.reload();
  await expect(page.locator('#strategy-results')).toContainText('16.45 分钟回本');

  const fdist2 = page.locator('#st-dock-fdist');
  await fdist2.selectText();
  await fdist2.pressSequentially('0.01', { delay: 140 });
  await expect(fdist2).toHaveValue('0.01');
  expect(page.url()).toContain('fdist=0.01');

  // Close-neighbor gap 18.05, self drop 15.05 (delta ~ -14.03s), opp drop 9.03
  await openRoute(page, '/strategy?map=nomad&topic=close-neighbor', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  const gap = page.locator('#st-close-gap');
  await gap.selectText();
  await gap.pressSequentially('18.05', { delay: 140 });
  await expect(gap).toHaveValue('18.05');
  expect(page.url()).toContain('gap=18.05');

  const d1 = page.locator('#st-close-d1');
  await d1.selectText();
  await d1.pressSequentially('15.05', { delay: 140 });
  await expect(d1).toHaveValue('15.05');
  expect(page.url()).toContain('d1=15.05');
  await expect(page.locator('#strategy-results')).toContainText('-14.03 秒');

  const d2 = page.locator('#st-close-d2');
  await d2.selectText();
  await d2.pressSequentially('9.03', { delay: 140 });
  await expect(d2).toHaveValue('9.03');
  expect(page.url()).toContain('d2=9.03');
});

test('R2 P1-2: Back and Ctrl+K clear cross-scope draft errors while same-scope edits preserve sibling errors', async ({ page }) => {
  // 1) Nomad 7 boats -> close-neighbor -> clear gap -> Back -> 15.67 min & copy enabled
  await openRoute(page, '/strategy?map=nomad&topic=dock-boom&boats=7', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('15.67 分钟回本');
  await page.getByRole('button', { name: '近邻拍堡' }).click();
  await expect(page.locator('#st-close-gap')).toBeVisible();
  await page.locator('#st-close-gap').selectText();
  await page.locator('#st-close-gap').press('Backspace');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#strategy-results')).toContainText('15.67 分钟回本');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '复制方案' })).toBeEnabled();

  // 2) Nomad 7 boats -> Black Forest -> clear width -> Back -> healthy
  await page.getByRole('button', { name: '黑森林战略' }).click();
  await expect(page.locator('#st-choke-w')).toBeVisible();
  await page.locator('#st-choke-w').selectText();
  await page.locator('#st-choke-w').press('Backspace');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#strategy-results')).toContainText('15.67 分钟回本');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);

  // 3) Clear Nomad fish dist -> Ctrl+K search 高地控坡 + Enter -> Arabia hill-control 16.25 / 0
  await page.locator('#st-dock-fdist').selectText();
  await page.locator('#st-dock-fdist').press('Backspace');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toBeVisible();
  await page.keyboard.press('Control+k');
  const searchInput = page.locator('[role="dialog"] input[type="search"], [role="dialog"] input').first();
  await expect(searchInput).toBeVisible();
  await searchInput.fill('高地控坡');
  await expect(page.locator('[role="dialog"]')).toContainText('高地控坡');
  await searchInput.press('Enter');
  await expect(page.locator('#strategy-results')).toContainText('16.25');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);

  // 4) Same-scope edit of field A must NOT wipe sibling field B bad draft
  await openRoute(page, '/strategy?map=nomad&topic=dock-boom', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.locator('#st-dock-boats').selectText();
  await page.locator('#st-dock-boats').press('Backspace');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toContainText('渔船');
  await page.locator('#st-dock-min').selectText();
  await page.locator('#st-dock-min').pressSequentially('15', { delay: 80 });
  await expect(page.locator('#st-dock-boats')).toHaveValue('');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toContainText('渔船');
});

test('R2 P1-3, P2-1 & P2-2: same-value replacement sets custom, Mayans default raider & Malians minAge 1', async ({ page }) => {
  // P1-3a: Black Forest 4v4 unedited -> 1v1 follows sample (5); retyping 8 -> custom survives 1v1 (8)
  await openRoute(page, '/strategy?map=black-forest&topic=chokepoint', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.getByRole('button', { name: '1v1' }).click();
  await expect(page.locator('#st-choke-w')).toHaveValue('5');
  await page.getByRole('button', { name: '4v4' }).click();
  await expect(page.locator('#st-choke-w')).toHaveValue('8');
  await page.locator('#st-choke-w').selectText();
  await page.locator('#st-choke-w').pressSequentially('8', { delay: 100 });
  expect(page.url()).toContain('w=8');
  expect(page.url()).toContain('wsrc=custom');
  await page.getByRole('button', { name: '1v1' }).click();
  await expect(page.locator('#st-choke-w')).toHaveValue('8');
  await expect(page.locator('#strategy-results')).toContainText('40 石 / 48.0 秒');

  // P1-3b: Nomad 2v2 unedited -> 1v1 follows sample (3.71); retyping 3 -> custom survives 1v1 (3, 16.42)
  await openRoute(page, '/strategy?map=nomad&topic=dock-boom&size=2v2', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.getByRole('button', { name: '1v1' }).click();
  await expect(page.locator('#st-dock-fdist')).toHaveValue('3.71');
  await page.getByRole('button', { name: '2v2' }).click();
  await expect(page.locator('#st-dock-fdist')).toHaveValue('3');
  await page.locator('#st-dock-fdist').selectText();
  await page.locator('#st-dock-fdist').pressSequentially('3', { delay: 100 });
  expect(page.url()).toContain('fdist=3');
  expect(page.url()).toContain('fsrc=custom');
  await page.getByRole('button', { name: '1v1' }).click();
  await expect(page.locator('#st-dock-fdist')).toHaveValue('3');
  await expect(page.locator('#strategy-results')).toContainText('16.42 分钟回本');

  // P2-1: Mayans omitting raider uses legal archer (no alert, copy enabled); explicit raider=448 blocks
  await openRoute(page, '/strategy?map=arabia&topic=feudal-pressure&civ=Mayans', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
  await expect(page.locator('#strategy-results')).not.toContainText('待加载');
  await expect(page.getByRole('button', { name: '复制方案' })).toBeEnabled();

  await openRoute(page, '/strategy?map=arabia&topic=feudal-pressure&civ=Mayans&raider=448', '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('.st-banner-bad[role="alert"]')).toContainText('快攻兵种');
  await expect(page.getByRole('button', { name: '复制方案' })).toBeDisabled();

  // P2-2: Malians evidence shows 黑暗时代起 (not 封建时代起)
  await openRoute(page, '/strategy?map=arabia&topic=feudal-pressure&civ=Malians', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.getByRole('button', { name: '查看马里依据' }).first().click();
  const maliDl = page.locator('.st-evidence-dl').first();
  await expect(maliDl).toBeVisible();
  await expect(maliDl).toContainText('适用时代：黑暗时代起');
  await expect(maliDl).not.toContainText('适用时代：封建时代起');
});
